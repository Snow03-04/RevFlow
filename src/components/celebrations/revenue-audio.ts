import type { RevenueMilestone } from "@/lib/revenue-milestones";

export const REVENUE_SOUND_KEY = "revflow.globe.sound";
export const REVENUE_SOUND_EVENT = "revflow:sound";
export const REVENUE_MUSIC_URL = "/audio/revenue-brrr-20-33-v1.mp3";
export const REVENUE_MUSIC_SECONDS = 13;
export const REVENUE_MUSIC_VOLUME = .15;
/** Sound effects that belong to a picture (the glass of the 10 000). Their own level, under the same preference as the music. */
export const REVENUE_EFFECTS_VOLUME = .5;
export const REVENUE_FIRST_MUSIC_URL = "/audio/revenue-poe-na-conta-39-51-v1.mp3";
export const REVENUE_2K_MUSIC_URL = "/audio/revenue-bada-bing-8-22-v1.mp3";
export const REVENUE_3K_MUSIC_URL = "/audio/revenue-bada-bing-129-139-v1.mp3";
export const REVENUE_4K_MUSIC_URL = "/audio/revenue-the-largest-13-33-v1.mp3";
export const REVENUE_6K_MUSIC_URL = "/audio/revenue-sua-amiga-vou-pegar-21-33-v1.mp3";
export const REVENUE_7K_MUSIC_URL = "/audio/revenue-mr-bombastic-24-39-v1.mp3";
export const REVENUE_8K_MUSIC_URL = "/audio/revenue-indian-gta-full-v1.mp3";
/** Happy Nation (TikTok version), original 00:57–01:30. */
export const REVENUE_10K_MUSIC_URL = "/audio/revenue-happy-nation-57-90-v1.mp3";
/** Burn This Shit Down (the best part), original 00:04–01:10. */
export const REVENUE_20K_MUSIC_URL = "/audio/revenue-burn-this-shit-down-4-70-v1.mp3";

export function revenueCelebrationTrack(milestone: RevenueMilestone): { url: string; seconds: number; full?: boolean } {
  if (milestone.amount === 1000) return { url: REVENUE_FIRST_MUSIC_URL, seconds: 12 };
  if (milestone.amount === 2000) return { url: REVENUE_2K_MUSIC_URL, seconds: 14 };
  if (milestone.amount === 3000) return { url: REVENUE_3K_MUSIC_URL, seconds: 10 };
  if (milestone.amount === 4000) return { url: REVENUE_4K_MUSIC_URL, seconds: 20 };
  if (milestone.amount === 6000) return { url: REVENUE_6K_MUSIC_URL, seconds: 12 };
  if (milestone.amount === 7000) return { url: REVENUE_7K_MUSIC_URL, seconds: 15 };
  if (milestone.amount === 8000) return { url: REVENUE_8K_MUSIC_URL, seconds: 14.42, full: true };
  if (milestone.amount === 10000) return { url: REVENUE_10K_MUSIC_URL, seconds: 33 };
  if (milestone.amount === 20000) return { url: REVENUE_20K_MUSIC_URL, seconds: 66 };
  return { url: REVENUE_MUSIC_URL, seconds: REVENUE_MUSIC_SECONDS };
}

/**
 * Where a celebration's music sits on its timeline (seconds from its first frame):
 * `lead` runs before the clip starts and `reveal` is when the amount appears.
 *   5 000  — eight seconds of awakening, then BRRR starts on the reveal itself. Those eight seconds are not
 *            silent: the same recording is already playing somewhere, heard from inside sleep (`intro`).
 *   10 000 — Happy Nation from the first crack; the amount lands 20 s in (01:17 of the song).
 *   20 000 — Burn This Shit Down from the first flame; the amount lands 54 s in (00:58).
 * Without the cinematic sequence (reduced motion, no WebGL) the amount simply opens the clip.
 */
