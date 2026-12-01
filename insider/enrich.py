"""Point-in-time context for a purchase event: price behaviour, recent SEC filings, news, key financials.
Only information dated on/before the filing date is kept (no look-ahead)."""
import math
from datetime import date, timedelta

from .net import finnhub, yahoo_daily

DILUTION_FORMS = ("S-1", "S-1/A", "S-3", "S-3/A", "S-3ASR", "424B1", "424B2", "424B3", "424B4", "424B5", "424B7",
                  "F-1", "F-3", "S-8")
METRICS = ("marketCapitalization", "52WeekHigh", "52WeekLow", "beta", "currentRatioQuarterly",
           "totalDebt/totalEquityQuarterly", "netProfitMarginTTM", "revenueGrowthTTMYoy", "revenueTTM",
           "netIncomeEmployeeTTM", "cashPerSharePerShareQuarterly", "bookValuePerShareQuarterly", "pbQuarterly",
           "psTTM", "peTTM", "epsTTM", "freeCashFlowTTM")


def add_days(d, n):
    return (date.fromisoformat(d) + timedelta(days=n)).isoformat()


def price_features(ticker, asof):
    px = [p for p in yahoo_daily(ticker) if p["date"] <= asof]
    if len(px) < 30:
        return None
    c = [p["close"] for p in px]

    def ret(n):
        return round(c[-1] / c[-1 - n] - 1, 4) if len(c) > n else None

    rets = [math.log(c[i] / c[i - 1]) for i in range(max(1, len(c) - 60), len(c))]
    vol = (sum(r * r for r in rets) / len(rets)) ** 0.5 * math.sqrt(252) if rets else None
    dollar_vol = sum(p["raw_close"] * p["volume"] for p in px[-20:]) / min(20, len(px))
    return {"last_date": px[-1]["date"], "last_close": round(px[-1]["raw_close"], 4),
            "ret_5d": ret(5), "ret_20d": ret(20), "ret_60d": ret(60), "ret_250d": ret(250),
            "vol_60d_ann": round(vol, 3) if vol else None, "pct_from_52w_high": round(c[-1] / max(c[-252:]) - 1, 4),
            "avg_dollar_volume_20d": round(dollar_vol)}


def recent_filings(t, asof):
    rows = finnhub("/stock/filings", symbol=t, **{"from": add_days(asof, -365), "to": asof}) or []
    out = {"eightk_120d": [], "dilution_365d": [], "periodic": [], "form144_90d": 0}
    for r in rows:
        fd, form = (r.get("filedDate") or "")[:10], r.get("form") or ""
        if not fd or fd > asof:
            continue
        age = (date.fromisoformat(asof) - date.fromisoformat(fd)).days
        if form.startswith("8-K") and age <= 120:
            out["eightk_120d"].append(fd)
        elif form in DILUTION_FORMS:
            out["dilution_365d"].append({"date": fd, "form": form})
        elif form in ("10-Q", "10-K", "10-K/A", "20-F") and len(out["periodic"]) < 2:
            out["periodic"].append({"date": fd, "form": form})
        elif form == "144" and age <= 90:
            out["form144_90d"] += 1
    out["dilution_365d"] = out["dilution_365d"][:10]
    return out


def news(t, asof):
    rows = finnhub("/company-news", symbol=t, **{"from": add_days(asof, -30), "to": asof}) or []
    out = []
    for r in sorted(rows, key=lambda r: r.get("datetime", 0), reverse=True)[:15]:
        out.append({"date": date.fromtimestamp(r.get("datetime", 0)).isoformat(), "source": r.get("source"),
                    "headline": (r.get("headline") or "")[:200], "summary": (r.get("summary") or "")[:300]})
    return out


def metrics(t):
    m = (finnhub("/stock/metric", symbol=t, metric="all") or {}).get("metric") or {}
    return {k: m.get(k) for k in METRICS if m.get(k) is not None}


def context(ev, asof):
    t, ctx = ev["ticker"], {}
    for k, fn in (("price", lambda: price_features(t, asof)), ("filings", lambda: recent_filings(t, asof)),
                  ("news", lambda: news(t, asof)), ("metrics", lambda: metrics(t))):
        try:
            ctx[k] = fn()
        except Exception as e:
            ctx[k] = None
            ctx.setdefault("missing", []).append(f"{k}: {e}"[:100])
    return ctx
