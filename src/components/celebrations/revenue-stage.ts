import { prevailingMilestones, revenueMilestone, type RevenueMilestone } from "@/lib/revenue-milestones";
import { createRevenueAudio, revenueCelebrationDuration, revenueCelebrationScore, type RevenueSession } from "./revenue-audio";
import { loadNumeralFont, NUMERAL_STACK } from "./numeral-font";

/** What a cinematic sequence may act on around it: the panels it breaks or burns and the globe
 * it transforms. Everything it changes is put back when it ends, however it ends. */
export type CelebrationHost = {
  root: HTMLElement;
  panels(): HTMLElement[];
  globe: { look(value: { gold?: number; fire?: number }): void; dolly(value: number): void; disc(): { x: number; y: number; r: number } } | null;
};
type Sequence = { begin?(session?: RevenueSession): void; frame(t: number, film: unknown): unknown; end?(): void; dispose(): void };
type Cinema = { prepare(kind: string, context: unknown): Promise<Sequence>; play(sequence: Sequence, clock: () => number, seconds: number, onEnd: () => void, onError: () => void): void; stop(): void; dispose(): void };

const CSS = `
.rf-celebration{position:fixed;inset:0;z-index:90;pointer-events:none;isolation:isolate;overflow:hidden;color:#fff;font-family:Inter,ui-sans-serif,system-ui,sans-serif}
.rf-celebration[hidden]{display:none!important}
.rf-celebration canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.rf-celebration-shade{position:absolute;inset:0;background:radial-gradient(ellipse at center,rgba(3,10,22,.6),rgba(3,10,22,.14) 65%,transparent);animation:rf-veil var(--rf-duration) both}
.rf-celebration-copy{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:24px;gap:15px;animation:rf-arrive var(--rf-duration) both;text-shadow:0 2px 30px #020813}
.rf-celebration-kicker{font-size:10px;letter-spacing:.36em;font-weight:650;text-transform:uppercase;color:var(--rf-color);display:flex;align-items:center;gap:16px}
.rf-celebration-kicker:before,.rf-celebration-kicker:after{content:"";display:block;width:clamp(18px,5vw,66px);height:1px;background:linear-gradient(90deg,transparent,var(--rf-color))}
.rf-celebration-kicker:after{transform:rotate(180deg)}
.rf-celebration-value{display:flex;align-items:baseline;gap:.1em;max-width:100%;font-family:var(--rf-numerals);font-size:min(var(--rf-number-width,22vw),400px,46vh);font-weight:400;font-synthesis:none;line-height:1.08;letter-spacing:.012em;font-variant-numeric:tabular-nums;background:linear-gradient(115deg,var(--rf-color) 12%,var(--rf-highlight) 30%,var(--rf-color) 47%,var(--rf-highlight) 61%,var(--rf-color) 82%);background-size:220% 100%;background-clip:text;-webkit-background-clip:text;color:transparent;-webkit-text-stroke:clamp(.8px,.012em,3.6px) var(--rf-highlight);text-shadow:none;filter:drop-shadow(0 0 var(--rf-white-glow) #ffffffb3) drop-shadow(0 0 var(--rf-near-glow) var(--rf-glow)) drop-shadow(0 0 var(--rf-far-glow) var(--rf-glow));white-space:nowrap;animation:rf-value-glow 3.2s ease-in-out 8,rf-value-shine 3.8s ease-in-out 7}
.rf-celebration-value small{font-size:.42em;letter-spacing:0;-webkit-text-stroke:0}
.rf-celebration-copy p{margin:0;font-size:12px;font-weight:450;letter-spacing:.13em;color:#dbe4f0}
.rf-celebration-sound{position:absolute;bottom:max(28px,env(safe-area-inset-bottom));left:50%;transform:translateX(-50%);pointer-events:auto;display:flex;gap:8px;align-items:center;border:1px solid #ffffff18;border-radius:999px;background:#07101ad9;color:#cbd9e8;padding:8px 13px;font:500 10px Inter,ui-sans-serif,system-ui,sans-serif;letter-spacing:.06em;cursor:pointer;animation:rf-soft var(--rf-duration) both}
.rf-celebration-sound:hover{border-color:#ffffff40;color:#fff}.rf-celebration-sound:focus-visible{outline:2px solid var(--rf-color);outline-offset:4px}
.rf-celebration-sound[hidden]{display:none}
.rf-celebration.private .rf-celebration-value{font-family:inherit;font-synthesis:auto;font-size:clamp(36px,7vw,92px);font-weight:650;letter-spacing:-.04em;-webkit-text-stroke:0;animation:none;filter:none}
.rf-celebration.reduced .rf-celebration-copy,.rf-celebration.reduced .rf-celebration-shade{animation:rf-soft var(--rf-duration) both}
.rf-celebration.reduced .rf-celebration-value{animation:none}
@keyframes rf-value-glow{0%,100%{filter:drop-shadow(0 0 var(--rf-white-glow) #ffffffb3) drop-shadow(0 0 var(--rf-near-glow) var(--rf-glow)) drop-shadow(0 0 var(--rf-far-glow) var(--rf-glow))}50%{filter:drop-shadow(0 0 calc(var(--rf-white-glow)*1.4) #ffffffcc) drop-shadow(0 0 calc(var(--rf-near-glow)*1.3) var(--rf-glow)) drop-shadow(0 0 calc(var(--rf-far-glow)*1.25) var(--rf-glow))}}
@keyframes rf-value-shine{0%,100%{background-position:100% 50%}50%{background-position:0% 50%}}
@keyframes rf-arrive{0%,2%{opacity:0;transform:translateY(12px) scale(.94);filter:blur(12px)}12%,84%{opacity:1;transform:translateY(0) scale(1);filter:blur(0)}100%{opacity:0;transform:translateY(-6px) scale(1.015);filter:blur(5px)}}
@keyframes rf-veil{0%,100%{opacity:0}12%,84%{opacity:1}}
@keyframes rf-soft{0%,100%{opacity:0}12%,84%{opacity:1}}
.rf-celebration-film{z-index:0}
.rf-celebration[data-mode="rich"] .rf-celebration-value,.rf-celebration[data-mode="scene"] .rf-celebration-value{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);animation:none;filter:none}
.rf-celebration[data-mode="rich"] .rf-celebration-kicker{position:absolute;top:calc(50% - min(27vh,18vw))}
.rf-celebration[data-mode="rich"] .rf-celebration-copy p{position:absolute;top:calc(50% + min(23vh,15vw));font-size:13px;letter-spacing:.34em;text-transform:uppercase}
.rf-celebration[data-mode="rich"] .rf-celebration-copy{animation-name:rf-soft}
.rf-celebration[data-mode="scene"] .rf-celebration-shade,.rf-celebration[data-mode="scene"] .rf-celebration-kicker,.rf-celebration[data-mode="scene"] .rf-celebration-sound{display:none}
.rf-celebration[data-mode="scene"] .rf-celebration-copy{animation:none;opacity:var(--rf-caption,0);justify-content:flex-end;padding-bottom:max(9vh,env(safe-area-inset-bottom))}
.rf-celebration[data-mode="scene"] .rf-celebration-copy p{font-size:clamp(11px,1vw,16px);letter-spacing:.46em;text-transform:uppercase;color:#fff3d6;text-shadow:0 0 22px #000,0 0 6px #000}
.rf-celebration[data-mode="wait"]{visibility:hidden}
@media(max-width:600px){.rf-celebration-copy{gap:12px}.rf-celebration-kicker{font-size:9px;letter-spacing:.24em}.rf-celebration-copy p{font-size:10px;letter-spacing:.08em}}
@media(prefers-reduced-motion:reduce){.rf-celebration-copy,.rf-celebration-shade{animation-name:rf-soft}.rf-celebration-value{animation:none}}
`;
// One progressively warmer tone for every thousand. Use the amount, not the effect's
// energy: the smaller celebrations after 10k must stay gold as revenue keeps growing.
const GOLD_STEPS = ["#ffffff", "#fffdf5", "#fff9e9", "#fff4db", "#f3ddb3", "#f2dcb2", "#efd7a6", "#ecd29f", "#e8cd99", "#e4c795"];
type Moment = { milestone: RevenueMilestone; currency: string; caption: string; delay: number };
type Mode = "idle" | "wait" | "flat" | "rich" | "scene" | "private";