export type RevenueScore = { url: string; seconds: number; full?: boolean; lead: number; reveal: number; intro?: RevenueIntro };
/**
 * A way into a clip before its first bar: the clip itself, heard from far off. Every list is [second of the
 * celebration, value]. `from` is the second of the clip it starts at; `rate` how fast it plays (1 = as recorded);
 * `tone` the highest pitch that gets through (Hz); `level` how loud (1 = the clip's own level); `room` how much of
 * it is echo (0–1).
 */
export type RevenueIntro = { from: number; rate: [number, number][]; tone: [number, number][]; level: [number, number][]; room: [number, number][] };
/**
 * 5 000 — waking up in the boat. The music is playing before you are awake: slowed, muffled, mostly echo. It
 * comes up to speed and clears as the sleep leaves the eyes, and it follows the eyelids of cinematic/boat.js —
 * a little clearer at each flutter (1.72 s, 2.85 s), open at 3.85 s, dulled for the length of the blink at 5.9 s.
 * A breath before the amount it is cut dead; then the clip starts, whole, on the reveal.
 * (It plays the end of the clip, placed so that its beat runs on into the first bar: a beat at 7.79 s, the bar at 8.11 s.)
 */
const BOAT_WAKE: RevenueIntro = {
  from: 5.361,
  rate: [[0, .74], [4.6, 1]],
  tone: [[0, 600], [1.25, 700], [1.72, 1300], [2.2, 800], [2.85, 2000], [3.2, 1200], [3.85, 3400], [4.6, 5600], [5.82, 7000], [5.95, 1100], [6.1, 8000], [7.6, 14000], [7.72, 14000], [7.94, 320]],
  // (it stays well under the clip itself, so that the first bar still arrives as a blow)
  level: [[0, 0], [.5, .26], [1.4, .32], [4.6, .4], [7.2, .5], [7.72, .52], [7.94, 0]],
  room: [[0, .9], [3.85, .6], [5.6, .22], [7.72, .12]],
};
/** A large empty room, as an impulse to echo through: made once for each audio device. */
const rooms = new WeakMap<BaseAudioContext, AudioBuffer>();
function roomOf(context: BaseAudioContext): AudioBuffer {
  let room = rooms.get(context);
  if (!room) {
    const rate = context.sampleRate, length = Math.floor(rate * 2.4);
    room = context.createBuffer(2, length, rate);
    for (let channel = 0; channel < 2; channel++) {
      const data = room.getChannelData(channel); let seed = 1234567 + channel * 7919, soft = 0;
      for (let i = 0; i < length; i++) { seed = (seed * 1664525 + 1013904223) >>> 0; const t = i / rate; soft += (seed / 2147483648 - 1 - soft) * .22; data[i] = soft * Math.exp(-t / .55) * (1 - Math.exp(-t / .004)); }
    }
    rooms.set(context, room);
  }
  return room;
}
/** How much of the clip an intro has played by second `t` of the celebration (its speed is not constant). */
export function revenueIntroPlayed(intro: RevenueIntro, t: number): number {
  let played = 0; const keys = intro.rate;
  for (let i = 0; i < keys.length; i++) {
    const [t0, r0] = keys[i], next = keys[i + 1];
    if (t <= t0) break;
    if (!next) { played += (t - t0) * r0; break; }
    const t1 = Math.min(t, next[0]), r1 = r0 + (next[1] - r0) * ((t1 - t0) / (next[0] - t0));
    played += (t1 - t0) * (r0 + r1) / 2;
  }
  return played;
}
export function revenueCelebrationScore(milestone: RevenueMilestone, cinematic = !!milestone.scene): RevenueScore {
  const track = revenueCelebrationTrack(milestone);
  if (cinematic && milestone.scene === "boat") return { ...track, lead: 8, reveal: 8, intro: BOAT_WAKE };
  if (cinematic && milestone.scene === "city") return { ...track, lead: 0, reveal: 20 };
  if (cinematic && milestone.scene === "forest") return { ...track, lead: 0, reveal: 54 };
  return { ...track, lead: 0, reveal: 0 };
}

export function revenueSoundEnabled() {
  try { return localStorage.getItem(REVENUE_SOUND_KEY) !== "0"; } catch { return true; }
}

