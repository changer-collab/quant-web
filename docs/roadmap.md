# QuantForge 项目路线图

## 产品方向

QuantForge 面向个人量化研究者。主流程是从策略提出研究假设，选取可核验的行情区间，运行可复现的回测，比较结果，再把结论与证据沉淀到 QuantForge。近期以 A 股日线、单标的、非 AI 策略为交付范围。研究记录保存在 QuantForge。

当前公网工作台免登录。策略库有 10 条策略，`dual_ma` 是唯一开放正式回测的策略。研究行情库已验收 `600519.SH` 对 `000300.SH` 的 2026-10-01 至 2026-12-15 区间，共 49 个交易日。已有报告验证了行情、撮合、持久化和页面直达，供应方的日更流程仍待验收。因子、组合和 AI 可复用已有源码，各能力以真实数据、执行和报告的端到端验收为开放依据。 [首版研究闭环设计](./superpowers/specs/2026-12-16-research-release-design.md) · [服务器内测交接](./audits/quantforge-server-validation-handoff-2026-12-16.md)

前端展示和触发研究动作，API 管理运行输入与记录，Worker 编排任务，回测引擎负责撮合和统计，数据中心提供标准化行情。策略库说明策略能力，工作台处理当次运行，回测记录和报告用于核对与对比，研究沉淀记录假设和结论。各页通过同一次运行、报告和对应数据快照关联。

### 开发优先级

研究流程优先能让现有真实数据立即服务用户，也能暴露覆盖、预检和报告之间的问题。数据优先能扩大可用标的和日期，但新数据仍需要同一条可用的研究流程。功能广度优先能展示更多策略和原型，各模块仍需补齐数据和实测。**主线选择研究流程优先，真实数据扩容和线上恢复能力并行推进。**

## 交付顺序

各阶段的依赖、运行契约和验收细则见 [项目总 Spec](./superpowers/specs/2026-12-17-quantforge-project-design.md) 和 [项目实施计划](./superpowers/plans/2026-12-17-quantforge-project.md)。

| 阶段                            | 交付内容                                                                                                                                                                                                                                                                             | 验收条件                                                                                                                                                                                         |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **1. 完善首版研究流程**         | 数据中心和工作台共用研究覆盖口径。工作台明确呈现「填写条件 → 数据预检 → 开始回测」，分开保存、预检和图表状态。回测记录、报告、研究列表分别加载和重试。报告突出收益、基准、最大回撤、费用与成交，用表格展示委托和成交，并提供进入该策略研究沉淀的入口。任务中心用于查进度和失败原因。 | 从策略库出发，用现有双均线样本完成覆盖查询、预检、回测和报告查看。验证缺失数据能定位到日期，图表失败后仍能使用已通过预检的输入提交，报告列表失败时运行历史可读。能从报告找到对应策略的研究记录。 |
| **2. 扩大可用数据与实验**       | 按证据覆盖增加日期与标的。固定行情快照、基准、费用和撮合版本，支持同策略参数对比与按时间划分的样本内、样本外实验。对比页展示收益、回撤、交易次数与成本，并说明口径差异。                                                                                                             | 对新增标的和区间逐项核对数据。冻结同一输入后重复回测，成交和指标一致。行情有修订时能重读旧快照，同口径实验可比较。样本外结果对应预先划分的区间。                                                 |
| **3. 扩充完整策略、因子与组合** | 先接入第二个可独立回测的非 AI 策略，验证策略接口的通用性。有可按历史日期还原的股票池及可用时点数据后，开放因子评估和分组收益，再接入等权调仓或同等简单的组合基线。                                                                                                                   | 第二个策略使用同一提交、任务和报告流程。因子结果用可人工核算的样本验证 Rank IC 和分组收益。组合逐日核对持仓、现金、换手和费用。                                                                  |
| **4. 扩展 AI 与研究自动化**     | 在可追溯的特征和时间切分实验上接入首个 AI 策略，对照简单策略基线，保存模型制品和训练、预测版本。自动化先覆盖可复现的批量实验与结果汇总，再评估循环编排。分钟线、高频、多市场及模拟交易分别立项，按数据和执行模型验收。                                                               | 能从模型制品重放预测，在同区间、同成本口径下比较样本外结果。批量实验可单独重试和恢复，可追溯到输入、报告与研究结论。                                                                             |

### 首批前端交付

1. 先完成优化计划任务 1，让数据中心复用 QuantForge 的研究行情接口，修正覆盖结果和缺口展示。
2. 完成任务 2 的错误分类和请求状态，再完成任务 4，保证图表故障时可继续使用有效预检。
3. 完成任务 3 和 5，补齐各区块的独立重试、报告明细与策略研究沉淀入口。阶段 1 验收覆盖整条用户路径。

前端交付顺序为任务 1 → 2 → 4 → 3 → 5。研究沉淀入口和报告摘要补入原有 Spec，认证文案按当前免登录工作台行为实现。 [前端优化 Spec](./superpowers/specs/2026-12-16-frontend-optimization-design.md) · [前端实施计划](./superpowers/plans/2026-12-17-frontend-optimization.md)

