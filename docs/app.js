"use strict";
const S = { events: [], stats: null, view: "hub", filter: "tous", focus: null, sel: null };
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const f1 = (x) => Math.round(x * 10) / 10;
const ACC = "#4F8CFF";
const money = (v) => v == null ? "–" : v >= 1e9 ? (v / 1e9).toFixed(2) + " Md$" : v >= 1e6 ? (v / 1e6).toFixed(1) + " M$" : v >= 1e3 ? Math.round(v / 1e3) + " k$" : Math.round(v) + " $";
const pct = (v, d = 1) => v == null ? "–" : (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v * 100).toFixed(d) + " %";
const cls = (v) => v == null ? "" : v > 0 ? "pos" : v < 0 ? "neg" : "";
const fdate = (d) => d ? new Date(d + "T12:00:00").toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) : "–";
const tier = (e) => !e.ai ? "n" : e.ai.score >= 65 ? "s" : e.ai.score >= 45 ? "m" : "w";
const TYPES = { opportuniste: "Opportuniste", routine: "Routine", symbolique: "Symbolique", lie_a_une_emission: "Lié à une émission", fonds_10pct: "Fonds 10 %", incertain: "Incertain" };
const SECT = { "Health Care": ["SAN", "Santé"], Technology: ["TEC", "Technologie"], Finance: ["FIN", "Finance"], Industrials: ["IND", "Industrie"], "Consumer Discretionary": ["CON", "Consommation"], "Consumer Staples": ["CST", "Conso. de base"], Energy: ["ENE", "Énergie"], "Real Estate": ["IMM", "Immobilier"], Utilities: ["UTI", "Services publics"], "Basic Materials": ["MAT", "Matériaux"], Telecommunications: ["TEL", "Télécoms"], Autres: ["DIV", "Autres"] };
const sect = (s) => SECT[s] || ["DIV", "Autres"];

const ICON = {
  hub: '<circle cx="12" cy="12" r="3"/><circle cx="5" cy="5" r="2"/><circle cx="19" cy="5" r="2"/><circle cx="5" cy="19" r="2"/><circle cx="19" cy="19" r="2"/><path d="m6.5 6.5 3.4 3.4M17.5 6.5l-3.4 3.4M6.5 17.5l3.4-3.4M17.5 17.5l-3.4-3.4"/>',
  mark: '<path d="M4.5 17.5 9.5 12l3 2.5 5-7" stroke-width="2"/><circle cx="4.5" cy="17.5" r="1.6" fill="currentColor" stroke="none"/><circle cx="9.5" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="12.5" cy="14.5" r="1.3" fill="currentColor" stroke="none"/><circle cx="18" cy="7" r="3" fill="#4F8CFF" stroke="none"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/>',
  lab: '<path d="M9 3h6M10 3v6.5L4.6 18.4A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.4-2.6L14 9.5V3"/><path d="M7.5 15h9"/>',
  log: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  ext: '<path d="M7 17 17 7M8 7h9v9"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
};
const ic = (k, s = 18, w = 1.75) => `<svg aria-hidden="true" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg>`;

