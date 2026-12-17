import { beforeEach, describe, it, expect, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useResearchWorkflow } from '../src/hooks/useResearchWorkflow';
import { fetchTask } from '../src/api/tasks';
import { ApiError } from '../src/api/client';
import { fetchReports, fetchReport } from '../src/api/reports';

vi.mock('../src/api/reports', () => ({
  fetchReports: vi.fn().mockResolvedValue([]),
  fetchReport: vi.fn().mockResolvedValue(null),
}));

vi.mock('../src/api/tasks', () => ({ fetchTask: vi.fn() }));

async function flushAsyncWork() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function renderWorkflow(language: 'en' | 'zh' = 'en') {
  const view = renderHook(() => useResearchWorkflow(language));
  await flushAsyncWork();
  return view;
}

function reportFixture(id: string, strategyName = 'Dual MA') {
  return {
    id,
    strategyName,
    symbol: '600519',
    timeframe: '1d',
    taskId: 'original-task',
    createdAt: 1,
    totalReturn: 0,
    annualizedReturn: 0,
    sharpeRatio: 0,
    maxDrawdown: 0,
    winRate: 0,
    totalTrades: 0,
    reportData: {},
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(fetchReports).mockReset();
  vi.mocked(fetchReports).mockResolvedValue([]);
  vi.mocked(fetchReport).mockReset();
  vi.mocked(fetchReport).mockResolvedValue(
    null as unknown as Awaited<ReturnType<typeof fetchReport>>
  );
  vi.mocked(fetchTask).mockReset();
  vi.mocked(fetchTask).mockResolvedValue(
    undefined as unknown as Awaited<ReturnType<typeof fetchTask>>
  );
  window.history.replaceState(null, '', '/');
});

