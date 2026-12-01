// The boat: a clinker-built rowing skiff, about 4.9 m, bow towards -z. Overlapping strakes on steamed
// ribs, a varnished mahogany interior, white enamel outside, floorboards, thwarts, gunwales, a keel
// and stem. The same few formulas shape the planking here and cut the sea out of the hull.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { lerp, smooth } from "./base";
import { bake } from "./bake";
import { surfaceMaterial } from "./materials";

export const HULL = { L0: 2.3, L1: -2.6, beam: 0.8, floor: -0.075 };
const LEN = HULL.L0 - HULL.L1;
export const hullBeam = (u) => HULL.beam * Math.pow(Math.max(1 - Math.pow(Math.max(u, 0), 2.5), 0), 0.62) * (0.8 + 0.2 * Math.min(1, Math.max(u, 0) * 4));
export const hullSheer = (u) => 0.43 + 0.36 * Math.pow(u, 2.6) + 0.05 * Math.pow(1 - u, 3);
export const hullKeel = (u) => -0.2 + 0.36 * Math.pow(smooth(0.72, 1, u), 1.5) + 0.03 * Math.pow(1 - u, 4);
/** Half the width of the hull at station `u` (0 transom … 1 stem) and height `y`. */
export function hullHalf(u, y) {
  const k = hullKeel(u), t = Math.min(1, Math.max(0, (y - k) / (hullSheer(u) - k))), c = Math.pow(1 - t, 1 / 1.35);
  return hullBeam(u) * Math.pow(Math.max(1 - c * c, 0), 0.39);
}
export const stationOf = (z) => (HULL.L0 - z) / LEN;
export const HULL_GLSL = /* glsl */ `
float hullBeam(float u) { u = clamp(u, 0., 1.); return ${HULL.beam.toFixed(3)} * pow(max(1. - pow(u, 2.5), 0.), .62) * (.8 + .2 * min(1., u * 4.)); }
float hullHalf(float u, float y) { u = clamp(u, 0., 1.);
  float k = -.2 + .36 * pow(smoothstep(.72, 1., u), 1.5) + .03 * pow(1. - u, 4.), sh = .43 + .36 * pow(u, 2.6) + .05 * pow(1. - u, 3.);
  float t = clamp((y - k) / (sh - k), 0., 1.), c = pow(1. - t, 1. / 1.35);
  return hullBeam(u) * pow(max(1. - c * c, 0.), .39); }`;
// the stem leans forward and the transom aft, above the waterline only (the sea's cut-out stays exact)
const rake = (u, y) => (-0.3 * Math.pow(u, 5) + 0.1 * Math.pow(1 - u, 6)) * Math.max(0, y - 0.1) / 0.7;
/** A point of the planking: station u, girth s (0 keel … 1 sheer), starboard side. */
function skin(u, s, out = [0, 0, 0]) {
  const a = s * Math.PI / 2, k = hullKeel(u), y = k + (hullSheer(u) - k) * (1 - Math.pow(Math.cos(a), 1.35));
  out[0] = hullBeam(u) * Math.pow(Math.sin(a), 0.78); out[1] = y; out[2] = lerp(HULL.L0, HULL.L1, u) + rake(u, y);
  return out;
}
// outward direction of the planking in its own cross-section
function outward(u, s, out = [0, 0]) {
  const e = 0.004, a = skin(u, Math.max(0, s - e)), ax = a[0], ay = a[1], b = skin(u, Math.min(1, s + e)), dx = b[0] - ax, dy = b[1] - ay, l = Math.hypot(dx, dy) || 1;
  out[0] = dy / l; out[1] = -dx / l; return out;
}

