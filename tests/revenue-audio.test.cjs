require("../scripts/register-ts.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createRevenueAudio, setRevenueSound, REVENUE_SOUND_KEY, REVENUE_MUSIC_URL, REVENUE_MUSIC_SECONDS, REVENUE_MUSIC_VOLUME, revenueCelebrationDuration } = require("../src/components/celebrations/revenue-audio.ts");
const { revenueMilestone } = require("../src/lib/revenue-milestones.ts");
const flush = () => new Promise(resolve => setImmediate(resolve));

function setup(t, deferred = false) {
  let created = 0, decodes = 0, release; const nodes = [], sources = [], requests = [], values = new Map();
  const gate = deferred ? new Promise(resolve => { release = resolve; }) : Promise.resolve();
  const param = () => ({ values: [], setValueAtTime(value) { this.values.push(value); }, linearRampToValueAtTime(value) { this.values.push(value); } });
  const node = () => { const item = { gain: param(), disconnected: false,
    connect(next) { return next; }, disconnect() { this.disconnected = true; } }; nodes.push(item); return item; };
  class Audio {
    state = "running"; currentTime = 10; destination = {};
    constructor() { created++; }
    createGain() { return node(); }
    async decodeAudioData() { decodes++; return { duration: 20.01 }; }
    createBufferSource() { const source = Object.assign(node(), { stops: [], start(at, offset, duration) { this.started = at; this.offset = offset; this.duration = duration; }, stop(at) { this.stops.push(at); } }); sources.push(source); return source; }
    async close() { this.state = "closed"; } async resume() { this.state = "running"; }
  }
  class Storage extends Event { constructor(key) { super("storage"); this.key = key; } }
  const doc = new EventTarget(); doc.hidden = false;
  const win = new EventTarget(); win.AudioContext = Audio;
  const globals = { window: win, document: doc, StorageEvent: Storage,
    async fetch(url, options) { requests.push({ url, ...options }); await gate; return { ok: true, arrayBuffer: async () => new ArrayBuffer(4) }; },
    localStorage: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) } };
  for (const [key, value] of Object.entries(globals)) {
    const descriptor = Object.getOwnPropertyDescriptor(global, key);
    Object.defineProperty(global, key, { configurable: true, value });
    t.after(() => descriptor ? Object.defineProperty(global, key, descriptor) : delete global[key]);
  }
  return { doc, win, nodes, sources, values, requests, release, created: () => created, decodes: () => decodes, Storage };
}

test("milestones without a dedicated track play the complete BRRR clip and reuse one cached static asset", async t => {
  const f = setup(t), audio = createRevenueAudio();
  audio.play(revenueMilestone(2000)); await flush(); assert.equal(f.created(), 0); assert.equal(f.requests.length, 0);
  f.doc.dispatchEvent(new Event("pointerdown")); await flush();
  for (const amount of [5000, 9000, 10000, 11000, 40000]) {
    const before = f.sources.length;
    audio.play(revenueMilestone(amount)); await flush(); assert.equal(f.sources.length, before + 1);
    const source = f.sources.at(-1);
    assert.equal(source.offset, 0); assert.equal(source.duration, REVENUE_MUSIC_SECONDS); assert.equal(source.loop, false);
    assert.ok(Math.abs(source.stops[0] - source.started - 13) < 1e-9);
    assert.ok(revenueCelebrationDuration(revenueMilestone(amount)) > 13000);
    assert.ok(revenueCelebrationDuration(revenueMilestone(amount), true) > 13000);
    source.onended(); assert.ok(f.nodes.every(n => n.disconnected));
  }
  assert.equal(f.decodes(), 1); assert.equal(f.requests.length, 1);
  assert.equal(f.requests[0].url, REVENUE_MUSIC_URL); assert.equal(f.requests[0].cache, "force-cache");
  assert.ok(f.nodes.every(n => n.gain.values.every(value => value <= REVENUE_MUSIC_VOLUME)));
  audio.destroy();
});

test("every dedicated milestone keeps its exact clip and duration without looping, including repeated replay", async t => {
  const f = setup(t), audio = createRevenueAudio();
  const { REVENUE_FIRST_MUSIC_URL, REVENUE_2K_MUSIC_URL, REVENUE_3K_MUSIC_URL, REVENUE_4K_MUSIC_URL, REVENUE_6K_MUSIC_URL, REVENUE_7K_MUSIC_URL } = require("../src/components/celebrations/revenue-audio.ts");
  f.doc.dispatchEvent(new Event("pointerdown")); await flush(); assert.equal(f.requests.length, 0);
  for (const [amount, seconds] of [[1000, 12], [2000, 14], [3000, 10], [4000, 20], [5000, 13], [6000, 12], [7000, 15], [1000, 12], [2000, 14], [3000, 10], [4000, 20], [6000, 12], [7000, 15]]) {
    audio.play(revenueMilestone(amount)); await flush();
    assert.equal(f.sources.at(-1).duration, seconds);
    assert.equal(f.sources.at(-1).loop, false);
    assert.ok(revenueCelebrationDuration(revenueMilestone(amount)) > seconds * 1000);
  }
  assert.deepEqual(f.requests.map(request => request.url), [REVENUE_FIRST_MUSIC_URL, REVENUE_2K_MUSIC_URL, REVENUE_3K_MUSIC_URL, REVENUE_4K_MUSIC_URL, REVENUE_MUSIC_URL, REVENUE_6K_MUSIC_URL, REVENUE_7K_MUSIC_URL]);
  assert.equal(f.decodes(), 7);
  assert.equal(revenueCelebrationDuration(revenueMilestone(1000)), 13200);
  audio.destroy();
});

