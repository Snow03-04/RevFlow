// What is in the boat with you: banknotes (loose, banded, and later raining), Shopify bags, a storm
// lantern, oars, a coil of rope — and you, under a wool blanket on the stern seat.
import * as THREE from "three";
import { rng, lerp, smooth, canvasTexture, drawBag } from "./base";
import { bake, bakeTexture } from "./bake";
import { inject, surfaceMaterial } from "./materials";
import { HULL, hullHalf, hullSheer, stationOf, merge, moved, plank } from "./boat-hull";

// ------------------------------------------------------------------------------------------------ banknotes
/** An invented note: 500 of the Revflow reserve — guilloche, a boat under a low sun, a foil stripe. */
function drawNote(ctx, w, h) {
  const g = ctx.createLinearGradient(0, 0, w, h); g.addColorStop(0, "#f4eddc"); g.addColorStop(0.5, "#f0e1e4"); g.addColorStop(1, "#e2d5ee"); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  ctx.lineWidth = 1;
  for (let i = -4; i < 72; i++) { ctx.strokeStyle = `rgba(118,70,170,${0.15 + 0.09 * Math.sin(i * 0.7)})`; ctx.beginPath();
    for (let x = 0; x <= w; x += 8) { const y = i * 8 + Math.sin(x * 0.012 + i * 0.35) * 14 + Math.sin(x * 0.031) * 5; if (x) ctx.lineTo(x, y); else ctx.moveTo(x, y); } ctx.stroke(); }
  const cx = w * 0.225, cy = h * 0.5, inks = ["rgba(86,40,150,.8)", "rgba(196,52,140,.62)", "rgba(60,30,120,.62)", "rgba(214,90,160,.5)", "rgba(40,20,90,.72)", "rgba(150,60,170,.5)"];
  for (let k = 0; k < 6; k++) { ctx.strokeStyle = inks[k]; ctx.lineWidth = 1.3; ctx.beginPath();
    for (let a = 0; a <= Math.PI * 2 + 0.01; a += 0.004) { const rr = 168 - k * 13 + (27 - k * 3) * Math.sin(a * (11 + k * 6) + k), x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr; if (a) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
    ctx.closePath(); ctx.stroke(); }
  // the medallion
  ctx.fillStyle = "#f6efe2"; ctx.beginPath(); ctx.arc(cx, cy, 84, 0, 7); ctx.fill(); ctx.strokeStyle = "#45267f"; ctx.lineWidth = 4; ctx.stroke();
  ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(cx, cy, 75, 0, 7); ctx.stroke();
  ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, 72, 0, 7); ctx.clip();
  ctx.strokeStyle = "#c2358e"; ctx.lineWidth = 2; for (let i = 0; i < 13; i++) { const a = Math.PI + (i / 12) * Math.PI; ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * 30, cy + 8 + Math.sin(a) * 30); ctx.lineTo(cx + Math.cos(a) * 80, cy + 8 + Math.sin(a) * 80); ctx.stroke(); }
  ctx.fillStyle = "#c2358e"; ctx.beginPath(); ctx.arc(cx, cy + 8, 24, Math.PI, 0); ctx.fill();
  ctx.fillStyle = "#f6efe2"; ctx.fillRect(cx - 90, cy + 8, 180, 90);
  ctx.strokeStyle = "#45267f"; ctx.lineWidth = 2.2; for (let i = 0; i < 6; i++) { ctx.beginPath(); for (let x = -80; x <= 80; x += 4) { const y = cy + 16 + i * 10 + Math.sin(x * 0.11 + i * 1.3) * 3; if (x > -80) ctx.lineTo(cx + x, y); else ctx.moveTo(cx + x, y); } ctx.stroke(); }
  ctx.fillStyle = "#2c1660"; ctx.beginPath(); ctx.moveTo(cx - 34, cy + 6); ctx.quadraticCurveTo(cx, cy + 30, cx + 38, cy + 2); ctx.lineTo(cx + 22, cy + 18); ctx.lineTo(cx - 24, cy + 18); ctx.closePath(); ctx.fill();
  ctx.restore();
  // the value
  ctx.textBaseline = "middle"; ctx.textAlign = "center"; ctx.font = "900 232px 'Arial Black', Arial, sans-serif";
  const vg = ctx.createLinearGradient(0, h * 0.2, 0, h * 0.8); vg.addColorStop(0, "#c2358e"); vg.addColorStop(0.55, "#5b2aa0"); vg.addColorStop(1, "#2c1660");
  ctx.fillStyle = "rgba(40,16,80,.22)"; ctx.fillText("500", w * 0.757, h * 0.53 + 5);
  ctx.fillStyle = vg; ctx.fillText("500", w * 0.75, h * 0.53); ctx.strokeStyle = "rgba(246,239,226,.8)"; ctx.lineWidth = 2; ctx.strokeText("500", w * 0.75, h * 0.53);
  ctx.save(); ctx.globalCompositeOperation = "source-atop"; ctx.strokeStyle = "rgba(246,239,226,.3)"; ctx.lineWidth = 1.2; for (let i = 0; i < 90; i++) { ctx.beginPath(); ctx.moveTo(w * 0.5 + i * 7, h * 0.2); ctx.lineTo(w * 0.5 + i * 7 - 120, h * 0.86); ctx.stroke(); } ctx.restore();
  ctx.fillStyle = "#3a1d74"; ctx.font = "900 58px 'Arial Black', Arial, sans-serif"; ctx.textAlign = "left"; ctx.fillText("500", 44, 62); ctx.textAlign = "right"; ctx.fillText("500", w - 44, h - 56);
  ctx.font = "700 30px Arial, sans-serif"; ctx.textAlign = "center"; try { ctx.letterSpacing = "9px"; } catch { /* default tracking */ }
  ctx.fillText("REVFLOW  ·  RESERVA  DO  MAR", w * 0.62, 50); ctx.font = "700 21px Arial, sans-serif"; ctx.fillStyle = "#b03285"; ctx.fillText("QUINHENTOS", w * 0.75, h - 84);
  try { ctx.letterSpacing = "3px"; } catch { /* default tracking */ }
  ctx.fillStyle = "#2c1660"; ctx.font = "700 24px 'Courier New', monospace"; ctx.textAlign = "left"; ctx.fillText("RF 5000 2611 30", 46, h - 50);
  try { ctx.letterSpacing = "0px"; } catch { /* default tracking */ }
  // the foil stripe
  const fx = w * 0.47, fw = w * 0.042, fg = ctx.createLinearGradient(0, 30, 0, h - 30); ["#f7c6ea", "#b8e6ff", "#fff3c2", "#e7b3ff", "#b6ffe6", "#f7c6ea"].forEach((c, i) => fg.addColorStop(i / 5, c));
  ctx.fillStyle = fg; ctx.fillRect(fx, 30, fw, h - 60); ctx.strokeStyle = "rgba(70,40,130,.45)"; ctx.lineWidth = 1; for (let y = 34; y < h - 34; y += 9) { ctx.beginPath(); ctx.moveTo(fx, y); ctx.lineTo(fx + fw, y + 7); ctx.stroke(); }
  ctx.strokeStyle = "#45267f"; ctx.lineWidth = 5; ctx.strokeRect(20, 20, w - 40, h - 40); ctx.lineWidth = 1.4; ctx.strokeRect(30, 30, w - 60, h - 60);
}
/** Where the note shines: green = roughness, blue = metal (the foil), drawn on the same layout. */
function drawNoteGloss(ctx, w, h) {
  ctx.fillStyle = "rgb(255,196,0)"; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "rgb(255,150,0)"; ctx.textBaseline = "middle"; ctx.textAlign = "center"; ctx.font = "900 232px 'Arial Black', Arial, sans-serif"; ctx.fillText("500", w * 0.75, h * 0.53);
  ctx.beginPath(); ctx.arc(w * 0.225, h * 0.5, 84, 0, 7); ctx.fill();
  ctx.fillStyle = "rgb(255,56,255)"; ctx.fillRect(w * 0.47, 30, w * 0.042, h - 60);
}
// folds, crumples and the tooth of the paper
const CRUMPLE = /* glsl */ `
float paper(vec2 uv) { vec3 c = pcell(uv * 5. + (pfbm3(uv * 3., vec2(3.)) - .5) * 1.2, vec2(5.)); float crease = smoothstep(.0, .12, c.y - c.x);
  float fold = smoothstep(.0, .012, abs(uv.x - .5)) * .5 + smoothstep(.0, .01, abs(uv.y - .5)) * .25;
  return crease * .35 + c.z * .16 + fold * .3 + pfbm(uv * 60., vec2(60.)) * .1 + pfbm3(uv * 4. + 7., vec2(4.)) * .3; }
void main() { float e = 1. / uSize, h = paper(vUv), hx = paper(vUv + vec2(e, 0.)), hy = paper(vUv + vec2(0., e));
  gl_FragColor = vec4(normalize(vec3((h - hx) * 1.2, (h - hy) * 1.2, e * 26.)) * .5 + .5, 1.); }`;

