// Bodies. A living thing is described the way a sculptor blocks one out — rounded cones laid along
// its bones, melted into each other — and this turns the description into one continuous skin that
// bends with the skeleton: no joints showing, no solids stuck together.
//
// The cones are summed into a field of distances on a grid, the surface of that field is drawn
// out as a mesh (surface nets), and every vertex is hung on the bones nearest to it. Folds of
// cloth, locks of hair and tufts of fur are a `relief` pressed into the field before it is skinned.
// Normals and the shade of every hollow (`aShade`) come from the field too.
import * as THREE from "three";

const ONE = [1, 1, 1];
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * h * k * (1 / 6); };
const ihash = (x, y, z) => { let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1440662683)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** Smooth noise in space, 0–1. */
export function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z); let u = x - xi, v = y - yi, w = z - zi; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  const a = ihash(xi, yi, zi), b = ihash(xi + 1, yi, zi), c = ihash(xi, yi + 1, zi), d = ihash(xi + 1, yi + 1, zi), e = ihash(xi, yi, zi + 1), f = ihash(xi + 1, yi, zi + 1), g = ihash(xi, yi + 1, zi + 1), h = ihash(xi + 1, yi + 1, zi + 1);
  const ab = a + (b - a) * u, cd = c + (d - c) * u, ef = e + (f - e) * u, gh = g + (h - g) * u, front = ab + (cd - ab) * v, back = ef + (gh - ef) * v;
  return front + (back - front) * w;
}
export const fbm3 = (x, y, z) => noise3(x, y, z) * 0.5 + noise3(x * 2.03 + 7.1, y * 2.03 + 3.3, z * 2.03 + 5.7) * 0.3 + noise3(x * 4.1 + 1.3, y * 4.1 + 9.2, z * 4.1 + 4.4) * 0.2;

