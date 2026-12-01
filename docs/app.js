"use strict";
/* Insider: two views (Map, Signals) and one detail panel. All data comes from the pipeline in data/. */
const S = { ev: [], st: null, mk: null, view: "map", nf: "all" };
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const f1 = (x) => Math.round(x * 10) / 10;
const EM = "#00C896";
const money = (v) => v == null ? "–" : v >= 1e9 ? "$" + (v / 1e9).toFixed(2) + "B" : v >= 1e6 ? "$" + (v / 1e6).toFixed(1) + "M" : v >= 1e3 ? "$" + Math.round(v / 1e3) + "k" : "$" + Math.round(v);
const pct = (v, d = 1) => v == null ? "–" : (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v * 100).toFixed(d) + "%";
const cls = (v) => v == null ? "mut" : v > 0 ? "pos" : v < 0 ? "neg" : "";
const fdate = (d) => d ? new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "–";
const tier = (e) => !e || !e.ai ? "n" : e.ai.score >= 65 ? "s" : "m";
const title = (s) => String(s || "").toLowerCase().replace(/(^|[\s\-'.])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
const cname = (s) => title(String(s || "").replace(/,?\s+(class [a-z] )?(common|ordinary) (stock|shares)\b.*$/i, ""));
const many = (n, one, more) => `${n} ${n === 1 ? one : more}`;
const sect = (s) => (!s || s === "Autres" ? "Other" : s);
const TYPES = { opportuniste: "Opportunistic", routine: "Routine", symbolique: "Token purchase", lie_a_une_emission: "Tied to an offering", fonds_10pct: "10% holder or fund", incertain: "Unclear" };
const DIL = { faible: "low", moyen: "medium", eleve: "high", inconnu: "unknown" };
const sc = (e) => `<div class="sc ${tier(e)}">${e && e.ai ? e.ai.score : "–"}</div>`;
const X = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>';

async function load() {
  const get = (u) => fetch(u, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const [e, s, m] = await Promise.all([get("data/events.json"), get("data/stats.json"), get("data/markets.json")]);
  S.ev = Array.isArray(e) ? e : []; S.st = s; S.mk = m;
  const C = {};
  for (const x of S.ev) {
    x.owners = x.owners || [];
    const c = (C[x.ticker] ||= { ticker: x.ticker, issuer: x.issuer, sector: sect(x.sector_broad), industry: x.sector, mcap: x.market_cap, events: [], insiders: new Set(), value: 0, best: null });
    c.events.push(x); c.value += x.value || 0;
    x.owners.forEach((o) => c.insiders.add(o.name));
    if (x.ai && (!c.best || x.ai.score > c.best.ai.score)) c.best = x;
  }
  Object.values(C).forEach((c) => { c.events.sort((a, b) => (b.filing_date > a.filing_date ? 1 : -1)); c.last = c.events[0]; c.top = c.best || c.last; });
  const I = {};
  Object.values(C).forEach((c) => c.insiders.forEach((n) => (I[n] ||= []).push(c.ticker)));
  S.co = C; S.ins = I;
  const upd = s?.updated ? new Date(s.updated) : null;
  $("#upd").textContent = upd ? "Updated " + upd.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : "";
  search();
  render();
}

const VIEWS = [["map", "Map"], ["signals", "Signals"]];
function render() {
  $("#tabs").innerHTML = VIEWS.map(([k, l]) => `<button data-v="${k}" ${S.view === k ? 'aria-current="page"' : ""}>${l}</button>`).join("");
  $$("#tabs button").forEach((b) => (b.onclick = () => { if (S.view !== b.dataset.v) { S.view = b.dataset.v; render(); } }));
  closePanel(); ({ map: vMap, signals: vSignals })[S.view]();
}

function search() {
  const q = $("#q"), box = $("#sres");
  q.oninput = () => {
    const t = q.value.trim().toLowerCase();
    if (t.length < 2) { box.hidden = true; return; }
    const cos = Object.values(S.co).filter((c) => c.ticker.toLowerCase().includes(t) || c.issuer.toLowerCase().includes(t)).slice(0, 6);
    const ins = Object.keys(S.ins).filter((n) => n.toLowerCase().includes(t)).slice(0, 4);
    box.innerHTML = cos.map((c) => `<button data-c="${esc(c.ticker)}">${sc(c.top)}<div><span class="mono">${esc(c.ticker)}</span><small>${esc(cname(c.issuer))}</small></div></button>`).join("") +
      ins.map((n) => `<button data-i="${esc(n)}"><div style="width:40px"></div><div>${esc(title(n))}<small>Insider · ${esc(S.ins[n].join(", "))}</small></div></button>`).join("") || '<div class="empty" style="padding:14px">No match</div>';
    box.hidden = false;
    $$("[data-c]", box).forEach((b) => (b.onclick = () => { box.hidden = true; q.value = ""; q.blur(); if (S.view === "map") selectDot(b.dataset.c); else openCompany(b.dataset.c); }));
    $$("[data-i]", box).forEach((b) => (b.onclick = () => { box.hidden = true; q.value = ""; q.blur(); openInsider(b.dataset.i); }));
  };
  q.onblur = () => setTimeout(() => (box.hidden = true), 200);
  q.onkeydown = (e) => { if (e.key === "Enter") $("button", box)?.click(); };
}
document.addEventListener("keydown", (e) => { if (e.key === "Escape") { closePanel(); clearSel(); } });

/* ---------- Map ---------- */
/* Albers USA (same construction as d3.geoAlbersUsa): conic equal-area for the lower 48, with Alaska and Hawaii insets. */
const RAD = Math.PI / 180;
function conic(p0, p1, rot, center, k, tx, ty) {
  const s0 = Math.sin(p0 * RAD), n = (s0 + Math.sin(p1 * RAD)) / 2, c = 1 + s0 * (2 * n - s0), r0 = Math.sqrt(c) / n;
  const raw = (l, f) => { const r = Math.sqrt(Math.max(0, c - 2 * n * Math.sin(f))) / n, a = l * n; return [r * Math.sin(a), r0 - r * Math.cos(a)]; };
  const cc = raw(center[0] * RAD, center[1] * RAD);
  return (lon, lat) => { let l = (lon + rot) * RAD; if (l > Math.PI) l -= 2 * Math.PI; if (l < -Math.PI) l += 2 * Math.PI; const p = raw(l, lat * RAD); return [tx + k * (p[0] - cc[0]), ty - k * (p[1] - cc[1])]; };
}
const MK = 1070, MX = 480, MY = 250;
const PJ = {
  l48: conic(29.5, 45.5, 96, [-0.6, 38.7], MK, MX, MY),
  ak: conic(55, 65, 154, [-2, 58.5], MK * 0.35, MX - 0.307 * MK, MY + 0.201 * MK),
  hi: conic(8, 18, 157, [-3, 19.9], MK, MX - 0.205 * MK, MY + 0.212 * MK),
};
const proj = (lon, lat) => (lat > 50 && lon < -129 ? PJ.ak : lat < 23 && lon < -150 ? PJ.hi : PJ.l48)(lon, lat);
let STATES = null;
async function loadStates() {
  if (STATES) return STATES;
  const topo = await fetch("geo/states.json").then((r) => r.json()).catch(() => null);
  if (!topo) return (STATES = "");
  const [sx, sy] = topo.transform.scale, [tx, ty] = topo.transform.translate;
  const arcs = topo.arcs.map((a) => { let x = 0, y = 0; return a.map(([dx, dy]) => { x += dx; y += dy; return [x * sx + tx, y * sy + ty]; }); });
  const ring = (ids) => { const pts = []; ids.forEach((i, j) => { const a = i < 0 ? arcs[~i].slice().reverse() : arcs[i]; pts.push(...(j ? a.slice(1) : a)); }); return pts; };
  let d = "";
  for (const g of topo.objects.states.geometries) {
    if (["60", "66", "69", "72", "78"].includes(g.id)) continue;
    const pj = g.id === "02" ? PJ.ak : g.id === "15" ? PJ.hi : PJ.l48;
    const polys = g.type === "Polygon" ? [g.arcs] : g.type === "MultiPolygon" ? g.arcs : [];
    for (const poly of polys) for (const r of poly) {
      const pts = ring(r).map(([lo, la]) => pj(lo, la));
      d += "M" + pts.map((p) => f1(p[0]) + " " + f1(p[1])).join("L") + "Z";
    }
  }
  return (STATES = d);
}

function vMap() {
  const since = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
  let all = Object.values(S.co).filter((c) => c.last.filing_date >= since);
  if (!all.length) all = Object.values(S.co);
  // the ten closest to the 65 threshold (plus anything already above it) lead; the next 20 follow, smaller and unlabeled
  const sorted = all.filter((c) => c.best).sort((a, b) => b.best.ai.score - a.best.ai.score || b.value - a.value);
  const nTop = Math.max(10, sorted.filter((c) => c.best.ai.score >= 65).length), ranked = sorted.slice(0, nTop + 20);
  S.topList = ranked.map((c) => c.ticker);
  const top = new Set(S.topList.slice(0, nTop)), cos = ranked;
  const placed = cos.filter((c) => c.last.hq), missing = cos.length - placed.length;
  $("#view").innerHTML = `<div class="net" id="net"><div class="layer" id="layer"><svg id="msvg"><g id="world"></g><g id="leads"></g><g id="dots"></g></svg></div>
    <div class="cap"><b>Top ${top.size}</b> insider buys closest to a signal, last 60 days, then the next ${cos.length - top.size} in small. Tap one to open it.</div>
    <div class="legend"><span><i style="background:${EM}"></i>AI 65+, passes</span><span><i style="background:#ECF1EF"></i>55 to 64, close</span><span><i style="width:6px;height:6px;border:1.2px solid #8A9A96"></i>Next ${cos.length - top.size}</span><span>Size = amount bought</span>${missing ? `<span>${missing} not on the map (no address)</span>` : ""}</div>
    <div class="zoom"><button id="zi" aria-label="Zoom in">+</button><button id="zo" aria-label="Zoom out">−</button><button id="zf" aria-label="Fit">⤢</button></div></div>`;
  loadStates().then((d) => {
    if (S.view !== "map" || !$("#world")) return;
    $("#world").innerHTML = `<path class="land" d="${d}"/>`;
    const pts = placed.map((c) => { const [x, y] = proj(c.last.hq.lon, c.last.hq.lat); return { c, x, y }; });
    pts.forEach((p) => { p.top = top.has(p.c.ticker); p.s = p.c.best?.ai.score ?? null; });
    const vmax = Math.max(1, ...pts.filter((p) => p.top).map((p) => p.c.value));
    pts.forEach((p) => { p.r = p.top ? 5 + 9 * Math.sqrt(Math.min(1, p.c.value / vmax)) : 3.2; });
    pts.sort((a, b) => (a.top - b.top) || ((a.s ?? 0) - (b.s ?? 0)));
    S.pts = pts;
    $("#leads").innerHTML = pts.map(() => `<g class="ld"><line/><circle r="1.4"/></g>`).join("");
    $("#dots").innerHTML = pts.map((p, i) => {
      const t = p.s == null ? "n" : p.s >= 65 ? "s" : p.s >= 55 ? "c" : "w";
      const lab = p.top ? (() => { const txt = `${p.c.ticker} ${p.s}`, w = txt.length * 6.7 + 14; p.w = w; return `<g class="pill" transform="translate(${f1(p.r + 4)} ${f1(-p.r - 15)})"><rect width="${f1(w)}" height="19" rx="5"/><text x="7" y="13"><tspan class="tk">${esc(p.c.ticker)}</tspan> <tspan class="sv">${p.s}</tspan></text></g>`; })()
        : `<text class="lb" y="${f1(-p.r - 5)}" text-anchor="middle">${esc(p.c.ticker)}</text>`;
      return `<g class="dot ${t}${p.top ? " top" : " sub"}" data-i="${i}" data-t="${esc(p.c.ticker)}"><circle class="hit" r="${f1(p.r + 8)}"/><circle class="b" r="${f1(p.r)}"/>${lab}</g>`;
    }).join("");
    mapInteract();
    $("#net").classList.add("ready");
    if (S.focus) { const t = S.focus; S.focus = null; selectDot(t); }
  });
}
/* Smooth pan/zoom: during a gesture only a CSS transform on one GPU layer changes; the SVG is re-laid out
   once the gesture settles, so dots and strokes stay crisp at any zoom. */
function mapInteract() {
  const net = $("#net"), layer = $("#layer"), world = $("#world");
  const T = (S.T = { k: 1, x: 0, y: 0 }), R = { k: 1, x: 0, y: 0 };
  const B = { x0: 0, x1: 960, y0: 30, y1: 500 };
  let raf = 0, settle = 0, busy = false;
  const clampPan = () => { const W = net.clientWidth, H = net.clientHeight, m = 140;
    T.x = Math.min(W - m - B.x0 * T.k, Math.max(m - B.x1 * T.k, T.x)); T.y = Math.min(H - m - B.y0 * T.k, Math.max(m - B.y1 * T.k, T.y)); };
  const commit = () => {
    world.setAttribute("transform", `translate(${f1(T.x)} ${f1(T.y)}) scale(${T.k.toFixed(4)})`);
    declutter();
    const dots = $("#dots").children, leads = $("#leads").children;
    S.pts.forEach((p, i) => {
      dots[i].setAttribute("transform", `translate(${f1(p.qx)} ${f1(p.qy)})`);
      const moved = Math.hypot(p.qx - p.ax, p.qy - p.ay) > 1.5, [ln, cc] = leads[i].children;
      leads[i].style.display = moved ? "" : "none";
      if (moved) { ln.setAttribute("x1", f1(p.ax)); ln.setAttribute("y1", f1(p.ay)); ln.setAttribute("x2", f1(p.qx)); ln.setAttribute("y2", f1(p.qy)); cc.setAttribute("cx", f1(p.ax)); cc.setAttribute("cy", f1(p.ay)); }
    });
    Object.assign(R, T); layer.style.transform = ""; net.classList.toggle("zin", T.k > S.kfit * 1.6);
  };
  // screen-space declutter: dots that would overlap are pushed apart (top 10 barely move, the others give way)
  // and the small ones are kept out of the top-10 labels; a thin leader line points back to the real location
  const declutter = () => {
    const P = S.pts;
    P.forEach((p) => { p.ax = p.x * T.k + T.x; p.ay = p.y * T.k + T.y; p.qx = p.ax; p.qy = p.ay; });
    const relax = (n) => { for (let it = 0; it < n; it++) { let calm = true;
      for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
        const a = P[i], b = P[j], need = a.r + b.r + (a.top || b.top ? 5 : 3);
        let dx = b.qx - a.qx, dy = b.qy - a.qy, d = Math.hypot(dx, dy);
        if (d >= need) continue;
        calm = false;
        if (d < 0.01) { dx = Math.cos(i + j); dy = Math.sin(i + j); d = 1; }
        const push = need - d, wa = a.top === b.top ? 0.5 : a.top ? 0.08 : 0.92, wb = 1 - wa;
        a.qx -= (dx / d) * push * wa; a.qy -= (dy / d) * push * wa; b.qx += (dx / d) * push * wb; b.qy += (dy / d) * push * wb;
      }
      if (calm) break; } };
    relax(40);
    placePills();
    for (let round = 0; round < 3; round++) {
      P.forEach((p) => { if (p.top) return;
        S.boxes.forEach((b) => {
          const cx = Math.max(b[0], Math.min(p.qx, b[2])), cy = Math.max(b[1], Math.min(p.qy, b[3]));
          if (Math.hypot(p.qx - cx, p.qy - cy) >= p.r + 2) return;
          const opts = [[b[0] - p.r - 3 - p.qx, 0], [b[2] + p.r + 3 - p.qx, 0], [0, b[1] - p.r - 3 - p.qy], [0, b[3] + p.r + 3 - p.qy]];
          const [mx, my] = opts.sort((u, v) => Math.hypot(...u) - Math.hypot(...v))[0];
          p.qx += mx; p.qy += my;
        }); });
      relax(10);
    }
  };
  // greedy label placement: try the four corners around each labeled dot, best scores first
  const placePills = () => {
    const boxes = (S.boxes = []);
    S.pts.filter((p) => p.top).sort((a, b) => (b.s ?? 0) - (a.s ?? 0)).forEach((p) => {
      const X = p.qx, Y = p.qy, w = p.w, h = 19, r = p.r;
      const c = [[r + 4, -r - 15], [r + 4, r - 4], [-r - 4 - w, -r - 15], [-r - 4 - w, r - 4], [-w / 2, -r - 24], [-w / 2, r + 4]];
      const tops = S.pts.filter((q) => q.top && q !== p).map((q) => [q.qx - q.r, q.qy - q.r, q.qx + q.r, q.qy + q.r]);
      const hit = (dx, dy) => boxes.concat(tops).some((b) => X + dx < b[2] && X + dx + w > b[0] && Y + dy < b[3] && Y + dy + h > b[1]);
      const [dx, dy] = c.find(([a, b]) => !hit(a, b)) || c[0];
      boxes.push([X + dx - 2, Y + dy - 2, X + dx + w + 2, Y + dy + h + 2]);
      p.el ||= $(`#dots .dot[data-i="${S.pts.indexOf(p)}"] .pill`);
      p.el?.setAttribute("transform", `translate(${f1(dx)} ${f1(dy)})`);
    });
  };
  const live = () => { const s = T.k / R.k; layer.style.transform = `translate3d(${(T.x - R.x * s).toFixed(2)}px,${(T.y - R.y * s).toFixed(2)}px,0) scale(${s.toFixed(5)})`; };
  const frame = () => { raf = 0; clampPan(); live(); clearTimeout(settle); if (!busy) settle = setTimeout(commit, 160); };
  const update = () => { if (!raf) raf = requestAnimationFrame(frame); };
  S.apply = () => { clampPan(); commit(); };
  const fitT = () => { const W = net.clientWidth, H = net.clientHeight, top = 80, bot = 60, k = Math.min((W - 40) / (B.x1 - B.x0), (H - top - bot) / (B.y1 - B.y0));
    return { k, x: (W - (B.x1 - B.x0) * k) / 2 - B.x0 * k, y: top + (H - top - bot - (B.y1 - B.y0) * k) / 2 - B.y0 * k }; };
  const fit = () => { const f = fitT(); S.kfit = f.k; S.kmin = f.k * 0.9; S.kmax = f.k * 8; Object.assign(T, f); S.apply(); };
  const zoomAt = (f, cx, cy) => { const k = Math.max(S.kmin, Math.min(S.kmax, T.k * f)); T.x = cx - ((cx - T.x) * k) / T.k; T.y = cy - ((cy - T.y) * k) / T.k; T.k = k; };
  let animId = 0;
  const anim = (to, ms = 520) => {
    cancelAnimationFrame(animId); busy = true;
    const from = { ...T }, t0 = performance.now();
    const step = (t) => { const a = Math.min(1, (t - t0) / ms), e = a < 0.5 ? 4 * a * a * a : 1 - Math.pow(-2 * a + 2, 3) / 2;
      T.k = from.k * Math.pow(to.k / from.k, e); T.x = from.x + (to.x - from.x) * e; T.y = from.y + (to.y - from.y) * e; clampPan(); live();
      if (a < 1) animId = requestAnimationFrame(step); else { busy = false; commit(); } };
    animId = requestAnimationFrame(step);
  };
  S.anim = anim;
  fit();
  const zc = (f) => { const W = net.clientWidth, H = net.clientHeight, k = Math.max(S.kmin, Math.min(S.kmax, T.k * f)); anim({ k, x: W / 2 - ((W / 2 - T.x) * k) / T.k, y: H / 2 - ((H / 2 - T.y) * k) / T.k }, 380); };
  $("#zi").onclick = () => zc(1.8);
  $("#zo").onclick = () => zc(1 / 1.8);
  $("#zf").onclick = () => { const f = fitT(); anim(f); };
  net.addEventListener("wheel", (e) => { e.preventDefault(); const r = net.getBoundingClientRect(); zoomAt(Math.exp(-e.deltaY * 0.002), e.clientX - r.left, e.clientY - r.top); update(); }, { passive: false });
  const ptr = new Map(); let last = null, moved = 0, pinch = null;
  net.addEventListener("pointerdown", (e) => {
    $(".tip", net)?.remove(); if (e.target.closest(".zoom,.nfil,.panel")) return;
    cancelAnimationFrame(animId); busy = true; net.setPointerCapture?.(e.pointerId);
    ptr.set(e.pointerId, [e.clientX, e.clientY]); last = [e.clientX, e.clientY]; moved = 0;
    if (ptr.size === 2) { const [a, b] = [...ptr.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), k: T.k, m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; }
  });
  net.addEventListener("pointermove", (e) => {
    if (!ptr.has(e.pointerId)) return hover(e);
    ptr.set(e.pointerId, [e.clientX, e.clientY]);
    const r = net.getBoundingClientRect();
    if (ptr.size === 2 && pinch) {
      const [a, b] = [...ptr.values()], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      T.x += m[0] - pinch.m[0]; T.y += m[1] - pinch.m[1]; pinch.m = m;
      zoomAt((pinch.k * Math.hypot(a[0] - b[0], a[1] - b[1])) / pinch.d / T.k, m[0] - r.left, m[1] - r.top); moved += 10; update(); return;
    }
    const dx = e.clientX - last[0], dy = e.clientY - last[1]; moved += Math.abs(dx) + Math.abs(dy); last = [e.clientX, e.clientY];
    if (moved > 5) { net.classList.add("drag"); T.x += dx; T.y += dy; update(); }
  });
  const up = (e) => {
    if (!ptr.has(e.pointerId)) return;
    ptr.delete(e.pointerId); if (ptr.size < 2) pinch = null;
    if (ptr.size === 1) last = [...ptr.values()][0];
    if (ptr.size) return;
    net.classList.remove("drag"); busy = false;
    if (moved > 5) { clearTimeout(settle); settle = setTimeout(commit, 60); return; }
    if (e.type === "pointerup") { const el = document.elementFromPoint(e.clientX, e.clientY)?.closest(".dot"); if (el) selectDot(el.dataset.t); else { clearSel(); closePanel(); } }
  };
  net.addEventListener("pointerup", up); net.addEventListener("pointercancel", up);
  let tip = null;
  function hover(e) {
    tip?.remove(); tip = null;
    const el = e.target.closest?.(".dot"); if (!el || e.pointerType === "touch") return;
    const c = S.co[el.dataset.t], h = c.last.hq, r = net.getBoundingClientRect();
    tip = document.createElement("div"); tip.className = "tip";
    tip.innerHTML = `<span class="mono">${esc(c.ticker)}</span> ${esc(cname(c.issuer))}<small>${c.best ? "AI " + c.best.ai.score : "Not scored yet"} · ${money(c.value)} · ${esc(h.city || "")}${h.state ? ", " + esc(h.state) : ""}</small>`;
    net.appendChild(tip); tip.style.left = Math.min(e.clientX - r.left + 14, r.width - 270) + "px"; tip.style.top = e.clientY - r.top + 14 + "px";
  }
  net.addEventListener("pointerleave", () => { tip?.remove(); tip = null; });
  window.onresize = () => S.view === "map" && fit();
}
function clearSel() { $$("#dots .sel").forEach((x) => x.classList.remove("sel")); $("#net")?.classList.remove("focus"); }
function selectDot(t) {
  const el = $(`#dots .dot[data-t="${CSS.escape(t)}"]`);
  if (!el) { openNet(t); return; }
  clearSel(); el.classList.add("sel"); $("#net").classList.add("focus");
  const p = S.pts[+el.dataset.i], net = $("#net"), W = net.clientWidth, H = net.clientHeight, wide = W - 420 >= 300, T = S.T;
  const k = Math.max(T.k, S.kfit * 1.6);
  S.anim({ k, x: W / 2 - p.x * k, y: H / 2 - p.y * k }, 420);
  openNet(t);
}

/* ---------- Company network: opens over the map, the company in the middle and its facts wired around it ---------- */
function openNet(t) {
  const c = S.co[t]; if (!c) return;
  closePanel();
  const e = c.top, a = e.ai || {}, o = c.last.outcome || {}, h = c.last.hq, v = a.score;
  const list = S.topList || [], idx = list.indexOf(t);
  const li = (xs) => (xs || []).slice(0, 3).map((x) => `<li>${esc(x)}</li>`).join("");
  const status = v == null ? "Not scored yet" : v >= 65 ? "Passes the criteria" : `${65 - v} point${65 - v > 1 ? "s" : ""} short of 65`;
  const R = 62, C = 2 * Math.PI * R, fr = Math.max(0, Math.min(1, (v || 0) / 100)), tk = (65 / 100) * 2 * Math.PI - Math.PI / 2;
  const ring = `<svg class="ring" viewBox="0 0 160 160"><circle cx="80" cy="80" r="${R}" class="r0"/><circle cx="80" cy="80" r="${R}" class="r1${v >= 65 ? " s" : ""}" stroke-dasharray="${f1(C * fr)} ${f1(C)}" transform="rotate(-90 80 80)"/>
    <line x1="${f1(80 + Math.cos(tk) * (R - 7))}" y1="${f1(80 + Math.sin(tk) * (R - 7))}" x2="${f1(80 + Math.cos(tk) * (R + 7))}" y2="${f1(80 + Math.sin(tk) * (R + 7))}" class="r65"/></svg>`;
  const card = (n, label, body, cls_ = "") => `<section class="nk ${cls_}" style="--i:${n}"><h4><span>${String(n).padStart(2, "0")}</span>${label}</h4>${body}</section>`;
  const buys = c.events.slice(0, 4).map((x) => `<div><b>${esc(title(x.owners.map((w) => w.name).join(", ")))}</b><small>${fdate(x.filing_date)} · ${money(x.value)}${x.avg_price ? " at $" + x.avg_price.toFixed(2) : ""}${x.pct_own_increase == null ? "" : x.pct_own_increase >= 999 ? " · new position" : " · stake +" + Math.round(x.pct_own_increase) + "%"}</small></div>`).join("");
  const L = [
    card(1, "Why", `<p class="clamp">${esc(a.these || "The AI has not read this buy yet.")}</p>`),
    card(2, "Against", a.signaux_negatifs?.length ? `<ul>${li(a.signaux_negatifs)}</ul>` : `<p class="mut">Nothing flagged.</p>`, "neg"),
    card(3, "Who bought", `<div class="bys">${buys}</div>`),
  ];
  const Rr = [
    card(4, "For", a.signaux_positifs?.length ? `<ul>${li(a.signaux_positifs)}</ul>` : `<p class="mut">Nothing flagged.</p>`, "pos"),
    card(5, "Numbers", `<div class="kv2"><div><span>Market cap</span><b>${money(c.mcap)}</b></div><div><span>Insider buying</span><b>${money(c.value)}</b></div>
      <div><span>Stock, 20 days before</span><b class="${cls(e.ret_20d)}">${pct(e.ret_20d)}</b></div><div><span>From 52-week high</span><b>${pct(e.pct_from_52w_high)}</b></div>
      <div><span>5 days vs market</span><b class="${cls(o.net5)}">${pct(o.net5)}</b></div><div><span>21 days vs market</span><b class="${cls(o.net21)}">${pct(o.net21)}</b></div></div>`),
    card(6, "Type and catalyst", `<p>${a.type_achat ? esc(TYPES[a.type_achat] || a.type_achat) + " buy · dilution risk " + esc(DIL[a.risque_dilution] || a.risque_dilution) : ""}</p>
      ${a.catalyseur && !/^(none|aucun)/i.test(a.catalyseur) ? `<p class="mut clamp3">${esc(a.catalyseur)}</p>` : ""}
      ${c.last.url ? `<a class="go" href="${esc(c.last.url)}" target="_blank" rel="noopener">Filing on SEC EDGAR ↗</a>` : ""}`),
  ];
  const el = document.createElement("div");
  el.className = "cn";
  el.innerHTML = `<svg class="wires"></svg>
    <div class="col l">${L.join("")}</div>
    <div class="hub"><div class="node">${ring}<div class="in"><b>${esc(c.ticker)}</b><span class="sv${v >= 65 ? " s" : ""}">${v ?? "–"}</span></div></div>
      <h3>${esc(cname(c.issuer))}</h3><p>${esc(c.sector)}${h ? " · " + esc(h.city || "") + (h.state ? ", " + esc(h.state) : "") : ""}</p>
      <div class="st${v >= 65 ? " s" : ""}">${status}</div>
      ${idx >= 0 ? `<div class="nav"><button data-step="-1" aria-label="Previous">‹</button><span>${idx + 1} of ${list.length}</span><button data-step="1" aria-label="Next">›</button></div>` : ""}</div>
    <div class="col r">${Rr.join("")}</div>
    <button class="x cx" aria-label="Close">${X}</button>`;
  $("#view").appendChild(el);
  const close = () => { el.classList.add("out"); clearSel(); setTimeout(() => el.remove(), 180); };
  $(".cx", el).onclick = close;
  el.addEventListener("click", (ev) => { if (ev.target === el || ev.target.classList.contains("col")) close(); });
  $$("[data-step]", el).forEach((b) => (b.onclick = () => { const n = list[(idx + +b.dataset.step + list.length) % list.length]; el.remove(); selectDot(n); }));
  // wires: one curve from the hub to the inner edge of each card, drawn after layout
  const draw = () => {
    if (!el.isConnected) return;
    const box = el.getBoundingClientRect(), hub = $(".node", el).getBoundingClientRect();
    const hx = hub.left + hub.width / 2 - box.left, hy = hub.top + hub.height / 2 - box.top, hr = hub.width / 2 + 6;
    const stack = getComputedStyle(el).getPropertyValue("--stack").trim() === "1";
    const svg = $(".wires", el); svg.setAttribute("viewBox", `0 0 ${box.width} ${el.scrollHeight}`); svg.style.height = el.scrollHeight + "px";
    svg.innerHTML = $$(".nk", el).map((k, i) => {
      const r = k.getBoundingClientRect(), left = r.left + r.width / 2 < hub.left + hub.width / 2;
      if (stack) return "";
      const x = (left ? r.right : r.left) - box.left, y = r.top + Math.min(r.height / 2, 40) - box.top + el.scrollTop;
      const ang = Math.atan2(y - hy, x - hx), sx = hx + Math.cos(ang) * hr, sy = hy + Math.sin(ang) * hr, mx = (sx + x) / 2;
      return `<path class="w" style="--i:${i}" d="M${f1(sx)} ${f1(sy)}C${f1(mx)} ${f1(sy)} ${f1(mx)} ${f1(y)} ${f1(x)} ${f1(y)}"/><circle class="wd" style="--i:${i}" cx="${f1(x)}" cy="${f1(y)}" r="3"/><circle class="wd" style="--i:${i}" cx="${f1(sx)}" cy="${f1(sy)}" r="2"/>`;
    }).join("");
    $$(".nk", el).forEach((k, i) => { k.onpointerenter = () => $$(`.w[style="--i:${i}"]`, el).forEach((w) => w.classList.add("hi")); k.onpointerleave = () => $$(".w.hi", el).forEach((w) => w.classList.remove("hi")); });
  };
  requestAnimationFrame(draw);
  if (document.fonts) document.fonts.ready.then(draw);
  el._ro = new ResizeObserver(draw); el._ro.observe(el);
}

/* ---------- panel ---------- */
function closePanel() { $$(".panel,.scrim,.cn").forEach((x) => { x._ro?.disconnect(); x.remove(); }); }
function panel(head, body, overlay) {
  closePanel();
  const host = $("#view");
  if (overlay) { const s = document.createElement("div"); s.className = "scrim"; s.onclick = closePanel; host.appendChild(s); }
  const el = document.createElement("aside"); el.className = "panel";
  el.innerHTML = `<div class="ph"><div>${head}</div><button class="x" aria-label="Close">${X}</button></div><div class="pb">${body}</div>`;
  host.appendChild(el);
  $(".x", el).onclick = () => { closePanel(); clearSel(); };
  $$("[data-co]", el).forEach((b) => (b.onclick = () => (S.view === "map" ? selectDot(b.dataset.co) : openCompany(b.dataset.co))));
  $$("[data-in]", el).forEach((b) => (b.onclick = () => openInsider(b.dataset.in, S.view === "map")));
}
function openCompany(t, inMap) {
  const c = S.co[t]; if (!c) return;
  const e = c.top, a = e.ai, o = c.last.outcome || {}, h = c.last.hq;
  const li = (xs) => (xs || []).map((x) => `<li>${esc(x)}</li>`).join("");
  const v = a?.score;
  const status = v == null ? "Not scored yet" : v >= 65 ? "Passes the criteria" : v >= 55 ? `Close: ${65 - v} point${65 - v > 1 ? "s" : ""} short of 65` : "Below the criteria";
  panel(`<h2><span class="mono">${esc(c.ticker)}</span> · ${esc(cname(c.issuer))}</h2><p>${esc(c.sector)}${h ? " · " + esc(h.city || "") + (h.state ? ", " + esc(h.state) : "") : ""}</p>`, `
    <div class="score">${sc(e)}<div><b>${status}</b><span>${a ? esc(TYPES[a.type_achat] || a.type_achat) + " · dilution risk " + esc(DIL[a.risque_dilution] || a.risque_dilution) : ""}</span></div></div>
    ${a ? `<div class="blk"><h4>Why</h4><p>${esc(a.these)}</p></div>
      ${a.signaux_positifs?.length ? `<div class="blk"><h4>For</h4><ul>${li(a.signaux_positifs)}</ul></div>` : ""}
      ${a.signaux_negatifs?.length ? `<div class="blk"><h4>Against</h4><ul>${li(a.signaux_negatifs)}</ul></div>` : ""}
      ${a.catalyseur && !/^(none|aucun)/i.test(a.catalyseur) ? `<div class="blk"><h4>Catalyst</h4><p>${esc(a.catalyseur)}</p></div>` : ""}` : ""}
    <div class="blk"><h4>Numbers</h4><div class="kv"><div><span>Market cap</span><b>${money(c.mcap)}</b></div><div><span>Insider buying</span><b>${money(c.value)}</b></div>
      <div><span>Stock, 20 days before</span><b class="${cls(e.ret_20d)}">${pct(e.ret_20d)}</b></div><div><span>From 52-week high</span><b>${pct(e.pct_from_52w_high)}</b></div>
      <div><span>After 5 days, vs market</span><b class="${cls(o.net5)}">${pct(o.net5)}</b></div><div><span>After 21 days, vs market</span><b class="${cls(o.net21)}">${pct(o.net21)}</b></div></div></div>
    <div class="blk"><h4>Purchases</h4><div class="tx">${c.events.slice(0, 8).map((x) => `<div>${esc(title(x.owners.map((w) => w.name).join(", ")))}<small>${fdate(x.filing_date)} · ${money(x.value)}${x.avg_price ? " at $" + x.avg_price.toFixed(2) : ""}${x.pct_own_increase == null ? "" : x.pct_own_increase >= 999 ? " · new position" : " · stake +" + Math.round(x.pct_own_increase) + "%"}</small></div>`).join("")}</div></div>
    ${[...c.insiders].some((n) => S.ins[n].length > 1) ? `<div class="blk"><h4>Insiders also buying elsewhere</h4><div class="lnk">${[...c.insiders].filter((n) => S.ins[n].length > 1).map((n) => `<button data-in="${esc(n)}">${esc(title(n))}<span>${S.ins[n].length} companies</span></button>`).join("")}</div></div>` : ""}
    ${c.last.url ? `<a class="btn" href="${esc(c.last.url)}" target="_blank" rel="noopener">Filings on SEC EDGAR ↗</a>` : ""}`, !inMap);
}
function openInsider(n, inMap) {
  const ts = S.ins[n]; if (!ts) return;
  panel(`<h2>${esc(title(n))}</h2><p>Insider · ${many(ts.length, "company", "companies")}</p>`,
    `<div class="lnk">${ts.map((t) => S.co[t]).map((c) => `<button data-co="${esc(c.ticker)}"><span style="color:var(--tx)"><span class="mono">${esc(c.ticker)}</span> ${esc(cname(c.issuer))}</span><span>${c.best ? "AI " + c.best.ai.score : "–"}</span></button>`).join("")}</div>`, !inMap);
}

/* ---------- Signals ---------- */
// Radar: the 65 threshold is the core; every scored company of the last 30 days orbits it at a distance equal to its gap to 65.
function radar(rows) {
  const W = 600, H = 600, cx = 300, cy = 300, R0 = 56, R1 = 250, LO = 40;
  const rad = (s) => (s >= 65 ? R0 * 0.55 : R0 + Math.pow((65 - Math.max(LO, s)) / (65 - LO), 0.72) * (R1 - R0));
  const by = {};
  rows.forEach((r) => (by[r.c.sector] ||= []).push(r));
  const secs = Object.entries(by).sort((a, b) => b[1].length - a[1].length);
  const gap = 0.07, top0 = 0.3, tot = 2 * Math.PI - gap * (secs.length - 1) - top0;
  let a0 = -Math.PI / 2 + top0 / 2;
  const vmax = Math.max(1, ...rows.map((r) => r.value));
  const nodes = [], arcs = [];
  const raw = secs.map(([, rs]) => Math.max(0.16, (rs.length / rows.length) * tot)), fitk = tot / raw.reduce((a, b) => a + b, 0);
  secs.forEach(([name, rs], si) => {
    const span = raw[si] * fitk;
    rs.sort((a, b) => b.best.ai.score - a.best.ai.score).forEach((r, i) => {
      const a = a0 + span * ((i + 0.5) / rs.length) + (i % 2 ? 0.02 : -0.02);
      const d = rad(r.best.ai.score) + (i % 3) * 4;
      nodes.push({ r, a, x: cx + Math.cos(a) * d, y: cy + Math.sin(a) * d, s: 3 + 8 * Math.sqrt(r.value / vmax) });
    });
    arcs.push({ name, a: a0, b: a0 + span });
    a0 += span + gap;
  });
  const N = {}; nodes.forEach((n) => (N[n.r.c.ticker] = n));
  // companies sharing an insider are linked through the core, like a routing diagram
  const links = [];
  Object.values(S.ins).forEach((ts) => { const p = ts.filter((t) => N[t]); for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) links.push([N[p[i]], N[p[j]]]); });
  const top = new Set(rows.slice(0, 10).map((r) => r.c.ticker));
  const arcP = (r, a, b) => `M${f1(cx + Math.cos(a) * r)} ${f1(cy + Math.sin(a) * r)}A${r} ${r} 0 ${b - a > Math.PI ? 1 : 0} 1 ${f1(cx + Math.cos(b) * r)} ${f1(cy + Math.sin(b) * r)}`;
  const rings = [60, 55, 50, 45].map((s) => `<circle class="rg${s === 55 ? " k" : ""}" cx="${cx}" cy="${cy}" r="${f1(rad(s))}"/><text class="rl" x="${cx}" y="${f1(cy - rad(s) + 3.5)}" text-anchor="middle">${s}</text>`).join("");
  const sects = arcs.map((s) => { const m = (s.a + s.b) / 2, lx = cx + Math.cos(m) * (R1 + 18), ly = cy + Math.sin(m) * (R1 + 18), c = Math.cos(m);
    return `<path class="sa" d="${arcP(R1 + 6, s.a + 0.01, s.b - 0.01)}"/>${s.b - s.a > 0.3 ? `<text class="sl" x="${f1(lx)}" y="${f1(ly + 4)}" text-anchor="${c > 0.3 ? "start" : c < -0.3 ? "end" : "middle"}">${esc(s.name)}</text>` : ""}`; }).join("");
  const spokes = nodes.map((n) => `<line class="sp${top.has(n.r.c.ticker) ? " t" : ""}" data-t="${esc(n.r.c.ticker)}" x1="${f1(cx + Math.cos(n.a) * R0)}" y1="${f1(cy + Math.sin(n.a) * R0)}" x2="${f1(n.x)}" y2="${f1(n.y)}"/>`).join("");
  const lk = links.map(([p, q]) => `<path class="lk" d="M${f1(p.x)} ${f1(p.y)}Q${f1((p.x + q.x) / 2 * 0.5 + cx * 0.5)} ${f1((p.y + q.y) / 2 * 0.5 + cy * 0.5)} ${f1(q.x)} ${f1(q.y)}"/>`).join("");
  const lbl = radarLabels(nodes.filter((n) => top.has(n.r.c.ticker)), nodes, cx, cy, R0);
  const nd = nodes.sort((a, b) => top.has(a.r.c.ticker) - top.has(b.r.c.ticker)).map((n, i) => {
    const v = n.r.best.ai.score, t = v >= 65 ? "s" : v >= 55 ? "c" : "w", lab = top.has(n.r.c.ticker), right = Math.cos(n.a) >= -0.15;
    return `<g class="rn ${t}${lab ? " top" : ""}" data-co="${esc(n.r.c.ticker)}" transform="translate(${f1(n.x)} ${f1(n.y)})" style="--d:${(i * 18) % 900}ms">
      <circle class="h" r="${f1(n.s + 9)}"/><circle class="o" r="${f1(n.s)}"/>${lab ? `<text x="${f1(lbl.get(n).x)}" y="${f1(lbl.get(n).y)}" text-anchor="${lbl.get(n).anchor}"><tspan class="tk">${esc(n.r.c.ticker)}</tspan> <tspan class="sv">${v}</tspan></text>` : ""}</g>`;
  }).join("");
  return `<svg class="radar" viewBox="-40 -10 ${W + 80} ${H + 20}" role="img" aria-label="Signals radar">
    <defs><radialGradient id="core"><stop offset="0" stop-color="${EM}" stop-opacity=".32"/><stop offset="1" stop-color="${EM}" stop-opacity="0"/></radialGradient></defs>
    <circle cx="${cx}" cy="${cy}" r="${R1}" class="disc"/>${rings}${sects}
    <g class="lks">${lk}</g><g class="sps">${spokes}</g>
    <circle cx="${cx}" cy="${cy}" r="${R0 * 1.9}" fill="url(#core)"/>
    <circle class="pulse" cx="${cx}" cy="${cy}" r="${R0}"/><circle class="core" cx="${cx}" cy="${cy}" r="${R0}"/>
    <text class="c1" x="${cx}" y="${cy + 6}" text-anchor="middle">65</text><text class="c2" x="${cx}" y="${cy + 24}" text-anchor="middle">THRESHOLD</text>
    <g class="nds">${nd}</g></svg>`;
}
function radarLabels(ns, all, cx, cy, R0) {
  const out = new Map(), boxes = [[cx - R0 - 4, cy - R0 - 4, cx + R0 + 4, cy + R0 + 4]];
  const dots = all.map((m) => [m.x - m.s - 1, m.y - m.s - 1, m.x + m.s + 1, m.y + m.s + 1]);
  ns.sort((a, b) => b.r.best.ai.score - a.r.best.ai.score).forEach((n) => {
    const w = (n.r.c.ticker.length + 3) * 6.7, h = 13, out_ = Math.cos(n.a) >= 0 ? 1 : -1;
    const c = [];
    [out_, -out_].forEach((side) => [0, -12, 12, -22, 22].forEach((dy) => c.push({ side, dy })));
    const box = (o) => { const x0 = n.x + (o.side > 0 ? n.s + 5 : -n.s - 5 - w); return [x0, n.y + o.dy - 9, x0 + w, n.y + o.dy - 9 + h]; };
    const hit = (b) => boxes.concat(dots).some((q) => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1]);
    const o = c.find((o) => !hit(box(o))) || c[0];
    boxes.push(box(o));
    out.set(n, { x: o.side > 0 ? n.s + 5 : -n.s - 5, y: o.dy + 4, anchor: o.side > 0 ? "start" : "end" });
  });
  return out;
}
function vSignals() {
  const since = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  // one row per company: its best-scored buy in the last 30 days, with all its recent buys summed
  const rows = Object.values(S.co).map((c) => {
    const rec = c.events.filter((e) => e.filing_date >= since), sc_ = rec.filter((e) => e.ai);
    if (!sc_.length) return null;
    const best = sc_.reduce((m, e) => (e.ai.score > m.ai.score ? e : m));
    return { c, best, value: rec.reduce((t, e) => t + (e.value || 0), 0), last: rec[0].filing_date, n: rec.length, people: new Set(rec.flatMap((e) => e.owners.map((o) => o.name))).size };
  }).filter(Boolean).sort((a, b) => b.best.ai.score - a.best.ai.score || b.value - a.value);
  const pass = rows.filter((r) => r.best.ai.score >= 65), close = rows.filter((r) => r.best.ai.score >= 55 && r.best.ai.score < 65), rest = rows.filter((r) => r.best.ai.score < 55);
  const st = S.st || {}, h21 = st.horizons?.["21"]?.n || 0, lead = rows[0];
  const word = (n) => ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"][n] || String(n);
  let rank = 0;
  const row = (r) => {
    rank++;
    const v = r.best.ai.score, g = 65 - v, w = Math.max(0, Math.min(1, (v - 40) / 30)), h = r.best.hq || r.c.last.hq;
    return `<button class="rw ${v >= 65 ? "s" : v >= 55 ? "c" : "w"}" data-co="${esc(r.c.ticker)}">
      <span class="rk">${String(rank).padStart(2, "0")}</span>
      <span class="id"><span class="l1"><b>${esc(r.c.ticker)}</b><span>${esc(cname(r.c.issuer))}</span></span>
        <span class="l2">${esc(r.c.sector)}${h?.city ? " · " + esc(h.city) + (h.state ? ", " + esc(h.state) : "") : ""} · ${many(r.people, "insider", "insiders")}</span></span>
      <span class="amt">${money(r.value)}<small>${fdate(r.last)}</small></span>
      <span class="gp"><span class="tr"><i style="width:${(w * 100).toFixed(1)}%"></i><em style="left:${((25 / 30) * 100).toFixed(1)}%"></em></span><small>${g <= 0 ? "passes" : g + " to go"}</small></span>
      <span class="num">${v}</span></button>`;
  };
  const sect_ = (title_, sub, rs, empty) => `<section class="blk2"><header><h3>${title_}</h3><span>${sub}</span><span class="ct">${rs.length}</span></header>
    ${rs.length ? `<div class="rows">${rs.map(row).join("")}</div>` : `<div class="empty"><i></i>${empty}</div>`}</section>`;
  $("#view").innerHTML = `<div class="page sig"><div class="wrap">
    <section class="hero">
      <div class="hl">
        <div class="eb"><i></i>Live · last 30 days · ${many(rows.length, "company", "companies")} scored</div>
        <h1>${word(pass.length)} ${pass.length === 1 ? "buy passes" : "buys pass"}.<br><span>${word(close.length)} ${close.length === 1 ? "is" : "are"} close.</span></h1>
        <p>Every insider buy is scored by the AI. At 65 you get a notification and it is yours to act on. The closer a company sits to the core of the radar, the closer it is to that line.</p>
        <div class="kp">
          <div><span>Closest</span><b>${lead ? esc(lead.c.ticker) + " <em>" + lead.best.ai.score + "</em>" : "–"}</b></div>
          <div><span>Close, 55 to 64</span><b>${close.length}</b></div>
          <div><span>Measured at 21 days</span><b>${h21}</b></div>
        </div>
      </div>
      <div class="rd">${rows.length ? radar(rows) : ""}<div class="rleg"><span><i class="s"></i>65+</span><span><i class="c"></i>55 to 64</span><span><i class="w"></i>Below 55</span><span><i class="l"></i>Shared insider</span></div></div>
    </section>
    ${sect_("Pass the criteria", "AI score 65 or more. Each one triggers a notification.", pass, "Nothing has crossed 65 yet. The first one will reach your phone within 20 minutes of the filing.")}
    ${sect_("Close", "AI score 55 to 64. Another insider buying the same stock often pushes it over.", close, "Nothing in this range right now.")}
    ${rest.length ? `<section class="blk2 more" hidden>${`<div class="rows">${rest.map(row).join("")}</div>`}</section><button class="showall">Show the ${rest.length} below 55</button>` : ""}
    <p class="note">Scores come from Claude reading each Form 4 with the company's news and numbers. Results are tracked against the Russell 2000, net of costs: ${h21} of ~${(st.target_events || 3600).toLocaleString("en-US")} buys measured at 21 days so far, too early to trust the score blindly. Not financial advice.</p>
  </div></div>`;
  const sa = $(".showall"); if (sa) sa.onclick = () => { $(".blk2.more").hidden = false; sa.remove(); bind(); };
  function bind() {
    $$("[data-co]").forEach((b) => {
      b.onclick = () => openCompany(b.dataset.co);
      b.onpointerenter = () => $$(`[data-co="${CSS.escape(b.dataset.co)}"], .sp[data-t="${CSS.escape(b.dataset.co)}"]`).forEach((x) => x.classList.add("hi"));
      b.onpointerleave = () => $$(".hi").forEach((x) => x.classList.remove("hi"));
    });
  }
  bind();
}

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
load();
