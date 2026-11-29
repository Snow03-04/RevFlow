process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-only";
require("../scripts/register-ts.cjs");
const test = require("node:test"), assert = require("node:assert/strict");
const Module = require("node:module");
const { memoryDb } = require("./helpers/memory-db.cjs");
let db, currentUser, refreshFailure;
const refreshed = [], invalidated = [];
const load = Module._load;
Module._load = function (request, ...args) {
  if (request === "@/lib/supabase/server") return { getCurrentUser: async () => currentUser, createClient: async () => db };
  if (request === "@/lib/cogs/refresh") return { refreshCostDependents: async (_db, owner, scope) => {
    refreshed.push({ owner, scope }); if (refreshFailure) throw Error("recalculation unavailable");
  } };
  if (request === "next/cache") return { revalidatePath: path => invalidated.push(path) };
  return load.call(this, request, ...args);
};
const { savePnlMonthOverride } = require("../src/lib/trackers/actions.ts");
const { getPnlSettings } = require("../src/lib/trackers/queries.ts");
Module._load = load;
const input = { year: 2026, month: 11, agency_fee_fb: 0, agency_fee_google: .025 };
function setup() {
  currentUser = { id: "owner" }; refreshFailure = false; refreshed.length = 0; invalidated.length = 0;
  db = memoryDb({ pnl_month_overrides: [
    { user_id: "owner", year: 2026, month: 11, agency_fee_fb: .06, agency_fee_google: .1, transaction_fee: .3 },
    { user_id: "owner", year: 2026, month: 10, agency_fee_fb: .08 },
    { user_id: "someone-else", year: 2026, month: 11, agency_fee_fb: .09 },
  ] });
}

test("monthly fees save zero and decimals, preserve payment settings, and recalculate only the owner's selected month", async () => {
  setup();
  assert.deepEqual(await savePnlMonthOverride(input), { ok: true });
  assert.deepEqual(db.tables.pnl_month_overrides[0], { user_id: "owner", ...input, transaction_fee: .3 });
  assert.equal(db.tables.pnl_month_overrides[1].agency_fee_fb, .08);
  assert.equal(db.tables.pnl_month_overrides[2].agency_fee_fb, .09);
  assert.deepEqual(refreshed, [{ owner: "owner", scope: { months: ["2026-11"] } }]);
  assert.deepEqual(invalidated, ["/dashboard", "/pnl"]);
});

test("invalid rates, impersonation and expired sessions cannot save monthly assumptions", async () => {
  for (const patch of [{ agency_fee_fb: -0.01 }, { agency_fee_google: 1.01 }, { agency_fee_fb: NaN }, { agency_fee_google: Infinity }, { month: 13 }, { year: 1.5 }, { user_id: "someone-else" }]) {
    setup();
    assert.equal((await savePnlMonthOverride({ ...input, ...patch })).ok, false);
    assert.equal(db.writes.length, 0);
    assert.equal(refreshed.length, 0);
  }
  setup(); currentUser = null;
  assert.equal((await savePnlMonthOverride(input)).ok, false);
  assert.equal(db.writes.length, 0);
});

test("failed recalculation remains visible and saving again repairs the same month", async () => {
  setup(); refreshFailure = true;
  const failed = await savePnlMonthOverride(input);
  assert.equal(failed.ok, false);
  assert.match(failed.error, /Taxas guardadas/);
  assert.equal(db.tables.pnl_month_overrides[0].agency_fee_fb, 0);
  refreshFailure = false;
  assert.equal((await savePnlMonthOverride(input)).ok, true);
  assert.equal(db.tables.pnl_month_overrides.length, 3);
});

test("new accounts start with zero agency fees; existing merchant choices are preserved", async () => {
  const fresh = memoryDb();
  const settings = await getPnlSettings(fresh, "new-owner");
  assert.equal(settings.agency_fee_fb, 0);
  assert.equal(settings.agency_fee_google, 0);
  const existing = memoryDb({ pnl_settings: [{ user_id: "owner", agency_fee_fb: .06, agency_fee_google: .1 }] });
  assert.equal((await getPnlSettings(existing, "owner")).agency_fee_google, .1);
  assert.equal(existing.writes.length, 0);
});