// ------------------------------------------------------------------------------------------------ geometry helpers
/** A sheet of nu × nv cells; `at(i, j)` gives [x, y, z, u, v]. Faces look along d/du × d/dv (the other way when `flip`). */
function sheet(nu, nv, at, flip = false) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) { const p = at(i, j); pos.push(p[0], p[1], p[2]); uv.push(p[3], p[4]); }
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = i * (nv + 1) + j, b = a + nv + 1; if (flip) idx.push(a, a + 1, b, b, a + 1, b + 1); else idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const mirrorX = (at) => (i, j) => { const p = at(i, j); return [-p[0], p[1], p[2], p[3], p[4]]; };
export function merge(list) { const flat = list.map((x) => (x.index ? x.toNonIndexed() : x)), g = mergeGeometries(flat, false); for (const x of [...list, ...flat]) x.dispose(); return g; }
/** Wood grain runs along the longest side of a box: uv in metres / tile. */
export function plank(w, h, d, { tile = 1.2, radius = 0.006, shift = 0 } = {}) {
  const g = new RoundedBoxGeometry(w, h, d, 2, Math.min(radius, Math.min(w, h, d) * 0.45)), p = g.getAttribute("position"), n = g.getAttribute("normal"), uv = g.getAttribute("uv");
  const dims = [w, h, d], long = dims.indexOf(Math.max(w, h, d));
  for (let i = 0; i < p.count; i++) {
    const c = [p.getX(i), p.getY(i), p.getZ(i)], nn = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))], face = nn.indexOf(Math.max(...nn));
    const axes = [0, 1, 2].filter((a) => a !== face), along = axes.includes(long) ? long : axes[0], across = axes.find((a) => a !== along);
    uv.setXY(i, c[along] / tile + shift, c[across] / tile + shift * 0.37 + (face === long ? 0.5 : 0));
  }
  return g;
}
export const moved = (g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1))); return g; };
/** A profile [[side, up], …] carried along `path(k)` → { p: [x, y, z] } for k in 0…1; `frame(k)` gives the two axes of the profile. */
export function sweep(n, path, profile, { tile = 1.2, closed = true, flip = false, vScale = 1 } = {}) {
  const m = closed ? profile.length : profile.length - 1; let run = 0, last = null; const rows = [];
  for (let i = 0; i <= n; i++) { const f = path(i / n); if (last) run += Math.hypot(f.p[0] - last[0], f.p[1] - last[1], f.p[2] - last[2]); last = f.p; rows.push({ f, run }); }
  let girth = 0; const gir = [0]; for (let j = 0; j < m; j++) { const a = profile[j], b = profile[(j + 1) % profile.length]; girth += Math.hypot(b[0] - a[0], b[1] - a[1]); gir.push(girth); }
  return sheet(n, m, (i, j) => { const { f, run: r } = rows[i], q = profile[j % profile.length];
    return [f.p[0] + f.a[0] * q[0] + f.b[0] * q[1], f.p[1] + f.a[1] * q[0] + f.b[1] * q[1], f.p[2] + f.a[2] * q[0] + f.b[2] * q[1], r / tile, gir[j] / tile * vScale]; }, flip);
}

