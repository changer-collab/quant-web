# AiStock 至 QuantForge 行情字段交接

日期：2026-12-16
用途：供 AiStock 侧评估首期 A 股日线回测的数据契约。
范围：QuantForge 首版只开放一只沪市 A 股 `600519.SH`、日线、非 AI 策略，以及 `000300.SH` 基准。**本交接不请求修改 AiStock 仓库。**

## 结论

已有服务可以提供实际日线、指数、交易日和部分交易规则数据。网页现有 K 线接口不直接包含完整的策略执行证据，交易日历接口也只有相邻或最近若干日的读取能力。因此，QuantForge 已在自己的采集适配器中组合现有接口及 AiStock 服务进程可以调用的行情函数，尝试建立本地验证桥接。

阶段 5.4 仍须核对一个正式区间内的每日证券行、基准行、停牌、限价和公司行为证据，确认供应版本及数据完整性，然后冻结哈希行情快照。证据缺失的交易日不允许推断为正常交易。

## 已核验样例

从目标服务器的只读服务读取了 `600519` 在 2026-12-14 的日线。现有接口返回交易代码不含交易所后缀，成交量及成交额使用英文简称。

```json
{
  "trade_date": "20261214",
  "open": 1535.0,
  "high": 1549.89,
  "low": 1533.01,
  "close": 1539.8,
  "vol": 2760865,
  "amount": 4262662514.9999995
}
```

这是 `/internal/quote/600519/kline` 的已转换客户端响应，成交量是股，成交额是元。AiStock 的 `TushareKlineService.normalizeRow` 将 Tushare `daily.vol`（手）乘以 100，将 `daily.amount`（千元）乘以 1000。QuantForge 回环桥直接调用服务端原始行情 helper，因此必须在桥中实施相同转换并保留证据。

同日指数 `000300` 的收盘价为 `3998.2548`。以服务器交易日历核对，`2026-12-12` 是周六，下一个交易日为 `2026-12-14`，`2026-12-14` 的前一交易日为 `2026-12-11`。用 AiStock 进程内现有行情函数读取 `600519.SH` 得到当日 `pre_close=1542`、涨停价 `1696.2`、跌停价 `1387.8`、复权因子 `8.6469`。该代码在 `2026-12-10` 和 `2026-12-11` 的因子也为 `8.6469`。`suspend_d` 返回未包含这三个交易日的暂停记录，已取的实施分红记录没有落在该三日区间内。

这组样例证明字段可从现存真源取得，**不能单独证明正式回测窗口没有其他缺失或公司行为**。其中公开给客户端的 K 线响应不包含后述执行证据。

## 运行输入需要的证券日字段

| QuantForge 字段                  | 单位及含义                                                           | AiStock 现有来源                                                | 当前可见缺口                                                                                                                                                                  |
| -------------------------------- | -------------------------------------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `symbol`、`exchange`、`date`     | 例如 `600519.SH`、`SSE`、`2026-12-14`。日期均按上海交易日。          | `stock_basic.ts_code`，行情 `trade_date`。                      | `/internal/quote/:symbol/kline` 将交易所后缀从响应剥掉。采集器需要从请求代码保持稳定身份，并核对 `ts_code`。                                                                  |
| `status`                         | `trading`、`suspended` 或采集失败。正常交易日但缺少日线不代表停牌。  | `daily` 的日线行；`suspend_d` 的暂停行。                        | 必须同时核对两个来源。若交易日内两者都没有匹配代码，记录为缺失并停止本批次，不能生成零成交量的正常行情。                                                                      |
| `bar.open/high/low/close`        | 原始价，元。                                                         | `daily`。                                                       | 交易和持仓使用原始价。回测范围中复权或公司行为尚未解释的标的日期不能通过预检。                                                                                                |
| `bar.volumeShares`               | 成交量，股。                                                         | `daily.vol` 是手，乘以 100。K 线 HTTP 响应已经转换为股。        | 同步单位转换及原始 `vol` 应可追溯。                                                                                                                                           |
| `bar.turnoverYuan`               | 成交额，元。                                                         | `daily.amount` 是千元，乘以 1000。K 线 HTTP 响应已经转换为元。  | 指数成交额无须并入首期研究快照，避免沿用指数的另一套单位语义。                                                                                                                |
| `previousClose`                  | 前一有效交易日收盘参考价，元。                                       | `daily.pre_close`、`stk_limit.pre_close`。                      | 第一日必须额外取窗口之前的前一交易日，用于验证参考价及公司行为锚点。两个来源有冲突时标记为不可用。                                                                            |
| `upperLimit`、`lowerLimit`       | 当日官方涨跌停价，元。                                               | `stk_limit.up_limit/down_limit`。                               | 现有代码中 `selectionPriceLimits` 已查上下限，但 `/internal/quote/:symbol/kline` 没有返回它们。不得以固定百分比自行算涨跌停。                                                 |
| `lotSize`、`priceTick`           | 最小交易单位股数与最小报价单位，股、元。                             | 试点 `600519.SH` 的沪市证券交易规则。                           | `/internal/stocks/basic` 只给代码、名称和行业，未提供两字段。固定为沪市主板 100 股与 0.01 元前，须由 AiStock 负责人确认试点代码及规则适用性。后续证券范围扩大时应按品种提供。 |
| `corporateAction`、`evidenceRef` | `none/present/unknown`，以及能核对供应商、证券和日期的稳定来源引用。 | `adj_factor`、`dividend.ex_date/div_proc`，可查询暂停与行情源。 | 只有确认数据覆盖、锚点和实施状态完整，才能认定为 `none`。因子缺失、行动覆盖未知、前收缺失或无法解释的复权因子变化均为 `unknown`，不可通过预检。                               |

