// What the 10 000 and 20 000 sequences do to the interface that is really on screen: its panels
// crack and fall apart as glass (and with them the glass of the screen itself), or catch fire from
// sparks and burn away as paper does: from holes that spread, edged in ember.
//
// Nothing is destroyed. The panels are hidden behind copies of themselves (the shards) or masked,
// and `restore()` removes every trace: the live view underneath kept updating all along.
import { clamp, seg, smooth, easeOut, rng } from "./kit";

const SHARD_CSS = `
.rf-shards{position:fixed;inset:0;z-index:60;pointer-events:none;overflow:hidden;perspective:1500px;contain:strict}
.rf-shards *{animation:none!important;transition:none!important}
.rf-shards .card,.rf-shards .chip{backdrop-filter:none!important;-webkit-backdrop-filter:none!important;background:rgba(13,17,24,.92)!important}
.rf-shard{position:absolute;will-change:transform,opacity;backface-visibility:visible}
.rf-shard>.rf-shard-in{position:absolute;inset:0}
.rf-shard .rf-ghost{display:block!important;position:absolute!important;inset:0!important;margin:0!important;padding:0!important;border:0!important;background:none!important;gap:0!important;overflow:visible!important;
  min-height:0!important;max-height:none!important;width:auto!important;height:auto!important;mask:none!important;-webkit-mask:none!important;filter:none!important;transform:none!important}
.rf-shard .rf-piece{position:absolute!important;inset:0!important;margin:0!important;width:auto!important;height:auto!important;max-height:none!important;visibility:visible!important}
.rf-shard:after{content:"";position:absolute;inset:0;background:linear-gradient(115deg,transparent 30%,rgba(255,244,214,var(--glint,0)) 50%,transparent 70%);pointer-events:none}
.rf-cracks{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.rf-cracks path{fill:none;stroke-linecap:round;stroke-linejoin:round}
.rf-pane{position:absolute;left:0;top:0;overflow:visible;will-change:transform,opacity;backface-visibility:visible;display:none}
.rf-broken{visibility:hidden!important}
`;
const SVG = "http://www.w3.org/2000/svg";

/** Voronoi cell of site `i` inside a w×h box: the box clipped by every bisector. */
function cell(sites, i, w, h) {
  let poly = [[0, 0], [w, 0], [w, h], [0, h]];
  const [ax, ay] = sites[i];
  for (let j = 0; j < sites.length && poly.length; j++) {
    if (j === i) continue;
    const [bx, by] = sites[j], nx = bx - ax, ny = by - ay, c = (bx * bx + by * by - ax * ax - ay * ay) / 2;
    const out = [];
    for (let k = 0; k < poly.length; k++) {
      const p = poly[k], q = poly[(k + 1) % poly.length];
      const dp = p[0] * nx + p[1] * ny - c, dq = q[0] * nx + q[1] * ny - c;
      if (dp <= 0) out.push(p);
      if ((dp < 0 && dq > 0) || (dp > 0 && dq < 0)) { const u = dp / (dp - dq); out.push([p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u]); }
    }
    poly = out;
  }
  return poly;
}

/**
 * Break the host's panels into glass. `impacts` are seconds on the sequence's timeline (one per
 * panel, in order) and `shatter` is when everything lets go. Each blow also sends long fractures
 * out across the screen, and at `shatter` the glass of the screen falls with the panels.
 * `apply(t)` poses every piece for that second, so it can be scrubbed by the music's clock.
 */
