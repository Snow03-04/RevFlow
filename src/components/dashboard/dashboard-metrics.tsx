import Link from "next/link";
import { BarChart3, ListChecks } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getParticipationReport } from "@/lib/dashboard/report";
import { getDashboardStoreActivity } from "@/lib/dashboard/store-activity";
import { dashboardRanges, lastNDays, todayYmd } from "@/lib/date";
import { getGoogleScriptWarnings } from "@/lib/google/script-health";
import type { NamedStore } from "@/lib/google/store-labels";
import { cogsImpact, cogsImpactWithEuFees } from "@/lib/profit";
import { KpiCard, type MetricFormat } from "@/components/dashboard/kpi-card";
import { CostBreakdown } from "@/components/dashboard/cost-breakdown";
import { AdPlatformBreakdown } from "@/components/dashboard/ad-platform-breakdown";
import { HeroMetric } from "@/components/dashboard/hero-metric";
import { ChartCard } from "@/components/charts/chart-card";
import { formatPercent } from "@/lib/utils";
import type { MetricsSummary } from "@/types";
import { googleOverspendTotal } from "@/lib/google/billing";
import { GoogleSpendWarning } from "@/components/dashboard/google-spend-warning";
import { DashboardLayouts } from "./dashboard-layouts";
import { StoreOverview, type OverviewStore } from "./store-overview";
import { AdSpendProgress } from "./ad-spend-progress";
import { RevenueCelebration } from "@/components/celebrations/revenue-celebration";
import { revenueMilestoneScope } from "@/lib/revenue-milestones";
import { reportingSourceIds, reportingStoreId, type StoreGroup } from "@/lib/reporting-stores";

// Hero KPIs — shown large at the top with accent colors
const HERO_KPIS: {
  key: keyof MetricsSummary;
  label: string;
  format: MetricFormat;
}[] = [
  { key: "revenue", label: "Receita", format: "currency" },
  { key: "profit", label: "Lucro estimado", format: "currency" },
];

// Secondary KPIs — shown smaller below
const SECONDARY_KPIS: {
  key: keyof MetricsSummary;
  label: string;
  format: MetricFormat;
}[] = [
  { key: "ordersCount", label: "Encomendas", format: "number" },
  { key: "unitsSold", label: "Itens encomendados", format: "number" },
  { key: "profitMargin", label: "Margem de lucro", format: "percent" },
  { key: "roas", label: "ROAS", format: "multiplier" },
  { key: "aov", label: "AOV", format: "currency" },
];

/**
 * The data-heavy part of the dashboard: reads the
 * range comparison + 30-day series, and renders the KPIs / cost breakdown /
 * charts. Rendered inside a keyed <Suspense> so switching period shows a skeleton
 * immediately and streams the fresh numbers in.
 */
