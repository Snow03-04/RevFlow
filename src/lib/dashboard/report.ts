import "server-only";
import { readSalesReport, type SalesDay } from "@/lib/shopify/sales-report";
import { applySales } from "./sales";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Tables } from "@/types/database";
import type { DateRange, MetricsSummary } from "@/types";
import { eachDay } from "@/lib/date";
import { summarize } from "@/lib/metrics";
import { metricsRows, scaleRow, type DailyPoint } from "@/lib/queries";
import { getGoogleSpendEstimates, includeGoogleEstimate, googleEstimateTotal, type GoogleSpendEstimate } from "@/lib/google/spend-estimates";
import type { NamedStore } from "@/lib/google/store-labels";
import { participationRates, profitShareChange, sharedProfit, type StoreShares } from "./store-participation";
import { round2, round4 } from "@/lib/profit";
import { groupReportingStores, reportingSourceIds, reportingStoreId, type StoreGroup } from "@/lib/reporting-stores";
import { pnlDate, projectParticipationDays, readProfitHistory } from "@/lib/trackers/pnl-projection";

type Row = Tables<"daily_metrics">;

export type StoreParticipationReport = {
  storeId: string;
  percentage: number;
  expensePercentage: number;
  adSpendPercentage: number;
  current: MetricsSummary;
  previous: MetricsSummary;
  total: MetricsSummary;
  series: DailyPoint[];
  googleEstimatedAmount: number;
};

function dashboardSummary(total: MetricsSummary, personal: MetricsSummary, personalRevenue: boolean): MetricsSummary {
  // AOV is the actual basket value across completed orders, even in the personal view.
  if (personalRevenue) return { ...personal, aov: total.aov };
  return { ...total, profit: personal.profit, adSpend: personal.adSpend,
    adSpendMeta: personal.adSpendMeta, adSpendGoogle: personal.adSpendGoogle,
    productCost: personal.productCost, shippingCost: personal.shippingCost,
    euOrderFees: personal.euOrderFees,
    paymentFees: personal.paymentFees, paymentAdjustment: personal.paymentAdjustment };
}

type ProfitOptions = {
  positiveProfitStores?: ReadonlySet<string>;
  profitHistory?: Pick<Awaited<ReturnType<typeof readProfitHistory>>, "prior" | "fees">;
  periodSettlement?: boolean;
};

