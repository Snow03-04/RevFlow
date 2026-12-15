import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createClient, getCurrentUser } from "@/lib/supabase/server";
import { getSubscriptionData } from "@/lib/subscriptions/queries";
import { SubscriptionsManager } from "@/components/subscriptions/subscriptions-manager";
import { getBillingStores } from "@/lib/subscriptions/shopify-server";
import { ShopifySubscriptions } from "@/components/subscriptions/shopify-subscriptions";
import { todayYmd } from "@/lib/date";

export const metadata: Metadata = { title: "Subscrições" };
export const dynamic = "force-dynamic";
export default async function SubscriptionsPage({ searchParams }: { searchParams: Promise<{ store?: string; subscription?: string; view?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const params = await searchParams;
  try {
    const db = await createClient();
    if (params.view !== "manual" && !params.subscription) {
      const { data: settings } = await db.from("settings").select("timezone").eq("user_id", user.id).maybeSingle();
      const timezone = settings?.timezone || "Europe/Lisbon";
      const billing = await getBillingStores(db, user.id, todayYmd(timezone), params.store);
      return <ShopifySubscriptions key={params.store ?? "all"} {...billing} timezone={timezone} selected={params.store} />;
    }
    const data = await getSubscriptionData(db, user.id);
    return <SubscriptionsManager rows={data.rows} stores={data.stores} initialToday={data.today} timezone={data.timezone}
      selectedStore={params.store} selectedId={params.subscription} />;
  } catch {
    return <div className="mx-auto max-w-5xl space-y-4"><h1 className="text-3xl font-semibold">Subscrições</h1>
      <p role="alert" className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm">Não foi possível carregar as subscrições. Atualiza a página para tentar novamente.</p></div>;
  }
}