export async function DashboardMetrics({
  userId,
  storeId,
  storeRates: pendingStoreRates,
  currency,
  tz,
  period,
  from,
  to,
  showAdBreakdown,
  googleScriptStores = [],
  googleAccountMetadata = {},
  storePercentages = new Map(),
  personalRevenue = false,
  expensePercentages = storePercentages,
  adSpendPercentages = expensePercentages,
  profitBeforeAdsStores,
  positiveProfitStores,
  overviewStores = [],
  groups = [],
}: {
  userId: string;
  storeId?: string; // undefined = all stores combined
  storeRates: Map<string, number> | Promise<Map<string, number>>; // per-store base→display FX
  currency: string;
  tz: string;
  period: string;
  from?: string;
  to?: string;
  showAdBreakdown: boolean;
  googleScriptStores?: NamedStore[];
  googleAccountMetadata?: Record<string, unknown>;
  storePercentages?: Map<string, number>;
  personalRevenue?: boolean;
  expensePercentages?: Map<string, number>;
  adSpendPercentages?: Map<string, number>;
  profitBeforeAdsStores?: ReadonlySet<string>;
  positiveProfitStores?: ReadonlySet<string>;
  overviewStores?: OverviewStore[];
  groups?: StoreGroup[];
}) {
  const supabase = await createClient();
  const storeRates = await pendingStoreRates;
  const { current, previous } = dashboardRanges(period, tz, from, to);
  const periodSettlement = current.from !== current.to || ["week", "month", "year"].includes(period);
  const chartRange = lastNDays(30, tz);
  const personalView = !storeId && [storePercentages, expensePercentages, adSpendPercentages]
    .some((values) => [...values.values()].some((value) => value !== 100));

  // Financial results read rollups; activity uses recent source orders and is
  // independent of the selected financial period.
  const [report, googleWarnings, googleOverspend, activity] = await Promise.all([
    getParticipationReport(supabase, userId, { stores: googleScriptStores, rates: storeRates,
      percentages: storePercentages, expensePercentages, adSpendPercentages, profitBeforeAdsStores, positiveProfitStores,
      periodSettlement,
      personalRevenue, current, previous, chart: chartRange, storeId, includeStores: overviewStores.length > 0, groups }),
    getGoogleScriptWarnings(supabase, userId, googleScriptStores, current, todayYmd(tz), overviewStores.length ? undefined : storeId, googleAccountMetadata),
    storeId ? Promise.all(reportingSourceIds(storeId, groups).map(id => googleOverspendTotal(supabase, userId, current, currency, id, adSpendPercentages))).then(values => values.reduce((a, b) => a + b, 0))
      : googleOverspendTotal(supabase, userId, current, currency, undefined, adSpendPercentages),
    getDashboardStoreActivity(supabase, userId, overviewStores.flatMap((store) => reportingSourceIds(store.id, groups))),
  ]);
  const { comparison, series, totalCurrent, googleEstimatedAmount } = report;
  const showPersonalRevenue = personalView && personalRevenue;
  const showStoreTotals = personalRevenue && storeId && (storePercentages.get(storeId) ?? 100) !== 100;
  const revenueLabel = showPersonalRevenue ? "A minha receita" : personalView ? "Receita total das lojas" : showStoreTotals ? "Receita total da loja" : undefined;
  const profitLabel = personalView ? "O meu lucro estimado" : showStoreTotals ? "Lucro estimado da loja" : undefined;
  const impact = showPersonalRevenue ? comparison.current : totalCurrent;
  const includesStore = (id: string) => !storeId || reportingSourceIds(storeId, groups).includes(id);
  const selectedWarnings = googleWarnings.filter((warning) => includesStore(warning.storeId));
  const pendingPersonalSpend = selectedWarnings.some((warning) => storeId || positiveProfitStores?.has(warning.storeId) || (adSpendPercentages.get(warning.storeId) ?? 100) > 0);
  const hasAdBreakdown = showAdBreakdown || selectedWarnings.length > 0 || totalCurrent.adSpendGoogle !== 0;

  const revenueSeries = series.map((p) => ({ date: p.date, value: p.revenue }));
  const spendSeries = series.map((p) => ({ date: p.date, value: p.adSpend }));
  const profitSeries = series.map((p) => ({ date: p.date, value: p.profit }));
  const roasSeries = series.map((p) => ({ date: p.date, value: p.roas }));

  const celebration = current.from === todayYmd(tz) && current.to === current.from &&
    !report.salesUnavailable.some(includesStore) ? (
    <RevenueCelebration value={comparison.current.revenue} currency={currency}
      scope={revenueMilestoneScope(googleScriptStores.map(store => store.id).sort().join(":"), current.from, currency,
        storeId ? [storeId] : googleScriptStores.map(store => store.id),
        showPersonalRevenue ? `personal:${tz}:${JSON.stringify([...storePercentages].sort())}` : `total:${tz}`)} />
  ) : null;

  const dashboard = (
    <div className="space-y-8">
      <section className="space-y-4">
        {personalView && !!positiveProfitStores?.size && <p className="text-xs text-muted-foreground">
          {!periodSettlement
            ? "Nas lojas com participação só no lucro positivo, o mínimo do dia é zero após publicidade."
            : "O lucro do período inclui os acertos da participação acumulada da P&L."}
        </p>}
        {report.salesUnavailable.some(includesStore) && <p className="text-xs text-muted-foreground">Vendas Shopify por confirmar · a mostrar o último cálculo disponível.</p>}
        {/* ── Hero KPIs: Revenue · Profit ── */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {HERO_KPIS.map((k) => (
            <HeroMetric
              key={k.key}
              value={Number(comparison.current[k.key])}
              currency={currency}
              profit={k.key === "profit"}
              daily={current.from === current.to}
              label={k.key === "profit" ? profitLabel : revenueLabel}
            />
          ))}
        </div>

        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border md:grid-cols-3 xl:grid-cols-6">
          {SECONDARY_KPIS.map((k) => (
            <KpiCard
              key={k.key}
              label={showPersonalRevenue && k.key === "aov" ? "Ticket médio das lojas" : k.label}
              value={Number(comparison.current[k.key])}
              format={k.format}
              currency={currency}
              compact
              privateFigure={k.key === "profitMargin"}
            />
          ))}
          <KpiCard
            label="COGS Impact"
            value={cogsImpact(impact.productCost, impact.revenue)}
            secondary={{ label: "c/ taxas UE", value: cogsImpactWithEuFees(impact.productCost, impact.euOrderFees, impact.revenue) }}
            format="percent"
            compact
          />
        </div>

        {/* ── Costs: COGS + Ad Spend = Total Costs ── */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          <h2 className="text-sm font-medium">{personalView ? "A minha parte dos custos e publicidade" : "Custos e publicidade"}</h2>
          <Link
            href={`/cogs-audit?range=${period === "today" || period === "yesterday" ? "today" : "last7"}`}
            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-primary"
          >
            <ListChecks className="h-3.5 w-3.5" />
            Ver COGS por encomenda
          </Link>
        </div>
        <div className={hasAdBreakdown ? "grid items-stretch gap-4 xl:grid-cols-[1.6fr_1fr]" : ""}>
        <CostBreakdown
          cogs={Number(comparison.current.productCost)}
          euOrderFees={Number(comparison.current.euOrderFees ?? 0)}
          adSpend={Number(comparison.current.adSpend)}
          paymentFees={Number(comparison.current.paymentFees)}
          paymentAdjustment={comparison.current.paymentAdjustment}
          paymentOrdersEstimated={comparison.current.paymentOrdersEstimated}
          shippingCost={Number(comparison.current.shippingCost)}
          currency={currency}
        />

        {/* ── Ad spend split by platform (Meta · Google · Total) ── */}
        {hasAdBreakdown && (
          <AdPlatformBreakdown
            meta={Number(comparison.current.adSpendMeta)}
            google={Number(comparison.current.adSpendGoogle)}
            currency={currency}
            googlePending={pendingPersonalSpend}
            googleEstimated={googleEstimatedAmount > 0}
            googleOverspend={googleOverspend}
          />
        )}
        </div>
        <GoogleSpendWarning warnings={selectedWarnings} estimatedAmount={googleEstimatedAmount} currency={currency} />
        {current.from === todayYmd(tz) && current.to === current.from && <AdSpendProgress storeId={storeId} />}
      </section>

      <section className="space-y-4">
        <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          <BarChart3 className="h-4 w-4" />
          Últimos 30 dias
          <span className="ml-auto text-xs font-normal">Conversão do período · {formatPercent(comparison.current.conversionRate)}</span>
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <ChartCard
            title={showPersonalRevenue ? "A minha receita" : "Receita"}
            subtitle="Receita líquida diária"
            data={revenueSeries}
            format="currency"
            currency={currency}
            color="hsl(var(--chart-1))"
          />

          <ChartCard
            title={personalView ? "O meu lucro estimado" : "Lucro estimado"}
            subtitle="Após os custos registados"
            data={profitSeries}
            format="currency"
            currency={currency}
            color="hsl(var(--chart-3))"
            privateFigure
          />
          <ChartCard
            title={personalView ? "A minha parte da publicidade" : "Publicidade"}
            subtitle="Meta + Google por dia"
            data={spendSeries}
            format="currency"
            currency={currency}
            color="hsl(var(--chart-2))"
          />
          <ChartCard
            title="ROAS"
            subtitle="Retorno da publicidade por dia"
            data={roasSeries}
            format="multiplier"
            type="bar"
            color="hsl(var(--chart-4))"
          />
        </div>
      </section>
    </div>
  );
  if (!report.overview) return <>{celebration}{dashboard}</>;
  return <>{celebration}<DashboardLayouts dashboard={dashboard} overview={<div className="space-y-6">
    {current.from === todayYmd(tz) && current.to === current.from && <AdSpendProgress storeId={storeId} />}
    <StoreOverview data={report.overview} stores={overviewStores.map((store) => ({ ...store, inactive: reportingSourceIds(store.id, groups).every(id => activity.get(id) === "inactive") }))}
      currency={currency} personalRevenue={personalRevenue} pendingStoreIds={[...new Set(googleWarnings.map((warning) => reportingStoreId(warning.storeId, groups)))]} />
    <GoogleSpendWarning warnings={googleWarnings} estimatedAmount={report.overview.stores.reduce((sum, store) => sum + store.googleEstimatedAmount, 0)} currency={currency} />
  </div>} /></>;
}
