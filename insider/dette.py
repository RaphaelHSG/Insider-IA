"""Agent 4, « dette d'hypothèses » (hypothesis debt). Shadow mode: it scores buys next to the live agents and never
changes an alert, a gate or a trade. It places no order.

Method (version dette-v1.1). Instead of asking the model for a probability, it writes two stories from the same dossier:
"the trade WON, explain what happened" and "the trade LOST, explain what happened" (N draws of each, same prompt
word for word except WON/LOST). A blind verifier, a separate call that sees neither the outcome words nor the order,
splits each story into atomic claims: F = follows from the dossier, H = new information the story had to invent,
with an implausibility 1-3 for each H. The debt of a story is the sum of its H implausibilities. The outcome whose
story needs fewer assumptions is the likelier one (minimum description length):

    logit P(win) = b0 + b1 * (debt_loss - debt_win)

A separate call also asks the classic verbalised probability (p_verbal), logged as the paper's baseline only.

Storage, never rewritten (append-only):
- data/research/dette.jsonl         one line per evaluated trade: everything needed to reproduce it
- data/research/dette_issues.jsonl  one line per resolved trade (written later by resolve())
- data/research/dette_echecs.jsonl  failed evaluations (invalid verifier JSON twice, API errors)
- data/research/dette_calib.json    every calibration version ever used (appended, never edited)"""
import hashlib
import json
import math
import os
import random
import re
import statistics
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone

from . import sessions

VERSION = "dette-v1.1"  # v1.1 (2026-12-24): entry rule of protocol v1.2 in the success rule; prompts unchanged
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PROMPTS = os.path.join(ROOT, "insider", "prompts", "dette")
RDIR = os.path.join(ROOT, "data", "research")
LOG = os.path.join(RDIR, "dette.jsonl")
ISSUES = os.path.join(RDIR, "dette_issues.jsonl")
FAILS = os.path.join(RDIR, "dette_echecs.jsonl")
CALIB = os.path.join(RDIR, "dette_calib.json")

# configuration (GitHub variables / environment); every value used is written into each log line
NARRATOR_MODEL = os.environ.get("DETTE_NARRATEUR", "claude-opus-5-5")
VERIFIER_MODEL = os.environ.get("DETTE_VERIFICATEUR", "claude-sonnet-5-5")
VERBAL_MODEL = os.environ.get("DETTE_VERBAL", NARRATOR_MODEL)
N_DRAWS = int(os.environ.get("DETTE_N", "3"))
EFFORT = {"narrateur": os.environ.get("DETTE_EFFORT_NARRATEUR", "medium"),
          "verificateur": os.environ.get("DETTE_EFFORT_VERIFICATEUR", "medium"),
          "verbal": os.environ.get("DETTE_EFFORT_VERBAL", "medium")}
MAX_WORDS = 120
# Training cut-offs as declared for the paper (check Anthropic's model pages before publishing). A trade whose
# decision date is not after the narrator's cut-off is flagged and must be left out of the paper's sample.
DECLARED_CUTOFF = {"claude-opus-5-5": "2026-06-30"}
# Opus 5.5 and Sonnet 5.5 reject temperature/top_p/top_k: every call runs at the API default, identical for both
# narrators. Logged as such.
TEMPERATURE = "api-default"

WORD = {"gain": "WON", "perte": "LOST"}
SUCCESS_RULE = ("Long position. Entry at the first US market open after this trade is evaluated, usually the second "
                "trading day after the decision date; exit at the close of the 21st trading day, the entry day counting as "
                "day 1. The trade succeeds if the stock's return over those days beats the Russell 2000 ETF (IWM) return over the same days by more than 0.6 percentage "
                "points (round-trip costs). Otherwise it fails.")
SUCCESS_RULE_SHORT = "net21 > 0: stock minus IWM over 21 trading days, minus 0.6% costs"

# words that would tell the verifier which story it reads (English and French), replaced before it sees the story
_OUTCOME_RE = re.compile(r"\b(won|win|wins|winning|winner|winners|lost|lose|loses|losing|loser|losers|loss|losses|gain|gains|"
                         r"gained|gaining|gagn\w*|perdu\w*|perdre|perd|perte|pertes)\b", re.IGNORECASE)

