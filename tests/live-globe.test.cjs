process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test";
process.env.SUPABASE_SERVICE_ROLE_KEY = "service-key";
process.env.CRON_SECRET = "cron-secret";
process.env.SHOPIFY_API_KEY = "shared-key";
process.env.SHOPIFY_API_SECRET = "shared-secret";
require("../scripts/register-ts.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const Module = require("node:module");

const realSync = require("../src/lib/shopify/sync.ts");
const realCrypto = require("../src/lib/crypto.ts");
const { liveTopic } = require("../src/lib/live/realtime.ts");

// ---- what the receiver touches, replaced by recorders
let connections = [], upserts = [], updates = [], recomputes = [], refetched = [], failUpsert = false, storedOrder = null, fetchedOrder = null, histories = [];
let recoveredPayments = [], evidenceReads = 0, evidenceFailure = false;
const settings = { currency: "EUR", timezone: "Europe/Lisbon", fx_rate_override: null, fx_override_currency: null };
const admin = {
  from(table) {
    if (table === "shopify_connections") return {
      select: columns => ({ eq: async (_column, domain) => { assert.equal(columns, "*"); return { data: connections.filter(c => c.shop_domain === domain), error: null }; } }),
      update: values => ({ in: async (_column, ids) => { updates.push({ values, ids }); return { error: null }; } }),
    };
    if (table === "orders") return { select: () => ({ eq: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: storedOrder, error: null }) }) }) }) }) };
    if (table === "settings") return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: settings, error: null }) }) }) };
    throw new Error(`unexpected table ${table}`);
  },
};
const load = Module._load;
Module._load = function (request, ...rest) {
  if (request === "@/lib/supabase/admin") return { createAdminClient: () => admin };
  if (request === "@/lib/crypto") return { ...realCrypto, decryptToken: value => value.replace(/^enc:/, "") };
  if (request === "@/lib/shopify/auth") return { resolveShopifyToken: async () => "shop-token" };
  if (request === "@/lib/shopify/upsell-history") return { fetchAfterSellEvents: async () => {
    evidenceReads++; if (evidenceFailure) throw new Error("Shopify unavailable"); return recoveredPayments;
  } };
  if (request === "@/lib/shopify/client") return { shopifyGet: async (_shop, _token, path) => { refetched.push(path); return { data: { order: fetchedOrder ?? order({ id: 9001, refunds: [{ id: 77 }] }) } }; } };
  if (request === "@/lib/metrics") return { recomputeDailyMetrics: async (_db, userId, range) => { recomputes.push([userId, range]); return 1; } };
  if (request === "@/lib/fx") return { resolveFx: async (from, to) => (String(from).toUpperCase() === String(to).toUpperCase() ? 1 : 0.04) };
  if (request === "@/lib/shopify/sync") return { ...realSync, buildVariantCostMap: async () => new Map(),
    upsertOrder: async (ctx, order, _costs, history) => { if (failUpsert) throw new Error("database unavailable"); histories.push(history); upserts.push({ userId: ctx.userId, connectionId: ctx.connectionId, hasToken: "token" in ctx, id: order.id }); return history; } };
  return load.call(this, request, ...rest);
};
const { POST } = require("../src/app/api/shopify/webhooks/route.ts");
Module._load = load;

const store = (overrides = {}) => ({ id: "store-1", user_id: "user-1", shop_domain: "shop.myshopify.com", access_token: "enc:store-secret",
  auth_type: "client_credentials", client_id: "client", status: "active", reporting_base_currency: "CZK", ...overrides });
