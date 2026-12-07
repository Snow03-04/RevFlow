// What is actually played in a celebration's clip, hit by hit — so a picture can move on the music
// itself instead of on a grid laid over it.
//
//   node scripts/celebration-hits.mjs                 → rewrites src/components/celebrations/cinematic/forest-hits.js
//   node scripts/celebration-hits.mjs --print [from] [to]   → the list, bar by bar, without writing anything
//
// Two lists of [second, strength]: the low hits (kick and 808: what is felt) and the snaps (clap and
// snare: what cracks). Each is dated at the instant its attack starts. Needs ffmpeg (FFMPEG_PATH, or
// "ffmpeg" in preview/celebrations/local.json, or the PATH). Run it again whenever the clip changes.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(import.meta.url), "../..");
const CLIP = "public/audio/revenue-burn-this-shit-down-4-70-v1.mp3", OUT = "src/components/celebrations/cinematic/forest-hits.js";
const DROP = 12.85;                                 // the first bar of the beat, as it is heard
const args = process.argv.slice(2), printing = args.indexOf("--print");
const ffmpeg = (() => { const candidates = [process.env.FFMPEG_PATH];
  try { candidates.push(JSON.parse(readFileSync(join(root, "preview/celebrations/local.json"), "utf8")).ffmpeg); } catch { /* no local settings */ }
  for (const candidate of [...candidates, "ffmpeg"]) if (candidate && spawnSync(candidate, ["-version"]).status === 0) return candidate;
  throw new Error("ffmpeg not found"); })();
const rate = 44100, pcm = spawnSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-i", join(root, CLIP), "-f", "f32le", "-ac", "1", "-ar", String(rate), "-"], { maxBuffer: 1 << 30 }).stdout;
const n = pcm.length / 4, x = new Float32Array(pcm.buffer, pcm.byteOffset, n), seconds = n / rate;
if (n < rate) throw new Error("could not decode " + CLIP);

// ---- one band of the sound: filtered forwards and then backwards, so that nothing is delayed
function biquad(type, f, q = 0.7071) { const w = (2 * Math.PI * f) / rate, c = Math.cos(w), a = Math.sin(w) / (2 * q), b = type === "lp" ? [(1 - c) / 2, 1 - c, (1 - c) / 2] : [(1 + c) / 2, -(1 + c), (1 + c) / 2];
  return [b[0] / (1 + a), b[1] / (1 + a), b[2] / (1 + a), (-2 * c) / (1 + a), (1 - a) / (1 + a)]; }
function run(src, k) { const out = new Float32Array(src.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < src.length; i++) { const v = src[i], y = k[0] * v + k[1] * x1 + k[2] * x2 - k[3] * y1 - k[4] * y2; x2 = x1; x1 = v; y2 = y1; y1 = y; out[i] = y; } return out; }
const both = (src, k) => run(run(src, k).reverse(), k).reverse();
const band = (lo, hi) => { let y = x; if (lo) { y = both(y, biquad("hp", lo)); y = both(y, biquad("hp", lo)); } if (hi) { y = both(y, biquad("lp", hi)); y = both(y, biquad("lp", hi)); } return y; };
// its level every 2 ms, over a window long enough to hold one swing of its lowest note
const STEP = 0.002, frames = Math.floor(seconds / STEP);
function level(signal, window) { const out = new Float32Array(frames), half = Math.round((window * rate) / 2);
  for (let f = 0; f < frames; f++) { const c = Math.round(f * STEP * rate); let s = 0, count = 0; for (let i = Math.max(0, c - half); i < Math.min(n, c + half); i++) { s += signal[i] * signal[i]; count++; } out[f] = Math.sqrt(s / Math.max(1, count)); } return out; }
