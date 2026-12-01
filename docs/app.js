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
  const F = { all: () => true, pass: (c) => (c.best?.ai.score ?? 0) >= 65, close: (c) => { const v = c.best?.ai.score ?? 0; return v >= 55 && v < 65; } };
  const cos = all.filter(F[S.nf] || F.all);
  const placed = cos.filter((c) => c.last.hq), missing = cos.length - placed.length;
  $("#view").innerHTML = `<div class="net" id="net"><svg id="msvg"><g id="world"></g><g id="dots"></g></svg>
    <div class="cap"><b>${many(cos.length, "company", "companies")}</b> with insider buying in the last 60 days</div>
    <div class="nfil seg">${[["all", "All", all.length], ["pass", "AI 65+", all.filter(F.pass).length], ["close", "Close, 55 to 64", all.filter(F.close).length]].map(([k, l, n]) => `<button data-nf="${k}" aria-pressed="${S.nf === k}">${l}<span>${n}</span></button>`).join("")}</div>
    <div class="legend"><span><i style="background:${EM}"></i>AI 65+, passes</span><span><i style="background:#ECF1EF"></i>55 to 64, close</span><span><i style="border:1.3px solid #6E7F7B"></i>Below 55</span><span>Size = amount bought</span>${missing ? `<span>${missing} not on the map (no address)</span>` : ""}</div>
    <div class="zoom"><button id="zi" aria-label="Zoom in">+</button><button id="zo" aria-label="Zoom out">−</button><button id="zf" aria-label="Fit">⤢</button></div></div>`;
  $$("[data-nf]").forEach((b) => (b.onclick = () => { S.nf = b.dataset.nf; closePanel(); vMap(); }));
  loadStates().then((d) => {
    if (S.view !== "map" || !$("#world")) return;
    $("#world").innerHTML = `<path class="land" d="${d}"/>`;
    // dots: projected HQ, colocated companies spread on a small circle
    const pts = placed.map((c) => { const [x, y] = proj(c.last.hq.lon, c.last.hq.lat); return { c, x, y }; });
    const groups = {};
    pts.forEach((p) => (groups[Math.round(p.x / 6) + ":" + Math.round(p.y / 6)] ||= []).push(p));
    Object.values(groups).forEach((g) => { if (g.length > 1) g.forEach((p, i) => { const a = (i / g.length) * 2 * Math.PI; p.x += Math.cos(a) * 5; p.y += Math.sin(a) * 5; }); });
    const vmax = Math.max(1, ...pts.map((p) => p.c.value));
    pts.forEach((p) => { p.r = 4 + 10 * Math.sqrt(p.c.value / vmax); p.s = p.c.best?.ai.score ?? null; });
    pts.sort((a, b) => (a.s ?? 0) - (b.s ?? 0));
    S.pts = pts;
    $("#dots").innerHTML = pts.map((p, i) => { const t = p.s == null ? "n" : p.s >= 65 ? "s" : p.s >= 55 ? "c" : "w";
      return `<g class="dot ${t}" data-i="${i}" data-t="${esc(p.c.ticker)}"><circle class="hit" r="${f1(p.r + 8)}"/><circle class="b" r="${f1(p.r)}"/><text y="${f1(-p.r - 5)}" text-anchor="middle">${esc(p.c.ticker)}</text></g>`; }).join("");
    mapInteract();
    if (S.focus) { const t = S.focus; S.focus = null; selectDot(t); }
  });
}
function mapInteract() {
  const net = $("#net"), world = $("#world"), T = (S.T = { k: 1, x: 0, y: 0 });
  const B = { x0: 0, x1: 960, y0: 30, y1: 500 };
  const place = () => { $$("#dots .dot").forEach((el) => { const p = S.pts[+el.dataset.i]; el.setAttribute("transform", `translate(${f1(p.x * T.k + T.x)} ${f1(p.y * T.k + T.y)})`); }); net.classList.toggle("zin", T.k > S.kfit * 1.6); };
  const clampPan = () => { const W = net.clientWidth, H = net.clientHeight, m = 140;
    T.x = Math.min(W - m - B.x0 * T.k, Math.max(m - B.x1 * T.k, T.x)); T.y = Math.min(H - m - B.y0 * T.k, Math.max(m - B.y1 * T.k, T.y)); };
  const apply = () => { clampPan(); world.setAttribute("transform", `translate(${f1(T.x)} ${f1(T.y)}) scale(${T.k.toFixed(4)})`); place(); };
  S.apply = apply;
  const fit = () => {
    const W = net.clientWidth, H = net.clientHeight, top = 70, bot = 60;
    T.k = Math.min((W - 40) / (B.x1 - B.x0), (H - top - bot) / (B.y1 - B.y0)); T.x = (W - (B.x1 - B.x0) * T.k) / 2 - B.x0 * T.k; T.y = top + (H - top - bot - (B.y1 - B.y0) * T.k) / 2 - B.y0 * T.k;
    S.kfit = T.k; S.kmin = T.k * 0.9; S.kmax = T.k * 8; apply();
  };
  const zoomAt = (f, cx, cy) => { const k = Math.max(S.kmin, Math.min(S.kmax, T.k * f)); T.x = cx - ((cx - T.x) * k) / T.k; T.y = cy - ((cy - T.y) * k) / T.k; T.k = k; apply(); };
  const anim = (to) => { const from = { ...T }, t0 = performance.now(); const step = (t) => { const a = Math.min(1, (t - t0) / 380), e = 1 - Math.pow(1 - a, 3); T.k = from.k + (to.k - from.k) * e; T.x = from.x + (to.x - from.x) * e; T.y = from.y + (to.y - from.y) * e; apply(); if (a < 1) requestAnimationFrame(step); }; requestAnimationFrame(step); };
  S.anim = anim;
  fit();
  const zc = (f) => { const W = net.clientWidth, H = net.clientHeight, k = Math.max(S.kmin, Math.min(S.kmax, T.k * f)); anim({ k, x: W / 2 - ((W / 2 - T.x) * k) / T.k, y: H / 2 - ((H / 2 - T.y) * k) / T.k }); };
  $("#zi").onclick = () => zc(1.6);
  $("#zo").onclick = () => zc(1 / 1.6);
  $("#zf").onclick = () => { const c = { ...T }; fit(); const to = { ...T }; Object.assign(T, c); anim(to); };
  net.addEventListener("wheel", (e) => { e.preventDefault(); const r = net.getBoundingClientRect(); zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
  const ptr = new Map(); let last = null, moved = 0, pinch = null;
  net.addEventListener("pointerdown", (e) => { $(".tip", net)?.remove(); if (e.target.closest(".zoom,.nfil,.panel")) return; ptr.set(e.pointerId, [e.clientX, e.clientY]); last = [e.clientX, e.clientY]; moved = 0; if (ptr.size === 2) { const [a, b] = [...ptr.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), k: T.k }; } });
  net.addEventListener("pointermove", (e) => {
    if (!ptr.has(e.pointerId)) return hover(e);
    ptr.set(e.pointerId, [e.clientX, e.clientY]);
    if (ptr.size === 2 && pinch) { const [a, b] = [...ptr.values()], r = net.getBoundingClientRect(); zoomAt((pinch.k * Math.hypot(a[0] - b[0], a[1] - b[1])) / pinch.d / T.k, (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top); moved += 10; return; }
    const dx = e.clientX - last[0], dy = e.clientY - last[1]; moved += Math.abs(dx) + Math.abs(dy); last = [e.clientX, e.clientY];
    if (moved > 5) { net.classList.add("drag"); T.x += dx; T.y += dy; apply(); }
  });
  const up = (e) => {
    if (!ptr.has(e.pointerId)) return;
    ptr.delete(e.pointerId); if (ptr.size < 2) pinch = null; net.classList.remove("drag");
    if (moved <= 5 && e.type === "pointerup" && !ptr.size) { const el = document.elementFromPoint(e.clientX, e.clientY)?.closest(".dot"); if (el) selectDot(el.dataset.t); else { clearSel(); closePanel(); } }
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
  if (!el) { openCompany(t); return; }
  clearSel(); el.classList.add("sel"); $("#net").classList.add("focus");
  const p = S.pts[+el.dataset.i], net = $("#net"), W = net.clientWidth, H = net.clientHeight, wide = W > 900, T = S.T;
  const k = Math.max(T.k, S.kfit * 1.8);
  S.anim({ k, x: (wide ? (W - 420) / 2 : W / 2) - p.x * k, y: (wide ? H / 2 : H * 0.3) - p.y * k });
  openCompany(t, true);
}

/* ---------- panel ---------- */
function closePanel() { $$(".panel,.scrim").forEach((x) => x.remove()); }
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
function vSignals() {
  const since = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  // one row per company: its best-scored buy in the last 30 days, with all its recent buys summed
  const rows = Object.values(S.co).map((c) => {
    const rec = c.events.filter((e) => e.filing_date >= since), sc_ = rec.filter((e) => e.ai);
    if (!sc_.length) return null;
    const best = sc_.reduce((m, e) => (e.ai.score > m.ai.score ? e : m));
    return { c, best, value: rec.reduce((t, e) => t + (e.value || 0), 0), last: rec[0].filing_date, people: new Set(rec.flatMap((e) => e.owners.map((o) => o.name))).size };
  }).filter(Boolean).sort((a, b) => b.best.ai.score - a.best.ai.score || (b.last > a.last ? 1 : -1));
  const pass = rows.filter((r) => r.best.ai.score >= 65), close = rows.filter((r) => r.best.ai.score >= 55 && r.best.ai.score < 65);
  const st = S.st || {}, h21 = st.horizons?.["21"]?.n || 0;
  const item = (r) => {
    const o = r.best.outcome || {}, v = o.net21 ?? o.net5;
    return `<button class="it" data-co="${esc(r.c.ticker)}">${sc(r.best)}
      <div><div class="l1"><span class="t">${esc(r.c.ticker)}</span><span class="n">${esc(cname(r.c.issuer))}</span></div><div class="s">${many(r.people, "insider", "insiders")} buying · last report ${fdate(r.last)}</div></div>
      <div class="v">${money(r.value)}</div><div class="o"><span class="${cls(v)}">${v == null ? "–" : pct(v)}</span><small>${o.net21 != null ? "after 21 days" : o.net5 != null ? "after 5 days" : "too early"}</small></div></button>`;
  };
  $("#view").innerHTML = `<div class="page"><div class="wrap">
    <section class="grp"><div class="gh"><h2>Pass the criteria</h2><span class="tag pass">AI 65+</span><span class="cnt">${pass.length}</span></div>
      <p class="lead">Buys the AI rates 65 or more. Each one also sends you a notification.</p>
      ${pass.length ? `<div class="list">${pass.map(item).join("")}</div>` : '<div class="none">None in the last 30 days. You will get a notification as soon as one appears.</div>'}</section>
    <section class="grp"><div class="gh"><h2>Close</h2><span class="tag">AI 55 to 64</span><span class="cnt">${close.length}</span></div>
      <p class="lead">Interesting buys that fall just short. Worth watching: another insider buying the same stock often pushes the score up.</p>
      ${close.length ? `<div class="list">${close.map(item).join("")}</div>` : '<div class="none">None in the last 30 days.</div>'}</section>
    <p class="note">Last 30 days. Tap a buy for the AI's reasoning. “After 5 / 21 days” is the stock's return minus the Russell 2000 from the day after the report, net of costs.
      AI track record: ${h21} of ~${(st.target_events || 3600).toLocaleString("en-US")} buys measured at 21 days, too early to trust the score blindly. Not financial advice.</p></div></div>`;
  $$("[data-co]").forEach((b) => (b.onclick = () => openCompany(b.dataset.co)));
}

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
load();
