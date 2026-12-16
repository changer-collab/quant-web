# QuantForge 首版研究回测引擎实施计划

> **供实施 Agent 使用。** 使用 superpowers:subagent-driven-development 或 superpowers:executing-plans 逐项实施。每项完成后记录对应验证结果。

**目标**　在已验收的 A 股单标的日线快照上执行 `dual_ma`，返回可人工对账的订单、成交、费用、净值、基准和指标。

**架构**　`backtestResearch` 从服务端接收 `RunInput` 和快照文件路径。`data-client` 校验并解析不可变快照，CLI 装配策略与运行规则，`backtest-engine` 接收内存日线和交易日序列。原 `backtest` 命令继续服务独立调用者。

**技术栈**　Python 3.11+、`decimal`、`hashlib`、`json`、pytest、现有 NDJSON CLI。

## 约束与接口

- 本计划覆盖[已确认设计](../specs/2026-12-16-research-release-design.md)阶段 3 的 Python 路径。阶段 2 提供快照和 `RunInput`。阶段 3 主计划负责 API、Worker、SSE 和报告事务，阶段 4 处理 Obsidian。
- 定价使用快照原始价格。日历、数据覆盖和市场状态由阶段 2 预检，Python 检查解析、内容身份和执行约束，回放过程只消费已解析快照。
- 入口请求为 `{command:"backtestResearch",runInput,snapshotPath}`。`runInput` 字段为 `strategyId,strategyVersion,configHash,params,symbol,exchange,timeframe,startDate,endDate,warmupStartDate,initialCash,commissionRate,minCommission,stampTaxRate,slippageRate,participationRate,executionRulesVersion,benchmark,dataSource,adjustment,snapshotId`。首版固定 `timeframe="1d"`、`adjustment="raw"`、`executionRulesVersion="cn-equity-daily-v1"`。日期为上海交易日的 `YYYY-MM-DD`，起止日均包含。标的是 `600519.SH` 之类的带交易所代码。金额单位元，成交量单位股，比例用小数。
- 快照对象为 `{schemaVersion:1,symbol,exchange,benchmark,source,adjustment:"raw",sessions,benchmarkBars}`。交易日项为 `{date,status,bar,previousClose,upperLimit,lowerLimit,lotSize,priceTick,corporateAction,evidenceRef}`。`status` 是 `trading` 或 `suspended`，`bar` 为 `{open,high,low,close,volumeShares,turnoverYuan}` 或停牌日的 `null`。`corporateAction` 是 `none`、`present` 或 `unknown`。基准数组元素为 `{date,close}`。
- CLI 返回一条终态 `result` 或 `error`。进度针对正式区间已处理的交易日，成功结果传给 API 映射报告，合并后者已保存的 `RunInput`。CLI 不生成运行 ID、任务 ID 或报告 ID。

## 文件分工

| 文件                                                                                                                                                                                                   | 职责                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------- |
| `packages/data-client/quantforge_data/research_snapshot.py`、`packages/data-client/tests/test_research_snapshot.py`                                                                                    | 快照读取、SHA-256 和资料结构，提供装配所需数据。     |
| `packages/strategy-runtime/quantforge_strategy/cli.py`、`packages/strategy-runtime/quantforge_strategy/commands/backtest_research.py`、`packages/strategy-runtime/tests/test_backtest_research_cli.py` | CLI 注册、身份核对、策略装配、报告字段和端到端验证。 |
| `packages/strategies/quantforge_strategies/combined/dual_ma.py`、`packages/strategies/tests/test_dual_ma.py`                                                                                           | 暖机与正式信号共享指标序列，交易判断从实际持仓读取。 |
| `packages/strategy-runtime/quantforge_strategy/types.py`                                                                                                                                               | 给 `on_order` 添加 `Expired` 订单终态。              |
| `packages/backtest-engine/quantforge_backtest/research.py`、`packages/backtest-engine/tests/test_research_runner.py`                                                                                   | 首版日线回放、撮合、订单终态与账本。                 |
| `packages/backtest-engine/quantforge_backtest/research_metrics.py`、`packages/backtest-engine/tests/test_research_metrics.py`                                                                          | 日频指标、FIFO 净盈亏和基准净值。                    |

