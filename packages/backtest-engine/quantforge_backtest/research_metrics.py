"""研究报告日频指标与 FIFO 平仓统计。"""

from collections import deque
from decimal import Decimal

from .research import settled_notional


def sell_order_pnls(trades):
    lots = deque()
    profits = []
    for trade in trades:
        quantity = trade["quantity"]
        amount = settled_notional(trade["price"], quantity)
        fee = Decimal(str(trade["totalFees"]))
        if trade["side"] == "buy":
            lots.append((quantity, amount + fee))
            continue
        pnl = amount - fee
        while quantity:
            shares, cost = lots.popleft()
            matched = min(shares, quantity)
            allocated = cost * matched / shares
            pnl -= allocated
            if matched < shares:
                lots.appendleft((shares - matched, cost - allocated))
            quantity -= matched
        profits.append(pnl)
    return profits


def build_research_metrics(initial_cash, equity_curve, trades, benchmark_closes):
    initial = peak = Decimal(str(initial_cash))
    drawdown = Decimal(0)
    benchmark = []
    base = Decimal(str(benchmark_closes[equity_curve[0]["date"]]))
    for point in equity_curve:
        equity = Decimal(str(point["equity"]))
        peak = max(peak, equity)
        drawdown = max(drawdown, (peak - equity) / peak)
        day = point["date"]
        close = Decimal(str(benchmark_closes[day]))
        benchmark.append(dict(date=day, close=float(close), equity=float(initial * close / base)))

    periods = len(equity_curve) - 1
    ratio = equity / initial
    profits = sell_order_pnls(trades)
    return {
        "initialCash": float(initial),
        "finalEquity": float(equity),
        "totalReturn": float(ratio - 1),
        "annualizedReturn": float(ratio ** (Decimal(252) / periods) - 1) if periods else None,
        "maxDrawdown": float(drawdown),
        "tradeWinRate": sum(p > 0 for p in profits) / len(profits) if profits else None,
        "closedTradeCount": len(profits),
        "totalTrades": len(trades),
        "totalFees": float(sum(Decimal(str(t["totalFees"])) for t in trades)),
        "benchmarkReturn": float(close / base - 1),
        "annualizationPeriods": 252,
    }, benchmark
