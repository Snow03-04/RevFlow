// Surfaces, made here instead of downloaded: each one is a small program that describes a
// material (its relief, colour, roughness, metal, glow) over a square that repeats without a
// seam. It is run once on the graphics card into ordinary textures with a full mip chain, so on
// screen a trunk or a wall of gold is sampled like any photographed material: sharp up close,
// stable far away, and never recomputed per frame.
import * as THREE from "three";
import { NOISE } from "./base";

/** Noise that repeats: `per` is the number of cells across the square. */
export const TILING = /* glsl */ `
vec2 ph22(vec2 p, vec2 per) { p = mod(p, per); vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float ph21(vec2 p, vec2 per) { p = mod(p, per); vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float pnoise(vec2 p, vec2 per) { vec2 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6. - 15.) + 10.);
  vec2 a = ph22(i, per) * 2. - 1., b = ph22(i + vec2(1., 0.), per) * 2. - 1., c = ph22(i + vec2(0., 1.), per) * 2. - 1., d = ph22(i + vec2(1., 1.), per) * 2. - 1.;
  return clamp(mix(mix(dot(a, f), dot(b, f - vec2(1., 0.)), u.x), mix(dot(c, f - vec2(0., 1.)), dot(d, f - vec2(1., 1.)), u.x), u.y) * 1.15 + .5, 0., 1.); }
float pfbm(vec2 p, vec2 per) { float a = .5, s = 0.; for (int i = 0; i < 6; i++) { s += a * pnoise(p, per); p = p * 2. + vec2(17., 9.); per *= 2.; a *= .5; } return s / .984; }
float pfbm3(vec2 p, vec2 per) { float a = .5, s = 0.; for (int i = 0; i < 3; i++) { s += a * pnoise(p, per); p = p * 2. + vec2(17., 9.); per *= 2.; a *= .5; } return s / .875; }
// sharp ridges: folded noise, for veins, creases and the grain of bark
float pridge(vec2 p, vec2 per) { float a = .5, s = 0.; for (int i = 0; i < 5; i++) { float n = 1. - abs(pnoise(p, per) * 2. - 1.); s += a * n * n; p = p * 2. + vec2(5., 23.); per *= 2.; a *= .5; } return s / .97; }
// cells: distance to the nearest and second nearest point, and a number that names the cell
vec3 pcell(vec2 p, vec2 per) { vec2 i = floor(p), f = fract(p); float f1 = 8., f2 = 8.; vec2 id = vec2(0.);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(float(x), float(y)), r = g + ph22(i + g, per) - f; float d = dot(r, r);
    if (d < f1) { f2 = f1; f1 = d; id = i + g; } else if (d < f2) f2 = d; }
  return vec3(sqrt(f1), sqrt(f2), ph21(id, per)); }
`;

const BAKE_VERT = `varying vec2 vUv; void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }`;
const frag = (body, out) => /* glsl */ `varying vec2 vUv; uniform float uSize, uRelief;
${NOISE}
${TILING}
struct Surface { float height; vec3 color; float rough; float metal; float glow; float hollow; };
${body}
void main() { ${out} }`;
const OUTPUTS = {
  // the slope of the relief as a normal, and the relief itself
  normal: `float e = 1. / uSize; float h = surface(vUv).height, hx = surface(vUv + vec2(e, 0.)).height, hy = surface(vUv + vec2(0., e)).height;
    vec3 n = normalize(vec3((h - hx) * uRelief, (h - hy) * uRelief, e * 48.)); gl_FragColor = vec4(n * .5 + .5, h);`,
  // colour (the target stores it in the display curve by itself, so the darks keep their steps)
  color: `Surface s = surface(vUv); gl_FragColor = vec4(clamp(s.color, 0., 1.), s.height);`,
  // shade in the hollows, roughness, metal — where the standard material reads them — and the glow
  mix: `Surface s = surface(vUv); gl_FragColor = vec4(1. - clamp(s.hollow, 0., 1.), clamp(s.rough, .03, 1.), clamp(s.metal, 0., 1.), clamp(s.glow, 0., 1.));`,
};

/**
 * Run a surface program into its three textures.
 *   `body` defines `Surface surface(vec2 uv)` for uv in [0, 1], repeating at the edges.
 *   `relief` is how deep the normal map reads the height; `size` the side in texels.
 * Returns `{ map, normalMap, mixMap, dispose }`: colour (+ height in alpha), normal (+ height),
 * and occlusion / roughness / metal (+ glow in alpha).
 */