## 3.1 读取快照和核对运行身份

- [ ] 在 `test_research_snapshot.py` 用 `tmp_path` 写 UTF-8 JSON 字节。原文件可读，追加一个换行后按原摘要读取触发 `SNAPSHOT_HASH_MISMATCH`，文件被删除触发 `SNAPSHOT_UNAVAILABLE`。补错版本、无交易日、有重复交易日、停牌携带行情、非停牌无行情和非有限数值用例。运行 `python -m pytest packages/data-client/tests/test_research_snapshot.py -q`，首次失败应为新入口尚未实现。

```python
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
```

- [ ] 在 `research_snapshot.py` 实现 `read_research_snapshot(path: str | Path, expected_sha256: str) -> dict[str, Any]`。先读文件字节并按 SHA-256 核对，使用 `json.loads(raw.decode("utf-8"), parse_float=Decimal, parse_constant=reject_constant)`。`reject_constant(value)` 抛出 `ValueError`，拒绝 NaN 和 Infinity。`SnapshotError` 保存 `code`，错误消息包含错误码及简短描述。解析失败或结构不满足下列条件时返回 `SNAPSHOT_INVALID`。

  - 快照版本为 1，有身份、复权口径、交易日与基准数组。交易日和基准日期经 `date.fromisoformat` 解析后回写一致，按日期严格递增。
  - `trading` 行有合法正数 OHLC、非负股数和成交额、正数前收与价格步长、正整数交易单位，限价之间可容纳开盘价。`suspended` 行的 `bar` 为 `null`。每行证据引用非空，`corporateAction` 为 `none`。
  - 基准收盘严格为正。文件错误输出部分仅含受控提示，可定位缺失快照的 ID。

- [ ] 在 CLI 装配处核对 `symbol`、`exchange`、`benchmark`、`dataSource/source` 和 `adjustment` 相等。核对 `warmupStartDate <= startDate <= endDate`，快照覆盖暖机和正式区间，正式区间至少有一条可用行情。正式日期以快照交易日与输入区间的交集为准，基准在每个正式交易日有收盘点。以实际有效 K 线计暖机长度，`dual_ma` 至少需要 `long_period` 条。校验 `strategyId="dual_ma"` 和注册策略版本相同，策略参数使用 `short_period`、`long_period`，两者为正整数且短周期小于长周期。校验初始资金大于零、金额和费率有限，费用非负、滑点小于 1，参与率属于 `(0, 1]`。无效输入返回 `INVALID_RUN_INPUT`。策略或规则版本无法执行时返回 `STRATEGY_VERSION_MISMATCH` 或 `UNSUPPORTED_EXECUTION_RULES`。
- [ ] 运行 `python -m pytest packages/data-client/tests -q`，新快照和既有 SQLite 查询测试均通过。

## 3.2 日线回放、资金与订单终态

- [ ] 在 `test_research_runner.py` 定义测试策略 `ScriptedStrategy`，暖机保存收到的 K 线日期，`on_bar` 按用例提交订单，`on_order` 收集终态和回调时仓位。表中买入默认提交 100 股，参与率为 0.1，交易单位为 100 股，金额断言用 `Decimal` 或 `pytest.approx`。

  | 用例             | 输入变化                                                                           | 核对                                                                                       |
  | ---------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
  | 现金不足         | 900 元初始资金，下一日开盘 10 元，100 股                                           | `insufficient_cash`，现金仍为 900 元。                                                     |
  | 按开盘成交       | 开盘 10、收盘 12，卖出方向测试用相反价格变化                                       | 成交价来自开盘与滑点，权益使用当日收盘。                                                   |
  | 前一有效日量限制 | 前一有效日 999 股，开盘日量 999999 股                                              | 上限为 0 股，`participation_limit`。仅改变目标日收盘或成交量，开盘订单和成交不变。         |
  | 首日及停牌       | 暖机末根为有效成交日。买单目标开盘停牌，后日复牌                                   | 订单当日 `suspended` 终结，复牌时该单无成交。指定停牌日无信号，估值沿用前收。              |
  | 限价与步长       | 买入开盘恰为涨停或卖出开盘恰为跌停。另测 10 元买入以 0.0001 滑点在 0.01 步长上成交 | 方向受阻为 `price_limit`。正常买入成交为 10.01 元。                                        |
  | 费用舍入         | 成交额 1010 元，佣金率 0.0005，最低佣金 0.10 元，卖出印花税率 0.0005               | 买入佣金 0.51 元，印花税为零。卖出两项各 0.51 元。另测最低佣金为 5 元时，每笔佣金为 5 元。 |
  | T+1              | 同一开盘先处理买单，随后处理事先提交的卖单                                         | 新买入数量仍锁定，卖单 `insufficient_available_shares`。下一个交易日同等卖单可成交。       |
  | 区间边界         | 暖机期间产生均线穿越，末日收盘又提交订单                                           | 正式首日以初始空仓开始。末日订单 `expired` 且没有成交。                                    |