export function setRevenueSound(enabled: boolean) {
  try { localStorage.setItem(REVENUE_SOUND_KEY, enabled ? "1" : "0"); } catch { /* This page still receives the choice. */ }
  window.dispatchEvent(new CustomEvent(REVENUE_SOUND_EVENT, { detail: enabled }));
}

// A listening level for this page only (the preview's slider). 1 is the app's own level.
let level = 1;
const levelListeners = new Set<() => void>();
export function setRevenueVolume(value: number) { level = Math.max(0, Math.min(3, value)); for (const fn of levelListeners) fn(); }

export function revenueCelebrationDuration(milestone: RevenueMilestone, reduced = false, cinematic = false) {
  // A cinematic sequence is exactly its score: the picture fades out with the last bars.
  if (cinematic) { const score = revenueCelebrationScore(milestone, true); return (score.lead + score.seconds) * 1000; }
  // Leave room for the whole selected phrase at every milestone, live and in replay.
  return revenueCelebrationTrack(milestone).seconds * 1000 + 1200 + (reduced || !milestone.major ? 0 : Math.min(1600, Math.max(0, milestone.energy - 5) * 160));
}

/** One celebration's clock and sound. The picture is drawn for `now()`: while its music is
 * audible that is the position of the audio actually leaving the speakers, so a slow file,
 * a heavy 3D scene or dropped frames cannot pull the amount away from its bar. */
export type RevenueSession = {
  now(): number;
  stop(): void;
  /**
   * Place a sound effect at second `at` of the timeline. It rides the same audio clock as the music, so it stays on its
   * picture; it obeys the same preference (muted, private, hidden: silent), and one switched on halfway joins where the
   * picture is. `sound` is plain samples (one channel, or two for stereo); `pan` −1…1 places a mono sound on the screen.
   */
  cue(at: number, sound: RevenueSamples, options?: { gain?: number; pan?: number }): void;
};
export type RevenueSamples = { sampleRate: number; channels: Float32Array[] };

