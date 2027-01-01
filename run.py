"""Daily pipeline: collect Form 4 purchases -> filter US small caps -> context -> baseline + AI scores -> outcomes -> site data.
Usage: python run.py [--days N] [--no-ai]"""
import argparse
import glob
import json
import os
import sys
import time
from datetime import date, datetime, timedelta, timezone

from insider import collect, criteres, dette, enrich, geo, markets, outcomes, research, score

ROOT = os.path.dirname(os.path.abspath(__file__))
MASTER = os.path.join(ROOT, "data", "events")
SITE = os.path.join(ROOT, "docs", "data")
STATE = os.path.join(ROOT, "data", "state.json")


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
        return {"runs": []}


def add_cluster_fields(ev, hist):
    d0 = enrich.add_days(ev["filing_date"], -30)
    same = [h for h in hist.get(ev["ticker"], []) if d0 <= h["filing_date"] <= ev["filing_date"]]
    names = sorted({h["name"] for h in same} | {o["name"] for o in ev["owners"]})
    ev["n_insiders_30d"] = len(names)
    ev["insiders_30d"] = names[:12]
    ev["value_30d_all_insiders"] = round(sum(h["value"] for h in same))


def notify(topic, ev, reminder=False):
    import requests
    a = ev["ai"]
    who = ev["owners"][0]["name"] if ev["owners"] else ""
    body = (f"{ev['issuer']} · ${ev['value'] / 1e3:,.0f}k bought by {who}"
            + (f" · {ev['n_insiders_30d']} insiders in 30 days" if ev.get("n_insiders_30d", 1) >= 2 else "")
            + f"\n{a['these'][:300]}")
    r = requests.post(f"https://ntfy.sh/{topic}", data=body.encode("utf-8"), timeout=20, headers={
        "Title": (f"Reminder: {ev['ticker']} · AI {a['score']} · signal from last night" if reminder
                  else f"{ev['ticker']} · AI {a['score']} · strong signal").encode("utf-8"),
        "Tags": "rotating_light,chart_with_upwards_trend", "Priority": "urgent" if a["score"] >= 75 else "high",
        "Click": "https://raphaelhsg.github.io/Insider-IA/"})
    r.raise_for_status()


