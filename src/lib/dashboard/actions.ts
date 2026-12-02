"use server";

import { createClient, getCurrentUser } from "@/lib/supabase/server";
import {
  getSettings,
  getStoreFxRates,
  getShopifyConnections,
} from "@/lib/queries";
import { getParticipationReport } from "./report";
import { dashboardRanges } from "@/lib/date";
import { readParticipation, usesPersonalRevenue } from "./store-participation";
import { resolveShopifyToken } from "@/lib/shopify/auth";
import { fetchShopifySessions } from "@/lib/shopify/analytics";
import { readStoreGroups, reportingSourceIds, reportingStoreId } from "@/lib/reporting-stores";

export interface WinStats {
  revenue: number;
  personalRevenue: boolean;
  orders: number;
  sessions: number;
  sessionsEstimated: boolean; // true = derived from orders (no analytics access)
  currency: string;
  rangeLabel: string;
}

// Fallback only: used when real Shopify session analytics access isn't granted.
// We estimate sessions from orders at the store's conversion rate. Tuned to this
// store's real rate (≈150 orders ÷ 10 404 sessions ≈ 1.44%) so the estimate
// lands close to reality until ShopifyQL sessions are unlocked.
const ASSUMED_CONVERSION_RATE = 0.0144;

/**
 * Stats for the shareable "win" card, for the current dashboard period. Fetched
 * lazily when the modal opens so the dashboard shell stays fast.
 */
export async function getShareWinStats(
  period: string,
  from?: string,
  to?: string,
  storeId?: string,
): Promise<WinStats | null> {
  const user = await getCurrentUser();
  if (!user) return null;
  const supabase = await createClient();

  const settings = await getSettings(supabase, user.id);
  const currency = settings?.currency ?? "USD";
  const tz = settings?.timezone ?? "UTC";
  const stores = await getShopifyConnections(supabase, user.id);
  const groups = readStoreGroups(user.user_metadata ?? {}, stores.map(s => s.id));
  if (storeId && !stores.some(s => s.id === storeId)) return null;
  if (storeId) storeId = reportingStoreId(storeId, groups);

  // Read every physical source in the selected reporting store, so its session
  // count uses the same Shopify sources as its revenue and conversion rate.
  let connections = supabase.from("shopify_connections")
    .select("id,shop_domain, access_token, auth_type, client_id")
    .eq("user_id", user.id).eq("status", "active");
  if (storeId) connections = connections.in("id", reportingSourceIds(storeId, groups));
  const [storeRates, { data: conns }] = await Promise.all([
    getStoreFxRates(supabase, user.id, currency, settings?.fx_rate_override),
    connections.order("created_at", { ascending: true }),
  ]);
  const metadata = user.user_metadata ?? {};
  const shares = new Map([...storeRates.keys()].map(id => [id, readParticipation(metadata, reportingStoreId(id, groups))]));
  const personalRevenue = !storeId && usesPersonalRevenue(metadata) && [...shares.values()].some(value => value !== 100);


  const { current, previous } = dashboardRanges(period, tz, from, to);

  /** Real, bot-filtered Shopify sessions — best-effort, never blocking. */
  async function realSessions(): Promise<number | null> {
    if (!conns?.length) return null;
    try {
      const values = await Promise.all(conns.map(async conn => fetchShopifySessions(
        conn.shop_domain,
        await resolveShopifyToken(conn),
        current.from,
        current.to,
      )));
      return values.every(value => value != null) ? values.reduce<number>((sum, value) => sum + Number(value), 0) : null;
    } catch {
      return null; // keep the estimate
    }
  }

  // The metrics read and the (slow) analytics call run CONCURRENTLY — the card
  // used to wait for ShopifyQL only after everything else had finished.
  const [comparison, real] = await Promise.all([
    getParticipationReport(supabase, user.id, { stores, groups, rates: storeRates, percentages: shares, current, previous, chart: current, storeId, personalRevenue }).then(report => report.comparison),
    realSessions(),
  ]);

  const orders = Number(comparison.current.ordersCount);
  const revenue = Number(comparison.current.revenue);

  // Fall back to an estimate so the card always shows something.
  const sessionsEstimated = real == null;
  const sessions = sessionsEstimated
    ? orders > 0
      ? Math.round(orders / ASSUMED_CONVERSION_RATE)
      : 0
    : real!;

  const rangeLabel =
    current.from === current.to
      ? current.from
      : `${current.from} → ${current.to}`;

  return { revenue, personalRevenue, orders, sessions, sessionsEstimated, currency, rangeLabel };
}
