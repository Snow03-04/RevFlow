require('../scripts/register-ts.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const { ymdInTz, zonedRangeUtc } = require('../src/lib/date.ts');

test('Historical dates retain local midnight and DST across interleaved store timezones', () => {
  const zones = ['Europe/Lisbon', 'Europe/Bucharest', 'Europe/Budapest', 'Europe/Belgrade', 'America/New_York', 'UTC'];
  const native = new Map(zones.map(timeZone => [timeZone, new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  })]));
  // Include both Lisbon DST transitions, not just today's UTC offset.
  for (const start of ['2026-03-28T22:30:00Z', '2026-10-24T22:30:00Z']) {
    for (let i = 0; i < 200; i++) {
      const date = new Date(Date.parse(start) + i * 30 * 60000);
      for (const zone of zones) assert.equal(ymdInTz(date, zone), native.get(zone).format(date));
    }
  }
  assert.deepEqual(zonedRangeUtc({ from: '2026-03-29', to: '2026-03-29' }, 'Europe/Lisbon'), {
    startUtc: '2026-03-29T00:00:00.000Z', endUtc: '2026-03-29T23:00:00.000Z',
  });
  assert.deepEqual(zonedRangeUtc({ from: '2026-10-25', to: '2026-10-25' }, 'Europe/Lisbon'), {
    startUtc: '2026-10-24T23:00:00.000Z', endUtc: '2026-10-26T00:00:00.000Z',
  });
});

test('Invalid timezone and date still fail instead of reusing another account timezone', () => {
  assert.throws(() => ymdInTz(new Date(), 'Not/AZone'), RangeError);
  assert.throws(() => ymdInTz(new Date(NaN), 'Europe/Lisbon'), RangeError);
  assert.equal(ymdInTz(new Date('2026-07-01T23:30:00Z'), 'Europe/Lisbon'), '2026-07-02');
  assert.equal(ymdInTz(new Date('2026-07-01T23:30:00Z'), 'UTC'), '2026-07-01');
});