export function createShatter(host, { impacts, shatter, seed = 7 }) {
  // (never the copies inside a layer of shards that is still on the page)
  const root = host.root, panels = host.panels().filter((panel) => !panel.closest?.(".rf-shards")), r = rng(seed);
  const W = window.innerWidth, H = window.innerHeight, diagonal = Math.hypot(W, H);
  const layer = document.createElement("div");
  layer.className = "rf-shards";
  const style = document.createElement("style"); style.textContent = SHARD_CSS;
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "rf-cracks");
  root.append(style);
  /** A fracture as three strokes: its shadow, the light it scatters, the bright line of the break itself. */
  const stroke = (d, weight = 1) => [["rgba(0,0,0,.42)", 1.3 * weight, "translate(1.1 1.3)"], ["rgba(255,236,190,.26)", 3.4 * weight, ""], ["rgba(255,255,255,.94)", 1.1 * weight, ""]].map(([colour, width, shift]) => {
    const path = document.createElementNS(SVG, "path"); path.setAttribute("d", d); path.setAttribute("stroke", colour); path.setAttribute("stroke-width", width.toFixed(2)); if (shift) path.setAttribute("transform", shift);
    svg.append(path); return path; });
  const hide = (paths, length) => { for (const path of paths) { path.style.strokeDasharray = `${length}`; path.style.strokeDashoffset = `${length}`; } };
  const groups = [];
  panels.forEach((panel, index) => {
    const box = panel.getBoundingClientRect();
    if (box.width < 4 || box.height < 4) return;
    const w = box.width, h = box.height;
    const count = clamp(Math.round((w * h) / 21000), 5, 20);
    // the blow lands somewhere inside; shards are smaller around it, as in real glass
    const hit = [w * (0.25 + r() * 0.5), h * (0.25 + r() * 0.5)], reach = Math.hypot(Math.max(hit[0], w - hit[0]), Math.max(hit[1], h - hit[1]));
    const sites = [];
    for (let i = 0; i < count; i++) {
      const a = r() * Math.PI * 2, d = reach * Math.pow(r(), 1.5) * 1.05;
      sites.push([clamp(hit[0] + Math.cos(a) * d, 2, w - 2), clamp(hit[1] + Math.sin(a) * d, 2, h - 2)]);
    }
    // the chain of ancestors, so selectors such as ".kpis b" still style the copies
    const chain = [];
    for (let e = panel.parentElement; e && e !== root && e.id !== "app"; e = e.parentElement) chain.unshift(e);
    const sourceCanvases = [...panel.querySelectorAll("canvas")];
    const shards = [], edges = new Map();
    for (let i = 0; i < sites.length; i++) {
      const poly = cell(sites, i, w, h);
      if (poly.length < 3) continue;
      const cx = poly.reduce((a, p) => a + p[0], 0) / poly.length, cy = poly.reduce((a, p) => a + p[1], 0) / poly.length;
      const el = document.createElement("div");
      el.className = "rf-shard";
      el.style.cssText = `left:${box.left}px;top:${box.top}px;width:${w}px;height:${h}px;clip-path:polygon(${poly.map((p) => `${p[0].toFixed(1)}px ${p[1].toFixed(1)}px`).join(",")});transform-origin:${cx.toFixed(1)}px ${cy.toFixed(1)}px`;
      let inner = document.createElement("div"); inner.className = "rf-shard-in"; el.append(inner);
      for (const ancestor of chain) { const ghost = document.createElement(ancestor.tagName); ghost.className = ancestor.className + " rf-ghost"; if (ancestor.id) ghost.id = ancestor.id; inner.append(ghost); inner = ghost; }
      const copy = panel.cloneNode(true);
      copy.classList.add("rf-piece"); copy.classList.remove("rf-broken");
      copy.querySelectorAll("canvas").forEach((canvas, k) => { const from = sourceCanvases[k]; if (!from?.width) return; canvas.width = from.width; canvas.height = from.height; try { canvas.getContext("2d").drawImage(from, 0, 0); } catch { /* a blank chart on one shard */ } });
      inner.append(copy);
      layer.append(el);
      const dx = cx - hit[0], dy = cy - hit[1], dist = Math.hypot(dx, dy) || 1;
      shards.push({ el, dist, dir: [dx / dist, dy / dist], speed: 260 + r() * 620, lift: -120 - r() * 420, spin: [(r() - 0.5) * 2, (r() - 0.5) * 2, (r() - 0.5) * 1.2], rate: 140 + r() * 520, depth: (r() - 0.35) * 900, lag: r() * 0.16, jolt: [(r() - 0.5) * 2.6, (r() - 0.5) * 2.6, (r() - 0.5) * 0.7] });
      for (let k = 0; k < poly.length; k++) {
        const p = poly[k], q = poly[(k + 1) % poly.length];
        // skip the panel's own border; keep each shared edge once
        const border = (v) => (Math.abs(v[0]) < 0.5 || Math.abs(v[0] - w) < 0.5 || Math.abs(v[1]) < 0.5 || Math.abs(v[1] - h) < 0.5);
        if (border(p) && border(q) && (Math.abs(p[0] - q[0]) < 0.5 || Math.abs(p[1] - q[1]) < 0.5)) continue;
        const key = [p, q].map((v) => `${Math.round(v[0])},${Math.round(v[1])}`).sort().join("|");
        if (!edges.has(key)) edges.set(key, [p, q]);
      }
    }
    const lines = [];
    for (const [p, q] of edges.values()) {
      // each crack runs outwards from the blow, with a small kink so it is not ruler-straight
      const near = Math.hypot(p[0] - hit[0], p[1] - hit[1]) <= Math.hypot(q[0] - hit[0], q[1] - hit[1]) ? [p, q] : [q, p];
      const mid = [(p[0] + q[0]) / 2 + (r() - 0.5) * 7, (p[1] + q[1]) / 2 + (r() - 0.5) * 7];
      const d = `M${(box.left + near[0][0]).toFixed(1)} ${(box.top + near[0][1]).toFixed(1)}L${(box.left + mid[0]).toFixed(1)} ${(box.top + mid[1]).toFixed(1)}L${(box.left + near[1][0]).toFixed(1)} ${(box.top + near[1][1]).toFixed(1)}`;
      const length = Math.hypot(mid[0] - near[0][0], mid[1] - near[0][1]) + Math.hypot(near[1][0] - mid[0], near[1][1] - mid[1]);
      const paths = stroke(d); hide(paths, length);
      lines.push({ paths, length, from: Math.hypot(near[0][0] - hit[0], near[0][1] - hit[1]) / reach, last: -1 });
    }
    groups.push({ panel, shards, lines, at: impacts[index % impacts.length], reach, go: shatter + (index % 4) * 0.07, pan: clamp(((box.left + w / 2) / Math.max(1, W)) * 2 - 1, -1, 1), area: w * h, origin: [box.left + hit[0], box.top + hit[1]] });
  });

  // ---- the glass of the screen: round every blow a web — crushed glass at the point itself, cracks running out from it
  // (a few of them far across the screen), and rings that join them, as a pane breaks when it is struck
  const fractures = [];
  const add = (points, weight, at) => {
    let d = `M${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)}`, length = 0;
    for (let i = 1; i < points.length; i++) { d += `L${points[i][0].toFixed(1)} ${points[i][1].toFixed(1)}`; length += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]); }
    const paths = stroke(d, weight); hide(paths, length); fractures.push({ paths, length, at, last: -1 });
  };
  for (const g of groups) {
    const [ox, oy] = g.origin, count = 8 + Math.floor(r() * 4), turn = r() * Math.PI * 2, rays = [];
    for (let k = 0; k < count; k++) {
      // most cracks stop within a hand's breadth or two; two or three run far
      const far = k % 4 === 0, reach = far ? diagonal * (0.16 + r() * 0.24) : 70 + r() * 190;
      let a = turn + (k / count) * Math.PI * 2 + (r() - 0.5) * 0.5, x = ox, y = oy, length = 0;
      const points = [[x, y, 0]];
      while (length < reach) {
        a += r() < 0.2 ? (r() - 0.5) * 0.55 : (r() - 0.5) * 0.09;      // straight, and now and then a jump to a new line
        const step = Math.min(reach - length + 1, 34 + r() * 70); x += Math.cos(a) * step; y += Math.sin(a) * step; length += step; points.push([x, y, length]);
        if (far && r() < 0.3 && length > 60 && length < reach * 0.8) {   // a fork leaves the main line and dies sooner
          let fa = a + (r() < 0.5 ? -1 : 1) * (0.4 + r() * 0.5), fx = x, fy = y; const fork = [[fx, fy]], n = 2 + Math.floor(r() * 3);
          for (let i = 0; i < n; i++) { fa += (r() - 0.5) * 0.2; const l = 30 + r() * 60; fx += Math.cos(fa) * l; fy += Math.sin(fa) * l; fork.push([fx, fy]); }
          add(fork, 0.62, g.at + 0.03 + (length / reach) * 0.08);
        }
      }
      add(points, far ? 1 : 0.8, g.at);
      rays.push({ points, reach });
    }
    // where a ray is at a given distance from the blow
    const at = (ray, dist) => { const p = ray.points; for (let i = 1; i < p.length; i++) if (p[i][2] >= dist) { const u = (dist - p[i - 1][2]) / (p[i][2] - p[i - 1][2] || 1); return [p[i - 1][0] + (p[i][0] - p[i - 1][0]) * u, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * u]; } return null; };
    // the rings: between neighbouring cracks, at two or three distances, never quite closed
    for (const ring of [22 + r() * 22, 62 + r() * 44, 130 + r() * 70]) for (let k = 0; k < rays.length; k++) {
      if (r() < 0.3) continue;
      const a = at(rays[k], ring * (0.9 + r() * 0.2)), b = at(rays[(k + 1) % rays.length], ring * (0.9 + r() * 0.2));
      if (a && b) add([a, [(a[0] + b[0]) / 2 + (r() - 0.5) * 5, (a[1] + b[1]) / 2 + (r() - 0.5) * 5], b], 0.7, g.at + 0.02 + ring / 2600);
    }
    // the point itself: a star of crushed glass
    for (let k = 0; k < 12; k++) { const a = r() * Math.PI * 2, l = 5 + r() * 15; add([[ox + Math.cos(a) * 2, oy + Math.sin(a) * 2], [ox + Math.cos(a) * l, oy + Math.sin(a) * l]], 1.25, g.at); }
  }
  // …and the pieces it falls in: large panes of clear glass, each catching the light on one edge as it turns
  const panes = [];
  if (groups.length) {
    const sites = []; for (let i = 0; i < 38; i++) sites.push([W * (0.03 + r() * 0.94), H * (0.03 + r() * 0.94)]);
    for (let i = 0; i < sites.length; i++) {
      const poly = cell(sites, i, W, H);
      if (poly.length < 3) continue;
      const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0;
      if (w < 8 || h < 8) continue;
      const el = document.createElementNS(SVG, "svg"); el.setAttribute("class", "rf-pane"); el.setAttribute("width", w.toFixed(0)); el.setAttribute("height", h.toFixed(0)); el.setAttribute("viewBox", `0 0 ${w.toFixed(1)} ${h.toFixed(1)}`);
      const id = `rf-g${seed}-${i}`, slant = r() * 360;
      el.innerHTML = `<defs><linearGradient id="${id}" gradientTransform="rotate(${slant.toFixed(0)} .5 .5)"><stop offset="0" stop-color="#fff" stop-opacity=".015"/><stop offset=".45" stop-color="#eaf4ff" stop-opacity=".035"/><stop offset=".5" stop-color="#fff" stop-opacity=".13"/><stop offset=".55" stop-color="#dfeeff" stop-opacity=".04"/><stop offset="1" stop-color="#fff" stop-opacity=".015"/></linearGradient></defs>`
        + `<polygon points="${poly.map((p) => `${(p[0] - x0).toFixed(1)},${(p[1] - y0).toFixed(1)}`).join(" ")}" fill="url(#${id})" stroke="rgba(255,255,255,.5)" stroke-width="1" stroke-linejoin="round"/>`;
      el.style.left = `${x0.toFixed(1)}px`; el.style.top = `${y0.toFixed(1)}px`; el.style.transformOrigin = `${(w / 2).toFixed(1)}px ${(h / 2).toFixed(1)}px`;
      layer.append(el);
      const cx = x0 + w / 2 - W / 2, cy = y0 + h / 2 - H / 2, far = Math.hypot(cx, cy) || 1;
      panes.push({ el, dir: [cx / far, cy / far], speed: 90 + r() * 260, lift: -60 - r() * 260, spin: [(r() - 0.5) * 2, (r() - 0.5) * 2, (r() - 0.5) * 0.9], rate: 70 + r() * 260, depth: (r() - 0.3) * 700, lag: 0.02 + (far / diagonal) * 0.22 + r() * 0.08, shown: false });
    }
  }
  layer.append(svg);
  let armed = false, gone = false;
  // The copies are laid out and painted now, all but invisible over the real panels, so the first
  // blow does not have to wait for sixty pieces of glass to be drawn (that was a quarter of a second of still picture).
  layer.style.opacity = "0.01"; root.append(layer);
  const arm = () => { if (armed) return; armed = true; layer.style.opacity = ""; for (const g of groups) g.panel.classList.add("rf-broken"); };
  const first = groups.length ? Math.min(...groups.map((g) => g.at), shatter) : shatter;
  return {
    panels: groups.length,
    /** When each panel is struck and when it lets go, and where on the screen: for the sounds. */
    events: groups.map((g) => ({ impact: g.at, go: g.go, pan: g.pan, weight: clamp(g.area / 160000, 0.35, 1) })),
    apply(t) {
      if (gone || !groups.length) return;
      if (t < first - 0.02) return;
      arm();
      let alive = false, shake = 0;
      for (const g of groups) {
        const cracked = seg(t, g.at, g.at + 0.5), jolt = Math.max(0, 1 - seg(t, g.at, g.at + 0.22)) * (t >= g.at ? 1 : 0);
        shake = Math.max(shake, jolt * 0.5);
        for (const line of g.lines) {
          const k = clamp((cracked * 1.35 - line.from) / 0.35);
          if (k !== line.last) { line.last = k; for (const path of line.paths) path.style.strokeDashoffset = `${line.length * (1 - k)}`; }
        }
        for (const s of g.shards) {
          const age = t - g.go - s.lag;
          if (age <= 0) {
            // cracked but still in the frame: every piece sits a hair off its neighbours and shivers on the blow
            const off = cracked * 1.6;
            s.el.style.transform = `translate3d(${(s.dir[0] * off + s.jolt[0] * jolt * 2.2).toFixed(2)}px,${(s.dir[1] * off + s.jolt[1] * jolt * 2.2).toFixed(2)}px,0) rotate(${(s.jolt[2] * cracked * 0.5).toFixed(3)}deg)`;
            s.el.style.setProperty("--glint", (jolt * 0.16).toFixed(3));
            alive = true;
          } else if (age < 1.9) {
            const x = s.dir[0] * s.speed * age * (1 - age * 0.12), y = s.dir[1] * s.speed * age * 0.6 + s.lift * age + 1500 * age * age;
            const fade = 1 - smooth(1.0, 1.85, age);
            s.el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,${(s.depth * age).toFixed(1)}px) rotate3d(${s.spin[0].toFixed(3)},${s.spin[1].toFixed(3)},${s.spin[2].toFixed(3)},${(s.rate * age).toFixed(1)}deg)`;
            s.el.style.opacity = fade.toFixed(3);
            s.el.style.setProperty("--glint", (0.26 * Math.max(0, 1 - age * 2.5)).toFixed(3));
            alive = true;
          } else if (s.el.style.display !== "none") s.el.style.display = "none";
        }
      }
      // the fractures of the screen: most of each one at once, the rest creeping on for half a second
      for (const f of fractures) {
        const k = t < f.at ? 0 : 0.74 * easeOut(seg(t, f.at, f.at + 0.1), 3) + 0.26 * smooth(f.at + 0.1, f.at + 0.62, t);
        if (k !== f.last) { f.last = k; for (const path of f.paths) path.style.strokeDashoffset = `${f.length * (1 - k)}`; }
      }
      svg.style.opacity = (1 - smooth(shatter - 0.02, shatter + 0.16, t)).toFixed(3);
      // the screen lets go with the panels: its panes drop out of the frame
      for (const p of panes) {
        const age = t - shatter - p.lag;
        if (age <= 0) { if (p.shown) { p.shown = false; p.el.style.display = "none"; } continue; }
        if (age < 2.1) {
          if (!p.shown) { p.shown = true; p.el.style.display = "block"; }
          const x = p.dir[0] * p.speed * age, y = p.dir[1] * p.speed * age * 0.5 + p.lift * age + 1350 * age * age;
          p.el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,${(p.depth * age).toFixed(1)}px) rotate3d(${p.spin[0].toFixed(3)},${p.spin[1].toFixed(3)},${p.spin[2].toFixed(3)},${(p.rate * age).toFixed(1)}deg)`;
          p.el.style.opacity = (Math.min(1, age * 14) * (1 - smooth(1.1, 2.0, age))).toFixed(3);
          alive = true;
        } else if (p.shown) { p.shown = false; p.el.style.display = "none"; }
      }
      // every blow is felt: the glass jumps a few pixels and settles
      const let_go = t >= shatter ? Math.exp(-(t - shatter) * 7) : 0, amount = shake * 3 + let_go * 7;
      layer.style.transform = amount > 0.05 ? `translate(${(Math.sin(t * 91) * amount).toFixed(2)}px,${(Math.cos(t * 77) * amount).toFixed(2)}px)` : "";
      // every piece has fallen: drop the copies, keep the real panels hidden until restore()
      if (!alive && t > shatter + 2.3) { gone = true; layer.remove(); }
    },
    restore() { gone = true; layer.remove(); for (const g of groups) g.panel.classList.remove("rf-broken"); style.remove(); },
  };
}

