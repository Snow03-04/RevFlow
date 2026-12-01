// 20 000 — what runs behind you. A black thing, half as tall again as a man and twice as wide,
// that runs hunched on two legs with its arms reaching, its eyes two coals. Round its neck a heavy
// gold chain, and on the chain a nameplate: HOLD.
//
// It is built from a few shaggy solids on a skeleton of joints and posed for any instant from the
// phase of its stride alone, so the chase can be drawn for any second of the music.
import * as THREE from "three";
import { lerp } from "./base";
import { inject } from "./materials";
import { createLettering } from "./numerals";

const TAU = Math.PI * 2, HIP = 1.18;

/** Ragged: every vertex pushed out along its normal by a different amount, so no outline is smooth. */
function shag(geometry, amount, salt = 1) {
  const p = geometry.getAttribute("position"), n = geometry.getAttribute("normal");
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), h = Math.sin(x * 91.7 + y * 313.3 + z * 157.1 + salt * 17.3) * 43758.5453, k = h - Math.floor(h);
    const spike = Math.pow(k, 2.4) * amount;
    p.setXYZ(i, x + n.getX(i) * spike, y + n.getY(i) * spike, z + n.getZ(i) * spike);
  }
  // (the normals stay those of the smooth solid underneath: the outline is ragged, the light on it is not faceted)
  return geometry;
}
const blob = (rx, ry, rz, spikes, salt, detail = 4) => { const g = new THREE.IcosahedronGeometry(1, detail); g.scale(rx, ry, rz);
  const p = g.getAttribute("position"), n = g.getAttribute("normal"); for (let i = 0; i < p.count; i++) { const x = p.getX(i) / (rx * rx), y = p.getY(i) / (ry * ry), z = p.getZ(i) / (rz * rz), l = Math.hypot(x, y, z) || 1; n.setXYZ(i, x / l, y / l, z / l); }
  return shag(g, spikes, salt); };
/** A limb hanging from its joint: a capsule from the origin down `length`, thinner at its far end. */
function limb(radius, length, taper, spikes, salt) {
  const g = new THREE.CapsuleGeometry(radius, length, 6, 18, 8); g.translate(0, -length / 2, 0);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) { const k = lerp(1, taper, Math.min(1, Math.max(0, -p.getY(i) / length))); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
  g.computeVertexNormals();
  return shag(g, spikes, salt);
}

/**
 * `family` is the numeral face (for the pendant), `envGold` an environment for the gold to mirror
 * (a studio: gold must look like gold even in a red hell), `air` the scene's air.
 * Returns `{ group, pose(state), pendantAt(out), uniforms, gold, dispose }`. The group stands on its
 * feet at its origin, facing +z. `uniforms.uRim`, `uUnder` are the light on its edges and from below.
 */
