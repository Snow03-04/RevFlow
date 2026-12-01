// The golden city as geometry. Every building is modelled once, by rule, into a handful of merged
// meshes (one per material and district): shafts with setbacks, piers and fins, ledges, crowns,
// spires, domes, bridges. Façade faces carry their bays and storeys in the uv (one unit = one
// module of the façade texture), a tint (the alloy of that building) and four numbers the façade
// shader reads (seed, share of lit rooms, darkness of the glass, spare).
import * as THREE from "three";
import { rng, lerp } from "./base";

export const MAT = { curtain: 0, deco: 1, ribbon: 2, shop: 3, gold: 4, ornament: 5, roof: 6, road: 7, paving: 8, marble: 9 };
export const LEVEL = 1, WATER = 0.2, AVE = 56;
export const BX = 112, SX = 26, BZ = 128, SZ = 26;                 // a block and the street beside it
export const PLAZA = { x: 319, z0: -616, z1: 0, pool: [-250, -588, 250, -34] };
const TAU = Math.PI * 2;

class Buf {
  constructor(mat) { this.mat = mat; this.cap = 1024; this.n = 0; this.ni = 0; this.alloc(); }
  alloc() {
    const c = this.cap, grow = (old, T, k) => { const a = new T(c * k); if (old) a.set(old); return a; };
    this.pos = grow(this.pos, Float32Array, 3); this.nrm = grow(this.nrm, Int8Array, 3); this.uv = grow(this.uv, Float32Array, 2);
    this.col = grow(this.col, Uint8Array, 3); this.par = grow(this.par, Uint8Array, 4); this.idx = grow(this.idx, Uint32Array, 3);
  }
  need(v) { if (this.n + v > this.cap) { while (this.n + v > this.cap) this.cap *= 2; this.alloc(); } }
}

