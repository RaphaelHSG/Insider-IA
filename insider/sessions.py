"""US trading sessions and the one definition of entry and exit used everywhere (protocol v1.2).

Entry = the first US open that comes at least 30 minutes after Meridian scored the buy: the first price a reader of the
alert could really get. Exit = the close of the h-th session, the entry session counting as day 1. A price is only used
once its session is over: Yahoo's bar for the current day holds the live price, not the close."""
from bisect import bisect_left, bisect_right
from datetime import date, datetime, timedelta, timezone
from functools import lru_cache
from zoneinfo import ZoneInfo

NY = ZoneInfo("America/New_York")
MEASURE = "1.2"      # version of the entry/exit rule, stored next to every result measured with it
MARGIN_MIN = 30      # time needed to finish the run and send the alert
HISTORY_LAG = 2      # past buys have no scoring time: entry at the 2nd session after filing, the usual live delay
PATIENCE = 5         # sessions to wait for a bar Yahoo is missing before using the nearest one
CLOSED = {"2025-01-09"}  # exceptional closures (day of mourning)


def _easter(y):
    a, b, c = y % 19, y // 100, y % 100
    d, e, g = b // 4, b % 4, (8 * b + 13) // 25
    h = (19 * a + b - d - g + 15) % 30
    i, k = c // 4, c % 4
    m = (32 + 2 * e + 2 * i - h - k) % 7
    n = (a + 11 * h + 22 * m) // 451
    mo, dd = divmod(h + m - 7 * n + 114, 31)
    return date(y, mo, dd + 1)


def _holidays(y):
    def nth(m, wd, n):
        d = date(y, m, 1)
        return d + timedelta(days=(wd - d.weekday()) % 7 + 7 * (n - 1))

    def shift(d):  # Saturday -> Friday, Sunday -> Monday
        return d + timedelta(days={5: -1, 6: 1}.get(d.weekday(), 0))
    memorial = date(y, 5, 31) - timedelta(days=date(y, 5, 31).weekday())
    out = {nth(1, 0, 3), nth(2, 0, 3), _easter(y) - timedelta(days=2), memorial, shift(date(y, 7, 4)), nth(9, 0, 1),
           nth(11, 3, 4), shift(date(y, 12, 25))}
    if date(y, 1, 1).weekday() != 5:  # a Saturday New Year's Day is not moved to the Friday
        out.add(shift(date(y, 1, 1)))
    if y >= 2022:
        out.add(shift(date(y, 6, 19)))
    return {d.isoformat() for d in out}


@lru_cache(maxsize=1)
def _all():
    d, end, out = date(2021, 1, 1), date(datetime.now(timezone.utc).year + 2, 1, 1), []
    hol = set(CLOSED).union(*(_holidays(y) for y in range(d.year, end.year + 1)))
    while d < end:
        if d.weekday() < 5 and d.isoformat() not in hol:
            out.append(d.isoformat())
        d += timedelta(days=1)
    return out


def after(day, n=1):
    """The n-th session strictly after a date."""
    s = _all()
    return s[bisect_right(s, day) + n - 1]


def entry_day(scored_at):
    """First session whose 9:30 New York open is at least MARGIN_MIN minutes after scored_at (ISO, with time zone)."""
    t = (datetime.fromisoformat(scored_at) + timedelta(minutes=MARGIN_MIN)).astimezone(NY)
    s, day = _all(), t.date().isoformat()
    i = bisect_left(s, day)
    if s[i] == day and (t.hour, t.minute, t.second) > (9, 30, 0):
        i += 1
    return s[i]


def event_entry(ev):
    """Entry session of a live buy, or None while it has not been scored."""
    t = ev.get("scored_at") or ev.get("collected_at")
    return entry_day(t) if t else None


def last_done(now=None):
    """Last session that is over (16:15 New York, so that the closing auction is in the price)."""
    t = (now or datetime.now(timezone.utc)).astimezone(NY)
    s, day = _all(), t.date().isoformat()
    i = bisect_left(s, day)
    return s[i] if s[i] == day and (t.hour, t.minute) >= (16, 15) else s[i - 1]


def common(px, bench):
    """The stock's bars on days when the benchmark also has one, so that both are always measured on the same days."""
    return [p for p in px if p["date"] in bench]


def window(px, day, h, done):
    """(entry bar, exit bar) for an entry on session `day` held h sessions, or None if not known yet.
    px: bars sorted by date (see common). done: last session that is over. A day missing from the price source does not
    shift the count: after PATIENCE sessions the next bar is used for the entry, the previous one for the exit."""
    s = _all()
    i = bisect_left(s, day)
    out = s[i + h - 1]
    if out > done:
        return None
    ds = [p["date"] for p in px]
    a, b = bisect_left(ds, day), bisect_right(ds, out) - 1
    if a >= len(ds) or b < a:
        return None
    late = lambda d: s[bisect_left(s, d) + PATIENCE] <= done
    if (ds[a] != day and not late(day)) or (ds[b] != out and not late(out)):
        return None
    return px[a], px[b]