const order = (overrides = {}) => ({
  id: 9001, name: "#SHOP1001", created_at: "2026-11-24T19:49:40Z", processed_at: "2026-11-24T19:49:40Z", total_price: "2847.00", currency: "CZK",
  financial_status: "paid", test: false, email: "buyer@example.com",
  shipping_address: { city: "  Praha ", country_code: "cz", address1: "Dlouhá 12", zip: "110 00", latitude: 50.0969921, longitude: 14.363364, name: "Jana Nováková" },
  line_items: [{ id: 1, title: "Křídla ve větru", quantity: 1, variant_id: 11 }, { id: 2, title: "Druhý", quantity: 2, variant_id: 12 }],
  ...overrides,
});
const deliver = (body, { topic = "orders/create", secret = "store-secret", domain = "shop.myshopify.com" } = {}) => {
  const raw = JSON.stringify(body);
  return POST(new Request("http://localhost:3000/api/shopify/webhooks", { method: "POST", body: raw, headers: {
    "x-shopify-hmac-sha256": crypto.createHmac("sha256", secret).update(raw, "utf8").digest("base64"),
    "x-shopify-topic": topic, "x-shopify-shop-domain": domain,
  } }));
};
/** Run one delivery and return what it pushed to Realtime. */
async function run(t, body, options) {
  upserts = []; updates = []; recomputes = []; refetched = []; histories = [];
  const pushed = [];
  t.mock.method(global, "fetch", async (url, init) => {
    assert.equal(String(url), "https://test.invalid/realtime/v1/api/broadcast");
    assert.equal(init.headers.Authorization, "Bearer service-key");
    pushed.push(...JSON.parse(init.body).messages);
    return new Response(null, { status: 202 });
  });
  const response = await deliver(body, options);
  return { response, pushed };
}

test("the live summary keeps a town and rounded coordinates, never the address or the buyer", () => {
  assert.deepEqual(realSync.liveSummary(order()), { city: "Praha", lat: 50.1, lng: 14.36, item: "Křídla ve větru", lines: 2, units: 3 });
  assert.deepEqual(realSync.liveSummary({ billing_address: { city: "Lyon" }, line_items: [] }), { city: "Lyon", lat: null, lng: null, item: null, lines: 0, units: 0 });
  // Half a coordinate is no coordinate: the globe falls back to the country.
  assert.deepEqual(realSync.liveSummary({ shipping_address: { city: "", latitude: "61.47", longitude: null } }), { city: null, lat: null, lng: null, item: null, lines: 0, units: 0 });
  const raw = realSync.mapOrder("user-1", "store-1", order()).raw;
  assert.deepEqual(raw.live, { city: "Praha", lat: 50.1, lng: 14.36, item: "Křídla ve větru", lines: 2, units: 3 });
  assert.deepEqual(Object.keys(raw).sort(), ["live", "payment_gateway_names", "updated_at"]);
  assert.doesNotMatch(JSON.stringify(raw), /Dlouh|Nov[aá]kov|buyer@|110 00/);
});

test("an account's live topic is stable, unguessable from its id and unique", () => {
  const topic = liveTopic("user-1");
  assert.match(topic, /^live-[0-9a-f]{40}$/);
  assert.equal(liveTopic("user-1"), topic);
  assert.notEqual(liveTopic("user-2"), topic);
  assert.ok(!topic.includes("user-1"));
});

test("a signed order is stored from the delivery itself and pushed to the owner's live views", async t => {
  connections = [store()];
  const { response, pushed } = await run(t, order());
  assert.equal(response.status, 200);
  // Stored without a Shopify token: nothing is fetched back from Shopify.
  assert.deepEqual(upserts, [{ userId: "user-1", connectionId: "store-1", hasToken: false, id: 9001 }]);
  // Nor are the day's totals recalculated on every sale: the next refresh repairs that day.
  assert.deepEqual(recomputes, []);
  assert.equal(pushed.length, 1);
  assert.equal(pushed[0].topic, liveTopic("user-1"));
  assert.equal(pushed[0].event, "order");
  assert.deepEqual(pushed[0].payload, { id: "store-1:9001", store: "store-1", num: "#SHOP1001", ts: Date.parse("2026-11-24T19:49:40Z"),
    total: 2847, cur: "CZK", amount: 113.88, city: "Praha", cc: "CZ", lat: 50.1, lng: 14.36, title: "Křídla ve větru", more: 1, paid: true, revision: 0, units: 3, upsells: [] });
});

test("a delivery no connected store signed is refused and changes nothing", async t => {
  connections = [store()];
  for (const options of [{ secret: "someone-else" }, { domain: "other.myshopify.com" }]) {
    const { response, pushed } = await run(t, order(), options);
    assert.equal(response.status, 401);
    assert.deepEqual(upserts, []);
    assert.deepEqual(pushed, []);
  }
});

