# QuantForge

面向个人量化研究者的策略研究平台。

## 核心闭环

```text
选择策略 → 配置参数 → 预览/诊断 → 运行回测 → 查看任务和报告 → 迭代策略
```

前后端端到端闭环已打通：前端提交回测/诊断 → API → Worker → Python CLI → 真实指标 → SSE 推送 → 前端报告显示。
配置读写、策略预览、因子/非因子诊断均已接入主链路。
策略研究沉淀的阶段一已接入：Git 增量提交、实际回测参数/结果/AI 分析和手动灵感先保存为可编辑研究候选；Raw 与 Wiki 发布仍待后续阶段的两次人工审核实现。

## 核心契约

- **策略分类**：`StrategyCategory` 三类（factor_based / non_factor / transitional），`StrategySubcategory` 十值（linear_multi_factor / index_enhancement / ml_nonlinear_factor / trend_cta / arbitrage / hft_microstructure / macro_quant / event_driven / e2e_ai_timeseries / event_sentiment_factor）。Python / API / 前端三层逐字对齐。
- **ConfigSnapshot**：策略配置的唯一真相源，含 schemaVersion / strategy / strategyVersion / category / subcategory / params / hash / updatedAt。任务 payload 强制带 configSnapshot，顶层 params 被拒绝。
- **TaskResultEnvelope**：SSE result 事件顶层含 `resultId` / `resultType`（diagnostics | backtest），完成后可恢复。
- **ResultProcessor 注册表**：API complete handler 通过注册表分派给 BacktestResultProcessor / DiagnosticsResultProcessor，Repo 走 Fastify DI。
- **Preview 契约**：`POST /api/strategies/:name/preview` 仅接受 chart_relevant 字段（非图表字段 422），合并 saved config 后计算。
- **研究候选契约**：研究过程和事件保存于 API SQLite；`dedupe_key` 阻止重复 Git/回测事件，无法唯一归属的 Git 提交保持待归类，首次 Worker 启动只记录当前 Git HEAD 基线。

## 模块连接图

绿色实线 = 已连通；红色虚线 = 断点或待增强连接

```mermaid
graph LR
  subgraph 数据层
    DC[data-collector<br/>TS · 采集+调度]
    DCE[data-center<br/>TS · SQLite存储]
    DCL[data-client<br/>PY · 读SQLite]
  end

  subgraph 执行层
    API[apps/api<br/>TS · HTTP/SSE]
    WK[apps/worker<br/>TS · 任务编排]
    SR[strategy-runtime<br/>PY · CLI入口]
    BT[backtest-engine<br/>PY · 回测]
    FL[factor-lab<br/>PY · 因子评估]
    AI[ai-engine<br/>PY · 特征/编排]
    ALG[algorithms<br/>PY · 算法/信号/模板]
  end

  subgraph 输出层
    WEB[apps/web<br/>React · 研究原型]
  end

  WEB -->|提交任务| API
  API -->|内部任务端点| WK
  WK -->|PythonBridge| SR
  API -->|SSE result| WEB

  DC -->|写入| DCE
  DCE -->|quant.db| DCL
  DCL -->|Bar数据| SR
  SR -->|backtest| BT
  SR -->|factorEval| FL
  SR -->|aiTrain| AI
  AI -->|训练/预测| ALG

  BT -->|返回 backtestResult| WK

  ORC((orchestrator<br/>不存在)) -.->|断点7| SR
```

### 已连通链路

```text
data-collector → data-center (SQLite) → data-client → strategy-runtime CLI
  ├→ backtest-engine
  ├→ factor-lab
  └→ ai-engine → algorithms（训练/预测委托）

apps/web → apps/api → apps/worker → PythonBridge → strategy-runtime CLI
apps/worker → apps/api → SSE → apps/web
apps/api /api/strategies（catalog/config/preview）/api/diagnostics /api/tasks 已对齐 canonical 契约
```

数据从采集到执行完整可跑，每个模块单独有测试覆盖。前端通过 API/SSE 已能提交回测任务并消费 `progress/log/status/result/error` 事件流，`WorkspacePage` 可渲染真实 `backtestResult` 的指标、权益曲线和交易明细。

### 断点分析

| 断点 | 从              | 到            | 现状                                                                                                               | 修复方式                                                                                                                     |
| ---- | --------------- | ------------- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| 4    | backtest 结果   | apps/web      | ✅ 已打通：`WorkspacePage` Step 2 消费 SSE `backtestResult`，展示指标、权益曲线和交易明细；后续可继续增强为完整报告页 | 完善报告级可视化、导出和长期任务恢复体验                                                                                     |
| 7    | orchestrator    | —             | ❌ 不存在，无编排层把整条链串起来                                                                                  | 新建 orchestrator 服务（或扩展 worker 编排能力）                                                                             |

### 研究回测

API 持久化运行、任务与报告，报告提交后写入研究事件。事件失败时，API 在启动和 Worker 后续轮询时补录。通过 `GET /api/health` 检查服务及最近一分钟的 Worker 活动。

生产进程使用 `NODE_ENV=production`，分别注入根目录 `.env.example` 所列变量。安装开发依赖后，分别执行 `pnpm --filter @quant/api start` 和 `pnpm --filter @quant/worker start`。反向代理提供 `apps/web/dist`，同源转发 `/api` 至回环地址，禁止公网访问 `/api/internal/`。SSE 关闭缓存与缓冲，读取超时需大于心跳间隔。

## 项目结构

```text
apps/web                前端研究原型（React + Vite）
apps/api                HTTP API（Fastify + SSE）
apps/worker             异步任务 Worker（HTTP 轮询 + PythonBridge）
services/data-center    数据中心（SQLite + Drizzle，6 数据子域）
services/data-collector 数据采集器（17 数据源适配器：9 独立源 + 8 东财子源，水位增量采集）
packages/algorithms     算法层（Algorithm/SignalGenerator/Template 抽象与实现）
packages/backtest-engine  回测引擎
packages/factor-lab     因子工坊（计算 + 评估调度）
packages/strategy-runtime 策略运行时（CLI NDJSON 流式输出）
packages/ai-engine      AI 引擎（特征提取 + 训练/预测编排，委托算法层）
packages/strategies     策略库
packages/data-client    Python 数据客户端
packages/loop-engine    循环引擎（类型骨架，暂不实现调度）
runtime/                运行产物（不分配开发 Agent）
```

## 本地运行

```bash
cp .env.example .env   # 复制环境变量模板，填入 API Key 等密钥
pnpm install
pnpm dev
```

所有密钥统一在项目根目录 `.env` 管理（已被 gitignore，不会提交）。

## 验证

```bash
pnpm lint
pnpm test
pnpm build
```

## 边界

当前只做研究和回测原型，不做：真实下单、券商连接、实盘低延迟交易、权限系统、策略市场。

未来实盘执行层必须单独设计：`market_gateway`、`order_gateway`、`risk_guard`、`broker_adapter`。

## 文档约定

- `README.md`：项目概览和运行方式（本文件）
- `AGENT.md`：执行规则、编码规范、已知陷阱
- `AGENTS.md`：多 Agent 角色定义、能力边界、依赖白名单
- 每个可独立开发子项目维护自己的 `README.md` 和 `AGENT.md`
