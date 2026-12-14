import type { DateRange } from "@/types";
import type { PnlFees } from "./pnl";
import type { TrackerOrderSales } from "./sales";
import { collectionOrderShare } from "./collection-sales";
import { fullShares, sharedProfit, type StoreShares } from "@/lib/dashboard/store-participation";

export type GeneralCampaign = {
  key: string; platform: "meta" | "google"; name: string; storeId: string | null;
  collectionHandle: string | null; productId: string | null; active: boolean;
};
export type GeneralCollectionDefinition = {
  key: string; handle: string; name: string; storeId: string; storeName: string;
  productIds: string[] | null; rate: number; campaigns: GeneralCampaign[];
};
export type GeneralFact = { key: string; platform: "meta" | "google"; date: string; spend: number | null };
export type GeneralDay = {
  euOrderFees?: number;
  paymentFees?: number; paymentAdjustment?: number; estimatedPaymentRevenue?: number; estimatedPaymentOrders?: number;
  date: string; orders: number; units: number; grossRevenue: number; refunds: number;
  cogs: number; feeOrders: number; metaSpend: number | null; googleSpend: number | null;
};
export type GeneralCollection = GeneralCollectionDefinition & { days: GeneralDay[] };
export const generalCollectionKey = (storeId: string, handle: string) => `${storeId}:${handle}`;
export const generalCampaignLinkId = (platform: "meta" | "google", key: string) => `general:${platform}:${key}`;

/** Membership, not click attribution, determines sales. Each order counts once per collection. */
export function buildGeneralCollections(definitions: GeneralCollectionDefinition[], facts: GeneralFact[], orders: TrackerOrderSales[], range: DateRange): GeneralCollection[] {
  return definitions.map((collection) => {
    const days = new Map<string, GeneralDay>();
    const platforms = new Set(collection.campaigns.map((c) => c.platform));
    const campaignKeys = new Set(collection.campaigns.map((c) => `${c.platform}:${c.key}`));
    const imported = new Set<string>();
    const getDay = (date: string) => {
      if (!days.has(date)) days.set(date, { date, orders: 0, units: 0, grossRevenue: 0, refunds: 0, cogs: 0, feeOrders: 0,
        metaSpend: 0, googleSpend: 0 });
      return days.get(date)!;
    };
    for (const fact of facts) {
      if (!campaignKeys.has(`${fact.platform}:${fact.key}`) || fact.date < range.from || fact.date > range.to) continue;
      const day = getDay(fact.date);
      const field = fact.platform === "meta" ? "metaSpend" : "googleSpend";
      day[field] = day[field] == null || fact.spend == null ? null : day[field] + fact.spend * collection.rate;
      imported.add(`${fact.platform}:${fact.date}`);
    }
    const products = new Set(collection.productIds ?? []);
    const seen = new Set<string>();
    for (const order of orders) {
      if (order.storeId !== collection.storeId || order.date < range.from || order.date > range.to || seen.has(order.id)) continue;
      const share = collectionOrderShare(order, products);
      if (!share) continue;
      seen.add(order.id);
      const day = getDay(order.date);
      day.orders++; day.units += share.units;
      day.grossRevenue += share.grossRevenue * collection.rate;
      day.refunds += share.refunds * collection.rate;
      day.cogs += share.cogs * collection.rate;
      day.euOrderFees = (day.euOrderFees ?? 0) + share.euOrderFees * collection.rate;
      day.feeOrders += share.feeOrders;
      if (share.paymentFees != null) day.paymentFees = (day.paymentFees ?? 0) + share.paymentFees * collection.rate;
      else { day.estimatedPaymentRevenue = (day.estimatedPaymentRevenue ?? 0) + share.grossRevenue * collection.rate;
        day.estimatedPaymentOrders = (day.estimatedPaymentOrders ?? 0) + share.feeOrders; }
      if (share.paymentAdjustment != null) day.paymentAdjustment = (day.paymentAdjustment ?? 0) + share.paymentAdjustment * collection.rate;
    }
    for (const day of days.values()) {
      if (platforms.has("meta") && !imported.has(`meta:${day.date}`)) day.metaSpend = null;
      if (platforms.has("google") && !imported.has(`google:${day.date}`)) day.googleSpend = null;
    }
    return { ...collection, days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)) };
  });
}

export function summariseGeneralSheet(days: GeneralDay[], salesKnown: boolean, fees: (date: string) => PnlFees, share: StoreShares = fullShares) {
  let adjustment = 0;
  let orders = 0, units = 0, gross = 0, refunds = 0, cogs = 0, payments = 0, agency = 0;
  let euOrderFees = 0;
  let metaSpend: number | null = 0, googleSpend: number | null = 0;
  for (const day of days) {
    const fee = fees(day.date);
    orders += day.orders; units += day.units; gross += day.grossRevenue; refunds += day.refunds; cogs += day.cogs;
    euOrderFees += day.euOrderFees ?? 0;
    payments += day.grossRevenue * fee.paymentPct + day.feeOrders * fee.txFee;
    adjustment += day.paymentAdjustment ?? 0;
    agency += (day.metaSpend ?? 0) * fee.feeFb + (day.googleSpend ?? 0) * fee.feeGoogle;
    metaSpend = metaSpend == null || day.metaSpend == null ? null : metaSpend + day.metaSpend;
    googleSpend = googleSpend == null || day.googleSpend == null ? null : googleSpend + day.googleSpend;
  }
  const revenue = gross - refunds;
  const spend = metaSpend == null || googleSpend == null ? null : metaSpend + googleSpend;
  const profit = salesKnown && spend != null ? revenue - cogs - payments - agency - spend + adjustment : null;
  const contribution = revenue - cogs - payments + adjustment;
  const displayedRevenue = revenue * share.revenue;
  const displayedProfit = profit == null || spend == null ? null : sharedProfit(profit, spend, share.profit, share.profitBeforeAds);
  const ratioProfit = share.personalRatios ? displayedProfit : profit;
  const ratioSpend = spend == null ? null : spend * (share.personalRatios ? share.ads : 1);
  return {
    orders: salesKnown ? orders : null, units: salesKnown ? units : null,
    revenue: salesKnown ? displayedRevenue : null, gross: salesKnown ? gross * share.revenue : null,
    refunds: salesKnown ? refunds * share.revenue : null,
    cogs: salesKnown ? (cogs - euOrderFees) * share.expenses : null, euOrderFees: salesKnown ? euOrderFees * share.expenses : null,
    payments: salesKnown ? payments * share.expenses : null, agency: spend == null ? null : agency * share.expenses,
    metaSpend: metaSpend == null ? null : metaSpend * share.ads, googleSpend: googleSpend == null ? null : googleSpend * share.ads,
    spend: spend == null ? null : spend * share.ads, profit: displayedProfit,
    margin: ratioProfit != null && displayedRevenue !== 0 ? ratioProfit / displayedRevenue : null,
    roas: salesKnown && ratioSpend != null && ratioSpend > 0 ? displayedRevenue / ratioSpend : null,
    breakEven: salesKnown && contribution > 0 && spend != null ? revenue * (spend > 0 ? 1 + agency / spend : 1) / contribution : null,
    salesKnown, spendKnown: spend != null,
  };
}
