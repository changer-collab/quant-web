# QuantForge 运行链路与上线实施计划

> 执行时使用 `superpowers:subagent-driven-development` 或 `superpowers:executing-plans`，逐项完成复选框。

**目标**　把配置验证、数据快照、任务执行、报告和研究事件连成可恢复的日线回测，并完成单机上线验收。

**架构**　API 拥有运行、任务和报告，数据中心拥有行情与快照，Worker 编排 Python CLI。单 API、单 Worker，通过现有 HTTP 与 NDJSON 跨进程通信。

**技术栈**　TypeScript、Fastify、Drizzle、better-sqlite3、Vitest、Python CLI、SSE。

## 全局约束

- 只开放已验收的 A 股日线、单标的、非 AI 完整策略，首条路径用 `dual_ma`。
- 日期使用 `Asia/Shanghai` 的 `YYYY-MM-DD`，范围包含起止日。量用股，金额用元，费率用小数。数据来源和版本随运行保存。
- 阶段 2 至 4 在临时数据库与可手算的本地样本上验收，现有业务记录只通过迁移副本核对。阶段 6 使用阶段 5 对账过的真实标的、基准和区间。
- 读本计划及所涉模块的 `AGENT.md`。下列命令从项目根执行，除非另有说明。

## 文件职责

| 文件                                                                                                                                                                                        | 职责                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `apps/api/src/services/config-service.ts`、`apps/api/src/routes/config.ts`                                                                                                                  | 规范化策略配置并检查并发保存。                       |
| `services/data-center/src/research-data.ts`、`services/data-center/src/storage/sqlite/research-data-repo.ts`、`services/data-center/src/research-snapshot-store.ts`                         | 研究行情类型、批量写入、同视图读取和冻结快照。       |
| `services/data-center/src/storage/schema.ts`、`services/data-center/src/storage/sqlite/connection.ts`、`services/data-center/src/storage/factory.ts`、`services/data-center/src/storage.ts` | 注册行情表与 Repository，向 API 和采集入口暴露类型。 |
| `apps/api/src/storage/connection.ts`、`apps/api/src/storage/schema.ts`、`apps/api/src/storage/run-repo.ts`                                                                                  | 业务库和事务、运行与任务迁移、租约和报告唯一性。     |
| `apps/api/src/services/research-run-service.ts`、`apps/api/src/routes/run.ts`                                                                                                               | 预检、正式预览、提交与重试、运行查询。               |
| `apps/api/src/routes/task.ts`、`apps/api/src/plugins/sqlite-task-service.ts`、`apps/worker/src/main.ts`、`apps/worker/src/handlers/backtest-handler.ts`                                     | Worker 认领、心跳、Python 调用、终态和 SSE。         |
| `apps/api/src/services/result-processors/backtest-result-processor.ts`、`apps/api/src/services/report-mapper.ts`、`apps/api/src/storage/report-repo.ts`                                     | 从执行结果和运行输入构建并查询持久报告。             |
| `apps/api/src/research/service.ts`、`apps/api/src/research/repository.ts`、`apps/api/src/routes/research.ts`                                                                                | 依据策略 ID 归档研究事件，支持报告提交后补录。       |
| `apps/api/src/index.ts`、`apps/api/src/app.ts`、`apps/worker/package.json`、`.env.example`、`scripts/smoke-research.mjs`                                                                    | 生产配置、进程入口和端到端验收。                     |

<a id="phase-2"></a>

## 阶段 2　统一输入和预检

### 任务 2.1　校验策略参数与配置哈希

修改 `apps/api/src/routes/config.ts`、`apps/api/src/services/config-service.ts` 和 `apps/api/src/repositories/sqlite-config-repo.ts`。测试 `apps/api/tests/routes/config.test.ts`、`apps/api/tests/services/config-service.test.ts`。

