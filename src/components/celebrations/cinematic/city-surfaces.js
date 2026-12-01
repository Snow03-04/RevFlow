// Surfaces of the golden city, as programs for bake.js: `Surface surface(vec2 uv)` over a square
// that repeats. A façade tile holds 2 × 2 modules (one module = one structural bay × one storey);
// its glow channel is not light but the mask of the glass, which the façade material reads to know
// where a room shows through.
//
// The gold is baked pale (champagne) so that each building can tint it to its own alloy.

const PALE = "vec3(1., .86, .6)";

/** Curtain wall: piers, a spandrel panel under each storey, three panes of mirror glass between thin mullions. */
export const CURTAIN = /* glsl */ `
Surface surface(vec2 uv) {
  vec2 g = uv * 2., id = floor(g), f = fract(g);
  float tone = ph21(id + 3., vec2(2.)), ex = min(f.x, 1. - f.x);
  float pier = 1. - smoothstep(.05, .058, ex);
  float span = 1. - smoothstep(.226, .234, f.y);
  float transom = smoothstep(.234, .238, f.y) * (1. - smoothstep(.262, .268, f.y)) + smoothstep(.978, .986, f.y);
  float mull = (1. - smoothstep(.006, .011, min(abs(f.x - .353), abs(f.x - .647)))) * (1. - span);
  float frame = clamp(max(pier, max(transom, mull)), 0., 1.);
  float glass = (1. - frame) * (1. - span);
  float brush = pfbm(uv * vec2(240., 5.), vec2(240., 5.)), wear = pfbm3(uv * 7. + 2., vec2(7.));
  float groove = smoothstep(.014, .0, abs(f.y - .12)) * span;
  float h = .3; h = mix(h, .5 - groove * .25, span); h = mix(h, .7, mull); h = mix(h, .8, transom); h = mix(h, 1., pier);
  h += (brush - .5) * .02 * (1. - glass);
  vec3 gold = ${PALE} * mix(.9, 1., brush) * (.94 + .08 * wear), bronze = ${PALE} * vec3(.62, .52, .42) * (.9 + .2 * wear);
  vec3 col = mix(vec3(.93 + .07 * tone), bronze, span); col = mix(col, gold, frame);
  float r = mix(.05, .32 + .1 * wear, span); r = mix(r, .2 + brush * .16, frame);
  float hollow = (1. - frame) * (smoothstep(.05, .0, ex - .058) * .45 + span * .25);
  return Surface(h, col, r, mix(.62, 1., glass), glass, hollow);
}`;

/** Stone-cut gold with windows set deep between fluted piers, a chevron panel under each. */
export const DECO = /* glsl */ `
Surface surface(vec2 uv) {
  vec2 g = uv * 2., id = floor(g), f = fract(g);
  float tone = ph21(id + 7., vec2(2.)), ax = abs(f.x - .5);
  float pier = smoothstep(.322, .332, ax);
  float flute = .5 + .5 * cos((ax - .332) / .168 * 15.708);
  float open = (1. - smoothstep(.285, .295, ax)) * smoothstep(.3, .31, f.y) * (1. - smoothstep(.925, .935, f.y));
  float mull = max(1. - smoothstep(.008, .014, ax), 1. - smoothstep(.006, .012, abs(f.y - .74)));
  float glass = open * (1. - mull);
  float span = (1. - pier) * (1. - smoothstep(.29, .3, f.y)), head = (1. - pier) * smoothstep(.935, .945, f.y);
  float chev = abs(fract(f.y / .3 * 2.5 + ax * 7.) - .5) * 2., ridge = smoothstep(.3, .62, chev);
  float fine = pfbm(uv * 46., vec2(46.)), wear = pfbm3(uv * 6. + 4., vec2(6.));
  float h = .74; h = mix(h, .5 + ridge * .22, span); h = mix(h, .88, head); h = mix(h, .1, open); h = mix(h, .36, open * mull); h = mix(h, .82 + flute * .18, pier);
  h += (fine - .5) * .03 * (1. - glass);
  vec3 gold = ${PALE} * (.86 + .14 * fine) * (.93 + .1 * wear);
  vec3 col = mix(gold, ${PALE} * mix(vec3(.5, .4, .3), vec3(1.), ridge), span);
  col = mix(col, gold * .8, open * mull); col = mix(col, vec3(.92 + .08 * tone), glass);
  float r = mix(.4 + fine * .12, .16 + (1. - ridge) * .3, span); r = mix(r, .34, pier); r = mix(r, .05, glass);
  float edge = min(.295 - ax, min(f.y - .3, .935 - f.y));
  float hollow = open * smoothstep(.06, .0, edge) * .7 + span * (1. - ridge) * .3 + pier * (1. - flute) * .25;
  return Surface(h, col, r, max(max(glass, open * mull), max(span * ridge, .28)), glass, hollow);
}`;

