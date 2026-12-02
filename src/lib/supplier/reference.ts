/** Public supplier links only; shared by the client, server and sync worker. */
export type SupplierSheetRef = { id: string; gid: string; provider?: "feishu"; origin?: string };

export function parseSheetRef(value: string): SupplierSheetRef | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    if (url.hostname === "docs.google.com") {
      const id = url.pathname.match(/^\/spreadsheets\/d\/([a-zA-Z0-9_-]+)(?:\/|$)/)?.[1];
      return id ? { id, gid: value.match(/[#&?]gid=(\d+)/)?.[1] ?? "0" } : null;
    }
    if (!/^[a-z0-9-]+\.feishu\.cn$/.test(url.hostname)) return null;
    const id = url.pathname.match(/^\/sheets\/([a-zA-Z0-9]+)\/?$/)?.[1];
    const gid = url.searchParams.get("sheet") ?? "";
    return id && (!gid || /^[a-zA-Z0-9]+$/.test(gid))
      ? { id, gid, provider: "feishu", origin: url.origin } : null;
  } catch { return null; }
}

export function supplierSheetUrl(ref: SupplierSheetRef, gid = ref.gid): string {
  return ref.provider === "feishu"
    ? `${ref.origin}/sheets/${ref.id}${gid ? `?sheet=${encodeURIComponent(gid)}` : ""}`
    : `https://docs.google.com/spreadsheets/d/${ref.id}/edit#gid=${gid}`;
}

/** Preserve historical Google source_ref values exactly. */
export function supplierSourceRef(ref: SupplierSheetRef): string {
  return ref.provider === "feishu" ? `feishu:${new URL(ref.origin!).hostname}:${ref.id}:${ref.gid}` : `${ref.id}:${ref.gid}`;
}

export function supplierWorkbookRef(ref: SupplierSheetRef): string {
  return ref.provider === "feishu" ? `${ref.origin}:${ref.id}` : ref.id;
}

export function withSupplierTab(value: string, gid: string): string {
  const ref = parseSheetRef(value);
  if (!ref || !(ref.provider === "feishu" ? /^[a-zA-Z0-9]+$/ : /^\d+$/).test(gid)) return value;
  return supplierSheetUrl(ref, gid);
}
