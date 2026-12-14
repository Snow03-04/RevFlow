process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-only";
require("../scripts/register-ts.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const { memoryDb } = require("./helpers/memory-db.cjs");
const { participationKey, expenseParticipationKey, adSpendParticipationKey, participationSchema, readParticipation, readParticipationOverride } = require("../src/lib/dashboard/store-participation.ts");
const { buildParticipationReport, getParticipationReport } = require("../src/lib/dashboard/report.ts");
const { getRangeComparison, getDailySeries } = require("../src/lib/queries.ts");
const { lastNDays } = require("../src/lib/date.ts");
const a = "00000000-0000-4000-8000-000000000001", b = "00000000-0000-4000-8000-000000000002";
const current = { from: "2026-10-01", to: "2026-10-01" }, previous = { from: "2026-09-30", to: "2026-09-30" };
function row(id, factor = 1, extra = {}) {
  return { user_id: "u", shopify_connection_id: id, date: current.from,
    revenue: 1000 * factor, gross_revenue: 1100 * factor, refunds: 100 * factor,
    ad_spend: 200 * factor, ad_spend_meta: 120 * factor, ad_spend_google: 80 * factor,
    product_cost: 300 * factor, shipping_cost: 20 * factor, payment_fees: 30 * factor,
    payment_adjustment: -10 * factor, manual_adjustment: 0, profit: 440 * factor,
    orders_count: 10, units_sold: 15, ad_clicks: 100, roas: 5, ...extra };
}
function report(extra = {}) {
  return buildParticipationReport({ rows: [row(a), row(b, 354)], estimates: [], rates: new Map([[a, 1], [b, 1 / 354]]),
    percentages: new Map([[a, 50], [b, 25]]), current, previous, chart: { from: previous.from, to: "2026-10-02" }, ...extra });
}

test("profit before ads is opt-in per store, after FX and other costs, including estimates and history", () => {
  const { buildStoreOverview } = require("../src/lib/dashboard/report.ts");
  const opts = { rows: [row(a, 1, { profit: 141.21 }), row(b, 1, { profit: -8367, ad_spend: 14685 }),
      row(b, 1, { date: previous.from, profit: -2000, ad_spend: 5000, manual_adjustment: 500 })],
    rates: new Map([[b, .01]]), percentages: new Map([[b, 50]]), adSpendPercentages: new Map([[b, 0]]),
    profitBeforeAdsStores: new Set([b]), current, previous, chart: { from: previous.from, to: current.to },
    estimates: [{ storeId: b, date: previous.from, amount: 25 }] };
  const result = report(opts);
  assert.equal(result.comparison.current.profit, 172.8);
  assert.equal(result.totalCurrent.profit, 57.54);
  assert.equal(result.comparison.previous.profit, 17.5);
  assert.deepEqual(result.series.map(p => p.profit), [17.5, 172.8]);
  assert.equal(report({ ...opts, storeId: b }).comparison.current.profit, -83.67);
  assert.equal(report({ ...opts, storeId: b }).comparison.previous.profit, -45);
  assert.equal(report({ ...opts, profitBeforeAdsStores: undefined }).comparison.previous.profit, -20);
  const cards = buildStoreOverview({ ...opts, stores: [{id:a}, {id:b}] });
  assert.equal(cards.stores.find(s => s.storeId === b).current.profit, 31.59);
  assert.equal(cards.stores.find(s => s.storeId === a).current.profit, 141.21);
});

test("P&L and collections keep fees and exclude only opted-in media spend", () => {
  const { profitBeforeAdsKey, sheetShares } = require("../src/lib/dashboard/store-participation.ts");
  const { projectParticipationDays } = require("../src/lib/trackers/pnl-projection.ts");
  const { summariseGeneralSheet } = require("../src/lib/trackers/general-sheet.ts");
  const data = { [profitBeforeAdsKey(b)]: true, [participationKey(b)]: 50, [adSpendParticipationKey(b)]: 0 };
  const share = sheetShares(data, b);
  assert.equal(share.profitBeforeAds, true);
  assert.ok(!sheetShares(data, a).profitBeforeAds);
  assert.ok(!sheetShares(data, b, b).profitBeforeAds);
  assert.ok(!sheetShares({ ...data, [adSpendParticipationKey(b)]: 25 }, b).profitBeforeAds);
  const fees = { feeGoogle: .1, feeFb: 0, paymentPct: 0, txFee: 0 };
  const m = row(b, 1, { shipping_revenue: 0 });
  const projection = projectParticipationDays([m], [{storeId:b, date:current.from, amount:20}], new Map(),
    new Map([[b,share]]), Array(12).fill(fees));
  assert.equal(projection.days[0].participation.profit, (1000-300-30-10-10)/2);
  const day = { date: current.from, orders:1, units:1, grossRevenue:1100, refunds:100, cogs:300,
    paymentAdjustment:-10, feeOrders:1, googleSpend:100, metaSpend:120 };
  assert.equal(summariseGeneralSheet([day],true,()=>fees,share).profit,340);
});

test("different store shares weight every cost after FX, while revenue, counts and performance stay at full scale", () => {
  const r = report(), totals = r.comparison.current;
  assert.equal(totals.revenue, 2000);
  assert.equal(totals.profit, 330);
  assert.equal(totals.adSpend, 150);
  assert.equal(totals.adSpendMeta, 90);
  assert.equal(totals.adSpendGoogle, 60);
  assert.equal(totals.productCost, 225);
  assert.equal(totals.shippingCost, 15);
  assert.equal(totals.paymentFees, 22.5);
  assert.equal(totals.paymentAdjustment, -7.5);
  assert.equal(totals.ordersCount, 20);
  assert.equal(totals.unitsSold, 30);
  assert.equal(totals.roas, 5);
  assert.equal(totals.profitMargin, 0.44);
  assert.equal(totals.aov, 100);
  assert.equal(totals.conversionRate, 0.1);
  assert.equal(r.series[1].profit, totals.profit);
  assert.equal(r.series[1].adSpend, totals.adSpend);
  assert.equal(r.series[2].profit, 0);
});

test("confirmed and estimated Google costs are scaled once, without inflating ROAS or changing individual stores", () => {
  const estimates = [{ storeId: a, date: current.from, amount: 80 }, { storeId: b, date: current.from, amount: 120 }];
  const r = report({ estimates });
  assert.equal(r.googleEstimatedAmount, 70);
  assert.equal(r.comparison.current.adSpendGoogle, 130);
  assert.equal(r.comparison.current.adSpend, 220);
  assert.equal(r.comparison.current.profit, 260);
  assert.equal(r.comparison.current.roas, 2000 / 600);
  assert.equal(r.series[1].roas, 2000 / 600);
  assert.equal(r.series[1].profit, 260);
  for (const id of [a, b]) {
    const selected = report({ estimates, storeId: id }).comparison.current;
    assert.equal(selected.revenue, 1000);
    assert.equal(selected.profit, id === a ? 360 : 320);
    assert.equal(selected.adSpend, id === a ? 280 : 320);
    assert.equal(selected.ordersCount, 10);
  }
});

test("zero, decimal and 100% participation preserve losses and account-level manual adjustments", () => {
  assert.equal(report({ percentages: new Map([[a, 0], [b, 0]]) }).comparison.current.profit, 0);
  assert.equal(report({ percentages: new Map() }).comparison.current.profit, 880);
  assert.equal(report({ rows: [row(a, 1, { profit: -100 })], percentages: new Map([[a, 33.33]]) }).comparison.current.profit, -33.33);
  const entries = [row(a, 1, { profit: 540, manual_adjustment: 100 })];
  const before = structuredClone(entries);
  assert.equal(report({ rows: entries }).comparison.current.profit, 320);
  assert.equal(report({ rows: entries, percentages: new Map([[a, 0]]) }).comparison.current.profit, 100);
  assert.deepEqual(entries, before);
});

test("personal revenue and ratios follow ownership across stores, days and currencies, with real order counts", () => {
  const rows = [row(a), row(b, 354), row(b, 177, { date: previous.from })];
  const r = report({ personalRevenue: true, rows, percentages: new Map([[a, 100], [b, 50]]),
    expensePercentages: new Map([[b, 25]]), adSpendPercentages: new Map([[b, 0]]),
    estimates: [{ storeId: b, date: current.from, amount: 40 }] });
  const { current: c, previous: p } = r.comparison;
  assert.deepEqual([c.revenue, c.grossRevenue, c.refunds, c.profit, c.adSpend], [1500, 1650, 150, 640, 200]);
  assert.deepEqual([c.profitMargin, c.roas, c.mer, c.aov, c.ordersCount, c.unitsSold], [0.4267, 7.5, 7.5, 100, 20, 30]);
  assert.deepEqual([p.revenue, p.profit, p.roas], [250, 110, 0]);
  assert.deepEqual([r.series[1].revenue, r.series[1].profit, r.series[1].roas], [1500, 640, 7.5]);
  assert.equal(r.totalCurrent.revenue, 2000);
  const none = report({ personalRevenue: true, percentages: new Map([[a, 0], [b, 0]]) }).comparison.current;
  assert.deepEqual([none.revenue, none.profitMargin, none.ordersCount], [0, 0, 20]);
  const detail = report({ personalRevenue: true, storeId: b });
  assert.deepEqual(detail.comparison.current, detail.totalCurrent);
});

test("previous periods use the same shares and round only after summing across days", () => {
  const rows = [row(a, 1, { date: previous.from, profit: 300 }), ...Array.from({ length: 3 }, () => row(a, 1, { profit: 0.01 }))];
  const r = report({ rows });
  assert.equal(r.comparison.previous.profit, 150);
  assert.equal(r.comparison.current.profit, 0.02);
});

test("the reader isolates users and the default 100% matches existing dashboard totals and series", async () => {
  const range = lastNDays(3, "UTC");
  const db = memoryDb({ daily_metrics: [row(a, 1, { date: range.to }), row(b, 354, { date: range.to }), row(a, 999, { date: range.to, user_id: "other" })] });
  const rates = new Map([[a, 1], [b, 1 / 354]]);
  const r = await getParticipationReport(db, "u", { stores: [], rates, percentages: new Map(), current: range, previous, chart: range });
  const expected = await getRangeComparison(db, "u", range, previous, rates);
  assert.deepEqual(r.comparison, expected);
  assert.deepEqual(r.series, await getDailySeries(db, "u", 3, "UTC", rates));
  assert.deepEqual(db.writes, []);
});

test("invalid preferences fall back to 100%; missing values do not turn into zero", () => {
  for (const value of [null, undefined, "50", NaN, Infinity, -1, 101, 1.234]) {
    assert.equal(participationSchema.safeParse(value).success, false);
    assert.equal(readParticipation({ [participationKey(a)]: value }, a), 100);
  }
  for (const value of [0, 0.01, 33.33, 50, 100]) assert.equal(readParticipation({ [participationKey(a)]: value }, a), value);
});

let currentDb;
const invalidated = [];
const load = Module._load;
Module._load = function (request, ...args) {
  if (request === "@/lib/supabase/server") return { createClient: async () => currentDb };
  if (request === "next/cache") return { revalidatePath: (path) => invalidated.push(path) };
  return load.call(this, request, ...args);
};
const { saveStoreParticipation, savePersonalRevenue } = require("../src/lib/dashboard/participation-actions.ts");
Module._load = load;
function setup({ user = { id: "u" }, saveError = null } = {}) {
  const writes = [];
  currentDb = memoryDb({ shopify_connections: [{ id: a, user_id: "u" }, { id: b, user_id: "other" }] });
  currentDb.auth = { getUser: async () => ({ data: { user } }), updateUser: async (payload) => { writes.push(payload); return { error: saveError }; } };
  invalidated.length = 0;
  return writes;
}
test("saving merges only the selected owned store preference and refreshes the dashboard", async () => {
  const writes = setup();
  assert.equal((await saveStoreParticipation(a, 33.33)).ok, true);
  assert.deepEqual(writes, [{ data: { [participationKey(a)]: 33.33 } }]);
  assert.deepEqual(invalidated, ["/dashboard", "/pnl", "/finance/general"]);
  assert.deepEqual(currentDb.writes, []);
});
test("the personal revenue setting is opt-in and changes only that preference for the signed-in account", async () => {
  const { personalRevenueKey, usesPersonalRevenue } = require("../src/lib/dashboard/store-participation.ts");
  const writes = setup();
  assert.equal(usesPersonalRevenue({}), false);
  assert.equal((await savePersonalRevenue("true")).ok, false);
  assert.equal((await savePersonalRevenue(true)).ok, true);
  assert.equal((await savePersonalRevenue(false)).ok, true);
  assert.deepEqual(writes, [{ data: { [personalRevenueKey]: true } }, { data: { [personalRevenueKey]: false } }]);
  assert.equal(usesPersonalRevenue(writes[0].data), true);
  assert.equal(usesPersonalRevenue(writes[1].data), false);
});
test("expired sessions, foreign stores and malformed percentages never write preferences", async () => {
  for (const [user, id, value] of [[null, a, 50], [{ id: "u" }, b, 50], [{ id: "u" }, "bad-id", 50], ...[null, "", -1, 101, NaN, Infinity, 0.001].map(v => [{ id: "u" }, a, v])]) {
    const writes = setup({ user });
    assert.equal((await saveStoreParticipation(id, value)).ok, false);
    assert.deepEqual(writes, []);
    assert.deepEqual(invalidated, []);
  }
});
test("a failed save does not claim success or expose backend errors", async () => {
  setup({ saveError: { message: "private backend error" } });
  const result = await saveStoreParticipation(a, 0);
  assert.equal(result.ok, false);
  assert.doesNotMatch(result.error, /private backend/);
  assert.deepEqual(invalidated, []);
});

test("profit, operating expenses and investor-funded advertising can be saved independently and restored", async () => {
  const writes = setup();
  assert.equal((await saveStoreParticipation(a, 50, 25, 0)).ok, true);
  const data = writes[0].data;
  assert.equal(readParticipation(data, a), 50);
  assert.equal(readParticipationOverride(data, expenseParticipationKey(a)), 25);
  assert.equal(readParticipationOverride(data, adSpendParticipationKey(a)), 0);
  for (const args of [[a, 50, -1, 0], [a, 50, 25, 120], [b, 50, 25, 0]]) {
    assert.equal((await saveStoreParticipation(...args)).ok, false);
  }
  assert.equal(writes.length, 1);
  assert.equal((await saveStoreParticipation(a, 50, null, null)).ok, true);
  const reset = { ...data, ...writes[1].data };
  assert.equal(readParticipationOverride(reset, expenseParticipationKey(a)), null);
  assert.equal(readParticipationOverride(reset, adSpendParticipationKey(a)), null);
});

test("an investor can pay all advertising while profit is shared after billed and estimated Google costs", () => {
  const options = { rows: [row(b, 354, { manual_adjustment: 5 * 354, profit: 445 * 354, eu_order_fees: 20 * 354 })],
    estimates: [{ storeId: b, date: current.from, amount: 40 }],
    percentages: new Map([[b, 50]]), expensePercentages: new Map([[b, 25]]), adSpendPercentages: new Map([[b, 0]]) };
  const result = report(options);
  const value = result.comparison.current;
  // Store net profit: 440 - 40. The separate personal adjustment is kept in full.
  assert.equal(value.profit, 205);
  assert.equal(value.adSpend, 0);
  assert.equal(value.adSpendMeta, 0);
  assert.equal(value.adSpendGoogle, 0);
  assert.equal(result.googleEstimatedAmount, 0);
  assert.equal(value.productCost, 70);
  assert.equal(value.euOrderFees, 5);
  assert.equal(value.paymentFees, 7.5);
  assert.equal(value.shippingCost, 5);
  assert.equal(value.roas, 1000 / 240);
  assert.deepEqual([result.series[1].profit, result.series[1].adSpend], [205, 0]);
  assert.deepEqual(report({ ...options, storeId: b }).comparison.current, result.totalCurrent);
  const inheritedAds = report({ ...options, adSpendPercentages: undefined }).comparison.current;
  assert.deepEqual([inheritedAds.adSpend, inheritedAds.profit], [60, 205]);
  const noExpenses = report({ ...options, adSpendPercentages: undefined, expensePercentages: new Map([[b, 0]]) }).comparison.current;
  assert.deepEqual([noExpenses.profit, noExpenses.productCost, noExpenses.adSpend], [205, 0, 0]);
});
