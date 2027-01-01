"""Research tab: six ways to rank the same insider buys, compared under a protocol fixed in advance
(insider/research_protocol.json), plus method 6 (Agent 4, hypothesis debt, shadow mode) since protocol v1.1.
No extra AI calls: methods 3-6 reuse the scores the live pipeline already made.

- backfill(): rebuilds historical buys a few dozen tickers per run (Finnhub Form 4 + Yahoo prices), for methods 1-2.
- build(): computes every method, threshold and test, writes docs/data/research.json and a CSV for reproducibility."""
import hashlib
import json
import math
import os
import shutil
from datetime import date, datetime, timedelta, timezone

from . import sessions
from .net import finnhub, yahoo_daily

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HIST = os.path.join(ROOT, "data", "research", "history.json")
PROTO = os.path.join(ROOT, "insider", "research_protocol.json")
START = "2021-06-01"
COST = 0.006
METHODS = ["rule", "model", "ai1", "ai3", "both", "debt"]
THRS = ["fixed", "top10", "learned"]
HOLD_MODEL = 63       # longer hold tested on Ridge ("model") trades next to the 21 sessions, since protocol v1.3


# ---------------------------------------------------------------- features shared by history and live
def rule_score(n_ins, pct, value, r20):
    pts = (2.0 if (n_ins or 1) >= 2 else 0) + (1.0 if pct is not None and pct >= 10 else 0)
    pts += (1.0 if value >= 100_000 else 0) + (0.5 if r20 is not None and r20 < -0.10 else 0)
    return round(pts / 4.5 * 100, 1)


def feats(r):
    """Model inputs. r: dict with value, pct, n_ins, r20, r60, hi52, dvol."""
    clip = lambda v, a, b: max(a, min(b, v))
    pct = r.get("pct")
    return [math.log10(max(r["value"], 1000)), clip(pct, 0, 200) / 100 if pct is not None else 0.1,
            1.0 if (r.get("n_ins") or 1) >= 2 else 0.0, clip(r.get("r20") or 0, -0.8, 0.8), clip(r.get("r60") or 0, -0.9, 1.5),
            clip(r.get("hi52") or 0, -1, 0), math.log10(max(r.get("dvol") or 1e4, 1e4))]


def _outcome(px, bench, fd, h, done):
    """Past buys: entry HISTORY_LAG sessions after filing (px: bars already matched with the benchmark's days)."""
    w = sessions.window(px, sessions.after(fd, sessions.HISTORY_LAG), h, done)
    if not w:
        return None
    e, x = w
    return round((x["close"] / e["open"] - 1) - (bench[x["date"]]["close"] / bench[e["date"]]["open"] - 1) - COST, 5)


# ---------------------------------------------------------------- historical backfill
def load_hist():
    try:
        return json.load(open(HIST))
    except Exception:
        return {"done": {}, "events": [], "measure": sessions.MEASURE}


def save_hist(H):
    os.makedirs(os.path.dirname(HIST), exist_ok=True)
    with open(HIST, "w") as fh:
        json.dump(H, fh, separators=(",", ":"))


def remeasure(log=print, n=320):
    """Moves the past buys to the current entry/exit rule, n tickers per run. New results wait in m5/m21 and replace
    net5/net21 together once every ticker is done, so the past sample never mixes two rules."""
    H = load_hist()
    if H.get("measure") == sessions.MEASURE:
        return
    bench = {p["date"]: p for p in yahoo_daily("IWM", "5y")}
    if not bench:
        log("research remeasure: IWM prices unavailable")
        return
    done, by = sessions.last_done(), {}
    for r in H["events"]:
        if "m21" not in r:
            by.setdefault(r["t"], []).append(r)
    fails = H.setdefault("remeasure_fails", {})
    for t in sorted(by, key=lambda t: (fails.get(t, 0), t))[:n]:
        px = sessions.common(yahoo_daily(t, "5y"), bench)
        if not px:
            fails[t] = fails.get(t, 0) + 1
            if fails[t] < 3:
                continue
        for r in by[t]:
            r["m5"], r["m21"] = (_outcome(px, bench, r["d"], h, done) if px else None for h in (5, 21))
        del by[t]
    if not by:
        for r in H["events"]:
            r["net5"], r["net21"] = r.pop("m5"), r.pop("m21")
        H["measure"] = sessions.MEASURE
        lost = [t for t, k in H.pop("remeasure_fails").items() if k >= 3]
        log(f"research remeasure: finished, {len(H['events'])} past buys on rule {sessions.MEASURE}, no prices for {lost}")
    else:
        log(f"research remeasure: {len(by)} tickers left")
    save_hist(H)


