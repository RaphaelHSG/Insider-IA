"use strict";
/* Meridian: a home terminal, four views (Map, Signals, Trades) and one detail panel. All data comes from the pipeline in data/. */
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
// a share repurchase programme announced in the past year (pipeline: data/buybacks.json)
const bbOf = (t) => (S.bb?.[t]?.found ? S.bb[t] : null);
const BBTAG = '<em class="bbg al" title="Share buyback announced in the past year">Buyback</em>';
// Buyback is only shown for red-alert companies (score 65+), in red (Raphael, Dec 11)
const bbRed = (t, v) => (v >= 65 ? bbOf(t) : null);
// when the signal appeared: the first filing of the current wave of buys (filings at most 30 days apart)
const localDay = (t) => new Date(t).toLocaleDateString("en-CA");
const seenDay = (e) => (e.collected_at || e.scored_at ? localDay(e.collected_at || e.scored_at) : e.filing_date);
// the current wave of buys (gaps of 30 days or less between filings)
const wave = (c) => { const ds = [...new Set(c.events.map((e) => e.filing_date))].sort().reverse(); let f = ds[0]; for (const d of ds.slice(1)) { if ((new Date(f) - new Date(d)) / 864e5 > 30) break; f = d; } return c.events.filter((e) => e.filing_date >= f); };
const firstFiled = (c) => wave(c).map((e) => e.filing_date).sort()[0];
// the entry clock starts at the filing that took the company to 65+ (a later buy can push an older wave over the line)
const hotFiled = (c) => wave(c).filter((x) => x.ai?.score >= 65).map((x) => x.filing_date).sort()[0] || firstFiled(c);
const firstSeen = (c) => { const w = wave(c), d = w.map(seenDay).sort()[0]; return d < firstFiled(c) ? firstFiled(c) : d; };
const daysAgo = (d) => Math.max(0, Math.round((new Date(localDay(Date.now())) - new Date(d)) / 864e5));
const ago = (d) => { const n = daysAgo(d); return n === 0 ? "today" : n === 1 ? "yesterday" : n < 14 ? `${n} days ago` : `${Math.round(n / 7)} weeks ago`; };
const NEWTAG = '<em class="nwg">New</em>';
const sc = (e) => `<div class="sc ${tier(e)}">${e && e.ai ? e.ai.score : "–"}</div>`;
const X = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>';