test("the same shop connected by two accounts reaches only the account whose app signed", async t => {
  connections = [store(), store({ id: "store-2", user_id: "user-2", access_token: "enc:other-secret" })];
  const { response, pushed } = await run(t, order(), { secret: "other-secret" });
  assert.equal(response.status, 200);
  assert.deepEqual(upserts.map(u => u.userId), ["user-2"]);
  assert.deepEqual(pushed.map(m => m.topic), [liveTopic("user-2")]);
});

test("payment updates the existing order and cancellation removes it", async t => {
  connections = [store()];
  const paid = await run(t, order(), { topic: "orders/paid" });
  assert.equal(paid.response.status, 200);
  assert.equal(upserts.length, 1);
  assert.deepEqual(paid.pushed.map(m => [m.event, m.payload.id, m.payload.paid]), [["update", "store-1:9001", true]]);
  const cancelled = await run(t, order({ cancelled_at: "2026-11-24T20:00:00Z" }), { topic: "orders/cancelled" });
  assert.equal(upserts.length, 1);
  assert.deepEqual(cancelled.pushed.map(m => [m.event, m.payload]), [["cancel", { id: "store-1:9001" }]]);
});

test("a part-paid order is announced but left for the import, which reads its payment breakdown", async t => {
  connections = [store()];
  const { response, pushed } = await run(t, order({ financial_status: "partially_paid" }));
  assert.equal(response.status, 200);
  assert.deepEqual(upserts, []);
  assert.equal(pushed.length, 1);
});

test("a Shopify test order is stored and shown as a rehearsal, never as a sale", async t => {
  connections = [store()];
  const { pushed } = await run(t, order({ test: true }));
  assert.equal(upserts.length, 1);
  assert.equal(pushed[0].payload.test, true);
  const cancelled = await run(t, order({ test: true }), { topic: "orders/cancelled" });
  assert.deepEqual(cancelled.pushed, []);
});

test("an order that could not be stored asks Shopify to deliver again and is not announced", async t => {
  connections = [store()];
  failUpsert = true;
  t.after(() => { failUpsert = false; });
  const { response, pushed } = await run(t, order());
  assert.equal(response.status, 503);
  assert.deepEqual(pushed, []);
});

test("a revoked connection still verifies but stores nothing; refunds are left to the import", async t => {
  connections = [store({ status: "revoked" })];
  const revoked = await run(t, order());
  assert.equal(revoked.response.status, 200);
  assert.deepEqual(upserts, []);
  assert.deepEqual(revoked.pushed, []);
  connections = [store()];
  const refund = await run(t, { id: 77, order_id: 9001 }, { topic: "refunds/create" });
  assert.equal(refund.response.status, 200);
  assert.deepEqual(upserts, []);
  const gone = await run(t, {}, { topic: "app/uninstalled" });
  assert.equal(gone.response.status, 200);
  assert.deepEqual(updates, [{ values: { status: "revoked" }, ids: ["store-1"] }]);
});

test("a failed push never fails the delivery: the order is already stored", async t => {
  connections = [store()];
  upserts = [];
  t.mock.method(global, "fetch", async () => { throw new Error("realtime down"); });
  const response = await deliver(order());
  assert.equal(response.status, 200);
  assert.equal(upserts.length, 1);
});

test("a store on the shared OAuth app keeps its behaviour and is announced too", async t => {
  connections = [store({ auth_type: "oauth", client_id: null, access_token: "enc:shop-token" })];
  const created = await run(t, order(), { secret: "shared-secret" });
  assert.equal(created.response.status, 200);
  assert.deepEqual(upserts, [{ userId: "user-1", connectionId: "store-1", hasToken: true, id: 9001 }]);
  assert.deepEqual(recomputes, [["user-1", { from: "2026-11-24", to: "2026-11-24" }]]);
  assert.deepEqual(created.pushed.map(m => m.event), ["order"]);
  // A refund re-reads the order, stores it and recalculates its day; nothing new lands on the globe.
  const refund = await run(t, { id: 77, order_id: 9001 }, { topic: "refunds/create", secret: "shared-secret" });
  assert.deepEqual(refetched, ["orders/9001"]);
  assert.equal(upserts.length, 1);
  assert.equal(recomputes.length, 1);
  assert.deepEqual(refund.pushed, []);
  // The custom app's secret does not sign for it, and the other way round.
  assert.equal((await run(t, order(), { secret: "store-secret" })).response.status, 401);
});

