# QuantForge 网站结构与研究记录实施计划

> 执行此计划时使用 superpowers:subagent-driven-development 或 superpowers:executing-plans，按复选框逐项实施。

**目标**　用稳定 URL 连接策略、工作台、运行、任务、报告和研究记录，按实际能力开放首版功能。

**架构**　Web 复用 React、Vite、浏览器 History API 与现有 API 客户端。Python 提供策略角色与能力声明，API 将声明与首版发布范围合并。运行和报告状态以服务端记录为准。

**技术栈**　TypeScript、React、Fastify、Python、Vitest、Testing Library、pytest。

---

规格见 [QuantForge 首版研究闭环与上线设计](../specs/2026-12-16-research-release-design.md)。计划覆盖阶段 1 网站结构和阶段 4 研究 UI。任务 1–3 可使用现有后端及隔离测试数据验收。任务 4、5 在核心链路端点可用后接入并验收真实提交。任务 6 的选择器可先开发，运行、任务、报告的事件跳转依赖阶段 4 生产者写入标识。

## 文件归属

| 文件                                                                                                                                                                                                  | 职责                                         |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `packages/strategy-runtime/quantforge_strategy/meta.py`、`packages/strategies/quantforge_strategies/combined/dual_ma.py`、`packages/strategy-runtime/quantforge_strategy/commands/list_strategies.py` | 声明策略能力，输出实际角色、类型和模式       |
| `apps/api/src/services/strategy-sync.ts`、`apps/api/src/routes/strategy.ts`                                                                                                                           | 保真同步策略目录，与核心运行共用首版开放判断 |
| `apps/web/src/navigation.ts`、`apps/web/src/App.tsx`、`apps/web/src/hooks/useResearchWorkflow.ts`                                                                                                     | URL、页面分派、浏览器历史                    |
| `apps/web/src/api/strategies.ts`、`apps/web/src/hooks/useStrategies.ts`、`apps/web/src/components/strategy-grid-new.tsx`                                                                              | 策略目录和能力提示                           |
| `apps/web/src/components/data-coverage.tsx`、`apps/web/src/components/experiment-table.tsx`、`apps/web/src/data/zh.ts`、`apps/web/src/data/en.ts`                                                     | 数据、实验和首页的真实状态                   |
| `apps/web/src/api/runs.ts`、`apps/web/src/hooks/useBacktestRun.ts`、`apps/web/src/components/workspace-page.tsx`                                                                                      | 预检、运行、重试及恢复                       |
| `apps/web/src/api/reports.ts`、`apps/web/src/api/tasks.ts`、`apps/web/src/components/backtest-history.tsx`、`apps/web/src/components/report.tsx`                                                      | 运行记录、任务详情与唯一报告                 |
| `apps/web/src/api/research.ts`、`apps/web/src/hooks/useResearchSessions.ts`、`apps/web/src/components/research-page.tsx`                                                                              | 按策略选择和筛选研究，记录间跳转             |

## 任务 1　输出真实策略角色和首版运行能力

**文件**　修改 `packages/strategy-runtime/quantforge_strategy/meta.py`、`packages/strategy-runtime/quantforge_strategy/commands/list_strategies.py`、`packages/strategies/quantforge_strategies/combined/dual_ma.py`、`apps/api/src/services/strategy-sync.ts`、`apps/api/src/routes/strategy.ts`。扩展 `packages/strategy-runtime/tests/test_cli_list_strategies.py`、`apps/api/tests/services/strategy-sync.test.ts` 和 `apps/api/tests/routes/strategy.test.ts`。

- [ ] 添加角色和能力回归测试。CLI 测试使用真实注册表；HTTP 测试沿用现有的 `buildApp` 和 `strategySyncService` fixture。

