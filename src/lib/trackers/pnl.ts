import { cogsImpact, cogsImpactWithEuFees } from "@/lib/profit";
import { profitShareChange } from "@/lib/dashboard/store-participation";
import type { Tables } from "@/types/database";

/** Financial rows may be stored totals or a read-only projection for one store. */
export type PnlSheetDay = Pick<Tables<"pnl_days">,
  "year" | "month" | "day" | "gross_revenue" | "refunds" | "cogs" | "adspend_fb" | "adspend_google" | "orders" | "notes"> & { payment_fees?: number | null; payment_adjustment?: number; eu_order_fees?: number };

export type PnlRatioAmounts = { ratioProfit: number; ratioSpend: number; ratioCogs: number;
  /** EU order fees on the same basis as ratioCogs, which leaves them out. */
  ratioEuFees?: number };
export type ProfitShareDay = {
  fraction: number; personalRatios: boolean; opening: number; profit: number;
  previousFb: number; previousGoogle: number; fb: number; google: number;
};
export type PnlParticipation = PnlRatioAmounts & {
  settlements?: ProfitShareDay[];
  profit: number; agencyFeeFb: number; agencyFeeGoogle: number;
  agencyBasis?: {
    feeFb: number; feeGoogle: number;
    expenseFb: number; expenseGoogle: number;
    profitFb: number; profitGoogle: number;
    ratioFb: number; ratioGoogle: number;
  };
};
export type PnlReportDay = PnlSheetDay & { participation?: PnlParticipation };
export type PnlReportInput = PnlDayInput & { participation?: PnlParticipation };

export function pnlRatios(net: number, amounts: PnlRatioAmounts) {
  return {
    marginPct: net === 0 ? null : amounts.ratioProfit / net,
    cogImpactPct: cogsImpact(amounts.ratioCogs, net),
    cogImpactWithEuFeesPct: cogsImpactWithEuFees(amounts.ratioCogs, amounts.ratioEuFees, net),
    roas: amounts.ratioSpend === 0 ? null : net / amounts.ratioSpend,
  };
}

/**
 * Tracker 1 — P&L Profit Sheet calculations.
 * Pure functions: given the blue inputs + fee assumptions, derive every
 * auto column. Division by zero returns `null` (rendered as "-").
 */

export interface PnlFees {
  feeFb: number; // agency fee, fraction — 0 if you don't use an agency
  feeGoogle: number; // agency fee, fraction
  txFee: number; // fixed MONEY per order (Shopify), e.g. 0.30
  paymentPct: number; // Shopify payment % on the sale, fraction — e.g. 0.025
}

export interface PnlDayInput {
  /** Component already included in cogs; excluded from merchandise COGS display. */
  euOrderFees?: number;
  paymentFees?: number;
  paymentAdjustment?: number;
  estimatedPaymentRevenue?: number;
  estimatedPaymentOrders?: number;
  grossRevenue: number; // B
  refunds: number; // C
  cogs: number; // E
  adspendFb: number; // F
  adspendGoogle: number; // G
  orders: number; // number of orders that day (drives the per-order tx fee)
}

export interface PnlDayCalc extends PnlRatioAmounts {
  netRevenue: number; // D = B - C
  agencyFeeFb: number; // H = F * feeFb
  agencyFeeGoogle: number; // I = G * feeGoogle
  paymentFee: number; // Shopify payment fee = B * paymentPct + orders * txFee
  transactionFee: number; // fixed part only (orders * txFee), for reference
  totalCosts: number; // K = E + F + G + H + I + paymentFee
  profit: number; // L = D - K
  marginPct: number | null; // M = L / D
  cogImpactPct: number | null; // N = E / D
  cogImpactWithEuFeesPct: number | null; // (E + EU order fees) / D
  roas: number | null; // O = D / (F + G)
}

