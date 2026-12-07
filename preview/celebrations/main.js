// Preview harness: mounts the real globe engine on simulated data and drives the scenarios.
import { mountGlobe } from "@/components/live/globe/engine/controller";
import { setRevenueSound, setRevenueVolume, revenueSoundEnabled, revenueCelebrationTrack, revenueCelebrationScore } from "@/components/celebrations/revenue-audio";
import { privateGlobe, setPrivateGlobe } from "@/lib/appearance";
import { REVENUE_MILESTONE_KEY, revenueMilestone } from "@/lib/revenue-milestones";
import { loadNumeralFont } from "@/components/celebrations/numeral-font";
import { TUNE, TUNE_DEFAULTS } from "@/components/celebrations/cinematic/forest-beat";
import { createSim } from "./sim";

const sim = createSim();
window.__sim = sim;
const host = document.getElementById("globe"), dock = document.getElementById("dock");
const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const params = new URLSearchParams(location.search);
let dispose = null, handle = null, replayTotal = 5300, scenario = 0;
const missing = new Set();

async function boot(total) {
  dispose?.(); dispose = null; handle = null;
  try { localStorage.removeItem(REVENUE_MILESTONE_KEY); localStorage.setItem("revflow.globe.store", "all"); } catch { /* storage blocked: memory only */ }
  sim.reset(total);
  dispose = mountGlobe(host, {
    loadState: async () => sim.state(),
    loadSales: async () => sim.sales(),
    loadPacing: async () => { const s = sim.state(), spent = Object.values(s.ads.today).reduce((a, v) => a + v.amount, 0), t = { status: "ready", spent, forecast: spent * 1.7 + 40, firstDayExtra: 0, updatedAt: new Date().toISOString() };
      return { day: s.day, currency: "EUR", timeZone: sim.timeZone, total: t, full: t, stores: {} }; },
    loadDay: async (day) => sim.pastDay(day, replayTotal),
    subscribe(topic, onMessage, onStatus) { const off = sim.subscribe(onMessage); const id = setTimeout(() => onStatus(true), 120); return () => { clearTimeout(id); off(); }; },
    debug: (h) => { handle = h; window.__globe = h; },
    // ?admin=1: the button an administrator gets in the app when the preview is switched on in Settings
    celebrationPreview: params.has("admin"),
  });
  for (let i = 0; i < 200 && !handle?.state.ready; i++) await sleep(50);
  // Start was already clicked: the new view may play at once, as it would after any click in the app
  if (navigator.userActivation?.hasBeenActive) { window.dispatchEvent(new Event("pointerdown")); document.dispatchEvent(new Event("pointerdown")); }
  // the eye opens with everything visible in the preview
  if (!handle.root.querySelector(".gw").classList.contains("names")) for (let i = 0; i < 3 && !handle.root.querySelector(".gw").classList.contains("names"); i++) handle.root.querySelector("#btn-names").click();
}

/** Start `below` under a threshold and let one order of `order` € cross it, as in production. */
async function cross(amount, below = 25, order = 30) {
  const mine = ++scenario;
  dock.classList.add("closed");
  await boot(amount - below);
  await sleep(1900);
  if (mine !== scenario) return;
  sim.push(order);
}

const marks = [1000, 2000, 3000, 4000, 6000, 7000, 8000, 9000, 11000, 12000, 15000, 25000];
$("marks").append(...marks.map((m) => { const b = document.createElement("button"); b.textContent = m.toLocaleString("pt-PT").replace(/\./g, " "); b.onclick = () => cross(m); return b; }));

function paint() {
  $("b-privacy").textContent = `Privacidade: ${privateGlobe() ? "LIGADA" : "desligada"}`; $("b-privacy").classList.toggle("on", privateGlobe());
  $("b-sound").textContent = `Som: ${revenueSoundEnabled() ? "ligado" : "DESLIGADO"}`; $("b-sound").classList.toggle("on", !revenueSoundEnabled());
  const s = handle?.state;
  // nothing of the preview sits over a sequence while it plays
  dock.style.visibility = handle?.stage.staging && dock.classList.contains("closed") ? "hidden" : "visible";
  if (!s?.ready) return;
  const c = handle.compute(), held = handle.hold.active;
  const fmt = (v) => v.toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
  $("status").innerHTML = `Modo <b>${s.mode === "live" ? "ao vivo" : "replay"}</b> · total real <b>${fmt(c.rev)}</b> · apresentado <b>${fmt(handle.hold.shown(c).rev)}</b>${held ? " · <b style='color:#ffd88a'>faturação retida pela cena</b>" : ""}`
    + ` · encomendas à espera de cair: <b>${[...s.orders.keys()].filter((id) => !s.shown.has(id)).length}</b>`
    + (missing.size ? `<br><span class="warn">Sem música nestas cenas até chegarem os recortes (correm só com os efeitos, com a revelação no mesmo segundo): ${[...missing].join(", ")}</span>` : "");
  $("b-live").classList.toggle("on", s.mode === "live");
}
setInterval(paint, 250);

