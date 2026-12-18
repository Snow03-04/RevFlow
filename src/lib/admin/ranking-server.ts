import "server-only";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { dashboardRanges, zonedRangeUtc } from "@/lib/date";
import { getParticipationReport } from "@/lib/dashboard/report";
import { getDashboardStoreActivity, getStoresWithOrders } from "@/lib/dashboard/store-activity";
import { readStoreParticipation } from "@/lib/dashboard/store-participation";
import { getStoreCurrency } from "@/lib/queries";
import { groupReportingStores, readStoreGroups, reportingStoreId } from "@/lib/reporting-stores";
import { selectAllByUser } from "@/lib/supabase/paginate";
import { resolveFx } from "@/lib/fx";
import { figures, rankAccounts, type AccountLine, type Figures, type Period, type Ranking } from "./ranking";

type DB = SupabaseClient<Database>;
type Store = {
  id: string; shop_name: string | null; shop_domain: string; reporting_base_currency: string | null;
  status: string; last_synced_at: string | null;
};
type Source = { domain: string; values: Figures; synced: number; sourceId: string };
type AccountRead = AccountLine & { sources: Source[] };
type Identity = Pick<User, "id" | "email" | "user_metadata">;
const zone = "Europe/Lisbon";
// Longer views also keep stores that sold inside the period, not only in the last 72 hours.
const periodSales: ReadonlySet<Period> = new Set<Period>(["month", "last30"]);
const clean = (value: unknown) => typeof value === "string" ? value.trim().replace(/\s+/g, " ").replace(/\s-$/, "").slice(0, 60) : "";

async function readAccount(db: DB, user: Identity, range: ReturnType<typeof dashboardRanges>["current"], period: Period, now: Date): Promise<AccountRead> {
  const metadata = user.user_metadata ?? {};
  const name = clean(metadata.full_name) || clean(metadata.name) || clean(metadata.display_name) || clean(user.email?.split("@")[0]) || "Utilizador";
  const empty = { name, stores: [], sources: [], figures: null, personal: null, estimates: false, fallback: false, pendingAds: false };
  try {
    const [owned, settings] = await Promise.all([
      selectAllByUser<Store>(db, "shopify_connections", "id,shop_name,shop_domain,reporting_base_currency,status,last_synced_at", user.id),
      db.from("settings").select("currency,fx_rate_override,fx_override_currency").eq("user_id", user.id).maybeSingle(),
    ]);
    if (settings.error) throw settings.error;
    if (!owned.length) return { ...empty, status: "empty" };
    const currency = settings.data?.currency || "EUR";
    const ownedIds = owned.map(s => s.id);
    const allGroups = readStoreGroups(metadata, ownedIds);
    // Same 72-hour, non-test, non-cancelled order window as the dashboard.
    // "Este mês" and "30 dias" also keep stores with valid orders inside that period.
    // A brand is active if any connected source sells. Keep its history together.
    const span = zonedRangeUtc(range, zone);
    const [activity, sold] = await Promise.all([
      getDashboardStoreActivity(db, user.id, ownedIds, now),
      periodSales.has(period) ? getStoresWithOrders(db, user.id, ownedIds, span.startUtc, span.endUtc, now) : new Set<string>(),
    ]);
    const active = new Set(owned.filter(s => (s.status === "active" || s.status === "error") &&
      (activity.get(s.id) === "active" || sold.has(s.id))).map(s => reportingStoreId(s.id, allGroups)));
    if (!active.size) return { ...empty, status: "inactive" };
    const stores = owned.filter(s => active.has(reportingStoreId(s.id, allGroups)));
    const groups = allGroups.filter(g => active.has(g.id));
    const shares = stores.map(s => ({ id: s.id, ...readStoreParticipation(metadata, reportingStoreId(s.id, groups)) }));
    const [rateList, toEuro] = await Promise.all([
      Promise.all(stores.map(async s => {
        const base = s.reporting_base_currency || await getStoreCurrency(db, user.id, s.id) || currency;
        const rate = await resolveFx(base, currency, { required: true, storeCurrency: base, displayCurrency: currency,
          overrideCurrency: settings.data?.fx_override_currency ?? null, override: settings.data?.fx_rate_override });
        return [s.id, rate] as const;
      })),
      resolveFx(currency, "EUR", { required: true }),
    ]);
    // Both amount sets come from the same sales, costs, FX and ad evidence.
    const report = await getParticipationReport(db, user.id, {
      stores, groups, rates: new Map(rateList), current: range, previous: range, chart: range, includeStores: true,
      sourceBreakdown: true, personalRevenue: true, periodSettlement: period !== "today" && period !== "yesterday",
      percentages: new Map(shares.map(s => [s.id, s.percentage])),
      expensePercentages: new Map(shares.map(s => [s.id, s.expenseOverride ?? s.percentage])),
      adSpendPercentages: new Map(shares.map(s => [s.id, s.adSpendOverride ?? s.expenseOverride ?? s.percentage])),
      profitBeforeAdsStores: new Set(shares.filter(s => s.profitBeforeAds).map(s => s.id)),
      positiveProfitStores: new Set(shares.filter(s => s.positiveOnly).map(s => s.id)),
    });
    const labels = new Map(groupReportingStores(stores, groups).map(s => [s.id, clean(s.shop_name) || clean(s.shop_domain.split(".")[0])]));
    const overview = report.overview!;
    const lines = overview.stores.map(s => ({ name: labels.get(s.storeId) || "Loja",
      share: s.percentage, ads: s.adSpendPercentage, ...figures(s.total, toEuro), personal: figures(s.current, toEuro) }))
      .sort((a, b) => b.revenue - a.revenue || b.profit - a.profit || a.name.localeCompare(b.name, "pt"));
    const sources = stores.map(s => ({
      domain: s.shop_domain.trim().toLowerCase() || s.id, sourceId: s.id,
      synced: Date.parse(s.last_synced_at || "") || 0, values: figures(report.sourceTotals!.get(s.id)!, toEuro),
    }));
    return { name, stores: lines, sources, figures: figures(overview.total, toEuro), personal: figures(overview.current, toEuro), status: "ok",
      fallback: report.salesUnavailable.length > 0, pendingAds: report.googleEstimatedAmount > 0 || overview.stores.some(s => s.googleEstimatedAmount > 0),
      estimates: report.estimatedCosts || Number(report.comparison.current.paymentOrdersEstimated) > 0 };
  } catch {
    // Don't leak provider errors or silently rank a failed account as zero.
    return { ...empty, status: "failed" };
  }
}

