require("../scripts/register-ts.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createRevenueMilestoneTracker, revenueMilestone, revenueMilestoneScope, REVENUE_MILESTONE_KEY } = require("../src/lib/revenue-milestones.ts");
const scope = (day = "2026-11-28", stores = ["a", "b"], currency = "EUR", account = "owner") => revenueMilestoneScope(account, day, currency, stores);
const memory = () => { const values = new Map(); return { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) }; };

test("each thousand through ten thousand increases the celebration; then major milestones are every five thousand", () => {
  for (let n = 1000; n <= 10_000; n += 1000) {
    const milestone = revenueMilestone(n);
    assert.equal(milestone.major, true); assert.equal(milestone.energy, n / 1000);
  }
  for (const n of [11000, 12000, 13000, 14000, 16000, 21000]) assert.equal(revenueMilestone(n).major, false);
  for (const n of [15000, 20000, 25000, 100000]) assert.equal(revenueMilestone(n).major, true);
  assert.ok(revenueMilestone(20000).energy > revenueMilestone(15000).energy);
  assert.ok(revenueMilestone(15000).energy > revenueMilestone(10000).energy);
  assert.ok(revenueMilestone(1e9).energy <= 16);
});

test("initial snapshots are silent, exact crossings fire once, and refunds do not re-celebrate", () => {
  const tracker = createRevenueMilestoneTracker();
  assert.deepEqual(tracker.observe(scope(), 999.99), []);
  assert.deepEqual(tracker.observe(scope(), 1000).map(m => m.amount), [1000]);
  for (const value of [1000, 1001, 500, 999, 1000, 1999.99]) assert.deepEqual(tracker.observe(scope(), value), []);
  assert.deepEqual(tracker.observe(scope(), 3001).map(m => m.amount), [2000, 3000]);
});

test("day, store, account, currency and revenue basis changes seed their own totals", () => {
  const tracker = createRevenueMilestoneTracker();
  for (const key of [scope(), scope("2026-11-29"), scope(undefined, ["a"]), scope(undefined, undefined, "USD"), scope(undefined, undefined, undefined, "second"), revenueMilestoneScope("owner", "2026-11-28", "EUR", ["a", "b"], "personal")]) {
    assert.deepEqual(tracker.observe(key, 5001), []);
    assert.deepEqual(tracker.observe(key, 6000).map(m => m.amount), [6000]);
  }
  assert.equal(scope(undefined, ["b", "a"]), scope());
});

test("reloads, route switches and two active views share a device high-water mark", () => {
  const storage = memory(), first = createRevenueMilestoneTracker(storage), second = createRevenueMilestoneTracker(storage);
  first.observe(scope(), 900); second.observe(scope(), 900);
  assert.equal(first.observe(scope(), 1100).length, 1);
  assert.equal(second.observe(scope(), 1100).length, 0);
  const reopened = createRevenueMilestoneTracker(storage);
  assert.deepEqual(reopened.observe(scope(), 2500), []);
  assert.deepEqual(first.observe(scope(), 2500).map(m => m.amount), [2000], "a newly opened page does not consume another view's crossing");
  assert.deepEqual(reopened.observe(scope(), 3000).map(m => m.amount), [3000]);
});

test("background updates are consumed silently and missing/unverified values reseed", () => {
  const tracker = createRevenueMilestoneTracker();
  tracker.observe(scope(), 900);
  assert.deepEqual(tracker.observe(scope(), 1100, false), []);
  assert.deepEqual(tracker.observe(scope(), 1100), []);
  assert.deepEqual(tracker.observe(scope(), NaN), []);
  assert.deepEqual(tracker.observe(scope(), 3100), []);
  tracker.reset(); assert.deepEqual(tracker.observe(scope(), 4100), []);
  assert.deepEqual(tracker.observe(scope(), 5000).map(m => m.amount), [5000]);
});

test("blocked/corrupt storage is harmless; large catch-ups and stored history stay bounded", () => {
  const blocked = { getItem() { throw Error("blocked"); }, setItem() { throw Error("blocked"); } };
  const tracker = createRevenueMilestoneTracker(blocked);
  tracker.observe(scope(), 0); assert.equal(tracker.observe(scope(), 1000).length, 1);
  const huge = tracker.observe(scope(), 123456789);
  assert.equal(huge.length, 1); assert.equal(huge[0].amount, 123455000);
  const storage = memory(); storage.setItem(REVENUE_MILESTONE_KEY, "null");
  const bounded = createRevenueMilestoneTracker(storage);
  for (let i = 0; i < 200; i++) { bounded.observe(`view-${i}`, i * 1000); bounded.observe(`view-${i}`, (i + 1) * 1000); }
  assert.equal(Object.keys(JSON.parse(storage.getItem(REVENUE_MILESTONE_KEY))).length, 80);
});

test("replay can repeat milestones without consuming the live session's high-water mark", () => {
  const storage = memory(), live = createRevenueMilestoneTracker(storage);
  live.observe(scope(), 900);
  for (let i = 0; i < 2; i++) {
    const replay = createRevenueMilestoneTracker(); replay.observe(scope(), 0);
    assert.deepEqual(replay.observe(scope(), 2100).map(m => m.amount), [1000, 2000]);
  }
  assert.deepEqual(live.observe(scope(), 1100).map(m => m.amount), [1000]);
});

test("a background or newly opened view cannot consume the visible globe's next milestone", () => {
  const storage = memory(), globe = createRevenueMilestoneTracker(storage), background = createRevenueMilestoneTracker(storage);
  globe.observe(scope(), 5975); background.observe(scope(), 5975, false);
  assert.deepEqual(background.observe(scope(), 6005, false), []);
  assert.deepEqual(globe.observe(scope(), 6005).map(m => m.amount), [6000]);
  const opened = createRevenueMilestoneTracker(storage);
  assert.deepEqual(opened.observe(scope(), 7005), [], "opening on a past total is silent");
  assert.deepEqual(globe.observe(scope(), 7005).map(m => m.amount), [7000], "opening another view does not steal the crossing");
  assert.deepEqual(background.observe(scope(), 7005, false), []);
  assert.deepEqual(background.observe(scope(), 7005), [], "returning to a hidden view does not replay its old crossings");
  assert.deepEqual(globe.observe(scope(), 8005).map(m => m.amount), [8000]);
});
