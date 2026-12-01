"""Headquarters location of each company, for the map. Yahoo Finance asset profile (city, state, ZIP), placed with
US Census ZIP centroids (data/geo/zip.json). Cached in data/geo/hq.json so each ticker is looked up once."""
import json
import os
import time

import requests

from .net import UA

ROOT = os.path.join(os.path.dirname(__file__), "..", "data", "geo")
_s = requests.Session()
_s.headers.update({"User-Agent": UA})
def _load(name, default):
    try:
        return json.load(open(os.path.join(ROOT, name)))
    except Exception:
        return default


SEC_UA = "InsiderIA research tool 286902017+RaphaelHSG@users.noreply.github.com"


def _cik(ticker):
    from .net import finnhub
    rows = finnhub("/stock/filings", symbol=ticker) or []
    for r in rows:
        if r.get("cik"):
            return str(r["cik"]).zfill(10)
    return None


def profile(ticker):
    """Business address from the company's SEC filings (data.sec.gov submissions), CIK found via Finnhub."""
    cik = _cik(ticker)
    if not cik:
        return None
    r = _s.get(f"https://data.sec.gov/submissions/CIK{cik}.json", headers={"User-Agent": SEC_UA}, timeout=20)
    if r.status_code != 200:
        return None
    a = (r.json().get("addresses") or {}).get("business") or {}
    st = a.get("stateOrCountry") or ""
    return {"city": (a.get("city") or "").title(), "state": st, "zip": (a.get("zipCode") or "")[:5],
            "country": "United States" if len(st) == 2 and st.isalpha() and st.isupper() and st not in NON_US else st}


# EDGAR state codes that are not US states (Canadian provinces etc. use letter+digit codes, e.g. A6)
NON_US = set()


def locate(tickers, log=print, max_new=200):
    """Returns {ticker: {city, state, lat, lon}} for the given tickers, looking up unknown ones (cached)."""
    cache = _load("hq.json", {})
    zips = None
    new = 0
    for t in tickers:
        if cache.get(t) or new >= max_new:
            continue
        new += 1
        try:
            p = profile(t)
        except Exception as e:
            log("hq lookup failed", t, e)
            p = None
        time.sleep(0.4)
        if not p:
            continue
        if zips is None:
            zips = _load("zip.json", {})
        ll = zips.get(p["zip"]) if p.get("country") in (None, "United States") else None
        cache[t] = {"city": p.get("city"), "state": p.get("state"), "country": p.get("country"),
                    "lat": ll[0] if ll else None, "lon": ll[1] if ll else None}
    if new:
        os.makedirs(ROOT, exist_ok=True)
        json.dump(cache, open(os.path.join(ROOT, "hq.json"), "w"), indent=0, sort_keys=True)
        log(f"hq: {new} looked up, {sum(1 for v in cache.values() if v and v.get('lat'))} placed on the map")
    return {t: cache.get(t) for t in tickers}
