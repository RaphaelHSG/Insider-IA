"""Daily pipeline: collect Form 4 purchases -> filter US small caps -> context -> baseline + AI scores -> outcomes -> site data.
Usage: python run.py [--days N] [--no-ai]"""
import argparse
import glob
import json
import os
import sys
import time
from datetime import date, datetime, timedelta, timezone

from insider import collect, enrich, outcomes, score

ROOT = os.path.dirname(os.path.abspath(__file__))
MASTER = os.path.join(ROOT, "data", "events")
SITE = os.path.join(ROOT, "docs", "data")
STATE = os.path.join(ROOT, "data", "state.json")
MCAP_MIN, MCAP_MAX = 300e6, 2e9


def log(*a):
    print(*a, flush=True)


def load_events():
    evs = []
    for f in sorted(glob.glob(os.path.join(MASTER, "*.json"))):
        evs += json.load(open(f))
    return evs


def save_events(evs):
    os.makedirs(MASTER, exist_ok=True)
    by_month = {}
    for e in evs:
        by_month.setdefault(e["filing_date"][:7], []).append(e)
    for m, xs in by_month.items():
        xs.sort(key=lambda e: (e["filing_date"], e["accession"]))
        with open(os.path.join(MASTER, f"{m}.json"), "w") as fh:
            json.dump(xs, fh, ensure_ascii=False, indent=0, default=str)


def load_state():
    try:
        return json.load(open(STATE))
    except FileNotFoundError:
        return {"done_dates": [], "runs": []}


def add_universe_fields(ev):
    asof = ev["filing_date"]
    ev["in_universe"] = False
    if not ev["ticker"] or not ev["issuer_cik"]:
        ev["excluded"] = "pas de ticker"
        return
    try:
        pxf = enrich.price_features(ev["ticker"], asof)
        sh = enrich.shares_outstanding(ev["issuer_cik"], asof)
    except Exception as e:
        ev["excluded"] = f"erreur données: {e}"[:120]
        return
    if not pxf:
        ev["excluded"] = "pas de cours"
        return
    if not sh:
        ev["excluded"] = "nb d'actions inconnu"
        return
    ev["market_cap"] = round(pxf["last_close"] * sh)
    if pxf["last_close"] < 1:
        ev["excluded"] = "penny stock (<1$)"
    elif not (MCAP_MIN <= ev["market_cap"] <= MCAP_MAX):
        ev["excluded"] = "hors small cap 300M-2B$"
    else:
        ev["in_universe"] = True
        ev["ctx"] = enrich.context(ev, asof)


def add_cluster_fields(ev, all_evs):
    d0 = enrich.add_days(ev["filing_date"], -30)
    same = [e for e in all_evs if e["issuer_cik"] == ev["issuer_cik"] and d0 <= e["filing_date"] <= ev["filing_date"]]
    names = {}
    for e in same:
        for o in e["owners"]:
            names[o["cik"]] = o["name"]
    ev["n_insiders_30d"] = len(names)
    ev["insiders_30d"] = sorted(names.values())[:12]
    ev["value_30d_all_insiders"] = round(sum(e["value"] for e in same))