test("an update that changes nothing a sale depends on is dropped after one read", async t => {
  connections = [store()];
  storedOrder = { total_price: 2847, total_refunded: 0, financial_status: "paid", cancelled_at: null };
  t.after(() => { storedOrder = null; });
  // A fulfilment, a tag, a note: the same order document with the same money.
  const { response, pushed } = await run(t, order({ fulfillment_status: "fulfilled", tags: "enviado" }), { topic: "orders/updated" });
  assert.equal(response.status, 200);
  assert.deepEqual(upserts, []);
  assert.deepEqual(pushed, []);
});

test("a post-purchase upsell is stored and sent again with what the order is worth now", async t => {
  connections = [store()];
  storedOrder = { total_price: 2847, total_refunded: 0, financial_status: "paid", cancelled_at: null };
  t.after(() => { storedOrder = null; });
  const grown = order({ total_price: "3630.20", line_items: [...order().line_items, { id: 3, title: "Upsell", quantity: 1, variant_id: 13 }] });
  const { response, pushed } = await run(t, grown, { topic: "orders/updated" });
  assert.equal(response.status, 200);
  assert.equal(upserts.length, 1);
  assert.deepEqual(pushed.map(m => [m.event, m.payload.id, m.payload.total, m.payload.amount, m.payload.more]), [["update", "store-1:9001", 3630.2, 145.21, 2]]);
  // A refund or a cancellation arriving as an update is stored too; a cancellation leaves the globe.
  storedOrder = { total_price: 3630.2, total_refunded: 0, financial_status: "paid", cancelled_at: null };
  const cancelled = await run(t, order({ total_price: "3630.20", cancelled_at: "2026-11-24T21:00:00Z" }), { topic: "orders/updated" });
  assert.equal(upserts.length, 1);
  assert.deepEqual(cancelled.pushed.map(m => m.event), ["cancel"]);
  // An update for an order that was never stored (its creation was missed) stores it.
  storedOrder = null;
  const missed = await run(t, order(), { topic: "orders/updated" });
  assert.equal(upserts.length, 1);
  assert.deepEqual(missed.pushed.map(m => m.event), ["update"]);
});

test("a repeated paid confirmation is dropped without another write or broadcast", async t => {
  connections = [store()];
  storedOrder = { total_price: 2847, total_refunded: 0, financial_status: "paid", cancelled_at: null };
  t.after(() => { storedOrder = null; });
  const { response, pushed } = await run(t, order(), { topic: "orders/paid" });
  assert.equal(response.status, 200);
  assert.deepEqual(upserts, []);
  assert.deepEqual(pushed, []);
});

test("a successful upsell charge is stored with its payment time; retries need no second Shopify read", async t => {
  connections = [store({ webhook_ids: [1,2,3,4] })];
  storedOrder = { total_price: 2847, total_refunded: 0, financial_status: "paid", cancelled_at: null, currency: "CZK",
    processed_at: order().processed_at, live: { units: 3, lines: 2 } };
  fetchedOrder = order({ total_price: "3630.20", line_items: [...order().line_items, { id: 3, quantity: 1 }], updated_at: "2026-11-24T20:00:01Z" });
  t.after(() => { storedOrder = null; fetchedOrder = null; });
  const charge = { id: 123, order_id: 9001, kind: "sale", status: "success", processed_at: "2026-11-24T20:00:00Z" };
  const result = await run(t, charge, { topic: "order_transactions/create" });
  assert.equal(result.response.status, 200);
  assert.deepEqual(refetched, ["orders/9001"]);
  // The live view also learns what the payment added: here the growth of the paid basket, as this charge names no amount.
  assert.deepEqual(result.pushed[0].payload.upsells, [["123", Date.parse(charge.processed_at), 783.2]]);
  assert.deepEqual(histories[0].events, [["123", Date.parse(charge.processed_at)]], "stored events stay [id, time]");
  assert.deepEqual(histories[0].paid.ups, { 123: 783.2 });
  assert.equal(recomputes.length, 0);
  storedOrder.globe = histories[0];
  const repeated = await run(t, charge, { topic: "order_transactions/create" });
  assert.equal(repeated.response.status, 200);
  assert.deepEqual(refetched, []); assert.deepEqual(upserts, []); assert.deepEqual(repeated.pushed, []);
});