/* ---------- data ---------- */
async function load() {
  try {
    const [e, s] = await Promise.all([
      fetch("data/events.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : [])),
      fetch("data/stats.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
    ]);
    S.events = Array.isArray(e) ? e : []; S.stats = s; S.offline = false;
  } catch { S.offline = true; }
  render();
}

/* ---------- shell ---------- */
function rail() {
  const items = [["hub", "Hub", "hub"], ["signaux", "Signaux", "list"], ["recherche", "Recherche", "lab"], ["journal", "Journal", "log"]];
  $("#rail").innerHTML = `<div class="logo" aria-hidden="true">${ic("mark", 20, 2)}</div>` +
    items.map(([k, l, i]) => `<button class="ri" data-go="${k}" aria-label="${l}" title="${l}" ${S.view === k ? 'aria-current="page"' : ""}>${ic(i)}</button>`).join("") +
    `<div class="rfill"></div><button class="ri" id="reload" aria-label="Actualiser" title="Actualiser">${ic("refresh")}</button>`;
  $("#rail").querySelectorAll("[data-go]").forEach((b) => (b.onclick = () => { S.view = b.dataset.go; S.focus = null; render(); }));
  $("#reload").onclick = load;
}

function band() {
  const ev = S.events, st = S.stats;
  const strong = ev.filter((e) => tier(e) === "s").length, pend = ev.filter((e) => !e.ai).length;
  const n21 = st?.horizons?.["21"]?.n || 0, tgt = st?.target_events || 3600;
  const upd = st?.updated ? new Date(st.updated) : null;
  const topSig = ev.filter((e) => tier(e) === "s").sort((a, b) => b.ai.score - a.ai.score).slice(0, 4);
  const fresh = upd && Date.now() - upd < 3 * 864e5;
  $("#band").innerHTML = `
    <div class="date">${(() => { const d = new Date().toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "long" }); return d[0].toUpperCase() + d.slice(1); })()}</div>
    <div class="vsep"></div>
    <div class="eyebrow">${topSig.length ? "SIGNAUX FORTS" : "SMALL CAPS US · FORM 4"}</div>
    <div class="chips">${topSig.length ? topSig.map((e) => `<button class="chip" data-i="${S.events.indexOf(e)}"><i style="background:${ACC}"></i><span>${esc(e.ticker)}</span>${e.ai.score}</button>`).join("") :
      `<div class="chip"><i></i>${ev.length}<span>signaux</span></div><div class="chip"><i style="background:transparent;box-shadow:inset 0 0 0 1px #6A6A73"></i>${pend}<span>en attente IA</span></div>`}</div>
    <div class="fx"></div>
    <div class="rev"><span class="eyebrow">TEST IA</span><div class="meter"><b style="width:${Math.max(1.5, Math.min(100, (n21 / tgt) * 100))}%"></b></div><span class="num"><b>${n21}</b> / ${tgt} achats mûrs</span></div><div class="rev" hidden><div class="meter"><b style="width:${Math.min(100, (n21 / tgt) * 100)}%"></b></div></div>
    <div class="vsep"></div>
    <div class="live ${fresh ? "" : "off"}" style="height:32px;padding:0 10px;border:1px solid #26262B;border-radius:7px;background:var(--card)"><i></i>${upd ? "MAJ " + upd.toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : S.offline ? "HORS LIGNE" : "EN ATTENTE"}</div>`;
}

function render() {
  rail(); band();
  document.querySelectorAll("#band .chip[data-i]").forEach((b) => (b.onclick = () => openSheet(S.events[+b.dataset.i])));
  ({ hub: viewHub, signaux: viewSignals, recherche: viewResearch, journal: viewLog })[S.view]();
  if (S.sel) sheet(S.sel);
}

/* ---------- hub network ---------- */
function arc(C, P, n, span, r1, r2) {
  const b = Math.atan2(P[1] - C[1], P[0] - C[0]), s = (span * Math.PI) / 180, out = [];
  for (let i = 0; i < n; i++) {
    const t = n > 1 ? i / (n - 1) : 0.5, a = b - s / 2 + s * t;
    const r = i % 2 ? r2 : r1;
    out.push([P[0] + r * Math.cos(a), P[1] + r * Math.sin(a), a]);
  }
  return out;
}
function nodeSvg(x, y, t, d) {
  const X = f1(x), Y = f1(y);
  let pre = "", inner;
  if (t === "s") { pre = `<circle class="p" style="animation-delay:${d + 400}ms" cx="${X}" cy="${Y}" r="6" fill="${ACC}"/>`; inner = `<circle cx="${X}" cy="${Y}" r="11" fill="${ACC}" fill-opacity=".16"/><circle cx="${X}" cy="${Y}" r="5.5" fill="${ACC}"/>`; }
  else if (t === "m") inner = `<circle cx="${X}" cy="${Y}" r="9.5" fill="#0A0A0B" stroke="#EDEDEF" stroke-width="1.25"/><circle cx="${X}" cy="${Y}" r="4.5" fill="#EDEDEF"/>`;
  else if (t === "w") inner = `<circle cx="${X}" cy="${Y}" r="4" fill="#A1A1AA"/>`;
  else inner = `<circle cx="${X}" cy="${Y}" r="4" fill="#0A0A0B" stroke="#6A6A73" stroke-width="1.25"/>`;
  return pre + `<g class="lec pop" style="animation-delay:${d}ms">${inner}</g>`;
}

function viewHub() {
  const v = $("#view");
  v.innerHTML = `<div class="host" id="host"><div class="grid"></div></div>`;
  const host = $("#host");
  const draw = () => {
    const W = host.clientWidth, H = host.clientHeight;
    const since = new Date(Date.now() - 45 * 864e5).toISOString().slice(0, 10);
    const recent = S.events.filter((e) => e.filing_date >= since);
    const pool = recent.length ? recent : S.events.slice(0, 80);
    const groups = {};
    pool.forEach((e) => (groups[e.sector_broad || "Autres"] ||= []).push(e));
    let clusters = Object.entries(groups).sort((a, b) => b[1].length - a[1].length);
    if (clusters.length > 7) { const rest = clusters.slice(6).flatMap((c) => c[1]); clusters = clusters.slice(0, 6).concat([["Autres", rest]]); }
    const C = [W / 2, H * 0.5 + 10];
        const port = H > W * 1.1;
    if (port && clusters.length > 6) { const rest = clusters.slice(5).flatMap((c) => c[1]); clusters = clusters.slice(0, 5).concat([["Autres", rest]]); }
    const rx = port ? W / 2 - 150 : Math.min(W / 2 - 190, 560), ry = port ? Math.min(H / 2 - 210, 420) : Math.min(H / 2 - 170, 360);
    const k = port ? 0.8 : 1;
    const n = Math.max(clusters.length, 1);
    const cl = clusters.map(([name, evs], i) => {
      const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
      const nodes = evs.slice().sort((x, y) => (y.filing_date > x.filing_date ? 1 : -1)).slice(0, 12);
      const sc = evs.filter((e) => e.ai).map((e) => e.ai.score);
      return { k: "c" + i, name: sect(name)[1], code: sect(name)[0], evs, nodes, pos: [C[0] + rx * Math.cos(a), C[1] + ry * Math.sin(a)],
        avg: sc.length ? sc.reduce((s, x) => s + x, 0) / sc.length : null, strong: evs.filter((e) => tier(e) === "s").length };
    });
    let svg = "", html = "";
    cl.forEach((c, ci) => {
      const P = c.pos, m = c.nodes.length;
      const pts = arc(C, P, m, Math.min(160, 60 + m * 14), 84 * k, 116 * k), b = ci * 140;
      let g = `<g class="cl" data-k="${c.k}"><line class="hubl" x1="${f1(C[0])}" y1="${f1(C[1])}" x2="${f1(P[0])}" y2="${f1(P[1])}" stroke-width="1.25"/>`;
      pts.forEach((p) => (g += `<line x1="${f1(P[0])}" y1="${f1(P[1])}" x2="${f1(p[0])}" y2="${f1(p[1])}" stroke="#232327" stroke-width="1"/>`));
      for (let i = 0; i < m - 1; i++) g += `<line x1="${f1(pts[i][0])}" y1="${f1(pts[i][1])}" x2="${f1(pts[i + 1][0])}" y2="${f1(pts[i + 1][1])}" stroke="#55555D" stroke-width="1"/>`;
      const circ = 2 * Math.PI * 29;
      g += `<circle cx="${f1(P[0])}" cy="${f1(P[1])}" r="29" fill="none" stroke="#1F1F23" stroke-width="2"/>`;
      if (c.avg != null) g += `<circle cx="${f1(P[0])}" cy="${f1(P[1])}" r="29" fill="none" stroke="#A1A1AA" stroke-width="2" stroke-linecap="round" stroke-dasharray="${f1((circ * c.avg) / 100)} ${f1(circ)}" transform="rotate(-90 ${f1(P[0])} ${f1(P[1])})"/>`;
      // labels only on what matters: strong signals, plus the best-rated one when none is strong
      const best = c.nodes.filter((e) => e.ai).sort((x, y) => y.ai.score - x.ai.score)[0];
      pts.forEach((p, i) => {
        const e = c.nodes[i], t = tier(e), d = b + 500 + i * 45, idx = S.events.indexOf(e);
        g += `<g class="node" data-i="${idx}" tabindex="0" role="button" aria-label="${esc(e.ticker)}"><circle cx="${f1(p[0])}" cy="${f1(p[1])}" r="15" fill="transparent" pointer-events="all"/>${nodeSvg(p[0], p[1], t, d)}</g>`;
        if (t === "s" || (!c.strong && e === best)) {
          const ux = Math.cos(p[2]), uy = Math.sin(p[2]);
          const anchor = ux > 0.25 ? "start" : ux < -0.25 ? "end" : "middle";
          const lx = p[0] + ux * 18, ly = p[1] + uy * 18 + (anchor === "middle" ? (uy > 0 ? 12 : -6) : 3.5);
          g += `<text x="${f1(lx)}" y="${f1(ly)}" text-anchor="${anchor}" fill="${t === "s" ? ACC : "#D4D4D8"}" font-family="Geist Mono, ui-monospace, monospace" font-size="11" pointer-events="none">${esc(e.ticker)} · ${e.ai.score}</text>`;
        }
      });
      svg += g + "</g>";
      html += `<div class="pkw" data-k="${c.k}"><div class="pk ${c.strong ? "b" : ""}" style="offset-path:path('M ${f1(C[0])} ${f1(C[1])} L ${f1(P[0])} ${f1(P[1])}');animation-delay:${1200 + ci * 700}ms"></div></div>`;
      html += `<button class="sc" data-k="${c.k}" aria-label="${esc(c.name)}" style="left:${f1(P[0] - 22)}px;top:${f1(P[1] - 22)}px">${c.code}</button>`;
      const toHub = C[0] - P[0], dd = Math.hypot(C[0] - P[0], C[1] - P[1]) || 1, vy = (C[1] - P[1]) / dd;
      const vert = port ? Math.abs(vy) > 0.45 : Math.abs(toHub) < 40;
      const left = toHub < 0;
      const pos = vert ? `left:${f1(P[0] + ((C[0] - P[0]) / dd) * 60 - 80)}px;width:160px;text-align:center;top:${f1(P[1] + vy * 62 - 19)}px;background:rgba(10,10,11,.9);border-radius:6px;padding:2px 0`
        : `${left ? `right:${f1(W - P[0] + 40)}px;text-align:right` : `left:${f1(P[0] + 40)}px`};top:${f1(P[1] - 19)}px`;
      html += `<div class="sl" data-k="${c.k}" style="${pos}">${esc(c.name)}<small>${c.evs.length} achat${c.evs.length > 1 ? "s" : ""}${c.avg != null ? " · IA " + Math.round(c.avg) : ""}</small></div>`;
    });
    const total = S.events.length;
    html += `<button class="hub" id="hubb" aria-label="Voir tous les signaux" style="left:${f1(C[0] - 30)}px;top:${f1(C[1] - 30)}px">${ic("hub", 24, 2)}</button>
      <div class="hubt" style="left:${f1(C[0] - 120)}px;top:${f1(C[1] + 44)}px">${total ? "Insider IA · 45 jours" : "En attente de données"}</div>`;
    const st = S.stats;
    host.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${svg}</svg>${html}
      <div class="corner">RÉSEAU · ${cl.length} SECTEUR${cl.length > 1 ? "S" : ""} · ${st?.last_run?.universe_size ?? "–"} SMALL CAPS SUIVIES</div>
      <div class="legend"><span>${legendDot("s")}IA ≥ 65</span><span>${legendDot("m")}IA 45 – 64</span><span>${legendDot("w")}IA &lt; 45</span><span>${legendDot("n")}En attente</span></div>
      ${!total ? `<div class="tip" style="left:${f1(C[0] - 150)}px;top:${f1(C[1] + 84)}px;max-width:300px;text-align:center">Le réseau se remplit au premier passage.<small>Collecte chaque matin vers 06:30, heure de Paris</small></div>` : ""}`;
    wireHub(host, cl);
  };
  draw();
  clearTimeout(S.rt);
  window.onresize = () => { clearTimeout(S.rt); S.rt = setTimeout(() => S.view === "hub" && draw(), 150); };
}
function legendDot(t) {
  const m = { s: `<circle cx="7" cy="7" r="5" fill="${ACC}"/>`, m: '<circle cx="7" cy="7" r="5.5" fill="#0A0A0B" stroke="#EDEDEF" stroke-width="1.2"/><circle cx="7" cy="7" r="2.5" fill="#EDEDEF"/>', w: '<circle cx="7" cy="7" r="3.5" fill="#A1A1AA"/>', n: '<circle cx="7" cy="7" r="3.5" fill="none" stroke="#6A6A73" stroke-width="1.2"/>' };
  return `<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">${m[t]}</svg>`;
}
function rowMini(e) {
  const i = S.events.indexOf(e);
  return `<button class="lr" data-i="${i}" style="grid-template-columns:44px minmax(0,1fr) auto;min-height:48px;padding:0 10px;border-radius:8px;border:0">
    <div class="sb ${tier(e)}">${e.ai ? e.ai.score : "…"}</div><div><div class="tk">${esc(e.ticker)}</div><div class="co">${esc(e.issuer)}</div></div><div class="r" style="color:var(--mu)">${money(e.value)}</div></button>`;
}
function wireHub(host, cl) {
  const setFocus = (k) => {
    S.focus = S.focus === k ? null : k;
    host.querySelectorAll(".cl,.pkw,.sl").forEach((el) => el.classList.toggle("dim", !!S.focus && el.dataset.k !== S.focus));
    host.querySelectorAll(".cl").forEach((el) => el.classList.toggle("on", el.dataset.k === S.focus));
    host.querySelectorAll(".sc").forEach((el) => { el.classList.toggle("on", el.dataset.k === S.focus); el.classList.toggle("dim", !!S.focus && el.dataset.k !== S.focus); });
  };
  host.querySelectorAll(".sc").forEach((b) => (b.onclick = () => setFocus(b.dataset.k)));
  $("#hubb", host).onclick = () => { S.view = "signaux"; render(); };
  let tip = null;
  host.querySelectorAll(".node").forEach((n) => {
    const e = S.events[+n.dataset.i];
    n.onclick = () => openSheet(e);
    n.onkeydown = (ev) => { if (ev.key === "Enter") openSheet(e); };
    n.onmouseenter = () => {
      const r = n.getBoundingClientRect(), hr = host.getBoundingClientRect();
      tip = document.createElement("div"); tip.className = "tip";
      tip.innerHTML = `<b class="mono">${esc(e.ticker)}</b> · ${esc(e.issuer)}<small>${fdate(e.filing_date)} · ${money(e.value)} · ${e.ai ? "IA " + e.ai.score : "IA en attente"} · règle ${e.baseline ?? "–"}</small>`;
      host.appendChild(tip);
      tip.style.left = Math.min(r.left - hr.left + 16, hr.width - 300) + "px"; tip.style.top = r.top - hr.top + 16 + "px";
    };
    n.onmouseleave = () => tip && tip.remove();
  });
  host.querySelectorAll(".top .lr").forEach((b) => (b.onclick = () => openSheet(S.events[+b.dataset.i])));
}

/* ---------- signals list ---------- */
function viewSignals() {
  const F = { tous: () => true, forts: (e) => tier(e) === "s", clusters: (e) => e.n_insiders_30d >= 2, attente: (e) => !e.ai };
  const ev = S.events.filter(F[S.filter]);
  const cnt = (k) => S.events.filter(F[k]).length;
  const seg = [["tous", "Tous"], ["forts", "IA ≥ 65"], ["clusters", "Plusieurs initiés"], ["attente", "En attente"]]
    .map(([k, l]) => `<button data-f="${k}" aria-pressed="${S.filter === k}">${l}<span>${cnt(k)}</span></button>`).join("");
  $("#view").innerHTML = `<div class="page">
    <div class="ttl"><h1>Signaux</h1><span class="meta">${S.events.length} achats · triés par date de dépôt</span></div>
    <p class="lead">Chaque achat en bourse d'un dirigeant ou administrateur, sur une small cap US. Note IA à gauche, règle simple au centre, résultat réel à droite une fois la période écoulée.</p>
    <div style="margin-top:18px" class="seg">${seg}</div>
    <div class="list">
      <div class="lh"><div>IA</div><div>Société</div><div>Initié</div><div class="r">Montant</div><div class="r">Position</div><div class="r">Règle</div><div class="r">21 j net</div></div>
      ${ev.slice(0, 400).map((e) => {
        const o = e.outcome || {}, res = o.net21 ?? o.net5;
        return `<button class="lr" data-i="${S.events.indexOf(e)}">
          <div class="sb ${tier(e)}">${e.ai ? e.ai.score : "…"}</div>
          <div><div class="tk">${esc(e.ticker)} <span class="meta" style="font-size:11px">${fdate(e.filing_date)}</span></div><div class="co">${esc(e.issuer)}</div></div>
          <div class="co">${esc(e.owners.map((o) => o.name).join(", "))}${e.n_insiders_30d >= 2 ? ` <span class="mono" style="color:var(--ac)">+${e.n_insiders_30d - 1}</span>` : ""}</div>
          <div class="r">${money(e.value)}</div>
          <div class="r">${e.pct_own_increase == null ? "–" : e.pct_own_increase >= 999 ? "nouv." : "+" + Math.round(e.pct_own_increase) + " %"}</div>
          <div class="r" style="color:var(--mu2)">${e.baseline ?? "–"}</div>
          <div class="r ${cls(res)}">${res == null ? '<span style="color:var(--mu)">en cours</span>' : pct(res) + (o.net21 == null ? '<span style="color:var(--mu)"> 5j</span>' : "")}</div></button>`;
      }).join("") || '<div class="empty">Aucun achat pour ce filtre pour l\'instant.</div>'}
    </div>
    <p class="note">Signaux de recherche uniquement, pas un conseil financier. Performance relative au Russell 2000 (IWM), entrée à l'ouverture du jour suivant le dépôt, nette d'environ 0,6 % de frais.</p></div>`;
  $("#view").querySelectorAll("[data-f]").forEach((b) => (b.onclick = () => { S.filter = b.dataset.f; viewSignals(); }));
  $("#view").querySelectorAll(".lr").forEach((b) => (b.onclick = () => openSheet(S.events[+b.dataset.i])));
}

/* ---------- research ---------- */
function viewResearch() {
  const s = S.stats || { horizons: {} }, tgt = s.target_events || 3600;
  const h21 = s.horizons?.["21"] || { n: 0 };
  const card = (name, x, dotc) => {
    const t = x?.terciles;
    return `<div class="card"><div class="ch"><span class="dot" style="background:${dotc}"></span>${name}</div>
      <div class="big ${cls(t?.spread)}">${t ? pct(t.spread, 2) : "–"}</div>
      <div class="cf">écart tiers haut − tiers bas · t <b>${t?.t ?? "–"}</b> · corrél. <b>${x?.spearman ?? "–"}</b></div></div>`;
  };
  const rows = ["5", "21", "63"].map((h) => {
    const x = s.horizons?.[h] || { n: 0 };
    const tr = (n, y) => `<tr><td>${n}</td><td>${y?.spearman ?? "–"}</td><td class="${cls(y?.terciles?.top)}">${pct(y?.terciles?.top, 2)}</td><td class="${cls(y?.terciles?.bottom)}">${pct(y?.terciles?.bottom, 2)}</td><td class="${cls(y?.terciles?.spread)}">${pct(y?.terciles?.spread, 2)}</td><td>${y?.terciles?.t ?? "–"}</td></tr>`;
    return `<div class="card"><div class="ch"><span class="dot"></span>${h} jours de bourse<span class="fx"></span><span class="mono" style="font-size:11px">n ${x.n}${x.n ? " · moy. " + pct(x.mean_net_all, 2) + " · " + Math.round(x.hit_rate_all * 100) + " % gagnants" : ""}</span></div>
      ${x.n ? `<table class="t"><tr><th>Méthode</th><th>Corrél.</th><th>Tiers haut</th><th>Tiers bas</th><th>Écart</th><th>t</th></tr>${tr("IA", x.ai)}${tr("Règle", x.baseline)}</table>` : '<div class="cf">Aucun événement encore mûr à cet horizon.</div>'}</div>`;
  }).join("");
  $("#view").innerHTML = `<div class="page">
    <div class="ttl"><h1>Recherche</h1><span class="meta">protocole fixé le 1 déc. 2026 · IA vs règle simple</span></div>
    <p class="lead">L'IA classe-t-elle mieux les achats d'initiés qu'une règle simple ? Les deux notent chaque achat au moment du dépôt, sans connaître la suite. Critère principal fixé à l'avance : l'écart de performance nette entre le tiers le mieux noté et le tiers le moins bien noté, à 21 jours.</p>
    <div class="cards c3">
      <div class="card"><div class="ch"><span class="dot" style="background:var(--mu)"></span>Progression du test</div><div class="big">${h21.n}<span style="font-size:15px;color:var(--mu)"> / ${tgt}</span></div><div class="bar"><i style="width:${Math.min(100, (h21.n / tgt) * 100)}%"></i></div><div class="cf">événements mûrs à 21 jours · <b>${s.events_ai_scored ?? 0}</b> notés IA</div></div>
      ${card("IA (Claude)", h21.ai, ACC)}${card("Règle simple", h21.baseline, "#EDEDEF")}
    </div>
    ${h21.n < 300 ? `<div class="warn">${ic("info", 16)}<div>Moins de 300 événements mûrs : à ce stade, les écarts sont du bruit. Il faut environ ${tgt} événements, soit 12 à 24 mois, pour conclure.</div></div>` : ""}
    <div class="cards" style="grid-template-columns:minmax(0,1fr)">${rows}</div>
    <p class="note">Corrél. = corrélation de rang entre note et performance. Écart = moyenne du tiers haut moins moyenne du tiers bas. Un t au-dessus de 2 commence à être significatif. Performance relative à IWM, nette de 0,6 % de frais aller-retour.</p></div>`;
}

/* ---------- log ---------- */
function viewLog() {
  const s = S.stats, runs = s?.last_run;
  const ex = s?.excluded_counts ? Object.entries(s.excluded_counts).sort((a, b) => b[1] - a[1]) : [];
  $("#view").innerHTML = `<div class="page">
    <div class="ttl"><h1>Journal</h1><span class="meta">dernier passage du collecteur</span></div>
    <div class="cards">
      <div class="card"><div class="ch"><span class="dot" style="background:${runs && !runs.errors.length ? "var(--pos)" : "var(--mu)"}"></span>Dernier passage</div>
        ${runs ? `<div class="kvs" style="margin-top:10px">
          <div class="kv"><span>Début</span><b>${new Date(runs.started).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })}</b></div>
          <div class="kv"><span>Durée</span><b class="mono">${runs.seconds} s</b></div>
          <div class="kv"><span>Univers</span><b class="mono">${runs.universe_size ?? "–"} small caps</b></div>
          <div class="kv"><span>Nouveaux achats</span><b class="mono">${runs.new_events}</b></div>
          <div class="kv"><span>Notés par l'IA</span><b class="mono">${runs.ai_scored}</b></div>
          <div class="kv"><span>Jours de dépôt</span><b class="mono">${runs.dates.map(fdate).join(", ") || "–"}</b></div></div>` : '<div class="cf">Aucun passage encore.</div>'}
      </div>
      <div class="card"><div class="ch"><span class="dot" style="background:var(--mu)"></span>Comment ça tourne</div>
        <p style="margin:8px 0 0;font-size:13px;color:var(--mu2);line-height:20px">Chaque matin vers 06:30 (Paris), GitHub Actions récupère l'univers des actions US de 300 M$ à 2 Md$, lit les Form 4 récents (via Finnhub), garde les achats en bourse, fige le contexte du jour (cours, dépôts SEC, news), fait noter chaque achat par Claude et par la règle simple, puis mesure les résultats à 5, 21 et 63 jours.</p></div>
    </div>
    ${runs?.errors?.length ? `<div class="warn">${ic("info", 16)}<div>${runs.errors.map(esc).join("<br>")}</div></div>` : ""}
    ${ex.length ? `<div class="card" style="margin-top:16px"><div class="ch"><span class="dot" style="background:var(--mu)"></span>Achats écartés</div><table class="t">${ex.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v}</td></tr>`).join("")}</table></div>` : ""}
    <p class="note">Aucun ordre n'est passé. Signaux de recherche uniquement.</p></div>`;
}

