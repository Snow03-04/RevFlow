// The amount, as a solid object. The outline of each character is traced from the numeral face
// of the celebrations (Impact, see numeral-font.ts) and extruded into real geometry with a rounded bevel, so every edge is an edge of a mesh:
// antialiased by the multisampling, lit by the scene's lights, shadowed, and mirroring whatever
// surrounds it. A distance field of the same outline gives the faces their relief (a polished
// rim around a recessed, satin floor) and the neon and molten finishes their lines.
import * as THREE from "three";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { NOISE } from "./base";
import { inject } from "./materials";

export const formatAmount = (amount) => String(Math.round(amount)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");

// ---------------------------------------------------------------------------------------------- tracing
const INF = 1e20;
function edt1d(grid, offset, stride, length, f, v, z) {
  v[0] = 0; z[0] = -INF; z[1] = INF; f[0] = grid[offset];
  for (let q = 1, k = 0, s = 0; q < length; q++) {
    f[q] = grid[offset + q * stride];
    const q2 = q * q;
    do { const r = v[k]; s = (f[q] - f[r] + q2 - r * r) / (q - r) / 2; } while (s <= z[k] && --k > -1);
    k++; v[k] = q; z[k] = s; z[k + 1] = INF;
  }
  for (let q = 0, k = 0; q < length; q++) { while (z[k + 1] < q) k++; const r = v[k], qr = q - r; grid[offset + q * stride] = f[r] + qr * qr; }
}
function edt(data, width, height) {
  const size = Math.max(width, height), f = new Float64Array(size), z = new Float64Array(size + 1), v = new Uint16Array(size);
  for (let x = 0; x < width; x++) edt1d(data, x, width, height, f, v, z);
  for (let y = 0; y < height; y++) edt1d(data, y * width, 1, width, f, v, z);
}

/** Closed outlines of everything opaque in `alpha` (0–1, row-major), at the half-way level, with sub-pixel corners. */
function outlines(alpha, W, H) {
  const next = new Map(), at = new Map();
  const value = (x, y) => alpha[y * W + x] - 0.5;
  // where the outline crosses an edge of the grid; edges are numbered so neighbouring cells agree
  const cross = (x, y, vertical) => {
    const a = value(x, y), b = vertical ? value(x, y + 1) : value(x + 1, y), t = a / (a - b);
    return vertical ? [x, y + t] : [x + t, y];
  };
  const edge = (x, y, vertical) => (y * W + x) * 2 + (vertical ? 1 : 0);
  for (let y = 0; y < H - 1; y++) for (let x = 0; x < W - 1; x++) {
    const v0 = value(x, y), v1 = value(x + 1, y), v2 = value(x + 1, y + 1), v3 = value(x, y + 1);
    const code = (v0 > 0 ? 1 : 0) | (v1 > 0 ? 2 : 0) | (v2 > 0 ? 4 : 0) | (v3 > 0 ? 8 : 0);
    if (code === 0 || code === 15) continue;
    // the four edges of the cell: top, right, bottom, left; each pair below cuts off the corner named with it
    const E = [[x, y, false], [x + 1, y, true], [x, y + 1, false], [x, y, true]], C = [[x, y, v0], [x + 1, y, v1], [x + 1, y + 1, v2], [x, y + 1, v3]];
    const middle = (v0 + v1 + v2 + v3) / 4 > 0;
    let pairs;
    switch (code) {
      case 1: case 14: pairs = [[3, 0, 0]]; break;
      case 2: case 13: pairs = [[0, 1, 1]]; break;
      case 4: case 11: pairs = [[1, 2, 2]]; break;
      case 8: case 7: pairs = [[2, 3, 3]]; break;
      case 3: case 12: pairs = [[3, 1, 0]]; break;
      case 6: case 9: pairs = [[0, 2, 1]]; break;
      case 5: pairs = middle ? [[0, 1, 1], [2, 3, 3]] : [[3, 0, 0], [1, 2, 2]]; break;
      default: pairs = middle ? [[3, 0, 0], [1, 2, 2]] : [[0, 1, 1], [2, 3, 3]]; break;   // 10
    }
    for (const [ea, eb, corner] of pairs) {
      let a = E[ea], b = E[eb], pa = cross(...a), pb = cross(...b);
      // walk every piece the same way round: what is inside stays on the same hand
      const [cx, cy, cv] = C[corner], side = (pb[0] - pa[0]) * (cy - pa[1]) - (pb[1] - pa[1]) * (cx - pa[0]);
      if (side * (cv > 0 ? 1 : -1) < 0) { [a, b] = [b, a]; [pa, pb] = [pb, pa]; }
      const from = edge(...a); next.set(from, edge(...b)); at.set(from, pa);
    }
  }
  const loops = [];
  for (const start of next.keys()) {
    if (!at.has(start)) continue;
    const loop = []; let e = start, guard = 0;
    while (at.has(e) && guard++ < 4_000_000) { loop.push(at.get(e)); at.delete(e); e = next.get(e); }
    if (loop.length > 8) loops.push(loop);
  }
  return loops;
}
/** Drop the points a curve does not need (never further than `tolerance` from the original). */
function simplify(loop, tolerance) {
  const n = loop.length; let far = 0, best = -1;
  for (let i = 1; i < n; i++) { const d = (loop[i][0] - loop[0][0]) ** 2 + (loop[i][1] - loop[0][1]) ** 2; if (d > best) { best = d; far = i; } }
  const keep = new Uint8Array(n); keep[0] = keep[far] = 1;
  const span = (a, b) => {           // indices a < b along the loop (b may be n, meaning back to 0)
    const stack = [[a, b]];
    while (stack.length) {
      const [i, j] = stack.pop(); if (j - i < 2) continue;
      const p = loop[i], q = loop[j % n], dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy) || 1e-9;
      let worst = -1, index = -1;
      for (let k = i + 1; k < j; k++) { const d = Math.abs((loop[k][0] - p[0]) * dy - (loop[k][1] - p[1]) * dx) / len; if (d > worst) { worst = d; index = k; } }
      if (worst > tolerance) { keep[index] = 1; stack.push([i, index], [index, j]); }
    }
  };
  span(0, far); span(far, n);
  return loop.filter((_, i) => keep[i]);
}
/** The same outline with a point at least every `step`: a straight side can then bend with whatever deforms the solid. */
function densify(loop, step) {
  const out = [];
  for (let i = 0, n = loop.length; i < n; i++) { const p = loop[i], q = loop[(i + 1) % n], pieces = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / step));
    for (let k = 0; k < pieces; k++) out.push([p[0] + ((q[0] - p[0]) * k) / pieces, p[1] + ((q[1] - p[1]) * k) / pieces]); }
  return out;
}
const area = (loop) => { let a = 0; for (let i = 0, n = loop.length; i < n; i++) { const p = loop[i], q = loop[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
function inside(point, loop) {
  let c = false; const [x, y] = point;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) { const a = loop[i], b = loop[j]; if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) c = !c; }
  return c;
}

/**
 * The characters of `text` in the page's font as shapes: capital height 1, baseline at y = -0.5,
 * centred on x = 0. Also the distance field of the same drawing, for relief and lines on the faces.
 */
export function traceText(text, family, { px = 300, spread = 46, dense = 0 } = {}) {
  const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d");
  // (the face has one weight: asked for a heavier one, a browser would only smear its narrow counters)
  const font = `${px}px ${family}`, tracking = `${px * 0.012}px`;
  // the figures stand as close as the face sets them, with room for their bevels; the space between thousands stays a thin one
  const tighten = () => { try { ctx.letterSpacing = tracking; ctx.wordSpacing = `${px * 0.02}px`; } catch { /* older browsers keep their default spacing */ } };
  ctx.font = font; tighten();
  const metrics = ctx.measureText(text), pad = spread + 10;
  const cap = ctx.measureText("0").actualBoundingBoxAscent || px * 0.72;
  const ascent = Math.max(metrics.actualBoundingBoxAscent || 0, cap), descent = Math.max(metrics.actualBoundingBoxDescent || 0, 2);
  const left = metrics.actualBoundingBoxLeft || 0, inkWidth = left + (metrics.actualBoundingBoxRight || metrics.width);
  const W = Math.ceil(inkWidth + pad * 2), H = Math.ceil(ascent + descent + pad * 2);
  canvas.width = W; canvas.height = H;
  ctx.font = font; ctx.fillStyle = "#fff"; ctx.textBaseline = "alphabetic"; tighten();
  const baseline = pad + ascent; ctx.fillText(text, pad + left, baseline);
  const rgba = ctx.getImageData(0, 0, W, H).data, n = W * H, alpha = new Float32Array(n);
  for (let i = 0; i < n; i++) alpha[i] = rgba[i * 4 + 3] / 255;
  const scale = 1 / cap, cx = pad + inkWidth / 2, cy = baseline - cap / 2;
  const toObject = ([x, y]) => [(x - cx) * scale, (cy - y) * scale];
  const loops = outlines(alpha, W, H).map((loop) => simplify(loop, 0.09).map(toObject)).filter((loop) => loop.length > 3 && Math.abs(area(loop)) > 1e-5)
    .map((loop) => (dense > 0 ? densify(loop, dense) : loop));
  // which outlines are holes: those that lie inside an odd number of the others
  const depth = loops.map((loop, i) => loops.reduce((d, other, j) => d + (i !== j && inside(loop[0], other) ? 1 : 0), 0));
  const shapes = [];
  loops.forEach((loop, i) => {
    if (depth[i] % 2) return;
    const shape = new THREE.Shape(loop.map(([x, y]) => new THREE.Vector2(x, y)));
    loops.forEach((hole, j) => { if (depth[j] === depth[i] + 1 && inside(hole[0], loop)) shape.holes.push(new THREE.Path(hole.map(([x, y]) => new THREE.Vector2(x, y)))); });
    shapes.push(shape);
  });
  // the distance field: 0.5 on the outline, rising inside
  const outer = new Float64Array(n), inner = new Float64Array(n);
  for (let i = 0; i < n; i++) { const a = alpha[i]; outer[i] = a === 1 ? 0 : a === 0 ? INF : Math.pow(Math.max(0, 0.5 - a), 2); inner[i] = a === 1 ? INF : a === 0 ? 0 : Math.pow(Math.max(0, a - 0.5), 2); }
  edt(outer, W, H); edt(inner, W, H);
  const half = new Uint16Array(n);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x, d = Math.sqrt(outer[i]) - Math.sqrt(inner[i]); half[(H - 1 - y) * W + x] = THREE.DataUtils.toHalfFloat(Math.max(0, Math.min(1, 0.5 - d / (2 * spread)))); }
  const texture = new THREE.DataTexture(half, W, H, THREE.RedFormat, THREE.HalfFloatType);
  texture.minFilter = texture.magFilter = THREE.LinearFilter; texture.unpackAlignment = 1; texture.needsUpdate = true;
  return { shapes, loops, width: inkWidth * scale, height: 1,
    // object xy → field uv, and how far (object units) the field reaches either side of the outline
    field: { texture, map: new THREE.Vector4(1 / (scale * W), 1 / (scale * H), cx / W, 1 - cy / H), reach: spread * scale } };
}

