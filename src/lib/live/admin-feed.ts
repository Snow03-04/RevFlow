import type { GlobeMessage, GlobeOrder, GlobeState } from "@/types/globe";
export type OrderSnapshot = Pick<GlobeState, "day" | "orders" | "upsells">;

/** A disconnected, dormant shop must not block celebrations for the whole
 * portfolio. Never waive verification for a store contributing to the total,
 * including a late payment on an older order. The source warning stays visible. */
export function dormantSalesGaps(keys: string[], unavailable: string[], active: { key: string }[] | null,
  byStore: Record<string, { n: number; rev: number }>, upsells: Iterable<{ order: { store: string } }>) {
  if (!active) return false;
  const missing = new Set(keys.filter(key => unavailable.includes(key)));
  if (missing.size === keys.length || active.some(s => missing.has(s.key))) return false;
  for (const id of missing) if (byStore[id]?.n || byStore[id]?.rev) return false;
  for (const event of upsells) if (missing.has(event.order.store)) return false;
  return true;
}

// Both owners of a shared store may trigger a refresh for the same sale.
// Keep only a signature: the globe animates and mutates its own order objects.
function signature(o: GlobeOrder) {
  return JSON.stringify([o.revision, o.paid, o.units, o.more, o.total, o.cur, o.upsells]);
}
export function createAdminFeed() {
  let day = "";
  let seen = new Map<string, string>();
  let transactions = new Set<string>();
  function seed(data: OrderSnapshot) {
    day = data.day;
    seen = new Map(data.orders.map(o => [o.id, signature(o)]));
    transactions = new Set(data.upsells?.map(e => e.id));
  }
  function changes(data: OrderSnapshot): GlobeMessage[] {
    if (day !== data.day) return [];
    const result: GlobeMessage[] = [];
    const current = new Set<string>();
    for (const o of data.orders) {
      current.add(o.id);
      if (!seen.has(o.id)) result.push({ t: "order", o });
      else if (seen.get(o.id) !== signature(o)) result.push({ t: "update", o });
    }
    for (const id of seen.keys()) if (!current.has(id)) result.push({ t: "cancel", id });
    // A payment arriving today may belong to a basket from yesterday.
    const sent = new Set<string>();
    for (const event of data.upsells ?? []) {
      if (current.has(event.order.id) || transactions.has(event.id) || sent.has(event.order.id)) continue;
      result.push({ t: "update", o: event.order });
      sent.add(event.order.id);
    }
    seed(data);
    return result;
  }
  return { seed, changes };
}
