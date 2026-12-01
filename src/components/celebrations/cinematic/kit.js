// Shared pieces of the milestone sequences: the renderer with its film finish (bloom, lens, lids,
// fades), numerals cut from solid metal, fireworks, flying banknotes and small helpers.
//
// Everything here is a pure function of the celebration's time. Nothing integrates frame by
// frame, so a sequence can be drawn for any instant of its music, in any order, at any frame rate.
import * as THREE from "three";
import { clamp, rng, NOISE, ADD, canvasTexture } from "./base";

export * from "./base";
export { createFilm, LOOK } from "./film";


/** Polished metal lit by a studio: soft boxes that drift, a strip light, a hard key. `uEnvA/B/Hot` colour the room. */
export const METAL = /* glsl */ `
uniform vec3 uEnvA, uEnvB, uEnvHot; uniform float uSheen;
vec3 studio(vec3 r) {
  float y = r.y, az = atan(r.x, r.z);
  vec3 c = mix(uEnvA, uEnvB, smoothstep(-.3, .9, y));
  float boxA = smoothstep(.3, .08, abs(az - .9 - sin(uSheen * .35) * .5)) * smoothstep(.08, .26, y) * smoothstep(.96, .7, y);
  float boxB = smoothstep(.42, .12, abs(az + 1.25 + cos(uSheen * .27) * .4)) * smoothstep(-.06, .1, y) * smoothstep(.62, .36, y);
  float strip = smoothstep(.035, .0, abs(y - .3 - sin(az * 2. + uSheen * .5) * .09));
  c += uEnvHot * (boxA * 2.3 + boxB * 1.25 + strip * .85);
  c += uEnvHot * pow(max(dot(r, normalize(vec3(-.4, .75, .5))), 0.), 90.) * 7.;
  c += uEnvHot * pow(max(dot(r, normalize(vec3(.7, .25, .65))), 0.), 22.) * 1.1;
  return c * mix(.13, 1., smoothstep(-.7, -.02, y));
}
vec3 metal(vec3 n, vec3 v, vec3 f0) {
  // normal and view arrive in view space; the room stands still in the world
  vec3 r = transpose(mat3(viewMatrix)) * reflect(-v, n);
  float fres = pow(1. - max(dot(n, v), 0.), 5.);
  return studio(r) * mix(f0, vec3(1.), fres);
}
`;
/** 24-carat: deep amber in the shadows, a hot white-yellow where the light lands. */
export const GOLD = [1.0, 0.74, 0.29];
export const PLATINUM = [0.93, 0.94, 0.96];
// ---------------------------------------------------------------------------------------------- numerals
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
/**
 * The amount as a signed distance field: half way is the outline of the glyphs, brighter is
 * inside. Faces, bevels, extruded sides, reflections and fire are all read from this texture.
 */
export function numeralField(text, family, { px = 400, spread = 44 } = {}) {
  const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d");
  const font = `900 ${px}px ${family}`;
  ctx.font = font;
  try { ctx.letterSpacing = `${-px * 0.012}px`; } catch { /* older browsers keep the default tracking */ }
  const metrics = ctx.measureText(text), pad = spread + 8;
  const ascent = metrics.actualBoundingBoxAscent || px * 0.74, descent = metrics.actualBoundingBoxDescent || 2;
  const width = Math.ceil(metrics.width + pad * 2), height = Math.ceil(ascent + descent + pad * 2);
  canvas.width = width; canvas.height = height;
  ctx.font = font; ctx.fillStyle = "#fff"; ctx.textBaseline = "alphabetic";
  try { ctx.letterSpacing = `${-px * 0.012}px`; } catch { /* as above */ }
  ctx.fillText(text, pad, pad + ascent);
  const alpha = ctx.getImageData(0, 0, width, height).data, n = width * height;
  const outer = new Float64Array(n), inner = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = alpha[i * 4 + 3] / 255;
    outer[i] = a === 1 ? 0 : a === 0 ? INF : Math.pow(Math.max(0, 0.5 - a), 2);
    inner[i] = a === 1 ? INF : a === 0 ? 0 : Math.pow(Math.max(0, a - 0.5), 2);
  }
  edt(outer, width, height); edt(inner, width, height);
  // Half floats: the bevel is a slope of this field, and 8 bits would show as terraces in the reflections.
  const half = new Uint16Array(n);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x, d = Math.sqrt(outer[i]) - Math.sqrt(inner[i]);
    half[(height - 1 - y) * width + x] = THREE.DataUtils.toHalfFloat(Math.max(0, Math.min(1, 0.5 - d / (2 * spread))));
  }
  const texture = new THREE.DataTexture(half, width, height, THREE.RedFormat, THREE.HalfFloatType);
  texture.minFilter = texture.magFilter = THREE.LinearFilter; texture.unpackAlignment = 1; texture.needsUpdate = true;
  return { texture, aspect: width / height, texel: [1 / width, 1 / height], soft: [width / (2 * spread), height / (2 * spread)], spread: spread / height };
}