def fill63(log=print, n=320):
    """Adds net63 (the longer hold tested on Ridge trades) to past buys whose 63rd session is over, n tickers per run."""
    H = load_hist()
    if H.get("measure") != sessions.MEASURE:
        return
    done, by = sessions.last_done(), {}
    s = sessions._all()
    fails = H.setdefault("fails63", {})
    last = s[max(0, sessions.bisect_right(s, done) - HOLD_MODEL)]  # latest entry day whose 63rd session is over
    for r in H["events"]:
        if "net63" not in r and fails.get(r["t"], 0) < 3 and sessions.after(r["d"], sessions.HISTORY_LAG) <= last:
            by.setdefault(r["t"], []).append(r)
    if not by:
        return
    bench = {p["date"]: p for p in yahoo_daily("IWM", "5y")}
    if not bench:
        log("research fill63: IWM prices unavailable")
        return
    for t in sorted(by, key=lambda t: (fails.get(t, 0), t))[:n]:
        px = sessions.common(yahoo_daily(t, "5y"), bench)
        if not px:
            fails[t] = fails.get(t, 0) + 1
            continue
        fails.pop(t, None)
        for r in by[t]:
            if r["d"] < px[0]["date"]:  # older than the prices Yahoo still gives
                r["net63"] = None
                continue
            r["net63"] = _outcome(px, bench, r["d"], HOLD_MODEL, done)
    save_hist(H)
    log(f"research fill63: {sum('net63' in r for r in H['events'])}/{len(H['events'])} past buys have a {HOLD_MODEL}-session result")


def backfill(tickers, live_first, log=print, n=60):
    """Adds the historical buys of up to n not-yet-processed tickers. live_first: first live filing date (history stops before)."""
    H = load_hist()
    todo = [t for t in sorted(tickers) if t not in H["done"]][:n]
    if not todo:
        return H
    bench = {p["date"]: p for p in yahoo_daily("IWM", "5y")}
    if not bench:
        log("research backfill: IWM prices unavailable")
        return H
    done, added = sessions.last_done(), 0
    for t in todo:
        try:
            rows = (finnhub("/stock/insider-transactions", symbol=t, **{"from": START, "to": live_first}) or {}).get("data") or []
        except Exception as e:
            log(f"research backfill {t}: {e}")
            if "HTTP 401" in str(e) or "HTTP 403" in str(e):
                break
            continue
        buys = [d for d in rows if d.get("transactionCode") == "P" and not d.get("isDerivative") and (d.get("change") or 0) > 0
                and (d.get("transactionPrice") or 0) > 0 and d.get("filingDate") and START <= d["filingDate"][:10] < live_first]
        if buys:
            px = yahoo_daily(t, "5y")
            if len(px) < 80:
                H["done"][t] = "noprice"
                continue
            dates = [p["date"] for p in px]
            both = sessions.common(px, bench)
            groups = {}
            for b in buys:
                groups.setdefault((b["name"], b["filingDate"][:10]), []).append(b)
            for (name, fd), bs in groups.items():
                i = max((k for k, d in enumerate(dates) if d <= fd), default=None)
                if i is None or i < 60 or px[i]["raw_close"] < 1:
                    continue
                c = [p["close"] for p in px[: i + 1]]
                shares = sum(b["change"] for b in bs)
                value = sum(b["change"] * b["transactionPrice"] for b in bs)
                after = max((b.get("share") or 0) for b in bs) or None
                before = (after - shares) if after else None
                pct = (shares / before * 100) if before and before > 0 else (999.0 if before == 0 else None)
                d0 = (date.fromisoformat(fd) - timedelta(days=30)).isoformat()
                n_ins = len({b["name"] for b in buys if d0 <= b["filingDate"][:10] <= fd})
                H["events"].append({"t": t, "d": fd, "who": hashlib.sha1(name.encode()).hexdigest()[:8], "value": round(value),
                                    "pct": round(pct, 1) if pct is not None else None, "n_ins": n_ins,
                                    "r20": round(c[-1] / c[-21] - 1, 4), "r60": round(c[-1] / c[-61] - 1, 4),
                                    "hi52": round(c[-1] / max(c[-252:]) - 1, 4),
                                    "dvol": round(sum(p["raw_close"] * p["volume"] for p in px[i - 19: i + 1]) / 20),
                                    "net5": _outcome(both, bench, fd, 5, done), "net21": _outcome(both, bench, fd, 21, done)})
                if H.get("measure") != sessions.MEASURE:  # remeasure() still under way
                    H["events"][-1].update({"m5": H["events"][-1]["net5"], "m21": H["events"][-1]["net21"]})
                added += 1
        H["done"][t] = datetime.now(timezone.utc).date().isoformat()
    save_hist(H)
    log(f"research backfill: {len(todo)} tickers, {added} historical buys added ({len(H['done'])}/{len(tickers)} tickers done)")
    return H


