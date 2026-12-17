import { useMemo } from 'react';
import { useApi } from './useApi';
import { fetchStrategies, type ApiStrategy, type ApiStrategyParam } from '../api/strategies';
import type { StrategyRow, StrategyParam, UIConstraint, UiCopy } from '../appData';

/** 将 API 策略参数映射为前端 StrategyParam */
export function mapParam(api: ApiStrategyParam): StrategyParam {
  return {
    key: api.key,
    name: api.key,
    label: api.label,
    type: api.type as StrategyParam['type'],
    default: api.default,
    min: api.min,
    max: api.max,
    range: api.min !== undefined && api.max !== undefined ? [api.min, api.max] : undefined,
    options: api.options,
    chartRelevant: api.chart_relevant,
    uiConstraints: (api.ui_constraints ?? []).map((c) => ({
      kind: c.kind as UIConstraint['kind'],
      targetField: c.target_field,
      targetValue: c.target_value,
      actionValue: c.action_value,
    })),
  };
}

/** 将 API 策略映射为前端 StrategyRow */
function mapStrategy(api: ApiStrategy): StrategyRow {
  return {
    id: api.name,
    capability: api.capability,
    mode: api.category ?? 'non_factor',
    name: api.description || api.name,
    type: api.subcategory ?? 'Trend',
    return: '—',
    drawdown: '—',
    sharpe: '—',
    status: 'stable',
    description: api.description,
    version: api.version,
    kind: api.kind,
    params: (api.params ?? []).map(mapParam),
    category: api.category,
    subcategory: api.subcategory,
    workflowReady: api.workflowReady,
    summary: api.summary,
  };
}

export function useStrategies() {
  const { data, loading, error, reload } = useApi<ApiStrategy[]>((signal) =>
    fetchStrategies(signal)
  );

  const strategies = useMemo(() => (data ?? []).map(mapStrategy), [data]);

  return { strategies, loading, error, reload };
}

export function canEnterWorkspace(strategy: StrategyRow) {
  return strategy.capability?.role === 'standalone' && strategy.capability.canBacktest;
}

export function workspaceUnavailableReason(strategy: StrategyRow, ui: UiCopy) {
  const reason = strategy.capability?.unavailableReason;
  if (reason === 'COMPONENT_ONLY') return ui.navigation.componentOnly;
  if (reason === 'NOT_RELEASED') return ui.navigation.notReleased;
  return ui.navigation.unknownCapability;
}
