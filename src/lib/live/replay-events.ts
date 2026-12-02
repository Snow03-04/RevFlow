import type { GlobeOrder } from "@/types/globe";

/** `amount` (the order's own currency) is only set on a payment the view inferred itself, before its record arrived. */
export type GlobeUpsell = { id: string; ts: number; order: GlobeOrder; amount?: number };
export type ReplayEvent = { ts: number; kind: "order" | "upsell"; order: GlobeOrder; id: string };

export function replayEvents(orders: GlobeOrder[], upsells: GlobeUpsell[], start: number, end: number): ReplayEvent[] {
  const result: ReplayEvent[] = orders.map(order => ({ kind: "order", order, id: order.id, ts: order.ts }));
  const ids = new Set<string>();
  for (const event of upsells) {
    if (event.ts < start || event.ts > end || event.order.test || ids.has(event.id)) continue;
    ids.add(event.id);
    result.push({ ...event, kind: "upsell" });
  }
  return result.sort((a, b) => a.ts - b.ts || (a.kind === b.kind ? a.id.localeCompare(b.id) : a.kind === "order" ? -1 : 1));
}
