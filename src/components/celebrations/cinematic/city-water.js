// 10 000 — the amount comes up out of the pool. Everything the water does when forty metres of
// gold break its surface: the swell that lifts just before, the wall thrown up against the faces,
// columns that climb far above the amount and fall back as rain, the sheets that pour off its
// tops and out of the hollows of its zeros, the mist left hanging in the low sun, the foam, and
// the train of swells that runs out across the pool.
//
// Nothing is simulated: every drop is placed by its shader from the seconds since the surface
// broke, so the eruption can be drawn for any instant of the music, in any order.
import * as THREE from "three";
import { ADD, rng } from "./base";
import { AIR } from "./materials";

/** How much of the amount is out of the water `a` seconds after it broke the surface: fast at once, a little too far, then settled. */
export const riseOf = (a) => (a <= 0 ? 0 : 1 - Math.exp(-5 * a) * Math.cos(3.6 * a));
const RISE = /* glsl */ `
float riseOf(float a) { return a <= 0. ? 0. : 1. - exp(-5. * a) * cos(3.6 * a); }
float riseSpeed(float a) { return a <= 0. ? 0. : exp(-5. * a) * (5. * cos(3.6 * a) + 3.6 * sin(3.6 * a)); }`;

// What the surface of the pool does. `uFoot` is the footprint of the amount (centre x, z and half
// extents), `uBurst` the seconds since it broke the surface (negative before), `uPool` the pool.
export const BURST = /* glsl */ `
uniform vec4 uFoot, uPool; uniform float uBurst;
float footDist(vec2 p) { vec2 q = abs(p - uFoot.xy) - uFoot.zw; return length(max(q, 0.)) + min(max(q.x, q.y), 0.); }
float burstHeight(vec2 p) {
  float a = uBurst; if (a < -.2) return 0.;
  float d = max(footDist(p), 0.), h = 0.;
  // the swell that lifts over the amount in the instant before the surface tears
  h += 1.5 * exp(-d * d / 380.) * smoothstep(-.14, 0., a) * (1. - smoothstep(0., .22, a));
  if (a > 0.) {
    // the water driven up against the faces: a wall that stands for a moment and collapses
    h += 8.5 * exp(-d / 5.) * smoothstep(0., .09, a) * exp(-a * 2.4);
    // what that collapse sends out: a train of swells, the first the highest, spreading and flattening
    float front = 46. * a, x = d - front;
    h += 3.2 * exp(-a * .2) / (1. + d * .014) * sin(x * .16) * exp(-x * x / 3600.) * smoothstep(0., .5, a);
    // and the pool left rocking behind it
    h += .65 * sin(d * .31 - a * 5.2) * exp(-d * .009) * smoothstep(front + 20., front - 60., d) * exp(-a * .26) * smoothstep(.3, 1.6, a);
  }
  // (nothing climbs the walls of the pool)
  float edge = min(min(p.x - uPool.x, uPool.z - p.x), min(p.y - uPool.y, uPool.w - p.y));
  return h * smoothstep(0., 26., edge);
}`;
/** White water on the pool: round the amount, on the crests of the swells, and where the thrown water comes down. `churn`, `fine` are noise in 0–1. */
export const FOAM = /* glsl */ `
float burstFoam(vec2 p, float churn, float fine) {
  float a = uBurst; if (a <= 0.) return 0.;
  float d = max(footDist(p), 0.);
  float ring = smoothstep(16. + a * 15., 0., d) * exp(-a * .15) * smoothstep(0., .12, a);
  float x = d - 46. * a, crest = exp(-x * x / 420.) * exp(-a * .45) * smoothstep(.1, .5, a);
  float rain = smoothstep(170., 12., d) * smoothstep(1.3, 2.7, a) * exp(-max(a - 2.7, 0.) * .4);
  return clamp(smoothstep(.6 - ring * .5, .76 - ring * .46, churn) * ring * 1.25 + smoothstep(.5, .72, churn) * crest + smoothstep(.6, .78, fine) * rain * .75, 0., 1.);
}`;