/** How many panels, and how many seats of fire on each, the shader of the burning page can follow. */
export const BURN_PANELS = 14, BURN_SEATS = 6;

/**
 * Burn the host's panels as paper burns. A spark comes up out of a bottom corner of the screen and
 * lands on the nearest panel; where it lands the panel scorches, chars, and a hole opens that
 * spreads, ragged, edged in ember. Sparks thrown off that fire light the next panel, and the next,
 * until by `span` seconds there is nothing left.
 *
 * `apply(t)` cuts the real panels for that second (round holes: the shader lays the ragged char
 * over their edge, so no circle is ever seen) and returns, per panel, what the shader needs:
 * `{ x, y, w, h, ragged, lit, seats: [[x, y, radius, caughtAt, fromX, fromY, arc], …] }` in CSS pixels.
 */
// To the browser the cut in a panel is the same thing from before the fire starts until the page is put back: six round
// holes and one filter of four steps. Only the numbers in them change. (The first time a panel is given a real mask, or a
// filter of another kind, the browser takes a fifth of a second to set that panel apart — the picture stood still for it,
// once per panel, in the middle of the fire.)
const CUT_PROPS = ["-webkit-mask-image", "mask-image", "-webkit-mask-composite", "mask-composite", "-webkit-mask-repeat", "mask-repeat"];
const PARKED = "radial-gradient(circle at -9999px -9999px,transparent 0px,#000 1px)";
const UNTOUCHED = new WeakMap();
/** Cut `holes` (up to BURN_SEATS round ones) in a panel and brown it by `heat` (0–1). With no holes and no heat it looks as it did. */
function cut(el, holes, heat) {
  if (!UNTOUCHED.has(el)) UNTOUCHED.set(el, { props: CUT_PROPS.map((name) => el.style.getPropertyValue(name)), filter: el.style.filter, opacity: el.style.opacity });
  const mask = Array.from({ length: BURN_SEATS }, (_, i) => holes[i] || PARKED).join(",");
  el.style.setProperty("-webkit-mask-image", mask); el.style.setProperty("mask-image", mask);
  el.style.setProperty("-webkit-mask-repeat", "no-repeat"); el.style.setProperty("mask-repeat", "no-repeat");
  el.style.setProperty("-webkit-mask-composite", "source-in"); el.style.setProperty("mask-composite", "intersect");
  // the heat reaches a panel before the flames do: it yellows, then browns
  el.style.filter = `sepia(${(heat * 0.85).toFixed(2)}) saturate(${(1 + heat * 0.9).toFixed(2)}) hue-rotate(${(-16 * heat).toFixed(1)}deg) brightness(${(1 + 0.12 * Math.sin(heat * Math.PI) - heat * 0.22).toFixed(2)})`;
}
/** Put a panel back exactly as it was before the first cut. */
function mend(el) {
  const was = UNTOUCHED.get(el); if (!was) return;
  UNTOUCHED.delete(el); el.style.filter = was.filter; el.style.opacity = was.opacity;
  CUT_PROPS.forEach((name, i) => { if (was.props[i]) el.style.setProperty(name, was.props[i]); else el.style.removeProperty(name); });
}
/**
 * Long before a fire (while its scene is being built): give every panel its cut, still whole. Nothing changes to the eye,
 * and the browser has every panel set apart by the time anything burns. `release()` puts them back.
 */
