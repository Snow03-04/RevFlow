// 20 000 — the interface burns, the globe catches, and on the bar where the beat comes in you are
// inside it, running: a forest at night with everything alight, seen through the eyes of someone
// who is being chased. Every step and breath is in the picture; nothing is ever seen from outside
// until the chase is over.
//
// The whole flight is cut to the music (seconds of the clip, which starts with the scene):
//   12.90  the beat drops         → out of the fire and into the trees at a sprint
//   13–16.4 the 5 000              → dead ahead through the trunks, a light that is not fire: its neon, broken, flaring on every clap
//   17.0   first look back        → far behind, between the trunks, something black is running — into that light
//   20.95  a burning log          → jumped
//   23.9   second look            → it is nearer
//   28.94  the lone hit           → a tree comes down across the way, a stride ahead; over it
//   30.75  third look             → it takes the trunk in one leap
//   36.9–40.9 the bridge          → planks over a river of lava; a glance down between them;
//   38.5   fourth look            → it is on the bridge, close enough to read the plate on its chain: HOLD
//   41–43.6 the 10 000             → off the bridge, beside the way: its gold, fallen and half melted into a pool of itself
//   44.5   fifth look, short      → still there, against the glow of it
//   47.4   another log, jumped    → 48.22 the last look: it catches the log, goes down and is left behind
//   50.2–53.25                    → eyes front; the run slows to a walk and stops, bent over, out of breath
//   51.0–53.0                     → far ahead, where the amount will stand, the ground splits, and the split runs this way; it reaches
//                                   the feet on the downbeat, under the eyes of whoever is bent over them — a cleft with fire at the bottom
//   54.00  the amount             → where that cleft began it tears up out of the ground, white-hot, and the head goes up with it;
//                                   the ground splits all round it, and its blast arrives on the next beat
//   57.4   the camera leaves the eyes: a figure, small, before the amount
//   59.52–62.02 the break         → it catches fire from the feet up and leaves the ground
//   62.02  the beat returns       → everything it was goes up in a column of fire
//   64.07  a bar later            → the camera is thrown back out the way it came: the whole run, backwards, in a second
//   65.07                         → out through the fire it came in by, and out of the globe: the page is put back as it burnt, in reverse
//
// The picture moves on the music as it is played (forest-beat.js): the beats of the bar push the frame in a little and
// knock the camera, a clap cracks it, and fire and light everywhere breathe with the lows.
import * as THREE from "three";
import { clamp, lerp, seg, smooth, easeOut, easeIn, rng, NOISE, ADD, canvasTexture, drawBag, loadImage, disposeTree } from "./base";
import { bake, CHARRED, ASH, ROCK, PLANKS } from "./bake";
import { surfaceMaterial, inject, createAir, AIR } from "./materials";
import { createAmount, formatAmount, studioEnvironment } from "./numerals";
import { createSun, createCurve, handheld, beatGrid } from "./rig";
import { growTree, skinTree, treeCapsules, capsuleDistance } from "./trees";
import { createFlames, createSmoke, createEmbers, aimEmbers, flameNoise } from "./particles";
import { createFireworks, aimFireworks, planShells, createGlow } from "./kit";
import { createBurn, primeBurn, createAfterglow, clearAfterglow } from "./ui-fx";
import { createPageFire } from "./forest-page";
import { createCreature } from "./forest-creature";
import { createRunner, EYE } from "./forest-runner";
import { createBridge, BRIDGE_PARS, BRIDGE_VERTEX } from "./forest-bridge";
import { TUNE, musicAt, hitNear, beatAt } from "./forest-beat";
import { createRelics } from "./forest-relics";

// ---- the music (measured on the clip)
const BEAT = 0.5013, DROP = 12.9, BAR = 2.0052;       // (the run was laid out on these; what the picture does on each hit follows the recording: forest-hits.js)
const BREAK = [59.52, 62.02];
// ---- the chase (seconds of the clip)
const BURN = 5;                                    // seconds the interface takes to burn away
const STOP = 53.25, THIRD = 57.4;                  // the run ends; the camera leaves the eyes
const TREE_HIT = 28.94, VAULT = 30.03, LOG_A = 20.95, LOG_B = 47.4, TRIP = 48.75, BRIDGE_IN = 36.9, BRIDGE_OUT = 40.9;
/** Looks over the shoulder: [from, to, side (1 = over the left), how far round, seconds to turn, seconds to come back]. */
const LOOKS = [[17.0, 18.05, 1, 2.95, 0.25, 0.23], [23.9, 24.55, -1, 2.9, 0.2, 0.2], [30.75, 31.75, 1, 2.96, 0.24, 0.22], [38.5, 39.58, -1, 3.0, 0.24, 0.2], [44.5, 45.15, 1, 2.92, 0.2, 0.19], [48.22, 50.2, -1, 2.98, 0.24, 0.3]];
/** Trees stood in the way: [when it is passed, how far aside the runner goes (m, + = to the right)]. */
const SWERVES = [[14.35, 1.3], [15.75, -1.5], [18.5, 1.7], [19.75, -1.2], [22.45, 1.2], [25.3, -1.6], [26.6, 1.3], [32.75, -1.5], [34.0, 1.6], [35.3, -1.0], [42.1, 1.5], [43.3, -1.5], [45.95, 1.4]];
const LAVA = -3.4;                                 // below this the ground runs with it
const cell = (x, z) => { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); };
function value(x, z) { const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi, u = xf * xf * xf * (xf * (xf * 6 - 15) + 10), v = zf * zf * zf * (zf * (zf * 6 - 15) + 10);
  return lerp(lerp(cell(xi, zi), cell(xi + 1, zi), u), lerp(cell(xi, zi + 1), cell(xi + 1, zi + 1), u), v); }
const fbmJS = (x, z) => value(x, z) * 0.5 + value(x * 2.03 + 17, z * 2.03 + 9) * 0.25 + value(x * 4.1 + 3, z * 4.1 + 31) * 0.125 + value(x * 8.2 + 7, z * 8.2 + 5) * 0.0625;
/** 0 → 1 → 0: up over `tin` from `from`, down over `tout` to `to`. */
const gate = (t, from, to, tin, tout) => smooth(from, from + tin, t) * (1 - smooth(to - tout, to, t));
const hop = (t, from, to) => { const u = seg(t, from, to); return 4 * u * (1 - u); };

const SKY = /* glsl */ `
uniform float uTau, uFire, uBlast; varying vec3 vDir;
${NOISE}
void main() {
  vec3 d = normalize(vDir); float h = d.y;
  // night above; the glow of the fire climbs from every horizon and is strongest ahead, where the way leads
  float ahead = pow(max(dot(normalize(vec3(d.x, 0., d.z) + 1e-5), vec3(0., 0., -1.)), 0.), 2.);
  vec3 glow = mix(vec3(.42, .05, .008), vec3(1.5, .3, .04), ahead) * (.4 + .6 * uFire);
  vec3 c = mix(glow, vec3(.06, .007, .004), smoothstep(-.03, .26, h));
  c = mix(c, vec3(.004, .0025, .005), smoothstep(.16, .8, h));
  // smoke rolling across the whole sky, its underside lit
  vec2 uv = d.xz / (abs(h) + .2); vec2 warp = vec2(fbm(uv * .4 + 1.), fbm(uv * .4 + 6.)) - .5;
  float smoke = fbm7(uv * .8 + warp * 1.4 + vec2(uTau * .02, -uTau * .014)), thick = smoothstep(.36, .72, smoke);
  c = mix(c, vec3(.016, .005, .004) + glow * .3 * smoothstep(.55, .0, h) * (.4 + .6 * fbm(uv * 1.7 - uTau * .03)), thick * .92);
  // columns of smoke standing on the horizon
  float az = atan(d.x, -d.z), column = smoothstep(.5, .78, fbm(vec2(az * 5., h * 3. - uTau * .05))) * smoothstep(.34, .02, h) * smoothstep(-.02, .03, h);
  c = mix(c, glow * .16, column * .7);
  // tongues of flame along the skyline itself
  float wall = fbm(vec2(az * 9., h * 26. - uTau * .9)) * fbm(vec2(az * 23. + 4., h * 40. - uTau * 1.6));
  c += vec3(2.4, .5, .04) * smoothstep(.15, .5, wall * 2.4) * smoothstep(.13, .0, h) * smoothstep(-.03, .01, h) * (.4 + .6 * uFire);
  // a blood moon behind it all
  vec3 moon = normalize(vec3(-.62, .5, -1.)); float md = distance(d, moon);
  c += vec3(1.5, .12, .02) * (smoothstep(.062, .054, md) * (.55 + .45 * fbm(d.xy * 26.)) + exp(-md * 9.) * .2) * (1. - thick * .85);
  c += vec3(2.2, .5, .06) * uBlast * ahead * ahead * smoothstep(.5, .0, h);
  gl_FragColor = vec4(max(c, 0.), 1.);
}`;