const quad = (centred) => new THREE.Float32BufferAttribute(centred ? [-0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0] : [0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0], 3);
const OVER = { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };
// a drop on its way: thrown, slowed a little by the air, pulled down
const FLIGHT = /* glsl */ `
uniform float uAfter, uWater, uGravity;
const float DRAG = .2;
vec3 flight(vec3 from, vec3 v, float age) { float e = (1. - exp(-DRAG * age)) / DRAG;
  return vec3(from.x + v.x * e, from.y + (v.y + uGravity / DRAG) * e - uGravity * age / DRAG, from.z + v.z * e); }
vec3 flightSpeed(vec3 v, float age) { float k = exp(-DRAG * age); return vec3(v.x * k, (v.y + uGravity / DRAG) * k - uGravity / DRAG, v.z * k); }`;
// a streak between where a drop is and where it was a moment ago, as a ribbon in screen space
const RIBBON = /* glsl */ `
uniform float uFocal, uAspect;
vec4 ribbon(vec3 head, vec3 tail, float girth) {
  vec4 ch = projectionMatrix * viewMatrix * vec4(head, 1.), ct = projectionMatrix * viewMatrix * vec4(tail, 1.);
  if (ch.w < .2 || ct.w < .2) return vec4(2., 2., 2., 1.);
  vec2 along = ch.xy / ch.w - ct.xy / ct.w; along.x *= uAspect; float len = length(along); along = len > 1e-5 ? along / len : vec2(0., 1.);
  vec2 across = vec2(-along.y, along.x);
  float g = girth * uFocal / ch.w;
  vec4 c = mix(ct, ch, position.x);
  vec2 offset = across * position.y * g + along * (position.x * 2. - 1.) * g; offset.x /= uAspect;
  c.xy += offset * c.w; return c; }`;

/**
 * Where the water leaves from, read off the outlines of the amount: `around` are points on the line
 * of its faces (front and back) and its two ends, `through` the gaps between its figures and the
 * hollows of its zeros, `edges` the outline itself where it faces up (tops, the sills of the hollows).
 */
