require('../scripts/register-ts.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');
const { recordPaidUpsell, readUpsellHistory, upsellEvents } = require('../src/lib/live/upsell-history.ts');
const { replayEvents } = require('../src/lib/live/replay-events.ts');
const initial = { id: 1, total_price: '100', currency: 'EUR', financial_status: 'paid', processed_at: '2026-11-27T23:59:00Z',
  updated_at: '2026-11-27T23:59:01Z', line_items: [{ quantity: 1 }] };
const extra = { ...initial, total_price: '125', line_items: [{ quantity: 1 }, { quantity: 1 }] };
const tx = { id: 2, kind: 'sale', status: 'success', processed_at: '2026-11-28T00:01:00Z' };

test('payment history records the charge time, survives pending additions and ignores unrelated order edits', () => {
  const globe = recordPaidUpsell(null, initial);
  assert.deepEqual(globe.events, []);
  assert.equal(recordPaidUpsell({ globe }, { ...extra, financial_status: 'partially_paid' }, tx).events.length, 0);
  const history = recordPaidUpsell({ globe }, extra, tx);
  assert.deepEqual(history.events, [['2', Date.parse(tx.processed_at)]]);
  assert.equal(history.last, '2026-11-28T00:01:00.000Z');
  assert.equal(recordPaidUpsell({ globe: history }, extra, tx).events.length, 1);
  assert.equal(recordPaidUpsell({ globe }, extra).events.length, 0);
  assert.equal(recordPaidUpsell({ globe }, extra, { ...tx, processed_at: '2026-11-27T23:59:00Z' }).events.length, 0);
  assert.equal(recordPaidUpsell({ globe }, { ...extra, total_price: '100' }, tx).events.length, 0);
  assert.equal(recordPaidUpsell({ globe }, { ...extra, test: true }, tx).events.length, 0);
});

test('replay schedules one order and its later money icon; an earlier order only adds an icon on the payment day', () => {
  const o = { id: 's:1', ts: Date.parse(initial.processed_at) };
  const e = { id: 's:1:2', ts: Date.parse(tx.processed_at), order: o };
  assert.deepEqual(replayEvents([o], [e, e], o.ts - 1, e.ts + 1).map(x => [x.kind, x.ts]), [['order', o.ts], ['upsell', e.ts]]);
  assert.deepEqual(replayEvents([], [e], Date.parse('2026-11-28T00:00:00Z'), e.ts + 1).map(x => x.kind), ['upsell']);
  assert.deepEqual(replayEvents([], [e], 0, o.ts), []);
});

test('out-of-order successful upsell charges keep both real payment times without replaying the first checkout', () => {
  const baseline = recordPaidUpsell(null, initial);
  const latest = { ...extra, total_price: '150', line_items: [{ quantity: 3 }] };
  const history = recordPaidUpsell({ globe: baseline }, latest, { ...tx, id: 3, processed_at: '2026-11-28T00:02:00Z' });
  const delayed = recordPaidUpsell({ globe: history }, latest, tx);
  assert.deepEqual(delayed.events.map(e => e[0]).sort(), ['2', '3']);
  assert.equal(delayed.paid.at, Date.parse('2026-11-28T00:02:00Z'));
  assert.equal(recordPaidUpsell({ globe: delayed }, latest, { ...tx, id: 1, processed_at: initial.processed_at }).events.length, 2);
});

