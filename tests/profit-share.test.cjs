process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test.invalid';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-only';
require('../scripts/register-ts.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const { memoryDb } = require('./helpers/memory-db.cjs');
const { buildParticipationReport, getParticipationReport } = require('../src/lib/dashboard/report.ts');
const { pnlShares, readStoreParticipation, profitShareChange } = require('../src/lib/dashboard/store-participation.ts');
const { projectParticipationDays, getPnlSheetReport } = require('../src/lib/trackers/pnl-projection.ts');
const { calcPnlDay } = require('../src/lib/trackers/pnl.ts');
const { getLifetimeData } = require('../src/lib/trackers/lifetime-query.ts');

const metadata = { dashboard_participation_d: 50, dashboard_adspend_participation_d: 0,
  dashboard_expense_participation_d: 0, dashboard_positive_profit_only_d: true };
const fees = { feeFb: 0, feeGoogle: 0, txFee: 0, paymentPct: 0 };
const stores = ['d', 'm'].map(id => ({ id, user_id: 'u', shop_name: id, shop_domain: id + '.myshopify.com',
  status: 'active', reporting_base_currency: 'EUR' }));
const shares = new Map(stores.map(s => [s.id, pnlShares(metadata, s.id)]));
const day = date => ({ from: date, to: date });
const today = day('2025-12-02'), yesterday = day('2025-12-01');
const opts = { stores, rates: new Map(), percentages: new Map([['d', 50]]), expensePercentages: new Map([['d', 0]]),
  adSpendPercentages: new Map([['d', 0]]), positiveProfitStores: new Set(['d']), estimates: [],
  current: today, previous: yesterday, chart: today, includeStores: true };
function metric(store, revenue, spend, date = today.from) {
  return { id: store + date, user_id: 'u', shopify_connection_id: store, date, revenue, gross_revenue: revenue,
    refunds: 0, shipping_revenue: 0, product_cost: 0, eu_order_fees: 0, payment_fees: 0, payment_adjustment: 0,
    shipping_cost: 0, manual_adjustment: 0, ad_spend: spend, ad_spend_meta: 0, ad_spend_google: spend,
    profit: revenue - spend, orders_count: Number(revenue > 0), units_sold: 1, ad_clicks: 0 };
}
function database(rows, googleFee = 0) {
  return memoryDb({ shopify_connections: stores, settings: [{ user_id: 'u', currency: 'EUR', timezone: 'UTC' }],
    pnl_settings: [{ user_id: 'u', currency: 'EUR', agency_fee_fb: 0, agency_fee_google: googleFee,
      transaction_fee: 0, payment_fee_pct: 0 }], daily_metrics: rows });
}

test('only an explicit non-ad-paying share receives a floor after advertising', () => {
  const share = readStoreParticipation({ ...metadata, dashboard_profit_before_ads_d: true }, 'd');
  assert.equal(share.positiveOnly, true);
  assert.equal(share.profitBeforeAds, false);
  assert.equal(readStoreParticipation({ ...metadata, dashboard_adspend_participation_d: 50 }, 'd').positiveOnly, false);
  assert.equal(readStoreParticipation({ dashboard_participation_d: 50 }, 'd').positiveOnly, false);
  const rows = [metric('d', 80, 100), metric('m', 50, 20)];
  const report = buildParticipationReport({ ...opts, rows });
  assert.equal(report.comparison.current.profit, 30);
  assert.equal(report.comparison.current.adSpend, 20);
  assert.equal(report.totalCurrent.profit, 10);
  assert.equal(buildParticipationReport({ ...opts, rows, storeId: 'd' }).comparison.current.profit, -20);
  assert.equal(buildParticipationReport({ ...opts, rows: [metric('d', 110, 100)] }).comparison.current.profit, 5);
  const normal = buildParticipationReport({ ...opts, positiveProfitStores: undefined, rows,
    adSpendPercentages: new Map([['d', 50]]), expensePercentages: new Map([['d', 50]]) });
  assert.equal(normal.comparison.current.profit, 20);
  assert.equal(normal.comparison.current.adSpend, 70);
});

test('grouped Shopify sources, payment adjustments, EUR conversion and estimates are netted before the floor', () => {
  const input = [{ ...metric('d', 60, 0), product_cost: 10, payment_adjustment: -5 }, metric('old', 0, 70)];
  const report = projectParticipationDays(input, [{ storeId: 'd', date: today.from, amount: 10 }],
    new Map([['d', 2]]), new Map([['d', shares.get('d')], ['old', shares.get('d')]]), () => fees);
  assert.equal(report.days[0].participation.profit, 5);
  assert.equal(report.days[0].adspend_google, 0);
});

test('a live day is independent, whereas month, P&L, chart and lifetime settle against the opening balance', async () => {
  const rows = [metric('d', 0, 60), metric('m', 25, 5), metric('d', 100, 0, yesterday.from),
    metric('d', 0, 30, '2025-10-30')];
  const db = database(rows);
  const month = { from: yesterday.from, to: today.to };
  const live = await getParticipationReport(db, 'u', opts);
  assert.equal(live.comparison.current.profit, 20);
  assert.equal(live.comparison.previous.profit, 50);
  const period = await getParticipationReport(db, 'u', { ...opts, current: month,
    previous: day('2025-11-30'), chart: month, periodSettlement: true });
  assert.equal(period.comparison.current.profit, 25);
  assert.equal(period.overview.stores.find(s => s.storeId === 'd').current.profit, 5);
  assert.deepEqual(period.series.map(r => r.profit), [35, -10]);
  const sheet = await getPnlSheetReport(db, 'u', month, 'EUR', stores, shares, Array(12).fill(fees));
  assert.deepEqual(sheet.days.map(r => r.participation.profit), [35, -10]);
  const lifetime = await getLifetimeData(db, 'u', metadata);
  assert.equal(lifetime.personalProfit, 25);
  assert.deepEqual(db.writes, []);
});

test('a loss can only undo an existing entitlement, and a single-day month still includes that adjustment', async () => {
  assert.equal(profitShareChange(10, -100, .5), -5);
  assert.equal(profitShareChange(-90, 40, .5), 0);
  const db = database([metric('d', 10, 0, '2025-11-30'), metric('d', 0, 100, yesterday.from)]);
  const result = await getParticipationReport(db, 'u', { ...opts, current: yesterday, previous: day('2025-11-30'),
    chart: yesterday, periodSettlement: true });
  assert.equal(result.comparison.current.profit, -5);
  assert.equal((await getLifetimeData(db, 'u', metadata)).personalProfit, 0);
});

test('editing this month’s agency rate handles crossing zero without repricing previous months', () => {
  const rows = [metric('d', 100, 100, '2025-11-30'), metric('d', 105, 100, yesterday.from), metric('d', 12, 0)];
  const report = projectParticipationDays(rows, [], opts.rates, shares, () => fees);
  const recalc = row => calcPnlDay({ participation: row.participation, grossRevenue: row.gross_revenue,
    orders: row.orders, refunds: 0, cogs: 0, adspendFb: 0, adspendGoogle: 0, paymentFees: 0 },
    { ...fees, feeGoogle: .1 }).profit;
  assert.deepEqual(report.days.slice(1).map(recalc), [0, 3.5]);
});

test('ordinary shared months use P&L fees, keep losses and count account adjustments once', async () => {
  const db = database([{ ...metric('d', 90, 100), manual_adjustment: 2 }], .1);
  const regular = { dashboard_participation_d: 50 };
  const period = { from: yesterday.from, to: today.to };
  const result = await getParticipationReport(db, 'u', { ...opts, current: period, periodSettlement: true,
    positiveProfitStores: new Set(), expensePercentages: new Map(), adSpendPercentages: new Map() });
  const report = await getPnlSheetReport(db, 'u', period, 'EUR', stores,
    new Map([['d', pnlShares(regular, 'd')]]), Array(12).fill({ ...fees, feeGoogle: .1 }));
  assert.equal(result.comparison.current.profit, -8);
  assert.equal(report.days[0].participation.profit, -8);
  assert.equal((await getLifetimeData(db, 'u', regular)).personalProfit, -8);
});
