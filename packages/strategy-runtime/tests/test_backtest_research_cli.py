import json
import subprocess
import sys
from hashlib import sha256

import pytest


def fixture_bytes():
    rows = []
    closes = [10, 10, 9.9, 9.8, 9.95, 10.2, 9.8, 9.7, 9.8]
    for i, day in enumerate([1, 2, 3, 4, 7, 8, 9, 10, 11]):
        opening = {6: 9.9, 8: 9.8}.get(i, 10)
        rows.append(dict(
            date=f"2026-12-{day:02d}", status="trading", evidenceRef=f"fixture-{day}",
            previousClose=closes[i-1] if i else 10, upperLimit=11, lowerLimit=9,
            lotSize=100, priceTick=0.01, corporateAction="none",
            bar=dict(open=opening, high=10.3, low=9.6, close=closes[i],
                     volumeShares=1000, turnoverYuan=10000),
        ))
    return json.dumps(dict(
        schemaVersion=1, symbol="600519.SH", exchange="SH", benchmark="000300.SH",
        source="fixture", adjustment="raw", sessions=rows,
        benchmarkBars=[dict(date=row["date"], close=100) for row in rows[4:]],
    ), separators=(",", ":")).encode()


@pytest.fixture
def request_data(tmp_path):
    path = tmp_path / "snapshot.json"
    raw = fixture_bytes()
    path.write_bytes(raw)
    run = dict(
        strategyId="dual_ma", strategyVersion="0.1.0", configHash="a"*64,
        params=dict(short_period=2, long_period=3), timeframe="1d",
        startDate="2026-12-07", endDate="2026-12-11", warmupStartDate="2026-12-01",
        symbol="600519.SH", exchange="SH", benchmark="000300.SH", dataSource="fixture",
        adjustment="raw", initialCash=1200, commissionRate=0.00025, minCommission=5,
        stampTaxRate=0.0005, slippageRate=0, participationRate=0.1,
        executionRulesVersion="cn-equity-daily-v1", snapshotId=sha256(raw).hexdigest(),
    )
    return dict(command="backtestResearch", runInput=run, snapshotPath=str(path))


def invoke(data):
    proc = subprocess.run([sys.executable, "-m", "quantforge_strategy"], input=json.dumps(data),
                          encoding="utf-8", capture_output=True, check=True)
    return [json.loads(line) for line in proc.stdout.splitlines()]


def test_golden(request_data):
    events = invoke(request_data)
    assert events[-1]["event"] == "result", events
    assert [e["percent"] for e in events[:-1]] == [20, 40, 60, 80, 100]
    assert events == invoke(request_data)
    result = events[-1]["data"]
    assert [p["date"] for p in result["benchmarkCurve"]] == [p["date"] for p in result["equityCurve"]]
    assert [(o["submittedDate"], o["attemptDate"], o["status"]) for o in result["orders"]] == [
        ("2026-12-08", "2026-12-09", "filled"), ("2026-12-10", "2026-12-11", "filled")]
    buy, sell = result["trades"]
    assert [(t["side"], t["quantity"], t["date"]) for t in result["trades"]] == [
        ("buy", 100, "2026-12-09"), ("sell", 100, "2026-12-11")]
    assert buy["price"] * 100 + buy["totalFees"] == 995
    assert sell["price"] * 100 - sell["totalFees"] == pytest.approx(974.51)
    for t in result["trades"]:
        assert t["commission"] + t["stampTax"] == pytest.approx(t["totalFees"])
    assert result["equityCurve"][-1]["cash"] == result["metrics"]["finalEquity"] == 1179.51
    assert result["metrics"]["tradeWinRate"] == 0
    assert result["metrics"]["totalFees"] == 10.49
    with open(request_data["snapshotPath"], "ab") as f:
        f.write(b" ")
    error, = invoke(request_data)
    assert error["event"] == "error"
    assert error["error"]["code"] == "SNAPSHOT_HASH_MISMATCH"


@pytest.mark.parametrize("field,value,code", [
    ("strategyVersion", "unknown", "STRATEGY_VERSION_MISMATCH"),
    ("executionRulesVersion", "unknown", "UNSUPPORTED_EXECUTION_RULES"),
    ("warmupStartDate", "2026-12-03", "INVALID_RUN_INPUT"),
    ("symbol", "other", "INVALID_RUN_INPUT"),
    ("commissionRate", float("inf"), "INVALID_RUN_INPUT"),
    ("initialCash", 1200.005, "INVALID_RUN_INPUT"),
    ("participationRate", 0, "INVALID_RUN_INPUT"),
])
def test_invalid(request_data, field, value, code):
    from quantforge_strategy.commands.backtest_research import run_backtest_research
    request_data["runInput"][field] = value
    assert run_backtest_research(request_data)["error"]["code"] == code


def test_weekend_boundaries(request_data):
    from quantforge_strategy.commands.backtest_research import run_backtest_research

    request_data["runInput"].update(startDate="2026-12-05", endDate="2026-12-13")
    result = run_backtest_research(request_data)
    curve = result["data"]["equityCurve"]
    assert [p["date"] for p in curve] == [f"2026-12-{d:02d}" for d in range(7, 12)]
    assert curve[-1]["equity"] == 1179.51


@pytest.mark.parametrize("array", ["sessions", "benchmarkBars"])
@pytest.mark.parametrize("index", [-1, -3])
def test_mismatched_dates(request_data, array, index):
    from quantforge_strategy.commands.backtest_research import run_backtest_research

    doc = json.loads(fixture_bytes())
    doc[array].pop(index)
    raw = json.dumps(doc).encode()
    with open(request_data["snapshotPath"], "wb") as f:
        f.write(raw)
    request_data["runInput"]["snapshotId"] = sha256(raw).hexdigest()
    assert run_backtest_research(request_data)["error"]["code"] == "INVALID_RUN_INPUT"
