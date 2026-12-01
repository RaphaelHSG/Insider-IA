"use strict";
/* Insider: three views (Network, Buys, Results) and one detail panel. All data comes from the pipeline in data/. */
const S = { ev: [], st: null, mk: null, view: "network", f: "all", nf: "all" };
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

const VIEWS = [["network", "Network"], ["buys", "Buys"], ["results", "Results"]];
function render() {
  $("#tabs").innerHTML = VIEWS.map(([k, l]) => `<button data-v="${k}" ${S.view === k ? 'aria-current="page"' : ""}>${l}</button>`).join("");
  $$("#tabs button").forEach((b) => (b.onclick = () => { if (S.view !== b.dataset.v) { S.view = b.dataset.v; render(); } }));
  ({ network: vNetwork, buys: vBuys, results: vResults })[S.view]();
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
    $$("[data-c]", box).forEach((b) => (b.onclick = () => { box.hidden = true; q.value = ""; q.blur(); openCompany(b.dataset.c); }));
    $$("[data-i]", box).forEach((b) => (b.onclick = () => { box.hidden = true; q.value = ""; q.blur(); openInsider(b.dataset.i); }));
  };
  q.onblur = () => setTimeout(() => (box.hidden = true), 200);
  q.onkeydown = (e) => { if (e.key === "Enter") $("button", box)?.click(); };
}
document.addEventListener("keydown", (e) => { if (e.key === "Escape") { closePanel(); clearSel(); } });