const NOTE = { w: 0.158, h: 0.082 };
const NOTE_BEND = /* glsl */ `
vec3 rotate(vec3 v, vec3 axis, float a) { float s = sin(a), c = cos(a); return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1. - c); }`;

export function createMoney(film, air, { beats, reveal, total }) {
  const random = rng(77);
  const print = canvasTexture(1024, 512, drawNote, { color: true }), gloss = canvasTexture(1024, 512, drawNoteGloss), crumple = bakeTexture(film, CRUMPLE, { size: 512 });
  const paper = () => new THREE.MeshStandardMaterial({ map: print, roughnessMap: gloss, metalnessMap: gloss, normalMap: crumple, normalScale: new THREE.Vector2(0.55, 0.55), roughness: 1, metalness: 1, side: THREE.DoubleSide, envMapIntensity: 1 });
  const group = new THREE.Group();

  // ---- loose notes lying about the boat: curled, overlapping, some of them wet
  const loose = [];
  const scatter = (count, place) => { for (let i = 0; i < count; i++) loose.push(place(i)); };
  scatter(96, () => { const z = lerp(1.36, -1.25, Math.pow(random(), 1.5)), reach = Math.min(0.4, hullHalf(stationOf(z), HULL.floor) - 0.1); return { p: [(random() * 2 - 1) * reach, HULL.floor + 0.002, z], tilt: 0.06 }; });
  scatter(9, () => ({ p: [-lerp(0.26, 0.55, random()), 0.252, lerp(1.56, 2.1, random())], tilt: 0.04 }));         // on the stern seat beside you
  scatter(5, () => ({ p: [(random() * 2 - 1) * 0.5, 0.319, -0.18 + (random() - 0.5) * 0.16], tilt: 0.04 }));                                      // on the thwart
  const geo = new THREE.PlaneGeometry(NOTE.w, NOTE.h, 14, 6), curl = new Float32Array(loose.length * 4), wet = new Float32Array(loose.length);
  const lying = new THREE.InstancedMesh(geo, inject(paper(), { air, uniforms: { uNoteTime: { value: 0 } },
    vertexPars: `attribute vec4 aCurl; attribute float aWet; varying float vWet; uniform float uNoteTime;`,
    vertex: /* glsl */ `{ float x = position.x / ${(NOTE.w / 2).toFixed(4)}, y = position.y / ${(NOTE.h / 2).toFixed(4)};
      // a curl along its length, a lifted corner that stirs in the breeze, the ridge of an old fold
      float stir = aCurl.w * (.6 + .4 * sin(uNoteTime * (2.1 + aCurl.z * 3.) + aCurl.z * 40.));
      float corner = max(x * sign(aCurl.x) + y * sign(aCurl.y) - .6, 0.);
      float dz = aCurl.x * x * x * .012 + aCurl.y * y * y * .005 + corner * corner * stir * .03 + (1. - smoothstep(0., .5, abs(x))) * aCurl.z * .0035;
      float ex = .02; float xp = x + ex, cp = max(xp * sign(aCurl.x) + y * sign(aCurl.y) - .6, 0.), dzx = aCurl.x * xp * xp * .012 + aCurl.y * y * y * .005 + cp * cp * stir * .03 + (1. - smoothstep(0., .5, abs(xp))) * aCurl.z * .0035;
      float yp = y + ex, cq = max(x * sign(aCurl.x) + yp * sign(aCurl.y) - .6, 0.), dzy = aCurl.x * x * x * .012 + aCurl.y * yp * yp * .005 + cq * cq * stir * .03 + (1. - smoothstep(0., .5, abs(x))) * aCurl.z * .0035;
      transformed.z += dz; vWet = aWet;
      #ifdef STANDARD
      vec3 bent = normalize(vec3(-(dzx - dz) / (ex * ${(NOTE.w / 2).toFixed(4)}), -(dzy - dz) / (ex * ${(NOTE.h / 2).toFixed(4)}), 1.));
      vNormal = normalize(normalMatrix * (mat3(instanceMatrix) * bent));
      #endif
    }`,
    fragmentPars: `varying float vWet;`, color: `diffuseColor.rgb *= mix(1., .62, vWet);`, surface: `roughnessFactor = mix(roughnessFactor, .2, vWet);` }), loose.length);
  { const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, "YXZ"), s = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3();
    loose.forEach((n, i) => { e.set(-Math.PI / 2 + (random() - 0.5) * n.tilt, random() * 6.283, (random() - 0.5) * n.tilt); q.setFromEuler(e);
      m.compose(v.set(n.p[0], n.p[1] + i * 0.00045, n.p[2]), q, s); lying.setMatrixAt(i, m);
      curl.set([(random() * 2 - 1) * 1.6, (random() * 2 - 1) * 1.2, random(), random() < 0.3 ? 0.4 + random() : 0.12 * random()], i * 4); wet[i] = random() < 0.3 ? 0.6 + random() * 0.4 : 0; }); }
  geo.setAttribute("aCurl", new THREE.InstancedBufferAttribute(curl, 4)); geo.setAttribute("aWet", new THREE.InstancedBufferAttribute(wet, 1));
  lying.receiveShadow = true; lying.frustumCulled = false; group.add(lying);

  // ---- banded bundles
  const edge = canvasTexture(256, 64, (ctx, w, h) => { ctx.fillStyle = "#d9d0c0"; ctx.fillRect(0, 0, w, h); for (let y = 0; y < h; y++) { ctx.fillStyle = `rgba(${90 + Math.random() * 60},${70 + Math.random() * 50},${90 + Math.random() * 60},${0.18 + Math.random() * 0.3})`; ctx.fillRect(0, y, w, 1); } }, { color: true });
  const edgeMat = inject(new THREE.MeshStandardMaterial({ map: edge, roughness: 0.85 }), { air }), topMat = inject(paper(), { air });
  const band = canvasTexture(64, 64, (ctx, w, h) => { ctx.fillStyle = "#f3ead8"; ctx.fillRect(0, 0, w, h); ctx.fillStyle = "#b03285"; ctx.fillRect(0, 22, w, 20); ctx.fillStyle = "#f3ead8"; ctx.fillRect(0, 30, w, 4); }, { color: true });
  const BT = 0.021, stacks = [], piles = [[-0.2, 0.72, 0.3, 4], [0.02, 0.36, -0.5, 3], [-0.33, 0.98, 1.1, 2], [0.3, 0.3, 0.2, 2], [-0.3, -0.72, 0.6, 3], [0.12, -0.95, -0.2, 2]];
  for (const [x, z, yawAt, high] of piles) for (let k = 0; k < high; k++) stacks.push({ x: x + (random() - 0.5) * 0.02, y: HULL.floor + 0.004 + BT / 2 + k * (BT + 0.0015), z: z + (random() - 0.5) * 0.02, yaw: yawAt + (random() - 0.5) * 0.5 + (k % 2 ? 0.12 : 0) });
  stacks.push({ x: -0.36, y: 0.252 + BT / 2, z: 1.72, yaw: 0.5 }, { x: -0.4, y: 0.252 + BT * 1.5 + 0.001, z: 1.74, yaw: 0.2 }, { x: -0.38, y: 0.319 + BT / 2, z: -0.2, yaw: 1.4 });
  const body = new THREE.BoxGeometry(NOTE.w, BT, NOTE.h), bundles = new THREE.InstancedMesh(body, [edgeMat, edgeMat, topMat, topMat, edgeMat, edgeMat], stacks.length);
  const bands = new THREE.InstancedMesh(new THREE.BoxGeometry(0.028, BT + 0.0016, NOTE.h + 0.0016), inject(new THREE.MeshStandardMaterial({ map: band, roughness: 0.7 }), { air }), stacks.length);
  { const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3();
    stacks.forEach((b, i) => { e.set(0, b.yaw, 0); q.setFromEuler(e); m.compose(v.set(b.x, b.y, b.z), q, s); bundles.setMatrixAt(i, m); bands.setMatrixAt(i, m); }); }
  for (const mesh of [bundles, bands]) { mesh.castShadow = mesh.receiveShadow = true; group.add(mesh); }

  // ---- notes in the air: a rain from above, and fountains thrown up from the boat on the bars of the music
  const RAIN = 420, bursts = [4, 12, 20, 28].filter((b) => beats[b] && beats[b] < total - 3).map((b, i) => [beats[b], i ? 80 : 140]);
  const COUNT = RAIN + bursts.reduce((n, b) => n + b[1], 0), seed = new Float32Array(COUNT * 4), launch = new Float32Array(COUNT * 4);
  for (let i = 0; i < COUNT * 4; i++) seed[i] = random();
  for (let i = 0; i < RAIN; i++) launch.set([(random() + random() + random() - 1.5) * 12 + 1, 0, (random() + random() - 1) * 18 - 1, -1], i * 4);
  { let o = RAIN; for (const [at, n] of bursts) for (let i = 0; i < n; i++, o++) launch.set([(random() - 0.5) * 0.8, 0.15 + random() * 0.3, lerp(-0.3, -2.3, random()), at + random() * 0.2], o * 4); }
  const airGeo = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(NOTE.w * 1.8, NOTE.h * 1.8, 10, 3)); airGeo.instanceCount = COUNT;
  airGeo.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seed, 4)); airGeo.setAttribute("aLaunch", new THREE.InstancedBufferAttribute(launch, 4));
  const flyUniforms = { uNoteTime: { value: 0 }, uRainFrom: { value: reveal }, uNoteWind: { value: new THREE.Vector3(0.5, 0, 0.35) }, uNoteGlow: { value: new THREE.Vector3() } };
  const flying = new THREE.Mesh(airGeo, inject(paper(), { air, uniforms: flyUniforms, fragmentPars: `uniform vec3 uNoteGlow;`, emissive: `totalEmissiveRadiance += diffuseColor.rgb * uNoteGlow;`,   // light comes through paper
    vertexPars: `attribute vec4 aSeed, aLaunch; uniform float uNoteTime, uRainFrom; uniform vec3 uNoteWind;\n${NOTE_BEND}`,
    vertex: /* glsl */ `{ float ph = aSeed.x * 6.2832, age, settle = 1.; vec3 centre;
      if (aLaunch.w < 0.) {
        // rain: each note falls through a tall column again and again; under the sea it is out of sight
        float T = uNoteTime - uRainFrom, vf = .95 + aSeed.y * .9, H = 19., travelled = (.5 + .5 * aSeed.z) * H + T * vf, drop = mod(travelled, H);
        centre = vec3(aLaunch.x, 17.5 - drop, aLaunch.z) + uNoteWind * (drop / vf); age = T + aSeed.z * 30.;
        if (T < 0. || travelled < H) centre.y = -60.;
      } else {
        // a fountain: thrown up, slowed by the air, then falling like any other paper
        age = uNoteTime - aLaunch.w; float k = 1.5, vt = 1.05 + aSeed.y * .7, glide = (1. - exp(-k * max(age, 0.))) / k;
        vec3 v0 = normalize(vec3((aSeed.x - .5) * 2.2, 1.5 + aSeed.w, (aSeed.z - .5) * 1.6 - .9)) * (6.5 + aSeed.y * 6.5);
        centre = aLaunch.xyz + v0 * glide + vec3(0., -vt * (age - glide), 0.) + uNoteWind * max(age - .6, 0.) * .6; settle = smoothstep(.3, 1.8, age);
        if (age < 0.) centre.y = -60.;
      }
      // falling paper swings from side to side and tips with every swing; some of it spins about its long edge
      float sw = sin(age * (1.7 + aSeed.x * 1.2) + ph), sw2 = cos(age * (1.2 + aSeed.w) + ph * 1.7);
      centre.xz += vec2(sw, sw2) * (.3 + aSeed.w * .35) * settle; centre.y += (.5 - .5 * cos(2. * (age * (1.7 + aSeed.x * 1.2) + ph))) * .12 * settle;
      float spin = aSeed.z > .45 ? age * (3. + aSeed.w * 6.) * (aSeed.x > .5 ? 1. : -1.) + ph : sw * 1.15 + ph * .2;
      float x = position.x / ${(NOTE.w * 0.9).toFixed(4)}, bendK = (aSeed.y - .5) * .07 + sin(age * 5. + ph) * .012, dzdx = 2. * bendK * x / ${(NOTE.w * 0.9).toFixed(4)};
      vec3 local = vec3(position.xy, bendK * x * x), bent = normalize(vec3(-dzdx, 0., 1.));
      vec3 lean = normalize(vec3(sin(ph * 3.), 0., cos(ph * 3.)));
      local = rotate(local, vec3(1., 0., 0.), spin); bent = rotate(bent, vec3(1., 0., 0.), spin);
      local = rotate(local, lean, 1.2 + sw2 * .5); bent = rotate(bent, lean, 1.2 + sw2 * .5);
      local = rotate(local, vec3(0., 1., 0.), ph + age * .6); bent = rotate(bent, vec3(0., 1., 0.), ph + age * .6);
      transformed = centre + local;
      #ifdef STANDARD
      vNormal = normalize(normalMatrix * bent);
      #endif
    }` }));
  flying.frustumCulled = false; flying.receiveShadow = false;

  return { group, flying, crumple, glow: flyUniforms.uNoteGlow.value, time(t) { lying.material.userData.uniforms.uNoteTime.value = t; flyUniforms.uNoteTime.value = t; },
    dispose() { print.dispose(); gloss.dispose(); edge.dispose(); band.dispose(); crumple.userData.dispose?.(); airGeo.dispose(); } };
}

