import "server-only";
import { ORDER_EVIDENCE_COLUMNS } from "@/lib/shopify/order-evidence";
import { cache } from "react";
import { isPaidOrder } from "@/lib/shopify/paid-orders";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Tables } from "@/types/database";
import type {
  DateRange,
  MetricsSummary,
  ProductPerformance,
  CampaignPerformance,
} from "@/types";
import { summarize } from "@/lib/metrics";
import { resolveFx } from "@/lib/fx";
import { round2 } from "@/lib/profit";
import { selectAllByUser, selectAllIn } from "@/lib/supabase/paginate";
import {
  comparisonRanges,
  lastNDays,
  zonedRangeUtc,
  type ComparisonPeriod,
} from "@/lib/date";

import { loadCostData, supplierOrderKey } from "@/lib/cogs/data";
import { costOrder, allocateOrderCost } from "@/lib/cogs/order-cost";
import { ymdInTz } from "@/lib/date";
import { lineNetRevenue } from "@/lib/trackers/sales";

type DB = SupabaseClient<Database>;

export const getSettings = cache(async function getSettings(
  supabase: DB,
  userId: string,
): Promise<Tables<"settings"> | null> {
  const { data } = await supabase
    .from("settings")
    .select("*")
    .eq("user_id", userId)
    .single();
  return data;
});

/** Detect the store's native currency from its synced orders (e.g. "CZK").
 *  Pass `storeId` to read one store's currency; omit for any store's. */
