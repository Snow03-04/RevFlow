import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AlertCircle, CheckCircle2, Megaphone, Chrome } from "lucide-react";
import { createClient, getCurrentUser } from "@/lib/supabase/server";
import { getConnections } from "@/lib/queries";
import { storeLabel } from "@/lib/utils";
import { groupReportingStores, readStoreGroups, reportingStoreId } from "@/lib/reporting-stores";
import { PageHeader } from "@/components/dashboard/page-header";
import { ConnectShopify } from "@/components/connections/connect-shopify";
import { ConnectShopifyToken } from "@/components/connections/connect-shopify-token";
import { ReimportOrders } from "@/components/connections/reimport-orders";
import { ConnectGoogleMock } from "@/components/connections/connect-google";
import { GoogleAdsScript } from "@/components/connections/google-ads-script";
import { GoogleBillingImport } from "@/components/connections/google-billing-import";
import { GoogleAccountMonitoring } from "@/components/connections/google-account-monitoring";
import { getScriptAccounts } from "@/lib/google/script-accounts";
import { readGoogleAccountState } from "@/lib/google/account-monitoring";
import { buildGoogleAdsScript, googleScriptLocalEndpoint } from "@/lib/google/script";
import { ConnectionCard } from "@/components/connections/connection-card";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export const metadata: Metadata = { title: "Connections" };
export const dynamic = "force-dynamic";
// The "Re-importar encomendas" action pulls ~6 months of orders + recomputes;
// give it headroom above the platform default so it isn't cut off.
export const maxDuration = 60;

const ERROR_MESSAGES: Record<string, string> = {
  invalid_shop: "That doesn't look like a valid Shopify domain.",
  state_mismatch: "Security check failed. Please try connecting again.",
  bad_hmac: "Could not verify the response from Shopify.",
  invalid_request: "The connection request was incomplete.",
  connection_failed:
    "We couldn't complete the connection. If only some people hit this, the Meta app is likely in Development mode or 'ads_read' isn't approved yet — add the person as a Tester in the Meta app (Roles), or take the app Live with App Review.",
  meta_denied:
    "Meta access was denied or unavailable. If the app is in Development mode, only people added as Admin/Developer/Tester can connect — add them under the Meta app's Roles, or complete App Review to go Live.",
  no_ad_accounts:
    "No ad accounts were found on this Meta profile. Make sure the person granted access to the Business/ad account during login (the account must exist and be visible to their Facebook user).",
  google_denied: "O acesso ao Google Ads foi negado.",
  google_not_configured:
    "Google Ads ainda não está configurado no servidor (faltam as credenciais da API). Usa 'dados de exemplo' por agora.",
  google_no_refresh:
    "O Google não devolveu um refresh token. Volta a ligar e aceita todas as permissões.",
  no_google_customers:
    "Não foram encontradas contas de Google Ads acessíveis nesta conta Google.",
};