```python
from quantforge_strategy.commands.list_strategies import run_list_strategies


def test_release_catalog_preserves_component_roles():
    entries = {row["name"]: row for row in run_list_strategies({})["data"]}
    assert entries["dual_ma"]["capability"]["role"] == "standalone"
    assert entries["dual_ma"]["capability"]["canBacktest"] is True
    assert entries["dual_ma"]["capability"]["canDiagnose"] is False
    assert entries["momentum_selector"]["capability"]["role"] == "selector"
    assert entries["momentum_selector"]["capability"]["canBacktest"] is False
    assert entries["ma_crossover"]["capability"]["role"] == "timing"
```

在 HTTP fixture 同时放入 `dual_ma`、`rsi` 和 `momentum_selector`。给组件故意配合法的研究分类，断言 API 仍返回 `COMPONENT_ONLY`，且 `role` 保持 `selector`。让 `rsi` 声明独立回测，断言发布范围之外返回 `NOT_RELEASED`。断言 `kind` 与 `modes` 等于 Python 输出。

- [ ] 运行 `python -m pytest packages/strategy-runtime/tests/test_cli_list_strategies.py -q` 和 `pnpm --filter @quant/api test -- tests/services/strategy-sync.test.ts tests/routes/strategy.test.ts`。预期新断言因缺少 `capability` 或角色被覆盖失败。
- [ ] 在 Python `StrategyMeta` 增加默认空的能力声明，仍用原始 `kind` 和 `modes` 表达其原有语义。CLI 根据 `Strategy`、`CompositeStrategy`、`SelectorStrategy`、`TimingStrategy` 和 `PositionStrategy` 基类确定角色，优先完整策略。`dual_ma` 虽然目前的 `kind` 是 `timing`，实际继承 `Strategy`，因此角色为 `standalone`。`dual_ma` 声明 A 股日线、独立回测和无诊断，其余策略按实际声明。将声明映射为如下 API 类型。

```python
# quantforge_strategy/meta.py
@dataclass(frozen=True)
class StrategyCapabilityDeclaration:
    can_backtest: bool = False
    can_diagnose: bool = False
    markets: tuple[str, ...] = ()
    timeframes: tuple[str, ...] = ()

# StrategyMeta 的末尾字段
capability: StrategyCapabilityDeclaration = field(default_factory=StrategyCapabilityDeclaration)

# DualMAStrategy.meta 传入 StrategyMeta 的字段
capability=StrategyCapabilityDeclaration(
    can_backtest=True, markets=("CN_A",), timeframes=("1d",)
),
```

```python
# list_strategies.py 的 CLI 字段投影
def _strategy_role(instance) -> str:
    if isinstance(instance, (Strategy, CompositeStrategy)):
        return "standalone"
    if isinstance(instance, SelectorStrategy):
        return "selector"
    if isinstance(instance, TimingStrategy):
        return "timing"
    if isinstance(instance, PositionStrategy):
        return "position"
    raise TypeError(type(instance).__name__)


# 循环中把原先直接 append 的字典绑定给 entry，更新字段后再 append
role = _strategy_role(instance)
declaration = meta.capability
entry.update({
    "kind": meta.kind.value,
    "modes": [mode.value for mode in meta.modes],
    "capability": {
        "role": role,
        "canBacktest": role == "standalone" and declaration.can_backtest,
        "canDiagnose": declaration.can_diagnose,
        "markets": list(declaration.markets),
        "timeframes": list(declaration.timeframes),
    },
})
```

```ts
export interface StrategyCapability {
  role: 'standalone' | 'selector' | 'timing' | 'position';
  canBacktest: boolean;
  canDiagnose: boolean;
  markets: 'CN_A'[];
  timeframes: '1d'[];
  warmupBars?: number;
  unavailableReason?: 'COMPONENT_ONLY' | 'NOT_RELEASED' | 'CAPABILITY_UNAVAILABLE';
}
```

在目录路由映射中，组件使用 `COMPONENT_ONLY`，没有可读取声明的记录使用 `CAPABILITY_UNAVAILABLE`，完整但尚未开放的策略使用 `NOT_RELEASED`。沿用 `backtestable` 和 `workflowReady` 供旧客户端读取，新工作台使用 `capability`。核心链路接入时，目录与提交端共用同一服务端首版判断。`warmupBars` 是可选展示值。正式预检由服务端按保存后的慢均线配置计算所需暖机长度，浏览器以预检输出为准。

