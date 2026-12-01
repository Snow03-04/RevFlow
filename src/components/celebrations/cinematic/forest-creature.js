// 20 000 — what runs behind you. A black beast, half as tall again as a man and twice as wide: the
// chest and arms of an ape, the head of a wolf with a goat's horns, legs that bend the way a
// hound's do, a tail. It runs hunched, reaching, its eyes two coals and a furnace in its throat.
// Round its neck a heavy gold chain, and on the chain a nameplate: HOLD.
//
// Its body is sculpted as one skin on a skeleton (see sculpt.js) and coated in fur: the same skin
// drawn again and again, each time a little further out, keeping only the hairs that reach that
// far. Teeth, claws and eyes are set into it; it is posed for any instant from the phase of its
// stride, so the chase can be drawn for any second of the music.
import * as THREE from "three";
import { lerp, NOISE } from "./base";
import { inject } from "./materials";
import { createLettering } from "./numerals";
import { createSculpt, sculptGeometry, createRig, noise3, fbm3 } from "./sculpt";

const TAU = Math.PI * 2, OUT = 0.38, HIP = 1.22, SHELLS = 12, FUR = 0.1;
const DIR = (side) => [side * Math.sin(OUT), -Math.cos(OUT), 0];
const along = (from, dir, d) => [from[0] + dir[0] * d, from[1] + dir[1] * d, from[2] + dir[2] * d];
const mid = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const SHOULDER = (side) => [side * 0.62, 2.08, 0.02], ELBOW = (side) => along(SHOULDER(side), DIR(side), 0.64), WRIST = (side) => along(ELBOW(side), DIR(side), 0.62);
const KNEE = (side) => [side * 0.3, 0.72, 0.2], HOCK = (side) => [side * 0.3, 0.38, -0.12], BALL = (side) => [side * 0.31, 0.08, 0.06];
/** A point of a hand given flat (fingers towards −y, thumb towards +z, palm towards −x), where it is on the body. */
const HAND = (side) => { const w = WRIST(side), c = Math.cos(side * OUT), s = Math.sin(side * OUT); return (x, y, z) => [w[0] + side * x * c - y * s, w[1] + side * x * s + y * c, w[2] + z]; };
const FINGERS = [0.1, 0.035, -0.03, -0.09];       // where across the hand each of the four fingers is rooted
const HORN = [[0.12, 2.54, 0.2, 0.075], [0.21, 2.72, 0.07, 0.062], [0.31, 2.9, -0.03, 0.046], [0.37, 3.08, 0.04, 0.03], [0.37, 3.2, 0.19, 0.008]];

function plan() {
  const bones = [["hips", null, [0, HIP, -0.04]], ["spine", "hips", [0, 1.42, 0]], ["chest", "spine", [0, 1.74, 0.03]], ["neck", "chest", [0, 2.2, 0.1]], ["head", "neck", [0, 2.32, 0.2]], ["jaw", "head", [0, 2.27, 0.24]],
    ["tail1", "hips", [0, 1.22, -0.26]], ["tail2", "tail1", [0, 1.06, -0.56]], ["tail3", "tail2", [0, 0.98, -0.84]]];
  for (const side of [1, -1]) { const n = side > 0 ? "L" : "R", hand = HAND(side);
    bones.push(["arm" + n, "chest", SHOULDER(side), [0, 0, side * OUT], "XZY"], ["forearm" + n, "arm" + n, ELBOW(side)], ["hand" + n, "forearm" + n, WRIST(side)], ["thumb" + n, "hand" + n, hand(-0.03, -0.08, 0.1)]);
    FINGERS.forEach((z, k) => bones.push(["finger" + k + n, "hand" + n, hand(0, -0.2, z)]));
    bones.push(["thigh" + n, "hips", [side * 0.27, 1.14, 0]], ["shin" + n, "thigh" + n, KNEE(side)], ["hock" + n, "shin" + n, HOCK(side)], ["paw" + n, "hock" + n, BALL(side)]); }
  return bones;
}

