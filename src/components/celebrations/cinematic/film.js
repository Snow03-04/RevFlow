// The camera and the lab of the milestone sequences: one WebGL context, and the chain that turns
// a rendered scene into a picture.
//
//   scene ──► HDR colour + depth (multisampled, shadow-mapped, image-lit)
//              ├─► ambient occlusion   (half size, from the depth alone)
//              ├─► depth of field      (half size, a gathered bokeh)
//              └─► the print: motion blur from the camera's own movement, occlusion, bloom from the
//                  mip chain, streaks, flares and shafts of light, exposure, a film curve, the
//                  grade, grain, vignette, eyelids, bars and fades.
//
// A sequence returns `{ scene, camera, look }` for an instant; `look` is a plain object of the
// fields of LOOK it wants to change. Nothing here keeps state between frames except the camera
// of the previous frame, which is what the motion blur is measured against.
import * as THREE from "three";
import { NOISE } from "./base";

/** The film look of one frame. Scenes return the fields they need; the rest are these. */
export const LOOK = {
  // exposure and grade
  exposure: 1, tint: [1, 1, 1], contrast: 1, saturation: 1, shadows: [0, 0, 0], highlights: [0, 0, 0],
  // lens
  bloom: 0.9, threshold: 0.85, streak: 0, flare: 0, aberration: 0, vignette: 0.6, grain: 0.035, sharpen: 0,
  // depth: occlusion (0 = off) with its reach in world units; focus distance and aperture (0 = everything sharp);
  // shutter (0 = no motion blur, 1 = a full frame of it). `cut: true` on the first frame after a jump of the camera.
  ao: 0, aoRadius: 1.5, focus: 10, aperture: 0, shutter: 0, cut: false,
  // the whole picture
  blur: 0, heat: 0, lids: 2, opacity: 1, overlay: 0, bars: 0,
  fade: [0, 0, 0, 0], flash: [0, 0, 0], radial: [0.5, 0.5, 0], rays: [0.5, 0.5, 0, 0.94],
  // the frame itself, on a beat: pushed in (0.04 = four per cent closer), knocked aside (fractions of the frame)
  punch: 0, shift: [0, 0],
  // a ring of bent air travelling out from a point: centre (x, y), radius and strength in heights of the frame; how thick it is
  // (waveDome 1: it stands on the ground — only what is above its centre is drawn)
  wave: [0.5, 0.5, 0, 0], waveWidth: 0.07, waveDome: 0,
  // lines of speed that run in on the middle of the frame: how strong, and which set of them
  lines: [0, 0],
};

const QUAD_VERT = `varying vec2 vUv; void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }`;
const DEPTH = /* glsl */ `
uniform sampler2D tDepth; uniform vec4 uLens;      // near, far, 1 / P[0][0], 1 / P[1][1]
float viewZ(vec2 uv) { float d = textureLod(tDepth, uv, 0.).r * 2. - 1.; return 2. * uLens.x * uLens.y / (uLens.y + uLens.x - d * (uLens.y - uLens.x)); }
vec3 viewPos(vec2 uv, float z) { return vec3((uv * 2. - 1.) * uLens.zw * z, -z); }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
`;