export default async function ConnectionsPage({
  searchParams,
}: {
  searchParams: Promise<{
    shopify?: string;
    meta?: string;
    google?: string;
    error?: string;
    detail?: string;
  }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const supabase = await createClient();
  const sp = await searchParams;

  const { shopify, meta, google } = await getConnections(supabase, user.id);
  const groups = readStoreGroups(user.user_metadata ?? {}, shopify.map(store => store.id));
  const reportingStores = groupReportingStores(shopify, groups);
  const googleAccounts = (await Promise.all(shopify.map(async store =>
    (await getScriptAccounts(supabase, user.id, store)).map(account => ({
      storeId: store.id, storeName: storeLabel(store.shop_name, store.shop_domain), customerId: account.customerId,
      state: readGoogleAccountState(user.user_metadata ?? {}, store.id, account.customerId),
    })),
  ))).flat();
  // Ad accounts can be attributed to one of these Shopify stores.
  const storeOptions = reportingStores.map((s) => ({
    id: s.id,
    label: storeLabel(s.shop_name, s.shop_domain),
  }));
  const googleScripts = storeOptions.map((s) => ({
    storeId: s.id,
    label: s.label,
    localTesting: Boolean(googleScriptLocalEndpoint(s.id)),
    script: buildGoogleAdsScript({
      userId: user.id,
      storeId: s.id,
      storeName: s.label,
    }),
  }));
  const successMsg =
    sp.shopify === "connected"
      ? "Shopify connected — your store is syncing."
      : sp.meta === "connected"
        ? "Meta Ads connected — campaigns are syncing."
        : sp.google === "connected"
          ? "Google Ads ligado — as campanhas estão a sincronizar."
          : null;
  const errorMsg = sp.error ? ERROR_MESSAGES[sp.error] ?? "Something went wrong." : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Connections"
        description="Link your store and ad account. Use Atualizar to sync the latest data."
      />

      {successMsg && (
        <div className="flex items-center gap-2 rounded-lg border border-success/30 bg-success/10 p-3 text-sm text-success">
          <CheckCircle2 className="h-4 w-4" /> {successMsg}
        </div>
      )}
      {errorMsg && (
        <div className="flex flex-col gap-1 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4" /> {errorMsg}
          </span>
          {sp.detail && (
            <span className="break-words pl-6 font-mono text-xs text-destructive/80">
              {sp.detail}
            </span>
          )}
        </div>
      )}

      <GoogleBillingImport stores={storeOptions} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Shopify */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#95BF47]/15 text-[#95BF47]">
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor">
                  <path d="M15.3 3.3c-.1 0-.3.1-.4.1l-.7.2c-.4-1.1-1-1.6-1.9-1.6h-.2C11.5 1.3 10.9 1 10.4 1 8.6 1 7.7 3.3 7.4 4.4l-1.6.5c-.5.2-.5.2-.6.7L3.8 18.9l9.5 1.8 5.1-1.1S15.4 3.4 15.3 3.3zm-3.6.9-1.2.4c0-.6-.1-1.2-.3-1.7.7.1 1.2.8 1.5 1.3zm-2-1.6c.2.4.3 1 .3 1.7l-1.7.5c.3-1.2.9-1.9 1.4-2.2z" />
                </svg>
              </span>
              Shopify
            </CardTitle>
            <CardDescription>
              Sync orders, products, costs and refunds.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {shopify.length > 0 ? (
              <div className="space-y-3">
                {reportingStores.map((store) => (
                  <div key={store.id} className="space-y-3">
                    {store.sourceIds.length > 1 && (
                      <div className="px-1 text-sm font-medium">
                        {store.shop_name}
                        <p className="text-xs font-normal text-muted-foreground">
                          {store.sourceIds.length} lojas Shopify · vendas somadas, uma ligação de publicidade
                        </p>
                      </div>
                    )}
                    {shopify.filter(source => store.sourceIds.includes(source.id)).map(c => (
                  <ConnectionCard
                    key={c.id}
                    provider="shopify"
                    liveUpsells={c.auth_type === "client_credentials" && ["active", "error"].includes(c.status)
                      ? Array.isArray(c.webhook_ids) && c.webhook_ids.length === 4 : undefined}
                    id={c.id}
                    title={storeLabel(c.shop_name, c.shop_domain)}
                    subtitle={c.shop_domain}
                    status={c.status}
                    lastSyncedAt={c.last_synced_at}
                    error={c.last_sync_error}
                  />
                    ))}
                  </div>
                ))}
                <div className="border-t border-border pt-4">
                  <ConnectShopify />
                </div>
                <ConnectShopifyToken />
                <div className="border-t border-border pt-4">
                  <ReimportOrders />
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <ConnectShopify />
                <div className="relative">
                  <div className="absolute inset-0 flex items-center">
                    <span className="w-full border-t border-border" />
                  </div>
                  <div className="relative flex justify-center text-xs uppercase">
                    <span className="bg-card px-2 text-muted-foreground">ou</span>
                  </div>
                </div>
                <ConnectShopifyToken />
              </div>
            )}
          </CardContent>
        </Card>

        {/* Meta */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1877F2]/15 text-[#1877F2]">
                <Megaphone className="h-5 w-5" />
              </span>
              Meta Ads
            </CardTitle>
            <CardDescription>
              Sync campaign spend, purchases and ROAS.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {meta.length > 0 ? (
              <div className="space-y-3">
                {meta.map((c) => (
                  <ConnectionCard
                    key={c.id}
                    provider="meta"
                    id={c.id}
                    title={c.ad_account_name ?? c.ad_account_id}
                    subtitle={`${c.ad_account_id}${
                      c.account_currency ? ` · ${c.account_currency}` : ""
                    }`}
                    status={c.status}
                    lastSyncedAt={c.last_synced_at}
                    error={c.last_sync_error}
                    stores={storeOptions}
                    storeId={c.shopify_connection_id ? reportingStoreId(c.shopify_connection_id, groups) : null}
                  />
                ))}
                <div className="border-t border-border pt-4">
                  <Button asChild variant="outline" className="w-full">
                    <a href="/api/meta/connect">Reconnect / add account</a>
                  </Button>
                </div>
              </div>
            ) : (
              <Button asChild className="w-full">
                <a href="/api/meta/connect">
                  <Megaphone className="h-4 w-4" /> Connect Meta Ads
                </a>
              </Button>
            )}
          </CardContent>
        </Card>

        {/* Google Ads */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#4285F4]/15 text-[#4285F4]">
                <Chrome className="h-5 w-5" />
              </span>
              Google Ads
            </CardTitle>
            <CardDescription>
              Custo diário automático por script do Google Ads, ou ligação
              pela API (precisa de developer token aprovado).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {google.length > 0 ? (
              <div className="space-y-3">
                {google.map((c) => (
                  <ConnectionCard
                    key={c.id}
                    provider="google"
                    id={c.id}
                    title={c.customer_name ?? c.customer_id}
                    subtitle={`${c.customer_id}${
                      c.account_currency ? ` · ${c.account_currency}` : ""
                    }`}
                    status={c.status}
                    lastSyncedAt={c.last_synced_at}
                    error={c.last_sync_error}
                    stores={storeOptions}
                    storeId={c.shopify_connection_id ? reportingStoreId(c.shopify_connection_id, groups) : null}
                  />
                ))}
                <div className="border-t border-border pt-4">
                  <Button asChild variant="outline" className="w-full">
                    <a href="/api/google/connect">
                      <Chrome className="h-4 w-4" /> Reconnect / add account
                    </a>
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <Button asChild className="w-full">
                  <a href="/api/google/connect">
                    <Chrome className="h-4 w-4" /> Connect Google Ads
                  </a>
                </Button>
                <div className="relative">
                  <div className="absolute inset-0 flex items-center">
                    <span className="w-full border-t border-border" />
                  </div>
                  <div className="relative flex justify-center text-xs uppercase">
                    <span className="bg-card px-2 text-muted-foreground">ou</span>
                  </div>
                </div>
                <ConnectGoogleMock />
              </div>
            )}
            <GoogleAccountMonitoring accounts={googleAccounts} />
            <GoogleAdsScript options={googleScripts} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