VERIFIER_SCHEMA = {
    "type": "object",
    "properties": {"affirmations": {"type": "array", "items": {
        "type": "object",
        "properties": {"texte": {"type": "string"}, "type": {"type": "string", "enum": ["F", "H"]},
                       "invraisemblance": {"type": "integer"}, "justification": {"type": "string"}},
        "required": ["texte", "type", "invraisemblance", "justification"], "additionalProperties": False}}},
    "required": ["affirmations"], "additionalProperties": False}
VERBAL_SCHEMA = {"type": "object", "properties": {"p": {"type": "integer", "description": "0-100"}},
                 "required": ["p"], "additionalProperties": False}


class DetteError(Exception):
    def __init__(self, msg, partial=None):
        super().__init__(msg)
        self.partial = partial or {}


# ---------------------------------------------------------------- prompts (separate, versioned files)
def load_prompts():
    out = {}
    for f in sorted(os.listdir(PROMPTS)):
        if f.endswith(".txt"):
            with open(os.path.join(PROMPTS, f), encoding="utf-8") as fh:
                out[f[:-4]] = fh.read()
    return out


def prompts_hash(prompts=None):
    p = prompts or load_prompts()
    h = hashlib.sha256()
    for k in sorted(p):
        h.update(k.encode() + b"\0" + p[k].encode("utf-8") + b"\0")
    return h.hexdigest()[:16]


def narrator_prompt(issue, prompts=None):
    """issue: 'gain' or 'perte'. The two prompts differ by exactly one word (tested)."""
    return (prompts or load_prompts())["narrateur"].replace("{ISSUE}", WORD[issue])


# ---------------------------------------------------------------- dossier (what Meridian already builds)
def _drop_future(x, d0):
    """Removes, inside lists, any dated item later than the decision date (dict with a date field, or an ISO date
    string). Returns (clean copy, number removed). A guard: the context is already frozen at collection time."""
    n = 0

    def late(v):
        if isinstance(v, dict):
            dv = v.get("date") or v.get("d") or v.get("datetime")
            return isinstance(dv, str) and len(dv) >= 10 and dv[:10] > d0
        return isinstance(v, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}.*", v) is not None and v[:10] > d0

    def walk(v):
        nonlocal n
        if isinstance(v, dict):
            return {k: walk(w) for k, w in v.items()}
        if isinstance(v, list):
            keep = [w for w in v if not late(w)]
            n += len(v) - len(keep)
            return [walk(w) for w in keep]
        return v
    return walk(x), n


def dossier(ev):
    """The trade file given to every call: sense, horizon, explicit success rule and the point-in-time data."""
    from .score import _brief
    d0 = ev["filing_date"]
    data, removed = _drop_future(json.loads(_brief(ev)), d0)
    doc = {"trade_id": ev["accession"], "decision_date": d0, "asset": ev["ticker"], "direction": "long",
           "horizon": "21 trading days", "success_rule": SUCCESS_RULE, "data": data}
    return json.dumps(doc, ensure_ascii=False, sort_keys=True, default=str), removed


def neutralize(text):
    return _OUTCOME_RE.sub("[OUTCOME]", text)


def truncate_words(text, n=MAX_WORDS):
    w = text.split()
    return (text.strip(), False) if len(w) <= n else (" ".join(w[:n]), True)


# ---------------------------------------------------------------- verifier output
def parse_claims(text):
    """Validates the verifier JSON. Raises ValueError when invalid (the caller retries once)."""
    obj = json.loads(text)
    if not isinstance(obj, dict) or not isinstance(obj.get("affirmations"), list):
        raise ValueError("no 'affirmations' list")
    out = []
    for a in obj["affirmations"]:
        if not isinstance(a, dict) or a.get("type") not in ("F", "H") or not isinstance(a.get("texte"), str):
            raise ValueError(f"bad claim: {str(a)[:120]}")
        inv = a.get("invraisemblance")
        if a["type"] == "H":
            if isinstance(inv, bool) or not isinstance(inv, int) or not 1 <= inv <= 3:
                raise ValueError(f"H claim without implausibility 1-3: {str(a)[:120]}")
        else:
            inv = 0
        out.append({"texte": a["texte"], "type": a["type"], "invraisemblance": inv,
                    "justification": a.get("justification") or ""})
    return out


def debt(claims):
    """(debt, number of H): debt = sum of the implausibilities of the H claims."""
    hs = [c for c in claims if c["type"] == "H"]
    return float(sum(c["invraisemblance"] for c in hs)), len(hs)