test("failed charges, authorizations, refunds and test payments do not read Shopify or write orders", async t => {
  connections = [store()];
  for (const changes of [{ status: "failure" }, { kind: "authorization" }, { kind: "refund" }, { test: true }]) {
    const result = await run(t, { id: 123, order_id: 9001, kind: "capture", status: "success", ...changes }, { topic: "order_transactions/create" });
    assert.equal(result.response.status, 200);
    assert.deepEqual(refetched, []); assert.deepEqual(upserts, []); assert.deepEqual(result.pushed, []);
  }
});

test("an imported final basket cannot swallow a later payment webhook; provider failures request redelivery", async t => {
  connections = [store({ webhook_ids: [1,2,3,4] })];
  const paidAt = Date.parse("2026-11-24T20:00:00Z");
  storedOrder = { total_price: 3630.2, total_refunded: 0, financial_status: "paid", cancelled_at: null, currency: "CZK",
    processed_at: order().processed_at, live: { units: 4, lines: 3 } };
  fetchedOrder = order({ total_price: "3630.20", line_items: [...order().line_items, { id: 3, quantity: 1 }], updated_at: "2026-11-24T20:00:01Z" });
  recoveredPayments = [["123", paidAt]]; evidenceReads = 0;
  t.after(() => { storedOrder = null; fetchedOrder = null; recoveredPayments = []; evidenceFailure = false; });
  const charge = { id: 123, order_id: 9001, kind: "sale", status: "success", amount: "783.20", processed_at: new Date(paidAt).toISOString() };
  evidenceFailure = true;
  const unavailable = await run(t, charge, { topic: "order_transactions/create" });
  assert.equal(unavailable.response.status, 503); assert.deepEqual(upserts, []);
  evidenceFailure = false;
  const result = await run(t, charge, { topic: "order_transactions/create" });
  assert.equal(result.response.status, 200); assert.equal(evidenceReads, 2);
  assert.deepEqual(histories[0].events, recoveredPayments);
  assert.deepEqual(result.pushed[0].payload.upsells, recoveredPayments);
  storedOrder.globe = histories[0];
  const repeated = await run(t, charge, { topic: "order_transactions/create" });
  assert.equal(repeated.response.status, 200); assert.equal(evidenceReads, 2);
  assert.deepEqual(upserts, []); assert.deepEqual(refetched, []);
});

test("a new charge arriving before Shopify updates the order asks for redelivery", async t => {
  connections = [store()];
  const at = Date.parse("2026-11-24T20:00:00Z");
  t.mock.method(Date, "now", () => at + 1000);
  storedOrder = { total_price: 2847, total_refunded: 0, financial_status: "paid", cancelled_at: null,
    globe: { events: [], paid: { total: 2847, at: at - 60_000, cur: "CZK", units: 3, lines: 2 } } };
  fetchedOrder = order();
  t.after(() => { storedOrder = null; fetchedOrder = null; });
  const result = await run(t, { id: 123, order_id: 9001, kind: "sale", status: "success", processed_at: new Date(at).toISOString() }, { topic: "order_transactions/create" });
  assert.equal(result.response.status, 503);
  assert.deepEqual(upserts, []); assert.deepEqual(result.pushed, []);
});

// ---- a past day, read back for the globe to replay
const { replayableDay } = require("../src/lib/live/day.ts");
const { readGlobeState } = require("../src/lib/live/globe.ts");