/** Fur lies in locks: the surface itself is lumped, more where the coat is long; horns are ringed. */
function coat(x, y, z, p, where) {
  if (p.horn) return 0.007 * (Math.pow(0.5 + 0.5 * Math.sin(where.u * p.length * 95 + p.horn * 9), 3) - 0.3);
  const long = p.tag; if (long < 0.05) return 0;
  return long * (0.05 * (fbm3(x * 6.5, y * 3.4, z * 6.5) - 0.44) + 0.016 * (noise3(x * 21, y * 9, z * 21) - 0.5));
}

async function carve(pause) {
  const ix = Object.fromEntries(plan().map((b, i) => [b[0], i])), parents = plan().map((b) => (b[1] ? ix[b[1]] : -1));
  const c = createSculpt({ voxel: 0.0145, blend: 0.06 });
  // (tag = how long the coat is there: 1 the mane, 0 bare hide)
  // ---- the trunk: a narrow waist under a chest like a barrel, a hump of muscle behind the neck
  c.ball(ix.hips, [0, 1.22, -0.04], 0.3, { s: [1.15, 0.9, 0.95], tag: 0.6 });
  c.cone(ix.spine, [0, 1.36, 0.02], [0, 1.6, 0.04], 0.29, 0.33, { s: [1.08, 1, 0.88], tag: 0.5 });
  c.ball(ix.chest, [0, 1.9, 0.06], 0.44, { s: [1.22, 0.95, 0.88], tag: 0.55 });
  c.ball(ix.chest, [0, 2.22, -0.14], 0.3, { s: [1.5, 0.8, 0.9], tag: 1 });
  c.cone(ix.neck, [0, 2.15, 0.04], [0, 2.32, 0.16], 0.24, 0.2, { tag: 0.9 });
  // a crest of long hair down the spine
  for (let i = 0; i < 9; i++) { const u = i / 8, y = lerp(2.5, 1.5, u), z = -0.36 - 0.1 * Math.sin(u * Math.PI) + 0.14 * u * u; c.cone(i < 2 ? ix.chest : i < 6 ? ix.chest : ix.spine, [0, y, z + 0.1], [0, y + 0.06, z - 0.07 - 0.05 * (i % 2)], 0.075, 0.02, { k: 0.03, tag: 1 }); }
  for (const side of [1, -1]) { const n = side > 0 ? "L" : "R", S = SHOULDER(side), E = ELBOW(side), W = WRIST(side), hand = HAND(side), flat = { turn: [0, 0, side * OUT] };
    c.ball(ix.chest, [side * 0.21, 1.97, 0.3], 0.2, { k: 0.08, tag: 0.4 }); c.ball(ix.chest, [side * 0.4, 1.75, -0.06], 0.22, { k: 0.1, tag: 0.6 });
    c.ball(ix.chest, [side * 0.3, 2.3, -0.02], 0.17, { k: 0.1, tag: 0.9 });                                                             // the slope from the neck to the shoulder
    // ---- arms that reach: long enough for the claws to pass the knees
    c.ball(ix["arm" + n], [side * 0.65, 2.1, 0], 0.235, { tag: 0.9 });
    c.cone(ix["arm" + n], S, E, 0.17, 0.135, { tag: 0.55 }); c.ball(ix["arm" + n], along(mid(S, E, 0.45), [0, 0, 1], 0.07), 0.14, { k: 0.06, tag: 0.5 }); c.ball(ix["arm" + n], along(mid(S, E, 0.5), [0, 0, -1], 0.07), 0.13, { k: 0.06, tag: 0.7 });
    c.cone(ix["forearm" + n], E, W, 0.14, 0.092, { tag: 0.75 }); c.ball(ix["forearm" + n], along(mid(E, W, 0.3), [side * 0.5, 0, 0.3], 0.05), 0.125, { k: 0.06, tag: 0.8 });
    c.cone(ix["forearm" + n], along(E, [0, 0, -1], 0.1), along(E, [0, 0.1, -1], 0.22), 0.07, 0.015, { k: 0.04, tag: 1 });                // a tuft at the elbow
    c.ball(ix["hand" + n], hand(0, -0.1, 0), 0.105, { ...flat, s: [0.6, 1.2, 1.05], tag: 0.3 });
    FINGERS.forEach((z, k) => { const f = ix["finger" + k + n]; c.cone(f, hand(0, -0.2, z), hand(-0.02, -0.33, z * 1.12), 0.046, 0.038, { k: 0.02, tag: 0.18 }); c.cone(f, hand(-0.02, -0.33, z * 1.12), hand(-0.07, -0.43, z * 1.2), 0.038, 0.027, { k: 0.02, tag: 0.1 }); });
    c.cone(ix["thumb" + n], hand(-0.03, -0.08, 0.1), hand(-0.06, -0.2, 0.18), 0.05, 0.036, { k: 0.02, tag: 0.18 }); c.cone(ix["thumb" + n], hand(-0.06, -0.2, 0.18), hand(-0.1, -0.29, 0.2), 0.036, 0.026, { k: 0.02, tag: 0.1 });
    // ---- legs that bend the way a hound's do: thigh forward, shank back, a long foot stood on its toes
    const K = KNEE(side), H = HOCK(side), B = BALL(side);
    c.ball(ix.hips, [side * 0.2, 1.2, -0.2], 0.24, { k: 0.1, tag: 0.7 });
    c.cone(ix["thigh" + n], [side * 0.27, 1.14, 0], K, 0.24, 0.15, { tag: 0.6 }); c.ball(ix["thigh" + n], [side * 0.3, 0.96, -0.08], 0.17, { k: 0.08, tag: 0.75 });
    c.cone(ix["shin" + n], K, H, 0.15, 0.08, { tag: 0.6 }); c.ball(ix["shin" + n], along(mid(K, H, 0.3), [0, 0, -1], 0.07), 0.125, { k: 0.06, tag: 0.7 });
    c.cone(ix["hock" + n], H, B, 0.078, 0.075, { tag: 0.35 });
    c.ball(ix["paw" + n], [B[0], 0.075, 0.13], 0.11, { s: [1.15, 0.62, 1.45], tag: 0.3 });
    for (const t of [-1, 0, 1]) c.cone(ix["paw" + n], [B[0] + t * 0.075, 0.07, 0.2], [B[0] + t * 0.105, 0.055, 0.35], 0.052, 0.042, { k: 0.02, tag: 0.15 });
    // ---- the head, its side: ruff, brow, lip, the socket of the eye, an ear, a horn
    c.ball(ix.head, [side * 0.2, 2.3, 0.14], 0.13, { k: 0.07, tag: 1 });
    c.ball(ix.head, [side * 0.075, 2.25, 0.5], 0.062, { k: 0.03, tag: 0.1 });
    c.cone(ix.head, [side * 0.15, 2.5, 0.12], [side * 0.26, 2.74, 0.02], 0.075, 0.012, { s: [1, 1, 0.5], k: 0.03, tag: 0.35 });
    for (let i = 0; i < HORN.length - 1; i++) { const a = HORN[i], b = HORN[i + 1]; c.cone(ix.head, [side * a[0], a[1], a[2]], [side * b[0], b[1], b[2]], a[3], b[3], { k: 0.012, tag: 0, horn: i + 1 }); }
  }
  // ---- the head: a wolf's, heavy in the brow, long in the muzzle
  c.ball(ix.head, [0, 2.38, 0.2], 0.2, { s: [1, 0.92, 1.08], tag: 0.5 });
  c.cone(ix.head, [-0.13, 2.44, 0.36], [0.13, 2.44, 0.36], 0.062, 0.062, { k: 0.04, tag: 0.3 });
  c.cone(ix.head, [0, 2.33, 0.34], [0, 2.275, 0.62], 0.13, 0.085, { s: [1, 0.8, 1], tag: 0.2 });
  c.ball(ix.head, [0, 2.3, 0.69], 0.052, { k: 0.02, tag: 0 });
  for (const side of [1, -1]) c.ball(ix.head, [side * 0.105, 2.4, 0.41], 0.046, { cut: true, k: 0.02 });
  c.cone(ix.jaw, [0, 2.2, 0.3], [0, 2.165, 0.58], 0.095, 0.06, { s: [1, 0.6, 1], k: 0.03, tag: 0.2 }); c.ball(ix.jaw, [0, 2.13, 0.4], 0.07, { k: 0.04, tag: 0.9 });
  // ---- the tail
  c.cone(ix.tail1, [0, 1.22, -0.26], [0, 1.06, -0.56], 0.13, 0.115, { tag: 1 }); c.cone(ix.tail2, [0, 1.06, -0.56], [0, 0.98, -0.84], 0.115, 0.085, { tag: 1 }); c.cone(ix.tail3, [0, 0.98, -0.84], [0, 1.0, -1.06], 0.085, 0.02, { tag: 1 });
  await pause();
  return c.build({ pause, relief: coat, rise: 0.035, soft: 0.06, parents });
}
let carved = null;