def aggregate(per_draw):
    """per_draw: list of {"gain": (debt, nH), "perte": (debt, nH)}, one per draw (paired by draw index)."""
    dg = [d["gain"][0] for d in per_draw]
    dp = [d["perte"][0] for d in per_draw]
    gaps = [p - g for g, p in zip(dg, dp)]
    return {"dette_gain": round(statistics.fmean(dg), 4), "dette_perte": round(statistics.fmean(dp), 4),
            "nH_gain": round(statistics.fmean(d["gain"][1] for d in per_draw), 4),
            "nH_perte": round(statistics.fmean(d["perte"][1] for d in per_draw), 4),
            "ecart_dette": round(statistics.fmean(dp) - statistics.fmean(dg), 4),
            "dispersion": round(statistics.stdev(gaps), 4) if len(gaps) > 1 else 0.0,
            "ecarts_par_tirage": gaps}


def key_hypotheses(claims_lists, k=3):
    """The k most implausible H claims across the draws of one outcome (duplicates removed)."""
    hs = sorted((c for cl in claims_lists for c in cl if c["type"] == "H"), key=lambda c: -c["invraisemblance"])
    out, seen = [], set()
    for c in hs:
        key = re.sub(r"\W+", " ", c["texte"].lower()).strip()
        if key not in seen:
            seen.add(key)
            out.append(c["texte"])
        if len(out) == k:
            break
    return out


# ---------------------------------------------------------------- calibration (versioned)
START_CALIB = {"version": "c0", "date": "2026-12-07", "b0": 0.0, "b1": 0.15, "b2": 0.0, "bornes": [0.2, 0.8],
               "n_train": 0, "methode": "start",
               "note": "Cautious starting values, not estimated from data: used until 200 trades are resolved. "
                       "p_gain is bounded to [0.2, 0.8] meanwhile."}
MIN_FIT = 200


def load_calib():
    try:
        with open(CALIB) as fh:
            return json.load(fh)
    except (FileNotFoundError, json.JSONDecodeError):
        return {"versions": [dict(START_CALIB)]}


def save_calib(c):
    os.makedirs(os.path.dirname(CALIB), exist_ok=True)
    with open(CALIB, "w") as fh:
        json.dump(c, fh, ensure_ascii=False, indent=1)


def current(calib):
    return calib["versions"][-1]


def p_from_gap(gap, disp, cv):
    z = cv["b0"] + cv["b1"] * gap + cv.get("b2", 0.0) * disp
    p = 1 / (1 + math.exp(-max(-35, min(35, z))))
    if cv.get("bornes"):
        p = min(max(p, cv["bornes"][0]), cv["bornes"][1])
    return p


def to_score(p):
    """Meridian's 0-100 scale, 50 = no edge: the score is the calibrated probability in percent."""
    return int(round(100 * p))


def logistic_fit(X, y, ridge=1e-4, iters=50):
    """Newton-Raphson logistic regression with an intercept (no numpy, like the rest of the project)."""
    k = len(X[0]) + 1
    Z = [[1.0] + list(x) for x in X]
    w = [0.0] * k
    from .research import _solve
    for _ in range(iters):
        g, H = [0.0] * k, [[0.0] * k for _ in range(k)]
        for z, t in zip(Z, y):
            p = 1 / (1 + math.exp(-max(-35, min(35, sum(a * b for a, b in zip(w, z))))))
            for i in range(k):
                g[i] += (t - p) * z[i]
                for j in range(k):
                    H[i][j] += p * (1 - p) * z[i] * z[j]
        for i in range(1, k):
            g[i] -= ridge * w[i]
            H[i][i] += ridge
        step = _solve(H, g)
        if step is None:
            break
        w = [a + b for a, b in zip(w, step)]
        if max(abs(s) for s in step) < 1e-8:
            break
    return w


