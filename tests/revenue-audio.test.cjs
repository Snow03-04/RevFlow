require("../scripts/register-ts.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createRevenueAudio, setRevenueSound, REVENUE_SOUND_KEY, REVENUE_WHOOSH_SECONDS, revenueCelebrationDuration } = require("../src/components/celebrations/revenue-audio.ts");
const { revenueMilestone } = require("../src/lib/revenue-milestones.ts");

function setup(t) {
  let created = 0, buffers = 0, requests = 0; const nodes = [], sources = [], values = new Map();
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const node = () => { const item = { gain: param(), frequency: param(), Q: param(), disconnected: false,
    connect(next) { return next; }, disconnect() { this.disconnected = true; } }; nodes.push(item); return item; };
  class Audio {
    state = "running"; currentTime = 10; destination = {}; sampleRate = 8000;
    constructor() { created++; }
    createGain() { return node(); } createBiquadFilter() { return node(); }
    createBuffer(channels, length) { buffers++; return { duration: length / this.sampleRate, getChannelData: () => new Float32Array(length) }; }
    createBufferSource() { const source = Object.assign(node(), { stops: [], start(at, offset, duration) { this.started = at; this.offset = offset; this.duration = duration; }, stop(at) { this.stops.push(at); } }); sources.push(source); return source; }
    async close() { this.state = "closed"; } async resume() { this.state = "running"; }
  }
  class Storage extends Event { constructor(key) { super("storage"); this.key = key; } }
  const doc = new EventTarget(); doc.hidden = false;
  const win = new EventTarget(); win.AudioContext = Audio;
  const globals = { window: win, document: doc, StorageEvent: Storage,
    fetch() { requests++; throw Error("Entrance audio must not request files"); },
    localStorage: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) } };
  for (const [key, value] of Object.entries(globals)) {
    const descriptor = Object.getOwnPropertyDescriptor(global, key);
    Object.defineProperty(global, key, { configurable: true, value });
    t.after(() => descriptor ? Object.defineProperty(global, key, descriptor) : delete global[key]);
  }
  return { doc, win, nodes, sources, values, created: () => created, buffers: () => buffers, requests: () => requests, Storage };
}

test("every entrance uses one local, finite woof and keeps the longer visual celebration", t => {
  const f = setup(t), audio = createRevenueAudio();
  audio.play(); assert.equal(f.created(), 0);
  f.doc.dispatchEvent(new Event("pointerdown"));
  for (const amount of [1000, 2000, 5000, 10000, 11000, 40000]) {
    const before = f.sources.length;
    audio.play(); assert.equal(f.sources.length, before + 1);
    const source = f.sources.at(-1);
    assert.equal(source.buffer.duration, REVENUE_WHOOSH_SECONDS);
    assert.equal(source.offset, 0); assert.equal(source.duration, 1.8);
    assert.ok(Math.abs(source.stops[0] - source.started - 1.8) < 1e-9);
    assert.ok(revenueCelebrationDuration(revenueMilestone(amount)) >= 8000);
    source.onended(); assert.ok(f.nodes.every(n => n.disconnected));
  }
  assert.equal(f.buffers(), 1); assert.equal(f.requests(), 0);
  assert.equal(revenueCelebrationDuration(revenueMilestone(10000)), 14200);
  audio.destroy();
});

test("mute, backgrounding, replacement and teardown cut the cue without replaying it later", t => {
  const f = setup(t), audio = createRevenueAudio();
  f.doc.dispatchEvent(new Event("pointerdown")); audio.play();
  const first = f.sources[0]; audio.play(); assert.equal(first.stops.length, 2); assert.equal(first.disconnected, true);
  setRevenueSound(false); assert.ok(f.nodes.every(n => n.disconnected));
  audio.play(); assert.equal(f.sources.length, 2);
  setRevenueSound(true); assert.equal(f.sources.length, 2);
  audio.play(); f.doc.hidden = true; f.doc.dispatchEvent(new Event("visibilitychange"));
  assert.ok(f.nodes.every(n => n.disconnected)); audio.play(); assert.equal(f.sources.length, 3);
  f.doc.hidden = false; audio.destroy(); f.doc.dispatchEvent(new Event("pointerdown"));
  audio.play(); assert.equal(f.created(), 1); assert.equal(f.sources.length, 3);
});

test("privacy and saved/cross-tab mute remain silent without changing the owner's preference", t => {
  const f = setup(t); let hidden = true;
  const audio = createRevenueAudio(() => {}, () => hidden);
  f.doc.dispatchEvent(new Event("pointerdown")); audio.play(); assert.equal(f.created(), 0); assert.equal(f.requests(), 0);
  hidden = false; f.doc.dispatchEvent(new Event("pointerdown")); audio.play(); assert.equal(f.sources.length, 1);
  hidden = true; audio.stop(); audio.play(); assert.equal(f.sources.length, 1); assert.equal(audio.enabled, true);
  hidden = false; f.values.set(REVENUE_SOUND_KEY, "0"); f.win.dispatchEvent(new f.Storage(REVENUE_SOUND_KEY));
  audio.play(); assert.equal(audio.enabled, false); assert.equal(f.sources.length, 1);
  audio.destroy();
  const muted = createRevenueAudio(); f.doc.dispatchEvent(new Event("pointerdown")); muted.play();
  assert.equal(f.created(), 1); assert.equal(f.sources.length, 1); muted.destroy();
});
