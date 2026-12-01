// The sea of the boat sequence: a swell of trochoidal waves that the boat really rides, wind
// ripples from baked normal maps, and a mirror — the scene is drawn a second time from under the
// water into a small target, and every wave reads its reflection there, bent by its own slope.
import * as THREE from "three";
import { bakeTexture } from "./bake";
import { AIR } from "./materials";
import { SKY_GLSL } from "./boat-sky";
import { HULL, HULL_GLSL } from "./boat-hull";

const G = 9.81;
// direction x, z · amplitude (m) · wavelength (m) · how much of the trochoid's sideways motion it keeps
const SPEC = [[0.18, 1, 0.21, 31, 0.6], [-0.42, 1, 0.12, 19, 0.6], [0.6, 0.8, 0.07, 11.5, 0.55], [-0.75, 0.6, 0.042, 7.3, 0.5],
  [0.25, 1, 0.027, 4.4, 0.45], [-0.2, 1, 0.016, 2.7, 0.4], [0.9, 0.5, 0.0095, 1.7, 0.35], [-0.6, 0.9, 0.006, 1.05, 0.3]];
export const WAVES = SPEC.map(([dx, dz, a, len, q], i) => { const n = Math.hypot(dx, dz), k = (Math.PI * 2) / len; return { x: dx / n, z: dz / n, a, k, len, q, w: Math.sqrt(G * k) * 0.9, phase: i * 1.7 + 0.4 }; });

/** Height of the sea at a point of the world: the waves move their water sideways too, so the point is found first. */
export function seaHeight(x, z, t) {
  let px = x, pz = z;
  for (let it = 0; it < 3; it++) {
    let ox = 0, oz = 0;
    for (const w of WAVES) { const c = Math.cos(w.k * (w.x * px + w.z * pz) - w.w * t + w.phase) * w.q * w.a; ox += w.x * c; oz += w.z * c; }
    px = x - ox; pz = z - oz;
  }
  let y = 0;
  for (const w of WAVES) y += w.a * Math.sin(w.k * (w.x * px + w.z * pz) - w.w * t + w.phase);
  return y;
}

const f = (v) => { const s = Number(v).toFixed(5); return s.includes(".") ? s : s + "."; };
const phase = (w) => `${f(w.k)} * dot(vec2(${f(w.x)}, ${f(w.z)}), p) - ${f(w.w)} * t + ${f(w.phase)}`;
// in the vertices: a wave the grid is too coarse to carry (cells grow with the distance r) is left to the normals
const VERTEX_WAVES = WAVES.map((w) => `{ float ph = ${phase(w)}, fade = 1. - smoothstep(${f(w.len * 4.5)}, ${f(w.len * 9)}, r); d.xz += vec2(${f(w.x)}, ${f(w.z)}) * (${f(w.q * w.a)} * cos(ph) * fade); d.y += ${f(w.a)} * sin(ph) * fade; }`).join("\n");
// in the pixels: the exact slope of every wave a pixel can still hold; what it cannot hold becomes roughness
const PIXEL_WAVES = WAVES.map((w) => `{ float ph = ${phase(w)}, keep = 1. - smoothstep(${f(w.len * 0.2)}, ${f(w.len * 0.55)}, fp); float ka = ${f(w.k * w.a)};
  slope += vec2(${f(w.x)}, ${f(w.z)}) * (ka * cos(ph) * keep); pinch += ${f(w.q)} * ka * sin(ph) * keep; lost += ka * ka * .5 * (1. - keep); high += ${f(w.a)} * sin(ph); }`).join("\n");

// Wind ripples: a height of crossing ridges, stored as its slope (rg) and the height itself (a).
const RIPPLES = /* glsl */ `
float ripple(vec2 uv) {
  vec2 w = vec2(pfbm3(uv * 3., vec2(3.)), pfbm3(uv * 3. + 4.7, vec2(3.))) - .5;
  float a = pnoise(uv * 6. + w * 1.3, vec2(6.)), b = pnoise(uv * vec2(11., 13.) + w * 2.1 + 3.3, vec2(11., 13.)), c = pnoise(uv * 24. + w * 2.6 + 8.1, vec2(24.)), e = pnoise(uv * 47. + 1.7, vec2(47.));
  // crests are sharper than troughs
  return (1. - abs(a * 2. - 1.)) * .5 + (1. - abs(b * 2. - 1.)) * .27 + (1. - abs(c * 2. - 1.)) * .15 + e * .08;
}
void main() { float e = 1. / uSize; float h = ripple(vUv), hx = ripple(vUv + vec2(e, 0.)), hy = ripple(vUv + vec2(0., e));
  vec2 s = vec2(h - hx, h - hy) / e * .034; gl_FragColor = vec4(clamp(s * .5 + .5, 0., 1.), 1., h); }`;
