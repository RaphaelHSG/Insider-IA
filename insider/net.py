"""HTTP helpers: Finnhub (rate-limited, free plan = 60 calls/min) and Yahoo Finance daily prices."""
import os
import time

import requests

UA = "InsiderIA research tool"
_session = requests.Session()
_last = [0.0]


def finnhub(path, **params):
    key = os.environ.get("FINNHUB_API_KEY")
    if not key:
        raise RuntimeError("FINNHUB_API_KEY manquante")
    last_err = ""
    for attempt in range(5):
        wait = 1.05 - (time.time() - _last[0])  # stay under 60 calls/min
        if wait > 0:
            time.sleep(wait)
        _last[0] = time.time()
        try:
            r = _session.get("https://finnhub.io/api/v1" + path, params={**params, "token": key}, timeout=30)
        except requests.RequestException as e:
            last_err = str(e)[:120]
            time.sleep(2 ** attempt)
            continue
        if r.status_code == 429 or r.status_code >= 500:
            last_err = f"HTTP {r.status_code}"
            time.sleep(10 * (attempt + 1))
            continue
        if r.status_code in (401, 403):
            raise RuntimeError(f"Finnhub HTTP {r.status_code}: {r.text[:120]}")
        r.raise_for_status()
        return r.json()
    raise RuntimeError(f"Finnhub failed ({last_err}): {path}")


_price_cache = {}


def yahoo_daily(ticker, rng="2y"):
    """Daily OHLC from Yahoo's chart endpoint. Returns list of dicts sorted by date, or [] on failure."""
    key = (ticker, rng)
    if key in _price_cache:
        return _price_cache[key]
    from urllib.parse import quote
    sym = quote(ticker.replace(".", "-"), safe="-")
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{sym}?range={rng}&interval=1d&events=split,div"
    out = []
    for attempt in range(3):
        try:
            r = _session.get(url, headers={"User-Agent": UA}, timeout=20)
            if r.status_code == 404:
                break
            r.raise_for_status()
            res = r.json()["chart"]["result"][0]
            ts = res.get("timestamp") or []
            q = res["indicators"]["quote"][0]
            adj = (res["indicators"].get("adjclose") or [{}])[0].get("adjclose") or q["close"]
            for i, t in enumerate(ts):
                o, c, a = q["open"][i], q["close"][i], adj[i]
                if o is None or c is None or a is None or c <= 0:
                    continue
                f = a / c  # adjust open the same way as close (splits/dividends)
                hi, lo = (q.get("high") or [None] * len(ts))[i], (q.get("low") or [None] * len(ts))[i]
                out.append({"date": time.strftime("%Y-%m-%d", time.gmtime(t + 4 * 3600)), "open": o * f,
                            "high": (hi if hi is not None else max(o, c)) * f, "low": (lo if lo is not None else min(o, c)) * f,
                            "close": a, "raw_close": c, "volume": q["volume"][i] or 0})
            break
        except Exception:
            time.sleep(2 + attempt * 3)
    _price_cache[key] = out
    return out