- [ ] 重新运行两个测试命令并执行 `pnpm --filter @quant/api build`。预期目录投影通过，配置及预览路由仍工作，Python 仍可列出未开放的策略。

## 任务 2　策略库、稳定 URL 与历史详情入口

**文件**　新增 `apps/web/src/navigation.ts`、`apps/web/tests/navigation.test.ts`。修改 `apps/web/src/App.tsx`、`apps/web/src/hooks/useResearchWorkflow.ts`、`apps/web/src/api/strategies.ts`、`apps/web/src/hooks/useStrategies.ts`、`apps/web/src/components/strategy-grid-new.tsx`、`apps/web/src/components/backtest-history.tsx`、`apps/web/tests/strategy-page.test.tsx` 和中英文文案。

- [ ] 先写 URL 的往返测试、策略组件仍然可见但不可运行的交互测试，以及现有报告和任务按 ID 直开的测试。验收 URL 使用下表的键。缺省 URL 进入策略库，旧报告保留原 `reportId`。

| 页面           | URL 示例                             | 首阶段加载                                                           |
| -------------- | ------------------------------------ | -------------------------------------------------------------------- |
| 策略库         | `?page=strategy`                     | `GET /api/strategies`                                                |
| 策略工作台     | `?page=workspace&strategyId=dual_ma` | 策略目录、保存的配置和草稿预览。任务 4 允许附加 `runId` 恢复当前运行 |
| 回测记录       | `?page=backtest`                     | 既有报告摘要。任务 5 接入运行记录                                    |
| 回测运行       | `?page=backtest&runId=run-1`         | 等待运行接口时显示实际不可用状态                                     |
| 回测报告       | `?page=backtest&reportId=report-1`   | `GET /api/reports/report-1`                                          |
| 数据中心       | `?page=data`                         | 已有覆盖查询或空态                                                   |
| 任务中心与任务 | `?page=jobs&taskId=task-1`           | `GET /api/tasks/task-1`                                              |
| 研究沉淀       | `?page=research&strategyId=dual_ma`  | 研究列表。任务 6 接入策略筛选                                        |

```ts
import { expect, it } from 'vitest';
import { hrefFor, readLocation } from '../src/navigation';

it('按真实 ID 还原工作台和报告', () => {
  const workspace = { page: 'workspace', strategyId: 'dual_ma' } as const;
  const report = { page: 'backtest', reportId: 'report-1' } as const;
  expect(readLocation(hrefFor(workspace))).toEqual(workspace);
  expect(readLocation(hrefFor(report))).toEqual(report);
  expect(readLocation('?page=missing')).toEqual({ page: 'strategy' });
});
```

- [ ] 执行 `pnpm --filter @quant/web test -- tests/navigation.test.ts tests/strategy-page.test.tsx`。预期导航模块尚不存在，能力与原有 `workflowReady` 冲突时的 UI 测试失败。
- [ ] 实现导航，`hrefFor` 用 `URLSearchParams` 编码，`readLocation` 只保留当前页面允许的键。报告和运行详情各有自己的标识，同一 URL 同时包含两个时优先报告。对应用内正常点击使用 `history.pushState` 并更新状态，订阅 `popstate`。复用 HTML 链接实现复制和新标签页，保留浏览器的组合键点击行为。