export function primeBurn(host) {
  const panels = host.panels().filter((el) => !el.closest?.(".rf-shards"));
  for (const el of panels) cut(el, [], 0);
  return { release() { for (const el of panels) mend(el); } };
}
export function createBurn(host, { span = 5, each = 2.4, seed = 11 } = {}) {
  const r = rng(seed), W = window.innerWidth, H = window.innerHeight;
  const panels = host.panels().filter((el) => !el.closest?.(".rf-shards")).map((el) => ({ el, box: el.getBoundingClientRect() })).filter((p) => p.box.width > 4 && p.box.height > 4).slice(0, BURN_PANELS);
  const corner = (p) => Math.min(Math.hypot(p.box.left, H - p.box.bottom), Math.hypot(W - p.box.right, H - p.box.bottom));
  const far = panels.reduce((m, p) => Math.max(m, corner(p)), 1), FLIGHT = 0.6;
  for (const p of panels) {
    p.start = FLIGHT * 0.75 + (corner(p) / far) * Math.max(0, span - each - FLIGHT * 0.75 - 0.15);
    p.last = ""; cut(p.el, [], 0);
  }
  // each panel in the order it catches: the fire of one throws the spark that lights the next
  const order = [...panels].sort((a, b) => a.start - b.start);
  order.forEach((p, n) => {
    const { left, top, width: w, height: h } = p.box, cx = left + w / 2, cy = top + h / 2;
    // how ragged its burning edge is: finer on a small card than on a tall list
    p.ragged = clamp(Math.min(w, h) * 0.15, 6, 17);
    // where its sparks come from: the nearer bottom corner of the screen for the first ones, then a panel already alight
    const lit = order.slice(Math.max(0, n - 3), n).sort((a, b) => Math.hypot(a.box.left + a.box.width / 2 - cx, a.box.top + a.box.height / 2 - cy) - Math.hypot(b.box.left + b.box.width / 2 - cx, b.box.top + b.box.height / 2 - cy))[0];
    const source = n < 2 || !lit ? [cx < W / 2 ? -30 : W + 30, H + 40] : [lit.box.left + lit.box.width * (0.3 + r() * 0.4), lit.box.top + lit.box.height * (0.3 + r() * 0.4)];
    const seats = clamp(Math.round((w * h) / 9000) + 1, 2, BURN_SEATS), towards = Math.atan2(source[1] - cy, source[0] - cx);
    const corners = (x, y) => Math.max(Math.hypot(x - left, y - top), Math.hypot(left + w - x, y - top), Math.hypot(x - left, top + h - y), Math.hypot(left + w - x, top + h - y));
    // the first seat is where the spark lands, near the edge that faces where it came from: that one will take the whole panel
    const x0 = clamp(cx + Math.cos(towards) * w * 0.34 + (r() - 0.5) * w * 0.2, left + 6, left + w - 6), y0 = clamp(cy + Math.sin(towards) * h * 0.34 + (r() - 0.5) * h * 0.2, top + 5, top + h - 5), reach0 = corners(x0, y0) + p.ragged * 1.4;
    p.seats = [{ x: x0, y: y0, reach: reach0, at: p.start, from: source, arc: 40 + r() * 90 + Math.hypot(source[0] - x0, source[1] - y0) * 0.16 }];
    // the others are where the fire jumps ahead of itself: each catches a little before the front would have reached it,
    // and bulges out of it, so the edge that advances is never a circle
    const long = w >= h;
    for (let j = 1; j < BURN_SEATS; j++) {
      if (j >= seats) { p.seats.push(null); continue; }
      const u = (j - 0.5 + (r() - 0.5) * 0.7) / (seats - 1), v = 0.18 + r() * 0.64, x = left + w * (long ? clamp(u, 0.06, 0.94) : v), y = top + h * (long ? v : clamp(u, 0.06, 0.94));
      const away = Math.hypot(x - x0, y - y0), at = p.start + each * clamp(0.07 + 0.45 * (away / reach0) + (r() - 0.5) * 0.1, 0.06, 0.6);
      p.seats.push({ x, y, reach: Math.min(w, h) * (0.5 + r() * 0.5) + away * 0.25, at, from: j === 1 ? [x0, y0] : [x, y], arc: j === 1 ? 26 + away * 0.3 : 0 });
    }
  });
  let restored = false;
  return {
    count: panels.length,
    apply(t) {
      const out = [];
      for (const p of panels) {
        const k = seg(t, p.start, p.start + each), m = p.ragged;
        // a seat of fire: nothing, then a scorch that darkens (its radius still below zero), then a hole that
        // opens and gathers speed; every one of them has taken the whole panel by the end
        const seats = p.seats.map((s) => { if (!s) return [0, 0, -1e4, 1e4, 0, 0, 0];
          const u = clamp((t - s.at) / (p.start + each - s.at), 0, 1.3), radius = t < s.at ? -1e4 : -6 * m + (s.reach + 6 * m) * (0.3 * u + 0.7 * Math.pow(u, 1.8));
          return [s.x, s.y, radius, s.at, s.from[0], s.from[1], s.arc]; });
        out.push({ x: p.box.left, y: p.box.top, w: p.box.width, h: p.box.height, ragged: m, lit: t > p.start - FLIGHT && t < p.start + each * 1.3 ? 1 : 0, gone: k >= 1, seats });
        if (restored) continue;
        const heat = smooth(p.start - 0.1, p.start + each * 0.7, t);
        // When the holes are about to close over the last of a panel, the panel is dropped from the picture as it stands, a
        // sliver short of gone (the sliver is under the char the shader draws). A panel is never cut away to nothing: at the
        // moment one was, the browser stood still for a quarter of a second.
        const open = (x, y) => !seats.some((s) => Math.hypot(x - s[0], y - s[1]) < s[2] + m * 1.25 + 30);
        let left = k >= 1 ? 0 : 1; if (left) { left = 0; for (let i = 0; i <= 12 && !left; i++) for (let j = 0; j <= 12; j++) if (open(p.box.left + (p.box.width * i) / 12, p.box.top + (p.box.height * j) / 12)) { left = 1; break; } }
        if (!left) { if (!p.dropped) { p.dropped = true; p.el.style.opacity = "0"; } continue; }
        // (run backwards — the end of the 20 000 — a panel that had gone comes back as it went: out of its last sliver)
        if (p.dropped) { p.dropped = false; p.el.style.opacity = UNTOUCHED.get(p.el)?.opacity ?? ""; p.last = ""; }
        // the real panel is cut round, a little wider than the fire has eaten: the char drawn over it has the ragged edge
        const holes = seats.filter((s) => s[2] + m * 1.25 > 0.5).map((s) => { const wide = s[2] + m * 1.25;
          return `radial-gradient(circle at ${(s[0] - p.box.left).toFixed(1)}px ${(s[1] - p.box.top).toFixed(1)}px,transparent ${wide.toFixed(1)}px,#000 ${(wide + 1).toFixed(1)}px)`; });
        const key = `${holes.join()}|${Math.round(heat * 50)}`;
        if (key === p.last) continue;
        p.last = key; cut(p.el, holes, heat);
      }
      return out;
    },
    restore() {
      if (restored) return;
      restored = true;
      for (const p of panels) mend(p.el);
    },
  };
}

