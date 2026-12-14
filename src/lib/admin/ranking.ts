import type { MetricsSummary } from "@/types";

export const periods = [
  ["today", "Hoje"], ["yesterday", "Ontem"], ["last7", "7 dias"], ["month", "Este mês"], ["last30", "30 dias"],
] as const;
export type Period = typeof periods[number][0];
export function rankingPeriod(value?: string): Period {
  return periods.find(([key]) => key === value)?.[0] ?? "today";
}

export type Figures = {
  revenue: number; profit: number; spend: number; orders: number;
  margin: number | null; roas: number | null;
};
export type StoreLine = Figures & { name: string; share: number; ads: number; personal: Figures };
export type AccountLine = {
  name: string;
  figures: Figures | null;
  personal: Figures | null;
  stores: StoreLine[];
  status: "ok" | "empty" | "inactive" | "failed";
  estimates: boolean;
  fallback: boolean;
  pendingAds: boolean;
};
export type RankedAccount = AccountLine & { place: number | null; position: number };
export type Ranking = {
  accounts: RankedAccount[]; period: Period; from: string; to: string; checkedAt: string;
  totals: Pick<Figures, "revenue" | "profit" | "spend">;
};

export function figures(summary: MetricsSummary, toEuro: number): Figures {
  if (!Number.isFinite(toEuro) || toEuro <= 0 ||
    ![summary.revenue, summary.profit, summary.adSpend, summary.ordersCount].every(Number.isFinite)) {
    throw new Error("Dados financeiros incompletos");
  }
  const euro = (value: number) => Math.round(value * toEuro * 100) / 100;
  const { revenue, profit, adSpend, ordersCount } = summary;
  return { revenue: euro(revenue), profit: euro(profit), spend: euro(adSpend), orders: ordersCount,
    margin: revenue > 0 ? profit / revenue : null, roas: adSpend > 0 ? revenue / adSpend : null };
}

// Places are fixed before table sorting or filtering. A failed read is not a zero.
export function rankAccounts(rows: AccountLine[]): RankedAccount[] {
  return [...rows].sort((a, b) => {
    if (a.figures && b.figures) {
      const byRevenue = b.figures.revenue - a.figures.revenue;
      if (byRevenue) return byRevenue;
      if (a.figures.profit !== b.figures.profit) return b.figures.profit - a.figures.profit;
    } else if (a.figures || b.figures) return a.figures ? -1 : 1;
    return a.name.localeCompare(b.name, "pt");
  }).map((row, i) => ({ ...row, position: i, place: row.figures && row.figures.revenue > 0 ? i + 1 : null }));
}
