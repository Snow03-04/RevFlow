import "server-only";
import { ORDER_EVIDENCE_COLUMNS } from "@/lib/shopify/order-evidence";
import { loadPaymentPolicy } from "@/lib/trackers/payment-policy";
import { loadPaymentSnapshots, paymentRates } from "@/lib/shopify/payments";
import { orderPaymentEffect, isProfitAdjustment } from "@/lib/shopify/payments-model";
import { isPaidOrder } from "@/lib/shopify/paid-orders";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Tables, TablesInsert } from "@/types/database";
import type { DateRange, MetricsSummary } from "@/types";
import { computeProfit, round2, round4 } from "@/lib/profit";
import { ymdInTz, zonedRangeUtc, eachDay } from "@/lib/date";
import { resolveFx } from "@/lib/fx";
import { costOrder } from "@/lib/cogs/order-cost";

import { loadCostData, supplierOrderKey } from "@/lib/cogs/data";
import { selectAllByUser, selectAllIn } from "@/lib/supabase/paginate";
import { googleSpendStore } from "@/lib/google/store-labels";
import { withGoogleBillingCredits } from "@/lib/google/billing";
import { googleExpenseCoverage } from "@/lib/google/account-expenses";

type DB = SupabaseClient<Database>;

interface DayAccumulator {
  paymentFees: number;
  paymentAdjustment: number;
  settlementAdjustment: number;
  actualPaymentOrders: number;
  estimatedPaymentOrders: number;
  supplierOrdersPriced: number;
  supplierOrdersUnpriced: number;
  grossRevenue: number;
  shippingRevenue: number;
  discounts: number;
  refunds: number;
  productCost: number;
  euOrderFees: number;
  ordersTotalValue: number;
  ordersCount: number;
  unitsSold: number;
  adSpend: number; // total (Meta + Google)
  adSpendMeta: number;
  adSpendGoogle: number;
  purchaseValue: number;
  adClicks: number;
}

function emptyDay(): DayAccumulator {
  return {
    paymentFees: 0, paymentAdjustment: 0, settlementAdjustment: 0, actualPaymentOrders: 0, estimatedPaymentOrders: 0,
    supplierOrdersPriced: 0, supplierOrdersUnpriced: 0,
    grossRevenue: 0,
    shippingRevenue: 0,
    discounts: 0,
    refunds: 0,
    productCost: 0,
    euOrderFees: 0,
    ordersTotalValue: 0,
    ordersCount: 0,
    unitsSold: 0,
    adSpend: 0,
    adSpendMeta: 0,
    adSpendGoogle: 0,
    purchaseValue: 0,
    adClicks: 0,
  };
}

/**
 * Recompute and upsert `daily_metrics` rows for a user across a date range.
 *
 * Pulls raw orders + line items + Meta campaigns, buckets them into local days
 * (merchant timezone), applies the profit model, and writes one row per day.
 *
 * Works with either the authenticated server client (RLS) or the admin client
 * (cron). The caller is responsible for passing the correct `userId`.
 */
