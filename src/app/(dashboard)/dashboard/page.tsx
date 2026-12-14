import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { createClient, getCurrentUser } from "@/lib/supabase/server";
import {
  getSettings,
  getConnections,
  getStoreFxRates,
} from "@/lib/queries";
import { dashboardRanges } from "@/lib/date";
import { PageHeader } from "@/components/dashboard/page-header";
import { DashboardView } from "@/components/dashboard/dashboard-view";
import { ShareWin } from "@/components/dashboard/share-win";
import { ManualEntry } from "@/components/dashboard/manual-entry";
import { DashboardMetrics } from "@/components/dashboard/dashboard-metrics";
import { DashboardMetricsSkeleton } from "@/components/dashboard/skeletons";
import { EmptyState } from "@/components/dashboard/empty-state";
import { PendingPayments } from "@/components/dashboard/pending-payments";
import { readStoreParticipation, usesPersonalRevenue } from "@/lib/dashboard/store-participation";
import { readStoreHistory } from "@/lib/trackers/lifetime";
import { groupReportingStores, readStoreGroups, reportingStoreId } from "@/lib/reporting-stores";

export const metadata: Metadata = { title: "Dashboard" };
export const dynamic = "force-dynamic";
// Page reads are independent of the longer-running /api/sync import.
export const maxDuration = 30;

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{
    period?: string;
    from?: string;
    to?: string;
    store?: string;
    view?: string;
  }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const supabase = await createClient();
  const sp = await searchParams;

  // Light queries only — the shell (header + period buttons) paints immediately.
  const [settings, { shopify, meta, google }] = await Promise.all([
    getSettings(supabase, user.id),
    getConnections(supabase, user.id),
  ]);
  // Resolve the selected store from the URL; an unknown/stale id falls back to
  // "all stores" (undefined) so a bad link never shows an empty dashboard.
  const groups = readStoreGroups(user.user_metadata ?? {}, shopify.map(s => s.id));
  const reportingStores = groupReportingStores(shopify, groups);
  const storeId = shopify.some((s) => s.id === sp.store) ? reportingStoreId(sp.store!, groups) : undefined;
  const currency = settings?.currency ?? "USD";
  const tz = settings?.timezone ?? "UTC";
  const personalRevenue = usesPersonalRevenue(user.user_metadata ?? {});
  const participationStores = reportingStores.map((store) => ({ id: store.id, name: store.shop_name || store.shop_domain,
    ...readStoreParticipation(user.user_metadata ?? {}, store.id) }));
  const sourceShares = shopify.map(store => ({ id: store.id, ...readStoreParticipation(user.user_metadata ?? {}, reportingStoreId(store.id, groups)) }));
  const storePercentages = new Map(sourceShares.map(store => [store.id, store.percentage]));
  const expensePercentages = new Map(sourceShares.map(store => [store.id, store.expenseOverride ?? store.percentage]));
  const adSpendPercentages = new Map(sourceShares.map(store => [store.id, store.adSpendOverride ?? store.expenseOverride ?? store.percentage]));
  // Per-store base→display rates — each store's rows are converted by its own
  // rate before summing, so a EUR + HUF mix totals correctly.
  // Start FX now; the metrics boundary awaits it while the page controls render.
  const storeRates = getStoreFxRates(
    supabase,
    user.id,
    currency,
    settings?.fx_rate_override,
  );
  const hasConnections =
    shopify.length > 0 || meta.length > 0 || google.length > 0;

  if (!hasConnections) {
    return (
      <>
        <PageHeader
          title="Dashboard"
          description="Vendas, custos e lucro num só lugar."
        />
        <EmptyState
          title="Connect a store to get started"
          description="Link your Shopify store and Meta Ads account to start tracking revenue, ad spend and true profit in real time."
          ctaHref="/connections"
          ctaLabel="Connect Shopify & Meta"
        />
      </>
    );
  }

  const period = sp.period ?? "today";
  // Pure date math (no DB) — cheap enough to label the header in the shell.
  const { current } = dashboardRanges(period, tz, sp.from, sp.to);
  const rangeLabel =
    current.from === current.to
      ? current.from
      : `${current.from} → ${current.to}`;

  return (
    <div className="mx-auto max-w-7xl space-y-8">
      <PageHeader
        title="Dashboard"
        description="Vendas, custos e lucro num só lugar."
        actions={
          <div className="flex flex-wrap items-center gap-4">
            <ManualEntry currency={currency} stores={participationStores} personalRevenue={personalRevenue} />
            <ShareWin period={period} from={sp.from} to={sp.to} storeId={storeId} />
          </div>
        }
      />

      {/* The client view owns the period buttons + pending state: clicking a
          period swaps to the skeleton instantly (no server wait). The <Suspense>
          keyed on the range streams the first load and each fresh navigation. */}
      <DashboardView
        period={period}
        from={sp.from}
        to={sp.to}
        rangeLabel={rangeLabel}
        storeCount={reportingStores.length}
        footer={<Suspense fallback={null}>
          <PendingPayments userId={user.id} storeId={storeId} groups={groups} stores={shopify} currency={currency}
            storePercentages={expensePercentages} fxOverride={settings?.fx_rate_override}
            fxOverrideCurrency={settings?.fx_override_currency} supplierSheetUrl={settings?.supplier_sheet_url} />
        </Suspense>}
      >
        <Suspense
          key={`${period}:${sp.from ?? ""}:${sp.to ?? ""}:${storeId ?? "all"}`}
          fallback={<DashboardMetricsSkeleton />}
        >
          <DashboardMetrics
            userId={user.id}
            groups={groups}
            storeId={storeId}
            storeRates={storeRates}
            currency={currency}
            tz={tz}
            period={period}
            from={sp.from}
            to={sp.to}
            showAdBreakdown={meta.length > 0 || google.length > 0}
            googleScriptStores={shopify}
            googleAccountMetadata={user.user_metadata ?? {}}
            storePercentages={storePercentages}
            personalRevenue={personalRevenue}
            expensePercentages={expensePercentages}
            adSpendPercentages={adSpendPercentages}
            profitBeforeAdsStores={new Set(sourceShares.filter(s => s.profitBeforeAds).map(s => s.id))}
            positiveProfitStores={new Set(sourceShares.filter(s => s.positiveOnly).map(s => s.id))}
            overviewStores={reportingStores.map((store) => ({ id: store.id, domain: store.sourceIds.length > 1 ? `${store.sourceIds.length} lojas Shopify` : store.shop_domain, status: store.status,
              name: (store.status === "revoked" ? readStoreHistory(user.user_metadata ?? {}, store.id)?.periods.at(-1)?.name : null)
                || store.shop_name || store.shop_domain }))}
          />
        </Suspense>
      </DashboardView>
    </div>
  );
}
