/**
 * Worker 独立入口 — 通过 HTTP 与 API 通信，轮询 pending 任务并处理
 *
 * 用法: tsx src/main.ts
 * 环境变量:
 *   API_BASE_URL - API 地址，默认 http://127.0.0.1:3002
 *   POLL_INTERVAL_MS - 轮询间隔，默认 1000
 */

import { BacktestHandler } from './handlers/backtest-handler.js';
import { CollectHandler } from './handlers/collect-handler.js';
import { DiagnosticsHandler } from './handlers/diagnostics-handler.js';
import { PythonBridge } from './python-bridge.js';
import { GitCollector } from './git-collector.js';
import { execFile } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { TaskStatus, type StreamEvent } from './types.js';
import type { TaskRecord, TaskHandler } from './types.js';

/** 根据任务类型创建对应的 handler */
function createHandler(taskType: string): TaskHandler | null {
  switch (taskType) {
    case 'backtest': {
      const bridge = new PythonBridge({ timeout: 120_000 });
      return new BacktestHandler(bridge);
    }
    case 'collect': {
      return new CollectHandler();
    }
    case 'diagnostics': {
      const bridge = new PythonBridge({ timeout: 120_000 });
      return new DiagnosticsHandler(bridge);
    }
    default:
      return null;
  }
}

const API_BASE = process.env.API_BASE_URL || 'http://127.0.0.1:3002';
const POLL_INTERVAL = parseInt(process.env.POLL_INTERVAL_MS ?? '1000', 10);
const GIT_SCAN_INTERVAL = parseInt(process.env.GIT_SCAN_INTERVAL_MS ?? '30000', 10);
const execFileAsync = promisify(execFile);

/** API 返回的任务视图 */
interface ApiTaskView {
  id: string;
  type: string;
  status: string;
  payload: Record<string, unknown>;
}

class ApiError extends Error {
  constructor(
    method: string,
    path: string,
    readonly status: number
  ) {
    super(`${method} ${path} failed: ${status}`);
  }
}

function apiFetch(path: string, init?: RequestInit, leaseToken?: string): Promise<Response> {
  const headers = new Headers(init?.headers);
  const workerToken = process.env.QUANT_WORKER_TOKEN;
  if (workerToken) headers.set('Authorization', `Bearer ${workerToken}`);
  if (leaseToken) headers.set('X-Quant-Task-Lease', leaseToken);
  return fetch(`${API_BASE}${path}`, { signal: AbortSignal.timeout(10_000), ...init, headers });
}

async function apiGet(path: string, leaseToken?: string): Promise<unknown> {
  const res = await apiFetch(path, undefined, leaseToken);
  if (!res.ok) throw new ApiError('GET', path, res.status);
  return res.json();
}

async function apiPost(path: string, body?: unknown, leaseToken?: string): Promise<unknown> {
  const res = await apiFetch(
    path,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    },
    leaseToken
  );
  if (!res.ok) throw new ApiError('POST', path, res.status);
  return res.json();
}

type Claim = { ok: true } | { taskId: string; leaseToken: string; runInputId: string };

function leaseRejected(error: unknown): boolean {
  return error instanceof ApiError && [401, 403, 404, 409].includes(error.status);
}

async function processResearchRun(taskId: string, leaseToken: string): Promise<void> {
  const taskPath = `/api/internal/tasks/${taskId}`;
  const post = (action: string, body?: unknown) =>
    apiPost(`${taskPath}/${action}`, body, leaseToken);
  let lost = false;
  let heartbeat: Promise<void> | undefined;
  let events = Promise.resolve();

  function onWriteError(error: unknown) {
    if (leaseRejected(error)) lost = true;
    console.error(`[worker] Research task ${taskId}:`, error);
  }

  const timer = setInterval(() => {
    if (lost || heartbeat) return;
    heartbeat = post('heartbeat')
      .then(() => {}, onWriteError)
      .finally(() => {
        heartbeat = undefined;
      });
  }, 15_000);

  try {
    const input = (await apiGet(`${taskPath}/input`, leaseToken)) as Record<string, unknown>;
    if (lost) return;
    const handler = new BacktestHandler(new PythonBridge({ timeout: 120_000 }));
    const result = await handler.handleResearch(input, (event) => {
      if (event.event !== 'progress' && event.event !== 'log') return;
      const { event: type, ...payload } = event;
      events = events
        .then(async () => {
          if (!lost) await post('event', { ...payload, type });
        })
        .catch(onWriteError);
    });
    await events;
    await heartbeat;
    if (!lost) await post('complete', { result });
  } catch (error) {
    await events;
    await heartbeat;
    onWriteError(error);
    if (!lost) {
      await post('fail', { error: error instanceof Error ? error.message : String(error) }).catch(
        onWriteError
      );
    }
  } finally {
    clearInterval(timer);
  }
}

async function getGitHead(): Promise<string | undefined> {
  try {
    const { stdout } = await execFileAsync('git', ['rev-parse', 'HEAD'], { cwd: process.cwd() });
    const head = stdout.trim();
    return head || undefined;
  } catch (error) {
    console.warn(
      '[worker] Failed to read Git HEAD:',
      error instanceof Error ? error.message : error
    );
    return undefined;
  }
}

