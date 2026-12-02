import { redirect } from "next/navigation";
import { createClient, getAuthenticatedUser } from "@/lib/supabase/server";
import { Sidebar, MobileNav } from "@/components/dashboard/sidebar";
import { UserMenu } from "@/components/dashboard/user-menu";
import { SyncButton } from "@/components/dashboard/sync-button";
import { DataRefreshProvider } from "@/components/dashboard/data-refresh-provider";
import { StoreSwitcher } from "@/components/dashboard/store-switcher";
import { AssistantLazy } from "@/components/assistant/assistant-lazy";
import { Logo } from "@/components/brand";
import { storeLabel } from "@/lib/utils";
import { getShopifyConnections } from "@/lib/queries";
import { getMembership, hasAccess } from "@/lib/billing/server";
import { SubscriptionNotifications } from "@/components/subscriptions/subscription-notifications";
import { groupReportingStores, readStoreGroups } from "@/lib/reporting-stores";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/login");
  const membership = await getMembership(user.id);
  if (!hasAccess(membership)) redirect("/subscribe");

  const supabase = await createClient();
  const [{ data: profile }, stores] = await Promise.all([
    supabase
      .from("profiles")
      .select("full_name, avatar_url, email")
      .eq("id", user.id)
      .single(),
    getShopifyConnections(supabase, user.id),
  ]);
  const storeOptions = (stores ?? []).map((s) => ({
    id: s.id,
    label: storeLabel(s.shop_name, s.shop_domain),
  }));
  const groups = readStoreGroups(user.user_metadata ?? {}, stores.map(s => s.id));
  const reportingOptions = groupReportingStores(stores, groups).map(s => ({ id: s.id, label: storeLabel(s.shop_name, s.shop_domain), sourceIds: s.sourceIds }));

  return (
    <DataRefreshProvider key={user.id}>
    <div className="flex min-h-screen bg-background">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="app-header sticky top-0 z-30 flex h-16 items-center justify-between gap-2 border-b border-border bg-background/80 px-3 backdrop-blur-md sm:gap-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <div className="lg:hidden">
              <Logo showText={false} />
            </div>
            <StoreSwitcher stores={storeOptions} reportingStores={reportingOptions} />
            <span className="hidden truncate text-sm text-muted-foreground xl:inline">
              Olá{profile?.full_name ? `, ${profile.full_name.split(" ")[0]}` : ""}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1 sm:gap-3">
            <AssistantLazy />
            <SubscriptionNotifications key={user.id} />
            <SyncButton />
            <UserMenu
              email={profile?.email ?? user.email ?? ""}
              name={profile?.full_name ?? null}
              avatarUrl={profile?.avatar_url ?? null}
              isAdmin={membership.role === "admin"}
            />
          </div>
        </header>
        <MobileNav />
        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div className="w-full animate-fade-in">{children}</div>
        </main>
      </div>
    </div>
    </DataRefreshProvider>
  );
}