// Foam: clots of bubbles torn into lace.
const FOAM = /* glsl */ `
void main() { vec2 uv = vUv; vec2 w = vec2(pfbm3(uv * 4., vec2(4.)), pfbm3(uv * 4. + 9.1, vec2(4.))) - .5;
  vec3 c1 = pcell(uv * 9. + w * 1.6, vec2(9.)), c2 = pcell(uv * 26. + w * 2.4, vec2(26.));
  float lace = smoothstep(.0, .2, c1.y - c1.x), bubbles = smoothstep(.05, .32, c2.y - c2.x), clot = pfbm(uv * 6. + w, vec2(6.));
  float foam = (1. - lace * .75) * (.55 + .45 * (1. - bubbles)) ;
  gl_FragColor = vec4(foam, clot, 1. - bubbles, 1.); }`;

const SEA_VERT = /* glsl */ `
uniform float uTime; varying vec3 vWorld; varying vec2 vBase;
void main() {
  vec2 p = position.xz; float r = length(p), t = uTime; vec3 d = vec3(0.);
  ${VERTEX_WAVES}
  vBase = p; vWorld = vec3(p.x + d.x, d.y, p.y + d.z);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
}`;
const SEA_FRAG = /* glsl */ `
uniform float uTime, uFocal, uGlow; uniform sampler2D tRefl, tRipple, tFoam; uniform mat4 uReflVP, uBoatInv;
uniform vec3 uKeyDir, uKeyCol, uDeep, uScatter, uGlowDir, uGlowCol; uniform vec4 uFloat[8];
varying vec3 vWorld; varying vec2 vBase;
${AIR}
${SKY_GLSL}
${HULL_GLSL}
void main() {
  // no sea inside the boat
  vec3 pb = (uBoatInv * vec4(vWorld, 1.)).xyz; float hu = (${f(HULL.L0)} - pb.z) / ${f(HULL.L0 - HULL.L1)};
  float gap = abs(pb.x) - hullHalf(hu, pb.y);
  bool along = hu > 0. && hu < 1.;
  if (along && gap < -.006) discard;
  float hullDist = along ? max(gap, 0.) : length(vec2(max(gap, 0.), (hu < 0. ? -hu : hu - 1.) * ${f(HULL.L0 - HULL.L1)}));
  vec3 toEye = cameraPosition - vWorld; float dist = length(toEye); vec3 V = toEye / dist;
  vec2 p = vBase; float t = uTime, fp = max(length(dFdx(vBase)), length(dFdy(vBase)));
  vec2 slope = vec2(0.); float pinch = 0., lost = 0., high = 0.;
  ${PIXEL_WAVES}
  // wind ripples in three sizes, each drifting its own way; the mips take them away with distance
  vec4 r1 = texture2D(tRipple, p / 3.1 + t * vec2(.017, .031)), r2 = texture2D(tRipple, p.yx / 1.07 + t * vec2(-.043, .052)), r3 = texture2D(tRipple, (p + p.yx * .3) / 9.3 + t * vec2(.011, -.007));
  vec2 fine = (r1.xy - .5) * 2.2 + (r2.xy - .5) * 1.5 + (r3.xy - .5) * 2.4;
  float calm = smoothstep(.0, 1.6, hullDist) * .45 + .55;                // the hull shelters the water beside it a little
  slope += fine * .5 * calm;
  // what the mips have averaged away is roughness: the mirror blurs instead of shimmering
  float lod = max(log2(fp * 512. / 1.07), 0.); lost += .012 * smoothstep(0., 5., lod) + .0015;
  vec3 N = normalize(vec3(-slope.x, 1. - pinch, -slope.y));
  float sigma = sqrt(lost);
  float ndv = max(dot(N, V), 0.02);
  float ndv1 = min(ndv, 1.), fres = .02 + .98 * pow(1. - ndv1, 5.); fres = mix(fres, min(fres, .62), smoothstep(.02, .14, sigma));
  // the mirror: follow the reflected ray to where it meets the things above the water, and find that point in the mirror's picture
  vec3 R = reflect(-V, N); R.y = max(R.y, .01); R = normalize(R);
  float reach = mix(1.1, 70., smoothstep(.15, 4., hullDist));
  // rough water throws each ray into a fan: mostly higher than the mirror would, because the slopes that face the eye are the ones it sees
  float blurLod = clamp(log2(1. + sigma * 60.), 0., 5.5);
  vec3 refl = vec3(0.), skyR = skyColor(normalize(vec3(R.x, R.y + sigma * .6, R.z))); float wsum = 0.;
  for (int i = 0; i < 5; i++) { float o = float(i) * .5 - .5, w = 1. - abs(o - .25) * .5;
    vec3 Rk = normalize(vec3(R.x, max(R.y + o * sigma * 1.5, .004), R.z));
    vec4 rc = uReflVP * vec4(vWorld + Rk * reach, 1.); vec2 ruv = rc.xy / max(rc.w, 1e-4) * .5 + .5;
    vec2 edge = min(ruv, 1. - ruv); float inside = smoothstep(-.02, .05, min(edge.x, edge.y)) * step(0., rc.w);
    refl += mix(skyR, clamp(textureLod(tRefl, clamp(ruv, vec2(.003), vec2(.997)), blurLod).rgb, 0., 48.), inside) * w; wsum += w; }
  refl /= wsum;
  // the water itself: dark, with light caught inside the crests that stand between the eye and the light
  float crest = smoothstep(-.12, .42, high);
  vec3 body = uDeep * (.55 + .45 * crest);
  vec3 Vh = normalize(vec3(V.x, 0., V.z) + vec3(1e-5, 0., 0.));
  body += uScatter * pow(clamp(dot(-Vh, normalize(vec3(uKeyDir.x, 0., uKeyDir.z))), 0., 1.), 3.) * crest * (1. - ndv1) * 1.4;
  float towardGlow = clamp(dot(-Vh, uGlowDir), 0., 1.); body += uGlowCol * uGlow * (towardGlow * towardGlow * crest * .05 + .004);
  vec3 col = mix(body, refl, fres);
  // the light's own sparkle, from the ripples a pixel still resolves
  vec3 H = normalize(uKeyDir + V + vec3(0., 1e-5, 0.)); float a2 = clamp(lost * 2.2 + .0006, .0006, .4), nh = max(dot(N, H), 0.), den = nh * nh * (a2 - 1.) + 1.;
  col += uKeyCol * min(a2 / (3.1416 * den * den), 60.) * (.02 + .98 * pow(1. - clamp(dot(V, H), 0., 1.), 5.)) * .35;
  // foam: where waves pile up, round the hull and round whatever floats
  vec4 fa = texture2D(tFoam, p / 2.3 + t * vec2(.012, .02)), fb = texture2D(tFoam, p.yx / .71 - t * vec2(.015, .01));
  float lace = fa.r * .65 + fb.r * .35;
  float white = smoothstep(.115, .2, pinch) * smoothstep(.25, .75, fa.g) * 1.1;
  float collar = smoothstep(.34, .0, hullDist) * smoothstep(.2, .65, fa.g * .5 + fb.g * .5 + smoothstep(.1, 0., hullDist) * .5);
  for (int i = 0; i < 8; i++) { float d = length(vWorld.xz - uFloat[i].xy) - uFloat[i].z; collar = max(collar, smoothstep(.22, .0, d) * step(-.02, d) * (.35 + .65 * fb.g) * uFloat[i].w); }
  float foam = clamp(white + collar * .85, 0., 1.) * smoothstep(.18, .62, lace + white * .25 + collar * .2) * smoothstep(260., 40., dist);
  vec3 lit = uDeep * 6. + uKeyCol * (max(dot(N, uKeyDir), 0.) * .5 + .08) + uGlowCol * uGlow * .5 + refl * .25;
  col = mix(col, lit * (.75 + .25 * fb.b), foam * .9);
  gl_FragColor = vec4(clamp(air(col, vWorld, cameraPosition), 0., 60.), 1.);
}`;