/* ---------- Network ---------- */
function vNetwork() {
  const since = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
  let all = Object.values(S.co).filter((c) => c.last.filing_date >= since);
  if (!all.length) all = Object.values(S.co);
  const strongN = all.filter((c) => c.best?.ai.score >= 65).length, clusterN = all.filter((c) => c.insiders.size >= 2).length;
  let cos = S.nf === "strong" ? all.filter((c) => c.best?.ai.score >= 65) : S.nf === "cluster" ? all.filter((c) => c.insiders.size >= 2) : all;
  cos = cos.slice(0, 160);
  $("#view").innerHTML = `<div class="net" id="net"><svg><g id="world"></g></svg>
    <div class="key"><h2>Who is buying their own stock</h2><p>Each circle is a US small cap where an executive or director bought shares on the open market in the last 60 days, grouped by sector. Filled green means the AI rates the buy 65 or higher.</p></div>
    <div class="nfil seg">${[["all", "All", all.length], ["strong", "AI 65+", strongN], ["cluster", "Several insiders", clusterN]].map(([k, l, n]) => `<button data-nf="${k}" aria-pressed="${S.nf === k}">${l}<span>${n}</span></button>`).join("")}</div>
    <div class="legend"><span><i style="background:${EM}"></i>AI 65+</span><span><i style="border:1.3px solid #ECF1EF"></i>Scored below 65</span><span><i style="border:1.3px dashed #6E7F7B"></i>Not scored yet</span><span><i style="background:#56676A;width:6px;height:6px"></i>Insider</span></div>
    <div class="zoom"><button id="zi" aria-label="Zoom in">+</button><button id="zo" aria-label="Zoom out">−</button><button id="zf" aria-label="Fit">⤢</button></div></div>`;
  $$("[data-nf]").forEach((b) => (b.onclick = () => { S.nf = b.dataset.nf; closePanel(); vNetwork(); }));
  if (!cos.length) { $("#net").insertAdjacentHTML("beforeend", '<div class="empty" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center">No buys in this filter yet.</div>'); return; }

  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const N = [], E = [], idx = {};
  const add = (n) => { idx[n.id] = N.length; N.push(Object.assign({ vx: 0, vy: 0 }, n)); };
  const sectors = [...new Set(cos.map((c) => c.sector))].sort((a, b) => cos.filter((c) => c.sector === b).length - cos.filter((c) => c.sector === a).length);
  const R0 = 110 + Math.sqrt(cos.length) * 21;
  sectors.forEach((s, i) => { const a = -Math.PI / 2 + (i / sectors.length) * Math.PI * 2; add({ id: "s:" + s, t: "sct", label: s, x: R0 * Math.cos(a), y: R0 * Math.sin(a), fixed: true, r: 4, n: cos.filter((c) => c.sector === s).length }); });
  cos.forEach((c) => {
    const s = N[idx["s:" + c.sector]], a = rnd() * 6.28, r = Math.max(5, Math.min(14, 3.5 + Math.sqrt(c.value) / 75));
    add({ id: "c:" + c.ticker, t: "co", label: c.ticker, x: s.x * 1.4 + Math.cos(a) * 30, y: s.y * 1.4 + Math.sin(a) * 30, ax: s.x * 1.42, ay: s.y * 1.42, r, c });
    E.push({ a: "s:" + c.sector, b: "c:" + c.ticker, k: "sec", len: 55 + r * 2.5 });
  });
  const use = {};
  cos.forEach((c) => c.insiders.forEach((n) => (use[n] ||= []).push(c.ticker)));
  Object.entries(use).forEach(([n, ts]) => {
    const c0 = N[idx["c:" + ts[0]]], a = rnd() * 6.28;
    add({ id: "i:" + n, t: "ins", label: title(n), x: c0.x + Math.cos(a) * 30, y: c0.y + Math.sin(a) * 30, r: ts.length > 1 ? 3.5 : 2.5, multi: ts.length > 1 });
    ts.forEach((t) => E.push({ a: "i:" + n, b: "c:" + t, k: "ins", len: 26 + rnd() * 10 }));
  });
  for (let it = 0; it < 240; it++) {
    const al = 1 - it / 240;
    for (let i = 0; i < N.length; i++) for (let j = i + 1; j < N.length; j++) {
      const p = N[i], q = N[j]; let dx = q.x - p.x, dy = q.y - p.y; const d2 = dx * dx + dy * dy + 0.01;
      if (d2 > 60000) continue;
      const rr = p.r + q.r + 12, f = (p.t === "ins" && q.t === "ins" ? 200 : 750) / d2 + (d2 < rr * rr ? 0.8 : 0), d = Math.sqrt(d2);
      dx /= d; dy /= d; p.vx -= dx * f; p.vy -= dy * f; q.vx += dx * f; q.vy += dy * f;
    }
    for (const e of E) {
      const p = N[idx[e.a]], q = N[idx[e.b]]; let dx = q.x - p.x, dy = q.y - p.y; const d = Math.sqrt(dx * dx + dy * dy) || 1, f = (d - e.len) * 0.05;
      dx /= d; dy /= d; if (!p.fixed) { p.vx += dx * f; p.vy += dy * f; } if (!q.fixed) { q.vx -= dx * f; q.vy -= dy * f; }
    }
    for (const p of N) { if (p.fixed) continue; if (p.t === "co") { p.vx += (p.ax - p.x) * 0.02; p.vy += (p.ay - p.y) * 0.02; } const sp = Math.hypot(p.vx, p.vy), k = Math.min(12, sp) / (sp || 1); p.x += p.vx * k * al; p.y += p.vy * k * al; p.vx *= 0.5; p.vy *= 0.5; }
  }
  S.g = { N, E, idx };
  const curve = (p, q, b) => { const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2, dx = q.x - p.x, dy = q.y - p.y; return `M${f1(p.x)} ${f1(p.y)}Q${f1(mx - dy * b)} ${f1(my + dx * b)} ${f1(q.x)} ${f1(q.y)}`; };
  let g = "", lab = "";
  E.forEach((e, k) => { g += `<path class="edge${e.k === "sec" ? " sec" : ""}" data-e="${k}" d="${curve(N[idx[e.a]], N[idx[e.b]], e.k === "sec" ? 0.08 : 0.18)}"/>`; });
  N.forEach((p) => {
    const x = f1(p.x), y = f1(p.y);
    if (p.t === "sct") {
      const L = Math.hypot(p.x, p.y) || 1, ux = p.x / L, uy = p.y / L, lx = p.x - ux * 22, ly = p.y - uy * 22 + (uy < -0.3 ? 8 : uy > 0.3 ? -6 : 2);
      g += `<g class="nd sct" data-n="${esc(p.id)}"><circle cx="${x}" cy="${y}" r="12" fill="transparent"/><circle cx="${x}" cy="${y}" r="3.5" fill="#6E7F7B"/></g>`;
      lab += `<g class="slab"><text x="${f1(lx)}" y="${f1(ly)}" text-anchor="middle">${esc(p.label)}</text><text class="sn" x="${f1(lx)}" y="${f1(ly + 13)}" text-anchor="middle">${p.n}</text></g>`;
    } else if (p.t === "co") {
      const t = tier(p.c.top);
      const st = t === "s" ? `fill="${EM}" stroke="${EM}"` : t === "m" ? `fill="#0B0F10" stroke="#ECF1EF" stroke-width="1.3"` : `fill="#0B0F10" stroke="#6E7F7B" stroke-width="1.2" stroke-dasharray="2 2"`;
      g += `<g class="nd co ${t}" data-n="${esc(p.id)}"><circle cx="${x}" cy="${y}" r="${f1(p.r + 6)}" fill="transparent"/><circle cx="${x}" cy="${y}" r="${f1(p.r)}" ${st}/><text x="${x}" y="${f1(p.y - p.r - 6)}" text-anchor="middle">${esc(p.label)}</text></g>`;
    } else {
      g += `<g class="nd ins" data-n="${esc(p.id)}"><circle cx="${x}" cy="${y}" r="9" fill="transparent"/><circle cx="${x}" cy="${y}" r="${p.r}" fill="${p.multi ? "#AEBBB7" : "#56676A"}"/><text class="il" x="${f1(p.x + 6)}" y="${f1(p.y + 3.5)}">${esc(p.label)}</text></g>`;
    }
  });
  $("#world").innerHTML = g + lab;
  interact();
}
function interact() {
  const net = $("#net"), world = $("#world"), { N } = S.g, T = (S.T = { k: 1, x: 0, y: 0 });
  const apply = () => { world.setAttribute("transform", `translate(${f1(T.x)} ${f1(T.y)}) scale(${T.k.toFixed(3)})`); net.classList.toggle("zin", T.k > 1.7); };
  S.apply = apply;
  const fit = () => {
    const W = net.clientWidth, H = net.clientHeight, top = W > 900 ? 40 : 90;
    const xs = N.map((p) => p.x), ys = N.map((p) => p.y), x0 = Math.min(...xs) - 50, x1 = Math.max(...xs) + 50, y0 = Math.min(...ys) - 50, y1 = Math.max(...ys) + 60;
    T.k = Math.min(W / (x1 - x0), (H - top - 60) / (y1 - y0), 1.6); T.x = W / 2 - ((x0 + x1) / 2) * T.k; T.y = top + (H - top - 40) / 2 - ((y0 + y1) / 2) * T.k; apply();
  };
  const zoomAt = (f, cx, cy) => { const k = Math.max(0.3, Math.min(5, T.k * f)); T.x = cx - ((cx - T.x) * k) / T.k; T.y = cy - ((cy - T.y) * k) / T.k; T.k = k; apply(); };
  const ease = (fn) => { world.classList.add("ease"); fn(); setTimeout(() => world.classList.remove("ease"), 500); };
  fit();
  $("#zi").onclick = () => ease(() => zoomAt(1.4, net.clientWidth / 2, net.clientHeight / 2));
  $("#zo").onclick = () => ease(() => zoomAt(1 / 1.4, net.clientWidth / 2, net.clientHeight / 2));
  $("#zf").onclick = () => ease(fit);
  S.ease = ease;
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
    if (moved <= 5 && e.type === "pointerup" && !ptr.size) { const el = document.elementFromPoint(e.clientX, e.clientY)?.closest(".nd"); if (el) select(el.dataset.n); else { clearSel(); closePanel(); } }
  };
  net.addEventListener("pointerup", up); net.addEventListener("pointercancel", up);
  let tip = null;
  function hover(e) {
    tip?.remove(); tip = null;
    const el = e.target.closest?.(".nd"); if (!el || e.pointerType === "touch") return;
    const p = S.g.N[S.g.idx[el.dataset.n]], r = net.getBoundingClientRect();
    tip = document.createElement("div"); tip.className = "tip";
    tip.innerHTML = p.t === "co" ? `<span class="mono">${esc(p.c.ticker)}</span> ${esc(cname(p.c.issuer))}<small>${p.c.top.ai ? "AI " + p.c.top.ai.score : "Not scored yet"} · ${money(p.c.value)} · ${many(p.c.insiders.size, "insider", "insiders")}</small>`
      : p.t === "ins" ? `${esc(p.label)}<small>${esc(S.ins[p.id.slice(2)].join(", "))}</small>` : `${esc(p.label)}<small>${many(p.n, "company", "companies")}</small>`;
    net.appendChild(tip); tip.style.left = Math.min(e.clientX - r.left + 14, r.width - 270) + "px"; tip.style.top = e.clientY - r.top + 14 + "px";
  }
  net.addEventListener("pointerleave", () => { tip?.remove(); tip = null; });
  window.onresize = () => S.view === "network" && fit();
}
function clearSel() { $$("#world .dim,#world .sel,#world .on").forEach((x) => x.classList.remove("dim", "sel", "on")); $("#net")?.classList.remove("focus"); }
function select(id) {
  const G = S.g; if (!G || G.idx[id] == null) return;
  clearSel();
  const nb = new Set([id]);
  G.E.forEach((e, k) => { if (e.a === id || e.b === id) { nb.add(e.a); nb.add(e.b); $(`[data-e="${k}"]`).classList.add("on"); } });
  $$("#world .nd").forEach((el) => { const on = nb.has(el.dataset.n); el.classList.toggle("dim", !on); el.classList.toggle("sel", on); });
  $$("#world .edge:not(.on)").forEach((el) => el.classList.add("dim"));
  $("#net").classList.add("focus");
  const p = G.N[G.idx[id]], net = $("#net"), W = net.clientWidth, wide = W > 900, T = S.T;
  S.ease(() => { T.k = Math.max(T.k, 1.25); T.x = (wide ? (W - 420) / 2 : W / 2) - p.x * T.k; T.y = net.clientHeight * (wide ? 0.5 : 0.3) - p.y * T.k; S.apply(); });
  if (p.t === "co") openCompany(p.c.ticker, true); else if (p.t === "ins") openInsider(id.slice(2), true); else openSector(id.slice(2));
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
  $$("[data-co]", el).forEach((b) => (b.onclick = () => (S.view === "network" && S.g?.idx["c:" + b.dataset.co] != null ? select("c:" + b.dataset.co) : openCompany(b.dataset.co))));
  $$("[data-in]", el).forEach((b) => (b.onclick = () => (S.view === "network" && S.g?.idx["i:" + b.dataset.in] != null ? select("i:" + b.dataset.in) : openInsider(b.dataset.in))));
}
function openCompany(t, inNet) {
  const c = S.co[t]; if (!c) return;
  const e = c.top, a = e.ai, o = c.last.outcome || {};
  const li = (xs) => (xs || []).map((x) => `<li>${esc(x)}</li>`).join("");
  panel(`<h2><span class="mono">${esc(c.ticker)}</span> · ${esc(cname(c.issuer))}</h2><p>${esc(c.sector)}${c.industry && c.industry !== c.sector ? " · " + esc(title(c.industry)) : ""}</p>`, `
    <div class="score">${sc(e)}<div><b>${a ? (a.score >= 65 ? "Strong signal" : "Below the 65 threshold") : "Not scored yet"}</b><span>${a ? esc(TYPES[a.type_achat] || a.type_achat) + " · dilution risk " + esc(DIL[a.risque_dilution] || a.risque_dilution) + " · simple rule " + Math.round(e.baseline ?? 0) : "Rule score " + Math.round(e.baseline ?? 0)}</span></div></div>
    ${a ? `<div class="blk"><h4>Why</h4><p>${esc(a.these)}</p></div>
      ${a.signaux_positifs?.length ? `<div class="blk"><h4>For</h4><ul>${li(a.signaux_positifs)}</ul></div>` : ""}
      ${a.signaux_negatifs?.length ? `<div class="blk"><h4>Against</h4><ul>${li(a.signaux_negatifs)}</ul></div>` : ""}
      ${a.catalyseur && !/^(none|aucun)/i.test(a.catalyseur) ? `<div class="blk"><h4>Catalyst</h4><p>${esc(a.catalyseur)}</p></div>` : ""}` : ""}
    <div class="blk"><h4>Numbers</h4><div class="kv"><div><span>Market cap</span><b>${money(c.mcap)}</b></div><div><span>Insider buying</span><b>${money(c.value)}</b></div>
      <div><span>Stock, 20 days before</span><b class="${cls(e.ret_20d)}">${pct(e.ret_20d)}</b></div><div><span>From 52-week high</span><b>${pct(e.pct_from_52w_high)}</b></div>
      <div><span>After 5 days, vs IWM</span><b class="${cls(o.net5)}">${pct(o.net5)}</b></div><div><span>After 21 days, vs IWM</span><b class="${cls(o.net21)}">${pct(o.net21)}</b></div></div></div>
    <div class="blk"><h4>Purchases</h4><div class="tx">${c.events.slice(0, 8).map((x) => `<div>${esc(title(x.owners.map((w) => w.name).join(", ")))}<small>${fdate(x.filing_date)} · ${money(x.value)}${x.avg_price ? " at $" + x.avg_price.toFixed(2) : ""}${x.pct_own_increase == null ? "" : x.pct_own_increase >= 999 ? " · new position" : " · stake +" + Math.round(x.pct_own_increase) + "%"}</small></div>`).join("")}</div></div>
    ${[...c.insiders].some((n) => S.ins[n].length > 1) ? `<div class="blk"><h4>Insiders also buying elsewhere</h4><div class="lnk">${[...c.insiders].filter((n) => S.ins[n].length > 1).map((n) => `<button data-in="${esc(n)}">${esc(title(n))}<span>${S.ins[n].length} companies</span></button>`).join("")}</div></div>` : ""}
    ${c.last.url ? `<a class="btn" href="${esc(c.last.url)}" target="_blank" rel="noopener">Filings on SEC EDGAR ↗</a>` : ""}`, !inNet);
}
function openInsider(n, inNet) {
  const ts = S.ins[n]; if (!ts) return;
  panel(`<h2>${esc(title(n))}</h2><p>Insider · ${many(ts.length, "company", "companies")}</p>`,
    `<div class="lnk">${ts.map((t) => S.co[t]).map((c) => `<button data-co="${esc(c.ticker)}"><span style="color:var(--tx)"><span class="mono">${esc(c.ticker)}</span> ${esc(cname(c.issuer))}</span><span>${c.top.ai ? "AI " + c.top.ai.score : "–"}</span></button>`).join("")}</div>
    <p class="note" style="margin:0">The insider's exact role is not in the current data source.</p>`, !inNet);
}
function openSector(s) {
  const cos = Object.values(S.co).filter((c) => c.sector === s).sort((a, b) => (b.top.ai?.score ?? 0) - (a.top.ai?.score ?? 0));
  panel(`<h2>${esc(s)}</h2><p>${many(cos.length, "company", "companies")} with insider buying</p>`,
    `<div class="lnk">${cos.map((c) => `<button data-co="${esc(c.ticker)}"><span style="color:var(--tx)"><span class="mono">${esc(c.ticker)}</span> ${esc(cname(c.issuer))}</span><span>${c.top.ai ? "AI " + c.top.ai.score : "–"}</span></button>`).join("")}</div>`);
}

