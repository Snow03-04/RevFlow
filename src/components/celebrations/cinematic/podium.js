// The regular milestone (1 000, 2 000, 3 000 …): the amount as a solid block of metal over the
// live view, with fireworks going off behind it. It starts as platinum at 1 000 and turns to
// deep gold as the day's total climbs; every fifth thousand past 10 000 gets a bigger show.
import * as THREE from "three";
import { ADD, clamp, lerp, seg, smooth, easeOut, rng, disposeTree, NOISE } from "./base";
import { createFireworks, aimFireworks, planShells, createGlow, createNotes, banknoteTexture } from "./kit";
import { createAmount, formatAmount, studioEnvironment } from "./numerals";

export async function create({ milestone, symbol, symbolFirst, family, seconds, film }) {
  const amount = milestone.amount, k = amount / 1000;
  const tone = clamp((k - 1) / 8);                       // 1 000 → platinum, 9 000 and up → gold
  const energy = milestone.major ? clamp((k - 1) / 14) : clamp((Math.min(k, 9) - 1) / 14) * 0.6;
  const grand = milestone.major && amount > 10_000;       // every 5 000 past 10 000
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.1, 200);
  camera.position.set(0, 0, 12);

  // the room the metal mirrors: cool daylight for platinum, tungsten and amber for gold
  scene.environment = studioEnvironment(film, { warm: tone }); scene.environmentIntensity = 1;
  const coin = createAmount(formatAmount(amount), symbol, symbolFirst, family, { finish: "metal", tone, depth: 0.34 });
  const block = coin.block, total = coin.width;
  for (const part of coin.parts) { part.castShadow = false; part.receiveShadow = false; }
  scene.add(block);
  // one hard light that travels: the glint that runs along a bevel as the block turns
  const key = new THREE.DirectionalLight(new THREE.Color().setRGB(1, lerp(1, 0.9, tone), lerp(1, 0.72, tone)), 2.2); scene.add(key);
  const rim = new THREE.DirectionalLight(new THREE.Color().setRGB(lerp(0.75, 1, tone), lerp(0.85, 0.7, tone), lerp(1, 0.4, tone)), 1.6); rim.position.set(-4, 2.5, -6); scene.add(rim);

  const glow = createGlow([lerp(0.75, 1, tone), lerp(0.85, 0.7, tone), lerp(1, 0.32, tone)], 9);
  glow.position.z = -1.6;
  scene.add(glow);

  // fireworks behind the amount: more shells, more colours and more power as the day grows
  const count = Math.round(5 + energy * 16 + (grand ? 8 : 0));
  const palette = [[lerp(0.9, 1, tone), lerp(0.95, 0.74, tone), lerp(1, 0.3, tone)], [1, 0.9, 0.7], ...(k >= 3 ? [[1, 0.55, 0.2]] : []), ...(k >= 6 ? [[1, 0.36, 0.5], [0.5, 0.76, 1]] : []), ...(grand ? [[0.72, 0.5, 1], [0.45, 1, 0.72]] : [])];
  const plan = planShells({ from: 0.35, to: Math.max(2, seconds - 2.6), count, area: { x: 0, y: 0.6, z: -9, w: 17, h: 6, d: 5, rise: 6 }, colors: palette, seed: amount / 7, power: 7 + energy * 4, sparks: Math.round(190 + energy * 130), gain: 0.55 + energy * 0.35 });
  const fireworks = createFireworks(plan.shells, { gravity: 1.7, size: 0.035, seed: amount });
  scene.add(fireworks);

  // dust of light drifting up around the amount
  const dustCount = Math.round(180 + energy * 560), r = rng(amount + 3), dust = new Float32Array(dustCount * 4);
  for (let i = 0; i < dustCount; i++) dust.set([(r() - 0.5) * 22, (r() - 0.5) * 11, -6 + r() * 9, r()], i * 4);
  const dustGeometry = new THREE.BufferGeometry();
  dustGeometry.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(dustCount * 3), 3));
  dustGeometry.setAttribute("aDust", new THREE.Float32BufferAttribute(dust, 4));
  const dustUniforms = { uTime: { value: 0 }, uScale: { value: 600 }, uColor: { value: new THREE.Vector3(1, lerp(0.97, 0.8, tone), lerp(0.95, 0.42, tone)) }, uShow: { value: 1 } };
  const motes = new THREE.Points(dustGeometry, new THREE.ShaderMaterial({ uniforms: dustUniforms, transparent: true, depthWrite: false, ...ADD,
    vertexShader: /* glsl */ `attribute vec4 aDust; uniform float uTime, uScale; varying float vA; ${NOISE}
      void main() { vec3 p = aDust.xyz; p.y = mod(p.y + 5.5 + uTime * (.25 + aDust.w * .5), 11.) - 5.5; p.x += sin(uTime * .6 + aDust.w * 30.) * .35;
        vec4 mv = modelViewMatrix * vec4(p, 1.); float tw = .35 + .65 * pow(.5 + .5 * sin(uTime * (1.5 + aDust.w * 4.) + aDust.w * 70.), 3.);
        vA = tw * smoothstep(5.5, 3.5, abs(p.y)); gl_PointSize = max(2., (.03 + aDust.w * .05) * uScale / -mv.z); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `uniform vec3 uColor; uniform float uShow; varying float vA;
      void main() { vec2 q = gl_PointCoord - .5; float d = length(q) * 2.;
        float star = exp(-d * d * 7.) + exp(-abs(q.x) * 26.) * exp(-abs(q.y) * 5.) * .5 + exp(-abs(q.y) * 26.) * exp(-abs(q.x) * 5.) * .5;   // a glint with a small cross
        gl_FragColor = vec4(uColor * 2.2, star * vA * uShow * smoothstep(1., .7, d)); }`,
  }));
  motes.frustumCulled = false;
  scene.add(motes);

  const notes = grand ? createNotes(banknoteTexture("#c9a13a", "500"), { count: 150, spread: [26, 13, 10], origin: [0, 0, -5], size: 0.75, fall: 1.25, seed: amount }) : null;
  if (notes) { notes.userData.uniforms.uLight.value.set(1.7, 1.45, 0.9); notes.userData.uniforms.uShade.value.set(0.4, 0.3, 0.14); scene.add(notes); }

  return {
    warm: [[scene, camera]],
    frame(t, film) {
      const [, height] = film.size, aspect = film.aspect;
      const visibleH = 2 * 12 * Math.tan((15 * Math.PI) / 180), visibleW = visibleH * aspect;
      // as wide as the screen allows, never taller than it reads well
      const fit = Math.min((visibleW * 0.8) / total, visibleH * 0.3);
      const enter = easeOut(seg(t, 0.04, 0.5), 4), settle = 1 + 0.09 * Math.sin(seg(t, 0.04, 0.75) * Math.PI) * (1 - seg(t, 0.5, 0.9));
      const leave = smooth(seconds - 1.25, seconds - 0.05, t);
      block.visible = t > 0.03;
      block.scale.setScalar(fit * lerp(0.55, 1, enter) * settle * (1 + leave * 0.05));
      block.rotation.set(Math.sin(t * 0.43) * 0.09 - (1 - enter) * 0.5, Math.sin(t * 0.57) * 0.3, Math.sin(t * 0.31) * 0.012);
      block.position.set(0, Math.sin(t * 0.8) * 0.06 * fit, 0.4);
      key.position.set(Math.sin(t * 0.7) * 6, 4 + Math.cos(t * 0.5) * 2, 7);
      // a band of light crosses the faces as the block lands, and again every few seconds
      const cycle = t < 1.6 ? seg(t, 0.25, 1.5) : ((t - 1.6) % 3.4) / 1.3;
      coin.uniforms.uTime.value = t; coin.uniforms.uSweep.value = lerp(-total * 0.5, total * 0.5, cycle); coin.uniforms.uPower.value = cycle > 0 && cycle < 1 ? (0.5 + tone * 0.4) * Math.sin(cycle * Math.PI) : 0;
      glow.scale.setScalar(fit * (0.9 + energy * 0.5)); glow.userData.uniforms.uPower.value = (0.06 + energy * 0.1 + 0.55 * (1 - seg(t, 0.03, 0.8))) * (1 - leave) * smooth(0, 0.25, t);
      glow.userData.uniforms.uRays.value = k >= 5 ? 0.3 + energy * 0.6 : 0.1; glow.userData.uniforms.uTime.value = t;
      aimFireworks(fireworks, camera, film, t); fireworks.userData.uniforms.uGain.value = 1 - leave;
      dustUniforms.uTime.value = t; dustUniforms.uScale.value = height / (2 * Math.tan((15 * Math.PI) / 180)); dustUniforms.uShow.value = smooth(0, 0.6, t) * (1 - leave);
      if (notes) { const u = notes.userData.uniforms; u.uTime.value = t; u.uAmount.value = smooth(0.3, 2.2, t) * (1 - leave); }
      const flash = Math.max(0, 1 - seg(t, 0.03, 0.42)) * (t > 0.03 ? 0.2 + energy * 0.25 : 0);
      return { scene, camera, look: { overlay: 1, bloom: 0.6 + energy * 0.4 + tone * 0.1, threshold: 1.05, vignette: 0, grain: 0, sharpen: 0.3, opacity: smooth(0, 0.12, t) * (1 - smooth(seconds - 0.7, seconds - 0.02, t)),
        flash: [flash, flash * lerp(1, 0.86, tone), flash * lerp(1, 0.6, tone)], exposure: 1 } };
    },
    dispose() { disposeTree(scene); coin.dispose(); scene.environment?.dispose(); },
  };
}