- [ ] 运行 `python -m pytest packages/backtest-engine/tests/test_research_runner.py -q`。首轮失败应为 `run_research_backtest` 尚未实现。
- [ ] 在 `research.py` 定义 `ResearchSession`、`ResearchRules` 和 `ResearchExecution` 数据类。`ResearchSession` 存 `date,status,bar,previous_close,upper_limit,lower_limit,lot_size,price_tick`，`bar` 使用现有 `Bar`。`ResearchRules` 持有 `initial_cash,commission_rate,min_commission,stamp_tax_rate,slippage_rate,participation_rate`。`ResearchExecution` 持有 `equity_curve,orders,trades`。实现 `run_research_backtest(strategy, sessions, *, start_date, end_date, rules, on_progress=None) -> ResearchExecution`，循环保持按日顺序，订单 ID 和成交 ID 按运行内顺序递增。

  ```python
  # research.py 中的价格和日量计算，输入价格都转换为 Decimal
  def open_fill_price(open_price, tick, slippage, side):
      multiplier = 1 + slippage if side == OrderSide.Buy else 1 - slippage
      rounding = ROUND_CEILING if side == OrderSide.Buy else ROUND_FLOOR
      ticks = (open_price * multiplier / tick).to_integral_value(rounding=rounding)
      return ticks * tick

  def opening_share_cap(previous_volume, participation_rate, lot_size):
      lots = (previous_volume * participation_rate / lot_size).to_integral_value(
          rounding=ROUND_FLOOR
      )
      return int(lots) * lot_size

  def opening_fees(notional, rules, side):
      cents = Decimal("0.01")
      commission = max(notional * rules.commission_rate, rules.min_commission)
      stamp_tax = notional * rules.stamp_tax_rate if side == OrderSide.Sell else Decimal(0)
      return (
          commission.quantize(cents, rounding=ROUND_HALF_UP),
          stamp_tax.quantize(cents, rounding=ROUND_HALF_UP),
      )
  ```

  - 暖机仅调用 `strategy.warmup_bar(bar)`，行情有效时更新最近有效日量和收盘。新增 `DualMAStrategy.warmup_bar`，将 `self._prices.append(bar.close)` 移到该方法并在 `on_bar` 入口复用。删去以计划订单推测是否持仓的 `_bought`，改为查询 `context.get_position(bar.symbol)`。首版试单数量沿用策略原有数量模型，实际可成交性在下一日开盘判断。将下单在暖机阶段禁用，策略 `init` 或 `finish` 若试图提交也应明确拒绝。
  - 每个正式交易日开始时解锁上个交易日及更早的库存。处理目标日期为当天的订单，依顺序检查证券、支持的订单类型、股数、停牌、方向限价、单日剩余额度和资金或可卖量。单日额度为最近一个已完成有效交易日成交量乘参与率再按手向下取整，同一日所有成交共用这一上限。没有前一有效日量则拒单并标明 `no_previous_volume`。开盘价已触及方向限价或不利方向滑点后越过限价时，整笔拒单。
  - 使用 `Decimal(str(value))` 转换金额。成交额为步长舍入后的成交价乘整股数，结算时以分为单位按 `ROUND_HALF_UP` 舍入。单笔佣金取 `max(成交额 × commissionRate, minCommission)`，印花税仅在卖出，按 `stampTaxRate` 计算。费用计算只使用这三项运行输入，首版模拟不附加旧引擎默认费用。各费用先独立按分四舍五入，再相加。现金和费用精确到分，净值的市值按收盘价乘整股数并按分四舍五入，收益率等统计保留计算精度直至转换为 JSON。买入以成交额加总费用检查现金，卖出检查当日可卖量。原子更新现金、仓位、当日剩余额度和订单终态后调用 `strategy.on_order`。账本使用现有 `Account`、`Position` 给策略提供查询，在引擎内部保留十进制现金与费用以便对账。
  - 唯一一次开盘尝试失败时用 `OrderStatus.Rejected`，不进入下一交易日。末日收盘提交的订单用新增 `OrderStatus.Expired` 并记录 `outside_run_range`，其 `attemptDate` 为 `null`。成功则用 `OrderStatus.Filled`，保留股数及价格。订单原始策略理由写 `strategyReason`，执行拒单理由写 `reason`。`StrategyContext.submit_order` 仅在正式交易日收盘信号回调期间接受订单，产生的订单目标日期取正式序列的下一交易日。
  - 记收盘净值前按当天有效收盘估值。已确认停牌日沿用最近有效收盘，无信号回调。每日净值记录现金和市值，持仓保留到最后一个有效收盘估值。每日进度在结束时回调 `on_progress(completed, total)`。

