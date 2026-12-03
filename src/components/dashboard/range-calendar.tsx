"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const MONTHS_PT = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];
const WEEKDAYS_PT = ["do", "se", "te", "qu", "qu", "se", "sá"];

function pad(n: number) {
  return String(n).padStart(2, "0");
}
function ymd(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function atMidnight(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}
function parseYmd(s?: string): Date | null {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function sameDay(a: Date, b: Date) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/** Build a 6-row × 7-col grid of dates (Sunday-first) for a month. */
function monthGrid(year: number, month: number): (Date | null)[] {
  const first = new Date(year, month, 1);
  const start = first.getDay(); // 0 = Sunday
  const days = new Date(year, month + 1, 0).getDate();
  const cells: (Date | null)[] = [];
  for (let i = 0; i < start; i++) cells.push(null);
  for (let d = 1; d <= days; d++) cells.push(new Date(year, month, d));
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

function MonthView({
  year,
  month,
  from,
  to,
  maxDate,
  onPick,
  compact = false,
}: {
  year: number;
  month: number;
  from: Date | null;
  to: Date | null;
  maxDate: Date;
  onPick: (d: Date) => void;
  compact?: boolean;
}) {
  const cells = monthGrid(year, month);
  return (
    <div className={compact ? "w-full min-w-0" : "w-[252px]"}>
      <p aria-live="polite" className={cn("text-center text-sm font-medium", compact ? "mb-2 flex h-11 items-center justify-center" : "mb-3")}>
        {MONTHS_PT[month]} {year}
      </p>
      <div className="grid grid-cols-7 gap-y-1 text-center text-[11px] text-muted-foreground">
        {WEEKDAYS_PT.map((w, i) => (
          <span key={i}>{w}</span>
        ))}
      </div>
      <div className="mt-1 grid grid-cols-7 gap-y-1">
        {cells.map((d, i) => {
          if (!d) return <span key={i} />;
          const disabled = atMidnight(d) > maxDate;
          const isFrom = from && sameDay(d, from);
          const isTo = to && sameDay(d, to);
          const inRange =
            from && to && atMidnight(d) > from && atMidnight(d) < to;
          const endpoint = isFrom || isTo;
          return (
            <button
              key={i}
              type="button"
              aria-label={d.toLocaleDateString("pt-PT", { day: "numeric", month: "long", year: "numeric" })}
              aria-pressed={Boolean(endpoint || inRange)}
              disabled={disabled}
              onClick={() => onPick(d)}
              className={cn(
                "mx-auto flex items-center justify-center rounded-md text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                compact ? "h-11 w-full max-w-11" : "h-9 w-9",
                disabled && "cursor-not-allowed text-muted-foreground/30",
                !disabled && !endpoint && !inRange && "hover:bg-accent",
                inRange && "bg-primary/15 text-primary",
                endpoint && "bg-primary font-medium text-primary-foreground",
              )}
            >
              {d.getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function RangeCalendar({
  initialFrom,
  initialTo,
  onApply,
  onCancel,
  compact = false,
}: {
  initialFrom?: string;
  initialTo?: string;
  onApply: (from: string, to: string) => void;
  onCancel: () => void;
  compact?: boolean;
}) {
  const today = atMidnight(new Date());
  const [from, setFrom] = useState<Date | null>(parseYmd(initialFrom));
  const [to, setTo] = useState<Date | null>(parseYmd(initialTo));

  // Left month defaults to the month before the current selection / today.
  const anchor = parseYmd(initialTo) ?? new Date();
  const [left, setLeft] = useState({
    year: anchor.getMonth() === 0 ? anchor.getFullYear() - 1 : anchor.getFullYear(),
    month: anchor.getMonth() === 0 ? 11 : anchor.getMonth() - 1,
  });

  const rightMonth = left.month === 11 ? 0 : left.month + 1;
  const rightYear = left.month === 11 ? left.year + 1 : left.year;

  function pick(d: Date) {
    const day = atMidnight(d);
    if (!from || (from && to)) {
      setFrom(day);
      setTo(null);
    } else if (day >= from) {
      setTo(day);
    } else {
      setTo(from);
      setFrom(day);
    }
  }

  function shift(delta: number) {
    setLeft((prev) => {
      const m = prev.month + delta;
      const d = new Date(prev.year, m, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });
  }

  function apply() {
    if (!from) return;
    onApply(ymd(from), ymd(to ?? from));
  }

  const label = (d: Date | null) =>
    d
      ? d.toLocaleDateString("pt-PT", {
          day: compact ? "2-digit" : "numeric",
          month: compact ? "2-digit" : "long",
          year: "numeric",
        })
      : "—";

  return (
    <div className={cn("flex min-h-0 flex-col bg-popover p-4", !compact && "rounded-xl border border-border shadow-xl")}>
      <div aria-live="polite" className={cn("mb-4 shrink-0 items-center text-sm", compact ? "grid grid-cols-[1fr_auto_1fr] gap-2 text-center" : "flex justify-between gap-3")}>
        <span aria-label="Data inicial" className="min-w-0 rounded-md border border-input px-3 py-1.5">{label(from)}</span>
        <span className="text-muted-foreground">→</span>
        <span aria-label="Data final" className="min-w-0 rounded-md border border-input px-3 py-1.5">{label(to ?? from)}</span>
      </div>

      <div className={cn("min-h-0", compact && "overflow-y-auto overscroll-contain scrollbar-thin")}>
        <div className="relative flex gap-6">
          <button
            type="button"
            aria-label="Mês anterior"
            onClick={() => shift(-1)}
            className={cn("absolute left-0 top-0 flex items-center justify-center rounded-md text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset", compact ? "h-11 w-11" : "p-1")}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="Mês seguinte"
            disabled={new Date(rightYear, rightMonth, 1) >= new Date(today.getFullYear(), today.getMonth(), 1)}
            onClick={() => shift(1)}
            className={cn("absolute right-0 top-0 flex items-center justify-center rounded-md text-muted-foreground hover:bg-accent disabled:cursor-not-allowed disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset", compact ? "h-11 w-11" : "p-1")}
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          {!compact && <MonthView year={left.year} month={left.month} from={from} to={to} maxDate={today} onPick={pick} />}
          {!compact && <div className="w-px bg-border" />}
          <MonthView year={rightYear} month={rightMonth} from={from} to={to} maxDate={today} onPick={pick} compact={compact} />
        </div>
      </div>

      <div className={cn("mt-4 shrink-0 gap-2", compact ? "grid grid-cols-2" : "flex justify-end")}>
        <Button type="button" variant="outline" size="sm" className={compact ? "h-11" : undefined} onClick={onCancel}>
          Cancelar
        </Button>
        <Button type="button" size="sm" className={compact ? "h-11" : undefined} onClick={apply} disabled={!from}>
          Aplicar
        </Button>
      </div>
    </div>
  );
}
