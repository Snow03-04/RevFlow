import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient, getCurrentUser } from "@/lib/supabase/server";
import {
  getPnlSettings,
  getPnlYearOverrides,
} from "@/lib/trackers/queries";
import {
  MONTH_NAMES,
  summariseMonth,
  pnlMonthGoogleEstimates,
  daysInMonth,
  type PnlReportInput,
  type PnlFees,
  type MonthSummary,
} from "@/lib/trackers/pnl";
import { PageHeader } from "@/components/dashboard/page-header";
import { PnlSheet } from "@/components/trackers/pnl-sheet";
import { PnlDashboard } from "@/components/trackers/pnl-dashboard";
import { PnlSettingsForm } from "@/components/trackers/pnl-settings-form";
import { PnlLive } from "@/components/trackers/pnl-live";
import { pnlUrl } from "@/lib/trackers/pnl-navigation";
import { cn, storeLabel } from "@/lib/utils";
import { getPnlSheetReport } from "@/lib/trackers/pnl-projection";
import { pnlShares } from "@/lib/dashboard/store-participation";
import { selectAllByUser } from "@/lib/supabase/paginate";
import type { NamedStore } from "@/lib/google/store-labels";
import type { Tables } from "@/types/database";
import { groupReportingStores, readStoreGroups, reportingSourceIds, reportingStoreId } from "@/lib/reporting-stores";

export const metadata: Metadata = { title: "P&L" };
export const dynamic = "force-dynamic";
// The month "Importar" action runs on this route and pulls a wide Shopify/Meta
// window before recomputing; give it headroom above the platform default.
export const maxDuration = 60;

function feesFor(
  override: { agency_fee_fb: number | null; agency_fee_google: number | null; transaction_fee: number | null } | null,
  def: PnlFees,
): PnlFees {
  return {
    feeFb: override?.agency_fee_fb != null ? Number(override.agency_fee_fb) : def.feeFb,
    feeGoogle:
      override?.agency_fee_google != null ? Number(override.agency_fee_google) : def.feeGoogle,
    txFee:
      override?.transaction_fee != null ? Number(override.transaction_fee) : def.txFee,
    paymentPct: def.paymentPct, // Shopify % — global, not overridable per month
  };
}