- [ ] 在 `test_dual_ma.py` 增加暖机时价格序列已填充且无成交的测试，表内 `test_research_runner.py` 的 `on_order` 观察值验证成交回调能读取新仓位、拒单回调读取原仓位。运行 `python -m pytest packages/backtest-engine/tests packages/strategies/tests -q`，核对原来覆盖的单标的、组合和双均线接口继续可用。

## 3.3 计算报告指标

- [ ] 在 `test_research_metrics.py` 建立三组手算测试。依次买入 100 股每股 10 元、100 股每股 11 元，各付 5 元。先卖 150 股每股 12 元付 6 元，再卖 50 股每股 10 元付 4 元。第一个卖单的 FIFO 净盈亏为 236.50 元，第二个为 -56.50 元，已平仓笔数为 2、胜率为 0.5、全部费用为 20 元。空交易胜率为空，成交次数为 0。初始资金 2000 元，三个收盘净值为 `2000,1900,2100` 时，累计收益为 0.05、最大回撤为 0.05、年化收益为 `1.05 ** (252 / 2) - 1`。基准收盘为 `100,95,105` 时，基准收益为 0.05，归一净值为 `2000,1900,2100`。
- [ ] 运行 `python -m pytest packages/backtest-engine/tests/test_research_metrics.py -q`。首轮失败应为指标模块尚未实现。
- [ ] 在 `research_metrics.py` 实现 `build_research_metrics(initial_cash, equity_curve, trades, benchmark_closes) -> tuple[dict, list[dict]]`。按每个卖单汇总 FIFO 匹配片段，部分卖出按股数分摊对应买单费用并保留剩余成本，单笔卖单费用只扣一次。胜率以净盈亏严格大于零的平仓卖单数为分子，盈亏持平的平仓卖单计入分母。计算时保存十进制精度，仅出接口时转为有限 JSON number。

  ```python
  period_count = len(equity_curve) - 1
  peak = initial_cash
  max_drawdown = Decimal("0")
  for point in equity_curve:
      peak = max(peak, point["equity"])
      max_drawdown = max(max_drawdown, (peak - point["equity"]) / peak)

  total_return = equity_curve[-1]["equity"] / initial_cash - 1
  annualized = (1 + total_return) ** (Decimal(252) / period_count) - 1 if period_count else None
  win_rate = Decimal(sum(pnl > 0 for pnl in sell_order_pnls)) / len(sell_order_pnls) if sell_order_pnls else None
  ```

  年化期数在 `annualizationPeriods` 中固定记录为 252，样本只有一个正式日时年化为 `null`。基准以首个正式日收盘为起点，按收盘价比例缩放到初始资金。持仓与现金事实是最终净值的来源，已平仓净盈亏只用于交易统计。

