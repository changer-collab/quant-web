# QuantForge 前端优化实施计划

> 按任务执行并记录验收结果。可用 subagent-driven-development 分派各项实现和复核。

**目标**是让用户查清行情覆盖、就地恢复失败的读取，并使用已通过预检的输入完成回测和核对报告。按任务 1 → 2 → 4 → 3 → 5 交付，优先打通覆盖查询和工作台预检。 [前端设计](../specs/2026-12-16-frontend-optimization-design.md) · [项目路线图](../../roadmap.md)

**实现边界**为 `apps/web`。通过现有 React 状态、TypeScript API 客户端、CSS Modules 和中英文案实现。验收使用 A 股日线、单标的、非 AI 的 `dual_ma`。数据从 QuantForge 已有接口读取，AiStock 提供上游行情。应用使用真实数据，测试可构造接口响应和乱序请求。

从已修复公网渲染的 `changer-deploy-validation` 版本与已批准 Spec 开始。以下 Vitest 命令在 `apps/web` 下执行。每项先确认对应回归在现有实现上失败，再补齐行为并复测，通过后提交该项。

## 阶段 1　数据中心

### 任务 1　复用研究行情查询和覆盖展示

改动 `apps/web/src/api/runs.ts`、`apps/web/src/components/data-coverage.tsx`、`apps/web/src/styles/data-coverage.module.css`、`apps/web/src/components/run-workspace.tsx` 及 `apps/web/src/data/{types,zh,en}.ts`。新增针对覆盖查询的用例，并调整 `apps/web/tests/release-empty-states.test.tsx` 中数据中心的验收。

- [ ] 在 `apps/web/tests/data-coverage.test.tsx` 构造日线与非日线标的，确认仅前者可选。填写 `600519.SH`、`000300.SH`、`2026-10-01`、`2026-12-15`，断言查询使用这四项国际标准日期与证券代码，成功后显示 49 个已记录交易日。用可控制的 Promise 让旧查询最后返回，断言页面只保留新查询的结果。先运行 `npm test -- tests/data-coverage.test.tsx tests/release-empty-states.test.tsx` 复现。
- [ ] 为现有 `fetchInstruments()` 补齐研究标的类型，在同一客户端新增 `fetchResearchCoverage(query: ResearchCoverageQuery): Promise<ResearchCoverage>`，参数为 `{ symbol, benchmark, start, end }`，四项均为字符串。结果消费 `status`、`source`、`symbol`、`benchmark`、`requested`、`actual` 和可空的 `lastSync`。复用该函数替换工作台中的内联覆盖请求。
- [ ] 基准默认 `000300.SH`，标的名称缺失时显示代码。起止日必填并校验顺序，直接传 `YYYY-MM-DD`。用提交时的筛选条件和请求序号关联结果，编辑表单后提示重新查询，处理 A → B → A 时较早响应晚到的情况。
- [ ] 展示三种覆盖结论、覆盖首尾日期、预期和已记录交易日、停牌天数、各类日期缺口、未知日历年份、数据来源及同步状态。同步失败时显示接口已有的失败日期和错误码。确认 `unavailable`、请求失败及无标的各有自己的文案。
- [ ] 重跑定向用例，提交 `fix(web): show research data coverage`。

覆盖响应的字段以现有路由为准。尤其要保留 `actual.missingDates`、`actual.missingBenchmarkDates`、`actual.unavailableDates` 和 `actual.unknownYears` 四个独立字段。 [QuantForge 研究数据路由](../../../apps/api/src/routes/data.ts)

## 阶段 2　加载诊断与局部重试

### 任务 2　保留请求错误的类型与归属

改动 `apps/web/src/api/client.ts`、`apps/web/src/hooks/useApi.ts`、`apps/web/src/api/{runs,reports,research,strategies,tasks}.ts` 及中英文案。创建 `apps/web/tests/api-client.test.ts` 和 `apps/web/tests/use-api.test.tsx` 专门覆盖当前用例遗漏的协议错误与并发顺序。