// ------------------------------------------------------------------------------------------------ Shopify bags
function bagArt(glyph) {
  return canvasTexture(1024, 512, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, "#9bc64b"); g.addColorStop(1, "#86b23c"); ctx.fillStyle = g; ctx.fillRect(0, 0, 512, h);
    const side = ctx.createLinearGradient(512, 0, 1024, 0); side.addColorStop(0, "#5c8c3b"); side.addColorStop(0.5, "#4e7c33"); side.addColorStop(1, "#5c8c3b"); ctx.fillStyle = side; ctx.fillRect(512, 0, 512, h);
    ctx.strokeStyle = "rgba(20,50,10,.35)"; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(768, 0); ctx.lineTo(768, h); ctx.moveTo(560, h); ctx.lineTo(768, h * 0.72); ctx.lineTo(976, h); ctx.stroke();
    ctx.fillStyle = "#f4f1e6"; ctx.fillRect(980, 0, 44, 44);                                                          // the cord of the handles
    let done = false;
    if (glyph) { try { const c = document.createElement("canvas"); c.width = glyph.width; c.height = glyph.height; const x = c.getContext("2d"); x.drawImage(glyph, 0, 0);
      const d = x.getImageData(0, 0, c.width, c.height), p = d.data; let x0 = 1e9, y0 = 1e9, x1 = 0, y1 = 0;
      for (let i = 0; i < p.length; i += 4) { const white = p[i + 3] > 200 && p[i] > 215 && p[i + 1] > 215 && p[i + 2] > 215; if (white) { const px = (i / 4) % c.width, py = Math.floor(i / 4 / c.width); x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py); p[i] = p[i + 1] = p[i + 2] = 255; } else p[i + 3] = 0; }
      if (x1 > x0) { x.putImageData(d, 0, 0); const sh = 300, sw = sh * (x1 - x0) / (y1 - y0); ctx.imageSmoothingQuality = "high"; ctx.drawImage(c, x0, y0, x1 - x0, y1 - y0, 256 - sw / 2, 262 - sh / 2, sw, sh); done = true; } } catch { /* drawn below */ } }
    if (!done) drawBag(ctx, null, 256, 256, 330);
    ctx.fillStyle = "rgba(255,255,255,.1)"; ctx.fillRect(0, 0, 512, 26);
  }, { color: true });
}
/** A paper carrier bag standing on its base, 28 cm wide: creased sides, a folded rim, two cord handles. */
function bagGeometry() {
  const W = 0.28, H = 0.34, D = 0.12, parts = [], wall = (a, b, c, d, u0, u1) => { const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([...a, ...b, ...c, ...d], 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute([u0, 0, u1, 0, u0, 1, u1, 1], 2)); g.setIndex([0, 1, 2, 2, 1, 3]); g.computeVertexNormals(); parts.push(g); };
  const b = 0.9, x0 = W / 2 * b, z0 = D / 2 * b, x1 = W / 2, z1 = D / 2, fold = 0.022;
  wall([-x0, 0, z0], [x0, 0, z0], [-x1, H, z1], [x1, H, z1], 0.01, 0.49);                 // front
  wall([x0, 0, -z0], [-x0, 0, -z0], [x1, H, -z1], [-x1, H, -z1], 0.01, 0.49);              // back
  for (const s of [1, -1]) {                                                                  // sides, folded in along their middle
    wall([s * x0, 0, s * z0], [s * x0, 0, 0], [s * x1, H, s * z1], [s * (x1 - fold), H, 0], 0.52, 0.75);
    wall([s * x0, 0, 0], [s * x0, 0, -s * z0], [s * (x1 - fold), H, 0], [s * x1, H, -s * z1], 0.75, 0.98);
  }
  wall([-x0, 0.002, -z0], [x0, 0.002, -z0], [-x0, 0.002, z0], [x0, 0.002, z0], 0.55, 0.6);       // base
  for (const s of [1, -1]) { const t = new THREE.TorusGeometry(0.062, 0.0055, 8, 24, Math.PI); const uv = t.getAttribute("uv"); for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.98, 0.96);
    parts.push(moved(t.toNonIndexed(), 0, H - 0.012, s * (z1 - 0.004), s * 0.28, 0, 0)); t.dispose(); }
  return merge(parts);
}
export function createBags(air, glyph, crumple) {
  const art = bagArt(glyph), geometry = bagGeometry();
  const material = inject(new THREE.MeshPhysicalMaterial({ map: art, emissiveMap: art, emissive: 0xffffff, emissiveIntensity: 0.05, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.12, side: THREE.DoubleSide, normalMap: crumple, normalScale: new THREE.Vector2(0.25, 0.25) }), { air });
  const make = () => { const m = new THREE.Mesh(geometry, material); m.castShadow = m.receiveShadow = true; return m; };
  const aboard = new THREE.Group(), place = (x, y, z, rx, ry, rz) => { const m = make(); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); aboard.add(m); };
  place(-0.3, HULL.floor, 0.42, 0, 0.5, 0.05); place(-0.02, HULL.floor, -0.82, -0.08, -0.35, 0); place(0.3, HULL.floor + 0.065, -0.72, Math.PI / 2 - 0.1, 0.2, 1.1); place(0.4, 0.252, 1.98, -0.1, -0.7, 0);
  // adrift round the boat: [x, z, heading, how deep it sits]
  const adrift = [[-2.3, -2.6, 0.4, 0.13], [2.6, 0.6, 2.1, 0.16], [-4.4, -7.5, 1.2, 0.12], [3.4, -6.2, 4.0, 0.15], [0.9, -11.5, 0.2, 0.13], [-7.5, -2.5, 3.1, 0.14], [6.6, -13, 5.2, 0.15], [-1.6, 4.4, 1.9, 0.14]].map(([x, z, heading, sink]) => ({ mesh: make(), x, z, heading, sink }));
  return { aboard, adrift, dispose() { art.dispose(); geometry.dispose(); material.dispose(); } };
}

