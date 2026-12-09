import { Card } from "@/components/ui/card";
import { CountUp } from "@/components/dashboard/count-up";
import { cn } from "@/lib/utils";

export type MetricFormat = "currency" | "number" | "percent" | "multiplier";

export function KpiCard({
  label,
  value,
  format = "currency",
  currency = "USD",
  highlight = false,
  description,
  compact = false,
  privateFigure = false,
  secondary,
}: {
  label: string;
  value: number | null;
  format?: MetricFormat;
  currency?: string;
  highlight?: boolean;
  description?: string;
  compact?: boolean;
  /** Blur the value until the card is hovered (profit figures). */
  privateFigure?: boolean;
  /** A related figure in the same format, shown smaller under the main one. */
  secondary?: { label: string; value: number | null };
}) {
  return (
    <Card
      className={cn(
        "p-5 transition-colors",
        compact && "rounded-none border-0 p-4 shadow-none",
        highlight && "border-primary/30 bg-primary/[0.04]",
        privateFigure && "private-scope",
      )}
    >
      <p className={cn("text-xs font-medium text-muted-foreground", !compact && "uppercase tracking-wider")}>
        {label}
      </p>
      <div className={cn("mt-2 flex gap-2", compact ? "flex-wrap items-baseline" : "items-end justify-between", privateFigure && "private-figure")}>
        {value == null ? <span className="text-2xl font-semibold">—</span> : <CountUp
          value={value}
          format={format}
          currency={currency}
          className={cn("font-semibold tracking-tight tabular-nums", compact ? "text-xl" : "text-2xl")}
        />}
      </div>
      {secondary && (
        <p className={cn("mt-1 text-xs text-muted-foreground", privateFigure && "private-figure")}>
          {secondary.value == null ? <span className="text-sm font-semibold text-foreground">—</span> : <CountUp
            value={secondary.value}
            format={format}
            currency={currency}
            className="text-sm font-semibold tabular-nums text-foreground"
          />}{" "}
          {secondary.label}
        </p>
      )}
      {description && <p className="mt-2 text-xs text-muted-foreground">{description}</p>}
    </Card>
  );
}
