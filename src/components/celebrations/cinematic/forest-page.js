// 20 000 — the first seconds: the real panels of the page burn as paper burns. One full-screen pass,
// drawn flat over the interface. ui-fx cuts round holes in the panels themselves; this pass lays
// over them everything fire is: the spark that lands, the scorch, the char with its veins of ember,
// the white-hot ragged edge where the panel is going, the flames that stand on that edge, the smoke
// above them and the cinders that leave.
import * as THREE from "three";
import { NOISE } from "./base";
import { BURN_PANELS as MAXR, BURN_SEATS as SEATS } from "./ui-fx";

const MAXH = MAXR * SEATS;
const FRAGMENT = /* glsl */ `
uniform vec2 uRes; uniform float uDpr, uTime, uAll, uBeat; uniform int uCount; uniform sampler2D tNoise;
uniform vec4 uRects[${MAXR}];      // each panel: left, top, width, height (CSS pixels)
uniform vec2 uEdge[${MAXR}];       // how ragged its burning edge is (pixels); whether it is alight
uniform vec4 uHoles[${MAXH}];      // each seat of fire: x, y, how far it has eaten, the second it caught
uniform vec4 uFrom[${MAXH}];       // where its spark flew from (x, y), and how high its arc
${NOISE}
// from the dull red at the root of a flame up through orange to the yellow-white of its heart
vec3 ramp(float f) { return vec3(1.5, .1, .0) * smoothstep(0., .3, f) + vec3(.6, .34, .02) * smoothstep(.28, .7, f) + vec3(.34, .4, .26) * smoothstep(.78, 1., f); }
float cloud(vec2 p) { return texture2D(tNoise, p).r; }
/** How far the fire is from p on panel i: below zero the panel is gone. Ragged, and it only ever advances. */
float burnt(vec2 p, int i) {
  float d = 1e5; for (int j = 0; j < ${SEATS}; j++) { vec4 h = uHoles[i * ${SEATS} + j]; d = min(d, length(p - h.xy) - h.z); }
  float s = float(i) * .37, n = texture2D(tNoise, p * .0033 + s).r * .6 + texture2D(tNoise, p * .0117 + s * 1.7).g * .28 + texture2D(tNoise, p * .041 - s).b * .12;
  return d + (n - .5) * 2.4 * uEdge[i].x;
}
void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uDpr, screen = uRes / uDpr;
  vec3 col = vec3(0.); float cover = 0., haze = 0.;      // light that is added; how much of the page underneath is hidden; smoke
  float grain = hash21(gl_FragCoord.xy + fract(uTime) * 61.) - .5;
  for (int i = 0; i < ${MAXR}; i++) { if (i >= uCount) break;
    vec4 b = uRects[i]; float M = uEdge[i].x; if (uEdge[i].y < .5) continue;
    if (p.x < b.x - 70. || p.x > b.x + b.z + 70. || p.y < b.y - 420. || p.y > b.y + b.w + 30.) continue;
    vec2 half_ = b.zw * .5, c = b.xy + half_, qd = abs(p - c) - half_ + 12.; float box = length(max(qd, 0.)) + min(max(qd.x, qd.y), 0.) - 12.;
    float D = burnt(p, i), fi = float(i);
    // where along its edge this panel burns hardest: it moves, slowly
    float fierce = smoothstep(.36, .66, cloud(p * .0045 + vec2(uTime * .06, fi * .21)));
    if (box < 0.) {
      float there = step(0., D), fibre = texture2D(tNoise, p * .021 + fi).b, speck = cloud(p * .09 + .3);
      // what has not yet fallen: char, and beyond the char the panel scorching brown (a stain on it, not a coat of paint)
      float charred = there * (1. - smoothstep(2.5 * M, 5.2 * M, D)), deep = smoothstep(3.4 * M, 1.6 * M, D);
      // the char is alive: worms of ember crawl through it, brightest just behind the edge
      float crawl = uTime * .05, worms = smoothstep(.06, .0, abs(texture2D(tNoise, p * .012 + fi + vec2(crawl, 0.)).g - .5)) + smoothstep(.07, .0, abs(texture2D(tNoise, p * .031 - vec2(0., crawl)).r - .5)) * .7 + smoothstep(.05, .0, abs(speck - .5)) * .35;
      float alive = exp(-D / (1.9 * M)) * (.6 + .4 * sin(uTime * 3.1 + fibre * 20. + fi));
      vec3 coal = vec3(.036, .021, .015) * (.4 + fibre) * deep + vec3(1.6, .44, .05) * worms * alive * (.45 + .55 * fierce) * there;
      col += coal * charred; cover = max(cover, charred * mix(.55, 1., deep));
      // the edge itself: a line of white heat, and the orange it throws on either side
      float flick = .78 + .22 * sin(uTime * 17. + p.x * .3 + p.y * .23);
      col += (vec3(1.7, 1.05, .46) * exp(-abs(D) / 1.9) + vec3(1.5, .4, .04) * exp(-abs(D) / (7. + 9. * uBeat)) * .9) * (.5 + .5 * fierce) * flick * (1. + .5 * uBeat);
      // its glow inside the hole, on whatever is behind the panel
      col += vec3(.9, .2, .02) * exp(D / (1.1 * M)) * (1. - there) * .2;
    }
    // flames stand on the burning edge below this point, where it burns hard: look down the column for one, leaning as the flame leans
    float lean = cloud(vec2(p.y * .004 - uTime * .35, fi * .13)) - .5, fl = 0., sm = 0.;
    for (int k = 0; k < 13; k++) { float s = (float(k) + .5) * 12.; vec2 q = p + vec2(lean * s * .7, s), qq = abs(q - c) - half_;
      if (max(qq.x, qq.y) > 0.) continue;
      float Dq = burnt(q, i), hot = smoothstep(.36, .66, cloud(q * .0045 + vec2(uTime * .06, fi * .21))), tall = (40. + 120. * hot) * (1. + .3 * uBeat);
      fl += exp(-Dq * Dq / 110.) * (.05 + .95 * hot * hot) * max(0., 1. - s / tall) * .72; }
    for (int k = 0; k < 5; k++) { float s = 60. + (float(k) + .5 + grain) * 68.; vec2 q = p + vec2(lean * s * 1.1 + sin(uTime * .7 + fi) * s * .12, s), qq = abs(q - c) - half_;
      if (max(qq.x, qq.y) > 0.) continue;
      float Dq = burnt(q, i); sm += exp(-Dq * Dq / 2600.) * max(0., 1. - s / 400.); }
    // the body of the flame rolls, fine tongues tear off its top
    vec2 fp = vec2(p.x * .011 + fi * 3.1 + lean * .6, p.y * .008 + uTime * 1.25);
    float body = cloud(fp), lick = texture2D(tNoise, fp * 2.7 + vec2(0., uTime * .9)).g;
    float flame = smoothstep(.16, .86, fl * (.3 + 1.3 * body) + (lick - .5) * .8 * fl);
    col += ramp(flame) * (.86 + .14 * lick);
    haze = max(haze, smoothstep(.1, .7, sm * (.25 + 1.3 * cloud(vec2(p.x * .006 + fi, p.y * .005 + uTime * .5)))) * .42 * (1. - flame));
    // the light of it on everything near
    col += vec3(.8, .16, .012) * exp(-max(D, 0.) / 70.) * smoothstep(40., -10., box) * step(0., D + 6. * M) * .1 * (.7 + .3 * lick);
  }
  // the sparks that carry it from one panel to the next: an arc with a tail of light behind it, a flash where each lands
  for (int j = 0; j < ${MAXH}; j++) { if (j >= uCount * ${SEATS}) break; vec4 f = uFrom[j]; if (f.z <= 0.) continue;
    vec4 h = uHoles[j]; float age = uTime - h.w; if (age < -.62 || age > .25) continue;
    if (age < 0.) { float s1 = clamp(1. + age / .6, 0., 1.), s0 = max(0., s1 - .11);
      vec2 head = mix(f.xy, h.xy, s1) - vec2(0., sin(s1 * 3.14159) * f.z), tail = mix(f.xy, h.xy, s0) - vec2(0., sin(s0 * 3.14159) * f.z), ab = head - tail;
      float u = clamp(dot(p - tail, ab) / max(dot(ab, ab), 1e-3), 0., 1.), d = length(p - tail - ab * u), width = .6 + 2.6 * u * u;
      col += vec3(1.9, .86, .22) * exp(-d * d / (width * width)) * u * u + vec3(.9, .22, .02) * exp(-length(p - head) / 13.) * .16; }
    float flash = exp(-abs(age) * 13.) * step(-.04, age); vec2 o = p - h.xy;
    col += vec3(1.7, .8, .26) * flash * (exp(-dot(o, o) / 380.) + exp(-abs(o.x * o.y) * .06) * exp(-length(o) / 30.) * .8); }
  // cinders torn off the fire, all over the screen: three sizes, each cell one cinder with a short tail
  for (int l = 0; l < 3; l++) { float cellSize = l == 0 ? 58. : l == 1 ? 34. : 19., speed = l == 0 ? 130. : l == 1 ? 200. : 290.;
    vec2 g = vec2(p.x + sin(p.y * .01 + uTime + float(l)) * 24., p.y + uTime * speed) / cellSize, id = floor(g), q = fract(g) - .5; vec2 rnd = hash22(id + float(l) * 17.);
    vec2 at = q - (rnd - .5) * .7; at.y *= .45;
    col += vec3(2.2, .8, .16) * smoothstep(.07, 0., length(at)) * step(.8 - .1 * uBeat, hash21(id + 3.)) * uAll * (.45 + .55 * sin(uTime * 9. + rnd.x * 30.)) * (1. + .6 * uBeat); }
  col += vec3(.5, .05, .0) * uAll * (.12 + .1 * uBeat) * smoothstep(.2, 1., length(p / screen - .5) * 1.5);      // the whole frame reddens, and throbs with the lows
  float a = clamp(max(max(cover, haze), max(col.r, col.g) * .9), 0., 1.);
  gl_FragColor = vec4(clamp(col, 0., 1.), a);
}`;

