import pytest
from quantforge_backtest.research_metrics import build_research_metrics, sell_order_pnls


def test_fifo():
    trades = [
        dict(side=side, quantity=qty, price=price, totalFees=fees)
        for side, qty, price, fees in [
            ("buy", 100, 10, 5), ("buy", 100, 11, 5),
            ("sell", 150, 12, 6), ("sell", 50, 10, 4),
        ]
    ]
    assert sell_order_pnls(trades) == [236.5, -56.5]
    metrics, _ = build_research_metrics(3000, [dict(date="a", equity=3180)], trades, {"a": 100})
    assert metrics["tradeWinRate"] == 0.5
    assert metrics["closedTradeCount"] == 2
    assert metrics["totalFees"] == 20
    assert metrics["annualizedReturn"] is None


def test_daily_metrics():
    curve = [dict(date=d, equity=e) for d, e in zip("abc", [2000, 1900, 2100])]
    metrics, benchmark = build_research_metrics(2000, curve, [], dict(zip("abc", [100, 95, 105])))
    assert metrics["tradeWinRate"] is None
    assert metrics["totalTrades"] == 0
    assert metrics["totalReturn"] == metrics["benchmarkReturn"] == metrics["maxDrawdown"] == 0.05
    assert metrics["annualizedReturn"] == pytest.approx(1.05 ** 126 - 1)
    assert [p["equity"] for p in benchmark] == [2000, 1900, 2100]


def test_fifo_uses_settled_amount_before_partial_allocation():
    trades = [
        dict(side="buy", quantity=200, price=10.00002, totalFees=0),
        dict(side="sell", quantity=100, price=10.00004, totalFees=0),
        dict(side="sell", quantity=100, price=9.99995, totalFees=0),
    ]
    assert sell_order_pnls(trades) == [0, 0]
