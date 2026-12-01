const S = { events: [], stats: null, tab: "signaux", filter: "tous" };
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const money = (v) => v == null ? "–" : v >= 1e9 ? (v / 1e9).toFixed(2) + " Md$" : v >= 1e6 ? (v / 1e6).toFixed(1) + " M$" : v >= 1e3 ? Math.round(v / 1e3) + " k$" : Math.round(v) + " $";
const pct = (v, d = 1) => v == null ? "–" : (v > 0 ? "+" : "") + (v * 100).toFixed(d) + " %";
const cls = (v) => v == null ? "" : v > 0 ? "pos" : v < 0 ? "neg" : "";
const band = (s) => s == null ? "na" : s >= 65 ? "hi" : s >= 45 ? "md" : "lo";
const fdate = (d) => d ? new Date(d + "T12:00:00").toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) : "–";
const TYPES = { opportuniste: "Opportuniste", routine: "Routine", symbolique: "Symbolique", lie_a_une_emission: "Lié à une émission", fonds_10pct: "Fonds 10 %", incertain: "Incertain" };

async function load() {
  try {
    const [e, s] = await Promise.all([
      fetch("data/events.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : [])),
      fetch("data/stats.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
    ]);
    S.events = e; S.stats = s;
    $("#upd").textContent = s?.updated ? "Mis à jour le " + new Date(s.updated).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" }) : "Pas encore de données : le premier passage quotidien n'a pas eu lieu.";
  } catch (err) {
    $("#upd").textContent = "Hors ligne ou données indisponibles.";
  }
  render();
}

function render() {
  document.querySelectorAll("nav button").forEach((b) => b.classList.toggle("on", b.dataset.tab === S.tab));
  ({ signaux: renderSignals, recherche: renderResearch, etat: renderState })[S.tab]();
}

function renderSignals() {
  const f = S.filter;
  let ev = S.events;
  if (f === "forts") ev = ev.filter((e) => e.ai && e.ai.score >= 65);
  if (f === "clusters") ev = ev.filter((e) => e.n_insiders_30d >= 2);
  if (f === "attente") ev = ev.filter((e) => !e.ai);
  const chips = [["tous", "Tous"], ["forts", "IA ≥ 65"], ["clusters", "Plusieurs initiés"], ["attente", "Pas encore notés"]]
    .map(([k, l]) => `<button class="chip ${k === f ? "on" : ""}" data-f="${k}">${l}</button>`).join("");
  const rows = ev.slice(0, 300).map((e, i) => {
    const o = e.outcome || {};
    const perf = o.net21 != null ? `<div class="${cls(o.net21)}">${pct(o.net21)}</div><div class="small">21 j net</div>`
      : o.net5 != null ? `<div class="${cls(o.net5)}">${pct(o.net5)}</div><div class="small">5 j net</div>` : `<div class="small">en cours</div>`;
    const who = e.owners.map((x) => x.title || x.name).filter(Boolean).slice(0, 2).join(", ");
    return `<div class="card ev" data-i="${S.events.indexOf(e)}">
      <div class="score ${band(e.ai?.score)}">${e.ai ? e.ai.score : "…"}</div>
      <div><div class="tk">${esc(e.ticker)} <span class="small">${esc(e.issuer)}</span></div>
        <div class="small">${fdate(e.filing_date)} · ${money(e.value)} · ${esc(who)}${e.n_insiders_30d >= 2 ? " · " + e.n_insiders_30d + " initiés" : ""}</div>
        <div class="small">Règle simple : ${e.baseline ?? "–"} · Cap. ${money(e.market_cap)}</div></div>
      <div class="right">${perf}</div></div>`;
  }).join("");
  $("#view").innerHTML = `<div class="bar">${chips}</div>${rows || '<div class="empty">Aucun achat pour ce filtre.</div>'}
    <p class="small">Signaux de recherche uniquement, pas un conseil financier. Les performances sont relatives au Russell 2000 (IWM), entrée à l'ouverture du jour suivant le dépôt, nettes d'environ 0,6 % de frais.</p>`;
  document.querySelectorAll("[data-f]").forEach((b) => (b.onclick = () => { S.filter = b.dataset.f; render(); }));
  document.querySelectorAll(".ev").forEach((c) => (c.onclick = () => detail(S.events[+c.dataset.i])));
}

function detail(e) {
  const a = e.ai, o = e.outcome || {};
  const list = (xs) => xs && xs.length ? "<ul>" + xs.map((x) => `<li>${esc(x)}</li>`).join("") + "</ul>" : '<div class="small">–</div>';
  $("#dlgc").innerHTML = `<button class="x" onclick="dlg.close()">✕</button>
    <div class="tk" style="font-size:20px">${esc(e.ticker)}</div><div class="small">${esc(e.issuer)}${e.sector ? " · " + esc(e.sector) : ""}</div>
    <div class="bar" style="margin-top:12px">
      <div class="score ${band(a?.score)}">${a ? a.score : "…"}</div>
      <div><div><b>Note IA</b>${a ? " · " + (TYPES[a.type_achat] || a.type_achat) : " · en attente"}</div>
      <div class="small">Règle simple : ${e.baseline ?? "–"} / 100${a ? " · Dilution : " + esc(a.risque_dilution) : ""}</div></div>
    </div>
    ${a ? `<p>${esc(a.these)}</p>
      <b>Pour</b>${list(a.signaux_positifs)}<b>Contre</b>${list(a.signaux_negatifs)}
      <p class="small"><b>Catalyseur :</b> ${esc(a.catalyseur)}</p>` : ""}
    <div class="card kv">
      <div><span>Montant acheté</span>${money(e.value)} à ${e.avg_price?.toFixed(2)} $</div>
      <div><span>Hausse de sa position</span>${e.pct_own_increase == null ? "–" : e.pct_own_increase >= 999 ? "nouvelle position" : e.pct_own_increase.toFixed(1) + " %"}</div>
      <div><span>Initiés acheteurs (30 j)</span>${e.n_insiders_30d ?? "–"}</div>
      <div><span>Plan 10b5-1</span>${e.plan_10b5_1 == null ? "inconnu" : e.plan_10b5_1 ? "oui" : "non"}</div>
      <div><span>Cours 20 j avant</span><span class="${cls(e.ret_20d)}" style="color:inherit">${pct(e.ret_20d)}</span></div>
      <div><span>Écart au plus haut 52 sem.</span>${pct(e.pct_from_52w_high)}</div>
      <div><span>Capitalisation</span>${money(e.market_cap)}</div>
      <div><span>Déposé le</span>${fdate(e.filing_date)} (achat ${fdate(e.trade_last)})</div>
    </div>
    <div class="small"><b>Qui :</b> ${e.owners.map((x) => esc(x.name) + (x.title ? " (" + esc(x.title) + ")" : "")).join(", ")}</div>
    <table style="margin-top:10px"><tr><th>Après</th><th>5 j</th><th>21 j</th><th>63 j</th></tr>
      <tr><td>vs IWM, net</td>${[5, 21, 63].map((h) => `<td class="${cls(o["net" + h])}">${pct(o["net" + h])}</td>`).join("")}</tr></table>
    <p><a href="${esc(e.url)}" target="_blank" rel="noopener">Voir le Form 4 sur la SEC</a></p>`;
  $("#dlg").showModal();
}

function tercRow(name, x) {
  const t = x?.terciles;
  return `<tr><td>${name}</td><td>${x?.spearman ?? "–"}</td><td class="${cls(t?.top)}">${pct(t?.top, 2)}</td><td class="${cls(t?.bottom)}">${pct(t?.bottom, 2)}</td><td class="${cls(t?.spread)}"><b>${pct(t?.spread, 2)}</b></td><td>${t?.t ?? "–"}</td></tr>`;
}

function renderResearch() {
  const s = S.stats;
  if (!s) { $("#view").innerHTML = '<div class="empty">Pas encore de statistiques.</div>'; return; }
  const h21 = s.horizons?.["21"] || { n: 0 };
  const prog = Math.min(100, (h21.n / s.target_events) * 100);
  const blocks = ["5", "21", "63"].map((h) => {
    const x = s.horizons?.[h] || { n: 0 };
    if (!x.n) return `<div class="card"><b>${h} jours</b><div class="small">Aucun événement encore mûr à cet horizon.</div></div>`;
    return `<div class="card"><b>${h} jours de bourse</b> <span class="small">· ${x.n} événements · moyenne nette ${pct(x.mean_net_all, 2)} · ${Math.round(x.hit_rate_all * 100)} % gagnants</span>
      <table><tr><th>Méthode</th><th>Corrél.</th><th>Tiers haut</th><th>Tiers bas</th><th>Écart</th><th>t</th></tr>
      ${tercRow("IA", x.ai)}${tercRow("Règle simple", x.baseline)}</table></div>`;
  }).join("");
  $("#view").innerHTML = `
    <div class="card"><b>L'IA fait-elle mieux qu'une règle simple ?</b>
      <p class="small">Chaque achat d'initié est noté au moment du dépôt, par l'IA et par une règle fixe (plusieurs initiés, PDG/DAF, taille de l'achat, hausse de position). On mesure ensuite la performance relative au Russell 2000, nette de frais. Le critère principal fixé à l'avance : l'écart entre le tiers le mieux noté et le tiers le moins bien noté, à 21 jours.</p>
      <div class="small">Progression vers ~${s.target_events} événements mûrs à 21 jours : ${h21.n}</div>
      <div class="prog"><i style="width:${prog}%"></i></div>
      <div class="small">${s.events_universe} achats dans l'univers small caps, ${s.events_ai_scored} notés par l'IA, ${s.events_total} achats collectés au total.</div>
    </div>
    ${h21.n < 300 ? '<div class="warn">Moins de 300 événements mûrs : les chiffres ci-dessous sont encore du bruit. Ne pas conclure avant plusieurs mois.</div>' : ""}
    ${blocks}
    <p class="small">Corrél. = corrélation de rang entre la note et la performance. Écart = tiers haut moins tiers bas. Un t au-dessus de 2 commence à être significatif.</p>`;
}

function renderState() {
  const s = S.stats, r = s?.last_run;
  const ex = s?.excluded_counts ? Object.entries(s.excluded_counts).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v}</td></tr>`).join("") : "";
  $("#view").innerHTML = `<div class="card"><b>Dernier passage</b>
    ${r ? `<div class="kv" style="margin-top:8px"><div><span>Début</span>${new Date(r.started).toLocaleString("fr-FR")}</div><div><span>Durée</span>${r.seconds} s</div>
    <div><span>Jours traités</span>${r.dates.map(fdate).join(", ") || "aucun nouveau"}</div><div><span>Nouveaux achats</span>${r.new_events} (dont ${r.new_universe} small caps)</div>
    <div><span>Notés par l'IA</span>${r.ai_scored}</div></div>
    ${r.errors.length ? '<div class="warn" style="margin-top:10px">' + r.errors.map(esc).join("<br>") + "</div>" : ""}` : '<div class="small">Aucun passage encore.</div>'}</div>
    ${ex ? `<div class="card"><b>Achats écartés et pourquoi</b><table>${ex}</table></div>` : ""}
    <div class="card small">Le collecteur tourne chaque matin (heure de Paris) sur GitHub Actions : il lit les Form 4 déposés la veille à la SEC, garde les achats en bourse des small caps US (300 M$ à 2 Md$), fait noter chacun par l'IA, puis mesure ce qui se passe à 5, 21 et 63 jours. Aucun ordre n'est passé, ce sont des signaux de recherche.</div>`;
}

document.querySelectorAll("nav button").forEach((b) => (b.onclick = () => { S.tab = b.dataset.tab; render(); window.scrollTo(0, 0); }));
const dlg = $("#dlg");
dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
load();