def lite(e):
    keys = ("accession", "ticker", "issuer", "filing_date", "trade_last", "value", "avg_price", "pct_own_increase",
            "market_cap", "n_insiders_30d", "plan_10b5_1", "url", "baseline", "outcome", "scored_at")
    x = {k: e.get(k) for k in keys}
    x["owners"] = [{"name": o["name"], "title": o["title"] or ("Director" if o["director"] else "10% owner" if o["ten_pct"] else "")}
                   for o in e["owners"]]
    p = (e.get("ctx") or {}).get("price") or {}
    x["ret_20d"], x["pct_from_52w_high"] = p.get("ret_20d"), p.get("pct_from_52w_high")
    x["sector"] = ((e.get("ctx") or {}).get("filings") or {}).get("sic")
    if e.get("ai"):
        x["ai"] = {k: e["ai"][k] for k in ("score", "type_achat", "risque_dilution", "these", "signaux_positifs",
                                            "signaux_negatifs", "catalyseur", "model")}
    return x


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=int(os.environ.get("BACKFILL_DAYS", "7")))
    ap.add_argument("--no-ai", action="store_true")
    ap.add_argument("--max-ai", type=int, default=int(os.environ.get("MAX_AI_PER_RUN", "60")))
    a = ap.parse_args()

    t0 = time.time()
    state = load_state()
    evs = load_events()
    seen = {e["accession"] for e in evs}
    today = datetime.now(timezone.utc).date()
    run = {"started": datetime.now(timezone.utc).isoformat(timespec="seconds"), "new_events": 0, "new_universe": 0,
           "ai_scored": 0, "dates": [], "errors": []}

    # 1. collect every day not yet done in the window (index for day D is complete the next morning)
    for k in range(a.days, 0, -1):
        d = today - timedelta(days=k)
        if d.isoformat() in state["done_dates"] or d.weekday() >= 5:
            continue
        try:
            got = collect.purchases_on(d, log)
        except Exception as e:
            run["errors"].append(f"{d}: {e}"[:200])
            log("collect failed", d, e)
            continue
        if got is None:
            if (today - d).days >= 4:  # holiday: no index will ever appear
                state["done_dates"].append(d.isoformat())
            continue
        new = [g for g in got if g["accession"] not in seen]
        for i, ev in enumerate(new):
            add_universe_fields(ev)
            seen.add(ev["accession"])
            if not ev["in_universe"]:  # keep only what clustering needs, the repo must stay small
                new[i] = {k: ev.get(k) for k in ("accession", "issuer_cik", "issuer", "ticker", "filing_date", "value",
                                                 "market_cap", "excluded", "in_universe")}
                new[i]["owners"] = [{"cik": o["cik"], "name": o["name"]} for o in ev["owners"]]
        evs += new
        for ev in new:
            add_cluster_fields(ev, evs)
            if ev["in_universe"]:
                ev["baseline"] = score.baseline_score(ev)
        run["new_events"] += len(new)
        run["new_universe"] += sum(1 for e in new if e["in_universe"])
        run["dates"].append(d.isoformat())
        state["done_dates"].append(d.isoformat())
        save_events(evs)  # checkpoint
        log(f"{d}: {len(new)} new purchase filings, {sum(1 for e in new if e['in_universe'])} in small-cap universe")

    # 2. AI scoring (only uses the context frozen at collection time)
    if not a.no_ai and os.environ.get("ANTHROPIC_API_KEY"):
        todo = [e for e in evs if e.get("in_universe") and not e.get("ai") and e.get("ai_failures", 0) < 3]
        todo.sort(key=lambda e: e["filing_date"], reverse=True)
        for ev in todo[: a.max_ai]:
            try:
                ev["ai"] = score.ai_score(ev)
                ev["scored_at"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
                run["ai_scored"] += 1
                log(f"AI {ev['ticker']} {ev['filing_date']}: {ev['ai']['score']}")
            except Exception as e:
                ev["ai_failures"] = ev.get("ai_failures", 0) + 1
                run["errors"].append(f"AI {ev['ticker']}: {e}"[:200])
                log("AI failed", ev["ticker"], e)
    elif not a.no_ai:
        log("ANTHROPIC_API_KEY not set: AI scoring skipped (baseline only)")
        run["errors"].append("Clé ANTHROPIC_API_KEY absente : notation IA en attente")

    # 3. outcomes + stats
    outcomes.update_outcomes(evs, log)
    save_events(evs)
    st = outcomes.stats(evs)

    # 4. site data
    os.makedirs(SITE, exist_ok=True)
    uni = sorted([e for e in evs if e.get("in_universe")], key=lambda e: (e["filing_date"], e.get("value", 0)), reverse=True)
    with open(os.path.join(SITE, "events.json"), "w") as fh:
        json.dump([lite(e) for e in uni], fh, ensure_ascii=False, separators=(",", ":"), default=str)
    run["seconds"] = round(time.time() - t0)
    state["done_dates"] = sorted(set(state["done_dates"]))[-400:]
    state["runs"] = (state.get("runs", []) + [run])[-60:]
    st["last_run"] = run
    st["updated"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    st["excluded_counts"] = {}
    for e in evs:
        if not e.get("in_universe"):
            st["excluded_counts"][e.get("excluded", "?")] = st["excluded_counts"].get(e.get("excluded", "?"), 0) + 1
    with open(os.path.join(SITE, "stats.json"), "w") as fh:
        json.dump(st, fh, ensure_ascii=False, indent=1)
    os.makedirs(os.path.dirname(STATE), exist_ok=True)
    json.dump(state, open(STATE, "w"), indent=1)
    log(json.dumps(run, ensure_ascii=False))


if __name__ == "__main__":
    sys.exit(main())
