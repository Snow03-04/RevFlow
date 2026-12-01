// 20 000 — whoever is running. Through the whole flight this body is only what you see of yourself:
// hands at the edge of the picture, legs when you look down at the bridge. When the amount stands
// and the camera leaves the eyes, it is the figure in front of it: standing, then burning from the
// feet up, then leaving the ground.
//
// A skeleton of joints with simple solids on it, posed for any instant from a handful of numbers.
import * as THREE from "three";
import { lerp, NOISE } from "./base";
import { inject } from "./materials";

const TAU = Math.PI * 2;
export const HIP = 0.96, EYE = 1.68;

function limb(radius, length, taper = 0.8) {
  const g = new THREE.CapsuleGeometry(radius, length, 6, 16, 4); g.translate(0, -length / 2, 0);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) { const k = lerp(1, taper, Math.min(1, Math.max(0, -p.getY(i) / length))); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
  g.computeVertexNormals();
  return g;
}
const ball = (rx, ry, rz) => { const g = new THREE.SphereGeometry(1, 24, 16); g.scale(rx, ry, rz); return g; };

/**
 * `air` is the scene's air. Returns `{ group, pose(state), firstPerson(on), uniforms, anchors, dispose }`.
 * The group stands on its feet at its origin, facing +z.
 * Uniforms: uBurn (0–1, how much of it has caught), uBurnLine (world height the fire has climbed to), uHot (white heat),
 * uBodyTime, uRim (light on its edges).
 */
