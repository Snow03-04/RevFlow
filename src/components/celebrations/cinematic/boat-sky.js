// The dusk over the boat: indigo overhead, violet, then rose and a strip of orange where the sun
// has all but gone; clouds lit from underneath, the first stars. The same shader paints the dome,
// lights the scene (it is photographed into the environment map) and answers the sea when a wave
// mirrors a part of the sky that the mirror's picture does not hold.
import * as THREE from "three";
import { NOISE } from "./base";
import { bakeTexture } from "./bake";
import { AIR } from "./materials";

// One repeating square of weather: r = heaped cloud, g = combed high cloud, b = fine detail.
const CLOUDS = /* glsl */ `
float heap(vec2 uv, float s, vec2 o) { vec2 w = vec2(pfbm3(uv * s + o, vec2(s)), pfbm3(uv * s + o + 5.3, vec2(s))) - .5; return pfbm(uv * s * 2. + w * 1.5 + o, vec2(s * 2.)); }
void main() {
  float cum = heap(vUv, 3., vec2(0.));
  float w = pfbm3(vUv * 4. + 2., vec2(4.));
  float cir = pfbm(vec2(vUv.x * 3. + w * 1.1, vUv.y * 13. + w * 2.6), vec2(3., 13.));
  gl_FragColor = vec4(cum, cir, pfbm(vUv * 28., vec2(28.)), 1.);
}`;

/** `skyColor(direction)` for the upper half of the world. Needs AIR before it. */
export const SKY_GLSL = /* glsl */ `
uniform sampler2D tCloud; uniform vec3 uSunDir, uNeonDir; uniform float uDawn, uNeonSky, uSkyTime;
vec3 skyColor(vec3 d) {
  float e = max(d.y, 0.); vec2 dh = normalize(d.xz + vec2(1e-5, 0.)), sh = normalize(uSunDir.xz), nh2 = normalize(uNeonDir.xz);
  float az = clamp(dot(dh, sh), -1., 1.), toward = pow(az * .5 + .5, 5.), s = clamp(dot(d, uSunDir), 0., 1.);
  vec3 c = mix(vec3(.085, .022, .085), vec3(.022, .013, .062), smoothstep(.0, .13, e));
  c = mix(c, vec3(.0035, .0045, .02), smoothstep(.08, .75, e));
  c += vec3(.8, .2, .075) * toward * exp(-e * 24.) * (1. - uNeonSky * .35) + vec3(.7, .1, .30) * toward * exp(-e * 9.) * .08;
  c *= mix(.5, 1., smoothstep(-1., .5, az));
  c += vec3(2.4, .8, .3) * pow(s, 120.) * .4 + vec3(1.2, .3, .25) * pow(s, 14.) * .05;
  c += vec3(16., 4.4, 1.1) * smoothstep(.99974, .99987, s);
  // the light that swells on the horizon before the amount is there, and the glow of the amount afterwards
  float n = clamp(dot(d, uNeonDir), 0., 1.), nh = clamp(dot(dh, nh2), 0., 1.);
  c += uDawn * (vec3(1.7, .3, 1.15) * pow(nh, 50.) * exp(-e * 30.) * 1.4 + vec3(.6, .12, .85) * pow(nh, 12.) * exp(-e * 12.) * .04);
  c += uNeonSky * (vec3(1.5, .2, 1.) * pow(n, 70.) * .045 + vec3(.42, .1, .9) * pow(n, 8.) * .006);
  // clouds on a flattened ceiling: a broken lower deck and combed streaks high above it
  vec2 p = d.xz / (e + .14);
  vec2 u1 = p * .068 + vec2(uSkyTime * .0016, .13);
  vec4 a = texture2D(tCloud, u1), b = texture2D(tCloud, u1 + sh * .017);
  float d1 = smoothstep(.46, .7, a.r + (a.b - .5) * .14), rim = clamp((a.r - b.r) * 7., 0., 1.);
  vec4 h = texture2D(tCloud, p.yx * .031 + vec2(.37, uSkyTime * .0007));
  float d2 = smoothstep(.5, .8, h.g + (h.b - .5) * .1) * .6, fade = smoothstep(.0, .1, e);
  vec3 under = vec3(1.1, .27, .13) * pow(az * .5 + .5, 16.) * exp(-e * 8.) + vec3(.5, .1, .3) * (az * .5 + .5) * .012;
  under += (uDawn * .6 + uNeonSky * .5) * vec3(1.2, .16, .9) * pow(nh, 18.) * exp(-e * 9.) * .2;
  vec3 shade = mix(vec3(.016, .009, .032), vec3(.007, .006, .02), smoothstep(0., .5, e));
  c = mix(c, c * .7 + under * .22 + vec3(.01, .006, .02), d2 * fade);
  c = mix(c, shade + under * (.08 + .92 * rim), d1 * fade * .93);
  // the horizon melts into the same haze the sea fades into
  return mix(c, airColor(normalize(vec3(d.x, e, d.z))), exp(-e * 26.) * .82);
}`;

