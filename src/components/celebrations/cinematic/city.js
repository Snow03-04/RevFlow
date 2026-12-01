// 10 000 — the glass of the interface cracks, blow by blow, and falls; the globe turns to gold; the
// camera dives into it and comes out of a cloud over a city of gold at the last hour of the sun.
// It skims the roofs, banks into the avenue, runs under the bridges and through the gate as the
// music drops out, and rushes in over a pool of still water — and on the bar where the beat comes
// back the amount bursts up out of that water, forty metres of gold streaming with it, while the
// sky behind it goes off in fireworks.
import * as THREE from "three";
import { clamp, lerp, seg, smooth, easeOut, easeIn, rng, NOISE, canvasTexture, disposeTree } from "./base";
import { bakeTexture, MARBLE } from "./bake";
import { createBaker } from "./city-bake";
import { surfaceMaterial, createAir, AIR } from "./materials";
import { createAmount, formatAmount } from "./numerals";
import { createSun, createTrack, createPace, createCurve, handheld, beatPulse, beatGrid } from "./rig";
import { createFireworks, aimFireworks } from "./kit";
import { createShatter } from "./ui-fx";
import { createGlassSounds } from "./glass-sound";
import * as SURF from "./city-surfaces";
import { buildCity, MAT, LEVEL, WATER, PLAZA } from "./city-build";
import { createWater, RIPPLES, createLights, createTraffic, createLeaf, createBeams, createPuffs, createBirds } from "./city-fx";
import { createSplash, riseOf, wetFaces } from "./city-water";

const BEAT = 0.6247, FIRST_BEAT = 0.06;
const SUN = { az: (7 * Math.PI) / 180, el: (12 * Math.PI) / 180 };
const CLAMP = /* glsl */ `outgoingLight = min(outgoingLight, vec3(14.));`;

// The sky: dusk blue overhead falling to rose and then to gold on the side of the sun, a deck of
// cloud gilded from below, the disc itself. Towards the horizon it takes the colour of the air,
// so the furthest towers dissolve into it.
const SKY = /* glsl */ `
uniform vec3 uSunDir; uniform float uDisc, uTime; uniform sampler2D tCloud;
${AIR}
vec3 skyColor(vec3 d) {
  float h = d.y, mu = max(dot(d, uSunDir), 0.);
  float side = dot(normalize(d.xz + vec2(1e-5)), normalize(uSunDir.xz)) * .5 + .5;
  vec3 zen = vec3(.025, .05, .17), mid = mix(vec3(.12, .13, .29), vec3(.34, .13, .11), side), hor = mix(vec3(.3, .25, .38), vec3(.74, .25, .05), side * side);
  float e = clamp(h, 0., 1.);
  vec3 c = mix(hor, mid, smoothstep(0., .17, e)); c = mix(c, zen, smoothstep(.1, .6, e));
  c += vec3(1.5, .5, .1) * pow(mu, 6.) * .16 + vec3(1.6, .8, .26) * pow(mu, 40.) * .3 + vec3(2.2, 1.5, .8) * pow(mu, 400.) * 1.;
  if (h > .004) {
    vec2 uv = d.xz / (h + .1) * .07 + vec2(uTime * .0012, 0.);
    vec3 cl = texture2D(tCloud, uv).rgb; float cover = cl.r * smoothstep(.0, .1, h) * .9;
    vec3 lit = mix(vec3(.62, .26, .2), vec3(1.7, .95, .42), pow(mu, 3.)) * (.3 + cl.g);
    vec3 shade = mix(vec3(.07, .07, .15), vec3(.3, .15, .13), pow(mu, 2.));
    c = mix(c, mix(shade, lit, clamp(cl.g * 1.1, 0., 1.)), cover);
    c += vec3(1.3, .75, .42) * cl.b * smoothstep(.15, .6, h) * (.05 + .5 * pow(mu, 4.)) * (1. - cover);
  } else c = mix(c, vec3(.05, .04, .04), smoothstep(0., -.25, h));
  c = mix(c, airColor(d), exp(-max(h, 0.) * 12.) * .85);
  c += vec3(1., .9, .72) * uDisc * smoothstep(.99982, .99995, dot(d, uSunDir));
  return min(c, vec3(60.));
}`;

