# QuantForge 项目实施计划

> 开始实施后，使用 subagent-driven-development 按任务分派并复核。复选框用于记录完成和验收结果。

**目标**是交付一条可用真实行情验证、可复跑、可比较并可沉淀结论的研究流程。先完成 A 股日线、单标的、非 AI 研究，再按验收结果开放其它能力。 [项目总 Spec](../specs/2026-12-17-quantforge-project-design.md) · [路线图](../../roadmap.md)

**实现边界**沿用 React 前端、Fastify API、SQLite 和独立行情快照、Worker 与 Python CLI。API 持久化运行和报告，数据中心读取与校验行情，Worker 编排执行，策略运行时与引擎负责策略和计算。沿用 strategyId、runId、taskId、reportId 和原快照。用户修改输入后发起新运行，执行重试沿用原输入和快照。

从已合入计划的 GitHub 分支建立实现工作树，再逐项复验现有行为。各任务通过定向测试后单独提交。涉及上线时，在本地验证后经 GitHub PR 合并，由服务器拉取合并版本构建与发布。分钟线、高频、多市场、模拟交易及实盘执行各自立项。AiStock 的修改和发布由 AiStock 负责人处理。

## 阶段 1 · 交付首版研究流程

### 1A · 前端研究路径

以现有前端实施计划为逐项实现清单。工作台与数据中心共用已有研究行情接口。并行任务 1B 验证数据更新，当前已冻结的双均线样本可独立验收 1A。 [前端详细计划](2026-12-17-frontend-optimization.md)

- [ ] 执行前端任务 1 和 2。数据中心显示标的、可核验区间、缺口日期及同步状态，客户端保留可判别的读取错误和请求归属。
- [ ] 执行前端任务 4。拆开配置保存、覆盖摘要、预检及正式图表。模拟预检成功后图表失败，确认图表重试沿用同一输入，仍可提交已通过预检的回测。
- [ ] 执行前端任务 3 和 5。报告、运行历史和研究记录可独立重试。报告展示摘要与委托、成交表，通过策略筛选直达研究沉淀。回测完成后突出单一的报告入口。
- [ ] 在 apps/web 执行 npm test、npm run build、npm list --depth=0。浏览器验收使用 dual_ma、600519.SH、000300.SH 和 2026-10-01 至 2026-12-15。覆盖应为 49 个交易日且个股与基准缺失均为零。另测缺口、图表断开、回测提交、刷新报告、真实成交对账及研究关联。

### 1B · 校验行情接入与增量同步

复用 AiStock 适配和同步入口、研究行情仓和快照。AiStock 只读导出或等价数据由对方负责人评估与发布，联调以交接的字段、单位和证据为准。 [字段交接](../../specs/2026-12-16-aistock-data-handoff.md) · [采集适配器](../../../services/data-collector/src/adapters/aistock.ts) · [同步入口](../../../services/data-collector/src/aistock-sync.ts) · [快照仓](../../../services/data-center/src/research-snapshot-store.ts)

- [ ] 先验收跨日增量、重复批次和失败重试。对同日日批执行两次得到同一结果。模拟日历或标的证据缺失，失败批次可定位日期且保留已确认水位。补齐该日后从上次水位续跑。
- [ ] 对账真实批次中的日期和证券身份、基准、成交量与成交额单位、前收、限价、停牌和公司行为。发布新修订后按旧摘要读取旧快照，并对比新旧数据。
- [ ] 跑通定向测试。交接数据和实际同步通过核验后，以实测覆盖和水位记录开启后续扩容。

```bash
pnpm --filter @quant/data-collector exec vitest run tests/aistock-adapter.test.ts tests/aistock-sync.test.ts
pnpm --filter @quant/data-center exec vitest run tests/storage/research-data-repo.test.ts tests/research-snapshot-store.test.ts
pnpm --filter @quant/api exec vitest run tests/research-coverage.test.ts
```

### 1C · 演练部署恢复

复用 Caddy 配置、现有发布脚本和已记录的验证目录。先在隔离副本验证恢复，再在发布验收时核对目标环境。 [内测交接](../../audits/quantforge-server-validation-handoff-2026-12-16.md) · [部署代理](../../../deploy/preview.Caddyfile) · [代理发布脚本](../../../scripts/deploy-preview-proxy.py)