describe('useResearchWorkflow', () => {
  it('loads a report by the URL ID and restores the history location', async () => {
    vi.mocked(fetchTask).mockResolvedValueOnce({
      id: 'task-2',
      status: 'pending',
      type: 'backtest',
      payload: {},
      submittedAt: 1,
    });
    vi.mocked(fetchReport).mockResolvedValueOnce(reportFixture('report-1'));
    window.history.replaceState(null, '', '?page=backtest&reportId=report-1');
    const { result } = await renderWorkflow();
    expect(fetchReport).toHaveBeenCalledWith('report-1', expect.any(AbortSignal));
    expect(result.current.reportDetail.data?.strategyName).toBe('Dual MA');
    await act(async () => {
      window.history.replaceState(null, '', '?page=jobs&taskId=task-2');
      window.dispatchEvent(new window.PopStateEvent('popstate'));
    });
    expect(result.current.state.activePage).toBe('jobs');
    expect(fetchTask).toHaveBeenCalledWith('task-2', expect.any(AbortSignal));
    expect(result.current.taskDetail.data?.id).toBe('task-2');
  });

  it('loads only summaries on the report history page', async () => {
    window.history.replaceState(null, '', '?page=backtest');
    await renderWorkflow();
    expect(fetchReports).toHaveBeenCalledWith({ limit: 50 }, expect.any(AbortSignal));
    expect(fetchReport).not.toHaveBeenCalled();
  });

  it('distinguishes unknown report IDs from request failures', async () => {
    vi.mocked(fetchReport).mockRejectedValueOnce(new ApiError(404, 'Not found'));
    window.history.replaceState(null, '', '?page=backtest&reportId=unknown');
    const { result } = await renderWorkflow();
    expect(result.current.reportDetail.missing).toBe(true);
    expect(result.current.reportDetail.error?.kind).toBe('not_found');
    expect(result.current.reportDetail.error?.status).toBe(404);
    expect(result.current.reportDetail.data).toBeNull();
  });

  it('retries a failed report detail with the same ID and only GET', async () => {
    vi.mocked(fetchReport)
      .mockRejectedValueOnce(new ApiError(503, 'down', { code: 'UNAVAILABLE' }))
      .mockResolvedValueOnce(reportFixture('report-1'));
    window.history.replaceState(null, '', '?page=backtest&reportId=report-1');
    const { result } = await renderWorkflow();
    expect(result.current.reportDetail.error).toBeInstanceOf(ApiError);
    expect(result.current.reportDetail.error?.kind).toBe('http');
    expect(result.current.reportDetail.error?.status).toBe(503);
    expect(result.current.reportDetail.missing).toBe(false);
    const listCalls = vi.mocked(fetchReports).mock.calls.length;
    await act(async () => {
      await result.current.reportDetail.reload();
    });
    await flushAsyncWork();
    expect(vi.mocked(fetchReport).mock.calls.map((call) => call[0])).toEqual([
      'report-1',
      'report-1',
    ]);
    expect(result.current.reportDetail.data?.strategyName).toBe('Dual MA');
    expect(result.current.reportDetail.error).toBeNull();
    expect(vi.mocked(fetchReports).mock.calls.length).toBe(listCalls);
  });

  it('keeps classified auth and forbidden detail errors', async () => {
    vi.mocked(fetchReport)
      .mockRejectedValueOnce(new ApiError(401, 'unauthorized', { code: 'UNAUTHORIZED' }))
      .mockRejectedValueOnce(new ApiError(403, 'forbidden', { code: 'FORBIDDEN' }));
    window.history.replaceState(null, '', '?page=backtest&reportId=report-1');
    const { result } = await renderWorkflow();
    expect(result.current.reportDetail.error?.kind).toBe('auth');
    expect(result.current.reportDetail.error?.status).toBe(401);
    expect(result.current.reportDetail.missing).toBe(false);
    await act(async () => {
      await result.current.reportDetail.reload();
    });
    expect(result.current.reportDetail.error?.kind).toBe('forbidden');
    expect(result.current.reportDetail.error?.status).toBe(403);
    expect(result.current.reportDetail.missing).toBe(false);
  });

  it('retries a failed task detail with the same ID', async () => {
    vi.mocked(fetchTask)
      .mockRejectedValueOnce(new ApiError(0, 'network', undefined, 'network'))
      .mockResolvedValueOnce({
        id: 'task-1',
        status: 'running',
        type: 'backtest',
        payload: {},
        submittedAt: 1,
      });
    window.history.replaceState(null, '', '?page=jobs&taskId=task-1');
    const { result } = await renderWorkflow();
    expect(result.current.taskDetail.error?.kind).toBe('network');
    expect(result.current.taskDetail.missing).toBe(false);
    await act(async () => {
      await result.current.taskDetail.reload();
    });
    expect(vi.mocked(fetchTask).mock.calls.map((call) => call[0])).toEqual(['task-1', 'task-1']);
    expect(result.current.taskDetail.data?.id).toBe('task-1');
    expect(result.current.taskDetail.error).toBeNull();
  });

  it('ignores a late detail response from a previous ID after switching', async () => {
    const first = deferred<ReturnType<typeof reportFixture>>();
    vi.mocked(fetchReport)
      .mockImplementationOnce(() => first.promise)
      .mockResolvedValueOnce(reportFixture('report-2', 'Second'))
      .mockResolvedValueOnce(reportFixture('report-1', 'Fresh'));
    window.history.replaceState(null, '', '?page=backtest&reportId=report-1');
    const { result } = await renderWorkflow();
    expect(fetchReport).toHaveBeenCalledTimes(1);
    act(() => {
      result.current.navigate({ page: 'backtest', reportId: 'report-2' });
    });
    await waitFor(() => expect(result.current.reportDetail.data?.id).toBe('report-2'));
    expect(result.current.reportDetail.data?.strategyName).toBe('Second');
    await act(async () => {
      first.resolve(reportFixture('report-1', 'Stale'));
    });
    await flushAsyncWork();
    expect(result.current.reportDetail.data?.id).toBe('report-2');
    expect(result.current.reportDetail.data?.strategyName).toBe('Second');
    act(() => {
      result.current.navigate({ page: 'backtest', reportId: 'report-1' });
    });
    await waitFor(() =>
      expect(result.current.reportDetail.data?.strategyName).toBe('Fresh')
    );
    expect(vi.mocked(fetchReport).mock.calls.map((call) => call[0])).toEqual([
      'report-1',
      'report-2',
      'report-1',
    ]);
  });

  it('hides previous detail immediately while a new ID loads', async () => {
    const next = deferred<ReturnType<typeof reportFixture>>();
    vi.mocked(fetchReport)
      .mockResolvedValueOnce(reportFixture('report-1'))
      .mockImplementationOnce(() => next.promise);
    window.history.replaceState(null, '', '?page=backtest&reportId=report-1');
    const { result } = await renderWorkflow();
    expect(result.current.reportDetail.data?.id).toBe('report-1');
    act(() => {
      result.current.navigate({ page: 'backtest', reportId: 'report-2' });
    });
    expect(result.current.reportDetail.data).toBeNull();
    expect(result.current.reportDetail.loading).toBe(true);
    await act(async () => {
      next.resolve(reportFixture('report-2'));
    });
    await waitFor(() => expect(result.current.reportDetail.data?.id).toBe('report-2'));
  });

  it('retries the report list independently', async () => {
    vi.mocked(fetchReports)
      .mockRejectedValueOnce(new ApiError(503, 'down'))
      .mockResolvedValueOnce([]);
    window.history.replaceState(null, '', '?page=backtest');
    const { result } = await renderWorkflow();
    expect(result.current.reportList.error?.kind).toBe('http');
    await act(async () => {
      await result.current.reportList.reload();
    });
    expect(result.current.reportList.error).toBeNull();
    expect(result.current.reportList.data).toEqual([]);
    expect(fetchReports).toHaveBeenCalledTimes(2);
  });

  it('initializes with strategy library as active page', async () => {
    const { result } = await renderWorkflow('en');
    expect(result.current.state.activePage).toBe('strategy');
  });

  it('switches active page on nav click', async () => {
    const { result } = await renderWorkflow('en');
    act(() => result.current.handleNavClick('strategy'));
    expect(result.current.state.activePage).toBe('strategy');
  });

  it('ignores invalid page ids', async () => {
    const { result } = await renderWorkflow('en');
    act(() => result.current.handleNavClick('invalid-page'));
    expect(result.current.state.activePage).toBe('strategy');
  });

  it('does nothing when viewing report for a job without one', async () => {
    const { result } = await renderWorkflow('en');
    const fakeJob = {
      id: 'nonexistent',
      name: 'Fake',
      kind: 'Test',
      state: 'Running',
      progress: 50,
      strategyName: 'Fake',
    };
    act(() => result.current.handleViewReport(fakeJob));
    expect(result.current.state.activePage).toBe('strategy');
  });
});