const NUMERAL_VERT = /* glsl */ `
varying vec3 vPos, vCam, vView, vT, vB, vN;
void main() { vPos = position; vCam = (inverse(modelMatrix) * vec4(cameraPosition, 1.)).xyz;
  vT = normalize(normalMatrix * vec3(1., 0., 0.)); vB = normalize(normalMatrix * vec3(0., 1., 0.)); vN = normalize(normalMatrix * vec3(0., 0., 1.));
  vec4 mv = modelViewMatrix * vec4(position, 1.); vView = -mv.xyz; gl_Position = projectionMatrix * mv; }`;
const NUMERAL_FRAG = /* glsl */ `
uniform sampler2D uField; uniform vec2 uTexel, uSize, uSoft; uniform float uDepth, uTone, uHeat, uGlow, uBevel, uShow, uNeon, uInferno;
uniform vec3 uNeonA, uNeonB;
varying vec3 vPos, vCam, vView, vT, vB, vN;
${NOISE}
${METAL}
float field(vec2 uv) { return texture2D(uField, uv).r * step(0., uv.x) * step(uv.x, 1.) * step(0., uv.y) * step(uv.y, 1.); }
vec2 away(vec2 uv) { vec2 e = uTexel * 1.6;
  vec2 g = vec2(field(uv + vec2(e.x, 0.)) - field(uv - vec2(e.x, 0.)), field(uv + vec2(0., e.y)) - field(uv - vec2(0., e.y))) * uSize.yx;
  float l = length(g); return l > 1e-6 ? -g / l : vec2(0.); }
// what the block is made of, for a point on its face (rise 1) or on its side (k = how far back)
vec3 finish(vec3 n, vec3 v, vec2 uv, float rise, float side, float k, float deep) {
  vec3 f0 = mix(vec3(${PLATINUM.join(",")}), vec3(${GOLD.join(",")}), uTone);
  vec3 col = metal(n, v, f0);
  col *= mix(1., mix(.8, .26, k), side);                           // the sides fall into shadow towards the back
  col += f0 * uGlow * (.25 + .75 * rise) * (1. - side * .6);
  col += vec3(1., .32, .04) * uHeat * (1.4 * (1. - rise) + .25) + vec3(1., .75, .3) * uHeat * uHeat * .35;
  if (uNeon > .001) {
    // fluorescent: a body that shines by itself from electric purple up to hot pink, a white-pink
    // rim where the bevel turns, and the room mirrored in it in the same colours
    float sweep = uv.y + sin(uv.x * 5. + uSheen * .8) * .1;
    vec3 tint = mix(uNeonB, uNeonA, smoothstep(.2, .8, sweep));
    vec3 mirror = metal(n, v, tint * .8 + .2);
    // light pours in from the outline: white-hot at the very edge, pure colour next to it, a deep core
    float glow = exp(-deep * 3.4), rim = exp(-deep * 16.);
    vec3 face = mix(tint * .34, mix(tint, uNeonA, .55) * 1.45, glow) + vec3(1.25, .8, 1.2) * rim + mirror * (.22 + .3 * glow);
    vec3 wall = mix(mix(tint, uNeonA, .5) * 1.25, tint * .08, smoothstep(0., .85, k)) + mirror * .16;
    col = mix(col, mix(face, wall, side) * (1. + uGlow), uNeon);
  }
  if (uInferno > .001) {
    // red-hot: a dark crust cracking over a core that glows, the edges running white-hot
    vec2 q = uv * uSize / uSize.y * 5.;
    float crust = fbm7(q + vec2(0., -uSheen * .1));
    float veins = smoothstep(.1, .0, abs(fbm(q * 2.1 + vec2(uSheen * .05, -uSheen * .2)) - .5)) + smoothstep(.06, .0, abs(fbm(q * 5.3 - vec2(0., uSheen * .3)) - .5)) * .5;
    vec3 hot = mix(vec3(.26, .003, .0), vec3(2.2, .04, .002), smoothstep(.3, .72, crust)) + vec3(1.5, .13, .004) * veins;
    hot += vec3(2.4, .5, .06) * exp(-deep * 20.) + vec3(1.4, .028, .0) * exp(-deep * 2.5) * .6;
    hot += metal(n, v, vec3(1., .07, .015)) * .2;                   // still metal: it catches the fires around it
    vec3 wall = mix(vec3(1.8, .045, .002), vec3(.08, .0, .0), k) + vec3(1.7, .16, .006) * veins * (1. - k);
    vec3 ember = mix(hot, wall, side) * (.84 + .16 * sin(uSheen * 7. + crust * 21.));
    col = mix(col, ember * (1. + uGlow), uInferno);
  }
  return col;
}
void main() {
  if (uShow < .5) discard;
  vec2 uv0 = vPos.xy / uSize + .5;
  vec3 rd = normalize(vPos - vCam); rd.z = -abs(rd.z) - 1e-4;
  vec3 v = normalize(vView);
  float d0 = field(uv0), w = max(max(fwidth(uv0.x) * uSoft.x, fwidth(uv0.y) * uSoft.y) * .7, .002);
  float faceA = smoothstep(.5 - w, .5 + w, d0);
  vec3 faceCol = vec3(0.), wallCol = vec3(0.); float wallA = 0.;
  if (faceA > .002) {
    vec2 a = away(uv0);
    float rise = smoothstep(.5, .5 + uBevel, d0);                        // the chamfer
    float line = d0 - (.5 + uBevel * 1.75);                              // a fine line engraved just inside it
    float groove = smoothstep(uBevel * .16, 0., abs(line)) * sign(line);
    float fine = fwidth(uv0.y) * uSize.y * 420.;                         // brushing, gone before it could shimmer
    vec2 brushed = vec2(0., vnoise(vec2(uv0.x * uSize.x * 7., uv0.y * uSize.y * 420.)) - .5) * .05 * smoothstep(1.2, .3, fine);
    vec3 nObj = normalize(vec3(a * ((1. - rise) * 1.55 + groove * .55) + brushed, 1.));
    faceCol = finish(normalize(vT * nObj.x + vB * nObj.y + vN * nObj.z), v, uv0, rise, 0., 0., smoothstep(.5, .5 + uBevel * 3.2, d0));
  }
  if (faceA < .998) {
    // past the front edge: march the ray through the depth of the block until it meets a side
    float tMax = uDepth / -rd.z, hit = -1., dMax = 0., tBest = 0.; vec2 duv = rd.xy / uSize;
    const int STEPS = 34;
    for (int i = 1; i <= STEPS; i++) {
      float t = tMax * float(i) / float(STEPS), d = field(uv0 + duv * t);
      if (d > dMax) { dMax = d; tBest = t; }
      if (d > .5 && hit < 0.) { float lo = t - tMax / float(STEPS), hi = t; for (int k = 0; k < 6; k++) { float m = (lo + hi) * .5; if (field(uv0 + duv * m) > .5) hi = m; else lo = m; } hit = hi; }
    }
    wallA = smoothstep(.5 - w, .5 + w, dMax);
    if (wallA > .002) {
      float t = hit >= 0. ? hit : tBest; vec2 uvh = uv0 + duv * t; vec2 a = away(uvh);
      vec3 nObj = normalize(vec3(a, .1));
      wallCol = finish(normalize(vT * nObj.x + vB * nObj.y + vN * nObj.z), v, uvh, 0., 1., t / tMax, 0.);
    }
  }
  float alpha = faceA + (1. - faceA) * wallA;
  if (alpha < .004) discard;
  gl_FragColor = vec4((faceCol * faceA + wallCol * wallA * (1. - faceA)) / alpha, alpha);
}`;