`fqt=0/1/2` 不能代替这里的复权证据。部署代码把 `fqt` 放入请求合并键，但 `TushareKlineService.getKLine` 的 Tushare 参数没有复权转换。当前公开行情样例即使带有 `fqt=0`，也应与 `daily` 原始行、调整因子和公司行为覆盖核对后再用于回测。

个股 K 线路由接收 `start_date/end_date` 后，当前实现先获取行情再按返回行过滤，并未把这两个边界传入 Tushare helper。包含 `start_date` 时设置无上限拉取再过滤，单传 `end_date` 仍受默认最近窗口影响。因此不能把这条接口当成完整历史区间或批量同步的有界导出契约。

## 日历、基准和完整性字段

`TradingCalendarService` 使用服务器 `trading_calendar` 表，源为 Tushare `trade_cal`。现有公开 `GET /api/agent/trading-calendar/recent?date=YYYY-MM-DD&count=N` 可回溯交易日，单次 `count` 最大 10。旧接口返回 `{code:0,data:["YYYY-MM-DD"]}`，不同于内部行情接口返回的 `code:200`。

采集器需按来源日历明确某日期是否预期交易。每个自然年、每个市场都应有已加载且可验证的日历覆盖。若需要完整年度，请按至多 10 个交易日的相邻窗口回溯拼合，并验证窗口无重叠、无间断，同时包括年份两端的锚点。无日历、落在日历覆盖外或回溯出现间断时，该日期保持未知。

| 数据         | 现存来源                                                                                            | 用途及完整条件                                                                                                             |
| ------------ | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| SSE 交易日历 | `TradingCalendarService.getRecentTradingDays/getPreviousTradingDay`，由 `trading_calendar` 表服务。 | 区分市场休市和行情缺失。首期只支持沪市；扩展到深市、北交所时须分别确认市场日历语义。                                       |
| 指数收盘     | `/internal/index/000300/kline`，或 `index_daily`。                                                  | 首期只使用 `close` 作同区间基准。每个正式证券交易日必须有对应指数收盘。                                                    |
| 行情缺失     | `daily` 不存在，且同日 `suspend_d` 也不存在。                                                       | 是供应覆盖缺口或未知状态，报告具体证券日期，并阻止该运行。                                                                 |
| 停牌         | `suspend_d` 对应 `ts_code/trade_date/suspend_type`。                                                | 有明确停牌证据时使用 `status=suspended`，无 `bar`，保留记录和证据引用。                                                    |
| 公司行为     | `adj_factor` 与 `dividend` 的实施状态及除权日期。                                                   | 每一正式交易日和窗口前的前收锚点均需覆盖。用 `adj_factor` 同比只能作为核验条件之一，不能单独证明其他企业行为类型都已覆盖。 |

## 推荐只读导出契约供 AiStock 评估

建议两条 `GET`，继续经过 `/internal/*` 现有鉴权，响应遵循 `{code:200,data}`。这只是建议接口契约，**目前线上未部署这两条路由**，本交接也不会直接修改 AiStock 文件或表结构。

