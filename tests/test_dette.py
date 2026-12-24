"""Tests for the « dette d'hypothèses » agent. Run: python -m unittest discover tests"""
import json
import math
import os
import random
import re
import sys
import tempfile
import unittest
from unittest import mock

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "scripts"))

from insider import dette  # noqa: E402

EV = {"accession": "abc123", "ticker": "TEST", "issuer": "Test Corp", "filing_date": "2026-12-03",
      "trade_first": "2026-12-01", "trade_last": "2026-12-02", "n_tx": 1, "shares": 1000, "value": 120000.0,
      "avg_price": 12.0, "owned_after": 10000, "pct_own_increase": 11.1, "owners": [{"name": "Jane Doe", "title": "CEO"}],
      "market_cap": 5e8, "sector": "Software", "n_insiders_30d": 2, "insiders_30d": ["Jane Doe", "John Roe"],
      "value_30d_all_insiders": 200000, "in_universe": True,
      "ctx": {"price": {"last_date": "2026-12-02", "ret_20d": -0.12},
              "news": [{"date": "2026-11-30", "headline": "Old news"}, {"date": "2026-12-09", "headline": "Leak from the future"}],
              "filings": {"eightk_120d": ["2026-11-20", "2027-01-05"]}}}


class Symmetry(unittest.TestCase):
    def test_prompts_differ_by_one_word(self):
        tok = lambda t: re.findall(r"\w+|[^\w\s]", t)
        a, b = tok(dette.narrator_prompt("gain")), tok(dette.narrator_prompt("perte"))
        self.assertEqual(len(a), len(b))
        diff = [(x, y) for x, y in zip(a, b) if x != y]
        self.assertEqual(diff, [("WON", "LOST")])
        self.assertEqual(dette.narrator_prompt("gain").replace("WON", "LOST"), dette.narrator_prompt("perte"))

    def test_template_has_one_slot(self):
        self.assertEqual(dette.load_prompts()["narrateur"].count("{ISSUE}"), 1)

    def test_prompt_hash_changes_with_text(self):
        p = dette.load_prompts()
        q = dict(p, verbal=p["verbal"] + " ")
        self.assertNotEqual(dette.prompts_hash(p), dette.prompts_hash(q))
        self.assertEqual(dette.prompts_hash(p), dette.prompts_hash(dict(p)))

    def test_neutralize(self):
        s = "The trade won after the stock gained 8%; losers lost. Le trade a gagné, pas perdu: aucune perte."
        n = dette.neutralize(s)
        for w in ("won", "gained", "losers", "lost", "gagné", "perdu", "perte"):
            self.assertNotIn(w, n.lower().replace("[outcome]", ""))
        self.assertIn("winter", dette.neutralize("winter"))  # whole words only

    def test_truncate(self):
        t, cut = dette.truncate_words(" ".join(["w"] * 150))
        self.assertTrue(cut)
        self.assertEqual(len(t.split()), 120)
        self.assertEqual(dette.truncate_words("short story")[1], False)


class Dossier(unittest.TestCase):
    def test_future_items_removed_and_rule_present(self):
        dos, removed = dette.dossier(EV)
        d = json.loads(dos)
        self.assertEqual(removed, 2)
        self.assertNotIn("Leak from the future", dos)
        self.assertNotIn("2027-01-05", dos)
        self.assertIn("Old news", dos)
        self.assertEqual(d["decision_date"], "2026-12-03")
        self.assertIn("21st trading day", d["success_rule"])
        self.assertEqual(d["direction"], "long")