export function calcPnlDay(i: PnlReportInput, f: PnlFees): PnlDayCalc {
  const netRevenue = i.grossRevenue - i.refunds;
  const basis = i.participation?.agencyBasis;
  const agencyFeeFb = basis ? basis.expenseFb * f.feeFb : i.participation?.agencyFeeFb ?? i.adspendFb * f.feeFb;
  const agencyFeeGoogle = basis ? basis.expenseGoogle * f.feeGoogle : i.participation?.agencyFeeGoogle ?? i.adspendGoogle * f.feeGoogle;
  const transactionFee = i.orders * f.txFee;
  // Imported fees already apply each store's policy (verified Shopify charges
  // or its configured estimate). Only unimported/manual rows use global fees.
  const paymentFee = i.paymentFees == null ? i.grossRevenue * f.paymentPct + transactionFee
    : i.paymentFees + (i.estimatedPaymentRevenue ?? 0) * f.paymentPct + (i.estimatedPaymentOrders ?? 0) * f.txFee;
  const totalCosts =
    i.cogs +
    i.adspendFb +
    i.adspendGoogle +
    agencyFeeFb +
    agencyFeeGoogle +
    paymentFee;
  let profit = i.participation
    ? i.participation.profit + (basis ? (basis.feeFb - f.feeFb) * basis.profitFb + (basis.feeGoogle - f.feeGoogle) * basis.profitGoogle : 0)
    : netRevenue - totalCosts + (i.paymentAdjustment ?? 0);
  let ratioProfit = i.participation
    ? i.participation.ratioProfit + (basis ? (basis.feeFb - f.feeFb) * basis.ratioFb + (basis.feeGoogle - f.feeGoogle) * basis.ratioGoogle : 0)
    : profit;
  // Live edits affect both today's result and earlier days of the edited
  // month. The opening balance from prior months keeps its own booked fees.
  if (basis && i.participation?.settlements) {
    const df = basis.feeFb - f.feeFb, dg = basis.feeGoogle - f.feeGoogle;
    for (const s of i.participation.settlements) {
      const revised = profitShareChange(s.opening + df * s.previousFb + dg * s.previousGoogle,
        s.profit + df * s.fb + dg * s.google, s.fraction);
      const delta = revised - profitShareChange(s.opening, s.profit, s.fraction);
      profit += delta;
      if (s.personalRatios) ratioProfit += delta;
    }
  }
  const ratioSpend = i.participation?.ratioSpend ?? i.adspendFb + i.adspendGoogle;
  const ratioCogs = i.participation?.ratioCogs ?? i.cogs - (i.euOrderFees ?? 0);
  const ratioEuFees = i.participation?.ratioEuFees ?? i.euOrderFees ?? 0;

  return {
    netRevenue,
    agencyFeeFb,
    agencyFeeGoogle,
    paymentFee,
    transactionFee,
    totalCosts,
    profit,
    ratioProfit, ratioSpend, ratioCogs, ratioEuFees,
    ...pnlRatios(netRevenue, { ratioProfit, ratioSpend, ratioCogs, ratioEuFees }),
  };
}

/** Preserve fee assumptions only for the unverified part of a mixed daily basket. */
export function addOrderPayments(input: PnlDayInput, order: { grossRevenue: number; paymentFees?: number; paymentAdjustment?: number }, fraction: number, rate: number) {
  if (order.paymentFees != null) input.paymentFees = (input.paymentFees ?? 0) + order.paymentFees * fraction * rate;
  else {
    input.estimatedPaymentRevenue = (input.estimatedPaymentRevenue ?? 0) + order.grossRevenue * fraction * rate;
    input.estimatedPaymentOrders = (input.estimatedPaymentOrders ?? 0) + fraction;
  }
  if (order.paymentAdjustment != null) input.paymentAdjustment = (input.paymentAdjustment ?? 0) + order.paymentAdjustment * fraction * rate;
}

/** Number of days in a given month/year. */
export function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

export function pnlMonthGoogleEstimates(byDate: Record<string, number>, year: number, month: number): Record<number, number> {
  const prefix = `${year}-${String(month).padStart(2, "0")}-`;
  return Object.fromEntries(Object.entries(byDate).filter(([date]) => date.startsWith(prefix))
    .map(([date, amount]) => [Number(date.slice(8, 10)), amount]));
}

export const MONTH_NAMES = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

export interface MonthSummary extends PnlRatioAmounts {
  euOrderFees?: number;
  month: number;
  gross: number;
  net: number;
  profit: number;
  adspend: number;
  cogs: number;
  cogImpactPct: number | null;
  cogImpactWithEuFeesPct: number | null;
  marginPct: number | null;
  roas: number | null;
}

/** Aggregate a month's day inputs (with its effective fees) into a summary. */
export function summariseMonth(
  month: number,
  rows: PnlReportInput[],
  fees: PnlFees,
): MonthSummary {
  let gross = 0;
  let net = 0;
  let profit = 0;
  let adspend = 0;
  let cogs = 0;
  let euOrderFees = 0;
  const ratios = { ratioProfit: 0, ratioSpend: 0, ratioCogs: 0, ratioEuFees: 0 };
  for (const r of rows) {
    const c = calcPnlDay(r, fees);
    gross += r.grossRevenue;
    net += c.netRevenue;
    profit += c.profit;
    adspend += r.adspendFb + r.adspendGoogle;
    cogs += r.cogs - (r.euOrderFees ?? 0);
    euOrderFees += r.euOrderFees ?? 0;
    ratios.ratioProfit += c.ratioProfit;
    ratios.ratioSpend += c.ratioSpend;
    ratios.ratioCogs += c.ratioCogs;
    ratios.ratioEuFees += c.ratioEuFees ?? 0;
  }
  return {
    month,
    gross,
    net,
    profit,
    adspend,
    cogs,
    euOrderFees,
    ...ratios,
    ...pnlRatios(net, ratios),
  };
}

/** Conditional colour band for Profit / Margin: green >15%, amber 0–15%, red <0%. */
export function marginBand(marginPct: number | null): "good" | "warn" | "bad" | "none" {
  if (marginPct === null) return "none";
  if (marginPct < 0) return "bad";
  if (marginPct > 0.15) return "good";
  return "warn";
}