export function bake(film, body, { size = 1024, relief = 1, repeat = [1, 1] } = {}) {
  const renderer = film.renderer, before = renderer.getRenderTarget();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const camera = new THREE.Camera(), scene = new THREE.Scene(), targets = [];
  const run = (out, srgb) => {
    const target = new THREE.WebGLRenderTarget(size, size, { type: THREE.UnsignedByteType, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, depthBuffer: false,
      wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: film.anisotropy, colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace });
    const material = new THREE.ShaderMaterial({ uniforms: { uSize: { value: size }, uRelief: { value: relief } }, vertexShader: BAKE_VERT, fragmentShader: frag(body, out), depthTest: false, depthWrite: false });
    const mesh = new THREE.Mesh(geometry, material); mesh.frustumCulled = false; scene.add(mesh);
    renderer.setRenderTarget(target); renderer.render(scene, camera);
    scene.remove(mesh); material.dispose(); targets.push(target);
    target.texture.repeat.set(repeat[0], repeat[1]);
    return target.texture;
  };
  const normalMap = run(OUTPUTS.normal, false), map = run(OUTPUTS.color, true), mixMap = run(OUTPUTS.mix, false);
  renderer.setRenderTarget(before); geometry.dispose();
  return { map, normalMap, mixMap, dispose() { for (const t of targets) t.dispose(); } };
}

/** A single texture from a fragment body that sets `gl_FragColor` from `vUv` (masks, flow maps, flame noise). */
export function bakeTexture(film, body, { size = 512, srgb = false, type = THREE.UnsignedByteType, repeat = true } = {}) {
  const renderer = film.renderer, before = renderer.getRenderTarget();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const target = new THREE.WebGLRenderTarget(size, size, { type, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, depthBuffer: false,
    wrapS: repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping, wrapT: repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping, anisotropy: film.anisotropy, colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace });
  const material = new THREE.ShaderMaterial({ uniforms: { uSize: { value: size } }, vertexShader: BAKE_VERT, depthTest: false, depthWrite: false,
    fragmentShader: `varying vec2 vUv; uniform float uSize;\n${NOISE}\n${TILING}\n${body}` });
  const mesh = new THREE.Mesh(geometry, material); mesh.frustumCulled = false;
  const scene = new THREE.Scene(); scene.add(mesh);
  renderer.setRenderTarget(target); renderer.render(scene, new THREE.Camera()); renderer.setRenderTarget(before);
  material.dispose(); geometry.dispose();
  target.texture.userData.dispose = () => target.dispose();
  return target.texture;
}

// ------------------------------------------------------------------------------------------------ the library
// Each is `Surface surface(vec2 uv)`. Heights run 0 (deepest) to 1.

/** Bark of an old tree: long vertical plates split by deep furrows, a finer grain inside each plate. */
export const BARK = /* glsl */ `
Surface surface(vec2 uv) {
  vec2 p = uv * vec2(9., 3.);
  p.x += (pfbm3(uv * vec2(4., 3.), vec2(4., 3.)) - .5) * 1.1;                   // the plates wander
  vec3 c = pcell(p, vec2(9., 3.));
  float furrow = smoothstep(.0, .34, c.y - c.x);                                 // 0 in the furrow, 1 on the plate
  float grain = pridge(uv * vec2(28., 5.), vec2(28., 5.)), fine = pfbm(uv * vec2(60., 18.), vec2(60., 18.));
  float h = furrow * (.55 + .3 * grain + .12 * c.z) + fine * .1;
  vec3 col = mix(vec3(.035, .026, .02), mix(vec3(.2, .14, .1), vec3(.33, .27, .2), c.z), furrow * (.5 + .5 * grain));
  col *= .75 + .5 * fine;
  return Surface(h, col, mix(.95, .78, furrow * grain), 0., 0., (1. - furrow) * .8);
}`;

