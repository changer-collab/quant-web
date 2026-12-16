import type { MouseEvent } from 'react';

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
  if ('reportId' in location && location.reportId) params.set('reportId', location.reportId);
  else if ('runId' in location && location.runId) params.set('runId', location.runId);
  if ('taskId' in location && location.taskId) params.set('taskId', location.taskId);
  return '?' + params.toString();
}

export function readLocation(search: string): ResearchLocation {
  const params = new URLSearchParams(search);
  const page = params.get('page');
  const id = (key: string) => params.get(key)?.trim() || undefined;
  switch (page) {
    case 'workspace': {
      const strategyId = id('strategyId');
      const runId = id('runId');
      return { page, ...(strategyId && { strategyId }), ...(strategyId && runId && { runId }) };
    }
    case 'backtest': {
      const reportId = id('reportId');
      const runId = id('runId');
      return reportId ? { page, reportId } : { page, ...(runId && { runId }) };
    }
    case 'jobs': {
      const taskId = id('taskId');
      return { page, ...(taskId && { taskId }) };
    }
    case 'research': {
      const strategyId = id('strategyId');
      return { page, ...(strategyId && { strategyId }) };
    }
    case 'dashboard':
    case 'data':
    case 'settings':
      return { page };
    default:
      return { page: 'strategy' };
  }
}

export function followLink(event: MouseEvent<HTMLAnchorElement>, navigate: () => void) {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  event.preventDefault();
  navigate();
}