test('Postgres preserves and deduplicates history across old-worker imports and concurrent stale snapshots', async t => {
  const db = new PGlite(); t.after(() => db.close());
  await db.exec(`create table orders(id integer primary key, user_id uuid, raw jsonb);`);
  const sql = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261128200956_globe_paid_upsell_history.sql'), 'utf8');
  await db.exec(sql);
  const history = recordPaidUpsell({ globe: recordPaidUpsell(null, initial) }, extra, tx);
  await db.query('insert into orders values(1,null,$1)', [JSON.stringify({ globe: history, live: { lines: 2 } })]);
  await db.query('update orders set raw=$1 where id=1', [JSON.stringify({ updated_at: 'later', live: { lines: 2 }, revflow_paid_portion: { captured: 125 } })]);
  let row = (await db.query('select raw from orders')).rows[0].raw;
  assert.deepEqual(row.globe, history);
  assert.deepEqual(row.globe.paid.ups, { 2: 25 }, 'what the payment added survives an import that knows nothing of it');
  assert.equal(row.revflow_paid_portion.captured, 125);
  // Another writer did not see the first event: merging in the same row keeps both.
  await db.query('update orders set raw=$1 where id=1', [JSON.stringify({ globe: { events: [['3', history.events[0][1] + 1000], ['2', history.events[0][1] + 2000]] } })]);
  row = (await db.query('select raw from orders')).rows[0].raw;
  assert.deepEqual(row.globe.events, [['2', history.events[0][1]], ['3', history.events[0][1] + 1000]]);
  assert.deepEqual(row.globe.paid, history.paid);
  const bytes = (await db.query("select pg_column_size(raw->'globe') as bytes from orders")).rows[0].bytes;
  assert.ok(bytes < 500, `compact evidence: ${bytes} bytes for two upsells`);
  const functionInfo = (await db.query("select prosecdef, proconfig from pg_proc where proname='preserve_globe_payment_history'")).rows[0];
  assert.equal(functionInfo.prosecdef, false);
  assert.ok(functionInfo.proconfig.some(v => v.startsWith('search_path=')));
  // Hosted projects can apply explicit role grants through default privileges.
  await db.exec('create role anon; create role authenticated; grant execute on function public.preserve_globe_payment_history() to anon, authenticated;');
  await db.exec(fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261128204528_restrict_globe_history_function.sql'), 'utf8'));
  const grants = (await db.query("select has_function_privilege('anon', 'public.preserve_globe_payment_history()', 'EXECUTE') as anon, has_function_privilege('authenticated', 'public.preserve_globe_payment_history()', 'EXECUTE') as authenticated")).rows[0];
  assert.deepEqual(grants, { anon: false, authenticated: false });
  await db.exec("grant select, update on orders to authenticated; set role authenticated; update orders set raw='{\"live\":{\"lines\":3}}'; reset role;");
  assert.deepEqual((await db.query('select raw from orders')).rows[0].raw.globe.events, row.globe.events);
});

test('what each paid addition was worth travels with the basket; the stored events keep the shape the database accepts', () => {
  const paidAt = Date.parse(tx.processed_at);
  const base = recordPaidUpsell(null, initial);
  assert.equal(base.paid.ups, undefined, 'an order without additions carries nothing extra');
  // The charge names its amount in the order's currency: that is what was added (tax and shipping of the offer included).
  const charged = recordPaidUpsell({ globe: base }, extra, { ...tx, amount: '24.90', currency: 'eur' });
  assert.deepEqual(charged.events, [['2', paidAt]]);
  assert.deepEqual(charged.paid.ups, { 2: 24.9 });
  assert.deepEqual(upsellEvents(charged), [['2', paidAt, 24.9]]);
  // Paid in another currency: the growth of the basket, which is in the order's own.
  assert.deepEqual(recordPaidUpsell({ globe: base }, extra, { ...tx, amount: '610.00', currency: 'CZK' }).paid.ups, { 2: 25 });
  assert.deepEqual(recordPaidUpsell({ globe: base }, extra, tx).paid.ups, { 2: 25 });
  // A second offer adds to the first; a later confirmation of the same basket keeps both.
  const third = { ...extra, total_price: '140', line_items: [{ quantity: 1 }, { quantity: 1 }, { quantity: 1 }] };
  const twice = recordPaidUpsell({ globe: charged }, third, { ...tx, id: 3, amount: '15.00', currency: 'EUR', processed_at: '2026-11-28T00:03:00Z' });
  assert.deepEqual(twice.paid.ups, { 2: 24.9, 3: 15 });
  assert.equal(twice.paid.total, 140);
  const later = recordPaidUpsell({ globe: twice }, { ...third, updated_at: '2026-11-28T09:00:00Z' });
  assert.deepEqual(later.paid.ups, { 2: 24.9, 3: 15 }); assert.equal(later.events.length, 2);
  // An earlier charge delivered late is added to the basket that is already confirmed.
  const late = recordPaidUpsell({ globe: recordPaidUpsell({ globe: base }, third, { ...tx, id: 3, amount: '15.00', processed_at: '2026-11-28T00:03:00Z' }) }, third, { ...tx, amount: '24.90' });
  assert.deepEqual(late.paid.ups, { 2: 24.9, 3: 15 }); assert.equal(late.paid.at, Date.parse('2026-11-28T00:03:00Z'));
  // Whatever shape reaches the reader, an event leaves it as [id, time].
  assert.deepEqual(readUpsellHistory({ events: [['2', paidAt, 24.9], ['x'], ['3', paidAt + 1]] }).events, [['2', paidAt], ['3', paidAt + 1]]);
  assert.deepEqual(upsellEvents({ events: [['2', paidAt]], paid: { ups: { 2: 'abc' } } }), [['2', paidAt]]);
});
