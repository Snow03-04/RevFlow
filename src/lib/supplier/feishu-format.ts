/** Read the public Feishu v9 snapshot wire format. No remote JavaScript is run.
 * Only complete table snapshots are accepted; a changed protocol fails closed. */
type Field = { id: number; wire: number; value: number | Uint8Array };
type Message = Field[];
const invalid = () => new Error("Não foi possível interpretar todos os dados da sheet Feishu. Os custos anteriores foram mantidos.");
const decoder = new TextDecoder("utf-8", { fatal: true });

function varint(bytes: Uint8Array, cursor: { pos: number }): number {
  let value = 0;
  for (let shift = 0; shift < 49; shift += 7) {
    if (cursor.pos >= bytes.length) throw invalid();
    const byte = bytes[cursor.pos++];
    value += (byte & 127) * 2 ** shift;
    if (!(byte & 128)) return value;
  }
  throw invalid();
}

function message(bytes: Uint8Array): Message {
  const cursor = { pos: 0 }, fields: Message = [];
  while (cursor.pos < bytes.length) {
    const tag = varint(bytes, cursor), wire = tag & 7, id = Math.floor(tag / 8);
    if (!id) throw invalid();
    let value: number | Uint8Array;
    if (wire === 0) value = varint(bytes, cursor);
    else {
      const length = wire === 2 ? varint(bytes, cursor) : wire === 1 ? 8 : wire === 5 ? 4 : -1;
      if (length < 0 || cursor.pos + length > bytes.length) throw invalid();
      value = bytes.subarray(cursor.pos, cursor.pos + length);
      cursor.pos += length;
      if (wire === 1) value = new DataView(value.buffer, value.byteOffset, 8).getFloat64(0, true);
    }
    fields.push({ id, wire, value });
  }
  return fields;
}
function bytes(field: Field): Uint8Array {
  if (!(field.value instanceof Uint8Array) || field.wire !== 2) throw invalid();
  return field.value;
}
function sub(m: Message, id: number): Message[] { return m.filter(f => f.id === id).map(f => message(bytes(f))); }
function one(m: Message, id: number): Message { return sub(m, id)[0] ?? []; }
function num(m: Message, id: number, fallback = 0): number {
  const field = m.find(f => f.id === id);
  if (!field) return fallback;
  if (typeof field.value !== "number" || !Number.isFinite(field.value)) throw invalid();
  return field.value;
}
function str(m: Message, id: number): string {
  const field = m.find(f => f.id === id);
  return field ? decoder.decode(bytes(field)) : "";
}
function numbers(m: Message, id: number, doubles = false): number[] {
  return m.filter(f => f.id === id).flatMap(f => {
    if (typeof f.value === "number") return [f.value];
    const data = bytes(f), values: number[] = [], cursor = { pos: 0 };
    if (doubles && data.length % 8) throw invalid();
    while (cursor.pos < data.length) {
      if (doubles) { values.push(new DataView(data.buffer, data.byteOffset + cursor.pos, 8).getFloat64(0, true)); cursor.pos += 8; }
      else values.push(varint(data, cursor));
    }
    return values;
  });
}

export async function inflateFeishu(encoded: string): Promise<Uint8Array> {
  if (typeof encoded !== "string" || encoded.length > 8_000_000) throw invalid();
  const compressed = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("gzip"));
  const reader = stream.getReader(), chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 16_000_000) { await reader.cancel(); throw invalid(); }
    chunks.push(value);
  }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
  return result;
}

export async function feishuTabs(encoded: string) {
  const tabs: { gid: string; name: string; rows: number; columns: number }[] = [];
  for (const command of sub(message(await inflateFeishu(encoded)), 1)) {
    if (num(command, 1) !== 1) throw invalid();
    for (const mutation of sub(command, 2)) {
      if (num(mutation, 1) !== 3) continue;
      const properties = one(one(mutation, 3), 1);
      const gid = str(properties, 1), name = str(properties, 3).trim();
      const rows = num(properties, 4), columns = num(properties, 5);
      if (!/^[a-zA-Z0-9]+$/.test(gid) || !name || rows < 1 || columns < 1 || tabs.some(t => t.gid === gid)) throw invalid();
      tabs.push({ gid, name, rows, columns });
    }
  }
  if (!tabs.length) throw invalid();
  return tabs;
}

/** Use the explicit displayed currency, not the workbook locale or a stale
 * automatic format. An unrecognised currency is an error, never silently EUR. */
