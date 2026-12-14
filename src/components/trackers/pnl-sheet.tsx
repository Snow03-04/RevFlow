"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Download, Loader2 } from "lucide-react";
import type { Tables } from "@/types/database";
import {
  calcPnlDay,
  daysInMonth,
  marginBand,
  pnlRatios,
  type PnlFees,
  type PnlReportDay,
} from "@/lib/trackers/pnl";
import { money, pct, mult, bandText } from "@/lib/trackers/format";
import {
  savePnlDay,
  savePnlMonthOverride,
  autofillPnlMonth,
} from "@/lib/trackers/actions";
import { NumCell, TextCell, PctCell, MoneyCell, useDebouncedSave } from "@/components/trackers/cells";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PnlAgencyFees } from "./pnl-agency-fees";

interface DayRow {
  paymentFees?: number;
  euOrderFees: number;
  paymentAdjustment: number;
  gross: number;
  refunds: number;
  cogs: number;
  adFb: number;
  adGoogle: number;
  orders: number;
  notes: string;
}

const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const NO_ESTIMATES: Record<number, number> = {};

export function PnlSheet({
  year,
  month,
  currency,
  defaultFees,
  override,
  initialDays,
  googleEstimates = NO_ESTIMATES,
  readOnly = false,
  personal = false,
  storeId,
}: {
  year: number;
  month: number;
  currency: string;
  defaultFees: PnlFees;
  override: Tables<"pnl_month_overrides"> | null;
  initialDays: PnlReportDay[];
  googleEstimates?: Record<number, number>;
  readOnly?: boolean;
  personal?: boolean;
  storeId?: string;
}) {
  const n = daysInMonth(year, month);
  const participation = useMemo(() => new Map(initialDays.map((d) => [d.day, d.participation])), [initialDays]);
  const debounce = useDebouncedSave();

  const configuredFees = useMemo<PnlFees>(() => ({
    feeFb: override?.agency_fee_fb != null ? Number(override.agency_fee_fb) : defaultFees.feeFb,
    feeGoogle:
      override?.agency_fee_google != null
        ? Number(override.agency_fee_google)
        : defaultFees.feeGoogle,
    txFee:
      override?.transaction_fee != null
        ? Number(override.transaction_fee)
        : defaultFees.txFee,
    paymentPct: defaultFees.paymentPct, // Shopify % — set in P&L Settings
  }), [defaultFees, override]);
  const [editableFees, setFees] = useState(configuredFees);
  const fees = editableFees;
  const previewAgencyFees = useCallback((next: Pick<PnlFees, "feeFb" | "feeGoogle">) => {
    setFees(prev => ({ ...prev, ...next }));
  }, []);

  useEffect(() => {
    setFees((prev) => prev.paymentPct === defaultFees.paymentPct && (!readOnly || prev.txFee === configuredFees.txFee) ? prev :
      { ...prev, paymentPct: defaultFees.paymentPct, ...(readOnly ? { txFee: configuredFees.txFee } : {}) });
  }, [defaultFees.paymentPct, readOnly, configuredFees.txFee]);

  const [rows, setRows] = useState<DayRow[]>(() => {
    const byDay = new Map(initialDays.map((d) => [d.day, d]));
    return Array.from({ length: n }, (_, i) => {
      const d = byDay.get(i + 1);
      return {
        paymentFees: d?.payment_fees == null ? undefined : Number(d.payment_fees),
        euOrderFees: Number(d?.eu_order_fees ?? 0),
        paymentAdjustment: Number(d?.payment_adjustment ?? 0),
        gross: Number(d?.gross_revenue ?? 0),
        refunds: Number(d?.refunds ?? 0),
        cogs: Number(d?.cogs ?? 0),
        adFb: Number(d?.adspend_fb ?? 0),
        adGoogle: Number(d?.adspend_google ?? 0),
        orders: Number(d?.orders ?? 0),
        notes: d?.notes ?? "",
      };
    });
  });

  // Days with an edit still in flight. The live-refresh below skips these so a
  // background sync can never overwrite what you're typing.
  const pendingDays = useRef<Set<number>>(new Set());

  function persistDay(day: number, r: DayRow) {
    if (readOnly) return;
    pendingDays.current.add(day);
    debounce(`day-${day}`, async () => {
      try {
        await savePnlDay({
          year,
          month,
          day,
          gross_revenue: r.gross,
          refunds: r.refunds,
          cogs: r.cogs,
          adspend_fb: r.adFb,
          adspend_google: r.adGoogle,
          orders: r.orders,
          notes: r.notes || null,
        });
      } finally {
        pendingDays.current.delete(day);
      }
    });
  }

  /**
   * Keep the sheet live. The cron (and each background sync) refreshes this
   * month's rows server-side; when the refreshed props arrive we merge them in.
   * Without this the sheet was frozen at whatever it held on mount — `rows` is
   * seeded from `initialDays` ONCE and the `year-month` key never changes, so
   * new data only showed up after a hard reload. Days with a pending edit are
   * left alone, and identical data returns the previous array so there's no
   * needless re-render.
   */
  useEffect(() => {
    setRows((prev) => {
      const byDay = new Map(initialDays.map((d) => [d.day, d]));
      let changed = false;
      const next = prev.map((row, i) => {
        const day = i + 1;
        const d = byDay.get(day);
        if ((!d && !readOnly) || pendingDays.current.has(day)) return row;
        const merged: DayRow = {
          paymentFees: d?.payment_fees == null ? undefined : Number(d.payment_fees),
          euOrderFees: Number(d?.eu_order_fees ?? 0),
          paymentAdjustment: Number(d?.payment_adjustment ?? 0),
          gross: Number(d?.gross_revenue ?? 0),
          refunds: Number(d?.refunds ?? 0),
          cogs: Number(d?.cogs ?? 0),
          adFb: Number(d?.adspend_fb ?? 0),
          adGoogle: Number(d?.adspend_google ?? 0),
          orders: Number(d?.orders ?? 0),
          notes: d?.notes ?? "",
        };
        const same =
          merged.paymentFees === row.paymentFees && merged.paymentAdjustment === row.paymentAdjustment &&
          merged.gross === row.gross &&
          merged.refunds === row.refunds &&
          merged.cogs === row.cogs && merged.euOrderFees === row.euOrderFees &&
          merged.adFb === row.adFb &&
          merged.adGoogle === row.adGoogle &&
          merged.orders === row.orders &&
          merged.notes === row.notes;
        if (same) return row;
        changed = true;
        return merged;
      });
      return changed ? next : prev;
    });
  }, [initialDays, readOnly]);

  function updateRow(idx: number, patch: Partial<DayRow>) {
    if (readOnly) return;
    setRows((prev) => {
      const next = [...prev];
      next[idx] = { ...next[idx], ...patch,
        // A manual sale edit no longer represents the imported fee amount.
        ...("gross" in patch || "orders" in patch ? { paymentFees: undefined } : {}) };
      persistDay(idx + 1, next[idx]);
      return next;
    });
  }

  function updateFees(patch: Partial<PnlFees>) {
    if (readOnly) return;
    setFees((prev) => {
      const next = { ...prev, ...patch };
      debounce("override", async () => {
        try {
        const result = await savePnlMonthOverride({
          year,
          month,
          agency_fee_fb: next.feeFb,
          agency_fee_google: next.feeGoogle,
          transaction_fee: next.txFee,
        });
        if (!result.ok) alert(result.error ?? "Não foi possível guardar as taxas.");
        } catch { alert("Não foi possível guardar as taxas. Tenta novamente."); }
      });
      return next;
    });
  }

  // Compute every row + running cumulative profit.
  const computed = useMemo(() => {
    let cumulative = 0;
    return rows.map((r, i) => {
      const c = calcPnlDay(
        {
          participation: participation.get(i + 1),
          paymentFees: r.paymentFees,
          euOrderFees: r.euOrderFees,
          paymentAdjustment: r.paymentAdjustment,
          grossRevenue: r.gross,
          refunds: r.refunds,
          cogs: r.cogs,
          adspendFb: r.adFb,
          adspendGoogle: r.adGoogle + (googleEstimates[i + 1] ?? 0),
          orders: r.orders,
        },
        fees,
      );
      cumulative += c.profit;
      // The costs paid by a partner can differ from the costs deducted before sharing profit.
      const allocation = c.profit - (c.netRevenue - c.totalCosts + r.paymentAdjustment);
      return { ...c, cumulative, allocation };
    });
  }, [rows, fees, googleEstimates, participation]);

  // Month totals — recomputed live whenever a row or a fee assumption changes.
  const totals = useMemo(() => {
    const t = {
      orders: 0,
      gross: 0,
      refunds: 0,
      netRevenue: 0,
      cogs: 0,
      euOrderFees: 0,
      adFb: 0,
      adGoogle: 0,
      agencyFeeFb: 0,
      agencyFeeGoogle: 0,
      paymentFee: 0, paymentAdjustment: 0,
      totalCosts: 0,
      allocation: 0,
      profit: 0,
      ratioProfit: 0, ratioSpend: 0, ratioCogs: 0, ratioEuFees: 0,
    };
    rows.forEach((r, i) => {
      const c = computed[i];
      t.orders += r.orders;
      t.gross += r.gross;
      t.refunds += r.refunds;
      t.netRevenue += c.netRevenue;
      t.cogs += r.cogs - r.euOrderFees;
      t.euOrderFees += r.euOrderFees;
      t.adFb += r.adFb;
      t.adGoogle += r.adGoogle + (googleEstimates[i + 1] ?? 0);
      t.agencyFeeFb += c.agencyFeeFb;
      t.agencyFeeGoogle += c.agencyFeeGoogle;
      t.paymentFee += c.paymentFee;
      t.paymentAdjustment += r.paymentAdjustment;
      t.totalCosts += c.totalCosts;
      t.allocation += c.allocation;
      t.profit += c.profit;
      t.ratioProfit += c.ratioProfit;
      t.ratioSpend += c.ratioSpend;
      t.ratioCogs += c.ratioCogs;
      t.ratioEuFees += c.ratioEuFees ?? 0;
    });
    return { ...t, ...pnlRatios(t.netRevenue, t) };
  }, [rows, computed, googleEstimates]);

  const showAllocation = personal && (Math.abs(totals.allocation) >= .005 || computed.some(c => Math.abs(c.allocation) >= .005));
  const C = currency;

  const [importing, startImport] = useTransition();
  function runImport() {
    if (readOnly) return;
    if (
      !confirm(
        "Re-importar Gross Revenue, Refunds, COGS (Shopify), Adspend FB (Meta) e Adspend Google (Google Ads) deste mês? Substitui esses campos; mantém apenas as Notes.\n\nA folha já se atualiza sozinha — isto é só para forçar agora.",
      )
    )
      return;
    // Deliberately the LIGHT import (no Shopify/Meta pull): it re-projects the
    // sheet from already-synced metrics, so it returns immediately instead of
    // timing out. To genuinely re-pull old history, use "Re-importar encomendas
    // (histórico)" on the Connections page.
    startImport(async () => {
      const res = await autofillPnlMonth(year, month);
      if (!res.ok) alert(res.error ?? "Falha ao importar.");
      else window.location.reload();
    });
  }

  function numberCell(value: number, onChange: (value: number) => void, step = "0.01") {
    return readOnly ? <span className="block min-w-[72px] whitespace-nowrap px-2 py-1.5 text-right tabular-nums">{step === "1" ? value : money(value, C)}</span>
      : <NumCell value={value} onChange={onChange} step={step} />;
  }

  return (
    <div className="space-y-4">
      {/* Per-month assumptions — kept visually quiet so it doesn't compete with the sheet. */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg border border-border bg-muted/20 px-4 py-2.5">
        <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Pressupostos deste mês
        </span>
        {readOnly ? <PnlAgencyFees
          year={year} month={month} feeFb={configuredFees.feeFb} feeGoogle={configuredFees.feeGoogle}
          overrideFb={override?.agency_fee_fb ?? null} overrideGoogle={override?.agency_fee_google ?? null}
          onChange={previewAgencyFees}
        /> : <><label className="flex items-center gap-2 text-sm text-muted-foreground">
          Agency Fee FB
          <PctCell value={fees.feeFb} onChange={(v) => updateFees({ feeFb: v })} />
        </label>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          Agency Fee Google
          <PctCell
            value={fees.feeGoogle}
            onChange={(v) => updateFees({ feeGoogle: v })}
          />
        </label></>}
        {!readOnly && <label className="flex items-center gap-2 text-sm text-muted-foreground">
          Taxa fixa geral
          <MoneyCell
            value={fees.txFee}
            onChange={(v) => updateFees({ txFee: v })}
            currency={C}
          />
        </label>}
        <span className="text-xs text-muted-foreground">Taxas Shopify incluídas automaticamente, uma vez por pagamento.</span>
        {!readOnly && <div className="ml-auto flex items-center gap-3">
          <span className="text-xs text-muted-foreground">
            Guardado automaticamente
          </span>
          <Button variant="outline" size="sm" onClick={runImport} disabled={importing}>
            {importing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            Atualizar valores importados
          </Button>
        </div>}
      </div>

      <p className="text-xs text-muted-foreground">{personal
        ? (showAllocation ? "A coluna Repartição mostra a diferença entre os custos que pagas e os que entram na divisão do lucro. Esse valor já está incluído no teu lucro." : "O lucro soma a tua parte do resultado de cada loja.")
        : "Lucro = receita líquida − custos + câmbio/disputas."} Os COGS incluem estimativas quando falta o preço do fornecedor. Nas lojas com a opção ativa, separamos do total da folha até 5 € por encomenda com destino à UE (3 € antes de 23/10/2026). Cada taxa conta uma vez. Nos rácios, o COG % não as conta e o COG % c/ UE soma-as. <a href={`/cogs-audit${storeId ? `?store=${storeId}` : ""}`} className="text-primary underline">Ver origem dos custos</a>. Os valores noutra moeda são convertidos para este relatório.</p>
      <div className="max-h-[72vh] overflow-auto rounded-xl border border-border scrollbar-thin">
        <table className="w-full min-w-[1180px] border-collapse text-xs">
          <thead>
            <tr className="border-b border-border text-[11px] uppercase tracking-wide text-muted-foreground [&>th]:sticky [&>th]:top-0 [&>th]:z-20 [&>th]:bg-card">
              <th className="sticky left-0 top-0 z-30 bg-card px-2 py-2 text-left">Date</th>
              <th className="border-l border-border/60 px-2 py-2 text-right text-sky-400">Enc.</th>
              <th className="px-2 py-2 text-right text-sky-400">Gross Rev</th>
              <th className="px-2 py-2 text-right text-sky-400">Refunds</th>
              <th className="px-2 py-2 text-right">Net Rev</th>
              <th className="border-l border-border/60 px-2 py-2 text-right text-sky-400">COGS sem taxas UE</th>
              <th className="px-2 py-2 text-right" title="Taxa de 5 € por encomenda elegível, 3 € antes de 23/10 (já incluída no valor da sheet), separada dos COGS">Taxas UE</th>
              <th className="px-2 py-2 text-right text-sky-400">Ad FB</th>
              <th className="px-2 py-2 text-right text-sky-400">Ad Google</th>
              <th className="px-2 py-2 text-right">Fee FB</th>
              <th className="px-2 py-2 text-right">Fee Google</th>
              <th className="px-2 py-2 text-right" title="Taxas cobradas pela Shopify ou estimativa definida para a loja">Shopify Fee</th>
              <th className="px-2 py-2 text-right" title="Diferença entre vendas contabilizadas e valores liquidados; inclui disputas na data do débito">Câmbio / disputas</th>
              <th className="px-2 py-2 text-right">Total Costs</th>
              {showAllocation && <th className="px-2 py-2 text-right">Repartição</th>}
              <th className="border-l border-border/60 px-2 py-2 text-right">{readOnly && !storeId ? "O meu lucro" : "Profit"}</th>
              <th className="px-2 py-2 text-right">Margin</th>
              <th className="px-2 py-2 text-right" title="COGS ÷ receita líquida, sem as taxas UE">COG %</th>
              <th className="px-2 py-2 text-right" title="(COGS + taxas UE) ÷ receita líquida">COG % c/ UE</th>
              <th className="px-2 py-2 text-right text-primary">ROAS</th>
              <th className="px-2 py-2 text-right">Cumul.</th>
              {!readOnly && <th className="border-l border-border/60 px-2 py-2 text-left text-sky-400">Notes</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const day = i + 1;
              const c = computed[i];
              const band = marginBand(c.marginPct);
              const date = new Date(year, month - 1, day);
              return (
                <tr
                  key={day}
                  className="border-b border-border/50 transition-colors even:bg-muted/20 hover:bg-muted/40"
                >
                  <td className="sticky left-0 z-10 whitespace-nowrap bg-card px-2 py-1 text-muted-foreground">
                    {String(day).padStart(2, "0")} · {WEEKDAYS[date.getDay()]}
                  </td>
                  <td className="border-l border-border/60 p-0">
                    {numberCell(r.orders, (v) => updateRow(i, { orders: v }), "1")}
                  </td>
                  <td className="p-0">
                    {numberCell(r.gross, (v) => updateRow(i, { gross: v }))}
                  </td>
                  <td className="p-0">
                    {numberCell(r.refunds, (v) => updateRow(i, { refunds: v }))}
                  </td>
                  <td className="px-2 py-1 text-right tabular-nums whitespace-nowrap">{money(c.netRevenue, C)}</td>
                  <td className="border-l border-border/60 p-0">
                    {numberCell(r.cogs - r.euOrderFees, (v) => updateRow(i, { cogs: v + r.euOrderFees }))}
                  </td>
                  <td className="px-2 py-1 text-right tabular-nums whitespace-nowrap">{money(r.euOrderFees, C)}</td>
                  <td className="p-0">
                    {numberCell(r.adFb, (v) => updateRow(i, { adFb: v }))}
                  </td>
                  <td className="p-0">
                    {googleEstimates[day] > 0 ? <span className="block min-w-[72px] whitespace-nowrap bg-sky-500/10 px-2 py-1.5 text-right text-xs tabular-nums" title="Inclui gasto estimado antes dos créditos Google por confirmar">{(r.adGoogle + googleEstimates[day]).toFixed(2)}</span> : numberCell(r.adGoogle, (v) => updateRow(i, { adGoogle: v }))}
                  </td>
                  <td className="px-2 py-1 text-right tabular-nums whitespace-nowrap text-muted-foreground">{money(c.agencyFeeFb, C)}</td>
                  <td className="px-2 py-1 text-right tabular-nums whitespace-nowrap text-muted-foreground">{money(c.agencyFeeGoogle, C)}</td>
                  <td className="px-2 py-1 text-right tabular-nums whitespace-nowrap text-muted-foreground">{money(c.paymentFee, C)}</td>
                  <td className="px-2 py-1 text-right tabular-nums whitespace-nowrap text-muted-foreground">{money(r.paymentAdjustment, C)}</td>
                  <td className="px-2 py-1 text-right tabular-nums whitespace-nowrap text-muted-foreground">{money(c.totalCosts, C)}</td>
                  {showAllocation && <td className="px-2 py-1 text-right tabular-nums whitespace-nowrap text-muted-foreground">{money(c.allocation, C)}</td>}
                  <td className={cn("border-l border-border/60 px-2 py-1 text-right font-medium tabular-nums whitespace-nowrap", bandText[band])}>{money(c.profit, C)}</td>
                  <td className={cn("px-2 py-1 text-right tabular-nums whitespace-nowrap", bandText[band])}>{pct(c.marginPct)}</td>
                  <td className="px-2 py-1 text-right tabular-nums whitespace-nowrap text-muted-foreground">{pct(c.cogImpactPct)}</td>
                  <td className="px-2 py-1 text-right tabular-nums whitespace-nowrap text-muted-foreground">{pct(c.cogImpactWithEuFeesPct)}</td>
                  <td className="px-2 py-1 text-right tabular-nums whitespace-nowrap text-primary">{mult(c.roas)}</td>
                  <td
                    className={cn(
                      "px-2 py-1 text-right font-semibold tabular-nums whitespace-nowrap",
                      c.cumulative < 0
                        ? "text-red-400"
                        : c.cumulative > 0
                          ? "text-[#39ff14]"
                          : "text-muted-foreground",
                    )}
                  >
                    {money(c.cumulative, C)}
                  </td>
                  {!readOnly && <td className="min-w-[160px] border-l border-border/60 p-0">
                    <TextCell value={r.notes} onChange={(v) => updateRow(i, { notes: v })} placeholder="…" />
                  </td>}
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-border text-[11px] font-semibold [&>td]:sticky [&>td]:bottom-0 [&>td]:bg-card">
              <td className="sticky left-0 bottom-0 z-20 whitespace-nowrap bg-card px-2 py-2 text-left uppercase tracking-wide text-muted-foreground">
                Total
              </td>
              <td className="border-l border-border/60 px-2 py-2 text-right tabular-nums">{totals.orders}</td>
              <td className="px-2 py-2 text-right tabular-nums">{money(totals.gross, C)}</td>
              <td className="px-2 py-2 text-right tabular-nums">{money(totals.refunds, C)}</td>
              <td className="px-2 py-2 text-right tabular-nums">{money(totals.netRevenue, C)}</td>
              <td className="border-l border-border/60 px-2 py-2 text-right tabular-nums">{money(totals.cogs, C)}</td>
              <td className="px-2 py-2 text-right tabular-nums">{money(totals.euOrderFees, C)}</td>
              <td className="px-2 py-2 text-right tabular-nums">{money(totals.adFb, C)}</td>
              <td className="px-2 py-2 text-right tabular-nums">{money(totals.adGoogle, C)}</td>
              <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">{money(totals.agencyFeeFb, C)}</td>
              <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">{money(totals.agencyFeeGoogle, C)}</td>
              <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">{money(totals.paymentFee, C)}</td>
              <td className="px-2 py-2 text-right tabular-nums">{money(totals.paymentAdjustment, C)}</td>
              <td className="px-2 py-2 text-right tabular-nums">{money(totals.totalCosts, C)}</td>
              {showAllocation && <td className="px-2 py-2 text-right tabular-nums">{money(totals.allocation, C)}</td>}
              <td
                className={cn(
                  "border-l border-border/60 px-2 py-2 text-right tabular-nums",
                  totals.profit < 0 ? "text-red-400" : totals.profit > 0 ? "text-[#39ff14]" : "text-muted-foreground",
                )}
              >
                {money(totals.profit, C)}
              </td>
              <td className={cn("px-2 py-2 text-right tabular-nums", bandText[marginBand(totals.marginPct)])}>{pct(totals.marginPct)}</td>
              <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">{pct(totals.cogImpactPct)}</td>
              <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">{pct(totals.cogImpactWithEuFeesPct)}</td>
              <td className="px-2 py-2 text-right tabular-nums text-primary">{mult(totals.roas)}</td>
              <td
                className={cn(
                  "px-2 py-2 text-right tabular-nums",
                  totals.profit < 0 ? "text-red-400" : totals.profit > 0 ? "text-[#39ff14]" : "text-muted-foreground",
                )}
              >
                {money(totals.profit, C)}
              </td>
              {!readOnly && <td className="border-l border-border/60 px-2 py-2"></td>}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
