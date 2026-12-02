"""Point-in-time context for a purchase event: price behaviour, recent SEC filings, news, key financials.
Only information dated on/before the filing date is kept (no look-ahead)."""
import math
import re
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


def _excess(px, bench, day, h=63):
    """Return of the stock minus IWM over h trading days, entering at the open after `day`. None if not enough data."""
    i = next((k for k, p in enumerate(px) if p["date"] > day), None)
    if i is None or i + h - 1 >= len(px):
        return None
    e, x = px[i], px[i + h - 1]
    bd = {p["date"]: p for p in bench}
    be, bx = bd.get(e["date"]), bd.get(x["date"])
    if not be or not bx:
        return None
    return (x["close"] / e["open"] - 1) - (bx["close"] / be["open"] - 1)


def insider_history(ev, asof):
    """Earlier open-market buys in this company (4 years, before the current 30-day cluster), and how the stock did
    against IWM over the next 63 trading days. Says whether these insiders, and this company's insiders, buy well."""
    t = ev["ticker"]
    rows = (finnhub("/stock/insider-transactions", symbol=t, **{"from": add_days(asof, -4 * 365), "to": asof}) or {}).get("data") or []
    cut = add_days(asof, -30)
    buys = {}
    for r in rows:
        fd = (r.get("filingDate") or "")[:10]
        if (r.get("transactionCode") != "P" or r.get("isDerivative") or (r.get("change") or 0) <= 0
                or not fd or fd >= cut):
            continue
        k = (r.get("name") or "", fd)
        buys.setdefault(k, 0.0)
        buys[k] += (r.get("change") or 0) * (r.get("transactionPrice") or 0)
    if not buys:
        return {"company_past_buys": 0}
    px, bench = yahoo_daily(t, "5y"), yahoo_daily("IWM", "5y")
    names = {o["name"] for o in ev.get("owners", [])}

    def summ(items):
        xs = [x for x in (_excess(px, bench, fd) for (_, fd), _v in items) if x is not None]
        return {"n": len(items), "n_measured": len(xs),
                "avg_excess_63d": round(sum(xs) / len(xs), 4) if xs else None,
                "share_beating_iwm": round(sum(1 for x in xs if x > 0) / len(xs), 2) if xs else None,
                "last": max(fd for (_, fd), _v in items)}
    allb = list(buys.items())
    same = [b for b in allb if b[0][0] in names]
    return {"company_past_buys": len({fd for (_, fd), _v in allb}), "company": summ(allb),
            "this_insider": summ(same) if same else {"n": 0}}


def earnings(t, asof):
    """Previous and next scheduled earnings dates around the filing (Finnhub calendar)."""
    rows = (finnhub("/calendar/earnings", symbol=t, **{"from": add_days(asof, -120), "to": add_days(asof, 90)}) or {}).get("earningsCalendar") or []
    ds = sorted({r["date"] for r in rows if r.get("date")})
    prev = [d for d in ds if d <= asof]
    nxt = [d for d in ds if d > asof]
    out = {}
    if prev:
        out["last_report"] = prev[-1]
        out["days_since_last_report"] = (date.fromisoformat(asof) - date.fromisoformat(prev[-1])).days
    if nxt:
        out["next_report"] = nxt[0]
        out["days_to_next_report"] = (date.fromisoformat(nxt[0]) - date.fromisoformat(asof)).days
    return out


def market(asof):
    """Small-cap market backdrop: IWM over 20 and 60 trading days to the filing date."""
    px = [p for p in yahoo_daily("IWM") if p["date"] <= asof]
    if len(px) < 61:
        return None
    c = [p["close"] for p in px]
    return {"iwm_ret_20d": round(c[-1] / c[-21] - 1, 4), "iwm_ret_60d": round(c[-1] / c[-61] - 1, 4)}


_BB_WORD = re.compile(r"\brepurchas\w*|\bbuy-?backs?\b", re.I)
_BB_EQUITY = re.compile(r"\bshares?\b|\bstock\b|\bbuy-?backs?\b|\bequity\b", re.I)
_BB_DEBT = re.compile(r"\bnotes?\b|\bdebentures?\b|\bbonds?\b|\bloans?\b|\bwarrants?\b|\bpreferred\b", re.I)
_BB_AMT = re.compile(r"\$\s?(\d[\d,]*(?:\.\d+)?)\s*(billion|million|bn|mn|b|m)\b", re.I)


