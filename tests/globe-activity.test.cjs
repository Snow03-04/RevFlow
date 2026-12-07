require("../scripts/register-ts.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { activeGlobeStores } = require("../src/lib/live/globe-activity.ts");
const now = Date.parse("2026-12-07T12:00:00Z");
const snapshot = (id, carts, checkouts, purchases, activity = "active") => ({ id, domain: `${id}.myshopify.com`, activity,
  reading: { status: "ok", carts, checkouts, purchases, readAt: new Date(now).toISOString() } });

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
