import type { LiveStore } from "@/types/live";
import type { GlobeOrder, GlobeStore } from "@/types/globe";

const MAX_AGE = 90_000;
const ACTIVE_WINDOW = 72 * 60 * 60_000;

/** Count each physical Shopify once; two distinct sources of one brand still both count. */
export function summarizeGlobeActivity(stores: LiveStore[] | null, now = Date.now()) {
  if (!stores) return { carts: null, checkouts: null, purchases: null, partial: false, readAt: null };
  const unique = new Map<string, LiveStore>();
  for (const store of stores) {
    const key = store.domain?.trim().toLowerCase() || store.id;
    const prior = unique.get(key);
    const stamp = (s: LiveStore) => s.reading && "readAt" in s.reading ? Date.parse(s.reading.readAt) || 0 : 0;
    if (!prior || stamp(store) > stamp(prior)) unique.set(key, store);
  }
  let carts = 0, checkouts = 0, purchases = 0, sessions = 0, orders = 0, readAt = Infinity;
  for (const { reading } of unique.values()) {
    if (!reading || !("readAt" in reading)) continue;
    const at = Date.parse(reading.readAt);
    if (!Number.isFinite(at) || now - at > MAX_AGE || at > now + 30_000) continue;
    readAt = Math.min(readAt, at);
    purchases += reading.purchases; orders++;
    if (reading.status === "ok") { carts += reading.carts; checkouts += reading.checkouts; sessions++; }
  }
  return {
    carts: sessions || !unique.size ? carts : null,
    checkouts: sessions || !unique.size ? checkouts : null,
    purchases: orders || !unique.size ? purchases : null,
    partial: sessions < unique.size || orders < unique.size,
    readAt: Number.isFinite(readAt) ? readAt : null,
  };
}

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