/**
 * The amount as one block of polished metal. A single quad: the face and its chamfer are read
 * from the distance field and the extruded sides are found by marching the view ray through the
 * block's depth, so every edge is smooth at any size. `tone` runs from platinum (0) to gold (1);
 * `uNeon` and `uInferno` switch to the fluorescent and the red-hot finishes.
 */
export function createNumeral(field, { height = 1, depth = 0.2, tone = 1, room = {} } = {}) {
  const width = field.aspect * height;
  const uniforms = { uField: { value: field.texture }, uTexel: { value: new THREE.Vector2(...field.texel) }, uSize: { value: new THREE.Vector2(width, height) }, uSoft: { value: new THREE.Vector2(...field.soft) },
    uDepth: { value: depth }, uTone: { value: tone }, uHeat: { value: 0 }, uGlow: { value: 0.1 }, uBevel: { value: 0.13 }, uShow: { value: 1 }, uSheen: { value: 0 }, uNeon: { value: 0 }, uInferno: { value: 0 },
    uNeonA: { value: new THREE.Vector3(1, 0.14, 0.72) }, uNeonB: { value: new THREE.Vector3(0.5, 0.1, 1) },
    uEnvA: { value: new THREE.Vector3(...(room.a || [0.1, 0.06, 0.02])) }, uEnvB: { value: new THREE.Vector3(...(room.b || [0.95, 0.78, 0.5])) }, uEnvHot: { value: new THREE.Vector3(...(room.hot || [1.6, 1.4, 1.05])) } };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.ShaderMaterial({ uniforms, vertexShader: NUMERAL_VERT, fragmentShader: NUMERAL_FRAG, transparent: true, side: THREE.DoubleSide }));
  mesh.frustumCulled = false; mesh.renderOrder = 6;
  const group = new THREE.Group(); group.add(mesh);
  group.userData = { uniforms, width, height, field };
  return group;
}
/**
 * Fire that belongs to the amount: flames rise from the shapes of its glyphs (read from the
 * same distance field), lick over their faces and tear away above them. Place it on the numeral.
 */
