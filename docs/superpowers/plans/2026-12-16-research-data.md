# QuantForge 阶段 5 · AiStock 数据接入实施计划

> 执行时使用 `superpowers:subagent-driven-development` 或 `superpowers:executing-plans`，按复选框逐项验证。

**目标** 让首发 A 股日线策略至少有一个经过逐日对账、覆盖暖机和基准的真实运行区间。

**架构** `data-collector` 从同机 AiStock 内部 HTTP 接口读取交易日历和交易日批次。`data-center` 原子保存归一化批次并推进水位。预览、预检和 Python 层沿用阶段 2 的本地读取与不可变快照。

**技术栈** pnpm、TypeScript、Node.js `fetch`、Vitest、现有 SQLite 数据中心。

## 全局约束

- 本计划落实[已确认规格第 5 节](../specs/2026-12-16-research-release-design.md#5-接入-aistock-并验收实际数据)。阶段 2 提供 `ResearchSession`、`readResearchRange`、`commitResearchBatch` 和快照。发布验收使用阶段 3 的 `dual_ma` 真实执行与报告流程。
- 首发范围为经过验收的 A 股日线、单标的和指定基准。全量回填、分钟线、因子数据和其他市场沿用规格中的后续范围。
- 所有价格使用原始价，成交量单位为股，成交额单位为元。证券保留交易所后缀，日期采用上海交易日 `YYYY-MM-DD`，请求首尾日均含在范围内。公司行为已知为 `present` 的日期可入库并展示，首版预检拦截该区间。无法确认的市场状态或公司行为使批次失败。
- AiStock 配置由 Worker 服务器进程读取 `AISTOCK_BASE_URL` 与 `AISTOCK_INTERNAL_TOKEN`。请求仅走同机回环或受控的服务网络。凭据通过请求头传入，日志、浏览器、任务参数和验收记录均省略其值。
- 上游缺少必需证据时，仍可用本地契约测试完成 QuantForge 开发。目标服务器上对应数据仍处于待核验或不可用状态。AiStock 端变更及服务器操作按独立授权执行。

## 文件与职责

| 文件                                                                                                         | 变更                                                                      |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| `services/data-collector/src/adapters/aistock.ts`                                                            | 新增只读 HTTP 客户端、年度日历与单日批次解析。                            |
| `services/data-collector/tests/aistock-adapter.test.ts`                                                      | 新增请求、日期、单位及市场状态契约测试。                                  |
| `services/data-collector/src/aistock-sync.ts`、`services/data-collector/src/index.ts`                        | 新增按日增量同步，复用阶段 2 批次提交、现有日历和水位仓库，导出同步入口。 |
| `services/data-collector/tests/aistock-sync.test.ts`                                                         | 新增本地 HTTP 和临时 SQLite 集成测试。                                    |
| `services/data-center/src/research-data.ts`、`services/data-center/src/storage/sqlite/research-data-repo.ts` | 在阶段 2 的研究行情 Repository 增加同步摘要与规范标的列表读写。           |
| `services/data-center/src/storage/schema.ts`、`services/data-center/src/storage/sqlite/connection.ts`        | 增量创建同步摘要表。                                                      |
| `apps/worker/src/commands/sync-aistock.ts`、`.env.example`                                                   | 新增受信命令及配置键说明。                                                |
| `apps/api/src/routes/data.ts`、`apps/api/tests/research-coverage.test.ts`                                    | 增加只读规范标的列表和覆盖率接口及测试，供工作台和数据中心页面读取。      |

## 任务 5.1 · 明确上游接口和批次校验

现有 AiStock `/internal/quote/:symbol/kline` 是单股展示日线。它接受 `fqt`，本地 `TushareKlineService` 只将其放在请求合并键中，实际请求缺少复权运算。路由先取近期窗口或上游返回的历史，再过滤日期。指数路由范围有限，指数原始单位与个股不同。`/internal/stocks/basic` 返回当前名称、代码和行业。交易日历已有按日期查询。按日选股服务已有 Tushare `daily`、`adj_factor`、`suspend_d` 和 `stk_limit` 调用，它会丢弃缺因子记录并去掉交易所后缀。以上实现可辅助对账。用于回测的批次必须完整提供下面的市场状态和公司行为证据。 [单股与指数路由](/D:/ai_stock_app/aistock-app-api/src/core/routes/internal.ts:319) · [行情转换](/D:/ai_stock_app/aistock-app-api/src/modules/quote/TushareKlineService.ts:161) · [证券基础资料](/D:/ai_stock_app/aistock-app-api/src/core/routes/internal.ts:778) · [按日批量数据](/D:/ai_stock_app/aistock-app-api/src/modules/quote/SelectionMarketData.ts:56) · [交易日历](/D:/ai_stock_app/aistock-app-api/src/shared/utils/TradingCalendarService.ts:4)

- [ ] **冻结只读接口目标。** 先记录目标服务器实际服务版本和已有 endpoint。现有接口能提供下表全部证据时，可按相同语义映射。字段或覆盖不足时，通过当前部署的已有能力核验可发布的小范围，或待上游补齐只读导出后验收。下面的路径是接入目标。

| 请求                                                                                                   | 成功内容 `data`                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /internal/quantforge/v1/calendar?exchange=SSE&year=2026`                                          | `{ exchange, year, tradingDays: string[], holidays: string[], availableThrough: string                                                                                                                                                                               | null, evidenceRef: string }`。日历数组合计覆盖请求年度每个自然日，日期有序、无重复和重叠。`availableThrough`是该年度最后一个上游声明已完成日批供应的交易日。尚无已完成日批时为`null`。 |
| `GET /internal/quantforge/v1/daily?exchange=SSE&date=2026-03-02&symbols=600519.SH&benchmark=000300.SH` | `{ exchange, date, priceBasis: 'raw', units: { volume: 'shares', turnover: 'yuan' }, sessions: Array<{symbol} & ResearchSession>, benchmark: {symbol, date, close, evidenceRef} }`。同批每个请求证券恰好一条，基准也恰好一条。明确报告上游缺字段、缺行和未完成数据。 |

两条接口接收 `X-Internal-Token`，按 `HTTP 200` 与 `{ code: 200, data }` 判断成功。上游维护包含证券身份、日期、原始数据与供应版本的稳定 `evidenceRef`。每个证券证据能对账市场状态、交易单位、价格跳动、公司行为覆盖来源、前收与执行限价，首日证据含区间开始之前最近有效交易日的前收来源。基准证据能确认指数身份、日期、收盘与来源版本。使用连续可核验的复权因子证明无公司行为时，证据须覆盖同区间的所需锚点与有效交易日，并经首期对账核实其涵盖会改变价格或持仓的行为。因子缺失或单看数值无变化归为 `unknown`。

- [ ] **先写失败测试。** 用 `vi.fn<typeof fetch>()` 返回下方响应，为下列变体各写独立断言。校验实际请求 URL 的 `exchange`、`date`、`symbols`、`benchmark` 和 `x-internal-token`，同时验证一个日批使用一次 HTTP 请求。

```ts
const session = {
  symbol: '600519.SH',
  date: '2026-03-02',
  status: 'trading',
  bar: { open: 100, high: 105, low: 98, close: 102, volumeShares: 120000, turnoverYuan: 12120000 },
  previousClose: 100,
  upperLimit: 110,
  lowerLimit: 90,
  lotSize: 100,
  priceTick: 0.01,
  corporateAction: 'none',
  evidenceRef: 'aistock:fixture:600519.SH:2026-03-02:1',
} as const;
const daily = {
  exchange: 'SSE',
  date: session.date,
  priceBasis: 'raw',
  units: { volume: 'shares', turnover: 'yuan' },
  sessions: [session],
  benchmark: {
    symbol: '000300.SH',
    date: session.date,
    close: 4100,
    evidenceRef: 'aistock:fixture:000300.SH:2026-03-02:1',
  },
};
const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ code: 200, data: daily }));
const adapter = new AiStockAdapter({
  baseUrl: 'http://127.0.0.1:18080',
  token: 'fixture',
  fetcher,
});
await expect(
  adapter.fetchDay({
    exchange: 'SSE',
    date: session.date,
    symbols: ['600519.SH'],
    benchmark: '000300.SH',
  })
).resolves.toMatchObject({
  sessions: [session],
  benchmarkBars: [{ benchmark: '000300.SH', date: session.date, close: 4100 }],
});
```

- [ ] **实现解析。** `AiStockAdapter` 提供 `fetchCalendar({exchange,year})` 与 `fetchDay({exchange,date,symbols,benchmark})`。前者返回 `{ calendar: TradingCalendar, availableThrough: string | null }`。后者返回可传给 `commitResearchBatch` 的 `{sessions,benchmarkBars}`，另返回基准 `evidenceRef` 供同步对账。读取 `Response.json()` 后按字段验证。用 `AiStockSyncError.code` 表达 `UPSTREAM_HTTP`、`UPSTREAM_UNAVAILABLE`、`INVALID_CALENDAR`、`INVALID_BATCH`、`UNVERIFIED_EVIDENCE`。请求设置超时与 `redirect: 'error'`。错误摘要只拼接受控错误码、HTTP 状态和日期。

| 输入变体                                                                                 | 预期                                                                                                                             |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 未带交易所后缀的证券、交易所不匹配、重复或缺一行、证券或基准日期出界                     | `INVALID_BATCH`。证券代码采用六位加 `.SH/.SZ/.BJ`，后缀对应 `SSE/SZSE/BSE`。                                                     |
| `priceBasis` 非 `raw`，成交量/额单位不符合契约，数字为字符串、非法 OHLC 或负成交量       | `INVALID_BATCH`。OHLC 为有限正数，`low <= min(open,close)` 且 `max(open,close) <= high`。成交额有限且非负，股数为非负整数。      |
| 交易日缺原始日线、前收或上下限，`lowerLimit > upperLimit`                                | `INVALID_BATCH`。前收和限价为有限正数。手数是正整数，价格步长是有限正数。开盘撮合规则保持阶段 3 定义。                           |
| 已确认停牌且 `bar: null`、有效前收和证据俱全                                             | 保存 `suspended`。不完整的限价等字段遵从阶段 2 的停牌约定。                                                                      |
| `corporateAction: 'unknown'`、状态未知、证据为空或丢失                                   | `UNVERIFIED_EVIDENCE`。`corporateAction: 'present'` 保留其事实供预检拦截。                                                       |
| 基准收盘缺失、非正数，或基准身份、日期、证据不符                                         | `INVALID_BATCH` 或 `UNVERIFIED_EVIDENCE`。                                                                                       |
| 正常日历遗漏日期、日期无效、交易日和休市日重叠，或 `availableThrough` 非空且不在交易日历 | `INVALID_CALENDAR`。转换 `Date.parse(date + 'T00:00:00+08:00')` 前验证确切日期，按固定 `+08:00` 反向格式化比对防止日期自动进位。 |
| 返回 401/403/404/429/502、请求超时或主体非成功 JSON                                      | `UPSTREAM_HTTP` 或 `UPSTREAM_UNAVAILABLE`。批次不进入存储。                                                                      |

- [ ] **验证。** 在仓库根依次运行 `pnpm --filter @quant/data-collector exec vitest run tests/aistock-adapter.test.ts` 与 `pnpm --filter @quant/data-collector build`。增加解析前测试应因模块缺失失败，完成后全部通过。

## 任务 5.2 · 实现可恢复的日批同步

- [ ] **先写同步测试。** 使用任务 5.1 的模拟 HTTP 和 `createDataCenter` 的临时 SQLite。构造两个交易日及期间的休市日。第一日保存后让第二日返回 HTTP 502，再恢复请求。断言失败时第一日行数及水位有效，第二日未落一行。重新执行只请求第二个尚未确认的交易日。给同一天重新返回不同 `close` 和证据，断言行数保持、值更新、水位取历史最大值，已生成快照 ID 读取到的日线保持原有值。另测第二日存储抛错时日线、市场状态、基准、水位一并回滚。
- [ ] **实现日历、水位和批次联动。** `syncAiStock({adapter,marketData,calendars,watermarks,exchange,symbols,benchmark,from,through,repair})` 从阶段 2 的水位键 `source=aistock,dataType=research_daily,symbol=<exchange>` 读取上次已确认交易日。每个所需年度拉取完整日历校验后，用现有 `calendars.save` 按交易所和年份更新。处理 `through` 以内的交易日，遇到晚于该年 `availableThrough` 的第一日时报告失败，保留之前成功提交的进度。首次从 `from` 开始，增量从水位后第一个交易日开始。固定首发证券集合与基准由运维命令参数提供。新增证券或基准时，使用扩充后的集合按历史区间修订并补全，再在预检通过后开放。

```ts
// 日期已通过任务 5.1 的实际日期校验，days 来自权威交易日历且已按日期升序合并。
const dayTimestamp = (date: string) => Date.parse(`${date}T00:00:00+08:00`);
const watermark = await watermarks.get('aistock', 'research_daily', exchange);
const firstTimestamp = repair || !watermark ? dayTimestamp(from) : watermark.lastTimestamp + 1;
const daysToSync = days.filter((date) => dayTimestamp(date) >= firstTimestamp && date <= through);
for (const date of daysToSync) {
  const publishedThrough = availableThroughByYear.get(date.slice(0, 4));
  if (!publishedThrough || date > publishedThrough) {
    throw new AiStockSyncError('UPSTREAM_UNAVAILABLE', date);
  }
  const batch = await adapter.fetchDay({ exchange, date, symbols, benchmark });
  await marketData.commitResearchBatch({
    source: 'aistock',
    exchange,
    date,
    sessions: batch.sessions,
    benchmarkBars: batch.benchmarkBars,
    nextWatermark: dayTimestamp(date),
  });
}
```

`commitResearchBatch` 把日内行情、证券日状态、基准和水位放在同一个 SQLite 事务中。源是 `aistock`，同步期间只更新阶段 2 定义的研究数据路径。历史修订用 `--repair` 指定已有水位及之前的首尾日，事务取最大水位。普通增量有水位时从下一交易日算起，命令中的 `--from` 晚于下一交易日时仍要填补中间日期。第一个失败立即停止，调用方检查到失败并用同一命令重试。年度日历预先写入后可见尚未入库的交易日期，覆盖接口据此报告缺口。日批由采集器的 AiStock 同步函数处理。现有通用 `CollectorScheduler` 以数据类型、证券与行数拆分。 [现有调度流程](../../../services/data-collector/src/scheduler.ts#L29)

- [ ] **记录本次尝试和操作入口。** 在 `research_sync_status` 以 `(source, exchange)` 为主键保存 `status`、`attemptedAt`、`lastCommittedDate`、`failedDate` 与 `errorCode`。`recordSyncAttempt(source,exchange,result)` 写入，`getSyncAttempt(source,exchange)` 读取。同步失败时写摘要后返回非零，`lastCommittedDate` 从已提交水位读取。没有待同步日时回显现有水位，保持之前可核对的失败状态。Worker 新命令用 Node `parseArgs` 接收 `--exchange`、逗号分隔的 `--symbols`、`--benchmark`、`--from`、`--through`、可选 `--repair`。用现有 `resolveDbPath()` 与 `createDataCenter()` 获取指定行情库，`finally` 关闭连接。配置读取、退出码和摘要在 Worker 命令中处理。生产由单个受信同步进程运行。

```powershell
pnpm --filter @quant/worker exec tsx src/commands/sync-aistock.ts --exchange SSE --symbols 600519.SH --benchmark 000300.SH --from 2026-01-05 --through 2026-03-31
pnpm --filter @quant/worker exec tsx src/commands/sync-aistock.ts --exchange SSE --symbols 600519.SH --benchmark 000300.SH --from 2026-03-02 --through 2026-03-02 --repair
```

示例日期用于演示调用形态。真实验收取经阶段 2 和上游核对的区间。

- [ ] **验证。** 运行 `pnpm --filter @quant/data-collector exec vitest run tests/aistock-sync.test.ts`、`pnpm --filter @quant/data-center test`、`pnpm --filter @quant/worker build`。验收数据提交、失败摘要和水位来自同一个临时行情库，失败补跑与历史修订测试均通过。

## 任务 5.3 · 接通真实覆盖率和同步状态

- [ ] **从研究行情聚合标的列表。** `GET /api/data/research-instruments` 调用 Repository 的 `listResearchInstruments()`，返回 `Array<{symbol:string,exchange:'SSE'|'SZSE'|'BSE',timeframes:['1d']}>`。按规范标的代码去重并排序，只选择 `source='aistock'` 且至少已有一日合法原始行情、公司行为为 `none`、证据非空的标的。空库返回 `[]`。接口给出可供预检的标的，区间是否可用由预检判断。阶段 1 页面在接真实数据后从这里加载日线选项。测试使用两日重复证券、仅停牌证券、正常证券和空库，断言列表仅包含有证据的行情标的。
- [ ] **先写接口测试。** `GET /api/data/research-coverage?symbol=600519.SH&benchmark=000300.SH&start=2026-03-02&end=2026-03-04`。用阶段 2 `readResearchRange({symbol,benchmark,startDate:start,endDate:end,warmupBars:0})` 读入样本，其中 3 月 2 日交易，3 日确认为停牌，4 日应有交易日状态但缺证据，另让 4 日基准缺失。断言 `status='incomplete'`、`tradingDays=1`、`suspendedDays=1`、`missingDates=['2026-03-04']`、`missingBenchmarkDates=['2026-03-04']`。加测空库、交易日完整但公司行为为 `present`、错误日期和失败同步状态。
- [ ] **实现查询。** 寻找存量数据使用阶段 2 reader 与 `knownYears`。状态为 `unknown` 的预期交易日进入 `missingDates`，已确认停牌计入 `suspendedDays`，缺失基准进 `missingBenchmarkDates`，确认公司行为进入 `unavailableDates`。响应 `firstDate/lastDate` 取有可信状态的实际首尾日期，`unknownYears` 标明日历缺失年份。全无可核验样本或日历时返回 `unavailable`，缺口或公司行为未获准的区间返回 `incomplete`，覆盖完整返回 `covered`。工作台仍由阶段 2 预检检查暖机及所有运行条件。

```ts
type ResearchCoverageResponse = {
  status: 'covered' | 'incomplete' | 'unavailable';
  source: 'aistock';
  symbol: string;
  benchmark: string;
  requested: { start: string; end: string };
  actual: {
    firstDate: string | null;
    lastDate: string | null;
    expectedDays: number;
    tradingDays: number;
    suspendedDays: number;
    missingDates: string[];
    missingBenchmarkDates: string[];
    unavailableDates: string[];
    unknownYears: number[];
  };
  lastSync: {
    status: 'success' | 'failed';
    attemptedAt: number;
    lastCommittedDate: string | null;
    failedDate: string | null;
    errorCode: string | null;
  } | null;
};
```

- [ ] **验证。** 运行 `pnpm --filter @quant/api exec vitest run tests/research-coverage.test.ts`、`pnpm --filter @quant/api build`，再用浏览器打开数据中心，确认同步时间和实际行情日期分别展示，缺口、停牌和无证据空态从真实响应得出。

## 任务 5.4 · 验收目标服务器的真实数据

- [ ] **核验连通能力。** 从同机 Worker 运行环境确认 AiStock 服务版本、内部 HTTP 路由、鉴权、允许的批次大小和供应配额。分别记录 `HTTP/业务状态` 和 `实际数据覆盖`。`200` 但证据不全时，记录缺失字段、交易日和证券。缺失必要导出或权限则保留阶段 5 待验收状态。
- [ ] **挑选正式验收区间。** 起点之前取足 `dual_ma` 参数要求的有效暖机日线和首日真实前收，终点取上游明确已完成的交易日。同一标的核对六位代码和交易所，基准核对指数身份。逐日对照交易日历数量、停牌、市场状态、公司行为证据和基准。用源端原始行独立算出首尾及至少一个中间样本的股数、成交额和 OHLC 后与入库值比对。用区间首尾、仅含一天的请求和历史区间核对包含关系及上游截断问题。记录 `fqt` 实测、指数原始单位和定源方式。逐日核实公司行为覆盖，发现行为发生日则换到可核实的无行为区间重新验证。
- [ ] **验证真实增量与故障场景。** 用目标机器的验收行情库先同步初段，再把 `--through` 扩到下一交易日，随后重复命令。查询覆盖接口，比较日期、记录数、水位和失败摘要。利用本地模拟夹具验证 502 或缺行后补跑，以及不同供应版本以 `--repair` 修订同一交易日，验证旧快照读取原行情，新预检产生新快照。如目标数据历史确有修订，再补录一组真实修订对账。
- [ ] **核对运行快照。** 对经核对区间执行一次预检并记下证券、基准、暖机、日状态、公司行为 evidenceRef、数据快照 ID、首尾交易日和实际行数。按阶段 3 运行 `dual_ma`，比对正式预览、运行输入与最终报告的快照及实际日期。用故意超出覆盖范围的日期验证预检返回缺失交易日且未建回测任务。
- [ ] **登记验收结果。** 在发布记录填入 AiStock 版本、接口与配额结论、核验标的与基准、暖机区间、请求与实际区间、数量/单位/价格对账、同步/水位证据、缺口与停牌结果、快照 ID 和报告 ID。本阶段完成条件为目标服务器至少有一个真实标的、基准及完整区间通过预检、生成可核对快照；随后进入[目标服务器上线验收](../specs/2026-12-16-research-release-design.md#6-目标服务器上线验收)。
