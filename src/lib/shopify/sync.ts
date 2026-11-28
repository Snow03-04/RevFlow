import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Tables, TablesInsert } from "@/types/database";
import { shopifyPaginate, shopifyGet } from "@/lib/shopify/client";
import { selectAllByUser, selectAllIn } from "@/lib/supabase/paginate";
import { fetchPaidPortion, type PaidPortion } from "@/lib/shopify/paid-portion";
import { orderAccountingKey } from "./order-changes";
import { ORDER_EVIDENCE_COLUMNS } from "./order-evidence";
import { readUpsellHistory, type UpsellHistory } from "@/lib/live/upsell-history";

type DB = SupabaseClient<Database>;

export interface ShopifyCtx {
  supabase: DB;
  userId: string;
  connectionId: string; // which shopify_connections row (store) this sync is for
  shop: string;
  token: string; // already decrypted
  lastSuccessfulSync?: string | null;
}

/* ------------------------------------------------------------------ */
/* Products + cost                                                     */
/* ------------------------------------------------------------------ */

export async function syncShopifyProducts(ctx: ShopifyCtx, page?: { status: string; cursor?: string; next: (cursor: string | null) => void }): Promise<number> {
  const { supabase, userId, connectionId, shop, token } = ctx;

  type Row = TablesInsert<"products"> & { _inv: number | null };
  const rows: Row[] = [];
  const seenVariants = new Set<string>();

  // Shopify's product list defaults to active products only — iterate every
  // status so drafts and archived products are imported too.
  async function* productPages() {
    if (page) {
      const params: Record<string, string | number> = { limit: 40 };
      if (page.cursor) params.page_info = page.cursor;
      else Object.assign(params, { published_status: "any", status: page.status });
      const result = await shopifyGet(shop, token, "products", params);
      page.next(result.nextPageInfo);
      yield result.data.products;
      return;
    }
    for (const status of ["active", "draft", "archived"]) {
      yield* shopifyPaginate<any>(shop, token, "products", "products", { limit: 250, published_status: "any", status });
    }
  }
  for await (const products of productPages()) {
    for (const p of products) {
      const image = p.image?.src ?? p.images?.[0]?.src ?? null;
      for (const v of p.variants ?? []) {
        const variantId = String(v.id);
        if (seenVariants.has(variantId)) continue;
        seenVariants.add(variantId);
        rows.push({
          user_id: userId,
          shopify_connection_id: connectionId,
          shopify_product_id: String(p.id),
          shopify_variant_id: variantId,
          title: p.title ?? null,
          variant_title: v.title === "Default Title" ? null : v.title,
          sku: v.sku || null,
          price: Number(v.price ?? 0),
          image_url: image,
          currency: null,
          cost_source: "shopify",
          handle: p.handle ?? null,
          _inv: v.inventory_item_id ?? null,
        });
      }
    }
  }

  // Look up unit cost from inventory items (batched, 100 ids per call).
  const invIds = [
    ...new Set(rows.map((r) => r._inv).filter((x): x is number => x != null)),
  ];
  const costByInv = new Map<number, number>();
  for (let i = 0; i < invIds.length; i += 100) {
    const ids = invIds.slice(i, i + 100).join(",");
    try {
      const { data } = await shopifyGet<{ inventory_items: any[] }>(
        shop,
        token,
        "inventory_items",
        { ids, limit: 100 },
      );
      for (const item of data.inventory_items ?? []) {
        if (item.cost != null) costByInv.set(item.id, Number(item.cost));
      }
    } catch {
      // Non-fatal: a failed cost batch must not block the product import.
    }
  }

  // Preserve any manual cost overrides the merchant has set.
  const existing = await selectAllIn<{
    shopify_variant_id: string;
    cost: number | null;
    cost_source: string;
  }>(supabase, "products", "shopify_variant_id, cost, cost_source", userId,
    "shopify_variant_id", rows.map(r => r.shopify_variant_id), q => q.eq("cost_source", "manual"));
  const manual = new Map(
    existing
      .filter((e) => e.cost_source === "manual")
      .map((e) => [e.shopify_variant_id, Number(e.cost)]),
  );

  const upserts: TablesInsert<"products">[] = rows.map((r) => {
    const { _inv, ...rest } = r;
    const manualCost = manual.get(r.shopify_variant_id);
    return {
      ...rest,
      cost: manualCost ?? (_inv != null ? (costByInv.get(_inv) ?? null) : null),
      cost_source: manualCost != null ? "manual" : "shopify",
    };
  });

  for (let i = 0; i < upserts.length; i += 500) {
    const batch = upserts.slice(i, i + 500);
    let { error } = await supabase
      .from("products")
      .upsert(batch, { onConflict: "user_id,shopify_variant_id" });
    // Gracefully handle migration 0011 (handle column) not being applied yet.
    if (error && /handle/i.test(error.message)) {
      const stripped = batch.map((r) => {
        const copy = { ...r };
        delete copy.handle;
        return copy;
      });
      ({ error } = await supabase
        .from("products")
        .upsert(stripped, { onConflict: "user_id,shopify_variant_id" }));
    }
    if (error) throw error;
  }

  return upserts.length;
}

