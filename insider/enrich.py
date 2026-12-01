"""Point-in-time context for a purchase event: market cap, price behaviour, recent SEC filings, key financials.
Everything here uses only information available on the filing date (no look-ahead)."""
import math
from datetime import date, timedelta

from .net import sec_get, yahoo_daily

ITEMS_8K = {
    "1.01": "accord important conclu", "1.02": "fin d'un accord important", "1.03": "faillite/redressement",
    "2.01": "acquisition/cession d'actifs", "2.02": "résultats trimestriels", "2.03": "nouvelle dette",
    "2.04": "déclencheur sur dette", "2.05": "restructuration/coûts de sortie", "2.06": "dépréciation",
    "3.01": "avertissement de cotation (delisting)", "3.02": "émission d'actions non enregistrée",
    "3.03": "modification des droits des actionnaires", "4.01": "changement d'auditeur",
    "4.02": "comptes antérieurs non fiables", "5.01": "changement de contrôle",
    "5.02": "départ/nomination de dirigeants", "5.03": "statuts modifiés", "5.07": "vote des actionnaires",
    "7.01": "Reg FD (présentation/communiqué)", "8.01": "autre événement", "9.01": "pièces jointes",
}
DILUTION_FORMS = ("S-1", "S-1/A", "S-3", "S-3/A", "S-3ASR", "424B1", "424B2", "424B3", "424B4", "424B5", "424B7", "F-1", "F-3")

_shares_cache, _sub_cache, _facts_cache = {}, {}, {}


def cik10(cik):
    return str(cik).zfill(10)


def shares_outstanding(cik, asof):
    """Latest dei:EntityCommonStockSharesOutstanding reported on/before asof."""
    if cik not in _shares_cache:
        j = sec_get(f"https://data.sec.gov/api/xbrl/companyconcept/CIK{cik10(cik)}/dei/EntityCommonStockSharesOutstanding.json",
                    as_json=True, allow_404=True)
        vals = []
        if j:
            for unit in j.get("units", {}).values():
                for v in unit:
                    if v.get("filed") and v.get("val"):
                        vals.append((v["filed"], v["end"], v["val"]))
        _shares_cache[cik] = sorted(vals)
    # sum share classes reported for the same period end (dual-class companies)
    ok = [v for v in _shares_cache[cik] if v[0] <= asof]
    if not ok:
        return None
    last_end = ok[-1][1]
    last_filed = ok[-1][0]
    return sum(v[2] for v in ok if v[1] == last_end and v[0] == last_filed)


def price_features(ticker, asof):
    px = [p for p in yahoo_daily(ticker) if p["date"] <= asof]
    if len(px) < 30:
        return None
    c = [p["close"] for p in px]
    last = px[-1]

    def ret(n):
        return round(c[-1] / c[-1 - n] - 1, 4) if len(c) > n else None

    rets = [math.log(c[i] / c[i - 1]) for i in range(max(1, len(c) - 60), len(c))]
    vol = (sum(r * r for r in rets) / len(rets)) ** 0.5 * math.sqrt(252) if rets else None
    hi = max(c[-252:])
    dollar_vol = sum(p["raw_close"] * p["volume"] for p in px[-20:]) / min(20, len(px))
    return {"last_date": last["date"], "last_close": round(last["raw_close"], 4),
            "ret_5d": ret(5), "ret_20d": ret(20), "ret_60d": ret(60), "ret_250d": ret(250),
            "vol_60d_ann": round(vol, 3) if vol else None, "pct_from_52w_high": round(c[-1] / hi - 1, 4),
            "avg_dollar_volume_20d": round(dollar_vol)}


def submissions(cik):
    if cik not in _sub_cache:
        _sub_cache[cik] = sec_get(f"https://data.sec.gov/submissions/CIK{cik10(cik)}.json", as_json=True, allow_404=True)
    return _sub_cache[cik]


def recent_filings(cik, asof):
    """8-Ks (last 120 days, with item meaning), dilution-related registrations (last 365 days), last 10-Q/10-K."""
    j = submissions(cik)
    if not j:
        return {}
    r = j.get("filings", {}).get("recent", {})
    d0 = date.fromisoformat(asof)
    out = {"sic": j.get("sicDescription"), "exchange": ", ".join(j.get("exchanges") or []),
           "eightk": [], "dilution": [], "periodic": [], "insider_sales_forms_144_90d": 0}
    for i, form in enumerate(r.get("form", [])):
        fd = r["filingDate"][i]
        if fd > asof:
            continue
        age = (d0 - date.fromisoformat(fd)).days
        if form in ("8-K", "8-K/A") and age <= 120:
            items = [x.strip() for x in (r.get("items", [""] * (i + 1))[i] or "").split(",") if x.strip()]
            out["eightk"].append({"date": fd, "items": [f"{x} {ITEMS_8K.get(x, '')}".strip() for x in items]})
        elif form in DILUTION_FORMS and age <= 365:
            out["dilution"].append({"date": fd, "form": form})
        elif form in ("10-Q", "10-K", "10-K/A", "20-F") and age <= 400 and len(out["periodic"]) < 2:
            out["periodic"].append({"date": fd, "form": form, "period": r.get("reportDate", [""] * (i + 1))[i]})
        elif form == "144" and age <= 90:
            out["insider_sales_forms_144_90d"] += 1
    out["eightk"] = out["eightk"][:12]
    out["dilution"] = out["dilution"][:10]
    return out


FIN_TAGS = {
    "cash": ["CashAndCashEquivalentsAtCarryingValue", "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents"],
    "revenue": ["Revenues", "RevenueFromContractWithCustomerExcludingAssessedTax", "SalesRevenueNet"],
    "net_income": ["NetIncomeLoss"],
    "op_cash_flow": ["NetCashProvidedByUsedInOperatingActivities"],
    "equity": ["StockholdersEquity"],
    "debt": ["LongTermDebt", "LongTermDebtNoncurrent"],
}


def financials(cik, asof):
    """Latest annual (FY) and latest quarterly-or-YTD values filed on/before asof, for a few key tags (USD)."""
    if cik not in _facts_cache:
        _facts_cache[cik] = sec_get(f"https://data.sec.gov/api/xbrl/companyfacts/CIK{cik10(cik)}.json",
                                    as_json=True, allow_404=True)
    j = _facts_cache[cik]
    if not j:
        return {}
    g = j.get("facts", {}).get("us-gaap", {})
    out = {}
    for k, tags in FIN_TAGS.items():
        best = None
        for t in tags:
            for v in g.get(t, {}).get("units", {}).get("USD", []):
                if v.get("filed", "9") > asof or v.get("form") not in ("10-Q", "10-K", "10-K/A", "10-Q/A"):
                    continue
                key = (v["end"], v["filed"])
                if best is None or key > (best["end"], best["filed"]):
                    best = {"end": v["end"], "filed": v["filed"], "val": v["val"], "fp": v.get("fp"),
                            "start": v.get("start")}
        if best:
            out[k] = best
    return out


def context(ev, asof):
    cik = ev["issuer_cik"]
    return {"price": price_features(ev["ticker"], asof), "filings": recent_filings(cik, asof),
            "financials": financials(cik, asof)}


def next_trading_day(ticker_px, after_date):
    for p in ticker_px:
        if p["date"] > after_date:
            return p
    return None


def add_days(d, n):
    return (date.fromisoformat(d) + timedelta(days=n)).isoformat()
