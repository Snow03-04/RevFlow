// The same baked surfaces as bake.js, made for a scene that needs ten of them before the music
// starts. What costs time there is not running the programs but compiling them: every surface is
// compiled three times with the tiling noise inlined into each. Here the noise is computed once
// into two small textures; a surface program only reads them, runs once, and writes colour, mix
// and height together; one shared program turns the heights into normals. Same interface
// (`Surface surface(vec2 uv)` in, `{ map, normalMap, mixMap, dispose }` out), same channels.
import * as THREE from "three";
import { NOISE } from "./base";
import { TILING } from "./bake";

const VERT = `in vec3 position; out vec2 vUv; void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }`;
// the tiling noise of bake.js, read from the two textures: `per` cells across the square are had
// by repeating a texture of 2 (or 4) cells the right whole number of times
const READ = /* glsl */ `
uniform sampler2D tNoise, tCell;
vec2 ph22(vec2 p, vec2 per) { p = mod(p, per); vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float ph21(vec2 p, vec2 per) { p = mod(p, per); vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 fit(vec2 p, vec2 per, float base) { return p / per * max(vec2(1.), floor(per / base + .5)); }
float pnoise(vec2 p, vec2 per) { return textureLod(tNoise, fit(p, per, 4.), 0.).a; }
float pfbm(vec2 p, vec2 per) { return textureLod(tNoise, fit(p, per, 2.), 0.).r; }
float pfbm3(vec2 p, vec2 per) { return textureLod(tNoise, fit(p, per, 2.) + .37, 0.).g; }
float pridge(vec2 p, vec2 per) { return textureLod(tNoise, fit(p, per, 2.) + .61, 0.).b; }
vec3 pcell(vec2 p, vec2 per) { return textureLod(tCell, fit(p, per, 4.), 0.).rgb; }
`;

export function createBaker(film) {
  const renderer = film.renderer, camera = new THREE.Camera(), scene = new THREE.Scene(), before = renderer.getRenderTarget();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const mesh = new THREE.Mesh(geometry, null); mesh.frustumCulled = false; scene.add(mesh);
  const raw = (fragmentShader, uniforms) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, vertexShader: VERT, uniforms, fragmentShader });
  const draw = (material, target) => { mesh.material = material; renderer.setRenderTarget(target); renderer.render(scene, camera); };
  // the noise, once
  const noise = new THREE.WebGLRenderTarget(512, 512, { count: 2, type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
  { const m = raw(/* glsl */ `precision highp float; in vec2 vUv; layout(location = 0) out vec4 oNoise; layout(location = 1) out vec4 oCell;
      ${TILING}
      void main() { oNoise = vec4(pfbm(vUv * 2., vec2(2.)), pfbm3(vUv * 2., vec2(2.)), pridge(vUv * 2., vec2(2.)), pnoise(vUv * 4., vec2(4.))); oCell = vec4(pcell(vUv * 4., vec2(4.)), 1.); }`, {});
    draw(m, noise); m.dispose(); }
  const slope = raw(/* glsl */ `precision highp float; precision highp sampler2D; in vec2 vUv; uniform sampler2D tHeight; uniform float uSize, uRelief; out vec4 o;
    void main() { float e = 1. / uSize, h = texture(tHeight, vUv).r, hx = texture(tHeight, vUv + vec2(e, 0.)).r, hy = texture(tHeight, vUv + vec2(0., e)).r;
      o = vec4(normalize(vec3((h - hx) * uRelief, (h - hy) * uRelief, e * 48.)) * .5 + .5, h); }`, { tHeight: { value: null }, uSize: { value: 1024 }, uRelief: { value: 1 } });
  renderer.setRenderTarget(before);
  return {
    /** `body` defines `Surface surface(vec2 uv)` exactly as for bake.js. */
    bake(body, { size = 1024, relief = 1, repeat = [1, 1] } = {}) {
      const was = renderer.getRenderTarget();
      const common = { depthBuffer: false, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: film.anisotropy };
      const first = new THREE.WebGLRenderTarget(size, size, { ...common, count: 3, type: THREE.UnsignedByteType });
      const [map, mixMap, height] = first.textures;
      map.colorSpace = THREE.SRGBColorSpace; mixMap.colorSpace = THREE.NoColorSpace;
      height.type = THREE.HalfFloatType; height.format = THREE.RedFormat; height.colorSpace = THREE.NoColorSpace; height.minFilter = height.magFilter = THREE.NearestFilter; height.generateMipmaps = false; height.anisotropy = 1;
      const material = raw(/* glsl */ `precision highp float; precision highp sampler2D; in vec2 vUv; uniform float uSize, uRelief;
        layout(location = 0) out vec4 oColor; layout(location = 1) out vec4 oMix; layout(location = 2) out vec4 oHeight;
        ${NOISE}
        ${READ}
        struct Surface { float height; vec3 color; float rough; float metal; float glow; float hollow; };
        ${body}
        void main() { Surface s = surface(vUv); oColor = vec4(clamp(s.color, 0., 1.), s.height);
          oMix = vec4(1. - clamp(s.hollow, 0., 1.), clamp(s.rough, .03, 1.), clamp(s.metal, 0., 1.), clamp(s.glow, 0., 1.)); oHeight = vec4(s.height); }`,
        { uSize: { value: size }, uRelief: { value: relief }, tNoise: { value: noise.textures[0] }, tCell: { value: noise.textures[1] } });
      draw(material, first); material.dispose();
      const second = new THREE.WebGLRenderTarget(size, size, { ...common, type: THREE.UnsignedByteType, colorSpace: THREE.NoColorSpace });
      slope.uniforms.tHeight.value = height; slope.uniforms.uSize.value = size; slope.uniforms.uRelief.value = relief;
      draw(slope, second); renderer.setRenderTarget(was);
      for (const texture of [map, mixMap, second.texture]) texture.repeat.set(repeat[0], repeat[1]);
      return { map, normalMap: second.texture, mixMap, dispose() { first.dispose(); second.dispose(); } };
    },
    /** Free the baker itself (the surfaces it made are freed by their own `dispose`). */
    dispose() { slope.dispose(); geometry.dispose(); noise.dispose(); },
  };
}
