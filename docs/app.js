"use strict";
/* INSIDER — front-end.
   Data (all real, written by the pipeline): data/events.json (Form 4 open-market buys + AI scores),
   data/stats.json (live research test), data/markets.json (daily closes, unusual volume, paper book). */
const S = { ev: [], st: null, mk: null, view: "network", act: { f: "all" }, net: { f: "all", brief: null }, booted: false };
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const f1 = (x) => Math.round(x * 10) / 10;
const EM = "#00D6A0", CY = "#38C6E4", SAGE = "#8BADA5";
const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
const money = (v) => v == null ? "–" : v >= 1e9 ? "$" + (v / 1e9).toFixed(2) + "B" : v >= 1e6 ? "$" + (v / 1e6).toFixed(1) + "M" : v >= 1e3 ? "$" + Math.round(v / 1e3) + "k" : "$" + Math.round(v);
const pct = (v, d = 1) => v == null ? "–" : (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v * 100).toFixed(d) + "%";
const num = (v) => v == null ? "–" : v.toLocaleString("en-US", { maximumFractionDigits: v >= 1000 ? 0 : 2, minimumFractionDigits: v >= 1000 ? 0 : 2 });
const cls = (v) => v == null ? "mut" : v > 0 ? "pos" : v < 0 ? "neg" : "";
const fdate = (d) => d ? new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "–";
const tier = (e) => !e || !e.ai ? "n" : e.ai.score >= 65 ? "s" : e.ai.score >= 45 ? "m" : "w";
const title = (s) => String(s || "").toLowerCase().replace(/(^|[\s\-'.])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
const TYPES = { opportuniste: "Opportunistic", routine: "Routine", symbolique: "Token purchase", lie_a_une_emission: "Tied to an offering", fonds_10pct: "10% holder / fund", incertain: "Unclear" };
const DIL = { faible: "Low", moyen: "Medium", eleve: "High", inconnu: "Unknown" };
const sectName = (s) => (!s || s === "Autres" ? "Other" : s);
const cname = (s) => title(String(s || "").replace(/,?\s+(class [a-z] )?(common|ordinary) (stock|shares)\b.*$/i, "").replace(/\s+(new|\(the\))$/i, ""));
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

const IC = {
  overview: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  network: '<circle cx="12" cy="12" r="2.5"/><circle cx="5" cy="6" r="1.8"/><circle cx="19" cy="5" r="1.8"/><circle cx="18" cy="18" r="1.8"/><circle cx="5" cy="18" r="1.8"/><path d="M6.6 7.1 10 10.4M17.6 6.2 13.9 10.5M16.6 16.8 13.8 13.7M6.6 16.8 10 13.6"/>',
  markets: '<path d="M3 17 9 11l4 4 8-8"/><path d="M15 7h6v6"/>',
  activity: '<path d="M4 7h16M4 12h10M4 17h7"/><circle cx="18" cy="16" r="3"/>',
  ai: '<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/><circle cx="12" cy="12" r="3.2"/>',
  portfolio: '<path d="M12 3a9 9 0 1 0 9 9h-9z"/><path d="M15 3.5A9 9 0 0 1 20.5 9H15z"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>', plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>',
  fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', ext: '<path d="M7 17 17 7M8 7h9v9"/>', arrow: '<path d="m9 6 6 6-6 6"/>',
  chev: '<path d="m6 9 6 6 6-6"/>',
};
const ic = (k, s = 18, w = 1.6) => `<svg aria-hidden="true" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${IC[k]}</svg>`;
const MARK = (s = 26) => `<svg aria-hidden="true" width="${s}" height="${s}" viewBox="0 0 32 32"><rect x=".5" y=".5" width="31" height="31" rx="8" fill="#0E1516" stroke="rgba(139,173,165,.25)"/><path d="M8 21.5 13.5 15l4 3.5L23 10.5" fill="none" stroke="#F1F5F3" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="8" cy="21.5" r="1.8" fill="#F1F5F3"/><circle cx="13.5" cy="15" r="1.5" fill="#F1F5F3"/><circle cx="17.5" cy="18.5" r="1.5" fill="#F1F5F3"/><circle cx="23" cy="10.5" r="4.6" fill="rgba(0,214,160,.18)"/><circle cx="23" cy="10.5" r="2.7" fill="#00D6A0"/></svg>`;
function spark(vals, w = 200, h = 38, col) {
  if (!vals || vals.length < 2) return "";
  const mn = Math.min(...vals), mx = Math.max(...vals), k = mx - mn || 1;
  const pts = vals.map((v, i) => [(i / (vals.length - 1)) * w, h - 3 - ((v - mn) / k) * (h - 6)]);
  const d = pts.map((p, i) => (i ? "L" : "M") + f1(p[0]) + " " + f1(p[1])).join("");
  const c = col || (vals[vals.length - 1] >= vals[0] ? EM : "#F2766B");
  const id = "g" + Math.random().toString(36).slice(2, 8);
  const L = pts[pts.length - 1];
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" class="spk"><defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${c}" stop-opacity=".2"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></linearGradient></defs><path d="${d}L${w} ${h}L0 ${h}Z" fill="url(#${id})"/><path class="ln" pathLength="1" d="${d}" fill="none" stroke="${c}" stroke-width="1.4" vector-effect="non-scaling-stroke"/><circle cx="${f1(L[0])}" cy="${f1(L[1])}" r="2" fill="${c}" vector-effect="non-scaling-stroke"/></svg>`;
}
const scBox = (e) => `<div class="sc ${tier(e)}">${e && e.ai ? e.ai.score : "…"}</div>`;

/* count-up for headline figures: <b data-n="46" data-f="int|money|pct"> */
function countUp(root = document) {
  $$("[data-n]", root).forEach((el) => {
    const v = +el.dataset.n, f = el.dataset.f || "int";
    const fmt = (x) => (f === "money" ? money(x) : f === "pct" ? pct(x, 2) : Math.round(x).toLocaleString("en-US"));
    if (RM || !isFinite(v) || v === 0) { el.textContent = fmt(v); return; }
    const t0 = performance.now(), D = 900;
    const step = (t) => { const k = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - k, 3); el.textContent = fmt(v * e); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
}

/* ---------- data ---------- */
async function load() {
  shell();
  const get = (u) => fetch(u, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const [e, s, m] = await Promise.all([get("data/events.json"), get("data/stats.json"), get("data/markets.json")]);
  S.ev = Array.isArray(e) ? e : []; S.st = s; S.mk = m;
  buildIndex();
  render();
  const boot = $("#boot");
  if (boot) { boot.classList.add("out"); setTimeout(() => boot.remove(), 700); }
}
function buildIndex() {
  const C = {};
  for (const e of S.ev) {
    e.owners = e.owners || [];
    const c = (C[e.ticker] ||= { ticker: e.ticker, issuer: e.issuer, sector: sectName(e.sector_broad), industry: e.sector, mcap: e.market_cap, events: [], insiders: new Set(), value: 0, best: null });
    c.events.push(e); c.value += e.value || 0;
    e.owners.forEach((o) => c.insiders.add(o.name));
    if (e.ai && (!c.best || e.ai.score > c.best.ai.score)) c.best = e;
  }
  Object.values(C).forEach((c) => { c.events.sort((a, b) => (b.filing_date > a.filing_date ? 1 : -1)); c.last = c.events[0]; c.top = c.best || c.last; });
  S.co = C;
  const I = {};
  Object.values(C).forEach((c) => c.insiders.forEach((n) => (I[n] ||= { name: n, cos: [] }).cos.push(c.ticker)));
  S.ins = I;
}

/* ---------- shell ---------- */
const NAV = [["network", "Insider Network"], ["overview", "Overview"], ["markets", "Markets"], ["activity", "Insider Activity"], ["ai", "AI Intelligence"], ["portfolio", "Portfolio"]];
const SUBS = { overview: "US small caps · Form 4 · AI", network: "Companies · Insiders · Sectors", markets: "Indices · Sectors · Crypto", activity: "Open-market buys filed with the SEC", ai: "Scoring · Anomalies · Live test", portfolio: "Paper book of strong signals" };
function shell() {
  $("#app").insertAdjacentHTML("beforeend", `<div id="boot"><div class="bm">${MARK(44)}</div><div class="bw">INSIDER</div><div class="bt"><span>Mapping the insider network</span><i></i></div></div>`);
}
function marketState() {
  const et = new Date(new Date().toLocaleString("en-US", { timeZone: "America/New_York" }));
  const d = et.getDay(), m = et.getHours() * 60 + et.getMinutes(), wk = d >= 1 && d <= 5;
  const st = !wk ? ["closed", "Market closed"] : m >= 570 && m < 960 ? ["open", "Market open"] : m >= 240 && m < 570 ? ["pre", "Pre-market"] : m >= 960 && m < 1200 ? ["pre", "After hours"] : ["closed", "Market closed"];
  return { k: st[0], label: st[1], time: et.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) + " ET" };
}
function side() {
  const st = S.st, upd = st?.updated ? new Date(st.updated) : null, fresh = upd && Date.now() - upd < 36e5 * 30;
  const cnt = { activity: S.ev.length, network: Object.keys(S.co || {}).length };
  $("#side").innerHTML = `<div class="brand">${MARK(30)}<div><b>INSIDER</b><small>INTELLIGENCE NETWORK</small></div></div>
    <div class="ngrp">${NAV.map(([k, l]) => `<button class="nv" data-go="${k}" ${S.view === k ? 'aria-current="page"' : ""} title="${l}">${ic(k)}<span>${l}</span>${cnt[k] ? `<em class="ct">${cnt[k]}</em>` : ""}</button>`).join("")}</div>
    <div class="sfill"></div>
    <div class="status"><b><i class="dotl ${fresh ? "" : "off"}"></i>${fresh ? "Live feed" : "Waiting for data"}</b>${upd ? "Updated " + upd.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "No data yet"}<span class="s2">SEC scan every 20 min</span></div>`;
  $$("#side [data-go]").forEach((b) => (b.onclick = () => go(b.dataset.go)));
}
function topbar() {
  const n = NAV.find((x) => x[0] === S.view), ms = marketState();
  $("#top").innerHTML = `<div class="tt"><h1>${n[1]}</h1><div class="sub">${SUBS[S.view]}</div></div><div class="fx"></div>
    <div class="mkt ${ms.k}" title="US regular session, 9:30 AM to 4:00 PM ET"><i></i><span>${ms.label}</span><em>${ms.time}</em></div>
    <div class="search">${ic("search", 15)}<input id="q" type="search" placeholder="Search company, ticker, insider" autocomplete="off" spellcheck="false"><kbd>/</kbd><div class="sres" id="sres" hidden></div></div>`;
  const q = $("#q"), box = $("#sres");
  q.oninput = () => {
    const t = q.value.trim().toLowerCase();
    if (t.length < 2) { box.hidden = true; return; }
    const cos = Object.values(S.co).filter((c) => c.ticker.toLowerCase().includes(t) || c.issuer.toLowerCase().includes(t)).slice(0, 6);
    const ins = Object.values(S.ins).filter((i) => i.name.toLowerCase().includes(t)).slice(0, 5);
    box.innerHTML = (cos.length ? `<div class="sh">Companies</div>` : "") + cos.map((c) => `<button data-c="${esc(c.ticker)}">${scBox(c.top)}<div><div class="tk">${esc(c.ticker)}</div><small>${esc(cname(c.issuer))}</small></div></button>`).join("") +
      (ins.length ? `<div class="sh">Insiders</div>` : "") + ins.map((i) => `<button data-i="${esc(i.name)}"><i class="idot"></i><div><div>${esc(title(i.name))}</div><small>${esc(i.cos.join(" · "))}</small></div></button>`).join("") || '<div class="empty" style="padding:16px">No match</div>';
    box.hidden = false;
    $$("[data-c]", box).forEach((b) => (b.onclick = () => { box.hidden = true; q.value = ""; q.blur(); openCompany(b.dataset.c); }));
    $$("[data-i]", box).forEach((b) => (b.onclick = () => { box.hidden = true; q.value = ""; q.blur(); S.net.focus = "i:" + b.dataset.i; S.net.f = "all"; go("network"); }));
  };
  q.onkeydown = (e) => { if (e.key === "Enter") $("button", box)?.click(); if (e.key === "Escape") q.blur(); };
  q.onblur = () => setTimeout(() => (box.hidden = true), 200);
}
setInterval(() => { const m = $(".mkt"); if (m) { const s = marketState(); m.className = "mkt " + s.k; m.querySelector("span").textContent = s.label; m.querySelector("em").textContent = s.time; } }, 30000);
document.addEventListener("keydown", (e) => {
  const typing = /INPUT|TEXTAREA/.test(document.activeElement?.tagName);
  if ((e.key === "/" && !typing) || (e.key === "k" && (e.metaKey || e.ctrlKey))) { e.preventDefault(); $("#q")?.focus(); }
  if (e.key === "Escape" && !typing) { closePanel(); if (S.view === "network") clearSel(); }
});
function go(v) { if (S.view === v) return; S.view = v; closePanel(); render(); }
function render() {
  side(); topbar();
  ({ overview: vOverview, network: vNetwork, markets: vMarkets, activity: vActivity, ai: vAI, portfolio: vPortfolio })[S.view]();
}
const page = (html) => { $("#view").innerHTML = `<div class="page"><div class="pin">${html}</div></div>`; countUp($("#view")); };
const goto = () => $$("[data-goto]").forEach((b) => (b.onclick = () => go(b.dataset.goto)));
const card = (h, body, extra = "", cl = "") => `<section class="card ${cl}"><header class="ch"><h3>${h}</h3>${extra}</header>${body}</section>`;

/* ---------- overview ---------- */
function kpi(a) {
  if (!a) return `<div class="card kpi"><div class="nm"><span>Market data</span></div><div class="v mut">–</div><div class="d mut">Arrives with the next scan</div></div>`;
  return `<div class="card kpi"><div class="nm"><span>${esc(a.name)}</span><span class="sym">${esc(a.symbol.replace("-USD", "").replace("^", ""))}</span></div>
    <div class="v">${num(a.last)}</div><div class="d"><span class="${cls(a.d1)}">${pct(a.d1, 2)}</span><span class="mut">1D</span><span class="sep"></span><span class="${cls(a.m1)}">${pct(a.m1)}</span><span class="mut">1M</span></div>${spark(a.spark.slice(-60))}</div>`;
}
function evRow(e) {
  const o = e.outcome || {}, res = o.net21 ?? o.net5;
  return `<button class="row" style="grid-template-columns:38px minmax(0,1fr) auto" data-co="${esc(e.ticker)}">${scBox(e)}
    <div class="mn"><div class="l1"><span class="tk">${esc(e.ticker)}</span><span class="co">${esc(cname(e.issuer))}</span></div>
    <div class="co">${esc(title(e.owners[0]?.name))}${e.n_insiders_30d >= 2 ? ` <span class="pos">· ${e.n_insiders_30d} insiders</span>` : ""} · ${fdate(e.filing_date)}</div></div>
    <div class="r">${money(e.value)}<div class="${cls(res)} r2">${res == null ? '<span class="mut">open</span>' : pct(res)}</div></div></button>`;
}
function wireRows(root = document) { $$("[data-co]", root).forEach((b) => (b.onclick = () => openCompany(b.dataset.co))); }

function vOverview() {
  const A = Object.fromEntries((S.mk?.assets || []).map((a) => [a.symbol, a]));
  const recent = S.ev.slice(0, 7);
  const strong = S.ev.filter((e) => tier(e) === "s").sort((a, b) => b.ai.score - a.ai.score);
  const best = strong[0] || S.ev.filter((e) => e.ai).sort((a, b) => b.ai.score - a.ai.score)[0];
  const since = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const trend = Object.values(S.co).map((c) => ({ c, v: c.events.filter((e) => e.filing_date >= since).reduce((s, e) => s + (e.value || 0), 0) })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v).slice(0, 6);
  const tmax = trend[0]?.v || 1;
  const tgt = S.st?.target_events || 3600, h21 = S.st?.horizons?.["21"] || { n: 0 }, h5 = S.st?.horizons?.["5"] || { n: 0 };
  const P = S.mk?.paper, uv = S.mk?.unusual_volume || [];
  page(`
    <div class="grid g4">${["SPY", "QQQ", "IWM", "BTC-USD"].map((k) => kpi(A[k])).join("")}</div>
    <div class="grid g21">
      ${card("Recent insider buying", `<div class="rows">${recent.map(evRow).join("") || '<div class="empty">The first buys appear after the next scan.</div>'}</div>`, `<button class="act" data-goto="activity">View all ${ic("arrow", 13)}</button>`)}
      <div class="stack">
        ${card("AI insight", best ? `<div class="insight"><b class="mono">${esc(best.ticker)}</b><span class="dotsep"></span>${esc(best.ai.these)}</div><button class="lnk" data-co="${esc(best.ticker)}">Open company file ${ic("arrow", 14)}</button>` : '<div class="empty">Waiting for the first scores.</div>', best ? `<span class="pill">AI ${best.ai.score}</span>` : "", "glow")}
        ${card("Signals", `<div class="kvs"><div class="kv"><span>Buys tracked</span><b data-n="${S.ev.length}">0</b></div><div class="kv"><span>Strong (AI ≥ 65)</span><b class="pos" data-n="${strong.length}">0</b></div>
          <div class="kv"><span>Universe</span><b>${S.st?.last_run?.universe_size ?? "–"}</b></div><div class="kv"><span>AI-scored</span><b data-n="${S.st?.events_ai_scored ?? 0}">0</b></div></div>`)}
      </div>
    </div>
    <div class="grid g3">
      ${card("Trending companies", trend.map(({ c, v }) => `<button class="row tr" data-co="${esc(c.ticker)}"><span class="tk">${esc(c.ticker)}</span><div class="bar"><i style="width:${(v / tmax) * 100}%;opacity:${0.4 + (0.6 * v) / tmax}"></i></div><span class="r">${money(v)}</span></button>`).join("") || '<div class="empty">–</div>', '<span class="lbl">Insider $ · 30D</span>')}
      ${card("Unusual volume", uv.length ? uv.slice(0, 6).map((u) => `<button class="row tr" data-co="${esc(u.ticker)}"><span class="tk">${esc(u.ticker)}</span><span class="co">${esc(cname(u.issuer))}</span><span class="r"><span class="pos">${u.ratio}×</span> <span class="${cls(u.d1)}">${pct(u.d1)}</span></span></button>`).join("") : `<div class="empty">${S.mk ? "No abnormal volume on tracked names today." : "Available after the next scan."}</div>`, '<span class="lbl">≥ 2× 20D avg</span>')}
      ${card("AI vs simple rule", `<div class="lbl">Matured buys at 21 days</div>
        <div class="big"><b class="mono" data-n="${h21.n}">0</b><span class="mut mono">/ ${tgt.toLocaleString("en-US")}</span></div>
        <div class="bar"><i style="width:${Math.max(1, (h21.n / tgt) * 100)}%"></i></div>
        <div class="kvs" style="margin-top:16px"><div class="kv"><span>AI spread · 5D</span><b class="${cls(h5.ai?.terciles?.spread)}">${pct(h5.ai?.terciles?.spread, 2)}</b></div><div class="kv"><span>Rule spread · 5D</span><b class="${cls(h5.baseline?.terciles?.spread)}">${pct(h5.baseline?.terciles?.spread, 2)}</b></div>
        ${P?.n ? `<div class="kv"><span>Paper book</span><b class="${cls(P.avg_ret)}">${pct(P.avg_ret, 2)}</b></div><div class="kv"><span>IWM, same dates</span><b class="${cls(P.avg_bench)}">${pct(P.avg_bench, 2)}</b></div>` : ""}</div>`, `<button class="act" data-goto="ai">Details ${ic("arrow", 13)}</button>`)}
    </div>
    <p class="note">Research signals only, not financial advice. Sources: SEC Form 4 via Finnhub, Yahoo Finance daily closes, scoring by Claude.</p>`);
  wireRows($("#view")); goto();
}

/* ---------- network ---------- */
function vNetwork() {
  const wide = $("#view").clientWidth > 980;
  if (S.net.brief == null) S.net.brief = wide;
  $("#view").innerHTML = `<div class="net" id="net"><div class="bgdots"></div><div class="vig"></div><svg id="nsvg"><defs>
      <filter id="glow" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
      <radialGradient id="cg"><stop offset="0" stop-color="#00D6A0" stop-opacity=".3"/><stop offset="1" stop-color="#00D6A0" stop-opacity="0"/></radialGradient>
      <radialGradient id="sg"><stop offset="0" stop-color="#8BADA5" stop-opacity=".09"/><stop offset="1" stop-color="#8BADA5" stop-opacity="0"/></radialGradient></defs><g id="world"></g></svg>
    <aside class="brief${S.net.brief ? "" : " min"}" id="brief"></aside>
    <div class="nfil" id="nfil"></div><div class="nstat" id="nstat"></div>
    <div class="ntools"><button id="zi" aria-label="Zoom in">${ic("plus", 16)}</button><span id="zl" class="zl">100%</span><button id="zo" aria-label="Zoom out">${ic("minus", 16)}</button><button id="zf" aria-label="Fit to screen">${ic("fit", 16)}</button></div></div>`;
  const F = S.net.f;
  const since = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
  let cos = Object.values(S.co).filter((c) => c.last.filing_date >= since);
  if (!cos.length) cos = Object.values(S.co);
  const all = cos;
  if (F === "strong") cos = cos.filter((c) => c.best && c.best.ai.score >= 65);
  if (F === "cluster") cos = cos.filter((c) => c.insiders.size >= 2);
  cos = cos.sort((a, b) => (b.top.ai?.score ?? 0) - (a.top.ai?.score ?? 0)).slice(0, 140);
  const chips = [["all", "Full network", all.length], ["strong", "Strong signals", all.filter((c) => c.best && c.best.ai.score >= 65).length], ["cluster", "Cluster buys", all.filter((c) => c.insiders.size >= 2).length]];
  $("#nfil").innerHTML = chips.map(([k, l, n]) => `<button class="chip" data-nf="${k}" aria-pressed="${F === k}">${l}<span>${n}</span></button>`).join("");
  $$("[data-nf]").forEach((b) => (b.onclick = () => { S.net.f = b.dataset.nf; S.net.focus = null; closePanel(); vNetwork(); }));
  brief(cos);
  if (!cos.length) { $("#net").insertAdjacentHTML("beforeend", '<div class="empty nempty"><div><b>The network builds itself scan after scan.</b><br>New Form 4 buys are pulled from the SEC every 20 minutes during market hours.</div></div>'); return; }

  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const N = [], E = [], idx = {};
  const add = (n) => { idx[n.id] = N.length; N.push(Object.assign({ vx: 0, vy: 0 }, n)); };
  const sectors = [...new Set(cos.map((c) => c.sector))].sort((a, b) => cos.filter((c) => c.sector === b).length - cos.filter((c) => c.sector === a).length);
  const R0 = 120 + Math.sqrt(cos.length) * 21;
  add({ id: "hub", t: "hub", label: "INSIDER", x: 0, y: 0, fixed: true, r: 26 });
  sectors.forEach((s, i) => { const a = -Math.PI / 2 + (i / sectors.length) * Math.PI * 2; add({ id: "s:" + s, t: "sct", label: s, x: R0 * Math.cos(a), y: R0 * Math.sin(a), fixed: true, r: 20, n: cos.filter((c) => c.sector === s).length }); E.push({ a: "hub", b: "s:" + s, k: "spoke", len: R0 }); });
  cos.forEach((c) => {
    const s = N[idx["s:" + c.sector]], a = rnd() * 6.28;
    const r = Math.max(6, Math.min(16, 4 + Math.sqrt(c.value) / 70));
    add({ id: "c:" + c.ticker, t: "co", label: c.ticker, x: s.x * 1.4 + Math.cos(a) * 30, y: s.y * 1.4 + Math.sin(a) * 30, ax: s.x * 1.42, ay: s.y * 1.42, r, c });
    E.push({ a: "s:" + c.sector, b: "c:" + c.ticker, k: "sec", len: 62 + r * 2.5 });
  });
  const insUse = {};
  cos.forEach((c) => c.insiders.forEach((n) => (insUse[n] ||= []).push(c.ticker)));
  Object.entries(insUse).forEach(([n, ts]) => {
    const c0 = N[idx["c:" + ts[0]]], a = rnd() * 6.28;
    add({ id: "i:" + n, t: "ins", label: title(n), x: c0.x + Math.cos(a) * 36, y: c0.y + Math.sin(a) * 36, r: ts.length > 1 ? 4.5 : 3, multi: ts.length > 1 });
    ts.forEach((t) => E.push({ a: "i:" + n, b: "c:" + t, k: "ins", len: 30 + rnd() * 12, hot: (S.co[t].best?.ai.score ?? 0) >= 65 }));
  });
  const n = N.length;
  for (let it = 0; it < 240; it++) {
    const alpha = 1 - it / 240;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const p = N[i], q = N[j]; let dx = q.x - p.x, dy = q.y - p.y; const d2 = dx * dx + dy * dy + 0.01;
      if (d2 > 60000) continue;
      const rr = p.r + q.r + 12; const f = (p.t === "ins" && q.t === "ins" ? 220 : 800) / d2 + (d2 < rr * rr ? 0.8 : 0);
      const d = Math.sqrt(d2); dx /= d; dy /= d;
      p.vx -= dx * f; p.vy -= dy * f; q.vx += dx * f; q.vy += dy * f;
    }
    for (const e of E) {
      const p = N[idx[e.a]], q = N[idx[e.b]]; let dx = q.x - p.x, dy = q.y - p.y; const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const f = (d - e.len) * 0.05; dx /= d; dy /= d;
      if (!p.fixed) { p.vx += dx * f; p.vy += dy * f; } if (!q.fixed) { q.vx -= dx * f; q.vy -= dy * f; }
    }
    for (const p of N) { if (p.fixed) continue; if (p.t === "co") { p.vx += (p.ax - p.x) * 0.02; p.vy += (p.ay - p.y) * 0.02; } const sp = Math.hypot(p.vx, p.vy), k = Math.min(12, sp) / (sp || 1); p.x += p.vx * k * alpha; p.y += p.vy * k * alpha; p.vx *= 0.5; p.vy *= 0.5; }
  }
  S.graph = { N, E, idx };
  const R = Math.max(...N.map((p) => Math.hypot(p.x, p.y))) || 1;
  const delay = (p) => (RM ? 0 : Math.round(120 + (Math.hypot(p.x, p.y) / R) * 700));
  const curve = (p, q, bend) => { const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2, dx = q.x - p.x, dy = q.y - p.y; return `M${f1(p.x)} ${f1(p.y)}Q${f1(mx - dy * bend)} ${f1(my + dx * bend)} ${f1(q.x)} ${f1(q.y)}`; };
  let g = "", parts = "", np = 0, lab = "";
  E.forEach((e, k) => {
    const p = N[idx[e.a]], q = N[idx[e.b]], d = curve(p, q, e.k === "spoke" ? 0 : e.k === "sec" ? 0.1 : 0.2);
    g += `<path class="edge${e.k === "sec" ? " sec" : e.k === "spoke" ? " spoke" : ""}${e.hot ? " hot" : ""}" data-e="${k}" d="${d}" style="animation-delay:${delay(q) + 200}ms"/>`;
    if (e.hot && !RM && np < 36) { np++; const dur = (2.6 + rnd() * 1.8).toFixed(2); parts += `<circle class="pt" r="1.7"><animateMotion dur="${dur}s" begin="${(1.2 + rnd() * 2).toFixed(2)}s" repeatCount="indefinite" path="${d}" keyPoints="0;1" keyTimes="0;1" calcMode="linear"/></circle>`; }
  });
  g += `<g class="parts">${parts}</g>`;
  N.forEach((p) => {
    const X = f1(p.x), Y = f1(p.y), dl = `style="animation-delay:${delay(p)}ms"`;
    if (p.t === "hub") {
      g += `<g class="hub" style="animation-delay:0ms"><circle cx="0" cy="0" r="${R0 * 0.62}" fill="none" stroke="rgba(139,173,165,.07)"/><circle class="orb" cx="0" cy="0" r="${R0 * 0.38}" fill="none" stroke="rgba(0,214,160,.16)" stroke-dasharray="1 7"/><circle cx="0" cy="0" r="46" fill="url(#cg)" opacity=".6"/><circle cx="0" cy="0" r="22" fill="#0B1112" stroke="rgba(0,214,160,.5)" stroke-width="1.2"/><circle class="halo" cx="0" cy="0" r="22" fill="none" stroke="${EM}" stroke-width=".8"/><path d="M-9 4.5-3.5-1.5.5 2 6-6" fill="none" stroke="#F1F5F3" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="6" cy="-6" r="2.4" fill="${EM}"/><text x="0" y="42" text-anchor="middle" class="ht1">FORM 4 · US SMALL CAPS</text></g>`;
    } else if (p.t === "sct") {
      { const L = Math.hypot(p.x, p.y) || 1, ux = p.x / L, uy = p.y / L, d = p.r + 20; p.lx = p.x - ux * d; p.ly = p.y - uy * d + (uy < -0.3 ? 8 : uy > 0.3 ? -6 : 2); }
      g += `<g class="nd sct" data-n="${esc(p.id)}" ${dl}><circle cx="${X}" cy="${Y}" r="64" fill="url(#sg)"/><circle class="orb" cx="${X}" cy="${Y}" r="${p.r + 11}" fill="none" stroke="rgba(139,173,165,.22)" stroke-dasharray="1.5 5"/><circle cx="${X}" cy="${Y}" r="${p.r}" fill="#0E1516" stroke="rgba(139,173,165,.45)" stroke-width="1.1"/><circle cx="${X}" cy="${Y}" r="2.6" fill="${SAGE}"/></g>`;
      lab += `<g class="slab" data-for="${esc(p.id)}"><text x="${f1(p.lx)}" y="${f1(p.ly)}" text-anchor="middle">${esc(p.label)}</text><text class="sn" x="${f1(p.lx)}" y="${f1(p.ly + 13)}" text-anchor="middle">${plural(p.n, "company").replace("companys", "companies")}</text></g>`;
    } else if (p.t === "co") {
      const t = tier(p.c.top), col = t === "s" ? EM : t === "m" ? "#F1F5F3" : t === "w" ? SAGE : "#5E7772";
      g += `<g class="nd co ${t}" data-n="${esc(p.id)}" ${dl}>${t === "s" ? `<circle cx="${X}" cy="${Y}" r="${f1(p.r * 2.6)}" fill="url(#cg)"/><circle class="halo" cx="${X}" cy="${Y}" r="${f1(p.r)}" fill="none" stroke="${EM}" stroke-width="1"/>` : ""}
        <circle cx="${X}" cy="${Y}" r="${f1(p.r)}" fill="${t === "s" ? "rgba(0,214,160,.14)" : "#0E1516"}" stroke="${col}" stroke-width="${t === "s" ? 1.6 : 1.1}"${t === "n" ? ' stroke-dasharray="2 2"' : ""}${t === "s" ? ' filter="url(#glow)"' : ""}/>
        <circle cx="${X}" cy="${Y}" r="${f1(Math.max(1.8, p.r * 0.32))}" fill="${col}"/>
        <text x="${X}" y="${f1(p.y - p.r - 6)}" text-anchor="middle">${esc(p.label)}</text></g>`;
    } else {
      g += `<g class="nd ins${p.multi ? " multi" : ""}" data-n="${esc(p.id)}" ${dl}><circle cx="${X}" cy="${Y}" r="10" fill="transparent"/><circle cx="${X}" cy="${Y}" r="${p.r}" fill="${p.multi ? CY : "#4E6964"}"${p.multi ? ' filter="url(#glow)"' : ""}/><text class="il" x="${f1(p.x + 7)}" y="${f1(p.y + 3.5)}">${esc(p.label)}</text></g>`;
    }
  });
  $("#world").innerHTML = g + lab;
  if (!S.booted) { S.booted = true; } else $("#net").classList.add("quick");
  const nIns = N.filter((p) => p.t === "ins").length, nMulti = N.filter((p) => p.multi).length;
  $("#nstat").innerHTML = `<span><i class="lg s"></i>Strong signal</span><span><i class="lg c"></i>Company</span><span><i class="lg i"></i>Insider</span><span><i class="lg m"></i>Buys in several companies</span><span class="cnt">${cos.length} companies · ${nIns} insiders${nMulti ? " · " + nMulti + " cross-links" : ""}</span>`;
  netInteract();
  if (S.net.focus) { const f = S.net.focus; S.net.focus = null; setTimeout(() => selectNode(f, true), 60); }
}
function brief(cos) {
  const el = $("#brief"); if (!el) return;
  const nIns = new Set(cos.flatMap((c) => [...c.insiders])).size;
  const strong = cos.filter((c) => c.best && c.best.ai.score >= 65).sort((a, b) => b.best.ai.score - a.best.ai.score);
  const val = cos.reduce((s, c) => s + c.value, 0);
  const upd = S.st?.updated ? new Date(S.st.updated) : null;
  el.innerHTML = `<div class="bh"><span class="live"><i class="dotl"></i>Live</span><span class="lbl">Last 60 days</span><button class="btog" id="btog" aria-label="Collapse summary">${ic("chev", 16)}</button></div>
    <h2>Insiders putting their own money in.</h2>
    <div class="bstats"><div><b data-n="${cos.length}">0</b><span>Companies</span></div><div><b data-n="${nIns}">0</b><span>Insiders</span></div><div><b class="pos" data-n="${strong.length}">0</b><span>Strong</span></div></div>
    <div class="bval"><span>Capital committed</span><b data-n="${val}" data-f="money">$0</b></div>
    <div class="blist"><h5>${strong.length ? "Strongest signals" : "Top AI scores"}</h5>${(strong.length ? strong : cos.filter((c) => c.best).sort((a, b) => b.best.ai.score - a.best.ai.score)).slice(0, 5).map((c) => `<button class="bi" data-sel="${esc(c.ticker)}">${scBox(c.best)}<div class="mn"><div class="l1"><span class="tk">${esc(c.ticker)}</span><span class="co">${esc(cname(c.issuer))}</span></div><div class="co">${plural(c.insiders.size, "insider")} · ${money(c.value)} · ${fdate(c.last.filing_date)}</div></div></button>`).join("") || '<div class="co" style="padding:6px 0">Waiting for the first AI scores.</div>'}${strong.length ? "" : '<div class="bnote">No strong signal (65+) yet in this window.</div>'}</div>
    <div class="bfoot">${upd ? "Updated " + upd.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) + " · " : ""}Tap a node to explore</div>`;
  countUp(el);
  $("#btog").onclick = () => { S.net.brief = !S.net.brief; el.classList.toggle("min", !S.net.brief); };
  $$("[data-sel]", el).forEach((b) => (b.onclick = () => selectNode("c:" + b.dataset.sel, true)));
}
function netInteract() {
  const net = $("#net"), world = $("#world"), { N } = S.graph;
  const T = (S.net.T = { k: 1, x: 0, y: 0 });
  const apply = () => { world.setAttribute("transform", `translate(${f1(T.x)} ${f1(T.y)}) scale(${T.k.toFixed(3)})`); net.classList.toggle("zin", T.k > 1.7); $("#zl").textContent = Math.round(T.k * 100) + "%"; };
  S.net.apply = apply;
  const fit = () => {
    const W = net.clientWidth, H = net.clientHeight, L = S.net.brief && W > 980 ? 330 : 0;
    const xs = N.map((p) => p.x), ys = N.map((p) => p.y);
    const x0 = Math.min(...xs) - 50, x1 = Math.max(...xs) + 50, y0 = Math.min(...ys) - 50, y1 = Math.max(...ys) + 70;
    T.k = Math.min((W - L) / (x1 - x0), (H - 120) / (y1 - y0), 1.6); T.x = L + (W - L) / 2 - ((x0 + x1) / 2) * T.k; T.y = (H + 10) / 2 - ((y0 + y1) / 2) * T.k; apply();
  };
  const zoomAt = (f, cx, cy) => { const k = Math.max(0.3, Math.min(5, T.k * f)); T.x = cx - ((cx - T.x) * k) / T.k; T.y = cy - ((cy - T.y) * k) / T.k; T.k = k; apply(); };
  const smooth = (f) => { if (RM) return zoomAt(f, net.clientWidth / 2, net.clientHeight / 2); let i = 0; const s = Math.pow(f, 1 / 10); const tick = () => { zoomAt(s, net.clientWidth / 2, net.clientHeight / 2); if (++i < 10) requestAnimationFrame(tick); }; tick(); };
  fit();
  $("#zi").onclick = () => smooth(1.4);
  $("#zo").onclick = () => smooth(1 / 1.4);
  $("#zf").onclick = () => { world.classList.add("ease"); fit(); setTimeout(() => world.classList.remove("ease"), 600); };
  S.net.fit = fit;
  net.addEventListener("wheel", (e) => { e.preventDefault(); const r = net.getBoundingClientRect(); zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
  const ptr = new Map(); let last = null, moved = 0, pinch = null;
  const ui = (t) => t.closest(".ntools,.nfil,.panel,.nstat,.brief");
  net.addEventListener("pointerdown", (e) => { if (ui(e.target)) return; ptr.set(e.pointerId, [e.clientX, e.clientY]); last = [e.clientX, e.clientY]; moved = 0; if (ptr.size === 2) { const [a, b] = [...ptr.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), k: T.k }; } });
  net.addEventListener("pointermove", (e) => {
    if (!ptr.has(e.pointerId)) return hover(e);
    ptr.set(e.pointerId, [e.clientX, e.clientY]);
    if (ptr.size === 2 && pinch) { const [a, b] = [...ptr.values()], r = net.getBoundingClientRect(); const d = Math.hypot(a[0] - b[0], a[1] - b[1]); zoomAt((pinch.k * d) / pinch.d / T.k, (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top); moved += 10; return; }
    const dx = e.clientX - last[0], dy = e.clientY - last[1]; moved += Math.abs(dx) + Math.abs(dy); last = [e.clientX, e.clientY];
    if (moved > 5) { net.classList.add("drag"); T.x += dx; T.y += dy; apply(); }
  });
  const up = (e) => {
    if (!ptr.has(e.pointerId)) return;
    ptr.delete(e.pointerId); if (ptr.size < 2) pinch = null; net.classList.remove("drag");
    if (moved <= 5 && e.type === "pointerup" && ptr.size === 0) { const el = document.elementFromPoint(e.clientX, e.clientY)?.closest(".nd"); if (el) selectNode(el.dataset.n, true); else { clearSel(); closePanel(); } }
  };
  net.addEventListener("pointerup", up); net.addEventListener("pointercancel", up);
  let tip = null;
  function hover(e) {
    const el = e.target.closest?.(".nd");
    tip?.remove(); tip = null;
    if (!el || e.pointerType === "touch") return;
    const p = S.graph.N[S.graph.idx[el.dataset.n]], r = net.getBoundingClientRect();
    tip = document.createElement("div"); tip.className = "ntip";
    if (p.t === "co") tip.innerHTML = `<b class="mono">${esc(p.c.ticker)}</b> · ${esc(cname(p.c.issuer))}<small>${p.c.top.ai ? "AI " + p.c.top.ai.score : "AI pending"} · ${money(p.c.value)} · ${plural(p.c.insiders.size, "insider")}</small>`;
    else if (p.t === "ins") tip.innerHTML = `${esc(p.label)}<small>${esc((S.ins[p.id.slice(2)]?.cos || []).join(" · "))}</small>`;
    else tip.innerHTML = `${esc(p.label)}<small>Sector · ${p.n} companies</small>`;
    net.appendChild(tip); tip.style.left = Math.min(e.clientX - r.left + 14, r.width - 270) + "px"; tip.style.top = e.clientY - r.top + 14 + "px";
  }
  net.addEventListener("pointerleave", () => { tip?.remove(); tip = null; });
  window.onresize = () => S.view === "network" && fit();
}
function clearSel() { $$("#world .dim,#world .sel,#world .flow").forEach((x) => x.classList.remove("dim", "sel", "flow")); $("#net")?.classList.remove("focus"); }
function selectNode(id, center) {
  const G = S.graph; if (!G || G.idx[id] == null) return;
  clearSel();
  const nb = new Set([id]);
  G.E.forEach((e, k) => { if (e.a === id || e.b === id) { nb.add(e.a); nb.add(e.b); $(`[data-e="${k}"]`).classList.add("flow"); } });
  $$("#world .nd").forEach((el) => { const on = nb.has(el.dataset.n); el.classList.toggle("dim", !on); el.classList.toggle("sel", on); });
  $$("#world .edge:not(.flow)").forEach((el) => el.classList.add("dim"));
  $("#net").classList.add("focus");
  const p = G.N[G.idx[id]];
  if (center && S.net.T) {
    const net = $("#net"), T = S.net.T, W = net.clientWidth, wide = W > 900;
    const k = Math.max(T.k, 1.25), tx = (wide ? (W - 420) / 2 : W / 2) - p.x * k, ty = net.clientHeight * (wide ? 0.5 : 0.28) - p.y * k;
    const world = $("#world"); world.classList.add("ease"); T.k = k; T.x = tx; T.y = ty; S.net.apply(); setTimeout(() => world.classList.remove("ease"), 600);
  }
  if (p.t === "co") openCompany(p.c.ticker, true);
  else if (p.t === "ins") openInsider(id.slice(2));
  else openSector(id.slice(2));
}

/* ---------- panels ---------- */
function closePanel() { $$(".panel,.scrim").forEach((x) => x.remove()); }
function panel(head, body, modal) {
  closePanel();
  const host = S.view === "network" ? $("#net") : $("#view");
  if (modal) { const s = document.createElement("div"); s.className = "scrim"; s.onclick = closePanel; host.appendChild(s); }
  const el = document.createElement("aside"); el.className = "panel";
  el.innerHTML = `<div class="ph">${head}<button class="x" aria-label="Close">${ic("x", 16)}</button></div><div class="pb">${body}</div>`;
  host.appendChild(el);
  $(".x", el).onclick = () => { closePanel(); if (S.view === "network") clearSel(); };
  $$("[data-co]", el).forEach((b) => (b.onclick = () => (S.view === "network" && S.graph?.idx["c:" + b.dataset.co] != null ? selectNode("c:" + b.dataset.co, true) : openCompany(b.dataset.co))));
  $$("[data-in]", el).forEach((b) => (b.onclick = () => { if (S.view === "network" && S.graph?.idx["i:" + b.dataset.in] != null) selectNode("i:" + b.dataset.in, true); else { S.net.focus = "i:" + b.dataset.in; S.net.f = "all"; go("network"); } }));
}
function openCompany(t, inNet) {
  const c = S.co[t]; if (!c) return;
  const e = c.top, a = e.ai, o = c.last.outcome || {}, ti = tier(e);
  const circ = 2 * Math.PI * 30, scv = a ? a.score : 0;
  const li = (xs) => (xs || []).map((x) => `<li>${esc(x)}</li>`).join("") || "<li>–</li>";
  const pos = (x) => x.pct_own_increase == null ? "" : " · " + (x.pct_own_increase >= 999 ? "new position" : "+" + Math.round(x.pct_own_increase) + "% stake");
  panel(`<div><div class="eyebrow">${esc(c.sector)}${c.industry && c.industry !== c.sector ? " · " + esc(title(c.industry)) : ""}</div><h2 class="mono">${esc(c.ticker)}</h2><p>${esc(cname(c.issuer))}</p></div>`, `
    <div class="gauge"><div class="g"><svg width="70" height="70" viewBox="0 0 70 70"><circle cx="35" cy="35" r="30" fill="none" stroke="rgba(139,173,165,.15)" stroke-width="3"/>${a ? `<circle class="arc" cx="35" cy="35" r="30" fill="none" stroke="${ti === "s" ? EM : "#F1F5F3"}" stroke-width="3" stroke-linecap="round" stroke-dasharray="${f1((circ * scv) / 100)} ${f1(circ)}" transform="rotate(-90 35 35)"/>` : ""}</svg><b style="color:${ti === "s" ? EM : "var(--tx)"}">${a ? a.score : "…"}</b></div>
      <div><div class="gt">${a ? "AI score · " + esc(TYPES[a.type_achat] || a.type_achat) : "AI score pending"}</div><div class="gs">Rule ${e.baseline ?? "–"}/100${a ? " · Dilution risk " + esc(DIL[a.risque_dilution] || a.risque_dilution) : ""}</div></div></div>
    ${a ? `<div class="sec"><h5>Thesis</h5><p>${esc(a.these)}</p></div><div class="sec two"><div><h5>For</h5><ul class="up">${li(a.signaux_positifs)}</ul></div><div><h5>Against</h5><ul class="dn">${li(a.signaux_negatifs)}</ul></div></div>${a.catalyseur ? `<div class="sec"><h5>Catalyst</h5><p>${esc(a.catalyseur)}</p></div>` : ""}` : ""}
    <div class="sec"><h5>Company</h5><div class="kvs"><div class="kv"><span>Market cap</span><b>${money(c.mcap)}</b></div><div class="kv"><span>Insider buying</span><b>${money(c.value)}</b></div>
      <div class="kv"><span>20D before filing</span><b class="${cls(e.ret_20d)}">${pct(e.ret_20d)}</b></div><div class="kv"><span>From 52W high</span><b>${pct(e.pct_from_52w_high)}</b></div>
      <div class="kv"><span>5D net vs IWM</span><b class="${cls(o.net5)}">${pct(o.net5)}</b></div><div class="kv"><span>21D net vs IWM</span><b class="${cls(o.net21)}">${pct(o.net21)}</b></div></div></div>
    <div class="sec"><h5>Filed transactions</h5><div class="tl">${c.events.slice(0, 8).map((x) => `<div class="lk"><i class="${tier(x)}"></i><div><div>${esc(title(x.owners.map((o) => o.name).join(", ")))}</div><div class="m">${fdate(x.filing_date)} · ${money(x.value)}${x.avg_price ? " at $" + x.avg_price.toFixed(2) : ""}${pos(x)}</div></div></div>`).join("")}</div></div>
    <div class="sec"><h5>Connected insiders</h5><div class="links">${[...c.insiders].map((n) => `<button data-in="${esc(n)}"><i style="background:${S.ins[n]?.cos.length > 1 ? CY : "#4E6964"}"></i>${esc(title(n))}${S.ins[n]?.cos.length > 1 ? `<span class="m">${S.ins[n].cos.length} companies</span>` : ""}${ic("arrow", 14)}</button>`).join("")}</div></div>
    ${c.last.url ? `<a class="btn" href="${esc(c.last.url)}" target="_blank" rel="noopener">Form 4 filings on SEC EDGAR ${ic("ext", 14)}</a>` : ""}
    <p class="note" style="margin:0">Research signal, not financial advice.</p>`, !inNet);
}
function openInsider(n) {
  const I = S.ins[n]; if (!I) return;
  const cos = I.cos.map((t) => S.co[t]);
  const tot = cos.reduce((s, c) => s + c.events.filter((e) => e.owners.some((o) => o.name === n)).reduce((a, e) => a + (e.value || 0) / Math.max(1, e.owners.length), 0), 0);
  panel(`<div><div class="eyebrow">Insider</div><h2>${esc(title(n))}</h2><p>${plural(cos.length, "company").replace("companys", "companies")} in the network</p></div>`, `
    <div class="kvs"><div class="kv"><span>Reported buying</span><b>${money(tot)}</b></div><div class="kv"><span>Companies</span><b>${cos.length}</b></div></div>
    <div class="sec"><h5>Companies</h5><div class="rows">${cos.map((c) => `<button class="row" style="grid-template-columns:38px minmax(0,1fr) auto" data-co="${esc(c.ticker)}">${scBox(c.top)}<div class="mn"><span class="tk">${esc(c.ticker)}</span><div class="co">${esc(cname(c.issuer))}</div></div><span class="r">${money(c.value)}</span></button>`).join("")}</div></div>
    <p class="note" style="margin:0">Role (CEO, director…) is not provided by the current data source. Amounts on joint filings are split evenly.</p>`);
}
function openSector(s) {
  const cos = Object.values(S.co).filter((c) => c.sector === s).sort((a, b) => (b.top.ai?.score ?? 0) - (a.top.ai?.score ?? 0));
  const sc = cos.filter((c) => c.top.ai).map((c) => c.top.ai.score);
  panel(`<div><div class="eyebrow">Sector</div><h2>${esc(s)}</h2><p>${cos.length} companies with insider buying</p></div>`, `
    <div class="kvs"><div class="kv"><span>Average AI score</span><b>${sc.length ? Math.round(sc.reduce((a, b) => a + b, 0) / sc.length) : "–"}</b></div><div class="kv"><span>Capital committed</span><b>${money(cos.reduce((a, c) => a + c.value, 0))}</b></div></div>
    <div class="sec"><h5>Companies</h5><div class="rows">${cos.slice(0, 30).map((c) => `<button class="row" style="grid-template-columns:38px minmax(0,1fr) auto" data-co="${esc(c.ticker)}">${scBox(c.top)}<div class="mn"><span class="tk">${esc(c.ticker)}</span><div class="co">${esc(cname(c.issuer))}</div></div><span class="r">${money(c.value)}</span></button>`).join("")}</div></div>`);
}

/* ---------- markets ---------- */
const KIND = { Indice: "Index", Secteur: "Sector", "Volatilité": "Volatility", Taux: "Rates", "Matière": "Commodity" };
const NAMES = { "Santé": "Health Care", Technologie: "Technology", "Énergie": "Energy", Or: "Gold", "Oblig. 20 ans": "20Y Treasuries" };
function vMarkets() {
  const A = (S.mk?.assets || []).map((a) => ({ ...a, kind: KIND[a.kind] || a.kind, name: NAMES[a.name] || a.name }));
  const kinds = ["Index", "Sector", "Volatility", "Rates", "Commodity", "Crypto"];
  const k = S.mkf || "All";
  const list = k === "All" ? A : A.filter((a) => a.kind === k);
  page(`${A.length ? `<div class="chips" style="margin-bottom:18px">${["All", ...kinds.filter((x) => A.some((a) => a.kind === x))].map((x) => `<button class="chip" data-k="${x}" aria-pressed="${k === x}">${x}</button>`).join("")}</div>
    <div class="grid g4">${list.map(kpi).join("")}</div>
    <section class="card tcard"><header class="ch"><h3>Performance</h3></header><div class="tw"><table class="t"><thead><tr><th>Asset</th><th>Last</th><th>1D</th><th>1W</th><th>1M</th><th>1Y</th><th class="hs">90D</th></tr></thead><tbody>
      ${list.map((a) => `<tr class="static"><td><span class="nm2">${esc(a.name)}</span> <span class="mut">${esc(a.symbol)}</span></td><td>${num(a.last)}</td><td class="${cls(a.d1)}">${pct(a.d1, 2)}</td><td class="${cls(a.w1)}">${pct(a.w1)}</td><td class="${cls(a.m1)}">${pct(a.m1)}</td><td class="${cls(a.ytd)}">${pct(a.ytd)}</td><td class="hs" style="width:130px;height:30px">${spark(a.spark, 130, 26)}</td></tr>`).join("")}</tbody></table></div></section>`
      : '<div class="card empty">Market data arrives with the next scan (every 20 minutes during market hours).</div>'}
    <p class="note">Daily closes from Yahoo Finance${A[0]?.date ? ", last session " + fdate(A[0].date) : ""}. Not real-time.</p>`);
  $$("[data-k]").forEach((b) => (b.onclick = () => { S.mkf = b.dataset.k; vMarkets(); }));
}

/* ---------- activity ---------- */
function vActivity() {
  const F = { all: () => true, strong: (e) => tier(e) === "s", cluster: (e) => e.n_insiders_30d >= 2, large: (e) => e.value >= 250000, pending: (e) => !e.ai };
  const f = S.act.f, ev = S.ev.filter(F[f]);
  const ch = [["all", "All"], ["strong", "AI ≥ 65"], ["cluster", "Cluster buys"], ["large", "≥ $250k"], ["pending", "Awaiting AI"]];
  page(`<div class="chips" style="margin-bottom:18px">${ch.map(([k, l]) => `<button class="chip" data-f="${k}" aria-pressed="${f === k}">${l}<span>${S.ev.filter(F[k]).length}</span></button>`).join("")}</div>
    <section class="card tcard">${ev.length ? `<div class="tw"><table class="t"><thead><tr><th>AI</th><th class="l">Company</th><th class="l hs">Insider</th><th>Filed</th><th>Value</th><th class="hs">Stake</th><th>Rule</th><th>5D net</th><th>21D net</th></tr></thead><tbody>
      ${ev.slice(0, 400).map((e) => { const o = e.outcome || {}; return `<tr data-co="${esc(e.ticker)}"><td>${scBox(e)}</td><td class="l"><span class="tk">${esc(e.ticker)}</span> <span class="nm2 mut">${esc(cname(e.issuer).slice(0, 30))}</span></td><td class="l hs nm2">${esc(title(e.owners[0]?.name).slice(0, 26))}${e.n_insiders_30d >= 2 ? ` <span class="pos mono">+${e.n_insiders_30d - 1}</span>` : ""}</td><td class="mut">${fdate(e.filing_date)}</td><td>${money(e.value)}</td><td class="hs">${e.pct_own_increase == null ? "–" : e.pct_own_increase >= 999 ? "new" : "+" + Math.round(e.pct_own_increase) + "%"}</td><td class="mut">${e.baseline ?? "–"}</td><td class="${cls(o.net5)}">${pct(o.net5)}</td><td class="${cls(o.net21)}">${pct(o.net21)}</td></tr>`; }).join("")}</tbody></table></div>` : '<div class="empty">No buys for this filter.</div>'}</section>
    <p class="note">Open-market purchases (code P) reported on Form 4, US small caps from $300M to $2B. Returns are relative to the Russell 2000 (IWM), entering at the open after the filing, net of 0.6% costs.</p>`);
  $$("[data-f]").forEach((b) => (b.onclick = () => { S.act.f = b.dataset.f; vActivity(); }));
  $$("tr[data-co]").forEach((r) => (r.onclick = () => openCompany(r.dataset.co)));
}

/* ---------- AI intelligence ---------- */
function vAI() {
  const sc = S.ev.filter((e) => e.ai);
  const bins = Array(10).fill(0); sc.forEach((e) => bins[Math.min(9, Math.floor(e.ai.score / 10))]++);
  const bmax = Math.max(1, ...bins);
  const types = {}; sc.forEach((e) => (types[e.ai.type_achat] = (types[e.ai.type_achat] || 0) + 1));
  const dil = {}; sc.forEach((e) => (dil[e.ai.risque_dilution] = (dil[e.ai.risque_dilution] || 0) + 1));
  const best = sc.slice().sort((a, b) => b.ai.score - a.ai.score).slice(0, 4);
  const st = S.st || { horizons: {} };
  const hz = (h) => { const x = st.horizons?.[h] || { n: 0 }, t = (y) => y?.terciles; return `<tr class="static"><td>${h} days</td><td>${x.n}</td><td class="${cls(t(x.ai)?.spread)}">${pct(t(x.ai)?.spread, 2)}</td><td>${t(x.ai)?.t ?? "–"}</td><td class="${cls(t(x.baseline)?.spread)}">${pct(t(x.baseline)?.spread, 2)}</td><td>${t(x.baseline)?.t ?? "–"}</td></tr>`; };
  const uv = S.mk?.unusual_volume || [];
  page(`<div class="grid g21">
      ${card("Does the AI beat a simple rule?", `<p class="insight" style="margin:0 0 16px">Every buy is scored at filing time by <b>Claude</b> and by a <b>fixed rule</b> (cluster buying, size, stake increase, buying after a drop). We then compare the net return of the top-scored third against the bottom third.</p>
        <div class="tw"><table class="t"><thead><tr><th>Horizon</th><th>Matured</th><th>AI spread</th><th>AI t</th><th>Rule spread</th><th>Rule t</th></tr></thead><tbody>${hz("5")}${hz("21")}${hz("63")}</tbody></table></div>
        <p class="note" style="margin-top:14px">Below 300 matured buys the spreads are mostly noise. Target: ${(st.target_events || 3600).toLocaleString("en-US")} buys at 21 days, about 12 to 24 months. A t above 2 starts to count.</p>`, '<span class="lbl">Protocol fixed Dec 1, 2026</span>')}
      ${card("Score distribution", `<svg viewBox="0 0 300 150" class="hist">${[30, 70, 110].map((y) => `<line x1="0" x2="300" y1="${y}" y2="${y}" stroke="rgba(139,173,165,.08)"/>`).join("")}${bins.map((b, i) => `<rect class="hb" style="animation-delay:${i * 40}ms" x="${i * 30 + 4}" y="${f1(130 - (b / bmax) * 118)}" width="22" height="${f1((b / bmax) * 118 + 0.5)}" rx="2" fill="${i >= 7 ? EM : i === 6 ? "rgba(0,214,160,.5)" : "rgba(139,173,165,.3)"}"/>`).join("")}<line x1="195" x2="195" y1="6" y2="132" stroke="${EM}" stroke-dasharray="2 3" opacity=".6"/><text x="199" y="14" class="ht">65 · strong</text>${[0, 50, 100].map((v) => `<text x="${v * 3}" y="146" text-anchor="${v === 0 ? "start" : v === 100 ? "end" : "middle"}">${v}</text>`).join("")}</svg>
        <div class="kvs" style="margin-top:14px">${Object.entries(types).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `<div class="kv"><span>${esc(TYPES[k] || k)}</span><b>${v}</b></div>`).join("")}</div>`, `<span class="lbl">${sc.length} scored</span>`)}
    </div>
    <div class="grid g2">
      ${card("Highest AI conviction", best.map((e) => `<button class="row" style="grid-template-columns:38px minmax(0,1fr);align-items:start;padding:12px 8px" data-co="${esc(e.ticker)}">${scBox(e)}<div class="mn"><div class="l1"><span class="tk">${esc(e.ticker)}</span><span class="co">${esc(cname(e.issuer))}</span></div><div class="th">${esc(e.ai.these)}</div></div></button>`).join("") || '<div class="empty">Waiting for scores.</div>')}
      <div class="stack">
        ${card("Volume anomalies", uv.length ? uv.slice(0, 6).map((u) => `<button class="row tr" data-co="${esc(u.ticker)}"><span class="tk">${esc(u.ticker)}</span><span class="co">${esc(cname(u.issuer))}</span><span class="r"><span class="pos">${u.ratio}×</span> vol</span></button>`).join("") : `<div class="empty">${S.mk ? "No anomaly today." : "Available after the next scan."}</div>`, '<span class="lbl">Recent buys only</span>')}
        ${card("Dilution risk flagged", `<div class="kvs">${["faible", "moyen", "eleve", "inconnu"].map((k) => `<div class="kv"><span>${DIL[k]}</span><b class="${k === "eleve" && dil[k] ? "neg" : ""}">${dil[k] || 0}</b></div>`).join("")}</div>`)}
      </div>
    </div>`);
  wireRows($("#view"));
}

/* ---------- portfolio ---------- */
function vPortfolio() {
  const P = S.mk?.paper;
  page(`<div class="grid g4">
      <div class="card kpi"><div class="nm">Positions tracked</div><div class="v" data-n="${P?.n ?? 0}">0</div><div class="d mut">${P?.open ?? 0} open</div></div>
      <div class="card kpi"><div class="nm">Average return</div><div class="v ${cls(P?.avg_ret)}">${pct(P?.avg_ret, 2)}</div><div class="d mut">per position</div></div>
      <div class="card kpi"><div class="nm">Russell 2000, same dates</div><div class="v ${cls(P?.avg_bench)}">${pct(P?.avg_bench, 2)}</div><div class="d mut">IWM</div></div>
      <div class="card kpi"><div class="nm">Beat the index</div><div class="v">${P?.n ? Math.round(P.hit * 100) + "%" : "–"}</div><div class="d mut">of positions</div></div>
    </div>
    <section class="card tcard"><header class="ch"><h3>Paper book · AI ≥ ${P?.threshold ?? 65}</h3><span class="pill">Simulated</span></header>
      ${P?.positions?.length ? `<div class="tw"><table class="t"><thead><tr><th>Company</th><th>AI</th><th>Entry</th><th>Price</th><th>Days</th><th>Return</th><th>IWM</th><th>Excess</th></tr></thead><tbody>${P.positions.map((p) => `<tr data-co="${esc(p.ticker)}"><td><span class="tk">${esc(p.ticker)}</span> <span class="nm2 mut">${esc(cname(p.issuer).slice(0, 28))}</span></td><td class="pos">${p.score}</td><td class="mut">${fdate(p.entry_date)}</td><td>$${p.entry.toFixed(2)}</td><td>${p.days}${p.open ? ' <i class="odot" title="Open"></i>' : ""}</td><td class="${cls(p.ret)}">${pct(p.ret)}</td><td class="${cls(p.bench)}">${pct(p.bench)}</td><td class="${cls(p.bench == null ? null : p.ret - p.bench)}">${p.bench == null ? "–" : pct(p.ret - p.bench)}</td></tr>`).join("")}</tbody></table></div>`
        : '<div class="empty">No position yet. The paper book “buys” every signal scored 65 or more at the next open.</div>'}</section>
    <p class="note">Simulated book, no real orders: every buy scored ${P?.threshold ?? 65}+ by the AI is “bought” at the open after the filing, equal weight, and held ${P?.hold_days ?? 21} trading days. Costs not deducted here. Not financial advice.</p>`);
  $$("tr[data-co]").forEach((r) => (r.onclick = () => openCompany(r.dataset.co)));
}

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
load();