```ts
export type ResearchLocation =
  | { page: 'strategy' | 'data' | 'dashboard' | 'settings' }
  | { page: 'workspace'; strategyId?: string; runId?: string }
  | { page: 'backtest'; runId?: string; reportId?: string }
  | { page: 'jobs'; taskId?: string }
  | { page: 'research'; strategyId?: string };

export function hrefFor(location: ResearchLocation): string {
  const params = new URLSearchParams({ page: location.page });
  if ('strategyId' in location && location.strategyId)
    params.set('strategyId', location.strategyId);
  if ('runId' in location && location.runId) params.set('runId', location.runId);
  if ('reportId' in location && location.reportId) params.set('reportId', location.reportId);
  if ('taskId' in location && location.taskId) params.set('taskId', location.taskId);
  return '?' + params.toString();
}

export function readLocation(search: string): ResearchLocation {
  const params = new URLSearchParams(search);
  const page = params.get('page');
  const id = (key: string) => params.get(key)?.trim() || undefined;
  switch (page) {
    case 'workspace':
      return {
        page,
        ...(id('strategyId') && { strategyId: id('strategyId') }),
        ...(id('strategyId') && id('runId') && { runId: id('runId') }),
      };
    case 'backtest':
      if (id('reportId')) return { page, reportId: id('reportId') };
      return { page, ...(id('runId') && { runId: id('runId') }) };
    case 'jobs':
      return { page, ...(id('taskId') && { taskId: id('taskId') }) };
    case 'research':
      return { page, ...(id('strategyId') && { strategyId: id('strategyId') }) };
    case 'dashboard':
    case 'data':
    case 'settings':
      return { page };
    default:
      return { page: 'strategy' };
  }
}
```

- [ ] `useStrategies` 映射并保留组件。目录展示研究方法、组件角色、市场、周期、数据要求及中文不可用原因，未声明能力时显示「运行能力暂不可用」。能独立运行的完整策略可进入工作台。手工访问不可运行的策略时显示原因并保持返回策略库的链接。直接进入无 ID 的工作台显示选策略入口。加载期间保留加载提示，已完成查询后才区分没有记录、ID 不存在、接口错误。
- [ ] 顶栏提供策略库、回测记录、数据中心、任务中心和研究沉淀。工作台通过策略进入，首页和语言设置有各自入口。因子任务、组合、AI 训练等未开放能力的页面不进入首版导航。报告列表默认展示真实报告记录，点选后才加载单份详情。任务详情使用 `fetchTask`，不以 `id` 反推报告是否存在。
- [ ] 复跑测试并增加 `pnpm --filter @quant/web test -- tests/useStrategies.test.ts tests/use-research-workflow.test.ts`。预期通过已有报告直达、未知 ID 空态、`popstate` 恢复与策略能力测试。

## 任务 3　首阶段真实数据与空态

**文件**　修改 `apps/web/src/App.tsx`、`apps/web/src/components/data-coverage.tsx`、`apps/web/src/components/experiment-table.tsx`、`apps/web/src/data/zh.ts` 和 `apps/web/src/data/en.ts`。新增 `apps/web/tests/release-empty-states.test.tsx`。

- [ ] 测试 API 返回空列表时没有演示标的、覆盖率、运行任务数和实验结果。给任务列表 fixture 一个无 `progress` 的 `running` 任务，断言界面显示进行中；提供 `progress: 17` 时应显示 `17%`。运行 `pnpm --filter @quant/web test -- tests/release-empty-states.test.tsx`，预期静态覆盖和固定进度断言失败。
- [ ] 数据页删除 `MOCK_MARKETS`。从 `GET /api/data/instruments` 获取真实标的。有完整的来源、标的与日期参数时查询现有 `GET /api/data/coverage`。仅在明确的证券、来源和日期下显示查询得到的原始计数，`totalExpected === 0` 或接口没有可信证券级覆盖时显示「没有可验证覆盖」。删除运行状态的静态 hero 文案，状态由读取得到的记录计算。
- [ ] 阶段 5 上线接线使用 `GET /api/data/research-instruments` 获取有记录的标准证券代码、交易所和支持周期，使用 `GET /api/data/research-coverage?symbol&benchmark&start&end` 显示实际区间、缺口和最近同步状态。日期传上海交易日 `YYYY-MM-DD`，证券和基准携带交易所后缀。`unavailable`、`incomplete` 与最近同步失败分别展示，保留最近一次已确认覆盖。工作台标的选项复用该列表，提交由核心链路预检决定。此项随接入计划验收。

