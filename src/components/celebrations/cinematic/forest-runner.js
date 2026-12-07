// 20 000 — whoever is running. Through the whole flight nothing of this body is seen: the camera
// is its eyes. When the amount stands and the camera backs out of the head, this is who was
// running: a man in a hooded top, trousers and trainers, out of breath, looking up at it. Then the
// fire takes him from the feet up, and what burns is not a figure of speech: the cloth chars and
// splits along veins of ember, the char flakes away, and there is light inside.
//
// The body is sculpted (see sculpt.js): one skin for the top, one for the trousers, the head with
// its hair and ears, two hands with every finger, two shoes — all hung on one skeleton and posed
// for any instant from a handful of numbers.
import * as THREE from "three";
import { lerp, smooth, NOISE } from "./base";
import { inject } from "./materials";
import { createSculpt, sculptGeometry, createRig, noise3, fbm3 } from "./sculpt";

const TAU = Math.PI * 2, OUT = 0.6;                 // (the arms are modelled held a little out from the body: a shoulder bends best from halfway)
export const EYE = 1.68;
const HIPS = [0, 0.95, 0];
const DIR = (side) => [side * Math.sin(OUT), -Math.cos(OUT), 0];
const along = (from, dir, d) => [from[0] + dir[0] * d, from[1] + dir[1] * d, from[2] + dir[2] * d];
const SHOULDER = (side) => [side * 0.186, 1.452, -0.012], ELBOW = (side) => along(SHOULDER(side), DIR(side), 0.295), WRIST = (side) => along(ELBOW(side), DIR(side), 0.262);
/** A point of the hand, given flat on a table (fingers towards −y, thumb towards +z, palm towards −x), where it is on the body. */
const HAND = (side) => { const w = WRIST(side), c = Math.cos(side * OUT), s = Math.sin(side * OUT); return (x, y, z) => [w[0] + side * x * c - y * s, w[1] + side * x * s + y * c, w[2] + z]; };
// each finger: where its knuckle is on the flat hand, which way it points (splay), its three lengths, how thick
const FINGERS = [["index", -0.097, 0.03, 0.07, [0.045, 0.026, 0.021], 0.0092], ["middle", -0.1, 0.009, 0.0, [0.05, 0.03, 0.022], 0.0094], ["ring", -0.095, -0.012, -0.06, [0.046, 0.028, 0.021], 0.0088], ["pinky", -0.086, -0.031, -0.14, [0.035, 0.02, 0.018], 0.0078]];

/** The skeleton: [name, the bone above it, where its joint is, the turn it has as modelled, the order of its turns]. */
function plan() {
  const bones = [["hips", null, HIPS], ["spine", "hips", [0, 1.07, -0.008]], ["chest", "spine", [0, 1.24, -0.018]], ["neck", "chest", [0, 1.495, -0.02]], ["head", "neck", [0, 1.585, -0.002]]];
  for (const side of [1, -1]) { const n = side > 0 ? "L" : "R", hand = HAND(side);
    bones.push(["arm" + n, "chest", SHOULDER(side), [0, 0, side * OUT], "XZY"], ["forearm" + n, "arm" + n, ELBOW(side)], ["hand" + n, "forearm" + n, WRIST(side)]);
    bones.push(["thumb1" + n, "hand" + n, hand(-0.006, -0.024, 0.024)], ["thumb2" + n, "thumb1" + n, hand(-0.013, -0.06, 0.05)]);
    for (const [name, ky, kz, splay, [l1]] of FINGERS) bones.push([name + "1" + n, "hand" + n, hand(0.002, ky, kz)], [name + "2" + n, name + "1" + n, hand(0.002, ky - Math.cos(splay) * l1, kz + Math.sin(splay) * l1)]);
    bones.push(["thigh" + n, "hips", [side * 0.092, 0.925, 0]], ["shin" + n, "thigh" + n, [side * 0.098, 0.5, 0.006]], ["foot" + n, "shin" + n, [side * 0.1, 0.088, -0.022]]); }
  return bones;
}

