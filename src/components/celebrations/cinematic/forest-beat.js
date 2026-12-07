// 20 000 — how the picture moves on its music. The hits of the clip are known one by one
// (forest-hits.js, measured from the recording), so nothing here follows a grid: the camera is
// struck by the kick that is actually played, at the strength it is played, and the frame cracks
// on the clap that is actually there.
//
// Everything is still a pure function of the clip's second: a blow is a shape in time (in at once,
// out over a few frames) placed on every hit and summed, so any instant can be drawn on its own.
import { clamp } from "./base";
import { LOWS, SNAPS, BEAT, BAR_ONE } from "./forest-hits";

/**
 * How hard the scene leans on each of its effects: 1 is as designed, 0 is off. The preview's sliders write here
 * while a scene plays; the app never does.
 *   punch  the frame pushed in on every low hit        shake  the camera jolted by it
 *   image  flash, colour split and blur on the hits    world  fire and light swelling with the music
 *   wave   the ring of bent air off the amount, and the ground it splits
 *   finale 1 = thrown back out through the globe, 0 = the picture just fades
 *   lead   seconds the hits are drawn ahead of the clock (a screen shows a frame later than a speaker plays a sound)
 */
export const TUNE = { punch: 0.5, shake: 0.4, image: 0.4, world: 0.7, wave: 1, finale: 1, lead: 0.02 };
export const TUNE_DEFAULTS = { ...TUNE };

/** Index of the last hit of `list` at or before `t` (−1: none yet). */
function lastBefore(list, t) { let lo = 0, hi = list.length - 1, last = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (list[m][0] <= t) { last = m; lo = m + 1; } else hi = m - 1; } return last; }
/** Every hit of `list` that still rings at `t` (struck within `reach` seconds): `fn(age, strength, index)`. */
function ringing(list, t, reach, fn) { for (let i = lastBefore(list, t); i >= 0 && t - list[i][0] <= reach; i--) fn(t - list[i][0], list[i][1], i); }

const out = { push: 0, wide: 0, drop: 0, roll: 0, jolt: [0, 0], swell: 0, pump: 0, crack: 0, whip: 0, split: 0, spark: 0 };
/**
 * What the music is doing to the picture at second `t` of the clip (the same object every call):
 *   push   the frame pushed in: at once on a low hit, let go over a tenth of a second
 *   wide   the same, slower: for the lens
 *   drop   the camera knocked down and springing back (+ = down)      roll   …and tipped, to one side then the other
 *   jolt   [x, y] a short hard rattle
 *   swell  fire and light swelling with the lows                      pump   the slow breath of the bar (its first beat)
 *   crack  the flash of a clap or a snare: three frames               whip   the frame knocked sideways by it (signed)
 *   split  the colours of the picture pulled apart by it              spark  what it throws into the air
 */
export function musicAt(t) {
  const at = t + TUNE.lead;
  let push = 0, wide = 0, drop = 0, roll = 0, jx = 0, jy = 0, swell = 0, pump = 0, crack = 0, whip = 0, split = 0, spark = 0;
  ringing(LOWS, at, 0.9, (age, s, i) => {
    // The camera answers the beats of the bar, its first above all; the notes played between them it lets go by
    // (answering every one of them made the picture restless). Fire and light still breathe with all of them.
    const side = i % 2 ? 1 : -1, ring = Math.exp(-age * 9), hard = Math.max(0, (s - 0.35) / 0.65);
    push += hard * Math.exp(-age / 0.1); wide += hard * Math.exp(-age / 0.17);
    drop += hard * Math.exp(-age * 10) * Math.cos(age * 30);             // down, back up past where it was, and still
    roll += side * hard * ring * Math.sin(age * 27 + 0.5);
    jx += side * hard * ring * Math.sin(age * 71 + i * 2.4); jy += hard * ring * Math.cos(age * 83 + i * 1.7);
    swell += s * Math.exp(-age / 0.2); if (s >= 0.95) pump += s * Math.exp(-age / 0.6);
  });
  ringing(SNAPS, at, 0.6, (age, s, i) => {
    const side = i % 2 ? 1 : -1;
    crack += s * Math.exp(-age / 0.045); split += s * Math.exp(-age / 0.1); spark += s * Math.exp(-age / 0.35);
    whip += side * s * Math.exp(-age * 13) * Math.cos(age * 44);
  });
  out.push = Math.min(push, 1.5); out.wide = Math.min(wide, 1.5); out.drop = clamp(drop, -1.5, 1.5); out.roll = clamp(roll, -1.5, 1.5); out.jolt[0] = clamp(jx, -1.5, 1.5); out.jolt[1] = clamp(jy, -1.5, 1.5);
  out.swell = Math.min(swell, 1.6); out.pump = Math.min(pump, 1.4); out.crack = Math.min(crack, 1.2); out.whip = clamp(whip, -1.2, 1.2); out.split = Math.min(split, 1.3); out.spark = Math.min(spark, 1.4);
  return out;
}

/** The second of the low hit nearest to `t` (within `within` seconds), or `t` itself: to put a blow of the picture on the blow of the music. */
export function hitNear(t, within = 0.09, list = LOWS) { let best = t, gap = within; for (const [at] of list) { const d = Math.abs(at - t); if (d < gap) { gap = d; best = at; } } return best; }
/** The second of beat `k` counted from the first bar of the beat (bar `b` starts on beat 4·b). */
export const beatAt = (k) => BAR_ONE + k * BEAT;