// ------------------------------------------------------------------------------------------------ surfaces
const v3 = (c) => `vec3(${c.map((x) => x.toFixed(3)).join(", ")})`;
/** Boards side by side along x: grain, pores, seams, wear. `paint` covers them with chipped enamel. */
const boards = ({ rows = 6, dark, light, gap = 0.03, glossy = 0.2, worn = 0.55, wear = 0.5, paint = null, grime = 0.5 }) => /* glsl */ `
Surface surface(vec2 uv) {
  float rows = ${rows.toFixed(1)}, row = floor(uv.y * rows), fy = fract(uv.y * rows), id = ph21(vec2(row, 3.), vec2(rows, 16.));
  float edge = min(fy, 1. - fy), seam = smoothstep(0., ${gap.toFixed(3)}, edge);
  float warp = pfbm3(vec2(uv.x * 3. + id * 3., uv.y * rows), vec2(3., rows));
  float grain = pridge(vec2(uv.x * 2. + id * 7., uv.y * rows * 3. + id * 11. + warp * 2.4), vec2(2., rows * 3.));
  float fibre = pfbm(uv * vec2(12., 150.) + vec2(id * 5., 0.), vec2(12., 150.)), pores = smoothstep(.56, .82, pnoise(uv * vec2(30., 260.), vec2(30., 260.)));
  float blot = pfbm(uv * vec2(5., 8.) + 2.3, vec2(5., 8.)), scuff = smoothstep(.5, .75, blot) * ${wear.toFixed(2)};
  float scratch = smoothstep(.93, .99, pnoise(uv * vec2(9., 150.) + vec2(blot * 2., 0.), vec2(9., 150.))) * .6;
  vec3 wood = mix(${v3(dark)}, ${v3(light)}, clamp(grain * .62 + (id - .5) * .5 + fibre * .34 - pores * .12, 0., 1.));
  wood = mix(wood, wood * 1.25 + vec3(.05, .045, .04), scuff * .6);
  float h = seam * (.72 + grain * .09 + fibre * .05 - pores * .03 - scratch * .04);
  float rough = mix(${glossy.toFixed(2)}, ${worn.toFixed(2)}, clamp(scuff + scratch + pores * .25, 0., 1.)) + (fibre - .5) * .06;
  vec3 col = wood;
  ${paint ? `
  float chip = smoothstep(.62, .7, pfbm(uv * vec2(9., 22.) + 5.1, vec2(9., 22.)) + smoothstep(.2, .0, edge) * .2 - .04);
  float brush = pfbm(uv * vec2(8., 120.), vec2(8., 120.)), stain = pfbm(uv * vec2(30., 3.) + 1.7, vec2(30., 3.));
  vec3 enamel = ${v3(paint)} * (.9 + .1 * brush); enamel = mix(enamel, enamel * vec3(.62, .58, .5), smoothstep(.45, .8, stain) * smoothstep(.75, .1, fy) * .55);
  col = mix(enamel, mix(wood * .8, vec3(.42, .4, .36), .35), chip);
  h = seam * (.72 + mix(.06 + brush * .03, grain * .08 - .03, chip));
  rough = mix(.2 + brush * .1 + smoothstep(.5, .85, stain) * .2, .7, chip);` : ""}
  col *= mix(1. - ${grime.toFixed(2)}, 1., smoothstep(0., .2, edge));
  col = mix(vec3(.012, .008, .006), col, smoothstep(0., ${(gap * 0.5).toFixed(3)}, edge));
  return Surface(clamp(h, 0., 1.), col, clamp(mix(.9, rough, seam), .05, 1.), 0., 0., (1. - seam) * .85);
}`;
const MAHOGANY = boards({ rows: 6, dark: [0.085, 0.026, 0.012], light: [0.36, 0.13, 0.045], glossy: 0.16, worn: 0.5, wear: 0.45 });
const TEAK = boards({ rows: 4, dark: [0.12, 0.075, 0.04], light: [0.4, 0.28, 0.16], gap: 0.022, glossy: 0.42, worn: 0.8, wear: 0.9, grime: 0.6 });
const ENAMEL = boards({ rows: 6, dark: [0.1, 0.05, 0.03], light: [0.3, 0.17, 0.09], paint: [0.8, 0.78, 0.73], gap: 0.02, grime: 0.35 });

/**
 * The boat without its fittings. Returns a group (origin at the waterline amidships), the texture sets and
 * the materials, so the fittings in boat-props can be made of the same wood.
 */