// ---- attacks: where a band's level climbs steeply. Each is dated where the climb has gone a fifth of its way.
function attacks(env, { ahead, floor, ratio, gap }) {
  const k = Math.round(ahead / STEP), top = env.reduce((a, b) => Math.max(a, b), 0), rise = new Float32Array(frames), out = [];
  for (let f = k; f < frames - k; f++) { let before = 0; for (let i = f - k; i < f; i++) before += env[i]; before /= k; let after = 0; for (let i = f; i < f + k; i++) after = Math.max(after, env[i]); rise[f] = after > floor * top ? after / (before + floor * top * 0.5) : 0; }
  const reach = Math.round(gap / STEP);
  for (let f = k; f < frames - k; f++) { if (rise[f] < ratio) continue; let best = true; for (let i = Math.max(0, f - reach); i <= Math.min(frames - 1, f + reach); i++) if (rise[i] > rise[f]) { best = false; break; } if (!best) continue;
    let hi = 0, at = f; for (let i = f; i < Math.min(frames, f + k * 2); i++) if (env[i] > hi) { hi = env[i]; at = i; }
    let lo = Infinity; for (let i = Math.max(0, f - k); i <= f; i++) lo = Math.min(lo, env[i]);
    let start = at; while (start > 0 && env[start] > lo + (hi - lo) * 0.2) start--;
    out.push({ t: start * STEP, jump: (hi - lo) / top, rise: rise[f] }); }
  return out; }
const sub = attacks(level(band(28, 110), 0.024), { ahead: 0.05, ratio: 1.45, gap: 0.12, floor: 0.05 });      // the body of a kick or an 808
const thump = attacks(level(band(90, 240), 0.012), { ahead: 0.03, ratio: 1.6, gap: 0.09, floor: 0.05 });     // its knock…
const body = attacks(level(band(300, 2200), 0.008), { ahead: 0.024, ratio: 1.7, gap: 0.08, floor: 0.04 });   // …and the click on top of it
const crack = attacks(level(band(1800, 6500), 0.006), { ahead: 0.024, ratio: 1.9, gap: 0.08, floor: 0.03 }); // claps and snares
const sizzle = attacks(level(band(7500, 15000), 0.004), { ahead: 0.016, ratio: 1.8, gap: 0.05, floor: 0.03 });

// ---- the low hits. A voice never reaches down there, so the lowest band decides whether there is one. But a low note
// swells: its own attack can only be placed within a few hundredths of a second. What the ear takes for the instant of the
// hit is the knock and the click above it, and those agree with each other to a hundredth: they date it.
const dated = (t) => { const seen = [thump, body, crack].map((list) => list.filter((p) => Math.abs(p.t - t) <= 0.06).sort((a, b) => Math.abs(a.t - t) - Math.abs(b.t - t))[0]).filter(Boolean).map((p) => p.t).sort((a, b) => a - b);
  return seen.length ? seen[seen.length >> 1] : t; };
const lows = sub.filter((e) => e.jump >= 0.28).map((e) => ({ t: dated(e.t), jump: e.jump }));
for (let i = lows.length - 1; i > 0; i--) if (lows[i].t - lows[i - 1].t < 0.07) { lows[i - 1].jump = Math.max(lows[i - 1].jump, lows[i].jump); lows.splice(i, 1); }
// the beat they keep: the period and phase that the strong ones agree on (the tempo of a recording is never a round number)
let beat = 0.5013, phase = DROP;
for (let pass = 0; pass < 4; pass++) { let sx = 0, sy = 0, sxx = 0, sxy = 0, count = 0;
  for (const e of lows) { if (e.jump < 0.45 || e.t < DROP - 0.1) continue; const k = Math.round((e.t - phase) / beat); if (Math.abs(e.t - phase - k * beat) > 0.09) continue; sx += k; sy += e.t; sxx += k * k; sxy += k * e.t; count++; }
  beat = (count * sxy - sx * sy) / (count * sxx - sx * sx); phase = (sy - beat * sx) / count; }