/* ---------- Buys ---------- */
function vBuys() {
  const F = { all: () => true, strong: (e) => tier(e) === "s", cluster: (e) => e.n_insiders_30d >= 2 };
  const ev = S.ev.filter(F[S.f]).slice().sort((a, b) => (b.filing_date > a.filing_date ? 1 : b.filing_date < a.filing_date ? -1 : (b.ai?.score ?? 0) - (a.ai?.score ?? 0)));
  $("#view").innerHTML = `<div class="page"><div class="wrap">
    <div class="h"><h2>Buys</h2></div><p class="lead">Every open-market purchase by an insider of a US small cap ($300M to $2B), newest first, with the AI score out of 100.</p>
    <div class="seg">${[["all", "All"], ["strong", "AI 65+"], ["cluster", "Several insiders"]].map(([k, l]) => `<button data-f="${k}" aria-pressed="${S.f === k}">${l}<span>${S.ev.filter(F[k]).length}</span></button>`).join("")}</div>
    <div class="list">${ev.slice(0, 400).map((e) => { const o = e.outcome || {}, r = o.net21 ?? o.net5; return `<button class="it" data-co="${esc(e.ticker)}">${sc(e)}
      <div><div><span class="t">${esc(e.ticker)}</span><span class="n">${esc(cname(e.issuer))}</span></div><div class="s">${esc(title(e.owners[0]?.name))}${e.n_insiders_30d >= 2 ? ` and ${e.n_insiders_30d - 1} other${e.n_insiders_30d > 2 ? "s" : ""}` : ""} · ${fdate(e.filing_date)}</div></div>
      <div class="v">${money(e.value)}</div><div class="o"><span class="${cls(r)}">${r == null ? "–" : pct(r)}</span><small>${o.net21 != null ? "21 days" : o.net5 != null ? "5 days" : "too early"}</small></div></button>`; }).join("") || '<div class="empty">Nothing here yet.</div>'}</div>
    <p class="note">Returns are measured against the Russell 2000 (IWM), from the open after the filing, net of 0.6% costs. Research signals, not financial advice.</p></div></div>`;
  $$("[data-f]").forEach((b) => (b.onclick = () => { S.f = b.dataset.f; vBuys(); }));
  $$("[data-co]").forEach((b) => (b.onclick = () => openCompany(b.dataset.co)));
}