/** Collects quads into buffers per material and district. Geometry is given around a local origin with a turn about the vertical. */
export function createMesher(chunk = 1500) {
  const bufs = new Map(), solids = [];
  let ox = 0, oz = 0, cs = 1, sn = 0, yaw = 0, key = "0", tr = 255, tg = 255, tb = 255, p0 = 0, p1 = 0, p2 = 0, p3 = 0;
  const get = (mat, v) => { const k = mat + "|" + key; let b = bufs.get(k); if (!b) { b = new Buf(mat); bufs.set(k, b); } b.need(v); return b; };
  const V = (b, x, y, z, nx, ny, nz, u, v) => {
    const i = b.n++, i3 = i * 3, i4 = i * 4;
    b.pos[i3] = ox + x * cs + z * sn; b.pos[i3 + 1] = y; b.pos[i3 + 2] = oz - x * sn + z * cs;
    b.nrm[i3] = Math.round((nx * cs + nz * sn) * 127); b.nrm[i3 + 1] = Math.round(ny * 127); b.nrm[i3 + 2] = Math.round((-nx * sn + nz * cs) * 127);
    b.uv[i * 2] = u; b.uv[i * 2 + 1] = v; b.col[i3] = tr; b.col[i3 + 1] = tg; b.col[i3 + 2] = tb;
    b.par[i4] = p0; b.par[i4 + 1] = p1; b.par[i4 + 2] = p2; b.par[i4 + 3] = p3;
  };
  const Q = (b, base) => { const i = b.ni; b.idx[i] = base; b.idx[i + 1] = base + 1; b.idx[i + 2] = base + 2; b.idx[i + 3] = base; b.idx[i + 4] = base + 2; b.idx[i + 5] = base + 3; b.ni += 6; };
  const M = {
    solids,
    begin(x, z, a = 0) { ox = x; oz = z; yaw = a; cs = Math.cos(a); sn = Math.sin(a); key = Math.floor(x / chunk) + "," + Math.floor(z / chunk); return M; },
    group(k) { ox = 0; oz = 0; yaw = 0; cs = 1; sn = 0; key = k; return M; },
    tint(c) { tr = c[0]; tg = c[1]; tb = c[2]; return M; },
    glow(v) { p3 = Math.round(v * 255); return M; },
    par(a, b = 0, c = 0, d = 0) { p0 = Math.round(a * 255); p1 = Math.round(b * 255); p2 = Math.round(c * 255); p3 = Math.round(d * 255); return M; },
    world(x, z) { return [ox + x * cs + z * sn, oz - x * sn + z * cs]; },
    /** Any four corners, counter-clockwise seen from outside; uv per corner. */
    quad(mat, a, b_, c, d, ua, ub, uc, ud) {
      const b = get(mat, 4), base = b.n;
      const ex = b_[0] - a[0], ey = b_[1] - a[1], ez = b_[2] - a[2], fx = d[0] - a[0], fy = d[1] - a[1], fz = d[2] - a[2];
      let nx = ey * fz - ez * fy, ny = ez * fx - ex * fz, nz = ex * fy - ey * fx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      V(b, a[0], a[1], a[2], nx, ny, nz, ua[0], ua[1]); V(b, b_[0], b_[1], b_[2], nx, ny, nz, ub[0], ub[1]);
      V(b, c[0], c[1], c[2], nx, ny, nz, uc[0], uc[1]); V(b, d[0], d[1], d[2], nx, ny, nz, ud[0], ud[1]); Q(b, base);
    },
    /** A wall from A to B (its outside is on the right hand of that walk, seen from above with +z towards the viewer). */
    wall(mat, ax, az, bx, bz, y0, y1, u0, u1, v0, v1) {
      const b = get(mat, 4), base = b.n, dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l;
      V(b, ax, y0, az, nx, 0, nz, u0, v0); V(b, bx, y0, bz, nx, 0, nz, u1, v0); V(b, bx, y1, bz, nx, 0, nz, u1, v1); V(b, ax, y1, az, nx, 0, nz, u0, v1); Q(b, base);
    },
    /** A flat rectangle looking up. */
    flat(mat, x0, z0, x1, z1, y, s = 8, turn = false) {
      const b = get(mat, 4), base = b.n;
      if (turn) { V(b, x0, y, z1, 0, 1, 0, z1 / s, x0 / s); V(b, x1, y, z1, 0, 1, 0, z1 / s, x1 / s); V(b, x1, y, z0, 0, 1, 0, z0 / s, x1 / s); V(b, x0, y, z0, 0, 1, 0, z0 / s, x0 / s); }
      else { V(b, x0, y, z1, 0, 1, 0, x0 / s, -z1 / s); V(b, x1, y, z1, 0, 1, 0, x1 / s, -z1 / s); V(b, x1, y, z0, 0, 1, 0, x1 / s, -z0 / s); V(b, x0, y, z0, 0, 1, 0, x0 / s, -z0 / s); }
      Q(b, base);
    },
    /** A box standing on y0. Façade materials get whole bays and storeys (`bay`, `storey` in metres); the others metres / `scale`. */
    box(mat, cx, cz, w, d, y0, h, o = {}) {
      const hw = w / 2, hd = d / 2, y1 = y0 + h;
      let ux, uz, v0, v1;
      if (o.bay) { ux = Math.max(1, Math.round(w / o.bay)); uz = Math.max(1, Math.round(d / o.bay)); v0 = o.v0 || 0; v1 = v0 + Math.max(1, Math.round(h / o.storey)); }
      else { const s = o.scale || 8, su = o.su || s; ux = w / su; uz = d / su; v0 = y0 / s; v1 = y1 / s; }
      M.wall(mat, cx - hw, cz + hd, cx + hw, cz + hd, y0, y1, 0, ux, v0, v1);
      M.wall(mat, cx + hw, cz + hd, cx + hw, cz - hd, y0, y1, 0, uz, v0, v1);
      M.wall(mat, cx + hw, cz - hd, cx - hw, cz - hd, y0, y1, 0, ux, v0, v1);
      M.wall(mat, cx - hw, cz - hd, cx - hw, cz + hd, y0, y1, 0, uz, v0, v1);
      if (o.top !== false) M.flat(o.top ?? MAT.roof, cx - hw, cz - hd, cx + hw, cz + hd, y1, o.topScale || 8);
      if (o.under) { const b = get(mat, 4), base = b.n, s = o.scale || 8;
        V(b, cx - hw, y0, cz - hd, 0, -1, 0, -hw / s, -hd / s); V(b, cx + hw, y0, cz - hd, 0, -1, 0, hw / s, -hd / s); V(b, cx + hw, y0, cz + hd, 0, -1, 0, hw / s, hd / s); V(b, cx - hw, y0, cz + hd, 0, -1, 0, -hw / s, hd / s); Q(b, base); }
      if (o.solid !== false) { const [X, Z] = M.world(cx, cz); solids.push([X, Z, w, d, y0, y1, yaw]); }
    },
    /** A ring of `n` sides between two radii: shafts, drums, cones, pyramids (n = 4, rot = π/4), spires. */
    frustum(mat, cx, cz, r0, r1, y0, y1, n, o = {}) {
      const h = y1 - y0, rot = o.rot || 0, smooth = o.smooth ?? n > 8, circ = TAU * Math.max(r0, r1);
      let du, v0, v1;
      if (o.bay) { du = Math.max(1, Math.round(circ / n / o.bay)); v0 = o.v0 || 0; v1 = v0 + Math.max(1, Math.round(h / o.storey)); }
      else { const s = o.scale || 8; du = circ / n / s; v0 = y0 / s; v1 = y1 / s; }
      const slope = r0 - r1, nl = Math.hypot(h, slope) || 1, ny = slope / nl, nr = h / nl;
      for (let i = 0; i < n; i++) {
        const a0 = rot + (i / n) * TAU, a1 = rot + ((i + 1) / n) * TAU, am = (a0 + a1) / 2;
        const s0 = Math.sin(a0), c0 = Math.cos(a0), s1 = Math.sin(a1), c1 = Math.cos(a1);
        const n0x = smooth ? s0 : Math.sin(am), n0z = smooth ? c0 : Math.cos(am), n1x = smooth ? s1 : n0x, n1z = smooth ? c1 : n0z;
        const b = get(mat, 4), base = b.n;
        V(b, cx + r0 * s0, y0, cz + r0 * c0, n0x * nr, ny, n0z * nr, i * du, v0); V(b, cx + r0 * s1, y0, cz + r0 * c1, n1x * nr, ny, n1z * nr, (i + 1) * du, v0);
        V(b, cx + r1 * s1, y1, cz + r1 * c1, n1x * nr, ny, n1z * nr, (i + 1) * du, v1); V(b, cx + r1 * s0, y1, cz + r1 * c0, n0x * nr, ny, n0z * nr, i * du, v1); Q(b, base);
      }
      if (r1 > 0.3 && o.top !== false) {
        const tm = o.top ?? MAT.roof, b = get(tm, n + 1), base = b.n;
        V(b, cx, y1, cz, 0, 1, 0, 0, 0);
        for (let i = 0; i < n; i++) { const a = rot + (i / n) * TAU; V(b, cx + r1 * Math.sin(a), y1, cz + r1 * Math.cos(a), 0, 1, 0, r1 * Math.sin(a) / 8, r1 * Math.cos(a) / 8); }
        for (let i = 0; i < n; i++) { b.idx[b.ni++] = base; b.idx[b.ni++] = base + 1 + i; b.idx[b.ni++] = base + 1 + ((i + 1) % n); }
      }
      if (o.solid !== false && Math.max(r0, r1) > 1.5) { const [X, Z] = M.world(cx, cz), r = Math.max(r0, r1); solids.push([X, Z, r * 2, r * 2, y0, y1, yaw]); }
    },
    /** Part of a sphere standing on y0: domes and globes. `from`/`to` are latitudes in quarter turns (0 = equator, 1 = pole). */
    dome(mat, cx, cz, r, y0, n, m, o = {}) {
      const from = o.from ?? 0, to = o.to ?? 1, sq = o.squash ?? 1, s = o.scale || 8;
      for (let j = 0; j < m; j++) {
        const f0 = (from + (to - from) * (j / m)) * Math.PI / 2, f1 = (from + (to - from) * ((j + 1) / m)) * Math.PI / 2;
        const r0 = r * Math.cos(f0), r1 = r * Math.cos(f1), ya = y0 + r * (Math.sin(f0) - Math.sin(from * Math.PI / 2)) * sq, yb = y0 + r * (Math.sin(f1) - Math.sin(from * Math.PI / 2)) * sq;
        for (let i = 0; i < n; i++) {
          const a0 = (i / n) * TAU, a1 = ((i + 1) / n) * TAU, s0 = Math.sin(a0), c0 = Math.cos(a0), s1 = Math.sin(a1), c1 = Math.cos(a1);
          const b = get(mat, 4), base = b.n, k0 = Math.cos(f0), k1 = Math.cos(f1), u0 = (i / n) * TAU * r / s, u1 = ((i + 1) / n) * TAU * r / s;
          V(b, cx + r0 * s0, ya, cz + r0 * c0, s0 * k0, Math.sin(f0), c0 * k0, u0, ya / s); V(b, cx + r0 * s1, ya, cz + r0 * c1, s1 * k0, Math.sin(f0), c1 * k0, u1, ya / s);
          V(b, cx + r1 * s1, yb, cz + r1 * c1, s1 * k1, Math.sin(f1), c1 * k1, u1, yb / s); V(b, cx + r1 * s0, yb, cz + r1 * c0, s0 * k1, Math.sin(f1), c0 * k1, u0, yb / s); Q(b, base);
        }
      }
      if (o.solid !== false) { const [X, Z] = M.world(cx, cz); solids.push([X, Z, r * 2, r * 2, y0, y0 + r * sq, yaw]); }
    },
    finish() {
      const parts = [];
      for (const b of bufs.values()) {
        if (!b.n) continue;
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.BufferAttribute(b.pos.slice(0, b.n * 3), 3));
        g.setAttribute("normal", new THREE.BufferAttribute(b.nrm.slice(0, b.n * 3), 3, true));
        g.setAttribute("uv", new THREE.BufferAttribute(b.uv.slice(0, b.n * 2), 2));
        g.setAttribute("color", new THREE.BufferAttribute(b.col.slice(0, b.n * 3), 3, true));
        g.setAttribute("aPar", new THREE.BufferAttribute(b.par.slice(0, b.n * 4), 4, true));
        g.setIndex(new THREE.BufferAttribute(b.n > 65535 ? b.idx.slice(0, b.ni) : Uint16Array.from(b.idx.subarray(0, b.ni)), 1));
        g.computeBoundingSphere(); g.computeBoundingBox();
        parts.push({ mat: b.mat, geometry: g, triangles: b.ni / 3 });
      }
      bufs.clear();
      return parts;
    },
  };
  return M;
}

