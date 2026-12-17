# apps/web/AGENT.md

## 必须遵守

- 所有回复使用中文。
- 当前目录只负责前端研究原型。
- 不引入后端、路由、状态库，除非用户明确要求。
- 不把静态卡片全部做成按钮，交互必须服务真实研究动作。
- 新增 UI 文案必须进入 `src/data/en.ts`、`src/data/zh.ts` 或 `UiCopy`，组件不硬编码固定语言文案。
- `CSI 500`、`XGBoost`、`Level1` 等专有名词可以保留原样。
- 修改信息架构、策略模式、任务数据、文案或组件后必须运行验证命令。
- 更新本目录能力或进度时，同步更新本目录 `README.md` 和 `AGENT.md`，并按需同步根级文档。
- **不使用模拟数据（mock data）。** 所有数据必须来自真实后端 API。API 返回空数组时展示空状态，不降级到 mock。

## 当前阶段

```text
前端研究原型稳定阶段，已对接真实后端
阶段 1A 前端研究路径（2026-12-17）：
  - 数据中心复用 /api/data/research-instruments 与 /api/data/research-coverage，展示可核验区间、四类缺口、未知日历与同步状态，请求按条件与序号归属
  - API 客户端统一分类 401/403/404/HTTP/网络/超时/aborted/响应错误（内容类型、JSON、结构），保留 timeout/abort 与最小结构校验；useApi 支持 requestKey、刷新保留旧数据与只接受最新请求
  - 工作台拆分配置保存、覆盖摘要、预检与正式图表；预检通过后图表失败仍可用同一 runInputId 提交回测，图表/覆盖/草稿独立重试，输入变更作废旧响应
  - 回测记录、研究沉淀、任务/报告/运行详情及数据中心各区块独立加载与重试；详情重试沿用 ID、404 专用提示、旧响应隔离；研究写入与刷新分离，目录失败不阻断记录
  - 回测报告展示累计收益/年化收益/基准收益/最大回撤/成交次数/费用及委托、成交明细表，兼容旧报告缺失字段与真实零值，提供按策略筛选的研究沉淀入口；完成态突出「查看回测报告」
研究沉淀阶段一：新增真实 API 驱动的研究过程列表、候选编辑、事件时间线、待归类 Git 事件和手动灵感入口；Raw/Wiki 审核页面待后续阶段实现
已支持模式化默认配置：传统量化 / 高频研究 / AI 量化
已支持真实回测闭环：运行研究 -> API 提交任务 -> SSE 接收进度/结果 -> 查看统一报告摘要和运行配置诊断
已提取自定义 hooks：useLanguage、useResearchWorkflow
useResearchWorkflow 已使用 mapBacktestResultToReport 将 Python BacktestResult 映射为 BacktestReportFull
appData.ts 已拆分为 accessors / factories / localization，原文件保留为 re-export 入口
CSS 已模块化：全局 tokens + 各组件 CSS Modules
CSS 动效系统已集成（全局 keyframes、导航/ Hero/按钮/因子 Tab 动画）
页面底部已语境化：Dashboard 活动时间线、策略中心卡片矩阵、回测记录、实验对比表、数据中心覆盖面板，取代统一的策略表格
Error Boundary 已集成
因子评估报告已完成：13 模块专业因子报告（基本信息 / 描述性统计 / 有效性检验 / 风险分析 / 换手率与成本 / 中性化与剥离 / 分域表现 / 相关性分析 / 多因子贡献 / 经济逻辑 / 稳健性检验 / 监控指标 / 结论与建议），Tab 导航 + 可折叠 Section，KPI 卡片 / 数据表 / 横向柱状图 / 纵向分布图 / 热力图 / SVG 折线图，中英双语 UI 文案
回测报告完善已完成：18 模块完整覆盖（10 现有增强 + 8 新增），覆盖 5 类策略框架（择股/择时/仓位管理/组合策略/策略组合）
  - 新增 8 模块：执行摘要 / 结论与建议 / 仓位分析 / 子策略归因 / 压力测试 / 成本敏感性 / 基准比较 / 风险提示与附录
  - 增强 5 模块：ReportOverview / ReportRiskMetrics（VaR/CVaR/偏度峰度）/ ReportTradeStats / ReportRobustness（蒙特卡洛/热力图）/ ReportAttribution（Brinson/子策略对比）
  - 默认 Tab 为执行摘要，Tab 导航 18 项
  - 类型集中在 src/data/types.ts，UI 文案进入 zh.ts/en.ts
  - Playwright 视觉验证通过：18 Tab + 3 分辨率响应式验证
  - 修复 ECharts DrawdownChart 的 visualMap 配置导致的 coord undefined 运行时错误
研究台三 Tab 架构（WorkspacePage）：config / diagnose / backtest 三个 Tab 串联研究闭环
  - config Tab：ConfigPanel 参数编辑 + K线预览，保存配置后写入 configSnapshot
  - diagnose Tab：基于 configSnapshot 运行配置诊断；configSnapshot 缺失时显示空态
  - backtest Tab：基于 configSnapshot 渲染回测表单；configSnapshot 缺失时显示空态
K线图双 canvas 分层（KlineChart）
  - baseCanvas 绘制 K线 + 副图，overlayCanvas 绘制十字光标和信号标记
  - 鼠标 hover 只触发 overlayCanvas 重绘，K线层不重绘
  - hoveredSignal 用 ref 解耦，避免因信号高亮变更触发 React 重渲染
  - MAX_BARS=1500 限制单次渲染 K线数量
策略总览（StrategyGrid）：删除 config 中间页，整卡点击直接进入研究台 config Tab
```

## 验证命令

```bash
npm test
npm run build
npm list --depth=0
```

## 边界

当前不做：

```text
真实下单
券商连接
权限系统
策略市场
```