/* ------------------------------------------------------------------ */
/* Orders + line items                                                 */
/* ------------------------------------------------------------------ */

/** Did this refund record actually move money back to the customer? */
function movedMoney(refund: any): boolean {
  const txns = refund.transactions;
  // Payload without `transactions` — assume a real refund; refundTotal handles it.
  if (!Array.isArray(txns)) return true;
  return txns.some(
    (t: any) =>
      t.kind === "refund" &&
      (t.status === "success" || !t.status) &&
      Number(t.amount ?? 0) > 0,
  );
}

/**
 * Value removed from an order by an EDIT rather than a refund.
 *
 * Shopify records an order edit as a refund that carries `refund_line_items`
 * but NO money transaction (nothing was paid back — the customer just swapped a
 * size). Those lines still sit in the original `subtotal_price` / `total_price`,
 * so their value has to come off the order's revenue. Genuine refunds are
 * skipped here: they move money and are already subtracted via `refundTotal`.
 */
function editReduction(order: any): number {
  let total = 0;
  for (const r of order.refunds ?? []) {
    if (movedMoney(r)) continue; // a real refund, not an edit
    for (const li of r.refund_line_items ?? []) {
      total += Number(li.subtotal ?? li.subtotal_set?.shop_money?.amount ?? 0);
    }
  }
  return total;
}

function refundTotal(order: any): number {
  let total = 0;
  for (const r of order.refunds ?? []) {
    const txns = r.transactions;
    // ACTUAL money returned is the source of truth: sum the successful refund
    // transactions. This is what makes an order EDIT / even product swap count as
    // ZERO refund — Shopify records a refund with `refund_line_items` for the
    // removed product but with NO refund transaction (no money moved), so an
    // empty transactions array correctly contributes 0. Only when the payload
    // omits `transactions` entirely (not present) do we fall back to the
    // line-item + adjustment values as a last resort.
    if (Array.isArray(txns)) {
      for (const t of txns) {
        if (t.kind === "refund" && (t.status === "success" || !t.status)) {
          total += Number(t.amount ?? 0);
        }
      }
    } else {
      for (const li of r.refund_line_items ?? []) {
        total += Number(
          li.subtotal ?? li.subtotal_set?.shop_money?.amount ?? 0,
        );
      }
      for (const adj of r.order_adjustments ?? []) {
        total += Math.abs(Number(adj.amount ?? 0));
      }
    }
  }
  return total;
}

/**
 * Full discount on a line item = order-level discount allocations (codes /
 * automatic discounts) when present, else the line-level total_discount. Lets
 * us compute the NET revenue (what the merchant actually received).
 */
function lineDiscount(li: any): number {
  const alloc = (li.discount_allocations ?? []).reduce(
    (s: number, d: any) => s + Number(d.amount ?? 0),
    0,
  );
  return alloc > 0 ? alloc : Number(li.total_discount ?? 0);
}

/**
 * What the live globe shows of an order: the town it ships to, coordinates
 * rounded to about a kilometre and the first product's name. Never the street
 * address or the customer. Kept in `raw` so the live view needs no extra read.
 */
