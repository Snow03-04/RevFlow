import "server-only";
import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Tables } from "@/types/database";
import { lastNDays } from "@/lib/date";
import { getSettings, getShopifyConnections } from "@/lib/queries";
import { groupReportingStores, readStoreGroups } from "@/lib/reporting-stores";
import { selectAllByUser } from "@/lib/supabase/paginate";
import { storeLabel } from "@/lib/utils";

type OrderCount = Pick<Tables<"daily_metrics">, "shopify_connection_id" | "orders_count">;
type Option = { id: string; label: string; sourceIds?: string[] };

// Shared by the header and the COGS picker for this request only. Never use
// the current report range, selected shop or profit share to rank shops.
export const getStoreSwitcherOptions = cache(async (
  db: SupabaseClient<Database>, userId: string, metadata: Record<string, unknown>,
) => {
  const [stores, settings] = await Promise.all([
    getShopifyConnections(db, userId),
    getSettings(db, userId),
  ]);
  const groups = readStoreGroups(metadata, stores.map(s => s.id));
  const storeOptions = stores.map(s => ({ id: s.id, label: storeLabel(s.shop_name, s.shop_domain) }));
  const reportingOptions = groupReportingStores(stores, groups).map(s => ({
    id: s.id, label: storeLabel(s.shop_name, s.shop_domain), sourceIds: s.sourceIds,
  }));
  const options = { storeOptions, reportingOptions };
  if (stores.length < 2) return options;

  const totals = new Map<string, number>();
  try {
    const { from, to } = lastNDays(30, settings?.timezone ?? "UTC");
    const rows = await selectAllByUser<OrderCount>(db, "daily_metrics", "shopify_connection_id,orders_count",
      userId, q => q.gte("date", from).lte("date", to).gt("orders_count", 0));
    for (const { shopify_connection_id: id, orders_count } of rows) {
      if (id) totals.set(id, (totals.get(id) ?? 0) + orders_count);
    }
  } catch {
    // A metrics outage must not prevent navigation or expose a partial ranking.
    console.warn("Store switcher: recent order counts unavailable");
    return options;
  }

  const count = (s: Option) => s.sourceIds
    ? s.sourceIds.reduce((sum, id) => sum + (totals.get(id) ?? 0), 0)
    : totals.get(s.id) ?? 0;
  const byOrders = (a: Option, b: Option) => count(b) - count(a)
    || a.label.localeCompare(b.label, "pt-PT", { sensitivity: "base" }) || a.id.localeCompare(b.id);
  storeOptions.sort(byOrders);
  reportingOptions.sort(byOrders);
  return options;
});
