process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-only";
require("../scripts/register-ts.cjs");
const test = require("node:test"), assert = require("node:assert/strict");
const React = require("react"), Module = require("node:module");
const { renderToStaticMarkup } = require("react-dom/server");
let refreshes = 0, result = { ok: true }, requests = [];
const load = Module._load;
Module._load = function (request, ...args) {
  if (request === "next/navigation") return { useRouter: () => ({ refresh() { refreshes++; } }) };
  if (request === "@/lib/trackers/actions") return { savePnlMonthOverride: async values => { requests.push(values); return result; } };
  return load.call(this, request, ...args);
};
const { PnlAgencyFees } = require("../src/components/trackers/pnl-agency-fees.tsx");
const { PnlSheet } = require("../src/components/trackers/pnl-sheet.tsx");
const { PctCell } = require("../src/components/trackers/cells.tsx");
Module._load = load;
function nodes(tree, predicate) {
  return [tree, ...React.Children.toArray(tree?.props?.children).flatMap(child => nodes(child, predicate))].filter(predicate);
}
const props = { year: 2026, month: 11, feeFb: .06, feeGoogle: .1, overrideFb: null, overrideGoogle: null };
function harness(t) {
  let index = 0, pending; const slots = [];
  t.mock.method(React, "useState", initial => {
    const at = index++; if (!(at in slots)) slots[at] = typeof initial === "function" ? initial() : initial;
    return [slots[at], next => { slots[at] = typeof next === "function" ? next(slots[at]) : next; }];
  });
  t.mock.method(React, "useRef", initial => { const at = index++; return slots[at] ??= { current: initial }; });
  t.mock.method(React, "useEffect", () => {});
  t.mock.method(React, "useTransition", () => [false, action => { pending = action(); }]);
  requests = []; refreshes = 0; result = { ok: true };
  return { view() { index = 0; return PnlAgencyFees(props); }, async submit(tree) { tree.props.onSubmit({ preventDefault() {} }); await pending; } };
}

test("automatic P&L keeps imported rows locked but renders editable agency percentages", () => {
  const html = renderToStaticMarkup(React.createElement(PnlSheet, {
    year: 2026, month: 11, currency: "€", readOnly: true, initialDays: [], override: null,
    defaultFees: { feeFb: 0, feeGoogle: 0, txFee: .3, paymentPct: .025 },
  }));
  assert.equal((html.match(/type="number"/g) ?? []).length, 2);
  assert.match(html, /Guardar taxas/);
  assert.match(html, /Aplicam-se a todas as lojas neste mês/);
  assert.doesNotMatch(html, /Atualizar valores importados|Taxa fixa geral/);
});

test("editing one agency preserves the other inheritance and refreshes recalculated participation totals", async t => {
  const h = harness(t);
  nodes(h.view(), n => n?.type === PctCell)[0].props.onChange(0);
  await h.submit(h.view());
  assert.deepEqual(requests, [{ year: 2026, month: 11, agency_fee_fb: 0, agency_fee_google: null }]);
  assert.equal(refreshes, 1);
  assert.match(renderToStaticMarkup(h.view()), /Taxas guardadas/);
});

test("failed saves retain the edited percentage, show the failure and permit retry", async t => {
  const h = harness(t);
  nodes(h.view(), n => n?.type === PctCell)[1].props.onChange(.0325);
  result = { ok: false, error: "Não foi possível guardar." };
  await h.submit(h.view());
  assert.equal(refreshes, 0);
  assert.equal(nodes(h.view(), n => n?.type === PctCell)[1].props.value, .0325);
  assert.match(renderToStaticMarkup(h.view()), /Não foi possível guardar/);
  result = { ok: true }; await h.submit(h.view());
  assert.equal(refreshes, 1);
  assert.equal(requests.length, 2);
});