export function liveSummary(o: any): { city: string | null; lat: number | null; lng: number | null; item: string | null; lines: number; units: number } {
  const address = o.shipping_address ?? o.billing_address ?? null;
  const coordinate = (value: unknown) => {
    const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
  };
  const lines: any[] = Array.isArray(o.line_items) ? o.line_items : [];
  const lat = coordinate(address?.latitude), lng = coordinate(address?.longitude);
  return {
    city: typeof address?.city === "string" && address.city.trim() ? address.city.trim().slice(0, 60) : null,
    lat: lat != null && lng != null ? lat : null,
    lng: lat != null && lng != null ? lng : null,
    item: typeof lines[0]?.title === "string" ? lines[0].title.slice(0, 90) : null,
    lines: lines.length,
    units: lines.reduce((sum, line) => sum + Math.max(0, Number(line.current_quantity ?? line.quantity) || 0), 0),
  };
}

export function mapOrder(
  userId: string,
  connectionId: string,
  o: any,
  paidPortion: PaidPortion | null = null,
): TablesInsert<"orders"> {
  const country =
    o.shipping_address?.country_code ??
    o.billing_address?.country_code ??
    o.customer?.default_address?.country_code ??
    null;
  return {
    user_id: userId,
    shopify_connection_id: connectionId,
    shopify_order_id: String(o.id),
    order_number: o.name ?? (o.order_number ? `#${o.order_number}` : null),
    processed_at: o.processed_at ?? o.created_at,
    currency: o.currency ?? null,
    financial_status: o.financial_status ?? null,
    fulfillment_status: o.fulfillment_status ?? null,
    // `subtotal_price` / `total_price` are the ORIGINAL amounts: after an order
    // EDIT (e.g. a size swap — two lines removed, two added) they still include
    // the removed lines, which overstates revenue. Subtract only what edits took
    // out. The `current_*` fields aren't used here because they also net out
    // returns/refunds, which the profit model already subtracts separately —
    // using them would count a refund twice.
    subtotal_price: paidPortion?.subtotal ?? Number(o.subtotal_price ?? 0) - editReduction(o),
    total_price: paidPortion?.captured ?? Number(o.total_price ?? 0) - editReduction(o),
    total_discounts: paidPortion?.discounts ?? Number(o.total_discounts ?? 0),
    total_tax: paidPortion?.tax ?? Number(o.total_tax ?? 0),
    total_shipping: paidPortion?.shipping ?? Number(o.total_shipping_price_set?.shop_money?.amount ?? 0),
    total_refunded: refundTotal(o),
    // Keep Shopify's financial status. These columns are accounting amounts,
    // as with edits above; retain the complete order value and payment proof.
    // Always clear the proof on subsequent paid/refunded/unresolved updates.
    raw: { updated_at: o.updated_at ?? null, payment_gateway_names: o.payment_gateway_names ?? [],
      live: liveSummary(o),
      ...(paidPortion ? { revflow_paid_portion: {
      version: 1, captured: paidPortion.captured, currency: o.currency,
      order_total: Number(o.total_price), outstanding: Number(o.total_outstanding),
      lines: paidPortion.lines,
    } } : {}) },
    customer_id: o.customer?.id ? String(o.customer.id) : null,
    customer_email: o.email ?? o.customer?.email ?? null,
    country,
    cancelled_at: o.cancelled_at ?? null,
    test: Boolean(o.test),
    // Traffic origin — lets the ROAS tracker tell Google-paid orders apart.
    // landing_site carries the first-touch URL (utm_* / gclid); source_name is
    // Shopify's sales channel (web, pos, instagram, …).
    landing_site: o.landing_site ?? null,
    referring_site: o.referring_site ?? null,
    source_name: o.source_name ?? null,
  };
}