// ---------------------------------------------------------------------------------------------- the solid
function solid(traced, depth, bevel) {
  const geometry = new THREE.ExtrudeGeometry(traced.shapes, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 5, curveSegments: 1, steps: 1 });
  geometry.translate(0, 0, -depth - bevel);                          // the front face at z = 0, the body behind it
  // which triangles are the flat front and back: they stay flat while every other edge is smoothed or creased by its angle
  const position = geometry.getAttribute("position"), flat = new Float32Array(position.count);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), nrm = new THREE.Vector3();
  for (let i = 0; i < position.count; i += 3) {
    a.fromBufferAttribute(position, i); b.fromBufferAttribute(position, i + 1); c.fromBufferAttribute(position, i + 2);
    nrm.subVectors(b, a).cross(c.sub(a)).normalize();
    const f = nrm.z > 0.999 ? 1 : nrm.z < -0.999 ? -1 : 0; flat[i] = flat[i + 1] = flat[i + 2] = f;
  }
  const creased = toCreasedNormals(geometry, 0.62);
  const normal = creased.getAttribute("normal");
  for (let i = 0; i < normal.count; i++) if (flat[i]) normal.setXYZ(i, 0, 0, flat[i]);
  creased.setAttribute("aFace", new THREE.Float32BufferAttribute(Float32Array.from(flat, (f) => (f > 0 ? 1 : 0)), 1));
  creased.computeBoundingBox(); creased.computeBoundingSphere();
  return creased;
}

