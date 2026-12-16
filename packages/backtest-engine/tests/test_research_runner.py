from decimal import Decimal as D

import pytest
from quantforge_strategy import Bar, OrderRequest, OrderType, OrderSide, TimeFrame
from quantforge_backtest.research import ResearchSession, ResearchRules, run_research_backtest


class ScriptedStrategy:
    def __init__(self, script):
        self.script = script
        self.warm = []
        self.signals = []
        self.positions = []

    def init(self, context):
        self.context = context

    def warmup_bar(self, bar):
        self.warm.append(bar.timestamp)

    def on_bar(self, bar, context):
        self.signals.append(bar.timestamp)
        for side in self.script.get(bar.timestamp, ""):
            context.submit_order(OrderRequest("X", OrderSide(side), OrderType.Market, 100))

    def on_order(self, order, context):
        pos = context.get_position("X")
        self.positions.append(pos.quantity if pos else 0)

    def finish(self):
        pass


def day(i, opening=10, close=10, volume=10000):
    bar = Bar("X", TimeFrame.D1, i, opening, 12, 8, close, volume) if opening else None
    return ResearchSession(str(i), "trading" if bar else "suspended", bar, 10, 11, 9, 100, D(".01"))


def run(strategy, days, cash=3000, slip="0", minimum="0.1"):
    rules = ResearchRules(D(cash), D(".0005"), D(minimum), D(".0005"), D(slip), D(".1"))
    return run_research_backtest(strategy, days, start_date="1", end_date="5", rules=rules)


@pytest.mark.parametrize("volume,opening,cash,reason", [
    (1000, 10, 900, "insufficient_cash"), (999, 10, 3000, "participation_limit"),
    (1000, 11, 3000, "price_limit"), (1000, None, 3000, "suspended"),
])
def test_reject(volume, opening, cash, reason):
    s = ScriptedStrategy({1: ["buy"]})
    result = run(s, [day(0), day(1, volume=volume), day(2, opening, volume=999999), day(3)], cash)
    assert s.warm == [0]
    assert s.positions == [0]
    assert (2 in s.signals) == bool(opening)
    assert not result.trades and result.orders[0]["reason"] == reason
    assert result.equity_curve[-1]["cash"] == cash


def test_inventory_fees_and_expiration():
    s = ScriptedStrategy({1: ["buy", "sell"], 2: ["sell"], 3: ["sell"], 4: ["buy"]})
    result = run(s, [day(1), day(2, 10.1, 12), day(3, 9), day(4, 10.1)])
    assert s.positions == [100, 100, 100, 0, 0]
    assert [o["reason"] for o in result.orders] == [
        None, "insufficient_available_shares", "price_limit", None, "outside_run_range"]
    assert result.orders[-1]["attemptDate"] is None
    assert result.orders[-1]["status"] == "expired"
    assert result.equity_curve[1]["positionValue"] == 1200
    buy, sell = result.trades
    assert buy["commission"] == sell["commission"] == sell["stampTax"] == D(".51")
    assert not buy["stampTax"]


def test_cap_and_slippage():
    s = ScriptedStrategy({1: ["buy", "buy"]})
    result = run(s, [day(1, volume=1000), day(2), day(3, None)], slip=".0001", minimum="5")
    assert result.orders[1]["reason"] == "participation_limit"
    assert result.trades[0]["price"] == D("10.01")
    assert result.trades[0]["commission"] == 5
    assert result.equity_curve[-1]["positionValue"] == 1000
    with pytest.raises(RuntimeError):
        s.context.submit_order(None)


def test_target_day_close_and_volume_cannot_change_opening_fill():
    def execute(close, volume):
        return run(ScriptedStrategy({1: ["buy"]}),
                   [day(1), day(2, close=close, volume=volume)])

    low, high = execute(9, 0), execute(11, 999999)
    assert low.orders == high.orders and low.trades == high.trades
    assert low.equity_curve[-1]["equity"] + 200 == high.equity_curve[-1]["equity"]


def test_adverse_slippage_beyond_limit():
    result = run(ScriptedStrategy({1: ["buy"]}), [day(1), day(2, 10.99)], slip=".01")
    assert result.orders[0]["reason"] == "price_limit"
    assert not result.trades


def test_sell_cannot_overdraw_cash():
    s = ScriptedStrategy({1: ["buy"], 2: ["sell"]})
    result = run(s, [day(1), day(2), day(3)], cash=2100, minimum="1100")
    assert result.orders[-1]["reason"] == "insufficient_cash"
    assert len(result.trades) == 1
    assert result.equity_curve[-1]["cash"] == 0
    assert s.positions == [100, 100]


def test_last_day_fill_is_valued_at_close():
    strategy = ScriptedStrategy({1: ["buy"]})
    result = run(strategy, [day(0), day(1), day(2, opening=10, close=12)])

    assert [(t["date"], t["price"], t["quantity"]) for t in result.trades] == [
        ("2", D("10"), 100)]
    assert result.equity_curve[-1] == {
        "date": "2", "cash": D("1999.50"), "positionValue": D("1200.00"),
        "equity": D("3199.50"),
    }