function mapOrderLineItems(
  userId: string,
  orderId: string,
  o: any,
  costByVariant: Map<string, number>,
  paidPortion: PaidPortion | null = null,
): TablesInsert<"order_line_items">[] {
  return (o.line_items ?? []).map((li: any) => ({
    user_id: userId,
    order_id: orderId,
    shopify_line_item_id: String(li.id),
    shopify_product_id: li.product_id ? String(li.product_id) : null,
    shopify_variant_id: li.variant_id ? String(li.variant_id) : null,
    title: li.title ?? null,
    sku: li.sku || null,
    quantity: paidPortion ? (paidPortion.lines[String(li.id)]?.quantity ?? 0) : Number(li.quantity ?? 0),
    // Quantity still in the order after edits/refunds (Shopify defaults it to
    // `quantity` when nothing was removed). COGS/units are costed on THIS so a
    // colour swap or a returned unit doesn't double-count.
    current_quantity: paidPortion ? (paidPortion.lines[String(li.id)]?.quantity ?? 0) : Number(li.current_quantity ?? li.quantity ?? 0),
    price: Number(li.price ?? 0),
    total_discount: paidPortion ? (paidPortion.lines[String(li.id)]?.discount ?? 0) : lineDiscount(li),
    unit_cost: li.variant_id
      ? (costByVariant.get(String(li.variant_id)) ?? null)
      : null,
  }));
}

/** Upsert a single order + its line items (webhooks). */
type OrderSyncCtx = Pick<ShopifyCtx, "supabase" | "userId" | "connectionId"> & Partial<Pick<ShopifyCtx, "shop" | "token" | "lastSuccessfulSync">>;

export async function upsertOrder(
  ctx: OrderSyncCtx,
  o: any,
  costByVariant: Map<string, number>,
  globeHistory?: UpsellHistory,
): Promise<UpsellHistory> {
  const { supabase, userId, connectionId } = ctx;
  const paidPortion = ctx.shop && ctx.token ? await fetchPaidPortion(ctx.shop, ctx.token, o) : null;
  const mapped = mapOrder(userId, connectionId, o, paidPortion);
  if (globeHistory) mapped.raw = { ...(mapped.raw as object), globe: globeHistory } as typeof mapped.raw;
  const { data: orderRow, error } = await (supabase
    .from("orders")
    .upsert(mapped, {
      onConflict: "user_id,shopify_order_id",
    }) as any)
    .select("id,globe:raw->globe")
    .single();
  if (error) throw error;
  const lineItems = mapOrderLineItems(userId, orderRow.id, o, costByVariant, paidPortion);

  if (lineItems.length) {
    const { error: liErr } = await supabase
      .from("order_line_items")
      .upsert(lineItems, { onConflict: "user_id,shopify_line_item_id" });
    if (liErr) throw liErr;
  }
  return readUpsellHistory(orderRow.globe ?? orderRow.raw?.globe ?? globeHistory);
}

/** Batch an import page so history does not need two DB requests per order.
 * Return affected accounting dates, including old and new dates of edits. */
