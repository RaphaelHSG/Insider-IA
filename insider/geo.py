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
_crumb = [None]


def _load(name, default):
    try:
        return json.load(open(os.path.join(ROOT, name)))
    except Exception:
        return default


def _crumb_get():
    if _crumb[0] is None:
        try:
            _s.get("https://fc.yahoo.com", timeout=15)
        except requests.RequestException:
            pass
        r = _s.get("https://query1.finance.yahoo.com/v1/test/getcrumb", timeout=15)
        _crumb[0] = r.text.strip() if r.ok and r.text and "<" not in r.text else ""
    return _crumb[0]


def profile(ticker):
    c = _crumb_get()
    sym = ticker.replace(".", "-")
    r = _s.get(f"https://query2.finance.yahoo.com/v10/finance/quoteSummary/{sym}",
               params={"modules": "assetProfile", "crumb": c}, timeout=20)
    if r.status_code != 200:
        return None
    res = (r.json().get("quoteSummary") or {}).get("result") or []
    if not res:
        return None
    a = res[0].get("assetProfile") or {}
    return {"city": a.get("city"), "state": a.get("state"), "zip": (a.get("zip") or "")[:5], "country": a.get("country")}


def locate(tickers, log=print, max_new=200):
    """Returns {ticker: {city, state, lat, lon}} for the given tickers, looking up unknown ones (cached)."""
    cache = _load("hq.json", {})
    zips = None
    new = 0
    for t in tickers:
        if t in cache or new >= max_new:
            continue
        new += 1
        try:
            p = profile(t)
        except Exception as e:
            log("hq lookup failed", t, e)
            p = None
        time.sleep(0.4)
        if not p:
            cache[t] = None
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
