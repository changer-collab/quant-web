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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasStringFields(value: unknown, fields: string[]): value is Record<string, unknown> {
  return isRecord(value) && fields.every((field) => typeof value[field] === 'string');
}

function isRunSummary(value: unknown): boolean {
  return hasStringFields(value, ['runId', 'status', 'taskId', 'strategyId']);
}

function isRunDetail(value: unknown): boolean {
  if (!isRunSummary(value)) return false;
  const record = value as Record<string, unknown>;
  if (!isRecord(record.runInput)) return false;
  if (record.attempts === undefined) return true;
  return (
    Array.isArray(record.attempts) &&
    record.attempts.every((attempt) => hasStringFields(attempt, ['taskId', 'status']))
  );
}

function isPreparedRun(value: unknown): boolean {
  return hasStringFields(value, [
    'runInputId',
    'snapshotId',
    'startDate',
    'endDate',
    'warmupStartDate',
  ]);
}

function isRunAttempt(value: unknown): boolean {
  return hasStringFields(value, ['runId', 'taskId', 'status']);
}

function isResearchInstrument(value: unknown): boolean {
  return isRecord(value) && typeof value.symbol === 'string' && Array.isArray(value.timeframes);
}

function isResearchInstrumentList(value: unknown): boolean {
  return Array.isArray(value) && value.every(isResearchInstrument);
}

function isNullableString(value: unknown): boolean {
  return value === null || typeof value === 'string';
}

function hasExpectedFields(value: unknown, fields: string[]): value is Record<string, unknown> {
  return isRecord(value) && fields.every((field) => field in value);
}

function isCoverageRequested(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.start === 'string' &&
    typeof value.end === 'string'
  );
}

function isCoverageActual(value: unknown): boolean {
  return (
    isRecord(value) &&
    isNullableString(value.firstDate) &&
    isNullableString(value.lastDate) &&
    typeof value.expectedDays === 'number' &&
    typeof value.tradingDays === 'number' &&
    typeof value.suspendedDays === 'number' &&
    Array.isArray(value.missingDates) &&
    Array.isArray(value.missingBenchmarkDates) &&
    Array.isArray(value.unavailableDates) &&
    Array.isArray(value.unknownYears)
  );
}

function isCoverageLastSync(value: unknown): boolean {
  if (value === null) return true;
  return (
    hasExpectedFields(value, [
      'status',
      'attemptedAt',
      'lastCommittedDate',
      'failedDate',
      'errorCode',
    ]) && typeof value.status === 'string'
  );
}

function isResearchCoverage(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.status === 'string' &&
    typeof value.source === 'string' &&
    typeof value.symbol === 'string' &&
    typeof value.benchmark === 'string' &&
    isCoverageRequested(value.requested) &&
    isCoverageActual(value.actual) &&
    isCoverageLastSync(value.lastSync)
  );
}

export const preflightRun = (draft: RunDraft) =>
  apiPost<PreparedRun>('/runs/preflight', draft, {
    validate: isPreparedRun,
    label: 'preflight run',
  });
export const startRun = (runInputId: string, idempotencyKey: string) =>
  apiPost<RunAttempt>(
    '/runs',
    { runInputId, idempotencyKey },
    { validate: isRunAttempt, label: 'start run' }
  );
export const retryRun = (runId: string, idempotencyKey: string) =>
  apiPost<RunAttempt>(
    '/runs/' + encodeURIComponent(runId) + '/retry',
    { idempotencyKey },
    { validate: isRunAttempt, label: 'retry run' }
  );
export const fetchRun = (runId: string, signal?: AbortSignal) =>
  apiGet<RunDetail>('/runs/' + encodeURIComponent(runId), {
    validate: isRunDetail,
    label: 'run detail',
    signal,
  });

type RunFilters = {
  strategyId?: string;
  status?: RunStatus;
  from?: string;
  to?: string;
};

export function fetchRuns(
  filter: RunFilters = {},
  signal?: AbortSignal
): Promise<RunSummary[]> {
  const search = new URLSearchParams();
  if (filter.strategyId) search.set('strategyId', filter.strategyId);
  if (filter.status) search.set('status', filter.status);
  if (filter.from) search.set('from', filter.from);
  if (filter.to) search.set('to', filter.to);
  const query = search.toString();
  return apiGet<RunSummary[]>('/runs' + (query ? '?' + query : ''), {
    validate: (value) => Array.isArray(value) && value.every(isRunSummary),
    label: 'runs',
    signal,
  });
}

export const fetchRunPreview = (id: string, signal?: AbortSignal) =>
  apiGet<import('../data/types').PreviewResponse>('/runs/preview/' + encodeURIComponent(id), {
    signal,
  });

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

export const fetchInstruments = (signal?: AbortSignal) =>
  apiGet<ResearchInstrument[]>('/data/research-instruments', {
    validate: isResearchInstrumentList,
    label: 'research instruments',
    signal,
  });

export function fetchResearchCoverage(
  query: ResearchCoverageQuery,
  signal?: AbortSignal
): Promise<ResearchCoverage> {
  const search = new URLSearchParams({
    symbol: query.symbol,
    benchmark: query.benchmark,
    start: query.start,
    end: query.end,
  });
  return apiGet<ResearchCoverage>('/data/research-coverage?' + search, {
    validate: isResearchCoverage,
    label: 'research coverage',
    signal,
  });
}