### 与阶段 1 并行的工作

- **行情接入。** QuantForge 侧维护只读采集适配、交易日历与日批证据校验、增量补数和快照。AiStock 侧的只读导出及缺字段由 AiStock 负责人评估、实现和发布。按实际可核验标的及交易日开放范围，区分已确认停牌与数据缺口。验收重复同步、失败后补数和修订追踪。 [AiStock 字段交接](./specs/2026-12-16-aistock-data-handoff.md)
- **线上维护。** 补齐 API、Worker 和代理的进程托管、重启恢复、数据库与快照备份、告警和发布回退。使用现有记录验证重新启动后任务、报告、快照可读，核对 Worker 受鉴权且公网内部路径返回 404。扩大公开回测用量前，实测队列、任务超时和服务器资源上限。开发在本地验证，通过 GitHub PR 合并后由服务器拉取对应版本发布。 [服务器内测交接](./audits/quantforge-server-validation-handoff-2026-12-16.md)

## 历史路线图

以下保留 2026 年 6 至 7 月的模块研发记录和候选需求。当前交付按上面的路线排序。

[2026-06-28 管线审计](./audits/pipeline-audit-2026-06-28.md)

### 已完成计划

> 以下计划已全部实施完成，详细信息已沉淀到代码中。

| 日期       | 计划                                                                         | 涉及模块                                                                            |
| ---------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| 2026-06-16 | 因子评估报告优化                                                             | factor-lab, web                                                                     |
| 2026-06-16 | Python 引擎重塑                                                              | backtest-engine, strategy-runtime, ai-engine, data-client                           |
| 2026-06-16 | 策略运行时流式输出                                                           | strategy-runtime CLI, worker/python-bridge, API SSE, web EventSource                |
| 2026-06-17 | 因子报告视觉优化（中性化表格对齐 + 相关性图谱）                              | web/factor-report                                                                   |
| 2026-06-17 | 因子报告视觉优化 V2（族群回退表格 + 中性化卡片）                             | web/factor-report                                                                   |
| 2026-06-17 | 策略分层解耦（选股/择时/仓位管理）                                           | strategy-runtime, backtest-engine, strategies                                       |
| 2026-06-18 | 回测报告完善                                                                 | web/report                                                                          |
| 2026-06-18 | 前后端对接                                                                   | web/api, worker, API SSE                                                            |
| 2026-06-22 | 后端完善（回测报告与因子评估持久化）                                         | api/report-repo, api/eval-repo, api/report-mapper                                   |
| 2026-06-22 | 策略开发就绪（策略同步/数据导入/Worker 扩展/类型匹配）                       | api/strategy-sync, data-center/import-data, worker/main, api/task-service           |
| 2026-06-23 | 回测单次闭环打通（equity_stats/CLI 衍生统计/obsidian-sync/前端字段修复）     | backtest-engine/equity_stats, strategy-runtime/cli, web/factories                   |
| 2026-06-25 | Ralph Harness 工程加固（结构化错误记录/跨迭代反馈/收敛检测）                 | scripts/ralph/ralph-core.mjs, ralph.ps1, ralph.sh                                   |
| 2026-06-27 | 回测报告 Potential Issues 关键词瓦片                                         | web/report/KeywordTileGrid                                                          |
| 2026-06-28 | 链条致命缺陷修复（市场规则接入/FormulaFactor/AI 模型持久化/存活偏差/涨跌停） | backtest-engine, factor-lab, ai-engine, strategies                                  |
| 2026-06-28 | 策略分类体系重构 + 策略配置页 + Workspace 两步工作流                         | strategy-runtime, api（config/preview/diagnostics）, web（strategy-page/workspace） |
| 2026-06-30 | 策略分类后端契约整合与结构整理（canonical 分类/ConfigSnapshot/Preview/Task payload/ResultProcessor 注册表） | api, worker, strategy-runtime, strategies, web |
| 2026-06-25 | Agent 包装层（统一 AgentExecutor 接口）                                      | worker/agents（base/python-agent/backtest-agent）                                   |
| 2026-07-07 | 数据源增强 & Parquet 导入（mootdx fallback + 东财 8 适配器 + external_records 表 + ParquetAdapter + TimeFrame 扩展） | data-collector, data-center                                                         |
| 2026-07-07 | 算法层架构（packages/algorithms 新建） | algorithms, ai-engine, strategies, strategy-runtime |

#### 策略分类后端契约整合（已完成）

- canonical 分类（StrategyCategory 三类 / StrategySubcategory 十值）三层对齐
- ConfigSnapshot 作为策略配置唯一真相源，任务 payload 强制携带
- TaskResultEnvelope 顶层含 resultId/resultType，SSE result 可恢复
- ResultProcessor 注册表：BacktestResultProcessor / DiagnosticsResultProcessor，Repo 走 Fastify DI
- Preview 契约：仅接受 chart_relevant 字段，合并 saved config 后计算
- `/api/strategies` 路由所有权统一，config/preview 收敛为内部模块
- 剩余残留：前端 `useResearchWorkflow.ts` 仍有 ResearchModeId 残迹（见待实施 #3）、Worker 死队列清理