// ---- cloth: folds where a limb bends and where a sleeve or a trouser leg gathers, the hang of it between, small unevenness everywhere
// rings: [depth (m), folds per metre, where along the limb (0–1), how far they spread, how they wind round it]
const FOLDS = {
  sleeve: { rings: [[0.009, 13, 0.94, 0.22, 1], [0.006, 9, 0.12, 0.2, 1]], lumps: 0.0022 },
  forearm: { rings: [[0.009, 13, 0.04, 0.22, -1], [0.009, 19, 0.88, 0.18, 0]], lumps: 0.0022 },
  waist: { rings: [[0.0075, 8.5, 0.08, 0.3, 0]], drape: [0.005, 7], lumps: 0.003 },
  chest: { rings: [[0.004, 6, 0.5, 0.4, 1]], drape: [0.004, 5], lumps: 0.0025 },
  hood: { rings: [[0.006, 9, 0.5, 0.5, 1]], lumps: 0.004 },
  thigh: { rings: [[0.0055, 11, 0.05, 0.14, 1], [0.0055, 13, 0.96, 0.15, -1]], drape: [0.002, 3], lumps: 0.002 },
  shin: { rings: [[0.007, 12, 0.05, 0.16, 1], [0.01, 19, 0.9, 0.15, 0]], lumps: 0.002 },
};
function cloth(x, y, z, p, where) {
  const f = p.fold; if (!f) return 0;
  const s = where.u * p.length, wobble = fbm3(x * 9, y * 9, z * 9); let out = 0;
  for (const [depth, per, mid, spread, wind] of f.rings || []) {
    const here = Math.exp(-((where.u - mid) * (where.u - mid)) / (2 * spread * spread)), crest = Math.pow(0.5 + 0.5 * Math.sin(s * per * TAU + wind * where.turn + (wobble - 0.5) * 7), 1.7);
    out += depth * here * (0.3 + 0.7 * noise3(x * 6 + 3, y * 6, z * 6 + 1)) * (crest - 0.35);      // (a fold never runs the whole way round)
  }
  if (f.drape) out += f.drape[0] * (Math.pow(0.5 + 0.5 * Math.sin(where.turn * f.drape[1] + (wobble - 0.5) * 5 + s * 4), 1.5) - 0.4);
  return out + (f.lumps || 0) * (fbm3(x * 26, y * 26, z * 26) - 0.5) * 2;
}
/** Hair: locks that run from the crown, thicker and untidier on top. */
function hair(x, y, z, p) {
  if (!p.fold) return 0;
  const turn = Math.atan2(x, z + 0.03), high = smooth(1.66, 1.79, y), mess = fbm3(x * 34, y * 34, z * 34);
  const locks = Math.pow(0.5 + 0.5 * Math.sin(turn * 33 + y * 70 + (mess - 0.5) * 13), 2), strands = Math.pow(0.5 + 0.5 * Math.sin(turn * 71 + (mess - 0.5) * 16), 2);
  return 0.0034 * (locks - 0.4) * (0.5 + 0.8 * high) + 0.0018 * (strands - 0.5) + 0.006 * (mess - 0.45) * high;
}