- [ ] 增加用例。保存双均线 `short_period=2,long_period=3` 得到 64 位 SHA256。键顺序变化结果相同。`short_period>=long_period` 返回 422。两个请求使用同一 `expectedHash` 修改时只有一个成功，另一个返回 409。旧行空哈希可显式用 `expectedHash: ""` 升级一次。
- [ ] 执行 `pnpm --filter @quant/api exec vitest run tests/routes/config.test.ts tests/services/config-service.test.ts`，确认空哈希、非法参数或竞争用例失败。
- [ ] 复用策略目录的版本和参数定义，服务端展开默认值、验证类型与范围。哈希输入固定为 `{schemaVersion,strategy,strategyVersion,category,subcategory,params}`，递归按键排序后编码 UTF-8。更新时间和客户端传入的 `hash` 不进入计算。当前行存在时，更新条件同时绑定读取到的哈希。保存历史与旧配置接口继续由现有 Repository 处理。

```ts
function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_, item: unknown) => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) return item;
    const record = item as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(record)
        .sort()
        .map((key) => [key, record[key]])
    );
  });
}

const canonical = canonicalJson({
  schemaVersion,
  strategy,
  strategyVersion,
  category,
  subcategory,
  params,
});
const hash = createHash('sha256').update(canonical, 'utf8').digest('hex');
if (stored && expectedHash !== stored.hash)
  throw new ConfigHashConflictError(expectedHash ?? '', stored.hash ?? '', stored);
```

- [ ] 重跑上述用例。成功、旧值升级和 409 的 `currentHash` 均可核对。提交 `fix(api): validate and hash research configs`。

### 任务 2.2　批量写行情与同视图读取

创建 `services/data-center/src/research-data.ts`、`services/data-center/src/storage/sqlite/research-data-repo.ts`、`services/data-center/tests/storage/research-data-repo.test.ts`。修改本计划文件职责表中的数据中心注册入口。

- [ ] 写测试覆盖证券后缀、首尾日期、停牌、已知交易日却没有行情、未知年份、同日修订与非法批次回滚。批次提交失败后水位和原数据保持可查，历史修订水位取 `max(old,next)`。
- [ ] 执行 `pnpm --filter @quant/data-center exec vitest run tests/storage/research-data-repo.test.ts` 验证失败。
- [ ] 用现有 native SQLite 和代码中 `trading_calendars` 表。新增证券日状态和证据、基准日线两张表，分别以 `(source,symbol,date)` 和 `(source,benchmark,date)` 为键。证券日状态一起储存原始 OHLCV、量额单位和校验所需引用数据。用同步 transaction 一次写完日批和源水位。读取在一个 SQLite 读事务内按交易日展开，未知年份和缺失预期日分别编码。

```ts
export type ResearchSession = {
  date: string;
  status: 'trading' | 'suspended';
  bar: {
    open: number;
    high: number;
    low: number;
    close: number;
    volumeShares: number;
    turnoverYuan: number;
  } | null;
  previousClose: number | null;
  upperLimit: number | null;
  lowerLimit: number | null;
  lotSize: number;
  priceTick: number;
  corporateAction: 'none' | 'present' | 'unknown';
  evidenceRef: string;
};
export type ResearchRangeQuery = {
  symbol: string;
  benchmark: string;
  startDate: string;
  endDate: string;
  warmupBars: number;
};
export type ResearchRange = {
  symbol: string;
  exchange: 'SSE' | 'SZSE' | 'BSE';
  benchmark: string;
  source: 'aistock';
  knownYears: number[];
  sessions: Array<ResearchSession | { date: string; status: 'unknown' }>;
  benchmarkBars: Array<{ date: string; close: number }>;
};
export type ResearchBatch = {
  source: 'aistock';
  exchange: ResearchRange['exchange'];
  date: string;
  sessions: Array<{ symbol: string } & ResearchSession>;
  benchmarkBars: Array<{ benchmark: string; date: string; close: number }>;
  nextWatermark: number;
};
```

