"use client";

import { useEffect, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import { celebrationPreview } from "@/lib/appearance";
import { createAdminFeed, type OrderSnapshot } from "@/lib/live/admin-feed";
import type { GlobeMessage, GlobeState } from "@/types/globe";
import type { GlobeSales } from "@/lib/live/sales";
import type { PacingReport } from "@/lib/ads/pacing";
import styles from "./admin-globe.module.css";

export function AdminGlobe() {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const controller = new AbortController();
    const supabase = createClient();
    const feed = createAdminFeed();
    let dispose: (() => void) | undefined;
    let generation = 0;
    async function read<T>(query: string, signal?: AbortSignal): Promise<T> {
      const result = await fetch("/api/admin/globe" + query, {
        credentials: "same-origin", cache: "no-store",
        signal: AbortSignal.any([controller.signal, signal ?? AbortSignal.timeout(28_000)]),
      });
      if ([401, 402, 403].includes(result.status)) {
        controller.abort();
        dispose?.();
        window.location.replace(result.status === 401 ? "/login?redirectTo=%2Fadmin%3Fview%3Dglobo" : "/dashboard");
      }
      if (!result.ok) throw Error("Globo Priv indisponível");
      return result.json();
    }

    void import("../live/globe/engine/controller").then(({ mountGlobe }) => {
      if (controller.signal.aborted) return;
      dispose = mountGlobe(element, {
        celebrationPreview: celebrationPreview(),
        async loadState() {
          const state = await read<GlobeState>("");
          generation++;
          feed.seed(state);
          return state;
        },
        loadDay: (day: string) => read<GlobeState>("?day=" + encodeURIComponent(day)),
        loadSales: (signal: AbortSignal) => read<GlobeSales>("?part=sales", signal),
        loadPacing: (signal: AbortSignal) => read<PacingReport>("?part=pacing", signal),
        loadActivity: (signal: AbortSignal) => read("?part=activity", signal),
        subscribe(topic: string, onMessage: (m: GlobeMessage) => void, onStatus: (live: boolean) => void) {
          // Realtime is just a wake-up. Every order read rechecks the admin
          // session. Never subscribe to the individual owners' live topics.
          let closed = false, running = false, dirty = false;
          let timer: ReturnType<typeof setTimeout> | undefined;
          let last = 0, failures = 0;
          const schedule = () => {
            if (closed || document.hidden) return;
            dirty = true;
            if (timer || running) return;
            timer = setTimeout(async () => {
              timer = undefined;
              if (closed) return;
              running = true;
              dirty = false;
              last = Date.now();
              const token = generation;
              try {
                const state = await read<OrderSnapshot>("?part=orders");
                failures = 0;
                if (!closed && token === generation) feed.changes(state).forEach(onMessage);
                else if (!closed) dirty = true;
              } catch {
                // Retry a transient read even when no further order arrives.
                if (!controller.signal.aborted && ++failures <= 3) dirty = true;
                else failures = 0;
              }
              finally { running = false; if (dirty) schedule(); }
            }, failures ? 1000 * (2 ** failures) : Math.max(150, last + 1000 - Date.now()));
          };
          const channel = supabase.channel(topic, { config: { broadcast: { self: false } } })
            .on("broadcast", { event: "refresh" }, schedule)
            .subscribe(status => {
              if (closed) return;
              onStatus(status === "SUBSCRIBED");
              if (status === "SUBSCRIBED") schedule();
            });
          return () => { closed = true; clearTimeout(timer); void supabase.removeChannel(channel); };
        },
      });
    });
    return () => { controller.abort(); dispose?.(); };
  }, []);
  return <div ref={host} data-admin-globe="true" className={styles.viewport} role="region" aria-label="Globo Priv">
    <span className={styles.loading}>A carregar o globo das quatro contas…</span>
  </div>;
}