// Ambient occlusion from the depth buffer: how much of the hemisphere over each point is blocked
// by what stands around it. Corners, the foot of a tree, the joints of a building go darker.
const AO_FRAG = /* glsl */ `
varying vec2 vUv; uniform vec2 uRes; uniform float uRadius, uTime;
${DEPTH}
void main() {
  float z = viewZ(vUv);
  if (z > uLens.y * .97) { gl_FragColor = vec4(1., 1., 1., 1.); return; }
  vec3 P = viewPos(vUv, z); vec2 px = 1. / uRes;
  // the normal: across each axis, the neighbour that lies on the same surface
  float zl = viewZ(vUv - vec2(px.x, 0.)), zr = viewZ(vUv + vec2(px.x, 0.)), zd = viewZ(vUv - vec2(0., px.y)), zu = viewZ(vUv + vec2(0., px.y));
  vec3 dx = abs(zl - z) < abs(zr - z) ? P - viewPos(vUv - vec2(px.x, 0.), zl) : viewPos(vUv + vec2(px.x, 0.), zr) - P;
  vec3 dy = abs(zd - z) < abs(zu - z) ? P - viewPos(vUv - vec2(0., px.y), zd) : viewPos(vUv + vec2(0., px.y), zu) - P;
  vec3 n = normalize(cross(dx, dy));
  // the reach on screen; far away it shrinks to nothing and the effect fades with it
  vec2 reach = uRadius * .5 / (uLens.zw * z);
  float fadeFar = smoothstep(.0012, .006, reach.y), rot = ign(gl_FragCoord.xy + fract(uTime * 7.31) * 0.) * 6.2832, occ = 0.;
  reach = min(reach, vec2(.12));
  for (int i = 0; i < 14; i++) {
    float a = float(i) * 2.39996 + rot, r = sqrt((float(i) + .5) / 14.);
    vec2 uv = vUv + vec2(cos(a), sin(a)) * r * reach;
    float zs = viewZ(uv); vec3 v = viewPos(uv, zs) - P; float d2 = dot(v, v);
    occ += max(dot(n, v) - .03 * uRadius - .0015 * z, 0.) / (d2 + .002 * uRadius * uRadius) * smoothstep(uRadius * uRadius * 1.6, uRadius * uRadius * .4, d2);
  }
  float ao = clamp(1. - occ * uRadius * .19, 0., 1.);
  gl_FragColor = vec4(mix(1., ao, fadeFar), clamp(z / uLens.y, 0., 1.), 0., 1.);
}`;

// Depth of field: every point gathers the light of its neighbours as far as their own blur
// reaches, so what is out of focus spreads into discs and what is in focus stays whole.
const DOF_FRAG = /* glsl */ `
varying vec2 vUv; uniform sampler2D tScene; uniform vec2 uRes; uniform vec3 uFocus;     // distance, aperture (px at far), largest disc (px)
${DEPTH}
float disc(float z) { return clamp(uFocus.y * (1. - uFocus.x / max(z, .01)), -uFocus.z, uFocus.z); }
void main() {
  float zc = viewZ(vUv), size = abs(disc(zc));
  vec3 col = textureLod(tScene, vUv, 1.).rgb; float total = 1.;
  float radius = .7, a = 0.;
  for (int i = 0; i < 96; i++) {
    if (radius >= uFocus.z) break;
    vec2 uv = vUv + vec2(cos(a), sin(a)) * radius / uRes;
    vec3 s = textureLod(tScene, uv, 1.).rgb; float zs = viewZ(uv), reach = abs(disc(zs));
    if (zs > zc) reach = clamp(reach, 0., size * 2.);           // what is behind may not bleed over what is sharp in front
    float m = smoothstep(radius - .5, radius + .5, reach);
    // a small bright light out of focus keeps its energy: it becomes a disc, not a smear
    float hot = 1. + min(dot(s, vec3(.3, .5, .2)), 24.) * .12 * m;
    col += mix(col / total, s, m) * hot; total += hot;
    a += 2.39996323; radius += .62 / radius;
  }
  gl_FragColor = vec4(col / total, size / uFocus.z);
}`;

