// A test bench, not a celebration: whoever runs and what runs behind him, alone under plain light,
// to be looked at from any side and in any pose. Only the preview's still mode asks for it:
//   /?still=studio&who=runner&az=160&open=1&burn=.5     (az, el, dist, ty, fov; phase, run, crouch, arch, open, float; burn, ash, hot)
//   /?still=studio&who=creature&az=20&roar=1&reach=1    (phase, run, lean, reach, roar, sprawl, roll, stare)
import * as THREE from "three";
import { disposeTree } from "./base";
import { createAir } from "./materials";
import { studioEnvironment } from "./numerals";
import { createSun } from "./rig";
import { createRunner } from "./forest-runner";
import { createCreature } from "./forest-creature";

export async function create({ film, family }) {
  const q = new URLSearchParams(location.search), num = (k, d) => (q.has(k) ? Number(q.get(k)) : d), who = q.get("who") || "runner";
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.05, 200), air = createAir();
  air.set({ color: [0.1, 0.1, 0.11], sun: [0, 0, 0], density: 0, falloff: 0.05, base: 0, ceiling: 0, sharpness: 8, glow: 0 });
  scene.background = new THREE.Color(num("bg", 0.05), num("bg", 0.05), num("bg", 0.055));
  scene.environment = studioEnvironment(film, { warm: 0.4 }); scene.environmentIntensity = num("env", 0.5);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(12, 64), new THREE.MeshStandardMaterial({ color: 0x18181a, roughness: 0.9 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  const sun = createSun({ color: 0xfff0e0, intensity: num("sun", 2.6), extent: 6, mapSize: 2048, depth: 40, normalBias: 0.01, radius: 2 }); scene.add(sun.rig);
  scene.add(new THREE.HemisphereLight(0x9fb0d0, 0x202024, num("hemi", 0.5)));
  const envGold = studioEnvironment(film, { warm: 1 }), started = performance.now();
  const runner = who !== "creature" ? await createRunner({ air }) : null, creature = who !== "runner" ? await createCreature({ family, envGold, air }) : null;
  console.warn("studio built in", Math.round(performance.now() - started), "ms", runner ? "runner vertices " + runner.vertices : "", creature ? "creature vertices " + creature.vertices : "");
  if (runner) { scene.add(runner.group); runner.group.position.x = creature ? -1.2 : 0; }
  if (creature) { scene.add(creature.group); creature.group.position.x = runner ? 1.4 : 0; }
  const focus = new THREE.Vector3(), towards = new THREE.Vector3(num("lx", -0.5), num("ly", 0.8), num("lz", 0.6)), look = new THREE.Vector3();
  return { warm: [[scene, camera]],
    frame(t) {
      const az = ((num("az", 25) + t * num("spin", 0)) * Math.PI) / 180, el = (num("el", 8) * Math.PI) / 180, dist = num("dist", who === "creature" ? 6 : 3.4), ty = num("ty", who === "creature" ? 1.5 : 0.95);
      look.set(num("tx", 0), ty, num("tz", 0)); camera.position.set(look.x + Math.sin(az) * Math.cos(el) * dist, ty + Math.sin(el) * dist, look.z + Math.cos(az) * Math.cos(el) * dist); camera.lookAt(look); camera.fov = num("fov", 36); camera.updateProjectionMatrix();
      sun.aim(focus.set(0, 1, 0), towards);
      if (runner) { runner.pose({ phase: num("phase", 0), run: num("run", 0), crouch: num("crouch", 0), arch: num("arch", 0), open: num("open", 0), float: num("float", 0), breath: t * 0.4 });
        const u = runner.uniforms; u.uBodyTime.value = t; u.uBurn.value = num("burn", 0) > 0 ? 1 : 0; u.uBurnLine.value = -0.3 + 2.4 * num("burn", 0); u.uAsh.value = num("ash", 0); u.uHot.value = num("hot", 0); u.uRim.value = num("rim", 0.5); u.uFill.value = num("fill", 0); if (q.has("fill")) u.uFillFrom.value.set(-Math.sin(az) * 0.6, 0.45, -Math.cos(az) * 0.6).negate().setY(0.45).normalize(); u.uKey.value.copy(towards).normalize(); }
      if (creature) { creature.pose({ phase: num("phase", 0.1) + t * num("stride", 0), run: num("run", 1), lean: num("lean", 0.52), reach: num("reach", 0), roar: num("roar", 0.3), sprawl: num("sprawl", 0), roll: num("roll", 0), kick: t, calm: 0, look: q.has("stare") ? camera.position : null });
        creature.uniforms.uRim.value = num("rim", 0.6); creature.uniforms.uUnder.value = num("under", 0); if (creature.uniforms.uFurTime) creature.uniforms.uFurTime.value = t; creature.word.uniforms.uTime.value = t; }
      return { scene, camera, look: { exposure: num("exp", 1), bloom: 0.5, threshold: 1, vignette: 0.3, grain: 0.01, ao: num("ao", 0.8), aoRadius: 0.5, focus: dist, aperture: 0, shutter: 0, streak: 0, sharpen: 0.3 } };
    },
    dispose() { disposeTree(scene); runner?.dispose(); creature?.dispose(); scene.environment?.dispose(); envGold.dispose(); } };
}
