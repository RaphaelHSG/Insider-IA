"""Tests for the 11 goals of the Research gauge. Run: python -m unittest discover tests"""
import os
import random
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from insider import criteres as C  # noqa: E402


def line(fini="2026-12-10T10:00:00+00:00", after=True, price="2026-12-04"):
    return {"decision_date": "2026-12-04", "fini_le": fini, "apres_coupure": after,
            "dossier": {"data": {"context": {"price": {"last_date": price}}}}}


def rows(n, good=True, seed=1):
    rng = random.Random(seed)
    out = []
    for _ in range(n):
        y = int(rng.random() < .5)
        p = min(.95, max(.05, (.65 if y else .35) + rng.gauss(0, .15)))
        out.append({"y": y, "p_gain": p if good else .5, "p_verbal": .5 if good else p})
    return out


PROOF = {"done": True, "date": "2027-01-01", "evidence": "link"}
ticked = lambda r: [c["n"] for c in r["goals"] if c["done"]]


class Gauge(unittest.TestCase):
    def test_all_ticked_is_100(self):
        r = C.evaluate([line()], rows(300), {str(i): PROOF for i in range(1, 12)}, min_results=200)
        self.assertEqual((r["done"], r["pct"]), (11, 100))
        self.assertEqual([s["done"] for s in r["stages"]], [5, 7, 11])

    def test_tick_without_evidence_does_not_count(self):
        r = C.evaluate([line()], [], {"8": {"done": True}, "9": {"done": True, "evidence": "x"}})
        self.assertEqual(ticked(r), [2])
        self.assertEqual(r["pct"], 9)

    def test_leak(self):
        self.assertEqual(C.no_leak([line(), line(fini="2027-02-01T10:00:00+00:00"), line(after=False), line(price="2026-12-08")]), (1, 4))
        self.assertNotIn(2, ticked(C.evaluate([line(after=False)], [], {"2": PROOF})))
        self.assertNotIn(2, ticked(C.evaluate([], [], {})))

    def test_measured_goals_wait_for_enough_results(self):
        self.assertEqual(ticked(C.evaluate([line()], rows(199), {}, min_results=200)), [2])
        self.assertEqual(ticked(C.evaluate([line()], rows(200), {}, min_results=200)), [2, 4, 5])
        self.assertEqual(ticked(C.evaluate([line()], rows(200, good=False), {}, min_results=200)), [2])


if __name__ == "__main__":
    unittest.main()