/**
 * `family` is the numeral face (for the pendant), `envGold` an environment for the gold to mirror
 * (a studio: gold must look like gold even in a red hell), `air` the scene's air, `light` (optional) the
 * scene's fires: `{ uniforms, pars }` where `pars` declares `vec3 firelight(vec3 world)`.
 * Returns `{ group, pose(state), pendantAt(out), uniforms, gold, word, plate, dispose }`. The group stands on its
 * feet at its origin, facing +z. `uniforms.uRim`, `uUnder` are the light on its edges and from below; `uFurTime` moves its coat.
 */
export async function createCreature({ family, envGold, air, light = null, pause = async () => {} }) {
  const group = new THREE.Group(), geometries = [], materials = [];
  const uniforms = { uRim: { value: 1 }, uUnder: { value: 0 }, uRimCol: { value: new THREE.Vector3(1.7, 0.3, 0.035) }, uUnderCol: { value: new THREE.Vector3(2.4, 0.62, 0.08) }, uFurTime: { value: 0 }, uFurLen: { value: FUR }, uFlow: { value: new THREE.Vector3(0, -0.8, -0.55) } };
  carved ??= await carve(pause);
  const rig = createRig(group), B = rig.named;
  for (const [name, parent, at, rest, order] of plan()) rig.bone(name, parent, at, rest, order);
  const skeleton = rig.skeleton(), geometry = sculptGeometry(carved); geometries.push(geometry);
  // black that drinks the light: only the tips of its coat, and whatever burns beneath it, show its shape
  const coatOf = (shell) => { const m = inject(shell > 0 ? new THREE.MeshLambertMaterial({ color: 0xffffff }) : new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, metalness: 0, envMapIntensity: 0.35 }), { air,
      uniforms: { ...uniforms, ...(light ? light.uniforms : {}), uShell: { value: shell } },
      vertexPars: /* glsl */ `attribute float aTag, aShade; uniform float uShell, uFurLen, uFurTime; uniform vec3 uFlow; varying float vFur, vShade;`,
      // every layer of the coat stands a little further off the skin, and lies back and down as hair does on something that runs
      vertex: /* glsl */ `vFur = aTag; vShade = aShade;
        { float reach = aTag * uFurLen * uShell; vec3 lay = normalize(normalize(normal) * (1. - .45 * uShell) + uFlow * uShell * .8);
          transformed += lay * reach + vec3(sin(uFurTime * 9. + position.y * 7. + position.x * 5.), 0., cos(uFurTime * 7.3 + position.z * 6.)) * reach * uShell * .12; }`,
      fragmentPars: NOISE + (light ? light.pars : `vec3 firelight(vec3 w) { return vec3(0.); }`) + /* glsl */ `uniform float uShell, uRim, uUnder; uniform vec3 uRimCol, uUnderCol; varying float vFur, vShade; float bare;`,
      color: /* glsl */ `{ vec3 q = vObject * 165., cell = floor(q), f = fract(q) - .5; float rnd = hash31(cell), h = uShell;
        // a hair is kept on this layer only if it is long enough to reach it; each thins towards its tip
        if (h > 0.) { if (vFur < .04) discard; float thick = (1. - h / (.4 + .6 * rnd)) * .72; if (thick <= 0. || length(f) > thick) discard; }
        bare = 1. - smoothstep(.03, .14, vFur);
        vec3 fur = mix(vec3(.006, .005, .005), vec3(.055, .04, .033), h * h) * (.55 + .9 * rnd) * (.65 + .7 * vnoise3(vObject * 9.));
        vec3 hide = vec3(.03, .026, .024) * (.55 + .9 * vnoise3(vObject * 38.));
        diffuseColor.rgb = mix(fur, hide, bare) * mix(.3, 1., smoothstep(.15, .9, vShade)) * mix(.35, 1., h); }`,
      surface: /* glsl */ `roughnessFactor = mix(.72, .3, bare);`,
      emissive: /* glsl */ `{ float facing = clamp(dot(normal, normalize(vViewPosition)), 0., 1.), fres = pow(1. - facing, 2.8), tip = uShell > 0. ? uShell * uShell : .12; vec3 wn = normalize(normal * mat3(viewMatrix));
        totalEmissiveRadiance += uRimCol * fres * uRim * (.35 + .65 * smoothstep(-.4, .6, wn.y)) * (.2 + 1.3 * tip) * mix(1., .35, bare) + uUnderCol * max(-wn.y, 0.) * uUnder * (.25 + .75 * fres);
        totalEmissiveRadiance += diffuseColor.rgb * firelight(vWorld) * 1.5; }` });
    m.customProgramCacheKey = () => "rf-beast-" + (shell > 0 ? "coat" : "skin") + (light ? "-lit" : ""); materials.push(m); return m; };
  rig.skin(skeleton, geometry, coatOf(0));
  const shells = []; for (let k = 1; k <= SHELLS; k++) { const shell = rig.skin(skeleton, geometry, coatOf(k / SHELLS)); shell.castShadow = false; shell.receiveShadow = false; shells.push(shell); }

  // ---- what is set into it: teeth, claws, the coals of its eyes, the furnace in its throat (each carried by the bone it grows from)
  const bone = new THREE.MeshStandardMaterial({ color: 0x7d6f5a, roughness: 0.4, envMapIntensity: 0.4 }), keratin = new THREE.MeshStandardMaterial({ color: 0x15110e, roughness: 0.35, envMapIntensity: 0.5 }); materials.push(bone, keratin);
  const set = (parent, mesh, at, aim = null) => { mesh.position.set(at[0], at[1], at[2]); if (aim) mesh.quaternion.setFromUnitVectors(UP, V.set(aim[0], aim[1], aim[2]).normalize()); mesh.castShadow = true; group.add(mesh); mesh.updateMatrixWorld(true); parent.attach(mesh); return mesh; };
  const UP = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3();
  const spike = (radius, length, bend) => { const g = new THREE.ConeGeometry(radius, length, 7, 6); g.translate(0, length / 2, 0); const p = g.getAttribute("position"); for (let i = 0; i < p.count; i++) { const y = p.getY(i) / length; p.setZ(i, p.getZ(i) + y * y * bend); } g.computeVertexNormals(); geometries.push(g); return g; };
  const fang = spike(0.024, 0.11, 0.014), canine = spike(0.036, 0.22, 0.04), claw = spike(0.03, 0.17, -0.07), talon = spike(0.034, 0.13, -0.05);
  for (let i = 0; i < 9; i++) { const u = i / 8 - 0.5, big = i === 2 || i === 6, z = 0.61 - Math.abs(u) * 0.44, x = u * 0.2;
    set(B.head, new THREE.Mesh(big ? canine : fang, bone), [x, 2.225, z], [0, -1, 0.12]);
    if (i % 2 === 0 || big) set(B.jaw, new THREE.Mesh(big ? canine : fang, bone), [x * 0.86, 2.195, z - 0.05], [0, 1, 0.16]).scale.setScalar(big ? 0.8 : 1); }
  const throat = set(B.jaw, new THREE.Mesh(new THREE.SphereGeometry(0.08, 12, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(4.2, 0.8, 0.06) })), [0, 2.21, 0.33]); throat.scale.set(1.05, 0.5, 2.4); throat.castShadow = false; geometries.push(throat.geometry); materials.push(throat.material);
  const tongue = set(B.jaw, new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), new THREE.MeshStandardMaterial({ color: 0x3a0a08, roughness: 0.3, emissive: new THREE.Color(0.5, 0.06, 0.01) })), [0, 2.2, 0.44]); tongue.scale.set(1, 0.35, 2.6); geometries.push(tongue.geometry); materials.push(tongue.material);
  const eyeMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color(22, 4.2, 0.4) }), eyeGeometry = new THREE.SphereGeometry(0.034, 12, 10); geometries.push(eyeGeometry); materials.push(eyeMaterial);
  for (const side of [-1, 1]) { set(B.head, new THREE.Mesh(eyeGeometry, eyeMaterial), [side * 0.105, 2.4, 0.385]).castShadow = false; }
  for (const side of [1, -1]) { const n = side > 0 ? "L" : "R", hand = HAND(side), tipTo = hand(-0.2, -0.56, 0), from = hand(-0.07, -0.43, 0), aim = [tipTo[0] - from[0], tipTo[1] - from[1], 0];
    FINGERS.forEach((z, k) => set(B["finger" + k + n], new THREE.Mesh(claw, bone), hand(-0.065, -0.42, z * 1.2), aim));
    set(B["thumb" + n], new THREE.Mesh(claw, bone), hand(-0.095, -0.28, 0.2), aim).scale.setScalar(0.8);
    for (const t of [-1, 0, 1]) set(B["paw" + n], new THREE.Mesh(talon, bone), [side * 0.31 + t * 0.105, 0.06, 0.36], [0, -0.25, 1]); }

  // ---- the chain: heavy links round the neck, over the hump behind it and down the chest to a point, where the nameplate hangs
  const goldMaterial = new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(1, 0.7, 0.24), metalness: 1, roughness: 0.2, envMap: envGold, envMapIntensity: 1, emissive: new THREE.Color().setRGB(0.5, 0.26, 0.03), emissiveIntensity: 0.25 }); materials.push(goldMaterial);
  // (it hangs from behind the neck, and hangs as a weight does: when the beast runs bent over, the chain falls away from its chest towards the ground)
  const HANG = [0, 1.66, 0.51], NAPE = [0, 2.44, -0.38], hung = new THREE.Group(), carried = new THREE.Group(); hung.position.set(NAPE[0], NAPE[1], NAPE[2]); carried.position.set(-NAPE[0], -NAPE[1], -NAPE[2]); hung.add(carried); group.add(hung);
  { const curve = new THREE.CatmullRomCurve3([[0, 2.44, -0.4], [-0.4, 2.36, -0.12], [-0.47, 2.1, 0.33], [-0.25, 1.82, 0.53], [0, 1.66, 0.51], [0.25, 1.82, 0.53], [0.47, 2.1, 0.33], [0.4, 2.36, -0.12]].map((p) => new THREE.Vector3(...p)), true, "catmullrom", 0.5);
    const length = curve.getLength(), count = Math.round(length / 0.125), link = new THREE.TorusGeometry(0.06, 0.02, 7, 14); link.scale(1.45, 1, 1); geometries.push(link);
    const chain = new THREE.InstancedMesh(link, goldMaterial, count), m = new THREE.Matrix4(), t = new THREE.Vector3(), n = new THREE.Vector3(), b = new THREE.Vector3(), at = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), q = new THREE.Quaternion(), basis = new THREE.Matrix4();
    for (let i = 0; i < count; i++) { const u = i / count; curve.getPointAt(u, at); curve.getTangentAt(u, t);
      n.crossVectors(t, Math.abs(t.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize(); b.crossVectors(t, n);
      // every other link lies across its neighbours, as in a real chain
      if (i % 2) basis.makeBasis(t, b, n.clone().negate()); else basis.makeBasis(t, n, b);
      q.setFromRotationMatrix(basis); m.compose(at, q, one); chain.setMatrixAt(i, m); }
    chain.castShadow = true; chain.frustumCulled = false; carried.add(chain); }
  // the nameplate: HOLD in the same face as the amounts, in polished gold on black enamel framed in gold
  const pendant = new THREE.Group(); pendant.position.set(HANG[0], HANG[1], HANG[2]); carried.add(pendant);
  const word = createLettering("HOLD", family, { finish: "metal", tone: 1, depth: 0.2, air });
  const LETTER = 0.31, plateW = word.width * LETTER + 0.14, plateH = LETTER + 0.15;
  word.mesh.scale.setScalar(LETTER); word.mesh.position.set(0, -0.1 - plateH / 2, 0.06); word.material.envMap = envGold; word.material.envMapIntensity = 1.25; pendant.add(word.mesh);
  { const enamel = new THREE.MeshStandardMaterial({ color: 0x040302, roughness: 0.72, metalness: 0.1, envMap: envGold, envMapIntensity: 0.08 }); materials.push(enamel);
    const plate = new THREE.BoxGeometry(plateW, plateH, 0.035); geometries.push(plate); const back = new THREE.Mesh(plate, enamel); back.position.set(0, -0.1 - plateH / 2, 0.005); back.castShadow = true; pendant.add(back);
    for (const [w, h, x, y] of [[plateW + 0.05, 0.03, 0, plateH / 2], [plateW + 0.05, 0.03, 0, -plateH / 2], [0.03, plateH + 0.05, plateW / 2, 0], [0.03, plateH + 0.05, -plateW / 2, 0]]) {
      const g = new THREE.BoxGeometry(w, h, 0.06); geometries.push(g); const bar = new THREE.Mesh(g, goldMaterial); bar.position.set(x, -0.1 - plateH / 2 + y, 0.012); pendant.add(bar); }
    // the two rings it hangs by
    const ring = new THREE.TorusGeometry(0.045, 0.014, 6, 12); geometries.push(ring);
    for (const side of [-1, 1]) { const loop = new THREE.Mesh(ring, goldMaterial); loop.position.set(side * plateW * 0.3, -0.07, 0.01); loop.rotation.y = Math.PI / 2; pendant.add(loop); } }
  hung.updateMatrixWorld(true); B.chest.attach(hung);

  const sides = [1, -1].map((side) => { const n = side > 0 ? "L" : "R"; return { side, arm: B["arm" + n], forearm: B["forearm" + n], hand: B["hand" + n], thumb: B["thumb" + n], fingers: FINGERS.map((_, k) => B["finger" + k + n]), thigh: B["thigh" + n], shin: B["shin" + n], hock: B["hock" + n], paw: B["paw" + n] }; });
  const target = new THREE.Vector3(), rest = new THREE.Quaternion(), aim = new THREE.Quaternion();
  /**
   * Pose it. `phase` is its stride (one unit = two steps); `run` 0–1 how hard it is running; `lean` how far it is
   * bent forward; `reach` 0–1 an arm thrown out at what it is chasing; `roar` 0–1 the jaw; `look` a point in the
   * world its head turns to; `sprawl` 0–1 thrown flat on the ground, with `roll` and `kick` (a clock for its
   * thrashing); `calm` 0–1 steadies the nameplate.
   */
  function pose({ phase = 0, run = 1, lean = 0.52, reach = 0, roar = 0, look = null, sprawl = 0, roll = 0, kick = 0, calm = 0 }) {
    const a = phase * TAU, live = run * (1 - sprawl), up = 1 - sprawl;
    B.hips.position.y = lerp(HIP + (0.12 * Math.abs(Math.sin(a)) - 0.06) * run, 0.46, sprawl);
    B.hips.rotation.set(lerp(lean * 0.3, 1.0, sprawl), 0, roll);
    B.spine.rotation.set(lerp(lean * 0.35 + 0.045 * Math.sin(2 * a) * run, 0.15, sprawl), 0.09 * Math.sin(a) * live, 0);
    B.chest.rotation.set(lerp(lean * 0.35 + 0.04 * Math.sin(2 * a + 0.6) * run, 0.15, sprawl), 0.09 * Math.sin(a) * live, 0.03 * Math.sin(a) * live);
    const bent = B.hips.rotation.x + B.spine.rotation.x + B.chest.rotation.x;
    for (const L of sides) { const ph = a + (L.side > 0 ? 0 : Math.PI), sw = Math.sin(ph), lift = Math.max(0, Math.sin(ph - 1.0));
      L.thigh.rotation.set(lerp(0.1 - 0.85 * sw * run - lean * 0.3, 0.75 + 0.3 * Math.sin(kick * 1.1 + L.side), sprawl), 0, L.side * 0.04);
      L.shin.rotation.x = lerp(-0.12 + 0.95 * lift * run, 0.35 + 0.4 * Math.sin(kick * 1.4 + L.side * 2), sprawl);
      L.hock.rotation.x = lerp(0.08 - 0.75 * lift * run - 0.18 * sw * run, -0.5, sprawl);
      L.paw.rotation.x = lerp(0.3 * Math.max(0, -sw) * run, 0.5, sprawl); }
    for (const A of sides) { const ph = a + (A.side > 0 ? Math.PI : 0), sw = Math.sin(ph), lead = A.side > 0 ? 1 : 0.25, out = reach * lead;
      A.arm.rotation.set(lerp(-0.6 - 0.8 * sw * run - out * 1.1, -2.5 + 0.3 * Math.sin(kick * 0.9 + A.side * 3), sprawl), A.side * out * 0.5, A.side * lerp(0.3 + out * 0.1, 0.55, sprawl));
      A.forearm.rotation.x = lerp(-0.9 - 0.3 * Math.sin(ph - 0.6) * run + out * 0.75, -0.45 - 0.25 * Math.sin(kick * 1.7 + A.side), sprawl);
      A.hand.rotation.set(0, 0, A.side * (0.15 + out * 0.45));
      // the claws: half closed at a run, spread wide to take hold
      const curl = lerp(0.75, 0.12, out) * up + 0.5 * sprawl;
      A.fingers.forEach((f, k) => f.rotation.set(out * (k - 1.5) * 0.16, 0, -A.side * curl * (0.9 + 0.1 * k))); A.thumb.rotation.set(-out * 0.35, 0, -A.side * curl * 0.5); }
    B.jaw.rotation.x = 0.1 + roar * 0.78 + 0.05 * Math.sin(a * 2) * live;
    B.tail1.rotation.set(0.25 - bent * 0.5 + 0.18 * Math.sin(2 * a) * run, 0.28 * Math.sin(a) * live, 0); B.tail2.rotation.set(0.12 + 0.2 * Math.sin(2 * a - 0.8) * run, 0.3 * Math.sin(a - 0.7) * live, 0); B.tail3.rotation.set(0.1 + 0.2 * Math.sin(2 * a - 1.6) * run, 0.3 * Math.sin(a - 1.4) * live, 0);
    // the head: carried level however far the back is bent, and on whatever it is after
    B.neck.rotation.set(-bent * 0.5, 0, 0); B.head.rotation.set(-bent * 0.38 + 0.04 * Math.sin(2 * a + 1) * live, 0, 0);
    if (look) { rest.copy(B.head.quaternion); B.head.lookAt(target.copy(look)); aim.copy(B.head.quaternion); B.head.quaternion.copy(rest).slerp(aim, 0.8); }
    // the nameplate hangs plumb whatever the body does, and swings with the stride
    const swing = (1 - calm * 0.7) * live, fall = bent * 0.8 * up;
    hung.rotation.set(-fall + 0.05 * Math.sin(2 * a + 0.9) * swing, 0, 0.04 * Math.sin(a + 0.2) * swing);
    pendant.rotation.set(-(bent - fall) + (0.26 * Math.sin(2 * a + 1.2) + 0.06) * swing, 0.1 * Math.sin(a + 0.4) * swing, 0.13 * Math.sin(a + 0.5) * swing - roll);
  }
  pose({});
  return { group, pose, uniforms, gold: goldMaterial, word, vertices: carved.vertices,
    /** From far off the coat needs fewer layers: every second one beyond ten metres, every third beyond twenty-five. */
    seenFrom(distance) { const every = distance > 25 ? 3 : distance > 10 ? 2 : 1; shells.forEach((shell, k) => { shell.visible = (k + 1) % every === 0 || k === shells.length - 1; }); },
    /** Where the nameplate is, in the world. */
    pendantAt(out) { group.updateWorldMatrix(true, true); return word.mesh.getWorldPosition(out); },
    plate: { width: plateW, height: plateH },
    dispose() { for (const g of geometries) g.dispose(); for (const m of materials) { m.userData?.depthMaterial?.dispose?.(); m.dispose(); } skeleton.dispose(); word.dispose(); } };
}