// ------------------------------------------------------------------------------------------------ lantern, oars, rope
const ROPE = /* glsl */ `
Surface surface(vec2 uv) { float s = fract(uv.x * 2. + uv.y * 3.) * 2. - 1., strand = sqrt(max(1. - s * s, 0.));
  float fibre = pfbm(vec2(uv.x * 30. + uv.y * 40., uv.y * 14. - uv.x * 30.), vec2(70., 44.)) , fuzz = pnoise(uv * vec2(90., 60.), vec2(90., 60.));
  vec3 col = mix(vec3(.10, .07, .04), vec3(.50, .40, .25), strand * (.6 + .5 * fibre));
  return Surface(strand * .8 + fibre * .15 + fuzz * .05, col, .9, 0., 0., 1. - strand); }`;
// Wool in a tartan sett: the colour of each thread, and the twill that decides which one lies on top.
const WOOL = /* glsl */ `
vec3 sett(float x) { x = fract(x); vec3 c = vec3(.035, .10, .12);
  c = mix(c, vec3(.36, .04, .055), smoothstep(.06, .08, x) * smoothstep(.34, .32, x));
  c = mix(c, vec3(.70, .52, .16), smoothstep(.185, .195, x) * smoothstep(.215, .205, x));
  c = mix(c, vec3(.012, .03, .06), smoothstep(.55, .57, x) * smoothstep(.72, .7, x));
  c = mix(c, vec3(.72, .66, .50), smoothstep(.83, .84, x) * smoothstep(.87, .86, x));
  return c; }
Surface surface(vec2 uv) { vec2 w = uv * 128.; float diag = fract((w.x + w.y) * .25), over = smoothstep(.2, .3, diag) * smoothstep(.8, .7, diag);
  float tx = sin(fract(w.x) * 3.1416), ty = sin(fract(w.y) * 3.1416), fuzz = pfbm(uv * 80., vec2(80.)), nap = pfbm(uv * vec2(14., 22.), vec2(14., 22.));
  vec3 col = mix(sett(uv.y * 2.), sett(uv.x * 2.), over) * (.72 + .5 * fuzz) * (.85 + .3 * nap);
  float h = mix(ty, tx, over) * .5 + over * .12 + fuzz * .3 + nap * .2;
  return Surface(h, col, .96, 0., 0., (1. - mix(ty, tx, over)) * .5); }`;