/* ---------- Results ---------- */
function vResults() {
  const st = S.st || {}, H = st.horizons || {}, tgt = st.target_events || 3600, n21 = H["21"]?.n || 0, P = S.mk?.paper;
  const row = (h) => { const x = H[h] || { n: 0 }, a = x.ai?.terciles, b = x.baseline?.terciles; return `<tr><td>${h} days</td><td>${x.n}</td><td class="${cls(a?.spread)}">${pct(a?.spread, 2)}</td><td class="${cls(b?.spread)}">${pct(b?.spread, 2)}</td></tr>`; };
  $("#view").innerHTML = `<div class="page"><div class="wrap">
    <div class="h"><h2>Results</h2></div><p class="lead">Does the AI pick better buys than a simple rule? Each buy is scored when it is filed, then we wait and compare what happened.</p>
    <div class="stats"><div><b>${S.ev.length}</b><span>Buys tracked</span></div><div><b>${S.ev.filter((e) => e.ai).length}</b><span>Scored by the AI</span></div><div><b class="${S.ev.some((e) => tier(e) === "s") ? "pos" : ""}">${S.ev.filter((e) => tier(e) === "s").length}</b><span>Scored 65 or more</span></div><div><b>${n21}</b><span>With a 21-day result</span></div></div>
    <h3>AI vs simple rule</h3>
    <p class="mut" style="margin:0 0 6px;font-size:13px">Spread = return of the top third of scores minus the bottom third, net, vs IWM. Positive means the ranking works.</p>
    <div class="tw"><table><thead><tr><th>Horizon</th><th>Buys with a result</th><th>AI spread</th><th>Rule spread</th></tr></thead><tbody>${row("5")}${row("21")}${row("63")}</tbody></table></div>
    <div class="bar"><i style="width:${Math.max(0.5, (n21 / tgt) * 100)}%"></i></div>
    <p class="mut" style="margin:0;font-size:12.5px">${n21} of ${tgt.toLocaleString("en-US")} buys needed for a reliable answer at 21 days, roughly 12 to 24 months. Until then, treat these numbers as noise.</p>
    <h3>Paper portfolio</h3>
    <p class="mut" style="margin:0 0 6px;font-size:13px">A simulation, no real money: every buy scored 65+ is bought at the next open and held 21 trading days.</p>
    ${P?.n ? `<div class="stats" style="margin-bottom:10px"><div><b>${P.n}</b><span>Positions</span></div><div><b class="${cls(P.avg_ret)}">${pct(P.avg_ret, 2)}</b><span>Average return</span></div><div><b class="${cls(P.avg_bench)}">${pct(P.avg_bench, 2)}</b><span>IWM, same dates</span></div><div><b>${Math.round(P.hit * 100)}%</b><span>Beat the index</span></div></div>
      <div class="tw"><table><thead><tr><th>Company</th><th>AI</th><th>Entry</th><th>Days</th><th>Return</th><th>vs IWM</th></tr></thead><tbody>${P.positions.map((p) => `<tr class="c" data-co="${esc(p.ticker)}"><td><span class="mono">${esc(p.ticker)}</span></td><td>${p.score}</td><td>${fdate(p.entry_date)}</td><td>${p.days}${p.open ? " · open" : ""}</td><td class="${cls(p.ret)}">${pct(p.ret)}</td><td class="${cls(p.bench == null ? null : p.ret - p.bench)}">${p.bench == null ? "–" : pct(p.ret - p.bench)}</td></tr>`).join("")}</tbody></table></div>`
      : '<div class="empty" style="padding:24px 0;text-align:left">No buy has scored 65 or more yet, so the portfolio is empty.</div>'}
    <p class="note">Research only, not financial advice. Prices: Yahoo Finance daily closes. Filings: SEC Form 4 via Finnhub. Scores: Claude.</p></div></div>`;
  $$("tr[data-co]").forEach((r) => (r.onclick = () => openCompany(r.dataset.co)));
}

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
load();
