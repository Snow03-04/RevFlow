require("../scripts/register-ts.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { summarizeGlobeActivity, activeGlobeStores } = require("../src/lib/live/globe-activity.ts");
const now = Date.parse("2026-12-07T12:00:00Z");
const snapshot = (id, carts, checkouts, purchases, activity = "active") => ({ id, domain: `${id}.myshopify.com`, activity,
  reading: { status: "ok", carts, checkouts, purchases, readAt: new Date(now).toISOString() } });

test("general activity counts physical sources once, including inactive stores with current traffic", () => {
  const a = snapshot("old", 2, 1, 0), b = snapshot("new", 3, 2, 1), c = snapshot("other", 1, 0, 0, "inactive");
  const total = summarizeGlobeActivity([a, b, c, { ...a, id: "duplicate" }], now);
  assert.deepEqual(total, { carts: 6, checkouts: 3, purchases: 1, partial: false, readAt: now });
});

test("unavailable, orders-only and stale snapshots do not masquerade as confirmed zero sessions", () => {
  const onlyOrders = { id: "b", reading: { status: "orders", purchases: 2, readAt: new Date(now).toISOString() } };
  const stale = snapshot("c", 99, 99, 99); stale.reading.readAt = new Date(now - 91_000).toISOString();
  const total = summarizeGlobeActivity([snapshot("a", 3, 1, 1), onlyOrders, stale, { id: "d", reading: { status: "denied" } }], now);
  assert.deepEqual(total, { carts: 3, checkouts: 1, purchases: 3, partial: true, readAt: now });
  assert.deepEqual(summarizeGlobeActivity([onlyOrders], now), { carts: null, checkouts: null, purchases: 2, partial: true, readAt: now });
  assert.equal(summarizeGlobeActivity(null, now).purchases, null);
  assert.equal(summarizeGlobeActivity([], now).purchases, 0);
});

test("active navigation groups Shopify sources and promotes incoming real sales without removing full-store data", () => {
  const stores = ["brand", "quiet", "new"].map(key => ({ key }));
  const activity = [snapshot("old", 0, 0, 0, "inactive"), snapshot("replacement", 0, 0, 0), snapshot("quiet", 0, 0, 0, "inactive")];
  const orders = [{ id: "new:1", store: "new", ts: now }, { id: "test:1", store: "quiet", ts: now }];
  assert.deepEqual(activeGlobeStores(stores, activity, { old: "brand", replacement: "brand" }, orders, now).map(s => s.key), ["brand", "new"]);
  assert.equal(stores.length, 3);
  assert.equal(activity.length, 3);
});

test("replay navigation reflects that day's sales instead of today's active brands", () => {
  const stores = [{ key: "old" }, { key: "new" }];
  const orders = [{ id: "old:1", store: "old", ts: now - 10 * 86_400_000 }];
  assert.deepEqual(activeGlobeStores(stores, [snapshot("new", 1, 1, 1)], {}, orders, now, true), [{ key: "old" }]);
  assert.deepEqual(activeGlobeStores(stores, [], {}, orders, now), []);
});

const fs = require("node:fs"), Module = require("node:module"), ts = require("typescript"), path = require("node:path");
const filename = path.resolve(__dirname, "../src/components/live/globe/engine/activity.js");
const compiled = new Module(filename, module); compiled.filename = filename; compiled.paths = module.paths;
compiled._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, filename);
test("privacy and replay erase values and numeric tooltip; failed reads are visibly qualified", () => {
  const nodes = new Map();
  const root = { querySelector(key) { if (!nodes.has(key)) nodes.set(key, { textContent: "", classList: { toggle() {} } }); return nodes.get(key); } };
  const paint = options => compiled.exports.paintGlobeActivity(root, { stores: [snapshot("a", 8, 3, 1)], now, ...options });
  paint({}); assert.equal(root.querySelector("#live-carts").textContent, "8");
  paint({ privateNumbers: true }); assert.equal(root.querySelector("#live-activity").hidden, true);
  assert.equal(root.querySelector("#live-carts").textContent, ""); assert.equal(root.querySelector("#live-activity").title, "");
  paint({ replaying: true }); assert.equal(root.querySelector("#live-purchases").textContent, "");
  paint({ failed: true }); assert.equal(root.querySelector("#live-activity-status").textContent, "última leitura");
});