const DOME_FRAG = /* glsl */ `
uniform float uNeonBox, uStars; uniform vec3 uSeaDeep; varying vec3 vDir;
${NOISE}
${AIR}
${SKY_GLSL}
void main() {
  vec3 d = normalize(vDir), c;
  if (d.y >= 0.) {
    c = skyColor(d);
    vec3 q = d * 230.; vec3 cell = floor(q); vec3 off = vec3(hash31(cell), hash31(cell + 7.1), hash31(cell + 3.7)) * .6 + .2;
    float pick = hash31(cell + 11.), star = step(.9905, pick) * smoothstep(.2, .0, length(fract(q) - off)) * 1.7;
    float covered = smoothstep(.46, .6, texture2D(tCloud, d.xz / (d.y + .14) * .068 + vec2(uSkyTime * .0016, .13)).r);
    c += mix(vec3(.75, .8, 1.), vec3(1., .85, .7), hash31(cell + 5.)) * star * smoothstep(.1, .45, d.y) * (1. - covered) * (.5 + .5 * sin(uSkyTime * (1.5 + pick * 90.) + pick * 400.)) * (1. + 12. * step(.9992, pick)) * uStars;
  } else {
    // under the horizon, for the lighting only: a sea that mirrors the sky above it
    vec3 r = vec3(d.x, -d.y, d.z); float fr = .03 + .97 * pow(clamp(1. + d.y, 0., 1.), 5.);
    c = mix(uSeaDeep, skyColor(r), fr * .8);
  }
  // (only while the environment is photographed) the amount as a wall of light, so everything it lights carries its colours
  if (uNeonBox > 0.) { float az = atan(d.x, -d.z), el = asin(clamp(d.y, -1., 1.));
    float box = smoothstep(.56, .44, abs(az)) * smoothstep(.0, .03, el) * smoothstep(.25, .19, el);
    c += mix(vec3(.5, .1, 1.3), vec3(1.6, .16, .9), smoothstep(.02, .2, el) * .6 + .4 * sin(az * 9.) * .5 + .2) * box * uNeonBox;
    float below = smoothstep(.5, .3, abs(az)) * smoothstep(-.02, -.05, el) * smoothstep(-.34, -.1, el);
    c += vec3(1.1, .14, .9) * below * uNeonBox * .45; }
  gl_FragColor = vec4(c, 1.);
}`;

/** The sky: `dome` for the scene, `uniforms` to share with the sea, and `environment(film, neon)` to photograph it. */
export function createSky(film, air) {
  const cloud = bakeTexture(film, CLOUDS, { size: 1024 });
  const uniforms = { ...air.uniforms, tCloud: { value: cloud }, uSunDir: { value: new THREE.Vector3(-0.8, 0.012, -1).normalize() }, uNeonDir: { value: new THREE.Vector3(0, 0.1, -1).normalize() },
    uDawn: { value: 0 }, uNeonSky: { value: 0 }, uSkyTime: { value: 0 }, uNeonBox: { value: 0 }, uStars: { value: 1 }, uSeaDeep: { value: new THREE.Vector3(0.006, 0.008, 0.026) } };
  const material = new THREE.ShaderMaterial({ uniforms, side: THREE.BackSide, depthWrite: false, depthTest: false,
    vertexShader: `varying vec3 vDir; void main() { vDir = position; vec4 c = projectionMatrix * viewMatrix * vec4(position * 3000. + cameraPosition, 1.); gl_Position = vec4(c.xy, c.w * .99999, c.w); }`, fragmentShader: DOME_FRAG });
  const geometry = new THREE.SphereGeometry(1, 64, 40);
  const dome = new THREE.Mesh(geometry, material); dome.frustumCulled = false; dome.renderOrder = -10;
  return { dome, uniforms,
    /** What the scene is lit by: the dusk alone (`neon` 0) or the dusk with the amount blazing over the bow. */
    environment(neon) {
      const scene = new THREE.Scene(), twin = new THREE.Mesh(geometry, material); twin.frustumCulled = false; scene.add(twin);
      const keep = [uniforms.uNeonBox.value, uniforms.uNeonSky.value, uniforms.uStars.value, uniforms.uDawn.value];
      uniforms.uNeonBox.value = neon * 1.9; uniforms.uNeonSky.value = neon; uniforms.uStars.value = 0; uniforms.uDawn.value = neon ? 0 : 0.35;
      const env = film.environment(scene, { size: 256, position: new THREE.Vector3(0, 1.2, 0), near: 0.5, far: 9000 });
      [uniforms.uNeonBox.value, uniforms.uNeonSky.value, uniforms.uStars.value, uniforms.uDawn.value] = keep;
      return env;
    },
    dispose() { geometry.dispose(); material.dispose(); cloud.userData.dispose?.(); } };
}
