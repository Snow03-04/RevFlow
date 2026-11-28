import type { GlobeOrder } from "@/types/globe";
import type { GlobeUpsell } from "./replay-events";

/** Keep the order badge across redraws, but never reveal a future replay payment. */
export function hasPaidUpsell(order: GlobeOrder, history: Iterable<GlobeUpsell>, at = Infinity): boolean {
  if (order.test || order.id.startsWith("test:")) return false;
  if (order.upsells?.some(([, ts]) => ts <= at)) return true;
  for (const event of history) if (event.order.id === order.id && event.ts <= at) return true;
  return false;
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