/** Cut every part of the body. The result is plain numbers: the same body serves every celebration of the session. */
async function carve(pause) {
  const ix = Object.fromEntries(plan().map((b, i) => [b[0], i])), parents = plan().map((b) => (b[1] ? ix[b[1]] : -1)), parts = {};
  // ---- the hooded top: loose on the body, gathered into a ribbed band at the hem and at each cuff
  { const c = createSculpt({ voxel: 0.007, blend: 0.035 });
    c.cone(ix.hips, [0, 0.93, 0], [0, 0.96, 0], 0.139, 0.139, { s: [1.3, 1, 0.94], k: 0.014, tag: 1 });                                     // the band at the hem
    c.cone(ix.spine, [0, 1.0, 0], [0, 1.13, -0.004], 0.158, 0.152, { s: [1.3, 1, 0.93], fold: FOLDS.waist });
    c.cone(ix.chest, [0, 1.17, -0.008], [0, 1.37, -0.016], 0.152, 0.158, { s: [1.34, 1, 0.86], fold: FOLDS.chest });
    c.cone(ix.chest, [-0.135, 1.44, -0.02], [0.135, 1.44, -0.02], 0.084, 0.084, { s: [1, 0.86, 1] });                                         // across the shoulders
    c.ball(ix.spine, [0, 1.04, 0.128], 0.07, { s: [1.7, 0.75, 0.3], k: 0.024 });                                                              // the pocket on the front
    for (const side of [1, -1]) { const S = SHOULDER(side), E = ELBOW(side), W = WRIST(side), d = DIR(side), n = side > 0 ? "L" : "R";
      c.cone(ix.chest, [side * 0.05, 1.502, -0.03], [side * 0.18, 1.468, -0.02], 0.048, 0.054);
      c.ball(ix.chest, [side * 0.09, 1.34, -0.1], 0.06, { k: 0.09 });
      c.ball(ix["arm" + n], [side * 0.206, 1.448, -0.012], 0.074);
      c.cone(ix["arm" + n], S, E, 0.066, 0.056, { fold: FOLDS.sleeve });
      c.cone(ix["forearm" + n], E, along(W, d, -0.045), 0.056, 0.052, { fold: FOLDS.forearm });
      c.cone(ix["forearm" + n], along(W, d, -0.05), along(W, d, 0.03), 0.0375, 0.0365, { k: 0.012, tag: 1 }); }                                 // the cuff
    // the hood, down: a thick rolled collar round the neck, higher at the back, and the hood itself lying on the shoulders in two lobes with a crease between
    const ring = (i) => { const a = (i / 12) * TAU; return [0.094 * Math.sin(a), 1.512 - 0.03 * Math.cos(a), -0.014 + 0.088 * Math.cos(a)]; };
    for (let i = 0; i < 12; i++) c.cone(ix.chest, ring(i), ring(i + 1), 0.027 - 0.004 * Math.cos((i / 12) * TAU), 0.027 - 0.004 * Math.cos(((i + 1) / 12) * TAU), { k: 0.014, fold: FOLDS.hood });
    c.cone(ix.chest, [-0.09, 1.54, -0.094], [0.09, 1.54, -0.094], 0.034, 0.034, { k: 0.02, fold: FOLDS.hood });
    for (const side of [1, -1]) c.cone(ix.chest, [side * 0.072, 1.515, -0.108], [side * 0.012, 1.345, -0.132], 0.056, 0.03, { s: [1, 1, 0.62], k: 0.016, fold: FOLDS.hood });
    const cuts = [1, -1].map((side) => { const d = DIR(side), at = along(WRIST(side), d, 0.014); return [d, at]; });
    parts.top = await c.build({ pause, relief: cloth, rise: 0.011, soft: 0.03, parents, shape: (x, y, z, d) => { let out = Math.max(d, 0.915 - y);
      for (const [n, at] of cuts) out = Math.max(out, (x - at[0]) * n[0] + (y - at[1]) * n[1] + (z - at[2]) * n[2]); return out; } }); }
  await pause();
  // ---- trousers: straight in the leg, gathered a little on the shoe
  { const c = createSculpt({ voxel: 0.007, blend: 0.03 });
    c.ball(ix.hips, [0, 0.955, -0.006], 0.122, { s: [1.36, 0.92, 0.94] });
    for (const side of [1, -1]) { const n = side > 0 ? "L" : "R";
      c.ball(ix.hips, [side * 0.076, 0.9, -0.052], 0.076, { k: 0.08 });
      c.cone(ix["thigh" + n], [side * 0.094, 0.9, 0], [side * 0.1, 0.53, 0.012], 0.094, 0.072, { fold: FOLDS.thigh });
      c.ball(ix["thigh" + n], [side * 0.096, 0.74, 0.028], 0.068, { s: [1, 1.7, 1], k: 0.06 });
      c.cone(ix["shin" + n], [side * 0.1, 0.5, 0.008], [side * 0.101, 0.13, -0.012], 0.07, 0.062, { fold: FOLDS.shin });
      c.ball(ix["shin" + n], [side * 0.1, 0.37, -0.03], 0.058, { s: [1, 1.7, 1], k: 0.05 });
      c.cone(ix["shin" + n], [side * 0.101, 0.126, -0.012], [side * 0.101, 0.07, -0.012], 0.064, 0.063, { k: 0.012 }); }
    parts.trousers = await c.build({ pause, relief: cloth, rise: 0.011, soft: 0.03, parents, shape: (x, y, z, d) => Math.max(d, 0.078 - y) }); }
  await pause();
  // ---- the head: hair first, cut back from the face and the ears, then the skull and the face under it
  { const c = createSculpt({ voxel: 0.0034, blend: 0.012 }), HAIR = { tag: 1, fold: true, k: 0.01 };
    c.ball(ix.head, [0, 1.712, -0.02], 0.1, { ...HAIR, s: [0.87, 0.93, 1.05] }); c.ball(ix.head, [0, 1.764, 0.02], 0.06, { ...HAIR, s: [1.1, 0.6, 1.2] }); c.ball(ix.head, [0, 1.64, -0.066], 0.042, { ...HAIR, s: [1.3, 1, 0.8] });
    c.ball(ix.head, [0, 1.63, 0.115], 0.118, { cut: true, k: 0.008 });
    for (const side of [1, -1]) c.ball(ix.head, [side * 0.09, 1.664, 0], 0.032, { cut: true, k: 0.008 });
    c.ball(ix.head, [0, 1.695, -0.012], 0.093, { s: [0.84, 1, 1.05] });
    c.cone(ix.head, [0, 1.672, 0.038], [0, 1.607, 0.046], 0.062, 0.044, { s: [0.9, 1, 0.82] });
    c.ball(ix.head, [0, 1.579, 0.07], 0.024);
    c.cone(ix.head, [0, 1.678, 0.086], [0, 1.645, 0.107], 0.0105, 0.0135, { k: 0.008 });
    c.cone(ix.head, [-0.04, 1.7, 0.076], [0.04, 1.7, 0.076], 0.014, 0.014, { k: 0.016 });
    c.cone(ix.head, [-0.019, 1.613, 0.083], [0.019, 1.613, 0.083], 0.009, 0.009, { k: 0.006 }); c.cone(ix.head, [-0.015, 1.603, 0.08], [0.015, 1.603, 0.08], 0.0085, 0.0085, { k: 0.006 });
    for (const side of [1, -1]) {
      c.cone(ix.head, [side * 0.05, 1.615, -0.002], [side * 0.012, 1.578, 0.062], 0.028, 0.025);
      c.ball(ix.head, [side * 0.012, 1.641, 0.096], 0.009, { k: 0.006 }); c.ball(ix.head, [side * 0.046, 1.656, 0.056], 0.02, { k: 0.024 });
      c.ball(ix.head, [side * 0.031, 1.684, 0.09], 0.0125, { cut: true, k: 0.008 }); c.ball(ix.head, [side * 0.031, 1.6835, 0.0775], 0.0115, { k: 0.003 });
      c.cone(ix.head, [side * 0.02, 1.6905, 0.0845], [side * 0.042, 1.6905, 0.0835], 0.0052, 0.0052, { k: 0.004 });                              // the upper lid
      c.ball(ix.head, [side * 0.086, 1.67, -0.006], 0.031, { s: [0.26, 1, 0.6], turn: [0, side * 0.4, 0], k: 0.006 }); c.ball(ix.head, [side * 0.082, 1.646, -0.002], 0.01, { k: 0.006 });
      c.ball(ix.head, [side * 0.095, 1.672, 0.004], 0.012, { cut: true, k: 0.004 }); }
    c.cone(ix.neck, [0, 1.47, -0.022], [0, 1.59, -0.006], 0.053, 0.049, { k: 0.03 });
    parts.head = await c.build({ pause, relief: hair, rise: 0.008, soft: 0.02, parents }); }
  await pause();
  // ---- hands, every finger on its own two bones
  for (const side of [1, -1]) { const n = side > 0 ? "L" : "R", hand = HAND(side), flat = { s: [0.74, 1, 1], turn: [0, 0, side * OUT] }, c = createSculpt({ voxel: 0.0028, blend: 0.007 });
    c.cone(ix["hand" + n], hand(0, 0.04, 0), hand(0, -0.012, 0), 0.0265, 0.0275, { ...flat, k: 0.012 });
    c.ball(ix["hand" + n], hand(-0.008, -0.045, 0.03), 0.0165, { k: 0.012 }); c.ball(ix["hand" + n], hand(-0.007, -0.052, -0.027), 0.013, { k: 0.012 });
    for (const [name, ky, kz, splay, [l1, l2, l3], r] of FINGERS) { const dy = -Math.cos(splay), dz = Math.sin(splay), tip = (d) => hand(0.002, ky + dy * d, kz + dz * d);
      c.cone(ix["hand" + n], hand(0, -0.012, kz * 0.45), hand(0.002, ky, kz), 0.0128, 0.0118, { k: 0.012 }); c.ball(ix["hand" + n], hand(0.008, ky, kz), 0.0082, { k: 0.006 });
      c.cone(ix[name + "1" + n], tip(0), tip(l1), r, r * 0.92); c.cone(ix[name + "2" + n], tip(l1), tip(l1 + l2), r * 0.9, r * 0.82); c.cone(ix[name + "2" + n], tip(l1 + l2), tip(l1 + l2 + l3), r * 0.8, r * 0.7); }
    c.cone(ix["thumb1" + n], hand(-0.006, -0.024, 0.024), hand(-0.013, -0.06, 0.05), 0.0135, 0.0108); c.cone(ix["thumb2" + n], hand(-0.013, -0.06, 0.05), hand(-0.017, -0.088, 0.061), 0.0102, 0.009);
    c.cone(ix["thumb2" + n], hand(-0.017, -0.088, 0.061), hand(-0.019, -0.11, 0.066), 0.009, 0.0078);
    parts["hand" + n] = await c.build({ soft: 0.006, parents }); }
  await pause();
  // ---- trainers: a thick sole, the upper, the padded collar and the tongue
  for (const side of [1, -1]) { const n = side > 0 ? "L" : "R", x = side * 0.1, foot = ix["foot" + n], c = createSculpt({ voxel: 0.0042, blend: 0.012 });
    c.cone(foot, [x, 0.024, -0.096], [x + side * 0.004, 0.022, 0.142], 0.043, 0.042, { s: [1.04, 0.56, 1], tag: 1, k: 0.006 }); c.ball(foot, [x + side * 0.004, 0.022, 0.088], 0.05, { s: [1.04, 0.46, 1.25], tag: 1, k: 0.008 });
    c.cone(foot, [x, 0.064, -0.07], [x + side * 0.003, 0.056, 0.098], 0.041, 0.039, { s: [1, 0.95, 1] }); c.ball(foot, [x + side * 0.004, 0.05, 0.134], 0.038, { s: [1.12, 0.8, 1], k: 0.014 });
    c.cone(foot, [x, 0.07, -0.036], [x, 0.122, -0.03], 0.043, 0.041); c.ball(foot, [x, 0.118, -0.062], 0.016); c.cone(foot, [x, 0.085, 0.012], [x, 0.128, -0.004], 0.022, 0.02, { s: [1.3, 1, 0.6] });
    parts["shoe" + n] = await c.build({ soft: 0.02, parents, shape: (px, py, pz, d) => Math.max(d, 0.004 - py) }); }
  return parts;
}
let carved = null;