export function createGlyphFire(field, { height = 1, rise = 0.9 } = {}) {
  const w = field.aspect * height, h = height * (1 + rise);
  const geometry = new THREE.PlaneGeometry(w, h);
  geometry.translate(0, (h - height) / 2, 0);
  const uniforms = { uField: { value: field.texture }, uTime: { value: 0 }, uPower: { value: 1 }, uRise: { value: rise }, uFace: { value: 1 },
    uHot: { value: new THREE.Vector3(2.1, 0.36, 0.025) }, uCool: { value: new THREE.Vector3(1.35, 0.035, 0.0) } };
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms, transparent: true, depthWrite: false, ...ADD, side: THREE.DoubleSide,
    vertexShader: `uniform float uRise; varying vec2 vUv; void main() { vUv = vec2(uv.x, uv.y * (1. + uRise)); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: /* glsl */ `uniform sampler2D uField; uniform float uTime, uPower, uRise, uFace; uniform vec3 uHot, uCool; varying vec2 vUv; ${NOISE}
      void main() { float f = 0.;
        for (int i = 0; i < 7; i++) {
          float k = float(i) / 6., lift = k * uRise;                       // how far this lick has climbed above the glyph
          float n = fbm(vec2(vUv.x * 15. + k * 3.1, vUv.y * 9. - uTime * (2.6 + k * 2.4)));
          vec2 p = vec2(vUv.x + (n - .5) * .1 * k, vUv.y - lift);
          float d = texture2D(uField, p).r * step(0., p.y) * step(p.y, 1.) * step(0., p.x) * step(p.x, 1.);
          f += smoothstep(.4, .62, d) * smoothstep(.2 + k * .52, .92, n + (1. - k) * .55) * (1. - k * .7) * mix(uFace, 1., smoothstep(0., .5, k));
        }
        f = min(f * .55, 1.6);
        if (f < .008) discard;
        gl_FragColor = vec4(mix(uCool, uHot, smoothstep(.25, 1.1, f)) * f * uPower, 1.); }`,
  }));
  mesh.frustumCulled = false; mesh.renderOrder = 7;
  mesh.userData.uniforms = uniforms;
  return mesh;
}
export const formatAmount = (amount) => String(Math.round(amount)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
/** The amount and its currency sign as one block, centred. Returns the group and its parts. */
export function createAmount(text, symbol, symbolFirst, family, options = {}) {
  const numeral = createNumeral(numeralField(text, family), { height: 1, ...options });
  const sign = createNumeral(numeralField(symbol, family, { px: 260, spread: 30 }), { height: 0.46, ...options, depth: (options.depth ?? 0.2) * 0.5 });
  const block = new THREE.Group(); block.add(numeral, sign);
  const width = numeral.userData.width + sign.userData.width * 0.92;
  numeral.position.x = (symbolFirst ? 1 : -1) * (width - numeral.userData.width) / 2;
  sign.position.set((symbolFirst ? -1 : 1) * (width - sign.userData.width) / 2, -0.19, 0);
  return { block, numeral, sign, width, each(fn) { fn(numeral.userData.uniforms); fn(sign.userData.uniforms); } };
}

// ---------------------------------------------------------------------------------------------- fireworks
/**
 * Fireworks as one draw call of streaks. Each spark knows its shell's instant and its own
 * direction; the vertex shader places its head and its tail for the current time and draws the
 * ribbon between them, so a spark is a line of light and not a row of dots. Nothing is stored.
 * shells: [{ t, x, y, z, color: [r, g, b], power, sparks, rise }]
 */
export function createFireworks(shells, { gravity = 2.2, size = 0.2, seed = 1, embers = false } = {}) {
  const r = rng(seed), origin = [], dir = [], data = [], color = [];
  for (const shell of shells) {
    const n = shell.sparks || 170, c = shell.color, power = shell.power || 6;
    for (let i = 0; i < n; i++) {
      const u = r() * 2 - 1, a = r() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      const speed = power * (0.7 + r() * 0.36) * (i % 9 === 0 ? 1.2 : 1), life = 1.5 + r() * 1.2;
      origin.push(shell.x, shell.y, shell.z); dir.push(s * Math.cos(a), u, s * Math.sin(a)); data.push(shell.t, speed, life, r());
      color.push(...(i % 6 === 0 && !embers ? [1, 1, 1] : [c[0] * (0.8 + r() * 0.4), c[1] * (0.8 + r() * 0.4), c[2] * (0.8 + r() * 0.4)]));
    }
    // the rocket climbing to where it bursts
    origin.push(shell.x, shell.y, shell.z); dir.push(0, 1, 0); data.push(shell.t, shell.rise ?? 7, -1, r()); color.push(1, 0.86, 0.6);
  }
  const count = data.length / 4, geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0], 3));
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  geometry.instanceCount = count;
  geometry.setAttribute("aOrigin", new THREE.InstancedBufferAttribute(new Float32Array(origin), 3));
  geometry.setAttribute("aDir", new THREE.InstancedBufferAttribute(new Float32Array(dir), 3));
  geometry.setAttribute("aData", new THREE.InstancedBufferAttribute(new Float32Array(data), 4));
  geometry.setAttribute("aColor", new THREE.InstancedBufferAttribute(new Float32Array(color), 3));
  const uniforms = { uTime: { value: 0 }, uGravity: { value: gravity }, uSize: { value: size }, uFocal: { value: 2 }, uAspect: { value: 16 / 9 }, uGain: { value: 1 }, uScale: { value: 1 }, uWhite: { value: embers ? 0 : 1 } };
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, ...ADD,
    vertexShader: /* glsl */ `attribute vec3 aOrigin, aDir, aColor; attribute vec4 aData;
      uniform float uTime, uGravity, uSize, uFocal, uAspect, uWhite; varying vec3 vColor; varying vec2 vUv; varying float vFade;
      vec3 path(float age) { float drag = 1.5; return aOrigin + aDir * aData.y * (1. - exp(-drag * age)) / drag - vec3(0., uGravity * age * age * .5, 0.); }
      void main() {
        float age = uTime - aData.x; vec3 head, tail; float wide;
        if (aData.z < 0.) {                                  // the rocket: it arrives at the burst point at age 0
          float up = age + .95;
          if (up < 0. || age > 0.) { gl_Position = vec4(2., 2., 2., 1.); return; }
          float k = up / .95, k2 = max(up - .2, 0.) / .95;
          head = aOrigin - vec3(sin(up * 21.) * .012 * aData.y, aData.y * (1. - k * (2. - k)), 0.); tail = aOrigin - vec3(0., aData.y * (1. - k2 * (2. - k2)), 0.);
          vFade = .75; wide = .5; vColor = aColor;
        } else {
          if (age < 0. || age > aData.z) { gl_Position = vec4(2., 2., 2., 1.); return; }
          float life = age / aData.z;
          head = path(age); tail = path(max(age - mix(.16, .06, life), 0.));
          // towards the end a spark gutters and crackles before it goes out
          float crackle = life > .62 ? .45 + .55 * step(.5, fract(age * (9. + aData.w * 14.) + aData.w * 7.)) : 1.;
          vFade = pow(1. - life, 1.25) * crackle; wide = 1. - .55 * life;
          vColor = mix(mix(aColor * 1.5, vec3(1.), uWhite), aColor, smoothstep(0., .12, life));
        }
        vec4 ch = projectionMatrix * viewMatrix * vec4(head, 1.), ct = projectionMatrix * viewMatrix * vec4(tail, 1.);
        vec2 along = ch.xy / ch.w - ct.xy / ct.w; along.x *= uAspect;
        float len = length(along); along = len > 1e-5 ? along / len : vec2(0., 1.);
        vec2 across = vec2(-along.y, along.x);
        float girth = uSize * wide * uFocal / max(.05, ch.w);          // half width, in clip-space heights
        vec4 c = mix(ct, ch, position.x);
        vec2 offset = across * position.y * girth + along * (position.x * 2. - 1.) * girth;   // rounded ends
        offset.x /= uAspect;
        c.xy += offset * c.w;
        vUv = position.xy; gl_Position = c;
      }`,
    fragmentShader: /* glsl */ `uniform float uGain; varying vec3 vColor; varying vec2 vUv; varying float vFade;
      void main() { float across = clamp(1. - abs(vUv.y), 0., 1.), along = clamp(vUv.x, 0., 1.); float body = pow(across, 2.2) * mix(.18, 1., along * along);
        float hx = (along - .92) * 5., hy = vUv.y * 1.6; float head = exp(-(hx * hx + hy * hy) * 3.);
        gl_FragColor = vec4(vColor * uGain * 2.3, (body + head * 1.4) * vFade); }`,
  }));
  mesh.frustumCulled = false; mesh.renderOrder = 3;
  mesh.userData.uniforms = uniforms;
  return mesh;
}
/** Point a fireworks mesh at the camera that will draw it (the streaks are built in screen space). */
export function aimFireworks(mesh, camera, film, time) {
  const u = mesh.userData.uniforms;
  u.uFocal.value = 1 / Math.tan((camera.fov * Math.PI) / 360); u.uAspect.value = film.aspect;
  if (time !== undefined) u.uTime.value = time;
}
/** Shells spread over a window of time and an area, with the matching sound cues. */
export function planShells({ from, to, count, area, colors, seed = 3, power = 6, sparks = 170, gain = 1 }) {
  const r = rng(seed), shells = [], cues = [];
  for (let i = 0; i < count; i++) {
    const t = from + ((i + r() * 0.7) / count) * (to - from), x = area.x + (r() - 0.5) * area.w;
    shells.push({ t, x, y: area.y + (r() - 0.5) * area.h, z: area.z + (r() - 0.5) * (area.d || 0), color: colors[i % colors.length], power: power * (0.8 + r() * 0.5), sparks, rise: area.rise ?? 7 });
    cues.push({ at: t, kind: "firework", gain: gain * (0.55 + r() * 0.45), seed: t, pan: clamp((x - area.x) / (area.w * 0.5 || 1), -1, 1) * 0.7 });
  }
  return { shells, cues };
}

// ---------------------------------------------------------------------------------------------- banknotes in the air
export function banknoteTexture(hue = "#7a5bd6", numeral = "500") {
  return canvasTexture(1024, 512, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, w, h); g.addColorStop(0, "#f4efe2"); g.addColorStop(1, "#d6ccb4");
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 0.52; ctx.fillStyle = hue; ctx.fillRect(0, 0, w, h); ctx.globalAlpha = 1;
    // guilloche: the fine interlaced line work of a real note
    ctx.lineWidth = 1.4;
    for (let k = 0; k < 3; k++) { ctx.strokeStyle = `rgba(20,10,40,${0.14 + k * 0.05})`; ctx.beginPath();
      for (let a = 0; a <= Math.PI * 2 + 0.02; a += 0.012) { const rr = 112 + 34 * Math.sin(a * (9 + k * 4)) + k * 14, x = w * 0.27 + Math.cos(a) * rr * 1.25, y = h * 0.5 + Math.sin(a) * rr; if (a === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
      ctx.stroke(); }
    ctx.strokeStyle = "rgba(255,255,255,.3)"; for (let i = 0; i < 60; i++) { ctx.beginPath(); ctx.moveTo(0, i * 9 + 4); ctx.bezierCurveTo(w * 0.3, i * 9 - 10, w * 0.7, i * 9 + 18, w, i * 9 + 2); ctx.stroke(); }
    ctx.strokeStyle = "rgba(255,255,255,.7)"; ctx.lineWidth = 10; ctx.strokeRect(26, 26, w - 52, h - 52);
    ctx.strokeStyle = "rgba(20,10,40,.35)"; ctx.lineWidth = 2; ctx.strokeRect(40, 40, w - 80, h - 80);
    ctx.fillStyle = "rgba(18,10,36,.78)"; ctx.font = "900 210px Arial Black, Arial, sans-serif"; ctx.textAlign = "right"; ctx.textBaseline = "middle"; ctx.fillText(numeral, w - 70, h * 0.56);
    ctx.font = "900 62px Arial Black, Arial, sans-serif"; ctx.textAlign = "left"; ctx.fillText(numeral, 62, h - 84);
    ctx.font = "700 44px Arial, sans-serif"; ctx.fillText("REVFLOW", 62, 92);
    const foil = ctx.createLinearGradient(w * 0.55, 0, w * 0.6, 0); foil.addColorStop(0, "rgba(255,255,255,.15)"); foil.addColorStop(0.5, "rgba(255,255,255,.75)"); foil.addColorStop(1, "rgba(255,255,255,.15)");
    ctx.fillStyle = foil; ctx.fillRect(w * 0.55, 44, w * 0.035, h - 88);
  });
}
/**
 * Banknotes tumbling through a volume. `uAmount` brings them in, `uWind` pushes them; every
 * note's path is a closed loop of the time, so there is nothing to simulate.
 */
export function createNotes(texture, { count = 220, spread = [30, 16, 24], origin = [0, 8, 0], size = 0.9, fall = 1.1, seed = 5 } = {}) {
  const r = rng(seed), geometry = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(size, size * 0.5, 8, 2));
  geometry.instanceCount = count;
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = r();
  geometry.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seeds, 4));
  const uniforms = { uTime: { value: 0 }, uAmount: { value: 1 }, uSpread: { value: new THREE.Vector3(...spread) }, uOrigin: { value: new THREE.Vector3(...origin) }, uFall: { value: fall },
    uWind: { value: new THREE.Vector3(0.6, 0, 0.2) }, tNote: { value: texture }, uLight: { value: new THREE.Vector3(1.5, 1.3, 1) }, uShade: { value: new THREE.Vector3(0.25, 0.2, 0.3) } };
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms, side: THREE.DoubleSide,
    vertexShader: /* glsl */ `attribute vec4 aSeed; uniform float uTime, uAmount, uFall; uniform vec3 uSpread, uOrigin, uWind; varying vec2 vUv; varying vec3 vNormal; varying float vShow;
      mat3 rot(vec3 axis, float a) { float s = sin(a), c = cos(a), o = 1. - c; return mat3(o*axis.x*axis.x+c, o*axis.x*axis.y+axis.z*s, o*axis.z*axis.x-axis.y*s,
        o*axis.x*axis.y-axis.z*s, o*axis.y*axis.y+c, o*axis.y*axis.z+axis.x*s, o*axis.z*axis.x+axis.y*s, o*axis.y*axis.z-axis.x*s, o*axis.z*axis.z+c); }
      void main() {
        float t = uTime * (.6 + aSeed.w * .8) + aSeed.x * 60.;
        // the paper curls and flutters as it falls
        float bend = (aSeed.z - .5) * .5, curl = sin(position.x * 3.4 + t * 3.) * .07 + position.x * position.x * bend;
        vec3 local = vec3(position.xy, position.z + curl);
        vec3 ln = normalize(vec3(-(cos(position.x * 3.4 + t * 3.) * .238 + 2. * position.x * bend), 0., 1.));
        vec3 axis = normalize(vec3(aSeed.x - .5, aSeed.y - .5, aSeed.z - .5) + .001);
        mat3 m = rot(axis, t * (1.4 + aSeed.z * 2.2)) * rot(vec3(0., 1., 0.), t * .7 + aSeed.y * 6.28);
        vec3 p = uOrigin + (aSeed.xyz - .5) * uSpread;
        p.y = uOrigin.y + uSpread.y * .5 - mod(aSeed.y * uSpread.y + uTime * uFall * (.55 + aSeed.w * .9), uSpread.y);
        p += vec3(sin(t * .9 + aSeed.z * 40.), 0., cos(t * .7 + aSeed.x * 30.)) * 1.3 + uWind * sin(t * .31 + aSeed.w * 9.) * 1.6;
        vShow = step(aSeed.w, uAmount) * smoothstep(0., .08, uAmount);
        vNormal = m * ln; vUv = uv; gl_Position = projectionMatrix * viewMatrix * vec4(p + m * local * vShow, 1.);
      }`,
    fragmentShader: /* glsl */ `uniform sampler2D tNote; uniform vec3 uLight, uShade; varying vec2 vUv; varying vec3 vNormal; varying float vShow;
      void main() { if (vShow < .5) discard; vec3 c = pow(texture2D(tNote, vUv).rgb, vec3(2.2));
        vec3 n = normalize(vNormal); float lit = abs(dot(n, normalize(vec3(.3, .8, .5))));
        float sheen = pow(abs(dot(n, normalize(vec3(-.2, .5, .84)))), 14.);
        gl_FragColor = vec4(c * mix(uShade, uLight, lit) + uLight * sheen * .25, 1.); }`,
  }));
  mesh.frustumCulled = false;
  mesh.userData.uniforms = uniforms;
  return mesh;
}

/** A soft sprite of light: flares behind the amount, glows on the horizon. */
export function createGlow(color, size) {
  const uniforms = { uColor: { value: new THREE.Vector3(...color) }, uPower: { value: 1 }, uRays: { value: 0 }, uTime: { value: 0 } };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.ShaderMaterial({ uniforms, transparent: true, depthWrite: false, ...ADD,
    vertexShader: `varying vec2 vUv; void main() { vUv = uv - .5; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: /* glsl */ `uniform vec3 uColor; uniform float uPower, uRays, uTime; varying vec2 vUv; ${NOISE}
      void main() { float d = length(vUv) * 2.;
        float core = exp(-d * d * 9.) + exp(-d * 2.6) * .35;
        // rays read from noise on the unit circle, so they have no seam where the angle wraps
        vec2 ring = normalize(vUv + 1e-5);
        float rays = pow(vnoise(ring * 2.6 + uTime * .1) * vnoise(ring * 6.3 - uTime * .07 + 4.), 1.3) * exp(-d * 1.5) * 4.6;
        gl_FragColor = vec4(uColor * uPower * (core + rays * uRays) * smoothstep(1., .6, d), 1.); }`,
  }));
  mesh.userData.uniforms = uniforms; mesh.renderOrder = 2;
  return mesh;
}