export function buildParticipationReport({ rows, estimates, rates, percentages, expensePercentages = new Map(), adSpendPercentages = new Map(), profitBeforeAdsStores, positiveProfitStores, profitHistory, periodSettlement, current, previous, chart, storeId, personalRevenue = false, sales = [], groups = [] }: ProfitOptions & {
  rows: Row[]; sales?: SalesDay[]; estimates: GoogleSpendEstimate[]; rates: Map<string, number>; percentages: Map<string, number>;
  profitBeforeAdsStores?: ReadonlySet<string>;
  expensePercentages?: Map<string, number>; adSpendPercentages?: Map<string, number>;
  current: DateRange; previous: DateRange; chart: DateRange; storeId?: string; personalRevenue?: boolean; groups?: StoreGroup[];
}) {
  const selected = storeId ? new Set(reportingSourceIds(storeId, groups)) : null;
  const selectedRows = rows.filter((row) => !selected || selected.has(row.shopify_connection_id ?? ""));
  const totalRows = applySales(selectedRows.map((row) => scaleRow(row, rates.get(row.shopify_connection_id ?? "") ?? 1)), sales.filter(day => !selected || selected.has(day.storeId)));
  const profitShares = participationRates(new Map(), percentages, storeId);
  const expenseShares = participationRates(new Map(), expensePercentages, storeId);
  const adShares = participationRates(new Map(), adSpendPercentages, storeId);
  const expenseShare = (id: string) => expenseShares.get(id) ?? profitShares.get(id) ?? 1;
  const adShare = (id: string) => adShares.get(id) ?? expenseShare(id);
  const beforeAds = (id: string) => !storeId && adShare(id) === 0 && profitBeforeAdsStores?.has(id) === true;
  const personalRows = totalRows.map((row) => {
    const id = row.shopify_connection_id ?? "";
    const personal = scaleRow(row, expenseShare(id));
    const profitShare = profitShares.get(id) ?? 1;
    const ads = adShare(id);
    // General manual entries are personal amounts from outside the stores.
    // Their primary-store attribution must not subject them to that store's %.
    const manual = Number(row.manual_adjustment ?? 0) * (rates.get(id) ?? 1);
    return { ...personal, revenue: row.revenue * profitShare, gross_revenue: row.gross_revenue * profitShare,
      refunds: row.refunds * profitShare, ad_spend: row.ad_spend * ads, ad_spend_meta: row.ad_spend_meta * ads,
      ad_spend_google: row.ad_spend_google * ads,
      profit: sharedProfit(row.profit, row.ad_spend, profitShare, beforeAds(id)) + manual * (1 - profitShare) };
  });
  const totalEstimates = estimates.filter((row) => !selected || selected.has(row.storeId));
  const personalEstimates = totalEstimates.map((row) => ({ ...row, amount: row.amount * adShare(row.storeId) }));
  const profitEstimates = totalEstimates.filter(row => !beforeAds(row.storeId))
    .map((row) => ({ ...row, amount: row.amount * (profitShares.get(row.storeId) ?? 1) }));
  const inRange = (date: string, range: DateRange) => date >= range.from && date <= range.to;
  // Shared accounts use P&L precision and monthly fees for period reports.
  // A standalone day starts fresh for stores with a profit-only agreement.
  const settled = new Map<string, { day: number; period: number }>();
  if (!storeId && (positiveProfitStores?.size || profitHistory)) {
    const ids = new Set([...selectedRows.map(r => r.shopify_connection_id ?? ""), ...totalEstimates.map(e => e.storeId)]);
    // An older source can hold the entire opening balance of a grouped store.
    for (const id of [...ids]) for (const source of reportingSourceIds(id, groups)) ids.add(source);
    const shares = new Map<string, StoreShares>();
    for (const id of ids) {
      const profit = profitShares.get(id) ?? 1;
      shares.set(id, { profit, revenue: profit, expenses: expenseShare(id), ads: adShare(id), personalRatios: true,
        profitBeforeAds: beforeAds(id), reportingId: reportingStoreId(id, groups),
        positiveOnly: positiveProfitStores?.has(id) === true && adShare(id) === 0 && profit > 0 && profit < 1 });
    }
    const prior = profitHistory?.prior.filter(r => ids.has(r.shopify_connection_id ?? "")) ?? [];
    const projected = projectParticipationDays([...prior, ...selectedRows], totalEstimates, rates, shares,
      profitHistory?.fees ?? (() => ({ feeFb: 0, feeGoogle: 0, txFee: 0, paymentPct: 0.025 })));
    for (const row of projected.days) {
      const p = row.participation!;
      let day = p.profit;
      for (const s of p.settlements ?? []) {
        day += profitShareChange(0, s.profit, s.fraction) - profitShareChange(s.opening, s.profit, s.fraction);
      }
      settled.set(pnlDate(row), { day, period: p.profit });
    }
  }
  const personalSummary = (subset: Row[], range: DateRange, usePeriod = range.from !== range.to) => {
    const result = includeGoogleEstimate(summarize(subset), googleEstimateTotal(personalEstimates, range), googleEstimateTotal(profitEstimates, range));
    if (!settled.size) return result;
    let value = 0;
    if (usePeriod) {
      for (const [date, amounts] of settled) if (inRange(date, range)) value += amounts.period;
    } else value = settled.get(range.from)?.day ?? 0;
    const profit = round2(value);
    return { ...result, profit, profitMargin: result.revenue > 0 ? round4(profit / result.revenue) : 0 };
  };
  const summary = (range: DateRange) => {
    const total = includeGoogleEstimate(summarize(totalRows.filter((row) => inRange(row.date, range))), googleEstimateTotal(totalEstimates, range));
    const personal = personalSummary(personalRows.filter((row) => inRange(row.date, range)), range, periodSettlement || range.from !== range.to);
    return { total, personal: dashboardSummary(total, personal, personalRevenue) };
  };
  const cur = summary(current), prev = summary(previous);
  const totalByDate = new Map<string, Row[]>(), personalByDate = new Map<string, Row[]>();
  totalRows.forEach((row, index) => {
    totalByDate.set(row.date, [...(totalByDate.get(row.date) ?? []), row]);
    personalByDate.set(row.date, [...(personalByDate.get(row.date) ?? []), personalRows[index]]);
  });
  const series: DailyPoint[] = eachDay(chart).map((date) => {
    const range = { from: date, to: date };
    const personal = personalSummary(personalByDate.get(date) ?? [], range, periodSettlement || current.from !== current.to);
    const performance = personalRevenue ? personal : includeGoogleEstimate(summarize(totalByDate.get(date) ?? []), googleEstimateTotal(totalEstimates, range));
    return { date, revenue: performance.revenue, orders: performance.ordersCount, roas: performance.roas,
      profit: personal.profit, adSpend: personal.adSpend };
  });
  return { comparison: { current: cur.personal, previous: prev.personal }, series,
    totalCurrent: cur.total, googleEstimatedAmount: round2(googleEstimateTotal(personalEstimates, current)) };
}