/** What stands behind the glass: eight rooms seen through a window, as one sheet. */
function roomsTexture() {
  return canvasTexture(1024, 512, (ctx) => {
    const r = rng(77);
    for (let i = 0; i < 8; i++) {
      const x = (i % 4) * 256, y = (i >> 2) * 256;
      const g = ctx.createLinearGradient(0, y, 0, y + 256); g.addColorStop(0, "#fff3d8"); g.addColorStop(.6, "#e0b878"); g.addColorStop(1, "#8a6030"); ctx.fillStyle = g; ctx.fillRect(x, y, 256, 256);
      ctx.save(); ctx.beginPath(); ctx.rect(x, y, 256, 256); ctx.clip(); ctx.translate(x, y);
      const dark = (a) => `rgba(${40 + r() * 30 | 0},${24 + r() * 20 | 0},${10 + r() * 10 | 0},${a})`;
      if (i % 4 === 0) { for (let s = 0; s < 4; s++) { ctx.fillStyle = dark(.8); ctx.fillRect(18, 40 + s * 46, 220, 6); for (let b = 0; b < 16; b++) { ctx.fillStyle = `hsl(${20 + r() * 30},${40 + r() * 40}%,${18 + r() * 40}%)`; const bw = 6 + r() * 9; ctx.fillRect(22 + b * 13.4, 40 + s * 46 - 30 - r() * 8, bw, 30 + r() * 8); } } }
      else if (i % 4 === 1) { ctx.fillStyle = dark(.85); ctx.fillRect(150, 70, 70, 186); ctx.fillStyle = "#fff8e0"; ctx.fillRect(40, 60, 70, 50); ctx.strokeStyle = dark(.9); ctx.lineWidth = 6; ctx.strokeRect(40, 60, 70, 50); ctx.fillStyle = dark(.9); ctx.fillRect(20, 180, 120, 76); ctx.fillStyle = "#ffe9a8"; ctx.beginPath(); ctx.arc(76, 160, 16, 0, 7); ctx.fill(); }
      else if (i % 4 === 2) { ctx.fillStyle = dark(.9); ctx.fillRect(0, 196, 256, 60); ctx.fillRect(40, 150, 16, 50); ctx.fillRect(200, 150, 16, 50); ctx.beginPath(); ctx.arc(128, 110, 22, 0, 7); ctx.fill(); ctx.fillRect(100, 128, 56, 80); ctx.fillStyle = "rgba(255,250,225,.9)"; ctx.fillRect(60, 20, 136, 10); }
      else { ctx.fillStyle = dark(.7); for (let p = 0; p < 3; p++) ctx.fillRect(20 + p * 82, 30, 60, 90); ctx.fillStyle = dark(.92); ctx.fillRect(10, 170, 236, 86); ctx.fillStyle = "#3d6b2c"; ctx.beginPath(); ctx.ellipse(220, 140, 26, 44, 0, 0, 7); ctx.fill(); }
      const v = ctx.createRadialGradient(128, 90, 20, 128, 128, 200); v.addColorStop(0, "rgba(255,240,200,.25)"); v.addColorStop(1, "rgba(30,14,0,.55)"); ctx.fillStyle = v; ctx.fillRect(0, 0, 256, 256);
      ctx.restore();
    }
  }, { color: true });
}

// What a façade adds to the standard material: every pane a touch out of true, so the sky breaks
// up across a wall as it does on a real one, and behind the glass of every lit window a room with
// depth — its far wall, side walls, ceiling and floor found by following the eye's ray into a box.
const FACADE = {
  vertexPars: /* glsl */ `attribute vec4 aPar; varying vec4 vPar; varying vec2 vMod; varying vec3 vWN;`,
  vertex: /* glsl */ `vPar = aPar; vMod = uv; vWN = normal;`,
  fragmentPars: /* glsl */ `varying vec4 vPar; varying vec2 vMod; varying vec3 vWN; uniform sampler2D tRooms; uniform vec3 uRoom; uniform vec2 uPanes; uniform float uLit, uBoost;
    ${NOISE}
    float winMask = 0.;`,
  color: /* glsl */ `winMask = texture2D(roughnessMap, vRoughnessMapUv).a;
    diffuseColor.rgb *= mix(vec3(1.), mix(vec3(.8), vec3(.1, .11, .14), vPar.z), winMask);`,
  normal: /* glsl */ `{ vec2 fwN = fwidth(vMod); float farN = smoothstep(.12, .45, max(fwN.x, fwN.y));
    vec2 tilt = (hash22(floor(vMod * vec2(3., 1.)) + vPar.x * 37.) - .5) * .05 * winMask * (1. - farN);
    vec3 Nw = normalize(vWN), Tw = normalize(cross(vec3(0., 1., 0.), Nw) + vec3(1e-4, 0., 0.));
    normal = normalize(normal + mat3(viewMatrix) * (Tw * tilt.x + vec3(0., tilt.y, 0.))); }`,
  emissive: /* glsl */ `{ vec2 pm = vMod * uPanes, fwE = fwidth(pm); float farE = smoothstep(.2, .6, max(fwE.x, fwE.y));
    vec2 cell = floor(pm), f = fract(pm);
    float rnd = hash21(cell + vPar.x * 91.7), rnd2 = hash21(cell * 1.31 + vPar.x * 13.3 + 5.), rowRnd = hash11(cell.y * .731 + vPar.x * 57.);
    float level = clamp(vPar.y * uLit + uBoost, 0., 1.), on = step(1. - level, rnd * .65 + rowRnd * .35);
    vec3 tone = mix(vec3(1., .4, .09), vec3(1., .7, .34), rnd2), room = vec3(0.);
    if (farE < .995 && on > .5 && winMask > .01) {
      vec3 V = normalize(vWorld - cameraPosition), Nw = normalize(vWN), Tw = normalize(cross(vec3(0., 1., 0.), Nw) + vec3(1e-4, 0., 0.));
      vec3 d = vec3(dot(V, Tw) / uRoom.x, V.y / uRoom.y, min(dot(V, Nw), -.02) / uRoom.z);
      float dx = abs(d.x) < 1e-5 ? 1e-5 : d.x, dy = abs(d.y) < 1e-5 ? 1e-5 : d.y;
      float tx = ((dx > 0. ? 1. : 0.) - f.x) / dx, ty = ((dy > 0. ? 1. : 0.) - f.y) / dy, tz = -1. / d.z, tm = min(tx, min(ty, tz));
      vec3 hit = vec3(f, 0.) + vec3(dx, dy, d.z) * tm; float deep = clamp(-hit.z, 0., 1.); vec3 c;
      if (tz <= tm + 1e-5) { float v = floor(rnd2 * 7.99); c = texture2D(tRooms, (vec2(mod(v, 4.), 1. - floor(v / 4.)) + clamp(hit.xy, .01, .99)) / vec2(4., 2.)).rgb * 1.15; }
      else if (tx < ty) c = vec3(.8, .64, .46) * (.5 + .5 * hit.y) * (1. - deep * .5);
      else if (dy > 0.) c = vec3(1., .95, .82) * (.45 + 1.3 * smoothstep(.32, .1, abs(fract(hit.x * 2.) - .5)) * smoothstep(.95, .8, deep));
      else c = vec3(.34, .22, .12) * (1. - deep * .5);
      room = min(c * tone * (.55 + rnd * .9), vec3(1.15));
    }
    totalEmissiveRadiance += mix(room * on, tone * level * .5, farE) * winMask * (1.2 + uBoost * .5); }`,
  final: CLAMP,
};