/** The same wood after the fire: charcoal broken into square blocks, embers still alive in the cracks. */
export const CHARRED = /* glsl */ `
Surface surface(vec2 uv) {
  vec2 p = uv * vec2(7., 5.);
  p += (vec2(pfbm3(uv * 5., vec2(5.)), pfbm3(uv * 5. + 3.3, vec2(5.))) - .5) * .5;
  vec3 c = pcell(p, vec2(7., 5.)); vec3 c2 = pcell(p * 3. + 1.7, vec2(21., 15.));
  float crack = smoothstep(.0, .2, c.y - c.x), fineCrack = smoothstep(.0, .16, c2.y - c2.x);
  float block = crack * (.6 + .4 * fineCrack), grit = pfbm(uv * 48., vec2(48.));
  float h = block * (.62 + .2 * c.z) + grit * .12 + (1. - c.x) * .16 * crack;      // each block is slightly domed
  float sheen = smoothstep(.5, .9, pfbm(uv * vec2(8., 30.), vec2(8., 30.)));       // charcoal has a silvery grain
  vec3 col = mix(vec3(.004, .003, .003), vec3(.03, .028, .028) + .05 * sheen, block) * (.7 + .6 * grit);
  col = mix(col, vec3(.16, .15, .14), smoothstep(.72, .95, grit) * block * .5);      // ash caught on the edges
  float alive = smoothstep(.56, .78, pfbm3(uv * 2., vec2(2.)));                    // where the wood is still burning inside
  float glow = (1. - smoothstep(.0, .075, c.y - c.x)) * alive + (1. - smoothstep(.0, .05, c2.y - c2.x)) * .25 * crack * alive;
  return Surface(h, col, mix(.98, .55, block * sheen), 0., glow, (1. - block) * .9);
}`;

/** Burnt ground: ash and scorched earth, stones half buried, a web of fine cracks, patches still smouldering. */
export const ASH = /* glsl */ `
Surface surface(vec2 uv) {
  float broad = pfbm(uv * 4., vec2(4.)), mid = pfbm(uv * 13. + 5., vec2(13.)), fine = pfbm(uv * 64., vec2(64.));
  vec3 stones = pcell(uv * 15. + (broad - .5) * 2., vec2(15.));
  float stone = smoothstep(.34, .2, stones.x) * step(.55, stones.z);                 // some of the cells are stones
  vec3 cr = pcell(uv * 22. + (mid - .5) * 1.5, vec2(22.));
  float crack = 1. - smoothstep(.0, .09, cr.y - cr.x);
  float dry = smoothstep(.42, .62, broad);                                           // dried mud here, loose ash there
  float h = broad * .45 + mid * .25 + fine * .09 + stone * (.18 + .1 * stones.z) - crack * dry * .2;
  vec3 ash = mix(vec3(.06, .055, .052), vec3(.22, .2, .19), smoothstep(.3, .8, mid + fine * .5));
  vec3 earth = mix(vec3(.02, .014, .011), vec3(.07, .045, .032), fine);
  vec3 col = mix(ash, earth, dry * .8);
  col = mix(col, mix(vec3(.05, .048, .05), vec3(.16, .15, .15), stones.z) * (.7 + .6 * fine), stone);
  col *= 1. - crack * dry * .7;
  float glow = smoothstep(.7, .86, pfbm(uv * 5. + 9., vec2(5.))) * smoothstep(.5, .78, fine) * (1. - stone) + crack * dry * .35 * smoothstep(.56, .74, broad);
  return Surface(clamp(h, 0., 1.), col, mix(.96, .8, stone), 0., glow, crack * dry * .7 + (1. - mid) * .2);
}`;

/** Weathered rock. */
export const ROCK = /* glsl */ `
Surface surface(vec2 uv) {
  float broad = pridge(uv * 3., vec2(3.)), mid = pfbm(uv * 11., vec2(11.)), fine = pfbm(uv * 55., vec2(55.));
  vec3 c = pcell(uv * 6. + (mid - .5) * 1.4, vec2(6.));
  float seam = smoothstep(.0, .07, c.y - c.x);
  float h = broad * .5 + mid * .28 + fine * .08 + c.z * .14 * seam - (1. - seam) * .25;
  vec3 col = mix(vec3(.05, .047, .045), vec3(.2, .185, .17), smoothstep(.2, .8, mid * .6 + broad * .4)) * (.75 + .5 * fine);
  return Surface(clamp(h, 0., 1.), col, .9 - .15 * broad, 0., 0., (1. - seam) * .8 + (1. - broad) * .25);
}`;

