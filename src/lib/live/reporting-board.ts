import type { LiveStore, LiveReading } from "@/types/live";
import { reportingStoreId, type StoreGroup } from "@/lib/reporting-stores";

/** Group existing snapshots without additional requests or changes to the source cache. */
export function groupLiveStores(stores: LiveStore[], groups: StoreGroup[]): LiveStore[] {
  if (!groups.length) return stores;
  const seen = new Set<string>();
  return stores.flatMap(store => {
    const id = reportingStoreId(store.id, groups);
    if (seen.has(id)) return [];
    seen.add(id);
    const group = groups.find(g => g.id === id);
    if (!group) return [store];
    const sources = stores.filter(s => group.sourceIds.includes(s.id));
    const ready = sources.flatMap(s => s.reading?.status === "ok" || s.reading?.status === "orders" ? [s.reading] : []);
    let reading: LiveReading | undefined;
    if (sources.length !== group.sourceIds.length || sources.some(s => !s.reading)) reading = undefined;
    else if (ready.length !== sources.length) reading = { status: "unavailable" };
    else {
      const readAt = ready.map(r => r.readAt).sort()[0];
      const purchases = ready.reduce((n, r) => n + r.purchases, 0);
      reading = ready.every(r => r.status === "ok")
        ? { status: "ok", purchases, readAt, carts: ready.reduce((n, r) => n + r.carts, 0), checkouts: ready.reduce((n, r) => n + r.checkouts, 0) }
        : { status: "orders", purchases, readAt };
    }
    const activity = sources.some(s => s.activity === "active") ? "active"
      : sources.some(s => s.activity === "unknown") ? "unknown"
      : sources.length !== group.sourceIds.length || sources.some(s => s.activity === "pending") ? "pending" : "inactive";
    return [{ ...store, id, name: group.name, domain: "", activity, reading }];
  });
}
