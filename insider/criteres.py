"""The 11 goals that say whether the « dette d'hypothèses » method (Page 4.6) works, for the gauge of the Research tab.

List written by Raphael on 2026-12-30. Gauge = goals ticked / 11, so all 11 ticked = 100%. Making money is not a goal.

Goals 2, 4 and 5 are measured from the logs on every run. The others need a study: they are ticked in
data/research/criteres.json, and only count with a date and a link or sentence of evidence next to the tick.
4 and 5 follow the success rule fixed on 2026-12-30 (data/research/regle_succes.md): one verdict, on the first
MIN_RESULTS eligible results, so that an early lucky streak never ticks them."""
import json
import os
import random
from datetime import datetime, timezone

from . import dette, sessions

MANUAL = os.path.join(dette.RDIR, "criteres.json")
MIN_RESULTS = 2000
# the method judged by the success rule, as returned by scripts/dette_analyse.method_key
METHOD = ["4cacd379b7e3b286", "claude-opus-5-5", "claude-sonnet-5-5", "claude-opus-5-5", 3, ["medium"], False]

# (number, level, title, what it takes)
GOALS = [
    (1, 1, "Rules fixed first", "Method, main measure and success threshold written and dated before any result is seen."),
    (2, 1, "No leak", "Every prediction is made before the outcome is known, on trades the model cannot have learned."),
    (3, 1, "Fair comparison", "Beats the same model asked directly for a probability on the same trades, and the average of several answers with the same number of calls."),
    (4, 1, "Better probabilities", "Separates winners from losers better (AUROC) and gives more accurate probabilities (Brier)."),
    (5, 1, "Enough cases", "About 2,000 trades, or 500 forecasting questions, and a 95% interval of the gain that excludes zero."),
    (6, 1, "Mechanism confirmed", "The gap in assumptions predicts the outcome at equal story length, and random counts do not."),
    (7, 1, "Reliable counting", "On 100 stories, a human and the AI sort facts and assumptions alike (kappa 0.7 or more)."),
    (8, 2, "Several models", "Holds on at least 3 families, such as Claude, GPT and Gemini."),
    (9, 2, "Several fields", "Holds in at least 2 fields outside finance, such as sport or the economy."),
    (10, 2, "Truly new", "Nobody has published it, and it beats the best existing calibration methods."),
    (11, 2, "Reproduced by others", "Code and data are public, and an independent team finds the same effect."),
]
STAGES = [(5, "Improves how trades are judged"), (7, "We also know why: a solid paper"), (11, "An advance for AI")]


def load_manual():
    try:
        with open(MANUAL, encoding="utf-8") as fh:
            return json.load(fh)
    except FileNotFoundError:
        return {}


def no_leak(log):
    """(predictions that pass, predictions checked): finished before the earliest possible exit, dossier frozen on the
    decision date, decision after the training cut-off declared for the model."""
    ok = 0
    for r in log:
        price = ((r["dossier"]["data"].get("context") or {}).get("price") or {}).get("last_date") or ""
        ok += bool(r.get("apres_coupure") and r["fini_le"][:10] < sessions.after(r["decision_date"], 21)
                   and price <= r["decision_date"])
    return ok, len(log)


def sample(rows, seen, size=MIN_RESULTS):
    """The trades of the success rule (data/research/regle_succes.md): the first `size` eligible ones to get a result.
    seen: trades whose provisional v1.1 result was known before the rule was written."""
    return [r for r in rows if r["apres_coupure"] and r["methode"] == METHOD and r["trade_id"] not in seen][:size]


def verdict(rows, seed=7, draws=2000):
    """Page minus the direct probability on the same trades. Brier (main measure, lower is better) with a 95% interval
    from a bootstrap of whole companies, and AUROC (higher is better)."""
    from scripts import dette_analyse as A
    y, a, b = [r["y"] for r in rows], [r["p_gain"] for r in rows], [r["p_verbal"] for r in rows]
    if len(set(y)) < 2:
        return None
    by = {}
    for r in rows:
        s = by.setdefault(r["actif"], [0.0, 0])
        s[0] += (r["p_gain"] - r["y"]) ** 2 - (r["p_verbal"] - r["y"]) ** 2
        s[1] += 1
    groups, rng, vals = [by[k] for k in sorted(by)], random.Random(seed), []
    for _ in range(draws):
        pick = rng.choices(groups, k=len(groups))
        vals.append(sum(g[0] for g in pick) / sum(g[1] for g in pick))
    vals.sort()
    return {"auroc": A.auroc(a, y) - A.auroc(b, y), "brier": A.brier(a, y) - A.brier(b, y),
            "ci": [vals[int(.025 * draws)], vals[int(.975 * draws) - 1]]}


def evaluate(log, rows, manual, min_results=MIN_RESULTS):
    n_ok, n_all = no_leak(log)
    n = len(rows)
    g = verdict(rows) if n >= min_results else None
    better = bool(g and g["auroc"] > 0 and g["brier"] < 0)
    solid = bool(g and g["ci"][1] < 0)
    count = f"{n:,} of {min_results:,} results"
    auto = {2: (n_all > 0 and n_ok == n_all, f"{n_ok} of {n_all} predictions pass"),
            4: (better, f"AUROC {g['auroc']:+.3f}, Brier {g['brier']:+.4f}" if g else f"judged at {min_results:,} results"),
            5: (solid, f"{count}, interval {g['ci'][0]:+.4f} to {g['ci'][1]:+.4f}" if g else count)}
    out = []
    for num, level, title, need in GOALS:
        m = manual.get(str(num)) or {}
        proven = bool(m.get("done") and m.get("evidence") and m.get("date"))
        done, status = auto.get(num, (False, m.get("status") or "not started"))
        if proven and num != 2:  # a leak found in the logs can never be ticked away by hand
            done, status = True, m["evidence"]
        out.append({"n": num, "level": level, "title": title, "need": need, "done": done, "status": status,
                    **({"date": m["date"]} if proven and num != 2 else {})})
    k = sum(c["done"] for c in out)
    return {"done": k, "total": len(out), "pct": round(100 * k / len(out)), "goals": out,
            "stages": [{"upto": u, "label": lab, "done": sum(c["done"] for c in out[:u])} for u, lab in STAGES]}


def build(site, log=print):
    from scripts import dette_analyse as A
    seen = {i["trade_id"] for i in dette.read_jsonl(dette.ISSUES) if i.get("mesure") != sessions.MEASURE}
    rows = sample(A.load_resolved(), seen)
    out = {"updated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
           **evaluate(dette.read_jsonl(dette.LOG), rows, load_manual())}
    with open(os.path.join(site, "criteria.json"), "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, separators=(",", ":"))
    log(f"criteria: {out['done']}/{out['total']} goals met")
    return out


if __name__ == "__main__":  # python -m insider.criteres
    build(os.path.join(dette.ROOT, "docs", "data"))