const PRINT_FRAG = /* glsl */ `
uniform sampler2D tScene, tAO, tDof; uniform vec2 uRes;
uniform float uTime, uBloom, uThreshold, uBlur, uVignette, uGrain, uAberration, uLids, uOpacity, uOverlay, uBars, uExposure, uHeat, uStreak, uFlare, uSharpen, uContrast, uSaturation;
uniform float uAo, uDof, uShutter;
uniform vec4 uFade, uRays; uniform vec3 uFlash, uRadial, uTint, uShadows, uHighlights; uniform mat4 uReproject;
uniform float uWaveDome; uniform vec3 uFrame, uLines; uniform vec4 uWave;      // punch, shift x, shift y · lines, set, wave width · centre, radius, strength
varying vec2 vUv;
${NOISE}
${DEPTH}
// One blurred read: a 3×3 tent on the mip that matches the radius. The mip chain alone would
// show its texels as squares; the tent melts them into a smooth falloff.
vec4 soft(vec2 uv, float lod) {
  vec2 px = exp2(lod) / uRes * .8;
  return (textureLod(tScene, uv, lod) * 4.
    + (textureLod(tScene, uv + vec2(px.x, 0.), lod) + textureLod(tScene, uv - vec2(px.x, 0.), lod) + textureLod(tScene, uv + vec2(0., px.y), lod) + textureLod(tScene, uv - vec2(0., px.y), lod)) * 2.
    + textureLod(tScene, uv + px, lod) + textureLod(tScene, uv - px, lod) + textureLod(tScene, uv + vec2(px.x, -px.y), lod) + textureLod(tScene, uv + vec2(-px.x, px.y), lod)) / 16.;
}
// the picture before the lens effects: sharp where it is in focus, the gathered bokeh where it is not
vec4 pictureAt(vec2 uv) {
  vec4 c = uBlur > .02 ? soft(uv, uBlur) : texture2D(tScene, uv);
  if (uDof > .5) { vec2 h = 1.2 / uRes; vec4 d = (texture2D(tDof, uv) * 2. + texture2D(tDof, uv + h) + texture2D(tDof, uv - h) + texture2D(tDof, uv + vec2(h.x, -h.y)) + texture2D(tDof, uv + vec2(-h.x, h.y))) / 6.;
    c.rgb = mix(c.rgb, d.rgb, smoothstep(.08, .42, d.a)); }
  return c;
}
// the same, read cheaply: for the taps of the motion blur, which are averaged anyway
vec4 pictureFast(vec2 uv) { vec4 c = texture2D(tScene, uv); if (uDof > .5) { vec4 d = texture2D(tDof, uv); c.rgb = mix(c.rgb, d.rgb, smoothstep(.08, .42, d.a)); } return c; }
vec3 bright(vec2 uv, float lod, float knee) { vec3 c = textureLod(tScene, uv, lod).rgb; return max(c - knee, 0.); }
// Lines of speed that run in on a point: wedges, each starting at its own distance from it and widening to the edge of the frame.
float speedLines(vec2 d, float set) {          // d: from the point, in heights of the frame
  float a = (atan(d.y, d.x) / 6.28318 + .5) * 168., r = length(d), k = floor(a), f = abs(fract(a) - .5) * 2.;
  float h = hash11(k * 1.31 + set * 57.3 + 1.), g = hash11(k * 2.17 + set * 91.7 + 3.), from = .14 + .52 * g;
  float wide = smoothstep(from, from + .5 + g * .4, r) * (.3 + .7 * hash11(k * 3.7 + set * 13.1));
  return step(.56, h) * (1. - smoothstep(wide - .22, wide, f)) * step(from, r);
}
void main() {
  vec2 uv = vUv, c = uv - .5; float aspect = uRes.x / uRes.y;
  // the frame itself, on a beat: pushed in, knocked aside
  if (uFrame.x != 0. || uFrame.y != 0. || uFrame.z != 0.) uv = c * (1. - uFrame.x) + .5 + uFrame.yz;
  // a ring of bent air on its way out: whatever is behind it is seen displaced, as through a lens, and its leading edge catches the light
  vec2 bend = vec2(0.); float front = 0.;
  if (uWave.w != 0.) { vec2 d = (uv - uWave.xy) * vec2(aspect, 1.); float r = length(d), x = (r - uWave.z) / uLines.z, g = exp(-x * x);
    float standing = mix(1., smoothstep(-.01, .07, d.y), uWaveDome), uneven = .35 + .65 * vnoise(vec2(atan(d.y, d.x) * 2.6 + 9., uWave.z * 5.));
    bend = d / max(r, 1e-4) / vec2(aspect, 1.) * (-x * g) * uWave.w * standing; uv += bend;
    front = exp(-x * x * 5.) * smoothstep(-.9, .1, x) * min(1., abs(uWave.w) * 40.) * standing * uneven; }
  // hot air: the picture wavers, more towards the bottom where the fire is
  if (uHeat > .0001) uv += vec2(sin(uv.y * 58. + uTime * 7.3) * (vnoise(uv * 9. + uTime * .7) - .2), cos(uv.x * 44. - uTime * 5.1) * .6) * uHeat * .0026 * (1.4 - uv.y);
  vec4 base = pictureAt(uv);
  // the camera moved while the shutter was open: each point is smeared along the path it took across the frame
  if (uShutter > .001) {
    float d = texture2D(tDepth, uv).r; vec4 now = vec4(uv * 2. - 1., d * 2. - 1., 1.), was = uReproject * now;
    vec2 vel = (now.xy - was.xy / max(was.w, 1e-5)) * .5 * uShutter; float len = length(vel * uRes);
    if (was.w > 0. && len > 1.2) {
      vel *= min(1., .055 * uRes.y / len);
      float j = ign(gl_FragCoord.xy + 13.) - .5; vec4 acc = vec4(0.);
      for (int i = 0; i < 10; i++) acc += pictureFast(uv - vel * ((float(i) + .5 + j) / 10. - .5));
      base = acc / 10.;
    }
  }
  if (uRadial.z > .001) {
    vec2 dir = (uRadial.xy - uv) * uRadial.z; vec4 acc = vec4(0.);
    for (int i = 0; i < 20; i++) { float f = (float(i) + hash21(gl_FragCoord.xy + float(i) * 7.3)) / 20.; acc += textureLod(tScene, uv + dir * f, uBlur + .6); }
    base = acc / 20.;
  }
  if (uAberration > .0001 || front > .001) { vec2 off = c * uAberration + bend * .55; base.r = pictureAt(uv + off).r; base.b = pictureAt(uv - off).b; }
  vec3 col = base.rgb;
  if (uSharpen > .001) { vec3 around = (textureLod(tScene, uv + vec2(1., 0.) / uRes, 0.).rgb + textureLod(tScene, uv - vec2(1., 0.) / uRes, 0.).rgb + textureLod(tScene, uv + vec2(0., 1.) / uRes, 0.).rgb + textureLod(tScene, uv - vec2(0., 1.) / uRes, 0.).rgb) * .25;
    col = max(col + clamp(col - around, -.25, .25) * uSharpen * (1. - uDof * smoothstep(.07, .4, texture2D(tDof, uv).a)), 0.); }
  // occlusion, read with its neighbours so the dither it was sampled with melts away; bright things are light sources and keep their own
  if (uAo > .001) {
    vec2 hp = 2. / uRes; float zc = viewZ(uv) / uLens.y, sum = 0., wsum = 0.;
    for (int y = -1; y <= 2; y++) for (int x = -1; x <= 2; x++) { vec2 s = texture2D(tAO, uv + (vec2(float(x), float(y)) - .5) * hp).rg; float w = 1. / (1e-4 + abs(s.g - zc) * 400.); sum += s.r * w; wsum += w; }
    float ao = mix(1., sum / wsum, uAo);
    col *= mix(ao, 1., smoothstep(1.5, 6., dot(col, vec3(.3, .5, .2))));
  }
  vec3 glow = max(soft(uv, 2.).rgb - uThreshold, 0.) * .3 + max(soft(uv, 3.5).rgb - uThreshold, 0.) * .28
    + max(soft(uv, 5.).rgb - uThreshold, 0.) * .24 + max(soft(uv, 6.5).rgb - uThreshold * .7, 0.) * .22;
  col += glow * uBloom;
  col += (col * .8 + vec3(.26, .09, .018)) * front * .34;
  // an anamorphic streak: the brightest lights drag a thin blue-white line across the frame
  if (uStreak > .001) { vec3 acc = vec3(0.); for (int i = -8; i <= 8; i++) { float f = float(i) / 8.; acc += bright(uv + vec2(f * .34, 0.), 4.5, uThreshold * 2.2) * (1. - abs(f)) * (1. - abs(f)); } col += acc * vec3(.55, .72, 1.) * uStreak * .11; }
  // ghosts of the brightest lights, mirrored through the centre of the lens, and a faint halo
  if (uFlare > .001) {
    vec2 f = vec2(1.) - uv, dir = (vec2(.5) - f) * .36; vec3 acc = vec3(0.);
    for (int i = 0; i < 4; i++) { vec2 p = f + dir * float(i); float w = smoothstep(.72, .1, length(p - .5)); vec3 tint = i == 0 ? vec3(1., .82, .6) : i == 1 ? vec3(.62, .9, 1.) : i == 2 ? vec3(1., .66, .9) : vec3(.7, 1., .8);
      acc += bright(p, 5., uThreshold * 2.6) * tint * w; }
    vec2 hv = normalize(vec2(.5) - f) * .42; float hw = pow(1. - abs(length(f + hv - .5) - .0) * 2., 6.);
    acc += bright(f + hv, 5.5, uThreshold * 2.6) * vec3(.7, .8, 1.) * max(hw, 0.) * .6;
    col += acc * uFlare * .22;
  }
  if (uRays.z > .001) {
    vec2 d = uRays.xy - uv; vec3 acc = vec3(0.); float w = 1.;
    for (int i = 0; i < 32; i++) { vec2 p = uv + d * ((float(i) + hash21(gl_FragCoord.xy)) / 32.); acc += max(textureLod(tScene, p, 3.).rgb - .7, 0.) * w; w *= uRays.w; }
    col += acc * uRays.z / 32.;
  }
  float alpha = mix(1., clamp(base.a, 0., 1.), uOverlay);
  col *= uExposure * uTint;
  col = (col * (2.51 * col + .03)) / (col * (2.43 * col + .59) + .14);
  col = pow(max(col, 0.), vec3(1. / 2.2));
  // the grade, on the finished picture: contrast around mid grey, colour in the shadows and in the lights
  float luma = dot(col, vec3(.2126, .7152, .0722));
  col = mix(vec3(luma), col, uSaturation);
  col = (col - .5) * uContrast + .5;
  col += uShadows * (1. - smoothstep(0., .45, luma)) + uHighlights * smoothstep(.55, 1., luma);
  // lines of speed, as light: the picture is going somewhere fast
  if (uLines.x > .001) col += vec3(1., .86, .7) * speedLines(c * vec2(aspect, 1.), uLines.y) * uLines.x;
  float vig = smoothstep(1.02, .28, length(c * vec2(1.05, 1.25)));
  col *= mix(1., vig, uVignette);
  // film grain, and a last touch of dither so long gradients (skies, fog) never band
  col += (hash21(gl_FragCoord.xy + fract(uTime) * 91.7) - .5) * (uGrain + (1. - uOverlay) / 255.);
  // eyelids: two soft curved edges that part; 1.4 and above is a fully open eye
  float open = min(uLids, 1.), curve = 1. - c.x * c.x * 2.2, feather = mix(.3, .07, open);
  float lid = smoothstep(open * .78 * curve + feather * .25, open * .78 * curve - feather, c.y) * smoothstep(-open * .72 * curve - feather * .25, -open * .72 * curve + feather, c.y);
  col *= mix(lid, 1., smoothstep(1., 1.4, uLids));
  col = mix(col, uFade.rgb, uFade.a);
  col += uFlash;
  float bar = smoothstep(.5 - uBars * .105, .5 - uBars * .105 + .003, abs(c.y)) * step(.001, uBars);
  col *= 1. - bar; alpha = max(alpha, bar);
  // Over the live page (overlay) glows are added as light and only solid things cover it.
  gl_FragColor = vec4(clamp(col, 0., 1.) * mix(alpha, 1., uOverlay) * uOpacity, alpha * uOpacity);
}`;