export function createRunner({ air }) {
  const group = new THREE.Group(), geometries = [], materials = [];
  const uniforms = { uBurn: { value: 0 }, uBurnLine: { value: -100 }, uHot: { value: 0 }, uBodyTime: { value: 0 }, uRim: { value: 0.6 }, uRimCol: { value: new THREE.Vector3(1.6, 0.34, 0.05) } };
  // cloth, skin and leather are the same material in different colours: what the fire does to them is shared
  const make = (color, roughness) => { const m = inject(new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, envMapIntensity: 0.18 }), { air, uniforms,
    fragmentPars: /* glsl */ `uniform float uBurn, uBurnLine, uHot, uBodyTime, uRim; uniform vec3 uRimCol;
      ${NOISE}`,
    emissive: /* glsl */ `{ vec3 q = vObject * 11.;
      // the fire climbs: below its line the cloth is charred and split by veins of ember, and the line itself burns
      float veins = smoothstep(.1, .0, abs(fbm(q.xy * 1.3 + q.z * .8) - .5)) + smoothstep(.07, .0, abs(fbm(q.yz * 2.6 + q.x * 1.1 + 4.) - .5)) * .6;
      float below = smoothstep(uBurnLine + .1, uBurnLine - .12, vWorld.y) * uBurn, edge = exp(-abs(vWorld.y - uBurnLine) * 10.) * step(.001, uBurn) * (.6 + .4 * vnoise(vWorld.xz * 30. + uBodyTime * 3.));
      diffuseColor.rgb *= 1. - below * .82;
      totalEmissiveRadiance += vec3(2.8, .52, .05) * veins * below * (.72 + .28 * sin(uBodyTime * 5. + veins * 9. + q.y)) + vec3(3.2, 1.2, .26) * edge + vec3(3., 1.5, .6) * uHot * (.3 + .7 * veins);
      float fres = pow(1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.), 3.6);
      totalEmissiveRadiance += uRimCol * fres * uRim * (1. + below * 1.5); }` }); m.customProgramCacheKey = () => "rf-runner"; materials.push(m); return m; };   // (one program for all of them: only their colours differ)
  const hoodie = make(0x0d0e11, 0.92), trousers = make(0x090a0c, 0.94), shoe = make(0x050506, 0.75), skin = make(0x3d2a1f, 0.8), hair = make(0x060505, 0.95);
  const J = (parent, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };
  const part = (parent, geometry, material, x = 0, y = 0, z = 0) => { geometries.push(geometry); const m = new THREE.Mesh(geometry, material); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };

  const rig = J(group, 0, HIP, 0);
  part(rig, ball(0.165, 0.115, 0.115), trousers, 0, -0.02, 0);
  const spine = J(rig, 0, 0.04, 0);
  // the trunk as one piece of cloth: hem, waist, ribs, the slope of the shoulders
  const trunk = new THREE.LatheGeometry([[0.02, -0.07], [0.15, -0.065], [0.172, -0.02], [0.17, 0.08], [0.152, 0.2], [0.172, 0.33], [0.192, 0.43], [0.184, 0.49], [0.13, 0.535], [0.066, 0.57], [0.02, 0.585]].map(([x, y]) => new THREE.Vector2(x, y)), 28);
  trunk.scale(1, 1, 0.64); trunk.computeVertexNormals();
  const chest = part(spine, trunk, hoodie);
  part(spine, ball(0.168, 0.08, 0.118), hoodie, 0, 0.515, -0.034);           // where the hood meets the shoulders
  const neck = J(spine, 0, 0.53, 0.005), headParts = [];
  headParts.push(part(neck, limb(0.048, 0.06, 1), skin, 0, 0.08, 0));
  const head = J(neck, 0, 0.08, 0.01);
  headParts.push(part(head, ball(0.09, 0.112, 0.102), skin, 0, 0.1, 0.004));
  headParts.push(part(head, ball(0.096, 0.1, 0.108), hair, 0, 0.125, -0.014));
  headParts.push(part(head, ball(0.118, 0.138, 0.13), hoodie, 0, 0.105, -0.026));          // the hood, up
  for (const side of [-1, 1]) headParts.push(part(head, ball(0.014, 0.03, 0.02), skin, side * 0.09, 0.095, 0));
  const arms = [], legs = [];
  for (const side of [1, -1]) {
    const shoulder = J(spine, side * 0.2, 0.455, 0); part(shoulder, ball(0.066, 0.062, 0.064), hoodie);
    part(shoulder, limb(0.053, 0.24, 0.86), hoodie);
    const elbow = J(shoulder, 0, -0.29, 0); part(elbow, limb(0.046, 0.21, 0.82), hoodie);
    const wrist = J(elbow, 0, -0.26, 0); part(wrist, ball(0.04, 0.03, 0.045), hoodie, 0, 0.004, 0);     // the cuff
    part(wrist, ball(0.041, 0.062, 0.022), skin, 0, -0.06, 0.004); part(wrist, ball(0.014, 0.034, 0.016), skin, side * -0.034, -0.035, 0.016);     // the hand and its thumb
    arms.push({ shoulder, elbow, wrist, side });
  }
  for (const side of [1, -1]) {
    const hip = J(rig, side * 0.092, -0.04, 0); part(hip, limb(0.082, 0.3, 0.76), trousers);
    const knee = J(hip, 0, -0.43, 0); part(knee, limb(0.06, 0.32, 0.74), trousers);
    const ankle = J(knee, 0, -0.43, 0); part(ankle, ball(0.05, 0.042, 0.13), shoe, 0, -0.045, 0.062);
    legs.push({ hip, knee, ankle, side });
  }
  // where fire can be hung on it (in the group's own space, for a figure standing with its arms open)
  const anchors = [[0.1, 0.05, 0], [-0.1, 0.05, 0], [0.1, 0.5, 0], [-0.1, 0.5, 0], [0, 0.95, 0], [0, 1.25, 0], [0.24, 1.42, 0], [-0.24, 1.42, 0], [0.5, 1.36, 0], [-0.5, 1.36, 0], [0, 1.72, 0]];

  /**
   * `phase` the stride (one unit = two steps) and `run` 0–1 how hard; `crouch` 0–1 bent over, hands towards the knees;
   * `arch` 0–1 the back and head thrown back to look up; `open` 0–1 the arms lifting out from the sides; `float` 0–1 the
   * legs hanging, the feet pointing down; `breath` a phase (one unit = one breath); `brace` 0–1 an arm thrown up before the face.
   */
  function pose({ phase = 0, run = 0, crouch = 0, arch = 0, open = 0, float = 0, breath = 0, brace = 0, sway = 0 }) {
    const a = phase * TAU, br = Math.sin(breath * TAU), still = 1 - run;
    rig.position.y = HIP + run * 0.04 * Math.sin(2 * a + 0.6) - crouch * 0.13;
    rig.rotation.set(0, 0, sway * 0.03);
    spine.rotation.set(run * 0.2 + crouch * 0.8 - arch * 0.2 + br * 0.014 * still, run * 0.16 * Math.sin(a), 0);
    chest.scale.setScalar(1 + br * 0.022 * (0.4 + still));
    neck.rotation.set(-arch * 0.62 - crouch * 0.3 + br * 0.01, 0, 0);
    for (const L of legs) { const ph = a + (L.side > 0 ? 0 : Math.PI), sw = Math.sin(ph), odd = L.side > 0 ? 0 : 1;
      L.hip.rotation.set(run * (-0.22 - 0.78 * sw) - crouch * 0.5 + float * (0.06 + odd * 0.13), 0, L.side * (0.03 + float * 0.02));
      L.knee.rotation.x = run * (0.32 + 1.3 * Math.max(0, Math.sin(ph - 1.0))) + crouch * 0.6 + float * (0.14 + odd * 0.26);
      L.ankle.rotation.x = -run * 0.18 * sw + float * 0.8 - crouch * 0.1; }
    // (an arm swings against the leg of its own side)
    for (const A of arms) { const ph = a + (A.side > 0 ? 0 : Math.PI), sw = Math.sin(ph), lead = A.side > 0 ? 1 : 0;
      A.shoulder.rotation.set(run * 0.95 * sw * (1 - brace * lead) - crouch * 0.55 + still * 0.05 - open * 0.12 - brace * lead * 1.9 + br * 0.01 * still, 0, A.side * (0.09 + open * 1.2 + run * 0.1 + crouch * 0.12));
      A.elbow.rotation.x = -(run * (1.5 + 0.22 * sw) * (1 - brace * lead) + still * 0.16 + open * 0.22 + crouch * 0.2 + brace * lead * 1.3);
      A.wrist.rotation.set(-open * 0.35, 0, A.side * open * 0.2); }
  }
  pose({});
  return { group, pose, uniforms, anchors,
    /** Through the eyes: the head is not drawn (the camera sits where it is). */
    firstPerson(on) { for (const m of headParts) m.visible = !on; },
    dispose() { for (const g of geometries) g.dispose(); for (const m of materials) { m.userData.depthMaterial?.dispose?.(); m.dispose(); } } };
}
