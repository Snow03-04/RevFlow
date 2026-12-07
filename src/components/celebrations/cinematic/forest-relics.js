// 20 000 — what the flight runs past: the two great marks that came before this one, left where they stood.
//
//   5 000   its neon (the boat's), on a board between two poles a little way into the fire. One pole has snapped and
//           the board hangs askew; one figure is dead, one stutters, the currency sign is failing. Every clap of the
//           music strikes the whole of it alight for an instant — and whatever is running past it at that moment.
//   10 000  its gold (the city's), fallen and half sunk in a pool of itself. The far end still stands sharp; the near
//           end has softened and sags forward like wax, drops of it running down the faces into the pool.
//
// The sequence places both (it knows the lie of the land) and keeps its trees, rocks and fires off them (`cleared`).
// Nothing here is simulated: the flicker, the drops and the sparks are functions of the second of the music.
import * as THREE from "three";
import { smooth, rng, NOISE, canvasTexture, disposeTree } from "./base";
import { createAmount, formatAmount } from "./numerals";
import { createGlow, createFireworks, aimFireworks } from "./kit";
import { inject } from "./materials";
import { SNAPS } from "./forest-hits";

/**
 * What polished gold mirrors in a forest on fire: night and smoke above, scorched ground below, and all round at the
 * height of the eyes the fire itself — a band of it, with tongues of flame standing in it, each with a white heart.
 * (The sky of the sequence alone would turn gold red: it is the yellow of the flames that makes it gold.)
 */
