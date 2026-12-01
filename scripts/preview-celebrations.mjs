// Isolated preview of the revenue celebrations: the real globe engine with simulated orders.
// No database, no Shopify, no Netlify. `npm run preview:celebrations` → http://localhost:3086/
import { createServer } from "node:http";
import { copyFile, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const root = resolve(fileURLToPath(import.meta.url), "../..");
const port = Number(process.env.PORT || 3086);
const outdir = join(root, "preview/celebrations/dist");
const once = process.argv.includes("--build");

const ctx = await esbuild.context({
  absWorkingDir: root,
  entryPoints: ["preview/celebrations/main.js"],
  outdir, bundle: true, format: "esm", splitting: true, sourcemap: true, target: "es2022",
  alias: { "@": join(root, "src") },
  loader: { ".json": "json" },
  define: { "process.env.NODE_ENV": '"development"' },
  logLevel: "info",
});
await ctx.rebuild();
if (once) { await ctx.dispose(); process.exit(0); }
await ctx.watch();

const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".map": "application/json", ".json": "application/json",
  ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".mp3": "audio/mpeg", ".bin": "application/octet-stream", ".ico": "image/x-icon" };
const inside = (base, path) => { const full = normalize(join(base, path)); return full.startsWith(base) ? full : null; };

// The two clips that were cut on another machine. A file dropped into the preview is saved where the app expects it:
// a whole song is first cut to the excerpt of its scene and brought to the level of the other clips (needs ffmpeg);
// a file that is already the excerpt is only levelled.
// (`reveal`: the second of the excerpt at which the scene shows the amount)
const CLIPS = { 10000: { name: "revenue-happy-nation-57-90-v1.mp3", from: 57, to: 90, reveal: 20 }, 20000: { name: "revenue-burn-this-shit-down-4-70-v1.mp3", from: 4, to: 70, reveal: 54 } };
const LIMIT = 120_000_000, LOUDNESS = -11;   // LUFS: the middle of the clips already in public/audio
const run = (command, args) => new Promise((done) => {
  let err = ""; const child = spawn(command, args, { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
  child.stderr.on("data", (chunk) => { err += chunk; if (err.length > 400_000) err = err.slice(-200_000); });
  child.on("error", () => done({ code: -1, err })); child.on("close", (code) => done({ code, err }));
});
// ffmpeg: FFMPEG_PATH, or "ffmpeg" in preview/celebrations/local.json (not in git), or whatever is on the PATH.
const ffmpeg = (async () => {
  const candidates = [process.env.FFMPEG_PATH];
  try { candidates.push(JSON.parse(await readFile(join(root, "preview/celebrations/local.json"), "utf8")).ffmpeg); } catch { /* no local settings */ }
  for (const candidate of [...candidates, "ffmpeg"]) if (candidate && (await run(candidate, ["-version"])).code === 0) return candidate;
  return null;
})();
/** Decoded sound of a stretch of a file: mono, 44.1 kHz, 16 bits. */
const samples = (tool, source, from, seconds) => new Promise((done) => {
  const chunks = [], child = spawn(tool, ["-hide_banner", "-nostdin", "-loglevel", "error", "-i", source, "-ss", String(from), "-t", String(seconds), "-map", "0:a:0", "-f", "s16le", "-ac", "1", "-ar", "44100", "-"], { stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
  child.stdout.on("data", (chunk) => chunks.push(chunk)); child.on("error", () => done(null)); child.on("close", (code) => done(code === 0 ? Buffer.concat(chunks) : null));
});
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) { const angle = -2 * Math.PI / len, wr = Math.cos(angle), wi = Math.sin(angle);
    for (let i = 0; i < n; i += len) { let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) { const a = i + k, b = a + len / 2, vr = re[b] * cr - im[b] * ci, vi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - vr; im[b] = im[a] - vi; re[a] += vr; im[a] += vi; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } } }
}
/**
 * The strongest hit of the music inside one second of a file (where the most new sound appears at once: a drop, a beat),
 * as seconds after the start of that second; null when nothing stands out.
 */
async function hitWithin(tool, source, second) {
  const rate = 44100, N = 1024, hop = 64, lead = 0.35, pcm = await samples(tool, source, second - lead, 1 + lead + 0.25);
  if (!pcm || pcm.length < rate) return null;
  const n = pcm.length / 2, hann = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)), flux = [];
  let before = null;
  for (let start = 0; start + N < n; start += hop) {
    const re = new Float32Array(N), im = new Float32Array(N);
    for (let i = 0; i < N; i++) re[i] = pcm.readInt16LE((start + i) * 2) / 32768 * hann[i];
    fft(re, im);
    const now = new Float32Array(N / 2); let rise = 0;
    for (let i = 1; i < N / 2; i++) { now[i] = Math.log1p(40 * Math.hypot(re[i], im[i])); if (before && now[i] > before[i]) rise += now[i] - before[i]; }
    // a frame is dated by the sound entering it: an attack shows as soon as it reaches the end of the window
    // (0.94: measured with bursts placed at known instants, the result is then within a millisecond)
    if (before) flux.push([(start + N * 0.94) / rate - lead, rise]);
    before = now;
  }
  // new sound per frame is spiky: the hit is where it piles up over ~25 ms
  const width = 6, piled = flux.map(([t], i) => { let sum = 0; for (let k = Math.max(0, i - width); k <= Math.min(flux.length - 1, i + width); k++) sum += flux[k][1]; return [t, sum]; });
  const sorted = piled.map((p) => p[1]).sort((a, b) => a - b), median = sorted[sorted.length >> 1] || 1e-9;
  let peak = -1;
  for (let i = 0; i < piled.length; i++) if (piled[i][0] >= 0 && piled[i][0] < 1 && (peak < 0 || piled[i][1] > piled[peak][1])) peak = i;
  if (peak < 0 || piled[peak][1] < median * 1.7) return null;
  // the attack itself: the first moment, shortly before that peak, at which new sound starts pouring in
  const first = Math.max(0, peak - 2 * width), top = Math.max(...flux.slice(first, peak + width + 1).map((f) => f[1]));
  for (let i = first; i <= peak + width && i < flux.length; i++) if (flux[i][1] >= top * 0.5) return Math.max(0, Math.min(0.999, flux[i][0]));
  return Math.max(0, Math.min(0.999, piled[peak][0]));
}
const clock = (s) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
async function saveClip(clip, body, snap = true) {
  const target = join(root, "public/audio", clip.name), length = clip.to - clip.from, tool = await ffmpeg;
  const replaced = await stat(target).then(() => true, () => false);
  if (!tool) {
    const mp3 = body.subarray(0, 3).toString("latin1") === "ID3" || (body[0] === 0xff && (body[1] & 0xe0) === 0xe0);
    if (!mp3) return { status: 400, message: "Sem ffmpeg neste PC só aceito um mp3 já cortado." };
    await writeFile(target, body);
    return { status: 200, replaced, message: `Guardado tal como veio (sem ffmpeg não corto): tem de ser já o trecho ${clock(clip.from)}–${clock(clip.to)}.` };
  }
  const dir = await mkdtemp(join(tmpdir(), "rf-clip-")), source = join(dir, "source"), out = join(dir, "out.mp3");
  try {
    await writeFile(source, body);
    // how long it is: decoded from start to end, so a file with a wrong or missing header still measures right
    const whole = await run(tool, ["-hide_banner", "-nostdin", "-i", source, "-map", "0:a:0", "-f", "null", "-"]);
    const times = [...whole.err.matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)], last = times[times.length - 1];
    if (whole.code !== 0 || !last) return { status: 400, message: "Não consegui ler áudio nesse ficheiro." };
    const duration = Number(last[1]) * 3600 + Number(last[2]) * 60 + Number(last[3]);
    const entire = duration >= clip.to - 0.25, excerpt = duration <= length + 1.5 && duration >= length - 1.5;
    if (!entire && !excerpt) return { status: 400, message: `Esse ficheiro tem ${clock(duration)}: nem é o trecho (${length} s) nem chega a ${clock(clip.to)} para eu o cortar.` };
    // The second written for the reveal is the one a player shows; the hit of the music falls somewhere inside it.
    // The cut starts that fraction later, so that the hit lands exactly on the scene's reveal.
    const hit = entire && snap ? await hitWithin(tool, source, clip.from + clip.reveal) : null;
    const shift = hit !== null && duration >= clip.to + hit ? Math.round(hit * 1000) / 1000 : 0;
    // (the seek comes after the input: decoded from the start, the cut lands on the exact sample whatever the format)
    const window = entire ? ["-ss", String(clip.from + shift), "-t", String(length)] : ["-t", String(length)];
    // level: integrated loudness of the excerpt itself, moved to the level of the other clips; a limiter only catches the peaks
    const meter = await run(tool, ["-hide_banner", "-nostdin", "-i", source, ...window, "-map", "0:a:0", "-af", "ebur128", "-f", "null", "-"]);
    const measured = [...meter.err.matchAll(/I:\s*(-?\d+(?:\.\d+)?) LUFS/g)].pop();
    const gain = measured ? Math.max(-14, Math.min(14, LOUDNESS - Number(measured[1]))) : 0;
    const made = await run(tool, ["-hide_banner", "-nostdin", "-y", "-i", source, ...window, "-map", "0:a:0", "-map_metadata", "-1",
      "-af", `volume=${gain.toFixed(2)}dB,alimiter=limit=0.89:level=false:latency=1`, "-ar", "44100", "-ac", "2", "-c:a", "libmp3lame", "-b:a", "160k", out]);
    if (made.code !== 0) return { status: 500, message: "O ffmpeg não conseguiu gravar o trecho." };
    await copyFile(out, target);
    const comma = (v, digits) => v.toFixed(digits).replace(".", ",");
    return { status: 200, replaced, cut: entire, shift, message: (entire ? `Cortei ${clock(clip.from)}–${clock(clip.to)} de um ficheiro de ${clock(duration)}` : `O ficheiro já era o trecho (${Math.round(duration)} s)`)
      + ` e acertei o volume pelo das outras músicas (${gain >= 0 ? "+" : "−"}${comma(Math.abs(gain), 1)} dB).`
      + (shift ? ` A batida de ${clock(clip.from + clip.reveal)} cai aos ${clock(clip.from + clip.reveal)},${String(Math.round(shift * 100)).padStart(2, "0")}: o trecho começa ${comma(shift, 2)} s mais tarde para ela bater em cima do número.`
        : entire && snap ? " Não encontrei uma batida destacada nesse segundo: cortei nos segundos certos." : "") };
  } finally { await rm(dir, { recursive: true, force: true }).catch(() => {}); }
}

