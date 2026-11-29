import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Tables } from "@/types/database";
import { recomputeDailyMetrics } from "@/lib/metrics";
import { projectPnlMonth } from "@/lib/trackers/pnl-import";
import { projectRoasMonth } from "@/lib/trackers/roas-import";
import { selectAllByUser } from "@/lib/supabase/paginate";
import { todayYmd, ymdInTz } from "@/lib/date";

/** Refresh every affected month using dated order costs. Historical ROAS must
 * never be overwritten with today's flat catalogue cost. Errors reach the UI. */
export async function refreshCostDependents(
  db: SupabaseClient<Database>,
  userId: string,
  opts: { storeId?: string; months?: string[]; dates?: string[]; sales?: boolean; phase?: "metrics" | "pnl" | "roas" } = {},
): Promise<void> {
  // A store repair must not replay months that only contain other stores.
  // Besides unnecessary reads, that can exhaust a server action before the
  // affected store's current costs ever reach its reports.
  let firstOrderQuery = db.from("orders").select("processed_at")
    .eq("user_id", userId).order("processed_at").limit(1);
  if (opts.storeId) firstOrderQuery = firstOrderQuery.eq("shopify_connection_id", opts.storeId);
  const [
    { data: settings, error },
    { data: firstOrder, error: orderError },
    pnl,
    roas,
  ] = await Promise.all([
    db.from("settings").select("*").eq("user_id", userId).single(),
    firstOrderQuery.maybeSingle(),
    selectAllByUser<Tables<"pnl_settings">>(db, "pnl_settings", "*", userId),
    selectAllByUser<Tables<"roas_settings">>(db, "roas_settings", "*", userId),
  ]);
  if (error) throw error;
  if (orderError) throw orderError;
  if (!firstOrder) return;
  const timezone = settings?.timezone ?? "UTC";
  const from = ymdInTz(new Date(firstOrder.processed_at), timezone);
  const to = todayYmd(timezone);
  // Month-sized windows bound query and write sizes and preserve past dates.
  for (
    let year = Number(from.slice(0, 4)), month = Number(from.slice(5, 7));
    ;

  ) {
    const prefix = `${year}-${String(month).padStart(2, "0")}`;
    if (prefix > to.slice(0, 7)) break;
    if (opts.months && !opts.months.includes(prefix)) {
      if (++month > 12) { month = 1; year++; }
      continue;
    }
    const last = `${prefix}-${new Date(year, month, 0).getDate()}`;
    const changedDays = opts.dates?.filter(date => date.startsWith(prefix) && date <= to).sort();
    // Exact payment days avoid rereading every order of a month after one new
    // settlement. Legacy pending imports without dates retain the full repair.
    const range = changedDays?.length ? { from: changedDays[0], to: changedDays.at(-1)! }
      : { from: `${prefix}-01`, to: last < to ? last : to };
    if (!opts.phase || opts.phase === "metrics") await recomputeDailyMetrics(
      db,
      userId,
      range,
      { settings, storeId: opts.storeId },
    );
    if (pnl.length && (!opts.phase || opts.phase === "pnl"))
      await projectPnlMonth(db, userId, year, month, opts.sales ? { salesOnly: true } : { costsOnly: true });
    if (roas.length && (!opts.phase || opts.phase === "roas"))
      await projectRoasMonth(db, userId, year, month, { costsOnly: true });
    if (++month > 12) {
      month = 1;
      year++;
    }
  }
}