async function getResearchCursor(source: string): Promise<string | undefined> {
  const response = await apiFetch(
    `/api/internal/research/collectors/${encodeURIComponent(source)}`
  );
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error(`读取研究采集游标失败: ${response.status}`);
  const state = (await response.json()) as { lastValue?: string };
  return state.lastValue;
}

async function scanGit(): Promise<void> {
  const collector = new GitCollector({
    cwd: process.cwd(),
    api: {
      getCursor: getResearchCursor,
      saveCursor: async (source, lastValue) => {
        const path = `/api/internal/research/collectors/${encodeURIComponent(source)}`;
        const response = await apiFetch(path, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lastValue }),
        });
        if (!response.ok) throw new ApiError('PUT', path, response.status);
      },
      ingestEvent: async (event) => {
        await apiPost('/api/internal/research/events', event);
      },
    },
  });
  const result = await collector.scan();
  if (result.collected > 0) {
    console.log(`[worker] Collected ${result.collected} Git commits`);
  }
}

/** 处理单个任务 */
async function processTask(task: ApiTaskView): Promise<void> {
  const taskId = task.id;
  console.log(`[worker] Processing task ${taskId} (type=${task.type})`);

  let claim: Claim;
  try {
    claim = (await apiPost(`/api/internal/tasks/${taskId}/claim`)) as Claim;
  } catch (err) {
    console.log(`[worker] Task ${taskId} claim failed: ${err}`);
    return;
  }

  if ('leaseToken' in claim) {
    await processResearchRun(claim.taskId, claim.leaseToken);
    return;
  }

  // 旧任务使用原有处理器。
  const handler = createHandler(task.type);
  if (!handler) {
    await apiPost(`/api/internal/tasks/${taskId}/fail`, {
      error: `Unsupported task type: ${task.type}`,
    });
    return;
  }

  // 3. 构造 TaskRecord
  const taskRecord: TaskRecord = {
    id: taskId,
    type: task.type as never,
    status: TaskStatus.Running,
    payload: task.payload,
    submittedAt: Date.now(),
    startedAt: Date.now(),
  };

  // 事件回调：转发到 API
  const onEvent = async (event: StreamEvent) => {
    try {
      if (event.event === 'progress') {
        await apiPost(`/api/internal/tasks/${taskId}/event`, {
          type: 'progress',
          percent: event.percent,
          message: event.message,
        });
      } else if (event.event === 'log') {
        await apiPost(`/api/internal/tasks/${taskId}/event`, {
          type: 'log',
          level: event.level,
          message: event.message,
        });
      } else if (event.event === 'research' && event.data && typeof event.data === 'object') {
        const researchEvent = event.data as {
          eventType?: string;
          dedupeKey?: string;
          payload?: Record<string, unknown>;
          occurredAt?: number;
        };
        if (!researchEvent.eventType || !researchEvent.dedupeKey || !researchEvent.payload) {
          throw new Error('Invalid research event emitted by task handler');
        }
        const gitHead = await getGitHead();
        await apiPost('/api/internal/research/events', {
          ...researchEvent,
          payload: { ...researchEvent.payload, gitHead },
        });
      }
    } catch (err) {
      console.error(`[worker] Failed to forward event for ${taskId}:`, err);
      if (event.event === 'research') throw err;
    }
  };

  try {
    const result = await handler.handle(taskRecord, onEvent as never);
    await apiPost(`/api/internal/tasks/${taskId}/complete`, { result });
    console.log(`[worker] Task ${taskId} completed`);
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    await apiPost(`/api/internal/tasks/${taskId}/fail`, { error: errorMsg });
    console.error(`[worker] Task ${taskId} failed:`, errorMsg);
  }
}

/** 轮询循环 */
let polling = false;

export async function pollOnce(): Promise<void> {
  if (polling) return;
  polling = true;
  try {
    const pending = (await apiGet('/api/internal/tasks/pending')) as ApiTaskView[];
    if (pending.length === 0) return;

    // 串行处理（避免并发回测冲突）
    for (const task of pending) {
      await processTask(task);
    }
  } catch (err) {
    console.error('[worker] Poll error:', err instanceof Error ? err.message : err);
  } finally {
    polling = false;
  }
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    for (const name of [
      'QUANT_WORKER_TOKEN',
      'API_BASE_URL',
      'QUANT_DB_PATH',
      'QUANT_SNAPSHOT_DIR',
      'PYTHON_PATH',
    ]) {
      if (!process.env[name]?.trim()) throw new Error('[worker] 缺少 ' + name);
    }
  }
  console.log(`[worker] Started, polling every ${POLL_INTERVAL}ms`);

  // 立即执行一次
  await pollOnce();
  await scanGit().catch((error) => {
    console.error('[worker] Git scan failed:', error instanceof Error ? error.message : error);
  });

  // 定时轮询
  setInterval(() => {
    void pollOnce();
  }, POLL_INTERVAL);
  setInterval(() => {
    void scanGit().catch((error) => {
      console.error('[worker] Git scan failed:', error instanceof Error ? error.message : error);
    });
  }, GIT_SCAN_INTERVAL);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((err) => {
    console.error('[worker] Fatal error:', err);
    process.exit(1);
  });
}
