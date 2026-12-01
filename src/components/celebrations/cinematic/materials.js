// Materials of the sequences. They are three.js's own physically based materials — lit by the
// scene's lights, shadowed, mirroring the environment — with small pieces of shader slipped in
// where a sequence needs more: movement of the vertices, glow in the cracks, the air between the
// camera and the surface.
import * as THREE from "three";
import { NOISE } from "./base";

let serial = 0;
/**
 * Slip code into a built-in material. Every field is optional GLSL:
 *   vertexPars / fragmentPars  declarations
 *   vertex                     may change `transformed` (object space) — also applied in the shadow pass
 *   color      after the colour map:   `diffuseColor`
 *   surface    after roughness/metal:  `roughnessFactor`, `metalnessFactor`
 *   normal     after the normal map:   `normal` (view space)
 *   emissive   after the emissive map: `totalEmissiveRadiance`
 *   final      on the lit colour:      `outgoingLight`
 * `vWorld` (world position) and `vObject` (object position) are available in every fragment piece.
 * Returns the material; `material.userData.uniforms` are the uniforms that were passed in.
 */
export function inject(material, { uniforms = {}, vertexPars = "", vertex = "", fragmentPars = "", color = "", surface = "", normal = "", emissive = "", final = "", air = null } = {}) {
  const key = `inject-${++serial}`;
  const all = { ...uniforms, ...(air ? air.uniforms : {}) };
  material.userData.uniforms = all;
  material.customProgramCacheKey = () => key;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, all);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vWorld; varying vec3 vObject;\n${vertexPars}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\nvObject = position;\n${vertex}`)
      .replace("#include <project_vertex>", `#include <project_vertex>\n{ vec4 wp = vec4(transformed, 1.);\n#ifdef USE_INSTANCING\n wp = instanceMatrix * wp;\n#endif\n vWorld = (modelMatrix * wp).xyz; }`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vWorld; varying vec3 vObject;\n${air ? AIR : ""}\n${fragmentPars}`)
      .replace("#include <map_fragment>", `#include <map_fragment>\n${color}`)
      .replace("#include <metalnessmap_fragment>", `#include <metalnessmap_fragment>\n${surface}`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n${normal}`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\n${emissive}`)
      .replace("#include <opaque_fragment>", `${final}\n#include <opaque_fragment>`)
      .replace("#include <fog_fragment>", air ? `gl_FragColor.rgb = air(gl_FragColor.rgb, vWorld, cameraPosition);` : "#include <fog_fragment>");
  };
  // A surface that moves must cast the shadow of where it is, not of where it was modelled.
  if (vertex) {
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    depth.customProgramCacheKey = () => key + "-depth";
    depth.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, all);
      shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>\nvarying vec3 vObject;\n${vertexPars}`).replace("#include <begin_vertex>", `#include <begin_vertex>\nvObject = position;\n${vertex}`);
    };
    material.userData.depthMaterial = depth;
  }
  return material;
}
/** Give a mesh the material and, when its vertices move, the matching shadow material. */
export function wear(mesh, material) { mesh.material = material; if (material.userData.depthMaterial) mesh.customDepthMaterial = material.userData.depthMaterial; return mesh; }

// The air: fog that thickens towards the ground, lit towards the sun or the fire. One set of
// uniforms per scene, shared by everything in it, so the whole picture sits in the same haze.
const AIR = /* glsl */ `
uniform vec3 uAirColor, uAirSun, uAirSunDir; uniform vec4 uAir; uniform vec2 uAirGlow;    // density, falloff with height, base height, ceiling · sharpness, amount
float airAmount(vec3 world, vec3 eye, out vec3 dir) {
  vec3 ray = world - eye; float dist = length(ray); dir = ray / max(dist, 1e-4);
  float k = uAir.y, a = uAir.x * exp(clamp(-k * (eye.y - uAir.z), -30., 30.)), e = clamp(k * dir.y * dist, -40., 40.);
  float t = abs(e) > 1e-3 ? dist * (1. - exp(-e)) / e : dist;
  return (1. - exp(-a * t)) * uAir.w;
}
vec3 airColor(vec3 dir) { return uAirColor + uAirSun * pow(max(dot(dir, uAirSunDir), 0.), uAirGlow.x) * uAirGlow.y; }
vec3 air(vec3 color, vec3 world, vec3 eye) { vec3 dir; float f = airAmount(world, eye, dir); return mix(color, airColor(dir), clamp(f, 0., 1.)); }
// for light that is added to the picture (flames, sparks): it only dims with distance
float airThrough(vec3 world, vec3 eye) { vec3 dir; return 1. - clamp(airAmount(world, eye, dir), 0., 1.); }
`;
export { AIR };
/**
 * The air of a scene. `set({ color, sun, sunDir, density, falloff, base, ceiling, sharpness, glow })`
 * for each frame; pass the object as `air` to `inject`, and its `uniforms` to hand-written shaders
 * that include `AIR`.
 */
