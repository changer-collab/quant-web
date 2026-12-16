
def sample_snapshot_bytes():
    import json

    session = {
        "date": "2026-12-07",
        "status": "trading",
        "bar": {"open": 10, "high": 10, "low": 10, "close": 10,
                "volumeShares": 1000, "turnoverYuan": 10000},
        "previousClose": 10,
        "upperLimit": 11,
        "lowerLimit": 9,
        "lotSize": 100,
        "priceTick": 0.01,
        "corporateAction": "none",
        "evidenceRef": "fixture-2026-12-07",
    }
    document = {
        "schemaVersion": 1, "symbol": "600519.SH", "exchange": "SH",
        "benchmark": "000300.SH", "source": "fixture", "adjustment": "raw",
        "sessions": [session], "benchmarkBars": [{"date": session["date"], "close": 100}],
    }
    return json.dumps(document, separators=(",", ":")).encode("utf-8")

def test_snapshot_hash_matches_raw_bytes(tmp_path):
    from hashlib import sha256
    import pytest
    from quantforge_data.research_snapshot import SnapshotError, read_research_snapshot

    raw = sample_snapshot_bytes()
    path = tmp_path / "snapshot.json"
    path.write_bytes(raw)
    fingerprint = sha256(raw).hexdigest()
    assert read_research_snapshot(path, fingerprint)["symbol"] == "600519.SH"
    path.write_bytes(raw + b"\n")
    with pytest.raises(SnapshotError, match="SNAPSHOT_HASH_MISMATCH"):
        read_research_snapshot(path, fingerprint)

    path.unlink()
    with pytest.raises(SnapshotError, match="SNAPSHOT_UNAVAILABLE"):
        read_research_snapshot(path, fingerprint)


def test_invalid_snapshot(tmp_path):
    import json
    from hashlib import sha256
    import pytest
    from quantforge_data.research_snapshot import SnapshotError, read_research_snapshot

    sample = json.loads(sample_snapshot_bytes())
    row = sample["sessions"][0]
    for change in [
        {"schemaVersion": 2}, {"sessions": []}, {"sessions": [row, row]},
        {"sessions": [dict(row, status="suspended")]},
        {"sessions": [dict(row, bar=None)]},
        {"sessions": [dict(row, bar=dict(row["bar"], volumeShares=1000.5))]},
        {"sessions": [dict(row, previousClose=float("inf"))]},
        {"sessions": [dict(row, corporateAction="unknown")]},
        {"benchmarkBars": sample["benchmarkBars"] * 2},
    ]:
        raw = json.dumps(sample | change).encode()
        path = tmp_path / "snapshot.json"
        path.write_bytes(raw)
        with pytest.raises(SnapshotError, match="SNAPSHOT_INVALID"):
            read_research_snapshot(path, sha256(raw).hexdigest())