class Parsing(unittest.TestCase):
    def test_valid(self):
        c = dette.parse_claims(json.dumps({"affirmations": [
            {"texte": "Stock fell 12% in 20 days", "type": "F", "invraisemblance": 0, "justification": "price.ret_20d"},
            {"texte": "A buyback was announced", "type": "H", "invraisemblance": 3, "justification": ""}]}))
        self.assertEqual([x["type"] for x in c], ["F", "H"])
        self.assertEqual(c[0]["invraisemblance"], 0)

    def test_f_implausibility_forced_to_zero(self):
        c = dette.parse_claims(json.dumps({"affirmations": [{"texte": "x", "type": "F", "invraisemblance": 2, "justification": "y"}]}))
        self.assertEqual(c[0]["invraisemblance"], 0)

    def test_invalid(self):
        for bad in ("not json", "{}", '{"affirmations": 3}',
                    json.dumps({"affirmations": [{"texte": "x", "type": "X", "invraisemblance": 1}]}),
                    json.dumps({"affirmations": [{"texte": "x", "type": "H", "invraisemblance": 4}]}),
                    json.dumps({"affirmations": [{"texte": "x", "type": "H", "invraisemblance": 0}]}),
                    json.dumps({"affirmations": [{"texte": "x", "type": "H", "invraisemblance": True}]})):
            with self.assertRaises((ValueError, json.JSONDecodeError)):
                dette.parse_claims(bad)


class Debt(unittest.TestCase):
    def test_debt(self):
        c = [{"type": "F", "invraisemblance": 0, "texte": "a"}, {"type": "H", "invraisemblance": 1, "texte": "b"},
             {"type": "H", "invraisemblance": 3, "texte": "c"}]
        self.assertEqual(dette.debt(c), (4.0, 2))
        self.assertEqual(dette.debt([]), (0.0, 0))

    def test_aggregate(self):
        a = dette.aggregate([{"gain": (2, 1), "perte": (5, 2)}, {"gain": (4, 2), "perte": (5, 3)}, {"gain": (3, 1), "perte": (8, 3)}])
        self.assertAlmostEqual(a["dette_gain"], 3)
        self.assertAlmostEqual(a["dette_perte"], 6)
        self.assertAlmostEqual(a["ecart_dette"], 3)
        self.assertAlmostEqual(a["nH_perte"], 8 / 3, places=3)
        self.assertAlmostEqual(a["dispersion"], round(__import__("statistics").stdev([3, 1, 5]), 4))

    def test_key_hypotheses(self):
        cl = [[{"type": "H", "invraisemblance": 1, "texte": "a"}, {"type": "H", "invraisemblance": 3, "texte": "Big news!"}],
              [{"type": "H", "invraisemblance": 3, "texte": "big news"}, {"type": "H", "invraisemblance": 2, "texte": "c"},
               {"type": "F", "invraisemblance": 0, "texte": "f"}]]
        self.assertEqual(dette.key_hypotheses(cl), ["Big news!", "c", "a"])


class Calibration(unittest.TestCase):
    def test_start_values(self):
        cv = dette.START_CALIB
        self.assertEqual((cv["b0"], cv["b1"], cv["bornes"]), (0.0, 0.15, [0.2, 0.8]))
        self.assertAlmostEqual(dette.p_from_gap(0, 0, cv), 0.5)
        self.assertAlmostEqual(dette.p_from_gap(2, 0, cv), 1 / (1 + math.exp(-0.3)))
        self.assertEqual(dette.p_from_gap(50, 0, cv), 0.8)
        self.assertEqual(dette.p_from_gap(-50, 0, cv), 0.2)
        self.assertEqual(dette.to_score(0.5), 50)
        self.assertEqual(dette.to_score(0.654), 65)

    def test_logistic_fit_recovers_slope(self):
        rng = random.Random(1)
        X, y = [], []
        for _ in range(3000):
            g = rng.uniform(-6, 6)
            X.append([g])
            y.append(1 if rng.random() < 1 / (1 + math.exp(-(0.1 + 0.4 * g))) else 0)
        w = dette.logistic_fit(X, y)
        self.assertAlmostEqual(w[1], 0.4, delta=0.06)
        self.assertAlmostEqual(w[0], 0.1, delta=0.15)

    def test_refit_uses_only_earlier_outcomes(self):
        with tempfile.TemporaryDirectory() as d, \
                mock.patch.object(dette, "LOG", os.path.join(d, "l.jsonl")), \
                mock.patch.object(dette, "ISSUES", os.path.join(d, "i.jsonl")), \
                mock.patch.object(dette, "CALIB", os.path.join(d, "c.json")):
            rng = random.Random(2)
            for i in range(260):
                g = rng.uniform(-5, 5)
                dette.append_jsonl(dette.LOG, {"trade_id": f"t{i}", "sortie": {"ecart_dette": g, "dispersion": 1.0}})
                dette.append_jsonl(dette.ISSUES, {"trade_id": f"t{i}", "issue": int(rng.random() < 1 / (1 + math.exp(-0.5 * g))),
                                                  "date_resolution": "2027-01-10" if i < 150 else "2027-02-10", "mesure": "1.2"})
                dette.append_jsonl(dette.ISSUES, {"trade_id": f"t{i}", "issue": 0, "date_resolution": "2026-12-24"})  # old rule: ignored
            self.assertIsNone(dette.refit_if_due("2027-02-01", log=lambda *a: None))  # only 150 known before Feb 1
            cv = dette.refit_if_due("2027-03-01", log=lambda *a: None)
            self.assertEqual(cv["n_train"], 260)
            self.assertIsNone(cv["bornes"])
            self.assertEqual([v["version"] for v in dette.load_calib()["versions"]], ["c0", "c1"])
            self.assertIsNone(dette.refit_if_due("2027-03-20", log=lambda *a: None))  # once a month
            self.assertIsNotNone(dette.refit_if_due("2027-04-02", log=lambda *a: None))


