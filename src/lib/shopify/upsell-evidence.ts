import { readUpsellHistory, type PaidBasket, type UpsellEvent, type UpsellHistory } from "@/lib/live/upsell-history";

const instant = (value: unknown) => typeof value === "string" ? Date.parse(value) : NaN;
const shortId = (value: unknown) => String(value ?? "").split("/").pop()!;

/** The app's edit plus an actual successful charge, not a tag or an order's
 * generic update timestamp, is the evidence used for historical replay. */
export function paidAfterSellEvents(order: any): UpsellEvent[] {
  if (!order || order.test || order.cancelledAt) return [];
  const charges = (order.transactions ?? []).filter((t: any) => !t.test && t.status === "SUCCESS"
    && ["SALE", "CAPTURE"].includes(t.kind) && Number(t.amountSet?.shopMoney?.amount) > 0)
    .map((t: any) => ({ id: shortId(t.id), at: instant(t.processedAt ?? t.createdAt),
      amount: Number(t.amountSet.shopMoney.amount), cur: t.amountSet.shopMoney.currencyCode }))
    .filter((t: any) => t.id && Number.isFinite(t.at)).sort((a: any, b: any) => a.at - b.at);
  const agreements = (order.agreements?.edges ?? []).map((e: any) => e.node);
  const used = new Set<string>(), events: UpsellEvent[] = [];
  for (const agreement of agreements) {
    if (agreement.__typename !== "OrderEditAgreement" || !/after\s*sell/i.test(agreement.app?.title ?? "")) continue;
    const sales = agreement.sales?.nodes ?? [];
    const products = sales.filter((s: any) => s.__typename === "ProductSale" && s.actionType === "ORDER"
      && Number(s.quantity) > 0 && Number(s.totalAmount?.shopMoney?.amount) > 0);
    const amount = sales.reduce((n: number, s: any) => n + Number(s.totalAmount?.shopMoney?.amount ?? 0), 0);
    const cur = products[0]?.totalAmount?.shopMoney?.currencyCode;
    const at = instant(agreement.happenedAt);
    if (!products.length || !(amount > 0) || !Number.isFinite(at)
      || sales.some((s: any) => s.totalAmount?.shopMoney?.currencyCode !== cur)) continue;
    // Payment and edit projections can differ by a few seconds. Exclude the
    // original checkout charge and match the added amount in the shop currency.
    const charge = charges.find((t: any, i: number) => i > 0 && !used.has(t.id) && t.cur === cur
      && t.at >= at - 30_000 && t.at <= at + 86_400_000 && Math.abs(t.amount - amount) < 0.011);
    if (charge) { used.add(charge.id); events.push([charge.id, charge.at, charge.amount]); }
  }
  return events.sort((a, b) => a[1] - b[1]);
}

/** Shopify's own evidence also says what each charge was worth: recorded with the paid basket
 * (`basket` stands in for an order that has none yet), also for an event that was already known. */
export function mergePaidAfterSells(previous: unknown, events: UpsellEvent[], basket?: PaidBasket): UpsellHistory {
  const history = readUpsellHistory(previous), known = new Set(history.events.map(e => e[0]));
  const ups: Record<string, number> = { ...history.paid?.ups };
  let priced = false;
  for (const [id, at, amount] of events) {
    if (!known.has(id)) { history.events.push([id, at]); known.add(id); }
    if (typeof amount === "number" && Number.isFinite(amount) && amount > 0 && ups[id] !== amount) { ups[id] = amount; priced = true; }
  }
  const paid = history.paid ?? (basket && Number.isFinite(basket.at) && Number.isFinite(basket.total) ? basket : undefined);
  if (priced && paid) history.paid = { ...paid, ups };
  return readUpsellHistory(history);
}

/** Avoid a Shopify history request for the normal full checkout payment. */
export function needsAfterSellRecovery(order: any, transaction: any, detected: UpsellHistory): boolean {
  return !order.test && !order.cancelled_at && !detected.events.some(e => e[0] === String(transaction.id))
    && Number(transaction.amount) > 0 && Number(transaction.amount) < Number(order.total_price) - 0.005;
}