export function createHull(film, air) {
  const sets = { mahogany: bake(film, MAHOGANY, { relief: 0.75 }), teak: bake(film, TEAK, { relief: 1.6 }), enamel: bake(film, ENAMEL, { relief: 1.1 }) };
  const varnish = { clearcoat: 1, clearcoatRoughness: 0.22 };
  const mat = {
    inside: surfaceMaterial(sets.mahogany, { air, side: THREE.BackSide, physical: varnish, envMapIntensity: 1 }),
    outside: surfaceMaterial(sets.enamel, { air, physical: { clearcoat: 0.6, clearcoatRoughness: 0.2 } }),
    mahogany: surfaceMaterial(sets.mahogany, { air, physical: varnish }),
    teak: surfaceMaterial(sets.teak, { air }),
    // where people sit the varnish has gone dull: a soft sheen instead of a mirror
    seat: surfaceMaterial(sets.mahogany, { air, roughness: 2.2, physical: { clearcoat: 0.3, clearcoatRoughness: 0.6 } }),
  };
  const group = new THREE.Group(), TILE = 2.2;
  const add = (geometry, material, { cast = true, receive = true } = {}) => { const m = new THREE.Mesh(geometry, material); m.castShadow = cast; m.receiveShadow = receive; group.add(m); return m; };

  // ---- planking: seven strakes a side, each lapping over the one below it
  const NS = 7, NU = 96, LAP = 0.013, bound = (j) => Math.pow(j / NS, 0.92), parts = [], tmp = [0, 0, 0], nrm = [0, 0];
  const strakePoint = (u, s, off, row, tau) => { skin(u, s, tmp); outward(u, s, nrm); const o = off * (1 - smooth(0.9, 1, u));
    return [tmp[0] + nrm[0] * o, tmp[1] + nrm[1] * o, tmp[2], (HULL.L0 - tmp[2]) / TILE, (row + tau) / 6]; };
  for (const side of [1, -1]) {
    const wrap = side > 0 ? (at) => at : mirrorX;
    for (let j = 0; j < NS; j++) {
      const s0 = bound(j), s1 = bound(j + 1);
      parts.push(sheet(NU, 4, wrap((i, k) => { const tau = k / 4; return strakePoint(i / NU, lerp(s0, s1, tau), LAP * (1 - tau), j, 0.04 + tau * 0.92); }), side < 0));
      // the lap: the lower edge of the strake above stands proud of this one
      if (j < NS - 1) parts.push(sheet(NU, 1, wrap((i, k) => strakePoint(i / NU, s1, k ? LAP : 0, j + 1, k ? 0.04 : 0.0)), side < 0));
    }
  }
  const planking = merge(parts);
  add(planking, mat.outside); add(planking, mat.inside, { cast: false });

  // ---- transom
  { const NA = 14, NX = 10, at = (i, j) => { const s = j / NA, p = skin(0, s), x = p[0] * (i / NX * 2 - 1); return [x, p[1], p[2], x / 1.1 + 0.5, p[1] / 1.1 + 0.3]; };
    const g = sheet(NX, NA, at, true); add(g, mat.mahogany, { cast: true }); const inner = g.clone(); inner.index.array.reverse(); inner.computeVertexNormals(); inner.translate(0, 0, -0.022); add(inner, mat.mahogany, { cast: false }); }

  // ---- ribs, steamed to the shape of the planking
  { const ribs = [], W = 0.011, T = 0.019, NR = 22;
    for (let r = 0; r < 15; r++) { const u = 0.055 + r * 0.0605;
      for (const side of [1, -1]) {
        const corner = (s, inset, dz) => { skin(u, s, tmp); outward(u, s, nrm); return [side * (tmp[0] - nrm[0] * inset), tmp[1] - nrm[1] * inset, tmp[2] + dz]; };
        const strip = (a, b, flip) => ribs.push(sheet(NR, 1, (i, k) => { const s = 0.03 + (i / NR) * 0.965, c = corner(s, k ? b[0] : a[0], k ? b[1] : a[1]); return [c[0], c[1], c[2], s * 1.1 + r * 0.31, k * 0.03 + r * 0.17]; }, flip !== (side < 0)));
        strip([0.0, W], [T, W], false); strip([T, W], [T, -W], false); strip([T, -W], [0.0, -W], false);
      } }
    add(merge(ribs), mat.mahogany, { cast: false }); }

  // ---- gunwales: a rail capping the sheer on each side, and a rubbing strake under it
  { const rails = [];
    const railProfile = [[-0.036, -0.038], [-0.036, 0.006], [-0.03, 0.014], [-0.012, 0.018], [0.012, 0.018], [0.03, 0.014], [0.036, 0.004], [0.036, -0.03], [0.03, -0.038]];
    const rubProfile = [[0.002, -0.014], [0.012, -0.012], [0.019, 0], [0.012, 0.012], [0.002, 0.014]];
    for (const side of [1, -1]) {
      // the rail lies level, square to the sheer line; the rubbing strake follows the flare of the planking
      const rail = (k) => { const u = k * 0.995, p = skin(u, 1), q = skin(Math.min(1, u + 0.004), 1), tx = q[0] - p[0], tz = q[2] - p[2], l = Math.hypot(tx, tz) || 1;
        return { p: [side * p[0], p[1], p[2]], a: [side * -tz / l, 0, tx / l], b: [0, 1, 0] }; };
      const rub = (k) => { const u = k * 0.97, p = skin(u, 0.845), n = outward(u, 0.845); return { p: [side * p[0], p[1], p[2]], a: [side * n[0], n[1], 0], b: [-side * n[1], n[0], 0] }; };
      rails.push(sweep(110, rail, railProfile, { tile: TILE, flip: side > 0 }));
      rails.push(sweep(90, rub, rubProfile, { tile: TILE, closed: false, flip: side < 0 }));
    }
    add(merge(rails), mat.mahogany); }

  // ---- keel and stem: one timber from the transom along the bottom and up the bow
  { const pts = []; for (let i = 0; i <= 60; i++) { const u = i / 60; pts.push([0, hullKeel(u), lerp(HULL.L0, HULL.L1, u) + rake(u, hullKeel(u))]); }
    for (let i = 1; i <= 24; i++) { const p = skin(1, i / 24); pts.push([0, p[1], p[2]]); }
    pts.push([0, pts[pts.length - 1][1] + 0.07, pts[pts.length - 1][2] - 0.012]);
    const path = (k) => { const x = k * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(x)), fr = x - i, a = pts[i], b = pts[i + 1], p = [0, lerp(a[1], b[1], fr), lerp(a[2], b[2], fr)];
      const ty = b[1] - a[1], tz = b[2] - a[2], l = Math.hypot(ty, tz) || 1; return { p, a: [1, 0, 0], b: [0, -tz / l, ty / l] }; };
    add(sweep(pts.length * 2, path, [[-0.022, 0.01], [-0.022, -0.045], [-0.012, -0.058], [0.012, -0.058], [0.022, -0.045], [0.022, 0.01]], { tile: TILE, closed: false }), mat.mahogany);
    // the keelson inside
    add(moved(plank(0.09, 0.035, 3.6, { tile: TILE }), 0, -0.172, 0.1), mat.mahogany, { cast: false }); }

  // ---- floorboards: five boards with gaps, resting on the ribs
  { const list = [], y = HULL.floor - 0.011;
    for (let k = -2; k <= 2; k++) { const x = k * 0.172, reach = Math.abs(x) + 0.082; let z0 = null, z1 = null;
      for (let i = 0; i <= 400; i++) { const z = lerp(2.2, -2.1, i / 400), ok = hullHalf(stationOf(z), HULL.floor - 0.03) > reach + 0.012; if (ok && z0 === null) z0 = z; if (ok) z1 = z; }
      if (z0 === null) continue; z0 = Math.min(z0, 2.12); z1 = Math.max(z1, -1.85);
      list.push(moved(plank(0.154, 0.022, z0 - z1, { tile: 1.3, shift: k * 0.29 + 0.4, radius: 0.004 }), x, y, (z0 + z1) / 2)); }
    add(merge(list), mat.teak); }

  // ---- seats: thwarts amidships and forward, the stern sheets you wake up on, a breasthook at the bow
  { const list = [];
    const thwart = (z, y, depth) => { const w = 2 * hullHalf(stationOf(z), y) - 0.03; list.push(moved(plank(w, 0.034, depth, { tile: 1.1, shift: z }), 0, y, z));
      for (const side of [-1, 1]) list.push(moved(plank(0.2, 0.03, 0.05, { tile: 1.1, shift: z + side }), side * (w / 2 - 0.085), y - 0.07, z, 0, 0, side * 0.62)); };
    thwart(-0.18, 0.3, 0.25); thwart(-1.42, 0.34, 0.2);
    // a plate fitted to the planking between two stations
    const plate = (zA, zB, yOf, thick, inset, n = 14) => {
      const top = (i, j) => { const z = lerp(zA, zB, i / n), y = yOf(z), w = Math.max(0.004, hullHalf(stationOf(z), y) - inset), x = w * (j * 2 - 1); return [x, y, z, (zA - z) / 1.1, x / 1.1 + 0.5]; };
      list.push(sheet(n, 1, top, true));
      list.push(sheet(n, 1, (i, j) => { const p = top(i, j); return [p[0], p[1] - thick, p[2], p[3], p[4] + 0.31]; }, false));
      for (const z of [zA, zB]) { const y = yOf(z), w = Math.max(0.004, hullHalf(stationOf(z), y) - inset); list.push(sheet(1, 1, (i, j) => [w * (i * 2 - 1), y - thick * j, z, i * w * 2 / 1.1, j * thick / 1.1 + 0.7], z === zA)); }
    };
    plate(2.26, 1.5, () => 0.25, 0.034, 0.014);
    plate(-2.02, -2.5, (z) => hullSheer(stationOf(z)) - 0.05, 0.03, 0.02, 10);
    add(merge(list), mat.seat); }

  return { group, sets, mat, skin, dispose() { for (const s of Object.values(sets)) s.dispose(); } };
}
