// 20 000 — the first seconds: fire over the real panels of the page. One full-screen pass, drawn flat
// over the interface; each rectangle is a panel that ui-fx is burning away underneath it.
import * as THREE from "three";
import { NOISE } from "./base";

/** The returned `flat` is the scene to hand to the film; set the uniforms (panel rectangles, how far each has burnt) every frame. */
export function createPageFire() {
  const MAXR = 14;
  const flatUniforms = { uRes: { value: new THREE.Vector2(1, 1) }, uDpr: { value: 1 }, uTime: { value: 0 }, uCount: { value: 0 }, uAll: { value: 0 },
    uRects: { value: Array.from({ length: MAXR }, () => new THREE.Vector4()) }, uProg: { value: new Float32Array(MAXR) } };
  const flat = new THREE.Scene();
  { const quad = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({ uniforms: flatUniforms, transparent: true, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
      vertexShader: `void main() { gl_Position = vec4(position.xy, 0., 1.); }`,
      fragmentShader: /* glsl */ `uniform vec2 uRes; uniform float uDpr, uTime, uAll; uniform int uCount; uniform vec4 uRects[${MAXR}]; uniform float uProg[${MAXR}];
        ${NOISE}
        // from the dull red at the root of a flame up through orange to the yellow-white of its heart
        vec3 ramp(float f) { return vec3(1.45, .08, .0) * smoothstep(0., .28, f) + vec3(.55, .3, .02) * smoothstep(.3, .7, f) + vec3(.3, .32, .2) * smoothstep(.82, 1., f); }
        void main() { vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uDpr; vec3 col = vec3(0.); float dark = 0.;
          for (int i = 0; i < ${MAXR}; i++) { if (i >= uCount) break;
            vec4 b = uRects[i]; float k = uProg[i]; if (k <= .0) continue;
            float x = (p.x - b.x) / b.z; if (x < -.1 || x > 1.1) continue;
            float side = smoothstep(-.1, .04, x) * smoothstep(1.1, .96, x), live = side * smoothstep(1.24, 1., k);
            float wob = (fbm7(vec2(p.x * .013, uTime * .7 + float(i) * 7.)) - .5) * 70. + (vnoise(vec2(p.x * .07, uTime * 2.3 + float(i))) - .5) * 14.;
            float front = b.y + b.w - (min(k, 1.) * 1.08 - .04) * b.w + wob;        // screen y of the burning edge
            float dy = front - p.y;                                                 // above the edge: still to burn
            float tall = 70. + 120. * fbm(vec2(p.x * .009 + float(i) * 1.7, uTime * .5));
            // flames: the body leans and rolls, fine tongues tear off its top
            vec2 fp = vec2(p.x * .018 + float(i) * 3., p.y * .014 + uTime * 2.4); fp.x += (fbm(fp * .6) - .5) * 1.2;
            float body = fbm7(fp), lick = fbm(vec2(p.x * .06 + float(i), p.y * .04 + uTime * 4.6));
            float rise = clamp(1. - dy / tall, 0., 1.);
            float flame = smoothstep(-12., 0., dy) * smoothstep(.3, .92, body * .78 + lick * .32 + rise * .7 - .2) * pow(rise, .7) * step(dy, tall) * (.5 + .5 * smoothstep(.3, .7, body * .6 + lick * .4));
            col += ramp(flame) * live;
            col += vec3(2.2, .75, .12) * exp(-abs(dy) / 5.) * live;                 // the glowing edge itself
            dark = max(dark, smoothstep(40., 2., dy) * step(0., dy) * .92 * live * (.75 + .25 * lick));   // charring just ahead of it
            col += vec3(1.3, .18, .02) * smoothstep(150., 0., dy) * step(0., dy) * .16 * live;            // and the heat reaching up the panel
            // smoke lifting off above the flames
            float smoke = smoothstep(tall * 2.4, tall * .6, dy) * step(tall * .5, dy) * smoothstep(.45, .8, fbm(vec2(p.x * .012, p.y * .012 + uTime * .9))) * live;
            dark = max(dark, smoke * .34);
          }
          // sparks torn off the fire, all over the screen: three sizes, each cell one spark with a short tail
          for (int l = 0; l < 3; l++) { float cellSize = l == 0 ? 58. : l == 1 ? 34. : 19., speed = l == 0 ? 130. : l == 1 ? 200. : 290.;
            vec2 g = vec2(p.x + sin(p.y * .01 + uTime + float(l)) * 24., p.y + uTime * speed) / cellSize, id = floor(g), q = fract(g) - .5; vec2 rnd = hash22(id + float(l) * 17.);
            vec2 at = q - (rnd - .5) * .7; at.y *= .45;
            col += vec3(2.2, .8, .16) * smoothstep(.07, 0., length(at)) * step(.8, hash21(id + 3.)) * uAll * (.45 + .55 * sin(uTime * 9. + rnd.x * 30.)); }
          col += vec3(.5, .05, .0) * uAll * .12 * smoothstep(.2, 1., length(p / (uRes / uDpr) - .5) * 1.5);      // the whole frame reddens
          float a = clamp(max(dark, max(col.r, col.g) * .9), 0., 1.);
          gl_FragColor = vec4(clamp(col, 0., 1.), a); }` }));
    quad.geometry.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); quad.frustumCulled = false; flat.add(quad); }

  return { flat, uniforms: flatUniforms, MAXR };
}