export async function getParticipationReport(db: SupabaseClient<Database>, userId: string, options: ProfitOptions & {
  stores: NamedStore[]; rates: Map<string, number>; percentages: Map<string, number>;
  profitBeforeAdsStores?: ReadonlySet<string>;
  expensePercentages?: Map<string, number>; adSpendPercentages?: Map<string, number>;
  current: DateRange; previous: DateRange; chart: DateRange; storeId?: string;
  includeStores?: boolean; personalRevenue?: boolean; groups?: StoreGroup[];
  /** Scope all reads to the supplied stores and expose ungrouped totals for cross-account deduplication. */
  sourceBreakdown?: boolean;
}) {
  const { current, previous, chart, storeId } = options;
  const range = { from: [current.from, previous.from, chart.from].sort()[0], to: [current.to, previous.to, chart.to].sort().at(-1)! };
  // Both layouts share one read. The overview always includes every owned store,
  // while the original dashboard keeps its selected store and 100% semantics.
  const sources = storeId ? reportingSourceIds(storeId, options.groups ?? []) : undefined;
  const readStoreId = options.includeStores ? undefined : sources;
  const reportStores = readStoreId ? options.stores.filter(s => readStoreId.includes(s.id)) : options.stores;
  const requestedSources = options.sourceBreakdown ? reportStores.map(store => store.id) : readStoreId;
  const protectedIds = reportStores.filter(s => !readStoreId && options.positiveProfitStores?.has(s.id)).map(s => s.id);
  const carry = !!options.periodSettlement || current.from !== current.to || previous.from !== previous.to;
  // Only financial period views request P&L precision. Revenue-only callers
  // and legacy readers don't need the extra queries for agency rates.
  const sharedPeriod = options.periodSettlement && !readStoreId && reportStores.some(s => (options.percentages.get(s.id) ?? 100) !== 100);
  const [rows, history, salesReport] = await Promise.all([
    metricsRows(db, userId, range, requestedSources),
    protectedIds.length || sharedPeriod ? readProfitHistory(db, userId, range, protectedIds, reportStores, options.rates, carry && protectedIds.length > 0)
      : getGoogleSpendEstimates(db, userId, reportStores, range, options.rates).then(estimates => ({ estimates, prior: undefined })),
    readSalesReport(db, userId, range, requestedSources),
  ]);
  const input = { ...options, rows, estimates: history.estimates, sales: salesReport.days,
    profitHistory: history.prior ? history : undefined };
  const report = buildParticipationReport(input);
  const estimatedCosts = rows.some(row => row.date >= current.from && row.date <= current.to && (
    Number(row.supplier_orders_unpriced ?? row.orders_count) > 0 || Number(row.payment_orders_estimated) > 0));
  const overview = options.includeStores ? buildStoreOverview(input) : undefined;
  // Keep the two Shopify sources of one brand together on its card. The
  // across-account sum needs each physical shop just once, even in a partial group.
  const sourceTotals = options.sourceBreakdown ? new Map(
    (options.groups?.length || !overview ? buildStoreOverview({ ...input, groups: [] }) : overview)
      .stores.map(store => [store.storeId, store.total] as const)
  ) : undefined;
  return { ...report, estimatedCosts, salesUnavailable: salesReport.unavailable, overview, sourceTotals };
}

/** Split the same evidence by store; do not reprice orders or query each store. */
export function buildStoreOverview(options: Parameters<typeof buildParticipationReport>[0] & { stores: NamedStore[] }) {
  const ownedIds = new Set(options.stores.map((store) => store.id));
  const rows = options.rows.filter((row) => ownedIds.has(row.shopify_connection_id ?? ""));
  const estimates = options.estimates.filter((row) => ownedIds.has(row.storeId));
  const combined = buildParticipationReport({ ...options, rows, estimates, storeId: undefined, chart: options.current });
  const stores: StoreParticipationReport[] = groupReportingStores(options.stores, options.groups ?? []).map((store) => {
    const sources = new Set(store.sourceIds);
    const report = buildParticipationReport({ ...options, storeId: undefined, chart: options.current,
      rows: rows.filter((row) => sources.has(row.shopify_connection_id ?? "")),
      sales: options.sales?.filter(day => sources.has(day.storeId)),
      estimates: estimates.filter((row) => sources.has(row.storeId)) });
    const percentage = options.percentages.get(store.id) ?? 100;
    const expensePercentage = options.expensePercentages?.get(store.id) ?? percentage;
    return { storeId: store.id, percentage, expensePercentage, adSpendPercentage: options.adSpendPercentages?.get(store.id) ?? expensePercentage,
      current: report.comparison.current, previous: report.comparison.previous,
      total: report.totalCurrent, series: report.series, googleEstimatedAmount: report.googleEstimatedAmount };
  });
  return { stores, current: combined.comparison.current, total: combined.totalCurrent };
}