Repository 暴露 `readResearchRange(query: ResearchRangeQuery): ResearchRange` 和 `commitResearchBatch(batch: ResearchBatch): void`。沿用水位表的 `(source='aistock', dataType='research_daily', symbol=exchange)`，以 `lastTimestamp` 保存上海交易日零点毫秒。首发每交易所一条固定同步流，扩充标的或基准前先回填。`warmupBars` 计有效行情，暖机中夹着的停牌日随前后日一同返回。交易所从规范证券代码的 `.SH`、`.SZ`、`.BJ` 后缀解析，并与落库交易所核对。真实导入由阶段 5 负责。

- [ ] 重跑用例及 `pnpm --filter @quant/data-center build`，提交 `feat(data): store verified daily research inputs`。

### 任务 2.3　冻结数据和运行输入

创建 `services/data-center/src/research-snapshot-store.ts`、`services/data-center/tests/research-snapshot-store.test.ts`、`apps/api/src/services/research-run-service.ts`、`apps/api/src/storage/run-repo.ts`、`apps/api/src/routes/run.ts` 和 `apps/api/tests/routes/run.test.ts`。在 `apps/api/src/storage/schema.ts` 及 `connection.ts` 增加 `run_inputs`，在 `apps/api/src/types.ts` 定义 `RunInput`，快照类型由数据中心导出。在 `apps/api/src/app.ts` 注册 `/api/runs`。

```ts
type RunInput = {
  strategyId: string;
  strategyVersion: string;
  configHash: string;
  params: Record<string, string | number | boolean>;
  symbol: string;
  exchange: 'SSE' | 'SZSE' | 'BSE';
  timeframe: '1d';
  startDate: string;
  endDate: string;
  warmupStartDate: string;
  initialCash: number;
  commissionRate: number;
  minCommission: number;
  stampTaxRate: number;
  slippageRate: number;
  participationRate: number;
  executionRulesVersion: 'cn-equity-daily-v1';
  benchmark: string;
  dataSource: 'aistock';
  adjustment: 'raw';
  snapshotId: string;
};
type ResearchSnapshot = {
  schemaVersion: 1;
  symbol: string;
  exchange: RunInput['exchange'];
  benchmark: string;
  source: 'aistock';
  adjustment: 'raw';
  sessions: ResearchSession[];
  benchmarkBars: Array<{ date: string; close: number }>;
};
```

- [ ] 写测试。完整区间返回 `runInputId` 和 `snapshotId`。API 预检后修订一根行情，正式预览仍呈现老快照，新的预检得到不同 ID。测试 `DATA_GAP`、`CALENDAR_UNAVAILABLE`、`INSUFFICIENT_WARMUP`、`INVALID_PRICE`、`BENCHMARK_GAP`、`MARKET_STATE_UNVERIFIED`、`CORPORATE_ACTION_UNVERIFIED`、`STRATEGY_UNAVAILABLE`、旧 `configHash`。拒绝预检不写运行任务。
- [ ] 执行 `pnpm --filter @quant/data-center exec vitest run tests/research-snapshot-store.test.ts` 和 `pnpm --filter @quant/api exec vitest run tests/routes/run.test.ts`，确认失败。
- [ ] 快照按固定 JSON 字段、日期排序和 UTF-8 字节计算 SHA256。存到 `QUANT_SNAPSHOT_DIR` 下 `${snapshotId}.json`，通过同目录临时文件与原子发布写入。重复内容共用文件，读取核对 ID 和字节哈希。API 本地路径从可信根目录解析，HTTP 只返回 ID。当前 `sql.js` 阶段在成功保存 `RunInput` 后通过 `flushApiDb()` 刷盘，阶段 3 切换到文件事务。

```ts
const snapshotId = await snapshots.publish(snapshot);
const runInputId = randomUUID();
await runs.saveInput(runInputId, { ...resolvedInput, snapshotId });
```

