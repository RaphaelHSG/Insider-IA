"""The 63-session side test on Ridge trades (protocol v1.3)."""
import os
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from insider import research, sessions as S  # noqa: E402


def row(t, d, on=True, n21=None, n63=None):
    return {"t": t, "d": d, "sig": {"model": {"fixed": on}}, "net21": n21, "net63": n63}


class RidgeHold(unittest.TestCase):
    def test_one_position_per_company(self):
        s = S._all()
        i = s.index("2026-03-02")
        rows = [row("A", s[i]), row("A", s[i]), row("B", s[i], False), row("A", s[i + 62]), row("A", s[i + 63])]
        research.one_position(rows)
        self.assertEqual([r["pos"] for r in rows], [True, False, False, False, True])

    def test_both_holds_use_the_same_trades(self):
        z = research.ridge_hold([row("A", "2026-03-02", True, .1, .3), row("B", "2026-03-03", True, -.1, .1),
                                 row("C", "2026-03-04", True, .9, None), row("D", "2026-03-05", False, .5, .5)])
        self.assertEqual((z["signals"], z["known21"], z["n"]), (3, 3, 2))
        self.assertAlmostEqual(z["net21"]["mean"], 0)
        self.assertAlmostEqual(z["net63"]["mean"], .2)
        self.assertEqual(research.ridge_hold([row("A", "2026-03-02")])["n"], 0)

    def test_fill63_waits_for_the_exit_and_keeps_other_results(self):
        s = S._all()
        done = s.index("2026-06-30")
        old, new = s[done - 64], s[done - 63]  # entry 2 sessions after filing: the 63rd session is `done`, then the day after
        H = {"measure": S.MEASURE, "events": [{"t": "A", "d": old, "net21": .5}, {"t": "A", "d": new, "net21": .5}]}
        px = [{"date": d, "open": 100, "close": 100} for d in s[done - 100:done + 1]]
        up = [dict(p, close=110) for p in px]
        with mock.patch.object(research, "load_hist", return_value=H), mock.patch.object(research, "save_hist") as save, \
                mock.patch.object(S, "last_done", return_value=s[done]), \
                mock.patch.object(research, "yahoo_daily", side_effect=lambda t, r: px if t == "IWM" else up):
            research.fill63(log=lambda *a: None)
        self.assertEqual(save.call_count, 1)
        self.assertAlmostEqual(H["events"][0]["net63"], .1 - research.COST)
        self.assertNotIn("net63", H["events"][1])
        self.assertEqual(H["events"][0]["net21"], .5)


if __name__ == "__main__":
    unittest.main()
