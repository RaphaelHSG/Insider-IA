"""The 11 goals that say whether the « dette d'hypothèses » method (Page 4.6) works, for the gauge of the Research tab.

List written by Raphael on 2026-12-30. Gauge = goals ticked / 11, so all 11 ticked = 100%. Making money is not a goal.

Goals 2, 4 and 5 are measured from the logs on every run. The others need a study: they are ticked in
data/research/criteres.json, and only count with a date and a link or sentence of evidence next to the tick.
4 and 5 stay open until MIN_RESULTS trades have a result, so that an early lucky streak never ticks them."""
import json
import os
import random
from datetime import datetime, timezone

from . import dette, sessions

MANUAL = os.path.join(dette.RDIR, "criteres.json")
MIN_RESULTS = 2000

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


def gains(rows, seed=7):
    """Page minus the direct probability on the same trades, with 95% intervals. AUROC: higher is better, Brier: lower."""
    from scripts import dette_analyse as A
    y, a, b = [r["y"] for r in rows], [r["p_gain"] for r in rows], [r["p_verbal"] for r in rows]
    if len(set(y)) < 2:
        return None
    rng = random.Random(seed)
    return {k: {"diff": f(a, y) - f(b, y), "ci": A.boot_diff(a, b, y, f, rng)} for k, f in (("auroc", A.auroc), ("brier", A.brier))}


def evaluate(log, rows, manual, min_results=MIN_RESULTS):
    n_ok, n_all = no_leak(log)
    n = len(rows)
    g = gains(rows) if n >= min_results else None
    better = bool(g and g["auroc"]["diff"] > 0 and g["brier"]["diff"] < 0)
    solid = bool(better and g["auroc"]["ci"][0] > 0 and g["brier"]["ci"][1] < 0)
    count = f"{n:,} of {min_results:,} results"
    auto = {2: (n_all > 0 and n_ok == n_all, f"{n_ok} of {n_all} predictions pass"),
            4: (better, f"AUROC {g['auroc']['diff']:+.3f}, Brier {g['brier']['diff']:+.4f}" if g else f"judged at {min_results:,} results"),
            5: (solid, count)}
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
    rows = [r for r in A.load_resolved() if r["apres_coupure"]]
    out = {"updated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
           **evaluate(dette.read_jsonl(dette.LOG), rows, load_manual())}
    with open(os.path.join(site, "criteria.json"), "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, separators=(",", ":"))
    log(f"criteria: {out['done']}/{out['total']} goals met")
    return out


if __name__ == "__main__":  # python -m insider.criteres
    build(os.path.join(dette.ROOT, "docs", "data"))