const PARS_VERT = /* glsl */ `attribute float aFace; varying float vFace; varying vec3 vAxisX, vAxisY;`;
const VERT = /* glsl */ `vFace = aFace; vAxisX = normalize(normalMatrix * vec3(1., 0., 0.)); vAxisY = normalize(normalMatrix * vec3(0., 1., 0.));`;
const PARS_FRAG = /* glsl */ `
uniform sampler2D uField; uniform vec4 uFieldMap; uniform float uFieldReach, uDepth, uTime, uPower, uHeat, uSweep; uniform vec3 uColorA, uColorB;
varying float vFace; varying vec3 vAxisX, vAxisY;
${NOISE}
// how far inside the outline this point of the face is (object units), and the direction that leads further in
float inset(vec2 p) { return (texture2D(uField, p * uFieldMap.xy + uFieldMap.zw).r - .5) * 2. * uFieldReach; }
vec2 inward(vec2 p) { float e = .006; vec2 g = vec2(inset(p + vec2(e, 0.)) - inset(p - vec2(e, 0.)), inset(p + vec2(0., e)) - inset(p - vec2(0., e))); float l = length(g); return l > 1e-6 ? g / l : vec2(0.); }
// light from temperature: deep red, orange, yellow, white
vec3 incandescent(float t) { return vec3(smoothstep(0., .42, t) * 1.9 + t * .7, smoothstep(.34, 1.02, t) * 1.25 * t, smoothstep(.82, 1.5, t) * 1.1) ; }
`;

