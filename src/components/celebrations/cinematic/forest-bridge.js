// 20 000 — the bridge. Planks on two ropes over a river of lava: old boards of different widths,
// some split, one or two gone; rope rails on leaning posts. It hangs in a shallow curve, dips
// under every step and swings a little — the same numbers move its boards (in the vertex shader)
// and whoever is running over it (`offsetAt`).
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { rng } from "./base";

// in the bridge's own space it runs from z = 0 (the near bank) to z = -uSpan.x; uSpan = (length, sag, sway), uDip = (first, second harmonic)
export const BRIDGE_PARS = /* glsl */ `uniform vec3 uSpan; uniform vec2 uDip;
vec3 bridgeShift(vec3 p) { float u = clamp(-p.z / uSpan.x, 0., 1.), belly = 4. * u * (1. - u);
  return vec3(uSpan.z * belly, -uSpan.y * belly + uDip.x * sin(3.14159 * u) + uDip.y * sin(6.28318 * u), 0.); }`;
export const BRIDGE_VERTEX = /* glsl */ `transformed += bridgeShift(position);`;

/**
 * `material(hooks)` returns the lit material of the scene for a baked surface with the given hooks (so the fires light
 * the wood as they light everything else). Returns `{ group, uniforms, offsetAt(u), length, width, gaps }`.
 */
export function createBridge({ length, width = 1.75, planks, rope, seed = 9 }) {
  const r = rng(seed), group = new THREE.Group();
  const uniforms = { uSpan: { value: new THREE.Vector3(length, 0.42, 0) }, uDip: { value: new THREE.Vector2(0, 0) } };
  const wood = [], cord = [], gaps = [];
  // ---- the deck: boards of uneven width and length, each a little out of line; here and there one is missing
  let z = -0.12;
  while (z > -length + 0.1) {
    const deep = 0.17 + r() * 0.09, gap = 0.018 + r() * 0.03;
    if (z < -3 && z > -length + 3 && r() < 0.075) { gaps.push(-z + deep / 2); z -= deep + gap; continue; }       // a board gone: the lava shows through
    const w = width * (0.93 + r() * 0.12), g = new THREE.BoxGeometry(w, 0.045, deep, 6, 1, 1);
    // the grain runs along the board; each takes its own strip of the baked planks
    const p = g.getAttribute("position"), uv = g.getAttribute("uv"), row = Math.floor(r() * 8), slide = r();
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) / width) * 0.42 + slide, (row + 0.5 + (p.getZ(i) / deep) * 0.84) / 8);
    // worn: the ends droop and the middle is hollowed by feet
    for (let i = 0; i < p.count; i++) { const x = p.getX(i) / (w / 2); p.setY(i, p.getY(i) - 0.012 * (1 - x * x) * (p.getY(i) > 0 ? 1 : 0) - 0.01 * Math.pow(Math.abs(x), 3)); }
    g.rotateY((r() - 0.5) * 0.07); g.rotateZ((r() - 0.5) * 0.04); g.translate((r() - 0.5) * 0.07, (r() - 0.5) * 0.014, z - deep / 2);
    wood.push(g); z -= deep + gap;
  }
  // the two ropes the boards are lashed to, and a beam at each bank
  for (const side of [-1, 1]) { const g = new THREE.CylinderGeometry(0.045, 0.045, length, 8, 24); g.rotateX(Math.PI / 2); g.translate(side * width * 0.4, -0.05, -length / 2); cord.push(g); }
  for (const end of [0.1, -length - 0.1]) { const g = new THREE.BoxGeometry(width + 0.7, 0.2, 0.3); g.translate(0, -0.1, end); const uv = g.getAttribute("uv"); for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.5, uv.getY(i) * 0.125); wood.push(g); }
  // ---- the rails: posts that lean, a rope from head to head that hangs between them, a second one lower
  const posts = []; for (let d = 0; d <= length + 0.01; d += length / Math.round(length / 3.3)) posts.push(d);
  for (const side of [-1, 1]) {
    const heads = [];
    for (const d of posts) { const lean = (r() - 0.5) * 0.14, tall = 1.05 + r() * 0.16, g = new THREE.CylinderGeometry(0.04, 0.055, tall, 7); g.translate(0, tall / 2 - 0.08, 0); g.rotateZ(lean - side * 0.05); g.rotateX((r() - 0.5) * 0.1);
      const x = side * (width / 2 + 0.06); g.translate(x, 0, -d); const uv = g.getAttribute("uv"); for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.3, uv.getY(i) * 0.125 + 0.25); wood.push(g);
      heads.push(new THREE.Vector3(x - Math.sin(lean - side * 0.05) * (tall - 0.12), tall - 0.14, -d)); }
    for (const drop of [0, 0.5]) { const points = [];
      for (let i = 0; i < heads.length - 1; i++) { const a = heads[i], b = heads[i + 1]; for (let k = 0; k < 6; k++) { const u = k / 6; points.push(new THREE.Vector3(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u - drop - 4 * u * (1 - u) * (0.1 + drop * 0.08), a.z + (b.z - a.z) * u)); } }
      points.push(heads[heads.length - 1].clone().setY(heads[heads.length - 1].y - drop));
      cord.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), points.length * 2, 0.022, 6)); }
  }
  const deck = new THREE.Mesh(mergeGeometries(wood), planks), ropes = new THREE.Mesh(mergeGeometries(cord), rope);
  for (const g of [...wood, ...cord]) g.dispose();
  for (const mesh of [deck, ropes]) { mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; if (mesh.material.userData.depthMaterial) mesh.customDepthMaterial = mesh.material.userData.depthMaterial; group.add(mesh); }
  return { group, uniforms, length, width, gaps,
    /** How far the deck is from where it was built, `u` of the way across (0–1): [sideways, up]. */
    offsetAt(u) { const k = Math.min(1, Math.max(0, u)), belly = 4 * k * (1 - k), s = uniforms.uSpan.value, d = uniforms.uDip.value;
      return [s.z * belly, -s.y * belly + d.x * Math.sin(Math.PI * k) + d.y * Math.sin(2 * Math.PI * k)]; },
    dispose() { deck.geometry.dispose(); ropes.geometry.dispose(); } };
}
