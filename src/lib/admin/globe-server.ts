import "server-only";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { Database, Tables } from "@/types/database";
import { addDaysYmd, todayYmd } from "@/lib/date";
import { getDashboardStoreActivity } from "@/lib/dashboard/store-activity";
import { readGlobeTimeline, type GlobeSettings } from "@/lib/live/globe";
import { globeSales } from "@/lib/live/sales";
import { groupGlobeSales } from "@/lib/live/reporting-stores";
import { readSalesReport, type SalesReport } from "@/lib/shopify/sales-report";
import { liveReportingSources, readStoreGroups, reportingStoreId, type StoreGroup } from "@/lib/reporting-stores";
import { readPacingSources } from "@/lib/ads/read-pacing";
import { sumPacing, type PacingAccount, type PacingReport } from "@/lib/ads/pacing";
import { adminGlobeTopic, globeMemberIndex, memberCount } from "./globe-members";

type DB = SupabaseClient<Database>;
type Member = Pick<User, "id" | "user_metadata">;
type Shop = Pick<Tables<"shopify_connections">, "id" | "user_id" | "status" | "shop_domain" | "shop_name" | "reporting_base_currency">;
type Preferences = GlobeSettings & { user_id: string };
export const display = { currency: "EUR", timeZone: "Europe/Lisbon" };
const settings: GlobeSettings = { currency: display.currency, timezone: display.timeZone, fx_rate_override: null, fx_override_currency: null };

// Directory lookup is server-only. Never accept member or shop IDs from the request.
async function members(db: DB) {
  const found = new Map<number, Member>();
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 100 });
    if (error) throw error;
    for (const { id, user_metadata } of data.users) {
      const index = globeMemberIndex(id);
      if (index >= 0) found.set(index, { id, user_metadata });
    }
    if (found.size === memberCount || data.users.length < 100) break;
  }
  if (found.size !== memberCount) throw Error("Incomplete private globe directory");
  return Array.from({ length: memberCount }, (_, index) => found.get(index)!);
}

// First collapse copies of the same physical shop, then apply brand groupings.
// Copies share their order IDs. Distinct Shopify domains in a brand do not.
export function portfolio(users: Member[], sources: Shop[], preferences: Preferences[]) {
  const shops = new Map<string, Shop>();
  const aliases = new Map<string, string>();
  const active = new Map<string, string[]>();
  const fxByStore = new Map<string, GlobeSettings>();
  const candidates: StoreGroup[] = [];
  const owned = users.map(user => {
    const { stores, groups } = liveReportingSources(sources.filter(s => s.user_id === user.id), user.user_metadata);
    const pref = preferences.find(p => p.user_id === user.id);
    for (const store of stores) {
      const domain = store.shop_domain.trim().toLowerCase() || store.id;
      const canonical = shops.get(domain) ?? store;
      if (!shops.has(domain)) {
        shops.set(domain, store);
        if (pref?.currency === display.currency) fxByStore.set(store.id, pref);
      }
      aliases.set(store.id, canonical.id);
      if (store.status !== "revoked") {
        const ids = active.get(canonical.id) ?? [];
        ids.push(store.id);
        active.set(canonical.id, ids);
      }
    }
    for (const group of groups) candidates.push({
      ...group, id: aliases.get(group.id)!, sourceIds: group.sourceIds.map(id => aliases.get(id)!),
    });
    return { ...user, ids: stores.map(s => s.id) };
  });
  const stores = [...shops.values()];
  const groups = readStoreGroups({ reporting_store_groups: candidates }, stores.map(s => s.id));
  const brand = (id: string) => reportingStoreId(aliases.get(id) ?? id, groups);
  return { owned, stores, aliases, groups, active, fxByStore, brand };
}
type Portfolio = ReturnType<typeof portfolio>;

async function resolvePortfolio(db: DB) {
  const users = await members(db);
  const ids = users.map(user => user.id);
  const [stores, prefs] = await Promise.all([
    db.from("shopify_connections").select("id,user_id,status,shop_domain,shop_name,reporting_base_currency")
      .in("user_id", ids).order("created_at").order("id"),
    db.from("settings").select("user_id,currency,timezone,fx_rate_override,fx_override_currency").in("user_id", ids),
  ]);
  if (stores.error || prefs.error) throw Error("Store scope unavailable");
  return portfolio(users, stores.data, prefs.data);
}