#### 算法层架构（已完成）

- 新建 `packages/algorithms`，实现 Algorithm ABC + SignalGenerator + 预定义模板
- 从 ai-engine 迁移 TrainConfig/ModelMetrics/LabelType，扩展 application_mode 字段
- 实现 5 个算法（RandomForest/GradientBoosting/LogisticRegression/LightGBM/GNN 骨架）
- 实现 3 个信号生成器（截面排序/时序分类/图嵌入）
- 实现 5 个预定义模板（4 单算法 + 1 GNN+LightGBM 组合）
- ai-engine 瘦身为 TrainingOrchestrator + FeatureExtractor + 模型注册表
- strategies AI 预测策略重构为 artifact_id 驱动

#### 后续计划（历史候选）

- 训练流程产品化：前端表单基于 HyperParamDef 自动生成，TrainConfig 可视化编辑
- DAG 编排引擎：替代 ComboAlgorithmTemplate 的线性 artifact 传递，支持分支/合并
- 特征工程扩展：特征库管理 + 特征选择自动化 + 特征重要性分析
- 因子工坊非线性因子：factor-lab 依赖 algorithms 产出非线性因子，扩展 FactorDefinition
- 循环引擎接入：loop-engine 编排算法层迭代（训练→评估→再训练）

---

### 待实施计划（历史候选）

> 当时的优先级依据 [2026-06-28 管线审计](./audits/pipeline-audit-2026-06-28.md)。

### 高优先级

### 1. 过拟合防护（唯一剩余的致命缺陷）

- **目标**：实现 Walk-Forward 分析、样本外验证、Deflated Sharpe Ratio，把 `model.py` 的随机 `train_test_split` 换成时间序列切分
- **涉及**：backtest-engine, ai-engine/model.py, api/report-mapper（OOS 字段当前硬编码为 0）
- **影响**：区分"能跑回测"与"回测结果可信"的关键分水岭

### 2. 真实数据接入批量导入验证

- **目标**：AKShare 适配器已实现，批量导入与端到端闭环待最终验证；Parquet 导入已打通（`E:\quant-data\bars\*` 36434 文件可入库）
- **涉及**：data-collector, data-center, data-client, backtest-engine
- **进展**：ParquetAdapter + import-parquet 命令已完成，TimeFrame 扩展周/月/季/年线，端到端验证通过（14347+1249 条）

### 3. 策略分类重构遗留清理

- **目标**：`useResearchWorkflow.ts` 仍残留 `ResearchModeId/activeMode/traditional`（约 10 处），spec 要求删除并替换为 `StrategyCategory`
- **涉及**：web/useResearchWorkflow, web/strategy-grid
- **备注**：原整合计划 Phase 8 残留，后端契约已对齐 canonical，前端清理可独立执行。

### 4. 边界情况修复

- **目标**：SSE 幂等、API 健康检查、任务超时、种子数据统一
- **涉及**：web, api, worker

### 中优先级

### 5. 单次闭环打通（LoopHandler 迭代执行）

- **目标**：Agent 包装层（AgentExecutor）已完成；LoopHandler 迭代循环仍是骨架（`loop-handler.ts` 始终返回 0 次迭代），需打通迭代执行闭环
- **涉及**：apps/worker/src/handlers/loop-handler.ts, 条件评估器
- **计划**：`plans/2026-06-25-agent-and-loop.md`（B/C 部分）

### 6. 通用 Agent Harness 框架

- **目标**：创建 `packages/agent-harness` 通用框架
- **前置**：#4 落地

### 7. Agent 测试评估框架

- **目标**：建立 Agent 行为的测试和评估体系
- **前置**：#5 落地

### 8. 特征提取与因子分析扩展

- **目标**：特征提取仅 3 类基础特征，需补技术指标/基本面特征；因子分析缺 IC 衰减/中性化/正交化/换手率
- **涉及**：ai-engine/features.py, factor-lab/evaluator.py

### 9. 策略分层 Timer 数据连续性

- **目标**：解决 DefaultComposite 中 Timer 历史数据不连续问题
- **涉及**：backtest-engine/composite_impl.py

### 10. 借鉴 OSkhQuant（3/7 已完成）

- **已完成**：技术指标库、A 股市场规则、OrderRequest.reason
- **待实施**：多标的回测增强、风控模块、绩效归因（当前仅多标的权益分解）

### 低优先级

### 11. 组合优化与模拟交易

- **目标**：组合优化（mean-variance/risk parity）当前空白；Paper Trading 缺失，回测→实盘之间无过渡桥梁
- **涉及**：strategies/sizers, strategy-runtime（新增 forward/paper 命令）

### 12. 多市场扩展路线图

- **目标**：港股/美股/期货/基金市场支持
- **当前不做**：按 AGENTS.md 规定，当前不做实盘和权限系统
