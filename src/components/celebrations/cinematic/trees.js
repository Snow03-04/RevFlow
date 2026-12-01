// Trees, grown rather than modelled. A skeleton is grown from a seed — a trunk that leans and
// tapers, limbs that fork, wander and thin out into twigs — and skinned with rings of vertices, so
// every tree has a silhouette of its own and real branches for the light to come through.
// After a fire: no leaves. Six kinds: a broad hardwood, a conifer with drooping boughs, a snag (a
// trunk snapped off, a few stubs left), a gnarled old tree that forks low and wide, a pole (a tall
// bare shaft with a tuft of stubs at its head) and a bush of dead stems.
import * as THREE from "three";
import { rng, lerp, clamp } from "./base";

const UP = new THREE.Vector3(0, 1, 0);
const tmp = new THREE.Vector3(), side = new THREE.Vector3();

/** Grow the skeleton of one tree: a list of limbs, each a run of points with a radius, and its level (0 = trunk). */
export function growTree(kind, seed, { height = 24, girth = 0.5 } = {}) {
  const r = rng(seed * 7919 + 13), limbs = [], tips = [];
  const jitter = (v, amount) => v.add(tmp.set(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(amount * 2));
  // a direction turned away from `dir` by `angle`, round it by `azimuth`
  const turned = (dir, angle, azimuth) => {
    side.crossVectors(dir, Math.abs(dir.y) > 0.9 ? tmp.set(1, 0, 0) : UP).normalize();
    const out = dir.clone().multiplyScalar(Math.cos(angle)).addScaledVector(side, Math.sin(angle));
    return out.applyAxisAngle(dir, azimuth).normalize();
  };
  function limb(origin, dir, length, radius, level, shape) {
    const steps = [14, 8, 5, 3][level] ?? 3, points = [origin.clone()], radii = [radius], dirs = [dir.clone()];
    const d = dir.clone(), p = origin.clone();
    for (let i = 1; i <= steps; i++) {
      const u = i / steps;
      jitter(d, shape.gnarl * (level === 0 ? 0.35 : 1)).addScaledVector(UP, shape.lift[Math.min(level, 2)] * (level === 0 ? 1 : u)).normalize();
      p.addScaledVector(d, length / steps);
      points.push(p.clone()); dirs.push(d.clone());
      radii.push(Math.max(0.012, radius * Math.pow(1 - u * (shape.broken && level === 0 ? 0.35 : 0.985), shape.taper)));
    }
    limbs.push({ points, radii, level, broken: !!(shape.broken && level === 0) });
    if (level >= 2) tips.push(points[points.length - 1].clone());
    if (level >= shape.levels) return;
    // the limbs that leave this one
    const count = shape.children[level], from = shape.from[level];
    for (let j = 0; j < count; j++) {
      const u = lerp(from, level === 0 ? shape.upTo : 0.92, (j + 0.2 + r() * 0.6) / count), at = u * steps, i0 = Math.min(steps - 1, Math.floor(at)), f = at - i0;
      const start = points[i0].clone().lerp(points[i0 + 1], f), along = dirs[i0].clone().lerp(dirs[i0 + 1], f).normalize();
      const here = lerp(radii[i0], radii[i0 + 1], f);
      const angle = shape.spread[level] * (0.75 + r() * 0.5), azimuth = j * 2.39996 + r() * 0.9 + seed;
      const reach = shape.reach(level, u, r) * length;
      limb(start, turned(along, angle, azimuth), reach, here * shape.thin[level] * (0.8 + r() * 0.3), level + 1, shape);
    }
  }
  const lean = new THREE.Vector3((r() - 0.5) * 0.16, 1, (r() - 0.5) * 0.16).normalize();
  const SHAPES = {
    // broad crown: the trunk divides low and the limbs keep dividing
    hardwood: { levels: 3, gnarl: 0.16, lift: [0.02, 0.1, 0.06], taper: 0.9, children: [5 + Math.floor(r() * 3), 4, 3], from: [0.32, 0.3, 0.35], upTo: 0.95, spread: [0.85, 0.75, 0.7], thin: [0.62, 0.6, 0.55],
      reach: (level, u) => (level === 0 ? 0.62 - u * 0.2 : level === 1 ? 0.6 - u * 0.15 : 0.55) * (0.8 + r() * 0.4) },
    // tall and straight, boughs in tiers that sag under their own length and shorten towards the top
    conifer: { levels: 2, gnarl: 0.035, lift: [0.01, -0.16, -0.05], taper: 1.05, children: [26 + Math.floor(r() * 10), 5, 0], from: [0.24, 0.25, 0], upTo: 0.97, spread: [1.45, 0.9, 0.8], thin: [0.3, 0.5, 0.5],
      reach: (level, u) => (level === 0 ? (0.34 * (1.08 - u)) : 0.36) * (0.75 + r() * 0.5) },
    // an old tree, forked near the ground: heavy crooked limbs that reach out as far as it is tall
    gnarled: { levels: 3, gnarl: 0.3, lift: [0.0, 0.16, 0.08], taper: 0.8, children: [4 + Math.floor(r() * 3), 3, 3], from: [0.16, 0.25, 0.3], upTo: 0.8, spread: [1.15, 0.9, 0.8], thin: [0.7, 0.62, 0.55],
      reach: (level, u) => (level === 0 ? 0.78 - u * 0.25 : 0.62) * (0.8 + r() * 0.4) },
    // a tall bare shaft, its few limbs short and all near the top
    pole: { levels: 2, gnarl: 0.05, lift: [0.005, 0.1, 0.0], taper: 0.75, children: [6 + Math.floor(r() * 4), 2, 0], from: [0.62, 0.3, 0], upTo: 0.98, spread: [1.1, 0.8, 0.7], thin: [0.26, 0.5, 0.5],
      reach: (level) => (level === 0 ? 0.13 + r() * 0.1 : 0.45) },
    // dead undergrowth: many thin stems from one foot
    bush: { levels: 3, gnarl: 0.35, lift: [0.0, 0.2, 0.15], taper: 0.7, children: [7, 4, 3], from: [0.05, 0.2, 0.3], upTo: 0.9, spread: [1.0, 0.8, 0.8], thin: [0.75, 0.6, 0.55],
      reach: (level) => (level === 0 ? 0.9 : 0.6) * (0.7 + r() * 0.5) },
    // what is left standing: a broken shaft and the stumps of its limbs
    snag: { levels: 2, gnarl: 0.1, lift: [0.0, 0.04, 0.0], taper: 0.7, broken: true, children: [2 + Math.floor(r() * 3), 2, 0], from: [0.4, 0.4, 0], upTo: 0.9, spread: [1.0, 0.8, 0.7], thin: [0.28, 0.5, 0.5],
      reach: (level) => (level === 0 ? 0.16 + r() * 0.16 : 0.5) },
  };
  const shape = SHAPES[kind] || SHAPES.hardwood, tall = kind === "snag" ? height * (0.35 + r() * 0.3) : height;
  limb(new THREE.Vector3(0, -0.6, 0), lean, tall + 0.6, girth, 0, shape);
  let reachXZ = 0, top = 0;
  for (const l of limbs) for (const p of l.points) { reachXZ = Math.max(reachXZ, Math.hypot(p.x, p.z)); top = Math.max(top, p.y); }
  return { kind, seed, limbs, tips, height: top, reach: reachXZ, girth };
}

/**
 * Skin a skeleton. `detail` 1 keeps every twig and round sections; lower values drop the finest
 * levels and use fewer sides (for trees far from the camera).
 * Attributes: position, normal, uv (u round the limb, v in metres along it / 4), aBend (how far a
 * vertex follows a gust or a blast: 0 at the foot, up to 1 at the tips; and a phase for swaying).
 */
export function skinTree(tree, { detail = 1 } = {}) {
  const sidesFor = detail >= 1 ? [12, 7, 5, 3] : detail >= 0.5 ? [8, 5, 3, 3] : [6, 3, 3, 3], maxLevel = detail >= 1 ? 3 : detail >= 0.5 ? 2 : 1;
  const position = [], normal = [], uv = [], bend = [], index = [];
  const r = rng(tree.seed * 31 + 7), t = new THREE.Vector3(), n = new THREE.Vector3(), b = new THREE.Vector3(), prev = new THREE.Vector3(), v = new THREE.Vector3();
  for (const limb of tree.limbs) {
    if (limb.level > maxLevel) continue;
    const sides = sidesFor[limb.level], pts = limb.points, count = pts.length, base = position.length / 3, phase = r();
    // a frame carried along the limb without twisting
    t.subVectors(pts[1], pts[0]).normalize(); n.crossVectors(t, Math.abs(t.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : UP).normalize(); b.crossVectors(t, n);
    let run = 0; const wrap = Math.max(1, Math.round((limb.radii[0] * 6.2832) / 1.6));
    for (let i = 0; i < count; i++) {
      if (i > 0) { prev.copy(t); t.subVectors(pts[Math.min(count - 1, i + 1)], pts[i - 1]).normalize(); const axis = v.crossVectors(prev, t); const s = axis.length();
        if (s > 1e-5) { const angle = Math.asin(Math.min(1, s)); axis.multiplyScalar(1 / s); n.applyAxisAngle(axis, angle); b.applyAxisAngle(axis, angle); } run += pts[i].distanceTo(pts[i - 1]); }
      const radius = limb.radii[i], y = pts[i].y, flex = clamp(y / Math.max(tree.height, 1)), level = limb.level;
      for (let k = 0; k <= sides; k++) {
        const a = (k / sides) * Math.PI * 2;
        // the foot of the trunk spreads into roots; every section is a little out of round
        let rr = radius; const lobes = level === 0 ? 1 + (0.9 * Math.exp(-Math.max(y, 0) / 0.8) + 0.25 * Math.exp(-Math.max(y, 0) / 2.5)) * (0.55 + 0.45 * Math.sin(a * 3 + tree.seed) * Math.sin(a * 5 + tree.seed * 2.3)) : 1;
        rr *= lobes * (1 + 0.07 * Math.sin(a * 2 + i * 1.7 + phase * 9) + 0.04 * Math.sin(a * 5 + i * 0.9));
        // a snag ends in splinters, anything else in a point
        if (i === count - 1) rr = limb.broken ? radius * (0.25 + 0.75 * Math.abs(Math.sin(a * 3.5 + tree.seed))) : radius * 0.25;
        const cx = Math.cos(a), sx = Math.sin(a), jag = limb.broken && i === count - 1 ? (0.5 + 0.5 * Math.sin(a * 4 + tree.seed * 3)) * radius * 3.2 : 0;
        position.push(pts[i].x + (n.x * cx + b.x * sx) * rr + t.x * jag, pts[i].y + (n.y * cx + b.y * sx) * rr + t.y * jag, pts[i].z + (n.z * cx + b.z * sx) * rr + t.z * jag);
        normal.push(n.x * cx + b.x * sx, n.y * cx + b.y * sx, n.z * cx + b.z * sx);
        uv.push((k / sides) * wrap, run / 4);
        bend.push(Math.pow(flex, 1.6) * (level === 0 ? 0.55 : 0.55 + 0.15 * level) + (level > 0 ? (i / (count - 1)) * 0.3 : 0), phase);
      }
    }
    for (let i = 0; i < count - 1; i++) for (let k = 0; k < sides; k++) {
      const a0 = base + i * (sides + 1) + k, a1 = a0 + 1, b0 = a0 + sides + 1, b1 = b0 + 1;
      index.push(a0, a1, b0, a1, b1, b0);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute("aBend", new THREE.Float32BufferAttribute(bend, 2));
  geometry.setIndex(index);
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  return geometry;
}

/** The limbs as capsules `[ax, ay, az, bx, by, bz, radius]` in the tree's own space: what a camera must not fly through. */
export function treeCapsules(tree, { maxLevel = 3 } = {}) {
  const out = [];
  for (const limb of tree.limbs) { if (limb.level > maxLevel) continue; for (let i = 0; i < limb.points.length - 1; i++) { const a = limb.points[i], b = limb.points[i + 1]; out.push([a.x, a.y, a.z, b.x, b.y, b.z, Math.max(limb.radii[i], limb.radii[i + 1])]); } }
  return out;
}
/** Distance from point (px, py, pz) to the nearest capsule surface (negative inside). */
export function capsuleDistance(capsules, px, py, pz) {
  let best = Infinity;
  for (const c of capsules) {
    const abx = c[3] - c[0], aby = c[4] - c[1], abz = c[5] - c[2], apx = px - c[0], apy = py - c[1], apz = pz - c[2];
    const h = clamp((apx * abx + apy * aby + apz * abz) / (abx * abx + aby * aby + abz * abz || 1e-9));
    const d = Math.hypot(apx - abx * h, apy - aby * h, apz - abz * h) - c[6];
    if (d < best) best = d;
  }
  return best;
}