/**
 * `noise` is the scene's cloud texture (see particles.js). Returns `{ flat, set(panels, t, film, all, beat) }`: `flat` is the scene to
 * hand to the film, and `set` takes what `createBurn().apply(t)` returned; `beat` (0–1) is how hard the music has just hit.
 */
export function createPageFire({ noise }) {
  const uniforms = { uRes: { value: new THREE.Vector2(1, 1) }, uDpr: { value: 1 }, uTime: { value: 0 }, uCount: { value: 0 }, uAll: { value: 0 }, uBeat: { value: 0 }, tNoise: { value: noise },
    uRects: { value: Array.from({ length: MAXR }, () => new THREE.Vector4()) }, uEdge: { value: Array.from({ length: MAXR }, () => new THREE.Vector2()) },
    uHoles: { value: Array.from({ length: MAXH }, () => new THREE.Vector4(0, 0, -1e4, 1e4)) }, uFrom: { value: Array.from({ length: MAXH }, () => new THREE.Vector4()) } };
  const flat = new THREE.Scene();
  const quad = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({ uniforms, transparent: true, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    vertexShader: `void main() { gl_Position = vec4(position.xy, 0., 1.); }`, fragmentShader: FRAGMENT }));
  quad.geometry.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); quad.frustumCulled = false; flat.add(quad);
  return { flat, uniforms,
    set(panels, t, film, all, beat = 0) {
      const [w, h] = film.size;
      uniforms.uRes.value.set(w, h); uniforms.uDpr.value = w / Math.max(1, window.innerWidth); uniforms.uTime.value = t; uniforms.uAll.value = all; uniforms.uBeat.value = beat; uniforms.uCount.value = Math.min(MAXR, panels.length);
      panels.slice(0, MAXR).forEach((b, i) => { uniforms.uRects.value[i].set(b.x, b.y, b.w, b.h); uniforms.uEdge.value[i].set(b.ragged, b.lit);
        b.seats.forEach((s, j) => { uniforms.uHoles.value[i * SEATS + j].set(s[0], s[1], s[2], s[3]); uniforms.uFrom.value[i * SEATS + j].set(s[4], s[5], s[6], 0); }); });
    } };
}
