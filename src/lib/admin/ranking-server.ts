import "server-only";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { dashboardRanges } from "@/lib/date";
import { getParticipationReport } from "@/lib/dashboard/report";
import { readStoreParticipation } from "@/lib/dashboard/store-participation";
import { getStoreCurrency } from "@/lib/queries";
import { groupReportingStores, readStoreGroups, reportingStoreId } from "@/lib/reporting-stores";
import { selectAllByUser } from "@/lib/supabase/paginate";
import { resolveFx } from "@/lib/fx";
import { figures, rankAccounts, type AccountLine, type Period, type Ranking } from "./ranking";

type DB = SupabaseClient<Database>;
type Store = { id: string; shop_name: string | null; shop_domain: string; reporting_base_currency: string | null };
type Identity = Pick<User, "id" | "email" | "user_metadata">;
const zone = "Europe/Lisbon";
const clean = (value: unknown) => typeof value === "string" ? value.trim().replace(/\s+/g, " ").replace(/\s-$/, "").slice(0, 60) : "";

async function readAccount(db: DB, user: Identity, range: ReturnType<typeof dashboardRanges>["current"], period: Period): Promise<AccountLine> {
  const metadata = user.user_metadata ?? {};
  const name = clean(metadata.full_name) || clean(metadata.name) || clean(metadata.display_name) || clean(user.email?.split("@")[0]) || "Utilizador";
  const empty = { name, stores: [], figures: null, estimates: false, fallback: false, pendingAds: false };
  try {
    const [stores, settings] = await Promise.all([
      selectAllByUser<Store>(db, "shopify_connections", "id,shop_name,shop_domain,reporting_base_currency", user.id),
      db.from("settings").select("currency,fx_rate_override,fx_override_currency").eq("user_id", user.id).maybeSingle(),
    ]);
    if (settings.error) throw settings.error;
    if (!stores.length) return { ...empty, status: "empty" };
    const currency = settings.data?.currency || "EUR";
    const groups = readStoreGroups(metadata, stores.map(s => s.id));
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
    // Read one window per account, with the same Shopify sales, costs, FX and
    // profit agreements as the dashboard. Always use attributed sales here.
    const report = await getParticipationReport(db, user.id, {
      stores, groups, rates: new Map(rateList), current: range, previous: range, chart: range, includeStores: true,
      personalRevenue: true, periodSettlement: period !== "today" && period !== "yesterday",
      percentages: new Map(shares.map(s => [s.id, s.percentage])),
      expensePercentages: new Map(shares.map(s => [s.id, s.expenseOverride ?? s.percentage])),
      adSpendPercentages: new Map(shares.map(s => [s.id, s.adSpendOverride ?? s.expenseOverride ?? s.percentage])),
      profitBeforeAdsStores: new Set(shares.filter(s => s.profitBeforeAds).map(s => s.id)),
      positiveProfitStores: new Set(shares.filter(s => s.positiveOnly).map(s => s.id)),
    });
    const labels = new Map(groupReportingStores(stores, groups).map(s => [s.id, clean(s.shop_name) || clean(s.shop_domain.split(".")[0])]));
    const lines = report.overview!.stores.map(s => ({ name: labels.get(s.storeId) || "Loja",
      share: s.percentage, ads: s.adSpendPercentage, ...figures(s.current, toEuro) }))
      .sort((a, b) => b.revenue - a.revenue || b.profit - a.profit || a.name.localeCompare(b.name, "pt"));
    return { name, stores: lines, figures: figures(report.overview!.current, toEuro), status: "ok",
      fallback: report.salesUnavailable.length > 0, pendingAds: report.googleEstimatedAmount > 0,
      estimates: report.estimatedCosts || Number(report.comparison.current.paymentOrdersEstimated) > 0 };
  } catch {
    // Don't leak provider errors or silently rank a failed account as zero.
    return { ...empty, status: "failed" };
  }
}

/** Server-only, invoked from the guarded /admin page. IDs are read from
 * the server's own user directory, never from URL or client parameters. */
export async function readRanking(db: DB, period: Period): Promise<Ranking> {
  const { current } = dashboardRanges(period, zone);
  const accounts: AccountLine[] = [];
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
        accounts.push(await readAccount(db, user, current, period));
      }
    }));
    if (data.users.length < 100 || !users.length) break;
  }
  return { accounts: rankAccounts(accounts), period, ...current, checkedAt: new Date().toISOString() };
}
