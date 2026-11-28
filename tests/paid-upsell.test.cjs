require("../scripts/register-ts.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createPaidUpsellTracker, hasPaidUpsell } = require("../src/lib/live/paid-upsell.ts");
const order = (changes = {}) => ({ id: "store:1", store: "store", cur: "RON", total: 200, amount: 40,
  paid: true, units: 2, more: 1, revision: 1000, ...changes });

test("the paid badge survives redraws and appears only when replay reaches the payment", () => {
  const paid = order({ upsells: [["payment-1", 2000]] });
  assert.equal(hasPaidUpsell(paid, []), true);
  assert.equal(hasPaidUpsell(paid, [], 1999), false);
  assert.equal(hasPaidUpsell(paid, [], 2000), true);
  const history = new Map([["payment-1", { id: "payment-1", ts: 2000, order: paid }]]);
  assert.equal(hasPaidUpsell(order(), history.values()), true, "the day snapshot can carry history separately");
  assert.equal(hasPaidUpsell(order(), history.values(), 1999), false);
  assert.equal(hasPaidUpsell(order({ id: "another-order" }), history.values()), false);
  assert.equal(hasPaidUpsell({ ...paid, test: true }, history.values()), false);
});

test("a paid addition celebrates once, even when both paid and updated deliveries arrive", () => {
  const tracker = createPaidUpsellTracker();
  assert.equal(tracker.observe(order()).upsell, false);
  const paid = order({ total: 300, amount: 60, units: 3, more: 2, revision: 2000 });
  assert.equal(tracker.observe(paid).upsell, true);
  assert.equal(tracker.observe(paid).upsell, false);
  assert.equal(tracker.observe({ ...paid, revision: 3000 }).upsell, false);
  assert.deepEqual(tracker.observe(order()), { accepted: false, upsell: false });
  assert.equal(tracker.observe({ ...paid, total: 400, units: 4, revision: 4000 }).upsell, true);
});

test("an unpaid addition waits for payment, including an increase in the same product's quantity", () => {
  const tracker = createPaidUpsellTracker(); tracker.observe(order(), false);
  const extra = order({ total: 250, units: 3, paid: false, revision: 2000 });
  assert.equal(tracker.observe(extra).upsell, false);
  assert.equal(tracker.observe({ ...extra, paid: true, revision: 3000 }).upsell, true);
});

test("FX, shipping/price changes, initial payment, free items and test orders are not upsells", () => {
  for (const next of [order({ amount: 55 }), order({ total: 250 }), order({ units: 3 }),
    order({ total: 250, units: 3, test: true }), order({ cur: "EUR", total: 250, units: 3 })]) {
    const tracker = createPaidUpsellTracker(); tracker.observe(order(), false);
    assert.equal(tracker.observe(next).upsell, false, JSON.stringify(next));
  }
  const tracker = createPaidUpsellTracker(); tracker.observe(order({ paid: false }), false);
  assert.equal(tracker.observe(order({ total: 250, units: 3 })).upsell, false);
});

test("snapshots and replay consume changes silently; legacy rows can compare added lines", () => {
  const tracker = createPaidUpsellTracker(); tracker.observe(order({ units: undefined }), false);
  const paid = order({ total: 250, units: 3, more: 2, revision: 2000 });
  assert.equal(tracker.observe(paid).upsell, true);
  const later = { ...paid, total: 300, units: 4, revision: 3000 };
  assert.equal(tracker.observe(later, false).upsell, false);
  assert.equal(tracker.observe(later).upsell, false);
  tracker.delete(later.id);
  assert.equal(tracker.observe(later).upsell, false);
});
