// Live globe controller: turns the account's state (today's orders, yesterday's pace, ad spend)
// and its Realtime messages into the globe, the rolling revenue counter and the order list.
//
// Framework-free on purpose: it owns a shadow root, so the 3D canvas, its animation loop and its
// styles are isolated from the React app around it. `mountGlobe` returns the function that tears
// everything down again.
import { replayEvents } from "@/lib/live/replay-events";
import { createRevenueMilestoneTracker, revenueMilestoneScope, revenueMilestone, nextRevenueScene } from "@/lib/revenue-milestones";
import { createRevenueStage } from "@/components/celebrations/revenue-stage";
import { REVENUE_SOUND_EVENT, revenueCelebrationDuration } from "@/components/celebrations/revenue-audio";
import { createPresentationHold } from "@/lib/live/presentation-hold";
import { createPaidUpsellTracker, paidUpsellSummary } from "@/lib/live/paid-upsell";
import { liveSalesTotals, globeRevenueParts } from "@/lib/live/sales";
import { createGlobe } from "./scene";
import { Odometer, tween } from "./odometer";
import { drawPace, totalAt } from "./pace";
import { Sound } from "./sound";
import { MARKUP } from "./markup";
import { STYLES } from "./styles";
import { shopifyBadge, markPaidUpsell } from "./order-badges";
import { protectGlobeFigures } from "./privacy";
import { privateGlobe } from "@/lib/appearance";
import { paintAdSpend } from "./ad-spend";
import { activeGlobeStores } from "@/lib/live/globe-activity";
import { dormantSalesGaps } from "@/lib/live/admin-feed";
import codes from "./world-codes.json";

const GW = 1080, GH = 540, NB = " ";
// Ad spend, and a safety net for a missed push. Each read is a server function call, and new orders
// already arrive by push, so an open globe asks rarely.
const STATE_EVERY = 600_000;
const SYMBOL = { EUR: "€", USD: "$", GBP: "£", CAD: "$", AUD: "$", CZK: "Kč", PLN: "zł", HUF: "Ft", SEK: "kr", DKK: "kr", NOK: "kr", RON: "lei", CHF: "CHF" };
const AFTER = new Set(["CZK", "PLN", "HUF", "SEK", "DKK", "NOK", "RON", "CHF"]);
// Where an order without coordinates is drawn: the middle of its country.
const CENTER = { FI: [62.2, 25.7], CZ: [49.8, 15.5], SK: [48.7, 19.5], FR: [46.6, 2.5], PL: [52, 19.4], DE: [51, 10.3], AT: [47.6, 14.1], BE: [50.6, 4.6], NL: [52.2, 5.5],
  LU: [49.8, 6.1], CH: [46.8, 8.2], IT: [42.8, 12.5], ES: [40.2, -3.6], PT: [39.6, -8], GB: [53, -1.8], IE: [53.2, -8], DK: [56, 9.6], SE: [60.5, 15.5], NO: [61, 9],
  EE: [58.7, 25.5], LV: [56.9, 24.9], LT: [55.3, 24], HU: [47.2, 19.4], RO: [45.9, 25], BG: [42.7, 25.3], HR: [45.4, 16.2], SI: [46.1, 14.8], GR: [39.2, 22.3],
  US: [39.5, -98.5], CA: [56, -100], AU: [-25, 134], BR: [-10, -52], MX: [23.5, -102] };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const group = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, NB);
