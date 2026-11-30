import type { RevenueMilestone } from "@/lib/revenue-milestones";

export const REVENUE_SOUND_KEY = "revflow.globe.sound";
export const REVENUE_SOUND_EVENT = "revflow:sound";
export const REVENUE_MUSIC_URL = "/audio/revenue-brrr-20-33-v1.mp3";
export const REVENUE_MUSIC_SECONDS = 13;
export const REVENUE_MUSIC_VOLUME = .15;
export const REVENUE_FIRST_MUSIC_URL = "/audio/revenue-poe-na-conta-39-51-v1.mp3";
export const REVENUE_2K_MUSIC_URL = "/audio/revenue-bada-bing-8-22-v1.mp3";
export const REVENUE_3K_MUSIC_URL = "/audio/revenue-bada-bing-129-139-v1.mp3";
export const REVENUE_4K_MUSIC_URL = "/audio/revenue-the-largest-13-33-v1.mp3";
export const REVENUE_6K_MUSIC_URL = "/audio/revenue-sua-amiga-vou-pegar-21-33-v1.mp3";
export const REVENUE_7K_MUSIC_URL = "/audio/revenue-mr-bombastic-24-39-v1.mp3";
export const REVENUE_8K_MUSIC_URL = "/audio/revenue-indian-gta-full-v1.mp3";

export function revenueCelebrationTrack(milestone: RevenueMilestone): { url: string; seconds: number; full?: boolean } {
  if (milestone.amount === 1000) return { url: REVENUE_FIRST_MUSIC_URL, seconds: 12 };
  if (milestone.amount === 2000) return { url: REVENUE_2K_MUSIC_URL, seconds: 14 };
  if (milestone.amount === 3000) return { url: REVENUE_3K_MUSIC_URL, seconds: 10 };
  if (milestone.amount === 4000) return { url: REVENUE_4K_MUSIC_URL, seconds: 20 };
  if (milestone.amount === 6000) return { url: REVENUE_6K_MUSIC_URL, seconds: 12 };
  if (milestone.amount === 7000) return { url: REVENUE_7K_MUSIC_URL, seconds: 15 };
  if (milestone.amount === 8000) return { url: REVENUE_8K_MUSIC_URL, seconds: 14.42, full: true };
  return { url: REVENUE_MUSIC_URL, seconds: REVENUE_MUSIC_SECONDS };
}

export function revenueSoundEnabled() {
  try { return localStorage.getItem(REVENUE_SOUND_KEY) !== "0"; } catch { return true; }
}

export function setRevenueSound(enabled: boolean) {
  try { localStorage.setItem(REVENUE_SOUND_KEY, enabled ? "1" : "0"); } catch { /* This page still receives the choice. */ }
  window.dispatchEvent(new CustomEvent(REVENUE_SOUND_EVENT, { detail: enabled }));
}

export function revenueCelebrationDuration(milestone: RevenueMilestone, reduced = false) {
  // Leave room for the whole selected phrase at every milestone, live and in replay.
  return revenueCelebrationTrack(milestone).seconds * 1000 + 1200 + (reduced || !milestone.major ? 0 : Math.min(1600, Math.max(0, milestone.energy - 5) * 160));
}

/** Cached static clips, unlocked by interaction and loaded only when used. No polling or API calls. */
export function createRevenueAudio(onPreference: (enabled: boolean) => void = () => {}, privateNumbers: () => boolean = () => false) {
  let enabled = revenueSoundEnabled(), ctx: AudioContext | null = null, disposed = false;
  let source: AudioBufferSourceNode | null = null, graph: AudioNode[] = [], playback = 0;
  const music = new Map<string, Promise<AudioBuffer | null>>(), requests = new Set<AbortController>();
  function stop() {
    playback++;
    if (source) { try { source.stop(); } catch { /* Already ended. */ } source.disconnect(); }
    for (const node of graph) node.disconnect();
    source = null; graph = [];
  }
  function loadMusic(url: string): Promise<AudioBuffer | null> {
    const cached = music.get(url);
    if (cached) return cached;
    const context = ctx;
    if (!context || disposed || !enabled || privateNumbers() || document.hidden) return Promise.resolve(null);
    const request = new AbortController(); requests.add(request);
    const loading = (async () => {
      try {
        const response = await fetch(url, { cache: "force-cache", signal: request.signal });
        if (!response.ok) throw new Error("Celebration audio unavailable");
        const bytes = await response.arrayBuffer();
        if (disposed) return null;
        const decoded = await context.decodeAudioData(bytes);
        if (disposed) return null;
        return decoded;
      } catch {
        music.delete(url); // Retry only on a later milestone, never on a timer.
        return null;
      } finally { requests.delete(request); }
    })();
    music.set(url, loading);
    return loading;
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
    play(milestone: RevenueMilestone) {
      stop();
      if (disposed || !enabled || privateNumbers() || document.hidden || ctx?.state !== "running") return;
      const context = ctx, current = playback, track = revenueCelebrationTrack(milestone);
      void loadMusic(track.url).then(buffer => {
        // Loading must never resurrect a cancelled, hidden, muted or previous celebration.
        if (!buffer || current !== playback || disposed || !enabled || privateNumbers() || document.hidden || context.state !== "running") return;
        const at = context.currentTime + .08, seconds = track.full ? buffer.duration : Math.min(track.seconds, buffer.duration), end = at + seconds;
        const clip = context.createBufferSource(), gain = context.createGain();
        clip.buffer = buffer; clip.loop = false;
        gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(REVENUE_MUSIC_VOLUME, at + .18);
        gain.gain.setValueAtTime(REVENUE_MUSIC_VOLUME, end - .75);
        gain.gain.linearRampToValueAtTime(0, end);
        clip.connect(gain).connect(context.destination);
        source = clip; graph = [gain];
        clip.onended = () => {
          clip.disconnect(); gain.disconnect();
          if (source === clip) { source = null; graph = []; }
        };
        clip.start(at, 0, seconds); clip.stop(end);
      }).catch(() => { /* Visuals remain usable if audio playback fails. */ });
    },
    destroy() {
      disposed = true; stop();
      for (const request of requests) request.abort();
      requests.clear();
      document.removeEventListener("pointerdown", arm, true);
      document.removeEventListener("keydown", arm, true);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener(REVENUE_SOUND_EVENT, preference);
      window.removeEventListener("storage", preference);
      if (ctx) void ctx.close().catch(() => {});
      ctx = null; music.clear();
    },
  };
}