/** Cached static clips, unlocked by interaction and loaded only when used. No polling or API calls. */
export function createRevenueAudio(onPreference: (enabled: boolean) => void = () => {}, privateNumbers: () => boolean = () => false) {
  let enabled = revenueSoundEnabled(), ctx: AudioContext | null = null, disposed = false;
  let source: AudioBufferSourceNode | null = null, graph: AudioNode[] = [], playback = 0;
  let effects: { node: AudioBufferSourceNode; out: AudioNode[] }[] = [];
  let live: { resume(): void; mute(): void; level(): void } | null = null;
  const music = new Map<string, Promise<AudioBuffer | null>>(), requests = new Set<AbortController>();
  const allowed = () => !disposed && enabled && !privateNumbers() && !document.hidden;
  function stop() {
    playback++;
    if (source) { try { source.stop(); } catch { /* Already ended. */ } source.disconnect(); }
    for (const node of graph) node.disconnect();
    for (const effect of effects) { try { effect.node.stop(); } catch { /* Already ended. */ } effect.node.disconnect(); for (const node of effect.out) node.disconnect(); }
    source = null; graph = []; effects = []; live = null;
  }
  function loadMusic(url: string): Promise<AudioBuffer | null> {
    const cached = music.get(url);
    if (cached) return cached;
    const context = ctx;
    if (!context || !allowed()) return Promise.resolve(null);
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
    if (!allowed()) return;
    try {
      const Audio = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Audio) return;
      ctx ??= new Audio();
      if (ctx.state === "suspended") void ctx.resume().then(() => live?.resume()).catch(() => {});
      else live?.resume();
    } catch { /* Visuals still work when the device cannot play audio. */ }
  }
  /** A page the visitor has already clicked or typed in may start sound without waiting for the next click
   * (this view can be mounted after that click: a replay, a change of page). Before any gesture, nothing is created. */
  function wake() {
    if (ctx?.state === "running" || typeof navigator === "undefined") return;
    if ((navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation?.hasBeenActive) arm();
  }
  function preference(event: Event) {
    if (event instanceof StorageEvent && event.key !== REVENUE_SOUND_KEY && event.key !== null) return;
    enabled = event instanceof CustomEvent && typeof event.detail === "boolean" ? event.detail : revenueSoundEnabled();
    // A running sequence reacts at once: silence now, or join the music where the picture is.
    if (!enabled) { if (live) live.mute(); else stop(); }
    else if (event.type === REVENUE_SOUND_EVENT) arm();
    if (enabled) live?.resume();
    onPreference(enabled);
  }
  function visibility() { if (document.hidden) stop(); }
  const onLevel = () => live?.level();
  levelListeners.add(onLevel);
  document.addEventListener("pointerdown", arm, true);
  document.addEventListener("keydown", arm, true);
  document.addEventListener("visibilitychange", visibility);
  window.addEventListener(REVENUE_SOUND_EVENT, preference);
  window.addEventListener("storage", preference);
  return {
    get enabled() { return enabled; },
    toggle() { setRevenueSound(!enabled); arm(); },
    stop,
    /** Fetch and decode a clip before its sale arrives, so the sequence starts on the spot. */
    prepare(milestone: RevenueMilestone) { wake(); if (ctx?.state === "running") void loadMusic(revenueCelebrationTrack(milestone).url); },
    play(milestone: RevenueMilestone) {
      stop(); wake();
      if (!allowed() || ctx?.state !== "running") return;
      const context = ctx, current = playback, track = revenueCelebrationTrack(milestone);
      void loadMusic(track.url).then(buffer => {
        // Loading must never resurrect a cancelled, hidden, muted or previous celebration.
        if (!buffer || current !== playback || !allowed() || context.state !== "running") return;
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
    /**
     * Start a celebration's timeline. The clip is placed on the audio clock at `lead` and the
     * returned clock follows that same audio clock. When the file arrives late, or the sound is
     * switched on halfway, the music joins at the position the picture has reached. Muted,
     * private or without an audio device, the timeline simply runs on the page's clock.
     * `from` starts the timeline that many seconds in (a preview of one moment): the music joins there too.
     */
    async begin(milestone: RevenueMilestone, options: { cinematic?: boolean; waitMs?: number; from?: number } = {}): Promise<RevenueSession> {
      stop(); wake();
      // a context that was just created needs a moment to start running
      if (ctx && ctx.state !== "running" && allowed()) await Promise.race([ctx.resume().catch(() => {}), new Promise(resolve => window.setTimeout(resolve, 250))]);
      const current = playback, score = revenueCelebrationScore(milestone, !!options.cinematic);
      // Decode before the first frame when the music opens the sequence (its first bar, or a way into it); a silent lead-in leaves time.
      if (allowed() && ctx?.state === "running" && (score.lead < 2 || score.intro || options.from)) {
        await Promise.race([loadMusic(score.url), new Promise(resolve => window.setTimeout(resolve, options.waitMs ?? 3500))]);
      }
      const context = ctx?.state === "running" ? ctx : null;
      // The timeline: `origin` on the page clock, re-anchored to the audio clock once sound runs.
      // It opens a moment ahead of the page clock so the first bar can be placed, not chased.
      let anchor: { context: AudioContext; at: number } | null = null;
      const origin = performance.now() / 1000 + (context ? .14 : 0) - Math.max(0, options.from ?? 0);
      let musicGain: GainNode | null = null, effectsGain: GainNode | null = null, clip: AudioBufferSourceNode | null = null;
      let starting = false, ended = false, led = false;
      const cues: { at: number; sound: RevenueSamples; gain: number; pan: number; buffer: AudioBuffer | null; started: boolean }[] = [];
      const delay = (context: AudioContext) => Math.min(.25, Math.max(0, (context.outputLatency || context.baseLatency || 0)));
      const now = () => anchor && anchor.context.state === "running" ? anchor.context.currentTime - anchor.at - delay(anchor.context) : performance.now() / 1000 - origin;
      const alive = () => !ended && current === playback && !disposed;
      const audible = () => alive() && allowed();
      function anchorTo(context: AudioContext) {
        if (anchor) return;
        // Same instant on both clocks, so the picture does not jump when the source changes.
        anchor = { context, at: context.currentTime - (performance.now() / 1000 - origin) - delay(context) };
      }
      function nodes(context: AudioContext) {
        if (musicGain) return;
        musicGain = context.createGain();
        musicGain.gain.value = REVENUE_MUSIC_VOLUME * level;
        musicGain.connect(context.destination);
        effectsGain = context.createGain();
        effectsGain.gain.value = REVENUE_EFFECTS_VOLUME * level;
        effectsGain.connect(context.destination);
        graph = [musicGain, effectsGain];
      }
      /** Start whatever effects are due and not yet playing: each at its second, or joined part-way when sound arrives late. */
      function startCues() {
        if (!cues.length || !audible()) return;
        const context = ctx;
        if (!context || context.state !== "running") return;
        anchorTo(context); nodes(context);
        for (const cue of cues) {
          if (cue.started) continue;
          cue.started = true;
          try {
            if (!cue.buffer) {
              const length = cue.sound.channels[0].length;
              cue.buffer = context.createBuffer(cue.sound.channels.length, length, cue.sound.sampleRate);
              cue.sound.channels.forEach((channel, i) => cue.buffer!.copyToChannel(channel as Float32Array<ArrayBuffer>, i));
            }
            const when = anchor!.at + cue.at, offset = Math.max(0, context.currentTime + .01 - when);
            if (offset >= cue.buffer.duration - .03) continue;
            const node = context.createBufferSource(), gain = context.createGain(), out: AudioNode[] = [gain];
            node.buffer = cue.buffer; gain.gain.value = cue.gain;
            if (cue.pan && typeof context.createStereoPanner === "function") { const panner = context.createStereoPanner(); panner.pan.value = Math.max(-1, Math.min(1, cue.pan)); node.connect(gain).connect(panner).connect(effectsGain!); out.push(panner); }
            else node.connect(gain).connect(effectsGain!);
            const entry = { node, out };
            node.onended = () => { node.disconnect(); for (const part of out) part.disconnect(); effects = effects.filter(effect => effect !== entry); };
            effects.push(entry);
            node.start(offset > 0 ? context.currentTime + .01 : when, offset);
          } catch { /* the picture goes on without this sound */ }
        }
      }
      /** The way into the clip: placed on the timeline from its first second, or joined where the picture already is. */
      function startIntro(context: AudioContext, buffer: AudioBuffer, intro: RevenueIntro) {
        if (led) return;
        led = true;
        const zero = anchor!.at, here = context.currentTime + .01 - zero, until = score.lead;
        if (here >= until - .3) return;
        try {
          const node = context.createBufferSource(), tone = context.createBiquadFilter(), dry = context.createGain(), wet = context.createGain(), room = context.createConvolver(), out = context.createGain();
          const follow = (param: AudioParam, keys: [number, number][], steady: boolean) => {
            param.setValueAtTime(keys[0][1], Math.max(0, zero + keys[0][0]));
            for (let i = 1; i < keys.length; i++) { const at = Math.max(0, zero + keys[i][0]); if (steady) param.linearRampToValueAtTime(keys[i][1], at); else param.exponentialRampToValueAtTime(Math.max(1e-4, keys[i][1]), at); }
          };
          node.buffer = buffer; tone.type = "lowpass"; tone.Q.value = .7; room.buffer = roomOf(context);
          follow(node.playbackRate, intro.rate, true); follow(tone.frequency, intro.tone, false); follow(out.gain, intro.level, true);
          follow(wet.gain, intro.room.map(([at, share]) => [at, share * .9]), true); follow(dry.gain, intro.room.map(([at, share]) => [at, 1 - share * .75]), true);
          node.connect(tone); tone.connect(dry).connect(out); tone.connect(room).connect(wet).connect(out); out.connect(musicGain!);
          const parts: AudioNode[] = [tone, dry, wet, room, out], entry = { node, out: parts };
          node.onended = () => { node.disconnect(); for (const part of parts) part.disconnect(); effects = effects.filter(effect => effect !== entry); };
          effects.push(entry);
          const from = Math.min(Math.max(0, intro.from + revenueIntroPlayed(intro, Math.max(0, here))), Math.max(0, buffer.duration - .05));
          node.start(here > 0 ? context.currentTime + .01 : zero, from); node.stop(zero + until);
        } catch { /* the first bar still lands where it should */ }
      }
      async function startMusic() {
        if (!audible() || starting || clip) return;
        const context = ctx;
        if (!context || context.state !== "running") return;
        starting = true;
        anchorTo(context); nodes(context);
        const buffer = await loadMusic(score.url);
        starting = false;
        if (!buffer || !audible() || clip || context.state !== "running") return;
        const seconds = score.full ? buffer.duration : Math.min(score.seconds, buffer.duration);
        if (score.intro) startIntro(context, buffer, score.intro);
        // Timeline second T leaves the speakers when scheduled at anchor + T. Too late for the
        // first bar (slow file, sound switched on halfway): join where the picture already is.
        const offset = Math.max(0, context.currentTime + .01 - (anchor!.at + score.lead));
        if (offset >= seconds - .2) return;
        const when = offset > 0 ? context.currentTime + .01 : anchor!.at + score.lead;
        const end = when + seconds - offset, fade = context.createGain();
        clip = context.createBufferSource(); clip.buffer = buffer; clip.loop = false;
        fade.gain.setValueAtTime(0, when);
        fade.gain.linearRampToValueAtTime(1, when + (offset > 0 ? .25 : .06));
        fade.gain.setValueAtTime(1, Math.max(when + .3, end - .75));
        fade.gain.linearRampToValueAtTime(0, end);
        clip.connect(fade).connect(musicGain!);
        source = clip; graph = [musicGain!, effectsGain!, fade];
        const mine = clip;
        clip.onended = () => { mine.disconnect(); fade.disconnect(); };
        clip.start(when, offset, seconds - offset); clip.stop(end);
        // For checks only (never set by the app): where on the audio clock the clip was placed.
        (globalThis as { __revflowTrace?: { music?: (info: object) => void } }).__revflowTrace?.music?.({ when, offset, zero: anchor!.at, lead: score.lead, reveal: score.reveal, latency: delay(context) });
      }
      const session: RevenueSession = {
        now,
        stop() { if (ended) return; ended = true; if (current === playback) stop(); },
        cue(at, sound, options = {}) {
          if (ended || !sound?.channels?.[0]?.length) return;
          cues.push({ at, sound, gain: options.gain ?? 1, pan: options.pan ?? 0, buffer: null, started: false });
          startCues();
        },
      };
      if (current !== playback || disposed) { ended = true; return session; }
      live = {
        resume() { if (!alive()) return; if (musicGain && effectsGain && ctx) { const t = ctx.currentTime; musicGain.gain.setTargetAtTime(REVENUE_MUSIC_VOLUME * level, t, .02); effectsGain.gain.setTargetAtTime(REVENUE_EFFECTS_VOLUME * level, t, .02); } void startMusic(); startCues(); },
        mute() { if (musicGain && effectsGain && ctx) { const t = ctx.currentTime; musicGain.gain.setTargetAtTime(0, t, .015); effectsGain.gain.setTargetAtTime(0, t, .015); } },
        level() { if (musicGain && effectsGain && ctx && enabled) { musicGain.gain.setTargetAtTime(REVENUE_MUSIC_VOLUME * level, ctx.currentTime, .03); effectsGain.gain.setTargetAtTime(REVENUE_EFFECTS_VOLUME * level, ctx.currentTime, .03); } },
      };
      if (context && allowed()) void startMusic();
      return session;
    },
    destroy() {
      disposed = true; stop();
      for (const request of requests) request.abort();
      requests.clear();
      levelListeners.delete(onLevel);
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