export function createCreature({ family, envGold, air }) {
  const group = new THREE.Group(), geometries = [];
  const uniforms = { uRim: { value: 1 }, uUnder: { value: 0 }, uRimCol: { value: new THREE.Vector3(1.7, 0.3, 0.035) }, uUnderCol: { value: new THREE.Vector3(2.4, 0.62, 0.08) } };
  // black that drinks the light: only its edges, and whatever burns beneath it, show its shape
  const body = inject(new THREE.MeshStandardMaterial({ color: 0x030202, roughness: 0.62, metalness: 0, envMapIntensity: 0.3 }), { air, uniforms,
    fragmentPars: /* glsl */ `uniform float uRim, uUnder; uniform vec3 uRimCol, uUnderCol;`,
    emissive: /* glsl */ `{ float fres = pow(1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.), 3.2); vec3 wn = normalize(normal * mat3(viewMatrix));
      totalEmissiveRadiance += uRimCol * fres * uRim * (.35 + .65 * smoothstep(-.4, .6, wn.y)) + uUnderCol * max(-wn.y, 0.) * uUnder * (.25 + .75 * fres); }` });
  const J = (parent, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };
  const part = (parent, geometry, x = 0, y = 0, z = 0, material = body) => { geometries.push(geometry); const m = new THREE.Mesh(geometry, material); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; };

  // ---- the trunk
  const rig = J(group, 0, HIP, 0);
  part(rig, blob(0.36, 0.3, 0.32, 0.1, 1));
  const spine = J(rig, 0, 0.16, 0.02);
  part(spine, blob(0.5, 0.36, 0.4, 0.12, 2), 0, 0.3, 0.02);
  part(spine, blob(0.6, 0.5, 0.46, 0.16, 3, 4), 0, 0.64, 0);
  // a mane of spines down its back
  for (let i = 0; i < 11; i++) { const g = new THREE.ConeGeometry(0.07 - i * 0.003, 0.34 + (i % 3) * 0.12, 5); g.translate(0, 0.17, 0); const m = part(spine, g, (i % 2 ? 0.06 : -0.06), 1.12 - i * 0.1, -0.2 - Math.sin((i / 10) * Math.PI) * 0.24); m.rotation.x = -1.0 - i * 0.05; }
  // ---- the head: low between the shoulders, a long jaw, two horns, two coals
  const neck = J(spine, 0, 0.98, 0.2), head = J(neck);
  part(head, blob(0.23, 0.22, 0.27, 0.07, 4), 0, 0.1, 0.06);
  { const g = new THREE.ConeGeometry(0.17, 0.42, 14, 4); g.rotateX(Math.PI / 2); part(head, shag(g, 0.03, 5), 0, 0.04, 0.4); }
  const jaw = J(head, 0, -0.04, 0.16);
  { const g = new THREE.ConeGeometry(0.13, 0.4, 7); g.rotateX(Math.PI / 2); g.scale(1, 0.5, 1); part(jaw, g, 0, -0.04, 0.2); }
  const fang = new THREE.ConeGeometry(0.02, 0.1, 4); geometries.push(fang);
  const bone = new THREE.MeshStandardMaterial({ color: 0x8a7a66, roughness: 0.6 });
  for (let i = 0; i < 7; i++) { const u = (i / 6 - 0.5), up = new THREE.Mesh(fang, bone); up.position.set(u * 0.2, -0.045, 0.3 + (0.25 - Math.abs(u) * 0.5) * 0.5); up.rotation.x = Math.PI; head.add(up);
    const down = new THREE.Mesh(fang, bone); down.position.set(u * 0.17, 0.02, 0.16 + (0.25 - Math.abs(u) * 0.5) * 0.5); jaw.add(down); }
  // the fire inside it shows when the jaw opens
  const throat = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 0.5, 0.04) })); throat.position.set(0, -0.03, 0.2); head.add(throat); geometries.push(throat.geometry);
  for (const side of [-1, 1]) {
    const g = new THREE.ConeGeometry(0.075, 0.62, 7, 8); g.translate(0, 0.31, 0);
    { const p = g.getAttribute("position"); for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setZ(i, p.getZ(i) - y * y * 0.9); p.setX(i, p.getX(i) + side * y * y * 0.35); } g.computeVertexNormals(); }
    const horn = part(head, g, side * 0.17, 0.24, 0.02); horn.rotation.set(-0.5, 0, -side * 0.5);
  }
  const eyeMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color(22, 4.2, 0.4) }), eyeGeometry = new THREE.SphereGeometry(0.052, 12, 10); geometries.push(eyeGeometry);
  for (const side of [-1, 1]) { const eye = new THREE.Mesh(eyeGeometry, eyeMaterial); eye.position.set(side * 0.105, 0.16, 0.27); head.add(eye); }

  // ---- arms that reach: long enough for the claws to pass the knees
  const arms = [], legs = [], claw = new THREE.ConeGeometry(0.035, 0.3, 5); claw.translate(0, -0.15, 0); claw.rotateX(Math.PI); geometries.push(claw);
  for (const side of [1, -1]) {
    const shoulder = J(spine, side * 0.6, 0.8, 0.04); part(shoulder, blob(0.23, 0.2, 0.22, 0.1, 6 + side), 0, 0.02, 0);
    part(shoulder, limb(0.15, 0.56, 0.82, 0.07, 7 + side));
    const elbow = J(shoulder, 0, -0.62, 0); part(elbow, limb(0.12, 0.58, 0.72, 0.06, 9 + side));
    const hand = J(elbow, 0, -0.66, 0); part(hand, blob(0.12, 0.15, 0.12, 0.04, 11 + side), 0, -0.06, 0.02);
    for (let i = 0; i < 4; i++) { const c = new THREE.Mesh(claw, bone); c.position.set((i - 1.5) * 0.06, -0.16, 0.05); c.rotation.x = 0.5; c.rotation.z = (i - 1.5) * 0.14; hand.add(c); }
    arms.push({ shoulder, elbow, hand, side });
  }
  for (const side of [1, -1]) {
    const hip = J(rig, side * 0.25, -0.06, 0); part(hip, limb(0.19, 0.5, 0.72, 0.08, 13 + side));
    const knee = J(hip, 0, -0.62, 0); part(knee, limb(0.125, 0.5, 0.66, 0.05, 15 + side));
    const ankle = J(knee, 0, -0.6, 0); part(ankle, blob(0.13, 0.09, 0.3, 0.03, 17 + side), 0, -0.04, 0.13);
    for (let i = 0; i < 3; i++) { const c = new THREE.Mesh(claw, bone); c.position.set((i - 1) * 0.08, -0.04, 0.4); c.rotation.x = Math.PI / 2 + 0.3; ankle.add(c); }
    legs.push({ hip, knee, ankle, side });
  }

  // ---- the chain: heavy links round the neck and down the chest to a point, where the nameplate hangs
  const goldMaterial = new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(1, 0.7, 0.24), metalness: 1, roughness: 0.2, envMap: envGold, envMapIntensity: 1, emissive: new THREE.Color().setRGB(0.5, 0.26, 0.03), emissiveIntensity: 0.25 });
  const HANG = new THREE.Vector3(0, 0.34, 0.63);
  { const curve = new THREE.CatmullRomCurve3([[0, 1.03, -0.24], [-0.3, 1.0, 0.0], [-0.4, 0.8, 0.42], [-0.22, 0.52, 0.59], [0, 0.34, 0.63], [0.22, 0.52, 0.59], [0.4, 0.8, 0.42], [0.3, 1.0, 0.0]].map((p) => new THREE.Vector3(...p)), true, "catmullrom", 0.5);
    const length = curve.getLength(), count = Math.round(length / 0.105), link = new THREE.TorusGeometry(0.05, 0.017, 7, 14); link.scale(1.45, 1, 1); geometries.push(link);
    const chain = new THREE.InstancedMesh(link, goldMaterial, count), m = new THREE.Matrix4(), t = new THREE.Vector3(), n = new THREE.Vector3(), b = new THREE.Vector3(), at = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), q = new THREE.Quaternion(), basis = new THREE.Matrix4();
    for (let i = 0; i < count; i++) { const u = i / count; curve.getPointAt(u, at); curve.getTangentAt(u, t);
      n.crossVectors(t, Math.abs(t.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize(); b.crossVectors(t, n);
      // every other link lies across its neighbours, as in a real chain
      if (i % 2) basis.makeBasis(t, b, n.clone().negate()); else basis.makeBasis(t, n, b);
      q.setFromRotationMatrix(basis); m.compose(at, q, one); chain.setMatrixAt(i, m); }
    chain.castShadow = true; chain.frustumCulled = false; spine.add(chain); }
  // the nameplate: HOLD in the same face as the amounts, in polished gold on black enamel framed in gold
  const pendant = J(spine, HANG.x, HANG.y, HANG.z), word = createLettering("HOLD", family, { finish: "metal", tone: 1, depth: 0.2, air });
  const LETTER = 0.31, plateW = word.width * LETTER + 0.14, plateH = LETTER + 0.15;
  word.mesh.scale.setScalar(LETTER); word.mesh.position.set(0, -0.1 - plateH / 2, 0.06); word.material.envMap = envGold; word.material.envMapIntensity = 1.25; pendant.add(word.mesh);
  { const enamel = new THREE.MeshStandardMaterial({ color: 0x040302, roughness: 0.72, metalness: 0.1, envMap: envGold, envMapIntensity: 0.08 });
    const plate = new THREE.BoxGeometry(plateW, plateH, 0.035); geometries.push(plate); const back = new THREE.Mesh(plate, enamel); back.position.set(0, -0.1 - plateH / 2, 0.005); back.castShadow = true; pendant.add(back);
    for (const [w, h, x, y] of [[plateW + 0.05, 0.03, 0, plateH / 2], [plateW + 0.05, 0.03, 0, -plateH / 2], [0.03, plateH + 0.05, plateW / 2, 0], [0.03, plateH + 0.05, -plateW / 2, 0]]) {
      const g = new THREE.BoxGeometry(w, h, 0.06); geometries.push(g); const bar = new THREE.Mesh(g, goldMaterial); bar.position.set(x, -0.1 - plateH / 2 + y, 0.012); pendant.add(bar); }
    // the two rings it hangs by
    const ring = new THREE.TorusGeometry(0.045, 0.014, 6, 12); geometries.push(ring);
    for (const side of [-1, 1]) { const loop = new THREE.Mesh(ring, goldMaterial); loop.position.set(side * plateW * 0.3, -0.07, 0.01); loop.rotation.y = Math.PI / 2; pendant.add(loop); } }

  const target = new THREE.Vector3(), rest = new THREE.Quaternion(), aim = new THREE.Quaternion();
  /**
   * Pose it. `phase` is its stride (one unit = two steps); `run` 0–1 how hard it is running; `lean` how far it is
   * bent forward; `reach` 0–1 an arm thrown out at what it is chasing; `roar` 0–1 the jaw; `look` a point in the
   * world its head turns to; `sprawl` 0–1 thrown flat on the ground, with `roll` and `kick` (a clock for its
   * thrashing); `calm` 0–1 steadies the nameplate.
   */
  function pose({ phase = 0, run = 1, lean = 0.52, reach = 0, roar = 0, look = null, sprawl = 0, roll = 0, kick = 0, calm = 0 }) {
    const a = phase * TAU, live = run * (1 - sprawl);
    rig.position.y = lerp(HIP + (0.12 * Math.abs(Math.sin(a)) - 0.06) * run, 0.44, sprawl);
    rig.rotation.set(sprawl * 1.0, 0, roll);
    spine.rotation.set(lerp(lean + 0.07 * Math.sin(2 * a) * run, 0.3, sprawl), 0.14 * Math.sin(a) * live, 0);
    for (const L of legs) { const ph = a + (L.side > 0 ? 0 : Math.PI), sw = Math.sin(ph);
      L.hip.rotation.x = lerp(-0.3 - 0.9 * sw * run, 0.55 + 0.35 * Math.sin(kick * 1.1 + L.side), sprawl);
      L.knee.rotation.x = lerp(0.42 + 1.05 * Math.max(0, Math.sin(ph - 1.0)) * run, 0.5 + 0.45 * Math.sin(kick * 1.4 + L.side * 2), sprawl);
      L.ankle.rotation.x = lerp(-0.12 - 0.45 * Math.max(0, Math.sin(ph - 2.3)) * run, 0.7, sprawl); }
    for (const A of arms) { const ph = a + (A.side > 0 ? Math.PI : 0), sw = Math.sin(ph), lead = A.side > 0 ? 1 : 0.25;
      A.shoulder.rotation.x = lerp(-0.6 - 0.8 * sw * run - reach * lead * 1.1, -2.5 + 0.3 * Math.sin(kick * 0.9 + A.side * 3), sprawl);
      A.shoulder.rotation.z = A.side * lerp(0.3 + reach * lead * 0.1, 0.55, sprawl);
      A.elbow.rotation.x = lerp(-0.9 - 0.3 * Math.sin(ph - 0.6) * run + reach * lead * 0.75, -0.45 - 0.25 * Math.sin(kick * 1.7 + A.side), sprawl); }
    jaw.rotation.x = 0.12 + roar * 0.62 + 0.05 * Math.sin(a * 2) * live;
    // the head: on whatever it is after
    head.quaternion.identity(); neck.rotation.set(-spine.rotation.x * 0.9 - rig.rotation.x * 0.7, 0, 0);
    if (look) { group.updateWorldMatrix(true, true); rest.copy(neck.quaternion); neck.lookAt(target.copy(look)); aim.copy(neck.quaternion); neck.quaternion.copy(rest).slerp(aim, 0.82); }
    // the nameplate hangs plumb whatever the body does, and swings with the stride
    const swing = (1 - calm * 0.7) * live;
    pendant.rotation.set(-(spine.rotation.x + rig.rotation.x) + (0.26 * Math.sin(2 * a + 1.2) + 0.06) * swing, 0.1 * Math.sin(a + 0.4) * swing, 0.13 * Math.sin(a + 0.5) * swing - roll);
  }
  pose({});
  return { group, pose, uniforms, gold: goldMaterial, word,
    /** Where the nameplate is, in the world. */
    pendantAt(out) { group.updateWorldMatrix(true, true); return word.mesh.getWorldPosition(out); },
    plate: { width: plateW, height: plateH },
    dispose() { for (const g of geometries) g.dispose(); body.dispose(); body.userData.depthMaterial?.dispose?.(); bone.dispose(); eyeMaterial.dispose(); goldMaterial.dispose(); throat.material.dispose(); word.dispose(); } };
}
