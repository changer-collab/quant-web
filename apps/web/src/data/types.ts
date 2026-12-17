import type { StrategyCapability } from '../api/strategies';
/**
 * 因子状态
 */
export enum FactorStatus {
  Active = 'active',
  Deprecated = 'deprecated',
  Draft = 'draft',
}

/**
 * 因子评估器标签
 */
export enum FactorEvalTab {
  Sorting = 'sorting',
  ICAnalysis = 'icAnalysis',
  Regression = 'regression',
}

/** 时间周期（与 @quant/data-center TimeFrame 对齐） */
export enum TimeFrame {
  M1 = '1m',
  M5 = '5m',
  M15 = '15m',
  H1 = '1h',
  D1 = '1d',
}

/** 标的状态（与 @quant/data-center InstrumentStatus 对齐） */
export enum InstrumentStatus {
  Active = 'active',
  Suspended = 'suspended',
  Delisted = 'delisted',
}

/** 复权方向（与 @quant/data-center AdjustmentType 对齐） */
export enum AdjustmentType {
  Forward = 'forward',
  Backward = 'backward',
}

/** 报告期类型（与 @quant/data-center ReportType 对齐） */
export enum ReportType {
  Q1 = 'q1',
  Q2 = 'q2',
  Q3 = 'q3',
  Annual = 'annual',
}

/** 公告事件类型（与 @quant/data-center AnnouncementEventType 对齐） */
export enum AnnouncementEventType {
  ST = 'st',
  Suspended = 'suspended',
  Dividend = 'dividend',
  Restructure = 'restructure',
  IPO = 'ipo',
  Delist = 'delist',
  RightsIssue = 'rightsIssue',
}

/** 事件影响方向（与 @quant/data-center EventImpact 对齐） */
export enum EventImpact {
  Positive = 'positive',
  Neutral = 'neutral',
  Negative = 'negative',
  Unknown = 'unknown',
}

/** 宏观指标频率（与 @quant/data-center MacroFrequency 对齐） */
export enum MacroFrequency {
  Daily = 'daily',
  Monthly = 'monthly',
  Quarterly = 'quarterly',
  Yearly = 'yearly',
}

/** 成交方向（与 @quant/data-center TradeSide 对齐） */
export enum TradeSide {
  Buy = 'buy',
  Sell = 'sell',
  Unknown = 'unknown',
}

/** 成交类型（与 @quant/data-center TradeType 对齐） */
export enum TradeType {
  Normal = 'normal',
  Block = 'block',
  Auction = 'auction',
}

/** 委托动作（与 @quant/data-center OrderAction 对齐） */
export enum OrderAction {
  Add = 'add',
  Cancel = 'cancel',
  Trade = 'trade',
}

/** L2 委托类型（与 @quant/data-center L2OrderType 对齐） */
export enum L2OrderType {
  Limit = 'limit',
  Market = 'market',
}

export type PageId =
  | 'dashboard'
  | 'strategy'
  | 'factor-lab'
  | 'workspace'
  | 'backtest'
  | 'experiments'
  | 'data'
  | 'jobs'
  | 'research'
  | 'settings';

export type MetricTone = 'good' | 'info' | 'warn';
export type LanguageCode = 'en' | 'zh';
export type JobTemplate = 'backtest' | 'train' | 'experiment' | 'run';

/** 策略分类（与 Python StrategyCategory 值对齐） */
export type StrategyCategory = 'factor_based' | 'non_factor' | 'transitional';

/** 策略子分类（与 Python StrategySubcategory 值对齐，canonical 10 值） */
export type StrategySubcategory =
  | 'linear_multi_factor'
  | 'index_enhancement'
  | 'ml_nonlinear_factor'
  | 'trend_cta'
  | 'arbitrage'
  | 'hft_microstructure'
  | 'macro_quant'
  | 'event_driven'
  | 'e2e_ai_timeseries'
  | 'event_sentiment_factor';

/** UI 约束条件（与 Python UIConstraint 对齐，字段为 camelCase） */
export interface UIConstraint {
  kind: 'disable_when' | 'require_when' | 'set_default_when' | 'range_when';
  targetField: string;
  targetValue: unknown;
  actionValue?: unknown;
}

export interface NavItem {
  id: PageId;
  label: string;
  eyebrow: string;
}

export interface Metric {
  label: string;
  value: string;
  tone: MetricTone;
}

export interface PageSection {
  title: string;
  items: string[];
}

export interface PageContent {
  title: string;
  subtitle: string;
  status: string;
  heroMetrics: Metric[];
  sections: PageSection[];
}

export interface AppState {
  activePage: PageId;
}

export interface StrategyParam {
  /** @deprecated 使用 `name` 替代 */
  key: string;
  /** 参数名（主字段，替代 key） */
  name: string;
  label: string;
  type: 'number' | 'string' | 'boolean' | 'select';
  default: number | string | boolean;
  /** @deprecated 使用 `range` 替代 */
  min?: number;
  /** @deprecated 使用 `range` 替代 */
  max?: number;
  /** 参数取值范围（替代 min/max） */
  range?: [number, number];
  options?: string[];
  /** 是否在 K 线预览中显示（与 Python chart_relevant 对齐） */
  chartRelevant?: boolean;
  /** UI 约束条件列表（与 Python UIConstraint 对齐） */
  uiConstraints?: UIConstraint[];
}