```tsx
const progress = typeof task.progress === 'number' ? task.progress : undefined;
const progressView =
  task.status !== 'running' ? null : progress === undefined ? (
    <span>{copy.taskRunning}</span>
  ) : (
    <progress aria-label={copy.taskProgress} value={progress} max={100} />
  );
```

- [ ] 删除 `MOCK_EXPERIMENTS`，将对比入口放到回测记录。报告具备相同频率、投资区间、基准标识和指标口径时允许比较。先读取报告，逐项确认比较依据。有报告但缺其中一项时展示原因。若历史记录尚无完整口径，列表仍可读，比较区域为空态。
- [ ] 运行 `pnpm --filter @quant/web test -- tests/release-empty-states.test.tsx`。再以可返回真实零项的测试 API 打开页面，检查数据中心、任务中心、回测记录及实验对比没有演示数字。阶段 1 到此验收目录、页面职责及直达，当前旧工作台的任务提交按钮关闭，直到任务 4 接上数据预检和正式提交。

## 任务 4　接入预检、回测、重试与状态恢复

**依赖**　核心链路提供运行 API、任务契约、正式预览与可核算样本。此任务更新 `apps/web/src/components/workspace-page.tsx`、`apps/web/src/api/client.ts`、`apps/web/src/api/tasks.ts`。新增 `apps/web/src/api/runs.ts`、`apps/web/src/hooks/useBacktestRun.ts`，扩展 `apps/web/tests/workspace-page.test.tsx`。

- [ ] 先更新工作台测试。用预检 `422` fixture 断言显示问题日期且提交接口未调用。预检成功后改标的或日期，断言快照即时作废。同一次提交双击和无响应重发时 API 观察到同一幂等键，成功后用户主动发起新实验时键不同。再测试初始 `GET task` 已完成和 SSE 断线补读两条路径。
- [ ] 执行 `pnpm --filter @quant/web test -- tests/workspace-page.test.tsx`。预期旧实现仍直接提交任务、没有预检阻断和恢复行为。
- [ ] 补齐 `runs.ts` 请求类型和客户端。已有 `ApiError` 增加只在错误路径解析的响应体，调用者可读取 `code`、`message` 和 `issues`。可验证预检表单字段、草稿与正式预览的区别。

```ts
import { apiGet, apiPost } from './client';

export interface RunDraft {
  strategyId: string;
  configHash: string;
  symbol: string;
  benchmark: string;
  startDate: string;
  endDate: string;
  initialCash: number;
  commissionRate: number;
  minCommission: number;
  stampTaxRate: number;
  slippageRate: number;
  participationRate: number;
}

export interface PreparedRun {
  runInputId: string;
  snapshotId: string;
  startDate: string;
  endDate: string;
  warmupStartDate: string;
}

export type RunStatus = 'pending' | 'running' | 'completed' | 'failed';

export interface RunAttempt {
  runId: string;
  taskId: string;
  status: RunStatus;
}

export interface RunSummary extends RunAttempt {
  strategyId: string;
  retryable: boolean;
  reportId?: string;
  submittedAt: number;
  error?: string;
}

export interface RunDetail extends RunSummary {
  runInput: Record<string, unknown>;
}

export interface PreflightError {
  code: string;
  message: string;
  issues: Array<{ code: string; date?: string; message: string }>;
}

export const preflightRun = (draft: RunDraft) => apiPost<PreparedRun>('/runs/preflight', draft);
export const startRun = (runInputId: string, idempotencyKey: string) =>
  apiPost<RunAttempt>('/runs', { runInputId, idempotencyKey });
export const retryRun = (runId: string, idempotencyKey: string) =>
  apiPost<RunAttempt>('/runs/' + encodeURIComponent(runId) + '/retry', { idempotencyKey });
export const fetchRun = (runId: string) => apiGet<RunDetail>('/runs/' + encodeURIComponent(runId));
```

