process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-only";
require("../scripts/register-ts.cjs");
const test = require("node:test"), assert = require("node:assert/strict");
const React = require("react"), Module = require("node:module");
const { renderToStaticMarkup } = require("react-dom/server");
let refreshes = 0, result = { ok: true }, requests = [], previews = [];
const load = Module._load;
Module._load = function (request, ...args) {
  if (request === "next/navigation") return { useRouter: () => ({ refresh() { refreshes++; } }) };
  if (request === "@/lib/trackers/actions") return { savePnlMonthOverride: async values => { requests.push(values); return typeof result === "function" ? result(values) : result; } };
  return load.call(this, request, ...args);
};
const { PnlAgencyFees } = require("../src/components/trackers/pnl-agency-fees.tsx");
const { PnlSheet } = require("../src/components/trackers/pnl-sheet.tsx");
const { PctCell } = require("../src/components/trackers/cells.tsx");
Module._load = load;
function nodes(tree, predicate) {
  return [tree, ...React.Children.toArray(tree?.props?.children).flatMap(child => nodes(child, predicate))].filter(predicate);
}
const props = { year: 2026, month: 11, feeFb: .06, feeGoogle: .1, overrideFb: null, overrideGoogle: null, onChange: fees => previews.push(fees) };
function harness(t) {
  let index = 0, nextTimer = 0, currentProps = { ...props }; const slots = [], effects = [], timers = new Map();
  t.mock.method(React, "useState", initial => {
    const at = index++; if (!(at in slots)) slots[at] = typeof initial === "function" ? initial() : initial;
    return [slots[at], next => { slots[at] = typeof next === "function" ? next(slots[at]) : next; }];
  });
  t.mock.method(React, "useRef", initial => { const at = index++; return slots[at] ??= { current: initial }; });
  t.mock.method(React, "useEffect", (setup, deps) => {
    const at = index++, previous = slots[at];
    if (!previous || deps.some((value, i) => value !== previous.deps[i])) {
      effects.push(() => { previous?.cleanup?.(); slots[at] = { deps, cleanup: setup() }; });
    }
  });
  t.mock.method(global, "setTimeout", fn => { const id = ++nextTimer; timers.set(id, fn); return id; });
  t.mock.method(global, "clearTimeout", id => timers.delete(id));
  requests = []; previews = []; refreshes = 0; result = { ok: true };
  return {
    view(patch = {}) { index = 0; currentProps = { ...currentProps, ...patch }; const tree = PnlAgencyFees(currentProps); effects.splice(0).forEach(fn => fn()); return tree; },
    async flush() { const pending = [...timers.values()]; timers.clear(); pending.forEach(fn => fn()); await new Promise(resolve => setImmediate(resolve)); },
    unmount() { slots.forEach(slot => slot?.cleanup?.()); },
    timers,
  };
}

test("automatic P&L keeps imported rows locked but renders editable agency percentages", () => {
  const html = renderToStaticMarkup(React.createElement(PnlSheet, {
    year: 2026, month: 11, currency: "€", readOnly: true, initialDays: [], override: null,
    defaultFees: { feeFb: 0, feeGoogle: 0, txFee: .3, paymentPct: .025 },
  }));
  assert.equal((html.match(/type="number"/g) ?? []).length, 2);
  assert.doesNotMatch(html, /Guardar taxas/);
  assert.match(html, /Guardado automaticamente/);
  assert.match(html, /Aplicam-se a todas as lojas neste mês/);
  assert.doesNotMatch(html, /Atualizar valores importados|Taxa fixa geral/);
});

test("zero previews immediately and coalesced autosave preserves the other agency inheritance", async t => {
  const h = harness(t);
  nodes(h.view(), n => n?.type === PctCell)[0].props.onChange(.03);
  nodes(h.view(), n => n?.type === PctCell)[0].props.onChange(0);
  assert.deepEqual(previews.at(-1), { feeFb: 0, feeGoogle: .1 });
  assert.equal(requests.length, 0); // The table already has the new rates before any network save.
  assert.equal(h.timers.size, 1);
  await h.flush();
  assert.deepEqual(requests, [{ year: 2026, month: 11, agency_fee_fb: 0, agency_fee_google: null }]);
  assert.equal(refreshes, 1);
  assert.match(renderToStaticMarkup(h.view()), /Guardado automaticamente/);
});

