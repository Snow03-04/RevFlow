import { reportingStoreId, type StoreGroup } from "@/lib/reporting-stores";
import type { GlobeOrder, GlobeState } from "@/types/globe";
import type { GlobeSales } from "./sales";

export function groupGlobeSales(sales: GlobeSales, groups: StoreGroup[]): GlobeSales {
  if (!groups.length) return sales;
  const sourceMap = Object.fromEntries(groups.flatMap(g => g.sourceIds.map(id => [id, g.id])));
  return mapGlobeSales(sales, sourceMap);
}

/** Minute refreshes only see Shopify sources with access. Use the same
 * reporting keys as the globe, even when the primary source has retired. */
export function mapGlobeSales(sales: GlobeSales, sourceMap: Record<string, string>): GlobeSales {
  if (!Object.keys(sourceMap).length) return sales;
  const sourceDaily = sales.sourceDaily ?? sales.daily;
  const daily: GlobeSales["daily"] = {};
  for (const [day, values] of Object.entries(sourceDaily)) for (const [source, value] of Object.entries(values)) {
    const id = sourceMap[source] ?? source;
    const sum = (daily[day] ??= {})[id] ??= { amount: 0, n: 0 };
    sum.amount += value.amount; sum.n += value.n;
  }
  return { ...sales, daily, sourceDaily, sourceMap,
    unavailable: [...new Set(sales.unavailable.map(id => sourceMap[id] ?? id))] };
}

/** Preserve physical order IDs: both Shopify sources can have an order #1001. */
export function groupGlobeOrder(order: GlobeOrder, sourceMap: Record<string, string>): GlobeOrder {
  const source = order.sourceStore ?? order.store;
  return sourceMap[source] ? { ...order, sourceStore: source, store: sourceMap[source] } : order;
}

export function groupGlobeState(state: GlobeState, groups: StoreGroup[]): GlobeState {
  if (!groups.length) return state;
  const sourceMap = Object.fromEntries(groups.flatMap(g => g.sourceIds.map(id => [id, g.id])));
  const stores = state.stores.filter(s => !sourceMap[s.key] || sourceMap[s.key] === s.key)
    .map(s => ({ ...s, name: groups.find(g => g.id === s.key)?.name ?? s.name }));
  const index = new Map(stores.map((s, i) => [s.key, i]));
  const week: GlobeState["week"] = {};
  for (const [day, values] of Object.entries(state.week)) for (const [source, value] of Object.entries(values)) {
    const id = reportingStoreId(source, groups);
    const sum = (week[day] ??= {})[id] ??= { amount: 0, n: 0 };
    sum.amount += value.amount; sum.n += value.n;
  }
  const today: GlobeState["ads"]["today"] = {};
  for (const [source, value] of Object.entries(state.ads.today)) {
    const sum = today[reportingStoreId(source, groups)] ??= { amount: 0, meta: 0, google: 0 };
    sum.amount += value.amount; sum.meta += value.meta; sum.google += value.google;
  }
  return { ...state, stores, sourceMap, week, ads: { ...state.ads, today },
    orders: state.orders.map(o => groupGlobeOrder(o, sourceMap)),
    upsells: state.upsells?.map(u => ({ ...u, order: groupGlobeOrder(u.order, sourceMap) })),
    prev: state.prev.map(([time, amount, i]) => [time, amount, index.get(reportingStoreId(state.stores[i].key, groups))!]),
    sales: state.sales ? groupGlobeSales(state.sales, groups) : undefined };
}