export async function upsertOrders(
  ctx: OrderSyncCtx,
  orders: any[],
  costByVariant: Map<string, number>,
): Promise<string[]> {
  if (!orders.length) return [];
  const { supabase, userId, connectionId } = ctx;
  const paidPortions = new Map<string, PaidPortion | null>();
  for (const order of orders) {
    if (ctx.shop && ctx.token && order.financial_status === "partially_paid")
      paidPortions.set(String(order.id), await fetchPaidPortion(ctx.shop, ctx.token, order));
  }
  const mapped = orders.map((o) => mapOrder(userId, connectionId, o, paidPortions.get(String(o.id))));
  const existing = await selectAllIn<Tables<"orders">>(
    supabase,
    "orders",
    `id,shopify_order_id,shopify_connection_id,order_number,processed_at,updated_at,currency,financial_status,test,cancelled_at,subtotal_price,total_price,total_discounts,total_tax,total_shipping,total_refunded,${ORDER_EVIDENCE_COLUMNS}`,
    userId,
    "shopify_order_id",
    mapped.map((o) => o.shopify_order_id),
  );
  const existingLines = await selectAllIn<Tables<"order_line_items">>(supabase, "order_line_items",
    "order_id,shopify_line_item_id,shopify_product_id,shopify_variant_id,quantity,current_quantity,price,total_discount,unit_cost",
    userId, "order_id", existing.map(o => o.id));
  const linesByOrder = new Map<string, Tables<"order_line_items">[]>();
  for (const line of existingLines) {
    const bucket = linesByOrder.get(line.order_id) ?? [];
    bucket.push(line); linesByOrder.set(line.order_id, bucket);
  }
  const oldByShopifyId = new Map(existing.map(o => [o.shopify_order_id, o]));
  const changedDates = new Set<string>();
  const checkpoint = Date.parse(ctx.lastSuccessfulSync ?? "");
  for (let i = 0; i < mapped.length; i++) {
    const next = mapped[i], before = oldByShopifyId.get(next.shopify_order_id);
    const nextLines = mapOrderLineItems(userId, before?.id ?? "", orders[i], costByVariant,
      paidPortions.get(next.shopify_order_id));
    // The completed store sync is the checkpoint. Writes newer than it may
    // belong to an interrupted run, so always repair those dates on retry.
    const reconciled = before && Number.isFinite(checkpoint) && checkpoint <= Date.now()
      && Date.parse(before.updated_at) <= checkpoint;
    if (!before || !reconciled || orderAccountingKey(before, linesByOrder.get(before.id) ?? []) !== orderAccountingKey(next, nextLines)) {
      if (before) changedDates.add(before.processed_at);
      changedDates.add(next.processed_at);
    }
  }
  const { data: saved, error } = await supabase
    .from("orders")
    .upsert(mapped, { onConflict: "user_id,shopify_order_id" })
    .select("id,shopify_order_id");
  if (error) throw error;
  const orderIds = new Map(
    (saved ?? []).map((o) => [o.shopify_order_id, o.id]),
  );
  const lines = orders.flatMap((o) => {
    const id = orderIds.get(String(o.id));
    if (!id) throw new Error(`A encomenda ${o.name ?? o.id} não foi guardada.`);
    return mapOrderLineItems(userId, id, o, costByVariant, paidPortions.get(String(o.id)));
  });
  for (let i = 0; i < lines.length; i += 500) {
    const { error: lineError } = await supabase
      .from("order_line_items")
      .upsert(lines.slice(i, i + 500), {
        onConflict: "user_id,shopify_line_item_id",
      });
    if (lineError) throw lineError;
  }
  return [...changedDates];
}

export async function buildVariantCostMap(
  supabase: DB,
  userId: string,
  variantIds?: string[],
): Promise<Map<string, number>> {
  type Row = { shopify_variant_id: string; cost: number | null };
  const data = variantIds
    ? await selectAllIn<Row>(supabase, "products", "shopify_variant_id,cost", userId,
      "shopify_variant_id", variantIds, q => q.not("cost", "is", null))
    : await selectAllByUser<Row>(supabase, "products", "shopify_variant_id,cost", userId,
      q => q.not("cost", "is", null));
  return new Map(data.map((p) => [p.shopify_variant_id, Number(p.cost)]));
}

export async function syncShopifyOrders(
  ctx: ShopifyCtx,
  sinceISO?: string,
  opts: {
    useCreatedAt?: boolean;
    onSyncedDates?: (dates: string[]) => void;
  } = {},
): Promise<number> {
  const { shop, token } = ctx;

  const query: Record<string, string | number> = {
    status: "any",
    limit: 250,
  };
  // Routine syncs filter by `updated_at_min` (catch anything touched recently).
  // A historical backfill must filter by `created_at_min` instead: an old order
  // that hasn't been modified since would be MISSED by an updated_at window,
  // which is exactly how past months end up with too few orders.
  if (sinceISO) {
    if (opts.useCreatedAt) query.created_at_min = sinceISO;
    else query.updated_at_min = sinceISO;
  }

  let count = 0;
  for await (const orders of shopifyPaginate<any>(
    shop,
    token,
    "orders",
    "orders",
    query,
  )) {
    const variantIds = orders.flatMap(order => (order.line_items ?? [])
      .flatMap((line: { variant_id?: number | string | null }) => line.variant_id == null ? [] : [String(line.variant_id)]));
    const costByVariant = await buildVariantCostMap(ctx.supabase, ctx.userId, variantIds);
    const dates = await upsertOrders(ctx, orders, costByVariant);
    opts.onSyncedDates?.(dates);
    count += orders.length;
  }
  return count;
}