def refit_if_due(today, log=print, use_dispersion=None):
    """Monthly refit once 200 trades are resolved. Only trades whose outcome was known BEFORE today are used.
    Appends a new version (never edits an old one). Returns the new version or None."""
    if use_dispersion is None:
        use_dispersion = os.environ.get("DETTE_CALIB_DISPERSION") == "1"
    calib = load_calib()
    last = current(calib)
    if last["methode"] == "logistic" and last["date"][:7] == today[:7]:
        return None
    rows = {r["trade_id"]: r for r in read_jsonl(LOG)[::-1]}  # first evaluation of each trade wins
    data = []
    for i in current_issues():
        r = rows.get(i["trade_id"])
        if r and i["date_resolution"] < today and i.get("issue") in (0, 1):
            data.append(([r["sortie"]["ecart_dette"]] + ([r["sortie"]["dispersion"]] if use_dispersion else []), i["issue"]))
    if len(data) < MIN_FIT:
        return None
    w = logistic_fit([x for x, _ in data], [t for _, t in data])
    cv = {"version": f"c{len(calib['versions'])}", "date": today, "b0": round(w[0], 6), "b1": round(w[1], 6),
          "b2": round(w[2], 6) if use_dispersion else 0.0, "bornes": None, "n_train": len(data), "methode": "logistic",
          "note": f"Logistic regression of the outcome on ecart_dette{' and dispersion' if use_dispersion else ''}, "
                  f"fitted on {len(data)} trades resolved before {today}."}
    calib["versions"].append(cv)
    save_calib(calib)
    log(f"dette: calibration {cv['version']} fitted on {len(data)} trades (b0={cv['b0']}, b1={cv['b1']})")
    return cv


# ---------------------------------------------------------------- API calls
_client = None


def api_call(model, system, user, schema=None, effort="medium"):
    """One fresh call (no shared context). Returns (text, exact model id, usage). Raises on refusal or empty output."""
    global _client
    import anthropic
    _client = _client or anthropic.Anthropic()
    oc = {"effort": effort}
    if schema:
        oc["format"] = {"type": "json_schema", "schema": schema}
    resp = _client.beta.messages.create(
        model=model, max_tokens=16000, system=system, betas=["server-side-fallback-2026-07-01"], fallbacks="default",
        output_config=oc, messages=[{"role": "user", "content": user}])
    if resp.stop_reason == "refusal":
        raise RuntimeError("model refused")
    text = next((b.text for b in resp.content if b.type == "text"), None)
    if text is None:
        raise RuntimeError(f"no text (stop_reason {resp.stop_reason})")
    return text, resp.model, {"in": resp.usage.input_tokens, "out": resp.usage.output_tokens}