export interface StrategyRow {
  capability?: StrategyCapability;
  id: string;
  name: string;
  type: string;
  return: string;
  drawdown: string;
  sharpe: string;
  status: string;
  /** 策略描述（与 Python StrategyMeta.description 对齐） */
  description?: string;
  /** 策略版本（与 Python StrategyMeta.version 对齐） */
  version?: string;
  /** 策略类型标识（combined/select/timing/position/composite） */
  kind?: string;
  /** 策略标识 */
  mode: string;
  /** 可调参数定义（与 Python StrategyMeta.params 对齐） */
  params?: StrategyParam[];
  /** 策略分类（与 Python StrategyCategory 对齐） */
  category?: string;
  /** 策略子分类（与 Python StrategySubcategory 对齐） */
  subcategory?: string | null;
  /** 是否可进入工作流 */
  workflowReady?: boolean;
  /** 策略摘要 */
  summary?: string;
}

// ─── 预览引擎类型 ────────────────────────────────────────────

/** K 线数据点 */
export interface BarData {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/** 图表叠加层（MA 均线） */
export interface ChartOverlay {
  name: string;
  type: 'line' | 'bar' | 'zone';
  data: Array<{ timestamp: number; value: number }>;
}

/** 预览信号 */
export interface PreviewSignal {
  timestamp: number;
  side: 'buy' | 'sell';
  type: string;
  reason: string;
  factor_snapshot?: Record<string, number>;
}

/** 分页参数 */
export interface Pagination {
  has_more: boolean;
  next_cursor: number | null;
}

/** 预览 API 响应 */
export interface PreviewResponse {
  symbol: string;
  bars: BarData[];
  overlays: ChartOverlay[];
  signals: PreviewSignal[];
  pagination: Pagination;
  fingerprint: string;
  engine_version: string;
}

/** 配置快照 Schema 版本 */
export const ConfigSchemaVersion = 1;

/** 因子型配置参数 */
export interface FactorBasedConfigParams {
  factor_pool?: string[];
  winsorize?: [number, number];
  neutralization?: string[];
  standardization?: 'zscore' | 'quantile' | 'rank';
  interaction_terms?: string[];
  max_interaction_order?: number;
}

/** 非因子型配置参数 */
export interface NonFactorConfigParams {
  lookback_window?: number;
  hold_period?: number;
  indicators?: string[];
  indicator_params?: Record<string, unknown>;
  dynamic_params?: Record<string, unknown>;
}

/** 过渡形态配置参数 */
export interface TransitionalConfigParams {
  data_source?: string;
  sentiment_decay_half_life?: number;
  target_factor_pool?: string[];
}

/** 策略配置快照（富化后，新字段均为 ? 可选以兼容现有引用） */
export interface ConfigSnapshot {
  strategy: string;
  schemaVersion?: number;
  strategyVersion?: string;
  category?: string;
  subcategory?: string;
  params: Record<string, unknown>;
  hash?: string;
  updatedAt?: number;
}

/** 诊断结果（与 API DiagnosticResultWire 逐字段对齐） */
export interface DiagnosticResult {
  resultId: string;
  resultType: 'diagnostics';
  taskId: string;
  strategy: string;
  category: string;
  subcategory: string | null;
  configSnapshot: ConfigSnapshot;
  data: Record<string, unknown>;
  createdAt: number;
  expiresAt: number;
  engineVersion: string;
}

export interface MarketTick {
  time: string;
  bid: string;
  ask: string;
  size: string;
  signal: string;
}

export type ResearchRunConfigSummary = string[];

export interface JobItem {
  name: string;
  kind: string;
  state: string;
  progress?: number;
}

export interface ResearchJob extends JobItem {
  id: string;
  strategyName: string;
  template?: JobTemplate;
  mode?: string;
  strategyId?: string;
  sequence?: number;
  configSummary?: ResearchRunConfigSummary;
  errorMessage?: string;
}

export interface ResearchReport {
  id: string;
  jobId: string;
  mode: string;
  modeName: string;
  strategyName: string;
  title: string;
  status: string;
  generatedAt: string;
  metrics: Metric[];
  diagnostics: PageSection[];
  configSummary?: ResearchRunConfigSummary;
}

export interface CreateResearchJobInput {
  id: string;
  sequence: number;
  mode?: string;
  strategy?: StrategyRow;
  configSummary?: ResearchRunConfigSummary;
  /** 初始状态（内部英文值，如 "Running"/"Completed"），默认 "Running" */
  initialState?: string;
  /** 初始进度（0-100），默认 0 */
  initialProgress?: number;
}

export interface CreateResearchReportInput extends CreateResearchJobInput {
  jobId: string;
  generatedAt: string;
  diagnosticSections?: PageSection[];
}

/** 前端因子列表行（对应 @quant/factor-lab FactorRow，数值字段转为展示字符串） */
export interface FactorDisplayRow {
  id: string;
  name: string;
  category: string;
  description: string;
  ic: string;
  rankIc: string;
  groupReturn: string;
  layerReturn: string;
  referencedBy: string[];
  status: FactorStatus;
}

/** 前端因子评估结果（展示用，对应 @quant/factor-lab FactorEvaluationResult，数值字段转为展示字符串） */
export interface FactorEvalDisplayResult {
  factorId: string;
  factorName: string;
  activeTab: FactorEvalTab;
  icSeries: string[];
  groupReturns: { group: string; return: string }[];
  layerSummary: { layer: string; return: string; sharpe: string }[];
}

export interface UiCopy {
  aiDiagnosticsTitle: string;
  aiRiskStable: string;
  aiRiskWatch: string;
  aiTableHeaders: {
    featureSet: string;
    ic: string;
    rankIc: string;
    oosReturn: string;
    risk: string;
  };
  brandTagline: string;
  chartAriaLabel: string;
  enterWorkspace: string;
  heroEyebrow: string;
  languageDescription: string;
  languageTitle: string;
  navAriaLabel: string;
  currentRunSummary: string;
  ready: string;
  reportGeneratedAt: string;
  reportJob: string;
  reportMode: string;
  reportStrategy: string;
  runConfigurationTitle: string;
  reportSummaryTitle: string;
  runResearch: string;
  strategySample: string;
  strategyTableTitle: string;
  strategyTableHeaders: {
    strategy: string;
    type: string;
    return: string;
    drawdown: string;
    sharpe: string;
    status: string;
  };
  tickTableHeaders: {
    time: string;
    bid: string;
    ask: string;
    size: string;
    signal: string;
  };
  tickTableTitle: string;
  viewReport: string;
  workspaceAriaLabel: string;
  factorLabTitle: string;
  factorDefinitionTitle: string;
  factorBatchCalcTitle: string;
  factorEvalTitle: string;
  factorReferenceTitle: string;
  factorTableHeaders: {
    name: string;
    category: string;
    ic: string;
    rankIc: string;
    groupReturn: string;
    layerReturn: string;
    referencedBy: string;
    status: string;
  };
  /** 空状态占位文案 */
  emptyStrategies: string;
  release: Record<
    | 'running'
    | 'noInstruments'
    | 'source'
    | 'symbol'
    | 'benchmark'
    | 'start'
    | 'end'
    | 'query'
    | 'expected'
    | 'actual'
    | 'noComparison'
    | 'incomplete'
    | 'different'
    | 'runDisabled'
    | 'totalReturn'
    | 'validationRequired'
    | 'invalidBenchmark'
    | 'invalidDate'
    | 'dateOrder'
    | 'staleQuery'
    | 'coveragePrompt'
    | 'covered'
    | 'incompleteCoverage'
    | 'unavailable'
    | 'queryFailed'
    | 'queryInvalid'
    | 'moreItems'
    | 'retry'
    | 'firstDate'
    | 'lastDate'
    | 'suspendedDays'
    | 'missingDates'
    | 'missingBenchmarkDates'
    | 'unavailableDates'
    | 'unknownYears'
    | 'daysUnit'
    | 'yearsUnit'
    | 'syncStatus'
    | 'syncSuccess'
    | 'syncFailed'
    | 'noSync'
    | 'attemptedAt'
    | 'lastCommittedDate'
    | 'failedDate'
    | 'errorCode',
    string
  >;
  /** API 请求错误分类文案 */
  apiErrors: {
    auth: string;
    forbidden: string;
    not_found: string;
    http: string;
    network: string;
    timeout: string;
    aborted: string;
    response: string;
    invalidContentType: string;
    invalidJson: string;
    invalidStructure: string;
    strategyMismatch: string;
    retry: string;
    refreshFailed: string;
    unknown: string;
  };
  navigation: {
    loading: string;
    loadError: string;
    notFound: string;
    chooseStrategy: string;
    runUnavailable: string;
    emptyTasks: string;
    unknownCapability: string;
    componentOnly: string;
    notReleased: string;
    roles: Record<StrategyCapability['role'], string>;
    markets: string;
    timeframes: string;
    warmupBars: string;
  };
  emptyJobs: string;
  emptyFactors: string;
  /** 指标说明文案 */
  metricAnnotations: {
    returnAnnotation: string;
    drawdownAnnotation: string;
    sharpeAnnotation: string;
  };
  /** 状态标签 */
  failedState: string;
  queuedState: string;
  stableState: string;
  inResearchState: string;
  draftState: string;
  trainingState: string;
  /** 底部语境面板文案 */
  activityFeedTitle: string;
  activityFeedEmpty: string;
  backtestHistoryTitle: string;
  backtestHistoryEmpty: string;
  experimentTableTitle: string;
  experimentEmpty: string;
  dataCoverageTitle: string;
  dataCoverageFields: {
    instruments: string;
    tickSince: string;
    minuteCoverage: string;
    gaps: string;
    market: string;
    coverage: string;
    lastSync: string;
  };
  strategyGridModeLabels: {
    traditional: string;
    hft: string;
    ai: string;
  };
  /** 策略总览返回按钮 */
  backToOverview: string;
  /** 策略分类标签 */
  strategyCategoryLabels: {
    factor_based: string;
    non_factor: string;
    transitional: string;
  };
  /** 策略子分类标签 */
  strategySubcategoryLabels: {
    linear_multi_factor: string;
    index_enhancement: string;
    ml_nonlinear_factor: string;
    trend_cta: string;
    arbitrage: string;
    hft_microstructure: string;
    macro_quant: string;
    event_driven: string;
    e2e_ai_timeseries: string;
    event_sentiment_factor: string;
  };
  /** ConfigPanel 占位文案 */
  configPanelPlaceholder: string;
  /** KlineChart 占位文案 */
  klineChartPlaceholder: string;
  /** ConfigPanel 分类 Tab */
  configPanelCategoryTabs: Record<string, string>;
  /** ConfigPanel 保存按钮 */
  configPanelSave: string;
  /** ConfigPanel 已保存 */
  configPanelSaved: string;
  /** ConfigPanel 保存中 */
  configPanelSaving: string;
  /** ConfigPanel 保存失败 */
  configPanelSaveError: string;
  /** ConfigPanel 基础参数区标题 */
  configPanelBasicParams: string;
  /** ConfigPanel 因子池标题 */
  configPanelFactorPool: string;
  /** ConfigPanel 因子池占位符 */
  configPanelFactorPoolPlaceholder: string;
  /** ConfigPanel 数据预处理标题 */
  configPanelPreprocessing: string;
  /** ConfigPanel 极值缩尾 */
  configPanelWinsorization: string;
  /** ConfigPanel 中性化 */
  configPanelNeutralization: string;
  /** ConfigPanel 标准化 */
  configPanelStandardization: string;
  /** ConfigPanel 时序窗口参数 */
  configPanelWindowParams: string;
  /** ConfigPanel 回看窗口 */
  configPanelLookbackWindow: string;
  /** ConfigPanel 持仓周期 */
  configPanelHoldPeriod: string;
  /** ConfigPanel 指标工具箱 */
  configPanelIndicatorToolbox: string;
  /** ConfigPanel 指标名称 */
  configPanelMACD: string;
  configPanelRSI: string;
  configPanelBollinger: string;
  /** ConfigPanel 动态参数区 */
  configPanelDynamicParams: string;
  /** ConfigPanel 数据源绑定 */
  configPanelDataSource: string;
  /** ConfigPanel 衰减半衰期 */
  configPanelDecayHalfLife: string;
  /** ConfigPanel 映射目标因子 */
  configPanelMappingTarget: string;
  /** ConfigPanel 预览按钮 */
  configPanelPreview: string;
  /** ConfigPanel 提交任务 */
  configPanelSubmitTask: string;
  /** ─── KlineChart ─── */
  /** [预览引擎] 标签 */
  klineChartPreviewEngine: string;
  /** 预览引擎 hover 提示 */
  klineChartPreviewEngineTooltip: string;
  /** 品种搜索占位符 */
  klineChartSymbolSearch: string;
  /** fingerprint 变更 toast */
  klineChartFingerprintChanged: string;
  /** 加载提示 */
  klineChartLoading: string;
  /** 成交量标签 */
  klineChartVolume: string;
  /** 策略专属副图 — RSI */
  klineChartRSI: string;
  /** 策略专属副图 — IC 序列 */
  klineChartIC: string;
  /** 策略专属副图 — 价差 */
  klineChartSpread: string;
  /** 策略专属副图 — 情感得分 */
  klineChartSentiment: string;
  /** open/high/low/close 标签前缀 */
  klineChartOHLC: string;
  /** 买入信号 */
  klineChartBuy: string;
  /** 卖出信号 */
  klineChartSell: string;
  /** 信号原因 */
  klineChartReason: string;
  /** 因子快照 */
  klineChartFactorSnapshot: string;
  /** ─── WorkspacePage ─── */
  workspaceStep1Label: string;
  workspaceStep2Label: string;
  workspaceBackButton: string;
  workspaceRunDiagnostics: string;
  workspaceDiagnosticsRunning: string;
  workspaceDiagnosticsFailed: string;
  workspaceDiagnosticExpired: string;
  workspaceRecalculate: string;
  workspaceConfirmStep2: string;
  workspaceConfigSummary: string;
  workspaceSubmitBacktest: string;
  workspaceBacktestRunning: string;
  workspaceBacktestFailed: string;
  workspaceICSeries: string;
  workspaceLayeredReturns: string;
  workspaceCorrelationHeatmap: string;
  workspaceParamSensitivity: string;
  workspaceSignalDist: string;
  workspaceSlippageStress: string;
  workspaceMacroCorrelation: string;
  workspaceEconomicCycle: string;
  workspaceCARChart: string;
  workspaceEventSamples: string;
  workspaceSHAPImportance: string;
  workspaceLossCurves: string;
  workspacePerformanceTitle: string;
  workspaceEquityCurve: string;
  workspaceTradeDetails: string;
  workspaceStep1Desc: string;
  workspaceStep2Desc: string;
  workspaceDiagnosticsLabel: string;
  workspaceBacktestLabel: string;
  workspaceSignalMetrics: string;
  workspaceReturnMetrics: string;
  workspaceRiskMetrics: string;
  /** 回测参数表单标签 */
  workspaceBacktestSymbol: string;
  workspaceBacktestTimeframe: string;
  workspaceBacktestInitialCapital: string;
  workspaceBacktestStartDate: string;
  workspaceBacktestEndDate: string;
  workspaceBacktestConfigTitle: string;
  /** ─── 三 Tab 导航 ─── */
  workspaceTabConfig: string;
  workspaceTabDiagnose: string;
  workspaceTabBacktest: string;
  workspaceNoConfigHint: string;
}

export interface LanguageContent {
  navItems: NavItem[];
  pages: Record<PageId, PageContent>;
  strategies: StrategyRow[];
  marketTicks: MarketTick[];
  jobs: ResearchJob[];
  reportMetricLabels: {
    return: string;
    drawdown: string;
    sharpe: string;
    mode: string;
  };
  ui: UiCopy;
  research: ResearchCopy;
  runningState: string;
  completedState: string;
  failedState: string;
  queuedState: string;
  reportTitlePrefix: string;
  runJobPrefix: string;
  draftSuffix: string;
  factors: FactorDisplayRow[];
  factorEvalResults: FactorEvalDisplayResult[];
  /** 因子评估报告（13 模块完整版） */
  factorReports: FactorReportFull[];
  /** 因子报告 UI 文案 */
  factorReportUiCopy: FactorReportUiCopy;
  /** 报告 UI 文案 */
  reportUiCopy: ReportUiCopy;
}

export interface ResearchCopy {
  empty: string;
  sessions: string;
  unassigned: string;
  unassignedEmpty: string;
  timeline: string;
  strategyCatalog: string;
  strategyCatalogEmpty: string;
  strategyCatalogUnavailable: string;
  addInspiration: string;
  strategy: string;
  inspiration: string;
  save: string;
  finish: string;
  exclude: string;
  assign: string;
  title: string;
  candidate: string;
  goal: string;
  initialHypothesis: string;
  implementationChanges: string;
  experiments: string;
  currentConclusion: string;
  failedAttempts: string;
  learnings: string;
  openQuestions: string;
  saveFailed: string;
  saved: string;
  finished: string;
  ideaAdded: string;
  excluded: string;
  assigned: string;
}

// ─── 回测报告类型（10 大模块） ──────────────────────────────

/** 策略概述 */
export interface ReportOverview {
  name: string;
  version: string;
  logic: string;
  instruments: string[];
  timeRange: { start: string; end: string };
  frequency: string;
  benchmark: string;
  /** 策略类型分类（select/timing/position/composite/portfolio） */
  strategyCategory?: string;
  /** 适用市场环境 */
  suitableMarketRegime?: string[];
  /** 策略核心逻辑说明（比 logic 更结构化） */
  coreLogic?: string;
  /** 组合策略构成（仅 composite/portfolio 类型） */
  composition?: Array<{
    name: string;
    weight: number;
    description: string;
  }>;
  /** 关键参数说明 */
  keyParameters?: Array<{
    name: string;
    value: string;
    description: string;
  }>;
}

/** 数据与参数 */
export interface ReportDataParams {
  dataSource: string;
  adjustmentType: string;
  fee: { commission: number; stampTax: number };
  slippage: { model: string; value: number };
  capital: { initialCash: number; maxLeverage: number; positionLimit: number };
  params: { label: string; value: string }[];
}

/** 收益指标 */
export interface ReportReturnMetrics {
  cumulativeReturn: number;
  totalReturn: number;
  annualizedReturn: number;
  alpha: number;
  benchmarkReturn: number;
}

/** 风险指标 */
export interface ReportRiskMetrics {
  maxDrawdown: number;
  maxDrawdownDuration: number;
  annualizedVolatility: number;
  downsideVolatility: number;
  var95: number;
  cvar95: number;
  calmarRatio: number;
  /** Sortino 比率 */
  sortinoRatio?: number;
  /** 收益偏度 */
  skewness?: number;
  /** 收益峰度 */
  kurtosis?: number;
}

/** 风险调整后收益 */
export interface ReportRiskAdjMetrics {
  sharpeRatio: number;
  sortinoRatio: number;
  informationRatio: number;
  treynorRatio: number;
}

/** 交易统计 */
export interface ReportTradeStats {
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  winRate: number;
  profitLossRatio: number;
  avgHoldingDays: number;
  turnoverRate: number;
  maxSingleProfit: number;
  maxSingleLoss: number;
  /** 每笔交易盈亏百分比，用于盈亏分布直方图 */
  pnlDistribution: number[];
  /** 最大连续盈利次数 */
  maxConsecutiveWins?: number;
  /** 最大连续亏损次数 */
  maxConsecutiveLosses?: number;
  /** 持仓集中度（HHI 指数） */
  concentrationIndex?: number;
}

/** 资金曲线数据点 */
export interface EquityDataPoint {
  timestamp: number;
  equity: number;
}

/** 月度/年度收益 */
export interface MonthlyReturn {
  year: number;
  month: number;
  return_pct: number;
}

export interface AnnualReturn {
  year: number;
  return_pct: number;
}

/** 回撤曲线点 */
export interface DrawdownPoint {
  timestamp: number;
  drawdown: number;
}

/** 资金曲线模块 */
export interface ReportEquityData {
  equityCurve: EquityDataPoint[];
  benchmarkCurve: EquityDataPoint[];
  monthlyReturns: MonthlyReturn[];
  annualReturns: AnnualReturn[];
  drawdownCurve: DrawdownPoint[];
}

/** 参数敏感性 */
export interface ParamSensitivity {
  paramName: string;
  variations: { value: number; return: number; sharpe: number; drawdown: number }[];
}

/** 滚动回测窗口 */
export interface RollingWindowResult {
  start: string;
  end: string;
  return: number;
  sharpe: number;
  drawdown: number;
}

/** 市场环境 */
export interface MarketRegimeResult {
  regime: 'bull' | 'bear' | 'sideways';
  return: number;
  sharpe: number;
  drawdown: number;
  days: number;
}

/** 稳健性检验 */
export interface ReportRobustness {
  paramSensitivity: ParamSensitivity[];
  rollingWindows: RollingWindowResult[];
  marketRegimes: MarketRegimeResult[];
  outOfSampleReturn: number;
  shuffledReturn: number;
  /** Walk-forward 分析结果 */
  walkForward?: {
    windows: Array<{
      period: string;
      inSampleReturn: number;
      outOfSampleReturn: number;
      decay: number;
    }>;
    avgDecay: number;
  };
}

/** 行业暴露 */
export interface IndustryExposure {
  industry: string;
  weight: number;
  contribution: number;
}

/** 因子暴露 */
export interface FactorExposure {
  factor: string;
  exposure: number;
  contribution: number;
}

/** 择时 vs 选股 */
export interface TimingSelection {
  timing: number;
  selection: number;
  residual: number;
}

/** 风险归因 */
export interface ReportAttribution {
  industryExposures: IndustryExposure[];
  factorExposures: FactorExposure[];
  timingSelection: TimingSelection;
  /** Brinson 归因（选股/择时/交互） */
  brinsonAttribution?: {
    allocationEffect: number;
    selectionEffect: number;
    interactionEffect: number;
    totalActiveReturn: number;
  };
}

export type KeywordTileCategory = 'assumption' | 'limitation' | 'risk' | 'observation';

export interface KeywordTileItem {
  text: string;
  category?: KeywordTileCategory;
}

/** 潜在问题 */
export interface ReportIssues {
  overfittingRisk: 'low' | 'medium' | 'high';
  survivorshipBias: boolean;
  lookAheadBias: boolean;
  liquidityAssessment: string;
  liquidityAssessmentItems?: KeywordTileItem[];
  capacityEstimate: string;
  capacityEstimateItems?: KeywordTileItem[];
}

// ─── 回测报告扩展模块（基于 5 个回测报告框架） ──────────────

/** 执行摘要（框架3/4/5 要求：一页纸核心结论） */
export interface ReportExecutiveSummary {
  /** 一句话核心结论 */
  oneLineConclusion: string;
  /** 是否推荐实盘 */
  recommendedForLive: boolean;
  /** 推荐理由 */
  recommendationReason: string;
  /** 核心三指标（年化收益/最大回撤/夏普） */
  keyMetrics: {
    annualizedReturn: number;
    maxDrawdown: number;
    sharpeRatio: number;
  };
  /** 是否跑赢基准 */
  beatsBenchmark: boolean;
  /** 主要风险点 */
  mainRisks: string[];
  /** 策略类型标识（select/timing/position/composite/portfolio） */
  strategyCategory: string;
}

/** 结论与建议（框架1/2/3/4/5 要求） */
export interface ReportConclusion {
  /** 策略优势 */
  advantages: string[];
  /** 潜在风险 */
  potentialRisks: string[];
  /** 改进方向 */
  improvements: string[];
  /** 实盘建议 */
  liveTradingAdvice: {
    suggestedCapital: string;
    suggestedInitialPosition: string;
    riskControlRules: string[];
  };
  /** 适用市场环境 */
  suitableMarketRegime: string[];
}

/** 仓位分析（框架3 核心：仓位管理策略差异化部分） */
export interface ReportPositionAnalysis {
  /** 平均仓位水平 */
  avgPositionLevel: number;
  /** 仓位分布（空仓/轻仓/半仓/满仓时间占比） */
  positionDistribution: { level: string; ratio: number }[];
  /** 仓位与波动关系（高波动期是否降仓） */
  volatilityRelation: string;
  /** 加减仓行为统计 */
  positionAdjustments: {
    profitAddCount: number;
    lossAddCount: number;
    profitAddEffect: number;
    lossAddEffect: number;
  };
  /** 单标的仓位集中度 */
  maxSinglePosition: number;
  /** 仓位调整频率（天） */
  adjustmentFrequency: number;
  /** 仓位时序数据 */
  positionCurve: { timestamp: number; position: number }[];
}

/** 子策略归因（框架4/5 核心：组合策略归因） */
export interface ReportSubStrategyAttribution {
  /** 子策略独立回测对比 */
  independentComparison: {
    name: string;
    annualizedReturn: number;
    annualizedVolatility: number;
    maxDrawdown: number;
    sharpe: number;
    description: string;
  }[];
  /** 边际贡献分析 */
  marginalContributions: {
    module: string;
    contribution: number;
  }[];
  /** 时序归因（按季度） */
  timeSeriesAttribution: {
    period: string;
    contributions: { module: string; value: number }[];
    total: number;
  }[];
  /** 交互效应 */
  interactionEffect: number;
}

/** 压力测试（框架1/2/4 要求：极端市场情景） */
export interface ReportStressTest {
  /** 历史极端场景测试结果 */
  scenarios: {
    name: string;
    period: string;
    strategyDrawdown: number;
    benchmarkDrawdown: number;
    recoveryDays: number;
    note: string;
  }[];
  /** 蒙特卡洛模拟结果（无数据时为 null） */
  monteCarlo: {
    simulatedPaths: number;
    medianReturn: number;
    percentile5: number;
    percentile95: number;
    probPositiveReturn: number;
  } | null;
}

/** 成本敏感性分析（框架1/2/5 要求） */
export interface ReportCostSensitivity {
  /** 成本假设说明 */
  costAssumption: {
    commission: number;
    stampTax: number;
    slippage: number;
    impactCost: number;
  };
  /** 扣除成本前后对比 */
  beforeAfterCost: {
    metric: string;
    beforeCost: number;
    afterCost: number;
  }[];
  /** 成本占收益比例 */
  costDragRatio: number;
  /** 滑点敏感性 */
  slippageSensitivity: {
    slippageBp: number;
    annualizedReturn: number;
    sharpe: number;
  }[];
  /** 年化换手率 */
  annualTurnover: number;
}

/** 基准比较表（框架3 要求） */
export interface ReportBenchmarkComparison {
  /** 对比指标行 */
  rows: {
    metric: string;
    strategy: string;
    benchmark: string;
    excess: string;
  }[];
}

/** 风险提示与附录（框架1/5 要求） */
export interface ReportRiskWarnings {
  /** 不足与风险提示 */
  limitations: {
    category: string;
    description: string;
  }[];
  /** 关键代码片段 */
  codeSnippets: {
    title: string;
    language: string;
    code: string;
  }[];
  /** 术语表 */
  glossary: {
    term: string;
    definition: string;
  }[];
  /** 关键红线检查 */
  redLines: {
    rule: string;
    threshold: string;
    actual: string;
    passed: boolean;
  }[];
}

/** 完整回测报告（前端展示用） */
export interface BacktestReportFull {
  id: string;
  taskId: string;
  strategyName: string;
  strategyVersion: string;
  strategyDescription: string;