const FINISH = {
  // Minted metal: a mirror-polished rim, a cove, and a satin floor sunk inside every character.
  metal: ({ tone = 1, bevel }) => { const RIM = (bevel + 0.012).toFixed(4), COVE = (bevel + 0.046).toFixed(4); return {
    material: new THREE.MeshPhysicalMaterial({ color: new THREE.Color().setRGB(1, 0.66, 0.2).lerp(new THREE.Color().setRGB(0.9, 0.92, 0.95), 1 - tone), metalness: 1, roughness: 0.1, envMapIntensity: 1.25 }),
    hooks: {
      surface: /* glsl */ `
        float fIn = inset(vObject.xy), rim = ${RIM}, cove = ${COVE};
        float floorMask = vFace * smoothstep(rim, cove, fIn);
        // satin on the floor: fine brushing along the line of text, gone before it could shimmer
        float fineW = fwidth(vObject.y) * 520.; float brushed = (vnoise(vec2(vObject.x * 9., vObject.y * 520.)) - .5) * smoothstep(1.3, .35, fineW);
        roughnessFactor = mix(roughnessFactor, .3 + brushed * .14, floorMask);`,
      color: /* glsl */ `{ float fI = inset(vObject.xy); float sunk = vFace * smoothstep(${RIM}, ${COVE}, fI);
        // the walls of the cove shade the floor beside them
        diffuseColor.rgb *= mix(1., .93 - .06 * exp(-(fI - ${COVE}) * 26.), sunk); }`,
      normal: /* glsl */ `if (vFace > .5) { float fI = inset(vObject.xy), r0 = ${RIM}, r1 = ${COVE};
        float slope = smoothstep(r0, mix(r0, r1, .45), fI) * (1. - smoothstep(mix(r0, r1, .55), r1, fI)) * 1.0;
        vec2 dir = inward(vObject.xy) * slope; float fineW = fwidth(vObject.y) * 520.;
        float tilt = (vnoise(vec2(vObject.x * 9., vObject.y * 520. + 3.)) - .5) * .06 * smoothstep(r0, r1, fI) * smoothstep(1.3, .35, fineW);
        normal = normalize(vAxisX * dir.x + vAxisY * (dir.y + tilt) + normal); }`,
      // a band of light that crosses the faces when the sequence asks for it
      emissive: /* glsl */ `{ float band = exp(-pow((vObject.x * .5 - vObject.y * .32 - uSweep) * 3.2, 2.)); totalEmissiveRadiance += diffuseColor.rgb * band * uPower * (.25 + .75 * vFace); }`,
    },
  }; },
  // Neon: a body of dark chrome that mirrors the scene, and two tubes of light following every character.
  neon: ({ bevel }) => ({
    material: new THREE.MeshPhysicalMaterial({ color: 0x0a0312, metalness: 1, roughness: 0.24, envMapIntensity: 0.42, clearcoat: 1, clearcoatRoughness: 0.06 }),
    hooks: {
      emissive: /* glsl */ `{ float fI = inset(vObject.xy), a0 = ${(bevel + 0.026).toFixed(4)}, a1 = ${(bevel + 0.094).toFixed(4)}, rA = .022, rB = .017;
        float dA = abs(fI - a0), dB = abs(fI - a1), lift = smoothstep(-.55, .55, vObject.y);
        float flick = .95 + .05 * sin(uTime * 37. + vObject.x * 3.) * sin(uTime * 23.7);
        // two glass tubes follow every outline: round, hottest along their axis, each in a pool of its own light
        float tubeA = smoothstep(rA, rA * .3, dA), tubeB = smoothstep(rB, rB * .3, dB), coreA = smoothstep(rA * .55, 0., dA), coreB = smoothstep(rB * .55, 0., dB);
        float poolA = exp(-dA * 21.), poolB = exp(-dB * 26.);
        vec3 pink = uColorA, purple = uColorB, hot = mix(pink, purple, .25 * (1. - lift));
        vec3 lit = mix(hot, vec3(1.1, .5, .85), coreA * .4) * tubeA * 2.5 + hot * poolA * .05
          + mix(purple, vec3(.66, .48, 1.2), coreB * .4) * tubeB * 2.9 + purple * poolB * .05;
        // the face between them is lit acrylic: purple at the foot of each character, pink at its head
        lit += mix(purple, pink, lift) * (.006 + .012 * smoothstep(a0, a1, fI));
        lit *= vFace;
        // the sides carry the colour back into the body
        float back = clamp(-vObject.z / uDepth, 0., 1.); lit += mix(pink, purple, smoothstep(0., .6, back)) * (1. - vFace) * (.3 * exp(-back * 10.) + .005 + .03 * exp(-back * 2.));
        totalEmissiveRadiance += lit * uPower * flick; }`,
    },
  }),
  // Molten: a crust of dark rock cracking over metal that glows from red to white, hottest at the edges.
  molten: () => ({
    material: new THREE.MeshStandardMaterial({ color: 0x120a08, metalness: 0.15, roughness: 0.82, envMapIntensity: 0.6 }),
    hooks: {
      fragmentPars: /* glsl */ `float crustAt(vec2 q) { return fbm7(q + vec2(0., -uTime * .05)); }
        float veinsAt(vec2 q) { return smoothstep(.085, .0, abs(fbm(q * 2.1 + vec2(uTime * .03, -uTime * .1)) - .5)) + smoothstep(.05, .0, abs(fbm(q * 5.3 - vec2(0., uTime * .16)) - .5)) * .55; }`,
      normal: /* glsl */ `{ vec2 q = (vFace > .5 ? vObject.xy : vObject.xy + vObject.z * vec2(.7, .45)) * 4.6; float e = .02;
        float c0 = crustAt(q), cx = crustAt(q + vec2(e, 0.)), cy = crustAt(q + vec2(0., e));
        normal = normalize(normal + (vAxisX * (c0 - cx) + vAxisY * (c0 - cy)) / e * .22); }`,
      emissive: /* glsl */ `{ vec2 q = (vFace > .5 ? vObject.xy : vObject.xy + vObject.z * vec2(.7, .45)) * 4.6;
        float crust = crustAt(q), veins = veinsAt(q), fI = inset(vObject.xy);
        float edge = vFace * (exp(-max(fI, 0.) * 26.) * .75 + exp(-max(fI, 0.) * 6.) * .3);
        float back = clamp(-vObject.z / uDepth, 0., 1.);
        float temp = smoothstep(.4, .8, crust) * .3 + veins * .5 + edge * .8 + (1. - vFace) * (.34 * exp(-back * 2.6) + .06);
        temp = temp * (.82 + .18 * sin(uTime * 2.3 + crust * 23.)) + uHeat * (1.1 + .5 * vFace);
        totalEmissiveRadiance += incandescent(temp) * vec3(1., .42, .3) * uPower * 2.1;
        // where it glows it is liquid: smooth and bright; the crust stays rough
        diffuseColor.rgb *= 1. - smoothstep(.2, .8, temp) * .8; }`,
      surface: /* glsl */ `{ vec2 q = (vFace > .5 ? vObject.xy : vObject.xy + vObject.z * vec2(.7, .45)) * 4.6; roughnessFactor = mix(.9, .35, veinsAt(q) * .7); }`,
    },
  }),
};