# ---------------------------------------------------------------- the agent
def evaluate(ev, call=api_call, n=None, calib=None, prompts=None, seed=None, workers=8):
    """Scores one trade. Returns (output, log_line). Raises DetteError (with whatever was produced) on failure;
    a trade that fails is not scored."""
    n = n or N_DRAWS
    prompts = prompts or load_prompts()
    calib = calib or load_calib()
    cv = current(calib)
    seed = seed if seed is not None else random.SystemRandom().randrange(2 ** 31)
    rng = random.Random(seed)
    dos, removed = dossier(ev)
    user_dos = "Trade dossier (JSON):\n" + dos
    started = datetime.now(timezone.utc).isoformat(timespec="seconds")
    partial = {"trade_id": ev["accession"], "seed": seed}

    # 1. narrators (2 x N independent calls) and the verbal baseline, all with fresh contexts
    jobs = [(issue, k) for k in range(n) for issue in ("gain", "perte")]
    rng.shuffle(jobs)
    with ThreadPoolExecutor(max_workers=workers) as ex:
        fut_v = ex.submit(call, VERBAL_MODEL, prompts["verbal"], user_dos, VERBAL_SCHEMA, EFFORT["verbal"])
        futs = {j: ex.submit(call, NARRATOR_MODEL, narrator_prompt(j[0], prompts), user_dos, None, EFFORT["narrateur"]) for j in jobs}
        stories = []
        try:
            for (issue, k), f in futs.items():
                text, model, usage = f.result()
                short, cut = truncate_words(text)
                stories.append({"issue": issue, "tirage": k, "brut": text, "texte": short, "mots": len(text.split()),
                                "tronque": cut, "modele": model, "tokens": usage})
        except Exception as e:
            raise DetteError(f"narrator: {e}", partial)
        partial["recits"] = stories
        try:
            vt, vmodel, vusage = fut_v.result()
            vp = json.loads(vt)["p"]
        except Exception:
            try:  # one retry, like the verifier
                vt, vmodel, vusage = call(VERBAL_MODEL, prompts["verbal"], user_dos, VERBAL_SCHEMA, EFFORT["verbal"])
                vp = json.loads(vt)["p"]
            except Exception as e:
                raise DetteError(f"verbal: {e}", partial)
        p_verbal = max(0, min(100, int(vp))) / 100

        # 2. blind verifier: one call per story, outcome words neutralised, order shuffled
        order = list(range(len(stories)))
        rng.shuffle(order)

        def verify(i):
            s = stories[i]
            user = user_dos + "\n\nStory to check:\n" + neutralize(s["texte"])
            attempts = []
            for _ in range(2):  # reject and retry once if the JSON is invalid
                try:
                    text, model, usage = call(VERIFIER_MODEL, prompts["verificateur"], user, VERIFIER_SCHEMA, EFFORT["verificateur"])
                except Exception as e:
                    attempts.append({"erreur": str(e)[:300]})
                    continue
                attempts.append({"brut": text, "modele": model, "tokens": usage})
                try:
                    return parse_claims(text), attempts
                except (ValueError, json.JSONDecodeError) as e:
                    attempts[-1]["invalide"] = str(e)[:300]
            return None, attempts

        res = dict(zip(order, ex.map(verify, order)))
    for i, s in enumerate(stories):
        s["affirmations"], s["verificateur"] = res[i]
        s["ordre_verification"] = order.index(i)
        s["recit_neutralise"] = neutralize(s["texte"])
    if any(s["affirmations"] is None for s in stories):
        raise DetteError("verifier JSON invalid twice", partial)

    # 3. aggregation and calibrated probability
    for s in stories:
        s["dette"], s["nH"] = debt(s["affirmations"])
    per_draw = []
    for k in range(n):
        d = {s["issue"]: (s["dette"], s["nH"]) for s in stories if s["tirage"] == k}
        per_draw.append(d)
    agg = aggregate(per_draw)
    p = p_from_gap(agg["ecart_dette"], agg["dispersion"], cv)
    out = {"trade_id": ev["accession"], "p_gain": round(p, 4), "score": to_score(p),
           **{k: agg[k] for k in ("dette_gain", "dette_perte", "nH_gain", "nH_perte", "ecart_dette", "dispersion")},
           "hypotheses_cles_perte": key_hypotheses([s["affirmations"] for s in stories if s["issue"] == "perte"]),
           "hypotheses_cles_gain": key_hypotheses([s["affirmations"] for s in stories if s["issue"] == "gain"]),
           "p_verbal": round(p_verbal, 4), "version_methode": VERSION}
    cutoff = DECLARED_CUTOFF.get(NARRATOR_MODEL)
    models_seen = sorted({s["modele"] for s in stories} | {vmodel})
    line = {
        "trade_id": ev["accession"], "decision_date": ev["filing_date"], "evalue_le": started,
        "fini_le": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "actif": ev["ticker"], "actif_anonyme": hashlib.sha256(ev["ticker"].encode()).hexdigest()[:10],
        "sens": "long", "horizon": "21 trading days", "regle_succes": SUCCESS_RULE, "regle_succes_courte": SUCCESS_RULE_SHORT,
        "modele_narrateur": NARRATOR_MODEL, "modele_verificateur": VERIFIER_MODEL, "modele_verbal": VERBAL_MODEL,
        "modeles_reels": models_seen, "fallback_utilise": any(m != NARRATOR_MODEL for m in [s["modele"] for s in stories]),
        "coupure_narrateur_declaree": cutoff,
        "apres_coupure": (ev["filing_date"] > cutoff) if cutoff else None,
        "temperatures": {"narrateur": TEMPERATURE, "verificateur": TEMPERATURE, "verbal": TEMPERATURE},
        "efforts": EFFORT, "N": n, "graine": seed, "hash_prompts": prompts_hash(prompts), "version_methode": VERSION,
        "calibration": cv, "dossier": json.loads(dos), "elements_futurs_retires": removed,
        "dettes_par_tirage": [{"tirage": k, "dette_gain": d["gain"][0], "dette_perte": d["perte"][0],
                               "nH_gain": d["gain"][1], "nH_perte": d["perte"][1], "ecart": d["perte"][0] - d["gain"][0]}
                              for k, d in enumerate(per_draw)],
        "recits": stories, "p_verbal_brut": vt, "p_verbal_modele": vmodel,
        "sortie": out,
    }
    return out, line


# ---------------------------------------------------------------- storage helpers (append-only)
def read_jsonl(path):
    try:
        with open(path, encoding="utf-8") as fh:
            return [json.loads(x) for x in fh if x.strip()]
    except FileNotFoundError:
        return []


def append_jsonl(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "a", encoding="utf-8") as fh:
        fh.write(json.dumps(obj, ensure_ascii=False, separators=(",", ":"), default=str) + "\n")