# ---------------------------------------------------------------- small stats toolkit (no numpy on purpose)
def _solve(A, b):
    n = len(b)
    M = [row[:] + [b[i]] for i, row in enumerate(A)]
    for c in range(n):
        p = max(range(c, n), key=lambda r: abs(M[r][c]))
        M[c], M[p] = M[p], M[c]
        if abs(M[c][c]) < 1e-12:
            return None
        for r in range(n):
            if r != c:
                f = M[r][c] / M[c][c]
                M[r] = [x - f * y for x, y in zip(M[r], M[c])]
    return [M[i][n] / M[i][i] for i in range(n)]


def ridge_fit(X, y, lam=1.0):
    k = len(X[0])
    mu = [sum(r[j] for r in X) / len(X) for j in range(k)]
    sd = [math.sqrt(sum((r[j] - mu[j]) ** 2 for r in X) / len(X)) or 1 for j in range(k)]
    Z = [[(r[j] - mu[j]) / sd[j] for j in range(k)] for r in X]
    ym = sum(y) / len(y)
    A = [[sum(z[i] * z[j] for z in Z) + (lam * len(X) / 100 if i == j else 0) for j in range(k)] for i in range(k)]
    b = [sum(z[i] * (yy - ym) for z, yy in zip(Z, y)) for i in range(k)]
    w = _solve(A, b) or [0] * k
    return lambda r: ym + sum(w[j] * (r[j] - mu[j]) / sd[j] for j in range(k))


def to_score(pred, ref):
    """Percentile of pred among training predictions, mapped so the 50th percentile is 50 and the 90th is 65."""
    p = 100 * sum(1 for v in ref if v <= pred) / len(ref)
    s = p if p <= 50 else 50 + (p - 50) * 0.375 if p <= 90 else 65 + (p - 90) * 3.5
    return round(s, 1)


def _betacf(a, b, x):
    qab, qap, qam, c, d = a + b, a + 1, a - 1, 1.0, 1 - (a + b) * x / (a + 1)
    d = 1 / (d if abs(d) > 1e-30 else 1e-30)
    h = d
    for m in range(1, 200):
        m2 = 2 * m
        aa = m * (b - m) * x / ((qam + m2) * (a + m2))
        d = 1 + aa * d; d = 1 / (d if abs(d) > 1e-30 else 1e-30); c = 1 + aa / c if abs(c) > 1e-30 else 1e30
        h *= d * c
        aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2))
        d = 1 + aa * d; d = 1 / (d if abs(d) > 1e-30 else 1e-30); c = 1 + aa / c if abs(c) > 1e-30 else 1e30
        de = d * c
        h *= de
        if abs(de - 1) < 3e-12:
            break
    return h


def t_sf(t, df):
    """P(T > t) for Student's t."""
    x = df / (df + t * t)
    lb = math.lgamma(df / 2 + .5) - math.lgamma(df / 2) - math.lgamma(.5)
    bt = math.exp(lb + (df / 2) * math.log(x) + .5 * math.log(1 - x)) if 0 < x < 1 else 0
    ib = bt * _betacf(df / 2, .5, x) / (df / 2) if x < (df / 2 + 1) / (df / 2 + .5 + 1) else 1 - bt * _betacf(.5, df / 2, 1 - x) / .5
    return ib / 2 if t > 0 else 1 - ib / 2


def t_q975(df):
    lo, hi = 0.0, 50.0
    for _ in range(60):
        m = (lo + hi) / 2
        lo, hi = (m, hi) if t_sf(m, df) > 0.025 else (lo, m)
    return (lo + hi) / 2


