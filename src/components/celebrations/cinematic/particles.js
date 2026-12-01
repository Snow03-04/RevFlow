// Fire, smoke and embers as thousands of small sprites, each one a pure function of the time:
// where a puff of flame is, how big, how hot, follows from its seed and the clock alone, so the
// fire can be drawn for any instant, played slowly or scrubbed, without simulating anything.
import * as THREE from "three";
import { ADD, rng } from "./base";
import { bakeTexture } from "./bake";
import { AIR } from "./materials";

/** Two layers of repeating cloud in one small texture: what tears the flames and the smoke into tongues. */
export function flameNoise(film) {
  return bakeTexture(film, /* glsl */ `void main() { float a = pfbm(vUv * 5., vec2(5.)), b = pfbm(vUv * 9. + 3.7, vec2(9.)), c = pridge(vUv * 4. + 1.3, vec2(4.)); gl_FragColor = vec4(a, b, c, 1.); }`, { size: 256 });
}

const GROUPS = 16;
/**
 * Flames. `emitters` is a list of `[x, y, z, size, group?]`: a fire `size` metres wide at its
 * foot. Each gets `per` puffs that rise, lean with the wind, thin out and tear apart. `group`
 * (0–15) selects one of the strengths in `uniforms.uGroups`, so a sequence can light a wall of
 * fire on a bar or let the whole forest die down. Parent the mesh to something that moves and
 * the fire goes with it.
 */
export function createFlames(emitters, { per = 10, seed = 1, noise, air = null, tall = 2.6 } = {}) {
  const r = rng(seed), count = emitters.length * per;
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0], 3));
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  geometry.instanceCount = count;
  const emit = new Float32Array(count * 4), seeds = new Float32Array(count * 4), group = new Float32Array(count);
  for (let e = 0; e < emitters.length; e++) for (let k = 0; k < per; k++) {
    const i = e * per + k; emit.set(emitters[e].slice(0, 4), i * 4); seeds.set([(k + r()) / per, r(), r(), r()], i * 4); group[i] = emitters[e][4] ?? 0;
  }
  geometry.setAttribute("aEmit", new THREE.InstancedBufferAttribute(emit, 4));
  geometry.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seeds, 4));
  geometry.setAttribute("aGroup", new THREE.InstancedBufferAttribute(group, 1));
  const uniforms = { uTime: { value: 0 }, uWind: { value: new THREE.Vector3(0.5, 0, 0.2) }, uGroups: { value: new Float32Array(GROUPS).fill(1) }, uTall: { value: tall }, tNoise: { value: noise }, ...(air ? air.uniforms : {}) };
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, ...ADD,
    vertexShader: /* glsl */ `attribute vec4 aEmit, aSeed; attribute float aGroup; uniform float uTime, uTall; uniform vec3 uWind; uniform float uGroups[${GROUPS}];
      varying vec2 vUv; varying vec4 vInfo; varying vec3 vWorld;
      void main() {
        float power = uGroups[int(aGroup + .5)], size = aEmit.w * (.55 + .45 * min(power, 1.5));
        if (power < .01) { gl_Position = vec4(2., 2., 2., 1.); return; }
        // large fires roll more slowly than small ones
        float rate = mix(.6, 1.15, aSeed.y) / (.55 + sqrt(aEmit.w) * .42), life = fract(uTime * rate + aSeed.x);
        vec3 p = (modelMatrix * vec4(aEmit.xyz, 1.)).xyz;
        float rise = pow(life, .82) * size * uTall;
        p.y += rise;
        p.xz += uWind.xz * rise * .3 + vec2(sin(aSeed.z * 40. + uTime * 1.7 + life * 5.), cos(aSeed.w * 31. + uTime * 1.3 + life * 4.)) * size * .24 * life + (aSeed.zw - .5) * size * .95 * (1. - life * .7);
        float w = size * mix(1.3, .4, life * life) * (.75 + aSeed.y * .5), h = w * 1.9;
        vec3 toEye = cameraPosition - p; vec3 right = normalize(cross(vec3(0., 1., 0.), toEye) + 1e-5);
        vec3 world = p + right * position.x * w + vec3(0., 1., 0.) * (position.y - .22) * h;
        vUv = position.xy + vec2(.5, 0.); vInfo = vec4(life, aSeed.y, power, aSeed.z); vWorld = world;
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.);
      }`,
    fragmentShader: /* glsl */ `uniform sampler2D tNoise; uniform float uTime; varying vec2 vUv; varying vec4 vInfo; varying vec3 vWorld;
      ${air ? AIR : ""}
      void main() {
        float life = vInfo.x; vec2 q = vec2((vUv.x - .5) * 2., vUv.y);
        // burning gas: turbulence scrolls up through it, bends it sideways as it climbs and tears it into tongues
        vec2 nuv = vec2(vUv.x * .5 + vInfo.y * 7., vUv.y * .42 - uTime * (.45 + vInfo.y * .3) + vInfo.w * 3.);
        vec3 n = texture2D(tNoise, nuv).rgb; float n2 = texture2D(tNoise, nuv * 2.2 + .37).g, n3 = texture2D(tNoise, nuv * 4.6 - .11).r;
        // (the sprite ends well inside its quad: whatever the turbulence does, the flame is never cut by an edge)
        float inside = smoothstep(1., .62, abs(q.x)) * smoothstep(1., .72, q.y) * smoothstep(0., .1, q.y);
        q.x += (n.g - .5) * .8 * q.y + (n3 - .5) * .2;
        float body = 1. - length(vec2(q.x * (1.45 + q.y * 1.5), (q.y - .27) * 1.3));
        float turb = n.r * .5 + n2 * .32 + n3 * .18;
        float flame = (body * .95 + (turb - .5) * 1.5 - life * .55 - .02) * inside;
        float a = smoothstep(.0, .3, flame) * inside;
        if (a < .004) discard;
        // hottest at the foot and in the core: yellow-white there, orange round it, red at the ragged edge
        float heat = clamp(flame * 1.05 + (1. - life) * .45 - q.y * .3, 0., 1.4);
        vec3 col = vec3(.8, .075, .006) * smoothstep(0., .35, heat) + vec3(.9, .3, .022) * smoothstep(.3, .8, heat) + vec3(.55, .46, .22) * smoothstep(.85, 1.3, heat);
        float fade = smoothstep(0., .07, life) * (1. - smoothstep(.7, 1., life)) * min(vInfo.z, 1.6);
        ${air ? "fade *= airThrough(vWorld, cameraPosition);" : ""}
        gl_FragColor = vec4(col, a * fade);
      }` }));
  mesh.frustumCulled = false; mesh.renderOrder = 4; mesh.userData.uniforms = uniforms;
  return mesh;
}

