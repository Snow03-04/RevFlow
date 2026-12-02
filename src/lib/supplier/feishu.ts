import "server-only";
import { parseSheetRef, supplierSheetUrl, type SupplierSheetRef } from "./reference";
import { feishuTabs, inflateFeishu, feishuBlockRows, feishuRowsCsv } from "./feishu-format";

const unavailable = () => new Error("Não consegui ler a sheet Feishu. Confirma que qualquer pessoa com o link pode ver e que o separador está selecionado. Os custos anteriores foram mantidos.");
const incomplete = () => new Error("A sheet Feishu devolveu dados incompletos ou um formato não suportado. Os custos anteriores foram mantidos.");
const MAX_BYTES = 12_000_000;
type Cookie = { name: string; value: string; domain: string; path: string; hostOnly: boolean };

/** A new anonymous session follows the public sharing flow. No browser cookies,
 * user account, app secret or persistent credential is used or stored. */
class PublicFeishuSession {
  private cookies: Cookie[] = [];
  private deadline = Date.now() + 45_000;
  constructor(private origin: string, private pageUrl: string) {}

  async request(url: URL, init: RequestInit = {}): Promise<Response> {
    const host = new URL(this.origin).hostname;
    if (url.protocol !== "https:" || url.port || url.username || url.password ||
      ![host, "accounts.feishu.cn", "login.feishu.cn"].includes(url.hostname)) throw unavailable();
    const remaining = this.deadline - Date.now();
    if (remaining <= 0) throw unavailable();
    const headers = new Headers(init.headers);
    const cookies = this.cookies.filter(c => (c.hostOnly ? url.hostname === c.domain :
      url.hostname === c.domain || url.hostname.endsWith(`.${c.domain}`)) &&
      (url.pathname === c.path || url.pathname.startsWith(c.path.endsWith("/") ? c.path : c.path + "/")));
    if (cookies.length) headers.set("Cookie", cookies.map(c => `${c.name}=${c.value}`).join("; "));
    const response = await fetch(url, { ...init, headers, redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(Math.min(15_000, remaining)) });
    for (const raw of response.headers.getSetCookie()) {
      const [pair, ...attributes] = raw.split(";"), equals = pair.indexOf("=");
      if (equals < 1) continue;
      const attrs = new Map(attributes.map(a => { const p = a.trim().indexOf("="); return p < 0 ? [a.trim().toLowerCase(), ""] : [a.trim().slice(0, p).toLowerCase(), a.trim().slice(p + 1)]; }));
      const domain = attrs.get("domain")?.replace(/^\./, "").toLowerCase() ?? url.hostname;
      if (domain !== "feishu.cn" && domain !== url.hostname) continue;
      const cookie = { name: pair.slice(0, equals), value: pair.slice(equals + 1), domain,
        path: attrs.get("path") || "/", hostOnly: !attrs.has("domain") };
      this.cookies = this.cookies.filter(c => !(c.name === cookie.name && c.domain === domain && c.path === cookie.path));
      const expired = attrs.has("expires") && Date.parse(attrs.get("expires")!) <= Date.now();
      if (attrs.get("max-age") !== "0" && !expired) this.cookies.push(cookie);
    }
    return response;
  }

  async open(url: string) {
    let target = new URL(url);
    for (let hop = 0; hop < 8; hop++) {
      const response = await this.request(target);
      const location = response.headers.get("location");
      if (response.status >= 300 && response.status < 400 && location) {
        await response.body?.cancel();
        target = new URL(location, target);
        continue;
      }
      if (!response.ok || target.origin !== this.origin) { await response.body?.cancel(); throw unavailable(); }
      await response.body?.cancel();
      return;
    }
    throw unavailable();
  }

  async json(path: string, init?: RequestInit): Promise<Record<string, unknown>> {
    const headers = new Headers(init?.headers);
    headers.set("Referer", this.pageUrl);
    const response = await this.request(new URL(path, this.origin), { ...init, headers });
    if (!response.ok) { await response.body?.cancel(); throw unavailable(); }
    const reader = response.body?.getReader();
    if (!reader) throw incomplete();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_BYTES) { await reader.cancel(); throw incomplete(); }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    const result = JSON.parse(new TextDecoder().decode(bytes));
    if (result?.code !== 0 || !result.data || typeof result.data !== "object") throw unavailable();
    return result.data;
  }
}