function fireRoom(film) {
  const scene = new THREE.Scene(), dome = new THREE.Mesh(new THREE.SphereGeometry(50, 48, 24), new THREE.ShaderMaterial({ side: THREE.BackSide,
    vertexShader: `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: /* glsl */ `varying vec3 vDir; ${NOISE}
      void main() { vec3 d = normalize(vDir); float az = atan(d.x, d.z), h = d.y;
        vec3 col = mix(vec3(.07, .018, .005), vec3(.014, .007, .007), smoothstep(0., .7, h));
        col = mix(col, vec3(.035, .014, .006), smoothstep(0., -.5, h));
        col += vec3(2.4, .9, .16) * exp(-pow((h - .05) / .2, 2.)) * (.4 + .6 * fbm(vec2(cos(az), sin(az)) * 1.6 + 3.));
        for (int i = 0; i < 9; i++) { float k = float(i), a = k * .698 + hash11(k * 3.1) * .5, w = .07 + .08 * hash11(k * 7.7), tall = .22 + .5 * hash11(k * 5.3);
          float da = abs(atan(sin(az - a), cos(az - a))), foot = smoothstep(-.12, .02, h);
          col += vec3(8.5, 4.4, 1.1) * pow(smoothstep(w, 0., da) * smoothstep(tall, -.05, h) * foot, 2.) + vec3(13., 10., 5.5) * smoothstep(w * .35, 0., da) * smoothstep(tall * .5, -.02, h) * foot * .55; }
        gl_FragColor = vec4(col, 1.); }` }));
  scene.add(dome);
  const env = film.environment(scene, { size: 128 });
  dome.geometry.dispose(); dome.material.dispose();
  return env;
}
const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
// A lamp close to polished metal gives a highlight too bright for the picture to hold (it overflows, and turns black): cut it off.
const BOUND = /* glsl */ `outgoingLight = min(outgoingLight, vec3(16.));`;
/** The characters of a traced line, left to right, as [from, to] along x (a figure and the hole in it are one character). */
function glyphSpans(loops) {
  const spans = loops.map((loop) => loop.reduce((s, p) => [Math.min(s[0], p[0]), Math.max(s[1], p[0])], [Infinity, -Infinity])).sort((a, b) => a[0] - b[0]), out = [];
  for (const span of spans) { const last = out[out.length - 1]; if (last && span[0] <= last[1]) last[1] = Math.max(last[1], span[1]); else out.push([...span]); }
  return out;
}
/** A box that has been turned: is (x, z) inside it, or within `pad` of it? */
const within = (zone, x, z, pad) => { const dx = x - zone.x, dz = z - zone.z, c = Math.cos(zone.turn), s = Math.sin(zone.turn); return Math.abs(dx * c - dz * s) < zone.w + pad && Math.abs(dx * s + dz * c + zone.forward) < zone.d + pad; };

/**
 * `sites`: `{ neon: { x, z, turn }, gold: { x, z, turn } }` — where the middle of each stands and which way it faces
 * (turned about the vertical from facing +z, the way the run comes from), and for the gold `way(z)`: the middle of the
 * way at a depth. `light` is the sequence's own `{ uniforms, pars }` for the light of its fires, `ground(x, z)` its terrain.
 * Returns `{ group, zones, cleared(x, z, pad), pool, fires, update(state), dispose() }`:
 *   pool    pieces of shader for the sequence's ground material: the gold that has run out over it
 *   fires   emitters `[x, y, z, size, group]` to add to the sequence's own fires
 *   update  `{ now, camera, film, strike, level, beat, lamps, gain }` — `strike` 0–1 is the clap that has just fallen,
 *           `lamps` two point lights the sequence can spare while the camera is near (or null), `gain` how far they are up
 */
export function createRelics({ family, symbol, symbolFirst, air, light, film, ground, sites }) {
  const group = new THREE.Group(), r = rng(4409), zones = [], fires = [], disposables = [];
  const plain = (color, roughness, metalness, more = "") => inject(new THREE.MeshStandardMaterial({ color, roughness, metalness, envMapIntensity: 0.5 }), { air, uniforms: light.uniforms, fragmentPars: NOISE + light.pars,
    color: more, emissive: /* glsl */ `totalEmissiveRadiance += diffuseColor.rgb * firelight(vWorld);` });

  // ================================================================================================ 5 000: the neon
  const NEON_H = 2.12, lamps5 = new Float32Array(5), cuts = new Float32Array(4).fill(1e3);
  const neon = createAmount(formatAmount(5000), symbol, symbolFirst, family, { finish: "neon", depth: 0.2, air, extra: (which, traced) => {
    if (which === 0) { const spans = glyphSpans(traced.loops); for (let i = 0; i + 1 < spans.length && i < 4; i++) cuts[i] = (spans[i][1] + spans[i + 1][0]) / 2; }
    return { uniforms: { uLamps: { value: lamps5 }, uCuts: { value: cuts }, uGlyph: { value: which ? 4 : 0 } }, fragmentPars: /* glsl */ `uniform float uLamps[5], uCuts[4], uGlyph;`,
      // each character is a lamp of its own; one that is failing does not dim evenly — the light in its tubes writhes
      emissive: /* glsl */ `{ float g = uGlyph; if (uGlyph < .5) for (int i = 0; i < 4; i++) g += step(uCuts[i], vObject.x);
        float on = uLamps[int(min(g, 4.) + .5)], failing = smoothstep(.95, .3, on) * step(.03, on);
        float writhe = .5 + .5 * sin(vObject.y * 31. - uTime * 53. + g * 2.1) * sin(vObject.x * 17. + uTime * 29.);
        totalEmissiveRadiance *= on * mix(1., .3 + .7 * writhe, failing) + .003; }`, final: BOUND }; } });
  const NW = neon.width * NEON_H, BW = NW + 0.95, BH = NEON_H + 0.9, DEEP = 0.2 * NEON_H;
  const sign = new THREE.Group(), stand = new THREE.Group();
  { const site = sites.neon, y0 = ground(site.x, site.z);
    stand.position.set(site.x, y0, site.z); stand.rotation.y = site.turn; group.add(stand);
    const steel = plain(0x1b171d, 0.5, 0.75), board = plain(0x16131a, 0.66, 0.4, /* glsl */ `{ // soot has run down it, and it has rusted along its seams
      float run = vnoise(vec2(vObject.x * 2.3, vObject.y * .32)), speck = vnoise(vObject.xy * 9.);
      diffuseColor.rgb *= mix(.3, 1.3, run) * (.78 + .44 * speck);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.2, .075, .03), smoothstep(.6, .82, vnoise(vObject.xy * vec2(1.3, 5.2) + 7.)) * .65);
      // it is made of sheets: a dark line where they meet
      diffuseColor.rgb *= 1. - .55 * smoothstep(.012, .0, abs(fract(vObject.x / 1.22 + .5) - .5) * 1.22); }`);
    disposables.push(steel, board);
    // the board hangs by the corner that still holds: turned about the top of the standing pole, tipped forward
    const HOLD = 4.55, half = BW / 2;
    sign.position.set(-half, HOLD, 0); sign.rotation.set(0.1, 0, -0.2, "YXZ"); stand.add(sign);
    const face = new THREE.Group(); face.position.set(half, -BH / 2 + 0.02, 0); sign.add(face);
    neon.block.scale.setScalar(NEON_H); neon.block.position.set(0, 0, DEEP + 0.2); face.add(neon.block);      // (clear of the board: its bevels make it deeper than its depth)
    const sheet = new THREE.Mesh(new THREE.BoxGeometry(BW, BH, 0.07), board); sheet.castShadow = sheet.receiveShadow = true; face.add(sheet);
    for (const [x, y, w, h] of [[0, BH / 2, BW + 0.1, 0.1], [0, -BH / 2, BW + 0.1, 0.1], [-half, 0, 0.1, BH], [half, 0, 0.1, BH]]) { const bar = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.13), steel); bar.position.set(x, y, 0.02); bar.castShadow = true; face.add(bar); }
    // braces behind it, and the length of pole that went with it when the other one snapped
    for (const x of [-half * 0.5, half * 0.5]) { const brace = new THREE.Mesh(new THREE.BoxGeometry(0.07, BH * 0.92, 0.07), steel); brace.position.set(x, 0, -0.08); face.add(brace); }
    const pole = new THREE.CylinderGeometry(0.06, 0.07, 1, 10); pole.translate(0, 0.5, 0);
    const torn = new THREE.Mesh(pole, steel); torn.scale.set(1, 2.5, 1); torn.position.set(half - 0.05, -BH / 2 - 2.25, -0.14); torn.rotation.z = 0.06; torn.castShadow = true; face.add(torn);
    // the pole that stands, and the stump of the one that did not
    const standing = new THREE.Mesh(pole, steel); standing.scale.set(1, HOLD + 0.45, 1); standing.position.set(-half - 0.02, -0.3, -0.14); standing.rotation.z = 0.035; standing.castShadow = true; stand.add(standing);
    const stump = new THREE.Mesh(pole, steel); stump.scale.set(1, 1.3, 1); stump.position.set(half + 0.5, -0.25, -0.2); stump.rotation.set(0.1, 0, -0.33); stump.castShadow = true; stand.add(stump);
    // its cables: one still runs to the pole, one hangs loose from behind the dead figure, live at the end
    const cable = (points, radius = 0.017) => { const mesh = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), 28, radius, 6), steel); mesh.castShadow = true; return mesh; };
    face.add(cable([[-half + 0.2, BH / 2 + 0.04, -0.05], [-half * 0.55, BH / 2 - 0.28, -0.12], [-half * 0.1, BH / 2 - 0.05, -0.1], [half * 0.45, BH / 2 - 0.36, -0.12], [half - 0.15, BH / 2 + 0.02, -0.06]]));
    const loose = [[-NW * 0.19, -BH / 2 + 0.05, -0.06], [-NW * 0.2, -BH / 2 - 0.35, 0.02], [-NW * 0.16, -BH / 2 - 0.8, 0.1], [-NW * 0.21, -BH / 2 - 1.16, 0.14]];
    face.add(cable(loose, 0.014));
    stand.updateMatrixWorld(true);
    neon.live = face.localToWorld(new THREE.Vector3(...loose[3]));                       // where the loose cable ends: sparks
    neon.dead = face.localToWorld(new THREE.Vector3(-NW * 0.19, -NEON_H * 0.3, DEEP + 0.25));  // …and the foot of the dead figure
    neon.heart = face.localToWorld(new THREE.Vector3(0, 0, DEEP + 0.25)); neon.out = new THREE.Vector3(0, 0, 1).transformDirection(face.matrixWorld);
    zones.push({ x: site.x, z: site.z, turn: site.turn, w: BW / 2 + 2.4, d: 6.6, forward: -4.2 });
  }
  const neonGlow = createGlow([1.3, 0.3, 1.8], 15); neonGlow.position.copy(neon.heart).addScaledVector(neon.out, 0.5); group.add(neonGlow);
  // sparks off the live end and the dead figure, on the claps that fall while it is in sight (and a few between them)
  const NEON_FROM = 12.5, NEON_TO = 20.5;
  const neonSparks = (() => { const shells = [];
    for (const [t, s] of SNAPS) { if (t < NEON_FROM || t > NEON_TO) continue;
      shells.push({ t, x: neon.live.x, y: neon.live.y, z: neon.live.z, color: [1.5, 0.8, 1.9], power: 2.6 + s * 2.2, sparks: 34 + Math.round(s * 30), rise: 0 });
      if (s > 0.75) shells.push({ t: t + 0.03, x: neon.dead.x, y: neon.dead.y, z: neon.dead.z, color: [1.9, 1.0, 1.6], power: 3.4, sparks: 40, rise: 0 }); }
    for (let t = NEON_FROM + 0.4; t < NEON_TO; t += 0.55 + r() * 0.5) shells.push({ t, x: neon.live.x, y: neon.live.y, z: neon.live.z, color: [1.3, 0.6, 1.8], power: 1.4 + r() * 1.2, sparks: 12, rise: 0 });
    return createFireworks(shells, { gravity: 9.8, size: 0.02, seed: 97, embers: true }); })();
  group.add(neonSparks);
  /** How brightly each of its five lamps burns at second `t`; `strike` (0–1) is a clap that has just fallen. */
  function lampsAt(t, strike) {
    const buzz = 0.93 + 0.07 * Math.sin(t * 113) * Math.sin(t * 71);
    lamps5[0] = buzz;                                                                    // 5: burns
    // 0: dead. Now and then it tries — two or three weak flashes — and gives up
    { const k = Math.floor(t / 1.7), f = t - k * 1.7, blink = Math.floor(f / 0.045); lamps5[1] = hash(k + 5) > 0.4 && f < 0.27 && blink % 2 === 0 ? 0.25 + 0.4 * hash(k * 7 + blink) : 0; }
    // 0: unsteady: alight, but dropping out; now and then for a long moment
    { const deep = hash(Math.floor(t * 2.3) + 11) > 0.7; lamps5[2] = (hash(Math.floor(t * 19) + 3) > (deep ? 0.72 : 0.2) ? 1 : 0.05) * buzz; }
    lamps5[3] = 0.96 * buzz;                                                             // 0: burns
    // the sign of the currency is going: it swells and sinks, and cuts out
    lamps5[4] = hash(Math.floor(t * 13) + 31) > 0.3 ? 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(t * 2.9 + 1)) : 0.03;
    let sum = 0; for (let i = 0; i < 5; i++) { lamps5[i] = Math.max(lamps5[i], strike * 1.55); sum += lamps5[i]; }
    return sum / 5;
  }

  // ================================================================================================ 10 000: the gold
  const GOLD_H = 3.25, GOLD_DEPTH = 0.44, parts = [{ value: new THREE.Vector3(1, 0, 0) }, { value: new THREE.Vector3(1, 0, 0) }];
  const melt = { value: 1 }, poolY = { value: 0 }, heat = { value: 1 };
  // how soft the gold is across the amount (block space: capital height 1): hardly at the far end, most at the near one, in waves
  const SOFT = /* glsl */ `uniform float uMelt, uHalf; uniform vec3 uPart;
    float softAt(float x) { float u = x / uHalf; return uMelt * clamp(.05 + 1.02 * smoothstep(-.3, .95, u) + .09 * sin(x * 3.3 + 1.1) * smoothstep(-.6, .2, u), 0., 1.12); }`;
  const gold = createAmount(formatAmount(10000), symbol, symbolFirst, family, { finish: "metal", tone: 1, depth: GOLD_DEPTH, air, dense: 0.05, extra: (which) => ({
    uniforms: { ...light.uniforms, uMelt: melt, uHalf: { value: 2.2 }, uPart: parts[which], uPoolY: poolY, uHeatGain: heat },
    vertexPars: SOFT + /* glsl */ `
      vec3 melted(vec3 p) {
        vec3 b = p * uPart.x + vec3(uPart.yz, 0.); float h = clamp(b.y + .5, 0., 1.3), m = softAt(b.x), sag = m * h * h;
        // what has softened sags forward and down, as wax does, and leans to one side as it goes…
        b.z += sag * .5 + m * .045 * sin(b.x * 6.1 + h * 4.);
        b.y -= sag * .36;
        b.x += sag * .17 * sin(b.x * 1.9 + 2.3);
        // …and gathers at the foot, where it stands thicker
        b.z = -${(GOLD_DEPTH / 2).toFixed(3)} + (b.z + ${(GOLD_DEPTH / 2).toFixed(3)}) * (1. + m * exp(-h * 5.) * .95);
        return (b - vec3(uPart.yz, 0.)) / uPart.x; }
      // the normal turns as the surface was bent
      vec3 meltedNormal(vec3 p, vec3 n) { float e = .012; vec3 o = melted(p);
        vec3 dx = melted(p + vec3(e, 0., 0.)) - o, dy = melted(p + vec3(0., e, 0.)) - o, dz = melted(p + vec3(0., 0., e)) - o;
        vec3 turned = cross(dy, dz) * n.x + cross(dz, dx) * n.y + cross(dx, dy) * n.z; float l = length(turned); return l > 1e-9 ? turned / l : n; }`,
    vertex: /* glsl */ `transformed = melted(transformed);`,
    normalVertex: /* glsl */ `objectNormal = meltedNormal(position, objectNormal);`,
    fragmentPars: SOFT + light.pars + /* glsl */ `uniform float uPoolY, uHeatGain;
      // drops of it run down the faces, each in its own lane: returns how much of a drop is here
      float dropAt(vec2 b, float m) { float lanes = b.x * 15., lane = floor(lanes), jit = hash11(lane * 1.7 + 3.), across = fract(lanes) - .5 + (jit - .5) * .4, h = b.y + .5;
        float run = fract(h * (.55 + .5 * jit) + uTime * (.1 + .16 * jit) + jit * 7.);
        return smoothstep(.2, .02, abs(across)) * smoothstep(0., .1, run) * smoothstep(.62, .12, run) * step(.42, jit) * smoothstep(.15, .6, m); }`,
    surface: /* glsl */ `{ vec2 b = vObject.xy * uPart.x + uPart.yz; float m = softAt(b.x); roughnessFactor = mix(roughnessFactor, .06, clamp(m * 1.1 + dropAt(b, m) * vFace, 0., 1.) * .85); }`,
    emissive: /* glsl */ `{ vec2 b = vObject.xy * uPart.x + uPart.yz; float h = b.y + .5, m = softAt(b.x), drop = dropAt(b, m) * vFace;
      // it glows where it is going: at its foot, in its drops, and all of it where it stands in the pool
      float warm = m * (.06 + .3 * exp(-h * 3.4)) + drop * .42 + smoothstep(uPoolY + .75, uPoolY - .05, vWorld.y) * .4;
      totalEmissiveRadiance += incandescent(warm * uHeatGain) * vec3(1., .5, .2) * .7 + vec3(1., .62, .2) * firelight(vWorld) * .22; }`,
    final: BOUND,
  }) });
  const GW = gold.width * GOLD_H, lean = new THREE.Group(), room = fireRoom(film); disposables.push(room);
  { const site = sites.gold, y0 = ground(site.x, site.z);
    parts[0].value.set(1, gold.numeral.position.x, gold.numeral.position.y); parts[1].value.set(gold.sign.scale.x, gold.sign.position.x, gold.sign.position.y);
    for (const part of gold.parts) { part.material.userData.uniforms.uHalf.value = gold.width / 2; part.material.envMap = room; part.material.envMapIntensity = 0.9; }
    // fallen back and over to one side: its near end has gone further into the ground than its far one
    lean.position.set(site.x, y0 + GOLD_H * 0.5 - 0.78, site.z); lean.rotation.set(-0.17, site.turn, -0.085, "YXZ"); group.add(lean);
    gold.block.scale.setScalar(GOLD_H); lean.add(gold.block);
    poolY.value = y0 + 0.06;
    zones.push({ x: site.x, z: site.z, turn: site.turn, w: GW / 2 + 3.4, d: 7.2, forward: -3.2 });
  }
  const goldAxis = new THREE.Vector3(Math.cos(sites.gold.turn), 0, -Math.sin(sites.gold.turn)), goldOut = new THREE.Vector3(Math.sin(sites.gold.turn), 0, Math.cos(sites.gold.turn));
  const goldAt = (along, out) => [sites.gold.x + goldAxis.x * along + goldOut.x * out, sites.gold.z + goldAxis.z * along + goldOut.z * out];
  // ---- the pool: where it has run to. A map of the ground round it (white = gold), drawn from the lie of the land:
  // it lies under the amount and in front of it, and runs off downhill in a few streams that die out.
  const POOL = 46, poolMap = canvasTexture(512, 512, (ctx, w) => {
    const k = w / POOL, px = (x) => (x - sites.gold.x + POOL / 2) * k, pz = (z) => (z - sites.gold.z + POOL / 2) * k, rr = rng(733);
    ctx.fillStyle = "#000"; ctx.fillRect(0, 0, w, w); ctx.globalCompositeOperation = "lighter";
    const blob = (x, z, radius, strength) => { radius = Math.min(radius, Math.abs(x - sites.gold.way(z)) - 2.1); if (radius < 0.35) return;      // (never onto the way itself)
      const g = ctx.createRadialGradient(px(x), pz(z), 0, px(x), pz(z), radius * k); g.addColorStop(0, `rgba(255,255,255,${strength})`); g.addColorStop(0.55, `rgba(255,255,255,${strength * 0.45})`); g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g; ctx.fillRect(px(x) - radius * k, pz(z) - radius * k, radius * 2 * k, radius * 2 * k); };
    // under the amount, deepest at its near end; a wide apron in front of what has softened
    for (let a = -GW / 2 - 0.6; a <= GW / 2 + 1.2; a += 0.55) { const u = (a + GW / 2) / GW, near = smooth(0.15, 0.95, u);
      const [x, z] = goldAt(a, 0.3 + near * 1.3 + (rr() - 0.5) * 0.7); blob(x, z, 1.5 + near * 2.4 + rr() * 0.8, 0.5 + 0.2 * near);
      if (near > 0.3 && rr() < 0.7) { const [x2, z2] = goldAt(a + (rr() - 0.5), 2.2 + near * 2.6 + rr() * 1.4); blob(x2, z2, 1.1 + rr() * 1.3, 0.42); } }
    // streams: each follows the fall of the ground from the edge of the pool until it has thinned to nothing
    for (const [a, o] of [[GW * 0.42, 4.4], [GW * 0.12, 4.6], [-GW * 0.2, 3.2], [GW * 0.55, 1.4], [GW * 0.3, -1.6]]) { let [x, z] = goldAt(a, o), wide = 0.8 + rr() * 0.35;
      for (let i = 0; i < 46 && wide > 0.16; i++) { const e = 0.35, gx = ground(x + e, z) - ground(x - e, z), gz = ground(x, z + e) - ground(x, z - e), len = Math.hypot(gx, gz) || 1;
        x -= (gx / len) * 0.45 + (rr() - 0.5) * 0.18; z -= (gz / len) * 0.45 + (rr() - 0.5) * 0.18; wide *= 0.955;
        if (Math.abs(x - sites.gold.way(z)) < 2.6) break;
        blob(x, z, wide, 0.6); } } });
  poolMap.flipY = false; poolMap.wrapS = poolMap.wrapT = THREE.ClampToEdgeWrapping; disposables.push(poolMap);
  const poolHeat = { value: 1 };
  const pool = {
    uniforms: { tPool: { value: poolMap }, uPool: { value: new THREE.Vector4(sites.gold.x, sites.gold.z, 1 / POOL, 0) }, uPoolHeat: poolHeat },
    pars: /* glsl */ `uniform sampler2D tPool; uniform vec4 uPool; uniform float uPoolHeat;
      // how much gold lies on the ground here: 0 off it, rising towards the middle of the pool
      float poolAt(vec2 xz) { vec2 uv = (xz - uPool.xy) * uPool.z + .5; return uv.x < 0. || uv.x > 1. || uv.y < 0. || uv.y > 1. ? 0. : texture2D(tPool, uv).r; }
      // it is skinning over: plates of gold that have set drift on it (x: how set), and in the seams between them it still runs white (y)
      vec2 poolPlates(vec2 xz) { vec2 q = xz * .75 + vec2(uTau * .012, uTau * .007); float a = vnoise(q), b = vnoise(q * 2.3 + 4.7 - a * .6);
        return vec2(smoothstep(.36, .6, a * .65 + b * .35), smoothstep(.075, .0, abs(a * .6 + b * .4 - .5))); }`,
    color: /* glsl */ `{ float much = poolAt(vWorld.xz); if (much > .2) { vec2 plates = poolPlates(vWorld.xz);
      // (at its edge it has gone cold: darker, duller)
      diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(1., .66, .2), vec3(.6, .35, .1), plates.x * .75) * mix(.45, 1., smoothstep(.4, .56, much)), smoothstep(.36, .44, much)); } }`,
    surface: /* glsl */ `{ float much = poolAt(vWorld.xz); if (much > .2) { float lies = smoothstep(.36, .44, much); metalnessFactor = mix(metalnessFactor, 1., lies);
      roughnessFactor = mix(roughnessFactor, mix(.2, .5, poolPlates(vWorld.xz).x) + .25 * smoothstep(.56, .4, much), lies); } }`,
    // (liquid lies level whatever the ground under it does, and its surface is never quite still)
    normal: /* glsl */ `{ float much = poolAt(vWorld.xz); if (much > .2) { vec2 ripple = vec2(vnoise(vWorld.xz * 1.7 + uTau * .15), vnoise(vWorld.xz * 1.7 + 9. - uTau * .12)) - .5;
      normal = normalize(mix(normal, normalize((viewMatrix * vec4(0., 1., 0., 0.)).xyz + vec3(ripple.x, 0., ripple.y) * .16), smoothstep(.36, .44, much))); } }`,
    emissive: /* glsl */ `{ float much = poolAt(vWorld.xz); if (much > .2) { float lies = smoothstep(.36, .44, much), core = smoothstep(.45, 1., much), cold = smoothstep(.56, .4, much); vec2 plates = poolPlates(vWorld.xz);
      totalEmissiveRadiance += (vec3(1.5, .46, .04) * (.05 + .24 * (1. - plates.x)) * (.4 + .6 * core) + vec3(2.5, 1.35, .36) * plates.y * (.3 + .7 * core))
        * lies * (1. - cold * .85) * uPoolHeat * (.8 + .2 * sin(uTau * 3.3 + vnoise(vWorld.xz * .6) * 12.)); } }`,
    final: BOUND,
  };
  // small fires where the pool meets the ground, behind the amount and at its ends (never across its face)
  for (const [a, o, size] of [[-GW * 0.56, -0.4, 0.9], [-GW * 0.3, -2.4, 0.7], [GW * 0.1, -2.7, 0.8], [GW * 0.45, -2.2, 0.75], [GW * 0.63, 0.6, 0.6], [GW * 0.5, 6.2, 0.5], [-GW * 0.1, 6.0, 0.45], [-GW * 0.62, 2.6, 0.5]]) { const [x, z] = goldAt(a, o); fires.push([x, ground(x, z), z, size, 0]); }
  const goldGlow = createGlow([1.7, 0.72, 0.13], 17); { const [x, z] = goldAt(GW * 0.2, 2.4); goldGlow.position.set(x, poolY.value + 0.9, z); } group.add(goldGlow);
  const GOLD_FROM = 38, GOLD_TO = 49;
  // the light that crosses its faces on the claps that fall while it is in sight
  const glints = SNAPS.filter(([t]) => t > GOLD_FROM && t < GOLD_TO).map(([t]) => t);

  const lampA = new THREE.Vector3(), lampB = new THREE.Vector3(), reach = 95;
  return { group, zones, pool, fires,
    /** Is (x, z) where one of them stands (or within `pad` of it)? The sequence keeps its own things off them. */
    cleared(x, z, pad = 0) { for (const zone of zones) if (within(zone, x, z, pad)) return true; return false; },
    /** Which of them the camera is near enough to at `z` to need lamps for: "neon", "gold" or null. */
    near(z) { return Math.abs(z - sites.neon.z) < 44 ? "neon" : Math.abs(z - sites.gold.z) < 46 ? "gold" : null; },
    update({ now, camera, film, strike = 0, level = 1, beat = 0, lamps = null, gain = 1 }) {
      const byNeon = Math.abs(camera.position.z - sites.neon.z) < reach, byGold = Math.abs(camera.position.z - sites.gold.z) < reach;
      stand.visible = neonGlow.visible = neonSparks.visible = byNeon; lean.visible = goldGlow.visible = byGold;
      if (byNeon) {
        const burning = lampsAt(now, strike), nu = neon.uniforms; nu.uTime.value = now; nu.uPower.value = 1.25;
        // (from behind, only what spills round the board)
        const faced = smooth(-0.25, 0.35, lampA.copy(camera.position).sub(neon.heart).normalize().dot(neon.out));
        neonGlow.quaternion.copy(camera.quaternion); neonGlow.userData.uniforms.uPower.value = (0.05 + 0.22 * burning) * (0.3 + 0.7 * faced); neonGlow.userData.uniforms.uTime.value = now;
        aimFireworks(neonSparks, camera, film, now);
        if (lamps) {
          // its own light on the ground, the trunks and whoever goes by: pink from its head, violet from its foot
          lamps[0].color.setRGB(1, 0.16, 0.7); lamps[0].distance = 23; lamps[0].decay = 1.6; lamps[0].intensity = 17 * burning * gain; lamps[0].position.copy(lampA.copy(neon.heart).addScaledVector(neon.out, 1.9).setY(neon.heart.y + 0.5));
          lamps[1].color.setRGB(0.5, 0.16, 1); lamps[1].distance = 19; lamps[1].decay = 1.6; lamps[1].intensity = 13 * burning * gain; lamps[1].position.copy(lampB.copy(neon.heart).addScaledVector(neon.out, 3.4).setY(neon.heart.y - 1.5));
        }
      }
      if (byGold) {
        const gu = gold.uniforms, hot = 0.85 + 0.25 * beat; gu.uTime.value = now; heat.value = hot; poolHeat.value = Math.max(0.35, level) * hot;
        // a clap sends a band of light across its faces, from the far end to the near one
        let sweep = -9, power = 0; for (const at of glints) { const u = (now - at) / 0.42; if (u > 0 && u < 1) { sweep = (u - 0.5) * gold.width * 1.15; power = Math.sin(u * Math.PI) * 0.95; } }
        gu.uSweep.value = sweep; gu.uPower.value = power;
        for (const part of gold.parts) part.material.envMapIntensity = 0.8 * Math.max(0.5, level);
        goldGlow.quaternion.copy(camera.quaternion); goldGlow.userData.uniforms.uPower.value = 0.04 * Math.max(0.35, level) * hot; goldGlow.userData.uniforms.uTime.value = now;
        if (lamps) {
          const [ax, az] = goldAt(GW * 0.3, 3.2), [bx, bz] = goldAt(-GW * 0.18, 3.6);
          lamps[0].color.setRGB(1, 0.62, 0.2); lamps[0].distance = 24; lamps[0].decay = 1.6; lamps[0].intensity = 9 * Math.max(0.35, level) * hot * gain; lamps[0].position.set(ax, poolY.value + 2.3, az);
          lamps[1].color.setRGB(1, 0.48, 0.12); lamps[1].distance = 22; lamps[1].decay = 1.6; lamps[1].intensity = 6.5 * Math.max(0.35, level) * hot * gain; lamps[1].position.set(bx, poolY.value + 2.1, bz);
        }
      }
    },
    dispose() { neon.dispose(); gold.dispose(); disposeTree(group); for (const item of disposables) item.dispose(); },
  };
}