- [ ] 实现 `POST /api/runs/preflight`，请求 `{strategyId,configHash,symbol,benchmark,startDate,endDate,initialCash,commissionRate,minCommission,stampTaxRate,slippageRate,participationRate}`。返回 `{runInputId,snapshotId,startDate,endDate,warmupStartDate}`。数据或能力失败用 `422 {code,message,issues:[{code,date?,message}]}`，配置版本冲突用 `409`。双均线暖机从当前配置快照的 `long_period` 解析，保证首日开盘前有已确认行情。至少一个正式日可交易，正式区间每个交易所交易日都应有基准收盘点。缺停牌、前收、限价、公司行为或基准证据时预检失败。在同一读视图内完成量价检查。所有金额和比率有限，佣金、印花税在 `[0,1]`，滑点在 `[0,1)`，参与率在 `(0,1]`，资金为正，最低佣金非负。
- [ ] `GET /api/runs/preview/:runInputId` 返回 `{runInputId,snapshotId,bars,overlays,signals,pagination,fingerprint}`，复用预览服务计算，从冻结快照读取。数据返回前校验快照哈希。草稿保留现有预览路由。`dual_ma` 诊断能力为关闭，直接提交被拒绝。将来开放的诊断以 `runInputId` 引用同一份快照。
- [ ] 重跑两组测试。检查正式预览和 CLI 读到同一标的、范围及 SHA256，提交 `feat(api): preflight and freeze research runs`。

<a id="phase-3"></a>

## 阶段 3　执行、报告和任务恢复

### 任务 3.1　迁移业务库、运行与任务事务

修改 `apps/api/src/storage/connection.ts`、`apps/api/src/storage/schema.ts`、`apps/api/src/storage/run-repo.ts`、`apps/api/src/plugins/sqlite-task-service.ts`、`apps/api/src/research/repository.ts`、`apps/api/src/index.ts`。创建 `apps/api/tests/storage/run-repo.test.ts`，扩展现有 `tests/storage` 的研究、配置与报告覆盖。

- [ ] 用临时目录复制旧 `api.db` 与旧行情任务表的样本，测试原报告、配置、研究状态与任务 ID 可读取，启动两次无重复。再测事务回滚以及两个相同幂等键只产生一对运行与任务。执行 `pnpm --filter @quant/api exec vitest run tests/storage`，确认失败。
- [ ] 用已有依赖 `better-sqlite3` 和 Drizzle 的 native driver 打开 `api.db`，启用 WAL 与外键。沿用当前增量列迁移，去掉 `sql.js` 连接、导出和 flush 调用。生产从旧行情库只读复制任务表到 API 库，事务中按 ID `INSERT ... ON CONFLICT DO NOTHING` 后写迁移标记。终态保留。迁移时已 `running` 且无租约的旧任务结束为历史失败。旧待执行回测缺少冻结输入时记录迁移失败原因，用户从工作台重建预检。
- [ ] 增加 `runs`、API 自有 `tasks` 和操作幂等键索引。报告加可空 `run_id` 并设置唯一约束，历史报告保留原 ID。`POST /api/runs` 在同个 SQLite 事务插入 `runs`、首个任务及幂等键；`POST /api/runs/:runId/retry` 只有可重试失败时建新任务，原 `runId` 和 `runInputId` 不变。同一键类型或载荷冲突返回 409。

```sql
UPDATE tasks
SET status = 'running', lease_token = ?, lease_until = ?, started_at = ?
WHERE id = ? AND status = 'pending'
RETURNING id, payload, lease_token, lease_until;
```

- [ ] 增加运行查询和首次提交 API。`GET /api/runs` 支持 `strategyId,status,from,to`，返回 `{runId,strategyId,taskId,status,retryable,reportId?,submittedAt,error?}[]`。`GET /api/runs/:runId` 单条详情另带 `runInput`。`retryable` 来自服务端对最新尝试状态、输入及失败原因的判断。提交请求 `{runInputId,idempotencyKey}`，重试 `{idempotencyKey}`，两个端点返回 `{runId,taskId,status}`，首次创建 202，已受理的同键请求返回原结果。旧公共提交在切换网站时拒绝绕过预检的回测，旧 GET 查询与诊断历史继续可用。生产只暴露首发通过的运行能力。
- [ ] 重跑存储与 `pnpm --filter @quant/api exec vitest run tests/routes/run.test.ts tests/routes/task.test.ts tests/routes/report.test.ts`，提交 `feat(api): persist research runs and task leases`。