export const getStoreCurrency = cache(async function getStoreCurrency(
  supabase: DB,
  userId: string,
  storeId?: string,
): Promise<string | null> {
  if (storeId) {
    const { data: connection } = await supabase.from("shopify_connections").select("reporting_base_currency")
      .eq("user_id", userId).eq("id", storeId).maybeSingle();
    if (connection?.reporting_base_currency) return connection.reporting_base_currency;
  }
  let query = supabase
    .from("orders")
    .select("currency")
    .eq("user_id", userId)
    .not("currency", "is", null);
  if (storeId) query = query.eq("shopify_connection_id", storeId);
  const { data } = await query
    .order("processed_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data?.currency ?? null;
});

/**
 * Resolve the FX multiplier (store currency → display currency) automatically.
 * Returns 1 when currencies match or the store currency is unknown.
 */
export async function resolveFxRate(
  supabase: DB,
  userId: string,
  displayCurrency: string,
  storeId?: string,
): Promise<number> {
  const [store, { data: s }] = await Promise.all([
    getStoreCurrency(supabase, userId, storeId),
    supabase.from("settings").select("*").eq("user_id", userId).maybeSingle(),
  ]);
  return resolveFx(store, displayCurrency, {
    storeCurrency: store,
    displayCurrency,
    overrideCurrency: s?.fx_override_currency, override: s?.fx_rate_override,
  });
}

export async function metricsRows(
  supabase: DB,
  userId: string,
  range: DateRange,
  storeId?: string | string[],
): Promise<Tables<"daily_metrics">[]> {
  // No storeId → every store's rows (several per day); callers sum them for the
  // "all stores" view. With storeId → just that store's one-row-per-day series.
  return selectAllByUser<Tables<"daily_metrics">>(
    supabase,
    "daily_metrics",
    "*",
    userId,
    (q) => {
      let query = q.gte("date", range.from).lte("date", range.to);
      if (Array.isArray(storeId)) query = query.in("shopify_connection_id", storeId);
      else if (storeId) query = query.eq("shopify_connection_id", storeId);
      return query.order("date", { ascending: true });
    },
  );
}

export interface PeriodComparison {
  current: MetricsSummary;
  previous: MetricsSummary;
}

/**
 * base→display FX rate for EACH of the user's stores. daily_metrics amounts are
 * stored in each store's OWN base currency (a user can run e.g. a EUR store and
 * a HUF store at once), so every read converts per store with its own rate
 * BEFORE aggregating. A single blended rate misconverts the mix — that was the
 * "all stores" bug. Build this once per request and pass it down.
 */
export async function getStoreFxRates(
  supabase: DB,
  userId: string,
  displayCurrency: string,
  override?: number | null,
  required = false,
  overrideCurrency = displayCurrency,
): Promise<Map<string, number>> {
  const stores = await getShopifyConnections(supabase, userId);
  const { data: fxSettings } = await supabase.from("settings").select("fx_override_currency").eq("user_id", userId).maybeSingle();
  // Independent reads used to form a waterfall: two network waits per store.
  // Preserve store ordering and all FX rules, but resolve stores concurrently.
  const entries = await Promise.all(stores.map(async (s): Promise<[string, number]> => {
    const cur = await getStoreCurrency(supabase, userId, s.id);
    return [
      s.id,
      await resolveFx(cur ?? displayCurrency, displayCurrency, {
        storeCurrency: cur,
        displayCurrency: overrideCurrency,
        override, overrideCurrency: fxSettings?.fx_override_currency ?? null,
        required,
      }),
    ];
  }));
  return new Map(entries);
}

/** Scale a row's monetary fields to the display currency by its store's rate
 *  (ratios + counts are FX-invariant and stay put). */
export function scaleRow(
  r: Tables<"daily_metrics">,
  rate: number,
): Tables<"daily_metrics"> {
  if (rate === 1) return r;
  return {
    ...r,
    // Round the final period total, not every daily conversion.
    revenue: Number(r.revenue) * rate,
    gross_revenue: Number(r.gross_revenue) * rate,
    refunds: Number(r.refunds) * rate,
    ad_spend: Number(r.ad_spend) * rate,
    ad_spend_meta: Number(r.ad_spend_meta) * rate,
    ad_spend_google: Number(r.ad_spend_google) * rate,
    product_cost: Number(r.product_cost) * rate,
    eu_order_fees: Number(r.eu_order_fees ?? 0) * rate,
    shipping_cost: Number(r.shipping_cost) * rate,
    payment_fees: Number(r.payment_fees) * rate,
    payment_adjustment: Number(r.payment_adjustment ?? 0) * rate,
    profit: Number(r.profit) * rate,
  };
}

/** Convert rows to the display currency using each row's store rate. */
function toDisplayRows(
  rows: Tables<"daily_metrics">[],
  rates: Map<string, number>,
): Tables<"daily_metrics">[] {
  return rows.map((r) =>
    scaleRow(r, rates.get(r.shopify_connection_id ?? "") ?? 1),
  );
}

export async function getComparison(
  supabase: DB,
  userId: string,
  period: ComparisonPeriod,
  timezone: string,
  rates: Map<string, number>,
  storeId?: string,
): Promise<PeriodComparison> {
  const { current, previous } = comparisonRanges(period, timezone);
  return getRangeComparison(
    supabase,
    userId,
    current,
    previous,
    rates,
    storeId,
  );
}

/** Summarise current + previous for arbitrary explicit ranges. Pass `storeId`
 *  for one store; omit for all stores combined. Each row is converted to the
 *  display currency by its own store's rate, then summed. */
export async function getRangeComparison(
  supabase: DB,
  userId: string,
  current: DateRange,
  previous: DateRange,
  rates: Map<string, number>,
  storeId?: string,
): Promise<PeriodComparison> {
  const [cur, prev] = await Promise.all([
    metricsRows(supabase, userId, current, storeId),
    metricsRows(supabase, userId, previous, storeId),
  ]);
  return {
    current: summarize(toDisplayRows(cur, rates)),
    previous: summarize(toDisplayRows(prev, rates)),
  };
}

export interface DailyPoint {
  date: string;
  revenue: number;
  adSpend: number;
  profit: number;
  roas: number;
  orders: number;
}

export async function getDailySeries(
  supabase: DB,
  userId: string,
  days: number,
  timezone: string,
  rates: Map<string, number>,
  storeId?: string,
): Promise<DailyPoint[]> {
  const rows = await metricsRows(
    supabase,
    userId,
    lastNDays(days, timezone),
    storeId,
  );
  // Convert each row to the display currency by its store's rate, then sum rows
  // sharing a date (one per store when no store filter is applied).
  const byDate = new Map<
    string,
    { revenue: number; ad_spend: number; profit: number; orders_count: number }
  >();
  for (const r of rows) {
    const rate = rates.get(r.shopify_connection_id ?? "") ?? 1;
    const e = byDate.get(r.date) ?? {
      revenue: 0,
      ad_spend: 0,
      profit: 0,
      orders_count: 0,
    };
    e.revenue += Number(r.revenue) * rate;
    e.ad_spend += Number(r.ad_spend) * rate;
    e.profit += Number(r.profit) * rate;
    e.orders_count += Number(r.orders_count);
    byDate.set(r.date, e);
  }
  // Fill gaps so the chart has a continuous axis.
  const range = lastNDays(days, timezone);
  const out: DailyPoint[] = [];
  const cursor = new Date(`${range.from}T00:00:00Z`);
  const end = new Date(`${range.to}T00:00:00Z`);
  while (cursor <= end) {
    const ymd = cursor.toISOString().slice(0, 10);
    const r = byDate.get(ymd);
    out.push({
      date: ymd,
      // Already in display currency (converted per store above).
      revenue: round2(Number(r?.revenue ?? 0)),
      adSpend: round2(Number(r?.ad_spend ?? 0)),
      profit: round2(Number(r?.profit ?? 0)),
      // ROAS = real: net revenue ÷ ad spend (ratio, FX-invariant).
      roas:
        Number(r?.ad_spend ?? 0) > 0
          ? Number(r?.revenue ?? 0) / Number(r?.ad_spend ?? 0)
          : 0,
      orders: Number(r?.orders_count ?? 0),
    });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Products                                                            */
/* ------------------------------------------------------------------ */

export type ProductSort = "best" | "profit" | "worst";

export async function getProductPerformance(
  supabase: DB,
  userId: string,
  range: DateRange,
  sort: ProductSort,
  timezone: string,
): Promise<ProductPerformance[]> {
  const { startUtc, endUtc } = zonedRangeUtc(range, timezone);
  const [orders, settings, costData] = await Promise.all([
    selectAllByUser<Tables<"orders">>(
      supabase,
      "orders",
      `id,country,order_number,shopify_connection_id,processed_at,test,cancelled_at,financial_status,total_price,${ORDER_EVIDENCE_COLUMNS}`,
      userId,
      (q) => q.gte("processed_at", startUtc).lt("processed_at", endUtc),
    ),
    getSettings(supabase, userId),
    loadCostData(supabase, userId),
  ]);
  const valid = orders.filter(isPaidOrder);
  const lines = await selectAllIn<Tables<"order_line_items">>(
    supabase,
    "order_line_items",
    "order_id,shopify_product_id,shopify_variant_id,title,sku,quantity,current_quantity,price,total_discount,unit_cost",
    userId,
    "order_id",
    valid.map((o) => o.id),
  );
  const products = await selectAllIn<Tables<"products">>(
    supabase,
    "products",
    "shopify_variant_id,title,image_url",
    userId,
    "shopify_variant_id",
    lines.flatMap((l) => (l.shopify_variant_id ? [l.shopify_variant_id] : [])),
  );
  const productMeta = new Map(products.map((p) => [p.shopify_variant_id, p]));
  const byOrder = new Map<string, typeof lines>();
  for (const li of lines)
    byOrder.set(li.order_id, [...(byOrder.get(li.order_id) ?? []), li]);
  const configs = new Map();
  for (const sid of new Set(valid.map((o) => o.shopify_connection_id))) {
    const ids = new Set(
      valid.filter((o) => o.shopify_connection_id === sid).map((o) => o.id),
    );
    configs.set(
      sid,
      await costData.forStore(
        sid,
        lines.filter((li) => ids.has(li.order_id)),
        settings,
      ),
    );
  }
  const agg = new Map<string, ProductPerformance>();
  for (const o of valid) {
    const items = byOrder.get(o.id) ?? [];
    const cfg = configs.get(o.shopify_connection_id)!;
    const priced = costOrder(
      items,
      ymdInTz(new Date(o.processed_at), timezone),
      {
        ...cfg,
        destinationCountry: o.country,
        supplierCost: costData.supplierByOrder.get(
          supplierOrderKey(o.shopify_connection_id, o.order_number),
        ),
      },
    );
    const allocated = allocateOrderCost(items, priced);
    const allocatedFees = allocateOrderCost(items, { ...priced, cost: priced.euOrderFee ?? 0 });
    for (const [i, li] of items.entries()) {
      const qty = Math.max(0, Number(li.current_quantity ?? li.quantity));
      if (qty === 0 && allocated[i] === 0) continue;
      const key =
        o.shopify_connection_id + ":" + (li.shopify_variant_id ?? li.title);
      const meta = productMeta.get(li.shopify_variant_id ?? "");
      const p = agg.get(key) ?? {
        productId: li.shopify_product_id ?? "",
        variantId: li.shopify_variant_id ?? "",
        title: meta?.title ?? li.title ?? "Produto",
        sku: li.sku,
        imageUrl: meta?.image_url ?? null,
        unitsSold: 0,
        revenue: 0,
        cost: 0,
        profit: 0,
        margin: 0,
      };
      p.unitsSold += qty;
      p.revenue += lineNetRevenue(li) * cfg.storeToDisplay;
      p.cost += allocated[i] * cfg.storeToDisplay;
      p.euOrderFees = (p.euOrderFees ?? 0) + allocatedFees[i] * cfg.storeToDisplay;
      agg.set(key, p);
    }
  }
  const rows = [...agg.values()].map((p) => ({
    ...p,
    revenue: round2(p.revenue),
    cost: round2(p.cost - (p.euOrderFees ?? 0)),
    euOrderFees: round2(p.euOrderFees ?? 0),
    profit: round2(p.revenue - p.cost),
    margin: p.revenue > 0 ? (p.revenue - p.cost) / p.revenue : 0,
  }));

  rows.sort((a, b) => {
    if (sort === "best") return b.unitsSold - a.unitsSold;
    if (sort === "worst") return a.profit - b.profit;
    return b.profit - a.profit; // "profit"
  });

  return rows.slice(0, 200);
}

/* ------------------------------------------------------------------ */
/* Campaigns                                                           */
/* ------------------------------------------------------------------ */

export async function getCampaignPerformance(
  supabase: DB,
  userId: string,
  range: DateRange,
  search?: string,
  fxRate = 1,
  table: "campaigns" | "google_campaigns" = "campaigns",
): Promise<CampaignPerformance[]> {
  // Each campaign contributes one row per day, including zero-spend days.
  // Monthly views can exceed PostgREST's 1,000-row limit even in small accounts.
  // Read every page before aggregating, and surface failures instead of totals
  // that look complete but omit part of the selected period.
  const data = await selectAllByUser<Pick<Tables<"campaigns">,
    "campaign_id" | "campaign_name" | "spend" | "impressions" | "clicks" | "purchases" | "purchase_value"
  >>(supabase, table,
    "campaign_id,campaign_name,spend,impressions,clicks,purchases,purchase_value", userId,
    (q) => {
      q = q.gte("date", range.from).lte("date", range.to);
      if (search?.trim()) q = q.ilike("campaign_name", `%${search.trim()}%`);
      // Script account totals enter the dashboard independently as expenses;
      // their campaign details are shown in Finance/Google.
      if (table === "google_campaigns") q = q.not("google_connection_id", "is", null);
      return q;
    });

  const agg = new Map<string, CampaignPerformance & { _imp: number }>();
  for (const c of data ?? []) {
    const key = c.campaign_id;
    const existing =
      agg.get(key) ??
      ({
        campaignId: key,
        name: c.campaign_name ?? key,
        spend: 0,
        impressions: 0,
        clicks: 0,
        ctr: 0,
        cpm: 0,
        cpc: 0,
        cpa: 0,
        purchases: 0,
        revenue: 0,
        profit: 0,
        roas: 0,
        _imp: 0,
      } as CampaignPerformance & { _imp: number });
    existing.spend += Number(c.spend);
    existing.impressions += Number(c.impressions);
    existing.clicks += Number(c.clicks);
    existing.purchases += Number(c.purchases);
    existing.revenue += Number(c.purchase_value);
    agg.set(key, existing);
  }

  const rows = [...agg.values()].map((c) => {
    const spend = c.spend;
    const revenue = c.revenue;
    // Ratios are FX-invariant; compute from raw amounts.
    c.ctr = c.impressions > 0 ? (c.clicks / c.impressions) * 100 : 0;
    c.roas = spend > 0 ? revenue / spend : 0;
    const cpm = c.impressions > 0 ? (spend / c.impressions) * 1000 : 0;
    const cpc = c.clicks > 0 ? spend / c.clicks : 0;
    const cpa = c.purchases > 0 ? spend / c.purchases : 0;
    // Monetary fields scaled to the display currency.
    c.spend = round2(spend * fxRate);
    c.revenue = round2(revenue * fxRate);
    c.cpm = round2(cpm * fxRate);
    c.cpc = round2(cpc * fxRate);
    c.cpa = round2(cpa * fxRate);
    c.profit = round2((revenue - spend) * fxRate); // ad contribution
    return c;
  });

  rows.sort((a, b) => b.spend - a.spend);
  return rows;
}

/* ------------------------------------------------------------------ */
/* Connections                                                         */
/* ------------------------------------------------------------------ */

/** Shared by the persistent layout and page readers, scoped to one render. */
export const getShopifyConnections = cache(async (supabase: DB, userId: string) => {
  const { data } = await supabase.from("shopify_connections").select("*")
    .eq("user_id", userId).order("created_at", { ascending: true });
  return data ?? [];
});

export async function getConnections(supabase: DB, userId: string) {
  const [shopify, meta, google] =
    await Promise.all([
      getShopifyConnections(supabase, userId),
      supabase
        .from("meta_connections")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: true }),
      supabase
        .from("google_connections")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: true }),
    ]);
  const unavailableAdPlatforms: ("Meta" | "Google")[] = [];
  if (meta.error) unavailableAdPlatforms.push("Meta");
  if (google.error) unavailableAdPlatforms.push("Google");
  return { shopify, meta: meta.data ?? [], google: google.data ?? [], unavailableAdPlatforms };
}

