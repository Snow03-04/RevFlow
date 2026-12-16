/** Reporting preferences only. Membership is always intersected with the stores
 * already read for the authenticated owner; metadata never grants store access.
 * Source IDs stay unchanged in orders, costs, payments, webhooks and ad scripts. */
export const storeGroupsKey = "reporting_store_groups";
export type StoreGroup = { id: string; name: string; sourceIds: string[] };

export function readStoreGroups(metadata: Record<string, unknown>, ownedIds: string[]): StoreGroup[] {
  const raw = metadata[storeGroupsKey];
  if (!Array.isArray(raw)) return [];
  const owned = new Set(ownedIds), used = new Set<string>();
  const groups: StoreGroup[] = [];
  for (const value of raw.slice(0, 100)) {
    if (!value || typeof value !== "object" || typeof value.id !== "string" || !owned.has(value.id)
      || typeof value.name !== "string" || !value.name.trim() || !Array.isArray(value.sourceIds)) continue;
    const ids = [...new Set<string>(value.sourceIds.filter((id: unknown): id is string => typeof id === "string" && owned.has(id)))];
    if (ids.length < 2 || !ids.includes(value.id) || ids.some(id => used.has(id))) continue;
    ids.forEach(id => used.add(id));
    groups.push({ id: value.id, name: value.name.trim().slice(0, 100), sourceIds: ids });
  }
  return groups;
}

export function reportingStoreId(id: string, groups: StoreGroup[]): string {
  return groups.find(group => group.sourceIds.includes(id))?.id ?? id;
}

/** A retired Shopify source can still own the ad feed for its replacement.
 * Keep its recorded data only inside a brand that has a live source. This
 * scope is for reporting, never for calling Shopify with revoked credentials. */
export function liveReportingSources<T extends { id: string; status: string }>(owned: T[], metadata: Record<string, unknown>) {
  const eligible = owned.filter(s => s.status === "active" || s.status === "error" || s.status === "revoked");
  const live = new Set(eligible.filter(s => s.status !== "revoked").map(s => s.id));
  const groups = readStoreGroups(metadata, eligible.map(s => s.id))
    .filter(group => group.sourceIds.some(id => live.has(id)));
  const included = new Set(groups.flatMap(group => group.sourceIds));
  return { stores: eligible.filter(s => live.has(s.id) || included.has(s.id)), groups };
}

export function reportingSourceIds(id: string, groups: StoreGroup[]): string[] {
  return groups.find(group => group.sourceIds.includes(id))?.sourceIds ?? [id];
}

export function groupReportingStores<T extends { id: string; shop_name: string | null; shop_domain: string }>(stores: T[], groups: StoreGroup[]): (T & { sourceIds: string[] })[] {
  const seen = new Set<string>();
  return stores.flatMap(store => {
    const id = reportingStoreId(store.id, groups);
    if (seen.has(id)) return [];
    const primary = stores.find(s => s.id === id);
    if (!primary) return [{ ...store, sourceIds: [store.id] }];
    seen.add(id);
    const group = groups.find(g => g.id === id);
    return [{ ...primary, shop_name: group?.name ?? primary.shop_name,
      sourceIds: reportingSourceIds(id, groups).filter(source => stores.some(s => s.id === source)) }];
  });
}