export async function recomputeDailyMetrics(
  supabase: DB,
  userId: string,
  range: DateRange,
  opts?: { settings?: Tables<"settings"> | null; storeId?: string },
): Promise<number> {
  // 1. Cost settings. Reuse the caller's already-loaded settings when provided
  //    (the dashboard passes them in) to avoid a duplicate `select *` per load;
  //    otherwise load them here (cron, webhooks, actions).
  const settings =
    opts && "settings" in opts
      ? opts.settings
      : (
          await supabase
            .from("settings")
            .select("*")
            .eq("user_id", userId)
            .single()
        ).data;

  const timezone = settings?.timezone ?? "UTC";

  const profitSettings = {
    payment_fee_pct: Number(settings?.payment_fee_pct ?? 2.5),
    payment_fee_fixed: Number(settings?.payment_fee_fixed ?? 0.3),
    default_shipping_cost: Number(settings?.default_shipping_cost ?? 0),
  };

  const { startUtc, endUtc } = zonedRangeUtc(range, timezone);
  const displayCurrency = settings?.currency ?? "USD";

  // 2. Independent reads in ONE round-trip instead of one-by-one: the orders in
  //    the window, the (small) manual cost table, the store's currency, and both
  //    campaign tables. None depend on each other, so awaiting them together cuts
  //    the recompute's latency. (Line items + per-variant costs still follow,
  //    since they need the order ids / sold variants.)
  const [
    paymentPolicy,
    paymentSnapshots,
    storesRes,
    metaConnRes,
    googleConnRes,
    costData,
    campaigns,
    googleCampaigns,
  ] = await Promise.all([
    loadPaymentPolicy(supabase, userId, settings ?? null),
    loadPaymentSnapshots(supabase, userId, opts?.storeId, { startUtc, endUtc }),
    supabase
      .from("shopify_connections")
      .select("id, shop_name, shop_domain, reporting_base_currency")
      .eq("user_id", userId),
    supabase
      .from("meta_connections")
      .select("id, shopify_connection_id")
      .eq("user_id", userId),
    supabase
      .from("google_connections")
      .select("id, customer_id, shopify_connection_id")
      .eq("user_id", userId),
    loadCostData(supabase, userId, opts?.storeId),
    selectAllByUser<Tables<"campaigns">>(
      supabase,
      "campaigns",
      "date,spend,purchase_value,clicks,meta_connection_id,shopify_connection_id",
      userId,
      (q) => q.gte("date", range.from).lte("date", range.to),
    ),
    selectAllByUser<Tables<"google_campaigns">>(
      supabase,
      "google_campaigns",
      "date,spend,purchase_value,clicks,google_connection_id",
      userId,
      (q) => q.gte("date", range.from).lte("date", range.to),
    ),
  ]);
  for (const result of [storesRes, metaConnRes, googleConnRes])
    if (result.error) throw result.error;

  // Which store each ad account is mapped to (null/undefined = unmapped → its
  // spend is not attributed to any store until assigned on the Connections page).
  const metaStoreOf = new Map<string, string | null>();
  for (const m of metaConnRes.data ?? [])
    metaStoreOf.set(m.id, m.shopify_connection_id);
  const googleStoreOf = new Map<string, string | null>();
  for (const g of googleConnRes.data ?? [])
    googleStoreOf.set(g.id, g.shopify_connection_id);
  const storeIds = (storesRes.data ?? []).map((s) => s.id);
  const primaryStoreId = storeIds[0];
  // Only an explicit Chargeback.io ledger label identifies a store expense.
  // Resolve it against this owner's connections, never a partial brand name.
  const feeStores = new Map((storesRes.data ?? []).map(s => [s.shop_domain?.toLowerCase(), s.id]));

  const manualEntries = await selectAllByUser<Tables<"manual_entries">>(
    supabase,
    "manual_entries",
    "date,kind,amount,currency,label",
    userId,
    (q) => q.gte("date", range.from).lte("date", range.to),
  );
  const manualEntriesRaw = await withGoogleBillingCredits(supabase, userId, range, manualEntries, storesRes.data ?? [], displayCurrency, true);
  // Entries retain their original currency when the user changes display
  // settings. Normalize it before converting display amounts to store base.
  const entryRates = new Map(await Promise.all([...new Set(manualEntriesRaw.flatMap(e => e.currency ? [e.currency] : []))]
    .map(async currency => [currency, await resolveFx(currency, displayCurrency, {
      displayCurrency, overrideCurrency: settings?.fx_override_currency,
      override: settings?.fx_rate_override, required: true,
    })] as const)));
  const googleCoverage = googleExpenseCoverage(manualEntries, storesRes.data ?? []);
  const googleAccountOf = new Map((googleConnRes.data ?? []).map(c => [c.id, c.customer_id]));

  // Ad spend grouped by the store each account is mapped to (unmapped → dropped).
  type CampRow = {
    date: string;
    spend: number;
    purchase_value: number;
    clicks: number;
  };
  const metaByStore = new Map<string, CampRow[]>();
  for (const c of campaigns ?? []) {
    // A campaign's own store override wins over its ad account's mapping.
    const s = c.shopify_connection_id ?? (c.meta_connection_id
      ? metaStoreOf.get(c.meta_connection_id)
      : null);
    if (!s) continue;
    const arr = metaByStore.get(s);
    if (arr) arr.push(c);
    else metaByStore.set(s, [c]);
  }
  const googleByStore = new Map<string, CampRow[]>();
  for (const c of googleCampaigns ?? []) {
    const s = c.google_connection_id
      ? googleStoreOf.get(c.google_connection_id)
      : null;
    if (!s) continue;
    // Replace only money; OAuth clicks and conversions still describe activity.
    const fact = googleCoverage.has(s, googleAccountOf.get(c.google_connection_id!), c.date) ? { ...c, spend: 0 } : c;
    const arr = googleByStore.get(s);
    if (arr) arr.push(fact);
    else googleByStore.set(s, [fact]);
  }

  // Cost inputs (manual COGS, tiers, collections, per-order fees, manual
  // adjustments) are entered in the DISPLAY currency and must be converted to a
  // store's BASE currency. That rate differs PER STORE — a user can run an EUR
  // store and a CZK store at once — so the whole cost config is rebuilt per
  // store with THAT store's rate. Using a single user-wide rate inflated the
  // COGS of any store whose base currency differed from the one that happened to
  // be picked (e.g. an €11 collection cost ÷ a CZK→EUR rate ≈ €275/unit).
  function buildCostConfig(storeToDisplay: number, storeId: string) {
    const toBase = (amount: number, currency: string | null): number =>
      currency == null || storeToDisplay <= 0
        ? amount
        : amount / storeToDisplay;

    // Net manual adjustment per day (base): profit adds, expense subtracts.
    // Expenses labelled "Google …" are NOT a generic adjustment — they are
    // Google ad spend, so they're peeled off here into `googleAdByDay` and fed
    // into ad_spend_google below instead (which also reduces profit, just via the
    // ad-spend line). Keeping them out of manualByDay avoids double-counting.
    // A PROFIT labelled "Google …" is a Google Ads credit (e.g. a promotional
    // credit): it lowers that day's Google spend, like Google's own "net cost",
    // so it shows in the P&L sheet too (which reads ad spend, not adjustments).
    const manualByDay = new Map<string, number>();
    const googleAdByDay = new Map<string, number>();
    const alertFeesByDay = new Map<string, number>();
    for (const e of manualEntriesRaw) {
      const base = toBase(Number(e.amount) * (e.currency ? entryRates.get(e.currency)! : 1), e.currency);
      const label = (e.label ?? "").trim().toLowerCase();
      const chargeback = /^chargeback\.io \[([a-z0-9-]+\.myshopify\.com)\](?:\s|$)/.exec(label);
      if (chargeback) {
        // Full store expense (or reversal). The P&L applies participation once.
        // A disconnected shop must never move its fees onto another store.
        if (feeStores.get(chargeback[1]) === storeId) {
          const signed = e.kind === "expense" ? -base : base;
          alertFeesByDay.set(e.date, (alertFeesByDay.get(e.date) ?? 0) + signed);
        }
        continue;
      }
      if (label.startsWith("google")) {
        // Attribute to the store named in the label (or the primary store when no
        // store name is present). Only accumulate it for the store being built, so
        // it lands on exactly one store and is counted once in the "all stores" sum.
        const target = googleSpendStore(e.label, storesRes.data ?? []) ?? primaryStoreId;
        if (target === storeId) {
          const signed = e.kind === "expense" ? base : -base;
          googleAdByDay.set(e.date, (googleAdByDay.get(e.date) ?? 0) + signed);
        }
        continue;
      }
      manualByDay.set(
        e.date,
        (manualByDay.get(e.date) ?? 0) + (e.kind === "expense" ? -base : base),
      );
    }

    // Fixed fee + shipping are entered in display currency; convert to base.
    const profitSettingsBase = {
      payment_fee_pct: profitSettings.payment_fee_pct, // %, currency-independent
      payment_fee_fixed: toBase(
        profitSettings.payment_fee_fixed,
        displayCurrency,
      ),
      default_shipping_cost: toBase(
        profitSettings.default_shipping_cost,
        displayCurrency,
      ),
    };

    return { manualByDay, googleAdByDay, alertFeesByDay, profitSettingsBase };
  }

  // Per-store recompute: one row per (store, day). Orders / line items / COGS are
  // scoped to the store; ad spend comes from the accounts mapped to that store.
  // "All stores" is the SUM of these rows on read — no aggregate row is stored.
  const rows: TablesInsert<"daily_metrics">[] = [];

  // When a single store is being viewed we only need to recompute THAT store —
  // recomputing every store on each screen load is the main source of lag on the
  // per-store dashboards. `isPrimaryStore` still refers to the REAL primary
  // (storeIds[0]) so manual adjustments / plain "Google" despesas stay attributed
  // correctly even when we skip the other stores this pass.
  const storesToProcess =
    opts?.storeId && storeIds.includes(opts.storeId)
      ? [opts.storeId]
      : storeIds;

  const supplierCostByOrder = costData.supplierByOrder;

  for (const storeId of storesToProcess) {
    // The per-user/day manual adjustment isn't store-scoped; attribute it to the
    // FIRST store only so the "all stores" sum counts it exactly once.
    const isPrimaryStore = storeId === primaryStoreId;

    // THIS store's base currency + display rate, so its costs convert correctly
    // even when another store uses a different currency.
    const { data: curRow } = await supabase
      .from("orders")
      .select("currency")
      .eq("user_id", userId)
      .eq("shopify_connection_id", storeId)
      .not("currency", "is", null)
      .order("processed_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const storeCurrency = storesRes.data?.find((s) => s.id === storeId)?.reporting_base_currency ?? curRow?.currency ?? displayCurrency;
    const storeToDisplay = await resolveFx(storeCurrency, displayCurrency, {
      storeCurrency,
      displayCurrency,
      overrideCurrency: settings?.fx_override_currency, override: settings?.fx_rate_override,
      required: true,
    });
    const paymentSnapshot = paymentSnapshots.get(storeId);
    const storePaymentPolicy = paymentPolicy.forStore(storeId);
    const paymentRate = await paymentRates(paymentSnapshot, displayCurrency, storeToDisplay);
    const fixedFeeRate = await resolveFx(storePaymentPolicy.currency, storeCurrency, { required: true,
      displayCurrency, override: settings?.fx_rate_override, overrideCurrency: settings?.fx_override_currency });
    const { manualByDay, googleAdByDay, alertFeesByDay, profitSettingsBase } = buildCostConfig(
      storeToDisplay,
      storeId,
    );

    const storeOrders = await selectAllByUser<Tables<"orders">>(
      supabase,
      "orders",
      `id,shopify_order_id,currency,country,order_number,processed_at,subtotal_price,total_price,total_shipping,total_discounts,total_refunded,test,cancelled_at,financial_status,${ORDER_EVIDENCE_COLUMNS}`,
      userId,
      (q) =>
        q
          .eq("shopify_connection_id", storeId)
          .gte("processed_at", startUtc)
          .lt("processed_at", endUtc),
    );

    const orderCurrencyRates = new Map<string, number>();
    for (const currency of new Set(storeOrders.map((o) => o.currency ?? storeCurrency))) {
      orderCurrencyRates.set(currency, await resolveFx(currency, storeCurrency, { required: true,
        storeCurrency, displayCurrency, override: settings?.fx_rate_override, overrideCurrency: settings?.fx_override_currency }));
    }
    const orderRate = (o: { currency: string | null }) => orderCurrencyRates.get(o.currency ?? storeCurrency) ?? 1;
    const orderRows = (storeOrders ?? []).filter(
      isPaidOrder,
    );
    const orderIds = orderRows.map((o) => o.id);
    const orderDay = new Map<string, string>(); // order.id -> local ymd
    const orderNumById = new Map<string, string>(); // order.id -> digits-only number
    for (const o of orderRows) {
      orderDay.set(o.id, ymdInTz(new Date(o.processed_at), timezone));
      orderNumById.set(o.id, (o.order_number ?? "").replace(/\D/g, ""));
    }

    const lineItems = await selectAllIn<Tables<"order_line_items">>(
      supabase,
      "order_line_items",
      "order_id,shopify_variant_id,shopify_product_id,title,quantity,current_quantity,price,unit_cost",
      userId,
      "order_id",
      orderIds,
    );
    const orderCfg = await costData.forStore(
      storeId,
      lineItems,
      settings ?? null,
    );

    // Bucket everything by local day for THIS store.
    const days = new Map<string, DayAccumulator>();
    for (const ymd of eachDay(range)) days.set(ymd, emptyDay());

    for (const o of orderRows) {
      const day = days.get(orderDay.get(o.id)!);
      if (!day) continue;
      day.grossRevenue += Number(o.subtotal_price) * orderRate(o);
      day.shippingRevenue += Number(o.total_shipping) * orderRate(o);
      day.discounts += Number(o.total_discounts) * orderRate(o);
      day.refunds += Number(o.total_refunded) * orderRate(o);
      day.ordersTotalValue += Number(o.total_price) * orderRate(o);
      day.ordersCount += 1;
      const estimatedFee = (Number(o.subtotal_price) + Number(o.total_shipping)) * orderRate(o) * storePaymentPolicy.paymentPct
        + storePaymentPolicy.fixedForDate(orderDay.get(o.id)!) * fixedFeeRate;
      const payment = orderPaymentEffect(o, paymentSnapshot?.transactions ?? [], paymentRate, estimatedFee,
        orderRate(o), paymentSnapshot?.orders?.[o.shopify_order_id]);
      day.paymentFees += storePaymentPolicy.actual ? payment.fees : estimatedFee;
      day.paymentAdjustment += payment.adjustment;
      // Only verified order settlements adjust revenue. Later disputes and
      // balance credits/debits below affect profit without becoming sales.
      day.settlementAdjustment += payment.adjustment;
      if (payment.actual) day.actualPaymentOrders++; else day.estimatedPaymentOrders++;
    }

    // Group line items by order so bundle pricing can see the whole order.
    const itemsByOrder = new Map<string, typeof lineItems>();
    for (const li of lineItems) {
      const arr = itemsByOrder.get(li.order_id);
      if (arr) arr.push(li);
      else itemsByOrder.set(li.order_id, [li]);
    }

    for (const order of orderRows) {
      const oid = order.id;
      const items = (itemsByOrder.get(oid) ?? []).map((li) => ({ ...li, price: Number(li.price) * orderRate(order),
        unit_cost: li.unit_cost == null ? null : Number(li.unit_cost) * orderRate(order) }));
      const ymd = orderDay.get(oid);
      if (!ymd) continue;
      const day = days.get(ymd);
      if (!day) continue;

      // One shared costing routine (see lib/cogs/order-cost) so the COGS audit
      // screen reports exactly what the dashboard counted here.
      const onum = orderNumById.get(oid);
      const priced = costOrder(items, ymd, {
        ...orderCfg,
        destinationCountry: order.country,
        supplierCost: onum
          ? supplierCostByOrder.get(supplierOrderKey(storeId, onum))
          : undefined,
      });

      day.unitsSold += priced.units;
      day.productCost += priced.cost;
      day.euOrderFees += priced.euOrderFee ?? 0;
      if (priced.source === "sheet") day.supplierOrdersPriced++;
      else day.supplierOrdersUnpriced++;
    }

    // Ad spend from the accounts mapped to THIS store.
    for (const c of metaByStore.get(storeId) ?? []) {
      const day = days.get(c.date);
      if (!day) continue;
      day.adSpend += Number(c.spend);
      day.adSpendMeta += Number(c.spend);
      day.purchaseValue += Number(c.purchase_value);
      day.adClicks += Number(c.clicks);
    }
    for (const c of googleByStore.get(storeId) ?? []) {
      const day = days.get(c.date);
      if (!day) continue;
      day.adSpend += Number(c.spend);
      day.adSpendGoogle += Number(c.spend);
      day.purchaseValue += Number(c.purchase_value);
      day.adClicks += Number(c.clicks);
    }

    // Disputes land on their posting day. Transfers/reserves never become operating expenses.
    for (const tx of paymentSnapshot?.transactions ?? []) {
      if (!isProfitAdjustment(tx)) continue;
      const day = days.get(ymdInTz(new Date(tx.processedAt), timezone));
      // A dispute fee is not a card-processing estimate. Keep its full net cost
      // in adjustments so the common sales fee never erases or doubles it.
      if (day) day.paymentAdjustment += (tx.amount - tx.fee) * paymentRate(tx.currency);
    }

    // Compute this store's row for each day.
    for (const [date, acc] of days) {
      // Alert fees affect profit only. Shopify owns customer refunds and disputes.
      acc.paymentAdjustment += alertFeesByDay.get(date) ?? 0;
      // Manual "Google …" despesas count as Google ad spend on their day (and
      // "Google …" lucros — credits — take it down, possibly below zero).
      // `googleAdByDay` was already filtered to THIS store (by the store name in
      // the label, else the primary store), so each expense lands on exactly one
      // store. Added to adSpend BEFORE computeProfit so profit reflects the cost
      // via the ad-spend line (and ROAS/CAC include it).
      const manualGoogleAd = googleAdByDay.get(date) ?? 0;
      if (manualGoogleAd) {
        acc.adSpend += manualGoogleAd;
        acc.adSpendGoogle += manualGoogleAd;
      }

      const p = computeProfit(
        {
          grossRevenue: acc.grossRevenue,
          shippingRevenue: acc.shippingRevenue,
          refunds: acc.refunds,
          productCost: acc.productCost,
          ordersTotalValue: acc.ordersTotalValue,
          ordersCount: acc.ordersCount,
          adSpend: acc.adSpend,
          paymentFees: acc.paymentFees,
          paymentAdjustment: acc.paymentAdjustment,
          settlementAdjustment: acc.settlementAdjustment,
        },
        profitSettingsBase,
      );

      // Manual per-day profit/expense adjustment — only on the primary store.
      const manualNet = isPrimaryStore ? (manualByDay.get(date) ?? 0) : 0;
      const profit = round2(p.profit + manualNet);
      const profitMargin = p.revenue > 0 ? round4(profit / p.revenue) : 0;

      // ROAS = real (net revenue ÷ ad spend), not Meta's attributed value.
      const roas = acc.adSpend > 0 ? p.revenue / acc.adSpend : 0;
      const mer = acc.adSpend > 0 ? p.revenue / acc.adSpend : 0;
      const aov = acc.ordersCount > 0 ? p.revenue / acc.ordersCount : 0;
      const cac = acc.ordersCount > 0 ? acc.adSpend / acc.ordersCount : 0;
      const conversionRate =
        acc.adClicks > 0 ? acc.ordersCount / acc.adClicks : 0;

      rows.push({
        user_id: userId,
        shopify_connection_id: storeId,
        date,
        gross_revenue: round2(acc.grossRevenue),
        refunds: round2(acc.refunds),
        discounts: round2(acc.discounts),
        shipping_revenue: round2(acc.shippingRevenue),
        revenue: p.revenue,
        product_cost: p.productCost,
        eu_order_fees: round2(acc.euOrderFees),
        shipping_cost: p.shippingCost,
        payment_fees: p.paymentFees,
        payment_adjustment: round2(acc.paymentAdjustment),
        payment_orders_actual: acc.actualPaymentOrders,
        payment_orders_estimated: acc.estimatedPaymentOrders,
        supplier_orders_priced: acc.supplierOrdersPriced,
        supplier_orders_unpriced: acc.supplierOrdersUnpriced,
        ad_spend: p.adSpend,
        ad_spend_meta: round2(acc.adSpendMeta),
        ad_spend_google: round2(acc.adSpendGoogle),
        profit,
        profit_margin: profitMargin,
        manual_adjustment: round2(manualNet),
        roas: round4(roas),
        mer: round4(mer),
        cac: round2(cac),
        orders_count: acc.ordersCount,
        units_sold: acc.unitsSold,
        ad_clicks: acc.adClicks,
        aov: round2(aov),
        conversion_rate: round4(conversionRate),
      });
    }
  }

  if (rows.length > 0) {
    const { error } = await supabase
      .from("daily_metrics")
      .upsert(rows, { onConflict: "user_id,shopify_connection_id,date" });
    if (error) {
      // `manual_adjustment` (migration 0022) may not exist yet — retry without
      // it so profit (which already folds the adjustment in) still persists.
      const code = (error as { code?: string }).code;
      const missingCol =
        code === "42703" || /manual_adjustment/.test(error.message ?? "");
      if (!missingCol) throw error;
      const stripped = rows.map(({ manual_adjustment: _drop, ...r }) => r);
      const { error: e2 } = await supabase
        .from("daily_metrics")
        .upsert(stripped, { onConflict: "user_id,shopify_connection_id,date" });
      if (e2) throw e2;
    }
  }

  return rows.length;
}

/** Sum a set of daily_metrics rows into a single summary. */
export function summarize(
  rows: Database["public"]["Tables"]["daily_metrics"]["Row"][],
): MetricsSummary {
  const acc = rows.reduce(
    (a, r) => {
      a.revenue += Number(r.revenue);
      a.grossRevenue += Number(r.gross_revenue);
      a.refunds += Number(r.refunds);
      a.adSpend += Number(r.ad_spend);
      a.adSpendMeta += Number(r.ad_spend_meta);
      a.adSpendGoogle += Number(r.ad_spend_google);
      a.productCost += Number(r.product_cost) - Number(r.eu_order_fees ?? 0);
      a.euOrderFees += Number(r.eu_order_fees ?? 0);
      a.shippingCost += Number(r.shipping_cost);
      a.paymentFees += Number(r.payment_fees);
      a.paymentAdjustment += Number(r.payment_adjustment ?? 0);
      a.paymentOrdersEstimated += Number(r.payment_orders_estimated ?? 0);
      a.profit += Number(r.profit);
      a.ordersCount += Number(r.orders_count);
      a.unitsSold += Number(r.units_sold);
      a.adClicks += Number(r.ad_clicks);
      a.conversionValue += Number(r.roas) * Number(r.ad_spend);
      return a;
    },
    {
      revenue: 0,
      grossRevenue: 0,
      refunds: 0,
      adSpend: 0,
      adSpendMeta: 0,
      adSpendGoogle: 0,
      productCost: 0,
      euOrderFees: 0,
      shippingCost: 0,
      paymentFees: 0, paymentAdjustment: 0, paymentOrdersEstimated: 0,
      profit: 0,
      ordersCount: 0,
      unitsSold: 0,
      adClicks: 0,
      conversionValue: 0,
    },
  );

  const profitMargin = acc.revenue > 0 ? acc.profit / acc.revenue : 0;
  // ROAS = REAL return: actual (net) revenue ÷ ad spend, not Meta's attributed
  // value (which under-counts). This makes ROAS the true blended return.
  const roas = acc.adSpend > 0 ? acc.revenue / acc.adSpend : 0;
  const mer = acc.adSpend > 0 ? acc.revenue / acc.adSpend : 0;
  const aov = acc.ordersCount > 0 ? acc.revenue / acc.ordersCount : 0;
  const conversionRate = acc.adClicks > 0 ? acc.ordersCount / acc.adClicks : 0;

  return {
    revenue: round2(acc.revenue),
    grossRevenue: round2(acc.grossRevenue),
    refunds: round2(acc.refunds),
    adSpend: round2(acc.adSpend),
    adSpendMeta: round2(acc.adSpendMeta),
    adSpendGoogle: round2(acc.adSpendGoogle),
    productCost: round2(acc.productCost),
    euOrderFees: round2(acc.euOrderFees),
    shippingCost: round2(acc.shippingCost),
    paymentFees: round2(acc.paymentFees),
    paymentAdjustment: round2(acc.paymentAdjustment),
    paymentOrdersEstimated: acc.paymentOrdersEstimated,
    profit: round2(acc.profit),
    profitMargin: round4(profitMargin),
    roas: round4(roas),
    mer: round4(mer),
    ordersCount: acc.ordersCount,
    unitsSold: acc.unitsSold,
    aov: round2(aov),
    conversionRate: round4(conversionRate),
    conversionValue: round2(acc.conversionValue),
  };
}
