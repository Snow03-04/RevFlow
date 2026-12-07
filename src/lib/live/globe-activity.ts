import type { LiveStore } from "@/types/live";
import type { GlobeOrder, GlobeStore } from "@/types/globe";

const ACTIVE_WINDOW = 72 * 60 * 60_000;

/** Filter navigation only. Financial totals and the order stream keep every store. */
export function activeGlobeStores(stores: GlobeStore[], snapshots: LiveStore[] | null,
  sourceMap: Record<string, string>, orders: Iterable<GlobeOrder>, now = Date.now(), replaying = false) {
  const active = new Set<string>();
  if (!replaying) for (const store of snapshots ?? []) {
    if (store.activity === "active") active.add(sourceMap[store.id] ?? store.id);
  }
  for (const order of orders) {
    if (order.test || order.id.startsWith("test:")) continue;
    if (replaying || order.ts >= now - ACTIVE_WINDOW && order.ts <= now) active.add(order.store);
  }
  return stores.filter(store => active.has(store.key));
}