```text
GET /internal/quantforge/v1/calendar?exchange=SSE&year=2026
GET /internal/quantforge/v1/daily?exchange=SSE&date=2026-12-14&symbols=600519.SH&benchmark=000300.SH
```

日批响应可按以下结构评估。字段可另命名，但应保留原始来源单位、证据引用及完整状态。

```json
{
  "code": 200,
  "data": {
    "source": "aistock",
    "sourceVersion": "由 AiStock 定义的可核验数据版本",
    "availableThrough": "2026-12-14",
    "exchange": "SSE",
    "date": "2026-12-14",
    "evidenceRef": "不含任何凭据的版本或批次引用",
    "sessions": [
      {
        "symbol": "600519.SH",
        "status": "trading",
        "bar": {
          "open": 1535,
          "high": 1549.89,
          "low": 1533.01,
          "close": 1539.8,
          "volumeShares": 2760865,
          "turnoverYuan": 4262662514.9999995
        },
        "previousClose": 1542,
        "upperLimit": 1696.2,
        "lowerLimit": 1387.8,
        "lotSize": 100,
        "priceTick": 0.01,
        "corporateAction": "none",
        "evidenceRef": "数据及市场状态的可核验引用"
      }
    ],
    "missingSymbols": [],
    "benchmarkBars": [
      {
        "symbol": "000300.SH",
        "close": 3998.2548,
        "evidenceRef": "基准行引用"
      }
    ]
  }
}
```

上述成交量与成交额沿用前文实际响应，并非原始 Tushare `vol/amount` 字段。最终日批输出应统一成整数股与元，再进行独立对账。API JSON 的金额浮点表示可能有二进制舍入，回测内部费用计算仍使用十进制定点类型。

建议按交易日按批读取。对每个请求证券，响应必须明确给出已核实的交易或停牌状态；若该交易日的证券行情和停牌数据均缺失，用 `missingSymbols` 返回并将整批报告为数据缺失，不能静默跳过该证券。基准必须逐日提供。批次的起止范围、完整性状态、来源版本和证据引用要允许审计及重放。配额、可用历史、批量上限和数据修订窗口由 AiStock 侧在实现前确认。

## AiStock 侧需评估与决定

1. 是否接受上述只读双接口，或提供等价的现有导出方式。
2. SSE 年日历能否通过现有接口分页得到完整、无缺日的年度覆盖及可追溯来源版本；若不能，需要什么授权获取。
3. `600519.SH` 的 `ts_code` 身份、实际交易日、原始行情单位、`pre_close`、限价、暂停记录、100 股交易单位、0.01 元报价单位及基准能否完整对账。
4. 公司行为覆盖是否能提供可信的实施状态和除权日证据。若只能提供调整因子，如何验证其时间覆盖和包含的行为种类。不能证明时，明确保持 `unknown`，由 QuantForge 限制回测可用区间。
5. `availableThrough`、重试、历史修订、稳定 `evidenceRef` 及服务配额采用何种定义。

只有完成以上决定并在目标服务器核对一段完整暖机加回测区间后，QuantForge 才继续阶段 5.4 和阶段 6 的生产验收。

## 本次检查范围与实现位置

- 目标机 AiStock 只读内部日线、指数和证券基础路由返回 HTTP 200。生产环境查询的 SSE 交易日日历相邻/近期接口返回可核对交易日。
- `calendar`、`daily` 建议的 `/internal/quantforge/v1/*` 路由在线返回 404。日线接口中未包含停牌、前收、涨跌停及公司行为完整性证据。
- AiStock 服务内已有 `SelectionMarketData.selectionStocks/selectionMarketDay/selectionSuspensions/selectionBenchmark/selectionPriceLimits` 及交易日历服务可供负责人与具备权限的开发者评估。
- QuantForge 侧已有 `services/data-collector/src/adapters/aistock.ts`、`src/aistock-sync.ts` 和 `apps/worker/src/commands/sync-aistock.ts`，消费者固定读 QuantForge 行情 SQLite，不在回测时直连 AiStock。
- QuantForge 本地还存在回环桥接原型 `scripts/aistock-bridge.mjs`，调用已部署 AiStock 包中的只读行情 helper 和交易日日历，可供评估阶段做试点。它不是本交接要求的 AiStock 生产 API，亦未在服务器启用。
- 凭据与 Tushare Token 均保留在各自本地或服务器环境文件中；本文不包含凭据值。
