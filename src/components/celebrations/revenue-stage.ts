import type { RevenueMilestone } from "@/lib/revenue-milestones";

const CSS = `
.rf-celebration{position:fixed;inset:0;z-index:90;pointer-events:none;isolation:isolate;overflow:hidden;color:#fff;font-family:Inter,ui-sans-serif,system-ui,sans-serif}
.rf-celebration[hidden]{display:none!important}
.rf-celebration canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.rf-celebration-shade{position:absolute;inset:0;background:radial-gradient(ellipse at center,rgba(3,10,22,.6),rgba(3,10,22,.14) 65%,transparent);animation:rf-veil var(--rf-duration) both}
.rf-celebration-copy{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:24px;gap:15px;animation:rf-arrive var(--rf-duration) both;text-shadow:0 2px 30px #020813}
.rf-celebration-kicker{font-size:10px;letter-spacing:.36em;font-weight:650;text-transform:uppercase;color:var(--rf-color);display:flex;align-items:center;gap:16px}
.rf-celebration-kicker:before,.rf-celebration-kicker:after{content:"";display:block;width:clamp(18px,5vw,66px);height:1px;background:linear-gradient(90deg,transparent,var(--rf-color))}
.rf-celebration-kicker:after{transform:rotate(180deg)}
.rf-celebration-value{display:flex;align-items:baseline;gap:.14em;max-width:100%;font-size:clamp(58px,12vw,180px);font-weight:650;line-height:1.12;letter-spacing:-.065em;font-variant-numeric:tabular-nums;background:linear-gradient(115deg,#fff 20%,var(--rf-color) 55%,#fff 85%);background-clip:text;-webkit-background-clip:text;color:transparent;filter:drop-shadow(0 0 25px var(--rf-glow));white-space:nowrap}
.rf-celebration-value small{font-size:.36em;letter-spacing:-.03em;font-weight:450}
.rf-celebration-copy p{margin:0;font-size:12px;font-weight:450;letter-spacing:.13em;color:#dbe4f0}
.rf-celebration.private .rf-celebration-value{font-size:clamp(36px,7vw,92px);letter-spacing:-.04em}
.rf-celebration.reduced .rf-celebration-copy,.rf-celebration.reduced .rf-celebration-shade{animation:rf-soft var(--rf-duration) both}
@keyframes rf-arrive{0%,7%{opacity:0;transform:translateY(12px) scale(.88);filter:blur(14px)}19%,73%{opacity:1;transform:translateY(0) scale(1);filter:blur(0)}100%{opacity:0;transform:translateY(-10px) scale(1.025);filter:blur(5px)}}
@keyframes rf-veil{0%,100%{opacity:0}18%,73%{opacity:1}}
@keyframes rf-soft{0%,100%{opacity:0}15%,75%{opacity:1}}
@media(max-width:600px){.rf-celebration-copy{gap:12px}.rf-celebration-kicker{font-size:9px;letter-spacing:.24em}.rf-celebration-copy p{font-size:10px;letter-spacing:.08em}}
@media(prefers-reduced-motion:reduce){.rf-celebration-copy,.rf-celebration-shade{animation-name:rf-soft}}
`;
const PALETTES = ["#a9dfff", "#79d8ff", "#b5c3ff", "#cdb6ff", "#f7d69b", "#f9c9d7", "#e8d9ab", "#a5f3e3", "#d8bdff", "#ffe3a3"];
type Moment = { milestone: RevenueMilestone; currency: string; caption: string };

