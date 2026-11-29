require("../scripts/register-ts.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");

function freshFx() {
  delete require.cache[require.resolve("../src/lib/fx.ts")];
  return require("../src/lib/fx.ts");
}
const quote = (base, target, rate, date = new Date().toISOString().slice(0, 10)) => ({ date, base, quote: target, rate });
const ok = body => ({ ok: true, json: async () => body });
const unsupported = () => ({ ok: false, status: 404 });

test("RSD conversions fall back to supported reference rates and share/cache successful requests", async t => {
  const fx = freshFx(), calls = [];
  t.mock.method(global, "fetch", async url => {
    calls.push(url);
    return url.includes("/v1/") ? unsupported() : ok(quote("RSD", "EUR", 0.0084987));
  });
  assert.deepEqual(await Promise.all([fx.getRequiredRate("RSD", "EUR"), fx.getRequiredRate("rsd", "eur")]), [0.0084987, 0.0084987]);
  assert.equal(await fx.getRequiredRate("RSD", "EUR"), 0.0084987);
  assert.deepEqual(calls, ["https://api.frankfurter.dev/v1/latest?from=RSD&to=EUR", "https://api.frankfurter.dev/v2/rate/RSD/EUR"]);
  assert.equal(10000 * await fx.resolveFx("RSD", "EUR", { required: true }), 84.987);
});

test("Google USD costs can convert into the Serbian store reporting currency", async t => {
  const fx = freshFx();
  t.mock.method(global, "fetch", async url => url.includes("/v1/") ? unsupported() : ok(quote("USD", "RSD", 107.39)));
  assert.equal(await fx.resolveFx("USD", "RSD", { required: true }), 107.39);
});

test("existing ECB pairs and merchant overrides keep their current rates", async t => {
  const fx = freshFx(), calls = [];
  t.mock.method(global, "fetch", async url => { calls.push(url); return ok({ rates: { EUR: 0.91266 } }); });
  assert.equal(await fx.getRequiredRate("USD", "EUR"), 0.91266);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].includes("/v1/"));
  assert.equal(await fx.resolveFx("RSD", "EUR", { displayCurrency: "EUR", overrideCurrency: "RSD", override: 117, required: true }), 1 / 117);
  assert.equal(calls.length, 1);
});

test("fallback rejects mismatched, stale, malformed, and nonpositive financial quotes", async t => {
  const invalid = [quote("EUR", "RSD", 117), quote("RSD", "EUR", 0.008, "2020-01-01"), quote("RSD", "EUR", 0), quote("RSD", "EUR", -1), quote("RSD", "EUR", "0.008"), quote("RSD", "EUR", 0.008, "2026-02-30")];
  for (const payload of invalid) {
    const fx = freshFx();
    const mocked = t.mock.method(global, "fetch", async url => url.includes("/v1/") ? unsupported() : ok(payload));
    await assert.rejects(fx.getRequiredRate("RSD", "EUR"), /refusing to store misconverted amounts/);
    mocked.mock.restore();
  }
});

test("unavailable providers never turn a required conversion into rate one", async t => {
  const fx = freshFx();
  t.mock.method(global, "fetch", async () => unsupported());
  await assert.rejects(fx.getRequiredRate("RSD", "EUR"), /FX rate unavailable for RSD → EUR/);
  assert.equal(await fx.getRequiredRate("EUR", "EUR"), 1);
});

test("currency failure tells the merchant not to recreate the Shopify connection", () => {
  const { syncFeedback } = require("../src/lib/sync/feedback.ts");
  const result = syncFeedback("FX rate unavailable for RSD → EUR; refusing to store misconverted amounts.");
  assert.equal(result.reconnect, false);
  assert.equal(result.notices.length, 1);
  assert.equal(result.notices[0].title, "Câmbio indisponível");
  assert.match(result.notices[0].detail, /RSD para EUR/);
});