/** Ribbon windows: a continuous band of glass per storey between brushed spandrels with pinstripes. */
export const RIBBON = /* glsl */ `
Surface surface(vec2 uv) {
  vec2 g = uv * 2., id = floor(g), f = fract(g);
  float tone = ph21(id + 11., vec2(2.));
  float band = smoothstep(.38, .388, f.y) * (1. - smoothstep(.9, .908, f.y));
  float mull = (1. - smoothstep(.012, .018, min(f.x, 1. - f.x))) * band;
  float glass = band * (1. - mull);
  float sill = smoothstep(.345, .35, f.y) * (1. - smoothstep(.38, .388, f.y)) + smoothstep(.9, .908, f.y) * (1. - smoothstep(.935, .94, f.y));
  float brush = pfbm(uv * vec2(5., 240.), vec2(5., 240.)), wear = pfbm3(uv * 6. + 1., vec2(6.));
  float py = f.y < .36 ? f.y / .36 : (f.y - .94) / .06;
  float pin = (1. - band) * (1. - sill) * smoothstep(.1, .0, abs(fract(py * 4. + .5) - .5) - .38);
  float h = .82 - pin * .2; h = mix(h, .25, band); h = mix(h, .6, mull); h = mix(h, 1., sill);
  h += (brush - .5) * .02 * (1. - glass);
  vec3 gold = ${PALE} * mix(.88, 1., brush) * (.94 + .08 * wear);
  vec3 col = mix(gold * (1. - pin * .35), vec3(.93 + .07 * tone), glass);
  float r = mix(.26 + brush * .16, .05, glass); r = mix(r, .12, sill);
  return Surface(h, col, r, mix(.62, 1., glass), glass, glass * smoothstep(.05, .0, min(f.y - .388, .9 - f.y)) * .6 + pin * .4);
}`;

/** The street front of a podium: a tall arched opening per bay, a dark marble base, a lit sign band over it. */
export const SHOP = /* glsl */ `
Surface surface(vec2 uv) {
  vec2 g = uv * vec2(2., 1.), id = floor(g), f = fract(g);
  float ax = abs(f.x - .5), top = .56;
  float d = f.y < top ? ax - .36 : length(vec2(ax, (f.y - top) * .62)) - .36;      // an arch: jambs, then a round head
  float open = (1. - smoothstep(-.012, .0, d)) * smoothstep(.05, .06, f.y);
  float trim = smoothstep(-.05, -.04, d) * (1. - smoothstep(.0, .012, d)) * smoothstep(.05, .06, f.y);
  float mull = max(1. - smoothstep(.006, .012, ax), 1. - smoothstep(.005, .01, abs(f.y - top)));
  float glass = open * (1. - trim) * (1. - mull);
  float base = 1. - smoothstep(.05, .06, f.y), band = smoothstep(.9, .905, f.y) * (1. - smoothstep(.97, .975, f.y));
  float fine = pfbm(uv * 40., vec2(40.)), vein = pridge(uv * 5. + 2., vec2(5.));
  float h = .8; h = mix(h, .15, open); h = mix(h, .95, trim); h = mix(h, .4, open * mull * (1. - trim)); h = mix(h, .9, base); h = mix(h, .7, band);
  vec3 gold = ${PALE} * (.88 + .12 * fine);
  vec3 col = mix(gold, vec3(.03, .028, .03) + ${PALE} * smoothstep(.75, .9, vein) * .8, base);
  col = mix(col, vec3(.95), glass);
  float r = mix(.36 + fine * .1, .1, base); r = mix(r, .12, trim); r = mix(r, .05, glass);
  return Surface(h, col, r, mix(.6, 1., glass) * (1. - base * (1. - smoothstep(.75, .9, vein))), glass, open * smoothstep(.08, .0, -d) * .6);
}`;

