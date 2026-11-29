import type { SupplierCosts } from "./sheet";
import { ymdInTz } from "@/lib/date";
import { isPaidOrder } from "@/lib/shopify/paid-orders";
import { euOrderFee, sheetIncludedEuFee } from "@/lib/cogs/eu-order-fee";

export interface SupplierOrder {
  id: string;
  order_number: string | null;
  processed_at: string;
  shopify_connection_id: string | null;
  country?: string | null;
  financial_status?: string | null;
  test?: boolean;
  cancelled_at?: string | null;
  total_refunded?: number;
  total_price?: number;
  raw?: unknown;
}
export interface SupplierItem {
  title?: string | null;
  order_id: string;
  shopify_product_id: string | null;
  quantity: number;
  current_quantity?: number | null;
}

/** A store is explicit. Order-number overlap is never proof of store identity. */
export function buildSupplierPlan(
  costs: SupplierCosts,
  orders: SupplierOrder[],
  items: SupplierItem[],
  storeId: string,
  timezone: string,
  /** EUR to the sheet currency for the EU fee (0 when disabled). */
  euFeeRate: number | Map<string, number> = 0,
) {
  if (costs.errors.length) throw new Error(costs.errors.join(" "));
  if (!costs.byOrder.size && !costs.outOfStockOrders?.length)
    throw new Error(
      "A sheet não tem encomendas com custo. Os custos anteriores foram mantidos.",
    );
  const byNumber = new Map<string, SupplierOrder>();
  for (const o of orders.filter((o) => o.shopify_connection_id === storeId)) {
    const number = (o.order_number ?? "").replace(/\D/g, "");
    if (byNumber.has(number))
      throw new Error(`Número de encomenda ambíguo na loja: ${number}.`);
    if (number) byNumber.set(number, o);
  }
  const byOrder = new Map<string, SupplierItem[]>();
  for (const li of items)
    byOrder.set(li.order_id, [...(byOrder.get(li.order_id) ?? []), li]);
  const samples = new Map<string, Map<string, { cost: number; currency: string | null }[]>>();
  const exact: { order: string; cost: number | null; currency?: string | null; paid: boolean; orderId: string }[] = [];
  const unknownOrders = [];
  for (const row of costs.byOrder.values()) {
    const order = byNumber.get(row.order);
    if (!order) {
      unknownOrders.push(row.order);
      continue;
    }
    exact.push({ ...row, orderId: order.id });
    const lines = byOrder.get(order.id) ?? [];
    // Keep the invoice for refunded/edited orders, but never learn a new unit
    // quote from a basket that no longer represents what was supplied.
    if ((order.financial_status != null && !isPaidOrder(order)) || Number(order.total_refunded ?? 0) > 0 ||
      lines.some((li) => li.current_quantity != null && li.current_quantity !== li.quantity)) continue;
    // Do not infer an unrelated product's unit cost from another product or
    // from the price of a multi-item basket. The exact order total still wins.
    if (
      lines.length !== 1 ||
      Number(lines[0].quantity) !== 1 ||
      !lines[0].shopify_product_id
    )
      continue;
    const pid = lines[0].shopify_product_id;
    const day = ymdInTz(new Date(order.processed_at), timezone);
    // The sheet total includes the EU fee: learn the merchandise price only,
    // otherwise orders priced from it would count the fee twice.
    const currency = row.currency ?? costs.currency;
    const rate = typeof euFeeRate === "number" ? euFeeRate : euFeeRate.get(currency ?? "");
    if (rate == null) throw new Error(`Câmbio da taxa UE indisponível para ${currency}.`);
    const fee = sheetIncludedEuFee(row.cost, euOrderFee(day, order.country, rate));
    const cost = Math.round((row.cost - fee) * 100) / 100;
    if (fee > 0 && cost <= 0) continue;
    const daily = samples.get(pid) ?? new Map<string, { cost: number; currency: string | null }[]>();
    daily.set(day, [...(daily.get(day) ?? []), { cost, currency }]);
    samples.set(pid, daily);
  }
  for (const number of costs.outOfStockOrders ?? []) {
    const order = byNumber.get(number);
    if (!order) unknownOrders.push(number);
    else exact.push({ order: number, orderId: order.id, cost: null, currency: null, paid: false });
  }
  if (!exact.length)
    throw new Error(
      "Nenhuma encomenda corresponde à loja selecionada. Confirma o separador da sheet.",
    );
  const productCosts: {
    shopify_product_id: string;
    effective_from: string;
    cost: number;
    currency: string | null;
  }[] = [];
  for (const [pid, daily] of samples) {
    let previous: string | undefined;
    for (const day of [...daily.keys()].sort()) {
      const quotes = daily.get(day)!;
      // Different currencies are not comparable prices. Keep the exact invoices
      // without inventing a unit quote for an ambiguous transition day.
      if (new Set(quotes.map(q => q.currency)).size > 1) continue;
      const currency = quotes[0].currency;
      const frequencies = new Map<number, number>();
      for (const { cost: n } of quotes)
        frequencies.set(n, (frequencies.get(n) ?? 0) + 1);
      const sorted = [...frequencies].sort(
        (a, b) => b[1] - a[1] || a[0] - b[0],
      );
      // No unique modal price: keep the exact orders, do not invent a default.
      if (sorted[1]?.[1] === sorted[0][1]) continue;
      const cost = sorted[0][0];
      const key = `${currency}:${cost}`;
      if (key !== previous)
        productCosts.push({
          shopify_product_id: pid,
          effective_from: day,
          cost,
          currency,
        });
      previous = key;
    }
  }
  return { exact, productCosts, unknownOrders };
}
