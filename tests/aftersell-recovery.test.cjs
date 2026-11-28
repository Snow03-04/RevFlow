require('../scripts/register-ts.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { paidAfterSellEvents, mergePaidAfterSells, needsAfterSellRecovery } = require('../src/lib/shopify/upsell-evidence.ts');
const { hasPaidUpsell } = require('../src/lib/live/paid-upsell.ts');
const money = amount => ({ shopMoney: { amount: String(amount), currencyCode: 'RON' } });
const at = '2026-11-28T19:45:20Z';
const charge = { id: 'gid://shopify/OrderTransaction/2', kind: 'SALE', status: 'SUCCESS', test: false,
  processedAt: at, amountSet: money(239.25) };
const edit = { __typename: 'OrderEditAgreement', happenedAt: '2026-11-28T19:45:18Z', app: { title: 'Aftersell' },
  sales: { nodes: [{ __typename: 'ProductSale', actionType: 'ORDER', quantity: 1, totalAmount: money(239.25) }], pageInfo: { hasNextPage: false } } };
const fixture = () => ({ id: 'gid://shopify/Order/1325', test: false, cancelledAt: null,
  transactions: [{ ...charge, id: 'gid://shopify/OrderTransaction/1', processedAt: '2026-11-28T19:44:00Z', amountSet: money(834.30) }, charge],
  agreements: { edges: [{ cursor: 'edit-1', node: structuredClone(edit) }], pageInfo: { hasNextPage: false } } });

test('historical paid app edit restores the actual transaction time and badge after (not before) payment', () => {
  const events = paidAfterSellEvents(fixture());
  assert.deepEqual(events, [['2', Date.parse(at)]]);
  const order = { id: 'store:1325', upsells: events };
  assert.equal(hasPaidUpsell(order, [], Date.parse(at) - 1), false);
  assert.equal(hasPaidUpsell(order, [], Date.parse(at)), true);
  assert.equal(hasPaidUpsell(order, []), true);
  const history = mergePaidAfterSells({ paid: { total: 1073.55, at: Date.parse(at), cur: 'RON', lines: 5 }, events }, events);
  assert.equal(history.events.length, 1);
  assert.equal(history.paid.total, 1073.55);
  assert.equal(history.last, '2026-11-28T19:45:20.000Z');
});

test('tag, manual edit, shipping, free gift, refund, failed or authorized payment do not create an AfterSell', () => {
  for (const change of [
    o => o.agreements.edges = [],
    o => o.agreements.edges[0].node.app.title = 'Shopify Admin',
    o => o.agreements.edges[0].node.sales.nodes[0].__typename = 'ShippingLineSale',
    o => o.agreements.edges[0].node.sales.nodes[0].totalAmount = money(0),
    o => o.transactions[1] = { ...charge, kind: 'REFUND' },
    o => o.transactions[1] = { ...charge, kind: 'AUTHORIZATION' },
    o => o.transactions[1] = { ...charge, status: 'FAILURE' },
    o => o.transactions[1] = { ...charge, amountSet: money(13) },
    o => o.test = true,
    o => o.cancelledAt = at,
    o => o.transactions = [charge],
  ]) { const order = fixture(); change(order); assert.deepEqual(paidAfterSellEvents(order), []); }
});

test('two paid offers remain distinct even if payment and edit deliveries are reversed', () => {
  const order = fixture();
  order.transactions.unshift({ ...charge, id: 'gid://shopify/OrderTransaction/3', processedAt: '2026-11-28T19:46:20Z' });
  order.agreements.edges.push({ cursor: 'edit-2', node: { ...structuredClone(edit), happenedAt: '2026-11-28T19:46:18Z' } });
  assert.deepEqual(paidAfterSellEvents(order).map(e => e[0]), ['2', '3']);
});

test('webhook can recover an additional payment after the import already replaced the baseline, without polling checkouts', () => {
  const final = { total_price: '1073.55' };
  assert.equal(needsAfterSellRecovery(final, { id: 2, amount: '239.25' }, { events: [] }), true);
  assert.equal(needsAfterSellRecovery(final, { id: 2, amount: '239.25' }, { events: [['2', Date.parse(at)]] }), false);
  assert.equal(needsAfterSellRecovery(final, { id: 1, amount: '1073.55' }, { events: [] }), false);
  assert.equal(needsAfterSellRecovery({ ...final, test: true }, { id: 2, amount: '239.25' }, { events: [] }), false);
});

test('repair retries concurrent writes, preserves unrelated JSON and scopes every read/write to owner and store', async t => {
  const Module = require('node:module'), original = Module._load;
  Module._load = function(request, ...args) {
    if (request === '@/lib/env') return { serverEnv: { shopify: { apiVersion: '2026-07' } } };
    return original.call(this, request, ...args);
  };
  const { recoverAfterSellPage } = require('../src/lib/shopify/upsell-history.ts');
  Module._load = original;
  const originalFetch = global.fetch;
  global.fetch = async () => ({ ok: true, json: async () => ({ data: { orders: { nodes: [fixture()], pageInfo: { hasNextPage: false } } } }) });
  t.after(() => global.fetch = originalFetch);
  let writes = 0, saved, reads = 0;
  const db = { from(table) {
    assert.equal(table, 'orders');
    const filters = {}, query = {
      select() { if (saved) {
        assert.equal(filters.user_id, 'owner'); assert.equal(filters.shopify_connection_id, 'store');
        assert.ok(filters.updated_at); writes++; return Promise.resolve({ data: writes === 1 ? [] : [{ id: 'row' }] });
      } return query; },
      eq(key, value) { filters[key] = value; return query; },
      maybeSingle() {
        assert.equal(filters.user_id, 'owner'); assert.equal(filters.shopify_connection_id, 'store');
        assert.equal(filters.shopify_order_id, '1325'); reads++;
        return Promise.resolve({ data: { id: 'row', updated_at: String(reads), raw: { live: { units: reads }, payment_proof: 'preserve' } } });
      },
      update(data) { saved = data; return query; },
    };
    // Each SELECT starts a fresh builder (the preceding write is complete).
    const select = query.select;
    return { ...query, select(...args) { saved = undefined; return select(...args); } };
  } };
  const result = await recoverAfterSellPage(db, { id: 'store', user_id: 'owner', shop_domain: 'store.myshopify.com' }, 'token', null);
  assert.equal(result.marked, 1); assert.equal(reads, 2); assert.equal(writes, 2);
  assert.equal(saved.raw.live.units, 2); assert.equal(saved.raw.payment_proof, 'preserve');
  assert.deepEqual(saved.raw.globe.events, [['2', Date.parse(at)]]);
});