### 任务 3.2　连接 Worker 与报告事务

修改 `apps/api/src/routes/task.ts`、`apps/api/src/plugins/sqlite-task-service.ts`、`apps/api/src/services/result-processors/backtest-result-processor.ts`、`apps/api/src/services/report-mapper.ts`、`apps/api/src/storage/report-repo.ts`、`apps/worker/src/main.ts`、`apps/worker/src/handlers/backtest-handler.ts`。测试 `apps/api/tests/routes/task.test.ts`、`apps/api/tests/services/result-processors.test.ts`、`apps/worker/tests/backtest-handler.test.ts`、`apps/worker/tests/e2e-pipeline.test.ts`。

- [ ] 写回归测试。双认领只成功一次，过期租约提交返回 409，重复完成返回既有报告，报告保存抛异常时无成功任务，重试拿到不同 `taskId` 与同一 `runInputId`，SSE 客户端晚订阅仍拿到 `resultId`。用 Python 原样结果断言报告中零值与 `null` 不混用。运行下一步列出的测试查看失败。
- [ ] Worker 领取响应取得 `{taskId,leaseToken,runInputId}`。以 `X-Quant-Task-Lease` 请求头通过 `GET /api/internal/tasks/:id/input` 获取 `RunInput`。Worker 本地解析 `snapshotId`，调用 `PythonBridge` 发送 `{command:'backtestResearch',runInput,snapshotPath}`。HTTP 不接受外部路径。创建任务时禁止未验收策略，执行时缺版本或快照返回明确失败。Worker 串行轮询，运行中用 `POST /api/internal/tasks/:id/heartbeat` 上报租约。所有状态写入验证租约。重复提交同一成功任务返回已存的终态和报告，不再写入。初始租约 60 秒，间隔 15 秒，测试传入可控时钟，不依赖真实等待。
- [ ] 使用 Engine 计划的 `data.engineVersion/metrics/equityCurve/orders/trades/benchmarkCurve`。API 从冻结输入和实际结果构造报告。`BacktestResultProcessor` 提供可在 native SQLite 同步事务内执行的报告入库，禁止在同步事务中 `await`。先在事务外解析结果，再在事务中校验任务租约、写唯一报告、结束任务，最后发布 SSE。

```ts
const envelope = runs.completeWithReport(taskId, leaseToken, preparedReport);
taskEvents.publish(taskId, {
  type: 'result',
  taskId,
  resultType: 'backtest',
  resultId: envelope.reportId,
});
```

- [ ] `POST /api/internal/tasks/:id/complete`、`/fail`、`/event` 均校验租约。认领前和可重试查询时对已过期运行写入 `LEASE_EXPIRED` 终态。进度从任务表读取。SSE 先订阅，再读取持久状态，终态消息与已完成重连统一带 `resultId/resultType`。连接关闭后解除订阅并清理心跳。报告接口保留 `/api/reports/:id`，展示规则版本、实际成交和费用、净值、基准曲线和可用指标，历史缺失与未计算继续保留为 `null` 或已有明确状态。
- [ ] 运行 `pnpm --filter @quant/api exec vitest run tests/routes/task.test.ts tests/routes/run.test.ts tests/services/result-processors.test.ts` 和 `pnpm --filter @quant/worker exec vitest run tests/backtest-handler.test.ts tests/e2e-pipeline.test.ts`。用进程级样本分别在已认领、已提交报告后中断，重启仍能读到可重试或成功终态。提交 `feat(worker): execute and recover durable research runs`。

<a id="phase-4"></a>

## 阶段 4　移除 Obsidian 并落地研究引用

