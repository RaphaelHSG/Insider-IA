"""Two scorers, both fixed in advance so the live test is fair:
- baseline: simple rule built from Form 4 fields only (the 'statistical' benchmark the AI must beat)
- ai: Claude reads the Form 4 plus point-in-time context and returns a structured judgement."""
import json
import os

PROMPT_VERSION = "v1.3.1-2026-12-02"  # v1.3.1: + buyback context. Starts with v1.3 on purpose: buys already scored are not re-read
MODEL = os.environ.get("AI_MODEL", "claude-opus-5-5")


def baseline_score(ev):
    """0..100, fixed in advance from the 2017-2021 backtest: cluster of insiders, conviction, size, buying a dip."""
    pts = 0.0
    pts += 2.0 if ev.get("n_insiders_30d", 1) >= 2 else 0
    p = ev.get("pct_own_increase")
    pts += 1.0 if p is not None and p >= 10 else 0
    pts += 1.0 if ev["value"] >= 100_000 else 0
    r20 = ((ev.get("ctx") or {}).get("price") or {}).get("ret_20d")
    pts += 0.5 if r20 is not None and r20 < -0.10 else 0
    return round(pts / 4.5 * 100, 1)


SYSTEM = """You are an equity research analyst who specialises in US small caps and in reading SEC insider filings.
You judge one open-market insider purchase at a time. The question is narrow: how likely is this stock to beat the
Russell 2000 (IWM) over the next 21 trading days, entering at tomorrow's open, given only what was public on the
filing date? Most insider purchases carry little or no edge, so a typical purchase should get a score near 50.
Reserve scores above 70 for purchases where several strong signals line up, and scores below 35 for purchases that
look token, routine, obligated, or overshadowed by risks such as imminent dilution, going-concern trouble or a
delisting notice.

Things that tend to matter: a large purchase relative to the insider's existing holding; several different insiders
buying within weeks (cluster); the CEO or CFO buying with their own money; buying after a sharp fall that has no
fundamental explanation in the filings; buying soon before a known catalyst. Things that weaken the signal: 10b5-1
plans, purchases tied to an offering (insiders buying in a registered offering or private placement), 10%-owner funds
averaging down, tiny amounts, a recent or pending share registration (S-1/S-3/424B) that signals dilution, cash
runway under a year, going-concern language, delisting or late-filing notices.

Extra context you get (use it, it is point-in-time):
- insider_history: earlier open-market buys in this company over 4 years (excluding the current 30-day cluster), and
  the stock's return minus IWM over the 63 trading days after each. Insiders whose past buys beat IWM are more
  credible; a first-ever buy by a long-time insider is also notable. A history of buys that kept losing weakens it.
- earnings: days since the last report and to the next one. Buying in the open window right after a report is
  normal; buying shortly before the next report, or right after a bad report that crushed the stock, carries more
  information. A report due within the 21-day horizon is a catalyst and a risk.
- buyback: a share repurchase programme the company announced in the year before the filing (from news headlines;
  amount and its share of market cap when stated). Insiders buying while the company itself is buying back stock is
  a double signal that management sees value; it counts more when the programme is large (several % of market cap)
  and recent, and when the company has the cash to execute it. An old, small or token authorisation adds little.
  "found": false only means no headline was seen, not that there is no programme.
- market: IWM over 20 and 60 days. Do not reward a stock for simply following a falling market; the edge is in
  stock-specific drops that insiders buy into.

Calibration: about 1 purchase in 10 deserves 65 or more. A score of 65+ triggers a real-money alert, so give it only
when you would expect clear outperformance and you cannot name a serious reason against.

The insider's role (CEO, director, 10% owner...) and 10b5-1 status are not in the data; you may infer them only
from strong hints (for example a fund name as the buyer suggests a 10% owner). News headlines may be incomplete.
You only see the data given. Do not invent facts or news. If something important is unknown, say so and stay
closer to 50. Write the text fields in English, short and concrete."""

SCHEMA = {
    "type": "object",
    "properties": {
        "score": {"type": "integer", "description": "0-100, 50 = no edge vs IWM over 21 trading days"},
        "type_achat": {"type": "string", "enum": ["opportuniste", "routine", "symbolique", "lie_a_une_emission", "fonds_10pct", "incertain"]},
        "risque_dilution": {"type": "string", "enum": ["faible", "moyen", "eleve", "inconnu"]},
        "these": {"type": "string", "description": "2-4 sentences in English"},
        "signaux_positifs": {"type": "array", "items": {"type": "string"}},
        "signaux_negatifs": {"type": "array", "items": {"type": "string"}},
        "catalyseur": {"type": "string", "description": "known upcoming catalyst, or 'none known'"},
    },
    "required": ["score", "type_achat", "risque_dilution", "these", "signaux_positifs", "signaux_negatifs", "catalyseur"],
    "additionalProperties": False,
}