/** A finite, local-only overlay shared by the dashboard and the globe's shadow root. */
export function createRevenueStage(parent: HTMLElement, options: {
  privateNumbers: () => boolean;
  onStart?: (milestone: RevenueMilestone, color: string) => void;
}) {
  const layer = document.createElement("div");
  layer.className = "rf-celebration";
  layer.hidden = true;
  const style = document.createElement("style"); style.textContent = CSS;
  const shade = document.createElement("div"); shade.className = "rf-celebration-shade";
  const canvas = document.createElement("canvas"); canvas.setAttribute("aria-hidden", "true");
  const copy = document.createElement("div"); copy.className = "rf-celebration-copy";
  copy.setAttribute("role", "status"); copy.setAttribute("aria-live", "polite"); copy.setAttribute("aria-atomic", "true");
  const kicker = document.createElement("span"); kicker.className = "rf-celebration-kicker"; kicker.textContent = "REVFLOW · MARCO DO DIA";
  const value = document.createElement("strong"); value.className = "rf-celebration-value";
  const subtitle = document.createElement("p");
  copy.append(kicker, value, subtitle); layer.append(style, shade, canvas, copy); parent.append(layer);
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let active: Moment | null = null, queue: Moment[] = [], frame = 0, timer = 0, disposed = false, textKey = "";
  const ctx = canvas.getContext("2d");

  function privacy() {
    if (!active) return;
    const hidden = options.privateNumbers();
    const key = `${hidden}:${active.milestone.amount}:${active.currency}`;
    if (key === textKey) return;
    textKey = key;
    layer.classList.toggle("private", hidden);
    value.replaceChildren();
    if (hidden) { value.textContent = "Novo marco"; subtitle.textContent = "Mais um motivo para celebrar."; return; }
    const parts = new Intl.NumberFormat("pt-PT", { style: "currency", currency: active.currency, maximumFractionDigits: 0, minimumFractionDigits: 0 }).formatToParts(active.milestone.amount);
    const number = document.createElement("span"), symbol = document.createElement("small");
    number.textContent = parts.filter(part => part.type !== "currency").map(part => part.value).join("").trim();
    symbol.textContent = parts.find(part => part.type === "currency")?.value || active.currency;
    if (parts[0]?.type === "currency") value.append(symbol, number);
    else value.append(number, symbol);
    subtitle.textContent = active.caption;
  }
  function clear() {
    cancelAnimationFrame(frame); clearTimeout(timer); frame = timer = 0;
    active = null; textKey = ""; layer.hidden = true; value.replaceChildren(); subtitle.textContent = "";
    ctx?.clearRect(0, 0, canvas.width, canvas.height);
    canvas.width = canvas.height = 0; // Release the pixel buffer while the celebration is idle.
  }
  function cancel() { queue = []; clear(); }
  function next() {
    clear();
    if (disposed || document.hidden || !queue.length) { queue = []; return; }
    active = queue.shift()!;
    const { milestone } = active;
    const energy = milestone.energy;
    const color = PALETTES[Math.min(9, Math.max(0, Math.ceil(energy) - 1))];
    const duration = reduced.matches ? 2400 : milestone.major ? 3500 + energy * 220 : 3300;
    layer.style.setProperty("--rf-color", color);
    layer.style.setProperty("--rf-glow", `${color}45`);
    layer.style.setProperty("--rf-duration", `${duration}ms`);
    layer.classList.toggle("reduced", reduced.matches);
    // Restart the finite CSS animation when consecutive milestones are queued.
    copy.style.animation = shade.style.animation = "none";
    layer.hidden = false; void layer.offsetWidth;
    copy.style.animation = shade.style.animation = "";
    privacy();
    options.onStart?.(milestone, color);
    if (!reduced.matches && ctx) draw(duration, energy, color);
    timer = window.setTimeout(next, duration);
  }
  function draw(duration: number, energy: number, color: string) {
    if (!ctx) return;
    const w = layer.clientWidth, h = layer.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const x = w / 2, y = h / 2, radius = Math.min(w * .42, h * .37, 370);
    const count = Math.min(310, 54 + energy * 16), start = performance.now();
    const particles = Array.from({ length: count }, (_, i) => ({
      angle: Math.random() * Math.PI * 2,
      speed: .5 + Math.random() * 1.4,
      delay: energy >= 5 ? Math.floor(i / (count / 3)) * .55 : Math.random() * .25,
      size: .6 + Math.random() * (energy >= 5 ? 2.3 : 1.5),
      tilt: Math.random() * Math.PI, tint: i % 4 === 0 ? "#ffffff" : i % 7 === 0 && energy >= 6 ? "#b5c8ff" : color,
    }));
    const rings = 2 + Math.floor(energy / 2);
    const ease = (v: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, v)), 3);
    const render = (time: number) => {
      if (disposed || !active || document.hidden) { cancel(); return; }
      const t = (time - start) / 1000, progress = (time - start) / duration;
      ctx.clearRect(0, 0, w, h);
      const fade = Math.min(1, t * 2) * Math.min(1, (1 - progress) * 5);
      ctx.globalCompositeOperation = "lighter";
      const glow = ctx.createRadialGradient(x, y, 0, x, y, radius * 1.8);
      glow.addColorStop(0, `${color}18`); glow.addColorStop(.4, `${color}0d`); glow.addColorStop(1, `${color}00`);
      ctx.globalAlpha = fade; ctx.fillStyle = glow; ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < rings; i++) {
        const age = t - i * .14; if (age < 0) continue;
        const r = radius * (.5 + i * .13) * ease(age / 1.7);
        ctx.save(); ctx.translate(x, y); ctx.rotate((i % 2 ? -1 : 1) * (t * .04 + i * .43));
        ctx.globalAlpha = fade * Math.max(0, .48 - age * .07); ctx.strokeStyle = i % 3 ? color : "#fff";
        ctx.lineWidth = i === 0 ? 1.5 : .7;
        ctx.beginPath(); ctx.ellipse(0, 0, r, r * (i % 3 === 0 ? .45 : .85), 0, .25 + i, Math.PI * 2 - .3 + i); ctx.stroke(); ctx.restore();
      }
      if (energy >= 5) {
        const rays = 24 + Math.floor(energy * 3);
        for (let i = 0; i < rays; i++) {
          const angle = i / rays * Math.PI * 2 + t * .035;
          const inner = radius * (.9 + Math.sin(i * 12.3) * .12), outer = inner + (30 + energy * 5) * ease(t);
          ctx.globalAlpha = fade * .16; ctx.strokeStyle = color; ctx.lineWidth = i % 3 ? .5 : 1;
          ctx.beginPath(); ctx.moveTo(x + Math.cos(angle) * inner, y + Math.sin(angle) * inner);
          ctx.lineTo(x + Math.cos(angle) * outer, y + Math.sin(angle) * outer); ctx.stroke();
        }
      }
      for (const p of particles) {
        const age = t - p.delay - .18; if (age < 0) continue;
        const distance = radius * (.15 + p.speed * ease(age / 3.8));
        const px = x + Math.cos(p.angle) * distance, py = y + Math.sin(p.angle) * distance * .83 + age * age * (energy >= 8 ? 9 : 3);
        ctx.save(); ctx.translate(px, py); ctx.rotate(p.tilt + age * .55);
        ctx.globalAlpha = fade * Math.max(0, 1 - age / 6) * (.55 + .45 * Math.sin(age * 2 + p.angle) ** 2);
        ctx.fillStyle = p.tint;
        if (energy >= 8 && p.size > 2) { ctx.fillRect(-p.size, -.6, p.size * 2, 1.2); ctx.fillRect(-.6, -p.size, 1.2, p.size * 2); }
        else { ctx.beginPath(); ctx.arc(0, 0, p.size, 0, Math.PI * 2); ctx.fill(); }
        ctx.restore();
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
      if (progress < 1) frame = requestAnimationFrame(render);
    };
    frame = requestAnimationFrame(render);
  }
  const onVisibility = () => { if (document.hidden) cancel(); };
  const onMotion = () => { if (active) cancel(); };
  document.addEventListener("visibilitychange", onVisibility);
  reduced.addEventListener("change", onMotion);
  return {
    privacy, cancel,
    show(milestones: RevenueMilestone[], currency: string, caption = "em faturação hoje") {
      if (disposed || document.hidden) return;
      queue.push(...milestones.map(milestone => ({ milestone, currency, caption })));
      // Reconciliations and accelerated replay can cross many thresholds at once.
      if (queue.length > 4) queue = [queue.reduce((best, item) => item.milestone.energy >= best.milestone.energy ? item : best)];
      if (!active) next();
    },
    destroy() { disposed = true; cancel(); document.removeEventListener("visibilitychange", onVisibility); reduced.removeEventListener("change", onMotion); layer.remove(); },
  };
}