type BlockMeta = { blockId: string; range: { rowStart: number; rowEnd: number; colStart: number; colEnd: number } };
type Snapshot = { gzipTopSnapshot: string; gzipBlockMeta: string; blocks?: Record<string, string> };

async function openFeishu(ref: SupplierSheetRef) {
  if (ref.provider !== "feishu" || !ref.origin || !parseSheetRef(supplierSheetUrl(ref))) throw unavailable();
  const session = new PublicFeishuSession(ref.origin, supplierSheetUrl(ref));
  await session.open(supplierSheetUrl(ref));
  const data = await session.json("/space/api/v3/sheet/client_vars", {
    method: "POST", headers: { "Content-Type": "application/json", "Request-Id": crypto.randomUUID(), "x-command": "api.sheet.rce.message" },
    body: JSON.stringify({ token: ref.id, sheetRange: { sheetId: ref.gid }, memberId: String(Date.now()), schemaVersion: 9, clientVersion: "v0.0.1", openType: 0 }),
  });
  if (data.schemaVersion !== 9 || data.token !== ref.id || data.permStatusCode !== 0 || (Array.isArray(data.changesets) && data.changesets.length)) throw incomplete();
  const snapshot = data.snapshot as Snapshot;
  if (!snapshot?.gzipTopSnapshot || !snapshot.gzipBlockMeta) throw incomplete();
  const tabs = await feishuTabs(snapshot.gzipTopSnapshot);
  return { session, data, snapshot, tabs };
}

export async function listFeishuTabs(ref: SupplierSheetRef) {
  return (await openFeishu(ref)).tabs.map(({ gid, name }) => ({ gid, name }));
}

export async function fetchFeishuCsv(ref: SupplierSheetRef): Promise<string> {
  // Never save a changing default tab as though it were a stable store binding.
  if (!ref.gid) throw new Error("Seleciona o separador da sheet Feishu antes de guardar a ligação.");
  const { session, data, snapshot, tabs } = await openFeishu(ref);
  const tab = tabs.find(t => t.gid === ref.gid);
  if (!tab || data.sheetId !== ref.gid) throw incomplete();
  const metadata = JSON.parse(new TextDecoder().decode(await inflateFeishu(snapshot.gzipBlockMeta)));
  const blocks: BlockMeta[] = metadata?.[ref.gid]?.cellBlockMetas;
  if (!Array.isArray(blocks) || !blocks.length || blocks.length > 200 || tab.rows * tab.columns > 1_000_000) throw incomplete();
  const seen = new Set<string>();
  for (const block of blocks) {
    const r = block?.range;
    if (!block?.blockId || seen.has(block.blockId) || !r || ![r.rowStart, r.rowEnd, r.colStart, r.colEnd].every(Number.isInteger) ||
      r.rowStart < 0 || r.colStart < 0 || r.rowEnd <= r.rowStart || r.colEnd <= r.colStart || r.rowEnd > tab.rows || r.colEnd > tab.columns) throw incomplete();
    seen.add(block.blockId);
  }
  const loaded = { ...snapshot.blocks };
  const missing = blocks.filter(b => !loaded[b.blockId]);
  for (let i = 0; i < missing.length; i += 20) {
    const params = new URLSearchParams({ token: ref.id });
    for (const block of missing.slice(i, i + 20)) params.append("blockIds", block.blockId);
    const next = await session.json(`/space/api/v3/sheet/block?${params}`);
    if (!next.blocks || typeof next.blocks !== "object") throw incomplete();
    Object.assign(loaded, next.blocks);
  }
  const rows: string[][] = [];
  for (const block of blocks) {
    if (typeof loaded[block.blockId] !== "string") throw incomplete();
    await feishuBlockRows(loaded[block.blockId], ref.gid, rows, tab);
  }
  return feishuRowsCsv(rows);
}
