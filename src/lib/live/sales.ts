import type { SalesReport } from "@/lib/shopify/sales-report";
export type GlobeSales = {
  day: string; at: number; currency: string; timeZone: string; unavailable: string[];
  daily: Record<string, Record<string, { amount: number; n: number }>>;
  sourceDaily?: Record<string, Record<string, { amount: number; n: number }>>;
  sourceMap?: Record<string, string>;
};
export function globeSales(report: SalesReport, day: string): GlobeSales {
  const daily: GlobeSales["daily"] = {};
  for (const value of report.days) (daily[value.date] ??= {})[value.storeId] = { amount: value.revenue, n: value.orders };
  return { day, at: report.at, currency: report.currency, timeZone: report.timeZone, unavailable: report.unavailable, daily };
}

/** How far back an order can still be missing from Shopify's report. Analytics lags a sale by
 * seconds to a few minutes; an older order the report does not count is a real difference
 * (a pending payment, an edit), and must not be added on top of it forever. */
export const REPORT_LAG_MS = 15 * 60_000;

/**
 * Analytics owns the totals. A sale that landed on this screen after the report was cut is
 * added on top, so the figure moves with the order instead of a minute later, and cannot be
 * counted twice: the report covers a store's first `n` orders of the day, so only the orders
 * beyond that count (and recent enough to be merely late) are provisional. The next report
 * absorbs them. `landed` lists each store's orders on screen as [time, amount], oldest first.
 */
export function liveSalesTotals(byStore: Record<string, { rev: number; n: number }>, sales: GlobeSales | null, day: string, keys: string[],
  landed: Record<string, [number, number][]> = {}): { byStore: Record<string, { rev: number; n: number }>; revenue: number; orders: number } {
  if (sales?.sourceDaily && sales.sourceMap && sales.day === day) {
    const sourceTotals = Object.fromEntries(Object.entries(landed).map(([id, values]) => [id, { rev: values.reduce((n, [, amount]) => n + amount, 0), n: values.length }]));
    const physical = liveSalesTotals(sourceTotals, { ...sales, daily: sales.sourceDaily, sourceDaily: undefined, sourceMap: undefined }, day, [], landed).byStore;
    const grouped: Record<string, { rev: number; n: number }> = Object.fromEntries(keys.map(id => [id, { rev: 0, n: 0 }]));
    for (const [source, value] of Object.entries(physical)) {
      const id = sales.sourceMap[source] ?? source;
      const sum = grouped[id] ??= { rev: 0, n: 0 }; sum.rev += value.rev; sum.n += value.n;
    }
    return { byStore: grouped, revenue: keys.reduce((n, id) => n + (grouped[id]?.rev ?? 0), 0), orders: keys.reduce((n, id) => n + (grouped[id]?.n ?? 0), 0) };
  }
  const result = Object.fromEntries(Object.entries(byStore).map(([id, value]) => [id, { ...value }]));
  if (sales?.day === day) for (const [id, value] of Object.entries(sales.daily[day] ?? {})) {
    const late = (landed[id] ?? []).slice(value.n).filter(([ts]) => ts >= sales.at - REPORT_LAG_MS);
    result[id] = { rev: value.amount + late.reduce((sum, [, amount]) => sum + amount, 0), n: value.n + late.length };
  }
  return { byStore: result, revenue: keys.reduce((sum, id) => sum + (result[id]?.rev ?? 0), 0), orders: keys.reduce((sum, id) => sum + (result[id]?.n ?? 0), 0) };
}

export function globeRevenueParts(amount: number, currency: string) {
  const digits = new Intl.NumberFormat("pt-PT", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  const minor = Math.round(Math.abs(amount) * 10 ** digits);
  return { whole: Math.floor(minor / 10 ** digits), fraction: digits ? "," + String(minor % 10 ** digits).padStart(digits, "0") : "", sign: amount < 0 ? "−" : "" };
}
