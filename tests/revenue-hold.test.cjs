require("../scripts/register-ts.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createPresentationHold } = require("../src/lib/live/presentation-hold.ts");
const { liveSalesTotals, REPORT_LAG_MS } = require("../src/lib/live/sales.ts");
const { revenueMilestone, prevailingMilestones, nextRevenueScene, createRevenueMilestoneTracker } = require("../src/lib/revenue-milestones.ts");
const { revenueCelebrationScore, revenueCelebrationDuration, revenueCelebrationTrack, revenueIntroPlayed } = require("../src/components/celebrations/revenue-audio.ts");

const picture = (rev) => ({ rev, byStore: { a: { rev, n: 1 } }, roas: 3, aov: 50 });

test("the sale that crosses 5 000 is counted at once and only the figure on screen waits for the sequence", () => {
  const hold = createPresentationHold(), tracker = createRevenueMilestoneTracker();
  tracker.observe("day", 4975);
  // 4 975 on screen, a 30 € order arrives: the real total is 5 005 and 5 000 is crossed
  const moments = tracker.observe("day", 5005);
  assert.deepEqual(moments.map(m => [m.amount, m.scene]), [[5000, "boat"]]);
  hold.begin(picture(4975), 60_000);
  assert.equal(hold.shown({ ...picture(5005), n: 58 }).rev, 4975);
  assert.equal(hold.shown({ ...picture(5005), n: 58 }).n, 58, "counts and the list stay live");
  // two more sales and an upsell during the sequence: stored, counted, still not drawn
  assert.equal(hold.shown(picture(5144.9)).rev, 4975);
  assert.equal(hold.release(), true);
  assert.equal(hold.shown(picture(5144.9)).rev, 5144.9, "back on the normal view the figure is the real total");
  assert.equal(hold.release(), false);
});

test("a hold can never keep the counters stuck: it lets go by itself", () => {
  let now = 1000;
  const hold = createPresentationHold(() => now);
  hold.begin(picture(9975), 5000);
  now += 4999; assert.equal(hold.active, true);
  now += 2; assert.equal(hold.active, false);
  assert.equal(hold.shown(picture(10005)).rev, 10005);
});

test("a second hold cannot replace the picture of the first", () => {
  const hold = createPresentationHold();
  hold.begin(picture(4975), 60_000); hold.begin(picture(5005), 60_000);
  assert.equal(hold.shown(picture(6000)).rev, 4975);
});

test("sales Shopify's report has not counted yet are added on top, and never twice", () => {
  const at = 1_000_000, sales = { day: "d", at, currency: "EUR", timeZone: "UTC", unavailable: [], daily: { d: { a: { amount: 4975, n: 2 } } } };
  const orders = [[at - 3_600_000, 2000], [at - 1_800_000, 2975]];
  // the report covers both orders: nothing provisional
  assert.equal(liveSalesTotals({ a: { rev: 4975, n: 2 } }, sales, "d", ["a"], { a: orders }).revenue, 4975);
  // a third order lands: the figure moves now, not at the next report
  const landed = { a: [...orders, [at + 20_000, 30]] };
  const live = liveSalesTotals({ a: { rev: 5005, n: 3 } }, sales, "d", ["a"], landed);
  assert.equal(live.revenue, 5005); assert.equal(live.orders, 3);
  // the next report includes it: the same order is not added again
  const caught = { ...sales, at: at + 60_000, daily: { d: { a: { amount: 5005, n: 3 } } } };
  assert.equal(liveSalesTotals({ a: { rev: 5005, n: 3 } }, caught, "d", ["a"], landed).revenue, 5005);
  // an old order the report does not count is a real difference, not a late sale
  const old = { a: [...orders, [at - REPORT_LAG_MS - 1, 80]] };
  assert.equal(liveSalesTotals({ a: { rev: 5055, n: 3 } }, sales, "d", ["a"], old).revenue, 4975);
  // a store whose report is unavailable keeps its own orders
  assert.equal(liveSalesTotals({ b: { rev: 120, n: 2 } }, sales, "d", ["a", "b"], {}).revenue, 4975 + 120);
  // replay and unverified views use the orders alone
  assert.equal(liveSalesTotals({ a: { rev: 5005, n: 3 } }, null, "d", ["a"], landed).revenue, 5005);
});

test("5 000, 10 000 and 20 000 are cinematic and prevail over the regular celebrations around them", () => {
  assert.equal(revenueMilestone(5000).scene, "boat"); assert.equal(revenueMilestone(10000).scene, "city"); assert.equal(revenueMilestone(20000).scene, "forest");
  for (const amount of [1000, 4000, 6000, 9000, 11000, 15000, 25000, 30000]) assert.equal(revenueMilestone(amount).scene, undefined);
  const crossed = [4000, 5000, 6000].map(revenueMilestone);
  assert.deepEqual(prevailingMilestones(crossed).map(m => m.amount), [5000]);
  assert.deepEqual(prevailingMilestones([6000, 7000].map(revenueMilestone)).map(m => m.amount), [6000, 7000]);
  assert.equal(nextRevenueScene(4975), 5000); assert.equal(nextRevenueScene(5005), 10000); assert.equal(nextRevenueScene(12000), 20000); assert.equal(nextRevenueScene(20005), null);
});

test("opening the page on a high total celebrates nothing, and a replay never touches the live markers", () => {
  const stored = new Map(), storage = { getItem: key => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value) };
  const live = createRevenueMilestoneTracker(storage);
  assert.deepEqual(live.observe("day", 12_340), [], "seeded on entry");
  const saved = stored.get("revflow.revenue-milestones.v1");
  const replay = createRevenueMilestoneTracker();           // no storage: its marks die with it
  replay.observe("day", 0);
  assert.deepEqual(replay.observe("day", 5010).map(m => m.amount), [1000, 2000, 3000, 4000, 5000]);
  assert.equal(stored.get("revflow.revenue-milestones.v1"), saved);
  assert.deepEqual(live.observe("day", 12_900), []);
  assert.deepEqual(live.observe("day", 13_020).map(m => m.amount), [13000]);
});