export async function create({ milestone, symbol, symbolFirst, family, score, host, film }) {
  const reveal = score.reveal, total = score.lead + score.seconds, r = rng(2077);
  const timing = {}; let mark = performance.now(); const lap = (name) => { const now = performance.now(); timing[name] = Math.round(now - mark); mark = now; };
  // the scene is built in steps, with a pause between them: the live page keeps drawing while it is prepared
  const breathe = () => (globalThis.__noBreathe ? Promise.resolve() : new Promise((resolve) => setTimeout(() => { mark = performance.now(); resolve(); }, 0)));
  const glyph = await loadImage("/globe/shopify-glyph.png");
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(64, 16 / 9, 0.22, 2400);
  const GLOBE_FROM = 3.4, GLOBE_TO = 9.2, DIVE_FROM = 9.6, GLARE_FROM = 11.6;
  // ---- the blows of the music the picture is cut on, each where the recording has it
  const HIT_DROP = hitNear(12.85), HIT_WAVE = hitNear(reveal + 1), YANK = hitNear(64.06), EXIT = beatAt(104);
  let burn = null;   // the panels are measured when the timeline starts, not when the scene is built
  const primed = host ? primeBurn(host) : null;      // …but the browser is told now that they are going to be cut

  // ------------------------------------------------------------------ the run: how fast, and so how far, at every second
  const STEP = 1 / 240;
  const integrate = (rate, from, to) => { const n = Math.ceil((to - from) / STEP) + 2, sum = new Float32Array(n); for (let i = 1; i < n; i++) sum[i] = sum[i - 1] + rate(from + (i - 0.5) * STEP) * STEP;
    return (t) => { const f = clamp((t - from) / STEP, 0, n - 1.001), i = Math.floor(f); return sum[i] + (sum[i + 1] - sum[i]) * (f - i); }; };
  // metres a second: a sprint that gives when the head turns, breaks before the falling tree, shortens on the bridge and dies in the clearing
  const speed = createCurve([[DROP, 7.6], [13.8, 7.2], [16.8, 7.0], [17.3, 6.0], [18.0, 6.0], [18.5, 7.7], [20.4, 7.3], [20.9, 6.6], [21.3, 7.0], [23.7, 7.0], [24.1, 6.1], [24.6, 6.3], [25.0, 7.9], [27.5, 7.6],
    [28.15, 6.0], [28.9, 1.6], [29.25, 1.0], [29.6, 2.4], [29.95, 2.8], [30.4, 3.9], [30.8, 5.4], [31.6, 5.9], [32.0, 7.8], [35.8, 7.7], [36.5, 6.2], [BRIDGE_IN, 5.4], [38.4, 5.0], [38.65, 3.9], [39.5, 3.6], [39.8, 6.4], [BRIDGE_OUT, 6.6],
    [44.4, 7.0], [44.65, 6.2], [45.15, 6.4], [45.6, 7.6], [46.5, 7.3], [46.72, 4.6], [47.0, 6.6], [47.6, 6.8], [48.2, 6.6], [48.5, 5.6], [50.2, 5.2], [50.6, 5.4], [51.6, 3.6], [52.4, 1.6], [53.0, 0.5], [STOP, 0]]);
  const velocity = (t) => (t < DROP || t > STOP ? 0 : Math.max(0, speed(t)));
  const run = integrate(velocity, DROP, STOP + 0.1), ran = (t) => run(clamp(t, DROP, STOP));
  // the stride: steps since the drop (faster feet at speed, none standing still)
  const steps = integrate((t) => (1.5 + 0.215 * velocity(t)) * smooth(0.15, 1.3, velocity(t)), DROP, STOP + 0.1), stepAt = (t) => steps(clamp(t, DROP, STOP));
  const RUN = ran(STOP), S_TREE = ran(VAULT), S_LOG_A = ran(LOG_A), S_LOG_B = ran(LOG_B), S_B0 = ran(BRIDGE_IN), S_B1 = ran(BRIDGE_OUT), SPAN = S_B1 - S_B0, ZB = -(S_B0 + S_B1) / 2;
  const STAND = -RUN - 150;                         // where the amount stands

  // ------------------------------------------------------------------ the lie of the land (the same functions place the mesh, the trees and the runner)
  const wander = (z) => (5.2 * Math.sin(z * 0.041 + 0.4) + 2.3 * Math.sin(z * 0.097 + 1.3)) * smooth(-RUN + 6, -RUN + 70, z);
  const chordA = wander(-S_B0), chordB = wander(-S_B1);
  /** The middle of the way at depth `z` (the run goes towards −z). Straight across the bridge. */
  const pathX = (z) => { const w = smooth(-S_B0 + 6, -S_B0 + 0.5, z) * smooth(-S_B1 - 6, -S_B1 - 0.5, z); return w > 0 ? lerp(wander(z), lerp(chordA, chordB, clamp((-S_B0 - z) / SPAN)), w) : wander(z); };
  const pathY = (z) => 1.5 * Math.sin(z * 0.034 + 0.9) + 0.7 * Math.sin(z * 0.083 + 2.1) + 0.9;      // the way itself climbs and drops
  /** 1 inside the clearing where the amount stands, 0 in the trees. */
  function clearing(x, z) {
    if (z > -RUN + 50 || z < STAND - 60) return 0;
    const mouth = smooth(-RUN + 50, -RUN - 34, z), back = smooth(STAND - 60, STAND - 30, z);
    return (1 - smooth(120 * mouth - 6, 120 * mouth + 18, Math.abs(x))) * back * smooth(0.02, 0.2, mouth);
  }
  const XB = pathX(ZB);
  /** 1 in the river of lava the bridge crosses, 0 on its banks. */
  const river = (x, z) => { const zc = ZB + 3.6 * Math.sin((x - XB) * 0.05) + 2.2 * Math.sin((x - XB) * 0.013), half = SPAN / 2 - 3.6 + (fbmJS(x * 0.08 + 4, 7.7) - 0.5) * 1.6 * smooth(4, 16, Math.abs(x - XB));
    return 1 - smooth(half, half + 3.1, Math.abs(z - zc)); };
  function ground(x, z) {
    const way = Math.abs(x - pathX(z)), off = smooth(2.2, 13, way), open = clearing(x, z);
    const hills = (fbmJS(x * 0.011 + 3, z * 0.011) - 0.47) * 30 * smooth(9, 110, way);
    const mounds = (fbmJS(x * 0.06 + 40, z * 0.06 + 7) - 0.5) * 7 * off;
    const banks = 0.5 * smooth(1.3, 4.2, way) * (1 - smooth(6, 16, way));                       // the trail is worn a little into the ground
    const roots = (fbmJS(x * 0.45 + 9, z * 0.45 + 2) - 0.5) * 0.95 * smooth(1.7, 4, way) * (1 - smooth(8, 20, way));
    const gully = smooth(0.07, 0, Math.abs(fbmJS(x * 0.008 + 9.3, z * 0.008 + 3.1) - 0.5)) * 5.6 * smooth(14, 42, way);
    const micro = (fbmJS(x * 0.3, z * 0.3) - 0.5) * 0.26 + (fbmJS(x * 1.3 + 5, z * 1.3) - 0.5) * 0.07;
    const y = pathY(z) * lerp(1, 0.35, open) + (hills + mounds + banks + roots - gully) * (1 - open) + micro;
    return lerp(y, LAVA - 1.4, river(x, z));
  }

  // ------------------------------------------------------------------ the bridge (its ends rest on the two banks)
  const B0 = new THREE.Vector3(pathX(-S_B0), 0, -S_B0), B1 = new THREE.Vector3(pathX(-S_B1), 0, -S_B1);
  B0.y = Math.max(ground(B0.x, B0.z + 0.6), ground(B0.x, B0.z + 1.6)) + 0.1; B1.y = Math.max(ground(B1.x, B1.z - 0.6), ground(B1.x, B1.z - 1.6)) + 0.1;
  const bridgeU = (z) => (-S_B0 - z) / SPAN;                               // 0 at the near bank, 1 at the far one

  // ------------------------------------------------------------------ the body and the head of whoever is running
  const lateral = (t) => { let x = 0; for (const [at, amount] of SWERVES) { const d = (t - at) / 0.34; x += amount * Math.exp(-d * d); }
    for (const [from, to, side] of LOOKS) x += side * -0.3 * gate(t, from, to, 0.3, 0.3);                 // looking back, the feet wander
    return x * (1 - smooth(52, STOP, t)); };
  /** Height of the feet above the ground: jumps, the climb over the fallen tree, a stumble, the landings. */
  const lift = (t) => 0.52 * hop(t, LOG_A - 0.24, LOG_A + 0.14) - 0.13 * (t > LOG_A + 0.14 ? Math.exp(-(t - LOG_A - 0.14) * 9) : 0)
    + 0.98 * smooth(VAULT - 0.34, VAULT - 0.02, t) * (1 - smooth(VAULT + 0.03, VAULT + 0.33, t)) - 0.16 * (t > VAULT + 0.33 ? Math.exp(-(t - VAULT - 0.33) * 8) : 0)
    - 0.3 * smooth(46.55, 46.68, t) * (1 - smooth(46.7, 47.0, t))
    + 0.56 * hop(t, LOG_B - 0.22, LOG_B + 0.16) - 0.14 * (t > LOG_B + 0.16 ? Math.exp(-(t - LOG_B - 0.16) * 9) : 0)
    - 0.3 * smooth(14.85, 15.05, t) * (1 - smooth(15.2, 15.5, t))                                        // under a limb
    - 0.34 * smooth(52.25, 52.9, t) * (1 - smooth(53.3, 53.86, t));                                      // bent over, out of breath
  // the ground under the feet, smoothed along the way so that the eyes ride over its small bumps (on the bridge: the deck)
  const DT = 0.02, floorSamples = (() => { const n = Math.ceil((STOP - DROP) / DT) + 2, raw = new Float32Array(n), out = new Float32Array(n);
    for (let i = 0; i < n; i++) { const t = Math.min(STOP, DROP + i * DT), z = -ran(t), x = pathX(z) + lateral(t); raw[i] = Math.max(ground(x, z), ground(x + 0.5, z), ground(x - 0.5, z), LAVA + 0.3); }
    for (let i = 0; i < n; i++) { let s = 0, w = 0; for (let k = -9; k <= 9; k++) { const j = clamp(i + k, 0, n - 1), g = 1 - Math.abs(k) / 10; s += raw[j] * g; w += g; } out[i] = s / w; }
    return out; })();
  const floorAt = (t) => { const f = clamp((clamp(t, DROP, STOP) - DROP) / DT, 0, floorSamples.length - 1.001), i = Math.floor(f); return floorSamples[i] + (floorSamples[i + 1] - floorSamples[i]) * (f - i); };
  let bridge = null;
  const deckAt = (z) => { const u = clamp(bridgeU(z)), shift = bridge ? bridge.offsetAt(u) : [0, -0.42 * 4 * u * (1 - u)]; return [lerp(B0.x, B1.x, u) + shift[0], lerp(B0.y, B1.y, u) + shift[1] + 0.03]; };
  const onBridge = (z) => smooth(-S_B0 + 0.7, -S_B0 - 0.5, z) * smooth(-S_B1 - 0.7, -S_B1 + 0.5, z);
  /** Where the feet are at `t` → out (x, ground or deck, z). */
  function feetAt(t, out) {
    const tt = clamp(t, DROP, STOP), z = -ran(tt), on = onBridge(z), deck = deckAt(z);
    return out.set(lerp(pathX(z) + lateral(tt), deck[0] + lateral(tt) * 0.5, on), lerp(floorAt(tt), deck[1], on), z);
  }
  // the direction of travel (a turn to the left is positive), from where the feet are a moment either side
  const fa = new THREE.Vector3(), fb = new THREE.Vector3();
  const headingRaw = (t) => { feetAt(t - 0.16, fa); feetAt(t + 0.16, fb); const dx = fb.x - fa.x, dz = fb.z - fa.z; return Math.hypot(dx, dz) < 1e-3 ? 0 : Math.atan2(-dx, -dz); };
  const heading = (t) => (t > STOP - 0.2 ? lerp(headingRaw(STOP - 0.2), 0, smooth(STOP - 0.2, STOP + 0.6, t)) : headingRaw(Math.max(t, DROP + 0.17)));

  // ------------------------------------------------------------------ what is behind
  // how far behind it is: it gains through the forest, takes the fallen tree as we look, is a body's length off on the bridge
  const GAP_TREE = ran(31.45) - S_TREE, GAP_TRIP = ran(TRIP) - S_LOG_B + 0.35;
  const gapAt = createCurve([[DROP, 34], [17.0, 17.5], [18.05, 15.5], [20.5, 17], [23.9, 12], [24.55, 10.8], [28.9, 15], [30.75, GAP_TREE + 3.4], [31.45, GAP_TREE], [31.9, GAP_TREE + 0.5], [33.4, 11.5], [36.9, 12], [38.5, 5.3], [38.95, 4.25], [39.58, 3.7], [40.2, 5.6], [41.6, 8.6], [44.5, 7.4], [45.15, 6.8], [47.4, 8.6], [TRIP, GAP_TRIP]]);
  const S_TRIP = ran(TRIP) - GAP_TRIP;
  /** How far along the way it is at `t`: chasing, then sliding to a stop where it fell. */
  const chased = (t) => (t < TRIP ? ran(t) - gapAt(Math.max(t, DROP)) : S_TRIP + 3.3 * (1 - Math.exp(-(t - TRIP) * 3.4)));
  // (the second in which it is level with the trunk, to time its leap)
  const T_LEAP = (() => { for (let t = 30; t < 33; t += 0.01) if (chased(t) >= S_TREE - 0.4) return t; return 31.45; })();
  const T_LEAP_A = (() => { for (let t = LOG_A; t < 27; t += 0.01) if (chased(t) >= S_LOG_A - 0.3) return t; return 24; })();
  const sideAt = (t) => { let s = 0; for (const [from, to, side] of LOOKS) s += side * gate(t, from - 0.6, to + 0.3, 0.5, 0.4); return s; };
  /** Where it is at `t` → out (x, ground or deck, z); returns how far along the way. */
  function creatureAt(t, out) {
    const s = chased(t), z = -s, on = onBridge(z), deck = deckAt(z), x = pathX(z) - sideAt(t) * 0.62 * (1 - on * 0.6) * (t < TRIP ? 1 : Math.exp(-(t - TRIP) * 2));
    const y = Math.max(ground(x, z), ground(x, z - 0.8), LAVA + 0.3);
    out.set(lerp(x, deck[0] - sideAt(t) * 0.22, on), lerp(y, deck[1], on) + 1.75 * hop(t, T_LEAP - 0.34, T_LEAP + 0.3) + 0.8 * hop(t, T_LEAP_A - 0.25, T_LEAP_A + 0.22), z);
    return s;
  }

  // ------------------------------------------------------------------ the eyes
  const HERE = feetAt(STOP, new THREE.Vector3()), EYES = new THREE.Vector3(HERE.x, HERE.y + EYE, HERE.z);
  const NUM_W = 250, NUM_GROUND = ground(0, STAND);
  /** The eyes at `t` (before the camera leaves them) → out. */
  function eyesAt(t, out) { feetAt(t, out); out.y += EYE + lift(Math.min(t, 54)); return out; }
  // …and where the camera goes when it leaves them: back and up behind the figure, round it as it rises, then far off
  const awayRight = createCurve([[THIRD, 0, 0], [58.5, 0.5], [59.5, 1.15], [61.0, 1.4], [62.0, 1.5], [62.75, 1.9], [64.6, 1.6], [total, 0.8]]);
  const awayHigh = createCurve([[THIRD, EYE, 0], [58.5, 1.5], [59.5, 0.95], [61.0, 0.72], [62.0, 0.62], [62.75, 0.6], [64.6, 0.95], [total, 1.5]]);        // above the ground the figure stands on
  const awayBack = createCurve([[THIRD, 0, 0], [58.5, 1.25], [59.5, 2.9], [61.0, 3.3], [62.0, 3.5], [62.75, 6.8], [64.6, 12.5], [total, 16.5]]);
  const risen = createCurve([[59.9, 0, 0], [61.0, 0.34], [62.0, 0.82], [63.0, 2.6], [64.6, 6.4], [total, 10.5]]);       // how far the figure has left the ground
  function cameraAt(t, out) {
    if (t <= THIRD) return eyesAt(t, out);
    const x = EYES.x + awayRight(t), z = EYES.z + awayBack(t);
    return out.set(x, Math.max(HERE.y + awayHigh(t), ground(x, z) + 0.36), z);
  }

  // …or, when the beat has returned and a bar has gone by, it is thrown back out the way it came: the whole run, backwards
  const whenAt = (distance) => { let a = DROP, b = STOP; for (let i = 0; i < 24; i++) { const m = (a + b) / 2; if (ran(m) < distance) a = m; else b = m; } return (a + b) / 2; };
  const BACK_0 = awayBack(YANK), yankFrom = new THREE.Vector3(), yankOff = new THREE.Vector3();
  /** How far back along the run the camera has been pulled at `t` (m from where the run ended): a tug, then gone. */
  const pulled = (t) => { const u = seg(t, YANK, EXIT); return BACK_0 + (RUN - 5 - BACK_0) * (0.035 * easeOut(seg(u, 0, 0.16), 2) + 0.965 * Math.pow(u, 2.5)); };
  function yankAt(t, out) {
    const u = seg(t, YANK, EXIT);
    eyesAt(whenAt(RUN - BACK_0), yankFrom); cameraAt(YANK, yankOff).sub(yankFrom);
    eyesAt(whenAt(RUN - pulled(t)), out); out.y += 0.3 * smooth(0.1, 0.5, u);
    return out.addScaledVector(yankOff, 1 - smooth(0, 0.34, u));
  }

  // ------------------------------------------------------------------ shared state of the shaders
  const tau = { value: 0 }, ember = { value: 1 }, shock = { value: -1 }, blast = { value: 0 }, fireLight = { value: 1 }, ring = { value: -1 }, ring2 = { value: -1 };
  const crack = { value: 0 }, crackHeat = { value: 0 };      // how far from the amount the ground has split open, and how hot the splits run
  const first = { value: 0 }, firstHeat = { value: 0 };      // …and the same for the fissure that comes before the amount, straight at whoever is watching
  // the blast of the amount travels at the speed that brings it to whoever is watching on the next beat of the music
  const WAVE = Math.abs(STAND - EYES.z) / (HIT_WAVE - reveal);
  const air = createAir();
  const noise = flameNoise(film);
  const sets = { charred: bake(film, CHARRED, { relief: 2.6 }), ash: bake(film, ASH, { relief: 1.9 }), rock: bake(film, ROCK, { relief: 2.2 }), planks: bake(film, PLANKS, { relief: 1.7 }) };

  lap("clock+bakes"); await breathe();
  // ------------------------------------------------------------------ sky, and what everything mirrors
  const skyUniforms = { uTau: tau, uFire: { value: 1 }, uBlast: blast };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1900, 64, 32), new THREE.ShaderMaterial({ uniforms: skyUniforms, side: THREE.BackSide, depthWrite: false,
    vertexShader: `varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.); }`, fragmentShader: SKY }));
  dome.frustumCulled = false; dome.renderOrder = -10; scene.add(dome);
  { const skyScene = new THREE.Scene(); const copy = new THREE.Mesh(dome.geometry, dome.material); copy.frustumCulled = false; skyScene.add(copy);
    scene.environment = film.environment(skyScene, { size: 128, position: new THREE.Vector3(0, 6, -RUN / 2) }); scene.environmentIntensity = 0.9; }
  const envGold = studioEnvironment(film, { warm: 1 });

  // ------------------------------------------------------------------ light: everything ahead is burning, so the key comes from there, low
  const TOWARDS = new THREE.Vector3(-0.32, 0.3, -1).normalize();
  const sun = createSun({ color: new THREE.Color().setRGB(1, 0.34, 0.08), intensity: 1.7, extent: 130, mapSize: 2048, depth: 600, normalBias: 0.1, radius: 2.6 });
  scene.add(sun.rig);
  const hemi = new THREE.HemisphereLight(new THREE.Color().setRGB(0.3, 0.06, 0.03), new THREE.Color().setRGB(0.5, 0.11, 0.02), 0.26); scene.add(hemi);
  // the river of lava lights whatever crosses it, from low on either side
  const lavaLights = [-1, 1].map((side) => { const l = new THREE.PointLight(new THREE.Color().setRGB(1, 0.4, 0.08), 0, 26, 1.8); l.position.set(XB + side * 5.5, lerp(B0.y, B1.y, 0.5) - 0.9, ZB + side * 2.5); scene.add(l); return l; });
  // what lights the chest of the thing behind when it is near: the same river, kept on it
  const kicker = new THREE.PointLight(new THREE.Color().setRGB(1, 0.62, 0.22), 0, 9, 1.4); scene.add(kicker);
  // …and the fire the figure becomes
  const pyre = new THREE.PointLight(new THREE.Color().setRGB(1, 0.42, 0.1), 0, 60, 1.5); pyre.position.set(HERE.x, HERE.y + 1.2, HERE.z); scene.add(pyre);

  // ------------------------------------------------------------------ the pools of light the fires throw (filled in below, once the fires are placed)
  const LM = { x0: -190, z0: STAND - 150, w: 380, d: 80 - (STAND - 150), px: 256, pz: 0 }; LM.pz = Math.round((LM.d / LM.w) * LM.px);
  const lightCanvas = document.createElement("canvas"); lightCanvas.width = LM.px; lightCanvas.height = LM.pz;
  const lightCtx = lightCanvas.getContext("2d"); lightCtx.fillStyle = "#000"; lightCtx.fillRect(0, 0, LM.px, LM.pz); lightCtx.globalCompositeOperation = "lighter";
  const lightMap = new THREE.CanvasTexture(lightCanvas); lightMap.flipY = false; lightMap.minFilter = lightMap.magFilter = THREE.LinearFilter; lightMap.generateMipmaps = false;
  const lightUniforms = { tFireLight: { value: lightMap }, uLm: { value: new THREE.Vector4(LM.x0, LM.z0, 1 / LM.w, 1 / LM.d) }, uFireLight: fireLight, uTau: tau, uShock: shock, uBlastLight: blast, uRing: ring, uStand: { value: new THREE.Vector3(0, 0, STAND) },
    uRing2: ring2, uHere: { value: new THREE.Vector3(HERE.x, HERE.y, HERE.z) }, uLavaAt: { value: new THREE.Vector4(XB, ZB, SPAN / 2 + 5, 0) } };
  const LIGHT_PARS = /* glsl */ `uniform sampler2D tFireLight; uniform vec4 uLm, uLavaAt; uniform float uFireLight, uTau, uShock, uBlastLight, uRing, uRing2; uniform vec3 uStand, uHere;
    // what the fires around a point add to it: read from a map of where they burn, flickering, fading with height
    vec3 firelight(vec3 world) { float l = texture2D(tFireLight, (world.xz - uLm.xy) * uLm.zw).r, f = .76 + .24 * sin(uTau * 9. + vnoise(world.xz * .21) * 20.);
      vec3 c = vec3(1.5, .3, .035) * l * l * f * uFireLight * exp(-max(world.y, 0.) * .06) + vec3(3.2, .7, .1) * uBlastLight * exp(-distance(world.xz, uStand.xz) * .0055);
      // …and the river of lava, on everything near its banks
      c += vec3(.55, .11, .012) * uLavaAt.w * exp(-max(abs(world.z - uLavaAt.y) - uLavaAt.z * .55, 0.) * .22) * smoothstep(34., 8., abs(world.x - uLavaAt.x)) * (.8 + .2 * sin(uTau * 2.3 + world.x));
      return c; }`;
  const LIGHT = /* glsl */ `totalEmissiveRadiance += diffuseColor.rgb * firelight(vWorld);`;
  /** A baked surface lit by the fires near it. */
  const lit = (set, { glow = false, hooks = {}, ...rest } = {}) => surfaceMaterial(set, { air, ...rest, glow: glow ? { color: glow, uniform: ember, time: tau } : null,
    hooks: { ...hooks, uniforms: { ...lightUniforms, ...(hooks.uniforms || {}) }, fragmentPars: (glow ? "" : NOISE) + LIGHT_PARS + (hooks.fragmentPars || ""), emissive: LIGHT + (hooks.emissive || "") } });

  // ------------------------------------------------------------------ what the flight runs past: the 5 000 and the 10 000, left where they stood
  // The neon stands on the inside of the first long bend: the way swings round to face it squarely for the half second in
  // which four claps fall, then passes its torn end. The gold lies off the far end of the bridge, beside the way, turned
  // towards whoever comes off it.
  const T_NEON = 16.45, T_GOLD = 43.6;
  const relics = createRelics({ family, symbol, symbolFirst, air, light: { uniforms: lightUniforms, pars: LIGHT_PARS }, film, ground, sites: {
    neon: { x: pathX(-ran(T_NEON) - 1.6) - 6.2, z: -ran(T_NEON) - 1.6, turn: 0.55 },
    gold: { x: pathX(-ran(T_GOLD)) - 10.3, z: -ran(T_GOLD) + 2.3, turn: 0.42, way: pathX } } });
  scene.add(relics.group);

  // ------------------------------------------------------------------ the fissures the amount tears in the ground (their own dice: the forest grows as it did)
  // Each is a line of [x, z, how far from the amount, how wide], round the amount's foot; +z is towards whoever is watching.
  const FIS = 166, fissures = [], oncoming = [];        // (oncoming: the three that run straight at whoever is watching)
  const WATCH = [-1.4, Math.abs(STAND - HERE.z)];        // a stride to the left of whoever is watching, seen from the amount: where the first fissure passes
  // It breaks out, far ahead, on one downbeat and is at that spot on the next — the last before the amount. For that bar
  // it is the thing to look at: a line of fire coming the length of the clearing.
  const T_SPLIT = hitNear(53), SPLIT_FROM = hitNear(51), SPLIT_SPEED = WATCH[1] / (T_SPLIT - SPLIT_FROM);
  { const rr = rng(613);
    // (it jags as it goes; one that is making for something straightens as it nears it, passes it, and dies a few strides beyond)
    const grow = (x, z, dir, length, wide, fine, aim = null) => { const pts = [[x, z, Math.hypot(x, z), wide]]; let a = dir, gone = 0;
      while (gone < length) { const step = 2.2 + rr() * 1.6, left = aim ? Math.hypot(aim[0] - x, aim[1] - z) : 0, homing = !!aim && left > 2.5 && z < aim[1];
        a += (rr() - 0.5) * 0.62 * (homing ? Math.min(1, left / 45) : aim ? 0.15 : 1) + ((homing ? Math.atan2(aim[0] - x, aim[1] - z) : dir) - a) * (homing ? 0.5 : 0.3);
        x += Math.sin(a) * step; z += Math.cos(a) * step; gone += step;
        if (Math.hypot(x, z) > FIS - 5) break;
        pts.push([x, z, Math.hypot(x, z), aim ? Math.max(fine, wide * (gone < length - 6 ? Math.max(0.36, 1 - 0.74 * (gone / length)) : 0.36 * ((length - gone) / 6))) : Math.max(fine, wide * (1 - 0.86 * (gone / length)))]); }
      return pts; };
    for (const [dir, length] of [[0, 160], [0.21, 132], [-0.26, 136], [0.5, 118], [-0.58, 124], [0.86, 100], [-0.93, 108], [1.3, 92], [-1.4, 86], [1.95, 80], [-2.1, 84], [2.65, 70], [-2.8, 74]]) {
      const main = grow(Math.sin(dir) * 3, Math.cos(dir) * 3, dir, length - 3, 2.5, 0.34, dir === 0 ? WATCH : null); fissures.push(main); if (oncoming.length < 3) oncoming.push(main);
      // forks leave it part of the way out and run off to one side: thinner, and dying sooner
      for (let k = 0; k < 2; k++) { const at = main[Math.floor(main.length * (0.2 + 0.25 * k + rr() * 0.2))], side = rr() < 0.5 ? -1 : 1; if (at) fissures.push(grow(at[0], at[1], dir + side * (0.38 + rr() * 0.4), 18 + rr() * 34, at[3] * 0.62, 0.22)); } } }
  // red: the fissure; green: the light it throws on the ground either side of it; blue: the line of the first (fine enough to stand beside one)
  const fissureMap = canvasTexture(2048, 2048, (ctx, w) => { const k = w / (FIS * 2), px = (v) => (v + FIS) * k;
    const stroke = (to, colour, grown, more, lines = fissures) => { to.strokeStyle = colour; to.lineCap = to.lineJoin = "round"; for (const line of lines) for (let i = 1; i < line.length; i++) { to.lineWidth = Math.max(1, (line[i][3] * grown + more) * k); to.beginPath(); to.moveTo(px(line[i - 1][0]), px(line[i - 1][1])); to.lineTo(px(line[i][0]), px(line[i][1])); to.stroke(); } };
    ctx.fillStyle = "#000"; ctx.fillRect(0, 0, w, w); ctx.globalCompositeOperation = "lighten";
    for (let j = 9; j >= 0; j--) stroke(ctx, `rgb(0,${Math.round(150 * Math.exp(-j * 0.36))},0)`, 1.3 + j * 0.7, j * 1.5);
    // The fissure itself is soft-edged (the ground's shader cuts it where it is half way, roughens the cut, and reads how deep
    // it is from how far in). It is drawn apart and laid in through a single blur: a blur on each stroke costs seconds.
    const apart = document.createElement("canvas"); apart.width = apart.height = w; const sharp = apart.getContext("2d"); sharp.fillStyle = "#000"; sharp.fillRect(0, 0, w, w); sharp.globalCompositeOperation = "lighten";
    stroke(sharp, "rgb(255,0,0)", 1.25, 0.3); stroke(sharp, "rgb(0,0,255)", 0, 0.36, [fissures[0]]);      // (blue: the line the first one will take, a hair wide)
    ctx.filter = "blur(2.2px)"; ctx.drawImage(apart, 0, 0); ctx.filter = "none"; apart.width = apart.height = 0; });
  fissureMap.flipY = false;

  lap("sky"); await breathe();
  // ------------------------------------------------------------------ the ground, and the lava in its gullies
  { const X0 = -176, X1 = 176, Z0 = 80, Z1 = STAND - 140, far = 2.6, nx = Math.round((X1 - X0) / far), nz = Math.round((Z0 - Z1) / far);
    const shape = (geometry) => { const p = geometry.getAttribute("position"), uv = geometry.getAttribute("uv");
      for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setY(i, ground(x, z)); uv.setXY(i, x / 7, z / 7); } geometry.computeVertexNormals(); return geometry; };
    const terrainMaterial = lit(sets.ash, { glow: [2.4, 0.4, 0.03], hooks: { uniforms: { uCrack: crack, uCrackHeat: crackHeat, uFirst: first, uFirstHeat: firstHeat, tFissures: { value: fissureMap }, ...relics.pool.uniforms }, fragmentPars: `uniform float uCrack, uCrackHeat, uFirst, uFirstHeat; uniform sampler2D tFissures; const float CLEFT = 2.3;` + relics.pool.pars,
      surface: relics.pool.surface, normal: relics.pool.normal, final: relics.pool.final,
      // no two stretches of ground the same grey: broad stains of soot and pale ash, darker and wetter down by the lava; the way itself trodden pale
      color: /* glsl */ `{ float stain = vnoise(vWorld.xz * .035) * .6 + vnoise(vWorld.xz * .11 + 7.) * .4; diffuseColor.rgb *= mix(.45, 1.25, stain) * mix(.5, 1., smoothstep(${LAVA.toFixed(1)}, ${(LAVA + 2.4).toFixed(1)}, vWorld.y)); }` + relics.pool.color,
      emissive: /* glsl */ `{ // the banks glow where the lava is close under them
        totalEmissiveRadiance += vec3(1.8, .3, .02) * pow(smoothstep(${(LAVA + 0.9).toFixed(1)}, ${(LAVA + 0.05).toFixed(2)}, vWorld.y), 3.) * (.6 + .4 * sin(uTau * 1.7 + vWorld.x * .4));
        // the front of a blast: a line of fire that runs out over the ground and keeps its relief (from the amount, and later from the figure)
        float dS = distance(vWorld.xz, uStand.xz), front = smoothstep(7., 0., abs(dS - uRing)) * step(0., uRing) * smoothstep(400., 30., uRing);
        float dH = distance(vWorld.xz, uHere.xz), front2 = smoothstep(2.2, 0., abs(dH - uRing2)) * step(0., uRing2) * smoothstep(120., 6., uRing2);
        totalEmissiveRadiance += (diffuseColor.rgb * 2.6 + .1) * vec3(2.4, .42, .04) * (front + front2 * 1.4) * (.35 + .65 * vnoise(vWorld.xz * .4 + uTau * 3.));
        // the ground it tore out of splits: fissures run out from it, forking, white-hot where they have just opened and cooling to red behind
        // (the map of the fissures is read with slopes worked out here, outside the test: a read that works out its own would make
        // the card do all of what follows for every point of the ground, split or not)
        vec2 fzAt = (vWorld.xz - uStand.xz) / ${(FIS * 2).toFixed(1)}, fzX = dFdx(fzAt), fzY = dFdy(fzAt);
        if (max(uCrack, uFirst) > 0. && dS < max(uCrack, uFirst) + 36.) { vec2 rel = vWorld.xz - uStand.xz;
          // (one fissure opens before the rest: the one that runs straight at whoever is watching. Within a few strides of its
          // line the ground splits when that one comes; everywhere else, when the amount does)
          float lead = smoothstep(9., 6., abs(rel.x)) * smoothstep(-4., 2., rel.y), front = mix(uCrack, uFirst, lead), heat = mix(uCrackHeat, uFirstHeat, lead);
          // (its edge is not a line drawn on the ground: it is ground that has broken)
          vec2 ragged = rel + (vec2(vnoise(rel * 1.7), vnoise(rel * 1.7 + 7.3)) - .5) * .55 + (vec2(vnoise(rel * 6.1), vnoise(rel * 6.1 + 3.1)) - .5) * .17;
          vec3 fz = textureGrad(tFissures, ragged / ${(FIS * 2).toFixed(1)} + .5, fzX, fzY).rgb;
          float byEye = smoothstep(52., 14., distance(cameraPosition, vWorld));
          float open = smoothstep(.4, .52, fz.r), lip = smoothstep(.14, .42, fz.r) * (1. - open), lit = min(fz.g * 1.9, 1.);
          // (from far off the ground beside it is crazed with fine cracks; close to, they would only be lines)
          float craze = smoothstep(.022, .003, abs(vnoise(rel * .42 + 3.) - .5)) * smoothstep(.2, .7, lit) * (1. - open) * (1. - byEye);
          float fresh = exp(-max(front - dS, 0.) * .03), reach = smoothstep(front + 1., front - 5., dS) * smoothstep(2., 8., dS);
          vec3 inside = vec3(2.8, .46, .03) + vec3(4.4, 2.5, .85) * fresh;
          // Near the eye a fissure has depth: it is a cleft, widest at the lip, with what runs in it at the bottom. The eye's
          // line is followed down into it until it meets rock or the bottom — so the near wall hides part of the far one,
          // the far one is seen lit from below, and from above the white of it is a narrow thing a long way down.
          if (open > .01 && byEye > .01) { vec3 eyeward = normalize(cameraPosition - vWorld); vec2 slide = -eyeward.xz / max(eyeward.y, .16) * CLEFT; float sunk = 1.;
            float was = 0., over = 1.;      // (how far down the line was at the last step, and how far above the rock)
            for (int k = 1; k <= 22; k++) { float at = float(k) / 22.; float floorAt = smoothstep(.42, .9, textureLod(tFissures, (ragged + slide * at) / ${(FIS * 2).toFixed(1)} + .5, 0.).r);
              if (at >= floorAt) { float under = at - floorAt; sunk = mix(was, at, over / max(over + under, 1e-4)); sunk = min(sunk, floorAt + under); break; }
              was = at; over = floorAt - at; }
            // rock, black where the air reaches it and red where the bottom lights it, in beds
            float strata = .5 + .5 * vnoise(vec2(dot(rel, vec2(.7, .7)) * 1.6, sunk * 11.));
            vec3 walls = vec3(1.5, .23, .016) * pow(sunk, 2.6) * (.4 + .6 * strata) + vec3(1.1, .26, .03) * smoothstep(.03, .0, abs(fract(sunk * 4. + strata * .7) - .5)) * sunk * sunk * .6;
            vec3 bottom = vec3(3.3, 1.15, .17) * (.6 + .4 * sin(uTau * 6. + rel.y * 1.3 + vnoise(rel * .8) * 9.)) + vec3(1.6, 1.2, .5) * smoothstep(.6, .9, vnoise(rel * 1.3 + vec2(0., uTau * .9)));
            inside = mix(inside, mix(walls, bottom, smoothstep(.8, .96, sunk)), byEye); }
          float lives = reach * heat * (.74 + .26 * sin(uTau * 5. + dS * .3 + rel.x * .7));
          // what it throws on the ground beside it is light, and falls on the ground as it is: ash, stones, footprints
          totalEmissiveRadiance += (inside * open + (mix(vec3(1.7, .24, .016), diffuseColor.rgb * vec3(8., 1.4, .11) * lit, byEye) * lit * lit * (.5 + .5 * fresh) + vec3(2.2, .4, .03) * craze * .55) * (1. - open)) * lives;
          // what is left of the ground at its lip is burnt black, with a hot edge where it broke
          diffuseColor.rgb *= 1. - (open + lip * .92) * step(.001, reach); totalEmissiveRadiance += vec3(2.6, .7, .08) * smoothstep(.37, .41, fz.r) * (1. - open) * lives * mix(.8, .3, byEye);
          // …and ahead of where the first one has opened, a hair of light runs on along the line it is going to take (seen from
          // a way off: close to, the ground simply opens)
          float ahead = smoothstep(front + 36., front + 3., dS) * step(front + 1., dS) * step(dS, 164.) * smoothstep(9., 26., distance(cameraPosition, vWorld));
          totalEmissiveRadiance += vec3(3.4, 1., .12) * smoothstep(.1, .3, fz.b) * ahead * uFirstHeat * (.3 + .7 * step(.4, fract(uTau * 13. + dS * .11))); } }` + relics.pool.emissive } });
    // one sheet for the whole country, and a much finer one laid under the way itself: at a run the ground is a hand's breadth from the eyes
    const wide = new THREE.PlaneGeometry(X1 - X0, Z0 - Z1, nx, nz); wide.rotateX(-Math.PI / 2); wide.translate((X0 + X1) / 2, 0, (Z0 + Z1) / 2);
    const STRIP = 15, under = (x, z) => (z < 33 && z > -RUN - 35 ? 1 - smooth(STRIP - 2.6, STRIP - 1.2, Math.abs(x - pathX(z))) : 0);
    const terrain = new THREE.Mesh(shape(wide), terrainMaterial);
    { const p = wide.getAttribute("position"); for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), k = under(x, z); if (k > 0) p.setY(i, p.getY(i) - 0.6 * k); } wide.computeVertexNormals(); }
    terrain.receiveShadow = true; scene.add(terrain);
    const fine = 0.55, half = STRIP, rows = Math.round((RUN + 70) / fine), cols = Math.round((half * 2) / fine), strip = new THREE.BufferGeometry(), sp = new Float32Array((rows + 1) * (cols + 1) * 3), suv = new Float32Array((rows + 1) * (cols + 1) * 2), sidx = [];
    for (let j = 0; j <= rows; j++) { const z = 34 - j * fine, cx = pathX(z), end = j < 3 || j > rows - 3 ? 1 : 0; for (let i = 0; i <= cols; i++) { const x = cx - half + i * fine, k = j * (cols + 1) + i;
      sp[k * 3] = x; sp[k * 3 + 1] = ground(x, z) - 1.0 * Math.max(end, smooth(STRIP - 2.0, STRIP, Math.abs(x - cx))); sp[k * 3 + 2] = z; suv[k * 2] = x / 7; suv[k * 2 + 1] = z / 7; } }
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const a = j * (cols + 1) + i, b = a + 1, c = a + cols + 1, d = c + 1; sidx.push(a, b, c, b, d, c); }
    strip.setAttribute("position", new THREE.BufferAttribute(sp, 3)); strip.setAttribute("uv", new THREE.BufferAttribute(suv, 2)); strip.setIndex(sidx); strip.computeVertexNormals();
    const trail = new THREE.Mesh(strip, terrainMaterial); trail.receiveShadow = true; scene.add(trail);
    const lavaUniforms = { uTau: tau, tNoise: { value: noise }, ...air.uniforms };
    const lava = new THREE.Mesh(new THREE.PlaneGeometry(X1 - X0, Z0 - Z1), new THREE.ShaderMaterial({ uniforms: lavaUniforms,
      vertexShader: `varying vec3 vWorld; void main() { vec4 w = modelMatrix * vec4(position, 1.); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `uniform sampler2D tNoise; uniform float uTau; varying vec3 vWorld; ${AIR}
        void main() { vec2 p = vWorld.xz * .03, flow = vec2(uTau * .006, uTau * .011);
          vec3 a = texture2D(tNoise, p + flow).rgb, b = texture2D(tNoise, p * 2.7 - flow * 1.7 + a.rg * .12).rgb, c = texture2D(tNoise, p * 7.3 + flow * 2.6 + b.rg * .08).rgb;
          // a skin of dark rock drifting on the melt, split by cracks that run white-hot
          float crust = a.r * .5 + b.g * .32 + c.r * .18, cracks = smoothstep(.09, .0, abs(a.b * .6 + b.b * .28 + c.b * .12 - .5));
          vec3 col = mix(vec3(.04, .006, .002), vec3(1.5, .2, .012), smoothstep(.44, .7, crust)) + vec3(2.5, .72, .07) * cracks * smoothstep(.3, .62, crust);
          col *= .46 + .12 * sin(uTau * 1.3 + crust * 9.);
          gl_FragColor = vec4(air(col, vWorld, cameraPosition), 1.); }` }));
    lava.geometry.rotateX(-Math.PI / 2); lava.position.set((X0 + X1) / 2, LAVA, (Z0 + Z1) / 2); scene.add(lava); }

  lap("ground"); await breathe();
  // ------------------------------------------------------------------ the camera's way, sampled once: nothing may stand in it
  const samples = []; { const v = new THREE.Vector3(); for (let t = DROP; t <= total; t += 0.05) { cameraAt(t, v); samples.push([v.x, v.y, v.z, t]); } }

  // ------------------------------------------------------------------ the forest: every tree grown from a seed, no two alike
  const VARIANTS = [["hardwood", 3, 26, 0.85], ["hardwood", 11, 22, 0.7], ["hardwood", 17, 31, 1.05], ["hardwood", 23, 17, 0.5], ["conifer", 5, 32, 0.62], ["conifer", 13, 38, 0.76], ["conifer", 29, 24, 0.5], ["snag", 7, 22, 0.9], ["snag", 19, 26, 1.15], ["snag", 31, 16, 0.6],
    ["gnarled", 4, 15, 1.0], ["gnarled", 37, 19, 1.3], ["gnarled", 43, 12, 0.75], ["pole", 6, 34, 0.55], ["pole", 41, 27, 0.42], ["pole", 53, 40, 0.7], ["hardwood", 59, 9, 0.24], ["conifer", 61, 11, 0.2]]
    .map(([kind, seed, height, girth]) => { const tree = growTree(kind, seed, { height, girth }); return { kind, tree, lods: [skinTree(tree, { detail: 1 }), skinTree(tree, { detail: 0.5 }), skinTree(tree, { detail: 0.25 })], capsules: treeCapsules(tree) }; });
  const BEND_PARS = /* glsl */ `attribute vec2 aBend; uniform float uShock, uTau; uniform vec3 uStand;
    vec3 swayOf(vec3 foot, vec2 bend) {
      // the heat going up through the forest moves the tops; the blast throws every tree away from the amount and lets it whip back
      vec3 off = vec3(sin(uTau * 1.3 + bend.y * 6.28 + foot.x * .1) * .22, 0., cos(uTau * 1.1 + bend.y * 5. + foot.z * .13) * .18) * bend.x;
      if (uShock >= 0.) { vec2 from = foot.xz - uStand.xz; float d = length(from), front = uShock * ${WAVE.toFixed(2)};
        float push = exp(-pow((d - front) / 55., 2.)) * smoothstep(620., 80., front) + sin((d - front) * .045) * exp(-uShock * .85) * .22 * step(d, front);
        off.xz += normalize(from + 1e-4) * push * bend.x * 7.5; }
      return off; }`;
  const BEND = /* glsl */ `
    #ifdef USE_INSTANCING
      { mat3 tm = mat3(instanceMatrix); transformed += (transpose(tm) * swayOf(instanceMatrix[3].xyz, aBend)) / dot(tm[0], tm[0]); }
    #endif`;
  const bark = lit(sets.charred, { glow: [2.6, 0.36, 0.02], hooks: { uniforms: { uShock: shock, uTau: tau, uStand: lightUniforms.uStand }, vertexPars: BEND_PARS, vertex: BEND } });
  const SLAB = 60, slabs = new Map(), fires = [], standing = [], trunks = [];
  const plant = (variant, x, y, z, size, turn, shade, lod, way) => { const key = `${Math.floor((70 - z) / SLAB)}|${lod}|${VARIANTS.indexOf(variant)}`;
    if (!slabs.has(key)) slabs.set(key, { variant, lod, list: [] }); const gone = way > 1 && relics.cleared(x, z, 2); slabs.get(key).list.push([x, y, z, size, turn, shade, gone]); standing.push([x, y, z, size, variant, turn, way, gone]); };
  { const stride = 5.6, poles = VARIANTS.filter((v) => v.kind === "pole" || v.kind === "snag");
    // first, the trees that stand in the way: bare shafts the runner has to go round, a stride from the shoulder
    for (const [at, amount] of SWERVES) { const z = -ran(at), x = pathX(z) - Math.sign(amount) * 0.62, y = ground(x, z), variant = poles[Math.floor(r() * poles.length)], size = 0.9 + r() * 0.35; let best = 0, bestGap = -1;
      for (let k = 0; k < 8; k++) { const turn = (k / 8) * Math.PI * 2, c = Math.cos(-turn), s = Math.sin(-turn); let gap = 1e9;
        for (const sample of samples) { const dx = sample[0] - x, dz = sample[2] - z; if (dx * dx + dz * dz > 400) continue; gap = Math.min(gap, capsuleDistance(variant.capsules, (dx * c + dz * s) / size, (sample[1] - y) / size, (-dx * s + dz * c) / size) * size); }
        if (gap > bestGap) { bestGap = gap; best = turn; } }
      plant(variant, x, y, z, size, best, 0.7 + r() * 0.4, 0, 0.6); trunks.push([x, z, variant.tree.girth * size]); }
    for (let gz = 70; gz > STAND - 135; gz -= stride) for (let gx = -172; gx < 172; gx += stride) {
      const x = gx + (r() - 0.5) * stride * 0.9, z = gz + (r() - 0.5) * stride * 0.9, way = Math.abs(x - pathX(z));
      const variant = VARIANTS[Math.floor(r() * VARIANTS.length)], size = (0.75 + r() * 0.6) * (r() < 0.08 ? 1.4 : 1), turn = r() * Math.PI * 2, roll = r();
      if (way < 2.7 + variant.tree.girth * size * 1.6) continue;
      if (clearing(x, z) > 0.02 || river(x, z) > 0.05) continue;
      if (trunks.some((t) => Math.hypot(t[0] - x, t[1] - z) < 2.2)) continue;
      const y = ground(x, z); if (y < LAVA + 0.7) continue;
      // thick here, thin there: the fire has already taken some stands
      const patch = fbmJS(x * 0.021 + 5, z * 0.021 + 11), keep = lerp(0.95, 0.5, smooth(14, 150, way)) * smooth(0.2, 0.4, patch);
      if (roll > keep) continue;
      // nothing in the camera's way: test the limbs of this tree against every position the camera will take near it
      const reach = variant.tree.reach * size + 2; let clear = true;
      if (way < reach + 3 || Math.hypot(x - HERE.x, z - HERE.z) < reach + 30) { const c = Math.cos(-turn), s = Math.sin(-turn);
        for (const sample of samples) { const dx = sample[0] - x, dz = sample[2] - z; if (dx * dx + dz * dz > reach * reach) continue;
          if (capsuleDistance(variant.capsules, (dx * c + dz * s) / size, (sample[1] - y) / size, (-dx * s + dz * c) / size) * size < 1.2) { clear = false; break; } } }
      if (!clear) continue;
      plant(variant, x, y, z, size, turn, 0.55 + r() * 0.6, way < 17 ? 0 : way < 46 ? 1 : 2, way);
    }
    const matrix = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v3 = new THREE.Vector3(), s3 = new THREE.Vector3(), colour = new THREE.Color();
    for (const slab of slabs.values()) {
      const mesh = new THREE.InstancedMesh(slab.variant.lods[slab.lod], bark, slab.list.length);
      slab.list.forEach(([x, y, z, size, turn, shade, gone], i) => { matrix.compose(v3.set(x, y, z), q.setFromEuler(e.set(0, turn, 0)), gone ? s3.setScalar(0) : s3.set(size, size * (0.86 + ((i * 7) % 5) * 0.07), size)); mesh.setMatrixAt(i, matrix); mesh.setColorAt(i, colour.setScalar(shade)); });
      mesh.customDepthMaterial = bark.userData.depthMaterial; mesh.castShadow = slab.lod < 2; mesh.receiveShadow = slab.lod < 2;
      mesh.userData.z = slab.list.reduce((a, b) => a + b[2], 0) / slab.list.length; slab.mesh = mesh; scene.add(mesh);
    }
    // dead undergrowth along the way: what is at the height of the eyes when you run
    const bushes = [1, 2, 3].map((seed) => skinTree(growTree("bush", seed * 13, { height: 1.5 + seed * 0.35, girth: 0.05 + seed * 0.012 }), { detail: 0.5 })), lists = bushes.map(() => []);
    for (let z = 30; z > -RUN - 40; z -= 0.9) for (const side of [-1, 1]) { if (r() < 0.45) continue; const x = pathX(z) + side * (2.5 + Math.pow(r(), 1.6) * 13), y = ground(x, z); if (y < LAVA + 0.8 || river(x, z) > 0.02 || clearing(x, z) > 0.3) continue;
      if (samples.some((sample) => Math.abs(sample[2] - z) < 2 && Math.hypot(sample[0] - x, sample[2] - z) < 2)) continue; lists[Math.floor(r() * 3)].push([x, y - 0.1, z, 0.7 + r() * 0.9, r() * 6.28]); }
    bushes.forEach((geometry, k) => { const mesh = new THREE.InstancedMesh(geometry, bark, lists[k].length); lists[k].forEach(([x, y, z, size, turn], i) => { matrix.compose(v3.set(x, y, z), q.setFromEuler(e.set(0, turn, 0)), s3.setScalar(relics.cleared(x, z, 1) ? 0 : size)); mesh.setMatrixAt(i, matrix); mesh.setColorAt(i, colour.setScalar(0.6 + ((i * 3) % 7) * 0.08)); });
      mesh.customDepthMaterial = bark.userData.depthMaterial; mesh.castShadow = true; mesh.frustumCulled = false; scene.add(mesh); scene.userData["bush" + k] = geometry; }); }

  lap("forest"); await breathe();
  // ------------------------------------------------------------------ the tree that comes down across the way
  const Z_TREE = -S_TREE;
  const fallen = { pivot: new THREE.Group(), axis: new THREE.Vector3(0.1, 0, 1).normalize(), angle: 1.5, quaternion: new THREE.Quaternion(), fires: [] };
  { const hingeX = pathX(Z_TREE) + 9, hingeY = ground(hingeX, Z_TREE), q = new THREE.Quaternion().setFromAxisAngle(fallen.axis, fallen.angle), p = new THREE.Vector3();
    // grow one whose limbs, once it lies across the way, leave room to climb over the trunk
    let tree = null, best = -Infinity;
    for (let seed = 41; seed < 66; seed++) {
      const candidate = growTree("hardwood", seed, { height: 31, girth: 0.82 }), capsules = treeCapsules(candidate); let nearest = Infinity;
      for (const sample of samples) { if (sample[3] < TREE_HIT - 0.3 || Math.abs(sample[2] - Z_TREE) > 40) continue;
        let gap = Infinity; for (const c of capsules) { // each limb, laid down
          const a = p.set(c[0], c[1], c[2]).applyQuaternion(q), ax = a.x + hingeX, ay = a.y + hingeY, az = a.z + Z_TREE; const b = p.set(c[3], c[4], c[5]).applyQuaternion(q), bx = b.x + hingeX, by = b.y + hingeY, bz = b.z + Z_TREE;
          const abx = bx - ax, aby = by - ay, abz = bz - az, apx = sample[0] - ax, apy = sample[1] - ay, apz = sample[2] - az, h = clamp((apx * abx + apy * aby + apz * abz) / (abx * abx + aby * aby + abz * abz || 1e-9));
          gap = Math.min(gap, Math.hypot(apx - abx * h, apy - aby * h, apz - abz * h) - c[6]); }
        nearest = Math.min(nearest, gap); }
      if (nearest > best) { best = nearest; tree = candidate; } if (nearest > 0.95) break;
    }
    fallen.clearance = best;
    const mesh = new THREE.Mesh(skinTree(tree, { detail: 1 }), bark); mesh.castShadow = mesh.receiveShadow = true; fallen.pivot.add(mesh);
    fallen.pivot.position.set(hingeX, hingeY, Z_TREE); scene.add(fallen.pivot);
    // it is burning as it falls: fire along the trunk and out on the limbs (none where the runner climbs over)
    for (const limb of tree.limbs) { if (limb.level > 1) continue; for (let i = 2; i < limb.points.length; i += limb.level === 0 ? 2 : 3) { const at = limb.points[i]; if (limb.level === 0 && Math.abs(at.y - 9) < 4) continue; fallen.fires.push([at.x, at.y, at.z, limb.level === 0 ? 1.9 : 1.2, 13]); } }
    fallen.tree = tree; fallen.hinge = [hingeX, hingeY, Z_TREE]; }

  lap("falling tree"); await breathe();
  // ------------------------------------------------------------------ rocks and what has already fallen
  const matrix = new THREE.Matrix4(), quat = new THREE.Quaternion(), euler = new THREE.Euler(), v3 = new THREE.Vector3(), s3 = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  const nearWay = (x, z, margin) => { for (const sample of samples) if (Math.abs(sample[2] - z) < margin + 2 && Math.hypot(sample[0] - x, sample[2] - z) < margin) return true; return false; };
  const rockGeometry = new THREE.IcosahedronGeometry(1, 3); { const p = rockGeometry.getAttribute("position"); for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 0.72 + 0.5 * fbmJS(x * 1.4 + 3, y * 1.4 + z * 1.7) + 0.16 * fbmJS(x * 5 + 1, z * 5 + y * 4); p.setXYZ(i, x * k, y * k * 0.72, z * k); } rockGeometry.computeVertexNormals(); }
  const rockMaterial = lit(sets.rock);
  { const rockList = [], logList = [];
    for (let i = 0; i < 620; i++) { const z = 40 - r() * (40 + RUN + 110), side = r() < 0.5 ? -1 : 1, x = pathX(z) * (clearing(0, z) > 0.5 ? 0 : 1) + side * (1.9 + Math.pow(r(), 1.9) * 60), y = ground(x, z); if (y < LAVA + 0.3) continue;
      const big = 0.14 + Math.pow(r(), 2.4) * 1.3; if (nearWay(x, z, 1.5 + big * 1.6)) continue; rockList.push([x, y - 0.08, z, big, r() * 6.28, r() * 0.6]); }
    const rocks = new THREE.InstancedMesh(rockGeometry, rockMaterial, rockList.length);
    rockList.forEach(([x, y, z, s, a, tilt], i) => { matrix.compose(v3.set(x, y, z), quat.setFromEuler(euler.set(tilt, a, tilt * 0.7)), relics.cleared(x, z, s) ? s3.setScalar(0) : s3.set(s * 1.25, s, s)); rocks.setMatrixAt(i, matrix); });
    rocks.castShadow = rocks.receiveShadow = true; scene.add(rocks);
    const log = new THREE.CylinderGeometry(0.34, 0.42, 1, 12, 6); log.rotateZ(Math.PI / 2); { const uv = log.getAttribute("uv"); for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 1.4, uv.getY(i) * 1.7); }
    // the two that lie across the way itself: the one that is jumped early, and the one the thing behind does not see
    for (const [s, turn] of [[S_LOG_A, 0.22], [S_LOG_B, -0.3]]) { const z = -s, x = pathX(z), y = ground(x, z); logList.push([x, y + 0.26, z, 6.6, turn, 0.92]);
      for (const k of [-2.6, -1.3, 1.4, 2.7]) fires.push([x + Math.cos(turn) * k, y + 0.35, z - Math.sin(turn) * k, 0.8 + r() * 0.5, 0]); }
    for (let i = 0; i < 170; i++) { const z = 30 - r() * (30 + RUN + 60), side = r() < 0.5 ? -1 : 1, x = pathX(z) * (clearing(0, z) > 0.5 ? 0 : 1) + side * (3.4 + r() * 44), y = ground(x, z); if (y < LAVA + 0.5 || river(x, z) > 0.02) continue;
      const length = 3 + r() * 9, a = r() * 6.28; if (nearWay(x, z, length / 2 + 1.6)) continue; logList.push([x, y + 0.26, z, length, a, 0.6 + r() * 0.9]); if (r() < 0.5) fires.push([x, y + 0.3, z, 1 + r() * 1.2, 0]); }
    const logs = new THREE.InstancedMesh(log, lit(sets.charred, { glow: [2.6, 0.36, 0.02] }), logList.length);
    logList.forEach(([x, y, z, length, a, thick], i) => { matrix.compose(v3.set(x, y, z), quat.setFromEuler(euler.set(0, a, (r() - 0.5) * 0.12)), i > 1 && relics.cleared(x, z, length / 2) ? s3.setScalar(0) : s3.set(length, thick, thick)); logs.setMatrixAt(i, matrix); });
    logs.castShadow = logs.receiveShadow = true; scene.add(logs); }

  // ------------------------------------------------------------------ Shopify boards: on posts and trunks, and lying where they fell — scorched, the fire still eating some
  { const face = canvasTexture(512, 400, (ctx, w, h) => {
      for (let i = 0; i < 4; i++) { const g = ctx.createLinearGradient(0, i * 100, 0, i * 100 + 100); g.addColorStop(0, "#6e4a2a"); g.addColorStop(0.5, "#8a5f37"); g.addColorStop(1, "#553820"); ctx.fillStyle = g; ctx.fillRect(0, i * 100, w, 98);
        ctx.strokeStyle = "rgba(0,0,0,.35)"; ctx.lineWidth = 1; for (let k = 0; k < 26; k++) { ctx.beginPath(); const y = i * 100 + 6 + k * 3.6; ctx.moveTo(0, y); ctx.bezierCurveTo(w * 0.3, y + 3, w * 0.7, y - 3, w, y + 1); ctx.stroke(); } }
      ctx.save(); ctx.shadowColor = "rgba(0,0,0,.6)"; ctx.shadowBlur = 14; drawBag(ctx, glyph, w / 2, h / 2, h * 0.7); ctx.restore();
      // what the fire has done to it: soot creeping in from the edges and from below
      const soot = ctx.createRadialGradient(w / 2, h * 0.42, h * 0.42, w / 2, h / 2, h * 0.95); soot.addColorStop(0, "rgba(0,0,0,0)"); soot.addColorStop(1, "rgba(3,2,2,.85)"); ctx.fillStyle = soot; ctx.fillRect(0, 0, w, h);
      const low = ctx.createLinearGradient(0, h * 0.62, 0, h); low.addColorStop(0, "rgba(0,0,0,0)"); low.addColorStop(0.55, "rgba(4,2,1,.8)"); low.addColorStop(1, "rgba(2,1,1,.98)"); ctx.fillStyle = low; ctx.fillRect(0, 0, w, h);
      // scorch marks eaten into the wood
      const rr = rng(31); for (let k = 0; k < 9; k++) { const x = rr() * w, y = rr() * h, rad = 20 + rr() * 60, g = ctx.createRadialGradient(x, y, 0, x, y, rad); g.addColorStop(0, "rgba(2,1,1,.75)"); g.addColorStop(1, "rgba(2,1,1,0)"); ctx.fillStyle = g; ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2); }
    }, { color: true });
    const burning = canvasTexture(256, 200, (ctx, w, h) => { ctx.fillStyle = "#000"; ctx.fillRect(0, 0, w, h); ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.6; ctx.shadowColor = "#fff"; ctx.shadowBlur = 3;
      // the glowing edge where the wood is still being eaten, low on the board
      const rr = rng(77); for (let k = 0; k < 4; k++) { ctx.beginPath(); let x = -10, y = h * (0.72 + rr() * 0.2); ctx.moveTo(x, y); while (x < w + 10) { x += 8 + rr() * 16; y += (rr() - 0.5) * 12; ctx.lineTo(x, y); } ctx.stroke(); } });
    const boardMaterial = inject(new THREE.MeshStandardMaterial({ map: face, emissiveMap: burning, emissive: new THREE.Color().setRGB(2.4, 0.5, 0.04), roughness: 0.8, metalness: 0 }),
      { air, uniforms: lightUniforms, fragmentPars: NOISE + LIGHT_PARS, emissive: `totalEmissiveRadiance += diffuseColor.rgb * (firelight(vWorld) * 1.6 + vec3(.5, .2, .08) * uFireLight);` });
    const board = new THREE.BoxGeometry(2.3, 1.8, 0.09), post = new THREE.CylinderGeometry(0.075, 0.09, 3.1, 8); post.translate(0, 1.55, 0);
    const upright = [], down = []; let side = 1;
    const span = (z) => Math.abs(z - ZB) < SPAN / 2 + 5;
    // on posts beside the way
    for (let z = -12; z > -RUN + 30; z -= 21 + r() * 12) { side = -side; if (span(z)) continue; const x = pathX(z) + side * (3.3 + r() * 1.6), y = ground(x, z); if (y < LAVA + 0.8 || nearWay(x, z, 1.7)) continue; upright.push([x, y, z, -side * (0.5 + r() * 0.3), (r() - 0.5) * 0.3, true]); }
    // nailed to the trunks that stand in the way
    for (let i = 0; i < trunks.length; i += 2) { const [x, z, radius] = trunks[i], y = ground(x, z); upright.push([x, y - 1.1 + r() * 0.5, z + radius * 0.9 + 0.06, (r() - 0.5) * 0.3, (r() - 0.5) * 0.14, false]); }
    // …and lying on the ground where they came down, some still on fire
    for (let z = -6; z > -RUN + 14; z -= 13 + r() * 9) { if (span(z)) continue; const sideways = (r() < 0.5 ? -1 : 1) * (1.5 + r() * 2.4), x = pathX(z) + sideways, y = ground(x, z); if (y < LAVA + 0.8) continue; down.push([x, y, z, r() * 6.28, (r() - 0.5) * 0.5, r() < 0.4]); }
    const boards = new THREE.InstancedMesh(board, boardMaterial, upright.length + down.length), posts = new THREE.InstancedMesh(post, lit(sets.charred), upright.filter((b) => b[5]).length);
    let pi = 0;
    upright.forEach(([x, y, z, yaw, lean, onPost], i) => { quat.setFromEuler(euler.set(lean * 0.4, yaw, lean)); const off = onPost && relics.cleared(x, z, 1.4); if (onPost) { matrix.compose(v3.set(x, y - 0.3, z), quat, off ? s3.setScalar(0) : one); posts.setMatrixAt(pi++, matrix); }
      matrix.compose(v3.set(0, 3.0, 0.1).applyQuaternion(quat).add(new THREE.Vector3(x, y - 0.3, z)), quat, off ? s3.setScalar(0) : s3.set(onPost ? 1 : 0.62, onPost ? 1 : 0.62, 1)); boards.setMatrixAt(i, matrix); if (onPost && i % 3 === 0) fires.push([x, y, z + 0.6, 1.1, 0]); });
    down.forEach(([x, y, z, yaw, tilt, alight], i) => { quat.setFromEuler(euler.set(-Math.PI / 2 + 0.12 + tilt * 0.4, yaw, tilt * 0.3, "YXZ")); matrix.compose(v3.set(x, y + 0.1 + Math.abs(tilt) * 0.35, z), quat, relics.cleared(x, z, 1.2) ? s3.setScalar(0) : s3.set(0.86, 0.86, 1)); boards.setMatrixAt(upright.length + i, matrix);
      if (alight && !nearWay(x, z, 1.9)) fires.push([x, y + 0.1, z, 0.6 + r() * 0.5, 0]); });
    boards.castShadow = posts.castShadow = true; boards.receiveShadow = true; scene.add(boards, posts);
    scene.userData.boardMaterial = boardMaterial; }

  // ------------------------------------------------------------------ the bridge
  { const planks = lit(sets.planks, { hooks: { uniforms: {}, vertexPars: BRIDGE_PARS, vertex: BRIDGE_VERTEX,
      // old wood near a river of fire: dark, dry, its edges scorched
      color: /* glsl */ `diffuseColor.rgb *= vec3(.62, .5, .42) * (.7 + .5 * vnoise(vWorld.xz * 3.));` } });
    const rope = lit(sets.charred, { hooks: { uniforms: {}, vertexPars: BRIDGE_PARS, vertex: BRIDGE_VERTEX, color: /* glsl */ `diffuseColor.rgb = diffuseColor.rgb * 2. + vec3(.03, .02, .012);` } });
    bridge = createBridge({ length: SPAN, planks, rope, seed: 9 });
    for (const m of [planks, rope]) { Object.assign(m.userData.uniforms, bridge.uniforms); }
    bridge.group.position.copy(B0); bridge.group.rotation.set(0, Math.atan2(-(B1.x - B0.x), -(B1.z - B0.z)), 0);
    // (the two banks are not quite level: the deck is tilted to meet both)
    bridge.group.rotation.x = Math.atan2(B1.y - B0.y, SPAN);
    scene.add(bridge.group);
    // a brazier of a stump at each end, so the way on and the way off are lit
    for (const [end, k] of [[B0, 1.6], [B1, -1.6]]) for (const side of [-1, 1]) fires.push([end.x + side * 3.0, end.y - 0.1, end.z + k, 0.7, 0]); }

  lap("rocks+boards+bridge"); await breathe();
  // ------------------------------------------------------------------ fire
  // on the trees: at the foot, up the trunk, out in the crown
  let lit0 = fires.length, felled = false;          // (a tree that is not drawn still throws its dice; the fires it would have carried are put out)
  const putOut = () => { if (felled) for (let i = lit0; i < fires.length; i++) fires[i][3] = 0; };
  for (const [x, y, z, size, variant, turn, way, gone] of standing) {
    putOut(); lit0 = fires.length; felled = gone;
    if (way > 120) { if (r() < 0.05) fires.push([x, y + 2, z, 7 + r() * 9, 0]); continue; }
    const roll = r(); if (roll > (way < 40 ? 0.4 : 0.2)) continue;
    fires.push([x + (r() - 0.5) * 1.2, y + 0.2, z + (r() - 0.5) * 1.2, (1.1 + r() * 1.5) * Math.min(size, 1.2), 0]);
    if (roll < 0.2 && way > 30) { const c = Math.cos(turn), s = Math.sin(turn), tips = variant.tree.tips, limbs = variant.tree.limbs;
      for (let k = 0; k < 2; k++) { const limb = limbs[Math.floor(r() * Math.min(limbs.length, 14))], at = limb.points[Math.floor(r() * limb.points.length)];
        fires.push([x + (at.x * c + at.z * s) * size, y + at.y * size, z + (-at.x * s + at.z * c) * size, (limb.level === 0 ? 2.6 : 2.0) * size, 0]); }
      if (roll < 0.07 && tips.length) for (let k = 0; k < 2; k++) { const at = tips[Math.floor(r() * tips.length)]; fires.push([x + (at.x * c + at.z * s) * size, y + at.y * size - 1.5, z + (-at.x * s + at.z * c) * size, 3.2 * size, 0]); } }
  }
  putOut();
  // on the ground beside the way, and along the banks of the lava
  for (let i = 0; i < 360; i++) { const z = 30 - r() * (30 + RUN), x = pathX(z) + (r() < 0.5 ? -1 : 1) * (3.2 + r() * 34), y = ground(x, z); if (y < LAVA + 0.5 || river(x, z) > 0.02) continue; fires.push([x, y, z, 0.6 + r() * 1.5, 0]); }
  for (let i = 0; i < 460; i++) { const x = (r() - 0.5) * 330, z = 60 - r() * (60 - STAND + 100), y = ground(x, z); if (y > LAVA + 1 || y < LAVA - 0.2) continue; if (Math.abs(x - pathX(z)) < 2.4) continue; fires.push([x, y + 0.1, z, 1.2 + r() * 2.2, 0]); }
  // keep fire out of the lens: none within reach of the camera's way
  for (let i = fires.length - 1; i >= 0; i--) { const f = fires[i]; if (f[4] !== 0) continue; const keepOut = 1.5 + f[3] * 1.25; for (const sample of samples) if (Math.abs(sample[2] - f[2]) < keepOut && Math.hypot(sample[0] - f[0], sample[1] - f[1], sample[2] - f[2]) < keepOut) { fires.splice(i, 1); break; } }
  // …and none on what the flight runs past, except the few that are its own (an even number: every second fire after these smokes, as it did)
  for (const f of fires) if (f[4] === 0 && relics.cleared(f[0], f[2], 1.3)) f[3] = 0;
  fires.push(...relics.fires);
  const forestFires = fires.length;
  // the light they throw on the ground and the trunks around them
  for (const f of fires) { if (!f[3]) continue; const u = ((f[0] - LM.x0) / LM.w) * LM.px, v = ((f[2] - LM.z0) / LM.d) * LM.pz, radius = (3 + f[3] * 4.2) * (LM.px / LM.w);
    const g = lightCtx.createRadialGradient(u, v, 0, u, v, radius), a = Math.min(0.9, 0.3 + f[3] * 0.12); g.addColorStop(0, `rgba(255,255,255,${a})`); g.addColorStop(0.4, `rgba(255,255,255,${a * 0.34})`); g.addColorStop(1, "rgba(255,255,255,0)");
    lightCtx.fillStyle = g; lightCtx.fillRect(u - radius, v - radius, radius * 2, radius * 2); }
  lightMap.needsUpdate = true;
  // in the clearing: the wall that goes up behind the amount (group 1) and ten geysers that go off one per beat (groups 2–11)
  for (let i = 0; i < 58; i++) fires.push([(i - 28.5) * 6.4 + (r() - 0.5) * 4, ground(0, STAND - 34), STAND - 26 - r() * 30, 12 + r() * 10, 1]);
  for (let k = 0; k < 10; k++) { const a = ((k % 2 ? 1 : -1) * (0.2 + Math.floor(k / 2) * 0.24)), x = Math.sin(a) * 118, z = STAND + 40 + Math.cos(a) * 36, y = ground(x, z);
    for (let j = 0; j < 4; j++) fires.push([x + (r() - 0.5) * 5, y, z + (r() - 0.5) * 5, 3.6 + r() * 2.4, 2 + k]); }
  // round the figure: a ring that lights at its feet when it catches (group 13)
  for (let k = 0; k < 26; k++) { const a = (k / 26) * Math.PI * 2 + r() * 0.2, d = 2.5 + r() * 0.9; if (Math.sin(a) > 0.3) continue; fires.push([HERE.x + Math.cos(a) * d, ground(HERE.x + Math.cos(a) * d, HERE.z + Math.sin(a) * d), HERE.z + Math.sin(a) * d, 0.28 + r() * 0.24, 13]); }
  const flames = createFlames(fires, { per: 8, seed: 5, noise, air }); scene.add(flames);
  const smoke = createSmoke(fires.filter((f, i) => (i < forestFires ? f[3] > 1.6 && i % 3 === 0 : f[4] !== 13 && i % 2 === 0)), { per: 3, seed: 9, noise, air, color: [0.03, 0.014, 0.011], lit: [1.1, 0.22, 0.03] }); scene.add(smoke);
  const treeFlames = createFlames(fallen.fires, { per: 10, seed: 15, noise, air }); fallen.pivot.add(treeFlames);
  // fire stands in the fissures that face whoever is watching: lit band by band (9.5 m each) as the blast goes over them
  const BAND = 9.5, fissureFires = [], firstFires = [], fromWatch = (x, z) => Math.hypot(x - WATCH[0], z - WATCH[1]), leads = (x, z) => Math.abs(x) < 7.5 && z > -3;
  for (const line of fissures) { if (Math.abs(Math.atan2(line[0][0], line[0][1])) > 1.75) continue; let since = 0;
    for (let i = 1; i < line.length; i++) { since += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]); if (since < 3.1 || line[i][2] < 13) continue; since = 0;
      const [x, z, d, wide] = line[i], off = fromWatch(x, z); if (off < 7) continue;        // (none in the face of whoever is watching)
      (leads(x, z) ? firstFires : fissureFires).push([x, ground(x, STAND + z) - 0.12, STAND + z, (0.32 + wide * 0.44) * (off < 20 ? 0.62 : 1), Math.min(15, Math.floor(d / BAND))]); } }
  const fissureFlames = createFlames(fissureFires, { per: 6, seed: 47, noise, air, tall: 2.3 }), firstFlames = createFlames(firstFires, { per: 6, seed: 49, noise, air, tall: 2.3 }); scene.add(fissureFlames, firstFlames);
  // …and where a split is running it throws up what it breaks: a fuse of sparks down each of the three that come straight on
  // (the first of them before the amount, the other two with it), the last and largest where the first one reaches the feet
  const fuse = (() => { const shells = [], rr = rng(151);
    oncoming.forEach((line, n) => { const when = (d) => (n === 0 ? SPLIT_FROM + (d + 3) / SPLIT_SPEED : reveal + (d + 3) / (WAVE * 0.97)); let since = 9;
      for (let i = 1; i < line.length; i++) { since += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]); const [x, z, d] = line[i]; if (since < 7.5 || d < 16 || fromWatch(x, z) < 4) continue; since = rr() * 2;
        shells.push({ t: when(d), x, y: ground(x, STAND + z) + 0.15, z: STAND + z, color: [1, 0.44 + rr() * 0.14, 0.09], power: 4.2 + rr() * 3, sparks: 26, rise: 0 }); } });
    for (let k = 0; k < 3; k++) shells.push({ t: SPLIT_FROM + (WATCH[1] + k * 2.2) / SPLIT_SPEED, x: HERE.x + WATCH[0] - 0.1 * k, y: HERE.y + 0.12, z: HERE.z - 3.2 + k * 2.3, color: [1, 0.5, 0.11], power: 6 + k, sparks: 64, rise: 0 });
    return createFireworks(shells, { gravity: 9.4, size: 0.02, seed: 77, embers: true }); })();
  scene.add(fuse);
  const embers = createEmbers({ count: 6500, box: [70, 34, 70], seed: 3, air, size: 0.04 }); scene.add(embers);

  lap("fire"); await breathe();
  // ------------------------------------------------------------------ the amount: red-hot, burning, the height of a tower
  const coin = createAmount(formatAmount(milestone.amount), symbol, symbolFirst, family, { finish: "molten", depth: 0.38, air });
  const block = coin.block, SIZE = NUM_W / coin.width, NUM_Y = NUM_GROUND + 7 + SIZE * 0.5;       // its middle, once it stands (its foot clear of the ground, in its own fire)
  block.position.set(0, NUM_Y, STAND); block.scale.setScalar(SIZE); block.visible = false; scene.add(block);
  // flames stand on every edge of it that faces up
  const glyphFires = []; { let along = 0; for (const [x, y, , ny, length] of coin.edges) { along += length; if (ny > 0.25 && along > 0.15) { along = 0; glyphFires.push([x, y, -0.05, (0.13 + r() * 0.08) * SIZE, 12]); } } }
  const numeralFlames = createFlames(glyphFires, { per: 8, seed: 21, noise, air, tall: 3.4 }); block.add(numeralFlames);
  /** How much of it is out of the ground `a` seconds after its bar: a third at once, the rest heaved up after it. */
  const emerged = (a) => (a <= 0 ? 0 : 0.34 + 0.66 * (1 - Math.exp(-2.5 * a) * Math.cos(1.4 * a)));

  lap("amount"); await breathe();
  // ------------------------------------------------------------------ the thing behind, and whoever is running
  const sculpting = performance.now();
  const creature = await createCreature({ family, envGold, air, light: { uniforms: lightUniforms, pars: LIGHT_PARS }, pause: breathe }); scene.add(creature.group);
  const halo = createGlow([1.6, 0.24, 0.025], 9); halo.userData.uniforms.uRays.value = 0.25; scene.add(halo);
  const runner = await createRunner({ air, light: { uniforms: lightUniforms, pars: LIGHT_PARS }, pause: breathe }); scene.add(runner.group); runner.uniforms.uKey.value.copy(TOWARDS);
  // the fire the figure becomes: on its limbs (in its own space, so it rises with it), a column above it, embers winding up round it
  const wings = []; for (const side of [-1, 1]) for (let k = 0; k < 10; k++) { const u = k / 9; wings.push([side * (0.14 + 2.25 * u), 1.4 + 0.78 * Math.sin(u * 2.2) - 0.52 * u * u, -0.14 - 0.5 * u * u, 0.56 - 0.26 * u, 15]); }
  const bodyFlames = createFlames([...runner.anchors.map(([x, y, z], i) => [x, y, z, i < 2 ? 0.42 : i < 6 ? 0.5 : 0.38, 14]), ...wings], { per: 9, seed: 33, noise, air, tall: 2.9 }); runner.group.add(bodyFlames);
  const aureole = createGlow([2.4, 1.0, 0.22], 3.4); aureole.userData.uniforms.uRays.value = 0.55; scene.add(aureole);
  const pillarUniforms = { uTau: tau, uPower: { value: 0 }, tNoise: { value: noise } };
  const pillar = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ uniforms: pillarUniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, ...ADD,
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; vec3 base = (modelMatrix * vec4(0., 0., 0., 1.)).xyz; vec3 toEye = cameraPosition - base; vec3 right = normalize(cross(vec3(0., 1., 0.), toEye) + 1e-5);
      vec3 world = base + right * (uv.x - .5) * 7. + vec3(0., uv.y * 260., 0.); gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.); }`,
    fragmentShader: /* glsl */ `uniform sampler2D tNoise; uniform float uTau, uPower; varying vec2 vUv;
      void main() { float x = (vUv.x - .5) * 2.; vec3 n = texture2D(tNoise, vec2(vUv.x * .7, vUv.y * 9. - uTau * 2.6)).rgb, m = texture2D(tNoise, vec2(vUv.x * 1.9 + .3, vUv.y * 23. - uTau * 5.)).rgb;
        float width = mix(.16, .5, n.r) * (1. + vUv.y * 1.6), core = exp(-x * x / (width * width * .05)), sheath = exp(-x * x / (width * width)) * (.4 + .6 * m.g);
        float a = (core * 1.6 + sheath * .6) * uPower * smoothstep(0., .012, vUv.y) * exp(-vUv.y * 1.5);
        if (a < .003) discard; gl_FragColor = vec4(mix(vec3(2.4, .32, .03), vec3(3., 1.9, .8), core) * a, 1.); }` }));
  pillar.frustumCulled = false; pillar.renderOrder = 6; scene.add(pillar);
  // embers that wind up round the figure in two long turns
  const helixCount = 2200, helix = (() => { const geometry = new THREE.BufferGeometry(), seed = new Float32Array(helixCount * 4); for (let i = 0; i < seed.length; i++) seed[i] = r();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(helixCount * 3), 3)); geometry.setAttribute("aSeed", new THREE.BufferAttribute(seed, 4));
    const uniforms = { uTau: tau, uPower: { value: 0 }, uAt: { value: new THREE.Vector3() }, uScale: { value: 600 }, uSpin: { value: 0 } };
    const points = new THREE.Points(geometry, new THREE.ShaderMaterial({ uniforms, transparent: true, depthWrite: false, ...ADD,
      vertexShader: /* glsl */ `attribute vec4 aSeed; uniform float uTau, uPower, uScale, uSpin; uniform vec3 uAt; varying float vA; varying float vHot;
        void main() { float rise = fract(aSeed.x + uSpin * (.05 + aSeed.w * .07)), y = rise * rise * 46., arm = floor(aSeed.y * 2.) * 3.14159;
          float angle = arm + rise * 15. + uSpin * (.9 + aSeed.z * .5) + aSeed.z * .7, radius = (.5 + 2.6 * rise + aSeed.w * .7) * (1. + sin(rise * 9. + aSeed.y * 20.) * .12);
          vec3 p = uAt + vec3(cos(angle) * radius, y - .3, sin(angle) * radius);
          vec4 mv = viewMatrix * vec4(p, 1.); vA = uPower * smoothstep(0., .06, rise) * (1. - rise) * step(aSeed.w, uPower * 1.2); vHot = 1. - rise;
          gl_PointSize = clamp((.05 + aSeed.w * .07) * uScale / max(-mv.z, .5), 1.5, 26.); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */ `varying float vA; varying float vHot; void main() { float d = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(mix(vec3(2.2, .25, .03), vec3(3.2, 1.6, .5), vHot * vHot), exp(-d * d * 5.) * smoothstep(1., .6, d) * vA); }` }));
    points.frustumCulled = false; points.renderOrder = 6; points.userData.uniforms = uniforms; return points; })(); scene.add(helix);
  // stones and cinders that leave the ground with it
  const DEBRIS = 46, debris = new THREE.InstancedMesh(rockGeometry, rockMaterial, DEBRIS), debrisList = [];
  for (let i = 0; i < DEBRIS; i++) { let a = r() * Math.PI * 2; if (Math.sin(a) > 0.45) a = -a; const d = 0.9 + Math.pow(r(), 0.8) * 2.9, x = HERE.x + Math.cos(a) * d, z = HERE.z + Math.sin(a) * d; debrisList.push([x, ground(x, z), z, 0.025 + Math.pow(r(), 2) * 0.1, a, 0.4 + r() * 2.6, r(), d]); }
  debris.castShadow = true; debris.frustumCulled = false; scene.add(debris);

  timing.bodies = Math.round(performance.now() - sculpting); lap("creature+runner"); await breathe();
  // ------------------------------------------------------------------ sparks thrown at the hits of the music
  const accents = Array.from({ length: beatGrid(DROP, BAR, DROP, 51.2).length }, (_, k) => beatAt(4 * k));
  const shells = []; { const v = new THREE.Vector3();
    accents.forEach((t, i) => { if (i === 0 || Math.abs(t - 38.9) < 2.4) return; eyesAt(t + 2.3, v); const side = i % 2 ? 1 : -1; shells.push({ t, x: v.x + side * (10 + r() * 7), y: v.y + 2 + r() * 6, z: v.z - 6, color: [1, 0.36, 0.05], power: 8 + r() * 4, sparks: 80, rise: 0 }); });
    // where its crown comes down, away to the left of the way: the cinders it throws up
    for (let k = 0; k < 5; k++) shells.push({ t: TREE_HIT + 0.02 * k, x: fallen.hinge[0] - 15 - k * 2.6, y: fallen.hinge[1] + 0.8, z: Z_TREE - 1 - r() * 3, color: [1, 0.3 + r() * 0.2, 0.04], power: 7 + r() * 4, sparks: 90, rise: 0 });
    // where it goes down: the ash and the cinders it ploughs up
    creatureAt(TRIP + 0.26, v); for (let k = 0; k < 3; k++) shells.push({ t: TRIP + 0.24 + k * 0.07, x: v.x + (r() - 0.5) * 2, y: v.y + 0.2, z: v.z - k * 0.8, color: [1, 0.34, 0.05], power: 3.5 + r() * 2.5, sparks: 60, rise: 0 }); }
  // cinders thrown out of the ground where it tears open, behind and beside the amount (never a burst across its face)
  const erupt = planShells({ from: reveal + 0.05, to: reveal + 0.5, count: 9, area: { x: 0, y: NUM_GROUND + 8, z: STAND - 26, w: NUM_W * 1.25, h: 10, d: 12, rise: 0 }, colors: [[1, 0.3, 0.03], [1, 0.14, 0.01], [1, 0.46, 0.08]], seed: 54, power: 80, sparks: 170 });
  const again = planShells({ from: BREAK[1], to: BREAK[1] + 0.25, count: 8, area: { x: 0, y: NUM_Y + SIZE * 0.4, z: STAND - 24, w: NUM_W * 1.3, h: SIZE * 0.5, d: 12, rise: 0 }, colors: [[1, 0.34, 0.04], [1, 0.18, 0.02], [1, 0.55, 0.12]], seed: 62, power: 80, sparks: 170 });
  // (and before either, where the first fissure breaks out: the first sign that something is under that ground)
  const omen = [0, 1].map((k) => ({ t: SPLIT_FROM + k * 0.05, x: (k - 0.5) * 5, y: NUM_GROUND + 1.2, z: STAND + 3, color: [1, 0.36 + k * 0.1, 0.05], power: 30 + k * 8, sparks: 110, rise: 0 }));
  const sparks = createFireworks([...erupt.shells, ...again.shells, ...omen], { gravity: 9, size: 0.42, seed: 5, embers: true }); scene.add(sparks);
  const sparksNear = createFireworks(shells, { gravity: 6, size: 0.03, seed: 8, embers: true }); scene.add(sparksNear);     // those thrown close to the camera are fine as dust
  // what the figure throws off when the beat comes back
  const burst = createFireworks(Array.from({ length: 4 }, (_, k) => ({ t: BREAK[1] + k * 0.04, x: HERE.x, y: HERE.y + 1.6 + k * 0.5, z: HERE.z, color: [1, 0.42 + r() * 0.2, 0.08], power: 5 + r() * 4, sparks: 130, rise: 0 })), { gravity: 1.6, size: 0.03, seed: 71, embers: true }); scene.add(burst);

  // ------------------------------------------------------------------ the page itself, burning (only when there is a live view around the celebration)
  const page = createPageFire({ noise });
  const look = new THREE.Vector3(), at = new THREE.Vector3(), focus = new THREE.Vector3(), cam = new THREE.Vector3(), feet = new THREE.Vector3(), beast = new THREE.Vector3(), plate = new THREE.Vector3(), tmpQ = new THREE.Quaternion();
  const groups = flames.userData.uniforms.uGroups.value, smokeGroups = smoke.userData.uniforms.uGroups.value;
  const fallAxis = fallen.axis;
  const numberAt = new THREE.Vector3(0, NUM_Y, STAND), upTo = Math.atan2(NUM_Y + SIZE * 0.08 - EYES.y, Math.abs(STAND - EYES.z));       // how far the head has to go back to take the amount in
  const headEuler = new THREE.Euler(0, 0, 0, "YXZ");
  let ended = false, reached = 0;
  const here = new THREE.Vector3(), foot = new THREE.Vector3(0, NUM_GROUND + SIZE * 0.25, STAND);
  /** Where a point of the world is in the picture: [x, y] from the bottom left, 0–1 (the camera must be placed first). */
  const onScreen = (v) => { here.copy(v).project(camera); return [here.x * 0.5 + 0.5, here.y * 0.5 + 0.5]; };

  /** Where the head is turned at `t`: [to the left, up, tilt], on top of the direction of travel. */
  const gBeast = new THREE.Vector3(), gEyes = new THREE.Vector3();
  function gaze(t, ahead) {
    let yaw = 0, pitch = -0.06 * smooth(0.5, 4, velocity(t)), roll = 0;
    const beast = creatureAt(t, gBeast) && gBeast, cam = eyesAt(t, gEyes);
    for (const [from, to, side, most, tin, tout] of LOOKS) {
      const w = gate(t, from, to, tin, tout); if (w <= 0) continue;
      // the turn it takes to have it in the eyes: round over that shoulder as far as the neck and the back allow
      let need = Math.atan2(-(beast.x - cam.x), -(beast.z - cam.z)) - ahead; need = ((need % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2); if (side < 0) need = Math.PI * 2 - need;
      const turn = Math.min(most, need) + 0.05 * Math.sin((t - from - tin) * 21) * Math.exp(-Math.max(0, t - from - tin) * 8) * (t > from + tin ? 1 : 0);
      const dist = Math.hypot(beast.x - cam.x, beast.z - cam.z);
      yaw += side * turn * w; pitch = lerp(pitch, Math.atan2(beast.y + 1.75 - cam.y, dist) * 0.8, w); roll += side * -0.07 * w;
      // the head dips as it whips round and as it comes back
      pitch -= 0.12 * Math.sin(Math.PI * clamp((t - from) / tin)) * (t < from + tin ? 1 : 0) + 0.09 * Math.sin(Math.PI * clamp((t - to + tout) / tout)) * (t > to - tout && t < to ? 1 : 0);
    }
    // up at the tree as it comes down, then at where it lies; down at the trunk to climb it
    pitch += 0.3 * gate(t, 27.5, 28.8, 0.4, 0.22) - 0.16 * gate(t, 28.85, 29.6, 0.2, 0.3) - 0.3 * gate(t, 29.55, 30.4, 0.25, 0.3); yaw -= 0.52 * gate(t, 27.45, 28.82, 0.4, 0.25);
    pitch -= 0.2 * gate(t, LOG_A - 0.5, LOG_A + 0.1, 0.25, 0.2) + 0.2 * gate(t, LOG_B - 0.5, LOG_B + 0.1, 0.25, 0.2);                       // an eye on what is about to be jumped
    pitch -= 0.86 * gate(t, 37.45, 38.12, 0.17, 0.2);                                                                                       // down between the planks
    pitch -= 0.4 * gate(t, 46.56, 47.0, 0.1, 0.25) + 0.84 * gate(t, 52.25, 53.86, 0.6, 0.55);                                               // a stumble; bent over at the end
    yaw += 0.17 * gate(t, 52.55, 53.75, 0.35, 0.4);                                                                                         // …where, a stride to the left, the ground is opening
    // under a limb; side to side as the way opens
    pitch -= 0.1 * gate(t, 14.8, 15.5, 0.2, 0.25); yaw += 0.2 * gate(t, 33.0, 33.5, 0.2, 0.2) - 0.22 * gate(t, 41.2, 41.7, 0.2, 0.2) + 0.12 * gate(t, 50.6, 51.4, 0.3, 0.3);
    return [yaw, pitch, roll];
  }

  return {
    warm: [[scene, camera], [page.flat, camera]],
    debug: { clearance: fallen.clearance, trees: standing.length, fires: fires.length, samples, meshes: slabs.size, run: RUN, span: SPAN, leap: T_LEAP, timing: JSON.stringify(timing),
      /** For checks: where the eyes are at `t`, which way the run is heading and how far it has gone; the middle of the way and the ground at a depth. */
      where(t) { const v = eyesAt(t, new THREE.Vector3()); return { eyes: [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)], heading: +heading(t).toFixed(3), run: +ran(t).toFixed(2), way: +pathX(v.z).toFixed(2), side: +lateral(t).toFixed(2) }; },
      /** For checks: how wide the nameplate is on screen at `t`, in pixels of a picture `height` tall, and how far off. */
      plate(t, height = 1080) { const out = forestAt(t); camera.updateMatrixWorld(); creature.pendantAt(plate); const d = plate.distanceTo(camera.position), px = (creature.plate.width / d) * (height / (2 * Math.tan((camera.fov * Math.PI) / 360)));
        const p = plate.clone().project(camera); return { px: Math.round(px), distance: +d.toFixed(2), x: +p.x.toFixed(2), y: +p.y.toFixed(2), inFront: p.z < 1, look: !!out }; } },
    /** Draw, out of sight, the moments at which something new enters the picture: nothing is left to be set up while the music plays. */
    async rehearse(film) { for (const t of [13.4, 15.3, 31.3, 38.9, 42.6, 49.1, reveal + 0.5, THIRD + 0.3, 60.6, BREAK[1] + 0.4, YANK + 0.6]) { const out = forestAt(t, film); await film.compile(out.scene, out.camera); await breathe(); } },
    /** The timeline is about to start: take the page as it is at this moment. */
    begin() { if (host && !burn) { clearAfterglow(host); burn = createBurn(host, { span: BURN, each: 2.4 }); } },
    frame(t, film) {
      const after = t - reveal, shown = after >= 0;
      film.revealed = shown; reached = t;
      const music = musicAt(t), out = !!host && TUNE.finale > 0.5 && t >= EXIT;      // out: thrown back out of the globe, and the page returns
      // -- the page: sparks land on the panels and they burn away, then the globe catches, then a wall of fire fills the frame until the beat drops
      let rects = [];
      if (host && !ended) {
        if (out) {
          // …and at the very end the fire runs backwards over it: the last panel to go is the first one back
          rects = burn ? burn.apply(BURN * (1 - smooth(EXIT + 0.16, total - 0.07, t))) : [];
          host.globe?.look({ fire: 1 - smooth(EXIT + 0.12, total - 0.1, t) });
          host.globe?.dolly(1 + 8.5 * (1 - easeOut(seg(t, EXIT - 0.02, EXIT + 0.66), 3)));
        } else {
          rects = burn ? burn.apply(t) : [];
          const lit = t < DROP + 0.4, low = Math.min(1, music.swell);
          // (the fire on the globe breathes with the low hits, and the dive into it lurches on each of them)
          host.globe?.look({ fire: lit ? smooth(GLOBE_FROM, GLOBE_TO, t) * (1 - 0.2 * TUNE.world * (1 - low)) : 0 });
          host.globe?.dolly(lit ? (1 + easeIn(seg(t, DIVE_FROM, DROP), 2.6) * 8.5) * (1 + 0.04 * TUNE.punch * music.push * smooth(DIVE_FROM - 2, DIVE_FROM + 0.5, t)) : 1);
        }
      }
      if (out) {
        // the fire it came in by, once more, as light over the page; then only what is still alight on the panels as they come back
        if (t < EXIT + 0.2) return { scene: null, camera, look: { opacity: 1 - 0.8 * seg(t, EXIT, EXIT + 0.2), overlay: 1, fade: [1, 0.42, 0.07, 1], grain: 0, vignette: 0 } };
        page.set(rects, t, film, 1 - 0.65 * smooth(EXIT + 0.3, total, t), 0.5);
        return { flat: page.flat };
      }
      if (host && t < GLARE_FROM) {
        if (t > BURN + 2.4) return { scene: null, camera, look: { opacity: 0, overlay: 1 } };
        page.set(rects, t, film, smooth(0.2, 1.4, t) * (1 - smooth(BURN + 0.2, BURN + 2.2, t)), Math.min(1, music.swell) * TUNE.world);
        return { flat: page.flat };
      }
      return forestAt(t, film);
    },
    /** Put the page back exactly as it was: panels, globe colours and framing. (After a whole sequence it goes on smouldering for a moment, over the page and not in it.) */
    end() { const whole = !ended && reached > total - 0.6; ended = true; burn?.restore(); primed?.release(); host?.globe?.look({}); host?.globe?.dolly(1);
      if (whole && host && TUNE.finale > 0.5) createAfterglow(host); },
    dispose() { burn?.restore(); primed?.release(); disposeTree(scene); disposeTree(page.flat); for (const s of Object.values(sets)) s.dispose(); noise.userData.dispose?.(); lightMap.dispose(); fissureMap.dispose(); coin.dispose(); scene.environment?.dispose(); envGold.dispose();
      creature.dispose(); runner.dispose(); bridge.dispose(); relics.dispose(); for (const v of VARIANTS) for (const g of v.lods) g.dispose(); },
  };
  /** The forest at `t` (no page work): what `frame` returns once the fire has taken the screen. */
  function forestAt(t, film = { size: [1920, 1080], aspect: 16 / 9 }) {
      const music = musicAt(t);
      // (in the long break the world's own clock — fire, smoke, embers — all but stops, and starts again with the beat)
      const after = t - reveal, shown = after >= 0, third = t > THIRD, T = t - 0.72 * clamp(t - BREAK[0], 0, BREAK[1] - BREAK[0]);
      const yanked = TUNE.finale > 0.5 && t >= YANK, pull = yanked ? seg(t, YANK, EXIT) : 0, rush = pull * pull;
      const leave = TUNE.finale > 0.5 ? (host ? 0 : smooth(EXIT, total - 0.1, t)) : smooth(total - 1.4, total - 0.1, t);
      // -- the clocks of the shaders
      tau.value = T;
      // what the music does to the picture: all of it in the flight, less once the amount stands, least from outside; and in the
      // break, where the drums are gone, next to nothing — so that the beat that returns is felt
      const calm = 1 - 0.85 * gate(t, BREAK[0], BREAK[1], 0.3, 0.02), grip = (t < HIT_DROP ? 0 : third ? 0.55 : shown ? 0.7 : 1) * calm * (1 - pull);
      const accent = Math.min(1, music.pump) * calm, beat = Math.min(1, music.swell) * calm;
      // the blast of the amount reaches whoever is watching on the next beat, and goes through
      const slam = t >= HIT_WAVE ? Math.exp(-(t - HIT_WAVE) * 5.5) : 0;
      // the fires of the forest swell on every low hit and are drawn down, beat by beat, before the amount
      const down = t < 51.9 ? 1 : shown ? 1 : [0.62, 0.36, 0.15, 0.05][Math.min(3, Math.floor((t - 51.9) / BEAT))] * (1 - 0.35 * seg((t - 51.9) % BEAT, 0, BEAT));
      const level = (shown ? lerp(0.07, 1.2, smooth(0.15, 2.2, after)) : down) * (1 + beat * (shown ? 0.16 : 0.42) * TUNE.world);
      groups[0] = smokeGroups[0] = level; skyUniforms.uFire.value = Math.max(0.12, level); fireLight.value = level; ember.value = Math.max(0.25, level) * (1 + beat * 0.45 * TUNE.world);
      const returned = t >= BREAK[1] ? Math.exp(-(t - BREAK[1]) * 1.3) : 0;
      groups[1] = smokeGroups[1] = shown ? 0.12 + 0.95 * (1 - Math.exp(-Math.max(0, after - 0.25) * 1.5)) + returned * 0.9 : 0;
      for (let k = 0; k < 10; k++) { const lit = t - (reveal + BEAT * (k + 1)); groups[2 + k] = smokeGroups[2 + k] = lit >= 0 ? 0.7 + 0.9 * Math.exp(-lit * 1.6) + returned * 1.2 + beat * 0.12 : 0; }
      groups[12] = shown ? 0.95 * smooth(0.15, 1.3, after) + returned * 0.7 + beat * 0.12 : 0;
      // the figure catches: a ring at its feet, then the fire climbs it; on the beat that comes back it all goes up
      const caught = smooth(BREAK[0], BREAK[0] + 1.5, t), gone = t >= BREAK[1] ? 1 : 0, up = risen(t);
      groups[13] = caught * (1 - smooth(BREAK[1] + 0.3, BREAK[1] + 2.2, t)) * (0.9 + beat * 0.2) + gone * Math.exp(-(t - BREAK[1]) * 2.2) * 1.2;
      flames.userData.uniforms.uTime.value = T; smoke.userData.uniforms.uTime.value = T; treeFlames.userData.uniforms.uTime.value = T; numeralFlames.userData.uniforms.uTime.value = T; bodyFlames.userData.uniforms.uTime.value = T;
      numeralFlames.userData.uniforms.uGroups.value[12] = groups[12];
      bodyFlames.userData.uniforms.uGroups.value[14] = third ? smooth(BREAK[0] + 0.5, BREAK[1], t) * 0.85 + gone * (0.5 + 0.5 * Math.exp(-(t - BREAK[1]) * 1.2)) : 0;
      bodyFlames.userData.uniforms.uGroups.value[15] = gone * easeOut(seg(t, BREAK[1], BREAK[1] + 0.45), 3) * (1.05 + 0.15 * beat) * (1 - leave);
      aureole.visible = third; aureole.position.set(HERE.x, HERE.y + 1.72 + up, HERE.z - 0.35); aureole.quaternion.copy(camera.quaternion);
      aureole.userData.uniforms.uPower.value = (0.1 * caught + gone * (0.45 + 0.5 * Math.exp(-(t - BREAK[1]) * 1.6))) * (1 - leave); aureole.userData.uniforms.uTime.value = t;
      blast.value = shown ? Math.exp(-after * 3) * 0.3 + 0.1 * smooth(0, 1.5, after) + returned * 0.3 : 0;
      ring.value = shown ? after * WAVE : -1; shock.value = shown ? after : -1; ring2.value = gone ? (t - BREAK[1]) * 34 : -1;
      // the ground it tore out of splits open ahead of it, fast and then slower; the splits run hot with the lows and cool as the minutes would
      crack.value = shown && TUNE.wave > 0 ? Math.min(162, after * WAVE * 0.97) : 0; crackHeat.value = shown ? smooth(0, 0.3, after) * (0.75 + 0.55 * beat) * (1 - 0.45 * smooth(3.5, 9, after)) * (1 - 0.6 * (1 - calm)) : 0;
      // the first fissure breaks out on one downbeat and is at the feet on the next; when the amount comes it flares again
      first.value = TUNE.wave > 0 ? clamp((t - SPLIT_FROM) * SPLIT_SPEED, 0, 162) : 0;
      firstHeat.value = first.value > 0 ? smooth(SPLIT_FROM, SPLIT_FROM + 0.3, t) * (0.8 + 0.5 * beat) * (1 - 0.45 * smooth(reveal + 3.5, reveal + 9, t)) * (1 - 0.6 * (1 - calm)) + (shown ? 0.5 * Math.exp(-after * 1.5) : 0) : 0;
      { const fu = fissureFlames.userData.uniforms, lu = firstFlames.userData.uniforms; fu.uTime.value = lu.uTime.value = T;       // each band flares as the split reaches it, then burns at the heat of the split
        for (let b = 0; b < 16; b++) { const since = after - (b * BAND + 4) / (WAVE * 0.97), sooner = t - SPLIT_FROM - (b * BAND + 4) / SPLIT_SPEED;
          fu.uGroups.value[b] = crack.value > 0 && since > 0 ? smooth(0, 0.12, since) * (crackHeat.value * 0.95 + 1.1 * Math.exp(-since * 2.6)) : 0;
          lu.uGroups.value[b] = first.value > 0 && sooner > 0 ? smooth(0, 0.12, sooner) * (firstHeat.value * 0.95 + 1.1 * Math.exp(-sooner * 2.6)) : 0; } }
      lightUniforms.uLavaAt.value.w = Math.max(0.2, level);
      // -- the tree: it leans, lets go, and lands on the hit; then it settles
      { const fallT = t - (TREE_HIT - 1.55), u = clamp(fallT / 1.55);
        let angle = fallen.angle * (0.04 * smooth(0, 0.25, u) + 0.96 * Math.pow(u, 2.6));
        if (t > TREE_HIT) angle = fallen.angle - 0.045 * Math.abs(Math.sin((t - TREE_HIT) * 9)) * Math.exp(-(t - TREE_HIT) * 4.5);
        fallen.pivot.quaternion.setFromAxisAngle(fallAxis, fallT < 0 ? 0 : angle); }
      // -- the bridge: it gives under every step — a little under ours, more under what follows
      const tt = clamp(t, DROP, STOP), stride = stepAt(tt), moving = smooth(0.2, 2.5, velocity(tt));
      const sBeast = creatureAt(t, beast), beastStride = sBeast * 0.37, usOn = onBridge(-ran(tt)), itOn = onBridge(-sBeast) * (t < TRIP ? 1 : 0);
      bridge.uniforms.uDip.value.set(-0.03 * usOn * (0.6 + 0.4 * Math.sin(stride * Math.PI * 2)) - 0.085 * itOn * (0.55 + 0.45 * Math.sin(beastStride * Math.PI * 4)), 0.025 * itOn * Math.sin(beastStride * Math.PI * 4 + 1) + 0.012 * usOn * Math.sin(stride * Math.PI * 2 + 2));
      bridge.uniforms.uSpan.value.z = (0.035 * Math.sin(t * 2.1) + 0.02 * Math.sin(t * 3.7)) * (0.3 + 0.7 * Math.max(usOn, itOn));
      // -- the thing behind
      creatureAt(t, beast);
      { const g = creature.group, fell = t - TRIP, down2 = fell > 0, there = t > DROP + 0.2 && t < 56.5;
        g.visible = there;
        if (there) {
          creatureAt(t + 0.12, at); creatureAt(t - 0.12, look); const face = Math.atan2(at.x - look.x, at.z - look.z);
          g.position.copy(beast); if (!down2) g.rotation.set(0, face, 0); else g.rotation.set(0, face + 0.5 * smooth(0.2, 0.9, fell), 0);
          eyesAt(t, cam);
          const near = gate(t, 38.3, 39.75, 0.3, 0.2);
          creature.pose({ phase: beastStride, run: down2 ? 0 : 1, lean: 0.52 + 0.1 * hop(t, T_LEAP - 0.34, T_LEAP + 0.3), reach: near * (0.55 + 0.45 * Math.sin((t - 38.5) * 5.5)) + (down2 ? 0 : 0.2 * gate(t, 44.4, 45.2, 0.2, 0.2)),
            roar: Math.max(near * 0.9, gate(t, 30.9, 31.7, 0.2, 0.3) * 0.7, down2 ? Math.exp(-fell * 1.2) : 0, 0.25), look: cam, calm: near,
            sprawl: down2 ? smooth(0, 0.24, fell) : 0, roll: down2 ? 1.45 * smooth(0.26, 1.0, fell) : 0, kick: down2 ? fell * 7 * Math.exp(-fell * 0.5) + 1.3 : 0 });
          // lit from below on the bridge; its edges catch whatever burns near it
          const afar = smooth(5, 14, cam.distanceTo(beast)); creature.seenFrom(cam.distanceTo(beast));
          creature.uniforms.uFurTime.value = t; creature.uniforms.uUnder.value = itOn * 0.16 * Math.max(0.3, level); creature.uniforms.uRim.value = (1.1 + 1.5 * afar + 0.5 * beat * TUNE.world) * Math.max(0.4, level);
          creature.gold.envMapIntensity = (0.5 + 0.4 * near) * Math.max(0.4, level); creature.gold.emissiveIntensity = 0.14 + 0.16 * near;
          creature.word.material.envMapIntensity = (0.7 + 1.1 * near) * Math.max(0.4, level);
          creature.word.uniforms.uTime.value = t; creature.word.uniforms.uSweep.value = lerp(-1.4, 1.4, seg(t, 38.75, 39.4)); creature.word.uniforms.uPower.value = near * 0.28 * Math.sin(Math.PI * seg(t, 38.75, 39.4));
          creature.pendantAt(plate); kicker.position.set(plate.x, plate.y - 0.35, plate.z).addScaledVector(at.copy(cam).sub(plate).normalize(), 1.1); kicker.intensity = 4 * near + 2 * gate(t, 30.75, 31.75, 0.2, 0.2);
          // the fire it has run through hangs behind it: against that glow its black shape reads from far off
          halo.position.copy(beast).setY(beast.y + 1.5).addScaledVector(at.copy(beast).sub(cam).setY(0).normalize(), 1.6); halo.quaternion.copy(camera.quaternion);
          halo.userData.uniforms.uPower.value = (down2 ? 0.16 : 0.2 + 0.4 * afar) * Math.max(0.4, level) * (1 - near * 0.7); halo.userData.uniforms.uTime.value = t;
        } else { kicker.intensity = 0; } halo.visible = there; }
      for (const l of lavaLights) l.intensity = 9 * Math.max(0.3, level) * smooth(-S_B0 + 34, -S_B0 + 8, -ran(tt)) * (1 - smooth(-S_B1 - 10, -S_B1 - 40, -ran(tt)));
      // -- whoever is running: under the camera through the whole flight, in front of it at the end
      const ahead = heading(t), [turn, tilt, lean] = gaze(t, ahead);
      feetAt(t, feet);
      const bob = moving * (0.048 * Math.sin(stride * Math.PI * 2 + 0.6)), sway = moving * 0.036 * Math.sin(stride * Math.PI), strike = moving * Math.exp(-(stride % 1) * 7);
      const breath = t * (t < STOP ? 1.35 : lerp(1.15, 0.55, smooth(STOP, 59, t))), panting = smooth(51, 53, t) * (1 - smooth(56.5, 59.5, t));
      { const g = runner.group, floating = third ? smooth(59.9, 61.4, t) : 0;
        g.visible = third;            // (through the eyes nothing of the body is drawn; it appears as the camera backs out of the head)
        runner.firstPerson(false);
        if (!third) { g.position.set(feet.x + Math.sin(ahead) * 0.13, feet.y + lift(Math.min(t, 54)), feet.z + Math.cos(ahead) * 0.13); g.rotation.set(0, ahead + Math.PI, 0); }
        else { g.position.set(HERE.x, HERE.y + up + Math.sin(t * 1.3) * 0.03 * floating, HERE.z); g.rotation.set(0, Math.PI + 0.06 * Math.sin(t * 0.6) * floating, 0.02 * Math.sin(t * 0.9) * floating); }
        runner.pose({ phase: stride / 2, run: third ? 0 : moving, crouch: gate(t, 52.25, 53.86, 0.6, 0.55) * 0.9 + 0.5 * gate(t, 46.56, 47.0, 0.1, 0.25), arch: third ? 0.55 + 0.45 * floating : smooth(reveal + 0.05, reveal + 1.2, t) * 0.5,
          open: third ? smooth(60.3, 62.2, t) * 0.92 + gone * 0.08 : 0, float: floating, breath, brace: gate(t, 14.75, 15.5, 0.15, 0.25) + gate(t, 28.5, 29.3, 0.2, 0.4) * 0.8, sway: Math.sin(stride * Math.PI) * moving });
        const ru = runner.uniforms; ru.uBodyTime.value = t; ru.uBurn.value = third ? caught : 0; ru.uBurnLine.value = HERE.y + up + lerp(-0.2, 2.1, smooth(BREAK[0] + 0.2, BREAK[1] - 0.1, t)); ru.uHot.value = gone * (0.9 * Math.exp(-(t - BREAK[1]) * 0.7) + 0.5);
        ru.uRim.value = third ? 1.5 + 1.2 * caught : 0; ru.uFill.value = 0.3 + 0.6 * caught;      // (he stands against the fire: a shape with an edge of light, and only a little of the forest's glow on his back)
        // what has burnt longest flakes away before the beat; on the beat the rest of him goes
        ru.uAsh.value = third ? 0.5 * smooth(BREAK[0] + 1.0, BREAK[1], t) + 0.62 * smooth(BREAK[1], BREAK[1] + 0.55, t) : 0; }
      pyre.intensity = third ? 12 * caught + gone * (60 * Math.exp(-(t - BREAK[1]) * 2) + 26) : 0; pyre.position.y = HERE.y + 1.2 + up;
      pillar.position.set(HERE.x, HERE.y + up - 0.2, HERE.z); pillarUniforms.uPower.value = gone * (0.8 * Math.exp(-(t - BREAK[1]) * 1.1) + 0.42) * (1 - leave);
      { const hu = helix.userData.uniforms; hu.uAt.value.set(HERE.x, HERE.y + up * 0.4, HERE.z); hu.uPower.value = (caught * 0.5 + gone * 0.9) * (third ? 1 : 0) * (1 - leave); hu.uSpin.value = (t - BREAK[0]) * (0.35 + 0.65 * smooth(BREAK[0], BREAK[1], t)) + gone * (t - BREAK[1]) * 2.2;
        hu.uScale.value = film.size[1] / (2 * Math.tan((camera.fov * Math.PI) / 360)); }
      { const lifted = smooth(BREAK[0] + 0.4, BREAK[1], t);
        for (let i = 0; i < DEBRIS; i++) { const [x, y, z, size, a, h, k, d] = debrisList[i], rise = third ? lifted * h * (0.6 + 0.4 * Math.sin(t * (0.7 + k) + k * 9)) + gone * (t - BREAK[1]) * (2 + k * 5) * (1 + h) : 0, out = gone * (t - BREAK[1]) * 2.4;
          matrix.compose(v3.set(x + (Math.cos(a) * out * d) / 3, y - size * 0.4 + rise, z + (Math.sin(a) * out * d) / 3), quat.setFromEuler(euler.set(a + rise * 0.8, a * 2 + rise * 0.5, 0)), s3.setScalar(size)); debris.setMatrixAt(i, matrix); }
        debris.instanceMatrix.needsUpdate = true; }
      // -- the camera: in the eyes; then out of them
      eyesAt(t, cam); cameraAt(t, at);
      const bent = gate(t, 52.25, 53.86, 0.6, 0.55), rip = TUNE.wave > 0 && t >= T_SPLIT ? Math.exp(-(t - T_SPLIT) * 6) : 0;      // bent over, out of breath — when the ground opens at the feet
      const hand = handheld(t, 2), hit = Math.max(0, t - TREE_HIT), thud = t >= TREE_HIT ? Math.exp(-hit * 5) : 0, kick = shown ? Math.exp(-after * 4) : 0, back = t >= BREAK[1] ? Math.exp(-(t - BREAK[1]) * 5) : 0;
      // what a low hit does to the camera itself: knocked down and up again, tipped to one side, rattled
      const jar = grip * TUNE.shake, knock = music.drop * jar, tip = music.roll * jar * 0.014, rattle = [music.jolt[0] * jar, music.jolt[1] * jar], blown = slam * TUNE.shake;
      const dTurn = (gaze(t + 0.03, ahead)[0] - gaze(t - 0.03, ahead)[0]) / 0.06, dSide = (lateral(t + 0.05) - lateral(t - 0.05)) / 0.1;
      const landed = Math.max(t > LOG_A + 0.14 ? Math.exp(-(t - LOG_A - 0.14) * 8) : 0, t > VAULT + 0.33 ? Math.exp(-(t - VAULT - 0.33) * 8) : 0, t > LOG_B + 0.16 ? Math.exp(-(t - LOG_B - 0.16) * 8) : 0);
      if (!third) {
        const shake = 0.012 + thud * 0.28 + kick * 0.5 + landed * 0.05 + blown * 0.3 + rip * 0.16 * TUNE.shake, pant = panting * Math.sin(breath * Math.PI * 2);
        // the eyes: carried by the stride, jolted by every foot that lands, lifted by every breath
        camera.position.set(cam.x + Math.cos(ahead) * sway + hand[0] * shake + Math.sin(t * 61) * kick * 0.25 + rattle[0] * 0.016 + Math.sin(t * 67) * blown * 0.16,
          cam.y + bob - strike * 0.012 + hand[1] * shake * 0.7 + pant * 0.016 + Math.abs(Math.cos(t * 77)) * kick * 0.2 - knock * 0.03 + rattle[1] * 0.012 + Math.cos(t * 79) * blown * 0.12, cam.z - Math.sin(ahead) * sway);
        const upward = smooth(reveal + 0.05, reveal + 1.25, t) * upTo * (1 + 0.04 * Math.sin((t - reveal) * 0.9));
        camera.rotation.set(tilt + upward + moving * (0.011 * Math.sin(stride * Math.PI * 2 + 2) - 0.016 * strike) + pant * 0.014 + hand[1] * 0.004 + Math.sin(t * 47) * thud * 0.02 - landed * 0.05 - knock * 0.012 + Math.sin(t * 43) * blown * 0.03,
          ahead + turn + moving * 0.008 * Math.sin(stride * Math.PI + 1) + hand[0] * 0.004 + Math.sin(t * 53) * kick * 0.02 + Math.sin(t * 59) * blown * 0.018,
          lean + moving * 0.015 * Math.sin(stride * Math.PI + 0.4) - clamp(dSide * 0.022, -0.09, 0.09) + clamp(dTurn * 0.012, -0.1, 0.1) + hand[2] * 0.006 + Math.sin(t * 41) * kick * 0.03 + tip + Math.sin(t * 37) * blown * 0.03, "YXZ");
        look.copy(shown ? numberAt : beast);
      } else {
        const shake = back * 0.25 + 0.008;
        if (yanked) yankAt(t, at);            // thrown back out the way it came
        camera.position.set(at.x + hand[0] * shake + rattle[0] * 0.012 + Math.sin(t * 83) * rush * 0.06 * TUNE.shake, at.y + hand[1] * shake * 0.6 - knock * 0.02 + rattle[1] * 0.01 + Math.cos(t * 71) * rush * 0.05 * TUNE.shake, at.z);
        // it keeps both in the picture: the figure whole, a little to one side, and the amount standing over it
        const dx = HERE.x - at.x, dz = HERE.z - at.z, toFigure = Math.atan2(-dx, -dz);
        look.set(HERE.x, HERE.y + 1.2 + up, HERE.z);
        // out of the eyes without a cut: the direction the head had, turning to the new one over the first second and a half
        tmpQ.setFromEuler(headEuler.set(upTo, 0, 0, "YXZ"));
        // (thrown back, it keeps its eyes on the fire it is leaving, and rolls as it goes)
        const aim = smooth(0, 0.3, pull), high = Math.atan2(HERE.y + 3 + up * 0.5 - at.y, Math.hypot(dx, dz));
        camera.quaternion.setFromEuler(headEuler.set(lerp(lerp(0.2, 0.3, smooth(62.2, 64.6, t)), high, aim) - knock * 0.008, toFigure * lerp(0.3, 1, aim),
          hand[2] * 0.004 + Math.sin(t * 53) * back * 0.02 + tip * 0.7 + (Math.sin(t * 6.1) * 0.06 + Math.sin(t * 47) * 0.012) * rush * TUNE.shake, "YXZ"));
        camera.quaternion.slerpQuaternions(tmpQ, camera.quaternion, smooth(THIRD, THIRD + 1.5, t));
      }
      const fit = (2 * Math.atan(Math.tan(0.84) / Math.max(1, film.aspect)) * 180) / Math.PI;       // wide enough to hold the whole amount whatever the shape of the screen
      const turning = clamp(Math.abs(dTurn) * 0.9, 0, 5);
      // (the lens closes a little on every low hit and opens again; it is blown wide when the blast goes through, and wider still on the way out)
      camera.fov = (third ? Math.max(62, fit * 1.03) + back * 3 + 34 * rush + 5 * easeOut(seg(pull, 0, 0.16), 2) * (1 - pull)
        : shown ? lerp(74, Math.max(60, fit), easeOut(seg(after, 0, 0.8), 3)) + blown * 4
        : 66 + 6 * Math.exp(-(t - DROP) * 2) + 3.5 * smooth(6.6, 7.8, velocity(tt)) - 5 * gate(t, 52.2, 53.9, 0.6, 0.3) + turning) - music.wide * 2.6 * grip * TUNE.punch;
      camera.updateProjectionMatrix(); camera.updateMatrixWorld();
      // -- light and air
      camera.getWorldDirection(at); focus.copy(camera.position).addScaledVector(at, 34); sun.aim(focus, TOWARDS);
      sun.light.intensity = 1.7 * Math.max(0.1, level) + blast.value * 3; hemi.intensity = 0.3 * Math.max(0.25, level);
      scene.environmentIntensity = 0.45 * Math.max(0.2, level) + blast.value * 0.5;
      air.set({ color: [0.075 * Math.max(0.12, level) + blast.value * 0.08, 0.011 * Math.max(0.12, level) + blast.value * 0.012, 0.004], sun: [0.95 * Math.max(0.1, level) + blast.value * 0.9, 0.17 * Math.max(0.1, level) + blast.value * 0.16, 0.018],
        sunDir: TOWARDS, density: 0.0066, falloff: 0.02, base: 0, ceiling: 0.985, sharpness: 4, glow: 1 });
      // (once the amount stands, everything beyond the mouth of the clearing is always in the picture; what was run through is drawn only near the camera, also on the way back out)
      for (const slab of slabs.values()) { const dz = slab.mesh.userData.z - camera.position.z; slab.mesh.visible = Math.abs(dz) < (slab.lod === 0 ? 150 : slab.lod === 1 ? 330 : 620) || (shown && dz < 0 && slab.mesh.userData.z < -RUN + 40); }
      // -- the amount: nothing, then a third of it at once and the rest heaved up after, white-hot and cooling to red; it pulses with the beat
      const out = emerged(after);
      block.visible = shown; block.position.y = NUM_Y - SIZE * 1.02 * (1 - out); block.scale.setScalar(SIZE); block.rotation.set(-0.04, Math.sin(t * 0.3) * 0.03, 0);
      numberAt.y = NUM_Y - SIZE * 1.02 * (1 - out);
      coin.uniforms.uTime.value = T; coin.uniforms.uHeat.value = shown ? 0.34 * Math.exp(-after * 2.2) + returned * 0.25 : 0; coin.uniforms.uPower.value = shown ? 1 + 0.25 * Math.exp(-after * 2) + (beat * 0.36 + music.crack * calm * 0.2) * TUNE.world + returned * 0.7 : 0;
      // -- what is run past. Its light is real light: it borrows the two lamps that are idle through the flight (the one that
      // lights the chest of the thing behind at its two close moments, and the one the figure becomes at the end).
      { const by = !third && kicker.intensity === 0 ? relics.near(camera.position.z) : null;
        if (!by) { kicker.color.setRGB(1, 0.62, 0.22); kicker.distance = 9; kicker.decay = 1.4; pyre.color.setRGB(1, 0.42, 0.1); pyre.distance = 60; pyre.decay = 1.5; pyre.position.set(HERE.x, HERE.y + 1.2 + up, HERE.z); }
        // (a clap of the music strikes the neon alight; the gold comes into its own light as the way leaves the bridge)
        relics.update({ now: t, camera, film, strike: Math.min(1, music.split) * calm, level: Math.max(0.3, level), beat, lamps: by ? [kicker, pyre] : null, gain: by === "gold" ? smooth(39.75, 40.5, t) : 1 }); }
      // -- sparks and embers
      aimFireworks(sparks, camera, film, t); aimFireworks(sparksNear, camera, film, t); aimFireworks(burst, camera, film, t); aimFireworks(fuse, camera, film, t); aimEmbers(embers, camera, film);
      const eu = embers.userData.uniforms; eu.uTime.value = T; eu.uGain.value = clamp(0.25 + 0.75 * level + thud + music.spark * calm * 0.3 * TUNE.world + slam * 0.5); eu.uStorm.value = shown ? Math.exp(-after * 0.55) + returned : thud * 0.6;
      scene.userData.boardMaterial.emissiveIntensity = Math.max(0.15, level) * (0.7 + 0.3 * Math.sin(T * 7));
      // -- the film
      // -- rings of bent air: through the fire at the drop; off the amount, growing as it comes until it goes past; off the figure when the beat returns
      let wave = [0.5, 0.5, 0, 0], waveWidth = 0.07, dome = 0;
      if (TUNE.wave > 0) {
        const lens = 2 * Math.tan((camera.fov * Math.PI) / 360), b0 = t - HIT_DROP, b2 = t - BREAK[1];
        if (b0 >= 0 && b0 < 0.7) { wave = [0.5, 0.5, 0.05 + b0 * 2.4, 0.05 * Math.exp(-b0 * 4.5)]; waveWidth = 0.06 + b0 * 0.2; }
        else if (shown && !third && t < HIT_WAVE + 0.05) { const k = clamp((t - reveal) / (HIT_WAVE - reveal), 0, 0.99), radius = Math.tan(Math.asin(k)) / lens, p = onScreen(foot);
          wave = [p[0], p[1], radius, 0.085 * smooth(0, 0.06, k) * (1 - smooth(0.82, 0.99, k))]; waveWidth = 0.045 + 0.11 * radius; dome = 1; }
        else if (b2 >= 0 && b2 < 0.6) { const p = onScreen(here.set(HERE.x, HERE.y + 1.3 + up, HERE.z)); wave = [p[0], p[1], 0.03 + b2 * 2.9, 0.07 * Math.exp(-b2 * 5)]; waveWidth = 0.05 + b2 * 0.25; }
        wave[3] *= TUNE.wave;
      }
      const flash = (shown ? Math.exp(-after * 14) * 0.6 + returned * Math.exp(-(t - BREAK[1]) * 6) * 0.16 : 0), enter = Math.exp(-Math.max(0, t - HIT_DROP) * 7);
      const dark = shown ? 0 : smooth(53.45, reveal - 0.05, t) * 0.94;
      const glare = host ? smooth(GLARE_FROM, HIT_DROP - 0.06, t) * (t < HIT_DROP ? 1 : 0) : 0;      // the dive ends in a wall of fire…
      const through = pull > 0 ? smooth(0.8, 0.985, pull) : 0;                                           // (…the same one it is thrown back out through at the end)
      const veil = Math.max(t < HIT_DROP ? glare : enter * 0.9, through);                   // …and the forest bursts through it on the beat
      const lookAway = camera.position.distanceTo(look), looking = LOOKS.reduce((m, [from, to, , , tin, tout]) => Math.max(m, gate(t, from, to, tin, tout)), 0), reading = gate(t, 38.5, 39.58, 0.24, 0.2);
      // what the music does to the frame: pushed in by the lows (and its bars with it), cracked white and pulled apart in its colours by the claps
      const felt = grip * TUNE.image, crackle = music.crack * felt;
      return { scene, camera, look: {
        opacity: (host ? smooth(GLARE_FROM, GLARE_FROM + 0.5, t) : smooth(0.4, 1.6, t)) * (1 - leave), cut: t < HIT_DROP + 0.02,
        exposure: (third ? 0.74 : shown ? 0.82 : 0.9 + 0.12 * looking) + flash * 0.3 + crackle * 0.32 + beat * 0.05 * TUNE.world + reading * 0.06 + rush * 0.2, bloom: 0.6 + flash * 1.0 + (shown ? 0.16 : 0) + crackle * 0.3 + beat * 0.07 * TUNE.world + rush * 0.3, threshold: 1.0,
        vignette: 0.95 + music.push * felt * 0.12, grain: 0.02,
        aberration: 0.002 * (1 - looking) + flash * 0.03 + thud * 0.006 + (music.split * 0.011 + music.push * 0.004) * felt + slam * 0.02 * TUNE.image + rush * 0.009, streak: 0.4 + flash + accent * 0.3 * felt + rush * 0.6, flare: 0, sharpen: 0.3 + reading * 0.15, contrast: 1.06, saturation: 1.05, shadows: [0, 0.003, 0.01],
        punch: (music.push * 0.034 * grip + slam * 0.02) * TUNE.punch, shift: [music.whip * felt * 0.012, 0],
        wave, waveWidth, waveDome: dome, lines: [rush * 0.5 * TUNE.image, Math.floor(t * 30)],
        ao: 0.95, aoRadius: 1.1, focus: third ? camera.position.distanceTo(v3.set(HERE.x, HERE.y + 1.3 + up, HERE.z)) : shown ? lerp(40, 150, smooth(0, 0.6, after)) : lerp(lerp(11, clamp(lookAway, 2.5, 30), looking), 1.9, bent),
        aperture: third ? 0.0016 * (1 - pull) : shown ? 0.002 : 0.0024 * (1 - looking), shutter: third ? 0.4 + 0.5 * pull : shown ? 0.4 * smooth(0.35, 1.2, after) : 0.62 - 0.34 * looking,
        heat: 0.45 + (shown ? 0.9 * Math.exp(-after * 0.5) + 0.3 : 0) + 0.5 * usOn, radial: [0.5, 0.56 - 0.06 * pull, (shown ? Math.exp(-after * 10) * 0.09 : enter * 0.3) + music.push * felt * 0.045 + slam * 0.1 * TUNE.image + rush * 0.34],
        bars: (host ? smooth(GLARE_FROM, HIT_DROP, t) * (1 - through) : 1) * (1 - leave) * (1 + music.push * felt * 0.14), fade: veil > dark ? [1, 0.42, 0.07, veil] : [0, 0, 0, dark],
        flash: [flash * 0.5 + crackle * 0.12, flash * 0.18 + crackle * 0.075, flash * 0.04 + crackle * 0.035], tint: [1.05, 0.93, 0.9] } };
  }
}