function prepare(p) {
  const s = p.s || ONE, a = p.a, b = p.b, c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  let R = null;
  if (p.turn) { const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(p.turn[0], p.turn[1], p.turn[2])).elements; R = [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]]; }
  const local = (q) => { let x = q[0] - c[0], y = q[1] - c[1], z = q[2] - c[2]; if (R) { const lx = R[0] * x + R[1] * y + R[2] * z, ly = R[3] * x + R[4] * y + R[5] * z, lz = R[6] * x + R[7] * y + R[8] * z; x = lx; y = ly; z = lz; } return [x / s[0], y / s[1], z / s[2]]; };
  const la = local(a), lb = local(b), ba = [lb[0] - la[0], lb[1] - la[1], lb[2] - la[2]], l2 = ba[0] * ba[0] + ba[1] * ba[1] + ba[2] * ba[2], rr = p.ra - p.rb, a2 = l2 - rr * rr;
  const wide = Math.max(p.ra, p.rb) * Math.max(s[0], s[1], s[2]);
  // two directions across its axis, to tell where round it a point is
  const ax = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], al = Math.hypot(ax[0], ax[1], ax[2]) || 1, n = [ax[0] / al, ax[1] / al, ax[2] / al], ref = Math.abs(n[2]) < 0.8 ? [0, 0, 1] : [1, 0, 0];
  const e1 = [n[1] * ref[2] - n[2] * ref[1], n[2] * ref[0] - n[0] * ref[2], n[0] * ref[1] - n[1] * ref[0]], l1 = Math.hypot(e1[0], e1[1], e1[2]) || 1; e1[0] /= l1; e1[1] /= l1; e1[2] /= l1;
  const e2 = [n[1] * e1[2] - n[2] * e1[1], n[2] * e1[0] - n[0] * e1[2], n[0] * e1[1] - n[1] * e1[0]];
  return { ...p, s, c, R, la, ba, l2, rr, a2, il2: l2 > 1e-12 ? 1 / l2 : 0, ball: l2 <= 1e-12 || a2 <= 1e-12, thin: Math.min(s[0], s[1], s[2]), length: al, axis: n, e1, e2,
    lo: [Math.min(a[0], b[0]) - wide, Math.min(a[1], b[1]) - wide, Math.min(a[2], b[2]) - wide], hi: [Math.max(a[0], b[0]) + wide, Math.max(a[1], b[1]) + wide, Math.max(a[2], b[2]) + wide] };
}
/** How far (x, y, z) is from the surface of a rounded cone; below zero inside it. */
function distance(p, x, y, z) {
  let dx = x - p.c[0], dy = y - p.c[1], dz = z - p.c[2];
  const R = p.R; if (R) { const lx = R[0] * dx + R[1] * dy + R[2] * dz, ly = R[3] * dx + R[4] * dy + R[5] * dz, lz = R[6] * dx + R[7] * dy + R[8] * dz; dx = lx; dy = ly; dz = lz; }
  const s = p.s, pax = dx / s[0] - p.la[0], pay = dy / s[1] - p.la[1], paz = dz / s[2] - p.la[2];
  if (p.ball) return (Math.sqrt(pax * pax + pay * pay + paz * paz) - Math.max(p.ra, p.rb)) * p.thin;
  const ba = p.ba, l2 = p.l2, y_ = pax * ba[0] + pay * ba[1] + paz * ba[2], z_ = y_ - l2, qx = pax * l2 - ba[0] * y_, qy = pay * l2 - ba[1] * y_, qz = paz * l2 - ba[2] * y_;
  const x2 = qx * qx + qy * qy + qz * qz, y2 = y_ * y_ * l2, z2 = z_ * z_ * l2, rr = p.rr, k = Math.sign(rr) * rr * rr * x2;
  if (Math.sign(z_) * p.a2 * z2 > k) return (Math.sqrt(x2 + z2) * p.il2 - p.rb) * p.thin;
  if (Math.sign(y_) * p.a2 * y2 < k) return (Math.sqrt(x2 + y2) * p.il2 - p.ra) * p.thin;
  return ((Math.sqrt(x2 * p.a2 * p.il2) + y_ * rr) * p.il2 - p.ra) * p.thin;
}
/** Where along a cone's axis (0–1) and where round it (radians) a point lies. */
function place(p, x, y, z, out) {
  const dx = x - p.a[0], dy = y - p.a[1], dz = z - p.a[2], n = p.axis, t = dx * n[0] + dy * n[1] + dz * n[2];
  out.u = Math.max(0, Math.min(1, t / p.length)); out.turn = Math.atan2(dx * p.e2[0] + dy * p.e2[1] + dz * p.e2[2], dx * p.e1[0] + dy * p.e1[1] + dz * p.e1[2]); return out;
}

/**
 * A lump of clay. `voxel` is the size of the grid it is cut on (the finest thing it can show is about
 * twice that), `blend` how far two solids reach for each other where they meet.
 *   cone(bone, a, b, ra, rb, { k, s, turn, tag, bias, fold, cut })   a rounded cone from a to b; `s` flattens it
 *   ball(bone, c, r, {…})                                            (about its middle, along axes turned by `turn`)
 * `bone` is the index of the bone that carries it; `tag` a number the shader can read back
 * (`aTag`, blended between neighbours); `cut: true` carves instead of adding (what was added before it).
 */
