require("../scripts/register-ts.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createRevenueStage } = require("../src/components/celebrations/revenue-stage.ts");
const { revenueMilestone } = require("../src/lib/revenue-milestones.ts");

function setup(t, reduced = true) {
  class Node {
    children = []; parent = null; hidden = false; attributes = {}; className = ""; ownText = "";
    style = { setProperty() {} };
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
  const globals = { document: doc, window: { matchMedia: () => media, setTimeout(callback) { const id = ++nextTimer; timers.set(id, callback); return id; } },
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

test("burst reconciliation stays bounded and past-day captions do not claim today's revenue", t => {
  const f = setup(t, false), starts = [];
  const stage = createRevenueStage(f.doc.body, { privateNumbers: () => false, onStart: event => starts.push(event.amount) });
  stage.show(Array.from({ length: 10 }, (_, i) => revenueMilestone((i + 1) * 1000)), "USD", "em faturação nesse dia");
  assert.deepEqual(starts, [10000]);
  assert.match(f.doc.body.children[0].children[3].textContent, /nesse dia/);
  assert.doesNotMatch(f.doc.body.children[0].children[3].textContent, /hoje/);
  stage.cancel(); assert.equal(f.timers.size, 0); assert.equal(f.doc.body.children[0].hidden, true);
  stage.destroy();
});