// what each part is made of: [colour A, colour B (aTag 1), weave (per metre, depth), roughness A, B, hair?, skin?]
const WEAR = { top: [[0.082, 0.085, 0.095], [0.06, 0.062, 0.07], 1500, 0.55, 0.93, 0.9, 0, 0], trousers: [[0.028, 0.034, 0.052], [0.028, 0.034, 0.052], 2100, 0.4, 0.86, 0.86, 0, 0],
  head: [[0.36, 0.21, 0.15], [0.022, 0.016, 0.013], 900, 0.15, 0.62, 0.5, 1, 1], hand: [[0.36, 0.21, 0.15], [0.36, 0.21, 0.15], 900, 0.15, 0.62, 0.62, 0, 1], shoe: [[0.045, 0.045, 0.05], [0.62, 0.6, 0.56], 1300, 0.3, 0.62, 0.5, 0, 0] };
const PARS = /* glsl */ `
uniform float uBurn, uBurnLine, uHot, uAsh, uBodyTime, uRim, uFill, uHairy, uSkin; uniform vec3 uRimCol, uKey, uFillFrom, uTintA, uTintB; uniform vec4 uCloth;
varying float vTag, vShade;
float knit(vec3 q) { return sin(q.x) * sin(q.y) * sin(q.z) * .5 + sin(q.x * .5 + q.y * 2.) * .25; }
// a surface that is higher here and lower there, lit as if it really were (no map: the height is worked out where it is needed)
vec3 embossed(vec3 n, float high, float amount) { vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition); float hx = dFdx(high), hy = dFdy(high);
  vec3 r1 = cross(py, n), r2 = cross(n, px); float det = dot(px, r1); vec3 g = sign(det) * (hx * r1 + hy * r2); return normalize(abs(det) * n - amount * g); }
float tagB; float burntAway; vec3 qBody;`;
const COLOR = /* glsl */ `{ tagB = smoothstep(.35, .65, vTag); qBody = vObject;
  float fine = 1. - smoothstep(.6, 1.7, length(fwidth(qBody * uCloth.x)));                      // the weave is too fine to draw from far off
  vec3 tint = mix(uTintA, uTintB, tagB) * (.84 + .32 * vnoise3(qBody * 28.)) * (1. + .16 * knit(qBody * uCloth.x) * fine);
  // the fire climbing it: ragged, running ahead up some folds and lagging in others
  float rag = fbm3(qBody * 7.), line = uBurnLine + (rag - .5) * .55, on = step(.001, uBurn);
  float below = smoothstep(line + .03, line - .05, vWorld.y) * on, age = clamp((line - vWorld.y) / .85, 0., 1.) * below;
  // where it has burnt longest the char has flaked away, and there is nothing behind it but light
  burntAway = step(fbm3(qBody * 23. + 9.), uAsh * (.2 + .8 * age) * 1.05 - .06) * below;
  if (burntAway > .5 && gl_FrontFacing) discard;
  diffuseColor.rgb = mix(tint, vec3(.012, .008, .006), below * .96) * mix(.42, 1., smoothstep(.15, .9, vShade)); }`;