createServer(async (request, response) => {
  const url = new URL(request.url, "http://localhost");
  let path = decodeURIComponent(url.pathname);
  if (request.method === "POST" && path.startsWith("/upload-audio/")) {
    const clip = CLIPS[path.split("/").pop()];
    const chunks = []; let size = 0;
    for await (const chunk of request) { size += chunk.length; if (size > LIMIT) break; chunks.push(chunk); }
    let result = { status: 400, message: "Só um ficheiro de áudio ou de vídeo com som (até 120 MB)." };
    if (clip && size <= LIMIT && size > 2000) { try { result = await saveClip(clip, Buffer.concat(chunks), url.searchParams.get("snap") !== "0"); } catch { result = { status: 500, message: "Não consegui guardar a música." }; } }
    response.writeHead(result.status, { "Content-Type": "application/json; charset=utf-8" }); return response.end(JSON.stringify({ ok: result.status === 200, ...result }));
  }
  if (path === "/dashboard") { response.writeHead(302, { Location: "/" }); return response.end(); }
  if (path === "/") path = "/index.html";
  // The preview's own files first, then the app's static assets (audio, flags, world map).
  const candidates = [inside(join(root, "preview/celebrations"), path), inside(join(root, "public"), path)].filter(Boolean);
  for (const file of candidates) {
    try {
      if (!(await stat(file)).isFile()) continue;
      const body = await readFile(file);
      response.writeHead(200, { "Content-Type": types[extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
      return response.end(body);
    } catch { /* try the next location */ }
  }
  response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
  response.end("Not found");
}).listen(port, "127.0.0.1", () => console.log(`\n  Celebrations preview → http://localhost:${port}/\n`));