// alloys: what the pale baked gold is multiplied by (8 bits per channel)
const ALLOYS = [[255, 222, 150], [255, 206, 122], [250, 232, 192], [255, 214, 168], [226, 172, 108], [255, 194, 152], [255, 226, 160], [240, 200, 130]];
const DARK = [70, 52, 34];

// ------------------------------------------------------------------------------------------------ buildings
function fins(M, w, d, y, h, bay, every, deep = 1.7, thick = 0.55) {
  const nx = Math.max(1, Math.round(w / bay)), nz = Math.max(1, Math.round(d / bay));
  for (let i = every; i < nx; i += every) { const x = -w / 2 + (i / nx) * w; for (const s of [-1, 1]) M.box(MAT.gold, x, s * (d / 2 + deep / 2), thick, deep, y, h, { solid: false, top: MAT.gold, scale: 5 }); }
  for (let i = every; i < nz; i += every) { const z = -d / 2 + (i / nz) * d; for (const s of [-1, 1]) M.box(MAT.gold, s * (w / 2 + deep / 2), z, deep, thick, y, h, { solid: false, top: MAT.gold, scale: 5 }); }
}
function corners(M, w, d, y, h, p = 2.8) { for (const sx of [-1, 1]) for (const sz of [-1, 1]) M.box(MAT.gold, sx * w / 2, sz * d / 2, p, p, y, h, { solid: false, top: MAT.gold, scale: 5 }); }
function plant(M, R, w, d, y) { for (let i = 0, n = 1 + Math.floor(R() * 3); i < n; i++) M.box(MAT.gold, (R() - .5) * w * .5, (R() - .5) * d * .5, 5 + R() * w * .2, 5 + R() * d * .2, y, 2.5 + R() * 5, { solid: false, scale: 6 }); }
function spire(M, y, r, h, out) { M.frustum(MAT.gold, 0, 0, r, r * .5, y, y + h * .22, 8, { solid: false, top: false }); M.frustum(MAT.gold, 0, 0, r * .5, .12, y + h * .22, y + h, 8, { top: false }); out.push([...M.world(0, 0), y + h]); }

function podium(M, L, w, d, y) {
  const ph = 15; M.box(MAT.shop, 0, 0, w, d, y, ph, { bay: 7.5, storey: ph, top: false });
  M.box(MAT.gold, 0, 0, w + 2.4, d + 2.4, y + ph, 1.6, { solid: false });
  return ph + 1.6;
}

