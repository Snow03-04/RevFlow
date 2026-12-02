// Simulated account for the celebrations preview: three made-up stores, a day of orders that adds up
// to whatever total a scenario needs, and the messages the real globe receives from Realtime.
const ZONE = "Europe/Lisbon";
const params = new URLSearchParams(globalThis.location?.search ?? "");
const CITIES = [["Lisboa", "PT", 38.72, -9.14], ["Porto", "PT", 41.15, -8.61], ["Praha", "CZ", 50.08, 14.43], ["Brno", "CZ", 49.19, 16.61], ["Warszawa", "PL", 52.23, 21.01],
  ["Kraków", "PL", 50.06, 19.94], ["Helsinki", "FI", 60.17, 24.94], ["Paris", "FR", 48.86, 2.35], ["Lyon", "FR", 45.76, 4.84], ["Budapest", "HU", 47.5, 19.04],
  ["Wien", "AT", 48.21, 16.37], ["Berlin", "DE", 52.52, 13.4], ["München", "DE", 48.14, 11.58], ["Milano", "IT", 45.46, 9.19], ["Roma", "IT", 41.9, 12.5],
  ["Madrid", "ES", 40.42, -3.7], ["Bruxelles", "BE", 50.85, 4.35], ["Amsterdam", "NL", 52.37, 4.9], ["București", "RO", 44.43, 26.1], ["Stockholm", "SE", 59.33, 18.07]];
