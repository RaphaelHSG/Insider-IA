"""Market snapshot for the dashboard (Yahoo daily data): indices, ETFs, crypto, unusual volume on insider names,
and a paper portfolio that follows the AI's strong signals. Research display only."""
from datetime import date, timedelta

from . import sessions
from .net import yahoo_daily

WATCH = [
    ("SPY", "S&P 500", "Index"), ("QQQ", "Nasdaq 100", "Index"), ("IWM", "Russell 2000", "Index"),
    ("DIA", "Dow Jones", "Index"), ("^VIX", "VIX", "Volatility"), ("XLV", "Health Care", "Sector"),
    ("XLK", "Technology", "Sector"), ("XLF", "Finance", "Sector"), ("XLE", "Energy", "Sector"),
    ("GLD", "Gold", "Commodity"), ("TLT", "20Y Treasuries", "Rates"), ("BTC-USD", "Bitcoin", "Crypto"),
    ("ETH-USD", "Ethereum", "Crypto"), ("SOL-USD", "Solana", "Crypto"),
]


def _ret(c, n):
    return round(c[-1] / c[-1 - n] - 1, 5) if len(c) > n else None


def snapshot(events, log=print):
    out = {"assets": [], "unusual_volume": [], "paper": None}
    for sym, name, kind in WATCH:
        px = yahoo_daily(sym, "1y")
        if len(px) < 30:
            continue
        c = [p["raw_close"] for p in px]
        out["assets"].append({"symbol": sym, "name": name, "kind": kind, "last": round(c[-1], 2),
                              "d1": _ret(c, 1), "w1": _ret(c, 5), "m1": _ret(c, 21), "ytd": _ret(c, min(len(c) - 1, 252)),
                              "spark": [round(x, 2) for x in c[-90:]], "date": px[-1]["date"]})
    # unusual volume on companies with an insider purchase in the last 30 days
    since = (date.today() - timedelta(days=30)).isoformat()
    seen = set()
    for e in events:
        if not e.get("in_universe") or e["filing_date"] < since or e["ticker"] in seen:
            continue
        seen.add(e["ticker"])
        px = yahoo_daily(e["ticker"])
        if len(px) < 25:
            continue
        v = [p["volume"] for p in px]
        avg = sum(v[-21:-1]) / 20
        if avg > 0 and v[-1] / avg >= 2.0:
            out["unusual_volume"].append({"ticker": e["ticker"], "issuer": e["issuer"], "ratio": round(v[-1] / avg, 1),
                                          "d1": _ret([p["raw_close"] for p in px], 1), "date": px[-1]["date"]})
    out["unusual_volume"].sort(key=lambda x: -x["ratio"])
    out["unusual_volume"] = out["unusual_volume"][:12]
    out["paper"] = paper_portfolio(events)
    log(f"markets: {len(out['assets'])} assets, {len(out['unusual_volume'])} unusual volume alerts")
    return out


def paper_portfolio(events, thr=65, hold=21):
    """Hypothetical book: buy each AI>=thr signal at the first open after it was scored, equal weight, hold `hold` trading days, vs IWM.
    Marked to market daily with Yahoo closes. No real money."""
    picks = [e for e in events if e.get("in_universe") and e.get("ai") and e["ai"]["score"] >= thr]
    bench = {p["date"]: p for p in yahoo_daily("IWM")}
    done = sessions.last_done()
    pos = []
    for e in picks:
        day = sessions.event_entry(e)
        px = [p for p in sessions.common(yahoo_daily(e["ticker"]), bench) if p["date"] <= done]
        first = sessions.window(px, day, 1, done) if day else None
        if not first:
            continue
        ent = first[0]
        full = sessions.window(px, day, hold, done)
        cur = full[1] if full else px[-1]
        be, bx = bench[ent["date"]], bench[cur["date"]]
        r = cur["close"] / ent["open"] - 1
        rb = bx["close"] / be["open"] - 1
        pos.append({"ticker": e["ticker"], "issuer": e["issuer"], "score": e["ai"]["score"], "entry_date": ent["date"],
                    "entry": round(ent["open"], 4), "ret": round(r, 5), "bench": round(rb, 5),
                    "open": not full, "days": sum(1 for p in px if ent["date"] <= p["date"] <= cur["date"])})
    if not pos:
        return {"n": 0, "positions": []}
    n = len(pos)
    avg = sum(p["ret"] for p in pos) / n
    bvals = [p["bench"] for p in pos if p["bench"] is not None]
    return {"n": n, "open": sum(1 for p in pos if p["open"]), "avg_ret": round(avg, 5),
            "avg_bench": round(sum(bvals) / len(bvals), 5) if bvals else None,
            "hit": round(sum(1 for p in pos if p["ret"] > (p["bench"] or 0)) / n, 3),
            "positions": sorted(pos, key=lambda p: p["entry_date"], reverse=True)[:40], "threshold": thr, "hold_days": hold}
