"""从已校验的快照装配单标的日线回测。"""

import json
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from math import isfinite

from quantforge_backtest import __version__
from quantforge_backtest.research import ResearchRules, ResearchSession, run_research_backtest
from quantforge_backtest.research_metrics import build_research_metrics
from quantforge_data.research_snapshot import SnapshotError, read_research_snapshot
from quantforge_strategy import Bar, TimeFrame

from .backtest import _build_strategy


def _error(code, message):
    return {"ok": False, "error": {"code": code, "message": message}}


def _require(ok):
    if not ok:
        raise ValueError()


def _rules(run):
    def number(key):
        value = run[key]
        _require(type(value) in (float, int) and isfinite(value) and value >= 0)
        return Decimal(str(value))

    rules = ResearchRules(number("initialCash"), number("commissionRate"), number("minCommission"),
                          number("stampTaxRate"), number("slippageRate"), number("participationRate"))
    _require(rules.initial_cash > 0 and rules.slippage_rate < 1 and 0 < rules.participation_rate <= 1)
    _require(rules.initial_cash == rules.initial_cash.quantize(Decimal(".01")))
    _require(rules.commission_rate <= 1 and rules.stamp_tax_rate <= 1)
    return rules


def _session(symbol, row):
    bar = None
    if data := row["bar"]:
        local = datetime.fromisoformat(row["date"]).replace(tzinfo=timezone(timedelta(hours=8)))
        bar = Bar(symbol, TimeFrame.D1, int(local.timestamp() * 1000),
                  float(data["open"]), float(data["high"]), float(data["low"]),
                  float(data["close"]), data["volumeShares"])
    return ResearchSession(row["date"], row["status"], bar, row.get("previousClose"),
                           row.get("upperLimit"), row.get("lowerLimit"), row.get("lotSize"),
                           row.get("priceTick"))


def _sessions(run, snapshot, long_period):
    for key in ("symbol", "exchange", "benchmark", "adjustment"):
        _require(snapshot[key] == run[key])
    _require(run["dataSource"] == snapshot["source"])
    warm, start, end = run["warmupStartDate"], run["startDate"], run["endDate"]
    _require(all(date.fromisoformat(d).isoformat() == d for d in (warm, start, end)))
    rows = snapshot["sessions"]
    _require(warm <= start <= end and any(row["date"] == warm for row in rows))
    sessions = [_session(run["symbol"], r) for r in rows if warm <= r["date"] <= end]
    _require(sum(s.bar is not None for s in sessions if s.date < start) >= long_period)
    _require(any(s.bar for s in sessions if s.date >= start))
    closes = {r["date"]: r["close"] for r in snapshot["benchmarkBars"]}
    _require({s.date for s in sessions if s.date >= start} == {d for d in closes if start <= d <= end})
    return sessions, closes


def run_backtest_research(params, emit=None):
    try:
        run = params["runInput"]
        if run["executionRulesVersion"] != "cn-equity-daily-v1":
            return _error("UNSUPPORTED_EXECUTION_RULES", "不支持该撮合规则版本")
        _require(run["timeframe"] == "1d" and run["adjustment"] == "raw")
        _require(isinstance(run["configHash"], str) and run["configHash"])
        periods = run["params"]
        short, long = periods["short_period"], periods["long_period"]
        _require(type(short) is int and type(long) is int and 0 < short < long)
        _require(set(periods) == {"short_period", "long_period"})
        if run["strategyId"] != "dual_ma":
            return _error("STRATEGY_VERSION_MISMATCH", "不支持该研究策略")
        strategy = _build_strategy(run["strategyId"], periods)
        if strategy.meta.version != run["strategyVersion"]:
            return _error("STRATEGY_VERSION_MISMATCH", "注册策略版本不匹配")
        rules = _rules(run)
        snapshot = read_research_snapshot(params["snapshotPath"], run["snapshotId"])
        sessions, closes = _sessions(run, snapshot, long)
    except SnapshotError as error:
        return _error(error.code, str(error))
    except (KeyError, TypeError, ValueError, ArithmeticError):
        return _error("INVALID_RUN_INPUT", "运行参数、快照身份或覆盖区间无效")

    percent = 0

    def progress(completed, total):
        nonlocal percent
        current = completed * 100 // total
        if emit and current > percent:
            percent = current
            emit("progress", {"percent": percent, "message": f"已回放 {completed}/{total} 个交易日"})

    try:
        execution = run_research_backtest(strategy, sessions, start_date=run["startDate"],
                                          end_date=run["endDate"], rules=rules, on_progress=progress)
        metrics, benchmark = build_research_metrics(rules.initial_cash, execution.equity_curve,
                                                     execution.trades, closes)
        result = dict(engineVersion=__version__, metrics=metrics, benchmarkCurve=benchmark,
                      equityCurve=execution.equity_curve, orders=execution.orders, trades=execution.trades)
        data = json.loads(json.dumps(result, default=float, allow_nan=False))
    except (ValueError, ArithmeticError):
        return _error("INVALID_BACKTEST_RESULT", "回测结果包含无效数值")
    return {"ok": True, "data": data}
