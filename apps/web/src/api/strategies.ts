import { apiGet } from './client';

export interface StrategyCapability {
  role: 'standalone' | 'selector' | 'timing' | 'position';
  canBacktest: boolean;
  canDiagnose: boolean;
  markets: string[];
  timeframes: string[];
  warmupBars?: number;
  unavailableReason?: 'COMPONENT_ONLY' | 'NOT_RELEASED' | 'CAPABILITY_UNAVAILABLE';
}

export interface ApiStrategy {
  capability?: StrategyCapability;
  name: string;
  description: string;
  params: ApiStrategyParam[];
  version: string;
  modes?: string[];
  /** 策略类型标识（与 Python StrategyKind 对齐） */
  kind?: string;
  /** 是否可独立回测（组件策略如选股器/择时器/仓位器不可独立回测） */
  backtestable?: boolean;
  /** 策略分类（与 Python StrategyCategory 对齐） */
  category?: string;
  /** 策略子分类（与 Python StrategySubcategory 对齐） */
  subcategory?: string | null;
  /** 是否可进入工作流 */
  workflowReady?: boolean;
  /** 策略摘要 */
  summary?: string;
}

export interface ApiStrategyParam {
  key: string;
  label: string;
  type: string;
  default: number | string | boolean;
  min?: number;
  max?: number;
  options?: string[];
  /** 是否在 K 线预览中显示 */
  chart_relevant?: boolean;
  /** UI 约束条件列表 */
  ui_constraints?: Array<{
    kind: string;
    target_field: string;
    target_value: unknown;
    action_value?: unknown;
  }>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStrategy(value: unknown): boolean {
  return isRecord(value) && typeof value.name === 'string';
}

export function fetchStrategies(signal?: AbortSignal): Promise<ApiStrategy[]> {
  return apiGet<ApiStrategy[]>('/strategies', {
    validate: (value) => Array.isArray(value) && value.every(isStrategy),
    label: 'strategies',
    signal,
  });
}

export function fetchStrategy(name: string, signal?: AbortSignal): Promise<ApiStrategy> {
  return apiGet<ApiStrategy>(`/strategies/${name}`, {
    validate: isStrategy,
    label: 'strategy detail',
    signal,
  });
}