test("each cinematic amount appears on its bar of the music", () => {
  // 5 000: eight seconds of lead-in, then BRRR starts on the reveal itself
  const five = revenueCelebrationScore(revenueMilestone(5000));
  assert.deepEqual({ ...five, intro: undefined }, { ...revenueCelebrationTrack(revenueMilestone(5000)), lead: 8, reveal: 8, intro: undefined });
  // …and those eight seconds are not silent: the end of the same clip, slowed and muffled, comes up to speed and is cut a breath before the bar
  assert.ok(five.intro, "the 5 000 has a way into its clip");
  assert.equal(five.intro.level[0][1], 0); assert.equal(five.intro.level.at(-1)[1], 0); assert.ok(five.intro.level.at(-1)[0] < five.lead);
  assert.ok(five.intro.from + revenueIntroPlayed(five.intro, five.lead) <= five.seconds, "it never runs past the end of the clip");
  assert.ok(Math.abs(revenueIntroPlayed(five.intro, 4.6) - 4.6 * 0.87) < 1e-9); assert.ok(Math.abs(revenueIntroPlayed(five.intro, 8) - (4.6 * 0.87 + 3.4)) < 1e-9);
  assert.equal(revenueCelebrationScore(revenueMilestone(5000), false).intro, undefined);
  assert.equal(revenueCelebrationDuration(revenueMilestone(5000), false, true), 21_000);
  // 10 000: Happy Nation 00:57–01:30, the amount at 01:17 = 20 s into the clip
  const ten = revenueCelebrationScore(revenueMilestone(10000));
  assert.equal(ten.lead, 0); assert.equal(ten.reveal, 20); assert.equal(ten.seconds, 33);
  assert.equal(revenueCelebrationDuration(revenueMilestone(10000), false, true), 33_000);
  // 20 000: Burn This Shit Down 00:04–01:10, the amount at 00:58 = 54 s into the clip; the 5 s of fire are inside it
  const twenty = revenueCelebrationScore(revenueMilestone(20000));
  assert.equal(twenty.lead, 0); assert.equal(twenty.reveal, 54); assert.equal(twenty.seconds, 66);
  assert.equal(revenueCelebrationDuration(revenueMilestone(20000), false, true), 66_000);
  // without the sequence (reduced motion, no WebGL) the amount simply opens its clip
  assert.deepEqual([revenueCelebrationScore(revenueMilestone(5000), false).lead, revenueCelebrationScore(revenueMilestone(5000), false).reveal], [0, 0]);
  // the regular milestones keep the clips chosen for them, each with its own length
  assert.deepEqual([1000, 2000, 3000, 4000, 6000, 7000, 8000, 9000].map(a => revenueCelebrationTrack(revenueMilestone(a)).seconds), [12, 14, 10, 20, 12, 15, 14.42, 13]);
});
