"""Measure what happened after each event and compare AI vs baseline (the live research protocol)."""
import math

from . import sessions
from .net import yahoo_daily

HORIZONS = (5, 21, 63)
COST_ROUND_TRIP = 0.006  # small-cap estimate: spread + commission + impact (same as the backtest)
BENCH = "IWM"


def update_outcomes(events, log=print, now=None):
    """Entry and exit: see sessions.py. A result measured with an older rule is kept aside (outcome_v1_1) and measured
    again; a buy that was scored again starts from its new scoring time."""
    bench = {p["date"]: p for p in yahoo_daily(BENCH)}
    if not bench:
        log("benchmark prices unavailable, outcomes not updated")
        return
    done = sessions.last_done(now)
    n = redo = 0
    for ev in events:
        out = ev.setdefault("outcome", {})
        if not ev.get("in_universe"):
            continue
        day = sessions.event_entry(ev)
        if out and (out.get("rule") != sessions.MEASURE or out.get("entry_day") != day):
            if "rule" not in out:
                ev.setdefault("outcome_v1_1", dict(out))
                redo += 1
            out.clear()
        if day is None or day > done or all(f"ab{h}" in out for h in HORIZONS):
            continue
        px = sessions.common(yahoo_daily(ev["ticker"]), bench)
        w = sessions.window(px, day, 1, done)
        if not w:
            continue
        out.update({"rule": sessions.MEASURE, "entry_day": day, "entry_date": w[0]["date"], "entry_open": round(w[0]["open"], 4)})
        for h in HORIZONS:
            w = None if f"ab{h}" in out else sessions.window(px, day, h, done)
            if not w:
                continue
            e, x = w
            r = x["close"] / e["open"] - 1
            rb = bench[x["date"]]["close"] / bench[e["date"]]["open"] - 1
            out[f"r{h}"] = round(r, 5)
            out[f"ab{h}"] = round(r - rb, 5)
            out[f"net{h}"] = round(r - rb - COST_ROUND_TRIP, 5)
            n += 1
    log(f"outcomes updated: {n} new measurements" + (f", {redo} buys moved to rule {sessions.MEASURE}" if redo else ""))


def _spearman(a, b):
    def rank(v):
        o = sorted(range(len(v)), key=lambda i: v[i])
        r = [0.0] * len(v)
        i = 0
        while i < len(o):
            j = i
            while j + 1 < len(o) and v[o[j + 1]] == v[o[i]]:
                j += 1
            for k in range(i, j + 1):
                r[o[k]] = (i + j) / 2
            i = j + 1
        return r
    ra, rb = rank(a), rank(b)
    n = len(a)
    ma, mb = sum(ra) / n, sum(rb) / n
    cov = sum((x - ma) * (y - mb) for x, y in zip(ra, rb))
    va = math.sqrt(sum((x - ma) ** 2 for x in ra))
    vb = math.sqrt(sum((y - mb) ** 2 for y in rb))
    return cov / (va * vb) if va and vb else None


def _tercile_spread(rows, key, h):
    rows = sorted(rows, key=lambda r: r[key])
    n = len(rows) // 3
    if n < 5:
        return None
    lo, hi = rows[:n], rows[-n:]
    m = lambda xs: sum(x[f"net{h}"] for x in xs) / len(xs)
    s = lambda xs: math.sqrt(sum((x[f"net{h}"] - m(xs)) ** 2 for x in xs) / (len(xs) - 1))
    spread = m(hi) - m(lo)
    se = math.sqrt(s(hi) ** 2 / len(hi) + s(lo) ** 2 / len(lo))
    return {"top": round(m(hi), 5), "bottom": round(m(lo), 5), "spread": round(spread, 5),
            "t": round(spread / se, 2) if se else None, "n_per_tercile": n}


def stats(events):
    uni = [e for e in events if e.get("in_universe")]
    scored = [e for e in uni if e.get("ai")]
    res = {"events_total": len(events), "events_universe": len(uni), "events_ai_scored": len(scored),
           "target_events": 3600, "horizons": {}}
    for h in HORIZONS:
        rows = [{"ai": e["ai"]["score"], "base": e["baseline"], f"net{h}": e["outcome"][f"net{h}"]}
                for e in scored if f"net{h}" in e.get("outcome", {})]
        if not rows:
            res["horizons"][str(h)] = {"n": 0}
            continue
        y = [r[f"net{h}"] for r in rows]
        res["horizons"][str(h)] = {
            "n": len(rows),
            "mean_net_all": round(sum(y) / len(y), 5),
            "hit_rate_all": round(sum(1 for v in y if v > 0) / len(y), 3),
            "ai": {"spearman": _round(_spearman([r["ai"] for r in rows], y)), "terciles": _tercile_spread(rows, "ai", h)},
            "baseline": {"spearman": _round(_spearman([r["base"] for r in rows], y)),
                         "terciles": _tercile_spread(rows, "base", h)},
            "by_score": _buckets(rows, h),
        }
    return res


def _buckets(rows, h):
    """Average net result per AI score band: the table used to re-check the 65 threshold once enough buys are measured."""
    out = {}
    for lo, hi, name in ((0, 45, "<45"), (45, 55, "45-54"), (55, 65, "55-64"), (65, 101, "65+")):
        y = [r[f"net{h}"] for r in rows if lo <= r["ai"] < hi]
        out[name] = {"n": len(y), "mean_net": round(sum(y) / len(y), 5) if y else None,
                     "hit_rate": round(sum(1 for v in y if v > 0) / len(y), 3) if y else None}
    return out


def _round(x):
    return round(x, 4) if x is not None else None