const dec2 = (v) => v.toFixed(2).replace(".", ",");
const sym = (c) => SYMBOL[c] || c || "";
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
const regions = (() => { try { return new Intl.DisplayNames(["pt-PT"], { type: "region" }); } catch { return null; } })();
const country = (cc) => { try { return (cc && regions?.of(cc)) || cc || ""; } catch { return cc || ""; } };
const ago = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 8) return "agora mesmo";
  if (s < 60) return `há ${s}${NB}s`;
  if (s < 3600) return `há ${Math.floor(s / 60)}${NB}min`;
  return `há ${Math.floor(s / 3600)}${NB}h`;
};
// Calendar days (yyyy-mm-dd) are handled at noon UTC, so no timezone can move them.
const noon = (ymd) => new Date(ymd + "T12:00:00Z");
const shiftDay = (ymd, days) => { const d = noon(ymd); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
const dayShort = (ymd) => `${ymd.slice(8)}/${ymd.slice(5, 7)}`;
/** "12 de novembro", with the year when it is not `ref`'s. */
const dayLong = (ymd, ref) => {
  try { return new Intl.DateTimeFormat("pt-PT", { timeZone: "UTC", day: "numeric", month: "long", ...(ymd.slice(0, 4) !== ref.slice(0, 4) ? { year: "numeric" } : {}) }).format(noon(ymd)); }
  catch { return `${dayShort(ymd)}/${ymd.slice(0, 4)}`; }
};
const weekday = (ymd) => { try { return new Intl.DateTimeFormat("pt-PT", { timeZone: "UTC", weekday: "short" }).format(noon(ymd)).replace(".", ""); } catch { return ""; } };
const stubGlobe = { strike: () => sleep(500), upsell() {}, setMarkers() {}, addMarker() {}, removeMarker() {}, setHeat() {}, celebrate() {}, setHome() {}, look() {}, dolly() {}, disc: () => null, destroy() {}, software: false };
// The sale is heard and seen before its sequence takes the screen.
const SCENE_AFTER_SALE = 950;

/**
 * @param {HTMLElement} host element that receives the shadow root
 * @param {{ loadState: () => Promise<any>, loadDay?: (day: string) => Promise<any>, loadSales?: (signal: AbortSignal) => Promise<any>, loadPacing?: (signal: AbortSignal) => Promise<any>, loadActivity?: (signal: AbortSignal) => Promise<any>, subscribe: (topic: string, onMessage: (m: any) => void, onStatus: (live: boolean) => void) => () => void, initialStore?: string | null, debug?: (handle: any) => void , celebrationPreview?: boolean }} io
 *   `debug` receives a handle on the view for the isolated preview and for tests; the app does not pass it.
 *   `celebrationPreview` (an administrator's choice in Settings) adds a button that plays the milestone celebrations on demand.
 *   `loadDay` reads a past day (yyyy-mm-dd) as it ended, in the shape `loadState` answers with.
 * @returns {() => void} dispose
 */
export function mountGlobe(host, { loadState, loadDay, loadPacing, loadSales, loadActivity, subscribe, initialStore, debug, celebrationPreview = false }) {
  const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
  root.innerHTML = `<style>${STYLES}</style>${MARKUP}`;
  const $ = (s) => root.querySelector(s);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const wrap = $(".gw");
  const embedded = host.dataset?.adminGlobe === "true";
  const storePreference = embedded ? "revflow.admin.globe.store" : "revflow.globe.store";
  if (embedded) {
    $(".brand").href = "/admin";
    $(".brand").title = "Voltar à classificação";
    $(".brand em").textContent = "Globo Priv";
  }

  let dead = false;
  const cleanups = [];
  const on = (target, type, fn, opts) => { target.addEventListener(type, fn, opts); cleanups.push(() => target.removeEventListener(type, fn, opts)); };
  const every = (fn, ms) => { const id = setInterval(fn, ms); cleanups.push(() => clearInterval(id)); };

  // ---------------------------------------------------------------- formats (currency and timezone come with the state)
  let cur = "EUR", hmsFmt = null, dayFmt = null;
  const setZone = (timeZone) => {
    const zone = (() => { try { new Intl.DateTimeFormat("en-GB", { timeZone }); return timeZone; } catch { return "UTC"; } })();
    hmsFmt = new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
    dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" });
  };
  setZone("UTC");
  const money0 = (v, c = cur) => (AFTER.has(c) ? `${group(v)}${NB}${sym(c)}` : `${sym(c)}${group(v)}`);
  const money2 = (v, c) => (AFTER.has(c) ? `${group(v)}${NB}${sym(c)}` : `${sym(c)}${v.toFixed(2).replace(".", ",")}`);
  const secOfDay = (ms) => { const [h, m, s] = hmsFmt.format(new Date(ms)).split(":").map(Number); return h * 3600 + m * 60 + s; };

  // ---------------------------------------------------------------- state
  const S = {
    activity: null, sourceMap: {},
    sales: null, upsells: new Map(), stores: [], byKey: {}, orders: new Map(), shown: new Set(), prev: [], ads: { at: 0, updated: 0, today: {} }, week: {},
    filter: initialStore || localStorage.getItem(storePreference) || "all", mode: "live", vnow: null, skew: 0, day: "", ready: false, live: false, passed: "", topic: "", milestoneAccount: "", timeZone: "UTC",
  };
  const paidUpsells = createPaidUpsellTracker();
  let adPacing = null;
  function paintSpend() {
    paintAdSpend(root, { report: adPacing, store: S.filter, day: S.day, replaying: !!away || S.mode !== "live",
      privateNumbers: privateGlobe() || wrap.classList.contains("nofig"), formatMoney: money0 });
  }
  // Set while a past day is on screen (see "replaying a day"): that day's name and the live picture it replaced.
  let away = null;
  const now = () => Date.now() + S.skew;
  const viewNow = () => S.vnow ?? now();
  const inFilter = (o) => S.filter === "all" || o.store === S.filter;
  const accent = () => (S.filter === "all" ? "#a9d9f9" : S.byKey[S.filter]?.color || "#a9d9f9");

  // ---------------------------------------------------------------- AfterSell: paid post-purchase offers
  // While a day replays, an offer only counts once the day's clock has reached its payment.
  const upsellClock = () => (S.mode === "replay" ? S.vnow ?? -Infinity : Infinity);
  /** The day's payments by order, for a pass over many orders. */
  function upsellsByOrder() {
    const index = new Map();
    for (const e of S.upsells.values()) { const list = index.get(e.order.id); if (list) list.push(e); else index.set(e.order.id, [e]); }
    return index;
  }
  /** An order's paid offers up to `at`: how many, and what they added in the display currency (null when it was not recorded). */
  function upsellOf(o, at = upsellClock(), index = null) {
    const u = paidUpsellSummary(o, index ? index.get(o.id) || [] : S.upsells.values(), at);
    const rate = o.total > 0 ? o.amount / o.total : 1;
    return { count: u.count, extra: u.extra == null ? null : u.extra * rate, last: u.last == null ? null : u.last * rate };
  }
  const upsellTitle = (u) => (u.count > 1 ? `AfterSell: ${u.count} ofertas pagas` : "AfterSell: oferta paga depois da compra") + (u.extra == null || numbersHidden() ? "" : ` · +${money2(u.extra, cur)}`);
  /** Under the number of orders: how many of them took an offer and what the offers added. Hidden on a day without any. */
  function paintUpsells() {
    const line = $("#k-upsell"), at = upsellClock(), index = upsellsByOrder();
    let n = 0, amount = 0, known = true, total = 0;
    const add = (o) => { const u = upsellOf(o, at, index); if (!u.count) return; n++; if (u.extra == null) known = false; else amount += u.extra; };
    for (const o of S.orders.values()) if (S.shown.has(o.id) && inFilter(o) && !o.id.startsWith("test:")) { total++; add(o); }
    // a payment today on an order placed before midnight
    for (const [id, events] of index) if (!S.orders.has(id) && inFilter(events[0].order)) add(events[0].order);
    line.hidden = !n;
    if (!n) { line.textContent = ""; line.removeAttribute("title"); return; }
    const share = total ? Math.round((n / total) * 100) : 0;
    line.title = privateGlobe() ? "Encomendas com uma oferta AfterSell paga" : `${n} de ${total} encomendas pagaram uma oferta AfterSell (${share}${NB}%)`;
    line.innerHTML = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.6 6.4 6 3l3.4 3.4M2.6 10 6 6.6 9.4 10"/></svg>';
    line.append("AfterSell ", el("span", "fig", String(n)));
    if (known && amount > 0) line.append(el("em", "", "·"), el("span", "fig", "+" + money0(amount)));
  }

  let grid = null;
  function centerOf(cc) {
    if (CENTER[cc]) return CENTER[cc];
    const idx = codes.indexOf(cc);
    if (idx > 0 && grid) {
      let x = 0, y = 0, z = 0;
      for (let gy = 0; gy < GH; gy += 2) {
        const lat = (90 - ((gy + 0.5) / GH) * 180) * (Math.PI / 180), c = Math.cos(lat);
        for (let gx = 0; gx < GW; gx += 2) if (grid[gy * GW + gx] === idx) { const lng = (((gx + 0.5) / GW) * 360 - 180) * (Math.PI / 180); x += c * c * Math.sin(lng); y += c * Math.sin(lat); z += c * c * Math.cos(lng); }
      }
      if (x || y || z) { const r = Math.hypot(x, y, z); return (CENTER[cc] = [Math.asin(y / r) * (180 / Math.PI), Math.atan2(x, z) * (180 / Math.PI)]); }
    }
    return (CENTER[cc] = [48, 10]);
  }
  function geo(o) {
    if (o.lat != null && o.lng != null) return [o.lat, o.lng];
    const [la, lo] = centerOf(o.cc || S.byKey[o.store]?.home || "DE"), h = hash(o.id);
    return [la + ((h % 1000) / 1000 - 0.5) * 1.5, lo + (((h >>> 10) % 1000) / 1000 - 0.5) * 2.4];
  }

  const numbersHidden = () => privateGlobe() || wrap.classList.contains("nofig");
  const sound = new Sound(numbersHidden);
  const odo = new Odometer($("#odo"));
  let globe = stubGlobe;
  let milestoneStorage;
  try { milestoneStorage = window.localStorage; } catch { /* Memory-only if storage is blocked. */ }
  const liveMilestones = createRevenueMilestoneTracker(milestoneStorage);
  let replayMilestones = createRevenueMilestoneTracker();
  let milestoneView = "", previousRevenue = null;
  // While a 5 000 / 10 000 / 20 000 sequence plays, the money figures stay on the picture from
  // before the sale that crossed it. Orders keep arriving and being counted underneath.
  const hold = createPresentationHold();
  let lastPicture = null, preparedScene = 0;
  const onScreen = (e) => e.getClientRects().length > 0;
  const celebrationHost = {
    root: wrap,
    // Only what is on screen: panels the privacy setting removed are never touched, so never brought back.
    panels: () => [...root.querySelectorAll("header .brand, header .top, .hero, .kpis .card, .week, .pace, .right, #chips, #ad-progress")].filter(onScreen),
    globe: { look: (v) => globe.look(v), dolly: (v) => globe.dolly(v), disc: () => globe.disc() || { x: innerWidth / 2, y: innerHeight / 2, r: Math.min(innerWidth, innerHeight) * 0.3 } },
  };
  // A celebration asked for from the preview button: `waiting` while its scene is being built, `playing` until it ends.
  const demo = { waiting: false, playing: false };
  const revenueStage = createRevenueStage(wrap, {
    privateNumbers: numbersHidden,
    onStart: (milestone, color) => {
      if (demo.waiting) { demo.waiting = false; notice(""); }
      if (!milestone.scene && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) globe.celebrate(color);
    },
    // Ended, cancelled or failed: back to the real total, and the sales that waited land now.
    onSettle: () => queueMicrotask(() => { if (dead) return; if (!revenueStage.busy) { if (demo.waiting) notice(""); demo.waiting = demo.playing = false; } if (hold.release()) refresh(); pump(); }),
    lite: () => !!globe.software,
    host: celebrationHost,
  });
  cleanups.push(() => revenueStage.destroy());

  // ---------------------------------------------------------------- sums
  function compute() {
    const list = [...S.orders.values()].filter((o) => S.shown.has(o.id) && inFilter(o));
    const keys = S.filter === "all" ? S.stores.map((s) => s.key) : [S.filter];
    const ads = keys.reduce((a, k) => a + (S.ads.today?.[k]?.amount || 0), 0);
    const sec = secOfDay(viewNow());
    const si = S.stores.findIndex((s) => s.key === S.filter);
    const prev = S.prev.filter((p) => S.filter === "all" || p[2] === si);
    const prevNow = totalAt(prev, sec), prevTotal = prev.reduce((a, p) => a + p[1], 0);
    let byStore = {}; const byCc = {};
    for (const o of S.orders.values()) {
      if (!S.shown.has(o.id)) continue;
      const b = (byStore[o.store] ??= { rev: 0, n: 0 }); b.rev += o.amount; b.n++;
      if (inFilter(o)) byCc[o.cc || "?"] = (byCc[o.cc || "?"] || 0) + 1;
    }
    // Sales on screen that Shopify's report has not counted yet (see liveSalesTotals).
    const landed = {};
    if (S.mode === "live" && S.sales) {
      for (const o of S.orders.values()) if (S.shown.has(o.id) && !o.id.startsWith("test:") && dayFmt.format(new Date(o.ts)) === S.day) (landed[o.sourceStore ?? o.store] ??= []).push([o.ts, o.amount]);
      for (const list of Object.values(landed)) list.sort((a, b) => a[0] - b[0]);
    }
    const totals = liveSalesTotals(byStore, S.mode === "live" ? S.sales : null, S.day, keys, landed);
    byStore = totals.byStore;
    const rev = totals.revenue, n = totals.orders;
    return { list, rev, keys, n, ads, roas: ads > 0 ? rev / ads : null, aov: n ? rev / n : null, sec, prev, prevNow, prevTotal, byStore, byCc,
      last: list.reduce((a, o) => Math.max(a, o.ts), 0) };
  }

  // ---------------------------------------------------------------- drawing
  const paceTip = { v: 0, raf: 0 };
  const drawChart = (c, tip) => drawPace($("#pace"), { today: c.list.map((o) => [secOfDay(o.ts), o.amount]), prev: c.prev, nowSec: c.sec, tip, color: "#ffffff" });

  function refresh({ instant = false } = {}) {
    if (!S.ready || dead) return;
    if (buildChips()) { renderList(); syncMarkers(); }
    const real = compute(), keys = real.keys;
    observeMilestones(real);
    // During a sequence the money figures show the picture from before its sale; counts and the list stay live.
    const c = hold.shown(real);
    if (!hold.active) lastPicture = { rev: real.rev, byStore: real.byStore, roas: real.roas, aov: real.aov };
    const st = S.byKey[S.filter];
    $("#hero-store").textContent = st ? st.name : "Todas as lojas";
    $("#hero-store").classList.toggle("sn", !!st);
    const revenueParts = globeRevenueParts(c.rev, cur);
    odo.set(revenueParts.whole, { instant });
    $("#odo-cents").textContent = revenueParts.fraction;
    $("#odo-sign").textContent = revenueParts.sign;
    $("#sales-source").textContent = S.mode !== "live" ? "Repetição das encomendas" : !S.sales || c.keys.some(key => S.sales.unavailable.includes(key))
      ? "Vendas Shopify por confirmar" : `Vendas Shopify · 00:00 ${S.sales.timeZone}`;
    tween($("#k-orders"), c.n, (v) => group(v));
    tween($("#k-ads"), c.ads, (v) => money0(v));
    const roas = $("#k-roas");
    if (c.roas == null) { roas.textContent = "–"; roas._v = undefined; } else tween(roas, c.roas, dec2);
    const aov = $("#k-aov");
    if (c.aov == null) { aov.textContent = "–"; aov._v = undefined; } else tween(aov, c.aov, (v) => money0(v));
    paintSubs(c);
    paintSpend();
    paintUpsells();

    // pace against the day before (yesterday, or the eve of the day being replayed)
    const pct = $("#pace-pct"), eve = away ? "a véspera" : "ontem";
    pct.className = "";
    if (!c.prev.length) pct.textContent = away ? "sem dados da véspera" : "sem dados de ontem";
    else if (c.prevNow <= 0) pct.textContent = c.rev > 0 ? `${eve} a esta hora ainda estava a zero` : `${eve} a esta hora também a zero`;
    else {
      const p = Math.round((c.rev / c.prevNow - 1) * 100);
      pct.className = p >= 0 ? "up" : "down";
      pct.textContent = "";
      pct.append(el("strong", "fig", `${p >= 0 ? "+" : "−"}${Math.abs(p)}${NB}%`), ` vs. ${eve} a esta hora`);
    }
    const prevEnd = $("#pace-prev");
    prevEnd.textContent = c.prev.length ? `${eve} acabou em ` : eve;
    if (c.prev.length) prevEnd.append(el("span", "fig", money0(c.prevTotal)));
    cancelAnimationFrame(paceTip.raf);
    if (instant || document.hidden || Math.abs(paceTip.v - c.rev) < 0.5) { paceTip.v = c.rev; drawChart(c, c.rev); }
    else {
      const from = paceTip.v, t0 = performance.now();
      const tick = (t) => { if (dead) return; const u = Math.min(1, (t - t0) / 900), e = 1 - Math.pow(1 - u, 3); paceTip.v = from + (c.rev - from) * e; drawChart(c, paceTip.v); if (u < 1) paceTip.raf = requestAnimationFrame(tick); };
      paceTip.raf = requestAnimationFrame(tick);
    }

    // stores
    const all = { rev: 0, n: 0 };
    for (const b of Object.values(c.byStore)) { all.rev += b.rev; all.n += b.n; }
    for (const chip of $("#chips").children) {
      const k = chip.dataset.k, b = k === "all" ? all : c.byStore[k] || { rev: 0, n: 0 };
      chip.classList.toggle("on", k === S.filter);
      chip.classList.toggle("zero", !b.n);
      tween(chip.querySelector("b"), b.rev, (v) => money0(v), { ms: 700 });
      chip.querySelector("em").textContent = String(b.n);
    }

    // the seven days up to the one on screen (six stored days + this one so far); a bar replays its day
    const wk = $("#week");
    const days = [];
    for (let i = 6; i >= 1; i--) {
      const ymd = shiftDay(S.day, -i), per = S.week[ymd] || {};
      days.push({ ymd, amount: keys.reduce((a, k) => a + (per[k]?.amount || 0), 0), n: keys.reduce((a, k) => a + (per[k]?.n || 0), 0), label: "DSTQQSS"[noon(ymd).getUTCDay()] });
    }
    days.push({ ymd: S.day, amount: c.rev, n: c.n, label: away ? dayShort(S.day) : "hoje", today: true });
    const top7 = Math.max(1, ...days.map((d) => d.amount));
    if (wk.children.length !== days.length) {
      wk.textContent = "";
      for (const d of days) { const b = el("div", "bar" + (d.today ? " today" : "")); b.append(el("i"), el("span", "", d.label)); b.onclick = () => startReplay(b.dataset.ymd); wk.append(b); }
    }
    days.forEach((d, i) => {
      const b = wk.children[i];
      b.dataset.ymd = d.ymd;
      b.style.setProperty("--c", accent()); b.firstChild.style.height = `${Math.max(2, (d.amount / top7) * 100)}%`; b.lastChild.textContent = d.label;
      b.title = privateGlobe() ? `${dayShort(d.ymd)} · clica para repetir este dia`
        : `${dayShort(d.ymd)} · ${money0(d.amount)} · ${d.n} encomendas · clica para repetir este dia`;
    });
    const past = days.filter((d) => !d.today && (d.amount > 0 || d.n > 0));
    const avg = $("#week-avg");
    avg.textContent = "";
    if (past.length) avg.append("média ", el("span", "fig", money0(past.reduce((a, d) => a + d.amount, 0) / past.length)), "/dia");

    // countries
    const flags = $("#flags");
    flags.textContent = "";
    const top = Object.entries(c.byCc).filter(([cc]) => cc !== "?").sort((a, b) => b[1] - a[1]);
    for (const [cc, n] of top.slice(0, 5)) { const s = el("span"); s.title = country(cc); s.append(flagImg(cc), el("span", "fig", String(n))); flags.append(s); }
    const max = top[0]?.[1] || 1;
    globe.setHeat(Object.fromEntries(top.map(([cc, n]) => [cc, 0.4 + 0.6 * (n / max)])), accent());
    const empty = $("#empty");
    empty.hidden = S.mode === "replay" || c.n > 0 || !!$("#orders").querySelector("li:not(.up-warm)");
    if (!empty.hidden && !S.stores.length) empty.textContent = "Ainda não tens nenhuma loja ligada. Liga uma em Connections e as encomendas caem aqui.";
  }
  function paintSubs(c = compute()) {
    const a = S.ads;
    $("#k-ads-sub").textContent = away ? "o dia inteiro" : a.updated ? `atualizado ${ago(now() - a.updated)}` : " ";
    $("#k-last").textContent = c.last ? `última ${ago(viewNow() - c.last)}` : " ";
  }

  function flagImg(cc) {
    const i = el("img", "flag");
    i.alt = ""; i.loading = "lazy"; i.decoding = "async";
    i.src = `/globe/flags/${String(cc || "xx").toLowerCase()}.svg`;
    i.onerror = () => { i.style.visibility = "hidden"; };
    return i;
  }
  const shortNum = (o) => { const m = /(\d+)\s*$/.exec(o.num || ""); return m ? "#" + m[1] : o.num || "#"; };
  const rowOf = (id) => $("#orders").querySelector(`[data-id="${CSS.escape(id)}"]`);

  /** `upsell`: mark it even before its payment is in the day's record; `upsellAt`: the instant its offers are counted at. */
  function rowEl(o, { fresh = false, test = false, upsell = false, upsellAt } = {}) {
    const st = S.byKey[o.store];
    const li = el("li", "row" + (fresh ? " fresh" : ""));
    li.dataset.id = o.id;
    li.style.setProperty("--c", st.color);
    const badge = shopifyBadge();
    const l1 = el("div", "l1");
    l1.append(el("b", "num", shortNum(o)));
    if (test) l1.append(el("span", "tag", "ENSAIO"));
    l1.append(flagImg(o.cc), el("span", "where", o.city || country(o.cc)));
    const a = el("span", "ago", ago(viewNow() - o.ts));
    a.dataset.ts = o.ts;
    l1.append(a);
    const l2 = el("div", "l2");
    l2.append(o.title ? document.createTextNode(o.title + (o.more ? ` +${o.more}` : "")) : el("span", "sn", st.name));
    if (o.cur && o.cur !== cur) l2.append(" · ", el("span", "fig", money2(o.total, o.cur)));
    li.append(badge, l1, l2, el("span", "amt", money0(o.amount)));
    const up = upsellOf(o, upsellAt);
    if (upsell || up.count) markUpsell(li, up);
    return li;
  }
  function markUpsell(li, up, fresh = false) {
    markPaidUpsell(li, { count: Math.max(1, up.count), amount: up.extra == null ? "" : "+" + money0(up.extra), title: upsellTitle(up), fresh });
  }
  function renderList() {
    const ul = $("#orders");
    ul.textContent = "";
    const list = [...S.orders.values()].filter((o) => S.shown.has(o.id) && inFilter(o)).sort((a, b) => b.ts - a.ts).slice(0, 60);
    for (const o of list) ul.append(rowEl(o));
  }
  function addRow(o, opts) {
    const ul = $("#orders");
    rowOf(o.id)?.remove();
    const li = rowEl(o, opts);
    ul.prepend(li);
    ul.scrollTop = 0;
    while (ul.children.length > 60) ul.lastChild.remove();
    $("#empty").hidden = true;
    return li;
  }
  function dropRow(id) {
    const li = rowOf(id);
    if (!li) return;
    li.classList.add("out");
    setTimeout(() => li.remove(), 520);
  }

  /** `up`: the order's point wears the AfterSell orbit. */
  const markerOf = (o, at, index) => { const [lat, lng] = geo(o); return { id: o.id, lat, lng, color: S.byKey[o.store].color, eur: o.amount, dim: !inFilter(o), up: upsellOf(o, at, index).count > 0 }; };
  function syncMarkers(opts) {
    const list = [...S.orders.values()].filter((o) => S.shown.has(o.id)), at = upsellClock(), index = upsellsByOrder();
    globe.setMarkers(list.map((o) => markerOf(o, at, index)), opts);
    const mine = list.filter(inFilter).map(geo);
    if (mine.length) {
      const la = mine.reduce((a, p) => a + p[0], 0) / mine.length, lo = mine.reduce((a, p) => a + p[1], 0) / mine.length;
      globe.setHome(clamp(la - 15, -30, 46), lo);
    } else if (S.byKey[S.filter]?.home) { const h = centerOf(S.byKey[S.filter].home); globe.setHome(clamp(h[0] - 15, -30, 46), h[1]); }
    else globe.setHome(34, 14);
  }

  let chipsSignature = "";
  const visibleStores = () => activeGlobeStores(S.stores, S.activity, S.sourceMap, S.orders.values(), now(), !!away || S.mode !== "live");
  function buildChips() {
    const nav = $("#chips");
    const visible = visibleStores();
    const reset = S.filter !== "all" && (S.activity !== null || S.mode !== "live" || away) && !visible.some(s => s.key === S.filter);
    if (reset) { S.filter = "all"; localStorage.setItem(storePreference, "all"); }
    const signature = JSON.stringify(visible.map(s => [s.key, s.name]));
    if (signature === chipsSignature) return reset;
    chipsSignature = signature;
    nav.textContent = "";
    visible.forEach((s, i) => { s.index = i; });
    for (const s of [{ key: "all", name: "Todas", color: "#a9d9f9" }, ...visible]) {
      const b = el("button", "chip");
      b.type = "button"; b.dataset.k = s.key; b.style.setProperty("--c", s.color);
      b.title = s.key === "all" ? "Todas as lojas (0)" : s.index < 9 ? `Só esta loja (${s.index + 1})` : "Só esta loja";
      b.append(el("i"), el("span", s.key === "all" ? "n" : "n sn", s.name), el("b", "", money0(0)), el("em", "", "0"));
      b.onclick = () => setFilter(s.key);
      nav.append(b);
    }
    return reset;
  }
  function setFilter(k) {
    if (k !== "all" && !S.byKey[k]) k = "all";
    // Today's replay ends; a past day stays on screen and jumps to how it ended, for this store.
    if (S.mode === "replay") { if (away) replayCtl.skip = true; else stopReplay(); }
    S.filter = k;
    localStorage.setItem(storePreference, k);
    renderList(); syncMarkers(); refresh();
  }

  function setLive() {
    const p = $("#live");
    p.className = "pill " + (S.mode === "replay" ? "replay" : S.live ? "on" : "off");
    p.querySelector("b").textContent = S.mode === "replay" ? (away ? `REPETIÇÃO · ${dayShort(away.ymd)}` : "REPETIÇÃO") : S.live ? "AO VIVO" : "A LIGAR";
    p.title = away ? `Estás a ver ${away.name}. Esc ou R volta ao direto; uma venda nova também.`
      : S.mode === "replay" ? "A repetir o dia de hoje. R ou Esc para."
      : S.live ? "As encomendas novas aparecem aqui no momento em que a Shopify as comunica." : "A ligar ao canal em direto…";
    $("#btn-replay").classList.toggle("active", S.mode === "replay");
    $("#hero-day").textContent = away ? `a ${away.name}` : "hoje";
    $("#pace-today").textContent = away ? dayShort(away.ymd) : "hoje";
  }
  let bannerTimer = 0;
  function banner(small, big, { fig = false } = {}) {
    const b = $("#banner");
    b.hidden = true; void b.offsetWidth;
    b.querySelector("small").textContent = small; b.querySelector("b").textContent = big;
    b.querySelector("b").classList.toggle("fig", fig);
    b.hidden = false;
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => { b.hidden = true; }, 5300);
  }
  function notice(text) { const n = $("#notice"); n.textContent = text || ""; n.hidden = !text; }

  // ---------------------------------------------------------------- a new order
  const queue = [];
  let pumping = false;
  function enqueue(o, opts = {}) { queue.push({ o, opts }); pump(); }
  async function pump() {
    if (pumping) return;
    pumping = true;
    while (queue.length && S.mode === "live" && !dead) {
      // A sequence owns the screen: sales that arrive meanwhile are kept and land when it ends.
      if (revenueStage.staging) { await sleep(250); continue; }
      const { o, opts } = queue.shift();
      celebrate(o, opts);
      await sleep(queue.length > 3 ? 280 : 800);
    }
    pumping = false;
  }

  function observeMilestones(c) {
    const key = revenueMilestoneScope(S.milestoneAccount, S.day, cur, c.keys, `total:${S.timeZone}`);
    const view = `${S.mode}:${key}`;
    if (view !== milestoneView) { revenueStage.cancel(); previousRevenue = null; milestoneView = view; }
    revenueStage.privacy();
    // Live celebrations follow the same verified Shopify total as the counter. Never add an
    // order to an analytics total that already contains it, or celebrate a fallback correction.
    const verified = S.mode === "replay" || (S.sales?.day === S.day && S.sales.currency === cur && (
      c.keys.every(key => !S.sales.unavailable.includes(key)) ||
      (embedded && S.filter === "all" && dormantSalesGaps(c.keys, S.sales.unavailable,
        S.activity === null ? null : visibleStores(), c.byStore, S.upsells.values()))
    ));
    const tracker = S.mode === "live" ? liveMilestones : replayMilestones;
    if (!verified || !S.milestoneAccount) { tracker.reset(); previousRevenue = null; return; }
    const visible = !document.hidden && !replayCtl?.stop && !replayCtl?.skip;
    const moments = tracker.observe(key, c.rev, visible);
    const scene = moments.findLast?.((m) => m.scene);
    if (scene && lastPicture && !numbersHidden() && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      hold.begin(lastPicture, SCENE_AFTER_SALE + revenueCelebrationDuration(scene, false, true) + 15_000);
    }
    revenueStage.show(moments, cur, S.mode === "replay" ? "em faturação nesse dia" : "em faturação hoje", SCENE_AFTER_SALE);
    // Close to a sequence: have its music decoded before the sale that triggers it.
    const ahead = nextRevenueScene(c.rev);
    if (ahead && c.rev >= ahead * 0.9 && preparedScene !== ahead && visible) { preparedScene = ahead; revenueStage.prepare(revenueMilestone(ahead), cur); }
    if (!moments.length && visible && S.mode === "live" && previousRevenue !== null &&
      S.passed !== key && c.prevTotal > 0 && previousRevenue <= c.prevTotal && c.rev > c.prevTotal) {
      S.passed = key;
      banner("ONTEM JÁ FICOU PARA TRÁS", "Mais um dia a crescer");
      globe.celebrate("#ffd27a"); sound.whoosh(.8);
    }
    previousRevenue = c.rev;
  }

  async function celebrate(o, { test = false, replay = false } = {}) {
    const st = S.byKey[o.store];
    if (!st) return;
    const vis = inFilter(o);
    const land = () => {
      if (dead || !S.orders.has(o.id)) return; // cancelled meanwhile
      S.shown.add(o.id);
      if (vis && !rowOf(o.id)) addRow(o, { test });
      // its offer was paid while the comet was still in flight: the point lands wearing the orbit
      if (!test && upsellOf(o).count) globe.addMarker(markerOf(o));
      refresh();
      if (vis) { const aov = compute().aov || o.amount || 1; sound.sale(clamp(o.amount / (aov * 3), 0, 1)); }
    };
    if (document.hidden) { if (vis) addRow(o, { test }); globe.addMarker(markerOf(o)); land(); }
    else {
      if (vis) addRow(o, { fresh: true, test });
      sound.whoosh();
      const [lat, lng] = geo(o);
      // The comet's flight is animation time. A window that is covered or throttled draws a frame
      // a second, so the sale is counted after four seconds at most, wherever the comet is.
      await Promise.race([
        globe.strike({ id: o.id, lat, lng, color: st.color, eur: o.amount, dim: !vis },
          { label: { amount: "+" + money0(o.amount), where: o.city || country(o.cc), store: st.name, test }, duration: replay ? 0.95 : 1.25 }),
        sleep(4000),
      ]);
      land();
    }
    if (test) setTimeout(() => removeOrder(o.id), 15000);
  }
  /**
   * A paid AfterSell, at the moment its payment is confirmed (live) or reached (replay). It is the same order, never a
   * second sale: no comet, no sound, no camera move. Its row gets the mark with a mint light crossing it, the total
   * counts up from `from` when that is known, and on the globe the order's point puts on its orbit and throws two soft rings.
   * `ts`: the payment's instant, for a replay whose clock is about to reach it.
   */
  function showUpsell(order, { ts = -Infinity, from = null } = {}) {
    if (document.hidden || !inFilter(order) || !S.byKey[order.store]) return;
    // A sale still waiting to land (a sequence is playing) gets its mark when it lands.
    if (queue.some((q) => q.o.id === order.id)) return;
    const o = S.orders.get(order.id) ?? order, at = Math.max(upsellClock(), ts), up = upsellOf(o, at);
    const row = rowOf(o.id) ?? addRow(o, { upsell: true, upsellAt: at });
    markUpsell(row, up, true);
    const amt = row.querySelector(".amt");
    if (amt && from != null && Math.abs(from - o.amount) > 0.005) { amt._v = from; tween(amt, o.amount, (v) => money0(v), { ms: 800 }); }
    paintUpsells();
    // A milestone sequence owns the screen: the list is enough.
    if (revenueStage.staging) return;
    // The label says what this payment added; a replay's sales already fill the globe with theirs.
    const label = S.mode === "live" ? { amount: up.last == null ? "" : "+" + money0(up.last), name: "AfterSell" } : null;
    globe.upsell({ ...markerOf(o, at), up: true }, { label });
  }
  // The first arrival a page ever plays stalls it for a quarter of a second, while the browser builds what the light
  // crossing a row needs inside the faded list. That price is paid once, as the page settles: one arrival is played
  // where the list is, all but invisible. (Measured: 264 ms at the first real payment without it, none with it.)
  let upsellWarm = false;
  function warmUpsellArrival() {
    if (upsellWarm || dead || document.hidden || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    upsellWarm = true;
    const li = el("li", "row up-warm");
    li.setAttribute("aria-hidden", "true");
    li.append(shopifyBadge(), el("div", "l1"), el("div", "l2"), el("span", "amt", NB));
    markPaidUpsell(li, { fresh: true });
    $("#orders").append(li);
    setTimeout(() => li.remove(), 1600);
  }
  /** Keep an order's payments of the day on screen. Returns whether one of them is new to this view. */
  function rememberUpsells(order) {
    let added = false;
    for (const [transaction, ts] of order.upsells || []) {
      if (dayFmt.format(new Date(ts)) !== S.day) continue;
      const id = order.id + ":" + transaction;
      if (S.upsells.has(id)) continue;
      S.upsells.set(id, { id, ts, order: { ...order } }); added = true;
    }
    return added;
  }
  /** Update the same row immediately; a paid addition gets its mark (see showUpsell). */
  function revalue(old, next) {
    const before = old.amount;
    const confirmed = rememberUpsells(next);
    const event = paidUpsells.observe(next, S.mode === "live");
    if (next.upsells) event.upsell = confirmed;
    if (!event.accepted) { if (confirmed && S.mode === "live") showUpsell(old); return; }
    if (event.upsell && !next.upsells) {
      // No payment record came with it: this view saw the paid basket grow, by this much.
      const id = `local:${next.id}:${next.revision || now()}`, grew = next.total - old.total;
      S.upsells.set(id, { id, ts: now(), order: { ...next }, ...(next.cur === old.cur && grew > 0.005 ? { amount: grew } : {}) });
    }
    Object.assign(old, next);
    if (S.shown.has(old.id)) {
      rowOf(old.id)?.replaceWith(rowEl(old));
      globe.addMarker(markerOf(old));
      refresh();
    }
    if (event.upsell && S.mode === "live") showUpsell(old, { from: before });
  }
  function removeOrder(id) {
    if (dead || !S.orders.delete(id)) return;
    S.shown.delete(id);
    paidUpsells.delete(id);
    globe.removeMarker(id);
    dropRow(id);
    refresh();
  }

  // ---------------------------------------------------------------- replaying a day
  // Today's replay hides today's orders and lets them land again. Any other day is read from the
  // server and takes the screen: the live picture is set aside in `away.live` and whatever arrives
  // meanwhile waits in `away.inbox`. A past day stays up as it ended until someone leaves it, or a
  // new sale comes in: live always wins.
  let replayCtl = null, replayChain = Promise.resolve();
  function stopReplay() { if (replayCtl) { replayCtl.stop = true; replayCtl.wake?.(); } }
  /** Replay `ymd` (today when omitted), ending whatever replay is on screen first. */
  function startReplay(ymd) {
    closeDays();
    stopReplay();
    replayChain = replayChain.then(() => (dead || !S.ready ? null : !ymd || ymd === S.day ? replayToday() : replayDay(ymd))).catch(() => null);
    return replayChain;
  }
  const toggleReplay = () => { if (S.mode === "replay") stopReplay(); else startReplay(); };

  async function replayToday() {
    const list = [...S.orders.values()].filter((o) => inFilter(o) && !o.id.startsWith("test:")).sort((a, b) => a.ts - b.ts);
    const extras = [...S.upsells.values()].filter(e => inFilter(e.order));
    if (!list.length && !extras.length) return banner("REPETIÇÃO", "Ainda não há encomendas hoje");
    const ctl = (replayCtl = { stop: false });
    S.mode = "replay"; setLive();
    for (const o of list) S.shown.delete(o.id);
    $("#orders").textContent = "";
    syncMarkers();
    const end = now();
    const first = Math.min(list[0]?.ts ?? end, ...extras.map(e => e.ts));
    await play(list, Math.min(first - 20 * 60000, end - 3600000), end, ctl);
    if (dead) return;
    S.mode = "live"; S.vnow = null; replayCtl = null;
    for (const o of S.orders.values()) if (!queue.some((q) => q.o.id === o.id)) S.shown.add(o.id);
    setLive(); renderList(); syncMarkers(); refresh(); paintClock();
    pump();
  }

  async function replayDay(ymd) {
    if (!loadDay) return;
    const button = $("#btn-replay");
    let d;
    button.classList.add("waiting");
    try { d = await loadDay(ymd); }
    catch (error) {
      if (!dead && error?.message !== "unauthorized") { notice("Não foi possível ler esse dia. Tenta outra vez."); setTimeout(() => notice(""), 4500); }
      return;
    } finally { button.classList.remove("waiting"); }
    if (loading) await loading; // never set the live picture aside while it is being read
    if (dead || S.mode !== "live") return;
    const name = dayLong(d.day, S.day);
    if (d.day === S.day) return replayToday(); // the account's today is ahead of this browser's
    const orders = d.orders.filter((o) => S.byKey[o.store]).sort((a, b) => a.ts - b.ts);
    const list = orders.filter(inFilter);
    const extras = (d.upsells || []).filter(e => inFilter(e.order));
    if (!list.length && !extras.length) return banner("REPETIÇÃO", `Sem encomendas a ${name}`);

    const ctl = (replayCtl = { stop: false, skip: false, wake: null });
    away = { ymd: d.day, name, live: { upsells: S.upsells, orders: S.orders, shown: S.shown, prev: S.prev, ads: S.ads, week: S.week, sales: S.sales, day: S.day }, inbox: [], sale: false };
    // The day's stores come in its own order: point its pace at this view's.
    const mine = d.stores.map((s) => S.stores.findIndex((x) => x.key === s.key));
    S.upsells = new Map((d.upsells || []).map(e => [e.id, e]));
    S.orders = new Map(orders.map((o) => [o.id, o]));
    S.shown = new Set(orders.filter((o) => !inFilter(o)).map((o) => o.id));
    S.prev = d.prev.filter((p) => mine[p[2]] >= 0).map((p) => [p[0], p[1], mine[p[2]]]);
    S.ads = d.ads; S.week = d.week || {}; S.sales = d.sales || null; S.day = d.day;
    S.mode = "replay"; setLive();
    $("#orders").textContent = "";
    syncMarkers();
    const end = d.end - 1000; // 23:59:59 of that day
    const first = Math.min(list[0]?.ts ?? end, ...extras.map(e => e.ts));
    await play(list, Math.max(d.start, Math.min(first - 20 * 60000, end - 3600000)), end, ctl);
    if (dead) return;
    if (!ctl.stop) {
      // the day as it ended, until someone leaves or a sale comes in
      for (const o of S.orders.values()) S.shown.add(o.id);
      S.vnow = end;
      renderList(); syncMarkers(); refresh(); paintClock();
      while (!ctl.stop && !away.sale && !dead) await new Promise((r) => { ctl.wake = r; });
      if (dead) return;
    }
    const { live, inbox } = away;
    away = null; replayCtl = null;
    Object.assign(S, live, { mode: "live", vnow: null });
    setLive(); renderList(); syncMarkers(); refresh(); paintClock();
    for (const m of inbox) onMessage(m);
    lastState = Date.now(); load();
    pump();
    // a comet still in flight lands after this: clear the point it leaves behind
    setTimeout(() => { if (!dead && S.mode === "live") syncMarkers(); }, 1800);
  }

  /** Launch `list` (oldest first) in accelerated time between `start` and `end`, until it has played or is stopped. */
  async function play(orders, start, end, ctl) {
    const list = replayEvents(orders, [...S.upsells.values()].filter(e => inFilter(e.order)), start, end);
    if (!list.length) return;
    replayMilestones = createRevenueMilestoneTracker();
    replayMilestones.observe(revenueMilestoneScope(S.milestoneAccount, S.day, cur, compute().keys, `total:${S.timeZone}`), 0);
    S.vnow = start;
    refresh();
    await sleep(900);
    const total = clamp(5 + list.length * 1.15, 9, 44) * 1000;
    // each order's launch time: proportional to its real time, with a minimum gap
    const gap = clamp(44000 / list.length, 110, 420), at = [];
    for (let i = 0; i < list.length; i++) at.push(Math.max(((list[i].ts - start) / (end - start)) * total, i ? at[i - 1] + gap : 0));
    const finish = Math.max(total, at[at.length - 1] + 600);
    const t0 = performance.now();
    let next = 0, lastPaint = 0, paused = 0, pausedAt = 0;
    while (!ctl.stop && !ctl.skip && !dead) {
      // A milestone stops the day's clock while it plays, so each one happens at its own sale.
      if (revenueStage.busy) { pausedAt ||= performance.now(); await new Promise((r) => setTimeout(r, 60)); continue; }
      if (pausedAt) { paused += performance.now() - pausedAt; pausedAt = 0; }
      const e = performance.now() - t0 - paused;
      while (next < list.length && at[next] <= e) {
        const event = list[next++];
        if (event.kind === "upsell") showUpsell(event.order, { ts: event.ts });
        else celebrate(event.order, { replay: true });
      }
      // virtual clock: interpolate between launches so the time on screen matches the orders
      let v;
      if (next === 0) v = start + (list[0].ts - start) * (e / Math.max(at[0], 1));
      else if (next >= list.length) v = list[list.length - 1].ts + (end - list[list.length - 1].ts) * clamp((e - at[at.length - 1]) / Math.max(finish - at[at.length - 1], 1), 0, 1);
      else v = list[next - 1].ts + (list[next].ts - list[next - 1].ts) * ((e - at[next - 1]) / Math.max(at[next] - at[next - 1], 1));
      S.vnow = clamp(v, start, end);
      paintClock();
      if (e - lastPaint > 120) { lastPaint = e; drawChart(compute(), paceTip.v); }
      if (e > finish + 1900) break;
      await new Promise((r) => (document.hidden ? setTimeout(r, 50) : requestAnimationFrame(r)));
    }
  }

  // ---------------------------------------------------------------- server
  function initState(d) {
    S.milestoneAccount = d.stores.map(store => store.key).sort().join(":");
    S.timeZone = d.timeZone || "UTC";
    cur = d.currency || "EUR";
    setZone(d.timeZone || "UTC");
    $("#cur").textContent = sym(cur);
    $(".odo").classList.toggle("after", AFTER.has(cur));
    S.stores = d.stores; S.byKey = Object.fromEntries(d.stores.map((s) => [s.key, s]));
    S.sourceMap = d.sourceMap ?? {};
    S.filter = d.sourceMap?.[S.filter] ?? S.filter;
    if (S.filter !== "all" && !S.byKey[S.filter]) S.filter = "all";
    paidUpsells.clear();
    d.orders.forEach((o) => paidUpsells.observe(o, false));
    S.orders = new Map(d.orders.map((o) => [o.id, o]));
    S.shown = new Set(S.orders.keys());
    S.upsells = new Map((d.upsells || []).map(e => [e.id, e]));
    S.day = d.day; S.prev = d.prev; S.ads = d.ads; S.week = d.week || {}; S.sales = d.sales || null; S.ready = true;
    buildChips(); renderList(); syncMarkers({ fresh: true }); refresh();
    // once the view has settled, compile the celebration shaders in the background (once per page)
    setTimeout(() => { if (!dead) revenueStage.warm(cur); }, 2500);
    setTimeout(warmUpsellArrival, 4200);
  }
  let loading = null;
  let retryTimer, retryDelay = 5000;
  cleanups.push(() => clearTimeout(retryTimer));
  function load() {
    if (away) return loading ?? Promise.resolve(); // a past day is on screen: the read happens on the way back
    loading ??= (async () => {
      try {
        const d = await loadState();
        if (dead) return;
        clearTimeout(retryTimer);
        retryDelay = 5000;
        notice("");
        S.skew = d.now - Date.now();
        if (!S.ready || d.day !== S.day || (embedded && (d.stores.length !== S.stores.length || d.stores.some((s, i) => s.key !== S.stores[i].key)))) initState(d);
        else {
          // read again (reconnected, or the periodic check): merge what changed meanwhile
          for (const e of d.upsells || []) S.upsells.set(e.id, e);
          S.prev = d.prev; S.ads = d.ads; S.week = d.week || {}; S.sales = d.sales || null;
          S.stores.forEach((s) => { const fresh = d.stores.find((x) => x.key === s.key); if (fresh) Object.assign(s, { name: fresh.name, home: fresh.home }); });
          const ids = new Set(d.orders.map((o) => o.id));
          for (const id of [...S.orders.keys()]) if (!ids.has(id) && !id.startsWith("test:") && now() - S.orders.get(id).ts > 90_000) removeOrder(id);
          const fresh = [];
          for (const o of d.orders) {
            if (!paidUpsells.observe(o, false).accepted) continue;
            const old = S.orders.get(o.id);
            if (old) { Object.assign(old, o); continue; }
            if (!S.byKey[o.store]) continue;
            S.orders.set(o.id, o);
            if (now() - o.ts < 30 * 60000) fresh.push(o); else S.shown.add(o.id);
          }
          if (S.mode === "live") { renderList(); syncMarkers(); refresh(); }
          for (const o of fresh) enqueue(o);
        }
        if (d.topic && d.topic !== S.topic) connect(d.topic);
      } catch (error) {
        if (!dead && error?.message !== "unauthorized") notice(S.ready ? "" : "Não foi possível ler as encomendas. A tentar outra vez…");
        if (embedded && !dead && !S.ready) {
          clearTimeout(retryTimer);
          retryTimer = setTimeout(() => { if (!dead && !document.hidden) load(); }, retryDelay);
          retryDelay = Math.min(60_000, retryDelay * 3);
        }
      } finally {
        loading = null;
      }
    })();
    return loading;
  }

  function onMessage(m) {
    if (dead || !S.ready || !m) return;
    if (away) {
      // kept for the way back; a sale this view has not seen ends the visit to the past day
      away.inbox.push(m);
      if (m.t === "order" && m.o?.id && !away.live.orders.has(m.o.id)) { away.sale = true; replayCtl?.wake?.(); }
      return;
    }
    if (m.t === "order" && m.o?.id) {
      const old = S.orders.get(m.o.id);
      if (old) { revalue(old, m.o); return; }
      if (!S.byKey[m.o.store]) { load(); return; } // a store connected after this view opened
      if (m.o.ts && dayFmt.format(new Date(m.o.ts)) !== S.day) return;
      rememberUpsells(m.o);
      paidUpsells.observe(m.o, false);
      S.orders.set(m.o.id, m.o);
      enqueue(m.o, { test: !!m.test });
    } else if (m.t === "update" && m.o?.id) {
      const old = S.orders.get(m.o.id);
      if (old) revalue(old, m.o);
      else if (S.byKey[m.o.store] && rememberUpsells(m.o) && S.mode === "live") showUpsell(m.o); // a payment can belong to an earlier order
    } else if (m.t === "cancel" && m.id) removeOrder(m.id);
  }

  let unsubscribe = null;
  function connect(topic) {
    unsubscribe?.();
    S.topic = topic;
    let joins = 0;
    unsubscribe = subscribe(topic, onMessage, (live) => {
      if (dead) return;
      const rejoined = live && !S.live && ++joins > 1;
      S.live = live; setLive();
      if (rejoined && S.ready) load(); // anything that arrived while the channel was down
    });
  }

  // ---------------------------------------------------------------- clock and relative times
  function paintClock() { $("#clock").textContent = hmsFmt.format(new Date(viewNow())); }
  let lastChart = 0, lastState = Date.now();
  every(() => {
    if (!S.ready) return;
    paintClock();
    const v = viewNow();
    for (const a of root.querySelectorAll("#orders .ago")) a.textContent = ago(v - Number(a.dataset.ts));
    paintSubs();
    if (S.mode !== "live") return;
    const dayChanged = dayFmt.format(new Date(now())) !== S.day; // midnight: a new day
    if (dayChanged || (!document.hidden && Date.now() - lastState > STATE_EVERY)) { lastState = Date.now(); load(); }
    else if (Date.now() - lastChart > 30000) { lastChart = Date.now(); refresh(); }
  }, 1000);

  // ---------------------------------------------------------------- buttons and keys
  function paintSound() {
    const b = $("#btn-sound");
    b.classList.toggle("active", sound.on && !numbersHidden());
    b.classList.toggle("waiting", sound.waiting);
    b.title = numbersHidden() ? "Som silenciado no modo oculto" : !sound.on ? "Som desligado (S)" : sound.waiting ? "Som ligado: clica uma vez na página para o browser deixar tocar" : "Som ligado (S)";
  }
  function toggleSound() { sound.toggle(); setTimeout(paintSound, 150); }
  // The eye. "stores" blurs the store names (how the page opens), "all" blurs the revenue and every
  // other figure as well, "none" shows everything. Whatever is blurred reads under the pointer.
  const PRIVACY = ["stores", "all", "none"];
  let privacy = "stores";
  function paintNames() {
    const b = $("#btn-names");
    wrap.classList.toggle("names", privacy === "none");
    wrap.classList.toggle("nofig", privacy === "all");
    revenueStage.privacy();
    sound.refreshPrivacy(); paintSound();
    paintSpend();
    b.classList.toggle("active", privacy === "none");
    b.classList.toggle("all", privacy === "all");
    b.title = privacy === "stores" ? "Lojas escondidas. Clica para esconder também a faturação, os números e os países (N)"
      : privacy === "all" ? "Lojas, números e países escondidos. Clica para mostrar tudo (N)"
      : "Tudo à vista. Clica para esconder as lojas (N)";
  }
  function toggleNames() {
    privacy = PRIVACY[(PRIVACY.indexOf(privacy) + 1) % PRIVACY.length];
    try { localStorage.setItem("revflow.globe.privacy", privacy); } catch { /* it still applies until the page closes */ }
    paintNames();
  }
  async function fullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else { await (embedded ? host : document.documentElement).requestFullscreen(); navigator.wakeLock?.request("screen").catch(() => null); }
    } catch { /* the browser refused */ }
  }
  /** A made-up order on this screen only, to show the animation. It leaves after 15 s and is never counted. */
  function rehearse() {
    if (!S.ready || S.mode !== "live" || !S.stores.length) return;
    const pool = S.filter === "all" ? S.stores : [S.byKey[S.filter]];
    const s = pool[Math.floor(Math.random() * pool.length)];
    const [la, lo] = centerOf(s.home || "DE");
    const c = compute(), amount = Math.round((c.aov || 60) * (0.6 + Math.random() * 1.2));
    const o = { id: "test:" + Date.now() + Math.random(), store: s.key, num: "#TESTE", ts: now(), total: amount, cur, amount, city: "", cc: s.home || "",
      lat: la + (Math.random() - 0.5) * 3, lng: lo + (Math.random() - 0.5) * 5, title: "Encomenda de ensaio", more: 0 };
    S.orders.set(o.id, o);
    enqueue(o, { test: true });
  }

  // ---------------------------------------------------------------- the day menu (on the replay button)
  const daysOpen = () => !$("#days").hidden;
  function closeDays() { $("#days").hidden = true; $("#btn-replay").setAttribute("aria-expanded", "false"); }
  function openDays() {
    if (!S.ready) return;
    const L = away ? away.live : S; // the last seven days are always the real ones
    const keys = S.filter === "all" ? S.stores.map((s) => s.key) : [S.filter];
    const list = $("#day-list");
    list.textContent = "";
    for (let i = 0; i < 7; i++) {
      const ymd = shiftDay(L.day, -i);
      let n = 0, amount = 0;
      if (i === 0) { for (const o of L.orders.values()) if (inFilter(o) && !o.id.startsWith("test:")) { n++; amount += o.amount; } }
      else { const per = L.week[ymd] || {}; for (const k of keys) { n += per[k]?.n || 0; amount += per[k]?.amount || 0; } }
      const b = el("button", "day" + (S.mode === "replay" && S.day === ymd ? " on" : ""));
      // A payment on an older order can be the day's only event. Past days are read on demand.
      b.type = "button"; b.disabled = i === 0 && !n && ![...L.upsells.values()].some(e => inFilter(e.order));
      b.append(el("span", "", i === 0 ? "Hoje" : i === 1 ? "Ontem" : `${weekday(ymd)} ${dayShort(ymd)}`), el("em", "fig", n === 1 ? "1 encomenda" : `${n} encomendas`), el("b", "fig", money0(amount)));
      b.onclick = () => startReplay(ymd);
      list.append(b);
    }
    $("#day-live").hidden = S.mode !== "replay";
    const pick = $("#day-pick");
    pick.max = L.day; pick.value = away ? away.ymd : "";
    $("#days").hidden = false;
    $("#btn-replay").setAttribute("aria-expanded", "true");
  }
  $("#day-live").onclick = () => { closeDays(); stopReplay(); };
  // Typing a date goes through years 0002, 0020, 0202: only a day that can exist starts a replay.
  $("#day-pick").onchange = (e) => { const v = e.target.value, L = away ? away.live : S; if (/^\d{4}-\d{2}-\d{2}$/.test(v) && v >= "2015-01-01" && v <= L.day) startReplay(v); };
  on(window, "pointerdown", (e) => {
    if (!daysOpen()) return;
    const path = e.composedPath();
    if (!path.includes($("#days")) && !path.includes($("#btn-replay"))) closeDays();
  }, { passive: true });

  // ---------------------------------------------------------------- the celebrations on demand (an administrator's choice, in Settings)
  // They play over the live view exactly as a real milestone would, with the milestone's own amount; the account's
  // figures are not touched, and sales that arrive meanwhile wait and land when the scene ends, as always.
  let demoOpen = () => false, closeDemo = () => {};
  if (celebrationPreview) {
    const button = el("button", "ib"); button.id = "btn-demo"; button.type = "button";
    button.title = "Tocar uma celebração (preview para administradores)"; button.setAttribute("aria-label", "Tocar uma celebração"); button.setAttribute("aria-haspopup", "dialog"); button.setAttribute("aria-expanded", "false");
    button.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 3.2l1.9 4.7 4.9 1.9-4.9 1.9L12 16.4l-1.9-4.7-4.9-1.9 4.9-1.9Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M18.6 14.6l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8ZM5.2 15.4l.6 1.5 1.5.6-1.5.6-.6 1.5-.6-1.5-1.5-.6 1.5-.6Z" fill="currentColor"/></svg>';
    $(".top").insertBefore(button, $("#btn-names"));
    const menu = el("div", "card"); menu.id = "demo"; menu.hidden = true; menu.setAttribute("role", "dialog"); menu.setAttribute("aria-label", "Preview das celebrações");
    menu.append(el("b", "days-title", "Preview das celebrações"));
    const stop = el("button", "day back"); stop.type = "button"; stop.hidden = true; stop.append(el("span", "", "Parar a celebração"), el("em", "", "Esc"));
    stop.onclick = () => { closeDemo(); revenueStage.cancel(); };
    menu.append(stop);
    for (const [amount, name, seconds] of [[5000, "Acordar no barco", 21], [10000, "A cidade dourada", 33], [20000, "A fuga na floresta", 66], [3000, "Um marco normal", 11]]) {
      const item = el("button", "day"); item.type = "button";
      item.append(el("span", "", name), el("em", "", `${seconds} s`), el("b", "fig", money0(amount)));
      item.onclick = () => {
        closeDemo();
        if (!S.ready) return;
        const milestone = revenueMilestone(amount);
        revenueStage.cancel();
        demo.playing = true; demo.waiting = !!milestone.scene;
        if (demo.waiting) notice("A preparar a cena…");
        revenueStage.show([milestone], cur, "em faturação hoje", 0);
      };
      menu.append(item);
    }
    menu.append(el("p", "demo-note", "Só os administradores veem este botão. Nada é gravado: a faturação verdadeira fica como está. Esc para parar."));
    wrap.append(menu);
    demoOpen = () => !menu.hidden;
    closeDemo = () => { menu.hidden = true; button.setAttribute("aria-expanded", "false"); };
    button.onclick = () => { if (demoOpen()) { closeDemo(); return; } closeDays(); stop.hidden = !revenueStage.busy; menu.hidden = false; button.setAttribute("aria-expanded", "true"); };
    on(window, "pointerdown", (e) => { if (!demoOpen()) return; const path = e.composedPath(); if (!path.includes(menu) && !path.includes(button)) closeDemo(); }, { passive: true });
  }

  $("#btn-sound").onclick = toggleSound;
  const toggleDays = () => { if (daysOpen()) { closeDays(); return; } closeDemo(); openDays(); };
  $("#btn-replay").onclick = toggleDays;
  $("#btn-full").onclick = fullscreen;
  $("#btn-names").onclick = toggleNames;
  try {
    const saved = localStorage.getItem("revflow.globe.privacy");
    // "revflow.globe.names" is the choice from before the eye had a third state.
    privacy = PRIVACY.includes(saved) ? saved : localStorage.getItem("revflow.globe.names") === "1" ? "none" : "stores";
  } catch { /* storage is blocked: open as usual */ }
  cleanups.push(protectGlobeFigures(root, () => {
    revenueStage.privacy(); sound.refreshPrivacy(); paintSound();
    refresh({ instant: true });
  }));
  if (loadSales) {
    const stop = new AbortController(); let busy = false;
    const readSales = async () => {
      if (busy || dead || away || !S.ready || document.hidden) return;
      busy = true;
      try {
        const data = await loadSales(AbortSignal.any([stop.signal, AbortSignal.timeout(25_000)]));
        if (dead || away || data.day !== S.day || data.currency !== cur) return;
        S.sales = data;
        for (const [day, values] of Object.entries(data.daily || {})) if (day !== S.day) S.week[day] = { ...S.week[day], ...values };
        refresh();
      } catch { /* Keep the last verified totals until the next read. */ }
      finally { busy = false; }
    };
    cleanups.push(() => stop.abort());
    every(readSales, 60_000);
    on(document, "visibilitychange", readSales);
  }
  if (loadPacing) {
    const stop = new AbortController();
    let busy = false;
    let initialPacing = true;
    const readPacing = async () => {
      if (busy || dead || document.hidden && !initialPacing) return;
      initialPacing = false;
      busy = true;
      try { const data = await loadPacing(AbortSignal.any([stop.signal, AbortSignal.timeout(25_000)])); if (!dead) adPacing = data; }
      catch { if (!dead) adPacing = null; }
      finally { busy = false; if (!dead) paintSpend(); }
    };
    cleanups.push(() => stop.abort());
    every(readPacing, 60_000);
    on(document, "visibilitychange", readPacing);
    void readPacing();
  }
  if (loadActivity) {
    let pending = null;
    const readActivity = async () => {
      if (pending || dead || document.hidden || away || S.mode !== "live") return;
      if (!navigator.onLine) return;
      const request = new AbortController(); pending = request;
      try {
        const stores = await loadActivity(AbortSignal.any([request.signal, AbortSignal.timeout(20_000)]));
        if (dead || request.signal.aborted) return;
        S.activity = stores;
      } catch { /* Keep the last active-store list; incoming sales also promote stores. */ }
      finally {
        if (pending === request) pending = null;
        if (!dead) refresh();
      }
    };
    const pause = () => { pending?.abort(); pending = null; };
    cleanups.push(pause);
    every(readActivity, STATE_EVERY);
    on(document, "visibilitychange", () => { if (document.hidden) pause(); else void readActivity(); });
    on(window, "online", readActivity);
    on(window, "offline", pause);
    void readActivity();
  }
  debug?.({ stage: revenueStage, hold, host: celebrationHost, get state() { return S; }, get globe() { return globe; }, compute, startReplay, stopReplay, root });
  paintSound(); paintNames(); setLive(); paintClock();
  on(window, REVENUE_SOUND_EVENT, paintSound);
  on(window, "storage", paintSound);
  const armSound = () => { if (sound.on && sound.waiting) { sound.arm(); setTimeout(paintSound, 200); } };
  on(window, "pointerdown", armSound, { passive: true });
  on(window, "keydown", (e) => {
    // Inside the shadow root the event's target is the host: the element really typed in heads its path.
    const t = e.composedPath()[0] ?? e.target;
    if (e.key === "Escape") { if (demoOpen()) closeDemo(); else if (daysOpen()) closeDays(); else if (demo.playing) revenueStage.cancel(); else if (S.mode === "replay") stopReplay(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey || (t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)))) return;
    armSound();
    const k = e.key.toLowerCase();
    if (k === "r") toggleReplay(); else if (k === "d") toggleDays();
    else if (k === "s") toggleSound(); else if (k === "f") fullscreen(); else if (k === "n") toggleNames(); else if (k === "t") rehearse();
    else if (/^[0-9]$/.test(k) && S.ready) setFilter(k === "0" ? "all" : visibleStores()[Number(k) - 1]?.key || "all");
  });
  let idleTimer = 0;
  const wake = () => { wrap.classList.remove("idle"); clearTimeout(idleTimer); idleTimer = setTimeout(() => wrap.classList.add("idle"), 5000); };
  on(window, "pointermove", wake, { passive: true });
  on(window, "resize", () => S.ready && refresh({ instant: true }));
  on(document, "visibilitychange", () => { if (!document.hidden && (S.ready || embedded) && S.mode === "live") { lastState = Date.now(); load(); } });
  wake();

  // ---------------------------------------------------------------- start
  (async () => {
    try {
      grid = new Uint8Array(await (await fetch("/globe/world.bin")).arrayBuffer());
      if (dead) return;
      globe = createGlobe({ canvas: $("#gl"), slot: $("#slot"), fx: $("#fx"), grid, gridW: GW, gridH: GH, codes });
      // Without a GPU the blur behind the cards costs half the frames: drop it.
      const lite = () => wrap.classList.add("lite");
      if (globe.software) lite(); else globe.onSlow = lite;
    } catch {
      $("#gl").style.display = "none"; // no WebGL: the numbers and the list still work
    }
    if (!dead) load();
  })();

  return function dispose() {
    dead = true;
    stopReplay();
    clearTimeout(bannerTimer); clearTimeout(idleTimer);
    cancelAnimationFrame(paceTip.raf);
    for (const fn of cleanups) fn();
    unsubscribe?.();
    globe.destroy();
    sound.close();
    root.innerHTML = "";
  };
}