/**
 * Smoke: slower, larger, dark — lit from underneath by the fire it comes from. Same emitters as
 * the flames (`[x, y, z, size, group?]`); it leaves the fire and climbs several times its height.
 */
export function createSmoke(emitters, { per = 3, seed = 2, noise, air = null, color = [0.035, 0.02, 0.016], lit = [1.2, 0.26, 0.04] } = {}) {
  const r = rng(seed), count = emitters.length * per;
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0], 3));
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  geometry.instanceCount = count;
  const emit = new Float32Array(count * 4), seeds = new Float32Array(count * 4), group = new Float32Array(count);
  for (let e = 0; e < emitters.length; e++) for (let k = 0; k < per; k++) { const i = e * per + k; emit.set(emitters[e].slice(0, 4), i * 4); seeds.set([(k + r()) / per, r(), r(), r()], i * 4); group[i] = emitters[e][4] ?? 0; }
  geometry.setAttribute("aEmit", new THREE.InstancedBufferAttribute(emit, 4));
  geometry.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seeds, 4));
  geometry.setAttribute("aGroup", new THREE.InstancedBufferAttribute(group, 1));
  const uniforms = { uTime: { value: 0 }, uWind: { value: new THREE.Vector3(0.5, 0, 0.2) }, uGroups: { value: new Float32Array(GROUPS).fill(1) }, tNoise: { value: noise },
    uColor: { value: new THREE.Vector3(...color) }, uLit: { value: new THREE.Vector3(...lit) }, uDensity: { value: 1 }, ...(air ? air.uniforms : {}) };
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: /* glsl */ `attribute vec4 aEmit, aSeed; attribute float aGroup; uniform float uTime; uniform vec3 uWind; uniform float uGroups[${GROUPS}];
      varying vec2 vUv; varying vec4 vInfo; varying vec3 vWorld;
      void main() {
        float power = uGroups[int(aGroup + .5)];
        if (power < .01) { gl_Position = vec4(2., 2., 2., 1.); return; }
        float rate = mix(.1, .17, aSeed.y) / (.6 + sqrt(aEmit.w) * .3), life = fract(uTime * rate + aSeed.x), size = aEmit.w;
        vec3 p = (modelMatrix * vec4(aEmit.xyz, 1.)).xyz;
        float rise = size * (1.6 + life * 9.);
        p.y += rise; p.xz += uWind.xz * rise * .55 + vec2(sin(aSeed.z * 40. + uTime * .4 + life * 3.), cos(aSeed.w * 31. + uTime * .3 + life * 2.6)) * size * (.3 + life * 1.2);
        float w = size * mix(1.4, 5.2, life);
        vec3 right = normalize(vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0])), up = normalize(vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]));
        float turn = aSeed.z * 6.28 + uTime * (aSeed.w - .5) * .25; vec2 c = vec2(cos(turn), sin(turn)); vec2 corner = vec2(position.x * c.x - position.y * c.y, position.x * c.y + position.y * c.x);
        vec3 world = p + (right * corner.x + up * corner.y) * w;
        vUv = position.xy + .5; vInfo = vec4(life, aSeed.y, power, aSeed.w); vWorld = world;
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.);
      }`,
    fragmentShader: /* glsl */ `uniform sampler2D tNoise; uniform float uTime, uDensity; uniform vec3 uColor, uLit; varying vec2 vUv; varying vec4 vInfo; varying vec3 vWorld;
      ${air ? AIR : ""}
      void main() {
        float life = vInfo.x; vec2 q = vUv - .5; float d = length(q) * 2.;
        vec3 n = texture2D(tNoise, vUv * .6 + vec2(vInfo.y * 5., vInfo.w * 3. - uTime * .03)).rgb;
        float puff = smoothstep(1., .25, d + (n.r - .5) * .9 + (n.g - .5) * .4);
        float a = puff * smoothstep(0., .12, life) * (1. - smoothstep(.55, 1., life)) * .34 * uDensity * min(vInfo.z, 1.);
        if (a < .003) discard;
        // the underside, nearest the fire, carries its colour; higher up it is only darkness against the glow
        vec3 col = uColor * (.6 + n.b * .8) + uLit * pow(1. - life, 3.) * (.35 + .65 * smoothstep(.2, -.5, q.y)) * (.5 + n.g);
        ${air ? "col = air(col, vWorld, cameraPosition);" : ""}
        gl_FragColor = vec4(col, a);
      }` }));
  mesh.frustumCulled = false; mesh.renderOrder = 3; mesh.userData.uniforms = uniforms;
  return mesh;
}