def lite(e):
    keys = ("accession", "ticker", "issuer", "filing_date", "trade_last", "value", "avg_price", "pct_own_increase",
            "market_cap", "n_insiders_30d", "insiders_30d", "plan_10b5_1", "url", "baseline", "outcome", "scored_at", "collected_at",
            "sector", "sector_broad")
    x = {k: e.get(k) for k in keys}
    x["owners"] = [{"name": o["name"], "title": o.get("title") or ""} for o in e["owners"]]
    p = (e.get("ctx") or {}).get("price") or {}
    x["ret_20d"], x["pct_from_52w_high"] = p.get("ret_20d"), p.get("pct_from_52w_high")
    if e.get("ai"):
        x["ai"] = {k: e["ai"].get(k) for k in ("score", "score_raw", "gate", "readings", "type_achat", "risque_dilution", "these",
                                                "signaux_positifs", "signaux_negatifs", "catalyseur", "model", "prompt_version")}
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

    # 1. collect purchases filed in the window (re-reads a few days back: Finnhub can lag the SEC)
    since = today - timedelta(days=a.days)
    run_universe = []
    try:
        uni = collect.universe(log)
        run_universe = sorted(uni)
        got, hist = collect.purchases(uni, since, log)
        new = [g for g in got if g["accession"] not in seen and g["filing_date"] < today.isoformat()]
        now_iso = datetime.now(timezone.utc).isoformat(timespec="seconds")
        for ev in new:
            seen.add(ev["accession"])
            ev["collected_at"] = now_iso
            ev["in_universe"] = True
            add_cluster_fields(ev, hist)
            ev["ctx"] = enrich.context(ev, ev["filing_date"])
            pxf = ev["ctx"].get("price") or {}
            if pxf.get("last_close") is not None and pxf["last_close"] < 1:
                ev["in_universe"], ev["excluded"] = False, "penny stock (<1$)"
            ev["baseline"] = score.baseline_score(ev)
        evs += new
        run["new_events"] = len(new)
        run["new_universe"] = sum(1 for e in new if e["in_universe"])
        run["dates"] = sorted({e["filing_date"] for e in new})
        run["universe_size"] = len(uni)
        save_events(evs)
        log(f"{len(new)} new purchase events")
    except Exception as e:
        run["errors"].append(f"collecte: {e}"[:200])
        log("collect failed", e)

    # 2. AI scoring (only uses the context frozen at collection time)
    if not a.no_ai and os.environ.get("ANTHROPIC_API_KEY"):
        # v1.3 re-reads, once, the buys of the last 30 days that were scored by an older prompt (new context added
        # point-in-time first); older events keep their original scores so the track record is not rewritten
        recent30 = (today - timedelta(days=30)).isoformat()
        for e in evs:
            if (e.get("in_universe") and e.get("ai") and e["filing_date"] >= recent30
                    and not str(e["ai"].get("prompt_version", "")).startswith("v1.3")):
                try:
                    enrich.extra_context(e, e["filing_date"])
                except Exception as ex:
                    log("extra context failed", e["ticker"], ex)
                e.setdefault("ai_history", []).append({k: e["ai"].get(k) for k in ("score", "prompt_version")})
                e["ai"] = None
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
        # one-off: English wording for judgements written in French before v1.2 (scores untouched)
        for ev in [e for e in evs if e.get("ai") and str(e["ai"].get("prompt_version", "")).startswith("v1.1")
                   and not e["ai"].get("text_en") and e["ai"].get("tr_failures", 0) < 3][:80]:
            try:
                ev["ai"].update(score.translate_text(ev["ai"]))
                ev["ai"]["text_en"] = True
            except Exception as e:
                ev["ai"]["tr_failures"] = ev["ai"].get("tr_failures", 0) + 1
                log("translation failed", ev["ticker"], e)
    elif not a.no_ai:
        log("ANTHROPIC_API_KEY not set: AI scoring skipped (baseline only)")
        run["errors"].append("ANTHROPIC_API_KEY missing: AI scoring pending")

    # 2b. push notification for strong new signals (ntfy.sh topic kept in the NTFY_TOPIC secret)
    topic = os.environ.get("NTFY_TOPIC")
    if topic:
        thr = int(os.environ.get("NOTIFY_MIN", "65"))
        recent = (today - timedelta(days=4)).isoformat()
        for ev in evs:
            if ev.get("ai") and not ev.get("notified") and ev["ai"]["score"] >= thr and ev["filing_date"] >= recent:
                try:
                    notify(topic, ev)
                    ev["notified"] = True
                    ev["notified_at"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
                    run["notified"] = run.get("notified", 0) + 1
                except Exception as e:
                    run["errors"].append(f"notification {ev['ticker']}: {e}"[:200])

        # alerts sent at night (22:00-07:00 Swiss time) are sent again once, between 07:00 and 11:00
        from zoneinfo import ZoneInfo
        zh = datetime.now(ZoneInfo("Europe/Zurich"))
        if 7 <= zh.hour < 11:
            for ev in evs:
                if ev.get("notified") and not ev.get("notified_at") and ev.get("scored_at"):
                    ev["notified_at"] = ev["scored_at"]  # alerts sent before notified_at existed
                na = ev.get("notified_at")
                if not na or ev.get("reminded") or ev["filing_date"] < recent:
                    continue
                at = datetime.fromisoformat(na).astimezone(ZoneInfo("Europe/Zurich"))
                if (zh - at).total_seconds() < 12 * 3600 and (at.hour >= 22 or at.hour < 7):
                    try:
                        notify(topic, ev, reminder=True)
                        ev["reminded"] = True
                    except Exception as e:
                        run["errors"].append(f"reminder {ev['ticker']}: {e}"[:200])

    # 2c. Agent 4, hypothesis debt, in shadow mode: runs after the alerts, never changes them (research only)
    if not a.no_ai and os.environ.get("ANTHROPIC_API_KEY") and os.environ.get("DETTE_ACTIF", "1") == "1":
        try:
            run["dette"] = dette.run_shadow(evs, log)
            save_events(evs)
        except Exception as e:
            run["errors"].append(f"dette: {e}"[:200])
            log("dette failed", e)

    # 3. outcomes + stats
    outcomes.update_outcomes(evs, log)
    save_events(evs)
    try:  # resolution job of Agent 4: appends the outcome of every logged trade whose 21-day result is known
        dette.resolve(evs, log)
    except Exception as e:
        run["errors"].append(f"dette resolve: {e}"[:200])
    st = outcomes.stats(evs)

    # 3b. research tab: rebuild history a few dozen tickers per run (methods 1-2), then compare all five methods
    try:
        research.remeasure(log)
        research.fill63(log)
        if run_universe and evs:
            research.backfill(run_universe, min(e["filing_date"] for e in evs), log, n=int(os.environ.get("RESEARCH_BACKFILL", "60")))
    except Exception as e:
        run["errors"].append(f"research backfill: {e}"[:200])
    try:
        os.makedirs(SITE, exist_ok=True)
        research.build(evs, SITE, log)
    except Exception as e:
        run["errors"].append(f"research: {e}"[:200])
    try:  # gauge of the Research tab: the 11 goals of the hypothesis debt method
        criteres.build(SITE, log)
    except Exception as e:
        run["errors"].append(f"criteria: {e}"[:200])

    # 4. site data
    os.makedirs(SITE, exist_ok=True)
    uni = sorted([e for e in evs if e.get("in_universe")], key=lambda e: (e["filing_date"], e.get("value", 0)), reverse=True)
    try:  # headquarters for the map (cached; new tickers only)
        hq = geo.locate(sorted({e["ticker"] for e in uni}), log, max_new=80)
    except Exception as e:
        hq = {}
        run["errors"].append(f"hq: {e}"[:200])
    rows = []
    for e in uni:
        x = lite(e)
        h = hq.get(e["ticker"])
        if h and h.get("lat") is not None:
            x["hq"] = {"city": h.get("city"), "state": h.get("state"), "lat": h["lat"], "lon": h["lon"]}
        rows.append(x)
    with open(os.path.join(SITE, "events.json"), "w") as fh:
        json.dump(rows, fh, ensure_ascii=False, separators=(",", ":"), default=str)
    try:
        write_prices(sorted({e["ticker"] for e in uni} | {"IWM"}), log)  # IWM: benchmark for the Trades tab
    except Exception as e:
        run["errors"].append(f"prices: {e}"[:200])
    try:
        write_buybacks(uni, log)
    except Exception as e:
        run["errors"].append(f"buybacks: {e}"[:200])
    run["seconds"] = round(time.time() - t0)
    state["runs"] = (state.get("runs", []) + [run])[-60:]
    st["last_run"] = run
    st["updated"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    st["excluded_counts"] = {}
    for e in evs:
        if not e.get("in_universe"):
            st["excluded_counts"][e.get("excluded", "?")] = st["excluded_counts"].get(e.get("excluded", "?"), 0) + 1
    try:
        mk = markets.snapshot(evs, log)
        mk["updated"] = st["updated"]
        with open(os.path.join(SITE, "markets.json"), "w") as fh:
            json.dump(mk, fh, ensure_ascii=False, separators=(",", ":"))
    except Exception as e:
        run["errors"].append(f"marchés: {e}"[:200])
    with open(os.path.join(SITE, "stats.json"), "w") as fh:
        json.dump(st, fh, ensure_ascii=False, indent=1)
    os.makedirs(os.path.dirname(STATE), exist_ok=True)
    json.dump(state, open(STATE, "w"), indent=1)
    log(json.dumps(run, ensure_ascii=False))


def write_prices(tickers, log=print):
    """docs/data/px/<T>.json: about one year of daily candles for the company chart. Refreshed once per UTC day
    after 21:00 (US close), or when missing, so the 20-minute runs do not rewrite them."""
    from insider.net import yahoo_daily
    d = os.path.join(SITE, "px")
    os.makedirs(d, exist_ok=True)
    now = datetime.now(timezone.utc)
    n = 0
    for t in tickers:
        f = os.path.join(d, t.replace("/", "-") + ".json")
        try:
            old = json.load(open(f)).get("asof")
        except Exception:
            old = None
        if old and (old == now.date().isoformat() or now.hour < 21):
            continue
        px = yahoo_daily(t, "1y")
        if not px:
            continue
        r2 = lambda v: round(v, 4 if v < 10 else 2)
        rows = [[p["date"], r2(p["open"]), r2(p["high"]), r2(p["low"]), r2(p["close"]), int(p["volume"])] for p in px]
        with open(f, "w") as fh:
            json.dump({"t": t, "asof": now.date().isoformat(), "d": rows}, fh, separators=(",", ":"))
        n += 1
    if n:
        log(f"prices: {n} chart files written")


def write_buybacks(uni, log=print):
    """docs/data/buybacks.json: latest repurchase programme announced in the past year, per company shown in the app.
    Display only (the AI gets its own point-in-time copy in ctx). Each company is re-checked once per UTC day."""
    f = os.path.join(SITE, "buybacks.json")
    try:
        old = json.load(open(f))
    except Exception:
        old = {}
    today = datetime.now(timezone.utc).date().isoformat()
    since = (datetime.now(timezone.utc).date() - timedelta(days=45)).isoformat()
    mcap = {}
    for e in uni:
        if e["filing_date"] >= since:
            mcap.setdefault(e["ticker"], (e.get("market_cap"), e.get("issuer")))
    out, n = {}, 0
    for t, (mc, nm) in mcap.items():
        o = old.get(t)
        if o and o.get("checked") == today and o.get("v") == 2:
            out[t] = o
            continue
        if n >= 120:  # Finnhub budget per run; the rest is picked up by the next runs
            if o:
                out[t] = o
            continue
        try:
            b = enrich.buyback(t, today, mc, name=nm)
        except Exception:
            if o:
                out[t] = o
            continue
        n += 1
        out[t] = {**b, "checked": today, "v": 2}
    with open(f, "w") as fh:
        json.dump(out, fh, ensure_ascii=False, separators=(",", ":"))
    if n:
        log(f"buybacks: {n} companies checked, {sum(1 for v in out.values() if v.get('found'))} with a programme")


if __name__ == "__main__":
    sys.exit(main())
