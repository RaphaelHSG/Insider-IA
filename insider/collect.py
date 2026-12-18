"""Collect open-market insider purchases (Form 4, code P) for US small caps.
SEC EDGAR blocks GitHub's network, so: universe from Nasdaq's stock screener, Form 4 data from Finnhub (which
republishes SEC Form 4 filings)."""
import hashlib
import json
import time
from pathlib import Path
from datetime import date, timedelta

import requests

from .net import finnhub, UA

MCAP_MIN, MCAP_MAX = 300e6, 2e9
UNI_CACHE = Path(__file__).resolve().parent.parent / "data" / "universe.json"
UNI_MAX_AGE_DAYS = 14
# api.nasdaq.com hangs on requests that do not look like a browser
NASDAQ_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
    "Accept": "application/json, text/plain, */*",
    "Accept-Language": "en-US,en;q=0.9",
    "Origin": "https://www.nasdaq.com",
    "Referer": "https://www.nasdaq.com/",
}


# Copy of the same Nasdaq screener rows, refreshed daily on GitHub (api.nasdaq.com times out from GitHub Actions
# since 2026-12-17; raw.githubusercontent.com is always reachable from there)
MIRROR = "https://raw.githubusercontent.com/rreichel3/US-Stock-Symbols/main/{x}/{x}_full_tickers.json"


def _nasdaq_rows(log):
    for attempt in range(2):
        try:
            r = requests.get("https://api.nasdaq.com/api/screener/stocks?tableonly=true&download=true",
                             headers=NASDAQ_HEADERS, timeout=(10, 30))
            return r.json()["data"]["rows"]
        except Exception as e:
            log("nasdaq screener retry", e)
            time.sleep(5)
    return None


def _mirror_rows(log):
    try:
        rows = []
        for x in ("nasdaq", "nyse", "amex"):
            r = requests.get(MIRROR.format(x=x), headers={"User-Agent": UA}, timeout=60)
            r.raise_for_status()
            rows += r.json()
        log(f"Nasdaq screener unavailable: using the GitHub mirror ({len(rows)} listed)")
        return rows if len(rows) > 3000 else None
    except Exception as e:
        log("screener mirror failed", e)
        return None


def universe(log=print):
    """US-listed common stocks with market cap 300M-2B USD (Nasdaq screener: NYSE, Nasdaq, NYSE American).
    Falls back to a GitHub mirror of the screener, then to the last good list kept in data/universe.json
    (up to 14 days old)."""
    rows = _nasdaq_rows(log) or _mirror_rows(log)
    if rows is None:
        return _cached_universe(log)
    out = {}
    for x in rows:
        sym = (x.get("symbol") or "").strip()
        try:
            mc = float(x.get("marketCap") or 0)
        except ValueError:
            continue
        if not sym or any(c in sym for c in "^/ ") or not (MCAP_MIN <= mc <= MCAP_MAX):
            continue
        if x.get("country") not in ("United States", "", None):
            continue
        name = x.get("name") or ""
        if any(k in name for k in ("Warrant", "Preferred", "Depositary", " Units", " Right", "Notes due")):
            continue
        out[sym] = {"market_cap": round(mc), "name": name, "sector": x.get("sector"), "industry": x.get("industry"),
                    "last": x.get("lastsale")}
    log(f"universe: {len(out)} US small caps (300M-2B$) out of {len(rows)} listed")
    if len(out) > 500:
        UNI_CACHE.write_text(json.dumps({"date": date.today().isoformat(), "tickers": out}, separators=(",", ":")))
    return out


def _cached_universe(log=print):
    try:
        c = json.loads(UNI_CACHE.read_text())
        age = (date.today() - date.fromisoformat(c["date"])).days
    except Exception:
        raise RuntimeError("Nasdaq screener unavailable (no saved universe)")
    if age > UNI_MAX_AGE_DAYS:
        raise RuntimeError(f"Nasdaq screener unavailable (saved universe is {age} days old)")
    log(f"Nasdaq screener unavailable: using the saved universe from {c['date']} ({len(c['tickers'])} tickers)")
    return c["tickers"]


def _key(t, name, fdate):
    return hashlib.sha1(f"{t}|{name}|{fdate}".encode()).hexdigest()[:16]


def purchases(uni, since: date, log=print):
    """All open-market purchases filed on/after `since`, grouped per (ticker, insider, filing date).
    Also returns, per ticker, every purchase of the last 45 days (for cluster detection)."""
    import os
    if not os.environ.get("FINNHUB_API_KEY"):
        raise RuntimeError("Clé FINNHUB_API_KEY absente : collecte impossible")
    frm = (since - timedelta(days=45)).isoformat()
    events, history = [], {}
    for i, (t, meta) in enumerate(sorted(uni.items())):
        try:
            data = (finnhub("/stock/insider-transactions", symbol=t, **{"from": frm}) or {}).get("data") or []
        except Exception as e:
            log(f"  {t}: {e}")
            if "HTTP 401" in str(e) or "HTTP 403" in str(e):
                raise  # bad key: stop instead of failing 1000 times
            continue
        buys = [d for d in data if d.get("transactionCode") == "P" and not d.get("isDerivative")
                and (d.get("change") or 0) > 0 and (d.get("transactionPrice") or 0) > 0 and d.get("filingDate")]
        if buys:
            history[t] = [{"name": b["name"], "filing_date": b["filingDate"][:10],
                           "value": b["change"] * b["transactionPrice"]} for b in buys]
        groups = {}
        for b in buys:
            if b["filingDate"][:10] < since.isoformat():
                continue
            groups.setdefault((b["name"], b["filingDate"][:10]), []).append(b)
        for (name, fd), bs in groups.items():
            shares = sum(b["change"] for b in bs)
            value = sum(b["change"] * b["transactionPrice"] for b in bs)
            after = max((b.get("share") or 0) for b in bs) or None
            before = (after - shares) if after else None
            pct = (shares / before * 100) if before and before > 0 else (999.0 if before == 0 else None)
            tdates = sorted(b["transactionDate"][:10] for b in bs if b.get("transactionDate"))
            events.append({
                "accession": _key(t, name, fd), "ticker": t, "issuer": meta["name"], "filing_date": fd,
                "owners": [{"name": name, "title": ""}],
                "trade_first": tdates[0] if tdates else None, "trade_last": tdates[-1] if tdates else None,
                "n_tx": len(bs), "shares": shares, "value": round(value, 2), "avg_price": round(value / shares, 4),
                "owned_after": after, "pct_own_increase": round(pct, 2) if pct is not None else None,
                "plan_10b5_1": None, "market_cap": meta["market_cap"], "sector": meta["industry"] or meta["sector"], "sector_broad": meta["sector"] or "Other",
                "url": f"https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK={t}&type=4&dateb=&owner=include&count=40",
            })
        if i and i % 300 == 0:
            log(f"  {i}/{len(uni)} tickers checked, {len(events)} purchase events")
    log(f"purchases filed since {since}: {len(events)}")
    return events, history