/** Take away whatever is still smouldering over a page (a new sequence is starting, or the last one is being put away). */
export function clearAfterglow(host) { for (const el of host?.root?.querySelectorAll?.(".rf-afterglow") ?? []) el.remove(); }
/**
 * After the 20 000: the page is back exactly as it was, and for a few seconds it still smoulders. Nothing of the page is
 * touched — this is a layer over it: an edge of ember round every panel that was burnt, fading; cinders coming down past
 * them; the heat of it all in the corners of the screen. It removes itself (`seconds` later, or as soon as the page goes).
 */
const AFTERGLOW_CSS = `
.rf-afterglow{position:fixed;inset:0;z-index:61;pointer-events:none;overflow:hidden;contain:strict}
.rf-afterglow canvas{position:absolute;inset:0;width:100%;height:100%}
.rf-afterglow i{position:absolute;display:block;border-radius:14px;mix-blend-mode:screen;will-change:opacity}
.rf-afterglow b{position:absolute;inset:0;display:block;background:radial-gradient(ellipse at 50% 50%,transparent 52%,rgba(255,84,10,.2) 100%);mix-blend-mode:screen;will-change:opacity}`;
export function createAfterglow(host, { seconds = 4.2 } = {}) {
  clearAfterglow(host);
  const root = host?.root; if (!root?.isConnected) return { stop() {} };
  const W = window.innerWidth, H = window.innerHeight, r = rng(29), layer = document.createElement("div");
  layer.className = "rf-afterglow"; layer.setAttribute("aria-hidden", "true");
  const style = document.createElement("style"); style.textContent = AFTERGLOW_CSS; layer.append(style);
  const heat = document.createElement("b"); layer.append(heat);
  // every panel keeps an edge of ember for a moment, each going out in its own time
  const rims = host.panels().filter((el) => !el.closest?.(".rf-shards")).map((el) => el.getBoundingClientRect()).filter((box) => box.width > 4 && box.height > 4).slice(0, BURN_PANELS).map((box) => {
    const el = document.createElement("i"), radius = getComputedStyleRadius(box);
    el.style.cssText = `left:${box.left.toFixed(1)}px;top:${box.top.toFixed(1)}px;width:${box.width.toFixed(1)}px;height:${box.height.toFixed(1)}px;border-radius:${radius}px;`
      + `box-shadow:inset 0 0 ${Math.round(clamp(Math.min(box.width, box.height) * 0.22, 10, 44))}px rgba(255,96,14,.55),inset 0 -2px 6px rgba(255,190,90,.5),0 0 22px rgba(255,70,8,.28)`;
    layer.append(el); return { el, lasts: 0.45 + r() * 0.5, flicker: 5 + r() * 9, phase: r() * 6.28 }; });
  // cinders, still coming down
  const canvas = document.createElement("canvas"), dpr = Math.min(window.devicePixelRatio || 1, 1.5), ctx = canvas.getContext("2d");
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); layer.append(canvas);
  const cinders = Array.from({ length: clamp(Math.round((W * H) / 16000), 40, 150) }, () => ({ x: r() * W, y: -r() * H * 1.1 - 10, fall: 70 + r() * 190, drift: (r() - 0.5) * 50, sway: 10 + r() * 34, rate: 0.8 + r() * 2.2, phase: r() * 6.28, size: 0.7 + r() * r() * 2.6, lasts: 0.5 + r() * 0.5, white: r() < 0.16 }));
  root.append(layer);
  const started = performance.now(); let raf = 0, done = false;
  const stop = () => { if (done) return; done = true; cancelAnimationFrame(raf); layer.remove(); };
  const tick = (stamp) => {
    const t = (stamp - started) / 1000, k = t / seconds;
    if (done) return;
    if (k >= 1 || !layer.isConnected || document.hidden) { stop(); return; }
    heat.style.opacity = ((1 - smooth(0, 0.7, k)) * (0.8 + 0.2 * Math.sin(t * 11))).toFixed(3);
    for (const rim of rims) rim.el.style.opacity = (Math.max(0, 1 - k / rim.lasts) ** 1.6 * (0.72 + 0.28 * Math.sin(t * rim.flicker + rim.phase))).toFixed(3);
    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H); ctx.globalCompositeOperation = "lighter";
      for (const c of cinders) {
        const life = k / c.lasts; if (life >= 1) continue;
        const y = c.y + c.fall * t + 30 * t * t, x = c.x + c.drift * t + Math.sin(t * c.rate + c.phase) * c.sway; if (y < -6 || y > H + 6) continue;
        const glow = (1 - life) ** 1.4 * (0.55 + 0.45 * Math.sin(t * (6 + c.rate * 3) + c.phase * 3)), tail = 3 + c.fall * 0.03;
        ctx.globalAlpha = glow * 0.5; ctx.strokeStyle = c.white ? "#ffe9c2" : "#ff7a1c"; ctx.lineWidth = c.size * 0.8;
        ctx.beginPath(); ctx.moveTo(x - Math.cos(t * c.rate + c.phase) * c.sway * c.rate * 0.012, y - tail); ctx.lineTo(x, y); ctx.stroke();
        ctx.globalAlpha = glow; ctx.fillStyle = c.white ? "#fff3dc" : "#ff9a3a"; ctx.beginPath(); ctx.arc(x, y, c.size, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = glow * 0.22; ctx.fillStyle = "#ff5a10"; ctx.beginPath(); ctx.arc(x, y, c.size * 4, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return { stop };
}
/** The corner radius an ember edge is given: that of a card of this size in the app. */
function getComputedStyleRadius(box) { return Math.round(clamp(Math.min(box.width, box.height) * 0.16, 6, 16)); }

/** Fade the whole interface out and back without touching what each panel shows (5 000). */
export function createVeil(host) {
  const app = host?.root?.querySelector?.("#app"), fx = host?.root?.querySelector?.("#fx");
  const saved = [app, fx].filter(Boolean).map((el) => [el, el.style.opacity]);
  return {
    apply(k) { for (const [el] of saved) el.style.opacity = String(clamp(k)); },
    restore() { for (const [el, v] of saved) el.style.opacity = v; },
  };
}
