"""HTTP helpers: SEC EDGAR (rate-limited, declared User-Agent) and Yahoo Finance daily prices."""
import os
import time

import requests

# SEC asks automated clients to declare who they are. Default is generic; set the SEC_USER_AGENT
# repository variable (e.g. "insider-ai contact@yourdomain.com") if SEC ever starts refusing requests.
SEC_UA = os.environ.get("SEC_USER_AGENT") or "insider-ai research tool (github insider-ai) admin@insider-ai.invalid"
_session = requests.Session()
_last = [0.0]


def sec_get(url, as_json=False, allow_404=False):
    """GET a sec.gov / data.sec.gov URL, max ~8 requests/s (SEC limit is 10/s)."""
    last_err = ""
    for attempt in range(5):
        wait = 0.125 - (time.time() - _last[0])
        if wait > 0:
            time.sleep(wait)
        _last[0] = time.time()
        try:
            r = _session.get(url, headers={"User-Agent": SEC_UA, "Accept-Encoding": "gzip, deflate"}, timeout=30)
        except requests.RequestException as e:
            last_err = str(e)[:150]
            time.sleep(2 ** attempt)
            continue
        if r.status_code == 404 and allow_404:
            return None
        if r.status_code in (403, 429, 500, 502, 503):
            last_err = f"HTTP {r.status_code}: {r.text[:150]!r}"
            time.sleep(2 ** attempt + 1)
            continue
        r.raise_for_status()
        return r.json() if as_json else r.text
    raise RuntimeError(f"SEC request failed ({last_err}): {url}")


_price_cache = {}


def yahoo_daily(ticker, rng="2y"):
    """Daily OHLC from Yahoo's chart endpoint. Returns list of dicts sorted by date, or [] on failure."""
    key = (ticker, rng)
    if key in _price_cache:
        return _price_cache[key]
    sym = ticker.replace(".", "-")
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{sym}?range={rng}&interval=1d&events=split,div"
    out = []
    for attempt in range(3):
        try:
            r = _session.get(url, headers={"User-Agent": "Mozilla/5.0"}, timeout=20)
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
                out.append({"date": time.strftime("%Y-%m-%d", time.gmtime(t + 4 * 3600)), "open": o * f,
                            "close": a, "raw_close": c, "volume": q["volume"][i] or 0})
            break
        except Exception:
            time.sleep(2 + attempt * 3)
    _price_cache[key] = out
    return out
