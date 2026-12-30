"""How late are FMP and sec-api.io compared with the SEC's own acceptance time? (test on their free plans)

Called at the end of each collect run. During the busy filing hours (New York, 15:00-22:00, trading days) it takes one
snapshot: the latest Form 4 filings known to sec-api.io, with their SEC acceptance time, and the latest ones listed by
FMP. sec-api.io's delay is about the age of its newest filing, since Form 4s arrive almost continuously then; FMP's
delay shows in which of those filings it already lists. Only accession numbers and times are stored, no vendor data.
sec-api.io gives 100 free calls: the test stops by itself after MAX_CALLS.

`python scripts/latency_test.py report` prints the results."""
import json
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from insider import sessions  # noqa: E402

OUT = Path(__file__).resolve().parent.parent / "data" / "latency.json"
MAX_CALLS = 90
HOURS = range(15, 22)


def accession(text):
    m = re.search(r"(\d{10})-?(\d{2})-?(\d{6})(?!\d)", text or "")
    return "-".join(m.groups()) if m else None


def busy(now):
    t = now.astimezone(sessions.NY)
    return t.date().isoformat() in sessions._all() and t.hour in HOURS


def sec_api(key):
    r = requests.post("https://api.sec-api.io/insider-trading", headers={"Authorization": key}, timeout=30,
                      json={"query": "documentType:4", "from": "0", "size": "50", "sort": [{"filedAt": {"order": "desc"}}]})
    r.raise_for_status()
    return {x["accessionNo"]: x["filedAt"] for x in r.json()["transactions"]}


def fmp(key):
    r = requests.get("https://financialmodelingprep.com/stable/insider-trading/latest", headers={"apikey": key},
                     params={"page": 0, "limit": 100}, timeout=30)
    r.raise_for_status()
    rows = r.json()
    links = [accession(x.get("link") or x.get("url")) for x in rows]
    return sorted({a for a in links if a}), len(rows)


def attempt(name, fn, snap):
    """A failing source is noted by its error type only: messages can contain request details."""
    try:
        return fn(os.environ[name])
    except Exception as e:
        code = getattr(getattr(e, "response", None), "status_code", None)
        snap.setdefault("errors", {})[name] = f"{type(e).__name__} {code or ''}".strip()
        return None


def main(now=None):
    now = now or datetime.now(timezone.utc)
    if not os.environ.get("SEC_API_KEY") or not os.environ.get("FMP_API_KEY"):
        return print("latency test: keys not set, skipped")
    log = json.loads(OUT.read_text()) if OUT.exists() else {"snapshots": []}
    if len(log["snapshots"]) >= MAX_CALLS:
        return print("latency test: finished")
    if not busy(now):
        return print("latency test: outside busy filing hours")
    snap = {"at": now.isoformat(timespec="seconds")}
    f = attempt("FMP_API_KEY", fmp, snap)
    s = attempt("SEC_API_KEY", sec_api, snap)
    if s is not None:
        snap["sec_api"] = s
    if f is not None:
        snap["fmp"], snap["fmp_rows"] = f
    log["snapshots"].append(snap)
    OUT.write_text(json.dumps(log, indent=0))
    print("latency test: snapshot", len(log["snapshots"]), snap.get("errors", "ok"))


def report():
    snaps = json.loads(OUT.read_text())["snapshots"]
    newest, seen = [], {}
    for s in snaps:
        at = datetime.fromisoformat(s["at"])
        ages = {a: (at - datetime.fromisoformat(t)).total_seconds() / 60 for a, t in s.get("sec_api", {}).items()}
        if ages:
            newest.append(min(ages.values()))
        if ages and "fmp" in s:
            for a, m in ages.items():
                b = next((b for b in (5, 15, 30, 60, 120, 1440) if m < b), None)
                if b:
                    n = seen.setdefault(b, [0, 0])
                    n[0] += a in s["fmp"]
                    n[1] += 1
    newest.sort()
    print(len(snaps), "snapshots,", sum("errors" in s for s in snaps), "with an error")
    if newest:
        print(f"sec-api.io: age of its newest Form 4, median {newest[len(newest) // 2]:.1f} min, worst {newest[-1]:.1f} min")
    # FMP lists 100 rows at most, so old filings drop out of its list: read the young ages first
    for b in sorted(seen):
        print(f"FMP lists {seen[b][0]}/{seen[b][1]} of the filings less than {b} min old (and older than the line above)")


if __name__ == "__main__":
    report() if sys.argv[1:] == ["report"] else main()
