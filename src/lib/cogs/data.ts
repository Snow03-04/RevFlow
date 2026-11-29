import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Tables } from "@/types/database";
import { selectAllByUser, selectAllIn } from "@/lib/supabase/paginate";
import { resolveFx } from "@/lib/fx";
import { buildQuantityQuotes } from "@/lib/supplier/quantity-quotes";
import { buildFamilyQuotes } from "@/lib/supplier/family-quotes";
import type { SupplierItem, SupplierOrder } from "@/lib/supplier/plan";
import {
  buildOrderCostConfig,
  costInBase,
  type RawCostRows,
  type CostLineItem,
} from "./order-cost";
import { buildCollectionMatcher, packSize } from "./collection-match";

type DB = SupabaseClient<Database>;
export const supplierOrderKey = (
  storeId: string | null,
  number: string | null,
): string => `${storeId ?? ""}:${(number ?? "").replace(/\D/g, "")}`;

/** Every cost consumer reads the same complete tables and propagates failures.
 * A failed read must never look like zero COGS or a successful reconciliation. */
export async function loadCostData(supabase: DB, userId: string, storeId?: string) {
  const [
    productCosts,
    tiers,
    collections,
    collectionProducts,
    collectionTiers,
    supplierRows,
  ] = await Promise.all([
    selectAllByUser<RawCostRows["productCosts"][number]>(
      supabase,
      "product_costs",
      "shopify_product_id,cost,effective_from,currency,source",
      userId,
    ),
    selectAllByUser<RawCostRows["tiers"][number]>(
      supabase,
      "product_cost_tiers",
      "shopify_product_id,min_qty,total_cost,currency",
      userId,
    ),
    selectAllByUser<RawCostRows["collections"][number]>(
      supabase,
      "cogs_collections",
      "id,base_unit_cost,currency",
      userId,
    ),
    selectAllByUser<RawCostRows["collectionProducts"][number]>(
      supabase,
      "cogs_collection_products",
      "collection_id,shopify_product_id",
      userId,
    ),
    selectAllByUser<RawCostRows["collectionTiers"][number]>(
      supabase,
      "cogs_collection_tiers",
      "collection_id,min_qty,total_cost,currency",
      userId,
    ),
    selectAllByUser<Tables<"order_supplier_costs">>(
      supabase,
      "order_supplier_costs",
      "shopify_connection_id,order_number,cost,currency,paid",
      userId,
      (q) => storeId ? q.eq("shopify_connection_id", storeId) : q,
    ),
  ]);
  const raw = {
    productCosts,
    tiers,
    collections,
    collectionProducts,
    collectionTiers,
  };
  const supplierByOrder = new Map(
    supplierRows.map((r) => [
      supplierOrderKey(r.shopify_connection_id, r.order_number),
      { cost: r.cost == null ? null : Number(r.cost), currency: r.currency },
    ]),
  );
  // Explicitly unpriced rows must never teach unit or bundle prices.
  const quotedRows = supplierRows.filter((r): r is typeof r & { cost: number } => r.cost != null);
  const currencies = new Set(
    [
      ...productCosts,
      ...tiers,
      ...collections,
      ...collectionTiers,
      ...supplierRows,
    ].flatMap((r) => (r.currency ? [r.currency.toUpperCase()] : [])),
  );

  const histories = new Map<string, Promise<{ orders: SupplierOrder[]; items: SupplierItem[] }>>();
  function historyFor(storeId: string) {
    let history = histories.get(storeId);
    if (!history) {
      history = (async () => {
        const { data, error } = await supabase.rpc("cogs_supplier_history", { p_user_id: userId, p_store_id: storeId });
        if (error && !["PGRST202", "42883"].includes(error.code)) throw error;
        const result = data as { orders: SupplierOrder[]; items: SupplierItem[] } | null;
        if (!error && (!result || !Array.isArray(result.orders) || !Array.isArray(result.items))) throw new Error("Histórico de custos incompleto.");
        // The destination country tells which sheet totals include the EU fee.
        if (!error && result!.orders.every((order) => "country" in order)) return result!;
        // Compatibility while the supplier-history RPC (0050) is being deployed.
        const orders = (await selectAllByUser<SupplierOrder>(supabase, "orders",
          "id,order_number,processed_at,shopify_connection_id,country,financial_status,test,cancelled_at,total_refunded",
          userId, (q) => q.eq("shopify_connection_id", storeId)))
          .filter((order) => supplierByOrder.has(supplierOrderKey(storeId, order.order_number)));
        const items = await selectAllIn<SupplierItem>(supabase, "order_line_items",
          "order_id,shopify_product_id,title,quantity,current_quantity", userId, "order_id", orders.map((order) => order.id));
        return { orders, items };
      })();
      histories.set(storeId, history);
    }
    return history;
  }

  // Each store's catalogue titles, to recognise a new product's collection by
  // name. Only read when the user has collections at all.
  const catalogues = new Map<string, Promise<{ productId: string; title: string | null }[]>>();
  function catalogueFor(storeId: string | null) {
    let catalogue = catalogues.get(storeId ?? "");
    if (!catalogue) {
      catalogue = selectAllByUser<{ shopify_product_id: string; title: string | null }>(
        supabase, "products", "shopify_product_id,title", userId,
        (q) => storeId ? q.eq("shopify_connection_id", storeId) : q.is("shopify_connection_id", null),
      ).then((rows) => rows.map((r) => ({ productId: r.shopify_product_id, title: r.title })));
      catalogues.set(storeId ?? "", catalogue);
    }
    return catalogue;
  }

  async function forStore(
    storeId: string | null,
    items: CostLineItem[],
    settings: Tables<"settings"> | null,
  ) {
    const displayCurrency = settings?.currency ?? "EUR";
    let q = supabase
      .from("orders")
      .select("currency")
      .eq("user_id", userId)
      .not("currency", "is", null);
    q = storeId
      ? q.eq("shopify_connection_id", storeId)
      : q.is("shopify_connection_id", null);
    const { data: lastOrder, error } = await q
      .order("processed_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    // No orders means no foreign-currency amount to convert for this store yet.
    const connection = storeId ? await supabase.from("shopify_connections").select("reporting_base_currency,eu_order_fee_enabled")
      .eq("user_id", userId).eq("id", storeId).maybeSingle() : null;
    if (connection?.error) throw connection.error;
    const base = connection?.data?.reporting_base_currency ?? lastOrder?.currency ?? displayCurrency;
    const fxContext = {
      storeCurrency: base,
      displayCurrency,
      overrideCurrency: settings?.fx_override_currency, override: settings?.fx_rate_override,
      required: true,
    };
    const storeToDisplay = await resolveFx(base, displayCurrency, fxContext);
    const currencyToBase = new Map<string, number>([[base.toUpperCase(), 1]]);
    for (const currency of currencies)
      currencyToBase.set(currency, await resolveFx(currency, base, fxContext));
    const variants = await selectAllIn<{
      shopify_variant_id: string;
      cost: number | null;
      variant_title: string | null;
    }>(
      supabase,
      "products",
      "shopify_variant_id,cost,variant_title",
      userId,
      "shopify_variant_id",
      items.flatMap((li) =>
        li.shopify_variant_id ? [li.shopify_variant_id] : [],
      ),
    );
    const costByVariant = new Map(
      variants
        .filter((v) => v.cost != null)
        .map((v) => [v.shopify_variant_id, Number(v.cost)]),
    );
    const config = buildOrderCostConfig(raw, {
      storeToDisplay,
      currencyToBase,
      costByVariant,
      fallbackCostPct: Number(settings?.default_product_cost_pct ?? 30),
    });
    config.euOrderFeeRate = connection?.data?.eu_order_fee_enabled
      ? await resolveFx("EUR", base, fxContext) : 0;
    if (raw.collectionProducts.length > 0) {
      config.packByVariant = new Map(
        variants.map((v) => [v.shopify_variant_id, packSize(v.variant_title)]),
      );
      const catalogue = await catalogueFor(storeId);
      const titleOf = new Map(catalogue.map((p) => [p.productId, p.title]));
      const matchTitle = buildCollectionMatcher(catalogue, config.collectionByProduct);
      config.autoCollectionFor = (productId, title) =>
        matchTitle(title ?? (productId ? titleOf.get(productId) : undefined));
    }
    if (storeId && supplierRows.some((row) => row.shopify_connection_id === storeId)) {
      const history = await historyFor(storeId);
      const quotes = buildQuantityQuotes(history.orders, history.items, quotedRows, {
        storeId, timezone: settings?.timezone ?? "UTC",
        toBase: (cost, currency) => costInBase(cost, currency, config),
        euFeeRate: config.euOrderFeeRate,
      });
      config.supplierBasketQuoteFor = quotes.basket;
      config.supplierProductQuoteFor = quotes.product;
      config.supplierUnitQuoteFor = quotes.unit;
      config.supplierFamilyGroupsFor = buildFamilyQuotes(history.orders, history.items, quotedRows, {
        storeId, timezone: settings?.timezone ?? "UTC",
        toBase: (cost, currency) => costInBase(cost, currency, config),
        euFeeRate: config.euOrderFeeRate,
        // Order titles also cover shops that only sync orders, without a catalogue.
        catalogue: [...await catalogueFor(storeId), ...history.items, ...items]
          .map(row => "productId" in row ? row : { productId: row.shopify_product_id!, title: row.title ?? null })
          .filter(row => row.productId),
      });
    }
    return config;
  }
  return { raw, supplierRows, supplierByOrder, forStore };
}
