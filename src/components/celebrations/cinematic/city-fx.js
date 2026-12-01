// What moves and shines in the golden city: the water with its true mirror image, the lamps and
// the traffic of the streets, leaf gold in the air, beams of light over the plaza, birds.
// Everything is placed by its shader from the time alone: nothing is simulated or stored.
import * as THREE from "three";
import { ADD, rng } from "./base";
import { inject, AIR } from "./materials";
import { BURST, FOAM } from "./city-water";

const CLAMP = /* glsl */ `outgoingLight = min(outgoingLight, vec3(30.));`;

/**
 * Still water with the scene mirrored in it. The mirror image is the scene drawn once more from
 * below the surface (as a camera reflected in the plane of the water sees it), read back through
 * the ripples. `rects` are [x0, z0, x1, z1] at height `level`.
 * Returns { mesh, uniforms { uTime, uPlanar, uRipple, uRing }, target, dispose }; set `enabled` to draw the mirror image.
 */
export function createWater(film, { rects, level, ripples, air, mainCamera, pool = null, foot = [0, 0, 1, 1], cell = 3 }) {
  const geometry = new THREE.BufferGeometry(), p = [], idx = [];
  for (const [x0, z0, x1, z1] of rects) { const b = p.length / 3; p.push(x0, level, z1, x1, level, z1, x1, level, z0, x0, level, z0); idx.push(b, b + 1, b + 2, b, b + 2, b + 3); }
  // the pool the amount comes up out of is a fine grid: its surface really rises and falls (see city-water.js)
  if (pool) { const [x0, z0, x1, z1] = pool, nx = Math.ceil((x1 - x0) / cell), nz = Math.ceil((z1 - z0) / cell), b = p.length / 3;
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) p.push(x0 + ((x1 - x0) * i) / nx, level, z1 + ((z0 - z1) * j) / nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = b + j * (nx + 1) + i, c = a + nx + 1; idx.push(a, a + 1, c + 1, a, c + 1, c); } }
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); geometry.setIndex(idx); geometry.computeVertexNormals();
  const [w, h] = film.size;
  const target = new THREE.WebGLRenderTarget(Math.max(2, w >> 1), Math.max(2, h >> 1), { type: THREE.HalfFloatType, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, depthBuffer: true });
  const uniforms = { uTime: { value: 0 }, uPlanar: { value: 0 }, uRipple: { value: 1 }, uRing: { value: new THREE.Vector4(0, 0, -1000, 0) }, tRipple: { value: ripples }, tMirror: { value: target.texture }, uMirror: { value: new THREE.Matrix4() },
    uFoot: { value: new THREE.Vector4(...foot) }, uPool: { value: new THREE.Vector4(...(pool || [0, 0, 0, 0])) }, uBurst: { value: -10 }, uLevel: { value: level } };
  const material = inject(new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(0.46, 0.43, 0.4), metalness: 0.94, roughness: 0.07 }), { air, uniforms,
    vertexPars: BURST, vertex: /* glsl */ `transformed.y += burstHeight(transformed.xz);`,
    fragmentPars: /* glsl */ `uniform float uTime, uPlanar, uRipple, uLevel; uniform vec4 uRing; uniform sampler2D tRipple, tMirror; uniform mat4 uMirror; vec2 wSlope = vec2(0.); float wFoam = 0.;
      ${BURST} ${FOAM}`,
    // white water: round the amount, on the crests it sends out, where what it threw up comes down
    color: /* glsl */ `if (uBurst > 0.) { vec2 fp = vWorld.xz;
      float churn = texture2D(tRipple, fp / 43. + vec2(uBurst * .011, -uBurst * .017)).z * .62 + texture2D(tRipple, fp / 13. - vec2(uBurst * .03, uBurst * .019)).z * .38, fine = texture2D(tRipple, fp / 5.1 + vec2(uBurst * .05)).z;
      float inPool = smoothstep(0., 9., min(min(fp.x - uPool.x, uPool.z - fp.x), min(fp.y - uPool.y, uPool.w - fp.y)));
      wFoam = burstFoam(fp, churn * 1.25 - .12, fine * 1.25 - .12) * inPool; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.93, .9, .86), wFoam); }`,
    surface: /* glsl */ `metalnessFactor *= 1. - wFoam; roughnessFactor = mix(roughnessFactor, .62, wFoam);`,
    normal: /* glsl */ `{ vec2 wp = vWorld.xz; float away = length(vWorld - cameraPosition);
      vec2 s = (texture2D(tRipple, wp / 61. + uTime * vec2(.011, .017)).xy - .5) * 1.3 + (texture2D(tRipple, wp.yx / 23. - uTime * vec2(.024, .009)).xy - .5) * .9 + (texture2D(tRipple, wp / 7.3 + uTime * vec2(-.03, .04)).xy - .5) * .35 * smoothstep(260., 40., away);
      s *= uRipple * .26 / (1. + away * .0012);
      // a ring that runs out over the pool from the foot of the plinth
      vec2 rd = wp - uRing.xy; float rl = length(rd), ph = (rl - uRing.z) / 7.; s += rd / max(rl, 1.) * sin(ph * 4.) * exp(-ph * ph) * uRing.w;
      if (uBurst > -.2) {
        // the slope of the swells themselves, and the pool chopped up where the thrown water is raining back into it
        float e = 1.6; s -= vec2(burstHeight(wp + vec2(e, 0.)) - burstHeight(wp - vec2(e, 0.)), burstHeight(wp + vec2(0., e)) - burstHeight(wp - vec2(0., e))) / (2. * e);
        float d = max(footDist(wp), 0.), rain = smoothstep(190., 10., d) * smoothstep(.2, 2.4, uBurst) * exp(-max(uBurst - 2.6, 0.) * .3);
        s += (texture2D(tRipple, wp / 3.1 + uBurst * vec2(.21, -.17)).xy - .5 + texture2D(tRipple, wp.yx / 1.7 - uBurst * vec2(.26, .19)).xy - .5) * rain * .55 * smoothstep(420., 60., away);
      }
      wSlope = s; normal = normalize(mat3(viewMatrix) * normalize(vec3(s.x, 1., s.y))); }`,
    final: /* glsl */ `if (uPlanar > .001) { vec4 rp = uMirror * vec4(vWorld.x, uLevel, vWorld.z, 1.); float away = max(rp.w, 8.);
      vec2 ruv = rp.xy / rp.w + vec2(wSlope.x, wSlope.y * 2.6) * 1.7 / away;
      vec3 mirrored = textureLod(tMirror, clamp(ruv, .002, .998), .6 + roughnessFactor * 4.).rgb;
      float fres = pow(1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.), 5.);
      outgoingLight += (mirrored * mix(diffuseColor.rgb, vec3(1.), fres) - reflectedLight.indirectSpecular) * uPlanar * (1. - wFoam); }
      ${CLAMP}` });
  const mesh = new THREE.Mesh(geometry, material); mesh.receiveShadow = true;
  // the camera under the water (after three.js's Reflector)
  const plane = new THREE.Plane(), up = new THREE.Vector3(0, 1, 0), origin = new THREE.Vector3(0, level, 0), eye = new THREE.Vector3(), view = new THREE.Vector3(), look = new THREE.Vector3(), aim = new THREE.Vector3();
  const rotation = new THREE.Matrix4(), clip = new THREE.Vector4(), q = new THREE.Vector4(), mirror = new THREE.PerspectiveCamera();
  const state = { mesh, uniforms, target, material, enabled: false, hide: [],
    dispose() { target.dispose(); } };
  mesh.onBeforeRender = (renderer, scene, camera) => {
    if (camera !== mainCamera || !state.enabled || uniforms.uPlanar.value <= 0.001) return;
    const [fw, fh] = film.size, tw = Math.max(2, fw >> 1), th = Math.max(2, fh >> 1); if (target.width !== tw || target.height !== th) target.setSize(tw, th);
    eye.setFromMatrixPosition(camera.matrixWorld); view.subVectors(origin, eye); if (view.dot(up) > 0) return;
    view.reflect(up).negate().add(origin); rotation.extractRotation(camera.matrixWorld);
    look.set(0, 0, -1).applyMatrix4(rotation).add(eye); aim.subVectors(origin, look).reflect(up).negate().add(origin);
    mirror.position.copy(view); mirror.up.set(0, 1, 0).applyMatrix4(rotation).reflect(up); mirror.lookAt(aim);
    mirror.near = camera.near; mirror.far = camera.far; mirror.updateMatrixWorld(); mirror.matrixWorldInverse.copy(mirror.matrixWorld).invert(); mirror.projectionMatrix.copy(camera.projectionMatrix);
    uniforms.uMirror.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(mirror.projectionMatrix).multiply(mirror.matrixWorldInverse);
    // the near plane of that camera is the water itself, so nothing under it gets into the picture
    plane.setFromNormalAndCoplanarPoint(up, origin).applyMatrix4(mirror.matrixWorldInverse); clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const e = mirror.projectionMatrix.elements;
    q.set((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]); clip.multiplyScalar(2 / clip.dot(q));
    e[2] = clip.x; e[6] = clip.y; e[10] = clip.z + 1 - 0.003; e[14] = clip.w;
    const before = renderer.getRenderTarget(), auto = renderer.shadowMap.autoUpdate;
    mesh.visible = false; for (const o of state.hide) o.visible = false; renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(target); renderer.state.buffers.depth.setMask(true); renderer.clear(); renderer.render(scene, mirror);
    mesh.visible = true; for (const o of state.hide) o.visible = true; renderer.shadowMap.autoUpdate = auto; renderer.setRenderTarget(before);
  };
  return state;
}

