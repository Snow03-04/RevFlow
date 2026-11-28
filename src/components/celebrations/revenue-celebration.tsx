"use client";

import { useEffect, useRef } from "react";
import { privateFigures, subscribePrivateFigures } from "@/lib/appearance";
import { createRevenueMilestoneTracker } from "@/lib/revenue-milestones";
import { createRevenueStage } from "./revenue-stage";

/** Uses the dashboard's existing refresh. No polling or subscription of its own. */
export function RevenueCelebration({ value, currency, scope }: { value: number; currency: string; scope: string }) {
  const runtime = useRef<{
    tracker: ReturnType<typeof createRevenueMilestoneTracker>;
    stage: ReturnType<typeof createRevenueStage>;
    scope: string;
  } | null>(null);
  useEffect(() => {
    let storage: Storage | undefined;
    try { storage = window.localStorage; } catch { /* Memory-only when device storage is blocked. */ }
    const stage = createRevenueStage(document.body, { privateNumbers: privateFigures });
    runtime.current = { tracker: createRevenueMilestoneTracker(storage), stage, scope: "" };
    const unsubscribe = subscribePrivateFigures(stage.privacy);
    return () => { unsubscribe(); stage.destroy(); runtime.current = null; };
  }, []);
  useEffect(() => {
    const state = runtime.current;
    if (!state) return;
    if (state.scope !== scope) { state.stage.cancel(); state.scope = scope; }
    state.stage.show(state.tracker.observe(scope, value, !document.hidden), currency);
  }, [scope, value, currency]);
  return null;
}