- [ ] 核对 API、Worker 和代理的托管方式与日志出口。为进程退出、Worker 心跳中断、队列积压和数据同步失败设置可验证的告警，记录资源上限和回退步骤。
- [ ] 在隔离目录恢复业务库、行情库和已引用快照。核对原运行、报告和快照摘要。中断已领取的任务，恢复后检验租约失效和重试。重启后通过原链接读取同一份已完成报告。
- [ ] 使用部署所用版本的 Caddy 跑 node --test scripts/test-preview-proxy.mjs。在发布验收核对工作台匿名访问、策略接口 JSON、Worker 鉴权和公网内部路由 404。扩大公开回测用量前用代表性任务核对并发、超时和资源上限。
- [ ] 记录发布提交、数据区间、烟测结果和回退演练。阶段 2 的数据扩容按 1B 的数据验收范围推进，公开用量按 1C 的验证结果扩大。

## 阶段 2 · 扩大数据与实验范围

### 2A · 扩充可验证标的与区间

使用 1B 已验收的数据链路。新增标的沿用研究行情的日期、交易所、OHLC、量额、前收、限价、停牌、公司行为、基准和快照契约。API 预检继续判断暖机和正式区间是否可运行。 [预检入口](../../../apps/api/src/services/research-run-service.ts) · [覆盖接口](../../../apps/api/src/routes/data.ts)

- [ ] 为一组新证券和区间导入经对账的数据。加入缺交易日、缺基准及未知市场状态的验收样本，界面返回可定位的缺口，正式提交受预检约束。
- [ ] 用正式快照复跑冻结输入，逐笔比较委托、成交、净值和指标。模拟上游修订，确认旧版本可读，新运行引用更新后的快照。
- [ ] 运行 1B 的三个定向命令，并执行 python -m pytest packages/data-client/tests/test_research_snapshot.py packages/strategy-runtime/tests/test_backtest_research_cli.py -q。新标的仅在覆盖和回测验收通过后开放。

### 2B · 参数对比与样本外实验

运行记录继续复用 RunInput 和持久化报告。实验关联候选运行、样本内外区间、选参规则及冻结结果。API 持有实验关联信息，前端对比展示收益、回撤、成交次数和费用。 [运行仓](../../../apps/api/src/storage/run-repo.ts) · [实验对比组件](../../../apps/web/src/components/experiment-table.tsx) · [研究指标](../../../packages/backtest-engine/quantforge_backtest/research_metrics.py)

- [ ] 用至少两组同策略参数构造对比样本。比较前核对标的、数据版本、区间、基准、费用及撮合版本。更改一个比较条件时，页面提示差异，报告保留原始口径。
- [ ] 用样本内结果选择参数并冻结，随后运行样本外区间。更改样本外数据后重复样本内选参，参数选择保持一致。样本外执行可追溯到冻结参数及区间。
- [ ] 将运行 ID 和已选规则随实验保存，并补定向回归。已有运行仓、路由和界面继续通过以下命令。

```bash
pnpm --filter @quant/api exec vitest run tests/routes/run.test.ts tests/storage/run-repo.test.ts
pnpm --filter @quant/web exec vitest run tests/run-history.test.tsx tests/release-empty-states.test.tsx
python -m pytest packages/backtest-engine/tests/test_research_metrics.py -q
```

## 阶段 3 · 扩充策略、因子和组合

### 3A · 接入第二个完整策略

从已有完整的非 AI 日线策略中选一个，先核对其数据需求、预热和参数，不变更已验收双均线的规则。API 能力声明和预检、Python 正式运行入口同时支持该策略，沿用同一快照和报告链路。 [API 策略能力](../../../apps/api/src/services/strategy-sync.ts) · [正式回测 CLI](../../../packages/strategy-runtime/quantforge_strategy/commands/backtest_research.py)

