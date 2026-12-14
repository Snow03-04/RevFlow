import { z } from "zod";

/** Private display preference only; never used to grant access to a store. */
export const participationSchema = z.number().finite().min(0).max(100)
  .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-8,
    "Usa no máximo duas casas decimais.");

export function participationKey(storeId: string) {
  return `dashboard_participation_${storeId}`;
}

export const personalRevenueKey = "dashboard_personal_revenue";

export function usesPersonalRevenue(metadata: Record<string, unknown>): boolean {
  return metadata[personalRevenueKey] === true;
}

export function readParticipation(metadata: Record<string, unknown>, storeId: string): number {
  const parsed = participationSchema.safeParse(metadata[participationKey(storeId)]);
  return parsed.success ? parsed.data : 100;
}

export function adSpendParticipationKey(storeId: string) {
  return `dashboard_adspend_participation_${storeId}`;
}

export function expenseParticipationKey(storeId: string) {
  return `dashboard_expense_participation_${storeId}`;
}

// An explicit agreement, independent of who pays the advertising invoice.
export function profitBeforeAdsKey(storeId: string) {
  return `dashboard_profit_before_ads_${storeId}`;
}

/** Missing expense overrides inherit profit; missing ad overrides inherit expenses. */
export function readParticipationOverride(metadata: Record<string, unknown>, key: string): number | null {
  const parsed = participationSchema.safeParse(metadata[key]);
  return parsed.success ? parsed.data : null;
}

export type ParticipationStore = {
  id: string; name: string; percentage: number; expenseOverride: number | null; adSpendOverride: number | null;
  profitBeforeAds?: boolean;
};

export function readStoreParticipation(metadata: Record<string, unknown>, storeId: string) {
  const adSpendOverride = readParticipationOverride(metadata, adSpendParticipationKey(storeId));
  return {
    percentage: readParticipation(metadata, storeId),
    expenseOverride: readParticipationOverride(metadata, expenseParticipationKey(storeId)),
    adSpendOverride,
    profitBeforeAds: adSpendOverride === 0 && metadata[profitBeforeAdsKey(storeId)] === true,
  };
}

export type StoreShares = {
  profit: number; expenses: number; ads: number; revenue: number; personalRatios: boolean; profitBeforeAds?: boolean;
};
export const fullShares: StoreShares = { profit: 1, expenses: 1, ads: 1, revenue: 1, personalRatios: false };

/** Add back only media spend. Fees, refunds and all other costs stay in the profit base. */
export function sharedProfit(netProfit: number, spend: number, fraction: number, beforeAds = false) {
  return (beforeAds ? netProfit + spend : netProfit) * fraction;
}

export function sheetShares(metadata: Record<string, unknown>, storeId: string, selectedStore?: string): StoreShares {
  if (selectedStore && selectedStore !== "all") return fullShares;
  const { percentage, expenseOverride, adSpendOverride, profitBeforeAds } = readStoreParticipation(metadata, storeId);
  const expenses = expenseOverride ?? percentage;
  const personalRatios = usesPersonalRevenue(metadata);
  return { profit: percentage / 100, expenses: expenses / 100, ads: (adSpendOverride ?? expenses) / 100,
    revenue: personalRatios ? percentage / 100 : 1, personalRatios, profitBeforeAds };
}

/** The combined P&L is personal regardless of the dashboard display setting. */
export function pnlShares(metadata: Record<string, unknown>, storeId: string, selectedStore?: string): StoreShares {
  if (selectedStore && selectedStore !== "all") return fullShares;
  const share = sheetShares(metadata, storeId);
  return { ...share, revenue: share.profit, personalRatios: true };
}

/** Multiply after FX, before aggregation; selecting one store always shows 100%. */
export function participationRates(
  rates: Map<string, number>, percentages: Map<string, number>, storeId?: string,
): Map<string, number> {
  if (storeId) return rates;
  const adjusted = new Map(rates);
  for (const [id, percentage] of percentages) {
    const parsed = participationSchema.safeParse(percentage);
    adjusted.set(id, (rates.get(id) ?? 1) * (parsed.success ? parsed.data / 100 : 1));
  }
  return adjusted;
}