- [ ] 运行 `python -m pytest packages/backtest-engine/tests/test_research_metrics.py -q`，逐项核对金额、收益、回撤、费用和基准。

## 3.4 串接 CLI 并冻结结果字段

- [ ] 在 `test_backtest_research_cli.py` 增加子进程验收，使用 `sys.executable`、`-m quantforge_strategy` 和 `encoding="utf-8"`。合成四根暖机 K 线收盘 `10,10,9.9,9.8`，五根正式 K 线收盘 `9.95,10.2,9.8,9.7,9.8`，`dual_ma` 参数 `2,3`，暖机有效量和每根成交量 ≥ 1000 股，参与率 0.1。正式第三、五日分别以 9.9、9.8 开盘，限价覆盖样本，滑点 0，初始现金 1200 元，佣金率 0.00025、最低佣金 5 元、卖出印花税率 0.0005。用静态快照字节算摘要，断言顺次买卖各 100 股，买入支出 995 元，卖出净收入 974.51 元，期末现金及净值 1179.51 元，累计费用 10.49 元，平仓胜率 0。另测重复执行同一份字节和输入得到相同业务结果，更换任一字节但沿用旧 ID 时没有 `result`。
- [ ] 在 `cli.py` 加 `_run_backtest_research` 局部导入和 `_COMMANDS["backtestResearch"]`。在新命令模块实现 `run_backtest_research(params, emit=None)`。复用 `commands/backtest.py` 的策略注册逻辑，CLI 内将快照的真实有效行情转为 `Bar`，时间戳按上海交易日转换为毫秒，输出日期使用交易日字符串。加载失败和运行契约不符时向现有 `_output` 返回 `{"ok": False, "error": {"code": ..., "message": ...}}`。`on_progress` 只在百分比推进时发 `progress`，供 Worker 转发。执行成功返回 `{"ok": True, "data": result}`。

  ```python
  # cli.py 的命令委派
  def _run_backtest_research(params: dict) -> dict:
      from .commands.backtest_research import run_backtest_research
      return run_backtest_research(params, emit=emit)
  ```

  | `data` 字段      | 契约                                                                                                                                                                                                                           |
  | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
  | `engineVersion`  | 实际执行的引擎包版本。调整同一输入的计算行为时更新版本。                                                                                                                                                                       |
  | `metrics`        | `initialCash,finalEquity,totalReturn,annualizedReturn,maxDrawdown,tradeWinRate,closedTradeCount,totalTrades,totalFees,benchmarkReturn,annualizationPeriods`。收益和胜率是小数，未计算字段为 `null`。`totalTrades` 为成交条数。 |
  | `equityCurve`    | `[{date,equity,cash,positionValue}]`。                                                                                                                                                                                         |
  | `orders`         | `[{id,symbol,side,type,quantity,submittedDate,attemptDate,status,reason,filledQty,strategyReason}]`。正常成交的 `reason` 为 `null`。                                                                                           |
  | `trades`         | `[{id,orderId,symbol,side,date,price,quantity,commission,stampTax,totalFees}]`。                                                                                                                                               |
  | `benchmarkCurve` | `[{date,close,equity}]`，与正式区间权益日期一一对应。                                                                                                                                                                          |

  对 JSON 结果使用一次严格校验 `json.dumps(result, allow_nan=False)`，非有限值返回 `INVALID_BACKTEST_RESULT`。端到端测试同时核对 `date` 字段和 `commission + stampTax = totalFees`。

- [ ] 从仓库根目录运行以下验证，所有命令通过后将测试样本、订单字段和指标字段交给阶段 3 主计划的 API 映射与服务器回归。

  ```powershell
  python -m pytest packages/data-client/tests packages/backtest-engine/tests packages/strategies/tests packages/strategy-runtime/tests -q
  git diff --check
  ```
