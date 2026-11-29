import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Tables } from "@/types/database";
import { selectAllByUser } from "@/lib/supabase/paginate";
import { todayYmd, ymdInTz } from "@/lib/date";
import { refreshCostDependents } from "@/lib/cogs/refresh";
import { supplierConnection, upsertSupplierConnection } from "./connection";

type DB = SupabaseClient<Database>;
export interface SupplierRefreshPlan { storeId: string; url: string; revision: string; months: string[] }
export type SupplierRefreshPhase = "metrics" | "pnl" | "roas" | "finish";

async function readBinding(db: DB, userId: string, storeId?: string) {
  const { data, error } = await db.from("settings").select("supplier_sheet_url,timezone").eq("user_id", userId).single();
  if (error) throw error;
  const binding = supplierConnection(data.supplier_sheet_url, storeId);
  if (!binding?.storeId) throw new Error("A loja não tem uma sheet associada.");
  const store = await db.from("shopify_connections").select("id").eq("user_id", userId).eq("id", binding.storeId).maybeSingle();
  if (store.error) throw store.error;
  if (!store.data) throw new Error("A loja não está disponível nesta conta.");
  return { settings: data, binding };
}
async function revision(db: DB, userId: string, storeId: string) {
  const rows = await selectAllByUser<Tables<"order_supplier_costs">>(db, "order_supplier_costs",
    "order_number,cost,currency,paid,source_ref", userId, q => q.eq("shopify_connection_id", storeId));
  return createHash("sha256").update(JSON.stringify(rows.sort((a,b) => a.order_number.localeCompare(b.order_number)))).digest("hex");
}

/** Persist quotes once, then let short requests refresh each report/month. */
export async function planSupplierRefresh(db: DB, userId: string, selectedStoreId?: string): Promise<SupplierRefreshPlan> {
  const { settings, binding } = await readBinding(db, userId, selectedStoreId);
  const storeId = binding.storeId!;
  const { data: first, error } = await db.from("orders").select("processed_at")
    .eq("user_id", userId).eq("shopify_connection_id", storeId).order("processed_at").limit(1).maybeSingle();
  if (error) throw error;
  const months: string[] = [];
  if (first) {
    const from = ymdInTz(new Date(first.processed_at), settings.timezone);
    const to = todayYmd(settings.timezone).slice(0,7);
    for (let year=Number(from.slice(0,4)), month=Number(from.slice(5,7));;) {
      const key=`${year}-${String(month).padStart(2,"0")}`;
      if (key > to) break;
      months.push(key);
      if (++month > 12) { year++; month=1; }
    }
  }
  return { storeId, url: binding.url, revision: await revision(db,userId,storeId), months };
}

export async function runSupplierRefreshPhase(db: DB, userId: string, plan: SupplierRefreshPlan, phase: SupplierRefreshPhase, month?: string) {
  const { binding } = await readBinding(db,userId,plan.storeId);
  if (binding.url !== plan.url) throw new Error("A ligação mudou durante a atualização. Volta a aplicar os custos.");
  if (phase !== "finish") {
    if (!["metrics","pnl","roas"].includes(phase) || !month || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !plan.months.includes(month))
      throw new Error("Etapa de atualização inválida.");
    await refreshCostDependents(db,userId,{storeId:plan.storeId,months:[month],phase});
    return;
  }
  if (await revision(db,userId,plan.storeId) !== plan.revision)
    throw new Error("Os preços mudaram durante o recálculo. Volta a aplicar os custos para atualizar os relatórios.");
  // Compare-and-swap preserves concurrent changes to other store bindings.
  for (let attempt=0; attempt<3; attempt++) {
    const { settings, binding: latest } = await readBinding(db,userId,plan.storeId);
    if (latest.url !== plan.url) throw new Error("A ligação mudou durante a atualização.");
    const value=upsertSupplierConnection(settings.supplier_sheet_url,latest.url,plan.storeId,false);
    const {data,error}=await db.from("settings").update({supplier_sheet_url:value}).eq("user_id",userId)
      .eq("supplier_sheet_url",settings.supplier_sheet_url!).select("user_id");
    if(error) throw error;
    if(data?.length) return;
  }
  throw new Error("As ligações mudaram durante a atualização. Tenta novamente.");
}