export function createSculpt({ voxel = 0.01, blend = 0.03 } = {}) {
  const prims = [];
  const api = {
    cone(bone, a, b, ra, rb = ra, options = {}) { prims.push(prepare({ bone, a, b, ra, rb, k: blend, tag: 0, bias: 0, ...options })); return api; },
    ball(bone, c, r, options = {}) { return api.cone(bone, c, c, r, r, options); },
    /**
     * Cut the mesh. `relief(x, y, z, prim, where)` returns metres to push the surface out at a point near
     * `prim` (`where.u` along it, `where.turn` round it), never more than `rise`; `parents[i]` is the bone
     * above bone `i` (a vertex is shared only between a bone and its neighbours in the skeleton); `soft`
     * is how wide a joint is; `shape(x, y, z, d)` may change the finished field (to slice it flat, say).
     * The work is done in four steps with `pause()` awaited between them, so a page that is drawing keeps drawing.
     */
    async build({ relief = null, rise = 0, soft = 0.02, parents = [], shape = null, pause = null } = {}) {
      const h = voxel, solid = prims.filter((p) => !p.cut), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (const p of solid) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p.lo[i]); hi[i] = Math.max(hi[i], p.hi[i]); }
      const margin = rise + h * 3; for (let i = 0; i < 3; i++) { lo[i] -= margin; hi[i] += margin; }
      const nx = Math.ceil((hi[0] - lo[0]) / h) + 1, ny = Math.ceil((hi[1] - lo[1]) / h) + 1, nz = Math.ceil((hi[2] - lo[2]) / h) + 1, sy = nx, sz = nx * ny, total = nx * ny * nz;
      const field = new Float32Array(total).fill(1e3), owner = new Int16Array(total).fill(-1);
      // ---- the solids, one after another, each only where it reaches
      prims.forEach((p, index) => {
        const reach = p.k + h, x0 = Math.max(0, Math.floor((p.lo[0] - reach - lo[0]) / h)), x1 = Math.min(nx - 1, Math.ceil((p.hi[0] + reach - lo[0]) / h)), y0 = Math.max(0, Math.floor((p.lo[1] - reach - lo[1]) / h)), y1 = Math.min(ny - 1, Math.ceil((p.hi[1] + reach - lo[1]) / h)),
          z0 = Math.max(0, Math.floor((p.lo[2] - reach - lo[2]) / h)), z1 = Math.min(nz - 1, Math.ceil((p.hi[2] + reach - lo[2]) / h)), k = p.k;
        for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) { let i = x0 + y * sy + z * sz; const wy = lo[1] + y * h, wz = lo[2] + z * h;
          for (let x = x0; x <= x1; x++, i++) { const d = distance(p, lo[0] + x * h, wy, wz), was = field[i];
            if (p.cut) { if (-d > was - k) field[i] = -smin(-was, d, k); } else if (d < was + k) { if (d < was) owner[i] = index; field[i] = smin(was, d, k); } } }
      });
      if (shape) for (let z = 0, i = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, i++) if (field[i] < h * 4) field[i] = shape(lo[0] + x * h, lo[1] + y * h, lo[2] + z * h, field[i]);
      if (pause) await pause();
      // ---- folds, locks and tufts, pressed into the surface
      if (relief) { const near = rise + h * 2.5, where = { u: 0, turn: 0 };
        for (let z = 0, i = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, i++) { const d = field[i]; if (d > near || d < -near || owner[i] < 0) continue;
          const p = prims[owner[i]], wx = lo[0] + x * h, wy = lo[1] + y * h, wz = lo[2] + z * h; field[i] = d - relief(wx, wy, wz, p, place(p, wx, wy, wz, where)); } }
      if (pause) await pause();
      // ---- the surface: one vertex in every cell the surface passes through, joined to its neighbours
      const sample = (x, y, z) => { const fx = Math.max(0, Math.min(nx - 1.001, (x - lo[0]) / h)), fy = Math.max(0, Math.min(ny - 1.001, (y - lo[1]) / h)), fz = Math.max(0, Math.min(nz - 1.001, (z - lo[2]) / h));
        const xi = Math.floor(fx), yi = Math.floor(fy), zi = Math.floor(fz), u = fx - xi, v = fy - yi, w = fz - zi, i = xi + yi * sy + zi * sz;
        const a = field[i] + (field[i + 1] - field[i]) * u, b = field[i + sy] + (field[i + sy + 1] - field[i + sy]) * u, c = field[i + sz] + (field[i + sz + 1] - field[i + sz]) * u, d = field[i + sz + sy] + (field[i + sz + sy + 1] - field[i + sz + sy]) * u;
        const front = a + (b - a) * v, back = c + (d - c) * v; return front + (back - front) * w; };
      const cellVertex = new Int32Array(total).fill(-1), positions = [], skip = h * 3 + rise, corner = [0, 1, sy, sy + 1, sz, sz + 1, sz + sy, sz + sy + 1], value = new Float32Array(8);
      const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
      for (let z = 0; z < nz - 1; z++) for (let y = 0; y < ny - 1; y++) { let i = y * sy + z * sz; for (let x = 0; x < nx - 1; x++, i++) {
        const first = field[i]; if (first > skip || first < -skip) continue;
        let mask = 0; for (let c = 0; c < 8; c++) { const v = field[i + corner[c]]; value[c] = v; if (v < 0) mask |= 1 << c; }
        if (mask === 0 || mask === 255) continue;
        let px = 0, py = 0, pz = 0, count = 0;
        for (const [a, b] of EDGES) { const va = value[a], vb = value[b]; if ((va < 0) === (vb < 0)) continue; const t = va / (va - vb);
          px += (a & 1) + ((b & 1) - (a & 1)) * t; py += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t; pz += ((a >> 2) & 1) + (((b >> 2) & 1) - ((a >> 2) & 1)) * t; count++; }
        cellVertex[i] = positions.length / 3; positions.push(lo[0] + (x + px / count) * h, lo[1] + (y + py / count) * h, lo[2] + (z + pz / count) * h); } }
      const indices = [], stride = [1, sy, sz], at = [0, 0, 0];
      for (at[2] = 1; at[2] < nz - 1; at[2]++) for (at[1] = 1; at[1] < ny - 1; at[1]++) for (at[0] = 1; at[0] < nx - 1; at[0]++) { const i = at[0] + at[1] * sy + at[2] * sz, v0 = field[i]; if (v0 > skip || v0 < -skip) continue;
        for (let axis = 0; axis < 3; axis++) { const v1 = field[i + stride[axis]]; if ((v0 < 0) === (v1 < 0)) continue;
          const b = stride[(axis + 1) % 3], c = stride[(axis + 2) % 3], q0 = cellVertex[i], q1 = cellVertex[i - b], q2 = cellVertex[i - b - c], q3 = cellVertex[i - c]; if (q0 < 0 || q1 < 0 || q2 < 0 || q3 < 0) continue;
          if (v0 < 0) indices.push(q0, q1, q2, q0, q2, q3); else indices.push(q0, q2, q1, q0, q3, q2); } }
      if (pause) await pause();
      // ---- every vertex: which way it faces, how deep in a hollow it sits, what it is made of, which bones carry it
      const count = positions.length / 3, position = new Float32Array(positions), normal = new Float32Array(count * 3), shade = new Float32Array(count), tag = new Float32Array(count), skinIndex = new Uint16Array(count * 4), skinWeight = new Float32Array(count * 4);
      const bones = Math.max(0, ...solid.map((p) => p.bone)) + 1, near = new Float32Array(bones), kin = Array.from({ length: bones }, () => []);
      for (let b = 0; b < bones; b++) { const parent = parents[b] ?? -1; if (parent >= 0 && parent < bones) { kin[b].push(parent); kin[parent].push(b); } }
      const reachTag = h * 2.5, r1 = h * 2.5, r2 = h * 7;
      for (let v = 0; v < count; v++) { const x = position[v * 3], y = position[v * 3 + 1], z = position[v * 3 + 2];
        let gx = sample(x + h, y, z) - sample(x - h, y, z), gy = sample(x, y + h, z) - sample(x, y - h, z), gz = sample(x, y, z + h) - sample(x, y, z - h); const steep = Math.hypot(gx, gy, gz) || 1; gx /= steep; gy /= steep; gz /= steep;
        normal[v * 3] = gx; normal[v * 3 + 1] = gy; normal[v * 3 + 2] = gz;
        const slope = steep / (2 * h) || 1, open1 = sample(x + gx * r1, y + gy * r1, z + gz * r1) / (r1 * slope), open2 = sample(x + gx * r2, y + gy * r2, z + gz * r2) / (r2 * slope);
        shade[v] = Math.max(0, Math.min(1, open1 * 0.45 + open2 * 0.55));
        near.fill(1e3); let best = 1e3;
        for (const p of solid) { if (x < p.lo[0] - 0.12 || x > p.hi[0] + 0.12 || y < p.lo[1] - 0.12 || y > p.hi[1] + 0.12 || z < p.lo[2] - 0.12 || z > p.hi[2] + 0.12) continue;
          const d = distance(p, x, y, z); p.d = d; if (d < best) best = d; if (p.skin !== false && d + p.bias < near[p.bone]) near[p.bone] = d + p.bias; }
        let tw = 0, tv = 0; for (const p of solid) { if (p.d === undefined) continue; const w = Math.exp(-Math.max(0, p.d - best) / reachTag); tw += w; tv += w * p.tag; p.d = undefined; }
        tag[v] = tw > 0 ? tv / tw : 0;
        let b0 = 0; for (let b = 1; b < bones; b++) if (near[b] < near[b0]) b0 = b;
        const pick = [[b0, 1]]; for (const b of kin[b0]) { const w = Math.exp(-Math.max(0, near[b] - near[b0]) / soft); if (w > 0.004) pick.push([b, w]); }
        pick.sort((a, b) => b[1] - a[1]); pick.length = Math.min(4, pick.length); const sum = pick.reduce((a, b) => a + b[1], 0);
        pick.forEach(([b, w], j) => { skinIndex[v * 4 + j] = b; skinWeight[v * 4 + j] = w / sum; }); }
      // (the mesh must face outwards whichever way the grid happened to wind it)
      const index = new Uint32Array(indices);
      if (index.length >= 3) { let facing = 0; for (let t = 0; t < Math.min(index.length, 600); t += 3) { const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3;
          const ux = position[b] - position[a], uy = position[b + 1] - position[a + 1], uz = position[b + 2] - position[a + 2], vx = position[c] - position[a], vy = position[c + 1] - position[a + 1], vz = position[c + 2] - position[a + 2];
          facing += (uy * vz - uz * vy) * normal[a] + (uz * vx - ux * vz) * normal[a + 1] + (ux * vy - uy * vx) * normal[a + 2]; }
        if (facing < 0) for (let t = 0; t < index.length; t += 3) { const swap = index[t + 1]; index[t + 1] = index[t + 2]; index[t + 2] = swap; } }
      return { position, normal, index, shade, tag, skinIndex, skinWeight, vertices: count, cells: total };
    },
  };
  return api;
}

