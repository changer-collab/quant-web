import { beforeEach, describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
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

beforeEach(() => {
  vi.clearAllMocks();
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
    vi.mocked(fetchReport).mockResolvedValueOnce({
      id: 'report-1',
      strategyName: 'Dual MA',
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
    });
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
    expect(result.current.reportDetail.error).toBe('missing');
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