/** A finite, local-only overlay shared by the dashboard and the globe's shadow root. */
export function createRevenueStage(parent: HTMLElement, options: {
  privateNumbers: () => boolean;
  onStart?: (milestone: RevenueMilestone, color: string) => void;
  /** Nothing is playing or waiting any more (ended, cancelled or failed). */
  onSettle?: () => void;
  host?: CelebrationHost | null;
  /** Skip the 3D sequences on a machine that draws without a GPU. */
  lite?: () => boolean;
}) {
  const layer = document.createElement("div");
  layer.className = "rf-celebration";
  layer.style.setProperty("--rf-numerals", NUMERAL_STACK);
  layer.hidden = true;
  const style = document.createElement("style"); style.textContent = CSS;
  const shade = document.createElement("div"); shade.className = "rf-celebration-shade";
  const canvas = document.createElement("canvas"); canvas.setAttribute("aria-hidden", "true");
  const copy = document.createElement("div"); copy.className = "rf-celebration-copy";
  copy.setAttribute("role", "status"); copy.setAttribute("aria-live", "polite"); copy.setAttribute("aria-atomic", "true");
  const kicker = document.createElement("span"); kicker.className = "rf-celebration-kicker"; kicker.textContent = "REVFLOW · MARCO DO DIA";
  const value = document.createElement("strong"); value.className = "rf-celebration-value";
  const subtitle = document.createElement("p");
  const soundButton = document.createElement("button"); soundButton.className = "rf-celebration-sound"; soundButton.type = "button";
  const paintSound = (enabled: boolean) => {
    soundButton.hidden = options.privateNumbers();
    soundButton.textContent = enabled ? "Som ligado" : "Som desligado";
    soundButton.setAttribute("aria-label", enabled ? "Desligar som das celebrações" : "Ligar som das celebrações");
    soundButton.setAttribute("aria-pressed", String(enabled));
  };
  const audio = createRevenueAudio(paintSound, options.privateNumbers); paintSound(audio.enabled);
  soundButton.onclick = () => { if (!options.privateNumbers()) audio.toggle(); };
  copy.append(kicker, value, subtitle); layer.append(style, shade, canvas, copy, soundButton); parent.append(layer);
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let active: Moment | null = null, queue: Moment[] = [], frame = 0, timer = 0, disposed = false, textKey = "";
  let mode: Mode = "idle", run = 0, session: RevenueSession | null = null, cinema: Cinema | null = null, filmCanvas: HTMLCanvasElement | null = null, captionFrame = 0;
  let film: boolean | null = null, flatOnce = false, warmedOnce = false;
  // A sequence built ahead of the sale that will trigger it, shaders compiled: it starts on the spot.
  let ahead: { key: string; sequence: Promise<Sequence> } | null = null;
  const ctx = canvas.getContext("2d");
  const setMode = (value: Mode) => { mode = value; layer.setAttribute("data-mode", value); };
  /** Whether this browser can draw the 3D sequences at all. Asked once, on the first celebration. */
  function filmAvailable() {
    if (film !== null) return film;
    try {
      const probe = document.createElement("canvas"), gl = probe.getContext("webgl2") as WebGL2RenderingContext | null;
      film = !!gl;
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
    } catch { film = false; }
    return film;
  }

  function privacy() {
    if (!active) return;
    const hidden = options.privateNumbers();
    soundButton.hidden = hidden;
    if (hidden) audio.stop();
    if (hidden && (mode === "rich" || mode === "scene")) {
      // The amount and the music leave the screen now; the page behind is restored first.
      session?.stop(); session = null; cinema?.stop();
      cancelAnimationFrame(captionFrame); captionFrame = 0; layer.style.setProperty("--rf-caption", "");
      setMode("private");
      clearTimeout(timer); const token = run;
      timer = window.setTimeout(() => { if (token === run) next(); }, 4200);
    }
    const key = `${hidden}:${active.milestone.amount}:${active.currency}`;
    if (key === textKey) return;
    textKey = key;
    layer.classList.toggle("private", hidden);
    value.replaceChildren();
    if (hidden) { value.textContent = "Novo marco"; subtitle.textContent = "Mais um motivo para celebrar."; return; }
    const parts = new Intl.NumberFormat("pt-PT", { style: "currency", currency: active.currency, maximumFractionDigits: 0, minimumFractionDigits: 0 }).formatToParts(active.milestone.amount);
    const number = document.createElement("span"), symbol = document.createElement("small");
    number.textContent = parts.filter(part => part.type !== "currency").map(part => part.value).join("").trim();
    symbol.textContent = parts.find(part => part.type === "currency")?.value || active.currency;
    const units = Array.from(number.textContent).reduce((sum, char) => sum + (/\d/.test(char) ? 1 : .4), 1.4);
    // (the figures are narrow: the amount can stand taller in the same width)
    value.style.setProperty("--rf-number-width", `${Math.min(34, 190 / units).toFixed(2)}vw`);
    if (parts[0]?.type === "currency") value.append(symbol, number);
    else value.append(number, symbol);
    subtitle.textContent = active.caption;
  }
  function clear() {
    run++;
    cancelAnimationFrame(frame); cancelAnimationFrame(captionFrame); clearTimeout(timer); frame = timer = captionFrame = 0;
    session?.stop(); session = null;
    cinema?.stop();
    audio.stop();
    active = null; textKey = ""; layer.hidden = true; value.replaceChildren(); subtitle.textContent = "";
    layer.style.setProperty("--rf-caption", ""); setMode("idle");
    ctx?.clearRect(0, 0, canvas.width, canvas.height);
    canvas.width = canvas.height = 0; // Release the pixel buffer while the celebration is idle.
  }
  function settle() { options.onSettle?.(); }
  const keyOf = (milestone: RevenueMilestone, currency: string) => (milestone.scene ?? "podium") + ":" + milestone.amount + ":" + currency;
  const canFilm = () => !disposed && !options.privateNumbers() && !reduced.matches && !options.lite?.() && filmAvailable();
  /** Build a celebration's 3D sequence: scene, textures and every shader compiled. Nothing of the page is read yet. */
  async function build(milestone: RevenueMilestone, currency: string): Promise<Sequence> {
    if (!cinema) {
      const loaded = await import("./cinematic/index");
      if (disposed) throw new Error("Stage closed");
      if (!cinema) {
        filmCanvas = document.createElement("canvas"); filmCanvas.className = "rf-celebration-film"; filmCanvas.setAttribute("aria-hidden", "true");
        layer.insertBefore(filmCanvas, copy);
        cinema = loaded.createCinema(filmCanvas) as Cinema;
      }
    }
    const cinematic = !!milestone.scene, score = revenueCelebrationScore(milestone, cinematic);
    const seconds = revenueCelebrationDuration(milestone, false, cinematic) / 1000;
    const parts = new Intl.NumberFormat("pt-PT", { style: "currency", currency, maximumFractionDigits: 0, minimumFractionDigits: 0 }).formatToParts(milestone.amount);
    const family = await loadNumeralFont();   // the figures of every amount, registered before any outline is traced
    if (disposed) throw new Error("Stage closed");
    return cinema.prepare(cinematic ? milestone.scene! : "podium", { milestone, family, seconds, score, host: options.host ?? null,
      symbol: parts.find(part => part.type === "currency")?.value || currency, symbolFirst: parts[0]?.type === "currency" });
  }
  function forget() { const old = ahead; ahead = null; void old?.sequence.then(sequence => sequence.dispose()).catch(() => {}); }
  function sequenceFor(milestone: RevenueMilestone, currency: string) {
    if (ahead?.key === keyOf(milestone, currency)) { const ready = ahead.sequence; ahead = null; return ready; }
    return build(milestone, currency);
  }
  function cancel() { const busy = !!active || queue.length > 0; queue = []; clear(); if (busy) settle(); }
  function next() {
    clear();
    if (disposed || document.hidden || !queue.length) { queue = []; settle(); return; }
    active = queue.shift()!;
    const flat = flatOnce; flatOnce = false;
    if (!flat && !options.privateNumbers() && !reduced.matches && !options.lite?.() && filmAvailable()) { void startFilm(active, run); return; }
    const { milestone } = active;
    const energy = milestone.energy;
    const goldStep = Math.min(9, Math.max(0, Math.floor(milestone.amount / 1000) - 1));
    // Champagne gold with white reflections, not flat yellow. Continue warming after 10k
    // without resetting at minor milestones, and bound the glow at very large totals.
    const color = tones(milestone);
    const brilliance = 1 - Math.exp(-Math.max(0, milestone.amount / 1000 - 1) / 9);
    const duration = revenueCelebrationDuration(milestone, reduced.matches);
    layer.style.setProperty("--rf-color", color);
    layer.style.setProperty("--rf-highlight", goldStep === 0 ? "#ffffff" : "#fffdf5");
    layer.style.setProperty("--rf-glow", `${color}${Math.round(140 + brilliance * 80).toString(16)}`);
    layer.style.setProperty("--rf-white-glow", `${(5 + brilliance * 5).toFixed(2)}px`);
    layer.style.setProperty("--rf-near-glow", `${(22 + brilliance * 22).toFixed(2)}px`);
    layer.style.setProperty("--rf-far-glow", `${(64 + brilliance * 66).toFixed(2)}px`);
    layer.style.setProperty("--rf-duration", `${duration}ms`);
    layer.classList.toggle("reduced", reduced.matches);
    // Restart the finite CSS animation when consecutive milestones are queued.
    copy.style.animation = shade.style.animation = soundButton.style.animation = value.style.animation = "none";
    layer.hidden = false; void layer.offsetWidth;
    copy.style.animation = shade.style.animation = soundButton.style.animation = value.style.animation = "";
    setMode(options.privateNumbers() ? "private" : "flat");
    void loadNumeralFont();
    privacy();
    options.onStart?.(milestone, color);
    if (!options.privateNumbers()) audio.play(milestone);
    if (!reduced.matches && ctx) draw(duration, energy, color);
    timer = window.setTimeout(next, duration);
  }
  function tones(milestone: RevenueMilestone) {
    const goldStep = Math.min(9, Math.max(0, Math.floor(milestone.amount / 1000) - 1));
    const beyondTen = 1 - Math.exp(-Math.max(0, milestone.amount / 1000 - 10) / 30);
    return beyondTen === 0 ? GOLD_STEPS[goldStep] : "#" + [228, 199, 149].map((channel, i) => Math.round(channel + ([212, 177, 111][i] - channel) * beyondTen).toString(16).padStart(2, "0")).join("");
  }
  /**
   * The 3D celebrations. The picture is built first and the music opens the timeline, so
   * neither a slow download nor shader compilation can come between a bar and its image.
   * Any failure on the way falls back to the flat celebration; the screen is never left dark.
   */
  async function startFilm(moment: Moment, token: number) {
    const { milestone } = moment, alive = () => token === run && !disposed && active === moment;
    /** Play this same moment as the flat celebration instead. */
    const flat = (broken: boolean) => { if (!alive()) return; if (broken) film = false; flatOnce = true; queue.unshift(moment); next(); };
    setMode("wait");
    try {
      if (moment.delay) await new Promise(resolve => window.setTimeout(resolve, moment.delay));
      if (!alive()) return;
      if (options.privateNumbers()) { flat(false); return; }
      const cinematic = !!milestone.scene, score = revenueCelebrationScore(milestone, cinematic);
      const seconds = revenueCelebrationDuration(milestone, false, cinematic) / 1000;
      audio.prepare(milestone);
      layer.hidden = false; // sized for the renderer; still invisible while it prepares
      // Usually built ahead (see prepare); otherwise it is built now, and the timeline waits for it.
      const sequence = await Promise.race([
        sequenceFor(milestone, moment.currency),
        new Promise<never>((_, reject) => window.setTimeout(() => reject(new Error("Sequence took too long to prepare")), 30_000)),
      ]);
      if (!alive() || options.privateNumbers() || !cinema) { sequence.dispose(); flat(false); return; }
      const sound = await audio.begin(milestone, { cinematic });
      if (!alive()) { sound.stop(); sequence.dispose(); return; }
      session = sound;
      sequence.begin?.(sound); // the page as it is at this instant: the panels that break or burn (and the sound of it)
      const color = tones(milestone);
      layer.style.setProperty("--rf-color", color); layer.style.setProperty("--rf-highlight", "#fffdf5");
      layer.style.setProperty("--rf-duration", seconds * 1000 + "ms");
      layer.classList.toggle("reduced", false);
      copy.style.animation = shade.style.animation = soundButton.style.animation = "none";
      setMode(cinematic ? "scene" : "rich"); void layer.offsetWidth;
      copy.style.animation = shade.style.animation = soundButton.style.animation = "";
      privacy();
      options.onStart?.(milestone, color);
      if (cinematic) {
        // the line under the amount arrives after the reveal and leaves with the picture
        const caption = () => {
          if (!alive()) return;
          const t = sound.now(), show = Math.min(1, Math.max(0, (t - score.reveal - .9) / 1.1)) * Math.min(1, Math.max(0, (seconds - 1.6 - t) / .8));
          layer.style.setProperty("--rf-caption", show.toFixed(3));
          captionFrame = requestAnimationFrame(caption);
        };
        captionFrame = requestAnimationFrame(caption);
      }
      cinema.play(sequence, sound.now, seconds, () => { if (alive()) next(); }, () => flat(true));
      // The clock ends the sequence; this only guards against a clock that stopped.
      timer = window.setTimeout(() => { if (alive()) next(); }, seconds * 1000 + 2500);
    } catch (error) {
      console.warn("Celebration falls back to the flat version", error);
      flat(true);
    }
  }
  function draw(duration: number, energy: number, color: string) {
    if (!ctx) return;
    const w = layer.clientWidth, h = layer.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const x = w / 2, y = h / 2, radius = Math.min(w * .42, h * .37, 370);
    const count = Math.min(310, 54 + energy * 16), start = performance.now();
    const particles = Array.from({ length: count }, (_, i) => ({
      angle: Math.random() * Math.PI * 2,
      speed: .5 + Math.random() * 1.4,
      delay: energy >= 5 ? Math.floor(i / (count / 3)) * .55 : Math.random() * .25,
      size: .6 + Math.random() * (energy >= 5 ? 2.3 : 1.5),
      tilt: Math.random() * Math.PI, tint: i % 4 === 0 ? "#ffffff" : i % 7 === 0 && energy >= 6 ? "#b5c8ff" : color,
    }));
    const rings = 2 + Math.floor(energy / 2);
    // Fireworks surround the number from 2k onward. Each thousand earns another burst;
    // they are staggered across the phrase rather than flashing the whole screen at once.
    const burstCount = energy < 2 ? 0 : Math.min(16, Math.floor(energy) + (energy >= 5 ? 1 : 0));
    const anchors = [[.23, .28], [.77, .3], [.18, .7], [.82, .72], [.5, .16], [.5, .84]];
    const bursts = Array.from({ length: burstCount }, (_, i) => {
      const anchor = anchors[i % anchors.length];
      return { x: w * (anchor[0] + (Math.random() - .5) * .06), y: h * (anchor[1] + (Math.random() - .5) * .04),
        at: .7 + i / Math.max(1, burstCount - 1) * (duration / 1000 - 3.4),
        radius: Math.min(w * .22, h * .22, 145) * (.65 + energy * .045),
        sparks: Array.from({ length: Math.min(112, 32 + Math.floor(energy * 5)) }, (_, j) => ({
          angle: j * 2.39996 + Math.random() * .15, speed: .55 + Math.random() * .65,
          size: .7 + Math.random() * 1.5, white: j % 5 === 0,
        })),
      };
    });
    // A sparse star field lives for the whole phrase, leaving breathing room around the title.
    const stars = Array.from({ length: Math.min(160, 36 + Math.floor(energy * 7)) }, (_, i) => {
      const px = Math.random() * w;
      let py = Math.random() * h;
      if (Math.abs(px - x) < w * .26 && Math.abs(py - y) < h * .12) py += py < y ? -h * .18 : h * .18;
      return { x: px, y: py, size: .65 + Math.random() * (i % 7 === 0 ? 3.2 : 1.3), phase: Math.random() * Math.PI * 2,
        speed: .65 + Math.random() * .7, drift: 1 + Math.random() * 3, cross: i % 4 === 0 };
    });
    const ease = (v: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, v)), 3);
    const render = (time: number) => {
      if (disposed || !active || document.hidden) { cancel(); return; }
      const t = (time - start) / 1000, progress = (time - start) / duration;
      ctx.clearRect(0, 0, w, h);
      const fade = Math.min(1, t * 2) * Math.min(1, (1 - progress) * 5);
      ctx.globalCompositeOperation = "lighter";
      const glow = ctx.createRadialGradient(x, y, 0, x, y, radius * 1.8);
      glow.addColorStop(0, `${color}18`); glow.addColorStop(.4, `${color}0d`); glow.addColorStop(1, `${color}00`);
      ctx.globalAlpha = fade; ctx.fillStyle = glow; ctx.fillRect(0, 0, w, h);
      for (const star of stars) {
        const twinkle = .22 + .58 * ((Math.sin(t * star.speed + star.phase) + 1) / 2) ** 2;
        const px = star.x + Math.sin(t * .16 + star.phase) * 8, py = star.y - t * star.drift;
        const size = star.size * (.8 + twinkle * .3);
        ctx.globalAlpha = fade * twinkle; ctx.fillStyle = star.cross ? "#eef7ff" : color;
        ctx.beginPath();
        if (star.cross) {
          ctx.moveTo(px, py - size * 2.2); ctx.quadraticCurveTo(px + size * .25, py - size * .25, px + size * 1.5, py);
          ctx.quadraticCurveTo(px + size * .25, py + size * .25, px, py + size * 2.2);
          ctx.quadraticCurveTo(px - size * .25, py + size * .25, px - size * 1.5, py);
          ctx.quadraticCurveTo(px - size * .25, py - size * .25, px, py - size * 2.2);
        } else ctx.arc(px, py, size, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const burst of bursts) {
        const age = t - burst.at;
        if (age < 0 || age > 2.6) continue;
        const envelope = Math.min(1, age * 6) * Math.max(0, 1 - age / 2.6) ** 1.3;
        const expansion = ease(age / 1.9), gravity = age * age * 13;
        const halo = ctx.createRadialGradient(burst.x, burst.y, 0, burst.x, burst.y, burst.radius * 1.25);
        halo.addColorStop(0, `${color}48`); halo.addColorStop(.35, `${color}18`); halo.addColorStop(1, `${color}00`);
        ctx.globalAlpha = fade * envelope * .55; ctx.fillStyle = halo;
        ctx.fillRect(burst.x - burst.radius * 1.25, burst.y - burst.radius * 1.25, burst.radius * 2.5, burst.radius * 2.5);
        ctx.globalAlpha = fade * envelope * .28; ctx.strokeStyle = color; ctx.lineWidth = .8;
        ctx.beginPath(); ctx.arc(burst.x, burst.y, burst.radius * expansion, 0, Math.PI * 2); ctx.stroke();
        for (const spark of burst.sparks) {
          const distance = burst.radius * expansion * spark.speed;
          const px = burst.x + Math.cos(spark.angle) * distance, py = burst.y + Math.sin(spark.angle) * distance + gravity;
          const trail = 4 + (1 - Math.min(1, age / 2.6)) * (8 + energy);
          ctx.globalAlpha = fade * envelope * .8; ctx.strokeStyle = spark.white ? "#fff" : color;
          ctx.lineWidth = spark.size * .65; ctx.beginPath();
          ctx.moveTo(px - Math.cos(spark.angle) * trail, py - Math.sin(spark.angle) * trail - age * 3);
          ctx.lineTo(px, py); ctx.stroke();
          ctx.globalAlpha = fade * envelope; ctx.fillStyle = spark.white ? "#fff" : color;
          ctx.beginPath(); ctx.arc(px, py, spark.size, 0, Math.PI * 2); ctx.fill();
        }
      }
      for (let i = 0; i < rings; i++) {
        const age = t - i * .14; if (age < 0) continue;
        const r = radius * (.5 + i * .13) * ease(age / 1.7);
        ctx.save(); ctx.translate(x, y); ctx.rotate((i % 2 ? -1 : 1) * (t * .04 + i * .43));
        ctx.globalAlpha = fade * Math.max(0, .48 - age * .07); ctx.strokeStyle = i % 3 ? color : "#fff";
        ctx.lineWidth = i === 0 ? 1.5 : .7;
        ctx.beginPath(); ctx.ellipse(0, 0, r, r * (i % 3 === 0 ? .45 : .85), 0, .25 + i, Math.PI * 2 - .3 + i); ctx.stroke(); ctx.restore();
      }
      if (energy >= 5) {
        const rays = 24 + Math.floor(energy * 3);
        for (let i = 0; i < rays; i++) {
          const angle = i / rays * Math.PI * 2 + t * .035;
          const inner = radius * (.9 + Math.sin(i * 12.3) * .12), outer = inner + (30 + energy * 5) * ease(t);
          ctx.globalAlpha = fade * .16; ctx.strokeStyle = color; ctx.lineWidth = i % 3 ? .5 : 1;
          ctx.beginPath(); ctx.moveTo(x + Math.cos(angle) * inner, y + Math.sin(angle) * inner);
          ctx.lineTo(x + Math.cos(angle) * outer, y + Math.sin(angle) * outer); ctx.stroke();
        }
      }
      for (const p of particles) {
        const age = t - p.delay - .18; if (age < 0) continue;
        const distance = radius * (.15 + p.speed * ease(age / 3.8));
        const px = x + Math.cos(p.angle) * distance, py = y + Math.sin(p.angle) * distance * .83 + age * age * (energy >= 8 ? 9 : 3);
        ctx.save(); ctx.translate(px, py); ctx.rotate(p.tilt + age * .55);
        ctx.globalAlpha = fade * Math.max(0, 1 - age / 6) * (.55 + .45 * Math.sin(age * 2 + p.angle) ** 2);
        ctx.fillStyle = p.tint;
        if (energy >= 8 && p.size > 2) { ctx.fillRect(-p.size, -.6, p.size * 2, 1.2); ctx.fillRect(-.6, -p.size, 1.2, p.size * 2); }
        else { ctx.beginPath(); ctx.arc(0, 0, p.size, 0, Math.PI * 2); ctx.fill(); }
        ctx.restore();
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
      if (progress < 1) frame = requestAnimationFrame(render);
    };
    frame = requestAnimationFrame(render);
  }
  const onVisibility = () => { if (document.hidden) cancel(); };
  const onMotion = () => { if (active) cancel(); };
  document.addEventListener("visibilitychange", onVisibility);
  reduced.addEventListener("change", onMotion);
  return {
    privacy, cancel,
    /** A cinematic sequence is playing or about to: the figure it celebrates is being held. */
    get staging() { return !!active?.milestone.scene || queue.some(item => item.milestone.scene); },
    get busy() { return !!active || queue.length > 0; },
    /** Fetch the music of an approaching milestone. No effect when muted, private or hidden. */
    /** Get an approaching milestone ready: its music decoded and, for a cinematic one, its whole
     * scene built and compiled, so the sale that triggers it is followed by the sequence at once. */
    prepare(milestone: RevenueMilestone, currency?: string) {
      audio.prepare(milestone);
      if (!currency || !milestone.scene || document.hidden || !canFilm()) return;
      const key = keyOf(milestone, currency);
      if (ahead?.key === key || active?.milestone.amount === milestone.amount) return;
      forget();
      const sequence = build(milestone, currency);
      ahead = { key, sequence };
      sequence.catch(() => { if (ahead?.sequence === sequence) ahead = null; });
    },
    /** Compile the regular celebration's shaders once, while nothing is happening. */
    warm(currency: string) {
      if (warmedOnce || document.hidden || !canFilm()) return;
      warmedOnce = true;
      void build(revenueMilestone(1000), currency).then(sequence => sequence.dispose()).catch(() => {});
    },
    show(milestones: RevenueMilestone[], currency: string, caption = "em faturação hoje", sceneDelay = 0) {
      if (disposed || document.hidden) return;
      const moments = prevailingMilestones(milestones).map(milestone => ({ milestone, currency, caption, delay: milestone.scene ? sceneDelay : 0 }));
      if (!moments.length) return;
      if (moments[0].milestone.scene) {
        // 5 000, 10 000 and 20 000 prevail: regular celebrations on screen or waiting give way.
        queue = [...queue.filter(item => item.milestone.scene), moments[0]];
        if (active && !active.milestone.scene) { next(); return; }
      } else queue.push(...moments);
      // Reconciliations and accelerated replay can cross many thresholds at once.
      const regular = queue.filter(item => !item.milestone.scene);
      if (regular.length > 4) queue = [...queue.filter(item => item.milestone.scene), regular.reduce((best, item) => item.milestone.energy >= best.milestone.energy ? item : best)];
      if (!active) next();
    },
    destroy() { disposed = true; options.onSettle = undefined; cancel(); forget(); cinema?.dispose(); cinema = null; audio.destroy(); document.removeEventListener("visibilitychange", onVisibility); reduced.removeEventListener("change", onMotion); layer.remove(); },
  };
}
