"""Collect open-market insider purchases (Form 4, transaction code P) from the SEC EDGAR daily index."""
import re
import xml.etree.ElementTree as ET
from datetime import date

from .net import sec_get


def daily_index(d: date):
    """Return the list of Form 4 filing paths filed on day d, or None if the index does not exist (yet)."""
    q = (d.month - 1) // 3 + 1
    url = f"https://www.sec.gov/Archives/edgar/daily-index/{d.year}/QTR{q}/form.{d:%Y%m%d}.idx"
    txt = sec_get(url, allow_404=True)
    if txt is None:
        return None
    paths = set()
    for line in txt.splitlines():
        if line.startswith("4 ") or line.startswith("4/A "):
            if line.startswith("4/A"):
                continue  # amendments: skip, they would double count
            m = re.search(r"(edgar/data/\S+\.txt)\s*$", line)
            if m:
                paths.add(m.group(1))
    return sorted(paths)


def _v(el, path):
    if el is None:
        return None
    x = el.find(path)
    if x is None:
        return None
    v = x.find("value")
    t = (v.text if v is not None else x.text) or ""
    return t.strip() or None


def _rel(rel, tag):
    return rel is not None and (rel.findtext(tag) or "").strip().lower() in ("1", "true")


def _num(t):
    try:
        return float(str(t).replace(",", ""))
    except (TypeError, ValueError):
        return None


def parse_form4(txt: str, path: str):
    """Parse one Form 4 submission (.txt). Returns a purchase event dict or None if no open-market purchase."""
    m = re.search(r"<XML>(.*?)</XML>", txt, re.S)
    if not m:
        return None
    xml = m.group(1).strip()
    try:
        root = ET.fromstring(xml)
    except ET.ParseError:
        return None
    buys = []
    for tr in root.findall("./nonDerivativeTable/nonDerivativeTransaction"):
        code = (tr.findtext("./transactionCoding/transactionCode") or "").strip()
        if code != "P":
            continue
        sh = _num(_v(tr, "./transactionAmounts/transactionShares"))
        px = _num(_v(tr, "./transactionAmounts/transactionPricePerShare"))
        after = _num(_v(tr, "./postTransactionAmounts/sharesOwnedFollowingTransaction"))
        if not sh or not px or px <= 0:
            continue
        buys.append({"date": _v(tr, "./transactionDate"), "shares": sh, "price": px, "after": after,
                     "direct": _v(tr, "./ownershipNature/directOrIndirectOwnership") or "D",
                     "security": _v(tr, "./securityTitle")})
    if not buys:
        return None
    iss = root.find("issuer")
    owners = []
    for ro in root.findall("reportingOwner"):
        rel = ro.find("reportingOwnerRelationship")
        owners.append({
            "cik": (ro.findtext("./reportingOwnerId/rptOwnerCik") or "").strip(),
            "name": (ro.findtext("./reportingOwnerId/rptOwnerName") or "").strip(),
            "director": _rel(rel, "isDirector"),
            "officer": _rel(rel, "isOfficer"),
            "ten_pct": _rel(rel, "isTenPercentOwner"),
            "title": (rel.findtext("officerTitle") or "").strip() if rel is not None else "",
        })
    shares = sum(b["shares"] for b in buys)
    value = sum(b["shares"] * b["price"] for b in buys)
    # holdings after the last purchase (direct line if any) -> % increase of the insider's position
    direct = [b for b in buys if b["direct"] == "D" and b["after"]]
    after = direct[-1]["after"] if direct else (buys[-1]["after"] or None)
    sh_direct = sum(b["shares"] for b in buys if b["direct"] == "D")
    before = (after - sh_direct) if (after and direct) else None
    pct_own = (sh_direct / before * 100) if before and before > 0 else (999.0 if before == 0 else None)
    tdates = sorted(b["date"][:10] for b in buys if b["date"])
    acc = path.rsplit("/", 1)[-1].replace(".txt", "")
    plan_10b5_1 = (root.findtext("aff10b5One") or "").strip().lower() in ("1", "true")
    fn = " ".join(x.text or "" for x in root.iter("footnote")).lower()
    return {
        "accession": acc,
        "issuer_cik": (iss.findtext("issuerCik") or "").strip().lstrip("0") if iss is not None else "",
        "issuer": (iss.findtext("issuerName") or "").strip() if iss is not None else "",
        "ticker": (iss.findtext("issuerTradingSymbol") or "").strip().upper() if iss is not None else "",
        "owners": owners,
        "trade_first": tdates[0] if tdates else None,
        "trade_last": tdates[-1] if tdates else None,
        "n_tx": len(buys),
        "shares": shares,
        "value": round(value, 2),
        "avg_price": round(value / shares, 4),
        "owned_after": after,
        "pct_own_increase": round(pct_own, 2) if pct_own is not None else None,
        "plan_10b5_1": plan_10b5_1 or "10b5-1" in fn,
        "footnotes": fn[:1200],
        "url": f"https://www.sec.gov/Archives/{path}",
    }


def purchases_on(d: date, log=print):
    paths = daily_index(d)
    if paths is None:
        return None
    log(f"{d}: {len(paths)} Form 4 filings")
    out = []
    for i, p in enumerate(paths):
        try:
            ev = parse_form4(sec_get("https://www.sec.gov/Archives/" + p), p)
        except Exception as e:  # one bad filing must not stop the run
            log(f"  skip {p}: {e}")
            continue
        if ev:
            ev["filing_date"] = d.isoformat()
            out.append(ev)
        if i and i % 250 == 0:
            log(f"  {i}/{len(paths)} parsed, {len(out)} purchases so far")
    log(f"{d}: {len(out)} filings with open-market purchases")
    return out