/* ------------------------------------------------------------------ */
/* COGS                                                                */
/* ------------------------------------------------------------------ */

export interface CogsProduct {
  productId: string;
  storeId: string | null; // which Shopify store this product belongs to
  title: string;
  sku: string | null;
  imageUrl: string | null;
  price: number; // representative selling price in display currency
  cost: number | null; // current (latest effective) cost in display currency
  costSource: string;
  costHistory: { effectiveFrom: string; cost: number; source?: string }[]; // dated costs, ascending, in display currency
  tiers: { minQty: number; total: number }[]; // quantity tiers (TOTAL for minQty units), display currency
  collectionId: string | null; // COGS collection this product belongs to, if any
  variantCount: number;
  sold: boolean; // has at least one order line item
}

/** A COGS collection: products that share one bundle-pricing table. */
export interface CogsCollection {
  id: string;
  name: string;
  baseUnitCost: number; // per-unit cost for members (display currency)
  productIds: string[];
  tiers: { minQty: number; total: number }[]; // combined-qty totals, display currency
}

/** Fetch that tolerates a not-yet-migrated DB (returns [] instead of throwing). */
async function safeRows<T>(
  run: PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  try {
    const { data, error } = await run;
    return error ? [] : (data ?? []);
  } catch {
    return [];
  }
}