test("changing the fee controls recalculates table rows and cumulative totals before saving", t => {
  let index = 0; const slots = [];
  t.mock.method(React, "useState", initial => {
    const at = index++; if (!(at in slots)) slots[at] = typeof initial === "function" ? initial() : initial;
    return [slots[at], next => { slots[at] = typeof next === "function" ? next(slots[at]) : next; }];
  });
  t.mock.method(React, "useRef", initial => { const at = index++; return slots[at] ??= { current: initial }; });
  t.mock.method(React, "useMemo", fn => fn());
  t.mock.method(React, "useCallback", fn => fn);
  t.mock.method(React, "useEffect", () => {});
  t.mock.method(React, "useTransition", () => [false, () => {}]);
  const sheetProps = { year: 2026, month: 11, currency: "€", readOnly: true, override: null,
    defaultFees: { feeFb: .06, feeGoogle: .1, txFee: 0, paymentPct: 0 },
    initialDays: [1, 2].map(day => ({ day, gross_revenue: 1000 / day, cogs: 100 / day, adspend_fb: 100 / day, adspend_google: 50 / day, orders: 1, payment_fees: 0 })),
  };
  const view = () => { index = 0; return PnlSheet(sheetProps); };
  const table = tree => renderToStaticMarkup(nodes(tree, n => n?.type === "table")[0]);
  assert.match(table(view()), /€1,108\.50/);
  nodes(view(), n => n?.type === PnlAgencyFees)[0].props.onChange({ feeFb: 0, feeGoogle: 0 });
  const html = table(view());
  assert.match(html, /€750\.00/);
  assert.match(html, /€375\.00/);
  assert.match(html, /€1,125\.00/);
  assert.doesNotMatch(html, /€1,108\.50/);
});

test("failed saves retain the edited percentage, show the failure and permit retry", async t => {
  const h = harness(t);
  nodes(h.view(), n => n?.type === PctCell)[1].props.onChange(.0325);
  result = { ok: false, error: "Não foi possível guardar." };
  await h.flush();
  assert.equal(refreshes, 0);
  assert.equal(nodes(h.view(), n => n?.type === PctCell)[1].props.value, .0325);
  assert.match(renderToStaticMarkup(h.view()), /Não foi possível guardar/);
  result = { ok: true }; await nodes(h.view(), n => n?.type === "button")[0].props.onClick();
  assert.equal(refreshes, 1);
  assert.equal(requests.length, 2);
});

test("edits during an outstanding save stay visible and writes finish in order", async t => {
  const h = harness(t); let completeFirst;
  result = () => new Promise(resolve => { completeFirst = resolve; });
  nodes(h.view(), n => n?.type === PctCell)[0].props.onChange(0);
  await h.flush();
  nodes(h.view(), n => n?.type === PctCell)[1].props.onChange(0);
  await h.flush();
  assert.equal(requests.length, 1);
  assert.deepEqual(previews.at(-1), { feeFb: 0, feeGoogle: 0 });
  assert.equal(nodes(h.view({ feeFb: 0, overrideFb: 0 }), n => n?.type === PctCell)[1].props.value, 0);
  result = { ok: true }; completeFirst({ ok: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(requests[1], { year: 2026, month: 11, agency_fee_fb: 0, agency_fee_google: 0 });
  assert.equal(refreshes, 1);
  h.view({ feeFb: 0, feeGoogle: 0, overrideFb: 0, overrideGoogle: 0 });
  assert.deepEqual(previews.at(-1), { feeFb: 0, feeGoogle: 0 });
});

test("leaving the month flushes the final change while invalid percentages never save", async t => {
  const h = harness(t);
  nodes(h.view(), n => n?.type === PctCell)[0].props.onChange(1.01);
  await h.flush();
  assert.equal(requests.length, 0);
  assert.deepEqual(previews.at(-1), { feeFb: .06, feeGoogle: .1 });
  nodes(h.view(), n => n?.type === PctCell)[0].props.onChange(0);
  h.unmount();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(requests.length, 1);
  assert.equal(requests[0].agency_fee_fb, 0);
  assert.equal(refreshes, 0);
});
