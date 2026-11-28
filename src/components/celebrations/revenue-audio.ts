import type { RevenueMilestone } from "@/lib/revenue-milestones";

export const REVENUE_SOUND_KEY = "revflow.globe.sound";
export const REVENUE_SOUND_EVENT = "revflow:sound";
export const REVENUE_WHOOSH_SECONDS = 1.8;

export function revenueSoundEnabled() {
  try { return localStorage.getItem(REVENUE_SOUND_KEY) !== "0"; } catch { return true; }
}

export function setRevenueSound(enabled: boolean) {
  try { localStorage.setItem(REVENUE_SOUND_KEY, enabled ? "1" : "0"); } catch { /* This page still receives the choice. */ }
  window.dispatchEvent(new CustomEvent(REVENUE_SOUND_EVENT, { detail: enabled }));
}

export function revenueCelebrationDuration(milestone: RevenueMilestone, reduced = false) {
  // Keep the approved visual pacing independent of the short entrance sound.
  if (milestone.amount >= 5000) return 13400 + (reduced || !milestone.major ? 0 : Math.min(1600, Math.max(0, milestone.energy - 5) * 160));
  return reduced ? 8000 : milestone.major ? 8200 + milestone.energy * 420 : 7400;
}

/** One deep, rounded breath on entrance. No music, files, requests or loops. */
export function createRevenueAudio(onPreference: (enabled: boolean) => void = () => {}, privateNumbers: () => boolean = () => false) {
  let enabled = revenueSoundEnabled(), ctx: AudioContext | null = null, disposed = false;
  let source: AudioBufferSourceNode | null = null, noise: AudioBuffer | null = null, graph: AudioNode[] = [];
  function stop() {
    if (source) { try { source.stop(); } catch { /* Already ended. */ } source.disconnect(); }
    for (const node of graph) node.disconnect();
    source = null; graph = [];
  }
  function arm() {
    if (disposed || !enabled || privateNumbers() || document.hidden) return;
    try {
      const Audio = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Audio) return;
      ctx ??= new Audio();
      if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    } catch { /* Visuals still work when the device cannot play audio. */ }
  }
  function preference(event: Event) {
    if (event instanceof StorageEvent && event.key !== REVENUE_SOUND_KEY && event.key !== null) return;
    enabled = event instanceof CustomEvent && typeof event.detail === "boolean" ? event.detail : revenueSoundEnabled();
    if (!enabled) stop();
    else if (event.type === REVENUE_SOUND_EVENT) arm();
    onPreference(enabled);
  }
  function visibility() { if (document.hidden) stop(); }
  document.addEventListener("pointerdown", arm, true);
  document.addEventListener("keydown", arm, true);
  document.addEventListener("visibilitychange", visibility);
  window.addEventListener(REVENUE_SOUND_EVENT, preference);
  window.addEventListener("storage", preference);
  return {
    get enabled() { return enabled; },
    toggle() { setRevenueSound(!enabled); arm(); },
    stop,
    play() {
      stop();
      if (disposed || !enabled || privateNumbers() || document.hidden || ctx?.state !== "running") return;
      const context = ctx, at = context.currentTime + .12, end = at + REVENUE_WHOOSH_SECONDS;
      if (!noise) {
        noise = context.createBuffer(1, Math.ceil(context.sampleRate * REVENUE_WHOOSH_SECONDS), context.sampleRate);
        const samples = noise.getChannelData(0);
        let body = 0;
        for (let i = 0; i < samples.length; i++) {
          const air = Math.random() * 2 - 1;
          body = body * .96 + air * .04;
          samples[i] = Math.max(-1, Math.min(1, body * 4)) * .8 + air * .15;
        }
      }
      const breath = context.createBufferSource(), filter = context.createBiquadFilter(), gain = context.createGain();
      breath.buffer = noise;
      filter.type = "bandpass"; filter.Q.value = .55;
      filter.frequency.setValueAtTime(110, at);
      filter.frequency.exponentialRampToValueAtTime(520, at + .45);
      filter.frequency.exponentialRampToValueAtTime(90, end);
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(.22, at + .28);
      gain.gain.linearRampToValueAtTime(.2, at + .72);
      gain.gain.exponentialRampToValueAtTime(.0001, end);
      breath.connect(filter).connect(gain).connect(context.destination);
      source = breath; graph = [filter, gain];
      breath.onended = () => {
        breath.disconnect(); filter.disconnect(); gain.disconnect();
        if (source === breath) { source = null; graph = []; }
      };
      breath.start(at, 0, REVENUE_WHOOSH_SECONDS); breath.stop(end);
    },
    destroy() {
      disposed = true; stop();
      document.removeEventListener("pointerdown", arm, true);
      document.removeEventListener("keydown", arm, true);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener(REVENUE_SOUND_EVENT, preference);
      window.removeEventListener("storage", preference);
      if (ctx) void ctx.close().catch(() => {});
      ctx = null; noise = null;
    },
  };
}
