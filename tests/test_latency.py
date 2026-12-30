import json
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import latency_test as lt  # noqa: E402

BUSY = datetime(2026, 12, 30, 22, 0, tzinfo=timezone.utc)  # 17:00 New York


class R:
    def __init__(self, d):
        self.d = d

    def raise_for_status(self):
        pass

    def json(self):
        return self.d


def test_snapshot_and_limits(monkeypatch, tmp_path, capsys):
    monkeypatch.setattr(lt, "OUT", tmp_path / "l.json")
    monkeypatch.setenv("SEC_API_KEY", "x")
    monkeypatch.setenv("FMP_API_KEY", "y")
    A, B = "0001104659-26-025379", "0001104659-26-025380"
    monkeypatch.setattr(lt.requests, "post", lambda *a, **k: R({"transactions": [
        {"accessionNo": A, "filedAt": "2026-12-30T16:40:00-05:00"}, {"accessionNo": B, "filedAt": "2026-12-30T16:58:00-05:00"}]}))
    monkeypatch.setattr(lt.requests, "get", lambda *a, **k: R([
        {"link": "https://www.sec.gov/Archives/edgar/data/1/000110465926025379/0001104659-26-025379-index.htm"}]))
    lt.main(BUSY)
    lt.main(datetime(2026, 12, 30, 12, 0, tzinfo=timezone.utc))  # 07:00 New York: no call
    snaps = json.loads(lt.OUT.read_text())["snapshots"]
    assert len(snaps) == 1 and snaps[0]["fmp"] == [A]
    lt.report()
    out = capsys.readouterr().out
    assert "median 2.0 min" in out and "0/1 of the filings less than 5" in out and "1/1 of the filings less than 30" in out


def test_error_keeps_going_without_details(monkeypatch, tmp_path):
    monkeypatch.setattr(lt, "OUT", tmp_path / "l.json")
    monkeypatch.setenv("SEC_API_KEY", "secret1")
    monkeypatch.setenv("FMP_API_KEY", "secret2")

    def boom(*a, **k):
        raise lt.requests.ConnectionError("url with secret2")
    monkeypatch.setattr(lt.requests, "get", boom)
    monkeypatch.setattr(lt.requests, "post", boom)
    lt.main(BUSY)
    assert "secret" not in lt.OUT.read_text() and "ConnectionError" in lt.OUT.read_text()


def test_accession_forms():
    assert lt.accession("/data/1/000110465926025379/x.xml") == "0001104659-26-025379"
    assert lt.accession(None) is None
