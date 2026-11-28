/** Compact payment evidence, kept on the existing order (no event table). */
export type PaidBasket = { at: number; total: number; cur: string; units?: number; lines: number };
export type UpsellHistory = { paid?: PaidBasket; originAt?: number; events: [string, number][]; last?: string };

export function readUpsellHistory(value: any): UpsellHistory {
  const events = Array.isArray(value?.events) ? value.events.filter((e: any) =>
    Array.isArray(e) && typeof e[0] === "string" && Number.isFinite(e[1]) && e[1] > 0 && e[1] < 8.64e15) : [];
  return { ...(value?.paid && Number.isFinite(value.paid.total) ? { paid: value.paid } : {}), events,
    ...(Number.isFinite(value?.originAt) ? { originAt: value.originAt } : {}),
    ...(events.length ? { last: new Date(Math.max(...events.map((e: [string, number]) => e[1]))).toISOString() } : {}) };
}

/** Only an actual successful charge may add a replay event. Imports and order
 * edits never invent a payment time from Shopify's generic updated_at. */
export function recordPaidUpsell(stored: any, order: any, transaction?: any): UpsellHistory {
  const history = readUpsellHistory(stored?.globe ?? stored?.raw?.globe);
  if (order.test || order.cancelled_at || order.financial_status !== "paid") return history;
  const lines = Array.isArray(order.line_items) ? order.line_items : [];
  const at = Date.parse(transaction?.processed_at ?? transaction?.created_at ?? order.updated_at ?? order.processed_at ?? order.created_at ?? "");
  const next: PaidBasket = { at, total: Number(order.total_price), cur: String(order.currency ?? "").toUpperCase(),
    units: lines.reduce((n: number, l: any) => n + Math.max(0, Number(l.current_quantity ?? l.quantity) || 0), 0), lines: lines.length };
  if (!Number.isFinite(at) || !Number.isFinite(next.total)) return history;
  const live = stored?.live ?? stored?.raw?.live;
  const before = history.paid ?? (stored?.financial_status === "paid" ? {
    at: Date.parse(stored.processed_at ?? ""), total: Number(stored.total_price), cur: String(stored.currency ?? "").toUpperCase(),
    units: live?.units, lines: live?.lines ?? 0,
  } : undefined);
  history.originAt ??= before?.at || at;
  const more = before && (before.units != null ? next.units! > before.units : next.lines > before.lines);
  const id = transaction?.id == null ? "" : String(transaction.id);
  const increase = before && at >= before.at && more && next.total - before.total > 0.005;
  // Shopify does not promise delivery order. A distinct, earlier additional
  // charge may arrive after a later one has already confirmed the final basket.
  const delayed = before && history.events.length > 0 && at < before.at && at > history.originAt
    && next.total >= before.total && next.units != null && before.units != null && next.units >= before.units;
  if (id && transaction.status === "success" && ["sale", "capture"].includes(transaction.kind) && !transaction.test
    && before && at > history.originAt && before.cur === next.cur && (increase || delayed)
    && !history.events.some(e => e[0] === id)) history.events.push([id, at]);
  // Keep the last *confirmed* basket while a later addition remains unpaid.
  if (!before || at >= before.at) history.paid = next;
  return readUpsellHistory(history);
}