def _brief(ev):
    keep = {k: ev[k] for k in ("ticker", "issuer", "filing_date", "trade_first", "trade_last", "n_tx", "shares",
                               "value", "avg_price", "owned_after", "pct_own_increase", "owners", "market_cap", "sector", "n_insiders_30d", "insiders_30d", "value_30d_all_insiders")}
    keep["context"] = ev.get("ctx", {})
    return json.dumps(keep, ensure_ascii=False, default=str)


GATE_MIN_VALUE = 50_000


def gate(ev, ai):
    """Hard filters applied after the AI: buys that research and our own rules say carry little edge never trigger an
    alert, whatever the score. Returns the list of reasons (empty = passes)."""
    why = []
    if (ev.get("value_30d_all_insiders") or ev.get("value") or 0) < GATE_MIN_VALUE:
        why.append("under $50k bought in 30 days")
    if ev.get("plan_10b5_1"):
        why.append("10b5-1 plan")
    if ai.get("type_achat") in ("symbolique", "lie_a_une_emission", "fonds_10pct", "routine"):
        why.append({"symbolique": "token buy", "lie_a_une_emission": "tied to an offering",
                    "fonds_10pct": "10% holder or fund", "routine": "routine buy"}[ai["type_achat"]])
    if ai.get("risque_dilution") == "eleve":
        why.append("high dilution risk")
    px = ((ev.get("ctx") or {}).get("price") or {})
    if (px.get("avg_dollar_volume_20d") or 1e9) < 300_000:
        why.append("too illiquid (under $300k traded a day)")
    return why


def ai_score(ev, repeat_from=55, n_repeat=3):
    """Scores once; if the first reading is 55 or more, reads it twice more and keeps the median (one reading is noisy
    near the threshold). Then applies the hard gate: a buy that fails it is capped at 64. Needs ANTHROPIC_API_KEY."""
    first = _ai_once(ev)
    runs = [first]
    if first["score"] >= repeat_from:
        for _ in range(n_repeat - 1):
            try:
                runs.append(_ai_once(ev))
            except Exception:
                pass
    runs.sort(key=lambda r: r["score"])
    out = dict(runs[len(runs) // 2])  # median reading, with its own text
    out["readings"] = [r["score"] for r in runs]
    out["tokens"] = {"in": sum(r["tokens"]["in"] for r in runs), "out": sum(r["tokens"]["out"] for r in runs)}
    out["score_raw"] = out["score"]
    g = gate(ev, out)
    if g:
        out["gate"] = g
        out["score"] = min(out["score"], 64)
    return out


def _ai_once(ev):
    """One reading. Returns dict with the judgement, or raises."""
    import anthropic

    client = anthropic.Anthropic()
    resp = client.beta.messages.create(
        model=MODEL,
        max_tokens=16000,
        system=SYSTEM,
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
        output_config={"effort": "high", "format": {"type": "json_schema", "schema": SCHEMA}},
        messages=[{"role": "user", "content": "Insider purchase to judge (JSON):\n" + _brief(ev)}],
    )
    if resp.stop_reason == "refusal":
        raise RuntimeError("model refused")
    text = next(b.text for b in resp.content if b.type == "text")
    out = json.loads(text)
    out["score"] = max(0, min(100, int(out["score"])))
    out["model"] = resp.model
    out["prompt_version"] = PROMPT_VERSION
    out["tokens"] = {"in": resp.usage.input_tokens, "out": resp.usage.output_tokens}
    return out


TR_SCHEMA = {
    "type": "object",
    "properties": {
        "these": {"type": "string"},
        "signaux_positifs": {"type": "array", "items": {"type": "string"}},
        "signaux_negatifs": {"type": "array", "items": {"type": "string"}},
        "catalyseur": {"type": "string"},
    },
    "required": ["these", "signaux_positifs", "signaux_negatifs", "catalyseur"],
    "additionalProperties": False,
}


def translate_text(ai):
    """One-off: English version of the text fields of a judgement written in French (v1.1).
    Only the wording changes; the score and labels are never touched."""
    import anthropic

    client = anthropic.Anthropic()
    src = {k: ai.get(k) for k in TR_SCHEMA["properties"]}
    resp = client.beta.messages.create(
        model=MODEL,
        max_tokens=4000,
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
        output_config={"effort": "low", "format": {"type": "json_schema", "schema": TR_SCHEMA}},
        messages=[{"role": "user", "content": "Translate these text fields from French to concise, natural English. "
                   "Keep every fact and number exactly; do not add anything.\n" + json.dumps(src, ensure_ascii=False)}],
    )
    if resp.stop_reason == "refusal":
        raise RuntimeError("model refused")
    return json.loads(next(b.text for b in resp.content if b.type == "text"))