export function createFittings(film, air, hullSets) {
  const group = new THREE.Group(), sets = { rope: bake(film, ROPE, { size: 512, relief: 2.2 }), wool: bake(film, WOOL, { size: 1024, relief: 1.5 }) };
  const brass = inject(new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(0.86, 0.6, 0.26), metalness: 1, roughness: 0.3 }), { air });
  const add = (g, m, cast = true) => { const mesh = new THREE.Mesh(g, m); mesh.castShadow = cast; mesh.receiveShadow = true; group.add(mesh); return mesh; };
  // ---- the storm lantern, on the middle thwart
  const L = new THREE.Vector3(0.29, HULL.floor + 0.001, 0.9), metal = [], lathe = (pts, seg = 28) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg).toNonIndexed();
  metal.push(lathe([[0, 0], [0.062, 0], [0.066, 0.006], [0.066, 0.034], [0.058, 0.044], [0.03, 0.05], [0.027, 0.062], [0.036, 0.066]]));                 // the tank
  metal.push(lathe([[0.034, 0.178], [0.04, 0.184], [0.03, 0.196], [0.03, 0.22], [0.046, 0.226], [0.046, 0.232], [0.016, 0.25], [0, 0.252]]));           // chimney and cap
  for (const s of [1, -1]) metal.push(moved(new THREE.CylinderGeometry(0.0032, 0.0032, 0.19, 6).toNonIndexed(), s * 0.062, 0.125, 0));                    // the frame
  for (const y of [0.09, 0.15]) metal.push(moved(new THREE.TorusGeometry(0.051, 0.0018, 6, 28).toNonIndexed(), 0, y, 0, Math.PI / 2));                    // guard wires
  metal.push(moved(new THREE.TorusGeometry(0.066, 0.0026, 6, 28, Math.PI).toNonIndexed(), 0, 0.2, 0, 0, 0, 0));                                          // the bail
  const lanternMetal = merge(metal); lanternMetal.translate(L.x, L.y, L.z); add(lanternMetal, brass);
  const glow = { value: 1 };
  const globe = new THREE.Mesh(lathe([[0.03, 0.066], [0.045, 0.085], [0.05, 0.118], [0.045, 0.156], [0.034, 0.178]], 28), new THREE.ShaderMaterial({ uniforms: { uGlow: glow },
    vertexShader: `varying vec3 vN, vV; varying float vY; void main() { vY = (position.y - .066) / .112; vec4 mv = modelViewMatrix * vec4(position, 1.); vN = normalMatrix * normal; vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float uGlow; varying vec3 vN, vV; varying float vY; void main() { float f = min(abs(dot(normalize(vN), normalize(vV))), 1.), rise = (vY - .42) * 3.2, flame = exp(-rise * rise) * pow(f, 2.5);
      vec3 c = vec3(2.6, .95, .2) * (.45 + .55 * f) * (.55 + .45 * smoothstep(1., .2, vY)) + vec3(16., 8.5, 2.6) * flame + vec3(.8, .3, .08) * pow(1. - f, 3.); gl_FragColor = vec4(c * uGlow, 1.); }` }));
  globe.position.copy(L); group.add(globe);
  const light = new THREE.PointLight(new THREE.Color().setRGB(1, 0.5, 0.17), 0.6, 7, 1.3); light.position.set(L.x - 0.03, L.y + 0.17, L.z); group.add(light);
  // ---- oars shipped along the thwarts, and their brass rowlocks
  { const oars = [], locks = [];
    for (const s of [1, -1]) { const loom = new THREE.CylinderGeometry(0.021, 0.026, 2.5, 14).toNonIndexed(); { const uv = loom.getAttribute("uv"); for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * 2.1, uv.getX(i) * 0.12 + 0.1); }
      oars.push(moved(loom, s * 0.47, 0.352, -0.25, Math.PI / 2 + 0.042, 0, -s * 0.096));
      oars.push(moved(plank(0.118, 0.014, 0.64, { tile: 1.2, radius: 0.006, shift: s }), s * 0.62, 0.275, 1.3, 0.042, s * 0.096, s * 0.22));
      const z = 0.42, u = stationOf(z), y = hullSheer(u) + 0.018, bx = s * hullHalf(u, 1);
      locks.push(moved(new THREE.TorusGeometry(0.03, 0.006, 8, 20, Math.PI * 1.2).toNonIndexed(), bx, y + 0.05, z, 0, Math.PI / 2, -Math.PI * 0.6 - Math.PI / 2));
      locks.push(moved(new THREE.CylinderGeometry(0.007, 0.007, 0.05, 8).toNonIndexed(), bx, y + 0.008, z));
      locks.push(moved(new THREE.CylinderGeometry(0.02, 0.022, 0.006, 14).toNonIndexed(), bx, y + 0.002, z)); }
    add(merge(oars), surfaceMaterial(hullSets.teak, { air, color: 0xffe2b8, physical: { clearcoat: 1, clearcoatRoughness: 0.2 } })); add(merge(locks), brass); }
  // ---- a coil of rope on the bow plate, its end made fast at the stem
  { const pts = [], cy = hullSheer(stationOf(-2.22)) - 0.036, cz = -2.2;
    for (let i = 0; i <= 150; i++) { const k = i / 150, a = k * Math.PI * 2 * 4.2, r = lerp(0.045, 0.125, (k * 4.2 % 1) * 0.0 + k) ; pts.push(new THREE.Vector3(Math.cos(a) * r * 0.82, cy + 0.012 + Math.floor(k * 4.2) * 0.0 + (1 - k) * 0.03, cz + Math.sin(a) * r)); }
    pts.push(new THREE.Vector3(0.09, cy + 0.012, cz - 0.14), new THREE.Vector3(0.04, cy + 0.03, cz - 0.27), new THREE.Vector3(0.0, cy + 0.075, cz - 0.36));
    const curve = new THREE.CatmullRomCurve3(pts), tube = new THREE.TubeGeometry(curve, 520, 0.0105, 8), uv = tube.getAttribute("uv"), len = curve.getLength();
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * len / 0.05, uv.getY(i));
    add(tube, surfaceMaterial(sets.rope, { air })); }
  return { group, sets, light, glow, lanternAt: L, dispose() { for (const s of Object.values(sets)) s.dispose(); } };
}