export function feishuCurrency(format: string): string {
  const normalized = format.replace(/\[\$-[^\]]+\]/g, ""); // locale, e.g. [$-en-US]
  if (/\b(?:AUD|CAD|NZD|HKD|SGD|CNY|RMB|JPY|CHF|RON|HUF|CZK|PLN)\b|[¥₹₩₽]|(?:A|C|NZ|HK|S)\$/i.test(normalized)) throw invalid();
  const currencies = [/[€]|\bEUR\b/i.test(normalized) && "EUR", /[$]|\bUSD\b/i.test(normalized) && "USD",
    /[£]|\bGBP\b/i.test(normalized) && "GBP"].filter(Boolean);
  if (currencies.length > 1 || /%/.test(normalized)) throw invalid();
  return currencies[0] || "";
}

type CellReferences = { strings: string[]; numbers: number[]; rich: Message[]; styles: Message[]; formats: Message[] };
function cellText(cell: Message, refs: CellReferences): string {
  const type = num(cell, 1), id = num(cell, 2, -1);
  if (type === 0) return "";
  const { strings } = refs;
  if (type === 3) {
    if (id < 0 || strings[id] == null) throw invalid();
    return strings[id];
  }
  if (type === 6) {
    const rich = refs.rich[id];
    if (!rich || strings[num(rich, 1, -1)] == null) throw invalid();
    return strings[num(rich, 1)];
  }
  // Totals outside order rows may contain formulas. Mark them explicitly;
  // never turn an unevaluated order price into a blank or zero.
  if ([4, 5, 7, 8].includes(type)) return "#FEISHU_UNRESOLVED#";
  if (type !== 2) throw invalid();
  const value = refs.numbers[id];
  if (id < 0 || !Number.isFinite(value)) throw invalid();
  const styleId = num(cell, 6, -1), styles = refs.styles, numberFormats = refs.formats;
  const style = styleId < 0 ? [] : styles[styleId];
  if (!style || style.some(f => f.id === 8)) throw invalid();
  const formatId = num(style, 1, num(style, 6, -1));
  if (formatId >= numberFormats.length) throw invalid();
  const currency = formatId < 0 ? "" : feishuCurrency(str(numberFormats[formatId], 2));
  return `${currency ? `${currency} ` : ""}${Number(value.toFixed(8))}`;
}

export async function feishuBlockRows(encoded: string, sheetId: string, rows: string[][], bounds: { rows: number; columns: number }) {
  for (const command of sub(message(await inflateFeishu(encoded)), 1)) {
    if (num(command, 1) !== 3 || str(command, 3) !== sheetId) throw invalid();
    for (const mutation of sub(command, 2)) {
      if (num(mutation, 1) !== 12) throw invalid();
      const values = one(mutation, 12), range = one(values, 1);
      if (str(range, 5) !== sheetId || values.some(f => f.id === 5)) throw invalid();
      const startRow = num(range, 1), startCol = num(range, 2), endRow = num(range, 3), endCol = num(range, 4);
      if (startRow < 0 || startCol < 0 || endRow > bounds.rows || endCol > bounds.columns || endRow <= startRow || endCol <= startCol || (endRow - startRow) * (endCol - startCol) > 1_000_000) throw invalid();
      const cells = one(values, 6), indices = numbers(cells, 1), definitions = sub(cells, 2);
      if (indices.length !== (endRow - startRow) * (endCol - startCol)) throw invalid();
      const refs = one(values, 2), formats = one(values, 4);
      const resolved: CellReferences = { strings: refs.filter(f => f.id === 2).map(f => decoder.decode(bytes(f))),
        numbers: numbers(refs, 1, true), rich: sub(refs, 3), styles: sub(formats, 1), formats: sub(formats, 2) };
      const text = definitions.map(cell => cellText(cell, resolved));
      for (let i = 0; i < indices.length; i++) {
        const row = startRow + Math.floor(i / (endCol - startCol)), col = startCol + i % (endCol - startCol);
        if (text[indices[i]] == null) throw invalid();
        (rows[row] ??= [])[col] = text[indices[i]];
      }
    }
  }
}

export function feishuRowsCsv(rows: string[][]): string {
  const header = rows.find(row => row?.some(Boolean));
  const column = header?.findIndex(text => /order|encomenda/i.test(text)) ?? -1;
  for (const row of rows) {
    if (!row?.includes("#FEISHU_UNRESOLVED#")) continue;
    const order = row[column >= 0 ? column : 0] ?? "";
    if (order === "#FEISHU_UNRESOLVED#" || (/\d/.test(order) && !/total|subtotal|saldo|balance/i.test(order)))
      throw new Error("A sheet Feishu contém uma fórmula sem resultado ou um valor não suportado numa encomenda. Usa um preço numérico; os custos anteriores foram mantidos.");
  }
  return rows.map(row => Array.from({ length: row.length }, (_, i) => `"${(row[i] ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
}