/* ---------- detail sheet ---------- */
function openSheet(e) { S.sel = e; sheet(e); }
function sheet(e) {
  document.querySelectorAll(".sheet,.scrim").forEach((x) => x.remove());
  const a = e.ai, o = e.outcome || {}, t = tier(e);
  const circ = 2 * Math.PI * 31, sc = a ? a.score : 0;
  const li = (xs) => (xs || []).map((x) => `<li>${esc(x)}</li>`).join("") || "<li>–</li>";
  const v = $("#view");
  const scrim = document.createElement("div"); scrim.className = "scrim"; v.appendChild(scrim);
  const el = document.createElement("aside"); el.className = "sheet"; el.setAttribute("aria-label", "Détail " + e.ticker);
  el.innerHTML = `<div class="shh"><div><h3>${esc(e.ticker)}</h3><p>${esc(e.issuer)}${e.sector ? " · " + esc(e.sector) : ""}</p></div><button class="ib" id="shx" aria-label="Fermer">${ic("x")}</button></div>
    <div class="shb">
      <div class="gauge"><div class="g"><svg width="72" height="72" viewBox="0 0 72 72"><circle cx="36" cy="36" r="31" fill="none" stroke="#1F1F23" stroke-width="3"/>${a ? `<circle cx="36" cy="36" r="31" fill="none" stroke="${t === "s" ? ACC : "#EDEDEF"}" stroke-width="3" stroke-linecap="round" stroke-dasharray="${f1((circ * sc) / 100)} ${f1(circ)}" transform="rotate(-90 36 36)"/>` : ""}</svg><b style="color:${t === "s" ? "#9DBEFF" : "var(--tx)"}">${a ? a.score : "…"}</b></div>
        <div><div style="font-weight:600">${a ? "Note IA · " + (TYPES[a.type_achat] || esc(a.type_achat)) : "Note IA en attente"}</div>
        <div class="meta" style="margin-top:4px">règle simple ${e.baseline ?? "–"} / 100${a ? " · dilution " + esc(a.risque_dilution) : ""}</div></div></div>
      ${a ? `<div class="sec"><h5>Thèse</h5><p>${esc(a.these)}</p></div>
        <div class="sec"><h5>Pour</h5><ul class="up">${li(a.signaux_positifs)}</ul></div>
        <div class="sec"><h5>Contre</h5><ul class="dn">${li(a.signaux_negatifs)}</ul></div>
        <div class="sec"><h5>Catalyseur</h5><p style="color:var(--mu2)">${esc(a.catalyseur)}</p></div>` : ""}
      <div class="sec"><h5>L'achat</h5><div class="kvs">
        <div class="kv"><span>Montant</span><b class="mono">${money(e.value)}</b></div>
        <div class="kv"><span>Prix moyen</span><b class="mono">${e.avg_price?.toFixed(2) ?? "–"} $</b></div>
        <div class="kv"><span>Hausse position</span><b class="mono">${e.pct_own_increase == null ? "–" : e.pct_own_increase >= 999 ? "nouvelle" : "+" + e.pct_own_increase.toFixed(1) + " %"}</b></div>
        <div class="kv"><span>Initiés (30 j)</span><b class="mono">${e.n_insiders_30d ?? "–"}</b></div>
        <div class="kv"><span>Cours 20 j avant</span><b class="mono ${cls(e.ret_20d)}">${pct(e.ret_20d)}</b></div>
        <div class="kv"><span>vs plus haut 52 s.</span><b class="mono">${pct(e.pct_from_52w_high)}</b></div>
        <div class="kv"><span>Capitalisation</span><b class="mono">${money(e.market_cap)}</b></div>
        <div class="kv"><span>Dépôt</span><b class="mono">${fdate(e.filing_date)} · achat ${fdate(e.trade_last)}</b></div></div></div>
      <div class="sec"><h5>Acheteurs</h5><div class="tags">${(e.insiders_30d?.length ? e.insiders_30d : e.owners.map((x) => x.name)).map((n) => `<span class="tag">${esc(n)}</span>`).join("")}</div></div>
      <div class="sec"><h5>Résultat vs IWM, net</h5><table class="t"><tr><th>Horizon</th><th>5 j</th><th>21 j</th><th>63 j</th></tr><tr><td>Net</td>${[5, 21, 63].map((h) => `<td class="${cls(o["net" + h])}">${pct(o["net" + h])}</td>`).join("")}</tr></table></div>
      <a class="btn" href="${esc(e.url)}" target="_blank" rel="noopener">Form 4 à la SEC ${ic("ext", 15, 2)}</a>
      <p class="note" style="margin:0">Pas un conseil financier.</p>
    </div>`;
  v.appendChild(el);
  const close = () => { S.sel = null; el.remove(); scrim.remove(); };
  $("#shx", el).onclick = close; scrim.onclick = close;
  document.onkeydown = (ev) => { if (ev.key === "Escape") close(); };
}

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
load();