/**
 * The amount and its currency sign as one block: capital height 1, centred on the origin, front
 * faces at z = 0 looking down +z. `finish` is "metal" (with `tone` from platinum 0 to gold 1),
 * "neon" or "molten". Drive it through `uniforms`: uPower (light of its own), uHeat (white-hot),
 * uSweep (position of the travelling glint), uTime, uColorA/uColorB (neon colours).
 * `edges` are points along the outline of every character `[x, y, nx, ny]` (block space), for
 * whatever a scene wants to hang on them: flames, sparks.
 *
 * A scene that does something of its own to the amount (melts it, breaks its light) adds to the finish with `extra`:
 * `(which, traced) => ({ uniforms, vertexPars, vertex, normalVertex, fragmentPars, color, surface, normal, emissive, final })`,
 * called for the figures (`which` 0) and for the currency sign (1). `vertex` may move `transformed` (the shadow follows);
 * `normalVertex` runs where `objectNormal` can still be turned to match. `dense` puts a point at least that often along
 * every outline, so that straight sides can bend.
 */
export function createAmount(text, symbol, symbolFirst, family, { finish = "metal", tone = 1, depth = 0.3, bevel = 0.028, air = null, signScale = 0.64, extra = null, dense = 0 } = {}) {
  const uniforms = { uTime: { value: 0 }, uPower: { value: 0 }, uHeat: { value: 0 }, uSweep: { value: -9 }, uDepth: { value: depth },
    uColorA: { value: new THREE.Vector3(1, 0.12, 0.62) }, uColorB: { value: new THREE.Vector3(0.48, 0.14, 1) } };
  const block = new THREE.Group(), parts = [], edges = [];
  const make = (string, scale) => {
    const traced = traceText(string, family, { dense: dense / scale });
    const cut = scale < 1 ? bevel : bevel / scale;   // (the bars of a currency sign are thin: its edge is cut finer than the figures')
    const { material, hooks } = FINISH[finish]({ tone, bevel: cut }), more = extra ? extra(parts.length, traced) : {}, join = (key) => (hooks[key] || "") + (more[key] || "");
    inject(material, { ...hooks, air, uniforms: { ...uniforms, uField: { value: traced.field.texture }, uFieldMap: { value: traced.field.map }, uFieldReach: { value: traced.field.reach }, ...(more.uniforms || {}) },
      vertexPars: PARS_VERT + (more.vertexPars || ""), vertex: more.vertex || "", fragmentPars: PARS_FRAG + join("fragmentPars"),
      color: join("color"), surface: join("surface"), normal: join("normal"), emissive: join("emissive"), final: join("final") });
    // (the varyings are set without touching the vertices, so the stock shadow pass still fits)
    const compile = material.onBeforeCompile;
    material.onBeforeCompile = (shader, renderer) => { compile(shader, renderer); shader.vertexShader = shader.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>\n${VERT}`);
      if (more.normalVertex) shader.vertexShader = shader.vertexShader.replace("#include <beginnormal_vertex>", `#include <beginnormal_vertex>\n${more.normalVertex}`); };
    const mesh = new THREE.Mesh(solid(traced, depth / scale, cut), material);
    if (material.userData.depthMaterial) mesh.customDepthMaterial = material.userData.depthMaterial;
    mesh.scale.setScalar(scale); mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.userData = { traced, scale, width: traced.width * scale };
    block.add(mesh); parts.push(mesh);
    return mesh;
  };
  const numeral = make(text, 1), sign = make(symbol, signScale), gap = 0.09;
  const width = numeral.userData.width + gap + sign.userData.width;
  numeral.position.x = (symbolFirst ? 1 : -1) * (width - numeral.userData.width) / 2;
  sign.position.set((symbolFirst ? -1 : 1) * (width - sign.userData.width) / 2, -0.5 + signScale * 0.5, 0);
  for (const mesh of parts) for (const loop of mesh.userData.traced.loops) for (let i = 0; i < loop.length; i++) {
    const p = loop[i], q = loop[(i + 1) % loop.length], dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy) || 1;
    edges.push([p[0] * mesh.scale.x + mesh.position.x, p[1] * mesh.scale.y + mesh.position.y, dy / len, -dx / len, len * mesh.scale.x]);
  }
  return { block, numeral, sign, parts, width, height: 1, depth, uniforms, edges,
    dispose() { for (const mesh of parts) { mesh.geometry.dispose(); mesh.material.dispose(); mesh.userData.traced.field.texture.dispose(); } } };
}

