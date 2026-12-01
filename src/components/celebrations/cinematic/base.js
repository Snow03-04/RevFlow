// What every part of the milestone sequences shares: small maths, the noise the shaders are made
// of, and a few chores around textures.
//
// Everything in the sequences is a pure function of the celebration's time. Nothing integrates
// frame by frame, so a sequence can be drawn for any instant of its music, in any order, at any
// frame rate.
import * as THREE from "three";

export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const seg = (t, a, b) => clamp((t - a) / (b - a));
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const easeOut = (t, p = 3) => 1 - Math.pow(1 - clamp(t), p);
export const easeIn = (t, p = 3) => Math.pow(clamp(t), p);
export const easeInOut = (t) => { t = clamp(t); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
/** 0 → 1 → 0 over [a, d], flat between b and c. */
export const pulse = (t, a, b, c, d) => Math.min(smooth(a, b, t), 1 - smooth(c, d, t));
export function rng(seed) { let s = (seed * 2654435761) >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
/** Piecewise-smooth value through [time, value] keys. */
export function track(keys) {
  return (t) => {
    if (t <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) { const [t0, v0] = keys[i - 1], [t1, v1] = keys[i]; return lerp(v0, v1, smooth(t0, t1, t)); }
    return keys[keys.length - 1][1];
  };
}

// Gradient noise with quintic blending and a rotation between octaves: no lattice squares show
// through, however close the camera gets to a surface made of it.
export const NOISE = /* glsl */ `
float hash11(float p) { p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash21(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 hash22(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float hash31(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec3 hash33(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6. - 15.) + 10.);
  vec2 a = hash22(i) * 2. - 1., b = hash22(i + vec2(1., 0.)) * 2. - 1., c = hash22(i + vec2(0., 1.)) * 2. - 1., d = hash22(i + vec2(1., 1.)) * 2. - 1.;
  return clamp(mix(mix(dot(a, f), dot(b, f - vec2(1., 0.)), u.x), mix(dot(c, f - vec2(0., 1.)), dot(d, f - vec2(1., 1.)), u.x), u.y) * 1.15 + .5, 0., 1.); }
float vnoise3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(mix(hash31(i), hash31(i + vec3(1., 0., 0.)), f.x), mix(hash31(i + vec3(0., 1., 0.)), hash31(i + vec3(1., 1., 0.)), f.x), f.y),
    mix(mix(hash31(i + vec3(0., 0., 1.)), hash31(i + vec3(1., 0., 1.)), f.x), mix(hash31(i + vec3(0., 1., 1.)), hash31(i + vec3(1., 1., 1.)), f.x), f.y), f.z); }
const mat2 OCTAVE = mat2(1.6, 1.2, -1.2, 1.6);
float fbm(vec2 p) { float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = OCTAVE * p + vec2(17.1, 9.2); a *= .5; } return s; }
float fbm7(vec2 p) { float a = .5, s = 0.; for (int i = 0; i < 7; i++) { s += a * vnoise(p); p = OCTAVE * p + vec2(17.1, 9.2); a *= .5; } return s; }
float fbm3(vec3 p) { float a = .5, s = 0.; for (int i = 0; i < 4; i++) { s += a * vnoise3(p); p = p.yzx * 2.02 + vec3(11.3, 7.7, 5.1); a *= .5; } return s; }
`;

/** Light that is added to what is behind it without counting as coverage: over the live page a
 * glow brightens the globe instead of hiding it behind an opaque veil. */
export const ADD = { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };

/** Free every geometry, material and texture under `root`. */
export function disposeTree(root) {
  root.traverse((o) => {
    o.geometry?.dispose?.();
    for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) {
      for (const u of Object.values(m.uniforms || {})) if (u?.value?.isTexture) u.value.dispose();
      for (const key of ["map", "normalMap", "roughnessMap", "metalnessMap", "emissiveMap", "aoMap", "alphaMap", "bumpMap", "displacementMap"]) m[key]?.dispose?.();
      m.dispose?.();
    }
  });
}

export function loadImage(url) {
  return new Promise((resolve) => { const img = new Image(); img.decoding = "async"; img.onload = () => resolve(img); img.onerror = () => resolve(null); img.src = url; });
}
/** A canvas drawing as a texture of colours (sRGB), with mips and the sharpest filtering the card has. */
export function canvasTexture(width, height, draw, { repeat = false, color = false } = {}) {
  const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
  draw(canvas.getContext("2d"), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 16; texture.generateMipmaps = true; texture.minFilter = THREE.LinearMipmapLinearFilter;
  if (color) texture.colorSpace = THREE.SRGBColorSpace;
  if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}
/** The Shopify bag, drawn to fit a box. Falls back to a plain green bag when the image is missing. */
export function drawBag(ctx, glyph, x, y, size) {
  if (glyph) { const h = size, w = size * (glyph.width / glyph.height); ctx.imageSmoothingQuality = "high"; ctx.drawImage(glyph, x - w / 2, y - h / 2, w, h); return; }
  ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = "#95bf47"; ctx.beginPath(); ctx.moveTo(-size * .36, -size * .28); ctx.lineTo(size * .3, -size * .36); ctx.lineTo(size * .4, size * .44); ctx.lineTo(-size * .42, size * .36); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#fff"; ctx.font = `900 ${size * .62}px Arial Black, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("S", -size * .03, size * .06);
  ctx.restore();
}

/** The value of a list of [time, value] samples at `t`, straight between them (camera paths, levels). */
export function sample(keys, t) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) { const [t0, v0] = keys[i - 1], [t1, v1] = keys[i]; return lerp(v0, v1, (t - t0) / (t1 - t0)); }
  return keys[keys.length - 1][1];
}
