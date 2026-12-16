"use client";

import { useEffect, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import type { GlobeMessage, GlobeOrder, GlobeState } from "@/types/globe";
import type { PacingReport } from "@/lib/ads/pacing";
import { celebrationPreview } from "@/lib/appearance";
import { groupGlobeOrder, mapGlobeSales } from "@/lib/live/reporting-stores";
import type { GlobeSales } from "@/lib/live/sales";
import { clientEnv } from "@/lib/env";
import type { LiveStore } from "@/types/live";

/**
 * The live globe: today's revenue, a 3D globe and every new order landing on it
 * the moment Shopify reports the sale. Any past day can be replayed on it.
 *
 * React only supplies the two things that belong to the app — the signed-in
 * state read and the Realtime channel. The view itself (WebGL scene, counters,
 * list) is a framework-free module mounted in a shadow root, loaded on demand
 * so three.js never reaches the other pages' bundles.
 */
export function LiveGlobe({ initialStore, canPreviewCelebrations = false }: { initialStore?: string | null; canPreviewCelebrations?: boolean }) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let dispose: (() => void) | undefined;
    let cancelled = false;
    let sourceMap: Record<string, string> = {};
    let activityUser: string | null = null;
    const supabase = createClient();
    const read = async <T,>(url: string, signal?: AbortSignal): Promise<T> => {
      const response = await fetch(url, { cache: "no-store", signal });
      if (response.status === 401) {
        window.location.assign("/login?redirectTo=%2Fglobe");
        throw new Error("unauthorized");
      }
      if (response.status === 402) {
        window.location.assign("/subscribe");
        throw new Error("unauthorized");
      }
      if (!response.ok) throw new Error(`state ${response.status}`);
      return response.json();
    };

    void import("./engine/controller").then(({ mountGlobe }) => {
      if (cancelled || !host.current) return;
      dispose = mountGlobe(host.current, {
        initialStore,
        // An administrator who switched it on in Settings gets a button that plays the celebrations on demand.
        celebrationPreview: canPreviewCelebrations && celebrationPreview(),
        loadState: async () => { const state = await read<GlobeState>("/api/live/globe"); sourceMap = state.sourceMap ?? {}; return state; },
        loadSales: async (signal: AbortSignal) => mapGlobeSales(await read<GlobeSales>("/api/live/globe/sales", signal), sourceMap),
        loadPacing: (signal: AbortSignal) => read<PacingReport>("/api/ads/pacing", signal),
        // Same authenticated reader as Lojas em direto; no extra Netlify route or stored snapshots.
        loadActivity: async (signal: AbortSignal): Promise<LiveStore[]> => {
          const { data: { session }, error } = await supabase.auth.getSession();
          signal.throwIfAborted();
          if (error) throw error;
          if (!session || activityUser && activityUser !== session.user.id) {
            window.location.assign(session ? "/globe" : "/login?redirectTo=%2Fglobe");
            throw new Error("unauthorized");
          }
          activityUser = session.user.id;
          const response = await fetch(`${clientEnv.supabaseUrl}/functions/v1/revflow-live`, {
            headers: { Authorization: `Bearer ${session.access_token}`, apikey: clientEnv.supabaseAnonKey },
            cache: "no-store", credentials: "omit", signal,
          });
          if (response.status === 401 || response.status === 402) {
            window.location.assign(response.status === 401 ? "/login?redirectTo=%2Fglobe" : "/subscribe");
            throw new Error("unauthorized");
          }
          if (!response.ok) throw new Error("live activity unavailable");
          const data = await response.json() as { stores: LiveStore[] };
          return data.stores;
        },
        // A past day as it ended (yyyy-mm-dd), to replay it.
        loadDay: async (day: string) => { const state = await read<GlobeState>(`/api/live/globe?day=${encodeURIComponent(day)}`); sourceMap = state.sourceMap ?? {}; return state; },
        subscribe(topic: string, onMessage: (message: GlobeMessage) => void, onStatus: (live: boolean) => void) {
          const channel = supabase.channel(topic, { config: { broadcast: { self: false } } })
            .on("broadcast", { event: "order" }, ({ payload }) => onMessage({ t: "order", o: groupGlobeOrder(payload as GlobeOrder, sourceMap), test: (payload as GlobeOrder).test === true }))
            .on("broadcast", { event: "update" }, ({ payload }) => onMessage({ t: "update", o: groupGlobeOrder(payload as GlobeOrder, sourceMap) }))
            .on("broadcast", { event: "cancel" }, ({ payload }) => onMessage({ t: "cancel", id: String((payload as { id?: unknown }).id ?? "") }))
            .subscribe(status => onStatus(status === "SUBSCRIBED"));
          return () => { void supabase.removeChannel(channel); };
        },
      });
    });

    return () => {
      cancelled = true;
      dispose?.();
    };
  }, [initialStore, canPreviewCelebrations]);

  return <div ref={host} />;
}