  // 1. 策略概述
  overview: ReportOverview;

  // 2. 数据与参数
  dataParams: ReportDataParams;

  // 3. 收益指标
  returnMetrics: ReportReturnMetrics;

  // 4. 风险指标
  riskMetrics: ReportRiskMetrics;

  // 5. 风险调整后收益
  riskAdjMetrics: ReportRiskAdjMetrics;

  // 6. 交易统计
  tradeStats: ReportTradeStats;

  // 7. 资金曲线
  equityData: ReportEquityData;

  // 8. 稳健性检验
  robustness: ReportRobustness;

  // 9. 风险归因
  attribution: ReportAttribution;

  // 10. 潜在问题
  issues: ReportIssues;

  // 11. 执行摘要
  executiveSummary: ReportExecutiveSummary;

  // 12. 结论与建议
  conclusion: ReportConclusion;

  // 13. 仓位分析
  positionAnalysis: ReportPositionAnalysis;

  // 14. 子策略归因
  subStrategyAttribution: ReportSubStrategyAttribution;

  // 15. 压力测试
  stressTest: ReportStressTest;

  // 16. 成本敏感性
  costSensitivity: ReportCostSensitivity;

  // 17. 基准比较
  benchmarkComparison: ReportBenchmarkComparison;

  // 18. 风险提示与附录
  riskWarnings: ReportRiskWarnings;