/** A panel of ornament: a sunburst fanning from the foot, inside a stepped frame. */
export const ORNAMENT = /* glsl */ `
Surface surface(vec2 uv) {
  vec2 p = vec2(abs(uv.x - .5) * 2., uv.y);
  float a = atan(p.x, p.y + .1), r = length(vec2(p.x, p.y + .1));
  float rays = smoothstep(.22, .78, abs(fract(a / 3.14159 * 9.) - .5) * 2.);
  float fan = smoothstep(.2, .23, r) * (1. - smoothstep(1.02, 1.05, r));
  float e = min(min(uv.y, 1. - uv.y), min(uv.x, 1. - uv.x));
  float frame = 1. - smoothstep(.035, .045, e), step2 = (1. - smoothstep(.065, .075, e)) * (1. - frame);
  float core = 1. - smoothstep(.17, .2, r);
  float brush = pfbm(uv * vec2(200., 6.), vec2(200., 6.)), wear = pfbm3(uv * 5., vec2(5.));
  float h = .3; h = mix(h, .42 + rays * .4, fan); h = mix(h, .9, core); h = mix(h, .7, step2); h = mix(h, 1., frame);
  float hi = max(rays * fan, max(core, frame));
  vec3 col = ${PALE} * mix(vec3(.62, .5, .38), vec3(1.), hi) * (.92 + .1 * brush) * (.94 + .08 * wear);
  return Surface(h, col, mix(.42, .16, hi) + brush * .08, mix(.55, .9, hi), 0., (1. - rays) * fan * .5 + (1. - hi) * .15);
}`;

/** Cladding: plates of brushed gold with fine seams (crowns, ledges, fins, bridges). */
export const PLATE = /* glsl */ `
Surface surface(vec2 uv) {
  vec2 g = uv * vec2(2., 4.), id = floor(g), f = fract(g);
  f.x = fract(f.x + mod(id.y, 2.) * .5);
  float seam = min(min(f.x, 1. - f.x) * 2., min(f.y, 1. - f.y)), plate = smoothstep(.0, .012, seam), edge = smoothstep(.012, .05, seam);
  float brush = pfbm(uv * vec2(6., 300.), vec2(6., 300.)), wear = pfbm(uv * 7. + 2., vec2(7.)), tone = ph21(id + floor(g.x + mod(id.y, 2.) * .5) * 7., vec2(64.));
  float h = plate * (.84 + .1 * edge) + (brush - .5) * .03;
  vec3 col = ${PALE} * mix(.9, 1., tone) * (.93 + .1 * wear);
  col = mix(${PALE} * .25, col, plate);
  return Surface(h, col, mix(.5, mix(.16, .36, brush) + smoothstep(.55, .85, wear) * .12, plate), .72, 0., 1. - plate);
}`;

/** A roof: dark slabs on pedestals, gravel between, a little dust of gold. */
export const ROOF = /* glsl */ `
Surface surface(vec2 uv) {
  vec2 g = uv * 5., id = floor(g), f = fract(g);
  float e = min(min(f.x, 1. - f.x), min(f.y, 1. - f.y)), joint = smoothstep(.0, .03, e);
  float tone = ph21(id, vec2(5.)), fine = pfbm(uv * 50., vec2(50.)), stain = pfbm3(uv * 3. + 5., vec2(3.));
  vec3 col = mix(vec3(.075, .06, .05), vec3(.15, .12, .09), tone * .5 + stain * .5) * (.8 + .4 * fine);
  col *= mix(.35, 1., joint);
  return Surface(joint * (.7 + tone * .15) + fine * .08, col, mix(.9, .55 + stain * .25, joint), 0., 0., 1. - joint);
}`;

