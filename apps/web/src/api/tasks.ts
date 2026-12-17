import { apiGet, apiPost } from './client';
import type { ConfigSnapshot } from '../data/types';

export type ApiTaskType =
  | 'backtest'
  | 'factor_compute'
  | 'factor_eval'
  | 'ai_train'
  | 'diagnostics'
  | 'collect';
export type ApiTaskStatus = 'pending' | 'running' | 'completed' | 'failed';

export interface ApiTask {
  runId?: string;
  id: string;
  type: ApiTaskType;
  status: ApiTaskStatus;
  payload: Record<string, unknown>;
  submittedAt: number;
  startedAt?: number;
  completedAt?: number;
  result?: Record<string, unknown>;
  error?: string;
  progress?: number;
  lines?: string[];
}

/** SSE 任务事件 */
export interface TaskStreamEvent {
  type: 'progress' | 'log' | 'status' | 'result' | 'error';
  taskId: string;
  percent?: number;
  message?: string;
  level?: string;
  /** 任务结果 ID（诊断/回测），顶层透出供前端判别 */
  resultId?: string;
  /** 任务结果类型判别字段，顶层透出供前端分派渲染 */
  resultType?: 'diagnostics' | 'backtest';
  data?: Record<string, unknown>;
  error?: { code: string; message: string };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasStringFields(value: unknown, fields: string[]): boolean {
  return isRecord(value) && fields.every((field) => typeof value[field] === 'string');
}

function isTask(value: unknown): boolean {
  return (
    hasStringFields(value, ['id', 'status', 'type']) && isRecord((value as ApiTask).payload)
  );
}

function isTaskDetail(value: unknown): boolean {
  return isTask(value);
}

function isSubmitBacktestResponse(value: unknown): boolean {
  return hasStringFields(value, ['id', 'status']);
}

function isSubmitFactorEvalResponse(value: unknown): boolean {
  return hasStringFields(value, ['taskId', 'status']);
}

export function fetchTasks(type?: ApiTaskType, signal?: AbortSignal): Promise<ApiTask[]> {
  const query = type ? `?type=${type}` : '';
  return apiGet<ApiTask[]>(`/tasks${query}`, {
    validate: (value) => Array.isArray(value) && value.every(isTask),
    label: 'tasks',
    signal,
  });
}

export function fetchTask(id: string, signal?: AbortSignal): Promise<ApiTask> {
  return apiGet<ApiTask>(`/tasks/${encodeURIComponent(id)}`, {
    validate: isTaskDetail,
    label: 'task detail',
    signal,
  });
}

export function submitBacktest(payload: {
  strategy: string;
  symbol: string;
  timeframe: string;
  initialCash?: number;
  slippage?: number;
  startTs?: number;
  endTs?: number;
  configSnapshot?: ConfigSnapshot;
}): Promise<{ id: string; status: ApiTaskStatus }> {
  return apiPost<{ id: string; status: ApiTaskStatus }>(
    '/tasks',
    { type: 'backtest', payload },
    { validate: isSubmitBacktestResponse, label: 'submit backtest' }
  );
}

export function submitFactorEval(
  factorId: string,
  symbol?: string
): Promise<{ taskId: string; status: ApiTaskStatus }> {
  return apiPost<{ taskId: string; status: ApiTaskStatus }>(
    `/factors/${factorId}/evaluate`,
    { symbol },
    { validate: isSubmitFactorEvalResponse, label: 'factor evaluation' }
  );
}

/** 打开 SSE 连接，返回关闭函数 */
export function streamTask(
  taskId: string,
  onEvent: (event: TaskStreamEvent) => void,
  onError?: (err: Event) => void
): () => void {
  const es = new EventSource(`/api/tasks/${taskId}/stream`);
  let terminalEventReceived = false;

  es.onmessage = (e) => {
    try {
      const event = JSON.parse(e.data) as TaskStreamEvent;
      if (event.type === 'result' || event.type === 'error') {
        terminalEventReceived = true;
      }
      onEvent(event);
      if (terminalEventReceived) {
        es.close();
      }
    } catch {
      // 忽略解析错误
    }
  };
  es.onerror = () => {
    es.close();
    if (!terminalEventReceived) {
      onError?.(new Event('error'));
    }
  };
  return () => es.close();
}