/** Setbacks: a shaft that steps in as it rises, a ledge at every step, a stepped crown and a needle. */
function deco(M, R, L, out) {
  const fac = L.fac, bay = fac === MAT.deco ? 3.4 : fac === MAT.ribbon ? 3.1 : 5.4, st = 3.9;
  let w = L.w, d = L.d, y = LEVEL + .25, left = L.h * (L.spire ? .78 : .92);
  if (L.podium) { const ph = podium(M, L, w, d, y); y += ph; left -= ph; w -= 9; d -= 9; }
  const tiers = L.simple ? 2 : L.h > 300 ? 5 : L.h > 190 ? 4 : L.h > 100 ? 3 : 2;
  for (let k = 0; k < tiers; k++) {
    const th = k === tiers - 1 ? left : left * (.36 + R() * .2);
    M.box(fac, 0, 0, w, d, y, th, { bay, storey: st });
    if (L.near) { corners(M, w, d, y, th + 1.2); if (fac !== MAT.deco) fins(M, w, d, y, th, bay, fac === MAT.curtain ? 1 : 2, 1.5); else fins(M, w, d, y, th, bay, 2, 1.0, 1.25);
      for (let yy = y + 3.9 * 9; yy < y + th - 12; yy += 3.9 * 9) M.box(MAT.gold, 0, 0, w + 2.2, d + 2.2, yy - .5, 1, { solid: false, top: MAT.gold }); }
    y += th; left -= th;
    M.box(MAT.gold, 0, 0, w + 2.6, d + 2.6, y - 1.5, 3.2, { solid: false });
    if (L.near && k < tiers - 1) M.box(MAT.ornament, 0, 0, w + .6, d + .6, y - 7.5, 6, { solid: false, top: false, scale: 6 });
    const s = .7 + R() * .1; w *= s; d *= L.h > 190 ? s : .74 + R() * .12;
  }
  // the crown
  M.glow(L.spire ? .85 : 0);
  if (L.spire) {
    let cw = w * 1.05, ch = L.h * .045;
    for (let k = 0; k < 3; k++) { M.box(k === 1 ? MAT.ornament : MAT.gold, 0, 0, cw, cw * (d / w), y, ch, { solid: false, scale: k === 1 ? ch : 6, top: MAT.gold }); y += ch; cw *= .68; }
    spire(M, y, cw * .5, L.h - y + LEVEL, out);
  } else if (!L.simple) plant(M, R, w / .75, d / .75, y);
}

/** A prism of mirror glass with fins, ending in a slope, a pyramid or a crown of blades. */
function glass(M, R, L, out) {
  const bay = 5.4, st = 3.9, top = L.simple ? 3 : Math.floor(R() * (L.h > 150 ? 3 : 4));
  let w = L.w, d = L.d, y = LEVEL + .25, body = L.h * (top === 0 ? .82 : top === 1 ? .84 : .95);
  if (L.podium) { const ph = podium(M, L, w, d, y); y += ph; body -= ph; w -= 10; d -= 10; }
  M.box(MAT.curtain, 0, 0, w, d, y, body, { bay, storey: st });
  if (L.near) fins(M, w, d, y, body, bay, 1, 1.4, .5);
  if (L.near || !L.simple) for (let yy = y + st * 14; yy < y + body - 20; yy += st * 14) M.box(MAT.gold, 0, 0, w + 1.6, d + 1.6, yy, 1.5, { solid: false, top: false });
  y += body; M.glow(top === 0 || top === 2 ? .6 : 0);
  if (top === 0) {                                             // a pyramid
    M.box(MAT.gold, 0, 0, w + 2, d + 2, y - 1, 2.4, { solid: false });
    M.frustum(MAT.gold, 0, 0, Math.min(w, d) * .7, .2, y + 1.4, LEVEL + L.h - 6, 4, { rot: Math.PI / 4, scale: 5 }); out.push([...M.world(0, 0), LEVEL + L.h]);
    M.frustum(MAT.gold, 0, 0, .5, .1, LEVEL + L.h - 8, LEVEL + L.h, 6, { solid: false, top: false });
  } else if (top === 1) {                                      // a slope: the roof cut at an angle
    const h1 = L.h * .16, hw = w / 2, hd = d / 2, nb = Math.round(w / bay), nd = Math.round(d / bay), vs = Math.max(1, Math.round(h1 / st));
    M.wall(MAT.curtain, -hw, -hd, -hw, hd, y, y + h1, 0, nd, 0, vs);
    M.quad(MAT.curtain, [-hw, y, hd], [hw, y, hd], [hw, y + 1, hd], [-hw, y + h1, hd], [0, 0], [nb, 0], [nb, .25], [0, vs]);
    M.quad(MAT.curtain, [hw, y, -hd], [-hw, y, -hd], [-hw, y + h1, -hd], [hw, y + 1, -hd], [0, 0], [nb, 0], [nb, vs], [0, .25]);
    M.quad(MAT.gold, [-hw, y + h1, hd], [hw, y + 1, hd], [hw, y + 1, -hd], [-hw, y + h1, -hd], [0, 0], [w / 6, 0], [w / 6, d / 6], [0, d / 6]);
    M.solids.push([...M.world(0, 0), w, d, y, y + h1, 0]);
  } else if (top === 2) {                                      // a crown of blades standing above the roof
    const ch = Math.min(22, L.h * .09);
    M.box(MAT.gold, 0, 0, w + 1.6, d + 1.6, y - 1, 2, { solid: false });
    for (const [bx, bz, bw, bd] of [[0, d / 2, w, 1], [0, -d / 2, w, 1], [w / 2, 0, 1, d], [-w / 2, 0, 1, d]]) M.box(MAT.gold, bx, bz, bw, bd, y, ch, { solid: false, top: MAT.gold, scale: 5 });
    plant(M, R, w, d, y);
  } else { M.box(MAT.gold, 0, 0, w + 1.6, d + 1.6, y - 1, 2.4, { solid: false }); if (!L.simple) plant(M, R, w, d, y + 1.4); }
}

