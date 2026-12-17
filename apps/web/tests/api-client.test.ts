import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  API_TIMEOUT_MS,
  apiDelete,
  apiGet,
  apiPost,
  apiPut,
  getApiErrorKind,
  isApiError,
  type ApiErrorKind,
} from '../src/api/client';
import { fetchStrategies } from '../src/api/strategies';
import {
  fetchRun,
  fetchRuns,
  fetchInstruments,
  fetchResearchCoverage,
  preflightRun,
  startRun,
} from '../src/api/runs';
import { fetchReports, fetchReport } from '../src/api/reports';
import {
  fetchResearchSessions,
  fetchUnassignedResearchEvents,
  fetchResearchSession,
} from '../src/api/research';
import { fetchTasks, fetchTask, submitBacktest } from '../src/api/tasks';

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function stubFetch(responseOrFactory: Response | (() => Response | Promise<Response>)) {
  const fetchMock = vi.fn(() => {
    const response =
      typeof responseOrFactory === 'function' ? responseOrFactory() : responseOrFactory.clone();
    return Promise.resolve(response);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

async function expectApiError(
  promise: Promise<unknown>,
  expected: { kind: ApiErrorKind; status: number; message?: string | RegExp }
) {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(Error);
  expect(caught).toBeInstanceOf(ApiError);
  const apiError = caught as ApiError;
  expect(apiError.kind).toBe(expected.kind);
  expect(apiError.status).toBe(expected.status);
  if (typeof expected.message === 'string') {
    expect(apiError.message).toBe(expected.message);
  } else if (expected.message) {
    expect(apiError.message).toMatch(expected.message);
  }
  return apiError;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('api client protocol errors', () => {
  it('keeps the ApiError constructor compatible and classifies helpers', () => {
    const error = new ApiError(422, 'failed', {
      issues: [{ code: 'GAP', date: '2024-01-05', message: 'missing' }],
    });
    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.kind).toBe('http');
    expect(error.message).toBe('failed');
    expect(error.body?.issues).toHaveLength(1);
    expect(isApiError(error)).toBe(true);
    expect(isApiError(error, 'http')).toBe(true);
    expect(isApiError(error, 'auth')).toBe(false);
    expect(getApiErrorKind(error)).toBe('http');
    expect(getApiErrorKind(new Error('plain'))).toBeNull();
  });

  it.each([
    {
      status: 401,
      body: {
        code: 'UNAUTHENTICATED',
        message: '请先登录',
        issues: [{ code: 'SESSION', message: 'expired' }],
      },
      kind: 'auth' as const,
      message: '请先登录',
    },
    {
      status: 403,
      body: { error: 'FORBIDDEN' },
      kind: 'forbidden' as const,
      message: /403/u,
    },
    {
      status: 404,
      body: { code: 'REPORT_NOT_FOUND' },
      kind: 'not_found' as const,
      message: /404/u,
    },
    {
      status: 503,
      body: { code: 'UPSTREAM_DOWN', message: '上游暂不可用' },
      kind: 'http' as const,
      message: '上游暂不可用',
    },
  ])(
    'maps HTTP $status to $kind while preserving server body fields',
    async ({ status, body, kind, message }) => {
      stubFetch(jsonResponse(body, status));
      const error = await expectApiError(apiGet('/protected'), {
        kind,
        status,
        message,
      });
      expect(error.body).toBeDefined();
      if ('message' in body) expect(error.body?.message).toBe(body.message);
      if ('issues' in body) expect(error.body?.issues).toEqual(body.issues);
      if ('code' in body) expect(error.body?.code).toBe(body.code);
      if ('error' in body) expect(error.body?.code).toBe(body.error);
    }
  );

  it('uses a clear default message when the server error has no message', async () => {
    stubFetch(jsonResponse({ code: 'BROKEN' }, 500));
    const error = await expectApiError(apiGet('/broken'), {
      kind: 'http',
      status: 500,
    });
    expect(error.message).toContain('500');
    expect(error.body?.code).toBe('BROKEN');
  });

  it('classifies HTML returned with 200 as a response error instead of parsing it as JSON', async () => {
    stubFetch(
      new Response('<html><body>login</body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      })
    );
    const error = await expectApiError(apiGet('/html'), {
      kind: 'response',
      status: 200,
    });
    expect(error.body?.code).toBe('INVALID_CONTENT_TYPE');
    expect(error.message).toContain('text/html');
  });

  it('classifies malformed JSON as a response error', async () => {
    stubFetch(
      new Response('{"items": [', {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    const error = await expectApiError(apiGet('/malformed'), {
      kind: 'response',
      status: 200,
    });
    expect(error.body?.code).toBe('INVALID_JSON');
  });

  it('accepts +json media types', async () => {
    stubFetch(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/vnd.quant+json; charset=utf-8' },
      })
    );
    await expect(apiGet('/vendor-json')).resolves.toEqual({ ok: true });
  });

  it('rejects non-array or malformed list payloads with a structure response error', async () => {
    stubFetch(
      new Response(JSON.stringify({ strategies: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    const error = await expectApiError(fetchStrategies(), {
      kind: 'response',
      status: 200,
    });
    expect(error.body?.code).toBe('INVALID_STRUCTURE');
  });

  it('accepts empty arrays as valid empty lists', async () => {
    stubFetch(jsonResponse([]));
    await expect(fetchStrategies()).resolves.toEqual([]);
  });

  it('returns undefined for successful 204 delete responses', async () => {
    const fetchMock = stubFetch(new Response(null, { status: 204 }));
    await expect(apiDelete('/reports/r1')).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/reports/r1',
      expect.objectContaining({ method: 'DELETE', signal: expect.any(AbortSignal) })
    );
  });

  it('keeps 204 success for writes with no response body', async () => {
    const fetchMock = stubFetch(new Response(null, { status: 204 }));
    await expect(apiPost('/tasks', {})).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/tasks',
      expect.objectContaining({ method: 'POST', signal: expect.any(AbortSignal) })
    );
  });

  it('rejects empty 200 response bodies for writes instead of returning undefined', async () => {
    stubFetch(
      () =>
        new Response('', {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
    );
    const postError = await expectApiError(apiPost('/tasks', {}), {
      kind: 'response',
      status: 200,
    });
    expect(postError.body?.code).toBe('INVALID_JSON');

    stubFetch(
      () =>
        new Response('', {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
    );
    const putError = await expectApiError(apiPut('/config', {}), {
      kind: 'response',
      status: 200,
    });
    expect(putError.body?.code).toBe('INVALID_JSON');
  });
});

describe('api client transport errors', () => {
  it('times out slow requests, aborts the signal, and rejects with a timeout error', async () => {
    vi.useFakeTimers();
    let aborted = false;
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        const onAbort = () => {
          aborted = true;
          reject(new DOMException('Aborted', 'AbortError'));
        };
        if (signal?.aborted) onAbort();
        else signal?.addEventListener('abort', onAbort, { once: true });
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const request = apiGet('/slow');
    const assertion = expectApiError(request, {
      kind: 'timeout',
      status: 0,
    });
    await vi.advanceTimersByTimeAsync(API_TIMEOUT_MS);
    const error = await assertion;

    expect(error.message).toMatch(/timed out|timeout/iu);
    expect(aborted).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it('keeps the timeout active while reading a stalled response body', async () => {
    vi.useFakeTimers();
    let requestSignal: AbortSignal | undefined;
    const stream = new ReadableStream({ start() {} });
    vi.stubGlobal(
      'fetch',
      vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
        requestSignal = init?.signal ?? undefined;
        return Promise.resolve(
          new Response(stream, {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        );
      })
    );

    const request = apiGet('/stalled-body');
    const assertion = expectApiError(request, { kind: 'timeout', status: 0 });
    await vi.advanceTimersByTimeAsync(0);
    expect(requestSignal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(API_TIMEOUT_MS);
    const error = await assertion;
    expect(error.message).toMatch(/timed out|timeout/iu);
    expect(requestSignal?.aborted).toBe(true);
  });

  it('classifies external AbortSignal cancellation separately from timeout', async () => {
    let fetchSignal: AbortSignal | undefined;
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      fetchSignal = init?.signal ?? undefined;
      return new Promise<Response>((_resolve, reject) => {
        const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
        if (fetchSignal?.aborted) onAbort();
        else fetchSignal?.addEventListener('abort', onAbort, { once: true });
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();
    const request = apiGet('/cancelled', { signal: controller.signal });
    await Promise.resolve();
    controller.abort();

    const error = await expectApiError(request, { kind: 'aborted', status: 0 });
    expect(error.kind).not.toBe('timeout');
    expect(error.message).toMatch(/取消|abort/iu);
    expect(fetchSignal?.aborted).toBe(true);
  });

  it('rejects pre-aborted external signals without starting a fetch', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();
    controller.abort();

    const error = await expectApiError(apiGet('/pre-aborted', { signal: controller.signal }), {
      kind: 'aborted',
      status: 0,
    });
    expect(error.kind).not.toBe('timeout');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('classifies rejected fetch promises as network errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    const error = await expectApiError(apiGet('/offline'), {
      kind: 'network',
      status: 0,
    });
    expect(error.message).toMatch(/network/iu);
    expect(error.body).toBeUndefined();
  });

  it('classifies synchronous fetch throws as network errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => {
        throw new Error('sync failure');
      })
    );
    const error = await expectApiError(apiGet('/sync-failure'), {
      kind: 'network',
      status: 0,
    });
    expect(error.message).toMatch(/network/iu);
  });
});

describe('api endpoint structural validation', () => {
  it('accepts legacy report summaries and minimally valid list/detail payloads', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/reports') {
        return jsonResponse([
          {
            id: 'report-1',
            taskId: 'task-1',
            strategyName: 'Dual MA',
            symbol: '600519.SH',
            timeframe: '1d',
            createdAt: 1,
            totalReturn: 0.1,
            annualizedReturn: 0.2,
            sharpeRatio: 1,
            maxDrawdown: -0.1,
            winRate: 0.5,
            totalTrades: 4,
          },
        ]);
      }
      if (url.startsWith('/api/reports/')) {
        return jsonResponse({
          id: 'report-1',
          taskId: 'task-1',
          strategyName: 'Dual MA',
          symbol: '600519.SH',
          timeframe: '1d',
          createdAt: 1,
          totalReturn: 0.1,
          annualizedReturn: 0.2,
          sharpeRatio: 1,
          maxDrawdown: -0.1,
          winRate: 0.5,
          totalTrades: 4,
          reportData: {},
        });
      }
      if (url.startsWith('/api/runs')) {
        if (url === '/api/runs') {
          return jsonResponse([
            {
              runId: 'run-1',
              taskId: 'task-1',
              strategyId: 'dual_ma',
              status: 'completed',
              submittedAt: 1,
              retryable: false,
            },
          ]);
        }
        return jsonResponse({
          runId: 'run-1',
          taskId: 'task-1',
          strategyId: 'dual_ma',
          status: 'completed',
          submittedAt: 1,
          retryable: false,
          runInput: {},
        });
      }
      if (url.startsWith('/api/tasks')) {
        if (url === '/api/tasks' || url.startsWith('/api/tasks?')) {
          return jsonResponse([
            { id: 'task-1', type: 'backtest', status: 'completed', payload: {}, submittedAt: 1 },
          ]);
        }
        return jsonResponse({
          id: 'task-1',
          type: 'backtest',
          status: 'completed',
          payload: {},
          submittedAt: 1,
        });
      }
      if (url === '/api/strategies') {
        return jsonResponse([
          { name: 'dual_ma', description: 'Dual MA', params: [], version: '1' },
        ]);
      }
      if (url === '/api/research/sessions') {
        return jsonResponse([{ id: 'rs-1', strategy: 'dual_ma', status: 'collecting' }]);
      }
      if (url === '/api/research/events/unassigned') {
        return jsonResponse([{ id: 'ev-1', eventType: 'git_commit', payload: {} }]);
      }
      if (url.startsWith('/api/research/sessions/')) {
        return jsonResponse({
          session: { id: 'rs-1', strategy: 'dual_ma', status: 'collecting' },
          events: [],
        });
      }
      if (url === '/api/data/research-instruments') {
        return jsonResponse([{ symbol: '600519.SH', exchange: 'SSE', timeframes: ['1d'] }]);
      }
      if (url.startsWith('/api/data/research-coverage')) {
        return jsonResponse({
          status: 'covered',
          source: 'aistock',
          symbol: '600519.SH',
          benchmark: '000300.SH',
          requested: { start: '2026-01-01', end: '2026-01-02' },
          actual: {
            firstDate: '2026-01-01',
            lastDate: '2026-01-02',
            expectedDays: 2,
            tradingDays: 2,
            suspendedDays: 0,
            missingDates: [],
            missingBenchmarkDates: [],
            unavailableDates: [],
            unknownYears: [],
          },
          lastSync: null,
        });
      }
      throw new Error(`unexpected url ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchReports()).resolves.toHaveLength(1);
    await expect(fetchReport('report-1')).resolves.toMatchObject({ id: 'report-1' });
    await expect(fetchRuns()).resolves.toHaveLength(1);
    await expect(fetchTasks()).resolves.toHaveLength(1);
    await expect(fetchTask('task-1')).resolves.toMatchObject({ id: 'task-1' });
    await expect(fetchStrategies()).resolves.toHaveLength(1);
    await expect(fetchResearchSessions()).resolves.toHaveLength(1);
    await expect(fetchUnassignedResearchEvents()).resolves.toHaveLength(1);
    await expect(fetchResearchSession('rs-1')).resolves.toMatchObject({
      session: { id: 'rs-1' },
    });
    await expect(fetchInstruments()).resolves.toHaveLength(1);
    await expect(
      fetchResearchCoverage({
        symbol: '600519.SH',
        benchmark: '000300.SH',
        start: '2026-01-01',
        end: '2026-01-02',
      })
    ).resolves.toMatchObject({ status: 'covered' });
  });

  it('rejects malformed items and detail objects', async () => {
    stubFetch(
      jsonResponse([{ runId: 'run-1', taskId: 'task-1' }])
    );
    const runsError = await expectApiError(fetchRuns(), {
      kind: 'response',
      status: 200,
    });
    expect(runsError.body?.code).toBe('INVALID_STRUCTURE');

    stubFetch(
      jsonResponse({ status: 'covered', source: 'aistock' })
    );
    const coverageError = await expectApiError(
      fetchResearchCoverage({
        symbol: '600519.SH',
        benchmark: '000300.SH',
        start: '2026-01-01',
        end: '2026-01-02',
      }),
      { kind: 'response', status: 200 }
    );
    expect(coverageError.body?.code).toBe('INVALID_STRUCTURE');

    stubFetch(jsonResponse([{ symbol: '600519.SH' }]));
    const instrumentsError = await expectApiError(fetchInstruments(), {
      kind: 'response',
      status: 200,
    });
    expect(instrumentsError.body?.code).toBe('INVALID_STRUCTURE');
  });

  it('rejects coverage payloads with incomplete nested fields', async () => {
    stubFetch(
      jsonResponse({
        status: 'covered',
        source: 'aistock',
        requested: { start: '2026-01-01', end: '2026-01-02' },
        actual: {
          firstDate: null,
          lastDate: null,
          expectedDays: 0,
          tradingDays: 0,
          suspendedDays: 0,
          missingDates: [],
          missingBenchmarkDates: [],
          unavailableDates: [],
        },
        lastSync: null,
      })
    );
    const error = await expectApiError(
      fetchResearchCoverage({
        symbol: '600519.SH',
        benchmark: '000300.SH',
        start: '2026-01-01',
        end: '2026-01-02',
      }),
      { kind: 'response', status: 200 }
    );
    expect(error.body?.code).toBe('INVALID_STRUCTURE');
  });

  it('rejects tasks without payload records and malformed run attempts', async () => {
    stubFetch(jsonResponse([{ id: 'task-1', type: 'backtest', status: 'pending' }]));
    const taskError = await expectApiError(fetchTasks(), { kind: 'response', status: 200 });
    expect(taskError.body?.code).toBe('INVALID_STRUCTURE');

    stubFetch(
      jsonResponse({
        runId: 'run-1',
        taskId: 'task-1',
        strategyId: 'dual_ma',
        status: 'completed',
        runInput: {},
        attempts: [{ taskId: 'task-1' }],
      })
    );
    const runError = await expectApiError(fetchRun('run-1'), {
      kind: 'response',
      status: 200,
    });
    expect(runError.body?.code).toBe('INVALID_STRUCTURE');
  });

  it('rejects research session details with non-array or malformed events', async () => {
    stubFetch(
      jsonResponse({
        session: { id: 'rs-1', strategy: 'dual_ma', status: 'collecting' },
        events: {},
      })
    );
    const nonArrayError = await expectApiError(fetchResearchSession('rs-1'), {
      kind: 'response',
      status: 200,
    });
    expect(nonArrayError.body?.code).toBe('INVALID_STRUCTURE');

    stubFetch(
      jsonResponse({
        session: { id: 'rs-1', strategy: 'dual_ma', status: 'collecting' },
        events: [{ id: 'ev-1' }],
      })
    );
    const malformedEventError = await expectApiError(fetchResearchSession('rs-1'), {
      kind: 'response',
      status: 200,
    });
    expect(malformedEventError.body?.code).toBe('INVALID_STRUCTURE');
  });

  it('rejects research events without a payload record', async () => {
    stubFetch(jsonResponse([{ id: 'ev-1', eventType: 'git_commit' }]));
    const error = await expectApiError(fetchUnassignedResearchEvents(), {
      kind: 'response',
      status: 200,
    });
    expect(error.body?.code).toBe('INVALID_STRUCTURE');
  });

  it('rejects coverage payloads missing symbol or benchmark and report details missing required strings', async () => {
    stubFetch(
      jsonResponse({
        status: 'covered',
        source: 'aistock',
        symbol: '600519.SH',
        requested: { start: '2026-01-01', end: '2026-01-02' },
        actual: {
          firstDate: '2026-01-01',
          lastDate: '2026-01-02',
          expectedDays: 2,
          tradingDays: 2,
          suspendedDays: 0,
          missingDates: [],
          missingBenchmarkDates: [],
          unavailableDates: [],
          unknownYears: [],
        },
        lastSync: null,
      })
    );
    const coverageError = await expectApiError(
      fetchResearchCoverage({
        symbol: '600519.SH',
        benchmark: '000300.SH',
        start: '2026-01-01',
        end: '2026-01-02',
      }),
      { kind: 'response', status: 200 }
    );
    expect(coverageError.body?.code).toBe('INVALID_STRUCTURE');

    stubFetch(
      jsonResponse({
        id: 'report-1',
        taskId: 'task-1',
        strategyName: 'Dual MA',
      })
    );
    const reportError = await expectApiError(fetchReport('report-1'), {
      kind: 'response',
      status: 200,
    });
    expect(reportError.body?.code).toBe('INVALID_STRUCTURE');
  });

  it('passes read API wrapper AbortSignal through to fetch and cancels in-flight requests', async () => {
    let fetchSignal: AbortSignal | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
        fetchSignal = init?.signal ?? undefined;
        return new Promise<Response>((_resolve, reject) => {
          const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
          if (fetchSignal?.aborted) onAbort();
          else fetchSignal?.addEventListener('abort', onAbort, { once: true });
        });
      })
    );
    const controller = new AbortController();
    const request = fetchRuns({ strategyId: 'dual_ma' }, controller.signal);
    await Promise.resolve();
    expect(fetchSignal?.aborted).toBe(false);
    controller.abort();

    const error = await expectApiError(request, { kind: 'aborted', status: 0 });
    expect(error.kind).not.toBe('timeout');
    expect(fetchSignal?.aborted).toBe(true);
  });

  it('validates write response structures for run and task submission endpoints', async () => {
    const draft = {
      strategyId: 'dual_ma',
      configHash: 'hash',
      symbol: '600519.SH',
      benchmark: '000300.SH',
      startDate: '2026-01-01',
      endDate: '2026-01-02',
      initialCash: 100000,
      commissionRate: 0.0003,
      minCommission: 5,
      stampTaxRate: 0.0005,
      slippageRate: 0,
      participationRate: 0.1,
    };

    stubFetch(jsonResponse({ runInputId: 'input-1' }));
    const preflightError = await expectApiError(preflightRun(draft), {
      kind: 'response',
      status: 200,
    });
    expect(preflightError.body?.code).toBe('INVALID_STRUCTURE');

    stubFetch(jsonResponse({ runId: 'run-1', taskId: 'task-1', status: 'pending' }));
    await expect(startRun('input-1', 'key-1')).resolves.toMatchObject({ runId: 'run-1' });

    stubFetch(jsonResponse({ status: 'pending' }));
    const submitError = await expectApiError(
      submitBacktest({ strategy: 'dual_ma', symbol: '600519.SH', timeframe: '1d' }),
      { kind: 'response', status: 200 }
    );
    expect(submitError.body?.code).toBe('INVALID_STRUCTURE');
  });
});
