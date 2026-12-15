import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { serverEnv } from "@/lib/env";
import { resolveShopifyToken, type ShopifyConnAuth } from "@/lib/shopify/auth";
import { storeLabel } from "@/lib/utils";
import { assembleStore, domainSchema } from "./shopify";

// ShopPlan supplies a plan name. currentAppInstallation would only describe
// the RevFlow integration itself, not the merchant's other paid apps.
export async function planName(shop: ShopifyConnAuth): Promise<string | null> {
  if (!domainSchema.safeParse(shop.shop_domain).success) return null;
  try {
    const token = await resolveShopifyToken(shop);
    const response = await fetch(`https://${shop.shop_domain}/admin/api/${serverEnv.shopify.apiVersion}/graphql.json`, {
      method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(6000),
      headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token },
      body: JSON.stringify({ query: "query RevFlowStorePlan { shop { plan { publicDisplayName } } }" }),
    });
    if (!response.ok) return null;
    const value = (await response.json()).data?.shop?.plan?.publicDisplayName;
    return typeof value === "string" && value.trim() ? value.trim() : null;
  } catch {
    return null;
  }
}

export async function getBillingStores(db: SupabaseClient<Database>, userId: string, today: string, selected?: string) {
  let shops = db.from("shopify_connections").select("id,shop_domain,shop_name,access_token,auth_type,client_id")
    .eq("user_id", userId).in("status", ["active", "error"]).order("shop_name");
  if (selected) shops = shops.eq("id", selected);
  const [connections, readings] = await Promise.all([
    shops, db.from("shopify_subscription_snapshots").select("shopify_connection_id,shop_domain,plan,apps,synced_at").eq("user_id", userId),
  ]);
  if (connections.error) throw new Error("Não foi possível consultar as lojas.");
  const byId = new Map(readings.data?.map(r => [r.shopify_connection_id, r]));
  const now = Date.now();
  const stores = await Promise.all(connections.data.map(async shop => {
    const info = { id: shop.id, label: storeLabel(shop.shop_name, shop.shop_domain), domain: shop.shop_domain };
    const saved = byId.get(info.id);
    const data = saved?.shop_domain === info.domain ? saved : undefined;
    const snapshot = assembleStore(info, data, today, now);
    if (snapshot.status === "synced") return snapshot;
    // New shops show their plan immediately, even before the first full reading.
    return assembleStore(info, data, today, now, await planName(shop));
  }));
  return { stores, readError: !!readings.error };
}
