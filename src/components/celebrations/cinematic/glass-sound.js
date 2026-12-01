// The sound of the 10 000's glass: each blow that cracks a panel, and the instant everything lets go.
//
// Nothing is recorded. A pane of glass is a set of stiff, lightly damped modes, far from harmonic:
// struck, it rings in many high partials at once; cracking, it clicks — each fracture a tiny impulse
// that excites a few of those partials for a few milliseconds; broken, hundreds of pieces ring
// together and then rain on the floor. That is what is built here, sample by sample, as plain
// arrays: the voices are made once before the sequence starts and handed to the celebration's
// audio clock, which places each one on the frame of its blow (see RevenueSession.cue).
const RATE = 44100, TAU = Math.PI * 2;

function random(seed) { let s = (seed * 2654435761) >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

/** Add a struck mode to `out`: a sinusoid of `freq` Hz starting at second `at`, dying by 60 dB in `ring` seconds. */
function mode(out, at, freq, ring, gain, phase = 0) {
  const start = Math.max(0, Math.round(at * RATE)), count = Math.min(out.length - start, Math.ceil(ring * RATE));
  if (count <= 2 || freq >= RATE * 0.47) return;
  // a two-pole resonator run free: no trigonometry per sample
  const w = (TAU * freq) / RATE, r = Math.pow(0.001, 1 / (ring * RATE)), k = 2 * r * Math.cos(w), r2 = r * r;
  let y1 = Math.sin(phase - w) / r * gain, y2 = Math.sin(phase - 2 * w) / r2 * gain;
  // (a few samples of fade-in: a mode cannot start with a step, that would be a click of its own)
  for (let i = 0; i < count; i++) { const y = k * y1 - r2 * y2; y2 = y1; y1 = y; out[start + i] += i < 12 ? y * (i / 12) : y; }
}

/** Add a burst of noise shaped by a band (state-variable filter) and an envelope: a click, a crunch, a hiss. */
function burst(out, r, at, { length, attack = 0.0004, decay, low, high, gain }) {
  const start = Math.max(0, Math.round(at * RATE)), count = Math.min(out.length - start, Math.ceil(length * RATE));
  if (count <= 0) return;
  // high-pass at `low`, low-pass at `high`: two one-pole sections each way are enough for a click
  const a = Math.exp((-TAU * high) / RATE), b = Math.exp((-TAU * low) / RATE);
  let l1 = 0, l2 = 0, h1 = 0, h2 = 0;
  for (let i = 0; i < count; i++) {
    const t = i / RATE, env = Math.min(1, t / attack) * Math.exp(-t / decay), x = (r() * 2 - 1) * env;
    l1 = l1 * a + x * (1 - a); l2 = l2 * a + l1 * (1 - a);
    h1 = h1 * b + l2 * (1 - b); h2 = h2 * b + h1 * (1 - b);
    out[start + i] += (l2 - h2) * gain;
  }
}

/** A dull blow with weight: a sine that drops in pitch as it dies (the hand of whatever is hitting the glass). */
function thump(out, at, { from, to, ring, gain }) {
  const start = Math.max(0, Math.round(at * RATE)), count = Math.min(out.length - start, Math.ceil(ring * RATE));
  let phase = 0;
  for (let i = 0; i < count; i++) { const u = i / count, f = to + (from - to) * Math.exp(-u * 5); phase += (TAU * f) / RATE; out[start + i] += Math.sin(phase) * Math.exp(-u * 6.5) * Math.min(1, i / 40) * gain; }
}

/** The partials of one pane: stiff plate modes, stretched away from the harmonics, each with its own life. */
function pane(r, base, count) {
  const modes = [];
  for (let n = 1; n <= count; n++) { const f = base * Math.pow(n, 1.62) * (0.93 + r() * 0.14) + r() * 90; if (f < 15500) modes.push(f); }
  return modes;
}

/** Soft ceiling: dense moments stay under full scale without the hard edge of clipping. */
function settle(channels, peak) {
  let top = 0; for (const c of channels) for (let i = 0; i < c.length; i++) top = Math.max(top, Math.abs(c[i]));
  const g = top > 0 ? 1.25 / top : 1;
  for (const c of channels) for (let i = 0; i < c.length; i++) c[i] = Math.tanh(c[i] * g) * peak;
  // a short fade at the very end, so the tail never stops on a step
  for (const c of channels) { const n = Math.min(c.length, 2200); for (let i = 0; i < n; i++) c[c.length - 1 - i] *= i / n; }
}

/** One blow that cracks a pane. `strength` 0–1: the later blows land on glass that is already giving way. */
function crack(seed, strength) {
  const r = random(seed), out = new Float32Array(Math.round(RATE * 1.05));
  const modes = pane(r, 760 + r() * 520, 16);
  // the blow: weight below, the knock of the pane, the snap of the glass
  thump(out, 0, { from: 150 + r() * 40, to: 58, ring: 0.2, gain: 0.8 });
  thump(out, 0, { from: 420, to: 240, ring: 0.055, gain: 0.5 });
  burst(out, r, 0, { length: 0.05, decay: 0.005, low: 1700, high: 9500, gain: 2.5 });
  burst(out, r, 0.0005, { length: 0.09, decay: 0.022, low: 300, high: 1500, gain: 1.1 });
  // the pane rings for an instant: cracked glass is damped, it does not sing
  for (const f of modes) mode(out, 0.0008 + r() * 0.001, f, 0.05 + r() * 0.16 * (2400 / (f + 800)), (0.5 + r() * 0.5) * (f < 5000 ? 1 : 0.6), r() * TAU);
  // the crack running out from the blow: most of it at once, then the stragglers, each fracture a tick
  const ticks = Math.round(16 + strength * 22 + r() * 6);
  for (let i = 0; i < ticks; i++) {
    const late = r(), at = 0.004 + (late < 0.62 ? r() * 0.085 : 0.085 + Math.pow(r(), 1.6) * (0.3 + strength * 0.3));
    const level = (0.5 + r() * 0.7) * (late < 0.62 ? 1 : 0.55) * (1 - at * 0.8);
    burst(out, r, at, { length: 0.012, decay: 0.0011 + r() * 0.002, low: 3200 + r() * 2500, high: 14000, gain: 2.4 * level });
    const count = 2 + Math.floor(r() * 3);
    for (let k = 0; k < count; k++) mode(out, at + 0.0002, 2800 + Math.pow(r(), 0.7) * 9500, 0.014 + r() * 0.06, 0.62 * level, r() * TAU);
  }
  // a last creak as the pieces shift against each other
  if (strength > 0.4) for (let i = 0; i < 5; i++) { const at = 0.42 + r() * 0.4; burst(out, r, at, { length: 0.01, decay: 0.0012, low: 4200, high: 13000, gain: 0.8 * r() }); mode(out, at, 3500 + r() * 6000, 0.03, 0.09, r() * TAU); }
  settle([out], 0.86);
  return out;
}

/** Everything lets go: the burst, the pieces ringing against each other, and their fall. Stereo, `pans` −1…1 are where the panes are. */
function shatter(seed, pans, stagger) {
  const r = random(seed), length = Math.round(RATE * 3.6), L = new Float32Array(length), R = new Float32Array(length), mono = new Float32Array(length);
  const place = (buffer, pan, gain = 1) => { const a = (pan + 1) * Math.PI / 4, gl = Math.cos(a) * gain, gr = Math.sin(a) * gain; for (let i = 0; i < length; i++) { const v = buffer[i]; if (v !== 0) { L[i] += v * gl; R[i] += v * gr; buffer[i] = 0; } } };
  // the weight of it, in the middle
  thump(mono, 0, { from: 110, to: 44, ring: 0.42, gain: 1.5 }); thump(mono, 0.004, { from: 260, to: 120, ring: 0.12, gain: 0.8 });
  burst(mono, r, 0, { length: 0.5, decay: 0.07, low: 180, high: 1100, gain: 2.2 });
  place(mono, 0);
  // each pane goes in its own place and its own instant
  pans.forEach((pan, index) => {
    const at = stagger[index] ?? 0, modes = pane(r, 640 + r() * 700, 20);
    burst(mono, r, at, { length: 0.4, decay: 0.045 + r() * 0.03, low: 1500, high: 12500, gain: 3.3 });
    burst(mono, r, at + 0.002, { length: 0.9, decay: 0.2, low: 5200, high: 15000, gain: 0.7 });
    for (const f of modes) mode(mono, at + r() * 0.004, f, 0.07 + r() * 0.2 * (2600 / (f + 900)), 0.5 + r() * 0.4, r() * TAU);
    place(mono, pan * 0.85);
    // its pieces: struck against each other in the first tenths of a second…
    for (let i = 0; i < 46; i++) {
      const t = at + 0.006 + -Math.log(1 - r() * 0.97) * 0.075, f = 1900 * Math.pow(7.2, r()), level = (0.25 + r() * 0.75) * Math.exp(-(t - at) * 2.2);
      mode(mono, t, f, 0.018 + r() * 0.1, 0.9 * level, r() * TAU); if (r() < 0.6) mode(mono, t, f * (1.38 + r() * 0.5), 0.012 + r() * 0.06, 0.5 * level, r() * TAU);
      burst(mono, r, t, { length: 0.008, decay: 0.0009 + r() * 0.0012, low: 4000, high: 14500, gain: 1.6 * level });
      place(mono, Math.max(-1, Math.min(1, pan * 0.85 + (r() - 0.5) * 0.7)));
    }
  });
  // …and falling: pieces land and skitter for a couple of seconds, fewer and fewer, a larger one now and then
  for (let i = 0; i < 230; i++) {
    const t = 0.34 + -Math.log(1 - r() * 0.985) * 0.62; if (t > 3.3) continue;
    const big = r() < 0.085, f = big ? 1100 + r() * 1700 : 2300 * Math.pow(5.6, r()), level = (big ? 0.85 : 0.2 + r() * 0.5) * Math.exp(-(t - 0.34) * 0.85);
    mode(mono, t, f, big ? 0.16 + r() * 0.2 : 0.02 + r() * 0.09, 2.3 * level, r() * TAU);
    mode(mono, t + 0.0004, f * (1.47 + r() * 0.3), big ? 0.1 + r() * 0.1 : 0.015 + r() * 0.05, 1.3 * level, r() * TAU);
    if (big) { mode(mono, t, f * 2.76, 0.08, 0.7 * level, r() * TAU); const again = t + 0.05 + r() * 0.08; mode(mono, again, f * 1.01, 0.1, 0.9 * level, r() * TAU); burst(mono, r, again, { length: 0.008, decay: 0.001, low: 3000, high: 12000, gain: 3 * level }); }
    burst(mono, r, t, { length: 0.008, decay: 0.0008 + r() * 0.001, low: 3600, high: 14500, gain: 4.5 * level });
    place(mono, (r() * 2 - 1) * 0.9);
  }
  settle([L, R], 0.94);
  return [L, R];
}

/**
 * The voices of one break: `cracks[i]` (mono) for the i-th blow, and `shatter(pans, stagger)` for the
 * instant the panes let go (stereo, built for where they are on the screen). All at `sampleRate`.
 */
export function createGlassSounds({ blows = 7, seed = 23 } = {}) {
  const cracks = Array.from({ length: blows }, (_, i) => crack(seed * 31 + i * 7 + 1, blows > 1 ? i / (blows - 1) : 1));
  return { sampleRate: RATE, cracks, shatter: (pans, stagger) => shatter(seed * 17 + 5, pans, stagger) };
}