export async function create({ film, milestone, symbol, symbolFirst, family, score, host }) {
  const reveal = score.reveal, total = score.lead + score.seconds, started = performance.now();
  const query = new URLSearchParams(globalThis.location?.search || ""), audit = query.has("audit");
  let idle = 0; const pause = async () => { const a = performance.now(); await new Promise((done) => setTimeout(done, 0)); idle += performance.now() - a; };           // lets the live page breathe between heavy steps
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(58, 16 / 9, 1.5, 16000);
  const sunDir = new THREE.Vector3(Math.sin(SUN.az) * Math.cos(SUN.el), Math.sin(SUN.el), -Math.cos(SUN.az) * Math.cos(SUN.el));
  const time = { value: 0 }, lit = { value: 1 };

  // ---- the interface and the globe (only when there is a live view around the celebration)
  const impacts = [0.35, 1.2, 2.0, 2.75, 3.4, 3.9, 4.25];
  const SHATTER = 4.6, GOLD_FROM = 5.3, GOLD_TO = 8.7, DIVE_FROM = 9.1, FILM_FROM = 11.7, FILM_FULL = 12.9, DROP = FIRST_BEAT + 28 * BEAT, HIT = 19.6;
  let shatter = null;
  // the sound of the glass, made now so that the first blow finds it ready: one crack per blow, and the instant it all lets go
  // (the panes are where the panels are at this moment; if the page has moved by then, only the stereo placing is a little off)
  let glass = null;
  if (host) {
    const boxes = host.panels().map((el) => el.getBoundingClientRect()).filter((b) => b.width > 4 && b.height > 4), width = Math.max(1, globalThis.innerWidth || 1);
    const pans = boxes.length ? boxes.map((b) => clamp(((b.left + b.width / 2) / width) * 2 - 1, -1, 1)) : [-0.7, 0.7, -0.4, 0.4];
    glass = createGlassSounds({ blows: impacts.length, seed: 23 });
    await pause();
    glass.fall = glass.shatter(pans, pans.map((_, i) => (i % 4) * 0.07));
    await pause();
  }

  // ---- the air and the sky
  const air = createAir();
  air.set({ color: [0.1, 0.115, 0.2], sun: [0.5, 0.18, 0.03], sunDir, density: 0.00027, falloff: 0.0036, base: 0, ceiling: 1, sharpness: 9, glow: 1 });
  const cloudMap = bakeTexture(film, SURF.CLOUD_MAP, { size: 1024 });
  const skyMaterial = (disc) => new THREE.ShaderMaterial({ uniforms: { ...air.uniforms, uSunDir: { value: sunDir }, uDisc: { value: disc }, uTime: time, tCloud: { value: cloudMap } }, side: THREE.BackSide, depthWrite: false, depthTest: false,
    vertexShader: `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.); }`,
    fragmentShader: `varying vec3 vDir; ${SKY} void main() { gl_FragColor = vec4(skyColor(normalize(vDir)), 1.); }` });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(9000, 48, 24), skyMaterial(30)); dome.frustumCulled = false; dome.renderOrder = -10; scene.add(dome);
  // what everything mirrors and is lit by: the same sky, its sun kept soft (the light itself comes from the sun below)
  { const skyScene = new THREE.Scene(), sky = new THREE.Mesh(dome.geometry, skyMaterial(5)); sky.frustumCulled = false; skyScene.add(sky);
    scene.environment = film.environment(skyScene, { size: 256 }); sky.material.dispose(); }
  scene.environmentIntensity = 0.55;
  await pause();

  // ---- the amount: it waits under the pool and, on its bar, stands in it with its foot just below the surface
  const S = 40, HZ = -500, DEPTH = 0.32;
  const coin = createAmount(formatAmount(milestone.amount), symbol, symbolFirst, family, { finish: "metal", tone: 1, depth: DEPTH, air });
  const block = coin.block, W = coin.width * S, REST = WATER - 1.1 + S * 0.5, TRAVEL = S - 0.85;
  const F = new THREE.Vector3(0, REST, HZ), FA = new THREE.Vector3(0, REST + 15, HZ);                 // its middle, and where the camera looks as it comes up: room above it for the water
  const wet = { uWaterline: { value: WATER }, uVeil: { value: 0 }, uWet: { value: 0 }, uWetTime: time };
  for (const part of coin.parts) { const compile = part.material.onBeforeCompile; part.material.onBeforeCompile = (shader, renderer) => { compile(shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>", "outgoingLight = min(outgoingLight, vec3(7.));\n#include <opaque_fragment>"); };
    wetFaces(part.material, wet); }
  block.position.set(0, REST - TRAVEL, HZ); block.scale.setScalar(S); scene.add(block);
  const heroAz = createCurve([[reveal, -0.06, 0], [total, 0.17]]), heroR = createCurve([[reveal, 262, 0], [26, 250], [total, 226]]), heroY = createCurve([[reveal, 30, 0], [24.5, 24], [total, 9]]);
  const aimY = createCurve([[reveal, FA.y, 0], [reveal + 2.6, REST + 13], [reveal + 7.5, REST + 4.5], [total, REST + 2.5]]);
  const heroPos = (t, out) => { const a = heroAz(t), r = heroR(t); return out.set(F.x + Math.sin(a) * r, heroY(t), F.z + Math.cos(a) * r); };
  const E = heroPos(reveal, new THREE.Vector3());

  // ---- the flight: out of the cloud, over the roofs, a banked turn into the avenue, under two bridges, through the gate
  const track = createTrack([[930, 440, 905], [620, 318, 852], [330, 250, 790], [180, 216, 720], [78, 168, 610], [22, 118, 470], [2, 84, 330], [0, 60, 170], [0, 40, 0], [-6, 33, -70], [E.x, E.y, E.z]]);
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), tangent = new THREE.Vector3(), pos = new THREE.Vector3(), tgt = new THREE.Vector3();
  const dAtZ = (z) => { for (let d = 0; d < track.length; d += 1) if (track.at(d, tmp).z <= z) return d; return track.length; };
  const yAtZ = (z) => track.at(dAtZ(z), tmp).y;
  const LEN = track.length, dG = dAtZ(0), rest = LEN - dG;
  // the bridges and the gate are passed on the beat; past the gate the music stops and so, almost, does the camera
  const pace = createPace([[0, 0, 8], [11.5, 92, 8], [FIRST_BEAT + 24 * BEAT, dAtZ(700)], [FIRST_BEAT + 26 * BEAT, dAtZ(385)], [FIRST_BEAT + 27 * BEAT, dAtZ(199)], [DROP, dG, 320], [18.25, dG + rest * 0.4, 26], [HIT, dG + rest * 0.56, 15], [reveal, LEN, 0]]);
  const fovAt = createCurve([[11.5, 56], [15, 60], [16.3, 66], [DROP, 70], [18.6, 46], [HIT, 42], [reveal, 38, 0], [total, 35]]);
  const aimAt = (t, p, target) => {
    const d = pace(t), d2 = d + 150; track.at(d, p);
    if (d2 <= LEN) track.at(d2, target); else { track.at(LEN, target); track.ahead(LEN, tangent); target.addScaledVector(tangent, d2 - LEN); }
    return target.lerp(FA, smooth(17.3, 19.3, t));
  };
  const yawAt = (t) => { aimAt(t, tmp, tmp2); return Math.atan2(tmp2.x - tmp.x, -(tmp2.z - tmp.z)); };
  const flightSamples = []; for (let d = 0; d <= LEN; d += 9) { track.at(d, tmp); flightSamples.push([tmp.x, tmp.y, tmp.z]); }

  // ---- surfaces
  const order = [["curtain", SURF.CURTAIN, 1.5, 0.5], ["deco", SURF.DECO, 1.8, 0.5], ["ribbon", SURF.RIBBON, 1.5, 0.5], ["shop", SURF.SHOP, 1.4, 1], ["plate", SURF.PLATE, 0.6, 1], ["ornament", SURF.ORNAMENT, 1, 1],
    ["roof", SURF.ROOF, 1.2, 1], ["road", SURF.ROAD, 0.5, 1], ["paving", SURF.PAVING, 0.5, 1], ["marble", MARBLE, 0.3, 1]];
  const baker = createBaker(film), sets = {};
  for (const [name, body, relief, rep] of order) { sets[name] = baker.bake(body, { size: 1024, relief, repeat: name === "shop" ? [0.5, 1] : [rep, rep] }); await pause(); }
  baker.dispose();
  const baked = performance.now();
  const rooms = roomsTexture();
  const facade = (set, room, panes = 1, boost = 0) => { const m = surfaceMaterial(set, { metalness: 1, air, hooks: { ...FACADE, uniforms: { tRooms: { value: rooms }, uRoom: { value: new THREE.Vector3(...room) }, uPanes: { value: new THREE.Vector2(panes, 1) }, uLit: lit, uBoost: { value: boost } } } });
    m.vertexColors = true; m.customProgramCacheKey = () => "city-facade"; return m; };
  const crown = { value: 0.3 };
  const plain = (set, env = 1) => { const m = surfaceMaterial(set, { metalness: 1, air, envMapIntensity: env, hooks: { final: CLAMP, uniforms: { uCrown: crown }, vertexPars: `attribute vec4 aPar; varying float vGlow;`, vertex: `vGlow = aPar.w;`,
      fragmentPars: `varying float vGlow; uniform float uCrown;`, emissive: `totalEmissiveRadiance += diffuseColor.rgb * vec3(1., .58, .2) * vGlow * uCrown * (.3 + .7 * texture2D(map, vMapUv).a);` } }); m.vertexColors = true; m.customProgramCacheKey = () => "city-plain"; return m; };
  const materials = [];
  materials[MAT.curtain] = facade(sets.curtain, [1.8, 3.9, 5], 3); materials[MAT.deco] = facade(sets.deco, [3.4, 3.9, 5]); materials[MAT.ribbon] = facade(sets.ribbon, [3.1, 3.9, 5]); materials[MAT.shop] = facade(sets.shop, [7.5, 15, 9], 1, 0.55);
  materials[MAT.gold] = plain(sets.plate); materials[MAT.ornament] = plain(sets.ornament); materials[MAT.roof] = plain(sets.roof); materials[MAT.road] = plain(sets.road); materials[MAT.paving] = plain(sets.paving); materials[MAT.marble] = plain(sets.marble);

  // ---- the city: every building stands, finished, before the camera ever sees it
  const city = buildCity({ path: flightSamples, yAtZ, hero: { z: HZ, depth: DEPTH * S, width: W, eye: [E.x, E.y, E.z] }, sun: SUN });
  let triangles = 0;
  for (const part of city.parts) { const mesh = new THREE.Mesh(part.geometry, materials[part.mat]); mesh.castShadow = part.mat !== MAT.road && part.mat !== MAT.paving; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; scene.add(mesh); triangles += part.triangles; }
  const built = performance.now();
  await pause();

  // ---- water: the canal down the avenue and the pool the amount comes up out of
  const ripples = bakeTexture(film, RIPPLES, { size: 512 });
  const water = createWater(film, { rects: [[-17.6, PLAZA.pool[3], 17.6, city.zB], [-17.6, city.zA, 17.6, PLAZA.pool[1]]], pool: PLAZA.pool, foot: [0, HZ - (DEPTH * S) / 2 - 0.5, W / 2, (DEPTH * S) / 2 + 1], level: WATER, ripples, air, mainCamera: camera });
  scene.add(water.mesh);

  // ---- light: the sun, and lamps low over the pool that come on with the amount and fill the faces the sun cannot reach
  const sun = createSun({ color: new THREE.Color().setRGB(1, 0.66, 0.36), intensity: 6, extent: 2000, mapSize: 2048, depth: 9000, bias: -0.00003, normalBias: 2.2, radius: 2.4 });
  scene.add(sun.rig);
  const setExtent = (e) => { const c = sun.light.shadow.camera; if (c.right !== e / 2) { c.left = c.bottom = -e / 2; c.right = c.top = e / 2; c.updateProjectionMatrix(); } };
  const floods = [[-0.45, 170], [0, 150], [0.45, 170]].map(([k, z]) => { const l = new THREE.PointLight(new THREE.Color().setRGB(1, 0.78, 0.5), 0, 330, 0); l.position.set(k * W, 3.5, HZ + z); scene.add(l); return l; });

  // ---- fireworks. On the bar itself a wall of them goes off at once, behind the amount and out to both sides of it
  // (nothing climbs beforehand: the sky gives no warning); after that, shells on every beat.
  const shells = [], fr = rng(31), COLORS = [[1, 0.78, 0.3], [1, 0.92, 0.7], [1, 0.56, 0.16], [1, 0.42, 0.34], [0.95, 0.82, 0.4], [1, 0.7, 0.85]];
  for (let i = 0; i < 28; i++) { const far = 170 + fr() * 470, side = i % 2 ? 1 : -1, wide = 0.06 + fr() * 0.94;
    shells.push({ t: reveal + (i < 12 ? 0 : fr() * 0.22), x: side * wide * (300 + far * 0.75), y: 60 + fr() * 70 + (1 - wide) * 130 + far * 0.1, z: HZ - far, color: COLORS[Math.floor(fr() * COLORS.length)], power: 85 + fr() * 75, sparks: 240, rise: 0 }); }
  for (let k = 1; reveal + k * BEAT < total - 2.2; k++) { const n = k % 4 === 0 ? 6 : 3;
    for (let i = 0; i < n; i++) { const far = 150 + fr() * 460; shells.push({ t: reveal + k * BEAT + (i ? fr() * 0.14 : 0), x: (fr() - 0.5) * (520 + far), y: 44 + (far + 262) * (0.1 + fr() * 0.15), z: HZ - far, color: COLORS[Math.floor(fr() * COLORS.length)], power: 80 + fr() * 60, sparks: 230, rise: 150 }); } }
  const fireworks = createFireworks(shells, { gravity: 24, size: 1.9, seed: 31 }); fireworks.userData.uniforms.uWhite.value = 0.12; scene.add(fireworks);

  // ---- the life of the streets and of the air
  const lights = createLights([...city.lamps.map(([x, z, h]) => [x, LEVEL + h, z, 5.5, 2.5, 1.6, 0.7, 0]), ...city.beacons.map(([x, z, y]) => [x, y + 1.5, z, 10, 3.2, 0.8, 0.3, 1])], air); scene.add(lights);
  const traffic = createTraffic(city.lanes, air, { y: LEVEL + 0.15 }); scene.add(traffic);
  // leaf gold thrown up with the water, and drifting down over the pool afterwards
  const leaf = createLeaf(2600, { cannons: [[-W * 0.56, 3, HZ - 8], [W * 0.56, 3, HZ - 8], [-W * 0.2, 3, HZ - 18], [W * 0.2, 3, HZ - 18]], box: [-240, 0, HZ - 30, 240, 150, HZ + 180], sunDir }, air); scene.add(leaf);
  const beamList = [];
  for (const s of [-1, 1]) { for (let k = 3; k < 5; k++) beamList.push([s * (PLAZA.pool[2] + 26), LEVEL + 90, PLAZA.pool[3] - 30 - k * 124, s * 1.2 + k * 0.2, 0.34 + k * 0.05, 0.9 + k * 0.13, k * 1.7 + s]);
    for (const x of [70, 190]) beamList.push([s * x, LEVEL + 1, PLAZA.pool[1] - 8, Math.PI + s * (0.25 + x * 0.003), 0.3 + x * 0.0015, 1.1, x * 0.1 + s]); }
  const beams = createBeams(beamList, air); scene.add(beams);
  const puffMap = bakeTexture(film, SURF.PUFF, { size: 512, repeat: false }), puffList = [], pr = rng(8);
  for (let d = -260; d < 330; d += 11) { track.at(Math.max(d, 0), tmp); const far = Math.max(0, d - 190) / 140; puffList.push([tmp.x + (pr() - 0.5) * 420 + (d < 0 ? -d : 0), tmp.y + (pr() - 0.35) * 190 + far * 120, tmp.z + (pr() - 0.5) * 420 + far * (pr() < 0.5 ? -260 : 260), 200 + pr() * 300]); }
  const puffs = createPuffs(puffList, puffMap, sunDir, air); scene.add(puffs);

  // ---- the water the amount throws up
  const splashMap = bakeTexture(film, SURF.PUFF, { size: 512, repeat: true });
  const splash = createSplash(coin, { S, z: HZ, depth: DEPTH * S, water: WATER, rest: REST, travel: TRAVEL, puff: splashMap, air, sunDir, seed: 61 }); scene.add(splash.group);
  await pause();

  // ---- what the city mirrors: itself. Once everything stands it is photographed from the middle of the avenue, and that
  // picture replaces the bare sky as the light and the reflections of every surface.
  const shadowFocus = new THREE.Vector3();
  await film.renderer.compileAsync(scene, camera);
  const extras = [block, fireworks, lights, traffic, leaf, beams, puffs, splash.group];
  { for (const o of extras) o.visible = false; dome.material.uniforms.uDisc.value = 4;
    shadowFocus.set(0, 110, 300); sun.aim(shadowFocus, sunDir);
    const skyEnv = scene.environment, cityEnv = film.environment(scene, { size: 256, position: new THREE.Vector3(0, 64, 300), near: 2, far: 16000 });
    scene.environment = cityEnv; skyEnv.dispose(); }
  // …and once more from the pool, for the amount alone: its faces mirror the plaza they look out on
  shadowFocus.set(0, 60, -330); setExtent(1000); sun.aim(shadowFocus, sunDir);
  const plazaEnv = film.environment(scene, { size: 256, position: new THREE.Vector3(0, 30, HZ + 46), near: 2, far: 16000 });
  for (const part of coin.parts) { part.material.envMap = plazaEnv; part.material.envMapIntensity = 0.95; }
  for (const o of extras) o.visible = true; dome.material.uniforms.uDisc.value = 30; water.hide.push(puffs);
  const probed = performance.now();

  // ---- where the camera is and what it looks at
  const place = (t) => {
    if (t < reveal) { aimAt(t, pos, tgt); }
    // the surface breaks and the air hits the camera: a jolt, gone in half a second
    else { heroPos(t, pos); tgt.set(0, aimY(t), HZ); const a = t - reveal, k = Math.exp(-a * 6); pos.x += Math.sin(a * 47) * 1.7 * k; pos.y += Math.cos(a * 59) * 1.3 * k; }
  };
  place(14.5);
  const birds = createBirds(150, { from: [pos.x - 150 + 0.34 * 26 * -14.5, pos.y - 34 - 0.04 * 26 * 14.5, pos.z - 250 + 0.94 * 26 * 14.5], dir: [0.34, 0.04, -0.94], spread: [110, 26, 150], speed: 26 }, air); scene.add(birds);
  // a check, only on request (?audit): how close the camera comes to anything solid along the whole move
  if (audit) {
    let worst = 1e9, when = 0; const low = [];
    for (let t = 11.5; t < total; t += 1 / 90) { place(t); let m = 1e9;
      for (const [x, z, w, d, y0, y1, yaw] of city.solids) { const c = Math.cos(yaw), s = Math.sin(yaw), ex = pos.x - x, ez = pos.z - z, lx = ex * c - ez * s, lz = ex * s + ez * c;
        m = Math.min(m, Math.hypot(Math.max(Math.abs(lx) - w / 2, 0), Math.max(Math.abs(lz) - d / 2, 0), Math.max(y0 - pos.y, pos.y - y1, 0))); }
      m = Math.min(m, pos.y - WATER);
      if (m < worst) { worst = m; when = t; } if (m < 9) low.push(t.toFixed(2) + ":" + m.toFixed(1)); }
    console.warn(`audit — nearest solid ${worst.toFixed(1)} m at t=${when.toFixed(2)}; below 9 m: ${low.slice(0, 40).join(" ") || "never"}`);
    console.warn(`audit — bake ${Math.round(baked - started)} ms · city ${Math.round(built - baked)} ms · compile+probe ${Math.round(probed - built)} ms · ${triangles} triangles in ${city.parts.length} meshes · ${city.solids.length} solids · total ${Math.round(performance.now() - started)} ms of which ${Math.round(idle)} ms waiting for the page`);
  }

  const beats = beatGrid(FIRST_BEAT, BEAT, 11, DROP + 0.01), after20 = beatGrid(reveal, BEAT, reveal, total);
  let ended = false;

  return {
    warm: [[scene, camera]],
    /** The timeline is about to start: take the page as it is at this moment, and put the sound of its glass on the music's clock. */
    begin(session) {
      if (!host || shatter) return;
      shatter = createShatter(host, { impacts, shatter: SHATTER, seed: 23 });
      if (!shatter.panels || !glass || !session?.cue) return;
      // one crack for each blow (panels struck on the same instant share it), placed where its panel is; then everything letting go
      const blows = new Map();
      for (const e of shatter.events) { const b = blows.get(e.impact) || { pan: 0, weight: 0, n: 0 }; b.pan += e.pan; b.weight = Math.max(b.weight, e.weight); b.n++; blows.set(e.impact, b); }
      [...blows.entries()].sort((a, b) => a[0] - b[0]).forEach(([at, b], i) => session.cue(at, { sampleRate: glass.sampleRate, channels: [glass.cracks[i % glass.cracks.length]] }, { gain: 0.95 + 0.45 * b.weight, pan: (b.pan / b.n) * 0.75 }));
      session.cue(SHATTER, { sampleRate: glass.sampleRate, channels: glass.fall }, { gain: 1 });
    },
    frame(t, film) {
      const after = t - reveal, shown = after >= 0;
      film.revealed = shown;
      // -- what happens to the page itself
      if (host && !ended) {
        shatter?.apply(t);
        host.globe?.look({ gold: t < FILM_FULL + 0.4 ? smooth(GOLD_FROM, GOLD_TO, t) : 0 });
        host.globe?.dolly(t < FILM_FULL + 0.4 ? 1 + easeIn(seg(t, DIVE_FROM, FILM_FULL), 2.6) * 8.5 : 1);
      }
      const filmOpacity = host ? smooth(FILM_FROM, FILM_FULL, t) : smooth(0.4, 1.6, t), leave = smooth(total - 1.3, total - 0.1, t);
      // nothing of the city yet: while the glass cracks and falls, the picture is the page and nothing else
      if (filmOpacity <= 0) return { scene: null, camera, look: { opacity: 0, overlay: 1 } };
      time.value = t;
      const held = smooth(DROP, DROP + 0.6, t);
      const pulse = t < DROP + 0.3 ? beatPulse(beats, t, 5) : shown ? beatPulse(after20, t, 4) : 0;
      // -- the camera
      place(t);
      const hh = handheld(t, 2), calm = shown ? 0.5 : 1;
      tgt.x += hh[0] * 1.2 * calm; tgt.y += hh[1] * 0.9 * calm;
      camera.position.copy(pos); camera.up.set(0, 1, 0); camera.lookAt(tgt);
      if (!shown) { const rate = (yawAt(t + 0.1) - yawAt(t - 0.1)) / 0.2; camera.rotateZ(clamp(rate * 0.42, -0.6, 0.6) * (1 - held) + hh[2] * 0.008); }
      camera.fov = fovAt(t); camera.updateProjectionMatrix();
      // -- the sun's shadow follows what the camera sees
      if (t < DROP) { camera.getWorldDirection(tmp); shadowFocus.set(pos.x + tmp.x * 520, 110, pos.z + tmp.z * 520); setExtent(2000); sun.light.shadow.normalBias = 2.2; }
      else { shadowFocus.set(0, 60, -330); setExtent(1000); sun.light.shadow.normalBias = 1.1; }
      sun.aim(shadowFocus, sunDir);
      // -- the amount: under the pool until the bar, then up through it — most of the way in a fifth of a second
      block.visible = shown; block.position.y = REST - TRAVEL * (1 - riseOf(after));
      coin.uniforms.uTime.value = t;
      const sweep = shown ? (after < 3 ? (after - 0.7) / 1.5 : ((after - 3) % (BEAT * 8)) / 1.6) : 2;
      coin.uniforms.uSweep.value = lerp(-coin.width * 0.5, coin.width * 0.5, sweep); coin.uniforms.uPower.value = sweep > 0 && sweep < 1 ? 0.9 * Math.sin(sweep * Math.PI) : 0;
      wet.uVeil.value = shown ? Math.exp(-after * 1.7) : 0; wet.uWet.value = shown ? Math.exp(-after * 0.14) : 0;
      for (const l of floods) l.intensity = shown ? 0.24 * smooth(0, 0.25, after) * (1 + pulse * 0.6) : 0;
      const wu = water.uniforms; wu.uTime.value = t; wu.uPlanar.value = smooth(15.1, 15.7, t); water.enabled = t > 15.1; wu.uBurst.value = after;
      splash.set(after, camera, film);
      const px = film.size[1] / (2 * Math.tan((camera.fov * Math.PI) / 360));
      lights.userData.uniforms.uTime.value = t; lights.userData.uniforms.uScale.value = px; traffic.userData.uniforms.uTime.value = t; puffs.userData.uniforms.uTime.value = t; birds.userData.uniforms.uTime.value = t;
      leaf.userData.uniforms.uTime.value = after; leaf.userData.uniforms.uAmount.value = smooth(0.4, 5, after);
      // (the searchlights come on with the amount, not before it)
      const bu = beams.userData.uniforms; bu.uTime.value = t; bu.uSpread.value = shown ? easeOut(seg(after, 0, 1.4), 3) : 0; bu.uPower.value = shown ? (0.5 + pulse * 0.35) * smooth(0, 0.45, after) * (1 - leave) : 0;
      aimFireworks(fireworks, camera, film, t); fireworks.userData.uniforms.uGain.value = 0.8 * (1 - leave);
      lit.value = 0.85 + 0.15 * smooth(13, 19, t) + pulse * 0.12; crown.value = 0.27 + pulse * 0.16;
      // -- the print
      tmp.copy(sunDir).multiplyScalar(5000).add(pos).project(camera);
      const sx = tmp.x * 0.5 + 0.5, sy = tmp.y * 0.5 + 0.5, inFrame = tmp.z < 1 ? smooth(1.45, 0.9, Math.max(Math.abs(tmp.x), Math.abs(tmp.y))) : 0;
      const flash = shown ? Math.exp(-after * 7) : 0, mist = host ? 1 - smooth(FILM_FULL - 0.5, FILM_FULL + 0.45, t) : 1 - smooth(1.2, 3, t);
      const push = t < reveal ? smooth(HIT, reveal - 0.05, t) : 0;
      return { scene, camera, look: {
        opacity: filmOpacity * (1 - leave), exposure: lerp(0.86, 0.8, held) + flash * 0.07 + pulse * 0.03, tint: [1, 0.985, 0.95], contrast: 1.13, saturation: 1.14, shadows: [-0.012, -0.006, 0.01], highlights: [0.02, 0.008, 0],
        bloom: 0.5 + flash * 0.12, threshold: 1.15, streak: lerp(0.3, 0.1, held) * inFrame + flash * 0.05, flare: 0.05 * inFrame, aberration: shown && after > 0.7 ? 0.0005 : 0, vignette: 0.66, grain: 0.018, sharpen: 0.3,
        ao: 0.85, aoRadius: lerp(6, 3.5, held), focus: pos.distanceTo(F), aperture: lerp(0, 0.0045, smooth(18.2, 19.4, t)), shutter: lerp(0.7, 0.35, held) + push * 0.4,
        radial: [0.5, 0.52, push * 0.3], rays: [sx, sy, inFrame * lerp(0.2, 0.12, held), 0.95],
        bars: smooth(FILM_FROM + 0.2, FILM_FULL + 0.6, t) * (1 - leave), fade: [1, 0.8, 0.46, Math.max(mist * 0.92, 0)], flash: [flash * 0.06, flash * 0.048, flash * 0.03] } };
    },
    /** Put the page back exactly as it was: panels, globe colours and framing. */
    end() { ended = true; shatter?.restore(); host?.globe?.look({}); host?.globe?.dolly(1); },
    dispose() {
      disposeTree(scene); for (const s of Object.values(sets)) s.dispose(); coin.dispose(); scene.environment?.dispose(); sun.light.dispose();
      for (const tx of [cloudMap, ripples, puffMap, splashMap]) tx.userData.dispose?.(); rooms.dispose(); water.dispose(); plazaEnv.dispose();
    },
  };
}