  status: string;
  generatedAt: string;
  /** 策略分类（与 API BacktestReportFull.category 对齐） */
  strategyCategory?: string;
  /** 策略子分类（与 API BacktestReportFull.subcategory 对齐） */
  strategySubcategory?: string | null;
  /** 配置快照 hash（与 API BacktestReportFull.configHash 对齐） */
  configHash?: string;
}

/** 报告 Tab ID */
export type ReportTabId =
  | 'overview'
  | 'dataParams'
  | 'returnMetrics'
  | 'riskMetrics'
  | 'riskAdjMetrics'
  | 'tradeStats'
  | 'equity'
  | 'robustness'
  | 'attribution'
  | 'issues'
  | 'executiveSummary'
  | 'conclusion'
  | 'positionAnalysis'
  | 'subStrategyAttribution'
  | 'stressTest'
  | 'costSensitivity'
  | 'benchmarkComparison'
  | 'riskWarnings';

/** 报告 UI 文案 */
export interface ReportUiCopy {
  overview: Record<string, string>;
  dataParams: Record<string, string>;
  returnMetrics: Record<string, string>;
  riskMetrics: Record<string, string>;
  riskAdj: Record<string, string>;
  tradeStats: Record<string, string>;
  equity: Record<string, string>;
  robustness: Record<string, string>;
  attribution: Record<string, string>;
  issues: Record<string, string>;
  executiveSummary: Record<string, string>;
  conclusion: Record<string, string>;
  positionAnalysis: Record<string, string>;
  subStrategyAttribution: Record<string, string>;
  stressTest: Record<string, string>;
  costSensitivity: Record<string, string>;
  benchmarkComparison: Record<string, string>;
  riskWarnings: Record<string, string>;
  tabs: Record<ReportTabId, string>;
  chartLabels: {
    annualizedReturn: string;
    maxDrawdown: string;
    sharpe: string;
    cumulativeReturn: string;
    annualizedVolatility: string;
    returnRate: string;
    var95: string;
    strategy: string;
    benchmark: string;
    excess: string;
    returnComparison: string;
    riskAdjReturn: string;
    backtestReport: string;
    switchReport: string;
    reportModules: string;
    noData: string;
    priceUp: string;
    priceDown: string;
  };
}

// ─── 因子评估报告类型（13 大模块） ──────────────────────────

/** 因子评级 */
export type FactorGrade = 'A' | 'B' | 'C' | 'D';

/** 模块1：因子基本信息 */
export interface FactorReportBasicInfo {
  name: string;
  category: string;
  dataSource: string;
  updateFrequency: string;
  formula: string;
  params: { label: string; value: string }[];
  processing: { standardization: string; winsorization: string; neutralization: string };
  version: string;
  reportDate: string;
  backtestRange: { start: string; end: string };
}

/** 模块2：描述性统计 */
export interface FactorReportDescriptiveStats {
  mean: number;
  std: number;
  median: number;
  percentiles: { p5: number; p25: number; p75: number; p95: number };
  skewness: number;
  kurtosis: number;
  missingRatio: number;
  coverage: number;
  coverageByCap: { cap: string; coverage: number }[];
  timeSeriesStability: number;
  distributionBins: { bin: string; count: number }[];
}

/** 模块3.1：分层回测 */
export interface FactorReportGroupBacktest {
  nGroups: number;
  groupAnnualReturns: { group: string; annualReturn: number }[];
  groupMetrics: { group: string; sharpe: number; maxDrawdown: number; winRate: number }[];
  longShortReturn: number;
  longShortSharpe: number;
  topExcessReturn: number;
  groupNavCurves: { group: string; points: { t: number; nav: number }[] }[];
  longShortNavCurve: { t: number; nav: number }[];
}

/** 模块3.2：IC 分析 */
export interface FactorReportICAnalysis {
  icMean: number;
  icStd: number;
  icWinRate: number;
  rankIcMean: number;
  rankIcStd: number;
  icSeries: { date: string; ic: number; rankIc: number }[];
  icCumulative: { date: string; cumIc: number }[];
  icDecay: { lag: string; ic: number }[];
  icMonthlyDistribution: { bin: string; count: number }[];
}

/** 模块3.3：回归分析 */
export interface FactorReportRegression {
  factorReturn: number;
  tStat: number;
  neweyWestT: number;
  grsStat: number | null;
  grsPValue: number | null;
  rSquared: number;
  factorReturnSeries: { date: string; ret: number }[];
}

/** 模块4：风险分析 */
export interface FactorReportRisk {
  factorVolatility: number;
  maxDrawdown: number;
  maxDrawdownDuration: number;
  negativeMonthRatio: number;
  regimePerformance: { regime: string; return: number; sharpe: number; drawdown: number }[];
  var95: number;
  cvar95: number;
  exposures: { factor: string; exposure: number }[];
}

/** 模块5：换手率&交易成本 */
export interface FactorReportTurnover {
  monthlyTurnover: number;
  quarterlyTurnover: number;
  singleSideTurnover: number;
  doubleSideTurnover: number;
  costSensitivity: { feeBps: number; navImpact: number }[];
  topHoldingOverlap: number;
}

/** 模块6：中性化&剥离 */
export interface FactorReportNeutralization {
  rawVsNeutralized: { metric: string; raw: number; neutralized: number }[];
  pureAlphaIc: { orthogonalTo: string; ic: number }[];
  redundancyMatrix: { factorA: string; factorB: string; correlation: number }[];
  vif: { factor: string; vif: number }[];
}

/** 模块7：分域表现 */
export interface FactorReportDomain {
  byCap: { cap: string; ic: number; groupReturn: number }[];
  byIndustry: { industry: string; ic: number; groupReturn: number }[];
  byRegime: { regime: string; ic: number; groupReturn: number }[];
  byValuation: { level: string; ic: number; groupReturn: number }[];
  byLiquidity: { level: string; ic: number; groupReturn: number }[];
  byBoard: { board: string; ic: number; groupReturn: number }[];
}

/** 模块8：相关性分析 */
export interface FactorReportCorrelation {
  correlationMatrix: { factorA: string; factorB: string; corr: number }[];
  returnCorrelation: { factorA: string; factorB: string; corr: number }[];
  clusters: { cluster: string; factors: string[] }[];
  pcaVariance: { component: string; variance: number; cumulative: number }[];
}

/** 模块9：多因子组合贡献 */
export interface FactorReportMultiFactor {
  weightInModel: number;
  marginalIcImprovement: number;
  marginalSharpeImprovement: number;
  interactionEffects: { withFactor: string; effect: number }[];
}

/** 模块10：经济逻辑 */
export interface FactorReportEconomicLogic {
  economicExplanation: string;
  literatureRefs: string[];
  aShareSpecific: string;
  dataSnoopingRisk: 'low' | 'medium' | 'high';
}

/** 模块11：稳健性检验 */
export interface FactorReportRobustness {
  paramSensitivity: {
    paramName: string;
    variations: { value: string; ic: number; groupReturn: number }[];
  }[];
  inSampleVsOutOfSample: { metric: string; inSample: number; outOfSample: number }[];
  benchmarkComparison: { benchmark: string; ic: number; groupReturn: number }[];
  weightingComparison: { method: string; ic: number; groupReturn: number }[];
  survivorshipBiasHandled: boolean;
}

/** 模块12：监控指标 */
export interface FactorReportMonitoring {
  realtimeIc: number;
  realtimeIcThreshold: number;
  coverage: number;
  coverageThreshold: number;
  directionReversalCount: number;
  directionReversalThreshold: number;
  extremeValueRatio: number;
  extremeValueThreshold: number;
  dataDelay: string;
  dataDelayThreshold: string;
  alerts: {
    metric: string;
    value: string;
    threshold: string;
    status: 'normal' | 'warning' | 'critical';
  }[];
}

/** 模块13：结论与建议 */
export interface FactorReportConclusion {
  grade: FactorGrade;
  gradeReason: string;
  recommendedScenarios: string[];
  riskWarnings: string[];
  nextActions: string[];
}

/** 因子报告 Tab ID */
export type FactorReportTabId =
  | 'basicInfo'
  | 'descriptiveStats'
  | 'effectiveness'
  | 'riskAnalysis'
  | 'turnoverCost'
  | 'neutralization'
  | 'domainAnalysis'
  | 'correlation'
  | 'multiFactor'
  | 'economicLogic'
  | 'robustness'
  | 'monitoring'
  | 'conclusion';

/** 完整因子评估报告 */
export interface FactorReportFull {
  id: string;
  factorId: string;
  factorName: string;
  generatedAt: string;
  basicInfo: FactorReportBasicInfo;
  descriptiveStats: FactorReportDescriptiveStats;
  groupBacktest: FactorReportGroupBacktest;
  icAnalysis: FactorReportICAnalysis;
  regression: FactorReportRegression;
  risk: FactorReportRisk;
  turnover: FactorReportTurnover;
  neutralization: FactorReportNeutralization;
  domain: FactorReportDomain;
  correlation: FactorReportCorrelation;
  multiFactor: FactorReportMultiFactor;
  economicLogic: FactorReportEconomicLogic;
  robustness: FactorReportRobustness;
  monitoring: FactorReportMonitoring;
  conclusion: FactorReportConclusion;
}

/** 因子报告 UI 文案 */
export interface FactorReportUiCopy {
  tabs: Record<FactorReportTabId, string>;
  basicInfo: Record<string, string>;
  descriptiveStats: Record<string, string>;
  effectiveness: Record<string, string>;
  riskAnalysis: Record<string, string>;
  turnoverCost: Record<string, string>;
  neutralization: Record<string, string>;
  domainAnalysis: Record<string, string>;
  correlation: Record<string, string>;
  multiFactor: Record<string, string>;
  economicLogic: Record<string, string>;
  robustness: Record<string, string>;
  monitoring: Record<string, string>;
  conclusion: Record<string, string>;
}