/**
 * Products for the COGS editor — grouped by product (one row per product, not
 * per variant). Price/cost converted to the display currency.
 */
export async function getProductsForCogs(
  supabase: DB,
  userId: string,
  storeRates: Map<string, number>,
  storeId?: string,
): Promise<CogsProduct[]> {
  const [prods, soldLines, manual, tierRows, memberRows, settings] =
    await Promise.all([
      selectAllByUser<{
        shopify_product_id: string;
        shopify_connection_id: string | null;
        title: string | null;
        sku: string | null;
        price: number;
        cost: number | null;
        image_url: string | null;
      }>(
        supabase,
        "products",
        "shopify_product_id, shopify_connection_id, title, sku, price, cost, image_url",
        userId,
      ),
      // Embed each line item's order so a sold-only product (no catalogue — e.g.
      // a store without read_products) can still be attributed to its store.
      selectAllByUser<{
        shopify_product_id: string | null;
        title: string | null;
        sku: string | null;
        price: number;
        orders: { shopify_connection_id: string | null } | null;
      }>(
        supabase,
        "order_line_items",
        "shopify_product_id, title, sku, price, orders(shopify_connection_id)",
        userId,
        (q) => q.not("shopify_product_id", "is", null),
      ),
      selectAllByUser<Tables<"product_costs">>(
        supabase,
        "product_costs",
        "shopify_product_id,cost,effective_from,currency,source",
        userId,
      ),
      safeRows<{
        shopify_product_id: string;
        min_qty: number;
        total_cost: number;
        currency: string | null;
      }>(
        supabase
          .from("product_cost_tiers")
          .select("shopify_product_id, min_qty, total_cost, currency")
          .eq("user_id", userId),
      ),
      // Paginated: a type-wide collection easily has more than 1,000 products.
      selectAllByUser<{ shopify_product_id: string; collection_id: string }>(
        supabase,
        "cogs_collection_products",
        "shopify_product_id,collection_id",
        userId,
      ).catch(() => []),
      getSettings(supabase, userId),
    ]);

  // product -> store, from the catalogue (has the store id) or, for a sold-only
  // product, from its order's store. Lets us both filter by store and pick the
  // RIGHT FX rate per product — using a single blended rate crushed a €28 EUR
  // product to ~€0.10 when the rate resolved was HUF→EUR.
  const productStore = new Map<string, string | null>();
  for (const p of prods ?? [])
    if (!productStore.has(p.shopify_product_id))
      productStore.set(p.shopify_product_id, p.shopify_connection_id);
  for (const li of soldLines ?? []) {
    const id = li.shopify_product_id as string;
    if (!productStore.get(id) && li.orders?.shopify_connection_id)
      productStore.set(id, li.orders.shopify_connection_id);
  }
  /** base→display rate for the store a product belongs to (1 if unknown). */
  const rateOf = (productId: string): number =>
    storeRates.get(productStore.get(productId) ?? "") ?? 1;

  // Effective-dated manual costs, ascending by date, converted to the display
  // currency. A cost stored in the display currency (currency != null) is shown
  // EXACTLY as entered; a legacy base-currency cost (currency == null) is scaled
  // by that product's own store rate.
  const toDisplay = (
    cost: number,
    currency: string | null,
    productId: string,
  ): number =>
    currency == null ? round2(cost * rateOf(productId)) : round2(cost);
  const manualByProduct = new Map<
    string,
    { effectiveFrom: string; cost: number; source?: string }[]
  >();
  for (const m of manual ?? []) {
    const list = manualByProduct.get(m.shopify_product_id) ?? [];
    list.push({
      effectiveFrom: m.effective_from,
      cost: toDisplay(Number(m.cost), m.currency, m.shopify_product_id),
      source: m.source,
    });
    manualByProduct.set(m.shopify_product_id, list);
  }
  for (const list of manualByProduct.values())
    list.sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));

  // Quantity tiers per product (display currency), ascending by min_qty.
  const tiersByProduct = new Map<string, { minQty: number; total: number }[]>();
  for (const t of tierRows) {
    const list = tiersByProduct.get(t.shopify_product_id) ?? [];
    list.push({
      minQty: t.min_qty,
      total: toDisplay(Number(t.total_cost), t.currency, t.shopify_product_id),
    });
    tiersByProduct.set(t.shopify_product_id, list);
  }
  for (const list of tiersByProduct.values())
    list.sort((a, b) => a.minQty - b.minQty);

  // Which collection each product belongs to (if any).
  const collectionByProduct = new Map<string, string>();
  for (const m of memberRows)
    collectionByProduct.set(m.shopify_product_id, m.collection_id);

  interface Agg {
    productId: string;
    title: string;
    sku: string | null;
    imageUrl: string | null;
    priceStore: number;
    shopifyCostStore: number | null;
    variantCount: number;
    sold: boolean;
  }
  const byProduct = new Map<string, Agg>();

  // From the synced catalog (image, variants, Shopify cost).
  for (const p of prods ?? []) {
    const id = p.shopify_product_id;
    const ex = byProduct.get(id);
    if (!ex) {
      byProduct.set(id, {
        productId: id,
        title: p.title ?? "Sem nome",
        sku: p.sku,
        imageUrl: p.image_url,
        priceStore: Number(p.price),
        shopifyCostStore: p.cost != null ? Number(p.cost) : null,
        variantCount: 1,
        sold: false,
      });
    } else {
      ex.variantCount += 1;
      // Represent the product by its HIGHEST-priced variant, not the first one:
      // print-on-demand / dropship products often have a €0.10 "base" variant
      // first, which made the margin read as −10900%.
      ex.priceStore = Math.max(ex.priceStore, Number(p.price));
      if (ex.shopifyCostStore == null && p.cost != null) {
        ex.shopifyCostStore = Number(p.cost);
      }
    }
  }

  // From orders — include any sold product, even if not in the catalog.
  for (const li of soldLines ?? []) {
    const id = li.shopify_product_id as string;
    const ex = byProduct.get(id);
    if (!ex) {
      byProduct.set(id, {
        productId: id,
        title: li.title ?? "Produto vendido",
        sku: li.sku,
        imageUrl: null,
        priceStore: Number(li.price),
        shopifyCostStore: null,
        variantCount: 1,
        sold: true,
      });
    } else {
      ex.sold = true;
      // The price a customer actually PAID is the real selling price — prefer it
      // over a €0.10 catalogue placeholder.
      ex.priceStore = Math.max(ex.priceStore, Number(li.price));
    }
  }

  const result = [...byProduct.values()]
    // When a store is selected, show only its products.
    .filter((g) => !storeId || productStore.get(g.productId) === storeId)
    .map((g) => {
      const rate = rateOf(g.productId);
      const history = manualByProduct.get(g.productId) ?? [];
      // Current cost = the most recent effective manual entry, shown exactly.
      const today = ymdInTz(new Date(), settings?.timezone ?? "UTC");
      const current =
        history.filter((h) => h.effectiveFrom <= today).at(-1) ?? null;
      const cost =
        current != null
          ? current.cost
          : g.shopifyCostStore == null
            ? null
            : round2(g.shopifyCostStore * rate);
      return {
        productId: g.productId,
        storeId: productStore.get(g.productId) ?? null,
        title: g.title,
        sku: g.sku,
        imageUrl: g.imageUrl,
        price: round2(g.priceStore * rate),
        cost,
        costSource: current != null ? (current.source ?? "manual") : "shopify",
        costHistory: history,
        tiers: tiersByProduct.get(g.productId) ?? [],
        collectionId: collectionByProduct.get(g.productId) ?? null,
        variantCount: g.variantCount,
        sold: g.sold,
      };
    });

  result.sort((a, b) => a.title.localeCompare(b.title));
  return result;
}

