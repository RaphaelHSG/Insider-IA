"""Entry and exit rule of protocol v1.2 (insider/sessions.py) and how the pipeline applies it."""
import os
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from insider import outcomes, research, sessions as S  # noqa: E402

UTC = timezone.utc


def bars(days, base=100.0, step=1.0):
    return [{"date": d, "open": base + i * step, "close": base + i * step + 0.5, "raw_close": base, "volume": 1}
            for i, d in enumerate(days)]


def days(start, n):
    s = S._all()
    i = s.index(start)
    return s[i:i + n]


class Calendar(unittest.TestCase):
    def test_holidays(self):
        a = set(S._all())
        for d in ("2024-03-29", "2025-01-09", "2025-04-18", "2026-07-03", "2026-11-26", "2026-12-25", "2027-06-18", "2022-12-26"):
            self.assertNotIn(d, a)
        for d in ("2021-06-18", "2021-12-31", "2026-11-27", "2026-12-24", "2026-12-28"):
            self.assertIn(d, a)

    def test_entry_is_the_first_reachable_open(self):
        self.assertEqual(S.entry_day("2026-12-03T00:15:55+00:00"), "2026-12-03")  # UMAC, evening of Dec 2 in New York
        self.assertEqual(S.entry_day("2026-12-05T00:20:25+00:00"), "2026-12-07")  # FIVN, Friday evening -> Monday
        self.assertEqual(S.entry_day("2026-12-11T00:41:33+00:00"), "2026-12-11")  # CTRN
        self.assertEqual(S.entry_day("2026-12-10T14:00:00+00:00"), "2026-12-10")  # exactly 30 min before the open
        self.assertEqual(S.entry_day("2026-12-10T14:00:01+00:00"), "2026-12-11")
        self.assertEqual(S.entry_day("2026-07-08T13:00:00+00:00"), "2026-07-08")  # summer time: open at 13:30 UTC
        self.assertEqual(S.entry_day("2026-12-24T20:00:00+00:00"), "2026-12-28")  # over Christmas

    def test_session_counts_only_once_over(self):
        self.assertEqual(S.last_done(datetime(2026, 12, 23, 20, 59, tzinfo=UTC)), "2026-12-22")
        self.assertEqual(S.last_done(datetime(2026, 12, 23, 21, 15, tzinfo=UTC)), "2026-12-23")
        self.assertEqual(S.last_done(datetime(2026, 12, 27, 12, 0, tzinfo=UTC)), "2026-12-24")


class Window(unittest.TestCase):
    def test_exit_waits_for_the_close(self):
        ds = days("2026-12-03", 5)
        self.assertIsNone(S.window(bars(ds), ds[0], 5, ds[3]))
        e, x = S.window(bars(ds), ds[0], 5, ds[4])
        self.assertEqual((e["date"], x["date"]), (ds[0], ds[4]))

    def test_missing_day_does_not_shift_the_count(self):
        ds = days("2026-12-17", 12)
        px = [b for b in bars(ds) if b["date"] != ds[3]]
        self.assertEqual(S.window(px, ds[0], 5, ds[11])[1]["date"], ds[4])
        self.assertIsNone(S.window(px, ds[0], 4, ds[5]))  # the exit day itself is missing: wait
        self.assertEqual(S.window(px, ds[0], 4, ds[8])[1]["date"], ds[2])  # then the last close before it
        self.assertEqual(S.window(px, ds[3], 3, ds[8])[0]["date"], ds[4])  # missing entry day: the next open


class Outcomes(unittest.TestCase):
    def run_it(self, ev, now, ds):
        px = {"AAA": bars(ds), "IWM": bars(ds, 200, 0)}
        with mock.patch.object(outcomes, "yahoo_daily", lambda t, *a: px[t]):
            outcomes.update_outcomes([ev], log=lambda *a: None, now=now)

    def test_old_result_kept_aside_and_measured_again(self):
        ds = days("2026-12-01", 8)
        old = {"entry_date": "2026-12-02", "entry_open": 1.0, "r5": .1, "ab5": .1, "net5": .094}
        ev = {"ticker": "AAA", "in_universe": True, "filing_date": "2026-12-01", "scored_at": "2026-12-03T00:15:55+00:00", "outcome": dict(old)}
        self.run_it(ev, datetime(2026, 12, 9, 18, tzinfo=UTC), ds)  # during the 5th day: no result yet
        self.assertEqual(ev["outcome_v1_1"], old)
        self.assertEqual(ev["outcome"], {"rule": "1.2", "entry_day": "2026-12-03", "entry_date": "2026-12-03", "entry_open": 102.0})
        self.run_it(ev, datetime(2026, 12, 9, 22, tzinfo=UTC), ds)
        self.assertAlmostEqual(ev["outcome"]["r5"], 106.5 / 102 - 1, 5)
        ev["scored_at"] = "2026-12-04T00:15:00+00:00"  # scored again
        self.run_it(ev, datetime(2026, 12, 9, 22, tzinfo=UTC), ds)
        self.assertEqual(ev["outcome"]["entry_date"], "2026-12-04")
        self.assertNotIn("r5", ev["outcome"])
        self.assertEqual(ev["outcome_v1_1"], old)

    def test_not_scored_not_measured(self):
        ev = {"ticker": "AAA", "in_universe": True, "filing_date": "2026-12-01"}
        self.run_it(ev, datetime(2026, 12, 9, 22, tzinfo=UTC), days("2026-12-01", 8))
        self.assertEqual(ev["outcome"], {})


class Remeasure(unittest.TestCase):
    def test_switches_all_at_once(self):
        ds = days("2026-01-05", 40)
        px = {"AAA": bars(ds), "BBB": bars(ds), "IWM": bars(ds, 200, 0), "GONE": []}
        ev = lambda t: {"t": t, "d": ds[2], "net5": 9, "net21": 9}
        with tempfile.TemporaryDirectory() as d, mock.patch.object(research, "HIST", os.path.join(d, "h.json")), \
                mock.patch.object(research, "yahoo_daily", lambda t, *a: px[t]):
            research.save_hist({"done": {}, "events": [ev("AAA"), ev("BBB"), ev("GONE")]})
            go = lambda n: (research.remeasure(lambda *a: None, n=n), research.load_hist())[1]
            H = go(1)
            self.assertEqual([r["net21"] for r in H["events"]], [9, 9, 9])
            for _ in range(3):
                H = go(10)
            self.assertEqual(H["measure"], "1.2")
            a, b, g = H["events"]
            self.assertAlmostEqual(a["net5"], (108.5 / 104 - 1) - (200.5 / 200 - 1) - 0.006, 5)  # entry at the 2nd session after filing
            self.assertEqual(a["net21"], b["net21"])
            self.assertIsNone(g["net21"])
            self.assertNotIn("m21", a)


if __name__ == "__main__":
    unittest.main()
