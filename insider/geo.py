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


SEC_UA = UA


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


def wikidata(tickers):
    """Headquarters coordinates from Wikidata for US-listed tickers (NYSE, Nasdaq, NYSE American). One query."""
    if not tickers:
        return {}
    vals = " ".join('"%s"' % t for t in tickers if t.replace(".", "").replace("-", "").isalnum())
    q = ("SELECT ?t ?coord ?hqLabel WHERE { VALUES ?t { %s } VALUES ?ex { wd:Q13677 wd:Q82059 wd:Q846626 } "
         "?c p:P414 ?x . ?x ps:P414 ?ex ; pq:P249 ?t . ?c wdt:P159 ?hq . ?hq wdt:P625 ?coord . "
         "SERVICE wikibase:label { bd:serviceParam wikibase:language \"en\". } }") % vals
    r = requests.get("https://query.wikidata.org/sparql", params={"query": q, "format": "json"},
                     headers={"User-Agent": UA}, timeout=90)
    r.raise_for_status()
    out = {}
    for b in r.json()["results"]["bindings"]:
        lon, lat = b["coord"]["value"].replace("Point(", "").rstrip(")").split()[:2]
        out.setdefault(b["t"]["value"], {"city": b["hqLabel"]["value"], "state": None, "country": None,
                                         "lat": round(float(lat), 3), "lon": round(float(lon), 3), "src": "wikidata"})
    return out


def _zip_ll(zips, z):
    """Centroid of a ZIP; new or PO-box ZIPs missing from the Census list fall back to their 3-digit area."""
    if not z:
        return None
    if z in zips:
        return zips[z]
    near = [v for k, v in zips.items() if k[:3] == z[:3]]
    return [round(sum(v[0] for v in near) / len(near), 3), round(sum(v[1] for v in near) / len(near), 3)] if near else None


def locate(tickers, log=print, max_new=200):
    """Returns {ticker: {city, state, lat, lon}} for the given tickers, looking up unknown ones (cached)."""
    cache = _load("hq.json", {})
    zips = None
    new = 0
    todo = [t for t in tickers if not cache.get(t)]
    try:
        wd = wikidata(todo)
    except Exception as e:
        log("wikidata failed", e)
        wd = {}
    for t, v in wd.items():
        if -170 < v["lon"] < -60 and 18 < v["lat"] < 72:
            cache[t] = v
            new += 1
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
        ll = _zip_ll(zips, p["zip"]) if p.get("country") in (None, "United States") else None
        cache[t] = {"city": p.get("city"), "state": p.get("state"), "country": p.get("country"), "zip": p.get("zip"),
                    "lat": ll[0] if ll else None, "lon": ll[1] if ll else None}
    if new:
        os.makedirs(ROOT, exist_ok=True)
        json.dump(cache, open(os.path.join(ROOT, "hq.json"), "w"), indent=0, sort_keys=True)
        log(f"hq: {new} looked up, {sum(1 for v in cache.values() if v and v.get('lat'))} placed on the map")
    return {t: cache.get(t) for t in tickers}