def _bb_amount(text):
    best = None
    for n, u in _BB_AMT.findall(text or ""):
        v = float(n.replace(",", "")) * (1e9 if u.lower() in ("billion", "bn", "b") else 1e6)
        best = max(best or 0, v)
    return best


_GENERIC = {"the", "inc", "corp", "corporation", "company", "co", "group", "holdings", "trust", "bancorp", "bancshares",
            "financial", "global", "first", "american", "national", "new", "united", "capital"}


def _about(h, t, name):
    """True if the headline is about this company: its ticker (not on a foreign exchange) or a distinctive name word."""
    if re.search(r"\b(?!NYSE|NASDAQ|Nasdaq\w*|AMEX|NYSEAMERICAN)[A-Za-z]{2,8}:\s?" + re.escape(t) + r"\b", h):
        return False  # e.g. XTRA:CBK, another company with the same symbol
    if re.search(r"(?<![A-Za-z])" + re.escape(t) + r"(?![A-Za-z])", h):
        return True
    words = [w for w in re.findall(r"[A-Za-z0-9][A-Za-z0-9'&.-]+", name or "") if w.lower().strip(".,") not in _GENERIC and len(w) >= 2]
    return bool(words) and re.search(r"\b" + re.escape(words[0].strip(".,")) + r"\b", h, re.I) is not None


def buyback(t, asof, mcap=None, days=365, name=None):
    """Share repurchase programmes announced in the year to `asof`, read from Finnhub company news headlines.
    Returns the latest one (date, headline, amount and amount as a share of market cap) or {"found": False}."""
    rows = finnhub("/company-news", symbol=t, **{"from": add_days(asof, -days), "to": asof}) or []
    hits = []
    for r in rows:
        h, s = r.get("headline") or "", r.get("summary") or ""
        if not _BB_WORD.search(h):
            continue
        if not _about(h, t, name):
            continue
        if not _BB_EQUITY.search(h) or (_BB_DEBT.search(h) and not re.search(r"\bshares?\b|\bstock\b|\bbuy-?back", h, re.I)):
            continue
        d = date.fromtimestamp(r.get("datetime", 0)).isoformat()
        if d > asof or d < add_days(asof, -days):
            continue
        hits.append({"date": d, "headline": h[:200], "amount": _bb_amount(h) or _bb_amount(s[:400])})
    if not hits:
        return {"found": False, "searched_days": days}
    hits.sort(key=lambda x: x["date"], reverse=True)
    top = hits[0]
    amt = top["amount"] or next((x["amount"] for x in hits if x["amount"] and x["date"] >= add_days(top["date"], -7)), None)
    return {"found": True, "announced": top["date"], "headline": top["headline"], "amount": amt,
            "pct_mcap": round(amt / mcap, 4) if amt and mcap else None, "mentions": len(hits)}


def extra_context(ev, asof):
    """The v1.3 additions only, for events collected before v1.3 (re-scored once)."""
    ctx = ev.setdefault("ctx", {})
    for k, fn in (("insider_history", lambda: insider_history(ev, asof)), ("earnings", lambda: earnings(ev["ticker"], asof)),
                  ("market", lambda: market(asof))):
        if k in ctx:
            continue
        try:
            ctx[k] = fn()
        except Exception as e:
            ctx[k] = None
            ctx.setdefault("missing", []).append(f"{k}: {e}"[:100])
    return ctx


def context(ev, asof):
    t, ctx = ev["ticker"], {}
    for k, fn in (("price", lambda: price_features(t, asof)), ("filings", lambda: recent_filings(t, asof)),
                  ("news", lambda: news(t, asof)), ("metrics", lambda: metrics(t)),
                  ("insider_history", lambda: insider_history(ev, asof)), ("earnings", lambda: earnings(t, asof)),
                  ("market", lambda: market(asof)), ("buyback", lambda: buyback(t, asof, ev.get("market_cap"), name=ev.get("issuer")))):
        try:
            ctx[k] = fn()
        except Exception as e:
            ctx[k] = None
            ctx.setdefault("missing", []).append(f"{k}: {e}"[:100])
    return ctx