const place = (t) => { const b = (t - phase) / beat, k = Math.round(b); return { k, off: Math.abs(b - k), inBar: ((k % 4) + 4) % 4, bar: Math.floor(k / 4) }; };
// how much each one weighs in the bar: its first beat most, the third next, the others less; a note between beats least;
// the first bar of every four is a new phrase
for (const e of lows) { const p = place(e.t), on = p.off < 0.13, weight = !on ? 0.45 : p.inBar === 0 ? (p.bar % 4 === 0 && e.t > DROP - 0.1 ? 1.2 : 1) : p.inBar === 2 ? 0.85 : 0.7;
  e.s = (0.45 + 0.55 * Math.min(1, e.jump / 0.7)) * weight; e.p = p; }
// ---- the snaps: a clap or a snare cracks and sizzles at once; a consonant of the voice does one or the other, and softly
const snaps = [];
for (const e of crack) { const bright = sizzle.find((h) => Math.abs(h.t - e.t) < 0.02), jump = Math.max(e.jump, bright ? bright.jump * 0.9 : 0);
  if (e.t < DROP - 0.3 || jump < 0.36 || (e.rise < 2.4 && !bright)) continue; snaps.push({ t: e.t, s: Math.min(1, 0.35 + 0.65 * (jump / 0.85)) }); }
for (const h of sizzle) if (h.jump >= 0.45 && h.t > DROP - 0.3 && !snaps.some((s) => Math.abs(s.t - h.t) < 0.05)) snaps.push({ t: h.t, s: Math.min(0.8, 0.3 + 0.5 * h.jump) });
snaps.sort((a, b) => a.t - b.t);
for (let i = snaps.length - 1; i > 0; i--) if (snaps[i].t - snaps[i - 1].t < 0.06) { snaps[i - 1].s = Math.max(snaps[i - 1].s, snaps[i].s); snaps.splice(i, 1); }

if (printing >= 0) {
  const from = Number(args[printing + 1] ?? 0), to = Number(args[printing + 2] ?? seconds), bars = new Map();
  const put = (e, mark) => { const p = place(e.t); if (!bars.has(p.bar)) bars.set(p.bar, { low: [], snap: [] }); bars.get(p.bar)[mark].push(`${e.t.toFixed(3)}·${Math.round(e.s * 100)}`); };
  for (const e of lows) put(e, "low"); for (const e of snaps) put(e, "snap");
  console.log(`${CLIP.split("/").pop()} · ${seconds.toFixed(3)} s · beat ${beat.toFixed(5)} s, bar one at ${phase.toFixed(3)} s · ${lows.length} low hits, ${snaps.length} snaps`);
  for (const [bar, list] of [...bars].sort((a, b) => a[0] - b[0])) { const t = phase + bar * 4 * beat; if (t < from - 2 * beat * 4 || t > to) continue; console.log(`bar ${String(bar).padStart(3)} @ ${t.toFixed(2)}  low  ${list.low.join("  ")}\n${" ".repeat(18)}snap ${list.snap.join("  ")}`); }
} else {
  const rows = (list) => { const parts = list.map((e) => `[${e.t.toFixed(3)},${e.s.toFixed(2)}]`), lines = []; for (let i = 0; i < parts.length; i += 12) lines.push("  " + parts.slice(i, i + 12).join(", ")); return lines.join(",\n"); };
  writeFileSync(join(root, OUT), `// The hits of the 20 000's clip as they are played: [second of the clip, strength]. Measured from the recording by
// scripts/celebration-hits.mjs — do not edit by hand; run it again if the clip changes.
/** Seconds between two beats, and the second the first bar of the beat starts on. */
export const BEAT = ${beat.toFixed(5)}, BAR_ONE = ${phase.toFixed(3)};
/** Kick and 808: what is felt. 1 is the first beat of a bar played hard. */
export const LOWS = [
${rows(lows)},
];
/** Clap and snare: what cracks. */
export const SNAPS = [
${rows(snaps)},
];
`);
  console.log(`${OUT}: ${lows.length} low hits, ${snaps.length} snaps · beat ${beat.toFixed(5)} s from ${phase.toFixed(3)} s`);
}