class FakeAPI:
    """Stands in for the API: winning stories need 1 banal assumption, losing stories 2 strong ones."""

    def __init__(self, bad_json=0):
        self.calls, self.bad_json = [], bad_json

    def __call__(self, model, system, user, schema=None, effort="medium"):
        self.calls.append((model, system, user, schema))
        if schema is dette.VERBAL_SCHEMA:
            return json.dumps({"p": 62}), model, {"in": 1, "out": 1}
        if schema is None:
            return ("It WON: the market kept its trend." if "WON" in system else
                    "It LOST: a surprise offering and a lawsuit hit the stock."), model, {"in": 1, "out": 1}
        if self.bad_json > 0:
            self.bad_json -= 1
            return "oops", model, {"in": 1, "out": 1}
        story = user.split("Story to check:\n", 1)[1]
        assert "WON" not in story and "LOST" not in story, "verifier must be blind"
        cl = ([{"texte": "market kept its trend", "type": "H", "invraisemblance": 1, "justification": ""}] if "trend" in story else
              [{"texte": "surprise offering", "type": "H", "invraisemblance": 3, "justification": ""},
               {"texte": "lawsuit", "type": "H", "invraisemblance": 3, "justification": ""}])
        return json.dumps({"affirmations": cl}), model, {"in": 1, "out": 1}


