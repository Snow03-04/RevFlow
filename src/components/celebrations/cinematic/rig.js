// The crew of a sequence: the key light with its shadow, and the camera's dolly — a track laid
// through the set that the camera rides at whatever speed the music asks for.
import * as THREE from "three";
import { clamp, lerp } from "./base";

/**
 * The key light of a scene (sun, moon, the glow of a fire) with a shadow that follows the action:
 * `aim(focus, towardsLight)` centres the shadowed area (a square `extent` wide) on `focus`.
 * The shadow map is moved in whole texels, so shadows do not crawl as the camera travels.
 */
export function createSun({ color = 0xffffff, intensity = 3, extent = 120, mapSize = 2048, depth = 600, bias = -0.0004, normalBias = 0.04, radius = 2.2 } = {}) {
  const light = new THREE.DirectionalLight(color, intensity);
  light.castShadow = true;
  const s = light.shadow; s.mapSize.set(mapSize, mapSize); s.bias = bias; s.normalBias = normalBias; s.radius = radius;
  const c = s.camera; c.left = -extent / 2; c.right = extent / 2; c.top = extent / 2; c.bottom = -extent / 2; c.near = 1; c.far = depth; c.updateProjectionMatrix();
  const rig = new THREE.Group(); rig.add(light, light.target);
  const right = new THREE.Vector3(), up = new THREE.Vector3(), dir = new THREE.Vector3(), centre = new THREE.Vector3(), texel = extent / mapSize;
  return { light, rig,
    aim(focus, towardsLight) {
      dir.copy(towardsLight).normalize();
      right.crossVectors(Math.abs(dir.y) > 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0), dir).normalize(); up.crossVectors(dir, right);
      // the centre of the map, snapped to its own texel grid
      const x = Math.round(focus.dot(right) / texel) * texel, y = Math.round(focus.dot(up) / texel) * texel, z = focus.dot(dir);
      centre.set(0, 0, 0).addScaledVector(right, x).addScaledVector(up, y).addScaledVector(dir, z);
      light.target.position.copy(centre); light.position.copy(centre).addScaledVector(dir, depth * 0.5);
      light.target.updateMatrixWorld(); light.updateMatrixWorld();
    },
  };
}

/**
 * A track through points `[x, y, z]`: `at(d, out)` is the position `d` world units along it,
 * `ahead(d, out)` the direction of travel there. Smooth through every point, even spacing.
 */
export function createTrack(points, { closed = false, tension = 0.5 } = {}) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), closed, "centripetal", tension);
  curve.arcLengthDivisions = Math.max(400, points.length * 60);
  const length = curve.getLength();
  return { length, curve,
    at(d, out = new THREE.Vector3()) { return curve.getPointAt(clamp(d / length), out); },
    ahead(d, out = new THREE.Vector3()) { return curve.getTangentAt(clamp(d / length), out); },
  };
}

/**
 * Distance along a track as a function of time, from keys `[time, distance]`. Between keys the
 * speed changes smoothly (no jerk at a key), and a key may hold the camera still or let it surge:
 * the slope at each key is the average of the two sides unless `[time, distance, speed]` gives it.
 */
export function createPace(keys) {
  const n = keys.length, slope = keys.map((k, i) => {
    if (k[2] !== undefined) return k[2];
    if (i === 0) return (keys[1][1] - k[1]) / (keys[1][0] - k[0]);
    if (i === n - 1) return (k[1] - keys[i - 1][1]) / (k[0] - keys[i - 1][0]);
    const a = (k[1] - keys[i - 1][1]) / (k[0] - keys[i - 1][0]), b = (keys[i + 1][1] - k[1]) / (keys[i + 1][0] - k[0]);
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);                                 // never overshoots: the camera does not go back on itself
  });
  return (t) => {
    if (t <= keys[0][0]) return keys[0][1];
    if (t >= keys[n - 1][0]) return keys[n - 1][1];
    let i = 1; while (keys[i][0] < t) i++;
    const [t0, d0] = keys[i - 1], [t1, d1] = keys[i], h = t1 - t0, u = (t - t0) / h, u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * d0 + (u3 - 2 * u2 + u) * h * slope[i - 1] + (-2 * u3 + 3 * u2) * d1 + (u3 - u2) * h * slope[i];
  };
}

/** The same curve for any value through time (height of the eye, field of view, exposure). */
export const createCurve = createPace;

// A hand on the camera: a few sines that never repeat within a sequence. Returns offsets around zero.
export function handheld(t, seed = 0) {
  const a = t * 0.83 + seed * 7.1, b = t * 1.31 + seed * 3.7, c = t * 0.47 + seed * 1.3;
  return [Math.sin(a) * 0.6 + Math.sin(b * 2.3) * 0.25 + Math.sin(c * 5.1) * 0.15, Math.sin(b) * 0.6 + Math.sin(c * 2.9) * 0.25 + Math.sin(a * 4.3) * 0.15, Math.sin(c) * 0.7 + Math.sin(a * 1.9) * 0.3];
}

/** How much the last beat still rings at time `t`: 1 on a beat of `times` (sorted), falling by `decay` per second. */
export function beatPulse(times, t, decay = 6) {
  let lo = 0, hi = times.length - 1, last = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (times[m] <= t) { last = m; lo = m + 1; } else hi = m - 1; }
  return last < 0 ? 0 : Math.exp(-(t - times[last]) * decay);
}
/** A regular grid of beats: `first + k · period`, between `from` and `to`. */
export function beatGrid(first, period, from, to) { const out = []; for (let k = Math.ceil((from - first) / period); first + k * period <= to; k++) out.push(first + k * period); return out; }

export { lerp };