- [ ] 用真实 `Response` 构造 `401`、`403`、`404`、`503`、`200 text/html`、损坏 JSON、正确 JSON 中的非数组对象、`[]` 和删除成功的 `204`。用能被 AbortSignal 取消的 fetch 替身和假计时器验证超时，用拒绝的 Promise 验证断网。先运行 `npm test -- tests/api-client.test.ts tests/use-api.test.tsx` 复现。
- [ ] 保持 `ApiError(status, message, body)` 和 `body.code/message/issues` 兼容，增加可区分的认证、权限、找不到、HTTP、网络、超时和响应错误类型。普通读取采用统一超时，内容类型错误、JSON 解析失败和结构错误都能定位。列表端点检查数组以及页面直接依赖的最小结构，保留旧报告字段的兼容性。成功的无响应体操作直接返回，写入遵循既有提交方式。
- [ ] 让 `useApi(fetcher, autoLoad, requestKey?)` 保留结构化错误并继续返回 `data/loading/error/reload`。通过独立状态区分首次等待与成功的空值。同一查询刷新期间保留上次成功结果，切换键立即隐藏旧键的数据，仅接受最新请求。继续支持 `autoLoad = false` 的手动请求。
- [ ] 重跑定向用例。把现有 fetch 替身中依赖旧 `ok/json` 简化对象的用例改为真实 `Response`，保持既有 `ApiError`、策略读取、任务提交与 SSE 用例通过。提交 `fix(web): preserve request failures and response identity`。

### 任务 3　接通回测记录、研究沉淀与详情重试

改动 `apps/web/src/App.tsx`、`apps/web/src/hooks/{useResearchWorkflow,useResearchSessions,useBacktestRun}.ts`、`apps/web/src/components/{research-page,run-workspace,data-coverage}.tsx` 及中英文案。任务中心直接使用 `useTasks` 已有的 `reload`。

- [ ] 在 `apps/web/tests/release-empty-states.test.tsx` 拦截报告列表，断言运行历史仍出现，报告重试只再次请求报告。拦截研究目录和待归类事件，分别验证其余区块可读。扩展 `apps/web/tests/research-page.test.tsx`，模拟写入成功后刷新失败，断言重试只触发读取，保存态保持成功，已打开的详情及未提交编辑可继续查看。
- [ ] 回测记录始终挂载运行历史，报告列表及其下游实验对比单独管理状态。任务列表、报告与任务直达详情、策略库和运行详情展示分类提示。详情重试沿用当前 ID，保留 `404` 专用提示和防止旧 ID 响应覆盖的判断。数据中心两项读取分别重试，覆盖重试沿用失败时提交的筛选条件。
- [ ] 研究页拆除策略目录加载的整页门槛，把目录、记录、待归类事件各自接入状态与重试。目录失败时禁用依赖它的筛选与新增灵感。区分研究写入响应和刷新响应，操作成功后更新已返回的记录，再刷新相关区块。
- [ ] 运行详情的读取失败可就地刷新，重试读取只发 GET。同一运行已加载的详情继续显示，任务状态读取失败时在任务区提示。保留任务 SSE 的进度、终态报告 ID、断流后的 800 ms 查询回退和切换运行或卸载时的清理。启动及失败任务重试继续使用既有幂等键和并发提交锁。
- [ ] 扩展 `apps/web/tests/use-research-workflow.test.ts`、`apps/web/tests/use-tasks.test.ts`、`apps/web/tests/run-history.test.tsx`，覆盖详情同 ID 重试、旧 ID 晚到、任务读取失败后恢复、断流转回查询以及终态仍能打开正确报告。运行 `npm test -- tests/release-empty-states.test.tsx tests/research-page.test.tsx tests/use-research-workflow.test.ts tests/use-tasks.test.ts tests/run-history.test.tsx`，提交 `fix(web): isolate page loading and retries`。

## 阶段 3　工作台与报告明细

### 任务 4　拆分保存、覆盖摘要、预检和图表

改动 `apps/web/src/components/run-workspace.tsx`、`apps/web/src/api/strategies-config.ts`、`apps/web/src/data/{zh,en}.ts` 和 `apps/web/tests/run-history.test.tsx`。