/**
 * One WebGL context for whatever sequence is playing. The scene is drawn, multisampled and
 * shadow-mapped, into a floating-point target with its depth; the print pass turns that into
 * the picture. The mips of the colour are the blur, so bloom, streaks and shafts cost a handful
 * of texture reads.
 */
export function createFilm(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, premultipliedAlpha: true, powerPreference: "high-performance", stencil: false });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  const gl = renderer.getContext();
  const float = !!gl.getExtension("EXT_color_buffer_float") || !!gl.getExtension("EXT_color_buffer_half_float");
  const samples = Math.min(4, renderer.capabilities.maxSamples || 0);
  const anisotropy = renderer.capabilities.getMaxAnisotropy();
  const depth = new THREE.DepthTexture(4, 4, THREE.FloatType);
  depth.minFilter = depth.magFilter = THREE.NearestFilter;
  const target = new THREE.WebGLRenderTarget(4, 4, { type: float ? THREE.HalfFloatType : THREE.UnsignedByteType, minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter, generateMipmaps: true, depthBuffer: true, depthTexture: depth, samples });
  const aoTarget = new THREE.WebGLRenderTarget(2, 2, { type: THREE.UnsignedByteType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
  const dofTarget = new THREE.WebGLRenderTarget(2, 2, { type: float ? THREE.HalfFloatType : THREE.UnsignedByteType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
  const lens = { value: new THREE.Vector4(0.1, 100, 1, 1) };
  const uniforms = { tScene: { value: target.texture }, tDepth: { value: depth }, tAO: { value: aoTarget.texture }, tDof: { value: dofTarget.texture }, uLens: lens,
    uRes: { value: new THREE.Vector2(1, 1) }, uTime: { value: 0 }, uBloom: { value: 1 }, uThreshold: { value: 0.85 }, uBlur: { value: 0 },
    uVignette: { value: 0.6 }, uGrain: { value: 0.035 }, uHeat: { value: 0 }, uAberration: { value: 0 }, uLids: { value: 2 }, uOpacity: { value: 1 }, uOverlay: { value: 0 }, uBars: { value: 0 }, uExposure: { value: 1 },
    uStreak: { value: 0 }, uFlare: { value: 0 }, uSharpen: { value: 0 }, uContrast: { value: 1 }, uSaturation: { value: 1 }, uAo: { value: 0 }, uDof: { value: 0 }, uShutter: { value: 0 },
    uFade: { value: new THREE.Vector4() }, uRays: { value: new THREE.Vector4(0.5, 0.5, 0, 0.94) }, uFlash: { value: new THREE.Vector3() }, uRadial: { value: new THREE.Vector3(0.5, 0.5, 0) }, uTint: { value: new THREE.Vector3(1, 1, 1) },
    uShadows: { value: new THREE.Vector3() }, uHighlights: { value: new THREE.Vector3() }, uReproject: { value: new THREE.Matrix4() },
    uFrame: { value: new THREE.Vector3() }, uWave: { value: new THREE.Vector4(0.5, 0.5, 0, 0) }, uLines: { value: new THREE.Vector3(0, 0, 0.07) }, uWaveDome: { value: 0 } };
  const aoUniforms = { tDepth: uniforms.tDepth, uLens: lens, uRes: uniforms.uRes, uRadius: { value: 1.5 }, uTime: uniforms.uTime };
  const dofUniforms = { tScene: uniforms.tScene, tDepth: uniforms.tDepth, uLens: lens, uRes: { value: new THREE.Vector2(1, 1) }, uFocus: { value: new THREE.Vector3(10, 0, 12) } };
  const triangle = new THREE.BufferGeometry();
  triangle.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const pass = (fragmentShader, u, transparent = false) => { const mesh = new THREE.Mesh(triangle, new THREE.ShaderMaterial({ uniforms: u, depthTest: false, depthWrite: false, transparent, blending: THREE.NoBlending, vertexShader: QUAD_VERT, fragmentShader }));
    mesh.frustumCulled = false; const scene = new THREE.Scene(); scene.add(mesh); return scene; };
  const printScene = pass(PRINT_FRAG, uniforms, true), aoScene = pass(AO_FRAG, aoUniforms), dofScene = pass(DOF_FRAG, dofUniforms);
  const postCamera = new THREE.Camera(), nothing = new THREE.Scene();
  let width = 0, height = 0, quality = 1, slow = 0, lost = false, onLost = null;
  const lostHandler = (event) => { event.preventDefault(); lost = true; onLost?.(); };
  canvas.addEventListener("webglcontextlost", lostHandler);
  const viewProjection = new THREE.Matrix4(), previous = new THREE.Matrix4(), inverse = new THREE.Matrix4(); let hasPrevious = false;

  function resize() {
    const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight;
    // every pixel of the screen up to 2× density; a very large screen is capped by its pixel count
    const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(8_300_000 / Math.max(1, w * h))) * quality;
    const pw = Math.max(2, Math.round(w * dpr)), ph = Math.max(2, Math.round(h * dpr));
    if (pw === width && ph === height) return;
    width = pw; height = ph;
    renderer.setSize(pw, ph, false);
    target.setSize(pw, ph);
    const hw = Math.max(1, pw >> 1), hh = Math.max(1, ph >> 1);
    aoTarget.setSize(hw, hh); dofTarget.setSize(hw, hh);
    uniforms.uRes.value.set(pw, ph); dofUniforms.uRes.value.set(hw, hh);
  }
  function measure(camera) {
    camera.updateMatrixWorld();
    viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (camera.isPerspectiveCamera) lens.value.set(camera.near, camera.far, 1 / camera.projectionMatrix.elements[0], 1 / camera.projectionMatrix.elements[5]);
  }
  return {
    renderer, uniforms, anisotropy,
    get aspect() { return width / Math.max(1, height); },
    get size() { return [width, height]; },
    get lost() { return lost; },
    set onLost(fn) { onLost = fn; },
    /** A frame took `ms`: after a long run of slow ones, draw fewer pixels rather than fall behind the music. */
    pace(ms) {
      slow = ms > 21 ? slow + 1 : Math.max(0, slow - 1);
      if (slow > 24 && quality > 0.55) { quality = Math.max(0.55, quality - 0.1); slow = 0; }
    },
    /** Remember where the camera is without drawing: the next frame's motion blur is measured from here. */
    prime(camera) { resize(); if (camera.isPerspectiveCamera) { const a = width / Math.max(1, height); if (camera.aspect !== a) { camera.aspect = a; camera.updateProjectionMatrix(); } } measure(camera); previous.copy(viewProjection); hasPrevious = true; },
    render(scene, camera, look, time) {
      if (lost) return;
      resize();
      const L = { ...LOOK, ...look };
      if (camera.isPerspectiveCamera) { const a = width / Math.max(1, height); if (camera.aspect !== a) { camera.aspect = a; camera.updateProjectionMatrix(); } }
      renderer.setRenderTarget(target);
      renderer.setClearColor(0x000000, L.overlay ? 0 : 1);
      renderer.clear();
      // (with nothing to draw, an empty scene still goes through: that is what copies the cleared, multisampled target into
      // the texture the print reads — otherwise the print would show the last picture that was drawn into it)
      renderer.render(scene || nothing, camera);
      measure(camera);
      const u = uniforms, depthful = !!scene && camera.isPerspectiveCamera;
      const useAo = depthful && L.ao > 0.001, useDof = depthful && L.aperture > 0.0001, useBlur = depthful && L.shutter > 0.001 && hasPrevious && !L.cut;
      if (useAo) { aoUniforms.uRadius.value = L.aoRadius; renderer.setRenderTarget(aoTarget); renderer.render(aoScene, postCamera); }
      if (useDof) {
        // aperture is the disc of a point at infinity, as a fraction of the picture's height
        const hh = height / 2; dofUniforms.uFocus.value.set(L.focus, L.aperture * hh, Math.max(2, Math.min(18, L.aperture * hh * 1.25)));
        renderer.setRenderTarget(dofTarget); renderer.render(dofScene, postCamera);
      }
      if (useBlur) u.uReproject.value.multiplyMatrices(previous, inverse.copy(viewProjection).invert());
      previous.copy(viewProjection); hasPrevious = depthful;
      renderer.setRenderTarget(null);
      u.uTime.value = time; u.uBloom.value = L.bloom; u.uThreshold.value = L.threshold; u.uBlur.value = L.blur; u.uVignette.value = L.vignette; u.uGrain.value = L.grain;
      u.uHeat.value = L.heat; u.uAberration.value = L.aberration; u.uLids.value = L.lids; u.uOpacity.value = L.opacity; u.uOverlay.value = L.overlay; u.uBars.value = L.bars; u.uExposure.value = L.exposure;
      u.uStreak.value = L.streak; u.uFlare.value = L.flare; u.uSharpen.value = L.sharpen; u.uContrast.value = L.contrast; u.uSaturation.value = L.saturation;
      u.uAo.value = useAo ? L.ao : 0; u.uDof.value = useDof ? 1 : 0; u.uShutter.value = useBlur ? L.shutter : 0;
      u.uFade.value.set(...L.fade); u.uRays.value.set(...L.rays); u.uFlash.value.set(...L.flash); u.uRadial.value.set(...L.radial); u.uTint.value.set(...L.tint);
      u.uShadows.value.set(...L.shadows); u.uHighlights.value.set(...L.highlights);
      u.uFrame.value.set(L.punch, L.shift[0], L.shift[1]); u.uWave.value.set(...L.wave); u.uLines.value.set(L.lines[0], L.lines[1], Math.max(1e-3, L.waveWidth)); u.uWaveDome.value = L.waveDome;
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(printScene, postCamera);
    },
    /** Compile every shader of a scene now, off the timeline (in parallel where the browser can). */
    async compile(scene, camera) {
      if (lost || !scene) return;
      resize();
      renderer.setRenderTarget(target);
      // …and one frame drawn out of sight, so shadow programs exist and textures are on the card before the music starts
      try { await renderer.compileAsync(scene, camera); if (!lost) renderer.render(scene, camera); } finally { renderer.setRenderTarget(null); }
      // the film's own passes too, so the first frame does not pay for them
      for (const s of [printScene, aoScene, dofScene]) renderer.compile(s, postCamera);
    },
    /**
     * What the surfaces of a scene will mirror and be lit by: `sky` (a scene holding the sky and whatever
     * else shines) is photographed in every direction from `position` and filtered for every roughness.
     * Assign the result to `scene.environment`; dispose of it with the scene.
     */
    environment(sky, { size = 256, position = new THREE.Vector3(), near = 0.5, far = 20000 } = {}) {
      const cube = new THREE.WebGLCubeRenderTarget(size, { type: float ? THREE.HalfFloatType : THREE.UnsignedByteType });
      const camera = new THREE.CubeCamera(near, far, cube); camera.position.copy(position);
      const before = renderer.getRenderTarget();
      camera.update(renderer, sky);
      const pmrem = new THREE.PMREMGenerator(renderer), result = pmrem.fromCubemap(cube.texture);
      pmrem.dispose(); cube.dispose(); renderer.setRenderTarget(before);
      return result.texture;
    },
    /** Draw a full-screen material straight to the canvas (the burning interface). */
    renderFlat(scene) { if (lost) return; resize(); renderer.setRenderTarget(null); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(scene, postCamera); },
    dispose() {
      canvas.removeEventListener("webglcontextlost", lostHandler);
      target.dispose(); depth.dispose(); aoTarget.dispose(); dofTarget.dispose(); triangle.dispose();
      for (const s of [printScene, aoScene, dofScene]) s.children[0].material.dispose();
      renderer.dispose(); renderer.forceContextLoss?.();
    },
  };
}