/** A round tower: a drum of glass banded with gold, under a dome and a finial. */
function round(M, R, L, out) {
  const r = Math.min(L.w, L.d) / 2, st = 3.9, n = L.near ? 28 : 16;
  let y = LEVEL + .25, body = L.h - r * .9 - L.h * .08;
  if (L.podium) { const ph = podium(M, L, L.w, L.d, y); y += ph; body -= ph; }
  M.frustum(MAT.curtain, 0, 0, r, r, y, y + body, n, { bay: 5.4, storey: st, smooth: true, top: false });
  for (let yy = y + st * 10; yy < y + body - 12; yy += st * 10) M.frustum(MAT.gold, 0, 0, r + 1.1, r + 1.1, yy, yy + 1.6, n, { solid: false, top: MAT.gold, smooth: true });
  if (L.near) for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; M.box(MAT.gold, Math.sin(a) * (r + .9), Math.cos(a) * (r + .9), 1.8, 1.8, y, body, { solid: false, scale: 5 }); }
  y += body; M.glow(.8);
  M.frustum(MAT.gold, 0, 0, r + 1.6, r + 1.6, y - 1, y + 2.2, n, { solid: false, smooth: true });
  M.frustum(MAT.ornament, 0, 0, r * .88, r * .88, y + 2.2, y + 2.2 + L.h * .05, n, { solid: false, smooth: true, top: false, scale: L.h * .05 });
  M.dome(MAT.gold, 0, 0, r * .9, y + 2.2 + L.h * .05, n, 7, { squash: .85 });
  const yt = y + 2.2 + L.h * .05 + r * .9 * .85;
  M.frustum(MAT.gold, 0, 0, 1.4, .12, yt - .5, LEVEL + L.h, 6, { solid: false, top: false }); out.push([...M.world(0, 0), LEVEL + L.h]);
}

/** Two shafts joined by a bridge of glass, each under its own pyramid. */
function twin(M, R, L, out) {
  const bay = 5.4, st = 3.9, w = L.w * .4, d = L.d * .8, off = L.w * .3;
  let y = LEVEL + .25, body = L.h * .86;
  if (L.podium) { const ph = podium(M, L, L.w, L.d, y); y += ph; body -= ph; }
  for (const s of [-1, 1]) {
    const hh = body * (s < 0 ? 1 : .9);
    M.box(MAT.curtain, s * off, 0, w, d, y, hh, { bay, storey: st });
    if (L.near) { fins(M.begin(...M.world(s * off, 0), 0), w, d, y, hh, bay, 1, 1.3, .5); M.begin(L.x, L.z, L.yaw); }
    M.box(MAT.gold, s * off, 0, w + 1.8, d + 1.8, y + hh - 1, 2.2, { solid: false });
    M.frustum(MAT.gold, s * off, 0, w * .7, .15, y + hh + 1.2, y + hh + L.h * .12, 4, { rot: Math.PI / 4, scale: 5 }); out.push([...M.world(s * off, 0), y + hh + L.h * .12]);
  }
  for (const f of [.42, .68]) { const by = y + body * f; M.box(MAT.curtain, 0, 0, off * 2 - w + .5, d * .34, by, st * 3, { bay: 3, storey: st, top: MAT.gold, under: true });
    M.box(MAT.gold, 0, 0, off * 2 - w + .5, d * .34 + 1.4, by - 1.2, 1.2, { solid: false, under: true }); }
}

/** A low, long building: a slab or two with a roof full of plant. */
function slab(M, R, L) {
  const fac = L.fac, bay = fac === MAT.deco ? 3.4 : 3.1;
  let y = LEVEL + .25;
  M.box(fac, 0, 0, L.w, L.d, y, L.h * .72, { bay, storey: 3.9 }); y += L.h * .72;
  if (!L.simple) M.box(MAT.gold, 0, 0, L.w + 1.4, L.d + 1.4, y - 1, 2, { solid: false });
  M.box(fac, (R() - .5) * L.w * .2, (R() - .5) * L.d * .2, L.w * .62, L.d * .62, y, L.h * .28, { bay, storey: 3.9 });
}

/** The tallest: a needle of many setbacks, bladed, ending far above everything else. */
function needle(M, R, L, out) {
  const bay = 5.4, st = 3.9; let w = L.w, d = L.d, y = LEVEL + .25, left = L.h * .74;
  const ph = podium(M, L, w, d, y); y += ph; left -= ph; w -= 8; d -= 8;
  const tiers = 6;
  for (let k = 0; k < tiers; k++) {
    const th = k === tiers - 1 ? left : left * .3;
    M.box(k % 2 ? MAT.ribbon : MAT.curtain, 0, 0, w, d, y, th, { bay: k % 2 ? 3.1 : bay, storey: st });
    corners(M, w, d, y, th + 6, 3.4); fins(M, w, d, y, th, bay, 1, 1.8, .6);
    y += th; left -= th;
    M.box(MAT.gold, 0, 0, w + 3, d + 3, y - 1.6, 3.4, { solid: false });
    M.box(MAT.ornament, 0, 0, w + .7, d + .7, y - 9.6, 8, { solid: false, top: false, scale: 8 });
    w *= .8; d *= .8;
  }
  M.glow(.9);
  M.frustum(MAT.gold, 0, 0, w * .62, w * .3, y, y + L.h * .06, 8, { top: false, rot: Math.PI / 8 });
  M.dome(MAT.gold, 0, 0, w * .34, y + L.h * .06, 16, 5, {});
  spire(M, y + L.h * .06 + w * .3, w * .16, LEVEL + L.h - (y + L.h * .06 + w * .3), out);
}