/** Ripples on still water as a normal that repeats (for `bakeTexture`). */
export const RIPPLES = /* glsl */ `
float hgt(vec2 p) { return pfbm3(p * 3., vec2(3.)) * .55 + pfbm3(p * 8. + 3., vec2(8.)) * .3 + pfbm3(p * 21. + 9., vec2(21.)) * .15; }
void main() { float e = 1. / uSize, h = hgt(vUv), hx = hgt(vUv + vec2(e, 0.)), hy = hgt(vUv + vec2(0., e));
  gl_FragColor = vec4(clamp(vec2(h - hx, h - hy) / e * .09 + .5, 0., 1.), h, 1.); }`;

// ------------------------------------------------------------------------------------------------ lights of the streets
const SPRITE = /* glsl */ `varying vec3 vC; varying float vA; void main() { float d = length(gl_PointCoord - .5) * 2.;
  gl_FragColor = vec4(vC, (exp(-d * d * 9.) + exp(-d * 26.) * 1.4) * smoothstep(1., .7, d) * vA); }`;
/**
 * Points of light as sprites: street lamps, beacons. `list`: [x, y, z, size (m), r, g, b, blink (0 = steady)].
 * A light too far to cover a pixel keeps its pixel and gives up brightness instead, so a far avenue is a
 * steady string of lights and never a flicker. Set `uScale` (pixels per metre at one metre) each frame.
 */