- [ ] 把现有「保存并预检」回归改为独立动作。验证未持久化或已改参数时需要保存，已有持久化快照且参数一致时可直接预检。模拟 `409`，断言编辑值保留并可读取最新配置。模拟预检成功后图表失败，断言快照仍显示、开始按钮仍可点击、图表重试复用同一 `runInputId` 且预检请求只发一次。实现前运行 `npm test -- tests/run-history.test.tsx` 复现。
- [ ] 更新配置客户端的研究工作台调用，让加载及保存错误进入结构化状态，并兼容旧调用者。以保存响应中的配置哈希为准，冲突时显示读最新配置的入口，由用户确认后再次保存。
- [ ] 点击预检时，用当前表单和已保存哈希独立请求覆盖摘要和 `preflightRun()`。覆盖按钮只重试摘要。预检成功即保存 `PreparedRun` 到当前输入版本，显示快照 ID、正式起止日和暖机起始日。预检拒绝时显示 `issues`，禁用开始回测。
- [ ] 按当前预检 ID 加载正式图表，失败后提供只请求 `fetchRunPreview(id)` 的重试。草稿图继续单独查询近期行情并显示真实空态。任何运行参数、标的、日期、基准、费用或资金变化都使旧预检和正式图表失效。各阶段仅接受当前输入版本的响应。
- [ ] 增加两项回归，覆盖覆盖摘要失败但预检成功可运行，以及改参后旧预检或图表响应晚到。运行 `npm test -- tests/run-history.test.tsx tests/workspace-page.test.tsx`。通过后提交 `fix(web): decouple run preparation and preview`。

### 任务 5　整理报告摘要、交易明细和研究入口

改动 `apps/web/src/components/{persisted-report,run-workspace}.tsx`、`apps/web/src/styles/run.module.css`、`apps/web/src/data/{zh,en}.ts` 和 `apps/web/tests/run-history.test.tsx`。

- [ ] 构造一笔包含 `orderId` 的真实结构成交、对应委托、被拒委托和到期委托。另测 `[]`、仅含 `tradeStats` 的旧报告、字段缺失和费用或成交量为零。断言委托和成交表头、关联 ID、零值、空态和历史缺失文案。实现前运行 `npm test -- tests/run-history.test.tsx` 复现。
- [ ] 委托表读取 `id/submittedDate/attemptDate/side/quantity/filledQty/status/reason`，成交表读取 `date/side/price/quantity/commission/stampTax/totalFees/orderId`。空数组显示本次无记录，历史字段缺失显示未保存明细。部分无效字段采用缺失标识，原有汇总仍可查看。用局部容器支持窄屏横向滚动。
- [ ] 在摘要展示已有的累计收益、年化收益、基准收益、最大回撤、成交次数和费用。使用现有研究路由按策略筛选研究记录。完成态突出「查看回测报告」，并验证任务详情仍能查看运行进度和失败原因。
- [ ] 运行 `npm test -- tests/run-history.test.tsx tests/report.test.tsx`，通过后提交 `feat(web): show order and trade rows in persisted reports`。

以 `trade.orderId` 对应 `order.id` 核对关联。委托提交日、成交尝试日和实际成交日使用各自的字段。 [明细的生成位置](../../../packages/backtest-engine/quantforge_backtest/research.py)

## 合并与验收

- [ ] 在 `apps/web` 执行 `npm test`、`npm run build`、`npm list --depth=0`。检查改动文件的 Prettier 和 `git diff --check`。
- [ ] 在桌面和窄屏复测数据中心、回测记录、研究沉淀、任务中心、工作台和私有报告。使用 `600519.SH`、`000300.SH`、`2026-10-01` 至 `2026-12-15` 核对 49 个已记录交易日及零行情、基准缺口。对照真实报告核对界面上的成交数量、价格、费用和关联委托。
- [ ] 本地验证后通过 GitHub PR 评审合并。由合并提交构建并发布前端，复测公开演示和免登录工作台的访问入口，再重复浏览器验收。
