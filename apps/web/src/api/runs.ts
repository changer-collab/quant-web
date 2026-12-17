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
  attempts?: Pick<RunAttempt, 'taskId' | 'status'>[];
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

export const fetchRunPreview = (id: string) =>
  apiGet<import('../data/types').PreviewResponse>('/runs/preview/' + encodeURIComponent(id));

export type ResearchExchange = 'SSE' | 'SZSE' | 'BSE';

export interface ResearchInstrument {
  symbol: string;
  name?: string;
  exchange: ResearchExchange;
  timeframes: string[];
}

export interface ResearchCoverageQuery {
  symbol: string;
  benchmark: string;
  start: string;
  end: string;
}

export type ResearchCoverageStatus = 'covered' | 'incomplete' | 'unavailable';

export interface ResearchCoverage {
  status: ResearchCoverageStatus;
  source: string;
  symbol: string;
  benchmark: string;
  requested: { start: string; end: string };
  actual: {
    firstDate: string | null;
    lastDate: string | null;
    expectedDays: number;
    tradingDays: number;
    suspendedDays: number;
    missingDates: string[];
    missingBenchmarkDates: string[];
    unavailableDates: string[];
    unknownYears: number[];
  };
  lastSync: {
    status: 'failed' | 'success';
    attemptedAt: number;
    lastCommittedDate: string | null;
    failedDate: string | null;
    errorCode: string | null;
  } | null;
}

export const fetchInstruments = () =>
  apiGet<ResearchInstrument[]>('/data/research-instruments');

export function fetchResearchCoverage(query: ResearchCoverageQuery): Promise<ResearchCoverage> {
  const search = new URLSearchParams({
    symbol: query.symbol,
    benchmark: query.benchmark,
    start: query.start,
    end: query.end,
  });
  return apiGet<ResearchCoverage>('/data/research-coverage?' + search);
}