export function createLights(list, air) {
  const n = list.length, pos = new Float32Array(n * 3), data = new Float32Array(n * 4), col = new Float32Array(n * 3), r = rng(91);
  list.forEach((l, i) => { pos.set([l[0], l[1], l[2]], i * 3); data.set([l[3], l[7] || 0, r(), 0], i * 4); col.set([l[4], l[5], l[6]], i * 3); });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geometry.setAttribute("aData", new THREE.BufferAttribute(data, 4)); geometry.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
  const uniforms = { ...air.uniforms, uTime: { value: 0 }, uScale: { value: 600 }, uGain: { value: 1 } };
  const points = new THREE.Points(geometry, new THREE.ShaderMaterial({ uniforms, transparent: true, depthWrite: false, ...ADD,
    vertexShader: /* glsl */ `attribute vec4 aData; attribute vec3 aColor; uniform float uTime, uScale, uGain; varying vec3 vC; varying float vA;
      ${AIR}
      void main() { vec4 mv = viewMatrix * vec4(position, 1.); float px = aData.x * uScale / max(-mv.z, 1.);
        vA = min(1., px * px / 9.); gl_PointSize = clamp(px, 3., 160.);
        float ph = fract(uTime * .7 + aData.z), blink = aData.y > .5 ? smoothstep(0., .08, ph) * smoothstep(.45, .15, ph) : 1.;
        vC = aColor * blink * uGain * airThrough(position, cameraPosition); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: SPRITE }));
  points.frustumCulled = false; points.renderOrder = 4; points.userData.uniforms = uniforms;
  return points;
}

/**
 * Traffic as light on the road: ahead of every car the pool of its headlamps, behind it the red of its tail.
 * `lanes`: [{ axis (0 along z, 1 along x), c (the lane's fixed coordinate), a0, len, dir }]. One draw call.
 */
export function createTraffic(lanes, air, { y, every = 46, seed = 7 }) {
  const r = rng(seed), lane = [], car = [];
  for (const l of lanes) for (let s = r() * every; s < l.len; s += every * (0.35 + r() * 1.5)) { lane.push(l.c, l.a0, l.len, l.axis); car.push(s, l.dir * (22 + r() * 16 + (l.fast || 0) * 3), r(), 0); }
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, -0.3, 0, 0.5, -0.3, 0, -0.5, 1, 0, 0.5, 1, 0], 3)); geometry.setIndex([0, 1, 2, 2, 1, 3]);
  geometry.setAttribute("aLane", new THREE.InstancedBufferAttribute(new Float32Array(lane), 4)); geometry.setAttribute("aCar", new THREE.InstancedBufferAttribute(new Float32Array(car), 4));
  geometry.instanceCount = car.length / 4;
  const uniforms = { ...air.uniforms, uTime: { value: 0 }, uY: { value: y }, uGain: { value: 1 } };
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6, ...ADD,
    vertexShader: /* glsl */ `attribute vec4 aLane, aCar; uniform float uTime, uY; varying vec2 vUv; varying float vFade;
      ${AIR}
      void main() { float along = aLane.y + mod(aCar.x + aCar.y * uTime, aLane.z), way = sign(aCar.y);
        vec3 centre = aLane.w < .5 ? vec3(aLane.x, uY, along) : vec3(along, uY, aLane.x), fwd = (aLane.w < .5 ? vec3(0., 0., 1.) : vec3(1., 0., 0.)) * way, side = vec3(fwd.z, 0., -fwd.x);
        vec3 world = centre + fwd * position.y * 17. + side * position.x * 2.7;
        vUv = position.xy; float dist = length(world - cameraPosition);
        vFade = airThrough(world, cameraPosition) * smoothstep(3000., 1200., dist) * (.7 + .6 * aCar.z);
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.); }`,
    fragmentShader: /* glsl */ `uniform float uGain; varying vec2 vUv; varying float vFade;
      void main() { float across = 1. - smoothstep(.12, .5, abs(vUv.x)), v = vUv.y;
        vec3 c = vec3(2.3, 1.75, 1.05) * smoothstep(0., .05, v) * exp(-v * 4.2) + vec3(2.2, .16, .04) * smoothstep(-.3, -.08, v) * smoothstep(.0, -.05, v) * .8;
        gl_FragColor = vec4(c * uGain * vFade, across); }` }));
  mesh.frustumCulled = false; mesh.renderOrder = 2; mesh.userData.uniforms = uniforms;
  return mesh;
}

/**
 * Leaf gold in the air. Two crowds in one draw call: a burst thrown up from `cannons` at the instant `uTime` = 0,
 * and a slow fall through `box` [x0, y0, z0, x1, y1, z1] that `uAmount` brings in. Each leaf turns as it falls and
 * flashes when it catches the sun.
 */
export function createLeaf(count, { cannons, box, sunDir }, air) {
  const r = rng(53), seed = new Float32Array(count * 4), kind = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) { seed.set([r(), r(), r(), r()], i * 4); const burst = i < count * 0.42, c = cannons[i % cannons.length];
    kind.set(burst ? [c[0], c[1], c[2], 1] : [0, 0, 0, 0], i * 4); }
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0], 3)); geometry.setIndex([0, 1, 2, 2, 1, 3]);
  geometry.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seed, 4)); geometry.setAttribute("aKind", new THREE.InstancedBufferAttribute(kind, 4)); geometry.instanceCount = count;
  const uniforms = { ...air.uniforms, uTime: { value: -1 }, uAmount: { value: 0 }, uSun: { value: sunDir }, uBoxA: { value: new THREE.Vector3(box[0], box[1], box[2]) }, uBoxS: { value: new THREE.Vector3(box[3] - box[0], box[4] - box[1], box[5] - box[2]) }, uSize: { value: 1.25 } };
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms, side: THREE.DoubleSide,
    vertexShader: /* glsl */ `attribute vec4 aSeed, aKind; uniform float uTime, uAmount, uSize; uniform vec3 uBoxA, uBoxS; varying vec3 vN, vW; varying float vTone;
      void main() { float age = max(uTime, 0.), show; vec3 p;
        if (aKind.w > .5) {                                   // thrown up by a cannon: fast at first, held by the air, then falling
          float a = aSeed.x * 6.2832, k = .9 + aSeed.w * .7, sp = 6. + aSeed.y * 80.; vec3 v0 = vec3(cos(a) * sp, 40. + aSeed.z * 130., sin(a) * sp * .6 + 8.);
          float e = (1. - exp(-k * age)) / k, fall = 7. + aSeed.w * 6.;
          p = aKind.xyz + v0 * e - vec3(0., fall * (age - e), 0.); p.xz += vec2(sin(age * 1.3 + aSeed.x * 20.), cos(age * 1.1 + aSeed.y * 20.)) * (4. + aSeed.z * 9.) * min(age, 3.);
          show = step(0.0001, uTime) * step(1.5, p.y);
        } else {                                              // drifting down through the air over the pool, for as long as the scene lasts
          vec3 q = aSeed.xyz; q.y = fract(aSeed.y - age * (6. + aSeed.w * 6.) / uBoxS.y);
          p = uBoxA + q * uBoxS; p.xz += vec2(sin(age * .9 + aSeed.x * 30.), cos(age * .7 + aSeed.z * 30.)) * 4.;
          show = step(aSeed.w, uAmount) * step(0.0001, uTime) * smoothstep(0., .06, q.y) * smoothstep(1., .94, q.y);
        }
        float ra = age * (2.2 + aSeed.w * 5.) + aSeed.x * 40., rb = age * (1.3 + aSeed.z * 3.) + aSeed.y * 40.;
        vec3 ax = vec3(cos(rb), 0., sin(rb)), n = normalize(vec3(-sin(rb) * sin(ra), cos(ra), cos(rb) * sin(ra))), ay = cross(n, ax);
        float size = uSize * (.6 + aSeed.z * .9) * show;
        vec3 world = p + (ax * position.x + ay * position.y * .72) * size;
        vN = n; vW = world; vTone = aSeed.w; gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.); }`,
    fragmentShader: /* glsl */ `uniform vec3 uSun; varying vec3 vN, vW; varying float vTone;
      ${AIR}
      void main() { vec3 n = normalize(vN), v = normalize(cameraPosition - vW); float nl = abs(dot(n, uSun));
        float glint = pow(abs(dot(n, normalize(uSun + v))), 90.), sky = abs(n.y);
        vec3 gold = mix(vec3(1., .56, .14), vec3(1., .74, .3), vTone);
        float through = pow(max(dot(-v, uSun), 0.), 3.);
        vec3 c = gold * (.14 + .22 * sky + .5 * nl + .55 * through) + vec3(1., .82, .5) * glint * 9.;
        gl_FragColor = vec4(air(c, vW, cameraPosition), 1.); }` }));
  mesh.frustumCulled = false; mesh.userData.uniforms = uniforms;
  return mesh;
}

/**
 * Searchlights: beams that stand up from `list` [x, y, z, yaw, lean, speed, phase] and sweep. `uSpread` opens them
 * from the vertical (0) to their full lean (1); `uPower` is their light.
 */
export function createBeams(list, air) {
  const geometry = new THREE.InstancedBufferGeometry(), a = [], b = [];
  for (const l of list) { a.push(l[0], l[1], l[2]); b.push(l[3], l[4], l[5], l[6]); }
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0], 3)); geometry.setIndex([0, 1, 2, 2, 1, 3]);
  geometry.setAttribute("aBase", new THREE.InstancedBufferAttribute(new Float32Array(a), 3)); geometry.setAttribute("aBeam", new THREE.InstancedBufferAttribute(new Float32Array(b), 4)); geometry.instanceCount = list.length;
  const uniforms = { ...air.uniforms, uTime: { value: 0 }, uPower: { value: 0 }, uSpread: { value: 0 } };
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, ...ADD,
    vertexShader: /* glsl */ `attribute vec3 aBase; attribute vec4 aBeam; uniform float uTime, uSpread; varying vec2 vUv;
      void main() { float yaw = aBeam.x + sin(uTime * aBeam.z + aBeam.w) * .55 * uSpread, lean = aBeam.y * uSpread * (1. + .25 * sin(uTime * aBeam.z * .7 + aBeam.w * 2.));
        vec3 axis = vec3(sin(lean) * sin(yaw), cos(lean), sin(lean) * cos(yaw)), centre = aBase + axis * position.y * 1500.;
        vec3 side = normalize(cross(axis, cameraPosition - centre));
        vUv = position.xy; gl_Position = projectionMatrix * viewMatrix * vec4(centre + side * position.x * mix(9., 170., position.y), 1.); }`,
    fragmentShader: /* glsl */ `uniform float uPower; varying vec2 vUv;
      void main() { float across = 1. - abs(vUv.x) * 2., a = pow(max(across, 0.), 2.4) * exp(-vUv.y * 3.4) * smoothstep(0., .006, vUv.y) * .8;
        gl_FragColor = vec4(vec3(1.5, 1.08, .56) * uPower, a); }` }));
  mesh.frustumCulled = false; mesh.renderOrder = 3; mesh.userData.uniforms = uniforms;
  return mesh;
}

/** Cloud for the air the flight comes out of: soft lit puffs, `list` [x, y, z, size]. `map` from PUFF (city-surfaces). */
export function createPuffs(list, map, sunDir, air) {
  const geometry = new THREE.InstancedBufferGeometry(), a = [], r = rng(12), s = [];
  for (const l of list) { a.push(l[0], l[1], l[2], l[3]); s.push(r(), r()); }
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0], 3)); geometry.setIndex([0, 1, 2, 2, 1, 3]);
  geometry.setAttribute("aPuff", new THREE.InstancedBufferAttribute(new Float32Array(a), 4)); geometry.setAttribute("aSeed", new THREE.InstancedBufferAttribute(new Float32Array(s), 2)); geometry.instanceCount = list.length;
  const uniforms = { ...air.uniforms, uTime: { value: 0 }, tPuff: { value: map }, uSun: { value: sunDir } };
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms, transparent: true, depthWrite: false,
    vertexShader: /* glsl */ `attribute vec4 aPuff; attribute vec2 aSeed; uniform float uTime; varying vec2 vUv; varying float vNear, vSun; varying vec3 vW; uniform vec3 uSun;
      void main() { vec3 c = aPuff.xyz + vec3(uTime * 3., 0., 0.); vec4 mv = viewMatrix * vec4(c, 1.);
        float turn = aSeed.x * 6.2832; vec2 q = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * position.xy; mv.xy += q * aPuff.w * vec2(1.5, 1.);
        vUv = position.xy + .5; vNear = smoothstep(30., 260., -mv.z); vW = c; vSun = max(dot(normalize(c - cameraPosition), uSun), 0.);
        gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `uniform sampler2D tPuff; varying vec2 vUv; varying float vNear, vSun; varying vec3 vW;
      ${AIR}
      void main() { vec3 t = texture2D(tPuff, vUv).rgb; float a = t.r * vNear * .92; if (a < .004) discard;
        vec3 c = mix(vec3(.2, .17, .25), vec3(1.25, .72, .38), t.g * (.45 + .55 * t.b)) + vec3(1.6, .8, .3) * pow(vSun, 5.) * (.3 + t.g);
        gl_FragColor = vec4(air(c, vW, cameraPosition), a); }` }));
  mesh.frustumCulled = false; mesh.renderOrder = 6; mesh.userData.uniforms = uniforms;
  return mesh;
}