function sources(coin, S, depth) {
  const around = [], through = [], edges = [];
  const insideLoops = (loops, x, y) => { let c = false; for (const loop of loops) for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) { const a = loop[i], b = loop[j]; if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
  for (const part of coin.parts) {
    const { traced, scale } = part.userData, half = traced.width / 2, px = part.position.x;
    for (let x = -half - 0.04; x <= half + 0.04; x += 0.035 / scale) {
      const X = (px + x * scale) * S;
      // solid at this place along the amount (at any height of the figure), or open water?
      let solid = false; for (const y of [-0.34, -0.1, 0.1, 0.34]) if (insideLoops(traced.loops, x, y)) { solid = true; break; }
      if (solid) { around.push([X, 1, 1], [X, -1, 1]); } else if (Math.abs(x) < half) through.push([X, scale]);
    }
  }
  const W = coin.width * S;
  for (let z = 0; z <= 1; z += 0.12) for (const side of [-1, 1]) around.push([side * (W / 2 + 1.5), 0, 0.8, z]);
  for (const [x, y, , ny, length] of coin.edges) if (ny > 0.3) edges.push([x, y, length]);
  return { around, through, edges, W, depth };
}

/**
 * The eruption. `coin` is the amount (numerals.js), standing with its front faces at `z` and
 * `depth` deep, `S` its size; `water` the level of the pool. Returns the group to add to the scene
 * and `set(after, camera, film, blockY)` to call every frame (`after`: seconds since the surface broke).
 */
export function createSplash(coin, { S, x = 0, z, depth, water, rest, travel, puff, air, sunDir, seed = 5 }) {
  const r = rng(seed), src = sources(coin, S, depth), group = new THREE.Group();
  const pick = (list) => list[Math.floor(r() * list.length)];
  const shared = { uAfter: { value: -1 }, uWater: { value: water }, uGravity: { value: 26 }, uFocal: { value: 2 }, uAspect: { value: 16 / 9 }, uSunDir: { value: sunDir },
    uSunCol: { value: new THREE.Vector3(1.0, 0.62, 0.3) }, uSkyCol: { value: new THREE.Vector3(0.2, 0.185, 0.24) }, uGain: { value: 1 }, ...air.uniforms };

  // ---- the mass of it: heavy bodies of white water low round the amount, and above them strands that climb far over it
  // (a negative size marks a body, a positive one a strand)
  { const count = 5600, bodies = 1100, origin = new Float32Array(count * 4), vel = new Float32Array(count * 4);
    // the great jets: up through the hollows of the zeros and the gaps between the figures, and behind the faces — each
    // with its own strength and lean, so the eruption has a skyline and not an even top
    const jets = [], across = (k, n) => (-0.5 + (k + 0.5) / n) * src.W;
    const nearest = (target) => src.through.reduce((best, s) => (Math.abs(s[0] - target) < Math.abs(best[0] - target) ? s : best), src.through[0] || [target]);
    for (let k = 0; k < 6; k++) { const s = nearest(across(k, 6) + (r() - 0.5) * 14); jets.push({ x: s[0], z: z - depth * 0.5, power: 62 + r() * 24, lean: [(r() - 0.5) * 0.12, -0.03 - r() * 0.07] }); }
    for (let k = 0; k < 7; k++) jets.push({ x: across(k, 7) + (r() - 0.5) * 16, z: z - depth - 3 - r() * 5, power: 50 + r() * 34, lean: [(r() - 0.5) * 0.16 + (across(k, 7) / src.W) * 0.3, -0.08 - r() * 0.16] });
    for (const side of [-1, 1]) jets.push({ x: side * (src.W / 2 + 2), z: z - depth * 0.5, power: 48 + r() * 16, lean: [side * (0.22 + r() * 0.12), (r() - 0.5) * 0.1] });
    for (let i = 0; i < count; i++) {
      const lump = i < bodies, roll = r(); let ox, oz, vx, vy, vz, t0 = Math.pow(r(), 1.4) * 0.34;
      if (!lump && roll < 0.66) {                                       // a strand of one of the jets: fed for half a second, the fastest water leading
        const jet = pick(jets), speed = jet.power * (0.38 + 0.62 * Math.sqrt(r())), a = r() * Math.PI * 2, cone = Math.pow(r(), 0.7) * 0.085;
        ox = jet.x + Math.cos(a) * r() * 1.8; oz = jet.z + Math.sin(a) * r() * 1.8; t0 = r() * 0.5;
        vx = (jet.lean[0] + Math.cos(a) * cone) * speed; vz = (jet.lean[1] + Math.sin(a) * cone) * speed; vy = speed;
      } else if (!lump) {                                               // the crown: thrown outwards all round, lower and wider
        const s = pick(src.around), out = 0.42 + r() * 0.6, speed = 30 + r() * 26, front = s[1] > 0;
        ox = s[0] + (r() - 0.5) * 3; oz = s[1] === 0 ? z - depth * s[3] : front ? z + 1.5 + r() * 3 : z - depth - 1.5 - r() * 4;
        const dz = s[1] === 0 ? (r() - 0.5) * 0.6 : front ? 1 : -1, dx = s[1] === 0 ? Math.sign(s[0]) : (ox / src.W) * 1.4 + (r() - 0.5) * 0.7, n = Math.hypot(dx, dz) || 1;
        vy = speed * (front ? 0.62 : 1) * Math.cos(out); vx = (dx / n) * speed * Math.sin(out); vz = (dz / n) * speed * Math.sin(out) * (front ? 1.25 : 1);
      } else {                                                          // the skirt: heavy white water heaved up round the foot
        const s = pick(src.around), front = s[1] > 0;
        ox = s[0] + (r() - 0.5) * 4; oz = s[1] === 0 ? z - depth * s[3] : front ? z + 1 + r() * 4 : z - depth - 1 - r() * 5;
        vy = front ? 7 + r() * 9 : 13 + r() * 21; vx = (r() - 0.5) * 9 + (ox / src.W) * 9; vz = (s[1] === 0 ? r() - 0.5 : front ? 1 : -1) * (3 + r() * 9);
      }
      origin.set([x + ox, oz, t0, lump ? -(4 + r() * 5) : 1.3 + r() * 2.1], i * 4); vel.set([vx, vy, vz, r()], i * 4);
    }
    const geometry = new THREE.InstancedBufferGeometry(); geometry.setAttribute("position", quad(true)); geometry.setIndex([0, 1, 2, 2, 1, 3]); geometry.instanceCount = count;
    geometry.setAttribute("aOrigin", new THREE.InstancedBufferAttribute(origin, 4)); geometry.setAttribute("aVel", new THREE.InstancedBufferAttribute(vel, 4));
    const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms: { ...shared, tPuff: { value: puff } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, ...OVER,
      vertexShader: /* glsl */ `attribute vec4 aOrigin, aVel; varying vec2 vUv; varying vec4 vInfo; varying vec3 vWorld;
        ${FLIGHT}
        void main() { float age = uAfter - aOrigin.z, lump = step(aOrigin.w, 0.), size = abs(aOrigin.w);
          if (age <= 0.) { gl_Position = vec4(2., 2., 2., 1.); return; }
          vec3 p = flight(vec3(aOrigin.x, uWater, aOrigin.y), aVel.xyz, age), v = flightSpeed(aVel.xyz, age);
          if (p.y < uWater - 1.5) { gl_Position = vec4(2., 2., 2., 1.); return; }
          // a mass of water breaks up as it flies: it wanders, spreads and thins
          p.xz += vec2(sin(age * 2.3 + aVel.w * 40.), cos(age * 1.9 + aVel.w * 31.)) * age * 1.6;
          float speed = length(v); vec3 dir = speed > 1e-3 ? v / speed : vec3(0., 1., 0.);
          vec3 toEye = normalize(cameraPosition - p), right = normalize(cross(dir, toEye) + vec3(1e-5, 0., 0.));
          float w = size * (1. + age * mix(.5, .2, lump)), h = w * mix(1.4 + min(speed * .085, 4.6), 1.1 + min(speed * .014, .6), lump);
          vec3 world = p + right * position.x * w + dir * position.y * h;
          // dense as it leaves the surface, thinner as it spreads, and still a body of water when it comes down again
          float fall = smoothstep(0., -30., v.y);
          vInfo = vec4(smoothstep(0., .05, age) * mix(.46 / (1. + age * .34), .6 / (1. + age * .7), lump) * (1. - fall * .25) * smoothstep(uWater - 1.5, uWater + 3., p.y), aVel.w * 7., aVel.w * 13., lump);
          vUv = position.xy + .5; vWorld = world; gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.); }`,
      fragmentShader: /* glsl */ `uniform sampler2D tPuff; uniform vec3 uSunDir, uSunCol, uSkyCol; uniform float uGain; varying vec2 vUv; varying vec4 vInfo; varying vec3 vWorld;
        ${AIR}
        void main() { vec2 q = vUv * 2. - 1.; float rr = length(q), body; vec3 tex, fine;
          if (vInfo.w > .5) {     // a body: lumpy, with a lit crown and a shadowed underside
            tex = texture2D(tPuff, vUv * .8 + vInfo.yz).rgb; fine = texture2D(tPuff, vUv * 2.1 - vInfo.zy).rgb;
            body = smoothstep(1., .12, rr + (tex.b - .5) * 1.25 + (fine.b - .5) * .45);
          } else {                // a strand: the noise is read stretched along it, water flies in threads
            tex = texture2D(tPuff, vec2(vUv.x * .9, vUv.y * .22) + vInfo.yz).rgb; fine = texture2D(tPuff, vec2(vUv.x * 2.3, vUv.y * .5) - vInfo.zy).rgb;
            body = smoothstep(1., .35, abs(q.x) * 1.15 + (tex.b * .6 + fine.b * .4 - .5) * 1.5) * smoothstep(1., .55, abs(q.y));
          }
          float a = body * vInfo.x;
          if (a < .004) discard;
          // seen against the low sun: thin water lets the light through and burns gold, a thick mass is dark at its heart
          float mu = max(dot(normalize(vWorld - cameraPosition), uSunDir), 0.), thick = body * body, top = smoothstep(-.6, .9, q.y) * (.55 + .45 * smoothstep(8., 60., vWorld.y));
          vec3 lit = uSkyCol * (.5 + .5 * tex.g) * mix(.75, 1.2, top) + uSunCol * (.1 + .3 * fine.g * (1. - thick * .5) * mix(.6, 1.3, top) + 1.05 * pow(mu, 6.) * (1. - thick * .78));
          gl_FragColor = vec4(air(lit * uGain, vWorld, cameraPosition), a); }` }));
    mesh.frustumCulled = false; mesh.renderOrder = 7; group.add(mesh); }

  // ---- the drops: a crown of them thrown far and high, falling for seconds; and later, small ones where the water lands
  { const first = 12000, second = 5000, count = first + second, origin = new Float32Array(count * 4), vel = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      if (i < first) {
        const s = r() < 0.3 && src.through.length ? [pick(src.through)[0], 0] : pick(src.around), sideZ = s[1], a = r() * Math.PI * 2, spread = 5 + Math.pow(r(), 1.5) * 30;
        const ox = s[0] + (r() - 0.5) * 4, oz = sideZ > 0 ? z + 1 + r() * 5 : sideZ < 0 ? z - depth - 1 - r() * 5 : z - depth * r();
        origin.set([x + ox, oz, Math.pow(r(), 1.2) * 0.5, 0.2 + Math.pow(r(), 2.2) * 0.5], i * 4);
        vel.set([Math.cos(a) * spread + (ox / src.W) * 16, (sideZ > 0 ? 18 : 28) + Math.pow(r(), 0.8) * (sideZ > 0 ? 40 : 62), Math.sin(a) * spread + sideZ * (4 + r() * 12), r()], i * 4);
      } else {                                                          // the rain coming down round the amount throws up its own
        const a = r() * Math.PI * 2, d = 6 + Math.pow(r(), 0.7) * 120, ox = Math.cos(a) * (src.W / 2 * Math.abs(Math.cos(a)) + d), oz = z - depth / 2 + Math.sin(a) * (depth / 2 + d);
        origin.set([x + ox, oz, 2.3 + Math.pow(r(), 0.75) * 3.6, 0.14 + r() * 0.2], i * 4); vel.set([(r() - 0.5) * 7, 7 + r() * 13, (r() - 0.5) * 7, r()], i * 4);
      }
    }
    const geometry = new THREE.InstancedBufferGeometry(); geometry.setAttribute("position", quad(false)); geometry.setIndex([0, 1, 2, 2, 1, 3]); geometry.instanceCount = count;
    geometry.setAttribute("aOrigin", new THREE.InstancedBufferAttribute(origin, 4)); geometry.setAttribute("aVel", new THREE.InstancedBufferAttribute(vel, 4));
    const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms: shared, transparent: true, depthWrite: false, side: THREE.DoubleSide, ...ADD,
      vertexShader: /* glsl */ `attribute vec4 aOrigin, aVel; varying vec2 vUv; varying vec3 vColor; varying float vFade; uniform vec3 uSunDir, uSunCol, uSkyCol; uniform float uGain;
        ${FLIGHT} ${RIBBON} ${AIR}
        void main() { float age = uAfter - aOrigin.z;
          if (age <= 0.) { gl_Position = vec4(2., 2., 2., 1.); return; }
          vec3 from = vec3(aOrigin.x, uWater, aOrigin.y), head = flight(from, aVel.xyz, age), tail = flight(from, aVel.xyz, max(age - .026, 0.));
          if (head.y < uWater) { gl_Position = vec4(2., 2., 2., 1.); return; }
          // a drop is a lens: now and then it throws the whole sun at the camera, the rest of the time it carries the sky
          float mu = max(dot(normalize(head - cameraPosition), uSunDir), 0.);
          float glint = pow(.5 + .5 * sin(age * (17. + aVel.w * 23.) + aVel.w * 80.), 6.);
          vColor = (uSkyCol * .35 + uSunCol * (.05 + .3 * pow(mu, 6.) + 1.7 * glint)) * uGain * airThrough(head, cameraPosition);
          vFade = smoothstep(0., .04, age) * smoothstep(uWater, uWater + 1.2, head.y) * (.3 + .35 / (1. + age * .2));
          vUv = position.xy; gl_Position = ribbon(head, tail, aOrigin.w); }`,
      fragmentShader: /* glsl */ `varying vec2 vUv; varying vec3 vColor; varying float vFade;
        void main() { float across = clamp(1. - abs(vUv.y), 0., 1.), along = clamp(vUv.x, 0., 1.);
          float body = pow(across, 1.7) * mix(.1, 1., along * along), hx = (along - .9) * 5., hy = vUv.y * 1.5;
          gl_FragColor = vec4(vColor, (body * .75 + exp(-(hx * hx + hy * hy) * 3.) * 1.2) * vFade); }` }));
    mesh.frustumCulled = false; mesh.renderOrder = 8; group.add(mesh); }

  // ---- the water the amount brought up with it: pouring off its tops and over the sills of its hollows, down its faces
  { const count = 9000, edge = new Float32Array(count * 4), vel = new Float32Array(count * 4), total = src.edges.reduce((a, e) => a + e[2], 0);
    // (points along the outline in proportion to its length)
    const cumulative = []; let run = 0; for (const e of src.edges) { run += e[2]; cumulative.push(run); }
    const along = () => { const target = r() * total; let lo = 0, hi = cumulative.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cumulative[m] < target) lo = m + 1; else hi = m; } return src.edges[lo]; };
    for (let i = 0; i < count; i++) {
      const e = along(), front = r() < 0.62, t0 = Math.min(3.6, -Math.log(1 - r() * 0.97) * 0.62);
      edge.set([e[0] + (r() - 0.5) * 0.02, e[1], front ? 0.004 : -depth / S - 0.004, t0], i * 4);
      vel.set([(r() - 0.5) * 3, -1 + r() * 4, (front ? 1 : -1) * (1.2 + r() * 5.5), r()], i * 4);
    }
    const geometry = new THREE.InstancedBufferGeometry(); geometry.setAttribute("position", quad(false)); geometry.setIndex([0, 1, 2, 2, 1, 3]); geometry.instanceCount = count;
    geometry.setAttribute("aEdge", new THREE.InstancedBufferAttribute(edge, 4)); geometry.setAttribute("aVel", new THREE.InstancedBufferAttribute(vel, 4));
    const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms: { ...shared, uBlock: { value: new THREE.Vector4(x, rest, z, S) }, uTravel: { value: travel } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, ...ADD,
      vertexShader: /* glsl */ `attribute vec4 aEdge, aVel; varying vec2 vUv; varying vec3 vColor; varying float vFade; uniform vec4 uBlock; uniform float uTravel, uGain; uniform vec3 uSunDir, uSunCol, uSkyCol;
        ${FLIGHT} ${RIBBON} ${RISE} ${AIR}
        void main() { float t0 = aEdge.w, age = uAfter - t0;
          if (age <= 0.) { gl_Position = vec4(2., 2., 2., 1.); return; }
          // it leaves the amount where the amount was at that moment, carried up with it
          float lift = uBlock.y - uTravel * (1. - riseOf(t0));
          vec3 from = vec3(uBlock.x + aEdge.x * uBlock.w, lift + aEdge.y * uBlock.w, uBlock.z + aEdge.z * uBlock.w);
          if (from.y < uWater + .4) { gl_Position = vec4(2., 2., 2., 1.); return; }
          vec3 v0 = vec3(aVel.x, uTravel * riseSpeed(t0) * .32 + aVel.y, aVel.z);
          vec3 head = flight(from, v0, age), tail = flight(from, v0, max(age - .075, 0.));
          if (head.y < uWater) { gl_Position = vec4(2., 2., 2., 1.); return; }
          float mu = max(dot(normalize(head - cameraPosition), uSunDir), 0.);
          float glint = pow(.5 + .5 * sin(age * (13. + aVel.w * 19.) + aVel.w * 60.), 5.);
          vColor = (uSkyCol * .5 + uSunCol * (.08 + .28 * pow(mu, 6.) + 1.0 * glint)) * uGain * airThrough(head, cameraPosition);
          // most of it has run off in the first seconds
          vFade = smoothstep(0., .05, age) * smoothstep(uWater, uWater + 1.5, head.y) * (.75 - .5 * smoothstep(1.5, 3.6, t0));
          vUv = position.xy; gl_Position = ribbon(head, tail, .2 + aVel.w * .26); }`,
      fragmentShader: /* glsl */ `varying vec2 vUv; varying vec3 vColor; varying float vFade;
        void main() { float across = clamp(1. - abs(vUv.y), 0., 1.), along = clamp(vUv.x, 0., 1.);
          gl_FragColor = vec4(vColor, pow(across, 1.5) * mix(.25, 1., along) * vFade); }` }));
    mesh.frustumCulled = false; mesh.renderOrder = 8; group.add(mesh); }

  // ---- what stays in the air: mist, drifting off and sinking for the rest of the scene, lit through by the sun
  { const count = 150, origin = new Float32Array(count * 4), drift = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      const ox = (r() - 0.5) * (src.W + 60), back = r() < 0.7;
      origin.set([x + ox, z - depth / 2 + (back ? -1 : 1) * (4 + r() * 26), 0.1 + r() * 0.9, 20 + r() * 34], i * 4);
      drift.set([8 + Math.pow(r(), 0.7) * (back ? 74 : 40), 2.5 + r() * 4, (back ? -1 : 0.6) * (1 + r() * 5), r()], i * 4);   // height it reaches, wind, away from the faces, seed
    }
    const geometry = new THREE.InstancedBufferGeometry(); geometry.setAttribute("position", quad(true)); geometry.setIndex([0, 1, 2, 2, 1, 3]); geometry.instanceCount = count;
    geometry.setAttribute("aOrigin", new THREE.InstancedBufferAttribute(origin, 4)); geometry.setAttribute("aDrift", new THREE.InstancedBufferAttribute(drift, 4));
    const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms: { ...shared, tPuff: { value: puff } }, transparent: true, depthWrite: false, ...OVER,
      vertexShader: /* glsl */ `attribute vec4 aOrigin, aDrift; uniform float uAfter, uWater; varying vec2 vUv; varying vec3 vWorld; varying vec4 vInfo;
        void main() { float age = uAfter - aOrigin.z;
          if (age <= 0.) { gl_Position = vec4(2., 2., 2., 1.); return; }
          // it is carried up with the columns, then hangs, drifts down the wind and slowly sinks
          float up = aDrift.x * (1. - exp(-age * 1.5)) - age * (1.1 + aDrift.w * 1.3);
          vec3 c = vec3(aOrigin.x + aDrift.y * age, uWater + 3. + max(up, 0.), aOrigin.y + aDrift.z * age);
          vec4 mv = viewMatrix * vec4(c, 1.); float turn = aDrift.w * 6.2832 + age * (aDrift.w - .5) * .3, size = aOrigin.w * (.5 + age * .26);
          mv.xy += mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * position.xy * size;
          vInfo = vec4(smoothstep(0., .5, age) * exp(-age * .2) * smoothstep(-2., 6., up), aDrift.w, smoothstep(14., 70., -mv.z), 0.);
          vUv = position.xy + .5; vWorld = c; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */ `uniform sampler2D tPuff; uniform vec3 uSunDir, uSunCol, uSkyCol; uniform float uGain; varying vec2 vUv; varying vec3 vWorld; varying vec4 vInfo;
        ${AIR}
        void main() { vec3 tex = texture2D(tPuff, vUv).rgb; float a = tex.r * vInfo.x * vInfo.z * .032; if (a < .002) discard;
          float mu = max(dot(normalize(vWorld - cameraPosition), uSunDir), 0.);
          vec3 lit = uSkyCol * .8 + uSunCol * (.2 + .3 * tex.g + 1.6 * pow(mu, 5.));
          gl_FragColor = vec4(air(lit * uGain, vWorld, cameraPosition), a); }` }));
    mesh.frustumCulled = false; mesh.renderOrder = 6; group.add(mesh); }

  return { group, uniforms: shared,
    set(after, camera, film) { shared.uAfter.value = after; shared.uFocal.value = 1 / Math.tan((camera.fov * Math.PI) / 360); shared.uAspect.value = film.aspect; group.visible = after > -0.01 && after < 16; },
    dispose() { group.traverse((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); }); } };
}

/**
 * Water still running over the faces of the amount after it has come up. Wraps the material of one of
 * its parts: just above the pool the faces are veiled in white water that drains away, and for some
 * seconds the gold is wet: darker, glossier, with rivulets running down it.
 * Uniforms (shared): uWaterline (world y of the pool), uVeil (0–1), uWet (0–1), uWetTime.
 */
export function wetFaces(material, uniforms) {
  const compile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => { compile?.(shader, renderer); Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uWaterline, uVeil, uWet, uWetTime;")
      .replace("#include <lights_physical_fragment>", /* glsl */ `{ float streak = vnoise(vec2(vWorld.x * .55, vWorld.y * .05 + uWetTime * .9)) * vnoise(vec2(vWorld.x * 1.7 + 3., vWorld.y * .09 + uWetTime * 1.6));
        roughnessFactor = mix(roughnessFactor, .05, uWet * smoothstep(.12, .4, streak)); }
        #include <lights_physical_fragment>`)
      .replace("#include <opaque_fragment>", /* glsl */ `{ float up = max(vWorld.y - uWaterline, 0.);
        float run = vnoise(vec2(vWorld.x * .3, vWorld.y * .045 + uWetTime * 2.2)) * .6 + vnoise(vec2(vWorld.x * 1.1 + 7., vWorld.y * .1 + uWetTime * 3.4)) * .4;
        // white water still sheeting off just above the surface, torn into streaks as it thins
        float veil = uVeil * exp(-up / 6.5) * smoothstep(.24 + up * .03, .62 + up * .03, run + uVeil * .34);
        outgoingLight = mix(outgoingLight * (1. - uWet * .14), vec3(.82, .68, .5), clamp(veil, 0., .85)); }
        #include <opaque_fragment>`);
  };
  const key = material.customProgramCacheKey?.() ?? ""; material.customProgramCacheKey = () => key + "-wet";
}