document.addEventListener("click", async (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  if (button.id === "tab") { dock.classList.toggle("closed"); return; }
  if (button.dataset.cross) return cross(Number(button.dataset.cross));
  if (button.dataset.replay) {
    scenario++; replayTotal = Number(button.dataset.replay); dock.classList.add("closed");
    if (!handle?.state.ready) await boot(3460);
    const day = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    handle.startReplay(day);
    return;
  }
  switch (button.dataset.do) {
    case "order": sim.push(Math.round(35 + Math.random() * 110)); break;
    case "burst": for (let i = 0; i < 3; i++) setTimeout(() => sim.push(Math.round(35 + Math.random() * 110)), i * 700); break;
    case "upsell": sim.upsell(19.9); break;
    case "cancel": sim.cancelLast(); break;
    case "live": scenario++; handle?.stopReplay(); break;
    case "replay-today": scenario++; dock.classList.add("closed"); handle?.startReplay(); break;
    case "privacy": setPrivateGlobe(!privateGlobe()); break;
    case "sound": setRevenueSound(!revenueSoundEnabled()); break;
    case "stop": scenario++; handle?.stage.cancel(); handle?.stopReplay(); break;
  }
  paint();
});
$("volume").oninput = (e) => { const v = Number(e.target.value); setRevenueVolume(v / 100); $("volume-n").textContent = `${v} %`; };
$("lag").onchange = (e) => { sim.reportLag = e.target.checked ? 45_000 : 0; };
addEventListener("keydown", (e) => { if (e.key.toLowerCase() === "p" && !e.ctrlKey && !e.metaKey) dock.classList.toggle("closed"); });

// Which clips exist here (the 10 000 and 20 000 cuts may not have been delivered yet).
async function checkClips() {
  missing.clear();
  for (const amount of [1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 10000, 20000]) {
    const url = revenueCelebrationTrack(revenueMilestone(amount)).url;
    try { const r = await fetch(url, { method: "HEAD", cache: "no-store" }); if (!r.ok) missing.add(url.split("/").pop()); } catch { missing.add(url.split("/").pop()); }
  }
  for (const input of document.querySelectorAll("[data-clip]")) {
    const absent = missing.has(revenueCelebrationTrack(revenueMilestone(Number(input.dataset.clip))).url.split("/").pop()), state = input.closest("label").querySelector("[data-state]");
    state.textContent = absent ? "· em falta" : "· no sítio (escolhe outro ficheiro para trocar)"; state.className = absent ? "warn" : "";
  }
}
checkClips();
// A file chosen here goes to the preview server, which cuts the scene's excerpt out of a whole song (or takes a file that
// is already the excerpt), levels it and saves it into public/audio under the name the app expects.
document.addEventListener("change", async (event) => {
  const input = event.target.closest?.("[data-clip]");
  if (!input?.files?.[0]) return;
  $("status").textContent = "A preparar a música…";
  let result = { ok: false, message: "A preview não respondeu." };
  try { result = await (await fetch("/upload-audio/" + input.dataset.clip + ($("snap").checked ? "" : "?snap=0"), { method: "POST", body: input.files[0] })).json(); } catch { /* the message above */ }
  input.value = ""; await checkClips();
  // A version that was already played stays decoded in memory: load the page again so the new one is heard.
  $("status").textContent = result.message + (result.ok ? (result.replaced ? " A recarregar a página para tocar a nova…" : " A próxima vez que a cena correr já toca.") : "");
  if (result.ok && result.replaced) setTimeout(() => location.reload(), 2600);
});

// ---- the 20 000, played from any of its moments, and how hard it leans on each of its effects (kept on this machine only)
const TUNE_KEY = "revflow.preview.tune.2", tune = $("tune");
window.__tune = TUNE;
try { Object.assign(TUNE, JSON.parse(localStorage.getItem(TUNE_KEY) || "{}")); } catch { /* as designed */ }
function paintTune() {
  for (const input of tune.querySelectorAll("[data-tune]")) { const key = input.dataset.tune;
    if (input.type === "checkbox") { input.checked = TUNE[key] > 0.5; continue; }
    const ms = input.dataset.unit === "ms", value = Math.round(TUNE[key] * (ms ? 1000 : 100)); input.value = value; input.nextElementSibling.textContent = ms ? `${value} ms` : `${value} %`; }
  const changed = Object.keys(TUNE_DEFAULTS).filter((key) => Math.abs(TUNE[key] - TUNE_DEFAULTS[key]) > 1e-6);
  $("tune-values").textContent = changed.length ? changed.map((key) => `${key} ${key === "lead" ? Math.round(TUNE[key] * 1000) + " ms" : key === "finale" ? (TUNE[key] > 0.5 ? "ligado" : "desligado") : Math.round(TUNE[key] * 100) + " %"}`).join(" · ") : "tudo como eu deixei";
  $("tune-new").classList.toggle("on", !changed.length);
  $("tune-old").classList.toggle("on", ["punch", "shake", "image", "world", "wave", "finale"].every((key) => TUNE[key] === 0));
}
/** Keep what was moved away from the design, and only that: a new design reaches a slider nobody touched. */
function keepTune() { try { const moved = Object.fromEntries(Object.keys(TUNE_DEFAULTS).filter((key) => Math.abs(TUNE[key] - TUNE_DEFAULTS[key]) > 1e-6).map((key) => [key, TUNE[key]])); localStorage.setItem(TUNE_KEY, JSON.stringify(moved)); localStorage.removeItem("revflow.preview.tune"); } catch { /* this session only */ } }
tune.addEventListener("input", (event) => { const input = event.target.closest("[data-tune]"); if (!input) return;
  TUNE[input.dataset.tune] = input.type === "checkbox" ? (input.checked ? 1 : 0) : Number(input.value) / (input.dataset.unit === "ms" ? 1000 : 100); paintTune(); keepTune(); });