### 任务 4.1　报告提交后写研究事件

修改 `apps/api/src/research/service.ts`、`apps/api/src/research/repository.ts`、`apps/api/src/research/types.ts`、`apps/api/src/routes/research.ts`、`apps/api/src/routes/task.ts`、`apps/worker/src/handlers/backtest-handler.ts`。测试 `apps/api/tests/routes/research.test.ts`、`apps/api/tests/storage/research-repo.test.ts`。

- [ ] 测试报告提交成功、研究入库首次失败时报告依旧可读，重放后事件正好一条。请求中的手工灵感策略 ID 必须存在于目录，历史无归属 Git 事件仍可人工关联。执行 `pnpm --filter @quant/api exec vitest run tests/routes/research.test.ts tests/storage/research-repo.test.ts` 观察失败。
- [ ] API 从已持久的成功运行重建 `backtest_completed` 事件，事件载荷使用 `{strategyId,runId,taskId,reportId}`，保留指标摘要。重复上报通过既有唯一 `dedupeKey` 消解。对尚无完成事件的已完成运行，独立于回测重放，启动时及后续轮询可补录。手工灵感沿用请求字段 `strategy` 传注册 `strategyId`，服务端按目录校验，旧自由文本事件保留原记录供人工归类。

```ts
await research.ingestEvent({
  eventType: 'backtest_completed',
  dedupeKey: `backtest_completed:${taskId}`,
  payload: { strategyId, runId, taskId, reportId, metrics },
  occurredAt: completedAt,
});
```

- [ ] 重跑上述测试，联调 Web 研究事件直达链接。提交 `feat(research): link candidates to persisted runs`。

### 任务 4.2　退役同步组件

修改 `apps/worker/src/handlers/backtest-handler.ts`、`apps/worker/tests/backtest-handler.test.ts`、`packages/strategy-runtime/quantforge_strategy/cli.py`、`.github/workflows/ci.yml`、`.github/workflows/ralph.yml`、`scripts/check-env.ps1`、`scripts/ralph/AGENT_PROMPT.md`、`.env.example`。删除旧 CLI 实现 `packages/strategy-runtime/quantforge_strategy/commands/sync_backtest.py` 与已跟踪的 `packages/obsidian-sync` 包。同步受边界变化影响的 `README.md`、`AGENT.md`、`AGENTS.md`、`docs/dev-workflow.md`、`docs/startup-troubleshooting.md` 和引用该包的子项目规则。

- [ ] 在 Worker 回测测试中以已验收输入验证 Python 只收到必须的执行调用，研究记录由 API 关联。执行 `pnpm --filter @quant/worker exec vitest run tests/backtest-handler.test.ts`，旧同步调用使测试失败。
- [ ] 移除 Worker 对旧 CLI 命令的调用和 CLI 分派条目。参考 `git ls-files packages/obsidian-sync` 逐个删除该包的跟踪文件，避免覆盖工作区其他文件。同步安装与启动配置，历史计划和日志保留原文。
- [ ] 重跑 Worker 测试和 `python -m pytest packages/strategy-runtime/tests/test_cli.py`。执行 `rg -n 'syncBacktest|quantforge-obsidian|OBSIDIAN_API_' apps packages .github .env.example scripts/check-env.ps1 scripts/ralph/AGENT_PROMPT.md`，预期当前运行路径无匹配。提交 `chore: retire Obsidian sync`。

<a id="phase-6"></a>

## 阶段 6　配置目标环境和全链路验收

### 任务 6.1　生产入口与进程边界

修改 `apps/api/src/index.ts`、`apps/api/src/app.ts`、`apps/api/package.json`、`apps/worker/src/main.ts`、`apps/worker/src/db-path.ts`、`.env.example`，在 `apps/api/tests/app.test.ts` 增加错误配置、探活、内部端点和凭据覆盖。