/** Deck planks: long boards with offset joints, grain that follows each board, nail heads, worn edges. */
export const PLANKS = /* glsl */ `
Surface surface(vec2 uv) {
  float rows = 8.; float row = floor(uv.y * rows), fy = fract(uv.y * rows);
  float shift = ph21(vec2(row, 3.), vec2(rows, 64.)), x = uv.x * 2. + shift;       // two boards per row, staggered
  float board = floor(x), fx = fract(x); float id = ph21(vec2(board + row * 7., row), vec2(2. + rows * 7., rows));
  float gapY = smoothstep(.0, .035, fy) * smoothstep(1., .965, fy), gapX = smoothstep(.0, .004, fx) * smoothstep(1., .996, fx), gap = gapY * gapX;
  vec2 g = vec2(uv.x * 3. + id * 9., uv.y * rows * 6. + id * 31.);
  float warp = pfbm3(g * vec2(1., .35), vec2(3., rows * 2.1)), grain = pridge(vec2(g.x * 1.3, g.y + warp * 5.), vec2(3.9, rows * 6.)), fine = pfbm(uv * vec2(40., 220.), vec2(40., 220.));
  float nail = smoothstep(.014, .009, length(vec2(min(fx, 1. - fx) - .03, abs(fy - .5) - .28) * vec2(.5, 1. / rows * 1.)));
  float h = gap * (.7 + .12 * grain + .05 * fine + (id - .5) * .08) - nail * .12;
  vec3 wood = mix(vec3(.2, .11, .055), vec3(.5, .31, .16), id * .6 + grain * .5);
  wood = mix(wood, wood * vec3(.62, .58, .55), smoothstep(.55, .9, fine) * .5);
  vec3 col = mix(vec3(.012, .008, .006), wood, gap);
  col = mix(col, vec3(.1, .095, .09), nail);
  return Surface(clamp(h, 0., 1.), col, mix(.9, mix(.42, .68, grain), gap), nail, 0., (1. - gap) * .9);
}`;

/** Plates of polished gold: brushed along their length, split by seams, a row of rivets, the odd fingerprint of wear. */
export const GOLD_PLATE = /* glsl */ `
Surface surface(vec2 uv) {
  vec2 g = uv * vec2(4., 4.); vec2 cell = floor(g), f = fract(g);
  float seam = min(min(f.x, 1. - f.x), min(f.y, 1. - f.y));
  float plate = smoothstep(.0, .012, seam), edge = smoothstep(.012, .05, seam);
  float brushed = pfbm(uv * vec2(6., 420.), vec2(6., 420.)), wear = pfbm(uv * 9. + 2., vec2(9.));
  vec2 r = abs(f - .5) - .43; float rivet = smoothstep(.02, .012, length(max(r, 0.)) + min(max(r.x, r.y), 0.) + .012) * 0.;
  float tone = ph21(cell, vec2(4.));
  float h = plate * (.82 + .1 * edge) + (brushed - .5) * .03;
  vec3 col = mix(vec3(1., .72, .28), vec3(1., .78, .36), tone) * (.94 + .1 * wear);
  col = mix(vec3(.2, .11, .03), col, plate);
  return Surface(h + rivet, col, mix(.5, mix(.14, .34, brushed) + smoothstep(.55, .85, wear) * .16, plate), 1., 0., (1. - plate));
}`;

/** Black marble shot through with gold: the floor of a plaza. */
export const MARBLE = /* glsl */ `
Surface surface(vec2 uv) {
  vec2 w = vec2(pfbm(uv * 3., vec2(3.)), pfbm(uv * 3. + 7.7, vec2(3.))) - .5;
  float vein = pridge(uv * 4. + w * 1.6, vec2(4.)), thin = pridge(uv * 9. + w * 2.5 + 3., vec2(9.));
  float gold = smoothstep(.72, .86, vein) * .9 + smoothstep(.8, .9, thin) * .5; gold = clamp(gold, 0., 1.);
  float cloud = pfbm(uv * 6. + w, vec2(6.));
  vec2 t = fract(uv * 4.); float joint = smoothstep(.0, .006, min(min(t.x, 1. - t.x), min(t.y, 1. - t.y)));
  vec3 stone = mix(vec3(.012, .011, .014), vec3(.07, .065, .075), smoothstep(.3, .8, cloud));
  vec3 col = mix(stone, vec3(1., .74, .3), gold) * mix(.25, 1., joint);
  return Surface(joint * .9 + gold * .02, col, mix(.5, mix(.07, .2, cloud) , joint) , gold, 0., 1. - joint);
}`;