const SURFACE = /* glsl */ `roughnessFactor = mix(uCloth.z, uCloth.w, tagB);`;
const NORMAL = /* glsl */ `{ float fine = 1. - smoothstep(.6, 1.7, length(fwidth(qBody * uCloth.x)));
  float high = knit(qBody * uCloth.x) * fine;
  // hair: every strand runs down from the crown (how fine it is on screen is measured on the place, not on the angle: the angle jumps at the back of the head)
  if (uHairy > .5) { vec2 round_ = qBody.xz + vec2(0., .03); float strands = 1. - smoothstep(.5, 1.5, length(fwidth(qBody)) * 150. / max(length(round_), .02));
    high = mix(high, sin(atan(round_.x, round_.y) * 150. + vnoise3(qBody * 60.) * 9.) * strands, tagB); }
  normal = embossed(normal, high, uCloth.y * .0006 * (1. + 4. * uHairy * tagB)); }`;
const EMISSIVE = /* glsl */ `{ vec3 wn = normalize(normal * mat3(viewMatrix)), eye = normalize(vViewPosition); float facing = clamp(dot(normal, eye), 0., 1.), hollow = mix(.42, 1., smoothstep(.15, .9, vShade));
  float rag = fbm3(qBody * 7.), line = uBurnLine + (rag - .5) * .55, on = step(.001, uBurn);
  float below = smoothstep(line + .03, line - .05, vWorld.y) * on, age = clamp((line - vWorld.y) / .85, 0., 1.) * below;
  if (!gl_FrontFacing) { totalEmissiveRadiance += vec3(3.4, 1.5, .42) * (1.2 + uHot); diffuseColor.rgb = vec3(0.); }
  else {
    // the forest burning behind the camera and all round: a low warm light, from one side more than the other, in which every fold can be read
    totalEmissiveRadiance += diffuseColor.rgb * (firelight(vWorld) + vec3(.95, .36, .13) * uFill * (.16 + .84 * pow(max(dot(wn, uFillFrom) * .6 + .4, 0.), 1.6)));
    // light from where the amount burns catches every edge turned towards it — a thin line of it; cloth holds a little of it further round
    float fres = pow(1. - facing, 4.2), toward = smoothstep(-.55, .45, dot(wn, uKey));
    totalEmissiveRadiance += uRimCol * (fres + .05 * pow(1. - facing, 1.5) * (1. - uSkin)) * uRim * (.3 + .7 * toward) * hollow * (1. + below * 1.5);
    #if NUM_DIR_LIGHTS > 0
    { vec3 L = directionalLights[0].direction, sun = directionalLights[0].color;
      // each hair throws its own thin highlight
      vec3 upv = normalize(viewMatrix[1].xyz), strand = normalize(upv - normal * dot(upv, normal)), H = normalize(L + eye); float across = sqrt(max(0., 1. - pow(dot(strand, H), 2.)));
      totalEmissiveRadiance += sun * pow(across, 46.) * .12 * uHairy * tagB * hollow;
      // ears and fingers let the fire through
      totalEmissiveRadiance += vec3(1., .2, .06) * sun * pow(max(dot(eye, -L), 0.), 3.) * (1. - facing) * .5 * uSkin * (1. - tagB); }
    #endif
    // what the fire has done: char split by veins of ember that widen with time, the line that is burning now, the heat ahead of it
    float veins = smoothstep(.055, .0, abs(fbm3(qBody * 14.) - .5)) + smoothstep(.04, .0, abs(fbm3(qBody * 31. + 4.) - .5)) * .6;
    float beat = .74 + .26 * sin(uBodyTime * 5. + rag * 40.);
    totalEmissiveRadiance += vec3(3., .62, .06) * (veins * (.5 + 1.6 * age) + age * age * .7) * below * beat;
    totalEmissiveRadiance += vec3(3.4, 1.5, .4) * exp(-abs(vWorld.y - line) * 36.) * on * (.6 + .4 * vnoise3(qBody * 40. + uBodyTime));
    totalEmissiveRadiance += vec3(1.2, .22, .02) * smoothstep(line + .3, line, vWorld.y) * (1. - below) * on * .45;
    totalEmissiveRadiance += vec3(3., 1.5, .6) * uHot * (.3 + .7 * veins + age);
  } }`;