$("tune-tab").onclick = () => { tune.classList.toggle("closed"); $("tune-tab").textContent = tune.classList.contains("closed") ? "Afinar os 20 000 ▴" : "Afinar os 20 000 ▾"; };
$("tune-new").onclick = () => { Object.assign(TUNE, TUNE_DEFAULTS); paintTune(); keepTune(); };
$("tune-old").onclick = () => { Object.assign(TUNE, TUNE_DEFAULTS, { punch: 0, shake: 0, image: 0, world: 0, wave: 0, finale: 0 }); paintTune(); keepTune(); };
tune.addEventListener("click", async (event) => { const button = event.target.closest("[data-from]"); if (!button) return;
  scenario++; dock.classList.add("closed");
  if (!handle?.state.ready) await boot(19975);
  handle.stage.cancel();
  // (the stage is given a moment to put the page back before the next sequence takes it as it is)
  await sleep(120); handle.stage.show([revenueMilestone(20000)], "EUR", "em faturação hoje", 0, Number(button.dataset.from)); });
paintTune();

async function start() {
  $("start").remove(); dock.hidden = false; dock.classList.remove("closed"); tune.hidden = false;
  setRevenueVolume(1);
  await boot(3460);
  paint();
}
$("go").onclick = start;

// ---- stills for checking a sequence at an exact second: /?still=boat&t=9.5 (no sound, no clock)
if (params.get("still")) {
  (async () => {
    $("start").remove();
    const kind = params.get("still"), amount = { boat: 5000, city: 10000, forest: 20000 }[kind] ?? Number(params.get("amount") || 3000);
    await boot(amount - 25);
    await sleep(1200);
    sim.push(30); // the order that would have crossed it, so the panels look as they do at that moment
    // the app's own celebration of that order must not run behind the stills: wait for it to be announced, then call it off
    for (let i = 0; i < 60; i++) { await sleep(150); if (handle.stage.busy) { handle.stage.cancel(); if (i > 8) break; } }
    await sleep(300); handle.stage.cancel();
    const { createCinema } = await import("@/components/celebrations/cinematic/index");
    const wrap = handle.root.querySelector(".gw"), canvas = document.createElement("canvas");
    canvas.style.cssText = "position:fixed;inset:0;width:100%;height:100%;z-index:95;pointer-events:none";
    wrap.append(canvas);
    const cinema = createCinema(canvas), milestone = revenueMilestone(amount), cinematic = kind !== "podium";
    const score = revenueCelebrationScore(milestone, cinematic), seconds = score.lead + score.seconds;
    const sequence = await cinema.prepare(kind, { milestone, family: await loadNumeralFont(), seconds, score, host: handle.host, symbol: "€", symbolFirst: false });
    sequence.begin?.();
    const draw = (t) => cinema.still(sequence, t);
    window.__still = draw;
    // for checks: what the sequence reports about itself, and how long the card takes to draw frames of it
    window.__sequence = sequence;
    window.__bench = (from, count = 40) => { const gl = canvas.getContext("webgl2"), px = new Uint8Array(4); draw(from); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); const t0 = performance.now(); for (let i = 0; i < count; i++) draw(from + i / 60); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return (performance.now() - t0) / count; };
    const t = Number(params.get("t") || 0);
    // a few frames so mip chains and textures settle
    for (let i = 0; i < 4; i++) { draw(t); await new Promise((r) => requestAnimationFrame(r)); }
    document.title = "still-ready";
    if (params.get("play")) { const t0 = performance.now(); const loop = () => { draw(t + (performance.now() - t0) / 1000); requestAnimationFrame(loop); }; loop(); }
  })();
}
if (params.get("auto")) { start().then(() => cross(Number(params.get("auto")))); }
