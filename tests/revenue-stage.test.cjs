require("../scripts/register-ts.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createRevenueStage } = require("../src/components/celebrations/revenue-stage.ts");
const { revenueMilestone } = require("../src/lib/revenue-milestones.ts");

function setup(t, reduced = true) {
  class Node {
    children = []; parent = null; hidden = false; attributes = {}; className = ""; ownText = "";
    style = { setProperty(name, value) { this[name] = value; } };
    classList = { toggle() {} };
    append(...children) { for (const child of children) { child.parent = this; this.children.push(child); } }
    replaceChildren(...children) { this.ownText = ""; this.children = []; this.append(...children); }
    set textContent(text) { this.children = []; this.ownText = text; }
    get textContent() { return this.ownText + this.children.map(child => child.textContent).join(""); }
    setAttribute(name, value) { this.attributes[name] = value; }
    remove() { this.parent.children = this.parent.children.filter(child => child !== this); }
    getContext() { return null; }
  }
  const doc = new EventTarget(); doc.hidden = false; doc.body = new Node(); doc.createElement = () => new Node();
  const media = new EventTarget(); media.matches = reduced;
  const timers = new Map(); let nextTimer = 0, frames = 0;
  const win = new EventTarget(); win.matchMedia = () => media;
  win.setTimeout = (callback) => { const id = ++nextTimer; timers.set(id, callback); return id; };
  const globals = { document: doc, window: win,
    clearTimeout: id => timers.delete(id), cancelAnimationFrame() {}, requestAnimationFrame() { frames++; return frames; } };
  for (const [key, value] of Object.entries(globals)) {
    const descriptor = Object.getOwnPropertyDescriptor(global, key);
    Object.defineProperty(global, key, { configurable: true, value });
    t.after(() => descriptor ? Object.defineProperty(global, key, descriptor) : delete global[key]);
  }
  return { doc, media, timers, frames: () => frames };
}

test("private celebrations never put an amount into visible or accessible text, including a setting changed mid-animation", t => {
  const f = setup(t); let privateNumbers = true;
  const stage = createRevenueStage(f.doc.body, { privateNumbers: () => privateNumbers });
  stage.show([revenueMilestone(10000)], "EUR");
  const layer = f.doc.body.children[0], copy = layer.children[3];
  assert.equal(layer.hidden, false);
  assert.equal(copy.attributes.role, "status");
  assert.doesNotMatch(copy.textContent, /\d|€/);
  privateNumbers = false; stage.privacy();
  assert.match(copy.textContent, /10\s*000/); assert.match(copy.textContent, /€/);
  privateNumbers = true; stage.privacy();
  assert.doesNotMatch(copy.textContent, /\d|€/);
  stage.destroy(); assert.equal(f.doc.body.children.length, 0); assert.equal(f.timers.size, 0);
});

test("reduced motion uses a finite announcement with no drawing loop; hidden pages cancel current and queued moments", t => {
  const f = setup(t); const starts = [];
  const stage = createRevenueStage(f.doc.body, { privateNumbers: () => false, onStart: event => starts.push(event.amount) });
  stage.show([revenueMilestone(1000), revenueMilestone(2000)], "EUR");
  assert.deepEqual(starts, [1000]); assert.equal(f.frames(), 0); assert.equal(f.timers.size, 1);
  f.doc.hidden = true; f.doc.dispatchEvent(new Event("visibilitychange"));
  assert.equal(f.doc.body.children[0].hidden, true); assert.equal(f.timers.size, 0);
  stage.show([revenueMilestone(3000)], "EUR"); assert.deepEqual(starts, [1000]);
  f.doc.hidden = false; stage.show([revenueMilestone(4000)], "EUR"); assert.deepEqual(starts, [1000, 4000]);
  f.media.dispatchEvent(new Event("change")); assert.equal(f.timers.size, 0);
  stage.destroy();
});

test("a replay batch keeps every thousand and past-day captions do not claim today's revenue", t => {
  const f = setup(t, false), starts = [];
  const stage = createRevenueStage(f.doc.body, { privateNumbers: () => false, onStart: event => starts.push(event.amount) });
  stage.show(Array.from({ length: 10 }, (_, i) => revenueMilestone((i + 1) * 1000)), "USD", "em faturação nesse dia");
  assert.deepEqual(starts, [1000]);
  assert.match(f.doc.body.children[0].children[3].textContent, /nesse dia/);
  assert.doesNotMatch(f.doc.body.children[0].children[3].textContent, /hoje/);
  for (let i = 0; i < 10 && stage.busy; i++) [...f.timers.values()][0]();
  assert.deepEqual(starts, Array.from({ length: 10 }, (_, i) => (i + 1) * 1000));
  stage.cancel(); assert.equal(f.timers.size, 0); assert.equal(f.doc.body.children[0].hidden, true);
  stage.destroy();
});

test("headline celebrations hold their full longer duration and leave no visible overlay after completion", t => {
  const f = setup(t, false);
  const stage = createRevenueStage(f.doc.body, { privateNumbers: () => false });
  stage.show([revenueMilestone(10000)], "EUR");
  const layer = f.doc.body.children[0];
  // Without the 3D sequence 10 000 still plays its own 33 s clip in full, plus the headline tail.
  assert.equal(layer.style["--rf-duration"], "35000ms");
  const finish = [...f.timers.values()][0]; finish();
  assert.equal(layer.hidden, true); assert.equal(f.timers.size, 0);
  assert.equal(layer.children[3].textContent, "REVFLOW · MARCO DO DIA");
  stage.destroy();
});

test("private milestones are silent and hiding a visible milestone immediately stops its cue", t => {
  const f = setup(t), audio = require("../src/components/celebrations/revenue-audio.ts");
  const original = audio.createRevenueAudio;
  let hidden = true, playing = false, plays = 0;
  audio.createRevenueAudio = () => ({ enabled: true, toggle() {}, destroy() {},
    play() { playing = true; plays++; }, stop() { playing = false; } });
  t.after(() => { audio.createRevenueAudio = original; });
  const stage = createRevenueStage(f.doc.body, { privateNumbers: () => hidden });
  stage.show([revenueMilestone(5000)], "EUR");
  const layer = f.doc.body.children[0];
  assert.equal(plays, 0); assert.equal(layer.children[4].hidden, true);
  hidden = false; stage.cancel(); stage.show([revenueMilestone(6000)], "EUR");
  assert.equal(playing, true); assert.equal(plays, 1); assert.equal(layer.children[4].hidden, false);
  hidden = true; stage.privacy();
  assert.equal(playing, false); assert.equal(layer.children[4].hidden, true);
  assert.doesNotMatch(layer.children[3].textContent, /\d|€/);
  hidden = false; stage.privacy(); assert.equal(plays, 1, "unhiding never replays an old celebration");
  stage.destroy();
});

test("each thousand warms the white headline towards champagne gold and increases glow, including after 10k", t => {
  const f = setup(t), stage = createRevenueStage(f.doc.body, { privateNumbers: () => false });
  let previousGlow = 0, previousBlue = 256;
  for (let amount = 1000; amount <= 20000; amount += 1000) {
    stage.cancel(); stage.show([revenueMilestone(amount)], "EUR");
    const style = f.doc.body.children[0].style, color = style["--rf-color"];
    const glow = parseFloat(style["--rf-far-glow"]), blue = parseInt(color.slice(5), 16);
    if (amount === 1000) assert.equal(color, "#ffffff");
    assert.ok(blue < previousBlue, `gold progresses at ${amount}`);
    assert.ok(glow > previousGlow, `glow progresses at ${amount}`);
    assert.ok(glow <= 130);
    previousGlow = glow; previousBlue = blue;
  }
  stage.destroy();
});

test("a combined 5k crossing retains 6k and 7k after the cinematic sequence", t => {
  const f = setup(t), starts = [];
  const stage = createRevenueStage(f.doc.body, { privateNumbers: () => false, onStart: event => starts.push(event.amount) });
  stage.show([5000, 6000, 7000].map(revenueMilestone), "EUR");
  for (let i = 0; i < 3 && stage.busy; i++) [...f.timers.values()][0]();
  assert.deepEqual(starts, [5000, 6000, 7000]);
  assert.equal(stage.busy, false);
  stage.destroy();
});

test("successive live or replay crossings keep every queued thousand, including a later cinematic milestone", t => {
  const f = setup(t), starts = [];
  const stage = createRevenueStage(f.doc.body, { privateNumbers: () => false, onStart: event => starts.push(event.amount) });
  for (let amount = 5000; amount <= 12000; amount += 1000) stage.show([revenueMilestone(amount)], "EUR");
  for (let i = 0; i < 8 && stage.busy; i++) [...f.timers.values()][0]();
  assert.deepEqual(starts, [5000, 6000, 7000, 8000, 9000, 10000, 11000, 12000]);
  assert.equal(stage.busy, false);
  assert.equal(f.timers.size, 0);
  stage.destroy();
});
