// A test bench, not a celebration: the baked surfaces, the solid numerals in each finish, the sun
// with its shadow and the film's depth effects, side by side. Only the preview's still mode asks for it.
import * as THREE from "three";
import { disposeTree } from "./base";
import { bake, BARK, CHARRED, ASH, ROCK, PLANKS, GOLD_PLATE, MARBLE } from "./bake";
import { surfaceMaterial, createAir } from "./materials";
import { createAmount, studioEnvironment } from "./numerals";
import { createSun } from "./rig";
import { growTree, skinTree } from "./trees";

export async function create({ film, family }) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.3, 2000);
  const air = createAir();
  air.set({ color: [0.32, 0.36, 0.44], sun: [1.2, 0.9, 0.6], density: 0.004, falloff: 0.05, base: 0, ceiling: 0.9, sharpness: 10, glow: 1 });
  const glow = { value: 2.5 }, time = { value: 0 };
  const sets = { bark: bake(film, BARK, { relief: 2.2 }), charred: bake(film, CHARRED, { relief: 2.4 }), ash: bake(film, ASH, { relief: 1.6 }), rock: bake(film, ROCK, { relief: 2 }),
    planks: bake(film, PLANKS, { relief: 1.4 }), gold: bake(film, GOLD_PLATE, { relief: 0.6 }), marble: bake(film, MARBLE, { relief: 0.3 }) };
  scene.environment = studioEnvironment(film, { warm: 0.6 }); scene.environmentIntensity = 0.3;
  scene.background = new THREE.Color(0.02, 0.022, 0.03);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(240, 240, 1, 1), surfaceMaterial(sets.ash, { air, glow: { color: [3, 0.6, 0.06], uniform: glow, time } }));
  ground.geometry.rotateX(-Math.PI / 2); { const uv = ground.geometry.getAttribute("uv"); for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 30, uv.getY(i) * 30); }
  ground.receiveShadow = true; scene.add(ground);
  const pad = (set, x, opts = {}) => { const m = new THREE.Mesh(new THREE.BoxGeometry(7, 0.3, 7), surfaceMaterial(set, { air, ...opts })); m.position.set(x, 0.15, 6); m.castShadow = m.receiveShadow = true; scene.add(m);
    const uv = m.geometry.getAttribute("uv"); for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 1.2, uv.getY(i) * 1.2); return m; };
  pad(sets.planks, -12); pad(sets.marble, -4, { metalness: 1 }); pad(sets.gold, 4, { metalness: 1 }); pad(sets.rock, 12);
  const trunk = (set, x, z, opts = {}) => { const g = new THREE.CylinderGeometry(0.55, 0.75, 14, 28, 8); const uv = g.getAttribute("uv"); for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2, uv.getY(i) * 3.2);
    const m = new THREE.Mesh(g, surfaceMaterial(set, { air, ...opts })); m.position.set(x, 7, z); m.castShadow = m.receiveShadow = true; scene.add(m); };
  trunk(sets.bark, -9, -4); trunk(sets.charred, -5.5, -6, { glow: { color: [4, 0.7, 0.05], uniform: glow, time } }); trunk(sets.bark, 8, -7); trunk(sets.charred, 11, -3, { glow: { color: [4, 0.7, 0.05], uniform: glow, time } });
  const ball = new THREE.Mesh(new THREE.SphereGeometry(1.6, 64, 32), new THREE.MeshPhysicalMaterial({ color: new THREE.Color().setRGB(1, 0.72, 0.3), metalness: 1, roughness: 0.12 })); ball.position.set(0, 1.9, 6); ball.castShadow = true; scene.add(ball);

  const amounts = [];
  const place = (finish, tone, x, y, z, size) => { const a = createAmount("20 000", "€", false, family, { finish, tone, air }); a.block.position.set(x, y, z); a.block.scale.setScalar(size); scene.add(a.block); amounts.push(a); return a; };
  place("metal", 1, -7.2, 5.6, 0, 2.6); place("metal", 0, 7.2, 5.6, 0, 2.6); place("neon", 1, -7.2, 2.2, 0.5, 2.6); place("molten", 1, 7.2, 2.2, 0.5, 2.6);

  // grown trees, one of each kind and seed, in a row behind the bench
  { const kinds = [["hardwood", 3, 22, 0.55], ["conifer", 5, 30, 0.5], ["snag", 7, 20, 0.6], ["hardwood", 11, 26, 0.7], ["conifer", 13, 34, 0.6], ["hardwood", 17, 18, 0.4], ["snag", 19, 24, 0.75]];
    const bark = surfaceMaterial(sets.charred, { air, glow: { color: [4, 0.7, 0.05], uniform: glow, time } });
    kinds.forEach(([kind, seed, height, girth], i) => { const tree = growTree(kind, seed, { height, girth }); const mesh = new THREE.Mesh(skinTree(tree), bark); mesh.position.set((i - 3) * 13, 0, -26 - (i % 2) * 8); mesh.castShadow = mesh.receiveShadow = true; scene.add(mesh);
      if (i === 0) console.warn("lab tree", kind, "triangles", mesh.geometry.index.count / 3, "limbs", tree.limbs.length, "reach", tree.reach.toFixed(1)); }); }
  const sun = createSun({ color: 0xfff1dc, intensity: 2.4, extent: 120, mapSize: 2048 }); scene.add(sun.rig);
  scene.add(new THREE.HemisphereLight(0x8fa6c8, 0x1a1410, 0.25));
  const q = new URLSearchParams(location.search), num = (k, d) => (q.has(k) ? Number(q.get(k)) : d);
  const focus = new THREE.Vector3(0, 3, 0), towards = new THREE.Vector3(-0.45, 0.72, 0.52);

  return {
    warm: [[scene, camera]],
    frame(t) {
      time.value = t;
      const a = t * 0.25; camera.position.set(num("cx", Math.sin(a) * 8), num("cy", 4.6 + Math.sin(t * 0.4) * 1.2), num("cz", 24 - Math.cos(a) * 3)); camera.lookAt(num("tx", 0), num("ty", 3.8), num("tz", 0)); camera.fov = num("fov", 40); camera.updateProjectionMatrix();
      sun.aim(focus, towards);
      for (const m of amounts) { m.uniforms.uTime.value = t; m.uniforms.uPower.value = 1; m.uniforms.uSweep.value = ((t * 0.6) % 4) - 2; }
      return { scene, camera, look: { exposure: 1, bloom: 0.75, threshold: 1, vignette: 0.5, grain: 0.02, ao: num("ao", 1), aoRadius: 1.1, focus: num("focus", camera.position.distanceTo(focus)), aperture: num("dof", 0.006), shutter: num("shutter", 0.5), streak: 0.3, sharpen: num("sharpen", 0.35) } };
    },
    dispose() { disposeTree(scene); for (const s of Object.values(sets)) s.dispose(); for (const a of amounts) a.dispose(); scene.environment?.dispose(); },
  };
}
