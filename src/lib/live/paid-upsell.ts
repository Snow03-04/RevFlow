import type { GlobeOrder } from "@/types/globe";
import type { GlobeUpsell } from "./replay-events";

/** Keep the order badge across redraws, but never reveal a future replay payment. */
export function hasPaidUpsell(order: GlobeOrder, history: Iterable<GlobeUpsell>, at = Infinity): boolean {
  if (order.test || order.id.startsWith("test:")) return false;
  if (order.upsells?.some(([, ts]) => ts <= at)) return true;
  for (const event of history) if (event.order.id === order.id && event.ts <= at) return true;
  return false;
}

const LOCAL = "local:";
const eventAmount = (event: GlobeUpsell): number | undefined => {
  if (event.amount != null) return event.amount;
  const transaction = event.id.slice(event.order.id.length + 1);
  return event.order.upsells?.find(entry => entry[0] === transaction)?.[2];
};

/** What an order's paid additions add up to at `at`: how many, their total and the latest one, in the
 * order's own currency. `extra` and `last` are null when an amount was never recorded: a partial sum
 * would understate it. The recorded payments win; one this view only inferred (`local:`) counts until
 * its record arrives, never on top of it. */
export function paidUpsellSummary(order: GlobeOrder, history: Iterable<GlobeUpsell>, at = Infinity): { count: number; extra: number | null; last: number | null } {
  if (order.test || order.id.startsWith("test:")) return { count: 0, extra: null, last: null };
  const recorded = new Map<string, [number, number | undefined]>(), inferred: [number, number | undefined][] = [];
  for (const [transaction, ts, amount] of order.upsells ?? []) if (ts <= at) recorded.set(`${order.id}:${transaction}`, [ts, amount]);
  for (const event of history) {
    if (event.order.id !== order.id || event.ts > at) continue;
    if (event.id.startsWith(LOCAL)) inferred.push([event.ts, event.amount]);
    else if (recorded.get(event.id)?.[1] == null) recorded.set(event.id, [event.ts, eventAmount(event)]);
  }
  const payments = (recorded.size ? [...recorded.values()] : inferred).sort((a, b) => a[0] - b[0]);
  const priced = (value: number | undefined): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;
  const latest = payments[payments.length - 1]?.[1];
  return { count: payments.length,
    extra: payments.length && payments.every(payment => priced(payment[1])) ? Math.round(payments.reduce((sum, payment) => sum + payment[1]!, 0) * 100) / 100 : null,
    last: priced(latest) ? latest : null };
}

/** Tracks confirmed purchases in native currency, independently of display FX.
 * Pending additions retain the last paid basket until Shopify confirms payment.
 * A snapshot seeds the baseline silently; only a new delivery can celebrate. */
export function createPaidUpsellTracker() {
  const seen = new Map<string, { revision: number; currency: string; paid?: GlobeOrder }>();
  return {
    clear() { seen.clear(); },
    delete(id: string) { seen.delete(id); },
    observe(order: GlobeOrder, celebrate = true): { accepted: boolean; upsell: boolean } {
      const previous = seen.get(order.id);
      const revision = order.revision || 0;
      if (previous && revision && previous.revision > revision) return { accepted: false, upsell: false };
      const baseline = previous?.currency === order.cur ? previous.paid : undefined;
      const moreItems = baseline && (order.units != null && baseline.units != null
        ? order.units > baseline.units : order.more > baseline.more);
      const upsell = !!(celebrate && baseline && order.paid && !order.test && !order.id.startsWith("test:")
        && moreItems && Number.isFinite(order.total) && order.total - baseline.total > 0.005);
      seen.set(order.id, { revision: Math.max(revision, previous?.revision || 0), currency: order.cur,
        paid: order.paid ? { ...order } : baseline });
      return { accepted: true, upsell };
    },
  };
}
