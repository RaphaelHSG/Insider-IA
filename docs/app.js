"use strict";
/* INSIDER — front-end. Data: data/events.json (insider buys + AI), data/stats.json (research), data/markets.json. */
const S = { ev: [], st: null, mk: null, view: "overview", act: { f: "tous" }, net: { f: "tous" } };
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const f1 = (x) => Math.round(x * 10) / 10;
const EM = "#00D6A0", CY = "#38C6E4", SAGE = "#8BADA5";
const money = (v) => v == null ? "–" : v >= 1e9 ? (v / 1e9).toFixed(2) + " Md$" : v >= 1e6 ? (v / 1e6).toFixed(1) + " M$" : v >= 1e3 ? Math.round(v / 1e3) + " k$" : Math.round(v) + " $";
const pct = (v, d = 1) => v == null ? "–" : (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v * 100).toFixed(d) + " %";
const num = (v) => v == null ? "–" : v >= 1000 ? v.toLocaleString("fr-FR", { maximumFractionDigits: 0 }) : v.toLocaleString("fr-FR", { maximumFractionDigits: 2 });
const cls = (v) => v == null ? "mut" : v > 0 ? "pos" : v < 0 ? "neg" : "";
const fdate = (d) => d ? new Date(d + "T12:00:00").toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) : "–";
const tier = (e) => !e || !e.ai ? "n" : e.ai.score >= 65 ? "s" : e.ai.score >= 45 ? "m" : "w";
const title = (s) => String(s || "").toLowerCase().replace(/(^|[\s\-'])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
const TYPES = { opportuniste: "Opportuniste", routine: "Routine", symbolique: "Symbolique", lie_a_une_emission: "Lié à une émission", fonds_10pct: "Fonds 10 %", incertain: "Incertain" };
const SECT = { "Health Care": "Santé", Technology: "Technologie", Finance: "Finance", Industrials: "Industrie", "Consumer Discretionary": "Consommation", "Consumer Staples": "Conso. de base", Energy: "Énergie", "Real Estate": "Immobilier", Utilities: "Services publics", "Basic Materials": "Matériaux", Telecommunications: "Télécoms", Autres: "Autres" };
const sectName = (s) => SECT[s] || "Autres";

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
};
const ic = (k, s = 18, w = 1.6) => `<svg aria-hidden="true" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${IC[k]}</svg>`;
const MARK = (s = 26) => `<svg aria-hidden="true" width="${s}" height="${s}" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#11191A" stroke="rgba(139,173,165,.25)"/><path d="M8 21.5 13.5 15l4 3.5L23 10.5" fill="none" stroke="#F1F5F3" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="8" cy="21.5" r="1.8" fill="#F1F5F3"/><circle cx="13.5" cy="15" r="1.5" fill="#F1F5F3"/><circle cx="17.5" cy="18.5" r="1.5" fill="#F1F5F3"/><circle cx="23" cy="10.5" r="4.6" fill="rgba(0,214,160,.18)"/><circle cx="23" cy="10.5" r="2.7" fill="#00D6A0"/></svg>`;
function spark(vals, w = 200, h = 38, col) {
  if (!vals || vals.length < 2) return "";
  const mn = Math.min(...vals), mx = Math.max(...vals), k = mx - mn || 1;
  const pts = vals.map((v, i) => [(i / (vals.length - 1)) * w, h - 3 - ((v - mn) / k) * (h - 6)]);
  const d = pts.map((p, i) => (i ? "L" : "M") + f1(p[0]) + " " + f1(p[1])).join("");
  const c = col || (vals[vals.length - 1] >= vals[0] ? EM : "#F2766B");
  const id = "g" + Math.random().toString(36).slice(2, 8);
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${c}" stop-opacity=".22"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></linearGradient></defs><path d="${d}L${w} ${h}L0 ${h}Z" fill="url(#${id})"/><path d="${d}" fill="none" stroke="${c}" stroke-width="1.4" vector-effect="non-scaling-stroke"/></svg>`;
}
const scBox = (e) => `<div class="sc ${tier(e)}">${e && e.ai ? e.ai.score : "…"}</div>`;

/* ---------- data ---------- */
async function load() {
  const get = (u) => fetch(u, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const [e, s, m] = await Promise.all([get("data/events.json"), get("data/stats.json"), get("data/markets.json")]);
  S.ev = Array.isArray(e) ? e : []; S.st = s; S.mk = m;
  buildIndex();
  render();
}
function buildIndex() {
  const C = {};
  for (const e of S.ev) {
    e.owners = e.owners || [];
    const c = (C[e.ticker] ||= { ticker: e.ticker, issuer: e.issuer, sector: e.sector_broad || "Autres", industry: e.sector, mcap: e.market_cap, events: [], insiders: new Set(), value: 0, best: null });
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
const NAV = [["overview", "Overview"], ["network", "Insider Network"], ["markets", "Markets"], ["activity", "Insider Activity"], ["ai", "AI Intelligence"], ["portfolio", "Portfolio"]];
function side() {
  const st = S.st, upd = st?.updated ? new Date(st.updated) : null, fresh = upd && Date.now() - upd < 36e5 * 30;
  const cnt = { activity: S.ev.length, network: Object.keys(S.co || {}).length };
  $("#side").innerHTML = `<div class="brand">${MARK(30)}<div><b>INSIDER</b><small>INTELLIGENCE NETWORK</small></div></div>
    ${NAV.map(([k, l]) => `<button class="nv" data-go="${k}" ${S.view === k ? 'aria-current="page"' : ""} title="${l}">${ic(k)}<span>${l}</span>${cnt[k] ? `<em class="ct">${cnt[k]}</em>` : ""}</button>`).join("")}
    <div class="sfill"></div>
    <div class="status"><b><i class="dotl ${fresh ? "" : "off"}"></i>${fresh ? "Flux actif" : "En attente"}</b>${upd ? "Mis à jour " + upd.toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "Aucune donnée encore"}<br><span style="font-size:11px">Collecte toutes les 20 min</span></div>`;
  $$("#side [data-go]").forEach((b) => (b.onclick = () => go(b.dataset.go)));
}
function topbar() {
  const n = NAV.find((x) => x[0] === S.view);
  const subs = { overview: "SMALL CAPS US · FORM 4 · IA", network: "SOCIÉTÉS · DIRIGEANTS · SECTEURS", markets: "INDICES · SECTEURS · CRYPTO", activity: "ACHATS EN BOURSE DÉCLARÉS À LA SEC", ai: "NOTATION, ANOMALIES, TEST EN COURS", portfolio: "SUIVI FICTIF DES SIGNAUX FORTS" };
  $("#top").innerHTML = `<h1>${n[1]}</h1><div class="sub">${subs[S.view]}</div><div class="fx"></div>
    <div class="search">${ic("search", 15)}<input id="q" type="search" placeholder="Société, ticker, dirigeant…" autocomplete="off"><div class="sres" id="sres" hidden></div></div>`;
  const q = $("#q"), box = $("#sres");
  q.oninput = () => {
    const t = q.value.trim().toLowerCase();
    if (t.length < 2) { box.hidden = true; return; }
    const cos = Object.values(S.co).filter((c) => c.ticker.toLowerCase().includes(t) || c.issuer.toLowerCase().includes(t)).slice(0, 6);
    const ins = Object.values(S.ins).filter((i) => i.name.toLowerCase().includes(t)).slice(0, 5);
    box.innerHTML = cos.map((c) => `<button data-c="${esc(c.ticker)}">${scBox(c.top)}<div><div class="tk">${esc(c.ticker)}</div><small>${esc(title(c.issuer))}</small></div></button>`).join("") +
      ins.map((i) => `<button data-i="${esc(i.name)}"><i class="idot"></i><div><div>${esc(title(i.name))}</div><small>Dirigeant · ${esc(i.cos.join(", "))}</small></div></button>`).join("") || '<div class="empty" style="padding:14px">Aucun résultat</div>';
    box.hidden = false;
    $$("[data-c]", box).forEach((b) => (b.onclick = () => { box.hidden = true; q.value = ""; openCompany(b.dataset.c); }));
    $$("[data-i]", box).forEach((b) => (b.onclick = () => { box.hidden = true; q.value = ""; S.net.focus = "i:" + b.dataset.i; S.net.f = "tous"; go("network"); }));
  };
  q.onblur = () => setTimeout(() => (box.hidden = true), 200);
}
function go(v) { S.view = v; closePanel(); render(); $("#view").scrollTop = 0; }
function render() {
  side(); topbar();
  ({ overview: vOverview, network: vNetwork, markets: vMarkets, activity: vActivity, ai: vAI, portfolio: vPortfolio })[S.view]();
}
const page = (html) => { $("#view").innerHTML = `<div class="page fade">${html}</div>`; };
const goto = () => $$("[data-goto]").forEach((b) => (b.onclick = () => go(b.dataset.goto)));

/* ---------- overview ---------- */
function kpi(a) {
  if (!a) return `<div class="card kpi"><div class="nm">Marché</div><div class="v mut">–</div><div class="d mut">au prochain passage</div></div>`;
  return `<div class="card kpi"><div class="nm"><span>${esc(a.name)}</span><span class="mono">${esc(a.symbol.replace("-USD", "").replace("^", ""))}</span></div>
    <div class="v">${num(a.last)}</div><div class="d"><span class="${cls(a.d1)}">${pct(a.d1, 2)}</span> <span class="mut">· 1 mois ${pct(a.m1)}</span></div>${spark(a.spark.slice(-60))}</div>`;
}
function evRow(e) {
  const o = e.outcome || {}, res = o.net21 ?? o.net5;
  return `<button class="row" style="grid-template-columns:38px minmax(0,1fr) auto" data-co="${esc(e.ticker)}">${scBox(e)}
    <div class="mn"><div class="l1"><span class="tk">${esc(e.ticker)}</span><span class="co">${esc(title(e.issuer))}</span></div>
    <div class="co">${esc(title(e.owners[0]?.name))}${e.n_insiders_30d >= 2 ? ` <span class="pos">· ${e.n_insiders_30d} initiés</span>` : ""} · ${fdate(e.filing_date)}</div></div>
    <div class="r">${money(e.value)}<div class="${cls(res)}" style="font-size:11.5px">${res == null ? '<span class="mut">en cours</span>' : pct(res)}</div></div></button>`;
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
  const P = S.mk?.paper;
  const uv = S.mk?.unusual_volume || [];
  page(`
    <div class="grid g4">${["SPY", "QQQ", "IWM", "BTC-USD"].map((k) => kpi(A[k])).join("")}</div>
    <div class="grid g21">
      <div class="card"><div class="ch"><h3>Activité d'initiés récente</h3><button class="act" data-goto="activity">Tout voir</button></div>
        <div class="rows">${recent.map(evRow).join("") || '<div class="empty">Les premiers achats apparaissent au prochain passage.</div>'}</div></div>
      <div class="stack">
        <div class="card glow"><div class="ch"><h3>Insight IA</h3>${best ? `<span class="pill">IA ${best.ai.score}</span>` : ""}</div>
          ${best ? `<div class="insight"><b class="mono">${esc(best.ticker)}</b> · ${esc(best.ai.these)}</div><button class="lnk" data-co="${esc(best.ticker)}">Ouvrir la fiche ${ic("arrow", 14)}</button>` : '<div class="empty">En attente des premières notes.</div>'}</div>
        <div class="card"><div class="ch"><h3>Signaux</h3></div>
          <div class="kvs"><div class="kv"><span>Achats suivis</span><b>${S.ev.length}</b></div><div class="kv"><span>Forts (IA ≥ 65)</span><b class="pos">${strong.length}</b></div>
          <div class="kv"><span>Univers</span><b>${S.st?.last_run?.universe_size ?? "–"}</b></div><div class="kv"><span>Notés par l'IA</span><b>${S.st?.events_ai_scored ?? 0}</b></div></div></div>
      </div>
    </div>
    <div class="grid g3">
      <div class="card"><div class="ch"><h3>Sociétés en tendance</h3><span class="lbl">30 j</span></div>
        ${trend.map(({ c, v }) => `<button class="row" style="grid-template-columns:56px minmax(0,1fr) 70px;min-height:40px" data-co="${esc(c.ticker)}"><span class="tk">${esc(c.ticker)}</span><div class="bar"><i style="width:${(v / tmax) * 100}%;opacity:${0.45 + (0.55 * v) / tmax}"></i></div><span class="r">${money(v)}</span></button>`).join("") || '<div class="empty">–</div>'}</div>
      <div class="card"><div class="ch"><h3>Volumes inhabituels</h3><span class="lbl">≥ 2× moyenne</span></div>
        ${uv.length ? uv.slice(0, 6).map((u) => `<button class="row" style="grid-template-columns:56px minmax(0,1fr) auto;min-height:40px" data-co="${esc(u.ticker)}"><span class="tk">${esc(u.ticker)}</span><span class="co">${esc(title(u.issuer))}</span><span class="r"><span class="pos">${u.ratio}×</span> <span class="${cls(u.d1)}">${pct(u.d1)}</span></span></button>`).join("") : `<div class="empty">${S.mk ? "Aucun volume anormal sur les sociétés suivies." : "Disponible au prochain passage."}</div>`}</div>
      <div class="card"><div class="ch"><h3>Test IA vs règle</h3><button class="act" data-goto="ai">Détails</button></div>
        <div class="lbl">Achats mûrs à 21 jours</div>
        <div class="big"><span class="mono">${h21.n}</span><span class="mut mono">/ ${tgt}</span></div>
        <div class="bar"><i style="width:${Math.max(1, (h21.n / tgt) * 100)}%"></i></div>
        <div class="kvs" style="margin-top:14px"><div class="kv"><span>Écart IA · 5 j</span><b class="${cls(h5.ai?.terciles?.spread)}">${pct(h5.ai?.terciles?.spread, 2)}</b></div><div class="kv"><span>Écart règle · 5 j</span><b class="${cls(h5.baseline?.terciles?.spread)}">${pct(h5.baseline?.terciles?.spread, 2)}</b></div>
        ${P?.n ? `<div class="kv"><span>Portefeuille papier</span><b class="${cls(P.avg_ret)}">${pct(P.avg_ret, 2)}</b></div><div class="kv"><span>IWM mêmes dates</span><b class="${cls(P.avg_bench)}">${pct(P.avg_bench, 2)}</b></div>` : ""}</div>
      </div>
    </div>
    <p class="note">Signaux de recherche uniquement, pas un conseil financier. Données : SEC Form 4 via Finnhub, cours Yahoo Finance (clôtures), notation Claude.</p>`);
  wireRows($("#view")); goto();
}

/* ---------- network ---------- */
function vNetwork() {
  $("#view").innerHTML = `<div class="net" id="net"><div class="bgdots"></div><svg id="nsvg"><defs>
      <filter id="glow" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
      <radialGradient id="cg"><stop offset="0" stop-color="#00D6A0" stop-opacity=".32"/><stop offset="1" stop-color="#00D6A0" stop-opacity="0"/></radialGradient></defs><g id="world"></g></svg>
    <div class="nfil" id="nfil"></div><div class="nstat" id="nstat"></div>
    <div class="ntools"><button id="zi" aria-label="Zoomer">${ic("plus", 16)}</button><button id="zo" aria-label="Dézoomer">${ic("minus", 16)}</button><button id="zf" aria-label="Recentrer">${ic("fit", 16)}</button></div></div>`;
  const F = S.net.f;
  const since = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
  let cos = Object.values(S.co).filter((c) => c.last.filing_date >= since);
  if (!cos.length) cos = Object.values(S.co);
  if (F === "forts") cos = cos.filter((c) => c.best && c.best.ai.score >= 65);
  if (F === "cluster") cos = cos.filter((c) => c.insiders.size >= 2);
  cos = cos.sort((a, b) => (b.top.ai?.score ?? 0) - (a.top.ai?.score ?? 0)).slice(0, 140);
  const chips = [["tous", "Tout le réseau"], ["forts", "Signaux forts"], ["cluster", "Achats groupés"]];
  $("#nfil").innerHTML = chips.map(([k, l]) => `<button class="chip" data-nf="${k}" aria-pressed="${F === k}">${l}</button>`).join("");
  $$("[data-nf]").forEach((b) => (b.onclick = () => { S.net.f = b.dataset.nf; S.net.focus = null; closePanel(); vNetwork(); }));
  if (!cos.length) { $("#net").insertAdjacentHTML("beforeend", '<div class="empty nempty">Le réseau se construit au fil des collectes.</div>'); return; }

  // seeded random so the layout is stable between visits
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const N = [], E = [], idx = {};
  const add = (n) => { idx[n.id] = N.length; N.push(Object.assign({ vx: 0, vy: 0 }, n)); };
  const sectors = [...new Set(cos.map((c) => c.sector))].sort((a, b) => cos.filter((c) => c.sector === b).length - cos.filter((c) => c.sector === a).length);
  const R0 = 140 + Math.sqrt(cos.length) * 34;
  sectors.forEach((s, i) => { const a = -Math.PI / 2 + (i / sectors.length) * Math.PI * 2; add({ id: "s:" + s, t: "sct", label: sectName(s), x: R0 * Math.cos(a), y: R0 * Math.sin(a), fixed: true, r: 20 }); });
  cos.forEach((c) => {
    const s = N[idx["s:" + c.sector]], a = rnd() * 6.28;
    const r = Math.max(6, Math.min(16, 4 + Math.sqrt(c.value) / 70));
    add({ id: "c:" + c.ticker, t: "co", label: c.ticker, x: s.x * 0.75 + Math.cos(a) * 90, y: s.y * 0.75 + Math.sin(a) * 90, r, c });
    E.push({ a: "s:" + c.sector, b: "c:" + c.ticker, k: "sec", len: 95 + r * 3 });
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
    for (const p of N) { if (p.fixed) continue; const sp = Math.hypot(p.vx, p.vy), k = Math.min(12, sp) / (sp || 1); p.x += p.vx * k * alpha; p.y += p.vy * k * alpha; p.vx *= 0.5; p.vy *= 0.5; }
  }
  S.graph = { N, E, idx };
  const curve = (p, q, bend) => { const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2, dx = q.x - p.x, dy = q.y - p.y; return `M${f1(p.x)} ${f1(p.y)}Q${f1(mx - dy * bend)} ${f1(my + dx * bend)} ${f1(q.x)} ${f1(q.y)}`; };
  let g = "";
  E.forEach((e, k) => { const p = N[idx[e.a]], q = N[idx[e.b]]; g += `<path class="edge${e.k === "sec" ? " sec" : ""}${e.hot ? " hot" : ""}" data-e="${k}" d="${curve(p, q, e.k === "sec" ? 0.1 : 0.2)}"/>`; });
  N.forEach((p) => {
    const X = f1(p.x), Y = f1(p.y);
    if (p.t === "sct") {
      g += `<g class="nd sct" data-n="${esc(p.id)}"><circle cx="${X}" cy="${Y}" r="${p.r + 11}" fill="rgba(23,35,35,.45)" stroke="rgba(139,173,165,.12)"/><circle cx="${X}" cy="${Y}" r="${p.r}" fill="#11191A" stroke="rgba(139,173,165,.45)" stroke-width="1.2"/><circle cx="${X}" cy="${Y}" r="3" fill="${SAGE}"/><text x="${X}" y="${f1(p.y + p.r + 25)}" text-anchor="middle">${esc(p.label)}</text></g>`;
    } else if (p.t === "co") {
      const t = tier(p.c.top), col = t === "s" ? EM : t === "m" ? "#F1F5F3" : t === "w" ? SAGE : "#5E7772";
      g += `<g class="nd co ${t}" data-n="${esc(p.id)}">${t === "s" ? `<circle cx="${X}" cy="${Y}" r="${f1(p.r * 2.6)}" fill="url(#cg)"/><circle class="halo" cx="${X}" cy="${Y}" r="${f1(p.r)}" fill="none" stroke="${EM}" stroke-width="1"/>` : ""}
        <circle cx="${X}" cy="${Y}" r="${f1(p.r)}" fill="${t === "s" ? "rgba(0,214,160,.14)" : "#0E1516"}" stroke="${col}" stroke-width="${t === "s" ? 1.6 : 1.1}"${t === "n" ? ' stroke-dasharray="2 2"' : ""}${t === "s" ? ' filter="url(#glow)"' : ""}/>
        <circle cx="${X}" cy="${Y}" r="${f1(Math.max(1.8, p.r * 0.32))}" fill="${col}"/>
        <text x="${X}" y="${f1(p.y - p.r - 6)}" text-anchor="middle">${esc(p.label)}</text></g>`;
    } else {
      g += `<g class="nd ins${p.multi ? " multi" : ""}" data-n="${esc(p.id)}"><circle cx="${X}" cy="${Y}" r="10" fill="transparent"/><circle cx="${X}" cy="${Y}" r="${p.r}" fill="${p.multi ? CY : "#4E6964"}"${p.multi ? ' filter="url(#glow)"' : ""}/><text class="il" x="${f1(p.x + 7)}" y="${f1(p.y + 3.5)}">${esc(p.label)}</text></g>`;
    }
  });
  $("#world").innerHTML = g;
  const nIns = N.filter((p) => p.t === "ins").length, nMulti = N.filter((p) => p.multi).length;
  $("#nstat").innerHTML = `<span><i style="background:${EM};box-shadow:0 0 8px ${EM}"></i>Signal fort</span><span><i style="border:1.2px solid #F1F5F3"></i>Société</span><span><i style="background:#4E6964"></i>Dirigeant</span><span><i style="background:${CY}"></i>Plusieurs sociétés</span><span class="mono">${cos.length} sociétés · ${nIns} dirigeants${nMulti ? " · " + nMulti + " liens croisés" : ""}</span>`;
  netInteract();
  if (S.net.focus) { const f = S.net.focus; S.net.focus = null; selectNode(f, true); }
}
function netInteract() {
  const net = $("#net"), world = $("#world"), { N } = S.graph;
  const T = (S.net.T = { k: 1, x: 0, y: 0 });
  const apply = () => { world.setAttribute("transform", `translate(${f1(T.x)} ${f1(T.y)}) scale(${T.k.toFixed(3)})`); net.classList.toggle("zin", T.k > 1.7); };
  S.net.apply = apply;
  const fit = () => {
    const W = net.clientWidth, H = net.clientHeight;
    const xs = N.map((p) => p.x), ys = N.map((p) => p.y);
    const x0 = Math.min(...xs) - 50, x1 = Math.max(...xs) + 50, y0 = Math.min(...ys) - 50, y1 = Math.max(...ys) + 60;
    T.k = Math.min(W / (x1 - x0), (H - 110) / (y1 - y0), 1.6); T.x = W / 2 - ((x0 + x1) / 2) * T.k; T.y = (H + 20) / 2 - ((y0 + y1) / 2) * T.k; apply();
  };
  const zoomAt = (f, cx, cy) => { const k = Math.max(0.3, Math.min(5, T.k * f)); T.x = cx - ((cx - T.x) * k) / T.k; T.y = cy - ((cy - T.y) * k) / T.k; T.k = k; apply(); };
  fit();
  $("#zi").onclick = () => zoomAt(1.35, net.clientWidth / 2, net.clientHeight / 2);
  $("#zo").onclick = () => zoomAt(1 / 1.35, net.clientWidth / 2, net.clientHeight / 2);
  $("#zf").onclick = fit;
  net.addEventListener("wheel", (e) => { e.preventDefault(); const r = net.getBoundingClientRect(); zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
  const ptr = new Map(); let last = null, moved = 0, pinch = null;
  const ui = (t) => t.closest(".ntools,.nfil,.panel,.nstat");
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
    if (p.t === "co") tip.innerHTML = `<b class="mono">${esc(p.c.ticker)}</b> · ${esc(title(p.c.issuer))}<small>${p.c.top.ai ? "IA " + p.c.top.ai.score : "IA en attente"} · ${money(p.c.value)} · ${p.c.insiders.size} dirigeant${p.c.insiders.size > 1 ? "s" : ""}</small>`;
    else if (p.t === "ins") tip.innerHTML = `${esc(p.label)}<small>${esc((S.ins[p.id.slice(2)]?.cos || []).join(", "))}</small>`;
    else tip.innerHTML = `${esc(p.label)}<small>secteur</small>`;
    net.appendChild(tip); tip.style.left = Math.min(e.clientX - r.left + 14, r.width - 270) + "px"; tip.style.top = e.clientY - r.top + 14 + "px";
  }
  net.addEventListener("pointerleave", () => { tip?.remove(); tip = null; });
  window.onresize = () => S.view === "network" && fit();
}
function clearSel() { $$("#world .dim,#world .sel,#world .flow").forEach((x) => x.classList.remove("dim", "sel", "flow")); }
function selectNode(id, center) {
  const G = S.graph; if (!G || G.idx[id] == null) return;
  clearSel();
  const nb = new Set([id]);
  G.E.forEach((e, k) => { if (e.a === id || e.b === id) { nb.add(e.a); nb.add(e.b); $(`[data-e="${k}"]`).classList.add("flow"); } });
  $$("#world .nd").forEach((el) => { const on = nb.has(el.dataset.n); el.classList.toggle("dim", !on); el.classList.toggle("sel", on); });
  $$("#world .edge:not(.flow)").forEach((el) => el.classList.add("dim"));
  const p = G.N[G.idx[id]];
  if (center && S.net.T) { const net = $("#net"), T = S.net.T; T.k = Math.max(T.k, 1.25); T.x = net.clientWidth * (net.clientWidth > 900 ? 0.36 : 0.5) - p.x * T.k; T.y = net.clientHeight * (net.clientWidth > 900 ? 0.5 : 0.3) - p.y * T.k; S.net.apply(); }
  if (p.t === "co") openCompany(p.c.ticker, true);
  else if (p.t === "ins") openInsider(id.slice(2));
  else openSector(id.slice(2));
}

/* ---------- panels ---------- */
function closePanel() { $$(".panel,.scrim").forEach((x) => x.remove()); }
function panel(head, body, modal) {
  closePanel();
  const v = $("#view");
  if (modal) { const s = document.createElement("div"); s.className = "scrim"; s.onclick = closePanel; v.appendChild(s); }
  const el = document.createElement("aside"); el.className = "panel" + (modal ? " modal" : "");
  el.innerHTML = `<div class="ph">${head}<button class="x" aria-label="Fermer">${ic("x", 16)}</button></div><div class="pb">${body}</div>`;
  (S.view === "network" ? $("#net") : v).appendChild(el);
  $(".x", el).onclick = () => { closePanel(); if (S.view === "network") clearSel(); };
  $$("[data-co]", el).forEach((b) => (b.onclick = () => (S.view === "network" && S.graph?.idx["c:" + b.dataset.co] != null ? selectNode("c:" + b.dataset.co, true) : openCompany(b.dataset.co))));
  $$("[data-in]", el).forEach((b) => (b.onclick = () => { if (S.view === "network" && S.graph?.idx["i:" + b.dataset.in] != null) selectNode("i:" + b.dataset.in, true); else { S.net.focus = "i:" + b.dataset.in; S.net.f = "tous"; go("network"); } }));
  document.onkeydown = (e) => { if (e.key === "Escape") { closePanel(); if (S.view === "network") clearSel(); } };
}
function openCompany(t, inNet) {
  const c = S.co[t]; if (!c) return;
  const e = c.top, a = e.ai, o = c.last.outcome || {}, ti = tier(e);
  const circ = 2 * Math.PI * 30, scv = a ? a.score : 0;
  const li = (xs) => (xs || []).map((x) => `<li>${esc(x)}</li>`).join("") || "<li>–</li>";
  const pos = (x) => x.pct_own_increase == null ? "" : " · " + (x.pct_own_increase >= 999 ? "nouvelle position" : "+" + Math.round(x.pct_own_increase) + " %");
  panel(`<div><h2 class="mono">${esc(c.ticker)}</h2><p>${esc(title(c.issuer))} · ${esc(sectName(c.sector))}</p></div>`, `
    <div class="gauge"><div class="g"><svg width="70" height="70" viewBox="0 0 70 70"><circle cx="35" cy="35" r="30" fill="none" stroke="rgba(139,173,165,.15)" stroke-width="3"/>${a ? `<circle cx="35" cy="35" r="30" fill="none" stroke="${ti === "s" ? EM : "#F1F5F3"}" stroke-width="3" stroke-linecap="round" stroke-dasharray="${f1((circ * scv) / 100)} ${f1(circ)}" transform="rotate(-90 35 35)"/>` : ""}</svg><b style="color:${ti === "s" ? EM : "var(--tx)"}">${a ? a.score : "…"}</b></div>
      <div><div style="font-weight:500">${a ? "Note IA · " + esc(TYPES[a.type_achat] || a.type_achat) : "Note IA en attente"}</div><div class="mut mono" style="font-size:12px;margin-top:3px">règle ${e.baseline ?? "–"} / 100${a ? " · dilution " + esc(a.risque_dilution === "eleve" ? "élevée" : a.risque_dilution) : ""}</div></div></div>
    ${a ? `<div class="sec"><h5>Analyse</h5><p>${esc(a.these)}</p></div><div class="sec"><h5>Pour</h5><ul class="up">${li(a.signaux_positifs)}</ul></div><div class="sec"><h5>Contre</h5><ul class="dn">${li(a.signaux_negatifs)}</ul></div>${a.catalyseur ? `<div class="sec"><h5>Catalyseur</h5><p>${esc(a.catalyseur)}</p></div>` : ""}` : ""}
    <div class="sec"><h5>Société</h5><div class="kvs"><div class="kv"><span>Capitalisation</span><b>${money(c.mcap)}</b></div><div class="kv"><span>Achats d'initiés</span><b>${money(c.value)}</b></div>
      <div class="kv"><span>Cours 20 j avant</span><b class="${cls(e.ret_20d)}">${pct(e.ret_20d)}</b></div><div class="kv"><span>vs plus haut 52 sem.</span><b>${pct(e.pct_from_52w_high)}</b></div>
      <div class="kv"><span>Résultat 5 j net</span><b class="${cls(o.net5)}">${pct(o.net5)}</b></div><div class="kv"><span>Résultat 21 j net</span><b class="${cls(o.net21)}">${pct(o.net21)}</b></div></div></div>
    <div class="sec"><h5>Transactions déclarées</h5><div class="links">${c.events.slice(0, 8).map((x) => `<div class="lk"><i style="background:${tier(x) === "s" ? EM : SAGE}"></i><span>${esc(title(x.owners.map((o) => o.name).join(", ")))}<br><span class="mut mono" style="font-size:11.5px">${fdate(x.filing_date)} · ${money(x.value)}${x.avg_price ? " à " + x.avg_price.toFixed(2) + " $" : ""}${pos(x)}</span></span></div>`).join("")}</div></div>
    <div class="sec"><h5>Dirigeants liés</h5><div class="links">${[...c.insiders].map((n) => `<button data-in="${esc(n)}"><i style="background:${S.ins[n]?.cos.length > 1 ? CY : "#4E6964"}"></i>${esc(title(n))}${S.ins[n]?.cos.length > 1 ? `<span class="mut mono" style="margin-left:auto;font-size:11px">${S.ins[n].cos.length} sociétés</span>` : ""}</button>`).join("")}</div></div>
    ${c.last.url ? `<a class="btn" href="${esc(c.last.url)}" target="_blank" rel="noopener">Dépôts Form 4 à la SEC ${ic("ext", 14)}</a>` : ""}
    <p class="note" style="margin:0">Signal de recherche, pas un conseil financier.</p>`, !inNet);
}
function openInsider(n) {
  const I = S.ins[n]; if (!I) return;
  const cos = I.cos.map((t) => S.co[t]);
  const tot = cos.reduce((s, c) => s + c.events.filter((e) => e.owners.some((o) => o.name === n)).reduce((a, e) => a + (e.value || 0) / Math.max(1, e.owners.length), 0), 0);
  panel(`<div><h2>${esc(title(n))}</h2><p>Initié · ${cos.length} société${cos.length > 1 ? "s" : ""}</p></div>`, `
    <div class="kvs"><div class="kv"><span>Achats déclarés</span><b>${money(tot)}</b></div><div class="kv"><span>Sociétés</span><b>${cos.length}</b></div></div>
    <div class="sec"><h5>Sociétés</h5><div class="rows">${cos.map((c) => `<button class="row" style="grid-template-columns:38px minmax(0,1fr) auto" data-co="${esc(c.ticker)}">${scBox(c.top)}<div class="mn"><span class="tk">${esc(c.ticker)}</span><div class="co">${esc(title(c.issuer))}</div></div><span class="r">${money(c.value)}</span></button>`).join("")}</div></div>
    <p class="note" style="margin:0">Le rôle exact (PDG, administrateur…) n'est pas fourni par la source actuelle.</p>`);
}
function openSector(s) {
  const cos = Object.values(S.co).filter((c) => c.sector === s).sort((a, b) => (b.top.ai?.score ?? 0) - (a.top.ai?.score ?? 0));
  const sc = cos.filter((c) => c.top.ai).map((c) => c.top.ai.score);
  panel(`<div><h2>${esc(sectName(s))}</h2><p>Secteur · ${cos.length} sociétés avec achats d'initiés</p></div>`, `
    <div class="kvs"><div class="kv"><span>Note IA moyenne</span><b>${sc.length ? Math.round(sc.reduce((a, b) => a + b, 0) / sc.length) : "–"}</b></div><div class="kv"><span>Montant acheté</span><b>${money(cos.reduce((a, c) => a + c.value, 0))}</b></div></div>
    <div class="sec"><h5>Sociétés</h5><div class="rows">${cos.slice(0, 30).map((c) => `<button class="row" style="grid-template-columns:38px minmax(0,1fr) auto" data-co="${esc(c.ticker)}">${scBox(c.top)}<div class="mn"><span class="tk">${esc(c.ticker)}</span><div class="co">${esc(title(c.issuer))}</div></div><span class="r">${money(c.value)}</span></button>`).join("")}</div></div>`);
}

/* ---------- markets ---------- */
function vMarkets() {
  const A = S.mk?.assets || [];
  const kinds = ["Indice", "Secteur", "Volatilité", "Taux", "Matière", "Crypto"];
  const k = S.mkf || "Tous";
  const list = k === "Tous" ? A : A.filter((a) => a.kind === k);
  page(`${A.length ? `<div class="chips" style="margin-bottom:16px">${["Tous", ...kinds.filter((x) => A.some((a) => a.kind === x))].map((x) => `<button class="chip" data-k="${x}" aria-pressed="${k === x}">${x}</button>`).join("")}</div>
    <div class="grid g4">${list.map(kpi).join("")}</div>
    <div class="card tcard"><div class="ch"><h3>Performances</h3></div><div class="tw"><table class="t"><thead><tr><th style="text-align:left">Actif</th><th>Dernier</th><th>1 j</th><th>1 sem.</th><th>1 mois</th><th>1 an</th><th class="hs">90 j</th></tr></thead><tbody>
      ${list.map((a) => `<tr><td style="text-align:left"><span class="nm2">${esc(a.name)}</span> <span class="mut">${esc(a.symbol)}</span></td><td>${num(a.last)}</td><td class="${cls(a.d1)}">${pct(a.d1, 2)}</td><td class="${cls(a.w1)}">${pct(a.w1)}</td><td class="${cls(a.m1)}">${pct(a.m1)}</td><td class="${cls(a.ytd)}">${pct(a.ytd)}</td><td class="hs" style="width:130px;height:30px">${spark(a.spark, 130, 26)}</td></tr>`).join("")}</tbody></table></div></div>`
      : '<div class="card empty">Les données de marché arrivent avec la prochaine collecte (toutes les 20 minutes en séance).</div>'}
    <p class="note">Cours de clôture quotidiens Yahoo Finance${A[0]?.date ? ", dernière séance " + fdate(A[0].date) : ""}. Pas de temps réel.</p>`);
  $$("[data-k]").forEach((b) => (b.onclick = () => { S.mkf = b.dataset.k; vMarkets(); }));
}

/* ---------- activity ---------- */
function vActivity() {
  const F = { tous: () => true, forts: (e) => tier(e) === "s", cluster: (e) => e.n_insiders_30d >= 2, gros: (e) => e.value >= 250000, attente: (e) => !e.ai };
  const f = S.act.f, ev = S.ev.filter(F[f]);
  const ch = [["tous", "Tous"], ["forts", "IA ≥ 65"], ["cluster", "Achats groupés"], ["gros", "≥ 250 k$"], ["attente", "En attente IA"]];
  page(`<div class="chips" style="margin-bottom:16px">${ch.map(([k, l]) => `<button class="chip" data-f="${k}" aria-pressed="${f === k}">${l}<span>${S.ev.filter(F[k]).length}</span></button>`).join("")}</div>
    <div class="card tcard">${ev.length ? `<div class="tw"><table class="t"><thead><tr><th>IA</th><th style="text-align:left">Société</th><th style="text-align:left" class="hs">Initié</th><th>Dépôt</th><th>Montant</th><th class="hs">Position</th><th>Règle</th><th>5 j net</th><th>21 j net</th></tr></thead><tbody>
      ${ev.slice(0, 400).map((e) => { const o = e.outcome || {}; return `<tr data-co="${esc(e.ticker)}"><td>${scBox(e)}</td><td style="text-align:left"><span class="tk">${esc(e.ticker)}</span> <span class="nm2 mut">${esc(title(e.issuer).slice(0, 30))}</span></td><td style="text-align:left" class="hs nm2">${esc(title(e.owners[0]?.name).slice(0, 26))}${e.n_insiders_30d >= 2 ? ` <span class="pos mono">+${e.n_insiders_30d - 1}</span>` : ""}</td><td class="mut">${fdate(e.filing_date)}</td><td>${money(e.value)}</td><td class="hs">${e.pct_own_increase == null ? "–" : e.pct_own_increase >= 999 ? "nouv." : "+" + Math.round(e.pct_own_increase) + " %"}</td><td class="mut">${e.baseline ?? "–"}</td><td class="${cls(o.net5)}">${pct(o.net5)}</td><td class="${cls(o.net21)}">${pct(o.net21)}</td></tr>`; }).join("")}</tbody></table></div>` : '<div class="empty">Aucun achat pour ce filtre.</div>'}</div>
    <p class="note">Achats en bourse (code P) déclarés sur Form 4, small caps US de 300 M$ à 2 Md$. Résultats relatifs au Russell 2000 (IWM), entrée à l'ouverture suivant le dépôt, nets de 0,6 % de frais.</p>`);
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
  const hz = (h) => { const x = st.horizons?.[h] || { n: 0 }, t = (y) => y?.terciles; return `<tr><td style="text-align:left">${h} jours</td><td>${x.n}</td><td class="${cls(t(x.ai)?.spread)}">${pct(t(x.ai)?.spread, 2)}</td><td>${t(x.ai)?.t ?? "–"}</td><td class="${cls(t(x.baseline)?.spread)}">${pct(t(x.baseline)?.spread, 2)}</td><td>${t(x.baseline)?.t ?? "–"}</td></tr>`; };
  const uv = S.mk?.unusual_volume || [];
  page(`<div class="grid g21">
      <div class="card"><div class="ch"><h3>L'IA bat-elle une règle simple ?</h3><span class="lbl">protocole fixé le 1er déc. 2026</span></div>
        <p class="insight" style="margin:0 0 14px">Chaque achat est noté au moment du dépôt par <b>Claude</b> et par une <b>règle fixe</b> (achats groupés, taille, hausse de position, achat après une baisse). On compare ensuite la performance nette du tiers le mieux noté et du tiers le moins bien noté.</p>
        <div class="tw"><table class="t"><thead><tr><th style="text-align:left">Horizon</th><th>Achats mûrs</th><th>Écart IA</th><th>t IA</th><th>Écart règle</th><th>t règle</th></tr></thead><tbody class="static">${hz("5")}${hz("21")}${hz("63")}</tbody></table></div>
        <p class="note" style="margin-top:12px">Sous 300 achats mûrs, les écarts sont encore du bruit. Objectif ${st.target_events || 3600} achats à 21 jours, soit 12 à 24 mois. Un t au-dessus de 2 commence à compter.</p></div>
      <div class="card"><div class="ch"><h3>Distribution des notes</h3><span class="lbl">${sc.length} notés</span></div>
        <svg viewBox="0 0 300 150" class="hist">${bins.map((b, i) => `<rect x="${i * 30 + 3}" y="${f1(130 - (b / bmax) * 118)}" width="24" height="${f1((b / bmax) * 118 + 0.5)}" rx="2" fill="${i >= 7 ? EM : i === 6 ? "rgba(0,214,160,.45)" : "rgba(139,173,165,.32)"}"/>`).join("")}${[0, 50, 100].map((v) => `<text x="${v * 3}" y="146" text-anchor="${v === 0 ? "start" : v === 100 ? "end" : "middle"}">${v}</text>`).join("")}</svg>
        <div class="kvs" style="margin-top:12px">${Object.entries(types).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `<div class="kv"><span>${esc(TYPES[k] || k)}</span><b>${v}</b></div>`).join("")}</div></div>
    </div>
    <div class="grid g2">
      <div class="card"><div class="ch"><h3>Meilleures convictions de l'IA</h3></div>${best.map((e) => `<button class="row" style="grid-template-columns:38px minmax(0,1fr);align-items:start;padding:10px 8px" data-co="${esc(e.ticker)}">${scBox(e)}<div class="mn"><div class="l1"><span class="tk">${esc(e.ticker)}</span><span class="co">${esc(title(e.issuer))}</span></div><div class="th">${esc(e.ai.these)}</div></div></button>`).join("") || '<div class="empty">En attente.</div>'}</div>
      <div class="stack">
        <div class="card"><div class="ch"><h3>Anomalies de volume</h3><span class="lbl">achats récents</span></div>${uv.length ? uv.slice(0, 6).map((u) => `<button class="row" style="grid-template-columns:56px minmax(0,1fr) auto;min-height:40px" data-co="${esc(u.ticker)}"><span class="tk">${esc(u.ticker)}</span><span class="co">${esc(title(u.issuer))}</span><span class="r"><span class="pos">${u.ratio}×</span> vol.</span></button>`).join("") : `<div class="empty">${S.mk ? "Aucune anomalie aujourd'hui." : "Disponible au prochain passage."}</div>`}</div>
        <div class="card"><div class="ch"><h3>Risque de dilution détecté</h3></div><div class="kvs">${["faible", "moyen", "eleve", "inconnu"].map((k) => `<div class="kv"><span>${k === "eleve" ? "élevé" : k}</span><b class="${k === "eleve" && dil[k] ? "neg" : ""}">${dil[k] || 0}</b></div>`).join("")}</div></div>
      </div>
    </div>`);
  wireRows($("#view"));
}

/* ---------- portfolio ---------- */
function vPortfolio() {
  const P = S.mk?.paper;
  page(`<div class="grid g4">
      <div class="card kpi"><div class="nm">Positions suivies</div><div class="v">${P?.n ?? 0}</div><div class="d mut">${P?.open ?? 0} en cours</div></div>
      <div class="card kpi"><div class="nm">Rendement moyen</div><div class="v ${cls(P?.avg_ret)}">${pct(P?.avg_ret, 2)}</div><div class="d mut">par position</div></div>
      <div class="card kpi"><div class="nm">Russell 2000, mêmes dates</div><div class="v ${cls(P?.avg_bench)}">${pct(P?.avg_bench, 2)}</div><div class="d mut">IWM</div></div>
      <div class="card kpi"><div class="nm">Battent l'indice</div><div class="v">${P?.n ? Math.round(P.hit * 100) + " %" : "–"}</div><div class="d mut">des positions</div></div>
    </div>
    <div class="card tcard"><div class="ch"><h3>Portefeuille papier · signaux IA ≥ ${P?.threshold ?? 65}</h3><span class="pill">fictif</span></div>
      ${P?.positions?.length ? `<div class="tw"><table class="t"><thead><tr><th style="text-align:left">Société</th><th>IA</th><th>Entrée</th><th>Prix</th><th>Jours</th><th>Rendement</th><th>IWM</th><th>Écart</th></tr></thead><tbody>${P.positions.map((p) => `<tr data-co="${esc(p.ticker)}"><td style="text-align:left"><span class="tk">${esc(p.ticker)}</span> <span class="nm2 mut">${esc(title(p.issuer).slice(0, 28))}</span></td><td class="pos">${p.score}</td><td class="mut">${fdate(p.entry_date)}</td><td>${p.entry.toFixed(2)}</td><td>${p.days}${p.open ? ' <span class="mut">·</span>' : ""}</td><td class="${cls(p.ret)}">${pct(p.ret)}</td><td class="${cls(p.bench)}">${pct(p.bench)}</td><td class="${cls(p.bench == null ? null : p.ret - p.bench)}">${p.bench == null ? "–" : pct(p.ret - p.bench)}</td></tr>`).join("")}</tbody></table></div>`
        : '<div class="empty">Aucune position encore : le portefeuille papier « achète » chaque signal noté 65 ou plus à l\'ouverture suivante.</div>'}</div>
    <p class="note">Portefeuille fictif, aucun ordre réel : chaque achat noté ${P?.threshold ?? 65} ou plus par l'IA est « acheté » à l'ouverture du jour suivant le dépôt, à poids égal, et gardé ${P?.hold_days ?? 21} jours de bourse. Frais non déduits ici. Pas un conseil financier.</p>`);
  $$("tr[data-co]").forEach((r) => (r.onclick = () => openCompany(r.dataset.co)));
}

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
load();