- [ ] 工作台的配置、数据检查及预览区域使用同一个当前表单。按能力和数据覆盖提供可用标的和频率，首版仅展示日线。保留日期选择器的 `YYYY-MM-DD` 原值，由 API 按上海日期解释。使用保存后的 `ConfigSnapshot.hash`。提交前显示已通过预检的使用区间、暖机和快照。调用 `GET /api/runs/preview/:runInputId` 获取正式图表数据，`POST /api/strategies/:name/preview` 的旧输出标注草稿，传参使用同一证券和周期。任何参与 `RunDraft` 的字段变化清掉 `PreparedRun`，旧请求完成时按递增请求版本丢弃陈旧响应。诊断能力为假时展示不可用，`dual_ma` 不挂接旧通用诊断。
- [ ] `useBacktestRun` 保存一次提交意图的 `crypto.randomUUID()`，同步锁防止 React 下一帧前二次进入。网络错误保留键用于原意图重发，用户主动开始下一次实验时重建键。收到 `runId` 和 `taskId` 后保留工作台表单，在当前 URL 添加 `runId`，同时显示任务和运行直达入口。刷新时先读运行，核对 `strategyId` 相符后订阅当前任务。失败重试改用 `retryRun`，沿用 `runId`、以新 `taskId` 订阅。传输重发沿用同一次重试的幂等键。终态后解除执行锁并开放再次发起。
- [ ] 根据服务器任务状态渲染步骤。打开或重连时先 `fetchTask(taskId)`；`pending/running` 时订阅 SSE，`progress` 缺失显示进行中。`resultId` 且 `resultType === 'backtest'` 时缓存唯一报告入口，连接断开先重读任务。若终态缺即时事件，按所在运行调用 `fetchRun` 取得已持久化的 `reportId`。离开页面关闭订阅，忽略已切换任务的请求响应。旧失败尝试继续按 `taskId` 打开。
- [ ] 复跑工作台测试。手动用完整和缺失样本运行预检，验证缺失预检提交 422、没有新增任务。完整样本成功后在同一工作台改参数并创建不同的 `runId`。

## 任务 5　运行历史和持久化报告

**依赖**　核心链路的 `GET /api/runs`、`GET /api/runs/:runId` 和 `GET /api/reports/:reportId`。修改 `apps/web/src/api/runs.ts`、`apps/web/src/api/reports.ts`、`apps/web/src/components/backtest-history.tsx`、`apps/web/src/components/report.tsx`、`apps/web/src/hooks/useResearchWorkflow.ts`、`apps/web/src/App.tsx`。新增 `apps/web/tests/run-history.test.tsx`，扩展 `apps/web/tests/report.test.tsx`。

- [ ] 测试相同 `runId` 的两次尝试只出现一条运行记录，两个 `taskId` 都可直达。成功 SSE 提供 `resultId: report-1` 时立即以该 ID 取报告，历史打开与刷新显示同一个真实手续费和参数值。旧报告缺失时渲染历史字段缺失，数值 0 仍显示数值。
- [ ] 执行 `pnpm --filter @quant/web test -- tests/run-history.test.tsx tests/report.test.tsx`。预期新测试因列表只按任务生成、临时报告 ID 或字段被默认值覆盖而失败。
- [ ] `fetchRuns` 支持 `strategyId/status/from/to`，列表按服务端提供的 `runId` 渲染并链接报告和任务。行内优先展示当前尝试的真实状态。工作台按当前策略查询自己的历史。既有旧报告以原 ID 从报告归档打开，无 `runId` 时显示历史标识缺失。任务中心只在当前尝试失败且 API 返回 `retryable === true` 时提供重试动作。没有子任务进度时显示进行中。

```ts
type RunFilters = {
  strategyId?: string;
  status?: RunStatus;
  from?: string;
  to?: string;
};

export function fetchRuns(filter: RunFilters = {}): Promise<RunSummary[]> {
  const search = new URLSearchParams();
  if (filter.strategyId) search.set('strategyId', filter.strategyId);
  if (filter.status) search.set('status', filter.status);
  if (filter.from) search.set('from', filter.from);
  if (filter.to) search.set('to', filter.to);
  const query = search.toString();
  return apiGet<RunSummary[]>('/runs' + (query ? '?' + query : ''));
}
```