export default async function PnlPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; month?: string; scope?: string; campaign?: string; store?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const supabase = await createClient();
  const sp = await searchParams;
  if (sp.scope === "meta" || sp.scope === "google") {
    const legacy = new URLSearchParams(Object.entries(sp).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
    legacy.delete("scope");
    redirect(`/finance/${sp.scope}${legacy.size ? `?${legacy}` : ""}`);
  }

  const [settings, stores] = await Promise.all([
    getPnlSettings(supabase, user.id),
    selectAllByUser<NamedStore>(supabase, "shopify_connections", "id,shop_name,shop_domain", user.id, (q) => q.order("created_at")),
  ]);
  const groups = readStoreGroups(user.user_metadata ?? {}, stores.map(s => s.id));
  const reportingStores = groupReportingStores(stores, groups);
  const store = reportingStores.find(store => store.id === reportingStoreId(sp.store ?? "", groups));
  const sourceIds = store ? reportingSourceIds(store.id, groups) : undefined;
  if (sp.store && sp.store !== "all" && !store) notFound();
  const storeName = store ? storeLabel(store.shop_name, store.shop_domain) : undefined;
  const year = settings.base_year;
  const currency = settings.currency;
  const shares = new Map(stores.map((s) => [s.id, pnlShares(user.user_metadata ?? {}, reportingStoreId(s.id, groups), store?.id)]));
  const personal = [...shares.values()].some((s) => s.profit !== 1 || s.expenses !== 1 || s.ads !== 1);
  const partialStores = reportingStores.flatMap((s) => {
    const share = shares.get(s.id);
    if (!share || (share.profit === 1 && !share.profitBeforeAds)) return [];
    const percent = share.profit.toLocaleString("pt-PT", { style: "percent", maximumFractionDigits: 2 });
    const rule = share.positiveOnly ? " do lucro líquido positivo acumulado" : share.profitBeforeAds ? " antes da publicidade" : "";
    return [`${storeLabel(s.shop_name, s.shop_domain)} · ${percent}${rule}`];
  });
  const defaultFees: PnlFees = {
    feeFb: Number(settings.agency_fee_fb),
    feeGoogle: Number(settings.agency_fee_google),
    txFee: Number(settings.transaction_fee),
    paymentPct: Number(settings.payment_fee_pct ?? 0.025),
  };

  const now = new Date();
  const curMonth = now.getFullYear() === year ? now.getMonth() + 1 : 1;
  const view = sp.view ?? "month";
  const month = Math.min(12, Math.max(1, parseInt(sp.month ?? "") || curMonth));
  const prefix = `${year}-${String(month).padStart(2, "0")}`;
  const range = view === "dashboard" ? { from: `${year}-01-01`, to: `${year}-12-31` }
    : { from: `${prefix}-01`, to: `${prefix}-${daysInMonth(year, month)}` };
  const paymentCoverage = await selectAllByUser<Pick<Tables<"daily_metrics">, "shopify_connection_id" | "orders_count" | "payment_orders_actual" | "payment_orders_estimated" | "supplier_orders_priced" | "supplier_orders_unpriced">>(supabase,
    "daily_metrics", "shopify_connection_id,orders_count,payment_orders_actual,payment_orders_estimated,supplier_orders_priced,supplier_orders_unpriced", user.id,
    q => q.gte("date", range.from).lte("date", range.to));
  const coverage = paymentCoverage.filter(r => !sourceIds || sourceIds.includes(r.shopify_connection_id ?? ""))
    .reduce((n, r) => ({ actual: n.actual + Number(r.payment_orders_actual ?? 0), estimated: n.estimated + Number(r.payment_orders_estimated ?? 0),
      priced: n.priced + Number(r.supplier_orders_priced ?? 0), unpriced: n.unpriced + Number(r.supplier_orders_unpriced ?? 0),
      unknown: n.unknown + (r.supplier_orders_priced == null || r.supplier_orders_unpriced == null ? Number(r.orders_count) : 0),
    }), { actual: 0, estimated: 0, priced: 0, unpriced: 0, unknown: 0 });
  const query = new URLSearchParams(Object.entries(sp).filter((entry): entry is [string, string] => typeof entry[1] === "string")).toString();

  const tabs: { key: string; label: string; href: string }[] = [
    { key: "dashboard", label: "Resumo anual", href: pnlUrl(query, { view: "dashboard", month: null }) },
    ...MONTH_NAMES.map((name, i) => ({
      key: `m${i + 1}`,
      label: name.slice(0, 3),
      href: pnlUrl(query, { view: "month", month: String(i + 1) }),
    })),
    { key: "settings", label: "Definições", href: pnlUrl(query, { view: "settings" }) },
  ];
  const activeKey =
    view === "dashboard" ? "dashboard" : view === "settings" ? "settings" : `m${month}`;

  return (
    <div className="space-y-6">
      <PageHeader
        title="P&L"
        description={`${storeName ?? "Todas as lojas"} · ${year} · ${currency}${personal ? " · A minha participação" : ""}`}
      />

      <div className="flex gap-1 overflow-x-auto rounded-lg border border-border bg-card p-1 scrollbar-thin">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={t.href}
            className={cn(
              "whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
              activeKey === t.key
                ? "bg-primary/15 text-primary"
                : "text-muted-foreground hover:bg-accent hover:text-foreground",
            )}
          >
            {t.label}
          </Link>
        ))}
      </div>

      {view !== "settings" && <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-border bg-card px-4 py-3 text-xs">
        <span className="font-medium text-primary">Taxas Shopify automáticas</span>
        {personal && <p className="w-full text-muted-foreground">
          {partialStores.length > 0 && <span className="private-figure mb-1 block font-medium text-foreground">
            {partialStores.join("  /  ")}
            {partialStores.length < reportingStores.length && "  /  Restantes lojas · 100%"}
          </span>}
          A receita e o lucro seguem a tua participação em cada loja. Os custos e a publicidade seguem as percentagens que pagas.
          A margem e o ROAS usam os teus valores. As encomendas são contadas por inteiro.
          {[...shares.values()].some(s => s.positiveOnly) && <span className="mt-1 block">
            Nas lojas com participação só no lucro positivo, a P&amp;L mostra a variação da tua parte desde o início do período.
            Um acerto negativo reduz o lucro acumulado dessa loja no máximo até zero.
          </span>}
        </p>}
        <span className="text-muted-foreground">{coverage.actual} pagamentos confirmados{coverage.estimated > 0 ? ` · ${coverage.estimated} com taxa provisória` : ""}</span>
        <Link className="text-muted-foreground underline underline-offset-4" href={`/payments${store ? `?store=${store.id}` : ""}`}>Conferir taxas</Link>
        {coverage.estimated > 0 && <p className="w-full text-muted-foreground">As taxas provisórias são substituídas pelas taxas cobradas quando a Shopify confirmar os pagamentos.</p>}
        <p className="w-full border-t border-border pt-2 text-muted-foreground">
          Custos do fornecedor: {coverage.priced} encomendas com custo indicado
          {coverage.unpriced > 0 ? ` · ${coverage.unpriced} sem custo individual, calculadas com os preços disponíveis ou estimativas` : ""}
          {coverage.unknown > 0 ? ` · ${coverage.unknown} por verificar` : ""}.
          {(coverage.unpriced > 0 || coverage.unknown > 0) && <span className="text-amber-400"> Lucro provisório até confirmar estes custos.</span>}
          {store && <> <Link className="text-primary underline underline-offset-4" href={`/cogs-audit?store=${store.id}`}>Conferir encomendas</Link>.</>}
        </p>
      </div>}

      {view === "settings" ? (
        <>
          <PnlSettingsForm settings={settings} />
        </>
      ) : (
        await renderReport()
      )}
    </div>
  );

  async function renderReport() {
    const overrides = await getPnlYearOverrides(supabase, user!.id, year);
    const overrideByMonth = new Map(overrides.map((o) => [o.month, o]));
    const feesByMonth = MONTH_NAMES.map((_, i) => feesFor(overrideByMonth.get(i + 1) ?? null, defaultFees));
    const { days, googleEstimates: estimates } = await getPnlSheetReport(supabase, user!.id, range, currency, stores, shares, feesByMonth, store?.id, sourceIds);
    if (view !== "dashboard") return (
      <>
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-lg font-medium">{MONTH_NAMES[month - 1]} {year}</h2>
          <PnlLive key={store?.id ?? "all"} year={year} month={month} storeId={store?.id} />
        </div>
        <PnlSheet
          key={`${year}-${month}-${store?.id ?? "all"}`}
          year={year}
          month={month}
          currency={currency}
          defaultFees={defaultFees}
          override={overrideByMonth.get(month) ?? null}
          personal={personal}
          initialDays={days}
          readOnly
          storeId={store?.id}
          googleEstimates={pnlMonthGoogleEstimates(estimates, year, month)}
        />
      </>
    );
    const months: MonthSummary[] = [];
    for (let m = 1; m <= 12; m++) {
      const estimated = pnlMonthGoogleEstimates(estimates, year, m);
      const byDay = new Map(days.filter((d) => d.month === m).map((d) => [d.day, d]));
      // Include imported ad-only days even before the next stored projection.
      const rows: PnlReportInput[] = Array.from({ length: daysInMonth(year, m) }, (_, i) => {
        const d = byDay.get(i + 1);
        return {
          participation: d?.participation,
          paymentFees: d?.payment_fees == null ? undefined : Number(d.payment_fees),
          paymentAdjustment: Number(d?.payment_adjustment ?? 0),
          euOrderFees: Number(d?.eu_order_fees ?? 0),
          grossRevenue: Number(d?.gross_revenue ?? 0),
          refunds: Number(d?.refunds ?? 0),
          cogs: Number(d?.cogs ?? 0),
          adspendFb: Number(d?.adspend_fb ?? 0),
          adspendGoogle: Number(d?.adspend_google ?? 0) + (estimated[i + 1] ?? 0),
          orders: Number(d?.orders ?? 0),
        };
      });
      months.push(summariseMonth(m, rows, feesByMonth[m - 1]));
    }
    return <PnlDashboard months={months} currency={currency} personal={!store} />;
  }
}