def mean_sd(v):
    m = sum(v) / len(v)
    return m, math.sqrt(sum((x - m) ** 2 for x in v) / (len(v) - 1)) if len(v) > 1 else 0.0


def summarize(sel, allv):
    """Signals' net returns vs all buys: mean with 95% CI, hit rate with Wilson CI, edge with one-sided Welch test."""
    n = len(sel)
    if n == 0:
        return {"n": 0}
    m, s = mean_sd(sel)
    out = {"n": n, "mean": round(m, 5), "hit": round(sum(1 for x in sel if x > 0) / n, 3)}
    z = 1.96
    ph = out["hit"]
    den = 1 + z * z / n
    c0, hw = (ph + z * z / (2 * n)) / den, z * math.sqrt(ph * (1 - ph) / n + z * z / (4 * n * n)) / den
    out["hit_ci"] = [round(c0 - hw, 3), round(c0 + hw, 3)]
    if n >= 2:
        q = t_q975(n - 1)
        out["ci"] = [round(m - q * s / math.sqrt(n), 5), round(m + q * s / math.sqrt(n), 5)]
    ma, sa = mean_sd(allv)
    out["edge"] = round(m - ma, 5)
    if n >= 2 and len(allv) >= 2:
        va, vb = s * s / n, sa * sa / len(allv)
        se = math.sqrt(va + vb)
        if se > 0:
            df = (va + vb) ** 2 / ((va * va / (n - 1)) + (vb * vb / (len(allv) - 1)) or 1e-12)
            out["t"] = round((m - ma) / se, 2)
            out["p"] = round(t_sf((m - ma) / se, max(1, df)), 4)
    return out


def holm(cells):
    ps = sorted([c for c in cells if c.get("p") is not None], key=lambda c: c["p"])
    k, run = len(ps), 0.0
    for i, c in enumerate(ps):
        run = max(run, min(1.0, (k - i) * c["p"]))
        c["p_adj"] = round(run, 4)
        c["sig"] = run < 0.05


def spearman(a, b):
    n = len(a)
    if n < 10:
        return None

    def rank(v):
        o = sorted(range(n), key=lambda i: v[i])
        r = [0.0] * n
        i = 0
        while i < n:
            j = i
            while j + 1 < n and v[o[j + 1]] == v[o[i]]:
                j += 1
            for k in range(i, j + 1):
                r[o[k]] = (i + j) / 2
            i = j + 1
        return r
    ra, rb = rank(a), rank(b)
    ma, mb = sum(ra) / n, sum(rb) / n
    cv = sum((x - ma) * (y - mb) for x, y in zip(ra, rb))
    va, vb = math.sqrt(sum((x - ma) ** 2 for x in ra)), math.sqrt(sum((y - mb) ** 2 for y in rb))
    if not va or not vb:
        return None
    rho = cv / (va * vb)
    zf, se = math.atanh(max(-.999, min(.999, rho))), 1 / math.sqrt(n - 3)
    return {"rho": round(rho, 3), "ci": [round(math.tanh(zf - 1.96 * se), 3), round(math.tanh(zf + 1.96 * se), 3)], "n": n}


BANDS = [("<45", 0, 45), ("45-54", 45, 55), ("55-64", 55, 65), ("65-74", 65, 75), ("75+", 75, 101)]


# ---------------------------------------------------------------- thresholds (expanding: only earlier buys are used)
def _known_on(r):
    """Day from which the 21-day result of a buy may be used: 21 sessions from the entry fit in 35 days."""
    e = r.get("e") or sessions.after(r["d"], sessions.HISTORY_LAG)
    return (date.fromisoformat(e) + timedelta(days=35)).isoformat()