/**
 * `air` is the scene's air; `light` (optional) the scene's fires: `{ uniforms, pars }` where `pars` declares
 * `vec3 firelight(vec3 world)`. Returns `{ group, pose(state), firstPerson(on), uniforms, anchors, dispose }`.
 * The group stands on its feet at its origin, facing +z.
 * Uniforms: uBurn (0–1, it has caught), uBurnLine (world height the fire has climbed to), uAsh (0–1, how much of what has
 * burnt has fallen away), uHot (white heat), uBodyTime, uRim (light on its edges), uFill (low light from all round), uKey (towards the fire it faces).
 */
export async function createRunner({ air, light = null, pause = async () => {} }) {
  const group = new THREE.Group(), geometries = [], materials = [];
  const uniforms = { uBurn: { value: 0 }, uBurnLine: { value: -100 }, uHot: { value: 0 }, uAsh: { value: 0 }, uBodyTime: { value: 0 }, uRim: { value: 0.6 }, uFill: { value: 0.3 }, uRimCol: { value: new THREE.Vector3(1.6, 0.34, 0.05) }, uKey: { value: new THREE.Vector3(0, 0.2, -1).normalize() }, uFillFrom: { value: new THREE.Vector3(0.5, 0.45, 0.74).normalize() } };
  carved ??= await carve(pause);
  const rig = createRig(group), B = rig.named;
  for (const [name, parent, at, rest, order] of plan()) rig.bone(name, parent, at, rest, order);
  const skeleton = rig.skeleton(), meshes = {};
  // The camera of the sequence starts inside his head and backs out of it. Whatever of him is within a hand's breadth of the
  // lens is not drawn, and over the next half metre he thickens grain by grain; and from that close his inside is not drawn
  // at all (it is lit, for the light that shows through him when he burns). Nothing of it is seen, and nothing pops.
  const NEARBY = /* glsl */ `{ float away = length(vViewPosition); if ((!gl_FrontFacing && away < 1.4) || smoothstep(.42, .95, away) < fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))))) discard; }`;
  const make = ([a, b, weave, depth, roughA, roughB, hairy, skin]) => { const m = inject(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, envMapIntensity: 0.35, side: THREE.DoubleSide, shadowSide: THREE.FrontSide }), { air,
      uniforms: { ...uniforms, ...(light ? light.uniforms : {}), uTintA: { value: new THREE.Vector3(...a) }, uTintB: { value: new THREE.Vector3(...b) }, uCloth: { value: new THREE.Vector4(weave, depth, roughA, roughB) }, uHairy: { value: hairy }, uSkin: { value: skin } },
      vertexPars: `attribute float aTag, aShade; varying float vTag, vShade;`, vertex: `vTag = aTag; vShade = aShade;`,
      fragmentPars: NOISE + (light ? light.pars : `vec3 firelight(vec3 w) { return vec3(0.); }`) + PARS, color: NEARBY + COLOR, surface: SURFACE, normal: NORMAL, emissive: EMISSIVE });
    m.customProgramCacheKey = () => "rf-runner-" + (light ? "lit" : "bare"); materials.push(m); return m; };   // (one program for every part: only their colours differ)
  for (const [part, wear] of [["top", WEAR.top], ["trousers", WEAR.trousers], ["head", WEAR.head], ["handL", WEAR.hand], ["handR", WEAR.hand], ["shoeL", WEAR.shoe], ["shoeR", WEAR.shoe]]) {
    const geometry = sculptGeometry(carved[part]); geometries.push(geometry); meshes[part] = rig.skin(skeleton, geometry, make(wear)); }
  const sides = [1, -1].map((side) => { const n = side > 0 ? "L" : "R"; return { side, arm: B["arm" + n], forearm: B["forearm" + n], hand: B["hand" + n], thumb: B["thumb1" + n], thigh: B["thigh" + n], shin: B["shin" + n], foot: B["foot" + n],
    fingers: FINGERS.map(([name], k) => [B[name + "1" + n], B[name + "2" + n], k]) }; });
  // where fire can be hung on it (in the group's own space, for a figure with its arms open)
  const anchors = [[0.1, 0.05, 0], [-0.1, 0.05, 0], [0.1, 0.5, 0], [-0.1, 0.5, 0], [0, 0.95, 0], [0, 1.25, 0], [0.24, 1.42, 0], [-0.24, 1.42, 0], [0.56, 1.34, 0.06], [-0.56, 1.34, 0.06], [0, 1.72, 0]];

  /**
   * `phase` the stride (one unit = two steps) and `run` 0–1 how hard; `crouch` 0–1 bent over, hands towards the knees;
   * `arch` 0–1 the back and head thrown back to look up; `open` 0–1 the arms lifting out from the sides, palms turning to
   * the fire, fingers spreading; `float` 0–1 the legs hanging, the feet pointing down; `breath` a phase (one unit = one
   * breath); `brace` 0–1 an arm thrown up before the face.
   */
  function pose({ phase = 0, run = 0, crouch = 0, arch = 0, open = 0, float = 0, breath = 0, brace = 0, sway = 0 }) {
    const a = phase * TAU, br = Math.sin(breath * TAU), still = 1 - run, stood = still * (1 - float) * (1 - crouch);      // nobody stands square: the weight is on one leg
    B.hips.position.set(0.012 * stood, HIPS[1] + run * 0.04 * Math.sin(2 * a + 0.6) - crouch * 0.13 - 0.004 * stood, 0);
    B.hips.rotation.set(0, 0.05 * stood, sway * 0.03 - 0.03 * stood);
    B.spine.rotation.set(run * 0.1 + crouch * 0.42 - arch * 0.09 + br * 0.008 * still, run * 0.08 * Math.sin(a), 0.026 * stood);
    B.chest.rotation.set(run * 0.1 + crouch * 0.4 - arch * 0.13 - open * 0.1 + br * 0.014 * still, run * 0.08 * Math.sin(a) - 0.03 * stood, 0.018 * stood);
    B.chest.position.y = B.chest.userData.home.y + br * 0.003 * still;
    B.neck.rotation.set(-arch * 0.28 - crouch * 0.15 + br * 0.006, 0.04 * stood, 0);
    B.head.rotation.set(-arch * 0.34 - crouch * 0.15 - open * 0.1, 0.05 * stood, 0.02 * stood);
    for (const L of sides) { const ph = a + (L.side > 0 ? 0 : Math.PI), sw = Math.sin(ph), odd = L.side > 0 ? 0 : 1;
      const hip = run * (-0.22 - 0.78 * sw) - crouch * 0.5 + float * (0.06 + odd * 0.15) + stood * (odd ? -0.06 : 0.02);
      const knee = run * (0.32 + 1.3 * Math.max(0, Math.sin(ph - 1.0))) + crouch * 0.6 + float * (0.12 + odd * 0.3) + stood * (odd ? 0.13 : 0.02);
      L.thigh.rotation.set(hip, L.side * (0.07 + 0.05 * odd) * stood, L.side * (0.03 + float * 0.025) + 0.03 * stood);
      L.shin.rotation.x = knee;
      L.foot.rotation.x = -run * 0.18 * sw + float * (0.75 + odd * 0.12) - crouch * 0.1 - (hip + knee) * stood;      // (a foot that is stood on lies flat)
    }
    // (an arm swings against the leg of its own side)
    for (const A of sides) { const ph = a + (A.side > 0 ? 0 : Math.PI), sw = Math.sin(ph), lead = A.side > 0 ? 1 : 0, odd = 1 - lead;
      A.arm.rotation.set(run * 0.95 * sw * (1 - brace * lead) - crouch * 0.55 + still * (0.05 + 0.03 * odd) - open * 0.2 - brace * lead * 1.9 + br * 0.01 * still,
        A.side * (open * 1.1 - still * (1 - open) * 0.12), A.side * (0.1 + open * (1.16 + 0.05 * odd) + run * 0.1 + crouch * 0.12 + 0.03 * odd * stood));
      A.forearm.rotation.set(-(run * (1.5 + 0.22 * sw) * (1 - brace * lead) + still * (0.2 + 0.07 * odd) + open * 0.26 + crouch * 0.2 + brace * lead * 1.3), A.side * still * (1 - open) * 0.3, 0);
      A.hand.rotation.set(0, 0, A.side * (0.05 + open * 0.3));
      const loose = lerp(0.42, 0.06, open) + run * 0.5 + crouch * 0.2;
      for (const [first, second, k] of A.fingers) { first.rotation.set(open * (k - 1.4) * 0.11, 0, -A.side * loose * (0.8 + k * 0.12)); second.rotation.z = -A.side * loose * (1.15 + k * 0.1); }
      A.thumb.rotation.set(-open * 0.25, A.side * (0.25 - open * 0.3), -A.side * loose * 0.2);
    }
  }
  pose({});
  return { group, pose, uniforms, anchors, skeleton, vertices: Object.values(carved).reduce((a, p) => a + p.vertices, 0),
    /** Through the eyes: the head is not drawn (the camera sits where it is). */
    firstPerson(on) { meshes.head.visible = !on; },
    dispose() { for (const g of geometries) g.dispose(); for (const m of materials) { m.userData.depthMaterial?.dispose?.(); m.dispose(); } skeleton.dispose(); } };
}