// ------------------------------------------------------------------------------------------------ you
/** The one who wakes up: wrapped in a tartan blanket on the stern seat, legs stretched towards the bow, boots out at the end. */
export function createSleeper(air, wool) {
  const group = new THREE.Group();
  // seen from inside your own head there is no head: what is nearer than a forearm dissolves
  const NEAR = `if (distance(vWorld, cameraPosition) < .3 + .12 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))))) discard;`;
  const cloth = (near) => surfaceMaterial(wool, { air, side: THREE.DoubleSide, physical: { sheen: 0.25, sheenRoughness: 0.8, sheenColor: new THREE.Color().setRGB(0.3, 0.2, 0.14) },
    hooks: near ? { color: NEAR } : {} });
  const sheetOf = (nu, nv, at) => { const pos = [], uv = [], idx = [];
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) { const p = at(i / nu, j / nv); pos.push(p[0], p[1], p[2]); uv.push(p[3], p[4]); }
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = i * (nv + 1) + j, b = a + nv + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g; };
  const fold = (a, b) => Math.sin(a * 23 + Math.sin(b * 9) * 2) * 0.5 + Math.sin(a * 11 - b * 17) * 0.5;
  // ---- the blanket over the legs: two ridges from the hips over the knees down to the ankles
  const legTop = (z) => { const k = (1.8 - z) / 1.06; return k < 0.52 ? lerp(0.4, 0.5, smooth(0, 0.52, k)) : lerp(0.5, 0.13, smooth(0.52, 1, k)); };
  const ground = (z) => lerp(0.255, HULL.floor + 0.004, smooth(1.52, 1.44, z));
  const lap = sheetOf(46, 44, (a, b) => { const z = lerp(1.84, 0.74, a), x = (b * 2 - 1) * 0.4, g = ground(z), top = legTop(z) - g, spread = lerp(0.105, 0.13, smooth(1.8, 1.2, z));
    const r1 = Math.exp(-Math.pow(Math.abs(x - spread) / 0.092, 2.2)), r2 = Math.exp(-Math.pow(Math.abs(x + spread) / 0.092, 2.2)), ridge = Math.max(r1, r2) + Math.min(r1, r2) * 0.35;
    const hang = smooth(0.4, 0.3, Math.abs(x)), y = g + 0.006 + top * Math.min(1, ridge) * hang + fold(x, z) * 0.006 * (0.3 + ridge) + Math.sin(x * 40 + z * 7) * 0.003 * (1 - ridge);
    return [x, y, z, x * 1.25 + 0.5, z * 1.25]; });
  // ---- the body wrapped in the same blanket, and a knitted cap
  const rings = [[0.255, 1.93, 0.28, 0.225], [0.38, 1.945, 0.255, 0.205], [0.54, 1.93, 0.24, 0.185], [0.7, 1.885, 0.265, 0.17], [0.81, 1.84, 0.245, 0.15], [0.875, 1.805, 0.16, 0.12], [0.915, 1.785, 0.1, 0.095]];
  const wrap = sheetOf(rings.length * 5, 40, (a, b) => { const f = a * (rings.length - 1), i = Math.min(rings.length - 2, Math.floor(f)), k = smooth(0, 1, f - i), A = rings[i], B = rings[i + 1], ang = b * Math.PI * 2;
    const rx = lerp(A[2], B[2], k), rz = lerp(A[3], B[3], k), c = Math.cos(ang), s = Math.sin(ang), wr = 1 + fold(ang * 0.4, f * 0.3) * 0.02;
    return [Math.sign(s) * Math.pow(Math.abs(s), 0.8) * rx * wr, lerp(A[0], B[0], k), lerp(A[1], B[1], k) + Math.sign(c) * Math.pow(Math.abs(c), 0.8) * rz * wr, b * 2.4, f * 0.45]; });
  const body = new THREE.Mesh(merge([lap, wrap]), cloth(true)); body.castShadow = body.receiveShadow = true; group.add(body);
  const knit = inject(new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(0.05, 0.035, 0.08), roughness: 0.95, normalMap: wool.normalMap, normalScale: new THREE.Vector2(1.6, 1.6) }), { air, color: NEAR });
  const head = new THREE.SphereGeometry(0.108, 28, 20); head.scale(0.95, 1.08, 1.02); { const uv = head.getAttribute("uv"); for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 3, uv.getY(i) * 1.5); }
  const cap = new THREE.Mesh(head, knit); cap.position.set(0, 1.0, 1.79); cap.castShadow = true; group.add(cap);
  // ---- boots
  const leather = inject(new THREE.MeshPhysicalMaterial({ color: new THREE.Color().setRGB(0.07, 0.04, 0.025), roughness: 0.42, clearcoat: 0.4, clearcoatRoughness: 0.3 }), { air }), boots = [];
  for (const s of [1, -1]) { const x = s * 0.125;
    const shaft = new THREE.CapsuleGeometry(0.047, 0.16, 6, 16).toNonIndexed(); boots.push(moved(shaft, x, 0.085, 0.79, 1.15, 0, 0));
    const foot = new THREE.SphereGeometry(1, 20, 14).toNonIndexed(); foot.scale(0.05, 0.105, 0.052); boots.push(moved(foot, x, 0.09, 0.665, -0.35, 0, s * 0.12));
    const sole = new THREE.SphereGeometry(1, 16, 10).toNonIndexed(); sole.scale(0.053, 0.118, 0.022); boots.push(moved(sole, x, 0.078, 0.628, -0.35, 0, s * 0.12)); }
  const feet = new THREE.Mesh(merge(boots), leather); feet.castShadow = feet.receiveShadow = true; group.add(feet);
  return { group };
}