// ------------------------------------------------------------------------------------------------ the plan
/**
 * `path`: points [x, y, z] the camera passes through (no building may stand in its way);
 * `yAtZ(z)`: the height of the camera over the avenue at that z; `hero`: where the amount stands.
 * Returns the merged parts, the solids (for checking the flight) and where the street furniture goes.
 */
export function buildCity({ path, yAtZ, hero, sun }) {
  const R = rng(1017), M = createMesher(), beacons = [], lamps = [], lanes = [], cross = [];
  const ZMIN = -3700, ZMAX = 2180, COLS = 25, pitchX = BX + SX, pitchZ = BZ + SZ;
  const ceiling = (x, z, w, d) => { let c = 1e9; for (const p of path) { const dx = Math.max(Math.abs(p[0] - x) - w / 2, 0), dz = Math.max(Math.abs(p[2] - z) - d / 2, 0); if (dx * dx + dz * dz < 26 * 26) c = Math.min(c, p[1] - 30); } return c; };
  const pathDist = (x, z) => { let m = 1e9; for (const p of path) m = Math.min(m, Math.hypot(p[0] - x, p[2] - z)); return m; };
  const inPlaza = (x0, x1, z0, z1) => x0 < PLAZA.x && x1 > -PLAZA.x && z1 > PLAZA.z0 && z0 < PLAZA.z1;
  const rows = []; for (let k = Math.ceil((ZMIN - 13) / pitchZ); k * pitchZ + 13 + BZ < ZMAX; k++) rows.push(k);
  const bridges = [{ z: 385, k: 2 }, { z: 231, k: 1 }];
  for (const b of bridges) b.y = yAtZ(b.z) + 34;

  // ---- ground: streets, pavements, the avenue with its canal
  M.group("ground").tint([255, 255, 255]).par(0, 0, 0, 0);
  const zA = rows[0] * pitchZ - 13, zB = rows[rows.length - 1] * pitchZ + 13 + BZ + 26;
  const lane = (x0, x1, z0, z1) => { const b = Math.max(1, Math.round((x1 - x0) / 3.6));
    M.quad(MAT.road, [x0, LEVEL, z1], [x1, LEVEL, z1], [x1, LEVEL, z0], [x0, LEVEL, z0], [0, z1 / 20], [b, z1 / 20], [b, z0 / 20], [0, z0 / 20]); };
  for (const [z0, z1] of [[PLAZA.z1, zB], [zA, PLAZA.z0]]) for (const s of [-1, 1]) {
    lane(s > 0 ? 27 : -45, s > 0 ? 45 : -27, z0, z1);                                              // roadways of the avenue
    M.flat(MAT.paving, s > 0 ? 17 : -27, z0, s > 0 ? 27 : -17, z1, LEVEL + .25, 9);                // promenade by the canal
    M.flat(MAT.paving, s > 0 ? 45 : -56, z0, s > 0 ? 56 : -45, z1, LEVEL + .25, 9);                // pavement under the façades
    M.box(MAT.gold, s * 17.6, (z0 + z1) / 2, 1.2, z1 - z0, WATER - 1, LEVEL + 1.1 - WATER + 1, { solid: false, scale: 4 });   // the quay wall and its parapet
    for (let z = z0 + 18; z < z1 - 10; z += 36) { lamps.push([s * 24.5, z, 11]); if (Math.abs(z) < 1700) lamps.push([s * 47, z + 18, 9]); }
    for (let k = 0; k < 5; k++) lanes.push({ axis: 0, c: s * (28.8 + k * 3.6), a0: z0, len: z1 - z0, dir: s > 0 ? -1 : 1, fast: k });
  }
  for (let i = 0; i < COLS - 1; i++) for (const s of [-1, 1]) {                                       // streets along z, between the columns of blocks
    const xa = AVE + i * pitchX + BX, xb = xa + SX; lane(s > 0 ? xa : -xb, s > 0 ? xb : -xa, zA, zB);
    if (i < 6) for (let k = 0; k < 2; k++) lanes.push({ axis: 0, c: s * (xa + 6.5 + k * 13), a0: Math.max(zA, -2400), len: Math.min(zB, 1900) - Math.max(zA, -2400), dir: k ? 1 : -1, fast: 1 });
  }
  for (const k of [...rows, rows[rows.length - 1] + 1]) {                                             // streets along x: one stretch per block, so nothing overlaps
    const z0 = k * pitchZ - 13, z1 = k * pitchZ + 13, plaza = z1 > PLAZA.z0 && z0 < PLAZA.z1;
    for (let i = 0; i < COLS; i++) for (const s of [-1, 1]) {
      const xa = AVE + i * pitchX, xb = xa + BX; if (plaza && xa < PLAZA.x) continue;
      const x0 = s > 0 ? xa : -xb, x1 = s > 0 ? xb : -xa, b = 7;
      M.quad(MAT.road, [x0, LEVEL, z1], [x1, LEVEL, z1], [x1, LEVEL, z0], [x0, LEVEL, z0], [b, x0 / 20], [b, x1 / 20], [0, x1 / 20], [0, x0 / 20]);
    }
    if (!plaza) {                                                                                     // …and over the canal on a bridge
      M.box(MAT.road, 0, k * pitchZ, 34, 26, LEVEL - 1.2, 1.2, { solid: false, top: MAT.road, under: true, scale: 7 });
      for (const s of [-1, 1]) M.box(MAT.gold, 0, k * pitchZ + s * 13.4, 36, .8, LEVEL - 1.2, 2.6, { solid: false, scale: 4 });
      cross.push(k * pitchZ);
      if (Math.abs(k * pitchZ + 300) < 1900) for (const s of [-1, 1]) for (let j = 0; j < 2; j++) lanes.push({ axis: 1, c: k * pitchZ + (j ? 5 : -5), a0: s > 0 ? 60 : -1500, len: 1440, dir: j ? 1 : -1, fast: 0 });
    }
  }
  // far ground: the plain the city stands on, out to the haze
  { const X = COLS * pitchX + AVE, far = 14000;
    M.flat(MAT.paving, -far, -far, far, zA, LEVEL, 30); M.flat(MAT.paving, -far, zB, far, far, LEVEL, 30); M.flat(MAT.paving, -far, zA, -X, zB, LEVEL, 30); M.flat(MAT.paving, X, zA, far, zB, LEVEL, 30); }

  // ---- the plaza: paving around the pool, the plinth, the gate, a ring of obelisks
  M.group("plaza");
  { const [px0, pz0, px1, pz1] = PLAZA.pool, X = PLAZA.x, y = LEVEL + .25;
    M.flat(MAT.marble, -X, PLAZA.z0 + 13, px0, PLAZA.z1 - 13, y, 18); M.flat(MAT.marble, px1, PLAZA.z0 + 13, X, PLAZA.z1 - 13, y, 18);
    M.flat(MAT.marble, px0, PLAZA.z0 + 13, px1, pz0, y, 18);
    M.flat(MAT.marble, px0, pz1, -17, PLAZA.z1 - 13, y, 18); M.flat(MAT.marble, 17, pz1, px1, PLAZA.z1 - 13, y, 18);
    lane(-X, X, PLAZA.z0 - 13, PLAZA.z0 + 13); lane(-X, -56, PLAZA.z1 - 13, PLAZA.z1 + 13); lane(56, X, PLAZA.z1 - 13, PLAZA.z1 + 13);
    // the rim of the pool: three steps of gold down to the water
    for (let k = 0; k < 3; k++) { const o = k * 1.6, yy = LEVEL + .25 - k * .4, t = 1.6;
      for (const [cx, cz, w, d] of [[(px0 + px1) / 2, pz0 + o, px1 - px0 - o * 2, t], [px0 + o, (pz0 + pz1) / 2, t, pz1 - pz0 - o * 2], [px1 - o, (pz0 + pz1) / 2, t, pz1 - pz0 - o * 2]])
        M.box(MAT.gold, cx, cz, w, d, WATER - 1, yy - WATER + 1, { solid: false, top: MAT.gold, scale: 4 });
      for (const s of [-1, 1]) M.box(MAT.gold, s * ((px1 - o) + 17) / 2, pz1 - o, (px1 - o) - 17, t, WATER - 1, yy - WATER + 1, { solid: false, top: MAT.gold, scale: 4 }); }
    // (no plinth: the pool is open water, and the amount comes up out of it)
    // obelisks along both sides of the pool
    M.tint(ALLOYS[0]);
    for (const s of [-1, 1]) for (let k = 0; k < 5; k++) { const x = s * (px1 + 26), z = pz1 - 30 - k * 124;
      M.begin(x, z, 0); M.box(MAT.marble, 0, 0, 16, 16, LEVEL, 6, { top: MAT.marble }); M.box(MAT.gold, 0, 0, 13, 13, LEVEL + 6, 2, {});
      M.frustum(MAT.gold, 0, 0, 7.2, 4.4, LEVEL + 8, LEVEL + 78, 4, { rot: Math.PI / 4, scale: 6, top: false }); M.frustum(MAT.gold, 0, 0, 4.4, .1, LEVEL + 78, LEVEL + 90, 4, { rot: Math.PI / 4, solid: false, top: false });
      beacons.push([x, z, LEVEL + 90]); lamps.push([x + s * 14, z + 30, 11], [x + s * 14, z - 30, 11]); }
    // the gate at the end of the avenue: two pylons and a stepped lintel high over the water
    M.group("plaza"); const gy = Math.max(yAtZ(0) + 30, 74);
    for (const s of [-1, 1]) { M.begin(s * 44, 0, 0); M.tint(ALLOYS[1]).glow(0);
      M.box(MAT.marble, 0, 0, 30, 30, LEVEL, 9, { top: MAT.marble }); M.box(MAT.deco, 0, 0, 25, 25, LEVEL + 9, gy + 22 - 9, { bay: 3.4, storey: 3.9 });
      corners(M, 25, 25, LEVEL + 9, gy + 26 - 9, 3.2);
      M.glow(.8); M.box(MAT.gold, 0, 0, 28, 28, LEVEL + gy + 22, 3, {}); M.box(MAT.ornament, 0, 0, 22, 22, LEVEL + gy + 25, 12, { scale: 12, top: MAT.gold }); M.box(MAT.gold, 0, 0, 16, 16, LEVEL + gy + 37, 8, {});
      spire(M, LEVEL + gy + 45, 5, 46, beacons); }
    M.begin(0, 0, 0).glow(.6);
    M.box(MAT.ornament, 0, 0, 64, 16, LEVEL + gy, 11, { scale: 11, under: true, top: MAT.gold }); M.box(MAT.gold, 0, 0, 68, 19, LEVEL + gy + 11, 3, { under: true });
    M.box(MAT.gold, 0, 0, 68, 19, LEVEL + gy - 2.4, 2.4, { under: true, solid: false }); M.box(MAT.ornament, 0, 0, 40, 12, LEVEL + gy + 14, 9, { scale: 9, top: MAT.gold });
  }

  // ---- the sky-bridges over the avenue
  for (const b of bridges) { M.begin(0, b.z, 0).tint(ALLOYS[2]).par(R(), .95, 0, 0);
    M.box(MAT.curtain, 0, 0, AVE * 2 + 8, 15, LEVEL + b.y, 11.7, { bay: 5.4, storey: 3.9, top: MAT.gold, under: true });
    M.box(MAT.gold, 0, 0, AVE * 2 + 8, 17.5, LEVEL + b.y - 2, 2, { under: true, solid: false }); M.box(MAT.gold, 0, 0, AVE * 2 + 8, 17, LEVEL + b.y + 11.7, 1.6, { solid: false });
    for (const s of [-1, 1]) M.box(MAT.gold, 0, s * 8.2, AVE * 2 + 8, .9, LEVEL + b.y + 13.3, 1.6, { solid: false, scale: 4 }); }

  // ---- the blocks
  const lot = (x, z, w, d, i, k, side) => {
    const core = Math.exp(-Math.pow(x / 620, 2)) * Math.exp(-Math.pow(Math.max(0, Math.abs(z + 250) - 1250) / 760, 2));
    const far = Math.hypot(x, z + 300);
    let h = lerp(20 + R() * 46, 120 + Math.pow(R(), 1.6) * 300, core);
    if (core > .55 && R() < .07) h *= 1.5;
    const L = { x, z, w, d, i, k, side, seed: R(), yaw: 0, podium: false, spire: false, simple: far > 1500 || core < .25, near: false, fac: [MAT.deco, MAT.ribbon, MAT.curtain][Math.floor(R() * 3)] };
    const onAvenue = i === 0 && Math.abs(x) < 120, ring = (i === 2 && k >= -4 && k <= -1) || ((k === -5 || k === 0) && i <= 2);
    if (onAvenue) h = Math.max(h, 170 + R() * 150);
    if (ring && !(k === -5 && i < 2)) h = Math.max(h, 230 + R() * 200);
    for (const b of bridges) if (b.k === k && onAvenue && Math.abs(z - b.z) < 30) h = Math.max(h, b.y + 70 + R() * 90);
    // the sun must reach the avenue, the plaza and the camera
    if (z < PLAZA.z0 && Math.abs(x) < 330) h = Math.min(h, (44 + R() * 30 + .2 * (PLAZA.z0 - z)) * (x > 0 && x < 200 ? .8 : 1));
    if (z < hero.z - 80) { const dist = hero.eye[2] - z, sx = hero.eye[0] + Math.tan(sun.az) * dist; if (Math.abs(x - sx) < w / 2 + 40) h = Math.min(h, hero.eye[1] + (Math.tan(sun.el) - .045) * dist); }
    const cap = ceiling(x, z, w, d);
    if (cap < 1e8) { h = Math.min(h, cap - R() * 26); L.capped = true; }
    if (h < 12) return;
    L.h = h; L.near = pathDist(x, z) < 520 && h > 40; if (L.near) L.simple = false;
    L.podium = h > 110 && (L.near || core > .6);
    L.spire = !L.capped && h > 150 && R() < .55;
    const alloy = R() < .1 ? DARK : ALLOYS[Math.floor(R() * ALLOYS.length)];
    M.begin(x, z, 0).tint(alloy).par(L.seed, (.05 + Math.pow(R(), 2.5) * .42) * (ring ? .55 : 1), R() < .5 ? .5 + R() * .5 : R() * .3, 0);
    const pick = R();
    if (L.simple) { if (h < 70 || pick < .5) slab(M, R, L); else if (pick < .8) deco(M, R, L, beacons); else glass(M, R, L, beacons); return; }
    if (h > 400 && !L.capped) return needle(M, R, L, beacons);
    if (h < 60) return slab(M, R, L);
    if (pick < .34) deco(M, R, L, beacons); else if (pick < .62) glass(M, R, L, beacons);
    else if (pick < .76 && Math.min(w, d) > 40) round(M, R, L, beacons); else if (pick < .86 && w > 50) twin(M, R, L, beacons); else deco(M, R, L, beacons);
  };
  for (const k of rows) for (let i = 0; i < COLS; i++) for (const side of [-1, 1]) {
    const xa = AVE + i * pitchX, x0 = side > 0 ? xa : -xa - BX, x1 = x0 + BX, z0 = k * pitchZ + 13, z1 = z0 + BZ;
    if (inPlaza(x0, x1, z0, z1)) continue;
    M.group("ground").tint([255, 255, 255]).par(0, 0, 0, 0);
    M.flat(MAT.paving, x0, z0, x1, z1, LEVEL + .25, 9);
    const far = Math.hypot((x0 + x1) / 2, (z0 + z1) / 2 + 300);
    if (far > 2600 && R() < .25) continue;
    const split = far > 1700 ? 3 : R() < .3 ? 1 : 2;                 // how the block is divided
    if (split === 1) { lot((x0 + x1) / 2, (z0 + z1) / 2, BX - 16 - R() * 20, BZ - 22 - R() * 22, i, k, side); continue; }
    const nx = 2, nz = split === 3 ? 2 : R() < .5 ? 1 : 2;
    for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) {
      const w = BX / nx - 7 - R() * 6, d = BZ / nz - 8 - R() * 8;
      lot(x0 + (a + .5) * BX / nx, z0 + (b + .5) * BZ / nz, w, d, i, k, side);
    }
  }
  M.tint(DARK).par(0, 0, 0, 0);
  for (const [x, z, h] of lamps) { M.begin(x, z, 0); M.box(MAT.gold, 0, 0, .5, .5, LEVEL + .25, h - .6, { solid: false, top: false, scale: 3 }); M.box(MAT.gold, 0, 0, 1.5, 1.5, LEVEL + h - .6, .5, { solid: false, scale: 3 }); M.box(MAT.gold, 0, 0, 1.1, 1.1, LEVEL + .25, 1.2, { solid: false, scale: 3 }); }
  const parts = M.finish();
  return { parts, solids: M.solids, beacons, lamps, lanes, cross, bridges, zA, zB };
}