def flag(rows, key, kind, hz="net21", grid=range(50, 95, 5)):
    """Sets r['sig'][key][kind] = True/False/None (None = threshold not available yet) for rows sorted by date.
    Only buys filed before the row's date (and, for the learned cut-off, whose outcome was already known) are used."""
    import bisect
    srt, known, cache, i = [], [], {}, 0
    while i < len(rows):
        d, j = rows[i]["d"], i
        while j < len(rows) and rows[j]["d"] == d:
            j += 1
        best = None
        if kind == "learned":
            m = d[:7]
            if m not in cache:
                ok = [(s_, o) for (x, s_, o) in known if x < d]
                bm = None
                for g in grid:
                    xs = [o for s_, o in ok if s_ >= g]
                    if len(xs) >= 20 and (bm is None or sum(xs) / len(xs) > bm):
                        cache[m], bm = g, sum(xs) / len(xs)
                cache.setdefault(m, None)
            best = cache[m]
        for r in rows[i:j]:
            s_ = r["sc"].get(key)
            sg = r.setdefault("sig", {}).setdefault(key, {})
            if s_ is None:
                sg[kind] = None
            elif kind == "fixed":
                sg[kind] = s_ >= 65
            elif kind == "top10":
                sg[kind] = (s_ >= srt[int(0.9 * len(srt))]) if len(srt) >= 20 else None
            else:
                sg[kind] = (s_ >= best) if best is not None else None
                r.setdefault("learned", {})[key] = best
        for r in rows[i:j]:
            s_ = r["sc"].get(key)
            if s_ is not None:
                bisect.insort(srt, s_)
                if r.get(hz) is not None:
                    known.append((_known_on(r), s_, r[hz]))
        i = j


