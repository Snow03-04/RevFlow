// Runs one milestone sequence at a time on a single WebGL canvas. The sequences themselves are
// loaded on demand, so three.js and the scenes never reach a page that is not celebrating.
import * as THREE from "three";
import { createFilm } from "./film";

const LOADERS = { podium: () => import("./podium"), boat: () => import("./boat"), city: () => import("./city"), forest: () => import("./forest"), lab: () => import("./lab"), studio: () => import("./studio") };
const blank = new THREE.Camera();

export function createCinema(canvas) {
  let film = null, playing = null, raf = 0;
  function wipe() { if (film && !film.lost) { try { film.render(null, blank, { opacity: 0, overlay: 1 }, 0); } catch { /* the context is gone */ } } }
  function halt() {
    cancelAnimationFrame(raf); raf = 0;
    const was = playing; playing = null;
    if (!was) return;
    // Whatever a sequence did to the page (panels, the globe) is undone before anything else.
    try { was.sequence.end?.(); } catch { /* restoring must never throw past here */ }
    try { was.sequence.dispose(); } catch { /* already released */ }
    wipe();
  }
  return {
    /** Build a sequence before its music starts: geometry, textures and shaders are ready by frame one. */
    async prepare(kind, context) {
      const loaded = await LOADERS[kind]();
      film ??= createFilm(canvas);
      if (film.lost) throw new Error("WebGL context lost");
      const started = performance.now();
      const sequence = await loaded.create({ ...context, film }); const built = performance.now() - started;
      // No shader is left to compile on the first frame it is needed: that would freeze the picture mid-sequence.
      for (const [scene, camera] of sequence.warm ?? []) await film.compile(scene, camera);
      // …and what only enters the picture later (a figure, a light, a shadow it casts) is drawn once now, out of sight, for the same reason
      await sequence.rehearse?.(film);
      globalThis.__revflowTrace?.prepared?.(kind, performance.now() - started, built);
      if (sequence.debug) sequence.debug.prepare = `build ${Math.round(built)} ms + compile ${Math.round(performance.now() - started - built)} ms`;
      return sequence;
    },
    /** Draw `sequence` for whatever second `clock()` reports, until `seconds` have gone by. */
    play(sequence, clock, seconds, onEnd, onError) {
      halt();
      const mine = (playing = { sequence });
      film.onLost = () => { if (playing === mine) { halt(); onError?.(); } };
      let last = performance.now();
      const tick = (stamp) => {
        if (playing !== mine) return;
        const t = clock();
        if (t >= seconds) { halt(); onEnd?.(); return; }
        try {
          const out = sequence.frame(Math.max(0, t), film);
          globalThis.__revflowTrace?.frame?.(t, !!film.revealed);
          if (out?.flat) film.renderFlat(out.flat); else if (out) film.render(out.scene, out.camera, out.look, t);
        } catch (error) {
          console.warn("Celebration sequence stopped", error);
          halt(); onError?.(); return;
        }
        film.pace(stamp - last); last = stamp;
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    },
    /** One frame at a fixed second, for stills and checks. */
    still(sequence, t) {
      // the instant just before, so the motion blur of this one has something to be measured against
      const before = sequence.frame(Math.max(0, t - 1 / 60), film); if (before && !before.flat && before.camera?.isPerspectiveCamera) film.prime(before.camera);
      const out = sequence.frame(t, film); if (out?.flat) film.renderFlat(out.flat); else film.render(out.scene, out.camera, out.look, t);
    },
    get busy() { return !!playing; },
    stop: halt,
    dispose() { halt(); film?.dispose(); film = null; },
  };
}