- [ ] 测试 API 非开发运行时错误配置会拒绝启动。公共探活不泄露路径和凭据，内部任务和研究路由无 Worker 凭据返回 401，可信 Worker 可调用。运行 `pnpm --filter @quant/api exec vitest run tests/app.test.ts` 检查失败。
- [ ] API 和 Worker 统一消费 `QUANT_DB_PATH`、`QUANT_SNAPSHOT_DIR` 和 `PYTHON_PATH`。业务库路径 `QUANT_API_DB_PATH` 仅 API 使用，Worker 使用 `API_BASE_URL` 与 API 通信。新增 `QUANT_API_HOST`、`QUANT_API_PORT`、`QUANT_WORKER_TOKEN`。默认监听 `127.0.0.1`。Worker 用 `Authorization: Bearer`，API 在 `/api/internal` 路由注册鉴权。由部署进程注入环境变量，`.env.example` 给空值和配置说明。现有 workspace 包导出 TS，启动命令使用 `pnpm --filter @quant/api start` 和 `pnpm --filter @quant/worker start` 对应的 `tsx` 入口，部署安装包含运行所需的 `tsx`。开发和 CI 保持 `pnpm build` 验收。
- [ ] 现有反向代理部署 `apps/web/dist`，同源转发 `/api` 到回环端口，明确拒绝公网 `/api/internal/`。SSE 响应禁用缓存和缓冲，保持代理超时大于心跳周期。API 和 Worker 分别记录可识别的启动和失败日志，Worker 心跳使 API 能报告其在线状态。外部代理的配置路径从目标服务器现状确定。
- [ ] 重跑 API 测试，`pnpm build` 验证全部入口。提交 `feat(ops): configure research service boundaries`。

### 任务 6.2　从备份恢复并用真实数据跑烟测

创建 `scripts/smoke-research.mjs`，修改 `docs/dev-workflow.md` 增加现有部署方式的使用说明。目标服务器操作在阶段 5 数据验收完成后执行。

- [ ] 写烟测命令 `node scripts/smoke-research.mjs --base-url "$QF_BASE_URL" --symbol "$QF_PILOT_SYMBOL" --benchmark "$QF_PILOT_BENCHMARK" --start "$QF_PILOT_START" --end "$QF_PILOT_END" --execution "$QF_PILOT_EXECUTION"`。`--execution` 是验收输入 JSON 文件，包含 `initialCash,commissionRate,minCommission,stampTaxRate,slippageRate,participationRate`，取值与已核对模型一致。脚本从 `GET /api/strategies/dual_ma/config` 取得 `configSnapshot.hash`，提交预检和同一幂等键的两次提交，使用 SSE 寻找 `resultId`，并核对 `/api/runs/:runId` 和 `/api/reports/:id`。输出 `runId`、`snapshotId`、`reportId` 和结果，禁止输出凭据。超时或 HTTP 错误以非零退出码报告失败。

```js
assert.equal(repeated.taskId, first.taskId);
assert.equal(run.runInput.snapshotId, preflight.snapshotId);
assert.equal(run.reportId, reportId);
assert.equal(report.id, reportId);
```

- [ ] 在目标环境先用 SQLite 在线备份与已引用快照复制到临时目录，恢复副本后执行启动迁移。验证历史配置和报告可读、已记录的快照哈希正确，原业务文件路径不用于验证。
- [ ] 用对账通过的正式行情运行脚本，并从生产站点浏览器验收策略页直达、选定标的和区间、预检、回测、SSE、报告刷新、研究链接和同工作台再次运行。用缺口区间验证页面提示与 API 拦截。停 Worker 验证已领取任务可恢复，重启 API 和 Worker 后再次查询同一组 ID。`curl -i "$QF_BASE_URL/api/internal/tasks/pending"` 应由外部代理拒绝。保留一次浏览器运行的 ID、快照、报告及数据对账结果。
- [ ] 确认迁移和 smoke 只依赖正式入口。提交 `test(ops): verify research release on a target deployment`。通过阶段 5 和 6 验收后开放首版入口。
