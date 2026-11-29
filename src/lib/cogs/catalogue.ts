import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { selectAllByUser } from "@/lib/supabase/paginate";

type CatalogueTitle = { productId: string; title: string | null };

/** Reuse the existing compact catalogue, including distinct product titles,
 * instead of downloading every identical variant title for cost matching. */
export async function fetchCostCatalogue(db: SupabaseClient<Database>, userId: string, storeId: string | null): Promise<CatalogueTitle[]> {
  const { data, error } = await db.rpc("cogs_catalogue", { p_user_id: userId, p_store_id: storeId });
  if (!error) {
    if (!Array.isArray(data) || data.some(row => !row || typeof row !== "object" ||
      !("productId" in row) || typeof row.productId !== "string" || !("title" in row) ||
      (row.title !== null && typeof row.title !== "string"))) throw new Error("Catálogo de custos incompleto.");
    return data as CatalogueTitle[];
  }
  if (!["PGRST202", "42883"].includes(error.code)) throw error;
  const rows = await selectAllByUser<{ shopify_product_id: string; title: string | null }>(
    db, "products", "shopify_product_id,title", userId,
    q => storeId ? q.eq("shopify_connection_id", storeId) : q.is("shopify_connection_id", null),
  );
  return rows.map(row => ({ productId: row.shopify_product_id, title: row.title }));
}