/**
 * The sea. `uniforms` are shared with the sky (clouds, sun, neon) and the air. Returns the mesh, its own
 * uniforms and `reflect(renderer, scene, camera, size)`, to be called once per frame before the picture is drawn.
 */
export function createSea(film, { skyUniforms, air }) {
  // rings that grow with distance: centimetres round the boat, tens of metres at the horizon
  const RINGS = 262, SPOKES = 256, pos = new Float32Array((RINGS + 1) * (SPOKES + 1) * 3), idx = [];
  for (let i = 0; i <= RINGS; i++) { const r = 0.74 * (Math.exp(0.0338 * i) - 1);
    for (let j = 0; j <= SPOKES; j++) { const a = (j / SPOKES) * Math.PI * 2, o = (i * (SPOKES + 1) + j) * 3; pos[o] = Math.cos(a) * r; pos[o + 1] = 0; pos[o + 2] = Math.sin(a) * r; } }
  for (let i = 0; i < RINGS; i++) for (let j = 0; j < SPOKES; j++) { const a = i * (SPOKES + 1) + j, b = a + SPOKES + 1; if (i > 0) idx.push(a, a + 1, b); idx.push(a + 1, b + 1, b); }
  const geometry = new THREE.BufferGeometry(); geometry.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geometry.setIndex(idx);
  const ripple = bakeTexture(film, RIPPLES, { size: 512 }), foam = bakeTexture(film, FOAM, { size: 512 });
  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, depthBuffer: true });
  const floats = Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, -9, 0));
  const uniforms = { ...skyUniforms, ...air.uniforms, uTime: { value: 0 }, uFocal: { value: 1.7 }, tRefl: { value: target.texture }, tRipple: { value: ripple }, tFoam: { value: foam },
    uReflVP: { value: new THREE.Matrix4() }, uBoatInv: { value: new THREE.Matrix4() }, uKeyDir: { value: new THREE.Vector3(0, 0.1, -1).normalize() }, uKeyCol: { value: new THREE.Vector3(1, 0.5, 0.3) },
    uDeep: { value: new THREE.Vector3(0.006, 0.008, 0.026) }, uScatter: { value: new THREE.Vector3(0.3, 0.06, 0.14) }, uGlow: { value: 0 }, uGlowDir: { value: new THREE.Vector3(0, 0, -1) }, uGlowCol: { value: new THREE.Vector3(1, 0.2, 0.8) }, uFloat: { value: floats } };
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms, vertexShader: SEA_VERT, fragmentShader: SEA_FRAG }));
  mesh.frustumCulled = false;

  const mirror = new THREE.PerspectiveCamera(), plane = new THREE.Plane(), clip = new THREE.Vector4(), q = new THREE.Vector4();
  const eye = new THREE.Vector3(), ahead = new THREE.Vector3(), up = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  let tw = 0, th = 0;
  return { mesh, uniforms, floats, mirror, target,
    /** Draw what the water mirrors (`hidden` are left out) as seen from under it. */
    reflect(renderer, scene, camera, [width, height], hidden) {
      const w = Math.max(2, width >> 1), h = Math.max(2, height >> 1);
      if (w !== tw || h !== th) { tw = w; th = h; target.setSize(w, h); }
      camera.updateMatrixWorld();
      // the camera's twin below the surface
      eye.setFromMatrixPosition(camera.matrixWorld); ahead.set(0, 0, -1).transformDirection(camera.matrixWorld); up.set(0, 1, 0).transformDirection(camera.matrixWorld);
      mirror.position.set(eye.x, -eye.y, eye.z); mirror.up.set(up.x, -up.y, up.z);
      ahead.set(eye.x + ahead.x, -(eye.y + ahead.y), eye.z + ahead.z); mirror.lookAt(ahead);
      mirror.near = camera.near; mirror.far = camera.far; mirror.updateMatrixWorld();
      mirror.matrixWorldInverse.copy(mirror.matrixWorld).invert();
      mirror.projectionMatrix.copy(camera.projectionMatrix);
      uniforms.uReflVP.value.multiplyMatrices(mirror.projectionMatrix, mirror.matrixWorldInverse);
      uniforms.uFocal.value = camera.projectionMatrix.elements[5];
      // its near plane is the surface itself, so nothing under the water gets into the mirror
      plane.setFromNormalAndCoplanarPoint(UP, eye.set(0, -0.06, 0)).applyMatrix4(mirror.matrixWorldInverse);
      clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      const e = mirror.projectionMatrix.elements;
      q.set((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
      clip.multiplyScalar(2 / clip.dot(q));
      e[2] = clip.x; e[6] = clip.y; e[10] = clip.z + 1; e[14] = clip.w;
      mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();
      const before = renderer.getRenderTarget(), auto = renderer.shadowMap.autoUpdate;
      mesh.visible = false; for (const o of hidden) o.visible = false;
      renderer.shadowMap.autoUpdate = false;                          // the shadows of the main picture serve both
      renderer.setRenderTarget(target); renderer.setClearColor(0x000000, 1); renderer.clear(); renderer.render(scene, mirror);
      renderer.shadowMap.autoUpdate = auto; renderer.setRenderTarget(before);
      mesh.visible = true; for (const o of hidden) o.visible = true;
    },
    dispose() { geometry.dispose(); mesh.material.dispose(); ripple.userData.dispose?.(); foam.userData.dispose?.(); target.dispose(); } };
}