// Coalesce the initial reads. No session or admin authorization is cached.
let scope: { until: number; read: Promise<Portfolio> } | undefined;
function currentPortfolio(db: DB) {
  if (!scope || Date.now() >= scope.until) {
    const read = resolvePortfolio(db);
    scope = { until: Date.now() + 45_000, read };
    void read.catch(() => { if (scope?.read === read) scope = undefined; });
  }
  return scope.read;
}

async function sales(db: DB, p: Portfolio, day: string) {
  const range = { from: addDaysYmd(day, -7), to: day };
  const report: SalesReport = { days: [], unavailable: [], at: Date.now(), ...display };
  // Ask Shopify once per domain. Only try a second connection if the first
  // cannot read Analytics. Missing reports retain their real order evidence.
  const remaining = new Set(p.active.keys());
  for (let i = 0; remaining.size; i++) {
    const selection = new Set([...remaining].map(id => p.active.get(id)?.[i]).filter(Boolean));
    if (!selection.size) break;
    await Promise.all(p.owned.map(async owner => {
      const ids = owner.ids.filter(id => selection.has(id));
      if (!ids.length) return;
      const result = await readSalesReport(db, owner.id, range, ids, display);
      for (const item of result.days) {
        const storeId = p.aliases.get(item.storeId);
        if (!storeId || !selection.has(item.storeId)) continue;
        report.days.push({ ...item, storeId });
        remaining.delete(storeId);
      }
    }));
  }
  report.unavailable = [...remaining];
  return globeSales(report, day);
}

type Ad = PacingAccount & { providerKey?: string };
export function combinedPacing(p: Portfolio, day: string, accounts: Ad[]): PacingReport {
  const unique = new Map<string, Ad>();
  for (const row of accounts) {
    if (!row.storeId || !p.aliases.has(row.storeId)) continue;
    const storeId = p.brand(row.storeId);
    const key = row.providerKey ?? "unknown:" + storeId;
    const old = unique.get(key);
    if (!old || (row.forecast != null && (old.forecast == null || row.observedAt > old.observedAt))) {
      unique.set(key, { ...row, storeId });
    }
  }
  const rows = [...unique.values()];
  const full = sumPacing(rows);
  const brands = new Set(p.stores.map(s => p.brand(s.id)));
  return { day, ...display, full, total: full,
    stores: Object.fromEntries([...brands].map(id => [id, sumPacing(rows, new Map(), id)])) };
}

export type GlobePart = "state" | "orders" | "sales" | "activity" | "pacing";
export async function readAdminGlobe(db: DB, part: GlobePart, day: string | null) {
  const p = await currentPortfolio(db);
  const today = todayYmd(display.timeZone);
  if (part === "activity") {
    const result = await Promise.all(p.owned.map(u => getDashboardStoreActivity(db, u.id, u.ids)));
    const ids = new Set(result.flatMap(map => [...map].filter(([, state]) => state === "active").map(([id]) => p.brand(id))));
    return [...ids].map(id => ({ id, activity: "active" }));
  }
  if (part === "pacing") {
    const readings = await Promise.all(p.owned.filter(u => u.ids.length).map(u => readPacingSources(db, u.id, u.user_metadata, display)));
    if (readings.some(r => r.day !== today)) throw Error("Day changed");
    return combinedPacing(p, today, readings.flatMap(r => r.accounts));
  }
  if (part === "sales") return groupGlobeSales(await sales(db, p, today), p.groups);
  const state = await readGlobeTimeline(db, {
    owner: p.owned.map(u => u.id), day, settings, stores: p.stores, groups: p.groups,
    aliases: p.aliases, fxByStore: p.fxByStore, ordersOnly: part === "orders",
    sales: part === "orders" ? undefined : date => sales(db, p, date),
  });
  if (part === "orders") return { day: state.day, orders: state.orders, upsells: state.upsells };
  return day ? state : { ...state, topic: adminGlobeTopic(state.day) };
}