export function createAir() {
  const uniforms = { uAirColor: { value: new THREE.Vector3(0.5, 0.5, 0.5) }, uAirSun: { value: new THREE.Vector3() }, uAirSunDir: { value: new THREE.Vector3(0, 0.2, -1).normalize() },
    uAir: { value: new THREE.Vector4(0.01, 0.05, 0, 1) }, uAirGlow: { value: new THREE.Vector2(8, 1) } };
  return {
    uniforms,
    set({ color, sun, sunDir, density, falloff, base, ceiling, sharpness, glow }) {
      if (color) uniforms.uAirColor.value.set(...color); if (sun) uniforms.uAirSun.value.set(...sun);
      if (sunDir) uniforms.uAirSunDir.value.copy(sunDir).normalize();
      const a = uniforms.uAir.value; if (density !== undefined) a.x = density; if (falloff !== undefined) a.y = falloff; if (base !== undefined) a.z = base; if (ceiling !== undefined) a.w = ceiling;
      const g = uniforms.uAirGlow.value; if (sharpness !== undefined) g.x = sharpness; if (glow !== undefined) g.y = glow;
    },
  };
}

/**
 * A physically based material from a baked surface (see bake.js). `glow` lights the surface's own
 * glow mask (embers in cracks): `{ color: [r, g, b], uniform: { value } }` — the uniform is a
 * strength the sequence drives. Extra pieces of shader go in `hooks` (see `inject`).
 */
export function surfaceMaterial(set, { color = 0xffffff, roughness = 1, metalness = 0, normalScale = 1, envMapIntensity = 1, aoIntensity = 1, glow = null, air = null, hooks = {}, physical = null, side = THREE.FrontSide } = {}) {
  const Material = physical ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
  const material = new Material({ map: set.map, normalMap: set.normalMap, roughnessMap: set.mixMap, aoMap: set.mixMap, ...(metalness > 0 ? { metalnessMap: set.mixMap } : {}),
    color, roughness, metalness, envMapIntensity, aoMapIntensity: aoIntensity, normalScale: new THREE.Vector2(normalScale, normalScale), side, ...(physical || {}) });
  const uniforms = { ...(hooks.uniforms || {}) };
  let emissive = hooks.emissive || "", fragmentPars = hooks.fragmentPars || "";
  if (glow) {
    uniforms.uGlowColor = { value: new THREE.Vector3(...glow.color) }; uniforms.uGlow = glow.uniform; uniforms.uGlowTime = glow.time || { value: 0 };
    // (the noise comes first: a sequence's own pieces may use it too)
    fragmentPars = `uniform vec3 uGlowColor; uniform float uGlow, uGlowTime;\n${NOISE}\n${fragmentPars}`;
    // embers breathe: each patch brightens and dims on its own slow clock
    emissive += `\n{ float mask = texture2D(roughnessMap, vRoughnessMapUv).a; float breath = .55 + .45 * sin(uGlowTime * 1.7 + vnoise(vWorld.xz * .35 + vWorld.y * .2) * 19.);
      totalEmissiveRadiance += uGlowColor * mask * mask * uGlow * breath; }`;
  }
  return inject(material, { ...hooks, uniforms, fragmentPars, emissive, air });
}