def analyse(rows, keys, hz):
    """rows: dicts with d, sc{method: score}, net5, net21. Returns the per-method tables for one horizon."""
    rows = sorted(rows, key=lambda r: r["d"])
    allv = [r[hz] for r in rows if r.get(hz) is not None]
    res = {"n_all": len(rows), "n_known": len(allv), "all": summarize(allv, allv) if allv else {"n": 0}, "methods": {}}
    cells = []
    for k in keys:
        M = {"thr": {}}
        for kind in THRS:
            sel = [r[hz] for r in rows if r["sig"].get(k, {}).get(kind) and r.get(hz) is not None]
            avail = any(r["sig"].get(k, {}).get(kind) is not None for r in rows)
            nsig = sum(1 for r in rows if r["sig"].get(k, {}).get(kind))
            c = summarize(sel, allv) if (sel and allv) else {"n": 0}
            c.update({"signals": nsig, "available": avail})
            M["thr"][kind] = c
            cells.append(c)
        pairs = [(r["sc"][k], r[hz]) for r in rows if r["sc"].get(k) is not None and r.get(hz) is not None]
        if k != "both":
            M["rho"] = spearman([a for a, _ in pairs], [b for _, b in pairs])
            M["calib"] = []
            for lab, lo, hi in BANDS:
                v = [b for a, b in pairs if lo <= a < hi]
                M["calib"].append({"band": lab, **({"n": 0} if not v else summarize(v, allv))})
        # cumulative result of the signals in date order (sum of each trade's net return), one point per trade, downsampled
        # with Russell 2000 data: [date, profit per $1 traded after costs, same $1 in the Russell 2000]; without: [date, excess]
        bk = "b" + hz[3:]
        hasb = any(r.get(bk) is not None for r in rows)
        for kind in THRS:
            acc, bacc, pts = 0.0, 0.0, []
            for r in rows:
                if not (r["sig"].get(k, {}).get(kind) and r.get(hz) is not None):
                    continue
                if not hasb:
                    acc += r[hz]
                    pts.append([r["d"], round(acc, 5)])
                elif r.get(bk) is not None:
                    acc += r[hz] + r[bk]
                    bacc += r[bk]
                    pts.append([r["d"], round(acc, 5), round(bacc, 5)])
            step = max(1, len(pts) // 150)
            M.setdefault("curve", {})[kind] = pts[::step] + ([pts[-1]] if pts and (len(pts) - 1) % step else [])
        res["methods"][k] = M
    acc, nn, pts = 0.0, 0, []
    for r in rows:
        if r.get(hz) is not None:
            acc += r[hz]
            nn += 1
            if nn >= 20:
                pts.append([r["d"], round(acc / nn, 5)])
    step = max(1, len(pts) // 120)
    res["curve_all"] = pts[::step] + ([pts[-1]] if pts and (len(pts) - 1) % step else [])
    holm(cells)
    return res


# ---------------------------------------------------------------- Ridge, held 63 sessions (protocol v1.3)
def one_position(rows, k="model", hold=HOLD_MODEL):
    """Marks with r["pos"] = True the signals (score 65+) that open a position: a company already held is not bought
    again before the end of the hold. rows sorted by filing date."""
    import bisect
    s, free = sessions._all(), {}
    for r in rows:
        r["pos"] = False
        if not r["sig"].get(k, {}).get("fixed"):
            continue
        i = bisect.bisect_left(s, r.get("e") or sessions.after(r["d"], sessions.HISTORY_LAG))
        if i >= free.get(r["t"], 0):
            r["pos"], free[r["t"]] = True, i + hold


def ridge_hold(rows):
    """The same Ridge trades sold after 21 sessions and after 63, one position per company. Display only."""
    rows = sorted(rows, key=lambda r: r["d"])
    one_position(rows)
    pos = [r for r in rows if r["pos"]]
    full = [r for r in pos if r.get("net63") is not None and r.get("net21") is not None]
    out = {"hold": HOLD_MODEL, "signals": len(pos), "known21": sum(r.get("net21") is not None for r in pos), "n": len(full)}
    for hz in ("net21", "net63") if full else ():
        v = sorted(r[hz] for r in full)
        c = summarize(v, v)
        out[hz] = {"mean": c["mean"], "ci": c.get("ci"), "hit": c["hit"], "median": round((v[(len(v) - 1) // 2] + v[len(v) // 2]) / 2, 5),
                   "worst5": v[int(0.05 * len(v))]}
    return out


# ---------------------------------------------------------------- build everything
def live_rows(evs):
    out = []
    for e in evs:
        if not e.get("in_universe") or not e.get("ai"):
            continue
        p = (e.get("ctx") or {}).get("price") or {}
        r = {"t": e["ticker"], "d": e["filing_date"], "e": sessions.event_entry(e), "value": e["value"], "pct": e.get("pct_own_increase"), "n_ins": e.get("n_insiders_30d") or 1,
             "r20": p.get("ret_20d"), "r60": p.get("ret_60d"), "hi52": p.get("pct_from_52w_high"), "dvol": p.get("avg_dollar_volume_20d"),
             "net5": (e.get("outcome") or {}).get("net5"), "net21": (e.get("outcome") or {}).get("net21"),
             "net63": (e.get("outcome") or {}).get("net63")}
        a = e["ai"]
        rd = a.get("readings") or [a.get("score_raw", a["score"])]
        ai1 = rd[0] if rd else a["score"]
        if a.get("gate"):
            ai1 = min(ai1, 64)
        r["sc"] = {"rule": rule_score(r["n_ins"], r["pct"], r["value"], r["r20"]), "ai1": ai1, "ai3": a["score"],
                   "debt": (e.get("dette") or {}).get("score")}  # Agent 4, shadow: None until it has scored the buy
        out.append(r)
    return out


def bench_returns(rows, log=print):
    """Adds b5/b21: the Russell 2000 (IWM) return over the same trading days as each buy's result. Display only."""
    px = yahoo_daily("IWM", "5y")
    if not px:
        log("research: IWM prices unavailable, chart shows no Russell 2000 line")
        return
    done = sessions.last_done()
    for r in rows:
        day = r.get("e") or sessions.after(r["d"], sessions.HISTORY_LAG)
        for h in (5, 21):
            w = sessions.window(px, day, h, done) if r.get(f"net{h}") is not None else None
            if w:
                r[f"b{h}"] = round(w[1]["close"] / w[0]["open"] - 1, 5)


def archive_v1_1(site, log=print):
    """The results published under protocol v1.1 stay available: copied once, just before v1.2 first replaces them."""
    src, dst = os.path.join(site, "research.json"), os.path.join(site, "research_v1.1.json")
    try:
        if os.path.exists(dst) or json.load(open(src))["protocol"]["version"] != "1.1":
            return
    except (OSError, ValueError, KeyError):
        return
    shutil.copy(src, dst)
    shutil.copy(os.path.join(site, "research_history.csv"), os.path.join(site, "research_history_v1.1.csv"))
    log("research: results of protocol v1.1 archived")


def build(evs, site, log=print):
    proto_txt = open(PROTO).read()
    proto = json.loads(proto_txt)
    H = load_hist()
    hist = sorted([dict(r) for r in H["events"]], key=lambda r: r["d"])
    for r in hist:
        r["sc"] = {"rule": rule_score(r["n_ins"], r["pct"], r["value"], r["r20"])}
    # 2. statistical model, walk-forward by quarter
    known = [r for r in hist if r.get("net21") is not None]
    q = lambda d: d[:4] + "Q" + str((int(d[5:7]) - 1) // 3 + 1)
    for qq in sorted({q(r["d"]) for r in hist}):
        qs = [r for r in hist if q(r["d"]) == qq]
        start = qs[0]["d"][:8] + "01"
        train = [r for r in known if _known_on(r) < start]
        if len(train) < 300:
            continue
        X = [feats(r) for r in train]
        f = ridge_fit(X, [max(-.5, min(.5, r["net21"])) for r in train])
        ref = [f(x) for x in X]
        for r in qs:
            r["sc"]["model"] = to_score(f(feats(r)), ref)
    live = sorted(live_rows(evs), key=lambda r: r["d"])
    model_info = None
    if len(known) >= 300:
        X = [feats(r) for r in known]
        f = ridge_fit(X, [max(-.5, min(.5, r["net21"])) for r in known])
        ref = [f(x) for x in X]
        for r in live:
            r["sc"]["model"] = to_score(f(feats(r)), ref)
        model_info = {"trained_on": len(known)}
    for r in live:
        r["sc"]["both"] = None  # filled from the flags below
    # thresholds: history alone for history; live uses history as the earlier data for rule/model
    for k in ("rule", "model"):
        for kind in THRS:
            flag(hist, k, kind)
    for r in hist:
        r["sig"]["both"] = {kind: None for kind in THRS}
    for k in ("rule", "model"):
        for kind in THRS:
            seq = hist + [dict(r, _live=1) for r in live]
            flag(seq, k, kind)
            for r, s in zip(live, seq[len(hist):]):
                r.setdefault("sig", {}).setdefault(k, {})[kind] = s["sig"][k][kind]
                if "learned" in s:
                    r.setdefault("learned", {})[k] = s["learned"].get(k)
    for k in ("ai1", "ai3", "debt"):
        for kind in THRS:
            flag(live, k, kind)
    for r in live:
        r["sig"]["both"] = {kind: (None if r["sig"]["ai3"][kind] is None or r["sig"]["rule"][kind] is None
                                   else bool(r["sig"]["ai3"][kind] and r["sig"]["rule"][kind])) for kind in THRS}
        r["sc"]["both"] = min(r["sc"]["ai3"], r["sc"]["rule"])
    out = {"protocol": proto, "protocol_sha": hashlib.sha256(proto_txt.encode()).hexdigest()[:12],
           "updated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
           "backfill": {"tickers_done": len(H["done"]), "events": len(hist), "span": [hist[0]["d"], hist[-1]["d"]] if hist else None,
                        "measure": H.get("measure", "1.1")},
           "model": model_info, "samples": {}}
    bench_returns(hist + live, log)
    for name, rows, keys in (("history", hist, ["rule", "model"]), ("live", live, METHODS)):
        out["samples"][name] = {hz: analyse(rows, keys, hz) for hz in ("net21", "net5")}
        out["samples"][name]["span"] = [rows[0]["d"], rows[-1]["d"]] if rows else None
    out["ridge_hold"] = {"history": ridge_hold(hist), "live": ridge_hold(live)}
    archive_v1_1(site, log)
    out["live_rows"] = [{"t": r["t"], "d": r["d"], "e": r["e"], "sc": r["sc"], "sig": {k: r["sig"][k]["fixed"] for k in METHODS},
                         "net5": r["net5"], "net21": r["net21"], "net63": r["net63"], "pos": r["pos"]} for r in reversed(live)]
    with open(os.path.join(site, "research.json"), "w") as fh:
        json.dump(out, fh, separators=(",", ":"))
    with open(os.path.join(site, "research_history.csv"), "w") as fh:
        fh.write("ticker,filing_date,insider_id,value_usd,stake_increase_pct,insiders_30d,ret_20d,ret_60d,from_52w_high,dollar_volume_20d,score_rule,score_model,net5,net21,net63,ridge_trade\n")
        for r in hist:
            v = lambda x: "" if x is None else x
            fh.write(",".join(str(v(x)) for x in (r["t"], r["d"], r["who"], r["value"], r["pct"], r["n_ins"], r["r20"], r["r60"], r["hi52"], r["dvol"],
                                                   r["sc"]["rule"], r["sc"].get("model"), r["net5"], r["net21"], r.get("net63"), int(r["pos"]))) + "\n")
    log(f"research: {len(hist)} historical buys, {len(live)} live buys")
    return out