/**
 * COGS collections with their members + bundle tiers, amounts in the display
 * currency. Tolerates a not-yet-migrated DB (returns []).
 */
export async function getCogsCollections(
  supabase: DB,
  userId: string,
  storeToDisplay: number,
): Promise<CogsCollection[]> {
  const [cols, members, tiers] = await Promise.all([
    safeRows<{
      id: string;
      name: string;
      base_unit_cost: number;
      currency: string | null;
    }>(
      supabase
        .from("cogs_collections")
        .select("id, name, base_unit_cost, currency")
        .eq("user_id", userId),
    ),
    selectAllByUser<{ collection_id: string; shopify_product_id: string }>(
      supabase,
      "cogs_collection_products",
      "collection_id,shopify_product_id",
      userId,
    ).catch(() => []),
    safeRows<{
      collection_id: string;
      min_qty: number;
      total_cost: number;
      currency: string | null;
    }>(
      supabase
        .from("cogs_collection_tiers")
        .select("collection_id, min_qty, total_cost, currency")
        .eq("user_id", userId),
    ),
  ]);

  const toDisplay = (cost: number, currency: string | null): number =>
    currency == null ? round2(cost * storeToDisplay) : round2(cost);

  const membersByCol = new Map<string, string[]>();
  for (const m of members) {
    const list = membersByCol.get(m.collection_id) ?? [];
    list.push(m.shopify_product_id);
    membersByCol.set(m.collection_id, list);
  }
  const tiersByCol = new Map<string, { minQty: number; total: number }[]>();
  for (const t of tiers) {
    const list = tiersByCol.get(t.collection_id) ?? [];
    list.push({
      minQty: t.min_qty,
      total: toDisplay(Number(t.total_cost), t.currency),
    });
    tiersByCol.set(t.collection_id, list);
  }
  for (const list of tiersByCol.values())
    list.sort((a, b) => a.minQty - b.minQty);

  return cols
    .map((c) => ({
      id: c.id,
      name: c.name,
      baseUnitCost: toDisplay(Number(c.base_unit_cost), c.currency),
      productIds: membersByCol.get(c.id) ?? [],
      tiers: tiersByCol.get(c.id) ?? [],
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