/** A Supabase client that records every query and answers it from `tables`. */
function fakeDb(tables) {
  const calls = [];
  return { calls, from(table) {
    const call = { table, filters: [] };
    calls.push(call);
    const answer = () => ({ data: tables[table], error: null });
    const builder = new Proxy({}, { get(_target, method) {
      if (method === "then") return (resolve, reject) => Promise.resolve(answer()).then(resolve, reject);
      if (method === "maybeSingle") return async () => answer();
      return (...args) => { call.filters.push([method, ...args]); return builder; };
    } });
    return builder;
  } };
}
const dayRow = (id, processed_at, total_price, currency, country, live = null) =>
  ({ shopify_connection_id: "store-1", shopify_order_id: id, order_number: `#${id}`, processed_at, total_price, currency, country, live });
const dayTables = () => ({
  settings,
  shopify_connections: [{ id: "store-1", shop_name: "Loja", shop_domain: "loja.myshopify.com", reporting_base_currency: "EUR", status: "active" }],
  orders: [
    dayRow(1, "2026-11-11T20:00:00Z", 100, "EUR", "FI"),
    dayRow(2, "2026-11-12T09:30:00Z", 50, "EUR", "fi", { city: "Tampere", lat: 61.5, lng: 23.8, item: "Kori", lines: 2 }),
    dayRow(3, "2026-11-12T23:59:30Z", 1000, "CZK", "CZ"),
  ],
  daily_metrics: [
    { date: "2026-11-12", shopify_connection_id: "store-1", revenue: 90, orders_count: 2, ad_spend: 30, ad_spend_meta: 10, ad_spend_google: 20, updated_at: "2026-11-13T00:10:00Z" },
    { date: "2026-11-10", shopify_connection_id: "store-1", revenue: 70, orders_count: 1, ad_spend: 5, ad_spend_meta: 5, ad_spend_google: 0, updated_at: "2026-11-11T00:10:00Z" },
  ],
});
const filter = (db, table, method) => db.calls.find(call => call.table === table).filters.find(f => f[0] === method);

test("globe and replay combine the current Shopify orders with Google spend still booked on a retired source", async () => {
  const tables = dayTables();
  const current = tables.shopify_connections[0];
  current.status = "error"; // supplier import warning, Shopify still reports sales
  tables.shopify_connections.push({ ...current, id: "old", status: "revoked", reporting_base_currency: "CZK" },
    { ...current, id: "unrelated", status: "revoked" });
  const row = tables.daily_metrics[0];
  row.ad_spend = row.ad_spend_meta = row.ad_spend_google = 0;
  tables.daily_metrics.push({ ...row, shopify_connection_id: "old", ad_spend: 500, ad_spend_google: 500 },
    { ...row, shopify_connection_id: "unrelated", ad_spend: 999 });
  const db = fakeDb(tables);
  const state = await readGlobeState(db, "user-1", row.date, {
    reporting_store_groups: [{ id: "old", name: "Atelier Hanneli", sourceIds: ["old", "store-1", "foreign"] }],
  });
  assert.deepEqual(state.stores.map(s => [s.key, s.name]), [["old", "Atelier Hanneli"]]);
  assert.deepEqual(state.ads.today, { old: { amount: 20, google: 20, meta: 0 } });
  assert.deepEqual(state.orders.map(o => [o.store, o.sourceStore]), [["old", "store-1"], ["old", "store-1"]]);
  assert.deepEqual(filter(db, "daily_metrics", "in"), ["in", "shopify_connection_id", ["store-1", "old"]]);
  assert.deepEqual(filter(db, "orders", "in"), ["in", "shopify_connection_id", ["store-1", "old"]]);
  const shopReads = db.calls.filter(c => c.table === "shopify_connections");
  assert.ok(shopReads.every(c => c.filters.some(f => f[0] === "eq" && f[1] === "user_id" && f[2] === "user-1")));
  assert.deepEqual(shopReads.at(-1).filters.find(f => f[0] === "in"), ["in", "status", ["active", "error"]]);
});

