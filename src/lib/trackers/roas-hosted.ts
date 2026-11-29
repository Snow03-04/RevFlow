import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { todayYmd } from "@/lib/date";
import { projectRoasDecisionDays, projectRoasMonth } from "./roas-import";

type RoasRepair = { year?: number; month?: number; from?: string; to?: string; costsOnly?: boolean };

/** Ordinary imports cover the recent decision window. Explicit historical
 * repairs retain their original dates and may be delivered in smaller jobs. */
export async function projectHostedRoas(db: SupabaseClient<Database>, userId: string, payload: RoasRepair) {
  if (payload.year == null && payload.month == null) {
    if (payload.from || payload.to) throw new Error("ROAS repair month missing");
    const { data, error } = await db.from("settings").select("timezone").eq("user_id", userId).single();
    if (error) throw error;
    return projectRoasDecisionDays(db, userId, todayYmd(data.timezone ?? "UTC"));
  }
  const { year, month } = payload;
  if (!Number.isInteger(year) || year! < 2000 || year! > 9999 || !Number.isInteger(month) || month! < 1 || month! > 12)
    throw new Error("Invalid ROAS repair month");
  const prefix = `${year}-${String(month).padStart(2, "0")}-`;
  const last = new Date(Date.UTC(year!, month!, 0)).getUTCDate();
  const day = (value: string | undefined, fallback: number) => {
    if (value == null) return fallback;
    const n = Number(value.slice(8));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !value.startsWith(prefix) || n < 1 || n > last)
      throw new Error("Invalid ROAS repair date");
    return n;
  };
  const fromDay = day(payload.from, 1), toDay = day(payload.to, last);
  if (fromDay > toDay) throw new Error("Reversed ROAS repair range");
  return projectRoasMonth(db, userId, year!, month!, { fromDay, toDay, costsOnly: payload.costsOnly });
}
