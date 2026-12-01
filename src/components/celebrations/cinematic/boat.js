// 5 000 — waking up in the boat.
//
// Black. Eyes open, in first person: a violet dusk over the sea, a wooden skiff, banknotes at your
// feet. The light on the horizon swells and, on the first bar of the music (second 8), the amount
// is there over the water — enormous, fluorescent pink and purple, mirrored in the sea — while
// the camera lifts out and back to show the boat alone on the open water.
import * as THREE from "three";
import { lerp, seg, smooth, easeOut, track, rng, loadImage } from "./base";
import { createFireworks, aimFireworks, createGlow } from "./kit";
import { createAmount, formatAmount } from "./numerals";
import { createAir } from "./materials";
import { createSun, createTrack, createPace, handheld, beatGrid, beatPulse } from "./rig";
import { createSky } from "./boat-sky";
import { createSea, seaHeight } from "./boat-sea";
import { createHull } from "./boat-hull";
import { createMoney, createBags, createFittings, createSleeper } from "./boat-props";

const BEAT = 0.3192, FIRST_BEAT = 0.104;                       // of the clip, measured from its first sample
// A movement with weight: it starts gently, arrives a little past where it was going and settles back.
const arrive = (x) => (x <= 0 ? 0 : 1 - Math.exp(-5.2 * x) * (Math.cos(4.6 * x) + 1.13 * Math.sin(4.6 * x)));
/** A value that moves from key to key `[time, value, seconds it takes]`, each move with that weight. */
const moves = (keys) => (t) => { let v = keys[0][1]; for (let i = 1; i < keys.length; i++) v += (keys[i][1] - keys[i - 1][1]) * arrive((t - keys[i][0]) / keys[i][2]); return v; };