/** The mesh data of `build()` as a geometry ready to be skinned. */
export function sculptGeometry(data) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(data.position, 3)); g.setAttribute("normal", new THREE.BufferAttribute(data.normal, 3));
  g.setAttribute("aShade", new THREE.BufferAttribute(data.shade, 1)); g.setAttribute("aTag", new THREE.BufferAttribute(data.tag, 1));
  g.setAttribute("skinIndex", new THREE.BufferAttribute(data.skinIndex, 4)); g.setAttribute("skinWeight", new THREE.BufferAttribute(data.skinWeight, 4));
  g.setIndex(new THREE.BufferAttribute(data.index, 1));
  return g;
}

/**
 * A skeleton being put together. `bone(name, parent, at, rest, order)` adds a bone whose joint is at
 * `at` (in the group's own space, in the pose the body is modelled in); `rest` is the turn it has in
 * that pose, so that a limb modelled at an angle still hinges square to itself.
 */
export function createRig(group) {
  const bones = [], parents = [], named = {};
  return { bones, parents, named,
    bone(name, parent, at, rest = null, order = "XYZ") {
      const b = new THREE.Bone(), above = parent ? named[parent] : null; b.name = name; (above || group).add(b);
      b.position.set(at[0], at[1], at[2]); if (above) { above.updateWorldMatrix(true, false); above.worldToLocal(b.position); }
      b.rotation.order = order; if (rest) b.rotation.set(rest[0], rest[1], rest[2]);
      b.userData.index = bones.length; b.userData.home = b.position.clone(); named[name] = b; bones.push(b); parents.push(above ? above.userData.index : -1);
      return b;
    },
    index: (name) => named[name].userData.index,
    /** Call once every bone is in place and still in the modelled pose. */
    skeleton() { group.updateMatrixWorld(true); return new THREE.Skeleton(bones); },
    /** A skinned mesh of `geometry` on this skeleton, inside the group. */
    skin(skeleton, geometry, material) { const mesh = new THREE.SkinnedMesh(geometry, material); group.add(mesh); mesh.bind(skeleton, new THREE.Matrix4()); mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true; return mesh; } };
}