/**
 * Embers in the air around the camera: a box of them that travels with it, each one a short
 * streak along its own path — carried by the wind, lifted by the heat, wandering, guttering out.
 * Set `uCentre` to the camera's position every frame; `uGain` scales how many are alight.
 */
export function createEmbers({ count = 9000, box = [90, 40, 90], seed = 3, air = null, size = 0.05 } = {}) {
  const r = rng(seed), geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0], 3));
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  geometry.instanceCount = count;
  const seeds = new Float32Array(count * 4); for (let i = 0; i < seeds.length; i++) seeds[i] = r();
  geometry.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seeds, 4));
  const uniforms = { uTime: { value: 0 }, uBox: { value: new THREE.Vector3(...box) }, uCentre: { value: new THREE.Vector3() }, uWind: { value: new THREE.Vector3(2.2, 0, 0.8) }, uGain: { value: 1 }, uSize: { value: size },
    uFocal: { value: 2 }, uAspect: { value: 16 / 9 }, uStorm: { value: 0 }, ...(air ? air.uniforms : {}) };
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, ...ADD,
    vertexShader: /* glsl */ `attribute vec4 aSeed; uniform float uTime, uGain, uSize, uFocal, uAspect, uStorm; uniform vec3 uBox, uCentre, uWind;
      varying vec2 vUv; varying vec3 vColor; varying float vFade;
      ${air ? "varying vec3 vWorld;" : ""}
      vec3 path(float time) {
        vec3 p = aSeed.xyz * uBox;
        p += uWind * time * (.5 + aSeed.w) * (1. + uStorm * 2.5); p.y += time * (.9 + aSeed.w * 2.6) * (1. + uStorm * 1.5);
        p.x += sin(time * (.7 + aSeed.x) + aSeed.y * 40.) * 1.4 + sin(time * 2.3 * aSeed.z + aSeed.w * 17.) * .5;
        p.z += cos(time * (.6 + aSeed.z) + aSeed.x * 31.) * 1.4;
        return mod(p - uCentre + uBox * .5, uBox) - uBox * .5 + uCentre;
      }
      void main() {
        if (aSeed.w > uGain) { gl_Position = vec4(2., 2., 2., 1.); return; }
        vec3 head = path(uTime), tail = path(uTime - .03);
        if (distance(head, tail) > 4.) { gl_Position = vec4(2., 2., 2., 1.); return; }       // it has just wrapped round the box
        vec4 ch = projectionMatrix * viewMatrix * vec4(head, 1.), ct = projectionMatrix * viewMatrix * vec4(tail, 1.);
        if (ch.w < .05 || ct.w < .05) { gl_Position = vec4(2., 2., 2., 1.); return; }
        vec2 along = ch.xy / ch.w - ct.xy / ct.w; along.x *= uAspect; float len = length(along); along = len > 1e-5 ? along / len : vec2(0., 1.);
        vec2 across = vec2(-along.y, along.x);
        float girth = min(uSize * (.5 + aSeed.x) * uFocal / max(.05, ch.w), .0026);
        vec4 c = mix(ct, ch, position.x);
        vec2 offset = across * position.y * girth + along * (position.x * 2. - 1.) * girth; offset.x /= uAspect;
        c.xy += offset * c.w;
        // each ember gutters on its own clock; a few burn white, most orange, the old ones red
        float flick = .35 + .65 * pow(.5 + .5 * sin(uTime * (3. + aSeed.y * 9.) + aSeed.z * 60.), 2.);
        vColor = mix(vec3(3.2, .9, .12), vec3(2.2, .22, .03), aSeed.y) * (aSeed.z > .93 ? 2.2 : 1.);
        // near the edges of its box an ember fades instead of popping
        vec3 e = abs(head - uCentre) / (uBox * .5); vFade = flick * smoothstep(1., .82, max(e.x, max(e.y, e.z))) * smoothstep(1.2, 4.5, ch.w);
        ${air ? "vWorld = head;" : ""}
        vUv = position.xy; gl_Position = c;
      }`,
    fragmentShader: /* glsl */ `varying vec2 vUv; varying vec3 vColor; varying float vFade;
      ${air ? `varying vec3 vWorld; ${AIR}` : ""}
      void main() { float across = clamp(1. - abs(vUv.y), 0., 1.), along = clamp(vUv.x, 0., 1.);
        float body = pow(across, 2.) * mix(.15, 1., along * along); float hx = (along - .9) * 5., hy = vUv.y * 1.6; float head = exp(-(hx * hx + hy * hy) * 3.);
        float fade = vFade; ${air ? "fade *= airThrough(vWorld, cameraPosition);" : ""}
        gl_FragColor = vec4(vColor, (body + head * 1.5) * fade); }` }));
  mesh.frustumCulled = false; mesh.renderOrder = 5; mesh.userData.uniforms = uniforms;
  return mesh;
}
/** Point an ember field at the camera that will draw it. */
export function aimEmbers(mesh, camera, film) { const u = mesh.userData.uniforms; u.uFocal.value = 1 / Math.tan((camera.fov * Math.PI) / 360); u.uAspect.value = film.aspect; u.uCentre.value.copy(camera.position); }
