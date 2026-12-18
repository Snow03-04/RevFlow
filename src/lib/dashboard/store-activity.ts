import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { selectAllIn } from "@/lib/supabase/paginate";

/** Live business activity, independent of connection status and report filters.
 * Use source orders so recent activity does not wait for a metrics recompute. */
export async function getDashboardStoreActivity(
  db: SupabaseClient<Database>, userId: string, storeIds: string[], now = new Date(),
): Promise<Map<string, "active" | "inactive">> {
  const since = new Date(now.getTime() - 72 * 60 * 60 * 1000).toISOString();
  const rows = await selectAllIn<{ shopify_connection_id: string }>(db, "orders", "shopify_connection_id",
    userId, "shopify_connection_id", storeIds, (query) => query
      .gte("processed_at", since).lte("processed_at", now.toISOString())
      .eq("test", false).is("cancelled_at", null));
  const activeIds = new Set(rows.map((row) => row.shopify_connection_id));
  return new Map(storeIds.map((id) => [id, activeIds.has(id) ? "active" : "inactive"]));
}

/** Stores with at least one valid order in [startUtc, endUtc), capped at `now`.
 * One existence read per store, so a busy store never hides a quiet one. */
export async function getStoresWithOrders(
  db: SupabaseClient<Database>, userId: string, storeIds: string[],
  startUtc: string, endUtc: string, now = new Date(),
): Promise<Set<string>> {
  const end = new Date(Math.min(Date.parse(endUtc), now.getTime() + 1)).toISOString();
  const found = await Promise.all([...new Set(storeIds)].map(async (id) => {
    const { data, error } = await db.from("orders").select("shopify_connection_id")
      .eq("user_id", userId).eq("shopify_connection_id", id)
      .gte("processed_at", startUtc).lt("processed_at", end)
      .eq("test", false).is("cancelled_at", null).limit(1);
    if (error) throw error;
    return data?.length ? id : null;
  }));
  return new Set(found.filter((id): id is string => id !== null));
}