- [ ] 删除工作台结果映射中 `Date.now()` 报告 ID 和前端自填默认运行参数。新报告读服务端 `reportData` 与实际运行输入。适配旧报告只补可明确识别的展示状态。报告的费用、收益、胜率、基准和实验比较读取同一数据；不可计算显示未计算，历史缺项显示历史记录缺失。通过 `value == null` 检查字段缺失，数值 `0` 保留。数据不齐的报告保留原样可读，按任务 3 的条件禁用比较。
- [ ] 复跑两组测试。以一个成功和一个失败可重试的运行核验浏览器直达、刷新、回退、重试和旧尝试，确认失败的尝试没有生成报告。抓取浏览器网络请求确认完成 SSE、回测记录和直达都读取同一报告 ID。

## 任务 6　研究记录关联策略、运行和报告

**依赖**　阶段 4 后端保留 `/api/research`，新回测完成事件提供 `strategyId/runId/taskId/reportId`，报告保存后可靠写入。修改 `apps/web/src/api/research.ts`、`apps/web/src/hooks/useResearchSessions.ts`、`apps/web/src/components/research-page.tsx`、`apps/web/src/App.tsx`、`apps/web/src/data/zh.ts`、`apps/web/src/data/en.ts` 和 `apps/web/tests/research-page.test.tsx`。

- [ ] 增加选择策略、历史及新事件的交互测试。用真实目录形状渲染 `dual_ma`，选择时保存请求使用注册 ID。测试新事件的三个链接，以及历史事件仅有 `taskId` 的情况。测试未知策略文本仍能在旧研究记录里读取，未归类 Git 事件仍可归类。
- [ ] 执行 `pnpm --filter @quant/web test -- tests/research-page.test.tsx`。预期自由文本输入仍存在，事件缺少链接。
- [ ] 用 `GET /api/strategies` 数据提供策略选择器和研究页筛选。选项值使用已有列表的 `StrategyRow.id`，标题展示策略名。现有灵感端点的 wire 字段 `strategy` 传注册 ID，为旧记录兼容继续读取 `session.strategy`。工作台能按当前 ID 打开研究沉淀，研究页使用 URL 过滤列表，保留未归类的 Git 区域和人工归类动作。加载失败显示错误和重试，不吞成空列表。回测事件按显式 ID 添加链接。

```tsx
const { runId, taskId, reportId } = event.payload;
return (
  <div>
    {typeof runId === 'string' && runId && (
      <a href={hrefFor({ page: 'backtest', runId })}>{copy.openRun}</a>
    )}
    {typeof taskId === 'string' && taskId && (
      <a href={hrefFor({ page: 'jobs', taskId })}>{copy.openTask}</a>
    )}
    {typeof reportId === 'string' && reportId && (
      <a href={hrefFor({ page: 'backtest', reportId })}>{copy.openReport}</a>
    )}
  </div>
);
```

- [ ] 复跑研究页测试。以无 Obsidian 配置的真实回测生成报告，使用任务 ID 核对研究事件的一致性，从该事件分别打开运行、成功任务和报告。验证旧事件省略缺失链接，原有候选仍可编辑。

## 分阶段验收

- [ ] **阶段 1**　仅以现有 API 和受控测试数据验证策略入口、URL、真实空态和旧报告读取。确保组件和未开放策略可见且说明原因。阶段 1 的运行入口等待正式预检。
- [ ] **核心链路集成**　用已核算的样本走通可运行策略、预检、正式预览、回测、持续进度、刷新恢复、同页下一轮和报告直达。越界请求没有生成任务，断线后状态可恢复。
- [ ] **阶段 4**　回测、报告、任务和研究记录互相可达，历史记录继续可读，未归类 Git 可以人工处理。
- [ ] 从 `apps/web` 运行 `npm test`、`npm run build`、`npm list --depth=0`。根目录运行 `pnpm --filter @quant/api test`。用 `git diff --check` 检查空白。每项实现只暂存自己的文件，按仓库约定在 `changer` 分支提交。