- [ ] 在可核算样本验证第二策略的暖机、参数边界和订单。对比旧双均线的委托、成交和指标，确认原样本仍能读取与复跑。
- [ ] 用真实行情完成预检、提交、任务和报告，再验证异常数据被拒，以及能力声明和网页入口对齐。
- [ ] 运行 pnpm --filter @quant/api exec vitest run tests/services/strategy-sync.test.ts tests/routes/run.test.ts，以及 python -m pytest packages/strategy-runtime/tests/test_backtest_research_cli.py packages/strategies/tests -q。

### 3B · 接入时点股票池、因子和组合账本

历史股票池可按日期还原、因子输入在信号时点可见后开展。先校对横截面因子评估，再接入简单等权组合。同一实验记录股票池、因子、调仓与费用版本。 [因子评估入口](../../../packages/factor-lab/quantforge_factor/evaluator.py) · [组合账本](../../../packages/backtest-engine/quantforge_backtest/portfolio.py)

- [ ] 建立可人工核算的股票池与因子样本，检查上市、退市、停牌和信号时点数据可见性。未来才出现的记录不能进入历史截面。
- [ ] 用同一小样本对账每日 Rank IC 与分组收益。保存样本指向的股票池、因子定义和数据版本，覆盖缺值及并列排名。
- [ ] 用简单权重规则运行组合。在有停牌、拒单或现金不足的日期对账目标权重、实际成交、持仓、现金、换手、费用和净值。
- [ ] 放行端到端链路前运行以下回归，并核对实际网页报告。

```bash
python -m pytest packages/factor-lab/tests/test_evaluator.py packages/strategy-runtime/tests/test_factor_eval_formula.py -q
python -m pytest packages/backtest-engine/tests/test_portfolio.py packages/backtest-engine/tests/test_e2e_portfolio.py packages/backtest-engine/tests/test_multi_runner.py -q
```

## 阶段 4 · AI 与研究自动化

### 4A · 训练、制品重放和样本外基线

单标的实验复用阶段 2 的冻结输入和按时间切分。组合模型依赖 3B 的组合验收。沿用现有特征、算法和模型注册入口，保存训练快照、特征和标签版本、预处理、时间切分、算法参数及模型制品摘要。 [训练代码](../../../packages/ai-engine/quantforge_ai/model.py) · [预测入口](../../../packages/ai-engine/quantforge_ai/predictor.py)

- [ ] 构造时间切分样本，确认训练标签不跨入验证区间，预处理和选参只使用样本内数据。改变样本外数据时，已冻结训练输入和选参保持一致。
- [ ] 保存制品后用独立进程重放预测，再将信号交给同一行情快照回测。核对预测和信号，以及对应的委托、成交。制品或快照缺失时明确返回缺失资源。
- [ ] 用同区间、同费用和撮合版本比较简单策略基线。执行以下定向测试和新增的制品重放用例。

```bash
python -m pytest packages/ai-engine/tests/test_features.py packages/ai-engine/tests/test_model.py packages/ai-engine/tests/test_predictor.py packages/strategies/tests/test_ai_predictor_strategy.py -q
```

### 4B · 可恢复的批量实验

复用 API 的运行、任务和报告存储以及 Worker 的任务生命周期。保存批次中的已冻结输入与各项运行引用，用已有重试语义恢复失败项。批量实验通过恢复验收后评估循环编排。 [运行与任务存储](../../../apps/api/src/storage/run-repo.ts) · [现有循环入口](../../../apps/worker/src/handlers/loop-handler.ts)

- [ ] 提交含多项的参数实验批次，完成首项后中断执行。恢复后，已完成项仍链接到原报告，未完成项可续跑，失败项可单独重试。
- [ ] 核对批次汇总能够逐项定位到实验条件、输入快照、结果报告和研究记录。恢复和重复提交时检查运行数量、报告数量及引用一致性。
- [ ] 在 API 和 Worker 的现有测试入口补批次恢复回归，再运行 pnpm --filter @quant/api test 和 pnpm --filter @quant/worker test。

## 每阶段交付

- [ ] 核对总 Spec 对应阶段的验收记录和涉及模块的回归，保存可复验的数据区间、运行、报告和快照引用。
- [ ] 通过独立 GitHub PR 交付。发布前记录对应合并版本与回退目标，发布后复验匿名工作台、已验证研究路径及历史报告读取。