const PRODUCTS = ["Cesto de vime grande", "Colcha de linho", "Edredão de inverno", "Saco de praia entrançado", "Conjunto de toalhas", "Almofada bordada", "Manta de lã", "Cesto para roupa", "Tapete de algodão", "Capa de edredão"];
const STORES = [
  { key: "sim-norte", name: "Atelier Norte", cur: "EUR", home: "CZ", color: "#6cc4ff" },
  { key: "sim-sul", name: "Maison Sul", cur: "EUR", home: "FR", color: "#ff9a62" },
  { key: "sim-leste", name: "Casa Leste", cur: "EUR", home: "PL", color: "#b497ff" },
];
const round2 = (v) => Math.round(v * 100) / 100;
const pick = (list, r) => list[Math.floor(r() * list.length)];
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const ymdOf = (ms) => dayFmt.format(new Date(ms));
/** First instant of a calendar day in the simulated account's zone. */
function dayStart(ymd) {
  let t = Date.parse(ymd + "T00:00:00Z");
  for (let i = 0; i < 3; i++) {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(t));
    const get = (type) => Number(parts.find((p) => p.type === type).value);
    const local = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
    t -= local - Date.parse(ymd + "T00:00:00Z");
  }
  return t;
}
const shift = (ymd, days) => { const d = new Date(ymd + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };

let serial = 1000;
function order(r, ts, amount, storeIndex) {
  const store = STORES[storeIndex ?? Math.floor(r() * STORES.length)], city = pick(CITIES, r), id = ++serial;
  return { id: `${store.key}:${id}`, store: store.key, num: `#${id}`, ts, total: amount, cur: "EUR", amount, city: city[0], cc: city[1],
    lat: city[2] + (r() - 0.5) * 0.4, lng: city[3] + (r() - 0.5) * 0.6, title: pick(PRODUCTS, r), more: r() < 0.3 ? 1 : 0, paid: true, revision: ts, units: 1 + (r() < 0.3 ? 1 : 0), upsells: [] };
}
/** Orders between `from` and `to` that add up to exactly `total`. */
function dayOrders(seed, total, from, to) {
  const r = rng(seed), amounts = [];
  let left = total;
  while (left > 0.005) {
    const a = Math.min(left, round2(34 + r() * 118));
    amounts.push(left - a < 12 ? round2(left) : a);
    left = left - a < 12 ? 0 : round2(left - a);
  }
  const span = Math.max(60_000, to - from);
  return amounts.map((amount, i) => order(r, Math.round(from + span * ((i + r() * 0.8) / amounts.length)), amount)).sort((a, b) => a.ts - b.ts);
}

/** Some of a day's orders also took a post-purchase offer a few minutes later. Their total already includes it,
 * so a day still adds up to exactly what its scenario asked for. */
function withUpsells(list, seed, until = Infinity) {
  const r = rng(seed), events = [];
  for (const o of list) {
    if (r() > 0.22) continue;
    const extra = Math.min(round2(9 + r() * 26), round2(o.amount * 0.4)), at = o.ts + Math.round((1 + r() * 5) * 60_000), tx = `tx${o.num.slice(1)}`;
    if (at > until) continue;
    o.units += 1; o.more += 1; o.revision = at; o.upsells = [[tx, at, extra]];
    events.push({ id: `${o.id}:${tx}`, ts: at, order: { ...o } });
  }
  return events;
}

export function createSim() {
  const listeners = new Set();
  let run = 0, orders = [], upsells = [], reportLag = 0;
  const today = () => ymdOf(Date.now());
  const emit = (message) => { for (const fn of listeners) fn(message); };
  const sum = (list) => round2(list.reduce((a, o) => a + o.amount, 0));

  function reset(total) {
    run++;
    const start = dayStart(today());
    orders = total > 0 ? dayOrders(1000 + run * 7 + Math.round(total), total, start + 20 * 60_000, Math.max(start + 40 * 60_000, Date.now() - 90_000)) : [];
    upsells = params.has("noupsell") ? [] : withUpsells(orders, 500 + run, Date.now() - 60_000);
  }
  function prevPace(seed, total) {
    const r = rng(seed), list = [];
    for (const o of dayOrders(seed, total, 0, 86_400_000 - 60_000)) list.push([Math.round(o.ts / 1000), o.amount, Math.floor(r() * STORES.length)]);
    return list;
  }
  function week(day) {
    const out = {};
    for (let i = 1; i <= 7; i++) {
      const r = rng(900 + i * 31 + Number(day.slice(8)));
      out[shift(day, -i)] = Object.fromEntries(STORES.map((s) => [s.key, { n: 14 + Math.floor(r() * 30), amount: round2(900 + r() * 3200) }]));
    }
    return out;
  }
  /** What Shopify's report would say now: every order older than the simulated report delay. */
  function sales(day = today(), list = orders, at = Date.now()) {
    const daily = { [day]: {} };
    for (const s of STORES) daily[day][s.key] = { amount: 0, n: 0 };
    for (const o of list) if (o.ts <= at - reportLag) { const b = daily[day][o.store]; b.amount = round2(b.amount + o.amount); b.n++; }
    return { day, at, currency: "EUR", timeZone: ZONE, unavailable: [], daily };
  }
  function state() {
    const day = today(), start = dayStart(day);
    const ads = { at: Date.now(), updated: Date.now() - 7 * 60_000, today: Object.fromEntries(STORES.map((s, i) => [s.key, { amount: round2(sum(orders.filter((o) => o.store === s.key)) / (3.4 + i * 0.6)), google: 0, meta: 0 }])) };
    return { now: Date.now(), day, start, end: dayStart(shift(day, 1)), timeZone: ZONE, currency: "EUR", stores: STORES, orders: orders.map((o) => ({ ...o })), upsells: upsells.map((u) => ({ ...u })),
      prev: prevPace(77 + Number(day.slice(8)), 4380), week: week(day), ads, sales: sales(), topic: "sim" };
  }
  /** A past day as it ended, for the replay. Its total comes from the scenario chosen in the preview. */
  function pastDay(ymd, total) {
    const start = dayStart(ymd), end = dayStart(shift(ymd, 1));
    const list = dayOrders(Number(ymd.replace(/-/g, "")) % 100000 + Math.round(total), total, start + 7 * 3600_000, end - 40 * 60_000);
    const extra = withUpsells(list, 300 + Number(ymd.slice(8)), end - 60_000);
    return { now: Date.now(), day: ymd, start, end, timeZone: ZONE, currency: "EUR", stores: STORES, orders: list, upsells: extra,
      prev: prevPace(55 + Number(ymd.slice(8)), 3900), week: week(ymd), ads: { at: Date.now(), updated: 0, today: Object.fromEntries(STORES.map((s) => [s.key, { amount: round2(total / 11), google: 0, meta: 0 }])) },
      sales: sales(ymd, list, end) };
  }
  return {
    stores: STORES, timeZone: ZONE,
    reset, state, sales: () => sales(), pastDay,
    get total() { return sum(orders); },
    set reportLag(ms) { reportLag = ms; },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    /** A new order, as the webhook would announce it. */
    push(amount, storeIndex) {
      const r = rng(Date.now() % 2147483647), o = order(r, Date.now(), round2(amount), storeIndex);
      orders.push(o);
      emit({ t: "order", o: { ...o } });
      return o;
    },
    /** A paid AfterSell on the most recent order: same order, more items, a confirmed extra payment. */
    upsell(extra = 19.9) {
      const o = orders[orders.length - 1];
      if (!o) return null;
      const at = Date.now(), tx = `tx${at}`;
      o.total = o.amount = round2(o.amount + extra); o.units = (o.units || 1) + 1; o.more += 1; o.revision = at; o.upsells = [...(o.upsells || []), [tx, at, extra]];
      upsells.push({ id: `${o.id}:${tx}`, ts: at, order: { ...o } });
      emit({ t: "update", o: { ...o } });
      return o;
    },
    cancelLast() { const o = orders.pop(); if (o) emit({ t: "cancel", id: o.id }); },
  };
}