// Shared stores appear at 100% in each portfolio, but only once in the platform
// totals. Prefer a copy with recorded advertising, then the most recently synced.
function uniqueTotals(sources: Source[]): Ranking["totals"] {
  const unique = new Map<string, Figures>();
  const sorted = sources.sort((a,b) => Number(b.values.spend > 0) - Number(a.values.spend > 0)
    || b.synced - a.synced || a.sourceId.localeCompare(b.sourceId));
  for (const { domain, values } of sorted) if (!unique.has(domain)) unique.set(domain, values);
  const sum = (field: keyof Ranking["totals"]) => [...unique.values()]
    .reduce((total, row) => total + Math.round(row[field] * 100), 0) / 100;
  return { revenue: sum("revenue"), profit: sum("profit"), spend: sum("spend") };
}

/** Server-only, invoked from the guarded /admin page. IDs are read from
 * the server's own user directory, never from URL or client parameters. */
export async function readRanking(db: DB, period: Period): Promise<Ranking> {
  const { current } = dashboardRanges(period, zone);
  const accounts: AccountLine[] = [];
  const sources: Source[] = [];
  const now = new Date();
  const seen = new Set<string>();
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 100 });
    if (error) throw new Error("Não foi possível consultar as contas.");
    const users = data.users.filter(user => {
      if (seen.has(user.id)) return false;
      seen.add(user.id);
      return true;
    });
    // Bound simultaneous Shopify requests. No timers, cron jobs or saved copies.
    let cursor = 0;
    await Promise.all(Array.from({ length: Math.min(3, users.length) }, async () => {
      while (cursor < users.length) {
        const user = users[cursor++];
        const { sources: evidence, ...account } = await readAccount(db, user, current, period, now);
        accounts.push(account);
        sources.push(...evidence);
      }
    }));
    if (data.users.length < 100 || !users.length) break;
  }
  return { accounts: rankAccounts(accounts), totals: uniqueTotals(sources), period, ...current, checkedAt: new Date().toISOString() };
}