export async function create({ film, milestone, symbol, symbolFirst, family, score }) {
  const reveal = score.reveal, total = score.lead + score.seconds, random = rng(41);
  const glyph = await loadImage("/globe/shopify-glyph.png");
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.05, 7000);
  const air = createAir(), sky = createSky(film, air), sea = createSea(film, { skyUniforms: sky.uniforms, air });
  scene.add(sky.dome, sea.mesh);
  const beats = beatGrid(reveal + FIRST_BEAT, BEAT, reveal, total);

  // ------------------------------------------------------------------ the boat and what is in it
  const boat = new THREE.Group(); scene.add(boat);
  const hull = createHull(film, air), fittings = createFittings(film, air, hull.sets), money = createMoney(film, air, { beats, reveal, total });
  const bags = createBags(air, glyph, money.crumple), sleeper = createSleeper(air, fittings.sets.wool);
  boat.add(hull.group, fittings.group, money.group, bags.aboard, sleeper.group); scene.add(money.flying);
  for (const b of bags.adrift) scene.add(b.mesh);

  // ------------------------------------------------------------------ light
  const sunSky = sky.uniforms.uSunDir.value, sunLight = new THREE.Vector3(sunSky.x, 0.2, sunSky.z).normalize(), neonDir = new THREE.Vector3(0, 0.15, -1).normalize();
  const key = createSun({ extent: 9, mapSize: 2048, depth: 50, bias: -0.0006, normalBias: 0.01, radius: 2.4 }); scene.add(key.rig);
  const fillA = new THREE.DirectionalLight(0xffffff, 0), fillB = new THREE.DirectionalLight(0xffffff, 0);
  fillA.position.set(0.55, 0.22, -1); fillB.position.set(-0.6, 0.3, -1); scene.add(fillA, fillB);
  // what is left of the daylight, from behind and above: it gives shape to whatever faces the camera
  const moon = new THREE.DirectionalLight(new THREE.Color().setRGB(0.5, 0.58, 1), 0.3); moon.position.set(0.5, 0.9, 1); scene.add(moon);
  const envDusk = sky.environment(0), envNeon = sky.environment(1);
  scene.environment = envDusk;

  // ------------------------------------------------------------------ the amount, standing in the sea ahead
  const amount = createAmount(formatAmount(milestone.amount), symbol, symbolFirst, family, { finish: "neon", depth: 0.34, air });
  // (as wide as the horizon allows, but never taller than the picture holds: the narrow figures would otherwise stand out of it)
  const SIZE = Math.min(74 / amount.width, 15.5), FAR = -76, block = amount.block;
  for (const part of amount.parts) { part.castShadow = false; part.receiveShadow = false; }
  block.position.set(0, 1.1 + SIZE / 2, FAR); block.scale.setScalar(SIZE); scene.add(block);
  const halo = createGlow([1, 0.14, 0.75], 150); halo.position.set(0, 8.5, FAR - 6); scene.add(halo);

  // fireworks on the beats, behind and above the amount
  const palette = [[1, 0.16, 0.72], [0.56, 0.22, 1], [1, 0.5, 0.92], [1, 0.92, 1], [0.42, 0.45, 1]], shells = [];
  for (let i = 0; i < 28; i++) { const beat = beats[Math.min(beats.length - 1, 1 + Math.round((i / 28) * (beats.length - 9) + random() * 1.4))], wide = i % 3 !== 2;      // two out of three to the sides of the amount, the third above it
    shells.push({ t: beat, x: wide ? (random() < 0.5 ? -1 : 1) * (44 + random() * 56) : (random() - 0.5) * 66, y: wide ? 9 + random() * 15 : 20 + random() * 8, z: FAR - 30 - random() * 50,
      color: palette[i % palette.length], power: wide ? 17 + random() * 10 : 13 + random() * 6, sparks: 250, rise: 14 }); }
  const fireworks = createFireworks(shells, { gravity: 3.6, size: 0.34, seed: 9 }); scene.add(fireworks);

  // ------------------------------------------------------------------ the take
  const lids = track([[0, 0], [1.25, 0], [1.72, 0.24], [2.2, 0.03], [2.85, 0.56], [3.2, 0.32], [3.85, 1.0], [4.6, 1.5], [5.82, 1.5], [5.95, 0.5], [6.1, 1.5]]);
  const haze = track([[0, 6], [1.8, 5.4], [2.9, 3.6], [3.9, 1.5], [4.7, 0]]);                       // sleep still in the eyes
  const pitch = moves([[0, 0.17], [1.7, 0.13, 1.0], [2.5, -0.1, 1.1], [3.5, -0.03, 1.0], [4.3, -0.68, 0.9], [5.15, -0.56, 0.8], [5.9, -0.02, 1.1], [7.0, 0.07, 1.0]]);
  const yaw = moves([[0, 0.56], [1.7, 0.46, 1.0], [2.5, 1.0, 1.2], [3.5, 0.0, 1.1], [4.3, 0.1, 0.9], [5.15, -0.34, 0.8], [5.9, 0.0, 1.1]]);
  const roll = moves([[0, 0.24], [1.7, 0.18, 1.2], [2.5, 0.1, 1.2], [3.5, 0.0, 1.3]]);
  const headX = moves([[0, 0.05], [2.5, -0.12, 1.2], [3.5, 0.0, 1.2]]);
  const headY = moves([[0, 0.64], [3.4, 0.98, 1.4], [4.3, 0.94, 0.9], [5.9, 1.0, 1.1]]);
  const headZ = moves([[0, 1.98], [3.4, 1.74, 1.4], [4.3, 1.66, 0.9], [5.9, 1.72, 1.1]]);
  const focusAt = track([[0, 30], [2.4, 30], [2.9, 4], [3.6, 5], [4.5, 1.3], [5.2, 1.6], [5.9, 1.7], [6.6, 40], [8, 60]]);
  const crane = createTrack([[0, 1.0, 1.72], [0.1, 1.4, 3.0], [0.6, 1.9, 5.6], [1.4, 2.3, 8.8], [2.0, 2.5, 12.0], [2.4, 2.6, 15.0]]);
  const craneAt = createPace([[reveal, 0, 0], [reveal + 1.2, 2.3], [reveal + 4.6, 9.6], [reveal + 8.5, 12.4], [total, 13.7]]);
  const eye = new THREE.Vector3(), out = new THREE.Vector3(), target = new THREE.Vector3(), tmp = new THREE.Vector3(), euler = new THREE.Euler(0, 0, 0, "YXZ");
  const qHead = new THREE.Quaternion(), qBoat = new THREE.Quaternion(), qLook = new THREE.Quaternion(), qAim = new THREE.Quaternion(), qNone = new THREE.Quaternion(), keyDir = new THREE.Vector3(), hidden = [money.group];
  const amountAt = new THREE.Vector3(0, 9, FAR);
  // the haze: thin, violet, lit towards the last of the sun and then towards the amount
  const airDusk = { color: [0.035, 0.016, 0.05], sun: [0.9, 0.27, 0.12], sunDir: sunSky, density: 0.0015, falloff: 0.02, base: 0, ceiling: 0.9, sharpness: 24, glow: 0.5 };
  const airNeon = { color: [0.03, 0.012, 0.045], sun: [1.0, 0.15, 0.8], sunDir: neonDir, density: 0.0015, falloff: 0.02, base: 0, ceiling: 0.9, sharpness: 30, glow: 0.14 };
  const look = { lids: 0, blur: 0, exposure: 1, bloom: 0.5, threshold: 1.05, vignette: 0.75, grain: 0.022, aberration: 0, sharpen: 0.22, contrast: 1.05, saturation: 1.05, ao: 0.85, aoRadius: 0.4, focus: 10, aperture: 0, shutter: 0.5,
    streak: 0.03, flare: 0, rays: [0.5, 0.5, 0, 0.95], bars: 0, flash: [0, 0, 0], fade: [0, 0, 0, 0], opacity: 1 }, shot = { scene, camera, look };

  function frame(t, film) {
    const after = t - reveal, shown = after >= 0;
    film.revealed = shown;
    // ---- the sea, the boat on it and what drifts round it
    const mid = seaHeight(0, 0.1, t), bow = seaHeight(0, -1.9, t), stern = seaHeight(0, 1.9, t), port = seaHeight(-0.6, 0, t), star = seaHeight(0.6, 0, t);
    const heave = (mid * 2 + bow + stern + port + star) / 6 * 0.94;
    boat.position.set(0, heave + 0.015, 0);
    boat.rotation.set(Math.atan2(bow - stern, 3.8) * 0.9, Math.sin(t * 0.31) * 0.012, Math.atan2(star - port, 1.2) * 0.8);
    boat.updateMatrixWorld(true);
    sea.uniforms.uTime.value = t; sea.uniforms.uBoatInv.value.copy(boat.matrixWorld).invert();
    for (let i = 0; i < bags.adrift.length; i++) { const b = bags.adrift[i], x = b.x + Math.sin(t * 0.2 + i) * 0.15, z = b.z + t * 0.03, y = seaHeight(x, z, t);
      b.mesh.position.set(x, y - b.sink, z);
      b.mesh.rotation.set(0.5 + (seaHeight(x, z - 0.3, t) - y) * 1.6 + Math.sin(t * 1.3 + i * 2) * 0.05, b.heading + t * 0.04, (seaHeight(x + 0.3, z, t) - y) * 1.6);
      sea.floats[i].set(x, z + 0.06, 0.13, 1); }
    money.time(t);
    // ---- the light: the last of the sun, then the amount
    const dawn = smooth(5.6, reveal, t), struck = shown ? 0.6 + 0.4 * easeOut(seg(after, 0, 0.5)) : 0, beat = shown ? beatPulse(beats, t, 5) : 0;
    const power = shown ? (after < 0.42 ? 0.78 + 0.22 * Math.sign(Math.sin(after * 83)) * (1 - after / 0.42) : 1) * (0.86 + 0.3 * beat) : 0;
    const su = sky.uniforms; su.uSkyTime.value = t; su.uDawn.value = shown ? 0 : dawn; su.uNeonSky.value = struck * (0.85 + 0.25 * beat);
    scene.environment = shown ? envNeon : envDusk; scene.environmentIntensity = shown ? 0.6 + 0.07 * beat : 0.55 + dawn * 0.1;
    keyDir.copy(shown ? neonDir : sunLight); key.aim(boat.position, keyDir);
    if (shown) key.light.color.setRGB(1, 0.2, 0.62); else key.light.color.setRGB(1, 0.5, 0.26);
    key.light.intensity = shown ? 0.95 * power : 1.5;
    fillA.color.setRGB(0.4, 0.14, 1); fillA.intensity = shown ? 0.7 * power : 0; fillB.color.setRGB(1, 0.3, 0.8); fillB.intensity = shown ? 0.45 * power : 0;
    const flicker = 0.86 + 0.09 * Math.sin(t * 11.3) * Math.sin(t * 7.1) + 0.05 * Math.sin(t * 23.7);
    fittings.light.intensity = 0.6 * flicker; moon.intensity = shown ? 0.5 : 0.3; fittings.glow.value = 0.8 + 0.25 * flicker;
    money.glow.set(1, 0.5, 0.85).multiplyScalar(shown ? 0.16 * power : 0);
    if (shown) { airNeon.glow = 0.14 + 0.04 * beat; air.set(airNeon); } else air.set(airDusk);
    const sk = sea.uniforms; sk.uKeyDir.value.copy(sunSky); sk.uKeyCol.value.set(5, 1.5, 0.5).multiplyScalar(shown ? 0.5 : 1);
    sk.uGlow.value = struck * (0.9 + 0.3 * beat); sk.uGlowDir.value.set(0, 0, -1);
    // ---- the amount
    block.visible = halo.visible = shown;
    const land = shown ? 1 + 0.07 * Math.exp(-after * 6) * Math.cos(after * 15) : 1;
    block.scale.setScalar(SIZE * land);
    const au = amount.uniforms; au.uTime.value = t; au.uPower.value = power;
    halo.userData.uniforms.uPower.value = shown ? (0.03 + 0.05 * Math.exp(-after * 3) + 0.015 * beat) : 0; halo.userData.uniforms.uRays.value = 0; halo.userData.uniforms.uTime.value = t;
    // ---- the head, then the crane
    const hand = handheld(t, 2), breath = Math.sin(t * 1.9);
    eye.set(headX(t) + hand[0] * 0.004, headY(t) + breath * 0.006, headZ(t)).applyMatrix4(boat.matrixWorld);
    euler.set(pitch(t) + breath * 0.007 + hand[1] * 0.006, yaw(t) + hand[0] * 0.007, roll(t) + hand[2] * 0.004); qHead.setFromEuler(euler);
    // the body is carried by the boat; the eyes keep some of the horizon
    qBoat.copy(qNone).slerp(boat.quaternion, 0.62); camera.quaternion.copy(qBoat).multiply(qHead);
    camera.position.copy(eye);
    let fov = lerp(66, 54, smooth(3.4, reveal, t));
    if (shown) {
      crane.at(craneAt(t), out); out.y += heave * 0.25;
      camera.position.lerpVectors(eye, out, smooth(0, 1.4, after));
      target.set(0, lerp(9.5, -1.6, smooth(0.3, 4.8, after)) - 5.5 * smooth(0.2, 1.6, after) * (1 - smooth(1.8, 4.6, after)), FAR);
      qLook.copy(camera.quaternion); camera.lookAt(target); qAim.copy(camera.quaternion); camera.quaternion.slerpQuaternions(qLook, qAim, easeOut(seg(after, 0, 0.9), 3));
      fov = lerp(54, 36, easeOut(seg(after, 0, 4.6), 2));
    }
    camera.fov = fov; camera.aspect = film.aspect || 16 / 9; camera.updateProjectionMatrix();
    aimFireworks(fireworks, camera, film, t);
    sea.reflect(film.renderer, scene, camera, film.size, hidden);
    // ---- the lens
    if (shown) tmp.copy(amountAt); else tmp.copy(sunSky).multiplyScalar(900).add(camera.position);
    tmp.project(camera);
    const sx = tmp.x * 0.5 + 0.5, sy = tmp.y * 0.5 + 0.5, facing = tmp.z < 1 ? 1 : 0;
    const flash = shown ? Math.exp(-after * 16) : 0, end = smooth(total - 1.35, total - 0.3, t), firstPerson = 1 - smooth(0, 1.6, after);
    look.lids = lids(t); look.blur = haze(t);                                   // the eyelids, and the sleep still in the eyes
    look.exposure = lerp(1.5, 0.88, smooth(1.3, 4.2, t)) * (shown ? 0.97 + flash * 0.15 : 1 + dawn * 0.06);
    look.bloom = shown ? 0.56 + flash * 0.3 + beat * 0.06 : 0.5 + dawn * 0.1; look.aberration = 0.0012 + look.blur * 0.001 + flash * 0.006;
    // the lens follows the eyes: the notes at your feet, then the horizon; once the crane has left, boat and amount both hold
    look.aoRadius = lerp(0.9, 0.4, firstPerson); look.focus = shown ? lerp(60, 22, smooth(0.3, 3, after)) : focusAt(t);
    look.aperture = shown ? lerp(0.0035, 0.0024, smooth(0, 2.5, after)) : lerp(0.007, 0.0035, smooth(5.8, 7, t)) * smooth(3.5, 4.5, t);   // (no lens while the eyes are still blurred: its discs would be sharper than the blur)
    look.streak = 0.03 + flash * 0.2; look.rays[0] = sx; look.rays[1] = sy; look.rays[2] = facing * (shown ? 0.035 + flash * 0.1 : 0.03 + dawn * 0.07);
    look.bars = smooth(0.2, 1.4, t) * (1 - smooth(total - 1, total - 0.2, t)); look.flash[0] = flash * 0.12; look.flash[1] = flash * 0.03; look.flash[2] = flash * 0.1; look.fade[3] = end;
    // the picture covers the page with black at the start and gives it back at the end
    look.opacity = smooth(0, 0.55, t) * (1 - smooth(total - 0.8, total - 0.05, t));
    return shot;
  }
  // everything in its place and visible, so the first frame of the music finds every shader compiled
  boat.updateMatrixWorld(true); key.aim(boat.position, neonDir); camera.position.set(0, 1, 1.7); camera.lookAt(0, 6, FAR); camera.updateMatrixWorld();
  return {
    warm: [[scene, camera]],
    frame,
    dispose() {
      scene.traverse((o) => { if (o.isMesh) { o.geometry?.dispose?.(); for (const m of Array.isArray(o.material) ? o.material : [o.material]) { m?.userData?.depthMaterial?.dispose?.(); m?.dispose?.(); } if (o.isInstancedMesh) o.dispose(); } });
      hull.dispose(); fittings.dispose(); money.dispose(); bags.dispose(); sea.dispose(); sky.dispose(); amount.dispose(); envDusk.dispose(); envNeon.dispose(); key.light.dispose();
    },
  };
}