test("8k plays the complete decoded file from the start without a clip limit or looping", async t => {
  const f = setup(t), audio = createRevenueAudio();
  const { REVENUE_8K_MUSIC_URL } = require("../src/components/celebrations/revenue-audio.ts");
  f.doc.dispatchEvent(new Event("pointerdown"));
  audio.play(revenueMilestone(8000)); await flush();
  const source = f.sources[0];
  assert.equal(f.requests[0].url, REVENUE_8K_MUSIC_URL);
  assert.equal(source.offset, 0); assert.equal(source.duration, source.buffer.duration); assert.equal(source.loop, false);
  audio.destroy();
});

test("mute, backgrounding, replacement and teardown stop music without replaying it later", async t => {
  const f = setup(t), audio = createRevenueAudio();
  f.doc.dispatchEvent(new Event("pointerdown")); audio.play(revenueMilestone(2000)); await flush();
  const first = f.sources[0]; audio.play(revenueMilestone(2000)); await flush(); assert.equal(first.stops.length, 2); assert.equal(first.disconnected, true);
  setRevenueSound(false); assert.ok(f.nodes.every(n => n.disconnected));
  audio.play(revenueMilestone(2000)); await flush(); assert.equal(f.sources.length, 2);
  setRevenueSound(true); await flush(); assert.equal(f.sources.length, 2);
  audio.play(revenueMilestone(2000)); await flush(); f.doc.hidden = true; f.doc.dispatchEvent(new Event("visibilitychange"));
  assert.ok(f.nodes.every(n => n.disconnected)); audio.play(revenueMilestone(2000)); await flush(); assert.equal(f.sources.length, 3);
  f.doc.hidden = false; audio.destroy(); f.doc.dispatchEvent(new Event("pointerdown"));
  audio.play(revenueMilestone(2000)); await flush(); assert.equal(f.created(), 1); assert.equal(f.sources.length, 3);
});

test("privacy and saved/cross-tab mute are silent without fetching music or changing the preference", async t => {
  const f = setup(t); let hidden = true;
  const audio = createRevenueAudio(() => {}, () => hidden);
  f.doc.dispatchEvent(new Event("pointerdown")); audio.play(revenueMilestone(2000)); await flush(); assert.equal(f.created(), 0); assert.equal(f.requests.length, 0);
  hidden = false; f.doc.dispatchEvent(new Event("pointerdown")); audio.play(revenueMilestone(2000)); await flush(); assert.equal(f.sources.length, 1);
  hidden = true; audio.stop(); audio.play(revenueMilestone(2000)); await flush(); assert.equal(f.sources.length, 1); assert.equal(audio.enabled, true);
  hidden = false; f.values.set(REVENUE_SOUND_KEY, "0"); f.win.dispatchEvent(new f.Storage(REVENUE_SOUND_KEY));
  audio.play(revenueMilestone(2000)); await flush(); assert.equal(audio.enabled, false); assert.equal(f.sources.length, 1);
  audio.destroy();
  const muted = createRevenueAudio(); f.doc.dispatchEvent(new Event("pointerdown")); muted.play(revenueMilestone(2000)); await flush();
  assert.equal(f.created(), 1); assert.equal(f.sources.length, 1); assert.equal(f.requests.length, 1); muted.destroy();
});

for (const action of ["cancel", "privacy", "mute", "background", "destroy"]) {
  test(`a slow clip download cannot start an obsolete celebration after ${action}`, async t => {
    const f = setup(t, true); let hidden = false;
    const audio = createRevenueAudio(() => {}, () => hidden);
    f.doc.dispatchEvent(new Event("pointerdown")); audio.play(revenueMilestone(2000));
    if (action === "cancel") audio.stop();
    if (action === "privacy") hidden = true;
    if (action === "mute") setRevenueSound(false);
    if (action === "background") { f.doc.hidden = true; f.doc.dispatchEvent(new Event("visibilitychange")); }
    if (action === "destroy") { audio.destroy(); assert.equal(f.requests[0].signal.aborted, true); }
    f.release(); await flush(); assert.equal(f.sources.length, 0);
    audio.destroy();
  });
}

test("consecutive milestones waiting on the same download only play the current one", async t => {
  const f = setup(t, true), audio = createRevenueAudio();
  f.doc.dispatchEvent(new Event("pointerdown")); audio.play(revenueMilestone(2000)); audio.play(revenueMilestone(2000));
  f.release(); await flush(); assert.equal(f.sources.length, 1); assert.equal(f.requests.length, 1);
  audio.destroy();
});