// data URLs with a per-minute token: GitHub Pages' CDN caches each URL for 10 minutes, a new token skips that
const fresh = (u) => u + (u.includes("?") ? "&" : "?") + "t=" + Math.floor(Date.now() / 60000);
// how long a signal stays live: the same window for the home page, the Map and Signals, so all three always show the same companies
const LIVE_DAYS = 30;
async function load() {
  const get = (u) => fetch(fresh(u), { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const [e, s, m, bb] = await Promise.all([get("data/events.json"), get("data/stats.json"), get("data/markets.json"), get("data/buybacks.json")]);
  S.ev = Array.isArray(e) ? e : []; S.st = s; S.mk = m; S.bb = bb || {};
  const C = {};
  for (const x of S.ev) {
    x.owners = x.owners || [];
    const c = (C[x.ticker] ||= { ticker: x.ticker, issuer: x.issuer, sector: sect(x.sector_broad), industry: x.sector, mcap: x.market_cap, events: [], insiders: new Set(), value: 0, best: null });
    c.events.push(x); c.value += x.value || 0;
    x.owners.forEach((o) => c.insiders.add(o.name));
  }
  const since = new Date(Date.now() - LIVE_DAYS * 864e5).toISOString().slice(0, 10);
  const bestOf = (es) => es.reduce((m, e) => (e.ai && (!m || e.ai.score > m.ai.score) ? e : m), null);
  Object.values(C).forEach((c) => { c.events.sort((a, b) => (b.filing_date > a.filing_date ? 1 : -1)); c.last = c.events[0];
    // live: filings inside the window; best: the best score among them (an older one only when none is live)
    c.live = c.events.filter((e) => e.filing_date >= since); c.liveValue = c.live.reduce((t, e) => t + (e.value || 0), 0);
    c.isLive = c.live.some((e) => e.ai); c.best = bestOf(c.live) || bestOf(c.events); c.top = c.best || c.last; });
  const I = {};
  Object.values(C).forEach((c) => c.insiders.forEach((n) => (I[n] ||= []).push(c.ticker)));
  S.co = C; S.ins = I;
  const upd = s?.updated ? new Date(s.updated) : null;
  $("#upd").textContent = upd ? "Updated " + upd.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : "";
  search();
  S.loaded = true;
  render();
  preload();
  bootData();
}

// Trades is hidden for now (Raphael, Dec 7 2026): set TRADES_ON to true to bring it back. The trade log in localStorage is kept.
const TRADES_ON = false;
const VIEWS = [["map", "Map"], ["signals", "Signals"], ["trades", "Trades"], ["research", "Research"]].filter(([k]) => TRADES_ON || k !== "trades");
function render() {
  $("#tabs").innerHTML = VIEWS.map(([k, l]) => `<button data-v="${k}" ${S.view === k ? 'aria-current="page"' : ""}>${l}</button>`).join("");
  $$("#tabs button").forEach((b) => (b.onclick = () => {
    if (S.view === b.dataset.v || S.switching) return;
    $$("#tabs button").forEach((x) => x.toggleAttribute("aria-current", x === b));
    const v = $("#view"); S.view = b.dataset.v; render();
    v.classList.remove("enter"); void v.offsetWidth; v.classList.add("enter");
  }));
  if (S.lastView !== S.view) { S.typedFor = null; S.lastView = S.view; S.rsModel = null; }
  closePanel(); ({ map: vMap, signals: vSignals, trades: vTrades, research: vResearch })[S.view]();
  if (typeof tickCountdown === "function") tickCountdown();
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
document.addEventListener("keydown", (e) => { if (e.key === "Escape") { const ch = $(".chart"); if (ch) ch._close(); else if ($(".cn2")) unfocus(); else { closePanel(); clearSel(); } } });
// leave a company: the card slides out and the map glides back to the whole US
function unfocus() {
  const el = $(".cn2"); if (el) { el.classList.add("out"); setTimeout(() => el.remove(), 180); }
  clearSel();
  if (S.view === "map" && S.home) S.home();
}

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
  const all = Object.values(S.co).filter((c) => c.isLive);
  // the ten closest to the 65 threshold (plus anything already above it) lead; the next 20 follow, smaller and unlabeled
  const sorted = all.slice().sort((a, b) => b.best.ai.score - a.best.ai.score || b.liveValue - a.liveValue);
  const nTop = Math.max(10, sorted.filter((c) => c.best.ai.score >= 65).length), ranked = sorted.slice(0, nTop + 20);
  S.topList = ranked.map((c) => c.ticker);
  const top = new Set(S.topList.slice(0, nTop)), cos = ranked;
  const placed = cos.filter((c) => c.last.hq), missing = cos.length - placed.length;
  const mcmd = `map.render(companies=${cos.length}, alerts=${cos.filter((c) => c.best.ai.score >= 65).length})`;
  $("#view").innerHTML = `<div class="net" id="net"><div class="mcmd"><div class="xc" data-ty="${esc(mcmd)}">${esc(mcmd)}<span class="xcm">  # last ${LIVE_DAYS} days, top ${cos.length}</span></div></div><div id="fullw"></div><canvas id="base"></canvas><div class="layer" id="layer"><svg id="msvg"><g id="world"></g><g id="links"></g><g id="leads"></g></svg><div id="dots"></div></div>
    <button class="back" id="back" aria-label="Back to the whole map"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>Back to map</button>
    <div class="legend"><span><i class="lga"></i>AI 65+, passes</span><span><i style="background:#ECF1EF"></i>55 to 64, close</span><span><i style="width:6px;height:6px;border:1.2px solid #8A9A96"></i>Next ${cos.length - top.size}</span><span><i class="lgi"></i>Same insider</span><span><i class="lgs"></i>Same sector</span><span>Size = amount bought</span>${missing ? `<span>${missing} not on the map (no address)</span>` : ""}</div>
    <div class="cdn" id="cdn" aria-live="off"><i></i><span>Next update</span><b class="mono">–</b></div>
    <div class="zoom"><button id="zi" aria-label="Zoom in">+</button><button id="zo" aria-label="Zoom out">−</button><button id="zf" aria-label="Fit">⤢</button></div></div>`;
  typeCmds();
  loadStates().then((d) => {
    if (S.view !== "map" || !$("#world")) return;
    // relief: a soft cast shadow, a darker slab edge under the land, light falling from the north, a thin lit rim;
    // halo: every company with a live signal glows from inside the land, so busy regions light up
    const glow = all.filter((c) => c.last.hq).map((c) => { const [x, y] = proj(c.last.hq.lon, c.last.hq.lat); return { x, y, v: c.liveValue, s: c.best?.ai.score ?? 0 }; });
    const gmax = Math.max(1, ...glow.map((g) => g.v));
    S.base = { path: (S.landPath ||= new Path2D(d)), glow, gmax };
    const pts = placed.map((c) => { const [x, y] = proj(c.last.hq.lon, c.last.hq.lat); return { c, x, y }; });
    pts.forEach((p) => { p.top = top.has(p.c.ticker); p.s = p.c.best?.ai.score ?? null; });
    const vmax = Math.max(1, ...pts.filter((p) => p.top).map((p) => p.c.liveValue));
    pts.forEach((p) => { p.r = p.top ? 5 + 9 * Math.sqrt(Math.min(1, p.c.liveValue / vmax)) : 4; });
    pts.sort((a, b) => (a.top - b.top) || ((a.s ?? 0) - (b.s ?? 0)));
    S.pts = pts;
    // links: a shared insider (strong), and within each sector the shortest tree joining its companies (faint)
    const E = [];
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
      const sh = [...pts[i].c.insiders].filter((n) => pts[j].c.insiders.has(n));
      if (sh.length) E.push({ a: i, b: j, k: "ins" });
    }
    const bySec = {};
    pts.forEach((p, i) => { if (p.c.sector && p.c.sector !== "Other") (bySec[p.c.sector] ||= []).push(i); });
    Object.values(bySec).forEach((ix) => {
      if (ix.length < 2) return;
      const inT = new Set([ix[0]]);
      while (inT.size < ix.length) {
        let best = null;
        inT.forEach((a) => ix.forEach((b) => { if (inT.has(b)) return; const dd = Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y); if (!best || dd < best[2]) best = [a, b, dd]; }));
        inT.add(best[1]);
        if (best[2] < 180 && !E.some((e) => (e.a === best[0] && e.b === best[1]) || (e.a === best[1] && e.b === best[0]))) E.push({ a: best[0], b: best[1], k: "sec" }); // no coast-to-coast spaghetti
      }
    });
    S.edges = E;
    $("#leads").innerHTML = pts.map(() => `<g class="ld"><line/><circle r="1.4"/></g>`).join("");
    $("#dots").innerHTML = pts.map((p, i) => {
      const t = p.s == null ? "n" : p.s >= 65 ? "s" : p.s >= 55 ? "c" : "w";
      const lab = p.top ? (() => { const bb = bbRed(p.c.ticker, p.s), txt = `${p.c.ticker} ${p.s}`, rm = t === "s" ? 10 : 0, w = txt.length * 6.7 + 14 + rm + (bb ? 50 : 0); p.w = w; return `<g class="pill${bb ? " hasbb" : ""}" transform="translate(${f1(p.r + 4)} ${f1(-p.r - 15)})"><rect width="${f1(w)}" height="19" rx="5"/>${rm ? `<circle class="rm" cx="9" cy="9.5" r="2.6"/>` : ""}<text x="${7 + rm}" y="13"><tspan class="tk">${esc(p.c.ticker)}</tspan> <tspan class="sv">${p.s}</tspan></text>${bb ? `<g transform="translate(${f1(txt.length * 6.7 + 12 + rm)} 3.5)"><rect class="bbr" width="46" height="12" rx="3"/><text class="bbt" x="23" y="9" text-anchor="middle">BUYBACK</text></g>` : ""}</g>`; })()
        : `<text class="lb" y="${f1(-p.r - 5)}" text-anchor="middle">${esc(p.c.ticker)}</text>`;
      return `<div class="dot ${t}${p.top ? " top" : " sub"}" data-i="${i}" data-t="${esc(p.c.ticker)}">${t === "s" ? `<i class="pls" style="--r:${f1(p.r)}px"></i><i class="pls p2" style="--r:${f1(p.r)}px"></i>` : ""}<svg class="dsv" width="1" height="1"><circle class="hit" r="${f1(p.r + 8)}"/>${t === "s" ? `<circle class="ha" r="${f1(p.r + 5)}"/>` : ""}<circle class="b" r="${f1(p.r)}"/>${t === "s" ? `<circle class="co" r="${f1(Math.max(2.6, p.r * 0.42))}"/>` : ""}${lab}</svg></div>`;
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
    drawBase(T);
    declutter();
    const dots = $("#dots").children, leads = $("#leads").children;
    S.pts.forEach((p, i) => {
      dots[i].style.transform = `translate3d(${f1(p.qx)}px,${f1(p.qy)}px,0)`;
      const moved = Math.hypot(p.qx - p.ax, p.qy - p.ay) > 1.5, [ln, cc] = leads[i].children;
      leads[i].style.display = moved ? "" : "none";
      if (moved) { ln.setAttribute("x1", f1(p.ax)); ln.setAttribute("y1", f1(p.ay)); ln.setAttribute("x2", f1(p.qx)); ln.setAttribute("y2", f1(p.qy)); cc.setAttribute("cx", f1(p.ax)); cc.setAttribute("cy", f1(p.ay)); }
    });
    drawLinks();
    Object.assign(R, T); layer.style.transform = ""; net.classList.remove("moving"); net.classList.toggle("zin", T.k > S.kfit * 1.6);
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
  const liveBase = () => { posFull(T); const cv = $("#base"); if (cv && cv.style.visibility !== "hidden") cv.style.visibility = "hidden"; };
  // during a programmed zoom the dots keep their size and are simply moved each frame (no bitmap scaling, no snap at the end)
  const placeDots = (e) => {
    const dots = $("#dots").children;
    S.pts.forEach((p, i) => { const ox = p.o0[0] + (p.o1[0] - p.o0[0]) * e, oy = p.o0[1] + (p.o1[1] - p.o0[1]) * e; p.ax = p.x * T.k + T.x; p.ay = p.y * T.k + T.y; p.qx = p.ax + ox; p.qy = p.ay + oy;
      dots[i].style.transform = `translate3d(${f1(p.qx)}px,${f1(p.qy)}px,0)`; });
  };
  const live = () => { liveBase(); if (!net.classList.contains("moving")) net.classList.add("moving"); const s = T.k / R.k; layer.style.transform = `translate3d(${(T.x - R.x * s).toFixed(2)}px,${(T.y - R.y * s).toFixed(2)}px,0) scale(${s.toFixed(5)})`; };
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
    // one coherent motion: the SVG layer is not scaled; the base map bitmap is the one that covers more ground
    // (zooming out: paint the destination first, so no edge of the map is ever missing)
    if (layer.style.transform) { layer.style.transform = ""; Object.assign(R, T); }
    // where each dot will sit once decluttered at the destination, so the offsets glide there instead of snapping
    S.pts.forEach((p) => (p.o0 = [p.qx - p.ax, p.qy - p.ay]));
    const keep = { ...T }; Object.assign(T, to); clampPan(); declutter(); S.pts.forEach((p) => (p.o1 = [p.qx - p.ax, p.qy - p.ay])); Object.assign(T, keep);
    S.pts.forEach((p) => { p.ax = p.x * T.k + T.x; p.ay = p.y * T.k + T.y; p.qx = p.ax + p.o0[0]; p.qy = p.ay + p.o0[1]; });

    net.classList.add("moving", "anim");
    const step = (t) => { const a = Math.min(1, (t - t0) / ms), e = a < 0.5 ? 4 * a * a * a : 1 - Math.pow(-2 * a + 2, 3) / 2;
      T.k = from.k * Math.pow(to.k / from.k, e); T.x = from.x + (to.x - from.x) * e; T.y = from.y + (to.y - from.y) * e; clampPan(); liveBase(); placeDots(e);
      if (a < 1) animId = requestAnimationFrame(step); else { busy = false; commit(); net.classList.remove("anim"); } };
    animId = requestAnimationFrame(step);
  };
  S.anim = anim;
  S.home = () => anim(fitT(), 760);
  $("#back").onclick = unfocus;
  fit();
  const zc = (f) => { const W = net.clientWidth, H = net.clientHeight, k = Math.max(S.kmin, Math.min(S.kmax, T.k * f)); anim({ k, x: W / 2 - ((W / 2 - T.x) * k) / T.k, y: H / 2 - ((H / 2 - T.y) * k) / T.k }, 380); };
  $("#zi").onclick = () => zc(1.8);
  $("#zo").onclick = () => zc(1 / 1.8);
  $("#zf").onclick = () => { const f = fitT(); anim(f); };
  net.addEventListener("wheel", (e) => { e.preventDefault(); const r = net.getBoundingClientRect(); zoomAt(Math.exp(-e.deltaY * 0.002), e.clientX - r.left, e.clientY - r.top); update(); }, { passive: false });
  const ptr = new Map(); let last = null, moved = 0, pinch = null;
  net.addEventListener("pointerdown", (e) => {
    $(".tip", net)?.remove(); if (e.target.closest(".zoom,.nfil,.panel,.back")) return;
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
    if (e.type === "pointerup") { const el = document.elementFromPoint(e.clientX, e.clientY)?.closest(".dot"); if (el) selectDot(el.dataset.t); else if ($(".cn2")) unfocus(); }
  };
  net.addEventListener("pointerup", up); net.addEventListener("pointercancel", up);
  let tip = null;
  function hover(e) {
    tip?.remove(); tip = null;
    const el = e.target.closest?.(".dot"); if (!el || e.pointerType === "touch") return;
    const c = S.co[el.dataset.t], h = c.last.hq, r = net.getBoundingClientRect();
    tip = document.createElement("div"); tip.className = "tip";
    tip.innerHTML = `<span class="mono">${esc(c.ticker)}</span> ${esc(cname(c.issuer))}<small>${c.best ? "AI " + c.best.ai.score : "Not scored yet"} · ${money(c.liveValue)} · ${esc(h.city || "")}${h.state ? ", " + esc(h.state) : ""}</small>`;
    net.appendChild(tip); tip.style.left = Math.min(e.clientX - r.left + 14, r.width - 270) + "px"; tip.style.top = e.clientY - r.top + 14 + "px";
  }
  net.addEventListener("pointerleave", () => { tip?.remove(); tip = null; });
  window.onresize = () => S.view === "map" && fit();
}
// The decorative base map (cast shadow, slab edge, lit land, glowing halos, rim) is painted once per settled view
// on a canvas; while the map moves it is just a bitmap the GPU slides and scales.
// paint the base map with `a` device pixels per map unit, map origin at device pixel (ox, oy)
function paintBase(x, a, ox, oy, soft) {
  const B = S.base, P = B.path, lw = 1.5 / a; // line widths in map units, about 1 css px at the cached scale
  const at = (dy) => x.setTransform(a, 0, 0, a, ox, oy + dy * a);
  [[16, .16], [10, .28], [6, .4]].forEach(([dy, al]) => { at(dy); x.globalAlpha = al; x.fillStyle = "#000"; x.fill(P); });
  x.globalAlpha = 1;
  at(4); x.fillStyle = "#070A0B"; x.fill(P);
  at(2); x.fillStyle = "#0B1011"; x.fill(P);
  at(0);
  const g = x.createLinearGradient(0, 30, 0, 500); g.addColorStop(0, "#1C2627"); g.addColorStop(.55, "#151D1E"); g.addColorStop(1, "#0F1516");
  x.fillStyle = g; x.fill(P);
  x.save(); x.clip(P); x.globalAlpha = soft ? 0.5 : 1;
  for (const h of B.glow) {
    const r = 24 + 46 * Math.sqrt(h.v / B.gmax), red = h.s >= 65, rg = x.createRadialGradient(h.x, h.y, 0, h.x, h.y, r), c = red ? "255,59,48" : "213,221,218";
    rg.addColorStop(0, `rgba(${c},${red ? .45 : .2})`); rg.addColorStop(.4, `rgba(${c},${red ? .14 : .07})`); rg.addColorStop(1, `rgba(${c},0)`);
    x.fillStyle = rg; x.beginPath(); x.arc(h.x, h.y, r, 0, 2 * Math.PI); x.fill();
  }
  x.restore(); x.globalAlpha = 1;
  x.lineJoin = "round"; x.lineWidth = lw * 0.7 * 1.5; x.strokeStyle = "#33423F"; x.stroke(P);
  at(-0.6); x.lineWidth = lw * 0.8 * 1.5; x.strokeStyle = "rgba(236,241,239,.07)"; x.stroke(P);
}
// The whole base map is painted once into a cached bitmap; any view is then a single drawImage (about 1 ms).
// Only a settled, zoomed-in view is repainted from the vectors, so it stays sharp.
const BQ = 2.5, BX0 = -20, BY0 = 10, BW = 1010, BH = 540;
function baseCache() {
  const key = S.base.glow.map((g) => `${g.x | 0},${g.y | 0},${g.v},${g.s}`).join(";");
  if (S.baseImg && S.baseImg._key === key) return S.baseImg;
  const c = document.createElement("canvas"); c.width = BW * BQ; c.height = BH * BQ;
  paintBase(c.getContext("2d"), BQ, -BX0 * BQ, -BY0 * BQ, false);
  c._key = key; return (S.baseImg = c);
}
// Base map on screen: the cached full-map bitmap, placed with a GPU transform (always complete, never repainted while
// moving). When a settled view is zoomed in past the cache resolution, a sharp vector repaint of just that view is laid
// on top and hidden again as soon as the map moves.
function posFull(T) {
  const w = $("#fullw"); if (!w || !S.base) return;
  const c = baseCache(); if (c.parentNode !== w) { w.innerHTML = ""; w.appendChild(c); }
  c.style.transform = `translate3d(${(T.x + BX0 * T.k).toFixed(2)}px,${(T.y + BY0 * T.k).toFixed(2)}px,0) scale(${(T.k / BQ).toFixed(5)})`;
}
function drawBase(T) {
  posFull(T);
  const cv = $("#base"); if (!cv || !S.base) return;
  const net = $("#net"), W = net.clientWidth, H = net.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1), a = dpr * T.k;
  cv.style.visibility = "hidden"; clearTimeout(S.sharpT);
  if (a <= BQ * 1.25) return;
  const V = { k: T.k, x: T.x, y: T.y };
  // sharpen a zoomed-in view a moment after it settles, so the paint never lands on an animation frame
  S.sharpT = setTimeout(() => { if (!S.T || S.T.k !== V.k || S.T.x !== V.x || S.T.y !== V.y || $("#net")?.classList.contains("moving")) return;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.width = W + "px"; cv.style.height = H + "px"; }
  const x = cv.getContext("2d"); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, cv.width, cv.height);
  paintBase(x, a, dpr * V.x, dpr * V.y, V.k > (S.kfit || 1) * 1.6);
  cv.style.visibility = ""; }, 140);
}
function clearSel() { $$("#dots .sel").forEach((x) => x.classList.remove("sel")); $("#net")?.classList.remove("focus"); $$("#links .on").forEach((x) => x.classList.remove("on")); }
// gently curved links between dots, drawn at their decluttered screen positions
function drawLinks() {
  const g = $("#links"); if (!g || !S.edges) return;
  const sel = $("#dots .sel")?.dataset.i;
  g.innerHTML = S.edges.map((e) => {
    const a = S.pts[e.a], b = S.pts[e.b], dx = b.qx - a.qx, dy = b.qy - a.qy, L = Math.hypot(dx, dy) || 1, bend = Math.min(60, L * 0.16);
    const cx = (a.qx + b.qx) / 2 - (dy / L) * bend, cy = (a.qy + b.qy) / 2 + (dx / L) * bend;
    const on = sel != null && (String(e.a) === sel || String(e.b) === sel);
    return `<path class="lk ${e.k}${on ? " on" : ""}${a.top && b.top ? " tt" : ""}" d="M${f1(a.qx)} ${f1(a.qy)}Q${f1(cx)} ${f1(cy)} ${f1(b.qx)} ${f1(b.qy)}"/>`;
  }).join("");
}
function selectDot(t) {
  const el = $(`#dots .dot[data-t="${CSS.escape(t)}"]`);
  if (!el) { openNet(t); return; }
  clearSel(); el.classList.add("sel"); $("#net").classList.add("focus"); drawLinks();
  const p = S.pts[+el.dataset.i], net = $("#net"), W = net.clientWidth, H = net.clientHeight, wide = W - 420 >= 300, T = S.T;
  const k = S.kfit * 2.6;
  const side = W - 412 >= 300 ? 412 : 0, bottom = side ? 0 : H * 0.45;
  S.anim({ k, x: (W - side) / 2 - p.x * k, y: (H - bottom) / 2 - p.y * k }, 760);
  openNet(t); $(".cn2")?.classList.add("zin");
}

/* ---------- Company card: a compact network panel on the right, the company as the hub and its key points wired below ---------- */
function openNet(t) {
  const c = S.co[t]; if (!c) return;
  closePanel();
  const e = c.top, a = e.ai || {}, h = c.last.hq, v = a.score;
  const list = S.topList || [], idx = list.indexOf(t);
  const status = a.gate?.length ? `AI ${a.score_raw}, held back: ${a.gate.join(", ")}` : v == null ? "Not scored yet" : v >= 65 ? "Passes the criteria" : `${65 - v} point${65 - v > 1 ? "s" : ""} short of 65`;
  const R = 38, C = 2 * Math.PI * R, fr = Math.max(0, Math.min(1, (v || 0) / 100)), tk = 0.65 * 2 * Math.PI - Math.PI / 2;
  const ring = `<svg class="ring" viewBox="0 0 96 96"><circle cx="48" cy="48" r="${R}" class="r0"/><circle cx="48" cy="48" r="${R}" class="r1${v >= 65 ? " s" : ""}" stroke-dasharray="${f1(C * fr)} ${f1(C)}" transform="rotate(-90 48 48)"/>
    <line x1="${f1(48 + Math.cos(tk) * (R - 5))}" y1="${f1(48 + Math.sin(tk) * (R - 5))}" x2="${f1(48 + Math.cos(tk) * (R + 5))}" y2="${f1(48 + Math.sin(tk) * (R + 5))}" class="r65"/></svg>`;
  const short = (s, n = 150) => { s = String(s || "").trim(); const one = s.split(/(?<=[.!?])\s+/)[0] || s; return one.length > n ? one.slice(0, n - 1).replace(/[\s,;:]+\S*$/, "") + "…" : one; };
  const people = new Set(c.events.flatMap((x) => x.owners.map((o) => o.name))).size;
  const f0 = firstSeen(c), nd = daysAgo(f0);
  const pts = [
    ["In short", `<p>${esc(short(a.these || "The AI has not read this buy yet.", 170))}</p>`, ""],
    a.signaux_positifs?.length ? ["For", `<ul>${a.signaux_positifs.slice(0, 2).map((x) => `<li>${esc(short(x, 90))}</li>`).join("")}</ul>`, "pos"] : null,
    a.signaux_negatifs?.length ? ["Against", `<ul>${a.signaux_negatifs.slice(0, 2).map((x) => `<li>${esc(short(x, 90))}</li>`).join("")}</ul>`, "neg"] : null,
    ["Buyers", `<p><b>${money(c.value)}</b> by ${many(people, "insider", "insiders")} · last ${fdate(c.last.filing_date)}</p>`, ""],
    ["Stock", `<p><b class="${cls(e.ret_20d)}">${pct(e.ret_20d)}</b> in the 20 days before · <b>${pct(e.pct_from_52w_high)}</b> from its 52-week high</p>`, ""],
    bbRed(t, v) ? ["Buyback", (() => { const b = bbOf(t); return `<p>${b.amount ? `<b>${money(b.amount)}</b>` + (b.pct_mcap != null ? `, <b>${(b.pct_mcap * 100).toFixed(1)}%</b> of the company's value` : "") : "Amount not stated"} · announced ${fdate(b.announced)}</p><p class="bbh">${esc(short(b.headline, 110))}</p>`; })(), "bbk"] : null,
  ].filter(Boolean);
  const el = document.createElement("aside");
  el.className = "cn2" + (v >= 65 ? " al" : "");
  el.innerHTML = `<button class="x cx" aria-label="Close">${X}</button>
    <div class="hub2"><div class="node2">${ring}<span class="${v >= 65 ? "s" : ""}">${v ?? "–"}</span></div>
      <div class="hid"><b>${esc(c.ticker)}</b>${daysAgo(firstSeen(c)) <= 2 ? NEWTAG : ""}${bbRed(t, v) ? BBTAG : ""}<h3>${esc(cname(c.issuer))}</h3><p>${esc(c.sector)}${h ? " · " + esc(h.city || "") + (h.state ? ", " + esc(h.state) : "") : ""}</p></div></div>
    <div class="st2${v >= 65 ? " s" : ""}">${status}</div>
    <div class="age2"><div><span>Appeared</span><b>${fdate(f0)}</b>${firstFiled(c) !== f0 ? `<small>Filed ${fdate(firstFiled(c))}</small>` : ""}</div><div class="${nd <= 2 ? "nw" : ""}"><span>Since</span><b>${nd === 0 ? "Today" : nd === 1 ? "1 day" : nd < 14 ? nd + " days" : Math.round(nd / 7) + " weeks"}</b></div></div>
    <div class="spine">${pts.map(([l, b, k], i) => `<section class="kp2 ${k}" style="--i:${i}"><h4>${l}</h4>${b}</section>`).join("")}</div>
    <div class="ft2"><div class="acts"><button class="btn2" data-chart="${esc(t)}"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M7 4v16M17 6v12M12 9v6"/><rect x="5" y="8" width="4" height="7" rx="1"/><rect x="15" y="9" width="4" height="5" rx="1"/></svg>Chart</button>${c.last.url ? `<a class="btn2" href="${esc(c.last.url)}" target="_blank" rel="noopener">SEC ↗</a>` : ""}</div>
      ${idx >= 0 ? `<div class="nav"><button data-step="-1" aria-label="Previous">‹</button><span>${idx + 1} / ${list.length}</span><button data-step="1" aria-label="Next">›</button></div>` : ""}</div>`;
  $("#view").appendChild(el);
  $("[data-chart]", el).onclick = () => openChart(t);
  $(".cx", el).onclick = unfocus;
  $$("[data-step]", el).forEach((b) => (b.onclick = () => { const n = list[(idx + +b.dataset.step + list.length) % list.length]; selectDot(n); }));
}

/* ---------- Price chart: daily candles, insider buys marked, the 21-day holding window shaded ---------- */
const PX = {};
async function openChart(t) {
  const c = S.co[t]; if (!c) return;
  $(".chart")?.remove();
  const el = document.createElement("div");
  el.className = "chart";
  el.innerHTML = `<div class="chd"><div><b>${esc(c.ticker)}</b><span>${esc(cname(c.issuer))}</span></div><div class="chq" id="chq"></div>
    <div class="seg chtf">${[["3M", 63], ["6M", 126], ["1Y", 252]].map(([l, n]) => `<button data-n="${n}" aria-pressed="${n === 63}">${l}</button>`).join("")}</div>
    <button class="x chx" aria-label="Close chart">${X}</button></div>
    <div class="chb" id="chb"><div class="chm">Loading prices…</div></div>`;
  $("#view").appendChild(el);
  const close = () => { el.classList.add("out"); setTimeout(() => el.remove(), 180); };
  $(".chx", el).onclick = close;
  el._close = close;
  let data = PX[t];
  if (!data) {
    data = await fetch(fresh(`data/px/${encodeURIComponent(t)}.json`), { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (data) PX[t] = data;
  }
  if (!el.isConnected) return;
  if (!data?.d?.length) { $("#chb", el).innerHTML = `<div class="chm">Prices for this company are being downloaded. They appear here within the next update, usually in under 30 minutes.</div>`; return; }
  let n = 63;
  const draw = () => drawChart(el, c, data.d.slice(-n));
  $$(".chtf button", el).forEach((b) => (b.onclick = () => { n = +b.dataset.n; $$(".chtf button", el).forEach((x) => x.setAttribute("aria-pressed", x === b)); draw(); }));
  draw();
  new ResizeObserver(() => el.isConnected && draw()).observe($("#chb", el));
}
function drawChart(el, c, d) {
  const box = $("#chb", el), W = box.clientWidth, H = box.clientHeight;
  if (W < 50 || H < 50) return;
  const padL = 8, padR = 58, padT = 16, volH = 0, padB = 26, plotH = H - padT - padB;
  const lo = Math.min(...d.map((r) => r[3])), hi = Math.max(...d.map((r) => r[2]));
  const buys = c.events.filter((e) => e.trade_last || e.filing_date);
  const avg = buys.length ? buys.reduce((s, e) => s + (e.avg_price || 0) * (e.value || 0), 0) / Math.max(1, buys.reduce((s, e) => s + (e.avg_price ? e.value || 0 : 0), 0)) : null;
  const ymin = lo * 0.985, ymax = hi * 1.015;
  const step = (W - padL - padR) / d.length, cw = Math.max(1.5, Math.min(9, step * 0.62));
  const X_ = (i) => padL + step * (i + 0.5), Y = (v) => padT + (1 - (v - ymin) / (ymax - ymin)) * plotH;
  const vmax = Math.max(1, ...d.map((r) => r[5])), vY = H - padB, VH = (v) => (v / vmax) * volH;
  const idx = {}; d.forEach((r, i) => (idx[r[0]] = i));
  const near = (day) => { if (idx[day] != null) return idx[day]; const j = d.findIndex((r) => r[0] >= day); return j < 0 ? null : j; };
  // y grid: 4 round levels
  const span = ymax - ymin, mag = Math.pow(10, Math.floor(Math.log10(span / 4))), stp = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= 5);
  let grid = "";
  for (let v = Math.ceil(ymin / stp) * stp; v <= ymax; v += stp) grid += `<line class="g" x1="${padL}" x2="${W - padR}" y1="${f1(Y(v))}" y2="${f1(Y(v))}"/><text class="ya" x="${W - padR + 8}" y="${f1(Y(v) + 4)}">${v < 10 ? v.toFixed(2) : v.toFixed(v < 100 ? 1 : 0)}</text>`;
  // x labels: month starts
  let xl = "", lastM = "";
  d.forEach((r, i) => { const m = r[0].slice(0, 7); if (m !== lastM) { if (lastM) xl += `<line class="g v" x1="${f1(X_(i) - step / 2)}" x2="${f1(X_(i) - step / 2)}" y1="${padT}" y2="${vY}"/><text class="xa" x="${f1(X_(i) - step / 2 + 4)}" y="${H - 8}">${new Date(r[0] + "T12:00:00").toLocaleDateString("en-US", { month: "short" })}</text>`; lastM = m; } });
  // holding window after the latest report
  const lastF = c.last.filing_date, wi = near(lastF);
  const win = wi == null ? "" : `<rect class="win" x="${f1(X_(wi) + step / 2)}" y="${padT}" width="${f1(Math.min(21, d.length - wi - 1) * step + (d.length - wi - 1 < 21 ? step / 2 : 0))}" height="${vY - padT}"/>`;
  const candles = d.map((r, i) => { const [, o, h, l, cl, v] = r, up = cl >= o, x = X_(i);
    return `<g class="${up ? "up" : "dn"}"><line x1="${f1(x)}" x2="${f1(x)}" y1="${f1(Y(h))}" y2="${f1(Y(l))}"/><rect x="${f1(x - cw / 2)}" y="${f1(Y(Math.max(o, cl)))}" width="${f1(cw)}" height="${f1(Math.max(1, Math.abs(Y(o) - Y(cl))))}"/></g>`; }).join("");
  const marks = buys.map((e) => { const i = near(e.trade_last || e.filing_date); if (i == null) return ""; const x = X_(i), y = Y(d[i][3]) + 10;
    return `<g class="buy"><line x1="${f1(x)}" x2="${f1(x)}" y1="${padT}" y2="${vY}"/><path d="M${f1(x)} ${f1(y)}l5 8h-10z"/></g>`; }).join("");
  const avgL = avg ? `<line class="avg" x1="${padL}" x2="${W - padR}" y1="${f1(Y(avg))}" y2="${f1(Y(avg))}"/><text class="avgt" x="${W - padR + 8}" y="${f1(Y(avg) + 4)}">${avg.toFixed(2)}</text>` : "";
  const last = d[d.length - 1], first = d[0], ch = last[4] / first[4] - 1;
  $("#chq", el).innerHTML = `<b>$${last[4].toFixed(2)}</b><span class="${cls(ch)}">${pct(ch)} over the period</span>`;
  box.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${grid}${xl}<g class="cd">${candles}</g>
    <line class="cx" id="cxv" y1="${padT}" y2="${vY}" style="display:none"/><line class="cx" id="cxh" x1="${padL}" x2="${W - padR}" style="display:none"/></svg><div class="cht" id="cht" hidden></div>`;
  const svg = $("svg", box), tip = $("#cht", box), cv = $("#cxv", box), chz = $("#cxh", box);
  const move = (ev) => {
    const r = svg.getBoundingClientRect(), x = ev.clientX - r.left, i = Math.max(0, Math.min(d.length - 1, Math.floor((x - padL) / step)));
    const [dt, o, h, l, cl, v] = d[i], xx = X_(i);
    cv.setAttribute("x1", xx); cv.setAttribute("x2", xx); cv.style.display = "";
    chz.setAttribute("y1", Y(cl)); chz.setAttribute("y2", Y(cl)); chz.style.display = "";
    const b = buys.filter((e) => near(e.trade_last || e.filing_date) === i);
    tip.hidden = false;
    tip.innerHTML = `<b>${fdate(dt)}</b><span>O ${o.toFixed(2)} · H ${h.toFixed(2)} · L ${l.toFixed(2)} · C ${cl.toFixed(2)}</span><span>Vol ${(v / 1e3).toFixed(0)}k</span>`;
    tip.style.left = Math.min(xx + 12, W - 250) + "px"; tip.style.top = "12px";
  };
  svg.onpointermove = move; svg.onpointerdown = move;
  svg.onpointerleave = () => { tip.hidden = true; cv.style.display = chz.style.display = "none"; };
}

/* ---------- panel ---------- */
function closePanel() { $$(".panel,.scrim,.cn2,.chart").forEach((x) => x.remove()); }
function panel(head, body, overlay) {
  closePanel();
  const host = $("#view");
  if (overlay) { const s = document.createElement("div"); s.className = "scrim"; s.onclick = closePanel; host.appendChild(s); }
  const el = document.createElement("aside"); el.className = "panel" + (S.panelAl ? " al" : ""); S.panelAl = false;
  el.innerHTML = `<div class="ph"><div>${head}</div><button class="x" aria-label="Close">${X}</button></div><div class="pb">${body}</div>`;
  host.appendChild(el);
  const sc0 = $(".scrim", host); requestAnimationFrame(() => requestAnimationFrame(() => { el.classList.add("on"); sc0?.classList.add("on"); }));
  $(".x", el).onclick = () => { closePanel(); clearSel(); };
  $$("[data-co]", el).forEach((b) => (b.onclick = () => (S.view === "map" ? selectDot(b.dataset.co) : openCompany(b.dataset.co))));
  $$("[data-in]", el).forEach((b) => (b.onclick = () => openInsider(b.dataset.in, S.view === "map")));
  $$("[data-chart]", el).forEach((b) => (b.onclick = () => openChart(b.dataset.chart)));
  fillTrade(el);
}
function openCompany(t, inMap) {
  const c = S.co[t]; if (!c) return;
  const e = c.top, a = e.ai, o = c.last.outcome || {}, h = c.last.hq;
  const li = (xs) => (xs || []).map((x) => `<li>${esc(x)}</li>`).join("");
  const v = a?.score;
  const status = a?.gate?.length ? `AI ${a.score_raw}, held back: ${a.gate.join(", ")}` : v == null ? "Not scored yet" : v >= 65 ? "Passes the criteria" : v >= 55 ? `Close: ${65 - v} point${65 - v > 1 ? "s" : ""} short of 65` : "Below the criteria";
  S.panelAl = v >= 65;
  panel(`<h2><span class="mono">${esc(c.ticker)}</span> · ${esc(cname(c.issuer))}</h2><p>${esc(c.sector)}${h ? " · " + esc(h.city || "") + (h.state ? ", " + esc(h.state) : "") : ""}</p>`, `
    <div class="score">${sc(e)}<div><b>${status}</b><span>${a ? esc(TYPES[a.type_achat] || a.type_achat) + " · dilution risk " + esc(DIL[a.risque_dilution] || a.risque_dilution) : ""}</span></div></div>
    ${(() => { const f0 = firstSeen(c), nd = daysAgo(f0); return `<div class="age2"><div><span>Appeared</span><b>${fdate(f0)}</b>${firstFiled(c) !== f0 ? `<small>Filed ${fdate(firstFiled(c))}</small>` : ""}</div><div class="${nd <= 2 ? "nw" : ""}"><span>Since</span><b>${nd === 0 ? "Today" : nd === 1 ? "1 day" : nd < 14 ? nd + " days" : Math.round(nd / 7) + " weeks"}</b></div></div>`; })()}
    <div class="acts2">${v >= 65 ? `<span class="tslot big" data-ts="${esc(t)}"></span>` : ""}<button class="btn2 big" data-chart="${esc(t)}"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M7 4v16M17 6v12M12 9v6"/><rect x="5" y="8" width="4" height="7" rx="1"/><rect x="15" y="9" width="4" height="5" rx="1"/></svg>Open the chart</button>${c.last.url ? `<a class="btn2" href="${esc(c.last.url)}" target="_blank" rel="noopener">Filings on SEC ↗</a>` : ""}</div>
    ${a ? `<div class="blk"><h4>Why</h4><p>${esc(a.these)}</p></div>
      ${a.signaux_positifs?.length ? `<div class="blk"><h4>For</h4><ul>${li(a.signaux_positifs)}</ul></div>` : ""}
      ${a.signaux_negatifs?.length ? `<div class="blk"><h4>Against</h4><ul>${li(a.signaux_negatifs)}</ul></div>` : ""}
      ${a.catalyseur && !/^(none|aucun)/i.test(a.catalyseur) ? `<div class="blk"><h4>Catalyst</h4><p>${esc(a.catalyseur)}</p></div>` : ""}` : ""}
    <div class="blk"><h4>Numbers</h4><div class="kv"><div><span>Market cap</span><b>${money(c.mcap)}</b></div><div><span>Insider buying</span><b>${money(c.value)}</b></div>
      <div><span>Stock, 20 days before</span><b class="${cls(e.ret_20d)}">${pct(e.ret_20d)}</b></div><div><span>From 52-week high</span><b>${pct(e.pct_from_52w_high)}</b></div>
      <div><span>After 5 days, vs market</span><b class="${cls(o.net5)}">${pct(o.net5)}</b></div><div><span>After 21 days, vs market</span><b class="${cls(o.net21)}">${pct(o.net21)}</b></div></div></div>
    <div class="blk"><h4>Purchases</h4><div class="tx">${c.events.slice(0, 8).map((x) => `<div>${esc(title(x.owners.map((w) => w.name).join(", ")))}<small>${fdate(x.filing_date)} · ${money(x.value)}${x.avg_price ? " at $" + x.avg_price.toFixed(2) : ""}${x.pct_own_increase == null ? "" : x.pct_own_increase >= 999 ? " · new position" : " · stake +" + Math.round(x.pct_own_increase) + "%"}</small></div>`).join("")}</div></div>
    ${[...c.insiders].some((n) => S.ins[n].length > 1) ? `<div class="blk"><h4>Insiders also buying elsewhere</h4><div class="lnk">${[...c.insiders].filter((n) => S.ins[n].length > 1).map((n) => `<button data-in="${esc(n)}">${esc(title(n))}<span>${S.ins[n].length} companies</span></button>`).join("")}</div></div>` : ""}`, !inMap);
}
function openInsider(n, inMap) {
  const ts = S.ins[n]; if (!ts) return;
  panel(`<h2>${esc(title(n))}</h2><p>Insider · ${many(ts.length, "company", "companies")}</p>`,
    `<div class="lnk">${ts.map((t) => S.co[t]).map((c) => `<button data-co="${esc(c.ticker)}"><span style="color:var(--tx)"><span class="mono">${esc(c.ticker)}</span> ${esc(cname(c.issuer))}</span><span>${c.best ? "AI " + c.best.ai.score : "–"}</span></button>`).join("")}</div>`, !inMap);
}

/* ---------- Signals ---------- */
// Radar: the 65 threshold is the core; every scored company of the last 30 days orbits it at a distance equal to its gap to 65.
function radar(rows) {
  const W = 600, H = 600, cx = 300, cy = 300, R0 = 62, R1 = 250, LO = 40;
  const rad = (s) => (s >= 65 ? R0 * 0.74 : R0 + Math.pow((65 - Math.max(LO, s)) / (65 - LO), 0.72) * (R1 - R0));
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
      const sz = 3 + 8 * Math.sqrt(r.value / vmax);
      nodes.push({ r, a, x: cx + Math.cos(a) * d, y: cy + Math.sin(a) * d, s: r.best.ai.score >= 65 ? Math.min(sz, 8) : sz });
    });
    arcs.push({ name, a: a0, b: a0 + span });
    a0 += span + gap;
  });
  const pass = nodes.filter((n) => n.r.best.ai.score >= 65).sort((a, b) => b.r.best.ai.score - a.r.best.ai.score || (a.r.c.ticker < b.r.c.ticker ? -1 : 1));
  const top = new Set(rows.slice(0, 10).map((r) => r.c.ticker));
  // alerts sit on the threshold ring itself, at their sector's angle, kept well apart from one another
  pass.forEach((n) => { n.s = 6; });
  const pa = pass.slice().sort((a, b) => a.a - b.a), MIN = Math.min(1.5, (2 * Math.PI / Math.max(2, pass.length)) * 0.62);
  for (let it = 0; it < 30; it++) for (let k = 0; k < pa.length; k++) { const p_ = pa[k], q = pa[(k + 1) % pa.length]; if (pa.length < 2) break;
    let d = q.a - p_.a; if (k === pa.length - 1) d += 2 * Math.PI; if (d < MIN) { const m = (MIN - d) / 2; p_.a -= m; q.a += m; } }
  pass.forEach((n) => { n.x = cx + Math.cos(n.a) * R0; n.y = cy + Math.sin(n.a) * R0; });
  // each alert wears its name as a tag that grows out of the dot, outward and level with it: no line, no doubt
  // each alert: a red stem from its dot straight out to the rim of the sphere, the name written at the end of the stem
  const tagB = [];
  pass.forEach((n) => { const ca = Math.cos(n.a), sa = Math.sin(n.a), RE = R1 + 10, ex = cx + ca * RE, ey = cy + sa * RE, side = ca < 0 ? -1 : 1;
    const w = (n.r.c.ticker.length + 3) * 7.4, lx = ex + side * 8, x0 = side < 0 ? lx - w : lx;
    n.stem = { ex, ey, lx, side, box: [x0 - 2, ey - 9, x0 + w + 2, ey + 9] }; tagB.push(n.stem.box); });
  // a dot that falls on an alert or its tag slides along its own ring (same score)
  nodes.forEach((n) => { if (n.r.best.ai.score >= 65) return; const d = Math.hypot(n.x - cx, n.y - cy), dir = Math.sin(n.a) >= 0 ? 1 : -1;
    for (let k = 0; k < 60 && (tagB.some((b) => n.x + n.s + 3 > b[0] && n.x - n.s - 3 < b[2] && n.y + n.s + 3 > b[1] && n.y - n.s - 3 < b[3]) || pass.some((q) => Math.hypot(q.x - n.x, q.y - n.y) < q.s + n.s + 6 || Math.abs((n.x - cx) * Math.sin(q.a) - (n.y - cy) * Math.cos(q.a)) < n.s + 4 && (n.x - cx) * Math.cos(q.a) + (n.y - cy) * Math.sin(q.a) > 0)); k++) { n.a += dir * 0.02; n.x = cx + Math.cos(n.a) * d; n.y = cy + Math.sin(n.a) * d; } });
  const more = "";
  pass.forEach((n) => top.add(n.r.c.ticker));
  const N = {}; nodes.forEach((n) => (N[n.r.c.ticker] = n));
  // companies sharing an insider are linked through the core, like a routing diagram
  const links = [];
  Object.values(S.ins).forEach((ts) => { const p = ts.filter((t) => N[t]); for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) links.push([N[p[i]], N[p[j]]]); });
  const arcP = (r, a, b) => `M${f1(cx + Math.cos(a) * r)} ${f1(cy + Math.sin(a) * r)}A${r} ${r} 0 ${b - a > Math.PI ? 1 : 0} 1 ${f1(cx + Math.cos(b) * r)} ${f1(cy + Math.sin(b) * r)}`;
  const rings = [60, 55, 50, 45].map((s) => `<circle class="rg${s === 55 ? " k" : ""}" cx="${cx}" cy="${cy}" r="${f1(rad(s))}"/><text class="rl" x="${cx}" y="${f1(cy - rad(s) + 3.5)}" text-anchor="middle">${s}</text>`).join("");
  const sects = arcs.map((s) => { const m = (s.a + s.b) / 2, lx = cx + Math.cos(m) * (R1 + 18), ly = cy + Math.sin(m) * (R1 + 18), c = Math.cos(m);
    const sw = s.name.length * 6.4, sx0 = c > 0.3 ? lx : c < -0.3 ? lx - sw : lx - sw / 2, hitS = tagB.some((b) => sx0 < b[2] + 6 && sx0 + sw > b[0] - 6 && ly - 8 < b[3] + 4 && ly + 7 > b[1] - 4);
    return `<path class="sa" d="${arcP(R1 + 6, s.a + 0.01, s.b - 0.01)}"/>${s.b - s.a > 0.3 && !hitS ? `<text class="sl" x="${f1(lx)}" y="${f1(ly + 4)}" text-anchor="${c > 0.3 ? "start" : c < -0.3 ? "end" : "middle"}">${esc(s.name)}</text>` : ""}`; }).join("");
  const spokes = nodes.filter((n) => n.r.best.ai.score < 65).map((n) => `<line class="sp${top.has(n.r.c.ticker) ? " t" : ""}" data-t="${esc(n.r.c.ticker)}" x1="${f1(cx + Math.cos(n.a) * R0)}" y1="${f1(cy + Math.sin(n.a) * R0)}" x2="${f1(n.x)}" y2="${f1(n.y)}"/>`).join("");
  const lk = links.map(([p, q]) => `<path class="lk" d="M${f1(p.x)} ${f1(p.y)}Q${f1((p.x + q.x) / 2 * 0.5 + cx * 0.5)} ${f1((p.y + q.y) / 2 * 0.5 + cy * 0.5)} ${f1(q.x)} ${f1(q.y)}"/>`).join("");
  const obst = [[cx - 26, cy - 16, cx + 26, cy + 8], [cx - 40, cy + 13, cx + 40, cy + 28]];
  [60, 55, 50, 45].forEach((v) => obst.push([cx - 10, cy - rad(v) - 6, cx + 10, cy - rad(v) + 6]));
  arcs.forEach((a) => { if (a.b - a.a <= 0.3) return; const m = (a.a + a.b) / 2, lx = cx + Math.cos(m) * (R1 + 18), ly = cy + Math.sin(m) * (R1 + 18), c = Math.cos(m), w = a.name.length * 6.4;
    const x0 = c > 0.3 ? lx : c < -0.3 ? lx - w : lx - w / 2; obst.push([x0 - 2, ly - 8, x0 + w + 2, ly + 7]); });
  obst.push(...tagB);
  const lbl = radarLabels(nodes.filter((n) => top.has(n.r.c.ticker) && !n.stem), nodes, cx, cy, R0, obst);
  const nd = nodes.sort((a, b) => top.has(a.r.c.ticker) - top.has(b.r.c.ticker)).map((n, i) => {
    const v = n.r.best.ai.score, t = v >= 65 ? "s" : v >= 55 ? "c" : "w", lab = top.has(n.r.c.ticker) && !n.inCore, right = Math.cos(n.a) >= -0.15;
    if (n.hidden) return "";
    if (n.stem) { const q = n.stem;
      return `<g class="rn s stm" data-co="${esc(n.r.c.ticker)}"><line class="st" x1="${f1(n.x)}" y1="${f1(n.y)}" x2="${f1(q.ex)}" y2="${f1(q.ey)}"/><line class="st" x1="${f1(q.ex)}" y1="${f1(q.ey)}" x2="${f1(q.lx - q.side * 3)}" y2="${f1(q.ey)}"/><circle class="h" cx="${f1(n.x)}" cy="${f1(n.y)}" r="14"/>
        <g transform="translate(${f1(n.x)} ${f1(n.y)})"><circle class="pr" r="6"/><circle class="pr p2" r="6"/><circle class="o" r="6"/></g><circle class="se" cx="${f1(q.ex)}" cy="${f1(q.ey)}" r="2.2"/>
        <text x="${f1(q.lx)}" y="${f1(q.ey + 4)}" text-anchor="${q.side < 0 ? "end" : "start"}"><tspan class="tk">${esc(n.r.c.ticker)}</tspan> <tspan class="sv">${v}</tspan></text></g>`; }
    if (n.inCore) { const lx = alL - n.x, w = (n.r.c.ticker.length + 3) * CW;
      return `<g class="rn s ic" data-co="${esc(n.r.c.ticker)}" transform="translate(${f1(n.x)} ${f1(n.y)})"><rect class="h" x="${f1(lx - w - 4)}" y="-11" width="${f1(w - lx + 14)}" height="22" rx="6"/><line class="ll" x1="-7" y1="0" x2="${f1(lx + 4)}" y2="0"/><circle class="pr" r="5"/><circle class="pr p2" r="5"/><circle class="o" r="5"/><text class="ck" x="${f1(lx)}" y="4" text-anchor="end"><tspan class="tk">${esc(n.r.c.ticker)}</tspan> <tspan class="sv">${v}</tspan></text></g>`; }
    return `<g class="rn ${t}${t === "s" ? " ic" : ""}${lab ? " top" : ""}" data-co="${esc(n.r.c.ticker)}" transform="translate(${f1(n.x)} ${f1(n.y)})" style="--d:${(i * 18) % 900}ms">
      <circle class="h" r="${f1(n.s + 9)}"/>${t === "s" ? `<circle class="pr" r="${f1(n.s)}"/><circle class="pr p2" r="${f1(n.s)}"/>` : ""}${t === "s" ? `<circle class="ha" r="${f1(n.s + 4.5)}"/>` : ""}<circle class="o" r="${f1(n.s)}"/>${t === "s" ? `<circle class="co" r="${f1(Math.max(2.4, n.s * 0.42))}"/>` : ""}${lab && lbl.get(n).ld ? `<line class="ll" x1="${f1(lbl.get(n).ld[0])}" y1="${f1(lbl.get(n).ld[1])}" x2="${f1(lbl.get(n).ld[2])}" y2="${f1(lbl.get(n).ld[3])}"/>` : ""}${lab && lbl.get(n).al ? `<rect class="lp" x="${f1(lbl.get(n).box[0])}" y="${f1(lbl.get(n).box[1])}" width="${f1(lbl.get(n).box[2])}" height="${f1(lbl.get(n).box[3])}" rx="6"/>` : ""}${lab ? `<text x="${f1(lbl.get(n).al ? lbl.get(n).box[0] + lbl.get(n).box[2] / 2 : lbl.get(n).x)}" y="${f1(lbl.get(n).al ? lbl.get(n).box[1] + lbl.get(n).box[3] / 2 : lbl.get(n).y)}" text-anchor="${lbl.get(n).al ? "middle" : lbl.get(n).anchor}"${lbl.get(n).al ? ' dominant-baseline="central"' : ""}><tspan class="tk">${esc(n.r.c.ticker)}</tspan> <tspan class="sv">${v}</tspan></text>` : ""}</g>`;
  }).join("");
  return `<svg class="radar" viewBox="-40 -10 ${W + 80} ${H + 20}" role="img" aria-label="Signals radar">
    <defs><radialGradient id="core"><stop offset="0" stop-color="#D5DDDA" stop-opacity=".14"/><stop offset="1" stop-color="${EM}" stop-opacity="0"/></radialGradient></defs>
    <circle cx="${cx}" cy="${cy}" r="${R1}" class="disc"/>${rings}${sects}
    <g class="lks">${lk}</g><g class="sps">${spokes}</g>
    <circle cx="${cx}" cy="${cy}" r="${R0 * 1.9}" fill="url(#core)"/>
    <circle class="pulse" cx="${cx}" cy="${cy}" r="${R0}"/><circle class="core" cx="${cx}" cy="${cy}" r="${R0}"/>
    <text class="c1" x="${cx}" y="${cy + 6}" text-anchor="middle">65</text><text class="c2" x="${cx}" y="${cy + 24}" text-anchor="middle">THRESHOLD</text>${more}
    <g class="nds">${nd}</g></svg>`;
}
function radarLabels(ns, all, cx, cy, R0, obst = []) {
  const out = new Map(), boxes = obst.slice();
  const ov = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  const inCore = (b) => { const px = Math.max(b[0], Math.min(cx, b[2])), py = Math.max(b[1], Math.min(cy, b[3])); return Math.hypot(px - cx, py - cy) < R0 + 4; };
  ns.sort((a, b) => b.r.best.ai.score - a.r.best.ai.score).forEach((n) => {
    const hot = n.r.best.ai.score >= 65, al = false, w = (n.r.c.ticker.length + 3) * 6.9 + 2 + (al ? 14 : 0), h = al ? 22 : 14;
    // an alert sits inside the core: its label starts right at the core's edge, on the dot's side
    const base = al ? Math.max(n.s + 5, R0 + 5 - Math.hypot(n.x - cx, n.y - cy)) : n.s + 5;
    const dots = all.filter((m) => m !== n).map((m) => [m.x - m.s - 2, m.y - m.s - 2, m.x + m.s + 2, m.y + m.s + 2]);
    const own = [n.x - n.s - 2, n.y - n.s - 2, n.x + n.s + 2, n.y + n.s + 2];
    const bad = (b) => b[0] < -36 || b[2] > 636 || b[1] < -6 || b[3] > 606 || inCore(b) || ov(b, own) || boxes.some((q) => ov(b, q)) || dots.some((q) => ov(b, q));
    // directions: outward first, then turning both ways
    const dirs = [0]; for (let k = 1; k <= 8; k++) dirs.push(k * Math.PI / 8, -k * Math.PI / 8);
    let pick = null;
    for (const dist of hot ? [14, 22, 32, 44, 58, 74, 92, 112, 136, 160] : [0, 8, 16, 26, 38, 52, 68, 86, 106, 130, 160]) {
      for (const da of dirs) {
        const a = n.a + da, ca = Math.cos(a), sa = Math.sin(a), r = base + dist, px = n.x + ca * r, py = n.y + sa * r;
        const x0 = ca > 0.35 ? px : ca < -0.35 ? px - w : px - w / 2, y0 = sa > 0.35 ? py : sa < -0.35 ? py - h : py - h / 2;
        const b = [x0, y0, x0 + w, y0 + h];
        if (!bad(b)) { pick = { b, dist }; break; }
      }
      if (pick) break;
    }
    if (!pick) { const x0 = n.x + n.s + 5; pick = { b: [x0, n.y - 7, x0 + w, n.y + 7], dist: 0 }; }
    const b = pick.b; boxes.push(b);
    let ld = null;
    if (pick.dist > 0 || al || hot) { // leader from the dot's edge to the nearest point of the label
      const qx = Math.max(b[0], Math.min(n.x, b[2])), qy = Math.max(b[1], Math.min(n.y, b[3])), d = Math.hypot(qx - n.x, qy - n.y) || 1;
      ld = [((qx - n.x) / d) * (n.s + 2), ((qy - n.y) / d) * (n.s + 2), qx - n.x, qy - n.y];
    }
    out.set(n, { x: b[0] - n.x + (al ? 8 : 1), y: b[1] - n.y + (al ? 15 : 11), anchor: "start", ld, al, box: [b[0] - n.x, b[1] - n.y, w, h] });
  });
  return out;
}
function vSignals() {
  // one row per company: its best-scored buy in the live window, with all its recent buys summed
  const rows = Object.values(S.co).filter((c) => c.isLive).map((c) => ({ c, best: c.best, first: firstSeen(c), value: c.liveValue, last: c.live[0].filing_date, n: c.live.length, people: new Set(c.live.flatMap((e) => e.owners.map((o) => o.name))).size }))
    .sort((a, b) => b.best.ai.score - a.best.ai.score || b.value - a.value);
  const pass = rows.filter((r) => r.best.ai.score >= 65), close = rows.filter((r) => r.best.ai.score >= 55 && r.best.ai.score < 65), rest = rows.filter((r) => r.best.ai.score < 55);
  const st = S.st || {}, h21 = st.horizons?.["21"]?.n || 0, lead = rows[0];
  const word = (n) => ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"][n] || String(n);
  let rank = 0;
  const row = (r) => {
    rank++;
    const v = r.best.ai.score, g = 65 - v, w = Math.max(0, Math.min(1, (v - 40) / 30)), h = r.best.hq || r.c.last.hq;
    return `<button class="rw ${v >= 65 ? "s" : v >= 55 ? "c" : "w"}" data-co="${esc(r.c.ticker)}">
      <span class="rk">${String(rank).padStart(2, "0")}</span>
      <span class="id"><span class="l1"><b>${esc(r.c.ticker)}</b>${v >= 65 ? `<span class="tslot" data-ts="${esc(r.c.ticker)}"></span>` : ""}${daysAgo(r.first) <= 2 ? NEWTAG : ""}${bbRed(r.c.ticker, v) ? BBTAG : ""}<span>${esc(cname(r.c.issuer))}</span></span>
        <span class="l2">${esc(r.c.sector)}${h?.city ? " · " + esc(h.city) + (h.state ? ", " + esc(h.state) : "") : ""} · ${many(r.people, "insider", "insiders")}</span></span>
      <span class="amt">${money(r.value)}<small title="Signal first seen ${fdate(r.first)}">${ago(r.first)}</small></span>
      <span class="gp"><span class="tr"><i style="width:${(w * 100).toFixed(1)}%"></i><em style="left:${((25 / 30) * 100).toFixed(1)}%"></em></span><small>${g <= 0 ? "passes" : g + " to go"}</small></span>
      <span class="num">${v}</span></button>`;
  };
  const sect_ = (title_, sub, rs, empty, k = "") => `<section class="blk2 ${k}"><header><h3>${title_}</h3><span>${sub}</span><span class="ct">${rs.length}</span></header>
    ${rs.length ? `<div class="rows">${rs.map(row).join("")}</div>` : `<div class="empty"><i></i>${empty}</div>`}</section>`;
  $("#view").innerHTML = `<div class="page sig"><div class="sbar"><div class="sbi">
      <div class="sbl"><span class="sbt xc" data-ty="signals.scan(days=${LIVE_DAYS})">signals.scan(days=${LIVE_DAYS})</span></div>
      <div class="sbr"><div><span>Scored, ${LIVE_DAYS} days</span><b>${rows.length}</b></div><div class="${pass.length ? "hot" : ""}"><span>Pass 65+</span><b>${pass.length}</b></div>
        <div><span>Close, 55 to 64</span><b>${close.length}</b></div><div><span>Closest</span><b>${lead ? esc(lead.c.ticker) + " " + lead.best.ai.score : "–"}</b></div></div></div></div>
    <div class="wrap">
    <section class="hero">
      <div class="rd">${rows.length ? radar(rows) : ""}<div class="rleg"><span><i class="s"></i>65+, passes</span><span><i class="c"></i>55 to 64</span><span><i class="w"></i>Below 55</span><span><i class="l"></i>Shared insider</span></div></div>
    </section>
    ${sect_("Pass the criteria", "AI score 65 or more. Each one triggers a notification.", pass, "Nothing has crossed 65 yet. The first one will reach your phone within 20 minutes of the filing.", "pz")}
    <div class="thr"><span>65 · threshold</span></div>
    ${sect_("Not passing yet", "Closest first, AI score 55 to 64. Another insider buying the same stock often pushes it over.", close, "Nothing in this range right now.", "nz")}
    ${rest.length ? `<section class="blk2 more" hidden>${`<div class="rows">${rest.map(row).join("")}</div>`}</section><button class="showall">Show the ${rest.length} below 55</button>` : ""}
    <p class="note">Scores come from Claude reading each Form 4 with the company's news and numbers. Results are tracked against the Russell 2000, net of costs: ${h21} of ~${(st.target_events || 3600).toLocaleString("en-US")} buys measured at 21 days so far, too early to trust the score blindly. Not financial advice.</p>
  </div></div>`;
  typeCmds();
  const sa = $(".showall"); if (sa) sa.onclick = () => { $(".blk2.more").hidden = false; sa.remove(); bind(); };
  function bind() {
    $$("[data-co]").forEach((b) => {
      b.onclick = (e) => { const tb = e.target.closest("[data-trade]"); if (tb) { e.stopPropagation(); openTrade(tb.dataset.trade); } else openCompany(b.dataset.co); };
      b.onkeydown = (e) => { const tb = e.target.closest?.("[data-trade]"); if (tb && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); e.stopPropagation(); openTrade(tb.dataset.trade); } };
      b.onpointerenter = () => $$(`[data-co="${CSS.escape(b.dataset.co)}"], .sp[data-t="${CSS.escape(b.dataset.co)}"]`).forEach((x) => x.classList.add("hi"));
      b.onpointerleave = () => $$(".hi").forEach((x) => x.classList.remove("hi"));
    });
  }
  bind(); fillTrade($("#view"));
}


/* ---------- Research: six ways to rank the same insider buys, compared under a protocol fixed in advance ---------- */
// Shown methods (Raphael, Dec 7 2026: keep rule, model, Agent 2, Agent 4). Agent 1 and Agent 3 are still computed in research.json
// (frozen protocol) but hidden here; put their keys back in RM_SHOW to show them again.
const RM_SHOW = ["rule", "model", "ai3", "debt"];
// Names (Raphael, Dec 7 2026: real names, versioned "agent 2.something"). Version = family . key number of the method
// (Checklist 0.4 = 4 criteria, Ridge 1.7 = 7 inputs, Triad 2.3 = 3 readings, Page 4.6 = 6 stories).
const RNAME = { rule: "Checklist 0.4", model: "Ridge 1.7", ai1: "Agent 1", ai3: "Triad 2.3", both: "Agent 3", debt: "Page 4.6" };
const RM = [
  { k: "rule", n: RNAME.rule, d: "Simple rule, no AI", c: "#E8835F" },
  { k: "model", n: RNAME.model, d: "Statistical model, no AI", c: "#7FA7D9" },
  { k: "ai1", n: RNAME.ai1, d: "Claude, one reading", c: "#D8B46A" },
  { k: "ai3", n: RNAME.ai3, d: "Claude, 3 readings: sends the alerts", c: "#00C896" },
  { k: "both", n: RNAME.both, d: "Triad and Checklist agree", c: "#B79CF0" },
  { k: "debt", n: RNAME.debt, d: "Hypothesis debt: the new agent", c: "#5FC9D8" },
].filter((m) => RM_SHOW.includes(m.k));
// what each method is, in plain words: the full page opened by tapping a method
const RINFO = {
  rule: { t: "Simple rule · no AI", h: "A fixed checklist that scores a buy in a second.",
    steps: [["Read the purchase", "Who bought, how much, at what price."], ["Tick 4 boxes", "Several insiders within 30 days? Stake up 10%+? $100k or more? Stock down 10% this month?"], ["Add the points", "Each box ticked adds points, out of 100."]],
    ins: ["Cluster of insiders", "Stake increase", "Size of the purchase", "Recent fall of the stock"], buy: "Score 65 or more.", why: "The benchmark: if the AI can't beat a 4-line checklist, it adds nothing.", f: ["4 inputs", "No AI", "Never changes"] },
  model: { t: "Statistical model · no AI", h: "A formula fitted on thousands of past insider buys.",
    steps: [["Measure 7 numbers", "Size, stake increase, cluster, recent fall, distance from the yearly high, volume, price."], ["Weigh them", "Each number gets the weight it had in past buys (ridge regression)."], ["Score out of 100", "Refitted every quarter, only with what was known at the time."]],
    ins: ["Purchase size", "Stake increase", "Cluster", "1-month move", "Distance from 52-week high", "Volume", "Price"], buy: "Score 65 or more.", why: "Shows how far plain statistics go before any AI.", f: ["7 inputs", "Refitted quarterly", "Tested on 5 years"] },
  ai1: { t: "Claude · one reading", h: "The AI reads the filing once.", steps: [["Read everything", "Filing, news, numbers, the insider's record."], ["Give a score", "One reading, 0 to 100."]], ins: ["Form 4", "News", "Filings", "Financials"], buy: "Score 65 or more.", why: "Hidden for now, still measured.", f: ["1 reading"] },
  ai3: { t: "Claude · 3 readings · sends your alerts", h: "The AI reads each buy three times and keeps the middle score.",
    steps: [["Gather the file", "Form 4, company news, SEC filings, financials, buybacks, the insider's past trades."], ["Read it 3 times", "Claude scores the buy from 0 to 100, up to three times when the first score is promising."], ["Keep the median", "The middle score removes one-off swings. 65+ sends you an alert."]],
    ins: ["Form 4 purchase", "Company news", "SEC filings", "Financials", "Buybacks", "Insider's record"], buy: "Median score 65 or more: you get an alert.", why: "This is the method Meridian uses today.", f: ["3 readings", "Sends the alerts", "Live since Dec 2"] },
  both: { t: "AI and rule together", h: "A signal only when Triad and Checklist agree.", steps: [["Both must say yes", "Triad 65+ and Checklist 65+."]], ins: ["Triad score", "Checklist score"], buy: "Both 65 or more.", why: "Hidden for now, still measured.", f: ["Fewest signals"] },
  debt: { t: "Claude · hypothesis debt · the new agent", h: "Which ending needs fewer made-up events?",
    steps: [["Gather the file", "The purchase, company name, news, filings and financials, as known on the filing date."], ["Write 6 stories", "Claude Opus writes 3 short stories where the trade wins and 3 where it loses."], ["Count the inventions", "A second AI, blind to which story is which, counts every fact each story had to invent."], ["Fewer inventions wins", "The ending with less 'debt' is the likelier one. That becomes a chance of winning, then a score."]],
    ins: ["Form 4 purchase", "Company file (name included)", "Market context", "Success rule: beat the Russell 2000 by 0.6% in 21 days"], buy: "Score 65 or more, recorded only: it never sends an alert.", why: "A new way to forecast: judge an outcome by how much fiction it needs, not by gut feeling.", f: ["6 stories", "Blind checker", "Shadow test"] },
};
const rnum = (n) => (n || 0).toLocaleString("en-US");
// day of the next 21-day result among these signals, counted from each buy's real entry day (r.e, protocol v1.2)
const dueOf = (sig) => { const e = sig.filter((r) => r.net21 == null).map((r) => r.e || nextTD(addD(r.d, 1))).sort()[0]; return e ? sellDay(e) : null; };
// live numbers of one method, for the hero and the method page
function rStats(k) {
  const R = S.rsR; if (!R) return null;
  const LR = R.live_rows || [], past = k === "rule" || k === "model";
  const src = (past ? R.samples.history : R.samples.live).net21.methods[k] || {}, c = src.thr?.fixed || { n: 0 };
  const read = LR.filter((r) => r.sc[k] != null), sig = LR.filter((r) => r.sig[k]);
  return { c, past, read: read.length, sig: sig.length, last: read.slice(0, 6), due: dueOf(sig) };
}
const rsec = (code, body) => `<section><div class="mp-c"><i>❯</i> ${esc(code)}</div>${body}</section>`;
// "what it does": plain words, steps, inputs, signal rule, why it matters
function mWhat(k) {
  const I = RINFO[k];
  return `<p class="mp-h">${esc(I.h)}</p>
    ${rsec("how_it_works()", `<ol class="mp-s">${I.steps.map(([a, b], i) => `<li><span class="mp-k">${String(i + 1).padStart(2, "0")}</span><div><b>${esc(a)}</b><p>${esc(b)}</p></div></li>`).join("")}</ol>`)}
    ${rsec("inputs", `<div class="mp-i">${I.ins.map((x) => `<span>[${esc(x)}]</span>`).join("")}</div>`)}
    ${rsec("signal_when", `<p class="mp-p">${esc(I.buy)}</p>`)}
    ${rsec("why_it_matters", `<p class="mp-p">${esc(I.why)}</p>`)}`;
}
function mStats(k) {
  const z = rStats(k); if (!z) return "";
  const c = z.c || { n: 0 }, n = c.n || 0;
  return `<div class="mp-g">
    <div><b>${rnum(z.past ? c.signals : z.read)}</b><span>${z.past ? "signals in past buys" : "buys read"}</span></div>
    <div><b>${rnum(z.past ? n : z.sig)}</b><span>${z.past ? "with a result" : "at 65+"}</span></div>
    <div><b>${n >= 30 ? "judged" : `${n}/30`}</b><span>${n >= 30 ? "30+ results" : z.due ? "first result " + fdate(z.due) : "results"}</span></div>
    <div><b>${n ? pct(c.mean, 1) : "–"}</b><span>per trade vs Russell 2000</span></div></div>`;
}
// Ridge only: the same trades sold after 21 sessions and after 63 (about 3 months). A test: it sends no alert.
function mHold() {
  const Z = S.rsR?.ridge_hold, h = Z?.history, l = Z?.live; if (!h?.n) return "";
  const col = (c, f) => (c ? f(c) : "–"), row = (n, f) => `<div><span>${n}</span><span>${col(h.net21, f)}</span><span class="on">${col(h.net63, f)}</span></div>`;
  const e = (S.rsR.live_rows || []).filter((r) => r.pos && r.net63 == null).map((r) => r.e).filter(Boolean).sort()[0];
  const first = l?.n ? "" : e ? `, first result ${fdate(sellDay(e, Z.history.hold))}` : "";
  return rsec("hold_test(21, 63)", `<p class="mp-p">What if each Ridge trade were sold after 3 months instead of 1? Same trades, one position per company at a time, vs the Russell 2000, after costs.</p>
    <div class="mp-hd"><div><span>${rnum(h.n)} past trades</span><span>21 days</span><span>63 days</span></div>
      ${row("Average", (c) => pct(c.mean, 1))}${row("Middle trade", (c) => pct(c.median, 1))}${row("Won", (c) => Math.round(c.hit * 100) + "%")}${row("Worst 5% from", (c) => pct(c.worst5, 0))}</div>
    <p class="mp-p">Live: ${rnum(l?.signals)} trades followed, ${l?.n || 0} with a 63-day result${first}.${l?.n ? ` Average ${pct(l.net63.mean, 1)}, against ${pct(l.net21.mean, 1)} at 21 days.` : ""}</p>
    <p class="mp-p">Test only: no alert. The 3-month hold was picked after seeing these past trades, and companies that went bankrupt are missing, so the past looks better than it was. Only the live trades can confirm it.</p>`);
}
// latest live readings of one model
function mReads(k) {
  const LR = (S.rsR?.live_rows || []).filter((r) => r.sc[k] != null).slice(0, 30);
  if (!LR.length) return `<p class="mp-p">No reading yet.</p>`;
  return `<div class="mp-l"><div class="mp-lh"><span>ticker</span><span>filed</span><span>score</span><span>signal</span><span>21 d</span></div>${LR.map((r) => `<div><span>${esc(r.t)}</span><span>${fdate(r.d)}</span><span class="mp-sc">${Math.round(r.sc[k])}</span><span>${r.sig[k] ? "▲ 65+" : "·"}</span><span>${r.net21 == null ? "pending" : pct(r.net21, 1)}</span></div>`).join("")}</div>`;
}
function closeMethodCard(now) {
  const w = $(".mc-w"); if (!w) return;
  document.removeEventListener("keydown", S.mcKey);
  if (now) { w.remove(); return; }
  w.classList.remove("in"); w.classList.add("out"); setTimeout(() => w.remove(), 200);
}
const RTHR = { fixed: "Score 65+", top10: "Top 10%", learned: "Learned cut-off" };
const RS_K = "meridian.research.v1";
const rsJson = (f) => fetch(fresh("data/" + f), { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
const rsGet = () => (S.rsData ||= Promise.all([rsJson("research.json"), rsJson("criteria.json")]).then(([R, C]) => { S.rsGoals = C; return R; }));
// gauge on top of Research: how many of Raphael's 11 goals Page 4.6 meets (insider/criteres.py). Tap to see the list.
function goalsGauge(cmd) {
  const C = S.rsGoals; if (!C?.goals?.length) return "";
  const row = (c) => `<li class="${c.done ? "ok" : ""}"><span class="gl-x" role="img" aria-label="${c.done ? "Met" : "Not met"}">[${c.done ? "✓" : " "}]</span><span class="gl-k">${String(c.n).padStart(2, "0")}</span>
    <div><b>${esc(c.title)}</b><p>${esc(c.need)}</p></div><span class="gl-s">${esc(c.status)}</span></li>`;
  const part = (lv, t) => `<h4>## ${t}</h4><ol>${C.goals.filter((c) => c.level === lv).map(row).join("")}</ol>`;
  return `<section class="gl">${cmd("page.goals()", "how far Page 4.6 is from being proven")}
    <details${S.rsGoalsOpen ? " open" : ""}><summary>
      <span class="gl-h"><b>${C.pct}%</b><span>${C.done} of ${C.total} goals met</span><i></i></span>
      <span class="gl-b" role="meter" aria-label="Goals met" aria-valuemin="0" aria-valuemax="${C.total}" aria-valuenow="${C.done}">${C.goals.map((_, i) => `<i${i < C.done ? ' class="on"' : ""}></i>`).join("")}</span></summary>
      <div class="gl-l">${part(1, "level 1: a good research result")}${part(2, "level 2: an advance for AI")}
        <h4>## what it would prove</h4><ul>${C.stages.map((s) => `<li class="${s.done === s.upto ? "ok" : ""}"><span>Goals 1 to ${s.upto}</span><b>${esc(s.label)}</b><span class="gl-s">${s.done} of ${s.upto}</span></li>`).join("")}</ul>
        <p class="note">Making money is not a goal: it can come from luck or from the risk taken.</p></div></details></section>`;
}
// once the map is up, fetch what Research and Trades need, so the first tap on those tabs is instant
function preload() {
  const go = () => { rsGet(); getPx("IWM"); tLoad().forEach((t) => getPx(t.t)); };
  "requestIdleCallback" in window ? requestIdleCallback(go, { timeout: 2500 }) : setTimeout(go, 1200);
}
// Research as a terminal: on entering the tab, each command line types itself, one after the other (once per visit)
function typeCmds() {
  const ls = $$("#view [data-ty]"), view = S.view; if (S.typedFor === view || !ls.length) return;
  S.typedFor = view; const tok = (S.rsTok = (S.rsTok || 0) + 1);
  const parts = ls.map((el) => { const code = el.dataset.ty, cm = el.querySelector(".xcm"); el.textContent = ""; const tx = document.createElement("span"); el.append(tx); if (cm) { cm.style.opacity = "0"; el.append(cm); } return { el, tx, code, cm }; });
  let i = 0, n = 0;
  const cur = document.createElement("i"); cur.className = "bt-cur";
  const tick = () => {
    if (tok !== S.rsTok || S.view !== view) return;
    const p = parts[i]; if (!p.tx.isConnected) return;
    n = Math.min(p.code.length, n + 2); p.tx.textContent = p.code.slice(0, n); p.tx.after(cur);
    if (n < p.code.length) return setTimeout(tick, 20);
    if (p.cm) p.cm.style.opacity = "";
    i++; n = 0; if (i < parts.length) setTimeout(tick, 140); else cur.remove();
  };
  setTimeout(tick, 120);
}
async function vResearch() {
  const R = await rsGet();
  if (S.view !== "research") return;
  S.rsR = R;
  let st = { sample: null, thr: "fixed", hz: "net21" };
  try { st = { ...st, ...JSON.parse(localStorage.getItem(RS_K) || "{}") }; } catch {}
  if (!R) { $("#view").innerHTML = `<div class="page sig rsr"><div class="wrap"><div class="empty"><i></i>The research data is being prepared. It appears after the next data run, in about 20 minutes.</div></div></div>`; return; }
  if (!st.sample) st.sample = "live";
  const P = R.protocol, smp = R.samples[st.sample], A = smp?.[st.hz], live = R.samples.live, hist = R.samples.history;
  const keys = st.sample === "history" ? ["rule", "model"] : RM.map((m) => m.k);
  const M = RM.filter((m) => keys.includes(m.k));
  const pp = (v, d = 1) => (v == null ? "–" : pct(v, d));
  const pv = (p) => (p == null ? "–" : p < 0.001 ? "<0.001" : p.toFixed(3));
  const liveKnown = live.net21.n_known, histKnown = hist.net21.n_known;
  const btn = (g, v, l, sub) => `<button data-g="${g}" data-v="${v}" aria-pressed="${st[g] === v}">${l}${sub != null ? `<span>${sub}</span>` : ""}</button>`;

  // ---- verdict, in plain words
  const cells = M.map((m) => ({ m, c: A.methods[m.k]?.thr?.[st.thr] || { n: 0 } }));
  const judged = cells.filter((x) => x.c.n >= 30);
  const winners = judged.filter((x) => x.c.sig).sort((a, b) => b.c.edge - a.c.edge);
  const aiWin = winners.find((x) => x.m.k.startsWith("ai") || x.m.k === "both" || x.m.k === "debt");
  let vh, vt, vc = "";
  if (st.sample === "live" && st.hz === "net21" && !judged.length) {
    const need = Math.max(0, 30 - Math.max(0, ...cells.map((x) => x.c.n || 0)));
    vh = "Too early to judge."; vt = `A method is judged after 30 trades with a 21-day result. The live test started ${fdate(live.span?.[0])}, so the first results come in about a month after each buy.`;
  } else if (!judged.length) { vh = "Not enough trades yet."; vt = "No method has 30 trades with a known result for this setting."; }
  else if (winners.length) {
    vc = aiWin ? "go" : "";
    vh = `${(aiWin && winners[0] === aiWin ? aiWin : winners[0]).m.n} stands out.`;
    vt = `Its trades beat the average insider buy by ${pp(winners[0].c.edge)} each, and the gap is statistically solid.${st.sample === "history" ? "" : aiWin ? "" : " No AI method does so here."}`;
  } else { vh = "No method stands out yet."; vt = "None beats the average insider buy by a statistically solid margin."; }

  // ---- forest plot: mean net return of each method's signals, with 95% CI, vs all buys
  const vals = [A.all, ...cells.map((x) => x.c)].flatMap((c) => (c.ci ? c.ci : c.mean != null ? [c.mean] : []));
  const lo = Math.min(-0.02, ...vals), hi = Math.max(0.02, ...vals), X = (v) => ((v - lo) / (hi - lo)) * 100;
  const frow = (name, sub, col, c, ref) => `<div class="fr${ref ? " ref" : ""}">
      <div class="fn"><i style="background:${col}"></i><span>${name}<small>${sub}</small></span></div>
      <div class="fs mono">${c.signals != null ? c.signals : c.n}<small>${c.signals != null ? `${c.n || 0} measured` : "measured"}</small></div>
      <div class="fp"><span class="z" style="left:${X(0).toFixed(2)}%"></span>${ref ? "" : `<span class="am" style="left:${X(A.all.mean ?? 0).toFixed(2)}%"></span>`}
        ${c.ci ? `<span class="ci" style="left:${X(c.ci[0]).toFixed(2)}%;width:${(X(c.ci[1]) - X(c.ci[0])).toFixed(2)}%;background:${col}"></span>` : ""}
        ${c.mean != null ? `<span class="pt" style="left:${X(c.mean).toFixed(2)}%;background:${col}"></span>` : `<em>${c.signals || ref ? "waiting for results" : c.available === false ? "not available yet" : "no signal"}</em>`}</div>
      <div class="fm mono ${cls(c.mean)}">${pp(c.mean)}</div>
      <div class="fh mono">${c.hit != null ? Math.round(c.hit * 100) + "%" : "–"}</div>
      <div class="fe mono ${ref ? "" : cls(c.edge)}">${ref ? "ref." : pp(c.edge)}</div>
      <div class="fq mono${c.sig ? " sg" : ""}">${ref ? "" : c.n >= 30 ? pv(c.p_adj) + (c.sig ? " ✓" : "") : c.n ? "n<30" : "–"}</div></div>`;
  const forest = `<div class="fo"><div class="fr fhd"><div>Method</div><div>Signals</div><div class="fp"><span>Mean return vs Russell 2000, net of costs, 95% CI</span></div><div>Mean</div><div class="fh">Hit</div><div class="fe">Edge</div><div>p (Holm)</div></div>
    ${frow("All insider buys", "The bar to beat", "#ECF1EF", A.all, true)}${cells.map((x) => frow(x.m.n, x.m.d, x.m.c, x.c)).join("")}
    <div class="fax"><span style="left:0">${pp(lo, 0)}</span><span style="left:${X(0).toFixed(2)}%">0</span><span style="right:0;left:auto">${pp(hi, 0)}</span></div></div>`;

  // ---- glance view: always the 6 methods, score 65+, held 21 days. Methods without AI on the past buys
  // (the AI is never run on the past), AI methods on the live buys.
  const usd0 = (v) => (v < 0 ? "−$" : "+$") + Math.abs(Math.round(v)).toLocaleString("en-US");
  const G = RM.map((m) => { const src = m.k === "rule" || m.k === "model" ? hist.net21 : live.net21, X5 = src.methods[m.k] || {};
    const c = X5.thr?.fixed || { n: 0 }, cv = X5.curve?.fixed || [], hasB = cv.length && cv[0].length > 2;
    return { m, c, past: src === hist.net21, curve: cv.map((q) => [q[0], q[1] * 1000]), bench: hasB ? cv.map((q) => [q[0], q[2] * 1000]) : null }; });
  const ref = hist.net21.all;
  const gv = G.flatMap((g) => (g.c.n ? [g.c.mean] : [])).concat(ref.mean != null ? [ref.mean] : []);
  const gLo = Math.min(0, ...gv), gHi = Math.max(0.01, ...gv), gPad = (gHi - gLo) * 0.06, gA = gLo < 0 ? gLo - gPad : 0, gB = gHi + gPad;
  const bx = (v) => ((v - gA) / (gB - gA)) * 100, z0 = bx(0);
  const verdict = (c) => !c.n || c.n < 30 ? ["Waiting", "wait"] : c.sig ? ["Beats average", "go"] : c.edge < 0 ? ["Below average", "bad"] : ["Not proven", "mid"];
  // pending signals: when the first 21-day result of each method arrives
  const firstDue = (k) => dueOf((R.live_rows || []).filter((r) => r.sig[k]));
  const aiK = ["ai1", "ai3", "both", "debt"], aiDone = G.filter((g) => aiK.includes(g.m.k) && g.c.n >= 30);
  const aiDue = aiK.map(firstDue).filter(Boolean).sort()[0];
  const best = G.filter((g) => g.c.n >= 30 && g.c.sig).sort((a, b) => b.c.mean - a.c.mean)[0];
  const aiBest = aiDone.filter((g) => g.c.sig).sort((a, b) => b.c.mean - a.c.mean)[0];
  const aiN = Math.max(0, ...G.filter((g) => aiK.includes(g.m.k)).map((g) => g.c.n || 0));
  let vH, vS, vC = "", vE;
  if (aiBest) { vE = "Verdict"; vH = `Yes. ${aiBest.m.n} beats the market.`; vS = ""; vC = "go"; }
  else if (aiDone.length) { vE = "Verdict"; vH = "Not yet. No agent beats the market."; vS = ""; vC = "mid"; }
  else { vE = "Live test in progress"; vH = "Too early to judge the AI."; vS = aiDue ? `First result ${fdate(aiDue)}.` : ""; vC = "wait"; }

  // ---- picked method (tap a column to change it)
  if (S.rsModel) S.rsSel = S.rsModel;
  const pick = G.find((g) => g.m.k === S.rsSel) || G.filter((g) => g.curve.length > 1).sort((a, b) => b.curve[b.curve.length - 1][1] - a.curve[a.curve.length - 1][1])[0] || G[3];
  S.rsSel = pick.m.k;

  // sparkline: the method's lead over the Russell 2000, trade after trade
  const spark = (g) => {
    const ex = g.curve.map((q, i) => q[1] - (g.bench ? g.bench[i][1] : 0)); if (ex.length < 2) return "";
    const lo = Math.min(0, ...ex), hi = Math.max(0, ...ex) || 1, w = 200, h = 44, X0 = (i) => (i / (ex.length - 1)) * w, Y0 = (v) => 3 + (1 - (v - lo) / (hi - lo)) * (h - 6);
    const d = ex.map((v, i) => `${i ? "L" : "M"}${X0(i).toFixed(1)} ${Y0(v).toFixed(1)}`).join("");
    return `<svg class="sp" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="sg-${g.m.k}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${g.m.c}" stop-opacity=".28"/><stop offset="1" stop-color="${g.m.c}" stop-opacity="0"/></linearGradient></defs>
      <path d="${d}L${w} ${Y0(lo)}L0 ${Y0(lo)}Z" fill="url(#sg-${g.m.k})"/><line x1="0" x2="${w}" y1="${Y0(0).toFixed(1)}" y2="${Y0(0).toFixed(1)}" class="sp0"/><path d="${d}" stroke="${g.m.c}" class="spl"/></svg>`;
  };
  const ring = (n) => { const r = 17, C = 2 * Math.PI * r, f = Math.min(1, n / 30);
    return `<svg class="rg" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="${r}" class="rg0"/>${f ? "" : "<!--"}<circle cx="22" cy="22" r="${r}" class="rg1" stroke-dasharray="${(C * f).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 22 22)"/>${f ? "" : "-->"}</svg>`; };
  // methods as ranked rows: judged ones (30 trades or more) first, best result on top
  const ord = G.slice().sort((a, b) => ((b.c.n || 0) >= 30) - ((a.c.n || 0) >= 30) || (b.c.n ? b.c.mean : -9) - (a.c.n ? a.c.mean : -9) || (b.c.n || 0) - (a.c.n || 0));
  const jd = ord.filter((g) => g.c.n >= 30), wt = ord.filter((g) => !(g.c.n >= 30));
  let mrk = 0;
  const mrow = (g) => { mrk++; const n = g.c.n || 0, on = n > 0, done = n >= 30, due = firstDue(g.m.k), sel = pick === g;
    const badge = !done ? "" : g.c.sig ? `<em class="bdg go">Beats average</em>` : g.c.edge < 0 ? `<em class="bdg bad">Below average</em>` : `<em class="bdg">Not proven</em>`;
    return `<div class="rw mw${sel ? " sel" : ""}${on ? "" : " off"}" data-sel="${g.m.k}" role="button" tabindex="0" aria-pressed="${sel}" style="--c:${g.m.c}">
      <span class="rk">${String(mrk).padStart(2, "0")}</span>
      <span class="id"><span class="l1"><i class="md"></i><b>${g.m.n}</b><button class="mi" data-mi="${g.m.k}" aria-label="What is ${g.m.n}?">i</button>${badge}</span>
        <span class="l2">${esc(g.m.d)} · ${g.past ? "past buys" : "live"}</span></span>
      <span class="amt">${n.toLocaleString("en-US")}<small>${on ? `${Math.round((g.c.hit || 0) * 100)}% won` : "trades"}</small></span>
      <span class="gp"><span class="gr">${(() => { const r = 15, C = 2 * Math.PI * r, f = Math.min(1, n / 30); return `<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="${r}" class="g0"/>${f ? `<circle cx="20" cy="20" r="${r}" class="g1" stroke-dasharray="${(C * f).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 20 20)"/>` : ""}</svg><b>${done ? "✓" : n}</b>`; })()}</span>
        <span class="gt"><b>${done ? "Judged" : `${n} / 30`}</b><small>${done ? "30+ results" : due ? "first " + fdate(due) : "no result yet"}</small></span></span>
      <span class="num ${on ? cls(g.c.mean) : ""}">${on ? pp(g.c.mean) : "–"}<small>${sel ? "on chart" : on ? "per trade" : "&nbsp;"}</small></span></div>`; };
  const tiles = `<div class="rows"><div class="mhd"><span></span><span>Method</span><span>Trades</span><span>Results</span><span>Per trade</span></div>
    ${jd.map(mrow).join("")}${jd.length && wt.length ? `<div class="thr"><span>Under 30 trades · not judged yet</span></div>` : ""}${wt.map(mrow).join("")}</div>`;

  // ---- the chart: picked method against the same $1,000 put in the Russell 2000 on the same days
  let chart = "", kpis = "";
  if (pick.curve.length > 1) {
    const cv = pick.curve, bm = pick.bench || cv.map((q) => [q[0], 0]);
    const W = 1000, H = 340, L = 8, Rr = 84, T = 18, B = 30;
    const t = (d) => new Date(d + "T12:00:00Z").getTime(), T0 = t(cv[0][0]), T1 = Math.max(t(cv[cv.length - 1][0]), T0 + 864e5);
    const ys = cv.concat(bm).map((q) => q[1]), lo0 = Math.min(0, ...ys), hi0 = Math.max(0, ...ys);
    const span = Math.max(hi0 - lo0, 100), stepv = [50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000].find((v) => span / v <= 4) || 250000;
    const y0 = Math.floor(lo0 / stepv) * stepv, y1 = Math.ceil(hi0 / stepv) * stepv || stepv;
    const px = (d) => L + ((t(d) - T0) / (T1 - T0)) * (W - L - Rr), py = (v) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
    const line = (pts) => `M${px(pts[0][0]).toFixed(1)} ${py(0).toFixed(1)}` + pts.map((q) => `L${px(q[0]).toFixed(1)} ${py(q[1]).toFixed(1)}`).join("");
    const area = (pts) => line(pts) + `L${px(pts[pts.length - 1][0]).toFixed(1)} ${py(0).toFixed(1)}Z`;
    const grid = []; for (let v = y0; v <= y1 + 1e-9; v += stepv) grid.push(v);
    const yrs = []; for (let y = +cv[0][0].slice(0, 4) + 1; y <= +cv[cv.length - 1][0].slice(0, 4); y++) yrs.push(y);
    const a = cv[cv.length - 1], b = bm[bm.length - 1];
    const usdK = (v) => (v < 0 ? "−$" : "$") + (Math.abs(v) >= 1000 ? Math.round(Math.abs(v) / 1000) + "k" : Math.round(Math.abs(v)));
    chart = `<div class="cw"><svg class="rch2" viewBox="0 0 ${W} ${H}" role="img" aria-label="${pick.m.n} against the Russell 2000">
      <defs><linearGradient id="ag" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#00C896" stop-opacity=".30"/><stop offset="1" stop-color="#00C896" stop-opacity="0"/></linearGradient>
        <linearGradient id="bg2" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#ECF1EF" stop-opacity=".07"/><stop offset="1" stop-color="#ECF1EF" stop-opacity="0"/></linearGradient></defs>
      ${grid.map((v) => `<line x1="${L}" x2="${W - Rr + 8}" y1="${py(v).toFixed(1)}" y2="${py(v).toFixed(1)}" class="${v === 0 ? "z" : "g"}"/><text x="${W - 2}" y="${(py(v) + 4).toFixed(1)}" text-anchor="end">${v === 0 ? "$0" : usdK(v)}</text>`).join("")}
      ${yrs.map((y) => `<line x1="${px(y + "-01-01").toFixed(1)}" x2="${px(y + "-01-01").toFixed(1)}" y1="${H - B}" y2="${H - B + 5}" class="g"/><text x="${px(y + "-01-01").toFixed(1)}" y="${H - 8}" text-anchor="middle">${y}</text>`).join("")}
      ${pick.bench ? `<path d="${area(bm)}" fill="url(#bg2)"/>` : ""}<path d="${area(cv)}" fill="url(#ag)"/>
      ${pick.bench ? `<path d="${line(bm)}" class="l2 rk"/>` : ""}<path d="${line(cv)}" stroke="${pick.m.c}" class="l2 mn"/>
      ${pick.bench ? `<circle cx="${px(b[0]).toFixed(1)}" cy="${py(b[1]).toFixed(1)}" r="4" class="rkd"/>` : ""}<circle cx="${px(a[0]).toFixed(1)}" cy="${py(a[1]).toFixed(1)}" r="5" fill="${pick.m.c}" class="dt"/>
      ${(() => { const up = !pick.bench || a[1] >= b[1]; return `<text class="el" style="fill:${pick.m.c}" x="${(px(a[0]) - 10).toFixed(1)}" y="${(py(a[1]) + (up ? -12 : 22)).toFixed(1)}" text-anchor="end">${usdK(a[1])}</text>${pick.bench ? `<text class="el k" x="${(px(b[0]) - 10).toFixed(1)}" y="${(py(b[1]) + (up ? 22 : -12)).toFixed(1)}" text-anchor="end">${usdK(b[1])}</text>` : ""}`; })()}
      <g class="xh" style="display:none"><line y1="${T}" y2="${H - B}" class="xl"/>${pick.bench ? `<circle r="4" class="xb"/>` : ""}<circle r="5" fill="${pick.m.c}" class="xa"/></g>
      <rect x="${L}" y="${T}" width="${W - L - Rr}" height="${H - T - B}" fill="transparent" class="hit"/></svg><div class="tip" hidden></div></div>`;
    const per = (v) => (g0) => (g0.c.n ? v / g0.c.n : null);
    const pa = per(a[1])(pick), pb = pick.bench ? per(b[1])(pick) : null;
    kpis = `<div class="kp">
      <div><span>Profit, ${pick.m.n}</span><b class="mono ${cls(a[1])}">${usd0(a[1])}</b></div>
      <div><span>Same trades in the Russell 2000</span><b class="mono">${pick.bench ? usd0(b[1]) : "–"}</b></div>
      <div><span>Per trade</span><b class="mono">${pa != null ? usd0(pa) : "–"}<em> vs ${pb != null ? usd0(pb) : "–"}</em></b></div>
      <div><span>Won</span><b class="mono">${pick.c.hit != null ? Math.round(pick.c.hit * 100) + "%" : "–"}</b></div></div>`;
    S.rsChart = { cv, bm, px, py, W, H, L, Rr, T, B, hasB: !!pick.bench, c: pick.m.c, n: pick.m.n };
  } else {
    const due = firstDue(pick.m.k);
    S.rsChart = null;
    chart = `<div class="cw ce"><div>${ring(pick.c.n || 0)}<b>No result yet</b>${due ? `<span>First result ${fdate(due)}</span>` : ""}</div></div>`;
  }

  // ---- calibration: mean result by score band, per method
  const cal = M.filter((m) => m.k !== "both").map((m) => {
    const B = A.methods[m.k]?.calib || [], mx = Math.max(0.02, ...B.map((b) => Math.abs(b.mean || 0))), rho = A.methods[m.k]?.rho;
    return `<div class="cb"><h4><i style="background:${m.c}"></i>${m.n}</h4><div class="cbs">${B.map((b) => `<div class="cbb"><div class="cbt">${b.mean != null ? `<span class="${b.mean >= 0 ? "u" : "d"}" style="height:${(Math.abs(b.mean) / mx * 50).toFixed(1)}%;background:${m.c}"></span>` : ""}</div><b class="mono ${cls(b.mean)}">${b.mean != null ? pp(b.mean, 1) : "–"}</b><small>${b.band}<br>n ${b.n || 0}</small></div>`).join("")}</div>
      <p class="mono">Spearman ρ ${rho ? `${rho.rho.toFixed(2)} [${rho.ci[0].toFixed(2)}, ${rho.ci[1].toFixed(2)}] · n ${rho.n}` : "– (needs 10 results)"}</p></div>`;
  }).join("");

  // ---- per-buy table (live)
  const LR = R.live_rows || [];
  const tbl = `<div class="rtb"><div class="rtr rth"><span>Buy</span>${RM.map((m) => `<span title="${m.n}"><i style="background:${m.c}"></i>${m.n.split(" ")[0]}</span>`).join("")}<span>5 d</span><span>21 d</span></div>
    ${LR.slice(0, S.rsAll ? LR.length : 25).map((r) => `<div class="rtr"><span><b class="mono">${esc(r.t)}</b><small>${fdate(r.d)}</small></span>${RM.map((m) => { const v = r.sc[m.k]; return `<span class="mono${r.sig[m.k] ? " on" : ""}" ${r.sig[m.k] ? `style="--c:${m.c}"` : ""}>${m.k === "both" ? (r.sig[m.k] ? "yes" : "·") : v == null ? "–" : Math.round(v)}</span>`; }).join("")}<span class="mono ${cls(r.net5)}">${pp(r.net5)}</span><span class="mono ${cls(r.net21)}">${pp(r.net21)}</span></div>`).join("")}
    ${LR.length > 25 && !S.rsAll ? `<button class="showall rsa">Show all ${LR.length} buys</button>` : ""}</div>`;

  const bf = R.backfill || {};
  const cmd = (code, cm) => `<div class="xc" data-ty="${esc(code)}">${esc(code)}${cm ? `<span class="xcm">  # ${esc(cm)}</span>` : ""}</div>`;
  // ---- arrival: pick one of the models (Raphael, Dec 7 2026); the new agent comes first
  const door = (g, i) => { const I = RINFO[g.m.k], z = rStats(g.m.k), n = g.c.n || 0, [nm, ver] = g.m.n.split(" ");
    const stat = n >= 30 ? `${pp(g.c.mean)} per trade · ${g.c.sig ? "beats average" : g.c.edge < 0 ? "below average" : "not proven"}` : `${n}/30 results${z?.due ? " · first " + fdate(z.due) : ""}`;
    return `<button class="pk-d${g.m.k === "debt" ? " lead" : ""}" data-model="${g.m.k}">
      <span class="pk-k">${String(i + 1).padStart(2, "0")}</span>
      <span class="pk-n">${esc(nm)}<sup>${esc(ver || "")}</sup></span>
      <span class="pk-t">${esc(I.t)}</span>
      <span class="pk-h">${esc(I.h)}</span>
      ${I.by ? `<span class="pk-by">— ${esc(I.by || "")}</span>` : ""}
      <span class="pk-s">${stat}</span><span class="pk-go">open ›</span></button>`; };
  const order = ["debt", "ai3", "model", "rule"].map((k) => G.find((g) => g.m.k === k)).filter(Boolean);
  let body;
  if (!S.rsModel) {
    body = `${goalsGauge(cmd)}${cmd("research.select()", "pick a model")}
      <div class="pk">${order.map(door).join("")}</div>
      <section class="tblk">${cmd("verdict()")}
        <div class="xo dim">${esc(vE.toLowerCase())}</div><h2 class="tv">${vH}</h2>${vS ? `<div class="xo">${vS}</div>` : ""}</section>
      <details class="rdx"><summary><span>details --stats --calibration --protocol</span></summary>
        <div class="rctl"><div class="seg">${btn("sample", "live", "Live")}${btn("sample", "history", "Past buys")}</div><div class="seg">${Object.entries(RTHR).map(([k, l]) => btn("thr", k, l)).join("")}</div><div class="seg">${btn("hz", "net21", "21 days")}${btn("hz", "net5", "5 days")}</div></div>
        <p class="rvd2 ${vc}"><b>${vh}</b> <span>${vt}</span></p>
        <section class="blk2"><header><h3>Statistics</h3><span>Edge = signals minus all buys. p-values one-sided, Holm-adjusted; ✓ = significant at 5%.</span></header>${forest}</section>
        <section class="blk2"><header><h3>Calibration</h3><span>Mean return vs the Russell 2000 by score band.</span></header><div class="cal">${cal}</div></section>
        ${st.sample === "live" ? `<section class="blk2"><header><h3>Every live buy</h3><span>Highlighted = a signal at score 65+.</span><span class="ct">${LR.length}</span></header>${tbl}</section>` : ""}
        <section class="blk2"><header><h3>Method</h3><span>${P.revised ? `Fixed on ${fdate(P.registered)}. Entry and exit prices corrected on ${fdate(P.revised)} ${P.revised.slice(0, 4)}, after the first live results.` : `Fixed on ${fdate(P.registered)} ${P.registered.slice(0, 4)}, before any live result.`} Fingerprint ${esc(R.protocol_sha)}.</span></header>
          <div class="rme">
            <p class="rq">${esc(P.question)}</p>
            <details open><summary>The methods shown (two older agents are still measured, hidden)</summary><ol>${RM.map((m) => `<li style="--c:${m.c}"><b>${m.n}.</b> ${esc((P.methods[m.k] || "").replace(/^\d\.\s*/, ""))}</li>`).join("")}</ol></details>
            <details><summary>Population, entry and exit</summary><p>${esc(P.population)}</p><p>${esc(P.entry_exit)}</p><p><b>Primary endpoint.</b> ${esc(P.primary_endpoint)}</p></details>
            <details><summary>Thresholds</summary>${Object.entries(P.thresholds).map(([k, v]) => `<p><b>${RTHR[k]}.</b> ${esc(v)}</p>`).join("")}</details>
            <details><summary>Samples</summary>${Object.entries(P.samples).map(([k, v]) => `<p><b>${k === "live" ? "Live" : "Past buys"}.</b> ${esc(v)}</p>`).join("")}</details>
            <details><summary>Statistical tests</summary><p>${esc(P.tests)}</p><p>${esc(P.minimum_sample)}</p></details>
            <details><summary>Limits</summary><ul>${P.limits.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></details>
            <details><summary>Changes</summary>${P.changes.map((x) => `<p><b>v${esc(x.version)}, ${fdate(x.date)}.</b> ${esc(x.change)}</p>`).join("")}</details>
            <p class="rfz">${esc(P.frozen)}</p>
          </div>
          <div class="rdl"><span>Data</span><a class="btn2" href="data/research_history.csv" download>Past buys, CSV</a><button class="btn2" data-a="lcsv">Live buys, CSV</button><button class="btn2" data-a="pj">Protocol, JSON</button>${P.revised ? `<a class="btn2" href="data/research_v1.1.json" download>Old results, v1.1</a>` : ""}</div></section>
      </details>
    `;
  } else {
    const k = S.rsModel, I = RINFO[k], [nm, ver] = pick.m.n.split(" "), tab = S.rsTab || "what";
    const tb = (v, l) => `<button data-tab="${v}" aria-pressed="${tab === v}">${l}</button>`;
    const perf = `${rsec(`stats(${rStats(k)?.past ? "past buys" : "live"})`, mStats(k))}
      <section class="tblk stg">${cmd(`plot("${pick.m.n}", vs="Russell 2000")`, "$1,000 per trade, held 21 days, after costs")}
        <div class="tlg"><span><i class="k1"></i>${esc(pick.m.n)}</span><span><i class="k2"></i>same money in the Russell 2000</span></div>
        ${chart}${kpis}</section>${k === "model" ? mHold() : ""}`;
    body = `<button class="pk-b" data-back>← research.select()</button>
      <div class="mp-c"><i>❯</i> open ${esc(nm.toLowerCase())}</div>
      <h2 class="mp-n">${esc(nm)}<span>${esc(ver || "")}</span></h2>
      <div class="mp-t">${esc(I.t)}</div>${I.by ? `<div class="mp-by">— ${esc(I.by)}</div>` : ""}
      <div class="pk-tabs">${tb("what", "what_it_does")}${tb("perf", "performance")}${tb("reads", "readings")}</div>
      <div class="pk-body">${tab === "perf" ? perf : tab === "reads" ? rsec("latest_readings()", mReads(k)) : mWhat(k)}</div>`;
  }
  $("#view").innerHTML = `<div class="page sig rsr term">
    <div class="wrap">
      ${cmd(`research.compare(methods=${G.length}, protocol="v${P.version}")`, P.revised ? "prices corrected " + fdate(P.revised) + " " + P.revised.slice(0, 4) : "fixed " + fdate(P.registered) + " " + P.registered.slice(0, 4) + ", before any live result")}
      <div class="xo">${(bf.events || 0).toLocaleString("en-US")} past buys · ${live.net21.n_all} live buys · ${liveKnown} live results · fingerprint ${esc(String(R.protocol_sha || "").slice(0, 12))}</div>
      ${body}
      <p class="note">Updated ${new Date(R.updated).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}. Research only, not financial advice.</p>
    </div></div>`;
  { const goM = (k, tab) => { S.rsModel = k; S.rsTab = tab; S.typedFor = null; vResearch().then(() => { const pg = $(".page"); if (pg) pg.scrollTop = 0; }); };
    $$("[data-model]").forEach((b) => (b.onclick = () => goM(b.dataset.model, "what")));
    const bk = $("[data-back]"); if (bk) bk.onclick = () => goM(null, null);
    $$("[data-tab]").forEach((b) => (b.onclick = () => { if (S.rsTab === b.dataset.tab) return; S.rsTab = b.dataset.tab; const y = $(".page")?.scrollTop; vResearch().then(() => { const pg = $(".page"); if (pg && y != null) pg.scrollTop = y; }); })); }
  typeCmds();
  { const C = S.rsChart, svg = $(".rch2");
    if (C && svg) {
      const xh = $(".xh", svg), tip = $(".tip"), wrap = $(".cw"), xs = C.cv.map((q) => C.px(q[0]));
      let raf = 0, last = -1;
      const show = (ev) => { const r = svg.getBoundingClientRect(), x = ((ev.clientX - r.left) / r.width) * C.W;
        let lo = 0, hi = xs.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (xs[m] < x) lo = m; else hi = m; }
        const i = Math.abs(xs[lo] - x) < Math.abs(xs[hi] - x) ? lo : hi; if (i === last) return; last = i;
        const q = C.cv[i], b = C.bm[i], X0 = xs[i];
        xh.style.display = ""; $(".xl", xh).setAttribute("x1", X0); $(".xl", xh).setAttribute("x2", X0);
        $(".xa", xh).setAttribute("cx", X0); $(".xa", xh).setAttribute("cy", C.py(q[1]));
        if (C.hasB) { $(".xb", xh).setAttribute("cx", X0); $(".xb", xh).setAttribute("cy", C.py(b[1])); }
        tip.replaceChildren();
        const row = (cl, v, l) => { const d = document.createElement("div"), k = document.createElement("i"), bb = document.createElement("b"), sp = document.createElement("span");
          k.className = cl; bb.textContent = v; sp.textContent = l; d.append(k, bb, sp); return d; };
        const hd = document.createElement("small");
        hd.textContent = new Date(q[0] + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
        tip.append(hd, row("k1", usd0(q[1]), C.n)); if (C.hasB) tip.append(row("k2", usd0(b[1]), "Same money in the Russell 2000"));
        tip.hidden = false; const wr = wrap.getBoundingClientRect(), px0 = (X0 / C.W) * r.width + (r.left - wr.left);
        tip.style.transform = `translate3d(${Math.round(px0 > wr.width * 0.6 ? px0 - tip.offsetWidth - 14 : px0 + 14)}px,12px,0)`; };
      const mv = (ev) => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => show(ev)); };
      const out = () => { cancelAnimationFrame(raf); last = -1; xh.style.display = "none"; tip.hidden = true; };
      const hit = $(".hit", svg); hit.addEventListener("pointermove", mv); hit.addEventListener("pointerdown", mv); hit.addEventListener("pointerleave", out); hit.addEventListener("pointercancel", out);
    } }
  { const dx = $(".rdx"); if (dx) { if (S.rsOpen) dx.open = true; dx.ontoggle = () => (S.rsOpen = dx.open); } }
  { const gd = $(".gl details"); if (gd) gd.ontoggle = () => (S.rsGoalsOpen = gd.open); }
  $$(".rctl [data-g]").forEach((b) => (b.onclick = () => { st[b.dataset.g] = b.dataset.v; try { localStorage.setItem(RS_K, JSON.stringify(st)); } catch {} const y = $(".page")?.scrollTop; vResearch().then(() => { const pg = $(".page"); if (pg && y != null) pg.scrollTop = y; }); }));
  const sa = $(".rsa"); if (sa) sa.onclick = () => { S.rsAll = true; const y = $(".page").scrollTop; vResearch().then(() => ($(".page").scrollTop = y)); };
  const save = (name, txt, type) => { const f = new File([txt], name, { type }); if (navigator.canShare?.({ files: [f] })) { navigator.share({ files: [f] }).catch(() => {}); return; }
    const u = URL.createObjectURL(f), l = Object.assign(document.createElement("a"), { href: u, download: name }); l.click(); setTimeout(() => URL.revokeObjectURL(u), 4000); };
  const lcsv = $('[data-a="lcsv"]'), pjb = $('[data-a="pj"]'); if (!lcsv) return;
  lcsv.onclick = () => save("meridian-research-live.csv", ["ticker,filing_date," + RM.map((m) => "score_" + m.k).join(",") + "," + RM.map((m) => "signal65_" + m.k).join(",") + ",net5,net21"]
    .concat(LR.map((r) => [r.t, r.d, ...RM.map((m) => r.sc[m.k] ?? ""), ...RM.map((m) => (r.sig[m.k] ? 1 : 0)), r.net5 ?? "", r.net21 ?? ""].join(","))).join("\n"), "text/csv");
  pjb.onclick = () => save("meridian-research-protocol.json", JSON.stringify(P, null, 1), "application/json");
}

/* ---------- Trades: Raphael's own buys, held 21 trading days, measured against the Russell 2000 (IWM) ----------
   Stored on this device only (localStorage of the home-screen app). Export/Import keeps a backup. */
const HOLD = 21;
// NYSE full-day closures
const HOLI = new Set(("2026-01-01 2026-01-19 2026-02-16 2026-04-03 2026-05-25 2026-06-19 2026-07-03 2026-09-07 2026-11-26 2026-12-25 " +
  "2027-01-01 2027-01-18 2027-02-15 2027-03-26 2027-05-31 2027-06-18 2027-07-05 2027-09-06 2027-11-25 2027-12-24 " +
  "2028-01-17 2028-02-21 2028-04-14 2028-05-29 2028-06-19 2028-07-04 2028-09-04 2028-11-23 2028-12-25").split(" "));
const iso = (d) => d.toISOString().slice(0, 10);
const addD = (s, n) => { const d = new Date(s + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const isTD = (s) => { const w = new Date(s + "T12:00:00Z").getUTCDay(); return w > 0 && w < 6 && !HOLI.has(s); };
const nextTD = (s) => { while (!isTD(s)) s = addD(s, 1); return s; };
// the buy day counts as day 1; the sale is at the close of day 21
const sellDay = (buy, hold = HOLD) => { let d = nextTD(buy), n = 1; while (n < hold) { d = addD(d, 1); if (isTD(d)) n++; } return d; };
const tdBetween = (a, b) => { let n = 0; for (let d = nextTD(a); d <= b; d = addD(d, 1)) if (isTD(d)) n++; return n; };
const nyToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const fee = (sh) => Math.max(1, 0.005 * sh); // Mexem, per side
const TK = "meridian.trades.v1";
const tLoad = () => { try { return JSON.parse(localStorage.getItem(TK)) || []; } catch { return []; } };
const tSave = (a) => { try { localStorage.setItem(TK, JSON.stringify(a)); } catch {} };
const TPX = {};
const getPx = (t) => (TPX[t] ||= fetch(fresh(`data/px/${t.replace("/", "-")}.json`), { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j) => j?.d || null).catch(() => null));
const pxOn = (d, day, k) => { if (!d) return null; const r = d.find((x) => x[0] >= day); return r ? r[k] : null; }; // k: 1 open, 4 close
const pxUpTo = (d, day) => { if (!d) return null; let r = null; for (const x of d) { if (x[0] > day) break; r = x; } return r; };

async function measure(tr, iwm) {
  const px = await getPx(tr.t), today = nyToday(), due = sellDay(tr.date);
  const end = tr.sold ? tr.sold.date : today < due ? today : due;
  const last = tr.sold ? [tr.sold.date, 0, 0, 0, tr.sold.price] : pxUpTo(px, end);
  const sh = tr.amount / tr.price, exitP = last && last[0] >= tr.date ? last[4] : null;
  const gross = exitP != null ? exitP / tr.price - 1 : null;
  const net = gross != null ? (sh * exitP - tr.amount - fee(sh) * 2) / tr.amount : null;
  const iO = pxOn(iwm, tr.date, 1), iC = pxUpTo(iwm, last ? last[0] : end);
  const bench = iO && iC && iC[0] >= tr.date ? iC[4] / iO - 1 : null;
  return { due, day: Math.min(HOLD, tdBetween(tr.date, today)), sh, exitP, asof: last?.[0], gross, net, bench, ex: net != null && bench != null ? net - bench : null, pnl: net != null ? net * tr.amount : null, state: tr.sold ? "done" : today >= due ? "due" : "open" };
}

function tDial(rs, pnl, ex) {
  const cx = 320, cy = 300, Rz = 160, SC = 3.1, LIM = 26, RO = 248, A0 = -Math.PI / 2 + 0.27, SPAN = 2 * Math.PI - 0.54;
  const ang = (d) => A0 + ((Math.max(1, Math.min(HOLD, d)) - 1) / (HOLD - 1)) * SPAN;
  const rad = (v) => Rz + Math.max(-LIM, Math.min(LIM, (v || 0) * 100)) * SC;
  const P = (a, r) => [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  const arc = (r, a0, a1) => { const [x0, y0] = P(a0, r), [x1, y1] = P(a1, r); return `M${f1(x0)} ${f1(y0)}A${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${f1(x1)} ${f1(y1)}`; };
  const EM = "#00C896", NG = "#E5796E";
  let g = `<defs><radialGradient id="tglow"><stop offset="0" stop-color="${EM}" stop-opacity=".26"/><stop offset="1" stop-color="${EM}" stop-opacity="0"/></radialGradient></defs>
    <circle cx="${cx}" cy="${cy}" r="${RO}" class="disc"/><circle cx="${cx}" cy="${cy}" r="170" fill="url(#tglow)"/>`;
  for (let d = 1; d <= HOLD; d++) { const a = ang(d), [x0, y0] = P(a, 80), [x1, y1] = P(a, RO), [x2, y2] = P(a, RO + (d === 1 || d % 5 === 0 || d === HOLD ? 9 : 5));
    g += `<line class="sp" x1="${f1(x0)}" y1="${f1(y0)}" x2="${f1(x1)}" y2="${f1(y1)}"/><line class="dk${d % 5 === 0 || d === 1 || d === HOLD ? " m" : ""}${d === HOLD ? " e" : ""}" x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(x2)}" y2="${f1(y2)}"/>`; }
  [-20, -10, 0, 10, 20].forEach((v) => { const r = rad(v / 100);
    g += `<path class="rg${v === 0 ? " z" : ""}" d="${arc(r, A0, A0 + SPAN)}"/><text class="rl" x="${cx}" y="${f1(cy - r + 3.5)}" text-anchor="middle">${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v)}%</text>`; });
  g += `<path class="ro" d="${arc(RO, A0, A0 + SPAN)}"/>`;
  [[1, "BUY"], [5, "5"], [10, "10"], [15, "15"], [HOLD, "SELL"]].forEach(([d, l]) => { const [x, y] = P(ang(d), RO + 22), c = Math.cos(ang(d));
    g += `<text class="dl${d === HOLD ? " e" : ""}" x="${f1(x)}" y="${f1(y + 3.5)}" text-anchor="${d === 1 ? "start" : d === HOLD ? "end" : c > 0.3 ? "start" : c < -0.3 ? "end" : "middle"}">${l}</text>`; });
  // trades
  const vmax = Math.max(1, ...rs.map((r) => r.t.amount));
  const ns = rs.map((r) => { const d = r.m.state === "due" ? HOLD : Math.max(1, r.m.day), a = ang(d), rr = rad(r.m.net), [x, y] = P(a, rr);
    return { r, a, rr, x, y, s: 4.5 + 4.5 * Math.sqrt(r.t.amount / vmax), col: r.m.net == null ? "#AEBBB7" : r.m.net >= 0 ? EM : NG, d }; });
  ns.forEach((n) => { if (n.d > 1) g += `<path class="trl" stroke="${n.col}" d="${arc(n.rr, A0, n.a)}"/>`; });
  const boxes = [[cx - 80, cy - 80, cx + 80, cy + 80]].concat(ns.map((n) => [n.x - n.s - 2, n.y - n.s - 2, n.x + n.s + 2, n.y + n.s + 2]));
  const ov = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  ns.slice().sort((a, b) => Math.abs(b.r.m.net || 0) - Math.abs(a.r.m.net || 0)).forEach((n) => {
    const tk = n.r.t.t, pv = n.r.m.net == null ? "" : pct(n.r.m.net), w = (tk.length + pv.length + 1) * 7.1, h = 14, own = [n.x - n.s - 2, n.y - n.s - 2, n.x + n.s + 2, n.y + n.s + 2];
    let pick = null;
    for (let k = 0; k < 8 && !pick; k++) for (const sd of [1, -1]) {
      const [px, py] = P(n.a, n.rr + sd * (n.s + 7 + k * 12)), ca = Math.cos(n.a) * sd, sa = Math.sin(n.a) * sd;
      const x0 = ca > 0.3 ? px : ca < -0.3 ? px - w : px - w / 2, y0 = sa > 0.3 ? py : sa < -0.3 ? py - h : py - h / 2, b = [x0, y0, x0 + w, y0 + h];
      if (b[0] > 0 && b[2] < 640 && b[1] > 0 && b[3] < 600 && !boxes.some((q) => q !== own && ov(b, q))) { pick = b; break; }
    }
    if (!pick) pick = [n.x + n.s + 6, n.y - 7, n.x + n.s + 6 + w, n.y + 7];
    boxes.push(pick); n.lb = pick;
  });
  ns.forEach((n) => { const due = n.r.m.state === "due";
    g += `<g class="tn${due ? " due" : ""}">${due ? `<circle class="hl" cx="${f1(n.x)}" cy="${f1(n.y)}" r="${f1(n.s + 6)}"/>` : ""}<circle cx="${f1(n.x)}" cy="${f1(n.y)}" r="${f1(n.s)}" fill="${n.col}" class="dt"/>
      <text x="${f1(n.lb[0])}" y="${f1(n.lb[1] + 11)}"><tspan class="tk">${esc(n.r.t.t)}</tspan>${n.r.m.net != null ? `<tspan dx="6" class="${n.r.m.net >= 0 ? "u" : "d"}">${pct(n.r.m.net)}</tspan>` : ""}</text></g>`; });
  // core
  const has = pnl != null;
  g += `<circle cx="${cx}" cy="${cy}" r="72" class="core"/>
    <text class="c1 ${has ? cls(pnl) : ""}" x="${cx}" y="${cy + (has ? 4 : 8)}" text-anchor="middle">${has ? (pnl > 0 ? "+" : "") + (pnl < 0 ? "−$" : "$") + Math.abs(Math.round(pnl)).toLocaleString("en-US") : rs.length}</text>
    <text class="c2" x="${cx}" y="${cy + (has ? 22 : 26)}" text-anchor="middle">${has ? "OPEN, NET" : rs.length === 1 ? "OPEN TRADE" : "OPEN TRADES"}</text>
    ${has && ex != null ? `<text class="c3" x="${cx}" y="${cy - 24}" text-anchor="middle">${ex >= 0 ? "▲" : "▼"} ${pct(Math.abs(ex)).replace("+", "")} vs R2K</text>` : ""}`;
  return `<svg class="tdl" viewBox="0 0 640 600" role="img" aria-label="Open trades on a ${HOLD}-day dial">${g}</svg>`;
}

async function vTrades() {
  const T = tLoad(), iwm = await getPx("IWM");
  const M = await Promise.all(T.map((t) => measure(t, iwm)));
  if (S.view !== "trades") return;
  const R = T.map((t, i) => ({ t, m: M[i], i })).sort((a, b) => ({ due: 0, open: 1, done: 2 }[a.m.state] - { due: 0, open: 1, done: 2 }[b.m.state]) || (a.m.due < b.m.due ? -1 : 1));
  const done = R.filter((r) => r.m.state === "done"), live = R.filter((r) => r.m.state !== "done"), due = R.filter((r) => r.m.state === "due");
  const sum = (rs, k) => rs.reduce((s, r) => s + (r.m[k] ?? 0), 0);
  const cap = (rs) => rs.reduce((s, r) => s + r.t.amount, 0);
  const wavg = (rs, k) => { const ok = rs.filter((r) => r.m[k] != null), c = cap(ok); return c ? ok.reduce((s, r) => s + r.m[k] * r.t.amount, 0) / c : null; };
  const all = R.filter((r) => r.m.net != null), totEx = wavg(all, "ex"), totPnl = sum(all, "pnl");
  const usd = (v) => v == null ? "–" : (v < 0 ? "−$" : "$") + Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 0 });
  const co = (t) => S.co?.[t];
  const sgn = (v) => (v == null ? "–" : (v > 0 ? "+" : "") + usd(v));
  let rk = 0;
  const row = ({ t, m, i }) => {
    rk++;
    const c = co(t.t), sc_ = c?.top?.ai?.score, left = Math.max(0, HOLD - m.day), fr = m.state === "done" ? 1 : Math.min(1, m.day / HOLD);
    const today = nyToday() === m.due;
    const when = m.state === "done" ? `sold ${fdate(t.sold.date)} at $${(+t.sold.price).toFixed(2)}` : m.state === "due" ? `sell ${today ? "today" : "now"}, before the US close` : `sell ${fdate(m.due)}`;
    const cal = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>`;
    return `<div class="rw tx ${m.state}" data-i="${i}">
      <span class="rk">${String(rk).padStart(2, "0")}</span>
      <span class="id"><span class="l1"><b>${esc(t.t)}</b>${sc_ != null ? `<em class="aib${sc_ >= 65 ? " s" : ""}">AI ${sc_}</em>` : ""}<span>${esc(c ? cname(c.issuer) : "")}</span></span>
        <span class="l2">Bought ${fdate(t.date)} at $${(+t.price).toFixed(2)} · ${usd(t.amount)} · <i class="wh">${when}</i></span></span>
      <span class="amt"><b class="${cls(m.pnl)}">${m.pnl != null ? sgn(m.pnl) : "–"}</b><small>${m.bench != null ? `Russell ${pct(m.bench)}` : "waiting"}</small></span>
      <span class="gp"><span class="tr"><i style="width:${(fr * 100).toFixed(1)}%"></i></span><small>${m.state === "done" ? "Closed" : m.state === "due" ? "Day 21 · sell" : `Day ${Math.max(1, m.day)} of ${HOLD} · ${left} left`}</small></span>
      <span class="num ${cls(m.net)}">${pct(m.net)}</span>
      <span class="tac">${m.state === "due" ? `<button data-a="sell" class="pri">Sold</button>` : m.state === "open" ? `<button data-a="cal" class="ic" aria-label="Remind me" title="Add the sell day to my calendar">${cal}</button>` : ""}
        <button data-a="more" class="ic mo" aria-label="More">···</button>
        <div class="mm" hidden>${m.state === "open" ? `<button data-a="cal">Remind me</button><button data-a="sell">Sold early</button>` : ""}${m.state === "done" ? `<button data-a="unsell">Reopen</button>` : ""}<button data-a="del" class="del">Delete</button></div></span>
      <form class="sf" hidden><label>Sell price<input name="p" inputmode="decimal" required value="${m.exitP ?? ""}"></label><label>Date<input name="d" type="date" required value="${m.state === "due" ? m.due : nyToday()}"></label><button>Save</button></form>
    </div>`;
  };
  const openPnl = live.some((r) => r.m.pnl != null) ? sum(live, "pnl") : null, openEx = wavg(live, "ex");
  const sect = (h, sub, rs, k = "") => `<section class="blk2 ${k}"><header><h3>${h}</h3><span>${sub}</span><span class="ct">${rs.length}</span></header><div class="rows">${rs.map(row).join("")}</div></section>`;
  const open_ = live.filter((r) => r.m.state === "open");
  $("#view").innerHTML = `<div class="page sig trd"><div class="sbar"><div class="sbi">
      <div class="sbl"><span class="sbt">Your trades</span></div>
      <div class="sbr"><div><span>Open</span><b>${live.length}</b></div><div class="${due.length ? "hot" : ""}"><span>To sell today</span><b>${due.length}</b></div>
        <div><span>Result, net</span><b class="${cls(totPnl)}">${all.length ? usd(totPnl) : "–"}</b></div><div><span>vs Russell 2000</span><b class="${cls(totEx)}">${pct(totEx)}</b></div></div></div></div>
    <div class="wrap">
      <section class="hero tdh">${tDial(live, openPnl, openEx)}
        <div class="rleg"><span><i class="u"></i>Up</span><span><i class="d"></i>Down</span><span><i class="k"></i>Clockwise from the buy day to day ${HOLD}: sell at the top</span></div></section>
      <section class="tadd">
        <label class="drop"><span class="dic"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="m21 16-5.2-5.2a1.5 1.5 0 0 0-2.1 0L5 19.5"/></svg></span>
          <span class="dtx"><b>Add a trade</b><span>Pick a screenshot of the filled Mexem order. Read on this iPad, nothing is uploaded.</span></span>
          <span class="dgo">Choose photo</span><input type="file" accept="image/*" hidden></label>
        <div class="ocr" hidden></div>
        <details class="man"><summary>Or enter it by hand</summary>
        <form class="af"><label>Ticker<input name="t" list="tlist" autocomplete="off" autocapitalize="characters" required placeholder="FIVN"></label>
          <label>Buy date<input name="d" type="date" required value="${nyToday()}"></label>
          <label>Price paid<input name="p" inputmode="decimal" required placeholder="12.40"></label>
          <label>Amount, $<input name="a" inputmode="decimal" required placeholder="2000"></label>
          <button>Add</button></form></details>
        <datalist id="tlist">${Object.values(S.co || {}).sort((a, b) => (b.top?.ai?.score ?? 0) - (a.top?.ai?.score ?? 0)).map((c) => `<option value="${esc(c.ticker)}">${esc(cname(c.issuer))}</option>`).join("")}</datalist>
      </section>
      ${due.length ? sect("Sell today", "Day 21 reached. Sell before the US close, 10 PM Zurich.", due, "pz tz") : ""}
      ${open_.length ? sect("Open", `Held ${HOLD} trading days, the buy day being day 1.`, open_) : ""}
      ${!live.length && !done.length ? `<div class="empty"><i></i>No trade yet. Add your first Mexem buy above and Meridian counts down to the sell day.</div>` : ""}
      ${done.length ? `<div class="thr"><span>Closed · net of fees</span></div>${sect("Closed", "Against the Russell 2000 (IWM) over the same days.", done, "dz")}` : ""}
      <div class="bk"><span>Backup</span><button data-a="exp">Export</button><label>Import<input type="file" accept="application/json,.json" hidden></label></div>
      <p class="note">Saved on this iPad only. Prices are daily closes, refreshed after the US close. Not financial advice.</p>
    </div></div>`;
  const store = (fn) => { const a = tLoad(); fn(a); tSave(a); vTrades(); };
  bindImport();
  if (S.prefill) { const f = $(".af"), q = S.prefill; S.prefill = null; $(".man").open = true;
    f.t.value = q.t; f.d.value = q.d; if (q.p) f.p.value = q.p; if (q.a) f.a.value = q.a; f.scrollIntoView({ block: "center" }); f.p.focus(); }
  $(".af").onsubmit = (e) => {
    e.preventDefault(); const f = new FormData(e.target), num = (k) => parseFloat(String(f.get(k)).replace(",", "."));
    const t = String(f.get("t")).trim().toUpperCase(), p = num("p"), a = num("a"), d = String(f.get("d"));
    if (!t || !(p > 0) || !(a > 0) || !d) return;
    store((x) => x.push({ t, date: d, price: p, amount: a, added: new Date().toISOString() }));
  };
  $$(".tx").forEach((el) => {
    const i = +el.dataset.i, sf = $(".sf", el);
    el.onclick = (e) => { if (e.target.closest("button,form,.mm,a,input,label")) return; if (S.co?.[T[i].t]) openCompany(T[i].t); };
    $$("[data-a]", el).forEach((b) => (b.onclick = () => {
      const a = b.dataset.a;
      if (a === "more") { const mm = $(".mm", el); mm.hidden = !mm.hidden; return; }
      if (a === "sell") { $(".mm", el).hidden = true; sf.hidden = !sf.hidden; if (!sf.hidden) $("input", sf).focus(); }
      if (a === "unsell") store((x) => delete x[i].sold);
      if (a === "cal") calendar(T[i]);
      if (a === "del") { if (b.dataset.sure) store((x) => x.splice(i, 1)); else { b.dataset.sure = 1; b.textContent = "Tap again to delete"; setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = "Delete"; } }, 3000); } }
    }));
    sf.onsubmit = (e) => { e.preventDefault(); const f = new FormData(sf), p = parseFloat(String(f.get("p")).replace(",", ".")); if (p > 0) store((x) => (x[i].sold = { price: p, date: String(f.get("d")) })); };
  });
  $('[data-a="exp"]').onclick = async () => {
    const file = new File([JSON.stringify(tLoad(), null, 1)], `meridian-trades-${nyToday()}.json`, { type: "application/json" });
    if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch {} return; }
    const u = URL.createObjectURL(file), l = Object.assign(document.createElement("a"), { href: u, download: file.name }); l.click(); setTimeout(() => URL.revokeObjectURL(u), 4000);
  };
  $(".bk input").onchange = async (e) => {
    try { const a = JSON.parse(await e.target.files[0].text()); if (Array.isArray(a) && a.every((x) => x.t && x.date && x.price > 0 && x.amount > 0)) { tSave(a); vTrades(); } } catch {}
  };
}


/* ---------- Trade starter pack: everything to type into Mexem for a signal that passes. Nothing is sent anywhere. ---------- */
const SZ = "meridian.size.v1";
const zTime = (ymd, h, m) => { const u = nyUTC(ymd.replace(/-/g, ""), h, m), d = new Date(`${u.slice(0, 4)}-${u.slice(4, 6)}-${u.slice(6, 8)}T${u.slice(9, 11)}:${u.slice(11, 13)}:00Z`);
  return d.toLocaleTimeString("fr-CH", { timeZone: "Europe/Zurich", hour: "2-digit", minute: "2-digit" }); };
// first moment worth buying: 15 minutes after a US open that is still ahead (or under way, if within the first 2 hours)
function buyWindow() {
  const now = new Date(), ny = nyToday();
  const nyH = +now.toLocaleTimeString("en-US", { timeZone: "America/New_York", hourCycle: "h23", hour: "2-digit" });
  let d = isTD(ny) && nyH < 12 ? ny : nextTD(addD(ny, 1));
  const zToday = now.toLocaleDateString("en-CA", { timeZone: "Europe/Zurich" });
  const day = d === zToday ? "Today" : d === addD(zToday, 1) ? "Tomorrow" : new Date(d + "T12:00:00").toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
  return { d, day, from: zTime(d, 9, 45), to: zTime(d, 10, 0), open: zTime(d, 9, 30), close: zTime(d, 16, 0) };
}
async function entry(t) {
  const c = S.co[t], e = c.top, a = e.ai, px = await getPx(t), lastRow = px?.[px.length - 1];
  const last = lastRow ? lastRow[4] : e.avg_price, lastD = lastRow ? lastRow[0] : null;
  const ins = c.events.filter((x) => x.avg_price && x.filing_date >= addD(nyToday(), -30));
  const insP = ins.length ? ins.reduce((s_, x) => s_ + x.avg_price * (x.value || 1), 0) / ins.reduce((s_, x) => s_ + (x.value || 1), 0) : e.avg_price;
  const move = insP && last ? last / insP - 1 : null, age = daysAgo(hotFiled(c));
  const checks = [
    { ok: a?.score >= 65, l: "AI score", v: `${a?.score ?? "–"} / 100`, n: "65 or more", why: "Below 65" },
    { ok: age <= 2, l: "Filed with the SEC", v: age === 0 ? "Today" : age === 1 ? "1 day ago" : age + " days ago", n: "2 days at most", why: `Filed ${age} days ago` },
    { ok: move == null || move <= 0.10, l: "Since the insider bought", v: move == null ? "–" : pct(move), n: "not up more than 10%", why: `Up ${pct(move, 0).replace("+", "")} since the insider` },
  ];
  return { c, e, a, last, lastD, move, age, checks, go: checks.every((x) => x.ok) };
}
// show the Trade button only where all 3 entry rules hold; otherwise a quiet note saying which rule fails
function fillTrade(root) {
  $$("[data-ts]", root).forEach(async (sl) => {
    const t = sl.dataset.ts, E = await entry(t); if (!sl.isConnected) return;
    if (E.go) { sl.outerHTML = sl.classList.contains("big") ? `<button class="btn2 big trd2" data-trade="${esc(t)}">Trade</button>` : `<span class="tbn" role="button" tabindex="0" data-trade="${esc(t)}">Trade</span>`;
      $$(`[data-trade="${CSS.escape(t)}"]`, root).forEach((b) => { if (b.tagName === "BUTTON") b.onclick = () => openTrade(t); }); }
    else sl.outerHTML = `<small class="tno">${esc(E.checks.find((x) => !x.ok).why)}</small>`;
  });
}
async function openTrade(t) {
  const c = S.co[t]; if (!c) return;
  const e = c.top, a = e.ai, px = await getPx(t), lastRow = px?.[px.length - 1];
  const last = lastRow ? lastRow[4] : e.avg_price, lastD = lastRow ? lastRow[0] : null;
  const ins = c.events.filter((x) => x.avg_price && x.filing_date >= addD(nyToday(), -30));
  const insP = ins.length ? ins.reduce((s_, x) => s_ + x.avg_price * (x.value || 1), 0) / ins.reduce((s_, x) => s_ + (x.value || 1), 0) : e.avg_price;
  const move = insP && last ? last / insP - 1 : null, age = daysAgo(hotFiled(c));
  const dp = last < 1 ? 4 : 2, lim = Math.ceil(last * 1.01 * 10 ** dp) / 10 ** dp;
  let amt = 2000; try { amt = +localStorage.getItem(SZ) || 2000; } catch {}
  const W = buyWindow(), sell = sellDay(W.d);
  const { checks, go } = await entry(t);
  panel(`<h2><span class="mono">${esc(t)}</span> · Trade</h2><p>Starter pack for Mexem · ${esc(cname(c.issuer))}</p>`, `
    <div class="tp-v ${go ? "go" : "wait"}"><b>${go ? "Good to go" : "No longer a trade"}</b><span>${go ? "All three entry rules are met." : "An entry rule no longer holds. The backtest skipped these."}</span></div>
    <div class="tp-ck">${checks.map((x) => `<div class="${x.ok ? "ok" : "no"}"><i>${x.ok ? "✓" : "!"}</i><span>${x.l}<small>${x.n}</small></span><b>${x.v}</b></div>`).join("")}</div>
    <div class="blk"><h4>How much</h4>
      <label class="tp-amt"><span>$</span><input inputmode="decimal" value="${amt}" aria-label="Amount to invest, in dollars"></label>
      <p class="tp-h">Same amount on every trade: 3 to 5% of your capital, and at least $1,000 so the fees stay small. Keep 5 to 8 trades open at most.</p></div>
    <div class="blk"><h4>The order in Mexem</h4><div class="tp-o"></div>
      <p class="tp-h">Limit price: 1% above the last close${lastD ? ` ($${last.toFixed(dp)}, ${fdate(lastD)})` : ""}. In Mexem, set it a cent or two above the ask shown. Never a market order on a small stock.</p></div>
    <div class="blk"><h4>When</h4><div class="tp-w">
      <div><span>Buy</span><b>${W.day}, ${W.from} to ${W.to}</b><small>15 to 30 min after the US open (${W.open} Swiss time), once the spread narrows</small></div>
      <div><span>Sell</span><b>${new Date(sell + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}, before ${W.close}</b><small>Day ${HOLD}, whatever the result. No tight stop. Sell earlier only on major bad news.</small></div></div></div>
    <div class="tp-a"><button class="btn2 big pri" data-a="copy">Copy the order</button>${TRADES_ON ? '<button class="btn2 big" data-a="bought">I bought it</button>' : ""}</div>
    <p class="tp-h">Meridian never places an order. Check the numbers in Mexem before you confirm. Not financial advice.</p>`, S.view !== "map");
  const el = $(".panel"), inp = $(".tp-amt input", el), box = $(".tp-o", el);
  const rows = () => { const A = parseFloat(String(inp.value).replace(",", ".")) || 0, q = Math.floor(A / lim), f = fee(q);
    return { q, A, list: [["Action", "BUY"], ["Symbol", t], ["Exchange", "SMART (US stock, USD)"], ["Order type", "LMT (limit)"], ["Quantity", q ? String(q) : "–"],
      ["Limit price", lim.toFixed(dp)], ["Time in force", "DAY"], ["Outside regular hours", "No"]],
      tot: q ? `${q} shares × $${lim.toFixed(dp)} = $${(q * lim).toLocaleString("en-US", { maximumFractionDigits: 0 })}, plus about $${f.toFixed(2)} in fees` : "Enter an amount above the share price" }; };
  const draw = () => { const R = rows();
    box.innerHTML = R.list.map(([k, v]) => `<button class="tp-r" data-cp="${esc(v)}"><span>${k}</span><b>${esc(v)}</b><i>Copy</i></button>`).join("") + `<div class="tp-t">${R.tot}</div>`;
    $$(".tp-r", box).forEach((b) => (b.onclick = () => copyTxt(b.dataset.cp, b))); };
  draw();
  inp.oninput = () => { draw(); try { localStorage.setItem(SZ, String(parseFloat(inp.value.replace(",", ".")) || "")); } catch {} };
  $('[data-a="copy"]', el).onclick = (ev) => { const R = rows(); copyTxt(R.list.map(([k, v]) => `${k}: ${v}`).join("\n") + `\nBuy: ${W.day}, ${W.from}-${W.to} (Swiss time)\nSell: ${sell}, day ${HOLD}, before ${W.close}`, ev.currentTarget); };
  const bo = $('[data-a="bought"]', el); if (bo) bo.onclick = () => { const R = rows(); S.prefill = { t, d: W.d <= nyToday() ? W.d : nyToday(), p: "", a: R.q ? (R.q * lim).toFixed(0) : "" };
    closePanel(); $('#tabs button[data-v="trades"]')?.click(); };
}
async function copyTxt(txt, b) {
  let ok = false; try { await navigator.clipboard.writeText(txt); ok = true; } catch {
    const ta = Object.assign(document.createElement("textarea"), { value: txt }); document.body.appendChild(ta); ta.select(); try { ok = document.execCommand("copy"); } catch {} ta.remove(); }
  if (!b) return; b.classList.add("cp"); const i = b.querySelector("i") || b, o = i.textContent; i.textContent = ok ? "Copied" : "Copy failed";
  setTimeout(() => { b.classList.remove("cp"); i.textContent = o; }, 1400);
}
// New York wall time to an iCalendar UTC stamp
function nyUTC(ymd, h, m) {
  const y = +ymd.slice(0, 4), mo = +ymd.slice(4, 6) - 1, dd = +ymd.slice(6, 8), g = Date.UTC(y, mo, dd, h, m);
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(g)).map((x) => [x.type, x.value]));
  const off = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - g;
  return new Date(g - off).toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
}
// calendar event on the sell day: alert at the US open (15:30 Paris time), sell before the close (22:00 Paris)
async function calendar(tr) {
  const d = sellDay(tr.date).replace(/-/g, ""), uid = `${tr.t}-${tr.date}@meridian`;
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Meridian//Trades//EN", "BEGIN:VEVENT", `UID:${uid}`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`,
    `DTSTART:${nyUTC(d, 9, 30)}`, `DTEND:${nyUTC(d, 16, 0)}`,
    `SUMMARY:Sell ${tr.t} today (Meridian, day ${HOLD})`, `DESCRIPTION:Sell ${tr.t} before the US close (4 PM New York). Bought ${tr.date} at $${tr.price}.`,
    "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:Sell ${tr.t} today`, "TRIGGER:PT0M", "END:VALARM", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
  const file = new File([ics], `sell-${tr.t}.ics`, { type: "text/calendar" });
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === "AbortError") return; } }
  location.href = "data:text/calendar;charset=utf-8," + encodeURIComponent(ics);
}

/* ---------- Screenshot import: read a Mexem fill on the iPad itself (Tesseract, self-hosted, nothing uploaded) ---------- */
let OCRW = null;
function loadScript(src) { return new Promise((ok, ko) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = ko; document.head.appendChild(s); }); }
async function ocrWorker(progress) {
  if (!window.Tesseract) await loadScript("vendor/ocr/tesseract.min.js");
  if (!OCRW) OCRW = window.Tesseract.createWorker("eng", 1, {
    workerPath: new URL("vendor/ocr/worker.min.js", location.href).href, corePath: new URL("vendor/ocr/", location.href).href,
    langPath: new URL("vendor/ocr", location.href).href, gzip: true, workerBlobURL: false,
    logger: (m) => OCRW_LOG && OCRW_LOG(m),
  });
  OCRW_LOG = progress;
  return OCRW;
}
let OCRW_LOG = null;
// upscale, greyscale, and invert dark-mode screenshots: Tesseract reads dark text on light best
async function prepImage(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(2.2, 2600 / Math.max(bmp.width, bmp.height)), w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
  const cv = Object.assign(document.createElement("canvas"), { width: w, height: h }), x = cv.getContext("2d", { willReadFrequently: true });
  x.imageSmoothingQuality = "high"; x.drawImage(bmp, 0, 0, w, h);
  const im = x.getImageData(0, 0, w, h), d = im.data; let sum = 0;
  for (let i = 0; i < d.length; i += 4) { const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; d[i] = d[i + 1] = d[i + 2] = g; sum += g; }
  if (sum / (d.length / 4) < 128) for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = 255 - d[i];
  x.putImageData(im, 0, 0);
  return cv;
}
const MON = { jan: 1, feb: 2, fev: 2, "fév": 2, mar: 3, apr: 4, avr: 4, may: 5, mai: 5, jun: 6, juin: 6, jul: 7, juil: 7, aug: 8, aou: 8, "aoû": 8, sep: 9, oct: 10, nov: 11, dec: 12, "déc": 12 };
// "juin"/"juil" need 4 letters, the rest 3
const monOf = (s) => { s = String(s).toLowerCase(); return MON[s.slice(0, 4)] || MON[s.slice(0, 3)] || null; };
const num = (s) => { if (s == null) return null; s = String(s).replace(/[\s$]/g, ""); if (/,\d{1,2}$/.test(s) && !/\.\d/.test(s)) s = s.replace(/\./g, "").replace(",", "."); else s = s.replace(/,/g, ""); const v = parseFloat(s); return isFinite(v) ? v : null; };
// Pull ticker, date, price, quantity and amount out of the OCR text of a broker screenshot. Unknown fields stay null.
function parseFill(text, known) {
  const T = text.replace(/[|]/g, " ").replace(/[’']/g, "'"), up = T.toUpperCase();
  const STOP = new Set("BUY BOT BOUGHT SELL SLD SOLD USD EUR CHF LMT MKT LIMIT MARKET DAY GTC IOC NYSE NASDAQ ARCA SMART AMEX ISLAND IBKR MEXEM ORDER ORDERS FILLED FILL FILLS TRADE TRADES QTY AVG PRICE TOTAL VALUE AM PM ET EST EDT CET OK THE AND FOR TIF STK OPEN CLOSE CASH NET FEE FEES COMM P&L PNL ID NO YES ALL NEW".split(" "));
  // ticker: prefer one the app already knows (a scored company), else the first plausible symbol near a buy word
  let t = null;
  const toks = [...up.matchAll(/\b[A-Z][A-Z.]{0,5}\b/g)].map((m) => ({ s: m[0].replace(/\.$/, ""), i: m.index })).filter((x) => x.s.length <= 5 && !STOP.has(x.s));
  t = toks.find((x) => known.has(x.s))?.s || null;
  if (!t) { const b = up.search(/\b(BOT|BUY|BOUGHT)\b/); const near = toks.filter((x) => x.s.length >= 2).sort((a, c) => Math.abs(a.i - b) - Math.abs(c.i - b)); t = b >= 0 && near[0] ? near[0].s : toks.find((x) => x.s.length >= 2)?.s || null; }
  const N = "(\\d[\\d,. ]*\\d|\\d)";
  let q = null, p = null, a = null;
  let m = T.match(new RegExp(`(?:BOT|BUY|Bought|Buy|Achat|Acheté)\\D{0,14}?${N}\\s*(?:shares?|sh|actions?)?\\s*(?:[A-Z]{1,5}\\s*)?@\\s*\\$?\\s*${N}`, "i")) || T.match(new RegExp(`${N}\\s*@\\s*\\$?\\s*${N}`));
  if (m) { q = num(m[1]); p = num(m[2]); }
  const lab = (re) => { const r = T.match(new RegExp(`(?:${re})[^\\d\\n]{0,16}${N}`, "i")); return r ? num(r[1]) : null; };
  p ??= lab("avg\\.?\\s*(?:fill\\s*)?(?:price|px)|average\\s*price|fill\\s*price|exec(?:ution)?\\s*price|prix\\s*moyen|prix\\s*d'ex[ée]cution|\\bprice\\b|\\bprix\\b");
  q ??= lab("filled\\s*(?:qty|quantity)?|\\bqty\\b|quantity|quantit[ée]|position|\\bshares\\b|\\bbought\\b|\\bbot\\b");
  a = lab("amount|montant|trade\\s*value|\\bvalue\\b|valeur|\\btotal\\b|cost\\s*basis|net\\s*amount");
  if (q != null && q !== Math.round(q)) q = null;
  if (p != null && (p <= 0 || p > 100000)) p = null;
  if (q && p && (!a || Math.abs(a - q * p) / (q * p) > 0.05)) a = Math.round(q * p * 100) / 100;
  if (!p && q && a) p = Math.round((a / q) * 10000) / 10000;
  // date
  let d = null;
  const Y = new Date().getFullYear();
  const mk = (y, mo, da) => { y = +y < 100 ? 2000 + +y : +y; if (mo < 1 || mo > 12 || da < 1 || da > 31) return null; return `${y}-${String(mo).padStart(2, "0")}-${String(da).padStart(2, "0")}`; };
  const first = (re, fn) => { for (const x of T.matchAll(re)) { const v = fn(x); if (v) return v; } return null; };
  d = first(/\b(20\d\d)[-/.](\d{1,2})[-/.](\d{1,2})/g, (x) => mk(x[1], +x[2], +x[3]))
    || first(/\b(20\d\d)(\d\d)(\d\d)(?!\d)/g, (x) => mk(x[1], +x[2], +x[3]))
    || first(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?!\d),?\s*(20\d\d)?/gi, (x) => mk(x[3] || Y, monOf(x[1]), +x[2]))
    || first(/\b(\d{1,2})\s+(janv?|f[ée]vr?|mars|avr|mai|juin|juil|ao[ûu]t|sept?|oct|nov|d[ée]c)[a-zéû]*\.?\s*(20\d\d)?/gi, (x) => mk(x[3] || Y, monOf(x[2]), +x[1]))
    || first(/\b(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})\b/g, (x) => { const a1 = +x[1], b1 = +x[2]; return x[0].includes(".") || a1 > 12 ? mk(x[3], b1, a1) : mk(x[3], a1, b1); });
  if (d && d > nyToday()) d = null;
  if (a != null) a = Math.round(a * 100) / 100;
  return { t, d, p, q, a };
}

function bindImport() {
  const inp = $(".drop input"), box = $(".ocr");
  if (!inp) return;
  inp.onchange = async () => {
    const file = inp.files[0]; inp.value = ""; if (!file) return;
    const url = URL.createObjectURL(file);
    box.hidden = false;
    box.innerHTML = `<img src="${url}" alt=""><div class="ost"><b>Reading your screenshot…</b><span>On this iPad, nothing is uploaded. The first time takes a few seconds.</span><div class="obar"><i></i></div></div>`;
    $(".drop").classList.add("busy");
    const bar = $(".obar i", box);
    try {
      const w = await ocrWorker((m) => { if (bar && m.status === "recognizing text") bar.style.width = (10 + m.progress * 90).toFixed(0) + "%"; else if (bar && /load|init/.test(m.status)) bar.style.width = "8%"; });
      const { data } = await w.recognize(await prepImage(file));
      const r = parseFill(data.text || "", new Set(Object.keys(S.co || {})));
      const f = $(".af"), set = (k, v) => { const el = f.elements[k]; el.classList.remove("got", "miss"); if (v != null && v !== "") { el.value = v; el.classList.add("got"); } else { el.classList.add("miss"); } };
      set("t", r.t); set("d", r.d || ""); set("p", r.p); set("a", r.a);
      if (!r.d) { f.elements.d.value = nyToday(); }
      $(".man").open = true;
      const found = ["t", "p", "a"].filter((k) => r[k] != null).length + (r.d ? 1 : 0);
      $(".ost", box).innerHTML = found >= 3
        ? `<b>Read. Check it, then add.</b><span>${esc(r.t || "?")}${r.q ? ` · ${r.q} shares` : ""}${r.p ? ` at $${r.p}` : ""}${r.d ? ` · ${fdate(r.d)}` : ""}. Fields in green were read from the image${found < 4 ? ", the ones in orange need you" : ""}.</span>`
        : `<b>Could not read everything.</b><span>Fill the fields in orange. A screenshot of the filled order, with the symbol, quantity and price visible, reads best.</span>`;
      $(".ost", box).classList.toggle("warn", found < 3);
      f.scrollIntoView({ behavior: "smooth", block: "center" });
    } catch (e) {
      $(".ost", box).innerHTML = `<b>Could not read the image.</b><span>Enter the trade by hand below.</span>`; $(".ost", box).classList.add("warn"); $(".man").open = true;
    } finally { $(".drop").classList.remove("busy"); }
  };
}

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

/* ---------- Staying current without closing the app ----------
   - New data (stats.updated changed): reloaded and redrawn at once, unless a card, a form or the map is in use; then
     as soon as it is free again.
   - New app version (index.html names a newer app.js): the page reloads itself, once per version. */
const APPV = +((document.querySelector('script[src*="app.js?v="]')?.getAttribute("src") || "").match(/v=(\d+)/)?.[1] || 0);
let checking = false, pendingData = false;
const busyUI = () => { const a = document.activeElement; return !!($(".mc-w") || $(".panel") || $(".cn2") || $(".chart") || (a && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) || $("#net.moving")); };
async function stayCurrent() {
  if (checking || document.visibilityState !== "visible") return;
  checking = true;
  try {
    const html = await fetch("index.html?vcheck=" + Date.now(), { cache: "no-store" }).then((r) => (r.ok ? r.text() : "")).catch(() => "");
    const v = +(html.match(/app\.js\?v=(\d+)/)?.[1] || 0);
    if (v > APPV) {
      let tried = null; try { tried = sessionStorage.getItem("meridian.reloadedFor"); } catch {}
      if (tried !== String(v) && !busyUI()) {
        try { sessionStorage.setItem("meridian.reloadedFor", String(v)); sessionStorage.setItem("meridian.resume", S.view); } catch {}
        try { await (await navigator.serviceWorker?.getRegistration())?.update(); } catch {}
        location.reload(); return;
      }
    }
    const st = await fetch(fresh("data/stats.json"), { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (st?.updated && st.updated !== S.st?.updated) pendingData = true;
    if (pendingData && !busyUI()) { pendingData = false; S.rsData = null; for (const k in TPX) delete TPX[k]; await load(); }
  } finally { checking = false; }
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") stayCurrent(); });
window.addEventListener("focus", stayCurrent);
setInterval(stayCurrent, 120000);
/* Countdown to the next data run (a run every ~21 minutes; data shows ~1 minute after the run writes it).
   At zero it checks for the new data every 30 seconds; 10 minutes past due it says the update is late. */
const RUN_EVERY = 21 * 60000;
let cdLastPoll = 0;
function tickCountdown() {
  const el = document.getElementById("cdn"); if (!el || !S.st?.updated) return;
  const now = Date.now(), last = new Date(S.st.updated).getTime(), due = last + RUN_EVERY, left = due - now;
  let st, txt, lab;
  if (left > 0) { st = "ok"; lab = "Next update"; const m = Math.floor(left / 60000), sec = Math.floor((left % 60000) / 1000); txt = `${m}:${String(sec).padStart(2, "0")}`; }
  else if (-left < 10 * 60000) { st = "due"; lab = "Updating"; txt = "now"; }
  else { st = "late"; lab = "Late, last update"; txt = `${Math.round((now - last) / 60000)} min ago`; }
  if (el.dataset.s !== st) { el.dataset.s = st; el.querySelector("span").textContent = lab; }
  const b = el.querySelector("b"); if (b.textContent !== txt) b.textContent = txt;
  if (left <= 0 && now - cdLastPoll > 30000 && document.visibilityState === "visible") { cdLastPoll = now; stayCurrent(); }
}
setInterval(tickCountdown, 1000);
/* ---------- Launch terminal: the agent writing its code, then four ways in ----------
   Every line comes from the real data (events.json, stats.json, research.json): the filing it read, the context,
   Claude's readings, the verdict. Code lines type themselves in white; output follows. It only runs while on screen. */
const BT = { on: true, sel: 0, q: [], i: 0, timer: 0, clock: 0, done: null, urgent: [] };
const BTV = VIEWS.map(([k]) => k);
const hhmm = () => new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const btSpan = (c, t) => `<span class="${c}">${esc(t)}</span>`;
const btTk = (t) => `<button class="tk" data-t="${esc(t)}">${esc(t)}</button>`;
// light syntax colouring once a code line is typed
const btHL = (code) => {
  const [src, cm] = code.split(/\s{2,}#\s?/);
  let h = esc(src).replace(/(&quot;[^&]*?&quot;)|\b(\d+(?:\.\d+)?)\b|\b(await|for|in|if|return|import|from)\b|([a-z_][\w.]*)(?=\()/gi,
    (m, st, nm, kw, fn) => st ? `<span class="hs">${st}</span>` : nm ? `<span class="hn">${nm}</span>` : kw ? `<span class="hk">${kw}</span>` : `<span class="hf">${fn}</span>`);
  return h + (cm ? `  <span class="hc"># ${esc(cm)}</span>` : "");
};
function btRow(cls, html) {
  const box = $("#btlines"); if (!box) return null;
  $(".bt-cur", box)?.remove();
  const d = document.createElement("div"); d.className = cls; if (html != null) d.innerHTML = html;
  box.appendChild(d);
  while (box.childElementCount > 70) box.firstElementChild.remove();
  return d;
}
const btCursor = (d) => d && d.insertAdjacentHTML("beforeend", '<i class="bt-cur"></i>');
// one job per filing, written as the code the agent runs and what it prints
function btJob(e) {
  const t = e.ticker, ai = e.ai, o = e.owners?.[0], L = [];
  L.push(["c", `filing = edgar.form4("${t}")  # filed ${e.filing_date}`]);
  L.push(["o", `${esc(title(o?.name || "insider"))} bought ${btSpan("w", money(e.value))} at $${e.avg_price != null ? (+e.avg_price).toFixed(2) : "–"}${e.pct_own_increase != null ? " · stake " + btSpan("g", "+" + Math.round(e.pct_own_increase) + "%") : ""}`]);
  L.push(["c", "ctx = enrich(filing)"]);
  L.push(["o", `${esc(cname(e.issuer))} · cap ${money(e.market_cap)} · 20d ${btSpan(e.ret_20d < 0 ? "r" : "g", pct(e.ret_20d))} · ${pct(e.pct_from_52w_high, 0)} vs 52w high`]);
  const ex = [(e.n_insiders_30d || 0) > 1 && `${e.n_insiders_30d} insiders buying in 30 days`, bbOf(t) && "buyback announced"].filter(Boolean);
  if (ex.length) L.push(["o", ex.join(" · ")]);
  if (!ai) { L.push(["o", btSpan("hc", "not scored yet")], ["gap"]); return L; }
  const rd = ai.readings?.length ? ai.readings : [ai.score];
  L.push(["c", `score = claude.read(filing, ctx, n=${rd.length})`]);
  rd.forEach((r, j) => L.push(["r", `reading ${j + 1}`, r]));
  const ty = TYPES[ai.type_achat];
  L.push(["o", `${rd.length > 1 ? "median" : "score"} ${btSpan(ai.score >= 65 ? "r" : "y", ai.score)}${ty ? " · " + esc(ty.toLowerCase()) : ""}${ai.risque_dilution ? " · dilution " + esc(DIL[ai.risque_dilution] || ai.risque_dilution) : ""}`]);
  if (ai.these) L.push(["o", btSpan("q", "“" + ai.these.split(/(?<=\.)\s/)[0] + "”")]);
  (ai.signaux_positifs || []).slice(0, 2).forEach((x) => L.push(["o", btSpan("g", "+ ") + esc(x)]));
  (ai.signaux_negatifs || []).slice(0, 1).forEach((x) => L.push(["o", btSpan("r", "− ") + esc(x)]));
  L.push(["c", "verdict(score)"]);
  const sc = ai.score;
  L.push(["o", sc >= 65 ? `${btTk(t)} ${btSpan("r", sc + " · ALERT, passes 65")}` : sc >= 55 ? `${btTk(t)} ${sc} · close to the line, watching` : `${btTk(t)} ${sc} · pass`]);
  L.push(["gap"]);
  return L;
}
function btQueue() {
  const ev = [...S.ev].sort((a, b) => ((b.scored_at || b.filing_date) > (a.scored_at || a.filing_date) ? 1 : -1)).slice(0, 40);
  const st = S.st, lr = st?.last_run, q = [];
  ev.forEach((e, k) => {
    q.push(...btJob(e));
    if (k % 6 === 5 && lr) q.push(["c", "sync()"], ["o", `universe ${lr.universe_size?.toLocaleString("en-US")} small caps · ${st.events_ai_scored} filings scored`], ["gap"]);
  });
  q.push(["c", "await next_run()"], ["o", btSpan("hc", "waiting for new Form 4 filings…"), 2600], ["gap"]);
  return q;
}
function btType(d, code, then) {
  const tx = document.createElement("span"); d.append(tx); btCursor(d);
  let n = 0;
  const tick = () => {
    n = Math.min(code.length, n + 2 + (Math.random() < 0.3 ? 1 : 0));
    tx.textContent = code.slice(0, n);
    if (n < code.length) BT.timer = setTimeout(tick, 16 + Math.random() * 22);
    else { BT.done = null; d.innerHTML = btHL(code); btCursor(d); then(); }
  };
  BT.done = () => { BT.done = null; d.innerHTML = btHL(code); };
  BT.timer = setTimeout(tick, 60);
}
function btStep() {
  BT.timer = 0;
  if (!BT.on) return;
  const it = BT.urgent.length ? BT.urgent.shift() : BT.q.length ? BT.q[BT.i++ % BT.q.length] : null;
  if (!it) return;
  const [k, a, b] = it;
  if (k === "gap") { btRow("gap"); return btNext(120); }
  if (k === "c") return btType(btRow("c"), a, () => btNext(160 + Math.random() * 140));
  if (k === "r") {
    // a reading "thinks" for a moment, then shows its score
    const d = btRow("o", `${esc(a)} `), tail = document.createElement("span"); tail.className = "hc"; d.append(tail);
    const sp = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏"; let f = 0;
    const spin = setInterval(() => { tail.textContent = sp[f++ % sp.length]; }, 70);
    const done = () => { clearInterval(spin); BT.done = null; tail.className = b >= 65 ? "r" : "y"; tail.textContent = "→ " + b; };
    BT.done = done;
    BT.timer = setTimeout(() => { done(); btNext(); }, 480 + Math.random() * 420);
    return;
  }
  btCursor(btRow("o", a)); btNext(b ?? null);
}
function btNext(ms) { if (BT.on) BT.timer = setTimeout(btStep, ms ?? 60 + Math.random() * 120); }
function btStatus() {
  const el = $("#btclock"); if (el) el.textContent = "live · " + hhmm();
  const nx = $("#btnext"), st = S.st; if (!nx || !st?.updated) return;
  const left = new Date(st.updated).getTime() + RUN_EVERY - Date.now();
  nx.textContent = left > 0 ? `next run in ${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, "0")}` : "run in progress";
}
// the wordmark decodes itself, letter by letter
function btName() {
  const el = $("#btname"); if (!el) return;
  const W = "MERIDIAN", G = "▚▞░▒▓<>/\\|=+*#", t0 = performance.now();
  const f = () => {
    const k = Math.floor((performance.now() - t0) / 75);
    el.textContent = [...W].map((c, i) => (i < k - 3 ? c : G[(Math.random() * G.length) | 0])).join("");
    if (k - 3 < W.length) setTimeout(f, 45); else el.innerHTML = W + '<i>_</i>';
  };
  f();
}
// the four doors, each with a live line from its own view
async function bootData() {
  const st = S.st, lr = st?.last_run, cos = Object.values(S.co || {});
  const ai = S.ev.find((e) => e.ai)?.ai;
  $("#btsub").innerHTML = `insider-buying agent · <b>${esc(ai?.model || "claude")}</b> · <b>${lr?.universe_size ? lr.universe_size.toLocaleString("en-US") : "–"}</b> US small caps · updated <b>${st?.updated ? new Date(st.updated).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : "–"}</b>`;
  const top = cos.filter((c) => c.isLive).sort((a, b) => b.top.ai.score - a.top.ai.score);
  const hot = top.filter((c) => c.top.ai.score >= 65).length, close = top.filter((c) => c.top.ai.score >= 55 && c.top.ai.score < 65).length;
  const tr = tLoad(), open = tr.filter((x) => !x.sold), nxt = open.map((x) => [x.t, sellDay(x.date)]).sort((a, b) => (a[1] > b[1] ? 1 : -1))[0];
  const P = {
    map: `<span class="w">${cos.length}</span> companies · ${S.ev.length} filings`,
    signals: `<span class="${hot ? "r" : "w"}">${hot} at 65+</span> · ${close} close · ${top.slice(0, 2).map((c) => esc(c.ticker)).join(", ")}`,
    trades: tr.length ? `<span class="w">${open.length}</span> open${nxt ? ` · sell ${esc(nxt[0])} ${fdate(nxt[1])}` : ""}` : "no trade logged yet",
    research: `${RM.length} methods${S.rsR ? ` · protocol v${esc(S.rsR.protocol.version)}` : ""}`,
  };
  $$("#btch .bt-c").forEach((b) => ($("p", b).innerHTML = P[b.dataset.v]));
  const first = !BT.q.length;
  BT.q = btQueue();
  if (first && BT.on) {
    clearTimeout(BT.timer); BT.done?.();
    BT.urgent = [["c", "import meridian"], ["o", `${S.ev.length} filings · ${cos.length} companies · ${(S.mk?.assets || []).slice(0, 3).map((a) => `${esc(a.symbol)} ${btSpan(a.d1 < 0 ? "r" : "g", pct(a.d1))}`).join(" · ")}`], ["gap"], ...BT.urgent];
    btNext(300);
  }
  const R = await rsGet(), h = R?.samples?.history?.net21;
  if (R && h) $('#btch [data-v="research"] p').innerHTML = `${RM.length} methods · <span class="w">${h.n_known.toLocaleString("en-US")}</span> past buys tested`;
}
function btSel(i) { BT.sel = (i + BTV.length) % BTV.length; $$("#btch .bt-c").forEach((b, k) => b.classList.toggle("on", k === BT.sel)); }
function bootOpen(v, tk) {
  if (!BT.on) return;
  BT.on = false; clearTimeout(BT.timer); BT.done?.(); clearInterval(BT.clock); $("#btin")?.blur();
  if (S.view !== v) { S.view = v; if (S.loaded) { render(); const w = $("#view"); w.classList.remove("enter"); void w.offsetWidth; w.classList.add("enter"); } }
  if (tk && S.co?.[tk]) setTimeout(() => openCompany(tk), 120);
  const b = $("#boot"); b.classList.add("out"); setTimeout(() => { if (!BT.on) b.hidden = true; }, 300);
}
function bootShow() {
  if (BT.on) return;
  if ($(".chart")) $(".chart")._close(); if ($(".cn2")) unfocus(); closePanel();
  const b = $("#boot"); b.hidden = false; b.classList.add("pre"); b.classList.remove("out");
  void b.offsetWidth; b.classList.remove("pre");
  BT.on = true; btSel(BTV.indexOf(S.view)); btStatus(); BT.clock = setInterval(btStatus, 1000); btName();
  if (S.loaded) { bootData(); btNext(250); }
}
// typed commands: a view, its number, a ticker (the agent re-reads it), help, clear
function btCommand(raw) {
  const c = raw.trim(), lc = c.toLowerCase(); if (!c) return;
  clearTimeout(BT.timer); BT.done?.();
  const v = BTV.find((x) => x === lc || x.startsWith(lc) && lc.length > 1) || BTV[+lc - 1];
  btRow("c", btHL(c));
  if (v) { btRow("o", `opening ${v}…`); setTimeout(() => bootOpen(v), 250); return; }
  if (lc === "clear") { $("#btlines").innerHTML = ""; }
  else if (lc === "help") BT.urgent.unshift(["o", `${BTV.map((v) => btSpan("w", v)).join(" · ")}  open a view (or 1–${BTV.length})`], ["o", `${btSpan("w", "<ticker>")}  the agent reads that company again, e.g. ${btTk(Object.keys(S.co || {})[0] || "CTEV")}`], ["o", `${btSpan("w", "clear")}  empty the screen`], ["gap"]);
  else {
    const t = c.toUpperCase(), co = S.co?.[t];
    if (co) BT.urgent.unshift(...btJob(co.top));
    else BT.urgent.unshift(["o", btSpan("r", `command not found: ${c}`) + btSpan("hc", "  (try help)")], ["gap"]);
  }
  btNext(120);
}
(function bootInit() {
  const b = $("#boot"); if (!b) return;
  $$("#btch .bt-c").forEach((x, k) => { x.onclick = () => { btSel(k); bootOpen(x.dataset.v); }; x.onmouseenter = () => btSel(k); });
  $("#btlines").addEventListener("click", (e) => { const t = e.target.closest(".tk"); if (t) bootOpen("signals", t.dataset.t); });
  $("#btcmd").onsubmit = (e) => { e.preventDefault(); const i = $("#btin"); btCommand(i.value); i.value = ""; };
  $(".rmark")?.addEventListener("click", bootShow);
  $("#home")?.addEventListener("click", bootShow);
  document.addEventListener("keydown", (e) => {
    if (!BT.on || document.activeElement === $("#btin")) return;
    if (/^[1-9]$/.test(e.key) && +e.key <= BTV.length) bootOpen(BTV[+e.key - 1]);
    else if (e.key === "ArrowDown" || e.key === "ArrowRight" || e.key === "j") btSel(BT.sel + 1);
    else if (e.key === "ArrowUp" || e.key === "ArrowLeft" || e.key === "k") btSel(BT.sel - 1);
    else if (e.key === "Enter") bootOpen(BTV[BT.sel]);
    else if (e.key.length === 1 && /[a-z]/i.test(e.key) && !e.metaKey && !e.ctrlKey) $("#btin").focus();
  });
  let resume = null; try { resume = sessionStorage.getItem("meridian.resume"); sessionStorage.removeItem("meridian.resume"); } catch {}
  if (resume && BTV.includes(resume)) { S.view = resume; BT.on = false; b.hidden = true; return; }
  btName();
  btCursor(btRow("o", btSpan("hc", "connecting to the data feed…")));
  btStatus(); BT.clock = setInterval(btStatus, 1000);
})();
setTimeout(stayCurrent, 4000);
load();
