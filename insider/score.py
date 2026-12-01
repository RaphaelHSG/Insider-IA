"""Two scorers, both fixed in advance so the live test is fair:
- baseline: simple rule built from Form 4 fields only (the 'statistical' benchmark the AI must beat)
- ai: Claude reads the Form 4 plus point-in-time context and returns a structured judgement."""
import json
import os

PROMPT_VERSION = "v1.2-2026-12-01"  # v1.2: text fields in English only, scoring instructions unchanged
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


def ai_score(ev):
    """Returns dict with the judgement, or raises. Needs ANTHROPIC_API_KEY."""
    import anthropic

    client = anthropic.Anthropic()
    resp = client.beta.messages.create(
        model=MODEL,
        max_tokens=16000,
        system=SYSTEM,
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
        output_config={"effort": "medium", "format": {"type": "json_schema", "schema": SCHEMA}},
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