/**
 * A word in the same face and the same finishes as the amounts, as one solid: capital height 1, centred on the
 * origin, front faces at z = 0 looking down +z. For what a scene wants written in metal (a pendant).
 */
export function createLettering(text, family, { finish = "metal", tone = 1, depth = 0.3, bevel = 0.028, air = null } = {}) {
  const uniforms = { uTime: { value: 0 }, uPower: { value: 0 }, uHeat: { value: 0 }, uSweep: { value: -9 }, uDepth: { value: depth },
    uColorA: { value: new THREE.Vector3(1, 0.12, 0.62) }, uColorB: { value: new THREE.Vector3(0.48, 0.14, 1) } };
  const traced = traceText(text, family), { material, hooks } = FINISH[finish]({ tone, bevel });
  inject(material, { ...hooks, air, uniforms: { ...uniforms, uField: { value: traced.field.texture }, uFieldMap: { value: traced.field.map }, uFieldReach: { value: traced.field.reach } },
    vertexPars: PARS_VERT, vertex: "", fragmentPars: PARS_FRAG + (hooks.fragmentPars || "") });
  const compile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => { compile(shader, renderer); shader.vertexShader = shader.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>\n${VERT}`); };
  const mesh = new THREE.Mesh(solid(traced, depth, bevel), material);
  mesh.castShadow = true;
  return { mesh, material, width: traced.width, uniforms, dispose() { mesh.geometry.dispose(); material.dispose(); traced.field.texture.dispose(); } };
}

// ---------------------------------------------------------------------------------------------- a room to mirror
/**
 * A photographer's studio for polished metal to reflect when nothing else surrounds it: a dark
 * room, soft boxes of several sizes, a strip of light near the floor. `warm` 0 → cool daylight
 * (platinum), 1 → tungsten and amber (gold). Returns the environment texture (dispose with the scene).
 */
export function studioEnvironment(film, { warm = 1 } = {}) {
  const scene = new THREE.Scene();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(50, 48, 24), new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: { uWarm: { value: warm } },
    vertexShader: `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: /* glsl */ `varying vec3 vDir; uniform float uWarm;
      float box(vec3 d, vec3 c, vec2 ext, float softness) { vec3 n = normalize(c), u = normalize(cross(vec3(0., 1., 0.), n)), v = cross(n, u); float t = dot(d, n); if (t < .05) return 0.; vec3 p = d / t;
        vec2 q = abs(vec2(dot(p, u), dot(p, v))) - ext; return smoothstep(softness, 0., max(q.x, q.y)); }
      void main() { vec3 d = normalize(vDir);
        vec3 key = mix(vec3(1., 1.02, 1.08), vec3(1.1, .86, .58), uWarm), fill = mix(vec3(.75, .85, 1.1), vec3(1., .62, .3), uWarm), rimc = mix(vec3(1.), vec3(1.05, .95, .8), uWarm);
        vec3 col = mix(vec3(.012, .012, .016), mix(vec3(.07, .08, .1), vec3(.1, .06, .03), uWarm), smoothstep(-.4, .9, d.y)) * mix(.35, 1., smoothstep(-.8, .1, d.y));
        col += key * 26. * box(d, vec3(-.55, .78, .62), vec2(.34, .2), .1);            // the big soft box, up and to the left
        col += fill * 9. * box(d, vec3(.86, .28, .42), vec2(.16, .52), .12);            // a tall one to the right
        col += rimc * 16. * box(d, vec3(.1, .5, -.86), vec2(.7, .07), .05);             // a strip behind, for the rim
        col += key * 7. * box(d, vec3(-.9, -.1, -.2), vec2(.1, .34), .1);
        col += fill * 3.5 * smoothstep(.06, .0, abs(d.y + .22)) * smoothstep(-.2, .6, d.z);       // light bouncing off the floor
        // behind the camera: tall panels with dark gaps between them, which sweep across the faces as the block turns
        float az = atan(d.x, d.z), slats = smoothstep(.2, .5, abs(fract(az * 3.2 + .5) - .5) * 2.) ;
        col += mix(key, fill, .5 + .5 * sin(az * 2.3)) * 3.2 * slats * smoothstep(.1, .5, d.z) * smoothstep(.75, .1, abs(d.y - .1));
        col += rimc * 40. * smoothstep(.994, .9992, dot(d, normalize(vec3(.42, .86, .3))));      // one hard point light
        gl_FragColor = vec4(col, 1.); }` }));
  scene.add(dome);
  const env = film.environment(scene, { size: 256 });
  dome.geometry.dispose(); dome.material.dispose();
  return env;
}