/** A flock of birds crossing the roofs: `count` pairs of wings that beat, flying from `from` along `dir`. */
export function createBirds(count, { from, dir, spread, speed }, air) {
  const r = rng(29), seed = new Float32Array(count * 4); for (let i = 0; i < seed.length; i++) seed[i] = r();
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0.3, -1, 0, 0.05, 0, 0, -0.25, 0, 0, 0.3, 0, 0, -0.25, 1, 0, 0.05], 3));
  geometry.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seed, 4)); geometry.instanceCount = count;
  const d = new THREE.Vector3(...dir).normalize();
  const uniforms = { ...air.uniforms, uTime: { value: 0 }, uFrom: { value: new THREE.Vector3(...from) }, uDir: { value: d }, uSpread: { value: new THREE.Vector3(...spread) }, uSpeed: { value: speed } };
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms, side: THREE.DoubleSide,
    vertexShader: /* glsl */ `attribute vec4 aSeed; uniform float uTime, uSpeed; uniform vec3 uFrom, uDir, uSpread; varying vec3 vW;
      void main() { float flap = sin(uTime * (9. + aSeed.w * 5.) + aSeed.x * 30.) * .75, s = 1.1 + aSeed.z * .7;
        vec3 right = normalize(cross(uDir, vec3(0., 1., 0.))), up = cross(right, uDir);
        vec3 local = right * position.x * cos(flap) * s + up * abs(position.x) * sin(flap) * s + uDir * position.z * s * 2.;
        vec3 c = uFrom + uDir * uTime * uSpeed * (.85 + aSeed.w * .3) + (aSeed.xyz - .5) * uSpread + up * sin(uTime * 1.7 + aSeed.y * 20.) * 3. + right * sin(uTime * 1.1 + aSeed.x * 20.) * 4.;
        vW = c + local; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.); }`,
    fragmentShader: /* glsl */ `varying vec3 vW;
      ${AIR}
      void main() { gl_FragColor = vec4(air(vec3(.012, .01, .012), vW, cameraPosition), 1.); }` }));
  mesh.frustumCulled = false; mesh.userData.uniforms = uniforms;
  return mesh;
}