test("the globe preserves fractional cents until the selected stores' spend is summed", async () => {
  const tables = dayTables();
  const row = tables.daily_metrics[0];
  tables.shopify_connections[0].reporting_base_currency = "CZK";
  tables.shopify_connections.push({ ...tables.shopify_connections[0], id: "store-2" });
  row.ad_spend = 500.1;
  tables.daily_metrics.push({ ...row, shopify_connection_id: "store-2" });
  const state = await readGlobeState(fakeDb(tables), "user-1", row.date);
  const total = Object.values(state.ads.today).reduce((sum, ad) => sum + ad.amount, 0);
  assert.equal(total.toFixed(2), "40.01");
});

test("the payment day includes an older order's upsell without counting that order again", async () => {
  const tables = dayTables();
  const paidAt = Date.parse("2026-11-12T00:01:00Z");
  tables.orders.push({ ...dayRow(99, "2026-11-09T20:00:00Z", 125, "EUR", "RO"),
    upsellHistory: { events: [["tx-99", paidAt]] } });
  const state = await readGlobeState(fakeDb(tables), "user-1", "2026-11-12");
  assert.equal(state.orders.length, 2);
  assert.equal(state.prev.length, 1);
  assert.equal(state.upsells.length, 1);
  assert.equal(state.upsells[0].ts, paidAt);
  assert.equal(state.upsells[0].order.id, "store-1:99");
});

test("a replay is only offered for a real day that is not in the future", () => {
  assert.equal(replayableDay("2026-11-12", "2026-11-25"), "2026-11-12");
  assert.equal(replayableDay("2026-11-25", "2026-11-25"), "2026-11-25");
  assert.equal(replayableDay("2024-02-29", "2026-11-25"), "2024-02-29");
  for (const bad of [null, undefined, "", "2026-11-26", "2026-02-31", "2026-13-01", "12/11/2026", "2026-11-12T00:00", "0002-11-12", "2014-12-31", "2026-11-12 or 1=1"]) {
    assert.equal(replayableDay(bad, "2026-11-25"), null, String(bad));
  }
});

test("a past day is read as it ended: its orders, the eve as its pace and what it spent on ads", async () => {
  const db = fakeDb(dayTables());
  const state = await readGlobeState(db, "user-1", "2026-11-12");
  assert.equal(state.day, "2026-11-12");
  assert.deepEqual([state.start, state.end], [Date.parse("2026-11-12T00:00:00Z"), Date.parse("2026-11-13T00:00:00Z")]);
  assert.deepEqual(state.orders.map(o => [o.id, o.num, o.amount, o.cur, o.city, o.cc, o.lat, o.title, o.more]), [
    ["store-1:2", "#2", 50, "EUR", "Tampere", "FI", 61.5, "Kori", 1],
    ["store-1:3", "#3", 40, "CZK", "", "CZ", null, "", 0],
  ]);
  assert.deepEqual(state.prev, [[20 * 3600, 100, 0]]);
  assert.deepEqual(state.ads.today, { "store-1": { amount: 30, google: 20, meta: 10 } });
  assert.deepEqual(state.week, { "2026-11-10": { "store-1": { n: 1, amount: 70 } } });
  // Only that day and its eve are asked for: nothing newer leaves the database.
  assert.match(filter(db, "orders", "or")[1], /processed_at.gte.2026-11-11T00:00:00.000Z/);
  assert.deepEqual(filter(db, "orders", "lt"), ["lt", "processed_at", "2026-11-13T00:00:00.000Z"]);
  assert.deepEqual([filter(db, "daily_metrics", "gte"), filter(db, "daily_metrics", "lte")], [["gte", "date", "2026-11-05"], ["lte", "date", "2026-11-12"]]);
});

test("without a day, or with one that cannot be replayed, the globe opens on today", async () => {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  for (const day of [undefined, null, "2999-01-01", "ontem"]) {
    const db = fakeDb(dayTables());
    const state = await readGlobeState(db, "user-1", day);
    assert.equal(state.day, today, String(day));
    assert.equal(filter(db, "orders", "lt"), undefined, "today has no upper bound: an order stored a moment ago is in it");
  }
});
