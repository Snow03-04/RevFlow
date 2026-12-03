"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarDays } from "lucide-react";
import { DASH_PERIODS } from "@/lib/date";
import { RangeCalendar } from "@/components/dashboard/range-calendar";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/**
 * Dumb/controlled period buttons. The parent owns navigation + the pending
 * state (so the metrics can swap to a skeleton the instant a period is picked);
 * this component just highlights `active` and reports clicks.
 */
export function PeriodSelector({
  active,
  from,
  to,
  onPick,
  onCustom,
}: {
  active: string;
  from?: string;
  to?: string;
  onPick: (value: string) => void;
  onCustom: (from: string, to: string) => void;
}) {
  const [showCustom, setShowCustom] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const customTrigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 639px)");
    const update = () => setIsMobile(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  const calendar = (
    <RangeCalendar
      initialFrom={from}
      initialTo={to}
      compact={isMobile}
      onApply={(f, t) => {
        setShowCustom(false);
        onCustom(f, t);
      }}
      onCancel={() => setShowCustom(false)}
    />
  );

  return (
    <div className="relative min-w-0 max-w-full">
      <div className="flex max-w-full items-center gap-1 rounded-lg border border-border bg-card p-1">
        <div className="flex min-w-0 items-center gap-1 overflow-x-auto scrollbar-thin">
          {DASH_PERIODS.map((p) => (
            <button
              key={p.value}
              aria-pressed={active === p.value}
              onClick={() => {
                setShowCustom(false);
                onPick(p.value);
              }}
              className={cn(
                "shrink-0 whitespace-nowrap rounded-md px-2.5 py-2 text-xs font-medium transition-colors",
                active === p.value
                  ? "bg-primary/15 text-primary"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
        <button
          ref={customTrigger}
          type="button"
          aria-pressed={active === "custom"}
          aria-expanded={showCustom}
          aria-haspopup={isMobile ? "dialog" : undefined}
          onClick={() => setShowCustom((s) => !s)}
          className={cn(
            "flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-2 text-xs font-medium transition-colors",
            active === "custom" || showCustom
              ? "bg-primary/15 text-primary"
              : "text-muted-foreground hover:bg-accent hover:text-foreground",
          )}
        >
          <CalendarDays className="h-4 w-4" />
          Personalizado
        </button>
      </div>

      {isMobile ? (
        <Dialog open={showCustom} onOpenChange={setShowCustom}>
          <DialogContent
            className="flex max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-sm flex-col gap-0 overflow-hidden p-0 data-[state=open]:animate-none"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              customTrigger.current?.focus();
            }}
          >
            <DialogTitle className="shrink-0 px-4 pb-2 pt-4 pr-12 text-base">Período personalizado</DialogTitle>
            <DialogDescription className="sr-only">Seleciona a data inicial e a data final e toca em Aplicar.</DialogDescription>
            {calendar}
          </DialogContent>
        </Dialog>
      ) : showCustom && (
        <div className="absolute right-0 top-full z-50 mt-2">
          {calendar}
        </div>
      )}
    </div>
  );
}