/** A lane of road: dark polished asphalt with flecks of gold, wet in patches, a broken line of gold paint at its edge. */
export const ROAD = /* glsl */ `
Surface surface(vec2 uv) {
  float fine = pfbm(uv * vec2(24., 96.), vec2(24., 96.)), broad = pfbm3(uv * vec2(2., 6.) + 3., vec2(2., 6.));
  vec3 c = pcell(uv * vec2(70., 280.), vec2(70., 280.));
  float fleck = smoothstep(.16, .06, c.x) * step(.78, c.z);
  float ex = min(uv.x, 1. - uv.x);
  float dash = (1. - smoothstep(.028, .04, ex)) * smoothstep(.08, .1, uv.y) * (1. - smoothstep(.5, .52, uv.y));
  float wet = smoothstep(.42, .68, broad);
  vec3 col = mix(vec3(.022, .02, .02), vec3(.06, .053, .048), fine);
  col = mix(col, vec3(1., .74, .3), fleck);
  col = mix(col, vec3(.9, .7, .34) * (.75 + .25 * fine), dash * (.7 + .3 * fine));
  float r = mix(mix(.5, .14, wet), .42, dash); r = mix(r, .12, fleck);
  return Surface(fine * .22 + dash * .1 + fleck * .08 - wet * .12 + .15, col, r, fleck, 0., 0.);
}`;

/** Pavement: large slabs of warm stone, honed, with a line of brass let into every other joint. */
export const PAVING = /* glsl */ `
Surface surface(vec2 uv) {
  vec2 g = uv * 4., id = floor(g), f = fract(g);
  float e = min(min(f.x, 1. - f.x), min(f.y, 1. - f.y)), joint = smoothstep(.0, .012, e);
  float brass = (1. - smoothstep(.012, .02, min(fract(uv.x * 2.), 1. - fract(uv.x * 2.)) * .5)) ;
  float tone = ph21(id, vec2(4.)), fine = pfbm(uv * 40., vec2(40.)), cloud = pfbm3(uv * 5., vec2(5.));
  vec3 col = mix(vec3(.085, .07, .058), vec3(.19, .155, .115), tone * .55 + cloud * .45) * (.85 + .3 * fine);
  col *= mix(.3, 1., joint);
  col = mix(col, vec3(1., .76, .34), brass);
  float r = mix(.7, mix(.2, .42, cloud), joint); r = mix(r, .22, brass);
  return Surface(joint * (.8 + tone * .1) + fine * .04 + brass * .05, col, r, brass, 0., (1. - joint) * (1. - brass));
}`;

// ------------------------------------------------------------------------------------------------ single textures

/** A deck of cloud seen from below: r = cover, g = how much of the low sun each part catches, b = high cirrus. */
export const CLOUD_MAP = /* glsl */ `
float dens(vec2 p) { vec2 w = vec2(pfbm3(p * 3. + 1.7, vec2(3.)), pfbm3(p * 3. + 8.3, vec2(3.))) - .5; return smoothstep(.47, .8, pfbm(p * 4. + w * 1.5, vec2(4.))); }
void main() { float d = dens(vUv), lit = clamp((d - dens(vUv + vec2(0., -.018))) * 2.2 + .5 - d * .25, 0., 1.);
  vec2 w = vec2(pfbm3(vUv * 2. + 4., vec2(2.)), 0.) * .3;
  float cirrus = smoothstep(.5, .86, pfbm(vUv * vec2(3., 13.) + w + 5., vec2(3., 13.)));
  gl_FragColor = vec4(d, lit, cirrus, 1.); }`;

/** A puff of cloud for the air the flight passes through: alpha in r, its lit side in g. */
export const PUFF = /* glsl */ `
void main() { vec2 p = vUv - .5; float r = length(p) * 2.;
  float n = fbm7(vUv * 3.2 + 3.) * .65 + fbm(vUv * 9. + 7.) * .35;
  float a = smoothstep(.34, .8, n * (1.25 - r * r)) * smoothstep(1., .55, r);
  float lit = clamp(.5 + (fbm7(vUv * 3.2 + 3. + vec2(.05, .04)) - fbm7(vUv * 3.2 + 3.)) * 9., 0., 1.);
  gl_FragColor = vec4(a, lit, n, 1.); }`;