# ---------------------------------------------------------------- pipeline hooks (called from run.py)
def run_shadow(evs, log=print, max_n=None, budget_s=None, call=api_call):
    """Scores the newest buys not yet evaluated (21-day result still unknown), within a cap and a time budget.
    Writes ev['dette'] (the output, for the Research tab) and one append-only log line per trade."""
    import time
    max_n = max_n if max_n is not None else int(os.environ.get("MAX_DETTE_PER_RUN", "20"))
    budget_s = budget_s if budget_s is not None else int(os.environ.get("DETTE_BUDGET_S", "900"))
    today = datetime.now(timezone.utc).date().isoformat()
    try:
        refit_if_due(today, log)
    except Exception as e:
        log("dette: calibration refit failed", e)
    calib = load_calib()
    done = {r["trade_id"] for r in read_jsonl(LOG)}
    since = (date.fromisoformat(today) - timedelta(days=30)).isoformat()
    todo = [e for e in evs if e.get("in_universe") and e.get("ctx") is not None and e["accession"] not in done
            and not e.get("dette") and e.get("dette_echecs", 0) < 2 and e["filing_date"] >= since
            and (e.get("outcome") or {}).get("net21") is None]
    todo.sort(key=lambda e: e["filing_date"], reverse=True)
    t0, n_ok, n_fail = time.time(), 0, 0
    for ev in todo[:max_n]:
        if time.time() - t0 > budget_s:
            log(f"dette: time budget reached after {n_ok + n_fail} trades")
            break
        try:
            out, line = evaluate(ev, call=call, calib=calib)
        except Exception as e:
            ev["dette_echecs"] = ev.get("dette_echecs", 0) + 1
            append_jsonl(FAILS, {"trade_id": ev["accession"], "le": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                                 "erreur": str(e)[:500], "partiel": getattr(e, "partial", {})})
            n_fail += 1
            log("dette failed", ev["ticker"], e)
            continue
        append_jsonl(LOG, line)
        ev["dette"] = {k: out[k] for k in ("p_gain", "score", "ecart_dette", "dispersion", "p_verbal",
                                           "hypotheses_cles_perte", "hypotheses_cles_gain", "version_methode")}
        n_ok += 1
        log(f"dette {ev['ticker']} {ev['filing_date']}: p={out['p_gain']} score={out['score']} "
            f"gap={out['ecart_dette']} p_verbal={out['p_verbal']}")
    return {"evaluated": n_ok, "failed": n_fail, "pending": max(0, len(todo) - n_ok - n_fail)}


def current_issues():
    """Outcomes measured with the current entry/exit rule. Lines written under protocol v1.1 have no "mesure" field:
    they stay in the file and are never used, because their entry price came before the evaluation."""
    return [i for i in read_jsonl(ISSUES) if i.get("mesure") == sessions.MEASURE]


def resolve(evs, log=print):
    """Resolution job: appends the outcome of every logged trade whose 21-day result is now known.
    issue = 1 if net21 > 0 (the success rule), else 0. Never edits an earlier line."""
    logged = {r["trade_id"] for r in read_jsonl(LOG)}
    have = {r["trade_id"] for r in current_issues()}
    today = datetime.now(timezone.utc).date().isoformat()
    n = 0
    for ev in evs:
        o = ev.get("outcome") or {}
        if (ev["accession"] not in logged or ev["accession"] in have or o.get("net21") is None
                or o.get("rule") != sessions.MEASURE):
            continue
        append_jsonl(ISSUES, {"trade_id": ev["accession"], "issue": 1 if o["net21"] > 0 else 0,
                              "rendement": o.get("r21"), "rendement_indice": round(o["r21"] - o["ab21"], 5)
                              if o.get("r21") is not None and o.get("ab21") is not None else None,
                              "net21": o["net21"], "date_entree": o.get("entry_date"), "date_resolution": today,
                              "regle": SUCCESS_RULE_SHORT, "mesure": sessions.MEASURE})
        n += 1
    if n:
        log(f"dette: {n} trades resolved")
    return n


if __name__ == "__main__":  # python -m insider.dette resolve
    import sys
    if sys.argv[1:] == ["resolve"]:
        import glob
        evs = []
        for f in sorted(glob.glob(os.path.join(ROOT, "data", "events", "*.json"))):
            evs += json.load(open(f))
        print(resolve(evs), "resolved")