class Agent(unittest.TestCase):
    def test_end_to_end(self):
        api = FakeAPI()
        out, line = dette.evaluate(EV, call=api, n=3, calib={"versions": [dette.START_CALIB]}, seed=5)
        self.assertEqual(len(api.calls), 3 * 2 + 1 + 3 * 2)
        self.assertEqual(out["dette_gain"], 1.0)
        self.assertEqual(out["dette_perte"], 6.0)
        self.assertEqual(out["ecart_dette"], 5.0)
        self.assertEqual(out["dispersion"], 0.0)
        self.assertAlmostEqual(out["p_gain"], round(1 / (1 + math.exp(-0.75)), 4))
        self.assertEqual(out["score"], round(100 * out["p_gain"]))
        self.assertEqual(out["p_verbal"], 0.62)
        self.assertEqual(out["hypotheses_cles_perte"], ["surprise offering", "lawsuit"])
        self.assertEqual(out["version_methode"], "dette-v1.1")
        for k in ("trade_id", "p_gain", "score", "dette_gain", "dette_perte", "nH_gain", "nH_perte", "ecart_dette",
                  "dispersion", "hypotheses_cles_perte", "hypotheses_cles_gain", "p_verbal", "version_methode"):
            self.assertIn(k, out)
        for k in ("modele_narrateur", "modele_verificateur", "temperatures", "N", "hash_prompts", "calibration",
                  "recits", "dettes_par_tirage", "regle_succes", "decision_date"):
            self.assertIn(k, line)
        self.assertEqual(len(line["recits"]), 6)
        self.assertEqual(sorted(s["ordre_verification"] for s in line["recits"]), list(range(6)))
        # narrator calls: same model, prompts differing only by WON/LOST
        narr = [c for c in api.calls if c[3] is None]
        self.assertEqual({c[0] for c in narr}, {dette.NARRATOR_MODEL})
        self.assertEqual({c[1].replace("LOST", "WON") for c in narr}, {dette.narrator_prompt("gain")})
        verif = [c for c in api.calls if c[3] is dette.VERIFIER_SCHEMA]
        self.assertEqual({c[0] for c in verif}, {dette.VERIFIER_MODEL})

    def test_retry_once_on_bad_json(self):
        out, line = dette.evaluate(EV, call=FakeAPI(bad_json=1), n=1, calib={"versions": [dette.START_CALIB]}, seed=1, workers=1)
        self.assertEqual(out["ecart_dette"], 5.0)
        self.assertTrue(any(len(s["verificateur"]) == 2 for s in line["recits"]))

    def test_fails_after_two_bad_json(self):
        with self.assertRaises(dette.DetteError):
            dette.evaluate(EV, call=FakeAPI(bad_json=2), n=1, calib={"versions": [dette.START_CALIB]}, seed=1, workers=1)

    def test_shadow_and_resolution_append_only(self):
        with tempfile.TemporaryDirectory() as d, \
                mock.patch.object(dette, "LOG", os.path.join(d, "l.jsonl")), \
                mock.patch.object(dette, "ISSUES", os.path.join(d, "i.jsonl")), \
                mock.patch.object(dette, "FAILS", os.path.join(d, "f.jsonl")), \
                mock.patch.object(dette, "CALIB", os.path.join(d, "c.json")):
            from datetime import date
            ev = json.loads(json.dumps(EV))
            ev["filing_date"] = date.today().isoformat()
            ev["ctx"]["news"] = []
            evs = [ev]
            r = dette.run_shadow(evs, log=lambda *a: None, call=FakeAPI())
            self.assertEqual(r["evaluated"], 1)
            self.assertIn("score", ev["dette"])
            self.assertEqual(dette.run_shadow(evs, log=lambda *a: None, call=FakeAPI())["evaluated"], 0)  # never twice
            self.assertEqual(dette.resolve(evs, log=lambda *a: None), 0)  # outcome not known yet
            ev["outcome"] = {"r21": 0.05, "ab21": 0.03, "net21": 0.024, "entry_date": ev["filing_date"]}
            self.assertEqual(dette.resolve(evs, log=lambda *a: None), 0)  # measured with the old entry rule
            ev["outcome"]["rule"] = "1.2"
            self.assertEqual(dette.resolve(evs, log=lambda *a: None), 1)
            self.assertEqual(dette.resolve(evs, log=lambda *a: None), 0)
            i = dette.read_jsonl(dette.ISSUES)[0]
            self.assertEqual((i["issue"], i["rendement_indice"]), (1, 0.02))
            self.assertEqual(len(dette.read_jsonl(dette.LOG)), 1)


class Analysis(unittest.TestCase):
    def test_metrics(self):
        import dette_analyse as A
        self.assertEqual(A.auroc([0.1, 0.4, 0.35, 0.8], [0, 0, 1, 1]), 0.75)
        self.assertAlmostEqual(A.brier([1, 0], [1, 0]), 0)
        self.assertAlmostEqual(A.ece([0.75] * 4, [1, 1, 1, 0]), 0)
        self.assertAlmostEqual(A.ece([0.9] * 10, [1] * 5 + [0] * 5), 0.4)
        self.assertEqual(A.cohen_kappa(list("FFHH"), list("FFHH")), 1.0)
        self.assertAlmostEqual(A.cohen_kappa(list("FFHH"), list("FHFH")), 0.0)


if __name__ == "__main__":
    unittest.main()
