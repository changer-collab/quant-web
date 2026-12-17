import { fetchReport, type ApiReportDetail } from '../src/api/reports';
vi.mock('../src/api/reports', () => ({ fetchReport: vi.fn().mockResolvedValue(null) }));
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  renderHook,
  within,
} from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { RunPage, RunWorkspace } from '../src/components/run-workspace';
import { PersistedReport } from '../src/components/persisted-report';
import { useBacktestRun } from '../src/hooks/useBacktestRun';
import {
  fetchRun,
  startRun,
  retryRun,
  preflightRun,
  fetchRunPreview,
  fetchResearchCoverage,
  type PreparedRun,
  type ResearchCoverage,
} from '../src/api/runs';
import { fetchStrategyConfig, saveStrategyConfig } from '../src/api/strategies-config';
import { fetchPreview } from '../src/api/preview';
import type { PreviewResponse } from '../src/data/types';
import { fetchTask, streamTask } from '../src/api/tasks';
import { ApiError } from '../src/api/client';
import { getStrategies, getUiCopy } from '../src/appData';

vi.mock('../src/components/kline-chart', () => ({ KlineChart: () => null }));
vi.mock('../src/api/tasks', () => ({ fetchTask: vi.fn(), streamTask: vi.fn() }));
vi.mock('../src/api/strategies-config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/api/strategies-config')>();
  return {
    ...actual,
    fetchStrategyConfig: vi.fn(),
    saveStrategyConfig: vi.fn(),
  };
});
vi.mock('../src/api/preview', () => ({ fetchPreview: vi.fn() }));
vi.mock('../src/api/runs', () => ({
  fetchRun: vi.fn(),
  startRun: vi.fn(),
  retryRun: vi.fn(),
  preflightRun: vi.fn(),
  fetchRunPreview: vi.fn(),
  fetchRuns: async () => [],
  fetchInstruments: async () => [{ symbol: '600519.SH', timeframes: ['1d'] }],
  fetchResearchCoverage: vi.fn(),
}));

function configRecord(
  params: Record<string, unknown> = { short_period: 5, long_period: 20 },
  hash = 'hash-1',
  persisted = true
) {
  return {
    persisted,
    configSnapshot: { strategy: 'dual_ma', hash, params },
    config_json: params,
    hash,
    updated_at: 1,
  };
}

function previewResponse(fingerprint = 'formal') {
  return {
    symbol: '600519.SH',
    bars: [],
    overlays: [],
    signals: [],
    pagination: { has_more: false, next_cursor: null },
    fingerprint,
    engine_version: '1',
  } as PreviewResponse;
}

function coverageResponse(status: ResearchCoverage['status'] = 'covered') {
  return {
    status,
    source: 'research',
    symbol: '600519.SH',
    benchmark: '000300.SH',
    requested: { start: '2024-01-01', end: '2024-01-10' },
    actual: {
      firstDate: '2024-01-02',
      lastDate: '2024-01-10',
      expectedDays: 8,
      tradingDays: 8,
      suspendedDays: 0,
      missingDates: [],
      missingBenchmarkDates: [],
      unavailableDates: [],
      unknownYears: [],
    },
    lastSync: null,
  } as ResearchCoverage;
}

function prepared(overrides: Partial<PreparedRun> = {}): PreparedRun {
  return {
    runInputId: 'run-input-1',
    snapshotId: 'snap-1',
    startDate: '2024-01-02',
    endDate: '2024-01-08',
    warmupStartDate: '2023-12-01',
    ...overrides,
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

async function renderWorkspace() {
  const view = render(
    <RunWorkspace
      language="zh"
      strategy={getStrategies('zh').find((s) => s.id === 'dual_ma')!}
      navigate={vi.fn()}
      ui={getUiCopy('zh')}
    />
  );
  await screen.findByLabelText('标的');
  return view;
}

function fillRunInputs(endDate = '2024-01-10') {
  fireEvent.change(screen.getByLabelText('标的'), { target: { value: '600519.SH' } });
  fireEvent.change(screen.getByLabelText('起始日期'), { target: { value: '2024-01-01' } });
  fireEvent.change(screen.getByLabelText('结束日期'), { target: { value: endDate } });
}

beforeEach(() => {
  vi.mocked(fetchRun).mockReset();
  vi.mocked(fetchTask).mockReset();
  vi.mocked(streamTask).mockReset();
  vi.mocked(retryRun).mockReset();
  vi.mocked(fetchStrategyConfig).mockReset();
  vi.mocked(saveStrategyConfig).mockReset();
  vi.mocked(fetchPreview).mockReset();
  vi.mocked(fetchResearchCoverage).mockReset();
  vi.mocked(preflightRun).mockReset();
  vi.mocked(fetchRunPreview).mockReset();
  vi.mocked(startRun).mockReset();
  vi.mocked(fetchStrategyConfig).mockResolvedValue(configRecord());
  vi.mocked(fetchResearchCoverage).mockResolvedValue(coverageResponse());
  vi.mocked(fetchRunPreview).mockResolvedValue(previewResponse());
});

async function flushMicrotasks() {
  await act(async () => {
    for (let index = 0; index < 10; index += 1) await Promise.resolve();
  });
}
const run = {
  runId: 'r1',
  strategyId: 'dual_ma',
  taskId: 't2',
  submittedAt: 1,
  status: 'completed' as const,
  retryable: false,
  runInput: {},
  reportId: 'report-1',
  attempts: [
    { taskId: 't1', status: 'failed' as const },
    { taskId: 't2', status: 'completed' as const },
  ],
};
it('opens both attempts and the persisted report without streaming a terminal task', async () => {
  vi.mocked(fetchRun).mockResolvedValue(run);
  vi.mocked(fetchTask).mockResolvedValue({
    id: 't2',
    type: 'backtest',
    status: 'completed',
    payload: {},
    submittedAt: 1,
  });
  render(<RunPage runId="r1" navigate={vi.fn()} language="zh" />);
  expect(await screen.findByRole('link', { name: '运行过程 · 第 1 次尝试' })).toHaveAttribute(
    'href',
    '?page=jobs&taskId=t1'
  );
  expect(screen.getByRole('link', { name: '运行过程 · 第 2 次尝试' })).toHaveAttribute(
    'href',
    '?page=jobs&taskId=t2'
  );
  const reportLink = screen.getByRole('link', { name: '查看回测报告' });
  expect(reportLink).toHaveAttribute('href', '?page=backtest&reportId=report-1');
  expect(reportLink.className).toContain('primaryAction');
  expect(streamTask).not.toHaveBeenCalled();
});
it('keeps a secondary report link for non-completed runs with a report id', async () => {
  vi.mocked(fetchRun).mockResolvedValue({ ...run, status: 'running', reportId: 'report-1' });
  vi.mocked(fetchTask).mockResolvedValue({
    id: 't2',
    type: 'backtest',
    status: 'running',
    payload: {},
    submittedAt: 1,
  });
  vi.mocked(streamTask).mockReturnValue(vi.fn());
  render(<RunPage runId="r1" navigate={vi.fn()} language="zh" />);
  const link = await screen.findByRole('link', { name: '回测报告' });
  expect(link).toHaveAttribute('href', '?page=backtest&reportId=report-1');
  expect(link.className).toContain('secondaryAction');
  expect(link.className).not.toContain('primaryAction');
  expect(screen.queryByRole('link', { name: '查看回测报告' })).toBeNull();
});

it('shows a classified run detail error and retries only GET for the same run', async () => {
  vi.mocked(fetchRun)
    .mockRejectedValueOnce(new ApiError(403, 'forbidden', { code: 'FORBIDDEN' }))
    .mockResolvedValue(run);
  vi.mocked(fetchTask).mockResolvedValue({
    id: 't2',
    type: 'backtest',
    status: 'completed',
    payload: {},
    submittedAt: 1,
  });
  render(<RunPage runId="r1" navigate={vi.fn()} language="zh" />);
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('当前工作台无权访问该内容。');
  expect(alert).not.toHaveTextContent('forbidden');
  expect(fetchRun).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: '重试' }));
  expect(await screen.findByRole('link', { name: '查看回测报告' })).toHaveAttribute(
    'href',
    '?page=backtest&reportId=report-1'
  );
  expect(vi.mocked(fetchRun).mock.calls[0][0]).toBe('r1');
  expect(vi.mocked(fetchRun).mock.calls[1][0]).toBe('r1');
  expect(startRun).not.toHaveBeenCalled();
  expect(retryRun).not.toHaveBeenCalled();
  expect(streamTask).not.toHaveBeenCalled();
});

it('retries a failed start submission with the same idempotency key from the error alert', async () => {
  vi.mocked(preflightRun).mockResolvedValue(prepared());
  vi.mocked(startRun)
    .mockRejectedValueOnce(new ApiError(503, 'down'))
    .mockResolvedValue({ runId: 'run-new', taskId: 'task-new', status: 'pending' });
  const navigate = vi.fn();
  render(
    <RunWorkspace
      language="zh"
      strategy={getStrategies('zh').find((s) => s.id === 'dual_ma')!}
      navigate={navigate}
      ui={getUiCopy('zh')}
    />
  );
  await screen.findByLabelText('标的');
  fillRunInputs();
  fireEvent.click(screen.getByRole('button', { name: '预检' }));
  await screen.findByText(/snap-1/);
  await waitFor(() => expect(screen.getByRole('button', { name: '开始回测' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: '开始回测' }));
  expect(await screen.findByText('服务端请求失败，请稍后重试。')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '重试' }));
  await waitFor(() => expect(startRun).toHaveBeenCalledTimes(2));
  expect(vi.mocked(startRun).mock.calls[0][0]).toBe('run-input-1');
  expect(vi.mocked(startRun).mock.calls[1][0]).toBe('run-input-1');
  expect(vi.mocked(startRun).mock.calls[0][1]).toBe(vi.mocked(startRun).mock.calls[1][1]);
  await waitFor(() =>
    expect(navigate).toHaveBeenCalledWith({
      page: 'workspace',
      strategyId: 'dual_ma',
      runId: 'run-new',
    })
  );
});

it('invalidates a failed prepared submit retry when run conditions change', async () => {
  vi.mocked(preflightRun).mockResolvedValue(prepared());
  vi.mocked(startRun).mockRejectedValueOnce(new ApiError(503, 'down'));
  await renderWorkspace();
  fillRunInputs();
  fireEvent.click(screen.getByRole('button', { name: '预检' }));
  await screen.findByText(/snap-1/);
  await waitFor(() => expect(screen.getByRole('button', { name: '开始回测' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: '开始回测' }));
  expect(await screen.findByText('服务端请求失败，请稍后重试。')).toBeInTheDocument();
  expect(startRun).toHaveBeenCalledTimes(1);
  expect(vi.mocked(startRun).mock.calls[0][0]).toBe('run-input-1');

  fireEvent.change(screen.getByLabelText('结束日期'), { target: { value: '2024-01-11' } });

  expect(screen.queryByText('服务端请求失败，请稍后重试。')).toBeNull();
  expect(screen.queryByRole('button', { name: '重试' })).toBeNull();
  expect(screen.getByRole('button', { name: '开始回测' })).toBeDisabled();
  expect(startRun).toHaveBeenCalledTimes(1);
});

it('drops a failed prepared submit retry when the prepared input is invalidated', async () => {
  vi.mocked(startRun).mockRejectedValueOnce(new ApiError(503, 'down'));
  const { result } = renderHook(() => useBacktestRun(undefined, 'dual_ma', vi.fn()));
  await act(async () => {
    await result.current.submit('run-input-a');
  });
  expect(result.current.error).not.toBeNull();
  act(() => result.current.invalidatePreparedSubmit());
  expect(result.current.error).toBeNull();
  await act(async () => {
    result.current.retrySubmit();
    await Promise.resolve();
  });
  expect(startRun).toHaveBeenCalledTimes(1);
});

it('keeps a failed existing run retry after condition changes and reuses its key', async () => {
  vi.mocked(fetchRun).mockResolvedValue({
    ...run,
    status: 'failed',
    retryable: true,
    reportId: undefined,
    error: 'boom',
  });
  vi.mocked(fetchTask).mockResolvedValue({
    id: 't2',
    type: 'backtest',
    status: 'failed',
    payload: {},
    submittedAt: 1,
  });
  vi.mocked(retryRun)
    .mockRejectedValueOnce(new ApiError(503, 'offline'))
    .mockResolvedValue({ runId: 'r1', taskId: 't3', status: 'pending' });
  render(
    <RunWorkspace
      language="zh"
      runId="r1"
      strategy={getStrategies('zh').find((s) => s.id === 'dual_ma')!}
      navigate={vi.fn()}
      ui={getUiCopy('zh')}
    />
  );
  await screen.findByLabelText('标的');
  fireEvent.click(await screen.findByRole('button', { name: '重试' }));
  await waitFor(() => expect(retryRun).toHaveBeenCalledTimes(1));
  const submitError = await screen.findByText('服务端请求失败，请稍后重试。');
  const firstKey = vi.mocked(retryRun).mock.calls[0][1];
  expect(vi.mocked(retryRun).mock.calls[0][0]).toBe('r1');

  fireEvent.change(screen.getByLabelText('结束日期'), { target: { value: '2024-01-11' } });

  expect(screen.getByText('服务端请求失败，请稍后重试。')).toBeInTheDocument();
  const alertButton = submitError.closest('[role="alert"]')?.querySelector('button');
  expect(alertButton).not.toBeNull();
  fireEvent.click(alertButton!);
  await waitFor(() => expect(retryRun).toHaveBeenCalledTimes(2));
  expect(vi.mocked(retryRun).mock.calls[1][0]).toBe('r1');
  expect(vi.mocked(retryRun).mock.calls[1][1]).toBe(firstKey);
  expect(startRun).not.toHaveBeenCalled();
});

it('releases busy when the run detail read fails and still allows starting a prepared run', async () => {
  vi.mocked(fetchRun).mockRejectedValue(new ApiError(503, 'down'));
  vi.mocked(preflightRun).mockResolvedValue(prepared());
  vi.mocked(startRun).mockResolvedValue({
    runId: 'run-new',
    taskId: 'task-new',
    status: 'pending',
  });
  const navigate = vi.fn();
  render(
    <RunWorkspace
      language="zh"
      runId="missing-run"
      strategy={getStrategies('zh').find((s) => s.id === 'dual_ma')!}
      navigate={navigate}
      ui={getUiCopy('zh')}
    />
  );
  expect(await screen.findByText('服务端请求失败，请稍后重试。')).toBeInTheDocument();
  await screen.findByLabelText('标的');
  fillRunInputs();
  fireEvent.click(screen.getByRole('button', { name: '预检' }));
  await screen.findByText(/snap-1/);
  await waitFor(() => expect(screen.getByRole('button', { name: '开始回测' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: '开始回测' }));
  await waitFor(() => expect(startRun).toHaveBeenCalledWith('run-input-1', expect.any(String)));
});

it('clears busy after a run detail read failure in the hook', async () => {
  vi.mocked(fetchRun).mockRejectedValueOnce(new ApiError(503, 'down'));
  const { result } = renderHook(() => useBacktestRun('r1', undefined, vi.fn()));
  await waitFor(() => expect(result.current.runError).not.toBeNull());
  expect(result.current.busy).toBe(false);
});

it('clears the previous run error as soon as reloadRun starts', async () => {
  const retry = deferred<typeof run>();
  vi.mocked(fetchRun)
    .mockRejectedValueOnce(new ApiError(503, 'down'))
    .mockImplementationOnce(() => retry.promise);
  const { result } = renderHook(() => useBacktestRun('r1', undefined, vi.fn()));
  await waitFor(() => expect(result.current.runError).not.toBeNull());
  act(() => {
    result.current.reloadRun();
  });
  expect(result.current.runError).toBeNull();
  expect(result.current.loading).toBe(true);
});

it('keeps workspace config errors localized in English without raw server details', async () => {
  vi.mocked(fetchStrategyConfig).mockRejectedValueOnce(
    new ApiError(500, '中文配置错误', { message: '中文配置错误' })
  );
  const ui = getUiCopy('en');
  render(
    <RunWorkspace
      language="en"
      strategy={getStrategies('zh').find((s) => s.id === 'dual_ma')!}
      navigate={vi.fn()}
      ui={ui}
    />
  );
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent(ui.apiErrors.http);
  expect(alert).not.toHaveTextContent('中文配置错误');
  expect(alert.textContent).not.toMatch(/[\u4e00-\u9fff]/u);
});

it('shows English classified errors without raw server text or strategy tokens', async () => {
  const ui = getUiCopy('en');
  vi.mocked(fetchRun).mockRejectedValueOnce(
    new ApiError(500, '服务端错误', { message: '服务端错误' })
  );
  const view = render(<RunPage runId="r1" navigate={vi.fn()} language="en" />);
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent(ui.apiErrors.http);
  expect(alert).not.toHaveTextContent('服务端错误');
  expect(alert.textContent).not.toMatch(/[\u4e00-\u9fff]/u);
  view.unmount();

  vi.mocked(fetchRun).mockReset();
  vi.mocked(fetchRun).mockResolvedValue({ ...run, strategyId: 'rsi' });
  render(
    <RunWorkspace
      language="en"
      runId="r1"
      strategy={getStrategies('zh').find((s) => s.id === 'dual_ma')!}
      navigate={vi.fn()}
      ui={ui}
    />
  );
  const mismatchAlert = await screen.findByRole('alert');
  expect(mismatchAlert).toHaveTextContent(ui.apiErrors.strategyMismatch);
  expect(mismatchAlert).not.toHaveTextContent('STRATEGY_MISMATCH');
  expect(mismatchAlert.textContent).not.toMatch(/[\u4e00-\u9fff]/u);
});

it('keeps loaded run details when the task read fails and retries only the task GET', async () => {
  vi.mocked(fetchRun).mockResolvedValue(run);
  vi.mocked(fetchTask).mockRejectedValueOnce(new ApiError(503, 'task down')).mockResolvedValueOnce({
    id: 't2',
    type: 'backtest',
    status: 'running',
    payload: {},
    submittedAt: 1,
    progress: 35,
  });
  const close = vi.fn();
  vi.mocked(streamTask).mockReturnValue(close);
  render(<RunPage runId="r1" navigate={vi.fn()} language="zh" />);
  expect(await screen.findByRole('link', { name: '查看回测报告' })).toHaveAttribute(
    'href',
    '?page=backtest&reportId=report-1'
  );
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('服务端请求失败，请稍后重试。');
  expect(fetchRun).toHaveBeenCalledTimes(1);
  expect(fetchTask).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('link', { name: '运行过程 · 第 2 次尝试' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '重试' }));
  await waitFor(() => expect(fetchTask).toHaveBeenCalledTimes(2));
  expect(fetchRun).toHaveBeenCalledTimes(1);
  expect(vi.mocked(fetchTask).mock.calls[1][0]).toBe('t2');
  expect(streamTask).toHaveBeenCalledWith('t2', expect.any(Function), expect.any(Function));
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByRole('link', { name: '查看回测报告' })).toHaveAttribute(
    'href',
    '?page=backtest&reportId=report-1'
  );
  expect(close).toBeDefined();
});

it('keeps loaded run details visible when a later run refresh fails', async () => {
  vi.mocked(fetchRun)
    .mockResolvedValueOnce({ ...run, status: 'running', reportId: undefined })
    .mockRejectedValueOnce(new ApiError(503, 'refresh down'))
    .mockResolvedValueOnce(run);
  vi.mocked(fetchTask).mockResolvedValue({
    id: 't2',
    type: 'backtest',
    status: 'running',
    payload: {},
    submittedAt: 1,
  });
  vi.mocked(streamTask).mockReturnValue(vi.fn());
  render(<RunPage runId="r1" navigate={vi.fn()} language="zh" />);
  await waitFor(() => expect(streamTask).toHaveBeenCalled());
  act(() =>
    vi.mocked(streamTask).mock.calls[0][1]({
      type: 'result',
      taskId: 't2',
      resultType: 'diagnostics',
    })
  );
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('服务端请求失败，请稍后重试。');
  expect(screen.getByRole('link', { name: '运行详情' })).toHaveAttribute(
    'href',
    '?page=backtest&runId=r1'
  );
  expect(screen.getByRole('link', { name: '运行过程 · 第 2 次尝试' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '重试' }));
  expect(await screen.findByRole('link', { name: '查看回测报告' })).toBeInTheDocument();
  expect(fetchRun).toHaveBeenCalledTimes(3);
});

it('ignores a late run response after switching to another runId', async () => {
  const first = deferred<typeof run>();
  const second = { ...run, runId: 'r2', taskId: 't9', reportId: 'report-2' };
  vi.mocked(fetchRun).mockImplementation((id) => {
    if (id === 'r1') return first.promise;
    return Promise.resolve(second);
  });
  vi.mocked(fetchTask).mockResolvedValue({
    id: 't9',
    type: 'backtest',
    status: 'completed',
    payload: {},
    submittedAt: 1,
  });
  const { result, rerender } = renderHook(
    ({ runId }: { runId?: string }) => useBacktestRun(runId, undefined, vi.fn()),
    { initialProps: { runId: 'r1' } }
  );
  await flushMicrotasks();
  expect(result.current.run).toBeUndefined();
  rerender({ runId: 'r2' });
  expect(result.current.run).toBeUndefined();
  await waitFor(() => expect(result.current.run?.runId).toBe('r2'));
  await act(async () => {
    first.resolve(run);
  });
  await flushMicrotasks();
  expect(result.current.run?.runId).toBe('r2');
  expect(result.current.run?.taskId).toBe('t9');
});

it('ignores a late successful submission after leaving the workspace', async () => {
  const pending = deferred<Awaited<ReturnType<typeof startRun>>>();
  vi.mocked(startRun).mockReturnValue(pending.promise);
  const onStart = vi.fn();
  const { result, unmount } = renderHook(() => useBacktestRun(undefined, 'dual_ma', onStart));
  act(() => {
    void result.current.submit('run-input-a');
  });
  expect(startRun).toHaveBeenCalledTimes(1);
  unmount();
  await act(async () => {
    pending.resolve({ runId: 'run-late', taskId: 'task-late', status: 'pending' });
    await pending.promise;
    await Promise.resolve();
  });
  await flushMicrotasks();
  expect(onStart).not.toHaveBeenCalled();
});

it('does not replace the current run when an earlier submission succeeds late', async () => {
  const pending = deferred<Awaited<ReturnType<typeof startRun>>>();
  const r2 = { ...run, runId: 'r2', taskId: 't9', reportId: 'report-2' };
  vi.mocked(fetchRun).mockImplementation((id) =>
    Promise.resolve(id === 'r1' ? { ...run, status: 'completed', reportId: 'report-1' } : r2)
  );
  vi.mocked(fetchTask).mockImplementation((id) =>
    Promise.resolve({
      id,
      type: 'backtest' as const,
      status: 'completed' as const,
      payload: {},
      submittedAt: 1,
    })
  );
  vi.mocked(startRun).mockReturnValue(pending.promise);
  const onStart = vi.fn();
  const { result, rerender } = renderHook(
    ({ runId }: { runId?: string }) => useBacktestRun(runId, undefined, onStart),
    { initialProps: { runId: 'r1' } }
  );
  await waitFor(() => expect(result.current.run?.runId).toBe('r1'));
  act(() => {
    void result.current.submit('run-input-a');
  });
  expect(startRun).toHaveBeenCalledTimes(1);
  rerender({ runId: 'r2' });
  await waitFor(() => expect(result.current.run?.runId).toBe('r2'));
  await act(async () => {
    pending.resolve({ runId: 'run-late', taskId: 'task-late', status: 'pending' });
    await pending.promise;
    await Promise.resolve();
  });
  await flushMicrotasks();
  expect(onStart).not.toHaveBeenCalled();
  expect(result.current.run?.runId).toBe('r2');
  expect(result.current.run?.taskId).toBe('t9');
});

it('navigates when a delayed submission succeeds while still on the original entry', async () => {
  const pending = deferred<Awaited<ReturnType<typeof startRun>>>();
  vi.mocked(startRun).mockReturnValue(pending.promise);
  const onStart = vi.fn();
  const { result } = renderHook(() => useBacktestRun(undefined, 'dual_ma', onStart));
  act(() => {
    void result.current.submit('run-input-a');
  });
  expect(startRun).toHaveBeenCalledTimes(1);
  await act(async () => {
    pending.resolve({ runId: 'run-new', taskId: 'task-new', status: 'pending' });
    await pending.promise;
    await Promise.resolve();
  });
  expect(onStart).toHaveBeenCalledWith('run-new');
});

it('retries a failed run with the same idempotency key and keeps the submit lock', async () => {
  vi.mocked(fetchRun).mockResolvedValue({
    ...run,
    status: 'failed',
    retryable: true,
    reportId: undefined,
    error: 'boom',
  });
  vi.mocked(fetchTask).mockResolvedValue({
    id: 't2',
    type: 'backtest',
    status: 'failed',
    payload: {},
    submittedAt: 1,
  });
  vi.mocked(retryRun)
    .mockRejectedValueOnce(Error('offline'))
    .mockResolvedValue({ runId: 'r1', taskId: 't3', status: 'pending' });
  const { result } = renderHook(() => useBacktestRun('r1', undefined, vi.fn()));
  await waitFor(() => expect(result.current.run?.retryable).toBe(true));
  await act(async () => {
    await result.current.submit();
  });
  expect(retryRun).toHaveBeenCalledTimes(1);
  const key = vi.mocked(retryRun).mock.calls[0][1];
  await act(async () => {
    await result.current.submit();
  });
  expect(retryRun).toHaveBeenCalledTimes(2);
  expect(vi.mocked(retryRun).mock.calls[1][1]).toBe(key);
  expect(vi.mocked(retryRun).mock.calls[0][0]).toBe('r1');
  expect(startRun).not.toHaveBeenCalled();
});

it('falls back to a GET refresh 800ms after the task stream disconnects', async () => {
  vi.useFakeTimers();
  try {
    vi.mocked(fetchRun).mockResolvedValue({ ...run, status: 'running', reportId: undefined });
    vi.mocked(fetchTask).mockResolvedValue({
      id: 't2',
      type: 'backtest',
      status: 'running',
      payload: {},
      submittedAt: 1,
    });
    vi.mocked(streamTask).mockReturnValue(vi.fn());
    const view = render(<RunPage language="zh" runId="r1" navigate={vi.fn()} />);
    await flushMicrotasks();
    expect(streamTask).toHaveBeenCalledTimes(1);
    const onError = vi.mocked(streamTask).mock.calls[0][2];
    act(() => onError?.(new Event('error')));
    await act(async () => {
      vi.advanceTimersByTime(799);
      await Promise.resolve();
    });
    expect(fetchRun).toHaveBeenCalledTimes(1);
    await act(async () => {
      vi.advanceTimersByTime(1);
      for (let index = 0; index < 10; index += 1) await Promise.resolve();
    });
    expect(fetchRun).toHaveBeenCalledTimes(2);
    expect(fetchTask).toHaveBeenCalledTimes(2);
    expect(startRun).not.toHaveBeenCalled();
    expect(retryRun).not.toHaveBeenCalled();
    view.unmount();
  } finally {
    vi.useRealTimers();
  }
});

it('clears the reconnect timer and stream when the run view unmounts', async () => {
  vi.useFakeTimers();
  try {
    vi.mocked(fetchRun).mockResolvedValue({ ...run, status: 'running', reportId: undefined });
    vi.mocked(fetchTask).mockResolvedValue({
      id: 't2',
      type: 'backtest',
      status: 'running',
      payload: {},
      submittedAt: 1,
    });
    const close = vi.fn();
    vi.mocked(streamTask).mockReturnValue(close);
    const view = render(<RunPage language="zh" runId="r1" navigate={vi.fn()} />);
    await flushMicrotasks();
    expect(streamTask).toHaveBeenCalledTimes(1);
    const onError = vi.mocked(streamTask).mock.calls[0][2];
    act(() => onError?.(new Event('error')));
    view.unmount();
    expect(close).toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(800);
      await Promise.resolve();
    });
    expect(fetchRun).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

it('keeps real zero fees and distinguishes unavailable win rate', () => {
  render(
    <PersistedReport
      language="zh"
      report={{
        id: 'report-1',
        taskId: 't2',
        strategyName: 'Dual',
        symbol: '600519.SH',
        createdAt: 1,
        timeframe: '1d',
        totalReturn: 0,
        annualizedReturn: 0,
        sharpeRatio: 0,
        maxDrawdown: 0,
        winRate: 0,
        totalTrades: 0,
        reportData: {
          runInput: { initialCash: 30000 },
          metrics: { totalFees: 0, totalReturn: 0, tradeWinRate: null, benchmarkReturn: 0 },
        },
      }}
    />
  );
  expect(screen.getByText('累计收益').closest('div')).toHaveTextContent('0.00%');
  expect(screen.getByText('基准收益').closest('div')).toHaveTextContent('0.00%');
  expect(screen.getByText('费用').closest('div')).toHaveTextContent('0');
  expect(screen.getByText('胜率').closest('div')).toHaveTextContent('未计算');
  expect(screen.getAllByText('未计算').length).toBeGreaterThan(0);
  expect(screen.getByText('30000')).toBeDefined();
  expect(screen.getByRole('heading', { name: '回测报告 · Dual · 600519.SH' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '运行过程' })).toHaveAttribute(
    'href',
    '?page=jobs&taskId=t2'
  );
});

function persistedReport(overrides: Partial<ApiReportDetail> = {}): ApiReportDetail {
  return {
    id: 'report-1',
    taskId: 't2',
    strategyName: 'dual_ma',
    symbol: '600519.SH',
    timeframe: '1d',
    createdAt: 1,
    totalReturn: 0.1,
    annualizedReturn: 0.2,
    sharpeRatio: 1.1,
    maxDrawdown: 0.05,
    winRate: 0.5,
    totalTrades: 4,
    reportData: {},
    ...overrides,
  };
}

it('renders persisted order and trade tables with linked IDs, reasons and zero values', () => {
  const { container } = render(
    <PersistedReport
      language="zh"
      report={persistedReport({
        reportData: {
          runInput: { initialCash: 100000, strategyId: 'dual_ma' },
          metrics: {
            totalReturn: 0.1234,
            annualizedReturn: 0.0567,
            benchmarkReturn: 0.0456,
            maxDrawdown: 0.0821,
            totalFees: 12.34,
            totalTrades: 3,
            tradeWinRate: 0.5,
            closedTradeCount: 1,
          },
          orders: [
            {
              id: 'order-1',
              symbol: '600519.SH',
              side: 'buy',
              type: 'market',
              quantity: 100,
              submittedDate: '2024-01-02',
              attemptDate: '2024-01-03',
              status: 'filled',
              reason: null,
              filledQty: 100,
              strategyReason: 'golden cross',
            },
            {
              id: 'order-2',
              symbol: '600519.SH',
              side: 'buy',
              type: 'market',
              quantity: 200,
              submittedDate: '2024-01-04',
              attemptDate: '2024-01-05',
              status: 'rejected',
              reason: 'insufficient_cash',
              filledQty: 0,
              strategyReason: 'golden cross',
            },
            {
              id: 'order-3',
              symbol: '600519.SH',
              side: 'sell',
              type: 'market',
              quantity: 100,
              submittedDate: '2024-01-08',
              attemptDate: null,
              status: 'expired',
              reason: 'outside_run_range',
              filledQty: 0,
              strategyReason: 'death cross',
            },
          ],
          trades: [
            {
              id: 'trade-1',
              orderId: 'order-1',
              symbol: '600519.SH',
              side: 'buy',
              date: '2024-01-03',
              price: 1500.5,
              quantity: 100,
              commission: 5,
              stampTax: 0,
              totalFees: 5,
            },
          ],
        },
      })}
    />
  );

  const ordersTable = screen.getByRole('table', { name: '委托' });
  const tradesTable = screen.getByRole('table', { name: '成交' });
  const orderHeaders = within(ordersTable)
    .getAllByRole('columnheader')
    .map((header) => header.textContent);
  expect(orderHeaders).toEqual([
    '委托 ID',
    '提交日期',
    '尝试日期',
    '方向',
    '委托量',
    '已成交量',
    '状态',
    '原因',
  ]);
  const tradeHeaders = within(tradesTable)
    .getAllByRole('columnheader')
    .map((header) => header.textContent);
  expect(tradeHeaders).toEqual([
    '日期',
    '方向',
    '成交价',
    '成交量',
    '佣金',
    '印花税',
    '费用合计',
    '关联委托 ID',
  ]);

  const orderRows = within(ordersTable).getAllByRole('row');
  expect(orderRows).toHaveLength(4);
  expect(within(orderRows[1]).getByText('order-1')).toBeInTheDocument();
  expect(within(orderRows[1]).getByText('2024-01-02')).toBeInTheDocument();
  expect(within(orderRows[1]).getByText('2024-01-03')).toBeInTheDocument();
  expect(within(orderRows[1]).getByText('buy')).toBeInTheDocument();
  expect(within(orderRows[1]).getAllByText('100')).toHaveLength(2);
  expect(within(orderRows[1]).getByText('filled')).toBeInTheDocument();
  expect(within(orderRows[1]).getByText('—')).toBeInTheDocument();
  expect(within(orderRows[2]).getByText('rejected')).toBeInTheDocument();
  expect(within(orderRows[2]).getByText('insufficient_cash')).toBeInTheDocument();
  expect(within(orderRows[2]).getByText('0')).toHaveTextContent('0');
  expect(within(orderRows[3]).getByText('expired')).toBeInTheDocument();
  expect(within(orderRows[3]).getByText('outside_run_range')).toBeInTheDocument();
  expect(within(orderRows[3]).getAllByText('—')).toHaveLength(1);
  expect(within(orderRows[3]).getByText('0')).toHaveTextContent('0');

  const tradeRows = within(tradesTable).getAllByRole('row');
  expect(tradeRows).toHaveLength(2);
  expect(within(tradeRows[1]).getByText('order-1')).toBeInTheDocument();
  expect(within(tradeRows[1]).getByText('2024-01-03')).toBeInTheDocument();
  expect(within(tradeRows[1]).getByText('buy')).toBeInTheDocument();
  expect(within(tradeRows[1]).getByText('1500.5')).toBeInTheDocument();
  expect(within(tradeRows[1]).getByText('100')).toBeInTheDocument();
  expect(within(tradeRows[1]).getAllByText('5')).toHaveLength(2);
  expect(within(tradeRows[1]).getByText('0')).toHaveTextContent('0');

  expect(container.querySelectorAll('[data-table-scroll="true"]')).toHaveLength(2);
  expect(screen.getByText('累计收益').closest('div')).toHaveTextContent('12.34%');
  expect(screen.getByText('年化收益').closest('div')).toHaveTextContent('5.67%');
  expect(screen.getByText('基准收益').closest('div')).toHaveTextContent('4.56%');
  expect(screen.getByText('最大回撤').closest('div')).toHaveTextContent('8.21%');
  expect(screen.getByText('成交次数').closest('div')).toHaveTextContent('3');
  expect(screen.getByText('费用').closest('div')).toHaveTextContent('12.34');
  expect(screen.getByRole('link', { name: '查看该策略的研究沉淀' })).toHaveAttribute(
    'href',
    '?page=research&strategyId=dual_ma'
  );
  expect(screen.queryByText(/"order-1"/)).toBeNull();
  const metricsDetails = screen.getByText('metrics').closest('details');
  expect(metricsDetails).not.toBeNull();
  expect(metricsDetails).toHaveTextContent('closedTradeCount');
});

it('distinguishes empty detail arrays from historical reports without saved details', () => {
  const empty = render(
    <PersistedReport
      language="zh"
      report={persistedReport({
        reportData: {
          runInput: { strategyId: 'dual_ma' },
          metrics: { totalTrades: 0, totalFees: 0 },
          orders: [],
          trades: [],
        },
      })}
    />
  );
  expect(screen.getByText('本次无委托')).toBeInTheDocument();
  expect(screen.getByText('本次无成交')).toBeInTheDocument();
  expect(screen.queryByText('历史记录未保存明细')).toBeNull();
  expect(screen.queryByRole('table')).toBeNull();
  empty.unmount();

  render(
    <PersistedReport
      language="zh"
      report={persistedReport({
        reportData: {
          tradeStats: {
            totalTrades: 4,
            winningTrades: 3,
            losingTrades: 1,
            winRate: 0.5,
            profitLossRatio: 1.8,
            avgHoldingDays: 6,
            turnoverRate: 0.25,
            maxSingleProfit: 0.12,
            maxSingleLoss: -0.05,
            pnlDistribution: [0.1, -0.05, 0.08, 0.02],
          },
        },
      })}
    />
  );
  expect(screen.getAllByText('历史记录未保存明细')).toHaveLength(2);
  expect(screen.queryByText('本次无委托')).toBeNull();
  expect(screen.queryByText('本次无成交')).toBeNull();
  expect(screen.getByText('累计收益').closest('div')).toHaveTextContent('10.00%');
  expect(screen.getByText('年化收益').closest('div')).toHaveTextContent('20.00%');
  expect(screen.getByText('最大回撤').closest('div')).toHaveTextContent('5.00%');
  expect(screen.getByText('基准收益').closest('div')).toHaveTextContent('历史记录缺失');
  expect(screen.getByText('胜率').closest('div')).toHaveTextContent('50.00%');
  expect(screen.getByText('成交次数').closest('div')).toHaveTextContent('4');
  expect(screen.getByText('费用').closest('div')).toHaveTextContent('历史记录缺失');
  const tradeStatsDetails = screen.getByText('tradeStats').closest('details');
  expect(tradeStatsDetails).not.toBeNull();
  expect(tradeStatsDetails).toHaveTextContent('profitLossRatio');
  expect(tradeStatsDetails).toHaveTextContent('avgHoldingDays');
});

it('renders missing markers for invalid rows while keeping valid rows and zero values', () => {
  render(
    <PersistedReport
      language="zh"
      report={persistedReport({
        reportData: {
          runInput: { initialCash: 100000 },
          metrics: { totalReturn: 0, totalFees: 0, totalTrades: 0 },
          orders: [
            null,
            {
              id: 'order-valid',
              side: 'buy',
              quantity: 0,
              filledQty: 0,
              status: 'filled',
              submittedDate: '2024-01-02',
              attemptDate: null,
              reason: null,
            },
          ],
          trades: [
            {
              id: 'trade-valid',
              orderId: 'order-valid',
              date: '2024-01-03',
              side: 'buy',
              price: 0,
              quantity: 0,
              commission: 0,
              stampTax: 0,
              totalFees: 0,
            },
            { id: 'trade-partial', orderId: null },
            'invalid',
          ],
        },
      })}
    />
  );

  const ordersTable = screen.getByRole('table', { name: '委托' });
  const orderRows = within(ordersTable).getAllByRole('row');
  expect(orderRows).toHaveLength(3);
  expect(within(orderRows[1]).getAllByRole('cell')).toHaveLength(8);
  expect(within(orderRows[1]).getAllByText('—')).toHaveLength(8);
  expect(within(orderRows[2]).getByText('order-valid')).toBeInTheDocument();
  expect(within(orderRows[2]).getAllByText('0')).toHaveLength(2);
  expect(within(orderRows[2]).getAllByText('—')).toHaveLength(2);

  const tradesTable = screen.getByRole('table', { name: '成交' });
  const tradeRows = within(tradesTable).getAllByRole('row');
  expect(tradeRows).toHaveLength(4);
  expect(within(tradeRows[1]).getByText('order-valid')).toBeInTheDocument();
  expect(within(tradeRows[1]).getAllByText('0')).toHaveLength(5);
  expect(within(tradeRows[2]).getAllByText('—')).toHaveLength(8);
  expect(within(tradeRows[3]).getAllByText('—')).toHaveLength(8);

  expect(screen.getByText('累计收益').closest('div')).toHaveTextContent('0.00%');
  expect(screen.getByText('费用').closest('div')).toHaveTextContent('0');
  expect(screen.getAllByText('未计算').length).toBeGreaterThan(0);
  expect(screen.getByRole('link', { name: '查看该策略的研究沉淀' })).toHaveAttribute(
    'href',
    '?page=research&strategyId=dual_ma'
  );
});

it('prefers run input strategy id over report display name for research links', () => {
  render(
    <PersistedReport
      language="zh"
      report={persistedReport({
        strategyName: 'Dual',
        reportData: {
          runInput: { strategyId: 'dual_ma' },
          orders: [],
          trades: [],
        },
      })}
    />
  );
  expect(screen.getByRole('link', { name: '查看该策略的研究沉淀' })).toHaveAttribute(
    'href',
    '?page=research&strategyId=dual_ma'
  );
});

it('omits research link when no strategy id is available', () => {
  render(
    <PersistedReport
      language="zh"
      report={persistedReport({
        strategyName: '',
        reportData: {
          runInput: { initialCash: 100000 },
          orders: [],
          trades: [],
        },
      })}
    />
  );
  expect(screen.queryByRole('link', { name: '查看该策略的研究沉淀' })).toBeNull();
});

it('falls back to snake_case strategy name when run input id is missing', () => {
  render(
    <PersistedReport
      language="zh"
      report={persistedReport({
        strategyName: 'dual_ma',
        reportData: {
          runInput: { initialCash: 100000 },
          orders: [],
          trades: [],
        },
      })}
    />
  );
  expect(screen.getByRole('link', { name: '查看该策略的研究沉淀' })).toHaveAttribute(
    'href',
    '?page=research&strategyId=dual_ma'
  );
});

it('omits research link for display-name-only strategy names', () => {
  render(
    <PersistedReport
      language="zh"
      report={persistedReport({
        strategyName: 'Dual',
        reportData: {
          runInput: { initialCash: 100000 },
          orders: [],
          trades: [],
        },
      })}
    />
  );
  expect(screen.queryByRole('link', { name: '查看该策略的研究沉淀' })).toBeNull();
});

it('filters malformed equity curve points and tolerates non-array benchmark curves', () => {
  const malformed = render(
    <PersistedReport
      language="zh"
      report={persistedReport({
        reportData: {
          runInput: { strategyId: 'dual_ma' },
          metrics: {},
          orders: [],
          trades: [],
          equityCurve: [
            null,
            'not-a-point',
            { date: 20240101, equity: 100 },
            { date: '2024-01-01', equity: null },
            { date: '2024-01-02', equity: 100 },
            { date: '2024-01-03', equity: 110 },
          ],
          benchmarkCurve: 'not-an-array',
        },
      })}
    />
  );
  expect(screen.getByRole('img', { name: '权益曲线' })).toBeInTheDocument();
  expect(screen.getByText('2024-01-02')).toBeInTheDocument();
  expect(screen.getByText('2024-01-03')).toBeInTheDocument();
  malformed.unmount();

  const invalidEquity = render(
    <PersistedReport
      language="zh"
      report={persistedReport({
        reportData: {
          runInput: { strategyId: 'dual_ma' },
          metrics: {},
          orders: [],
          trades: [],
          equityCurve: [null, { date: '2024-01-02', equity: 'bad' }],
          benchmarkCurve: [null, { date: '2024-01-02', equity: 200 }],
        },
      })}
    />
  );
  expect(screen.queryByRole('img', { name: '权益曲线' })).toBeNull();
  invalidEquity.unmount();

  render(
    <PersistedReport
      language="zh"
      report={persistedReport({
        reportData: {
          runInput: { strategyId: 'dual_ma' },
          metrics: {},
          orders: [],
          trades: [],
          equityCurve: [{ date: '2024-01-02', equity: 100 }],
          benchmarkCurve: [null, 'bad', { date: '2024-01-02', equity: 200 }],
        },
      })}
    />
  );
  expect(screen.getByRole('img', { name: '权益曲线' })).toBeInTheDocument();
});

it('tolerates null reportData, null metrics and non-array details', () => {
  const nullData = render(
    <PersistedReport
      language="zh"
      report={persistedReport({ reportData: null as unknown as Record<string, unknown> })}
    />
  );
  expect(screen.getAllByText('历史记录缺失').length).toBeGreaterThan(0);
  expect(screen.getAllByText('历史记录未保存明细')).toHaveLength(2);
  expect(screen.queryByRole('table')).toBeNull();
  nullData.unmount();

  render(
    <PersistedReport
      language="zh"
      report={persistedReport({
        reportData: {
          runInput: { strategyId: 'dual_ma' },
          metrics: null,
          orders: 'not-an-array',
          trades: { nope: true },
        },
      })}
    />
  );
  expect(screen.getAllByText('未计算').length).toBeGreaterThan(0);
  expect(screen.getAllByText('历史记录未保存明细')).toHaveLength(2);
  expect(screen.queryByRole('table')).toBeNull();
  expect(screen.getByRole('link', { name: '查看该策略的研究沉淀' })).toHaveAttribute(
    'href',
    '?page=research&strategyId=dual_ma'
  );
});

it('uses run input strategy for research links and English copy', () => {
  const { container } = render(
    <PersistedReport
      language="en"
      report={persistedReport({
        strategyName: '',
        reportData: {
          runInput: { strategyId: 'rsi' },
          orders: [],
          trades: [],
        },
      })}
    />
  );
  expect(screen.getByText('No orders in this run')).toBeInTheDocument();
  expect(screen.getByText('No trades in this run')).toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: 'View research notes for this strategy' })
  ).toHaveAttribute('href', '?page=research&strategyId=rsi');
  expect(container.textContent).not.toMatch(/[\u4e00-\u9fff]/u);
});

it('keeps failure reasons and retry on task detail views', async () => {
  vi.mocked(fetchRun).mockResolvedValue({
    ...run,
    status: 'failed',
    retryable: true,
    reportId: undefined,
    error: '回测失败原因',
  });
  vi.mocked(fetchTask).mockResolvedValue({
    id: 't2',
    type: 'backtest',
    status: 'failed',
    payload: {},
    submittedAt: 1,
  });
  render(<RunPage runId="r1" taskId="t2" navigate={vi.fn()} language="zh" />);
  expect(await screen.findByRole('alert')).toHaveTextContent('回测失败原因');
  expect(screen.getByRole('link', { name: '运行过程 · 第 2 次尝试' })).toHaveAttribute(
    'href',
    '?page=jobs&taskId=t2'
  );
  expect(screen.getByRole('button', { name: '重试' })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: '查看回测报告' })).toBeNull();
});

it('locks concurrent submissions and retains a key only for retransmission', async () => {
  const mock = vi.mocked(startRun);
  mock.mockRejectedValueOnce(Error('offline')).mockResolvedValue(run);
  const { result } = renderHook(() => useBacktestRun(undefined, 'dual_ma', vi.fn()));
  await act(async () => {
    await Promise.all([result.current.submit('id'), result.current.submit('id')]);
  });
  expect(mock).toHaveBeenCalledTimes(1);
  await act(() => result.current.submit('id'));
  await act(() => result.current.submit('id'));
  expect(mock.mock.calls[0][1]).toBe(mock.mock.calls[1][1]);
  expect(mock.mock.calls[2][1]).not.toBe(mock.mock.calls[1][1]);
});
it('shows a structured config load error with localized prefix and retry', async () => {
  vi.mocked(fetchStrategyConfig)
    .mockRejectedValueOnce(new ApiError(500, 'config down', { message: 'config down' }))
    .mockResolvedValueOnce(configRecord());
  render(
    <RunWorkspace
      language="zh"
      strategy={getStrategies('zh').find((s) => s.id === 'dual_ma')!}
      navigate={vi.fn()}
      ui={getUiCopy('zh')}
    />
  );
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('配置加载失败');
  expect(alert).toHaveTextContent('服务端请求失败，请稍后重试。');
  expect(alert).not.toHaveTextContent('config down');
  fireEvent.click(screen.getByRole('button', { name: '加载失败 · 重试' }));
  expect(await screen.findByLabelText('标的')).toBeInTheDocument();
  expect(fetchStrategyConfig).toHaveBeenCalledTimes(2);
});

it('requires saving an unsaved config before preflight and uses the saved hash', async () => {
  vi.mocked(fetchStrategyConfig).mockResolvedValue(
    configRecord({ short_period: 5, long_period: 20 }, 'ignored-hash', false)
  );
  vi.mocked(saveStrategyConfig).mockResolvedValue({
    saved: true,
    configSnapshot: {
      strategy: 'dual_ma',
      hash: 'saved-hash',
      params: { short_period: 5, long_period: 20 },
    },
  });
  vi.mocked(preflightRun).mockResolvedValue(prepared());
  await renderWorkspace();
  fillRunInputs();
  expect(screen.getByRole('button', { name: '预检' })).toBeDisabled();
  expect(screen.getByText('请先保存配置')).toBeInTheDocument();
  expect(saveStrategyConfig).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  expect(await screen.findByText('配置已保存')).toBeInTheDocument();
  expect(saveStrategyConfig).toHaveBeenCalledWith(
    'dual_ma',
    'non_factor',
    'trend_cta',
    expect.objectContaining({ short_period: 5, long_period: 20 }),
    undefined,
    { throwOnError: true }
  );
  expect(screen.getByRole('button', { name: '预检' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: '预检' }));
  expect(await screen.findByText(/snap-1/)).toBeInTheDocument();
  expect(preflightRun).toHaveBeenCalledWith(
    expect.objectContaining({
      strategyId: 'dual_ma',
      configHash: 'saved-hash',
      symbol: '600519.SH',
      benchmark: '000300.SH',
      startDate: '2024-01-01',
      endDate: '2024-01-10',
    })
  );
  await waitFor(() => expect(screen.getByRole('button', { name: '开始回测' })).toBeEnabled());
});

it('preflights directly from a persisted matching snapshot and invalidates after changes', async () => {
  vi.mocked(preflightRun).mockResolvedValue(prepared());
  vi.mocked(saveStrategyConfig).mockResolvedValue({
    saved: true,
    configSnapshot: {
      strategy: 'dual_ma',
      hash: 'hash-2',
      params: { short_period: 7, long_period: 20 },
    },
  });
  await renderWorkspace();
  fillRunInputs();
  fireEvent.click(screen.getByRole('button', { name: '预检' }));
  expect(await screen.findByText(/snap-1/)).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole('button', { name: '开始回测' })).toBeEnabled());
  expect(saveStrategyConfig).not.toHaveBeenCalled();
  expect(preflightRun).toHaveBeenCalledWith(expect.objectContaining({ configHash: 'hash-1' }));
  expect(screen.getByText('已覆盖')).toBeInTheDocument();
  expect(screen.queryByText('covered')).toBeNull();
  fireEvent.change(screen.getByLabelText('结束日期'), { target: { value: '2024-01-11' } });
  expect(screen.getByRole('button', { name: '开始回测' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '预检' })).toBeEnabled();
  fireEvent.change(screen.getByLabelText('短均线周期'), { target: { value: '7' } });
  expect(screen.getByRole('button', { name: '预检' })).toBeDisabled();
  expect(screen.getByText('请先保存配置')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  expect(await screen.findByText('配置已保存')).toBeInTheDocument();
  expect(saveStrategyConfig).toHaveBeenCalledWith(
    'dual_ma',
    'non_factor',
    'trend_cta',
    expect.objectContaining({ short_period: 7, long_period: 20 }),
    'hash-1',
    { throwOnError: true }
  );
  expect(screen.getByRole('button', { name: '预检' })).toBeEnabled();
});

it('shows preflight issues and keeps start disabled when preflight rejects', async () => {
  vi.mocked(preflightRun).mockRejectedValueOnce(
    new ApiError(422, 'failed', {
      issues: [{ date: '2024-01-05', code: 'GAP', message: 'missing' }],
    })
  );
  await renderWorkspace();
  fillRunInputs();
  fireEvent.click(screen.getByRole('button', { name: '预检' }));
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('预检失败');
  expect(alert).toHaveTextContent('2024-01-05');
  expect(screen.queryByRole('button', { name: '读取最新配置' })).toBeNull();
  expect(screen.queryByText(/策略配置已在其他窗口更新/)).toBeNull();
  expect(screen.getByRole('button', { name: '开始回测' })).toBeDisabled();
});

it('recovers from a preflight config hash conflict by loading latest config before re-preflighting', async () => {
  vi.mocked(fetchStrategyConfig)
    .mockResolvedValueOnce(configRecord({ short_period: 5, long_period: 20 }, 'hash-1', true))
    .mockResolvedValueOnce(
      configRecord({ short_period: 12, long_period: 30 }, 'latest-hash', true)
    );
  vi.mocked(preflightRun)
    .mockResolvedValueOnce(prepared())
    .mockRejectedValueOnce(
      new ApiError(409, 'Config hash conflict', {
        code: 'CONFIG_HASH_CONFLICT',
        message: '配置已更新，请刷新',
        issues: [{ code: 'CONFIG_HASH_CONFLICT', message: '配置已更新，请刷新' }],
      })
    )
    .mockResolvedValueOnce(prepared({ runInputId: 'run-input-2', snapshotId: 'snap-2' }));
  await renderWorkspace();
  fillRunInputs('2024-01-10');
  fireEvent.click(screen.getByRole('button', { name: '预检' }));
  await screen.findByText(/snap-1/);
  await waitFor(() => expect(screen.getByRole('button', { name: '开始回测' })).toBeEnabled());

  fireEvent.click(screen.getByRole('button', { name: '预检' }));
  const conflictAlert = await screen.findByRole('alert');
  expect(conflictAlert).toHaveTextContent(
    '策略配置已在其他窗口更新，请读取最新配置并确认后重新预检。'
  );
  expect(screen.queryByText(/snap-1/)).toBeNull();
  expect(screen.getByRole('button', { name: '开始回测' })).toBeDisabled();
  expect(screen.getByLabelText('标的')).toHaveValue('600519.SH');
  expect(screen.getByLabelText('基准')).toHaveValue('000300.SH');
  expect(screen.getByLabelText('起始日期')).toHaveValue('2024-01-01');
  expect(screen.getByLabelText('结束日期')).toHaveValue('2024-01-10');
  expect(screen.getByLabelText('短均线周期')).toHaveValue(5);
  expect(screen.getByRole('button', { name: '预检' })).toBeDisabled();

  fireEvent.click(screen.getByRole('button', { name: '读取最新配置' }));
  await waitFor(() => expect(screen.getByLabelText('短均线周期')).toHaveValue(12));
  expect(screen.getByLabelText('标的')).toHaveValue('600519.SH');
  expect(screen.getByLabelText('起始日期')).toHaveValue('2024-01-01');
  expect(screen.getByLabelText('结束日期')).toHaveValue('2024-01-10');
  expect(await screen.findByText('已读取最新配置，请确认后重新预检。')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByRole('button', { name: '开始回测' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '预检' })).toBeEnabled();
  expect(fetchStrategyConfig).toHaveBeenCalledTimes(2);

  fireEvent.click(screen.getByRole('button', { name: '预检' }));
  await screen.findByText(/snap-2/);
  expect(vi.mocked(preflightRun).mock.calls.at(-1)?.[0]).toEqual(
    expect.objectContaining({
      configHash: 'latest-hash',
      symbol: '600519.SH',
      benchmark: '000300.SH',
      startDate: '2024-01-01',
      endDate: '2024-01-10',
    })
  );
  await waitFor(() => expect(screen.getByRole('button', { name: '开始回测' })).toBeEnabled());
});

it('keeps unresolved preflight conflict after editing run conditions and re-preflights with new date and latest hash', async () => {
  vi.mocked(fetchStrategyConfig)
    .mockResolvedValueOnce(configRecord({ short_period: 5, long_period: 20 }, 'hash-1', true))
    .mockResolvedValueOnce(
      configRecord({ short_period: 12, long_period: 30 }, 'latest-hash', true)
    );
  vi.mocked(preflightRun)
    .mockResolvedValueOnce(prepared())
    .mockRejectedValueOnce(
      new ApiError(409, 'Config hash conflict', {
        code: 'CONFIG_HASH_CONFLICT',
        message: '配置已更新，请刷新',
        issues: [{ code: 'CONFIG_HASH_CONFLICT', message: '配置已更新，请刷新' }],
      })
    )
    .mockResolvedValueOnce(prepared({ runInputId: 'run-input-2', snapshotId: 'snap-2' }));
  await renderWorkspace();
  fillRunInputs('2024-01-10');
  fireEvent.click(screen.getByRole('button', { name: '预检' }));
  await screen.findByText(/snap-1/);
  await waitFor(() => expect(screen.getByRole('button', { name: '开始回测' })).toBeEnabled());

  fireEvent.click(screen.getByRole('button', { name: '预检' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('策略配置已在其他窗口更新');

  fireEvent.change(screen.getByLabelText('结束日期'), { target: { value: '2024-01-11' } });

  expect(screen.getByRole('alert')).toHaveTextContent('策略配置已在其他窗口更新');
  const recovery = screen.getByRole('button', { name: '读取最新配置' });
  expect(recovery).toBeEnabled();
  expect(screen.getByLabelText('结束日期')).toHaveValue('2024-01-11');
  expect(screen.queryByText('配置已保存')).toBeNull();
  expect(screen.queryByText(/snap-1/)).toBeNull();
  const preflight = screen.getByRole('button', { name: '预检' });
  expect(preflight).toBeDisabled();
  fireEvent.submit(preflight.closest('form')!);
  await act(async () => {
    await Promise.resolve();
  });
  expect(preflightRun).toHaveBeenCalledTimes(2);

  fireEvent.click(recovery);
  await waitFor(() => expect(screen.getByLabelText('短均线周期')).toHaveValue(12));
  expect(screen.getByLabelText('结束日期')).toHaveValue('2024-01-11');
  expect(await screen.findByText('已读取最新配置，请确认后重新预检。')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByRole('button', { name: '预检' })).toBeEnabled();
  expect(preflightRun).toHaveBeenCalledTimes(2);

  fireEvent.click(screen.getByRole('button', { name: '预检' }));
  await screen.findByText(/snap-2/);
  expect(preflightRun).toHaveBeenCalledTimes(3);
  expect(vi.mocked(preflightRun).mock.calls[2][0]).toEqual(
    expect.objectContaining({
      configHash: 'latest-hash',
      symbol: '600519.SH',
      benchmark: '000300.SH',
      startDate: '2024-01-01',
      endDate: '2024-01-11',
    })
  );
  await waitFor(() => expect(screen.getByRole('button', { name: '开始回测' })).toBeEnabled());
});

it('keeps preflight conflict recoverable when loading latest config fails', async () => {
  vi.mocked(fetchStrategyConfig)
    .mockResolvedValueOnce(configRecord({ short_period: 5, long_period: 20 }, 'hash-1', true))
    .mockRejectedValueOnce(new ApiError(503, 'latest down'))
    .mockResolvedValueOnce(
      configRecord({ short_period: 12, long_period: 30 }, 'latest-hash', true)
    );
  vi.mocked(preflightRun)
    .mockRejectedValueOnce(
      new ApiError(409, 'Config hash conflict', {
        code: 'CONFIG_HASH_CONFLICT',
        message: '配置已更新，请刷新',
      })
    )
    .mockResolvedValueOnce(prepared());
  await renderWorkspace();
  fillRunInputs('2024-01-10');
  fireEvent.click(screen.getByRole('button', { name: '预检' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    '策略配置已在其他窗口更新，请读取最新配置并确认后重新预检。'
  );
  fireEvent.change(screen.getByLabelText('结束日期'), { target: { value: '2024-01-11' } });
  expect(screen.getByRole('alert')).toHaveTextContent('策略配置已在其他窗口更新');
  expect(screen.getByLabelText('结束日期')).toHaveValue('2024-01-11');
  expect(screen.getByRole('button', { name: '预检' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '读取最新配置' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('读取最新配置失败'));
  const conflictAlert = screen.getByRole('alert');
  expect(conflictAlert).toHaveTextContent('策略配置已在其他窗口更新');
  expect(conflictAlert).toHaveTextContent('服务端请求失败，请稍后重试。');
  expect(screen.getByLabelText('结束日期')).toHaveValue('2024-01-11');
  expect(screen.getByRole('button', { name: '预检' })).toBeDisabled();
  const retryLatest = screen.getByRole('button', { name: '读取最新配置' });
  expect(retryLatest).toBeEnabled();
  fireEvent.click(retryLatest);
  await waitFor(() => expect(screen.getByLabelText('短均线周期')).toHaveValue(12));
  expect(screen.getByLabelText('结束日期')).toHaveValue('2024-01-11');
  expect(await screen.findByText('已读取最新配置，请确认后重新预检。')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '预检' }));
  await screen.findByText(/snap-1/);
  expect(vi.mocked(preflightRun).mock.calls.at(-1)?.[0]).toEqual(
    expect.objectContaining({ configHash: 'latest-hash', endDate: '2024-01-11' })
  );
});

it('preserves edited params on conflict and reloads latest config before saving again', async () => {
  vi.mocked(fetchStrategyConfig)
    .mockResolvedValueOnce(configRecord({ short_period: 5, long_period: 20 }, 'hash-1', true))
    .mockResolvedValueOnce(
      configRecord({ short_period: 12, long_period: 30 }, 'latest-hash', true)
    );
  vi.mocked(saveStrategyConfig)
    .mockRejectedValueOnce(
      new ApiError(409, 'Config hash conflict', {
        error: 'Config hash conflict',
        currentHash: 'latest-hash',
        currentSnapshot: configRecord({ short_period: 12, long_period: 30 }, 'latest-hash', true)
          .configSnapshot,
      })
    )
    .mockResolvedValueOnce({
      saved: true,
      configSnapshot: {
        strategy: 'dual_ma',
        hash: 'hash-3',
        params: { short_period: 12, long_period: 30 },
      },
    });
  vi.mocked(preflightRun).mockResolvedValue(prepared());
  await renderWorkspace();
  fillRunInputs();
  const shortPeriod = screen.getByLabelText('短均线周期');
  fireEvent.change(shortPeriod, { target: { value: '9' } });
  expect(shortPeriod).toHaveValue(9);
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  const conflictAlert = await screen.findByRole('alert');
  expect(conflictAlert).toHaveTextContent('配置已被其他修改更新');
  expect(screen.getByRole('button', { name: '读取最新配置' })).toBeEnabled();
  expect(shortPeriod).toHaveValue(9);
  fireEvent.change(screen.getByLabelText('结束日期'), { target: { value: '2024-01-11' } });
  expect(screen.getByRole('alert')).toHaveTextContent('配置已被其他修改更新');
  expect(screen.getByRole('button', { name: '读取最新配置' })).toBeEnabled();
  expect(screen.getByLabelText('结束日期')).toHaveValue('2024-01-11');
  expect(screen.getByRole('button', { name: '预检' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '读取最新配置' }));
  await waitFor(() => expect(shortPeriod).toHaveValue(12));
  expect(fetchStrategyConfig).toHaveBeenCalledTimes(2);
  expect(await screen.findByText('已读取最新配置，请确认后再次保存。')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  expect(await screen.findByText('配置已保存')).toBeInTheDocument();
  expect(saveStrategyConfig).toHaveBeenLastCalledWith(
    'dual_ma',
    'non_factor',
    'trend_cta',
    expect.objectContaining({ short_period: 12, long_period: 30 }),
    'latest-hash',
    { throwOnError: true }
  );
  expect(screen.getByRole('button', { name: '预检' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: '预检' }));
  await waitFor(() =>
    expect(preflightRun).toHaveBeenCalledWith(expect.objectContaining({ configHash: 'hash-3' }))
  );
});

it('keeps conflict state and retry entry when loading latest config fails', async () => {
  const latestAttempt = deferred<Awaited<ReturnType<typeof fetchStrategyConfig>>>();
  vi.mocked(fetchStrategyConfig)
    .mockResolvedValueOnce(configRecord({ short_period: 5, long_period: 20 }, 'hash-1', true))
    .mockImplementationOnce(() => latestAttempt.promise)
    .mockResolvedValueOnce(
      configRecord({ short_period: 12, long_period: 30 }, 'latest-hash', true)
    );
  vi.mocked(saveStrategyConfig)
    .mockRejectedValueOnce(
      new ApiError(409, 'Config hash conflict', {
        error: 'Config hash conflict',
        currentHash: 'latest-hash',
      })
    )
    .mockResolvedValueOnce({
      saved: true,
      configSnapshot: {
        strategy: 'dual_ma',
        hash: 'hash-3',
        params: { short_period: 12, long_period: 30 },
      },
    });
  await renderWorkspace();
  fillRunInputs();
  const shortPeriod = screen.getByLabelText('短均线周期');
  fireEvent.change(shortPeriod, { target: { value: '9' } });
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('配置已被其他修改更新');
  fireEvent.click(screen.getByRole('button', { name: '读取最新配置' }));
  expect(await screen.findByText('正在读取最新配置…')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '读取最新配置' })).toBeDisabled();
  await act(async () => {
    latestAttempt.reject(new Error('latest offline'));
    await Promise.resolve();
  });
  const failedAlert = await screen.findByRole('alert');
  expect(failedAlert).toHaveTextContent('配置已被其他修改更新');
  expect(failedAlert).toHaveTextContent('读取最新配置失败');
  expect(failedAlert).toHaveTextContent('发生未知错误，请稍后重试。');
  expect(failedAlert).not.toHaveTextContent('latest offline');
  expect(shortPeriod).toHaveValue(9);
  const retryLatest = screen.getByRole('button', { name: '读取最新配置' });
  expect(retryLatest).toBeEnabled();
  fireEvent.click(retryLatest);
  await waitFor(() => expect(shortPeriod).toHaveValue(12));
  expect(fetchStrategyConfig).toHaveBeenCalledTimes(3);
  expect(await screen.findByText('已读取最新配置，请确认后再次保存。')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  await screen.findByText('配置已保存');
  expect(saveStrategyConfig).toHaveBeenLastCalledWith(
    'dual_ma',
    'non_factor',
    'trend_cta',
    expect.objectContaining({ short_period: 12, long_period: 30 }),
    'latest-hash',
    { throwOnError: true }
  );
});

it('uses saved response params as truth and shows save-required after further edits', async () => {
  vi.mocked(saveStrategyConfig).mockResolvedValue({
    saved: true,
    configSnapshot: {
      strategy: 'dual_ma',
      hash: 'hash-2',
      params: { short_period: 8, long_period: 20 },
    },
  });
  vi.mocked(preflightRun).mockResolvedValue(prepared());
  await renderWorkspace();
  fillRunInputs();
  const shortPeriod = screen.getByLabelText('短均线周期');
  fireEvent.change(shortPeriod, { target: { value: '7' } });
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  expect(await screen.findByText('配置已保存')).toBeInTheDocument();
  expect(shortPeriod).toHaveValue(8);
  expect(screen.getByRole('button', { name: '预检' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: '预检' }));
  expect(await screen.findByText(/snap-1/)).toBeInTheDocument();
  expect(preflightRun).toHaveBeenCalledWith(expect.objectContaining({ configHash: 'hash-2' }));
  fireEvent.change(shortPeriod, { target: { value: '9' } });
  expect(shortPeriod).toHaveValue(9);
  expect(screen.getByText('请先保存配置')).toBeInTheDocument();
  expect(screen.queryByText('配置已保存')).toBeNull();
  expect(screen.getByRole('button', { name: '预检' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '开始回测' })).toBeDisabled();
});

it('does not overwrite newer edits or mark them saved when a save response arrives late', async () => {
  const saveRequest = deferred<Awaited<ReturnType<typeof saveStrategyConfig>>>();
  vi.mocked(saveStrategyConfig).mockImplementationOnce(() => saveRequest.promise);
  await renderWorkspace();
  fillRunInputs();
  const shortPeriod = screen.getByLabelText('短均线周期');
  fireEvent.change(shortPeriod, { target: { value: '7' } });
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  expect(await screen.findByText('保存中…')).toBeInTheDocument();
  fireEvent.change(shortPeriod, { target: { value: '11' } });
  expect(shortPeriod).toHaveValue(11);
  await act(async () => {
    saveRequest.resolve({
      saved: true,
      configSnapshot: {
        strategy: 'dual_ma',
        hash: 'hash-late',
        params: { short_period: 7, long_period: 20 },
      },
    });
    await Promise.resolve();
  });
  await waitFor(() => expect(screen.getByText('请先保存配置')).toBeInTheDocument());
  expect(shortPeriod).toHaveValue(11);
  expect(screen.queryByText('配置已保存')).toBeNull();
  expect(screen.getByRole('button', { name: '预检' })).toBeDisabled();
  await waitFor(() => expect(screen.getByRole('button', { name: '保存配置' })).toBeEnabled());
});

it('adopts normalized response params when only run conditions change during save', async () => {
  const saveRequest = deferred<Awaited<ReturnType<typeof saveStrategyConfig>>>();
  vi.mocked(saveStrategyConfig).mockImplementationOnce(() => saveRequest.promise);
  vi.mocked(preflightRun).mockResolvedValue(prepared());
  await renderWorkspace();
  fillRunInputs();
  const shortPeriod = screen.getByLabelText('短均线周期');
  fireEvent.change(shortPeriod, { target: { value: '7' } });
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  expect(await screen.findByText('保存中…')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('结束日期'), { target: { value: '2024-01-11' } });
  await act(async () => {
    saveRequest.resolve({
      saved: true,
      configSnapshot: {
        strategy: 'dual_ma',
        hash: 'hash-normalized',
        params: { short_period: 8, long_period: 20 },
      },
    });
    await Promise.resolve();
  });
  expect(await screen.findByText('配置已保存')).toBeInTheDocument();
  expect(shortPeriod).toHaveValue(8);
  expect(screen.queryByText('请先保存配置')).toBeNull();
  expect(screen.getByRole('button', { name: '预检' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: '预检' }));
  expect(await screen.findByText(/snap-1/)).toBeInTheDocument();
  expect(preflightRun).toHaveBeenCalledWith(
    expect.objectContaining({ configHash: 'hash-normalized', endDate: '2024-01-11' })
  );
});

it('preserves edits and shows the save failure prefix on non-conflict errors', async () => {
  vi.mocked(saveStrategyConfig)
    .mockRejectedValueOnce(new ApiError(500, 'server down', { message: 'server down' }))
    .mockResolvedValueOnce({
      saved: true,
      configSnapshot: {
        strategy: 'dual_ma',
        hash: 'hash-2',
        params: { short_period: 7, long_period: 20 },
      },
    });
  await renderWorkspace();
  fillRunInputs();
  const shortPeriod = screen.getByLabelText('短均线周期');
  fireEvent.change(shortPeriod, { target: { value: '7' } });
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('保存失败');
  expect(alert).toHaveTextContent('服务端请求失败，请稍后重试。');
  expect(alert).not.toHaveTextContent('server down');
  expect(shortPeriod).toHaveValue(7);
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  expect(await screen.findByText('配置已保存')).toBeInTheDocument();
  expect(saveStrategyConfig).toHaveBeenCalledTimes(2);
});

it('rejects malformed save responses without clearing edits', async () => {
  vi.mocked(saveStrategyConfig).mockResolvedValueOnce({
    saved: true,
    configSnapshot: { strategy: 'dual_ma', hash: '', params: null },
  } as unknown as Awaited<ReturnType<typeof saveStrategyConfig>>);
  await renderWorkspace();
  fillRunInputs();
  const shortPeriod = screen.getByLabelText('短均线周期');
  fireEvent.change(shortPeriod, { target: { value: '7' } });
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('保存失败');
  expect(shortPeriod).toHaveValue(7);
});

it('aborts loading the latest config when inputs change or the workspace unmounts', async () => {
  const firstLatest = deferred<Awaited<ReturnType<typeof fetchStrategyConfig>>>();
  const secondLatest = deferred<Awaited<ReturnType<typeof fetchStrategyConfig>>>();
  let firstLatestSignal: AbortSignal | undefined;
  let secondLatestSignal: AbortSignal | undefined;
  vi.mocked(fetchStrategyConfig)
    .mockResolvedValueOnce(configRecord({ short_period: 5, long_period: 20 }, 'hash-1', true))
    .mockImplementationOnce((_name, signal) => {
      firstLatestSignal = signal;
      return firstLatest.promise;
    })
    .mockImplementationOnce((_name, signal) => {
      secondLatestSignal = signal;
      return secondLatest.promise;
    });
  vi.mocked(saveStrategyConfig).mockRejectedValueOnce(
    new ApiError(409, 'Config hash conflict', { error: 'Config hash conflict' })
  );
  const view = await renderWorkspace();
  fillRunInputs();
  fireEvent.change(screen.getByLabelText('短均线周期'), { target: { value: '9' } });
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button', { name: '读取最新配置' }));
  await waitFor(() => expect(firstLatestSignal).toBeDefined());
  expect(screen.getByText('正在读取最新配置…')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '读取最新配置' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('结束日期'), { target: { value: '2024-01-11' } });
  expect(firstLatestSignal?.aborted).toBe(true);
  expect(screen.queryByText('正在读取最新配置…')).toBeNull();
  expect(screen.getByRole('alert')).toHaveTextContent('配置已被其他修改更新');
  const retryLatest = screen.getByRole('button', { name: '读取最新配置' });
  expect(retryLatest).toBeEnabled();
  fireEvent.click(retryLatest);
  await waitFor(() => expect(secondLatestSignal).toBeDefined());
  view.unmount();
  expect(secondLatestSignal?.aborted).toBe(true);
});

it('aborts in-flight read requests on invalidate, retry and unmount', async () => {
  let coverageSignal: AbortSignal | undefined;
  let chartSignal: AbortSignal | undefined;
  let firstDraftSignal: AbortSignal | undefined;
  let secondDraftSignal: AbortSignal | undefined;
  vi.mocked(fetchResearchCoverage).mockImplementationOnce((_query, signal) => {
    coverageSignal = signal;
    return new Promise<ResearchCoverage>(() => {});
  });
  vi.mocked(preflightRun).mockResolvedValue(prepared());
  vi.mocked(fetchRunPreview).mockImplementationOnce((_id, signal) => {
    chartSignal = signal;
    return new Promise<PreviewResponse>(() => {});
  });
  vi.mocked(fetchPreview)
    .mockImplementationOnce((_strategy, _body, signal) => {
      firstDraftSignal = signal;
      return new Promise<PreviewResponse>(() => {});
    })
    .mockImplementationOnce((_strategy, _body, signal) => {
      secondDraftSignal = signal;
      return new Promise<PreviewResponse>(() => {});
    });
  const view = await renderWorkspace();
  fillRunInputs();
  fireEvent.click(screen.getByRole('button', { name: '草稿预览' }));
  fireEvent.click(screen.getByRole('button', { name: '预检' }));
  await waitFor(() => expect(coverageSignal).toBeDefined());
  await waitFor(() => expect(chartSignal).toBeDefined());
  expect(firstDraftSignal).toBeDefined();
  expect(firstDraftSignal?.aborted).toBe(false);
  fireEvent.change(screen.getByLabelText('结束日期'), { target: { value: '2024-01-11' } });
  expect(coverageSignal?.aborted).toBe(true);
  expect(chartSignal?.aborted).toBe(true);
  expect(firstDraftSignal?.aborted).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: '草稿预览' }));
  await waitFor(() => expect(secondDraftSignal).toBeDefined());
  expect(secondDraftSignal?.aborted).toBe(false);
  view.unmount();
  expect(secondDraftSignal?.aborted).toBe(true);
});

it('keeps the prepared snapshot and start action when the formal chart fails', async () => {
  vi.mocked(preflightRun).mockResolvedValue(prepared());
  vi.mocked(fetchRunPreview)
    .mockRejectedValueOnce(new Error('chart offline'))
    .mockResolvedValueOnce(previewResponse('formal-ok'));
  vi.mocked(startRun).mockResolvedValue({
    runId: 'run-new',
    taskId: 'task-new',
    status: 'pending',
  });
  await renderWorkspace();
  fillRunInputs();
  fireEvent.click(screen.getByRole('button', { name: '预检' }));
  const snapshotLine = await screen.findByText(/snap-1/);
  expect(snapshotLine).toHaveTextContent('2024-01-02');
  expect(snapshotLine).toHaveTextContent('2024-01-08');
  expect(snapshotLine).toHaveTextContent('2023-12-01');
  const chartAlert = await screen.findByRole('alert');
  expect(chartAlert).toHaveTextContent('图表加载失败');
  expect(chartAlert).toHaveTextContent('发生未知错误，请稍后重试。');
  expect(chartAlert).not.toHaveTextContent('chart offline');
  expect(screen.getByRole('button', { name: '开始回测' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: '重试图表' }));
  await waitFor(() => expect(fetchRunPreview).toHaveBeenCalledTimes(2));
  expect(fetchRunPreview).toHaveBeenNthCalledWith(1, 'run-input-1', expect.any(AbortSignal));
  expect(fetchRunPreview).toHaveBeenNthCalledWith(2, 'run-input-1', expect.any(AbortSignal));
  expect(preflightRun).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: '开始回测' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: '开始回测' }));
  await waitFor(() => expect(startRun).toHaveBeenCalledWith('run-input-1', expect.any(String)));
});

it('keeps preflight runnable when coverage summary fails and retries only coverage', async () => {
  vi.mocked(fetchResearchCoverage)
    .mockRejectedValueOnce(new Error('coverage offline'))
    .mockResolvedValueOnce(coverageResponse('covered'));
  vi.mocked(preflightRun).mockResolvedValue(prepared());
  await renderWorkspace();
  fillRunInputs();
  fireEvent.click(screen.getByRole('button', { name: '预检' }));
  expect(await screen.findByText(/snap-1/)).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole('button', { name: '开始回测' })).toBeEnabled());
  expect(screen.getByText(/发生未知错误，请稍后重试。/u)).toBeInTheDocument();
  expect(screen.queryByText(/coverage offline/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '重试查询' }));
  expect(await screen.findByText('已覆盖')).toBeInTheDocument();
  expect(fetchResearchCoverage).toHaveBeenCalledTimes(2);
  expect(preflightRun).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: '开始回测' })).toBeEnabled();
});

it('ignores a late preflight response after the run input changes', async () => {
  const first = deferred<PreparedRun>();
  vi.mocked(preflightRun)
    .mockImplementationOnce(() => first.promise)
    .mockResolvedValueOnce(prepared({ runInputId: 'run-input-2', snapshotId: 'snap-2' }));
  await renderWorkspace();
  fillRunInputs();
  fireEvent.click(screen.getByRole('button', { name: '预检' }));
  expect(await screen.findByText('预检中…')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('结束日期'), { target: { value: '2024-01-11' } });
  await act(async () => {
    first.resolve(prepared({ snapshotId: 'old-snap' }));
  });
  expect(screen.queryByText(/old-snap/)).toBeNull();
  expect(screen.getByRole('button', { name: '开始回测' })).toBeDisabled();
  expect(screen.queryByText('预检通过')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '预检' }));
  expect(await screen.findByText(/snap-2/)).toBeInTheDocument();
  expect(preflightRun).toHaveBeenLastCalledWith(expect.objectContaining({ endDate: '2024-01-11' }));
});

it('ignores a late formal chart response after the run input changes', async () => {
  const oldChart = deferred<PreviewResponse>();
  const newChart = deferred<PreviewResponse>();
  vi.mocked(preflightRun)
    .mockResolvedValueOnce(prepared({ runInputId: 'old-input', snapshotId: 'old-snap' }))
    .mockResolvedValueOnce(prepared({ runInputId: 'new-input', snapshotId: 'new-snap' }));
  vi.mocked(fetchRunPreview)
    .mockImplementationOnce(() => oldChart.promise)
    .mockImplementationOnce(() => newChart.promise);
  await renderWorkspace();
  fillRunInputs();
  fireEvent.click(screen.getByRole('button', { name: '预检' }));
  expect(await screen.findByText(/old-snap/)).toBeInTheDocument();
  expect(screen.getByText('图表加载中…')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('结束日期'), { target: { value: '2024-01-11' } });
  expect(screen.queryByText(/old-snap/)).toBeNull();
  expect(screen.getByRole('button', { name: '开始回测' })).toBeDisabled();
  expect(screen.queryByText('图表加载中…')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '预检' }));
  expect(await screen.findByText(/new-snap/)).toBeInTheDocument();
  expect(screen.getByText('图表加载中…')).toBeInTheDocument();
  expect(fetchRunPreview).toHaveBeenNthCalledWith(1, 'old-input', expect.any(AbortSignal));
  expect(fetchRunPreview).toHaveBeenNthCalledWith(2, 'new-input', expect.any(AbortSignal));
  await act(async () => {
    oldChart.resolve(previewResponse('old-chart'));
  });
  expect(screen.getByText('图表加载中…')).toBeInTheDocument();
  expect(screen.queryByText(/old-snap/)).toBeNull();
  expect(screen.getByText(/new-snap/)).toBeInTheDocument();
  await act(async () => {
    newChart.resolve(previewResponse('new-chart'));
  });
  await waitFor(() => expect(screen.queryByText('图表加载中…')).toBeNull());
  expect(screen.getByRole('button', { name: '开始回测' })).toBeEnabled();
});

it('keeps draft preview independent when preflight starts while draft is in flight', async () => {
  const draftRequest = deferred<PreviewResponse>();
  vi.mocked(fetchPreview).mockImplementationOnce(() => draftRequest.promise);
  vi.mocked(preflightRun).mockResolvedValue(prepared());
  await renderWorkspace();
  fillRunInputs();
  fireEvent.click(screen.getByRole('button', { name: '草稿预览' }));
  expect(await screen.findByText('草稿行情加载中…')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '草稿预览' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '预检' }));
  expect(await screen.findByText(/snap-1/)).toBeInTheDocument();
  await act(async () => {
    draftRequest.resolve(previewResponse('draft-ready'));
    await Promise.resolve();
  });
  await waitFor(() => expect(screen.queryByText('草稿行情加载中…')).toBeNull());
  expect(screen.getByText('当前标的暂无近期行情数据')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '草稿预览' })).toBeEnabled();
  expect(screen.getByText(/snap-1/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '开始回测' })).toBeEnabled();
});

it('loads draft preview separately, shows an empty state, and retries draft only', async () => {
  vi.mocked(fetchPreview)
    .mockRejectedValueOnce(new Error('draft offline'))
    .mockResolvedValueOnce(previewResponse('draft-empty'));
  await renderWorkspace();
  fillRunInputs();
  fireEvent.click(screen.getByRole('button', { name: '草稿预览' }));
  const draftAlert = await screen.findByRole('alert');
  expect(draftAlert).toHaveTextContent('草稿预览失败');
  expect(draftAlert).toHaveTextContent('发生未知错误，请稍后重试。');
  expect(draftAlert).not.toHaveTextContent('draft offline');
  expect(preflightRun).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '重试草稿预览' }));
  expect(await screen.findByText('当前标的暂无近期行情数据')).toBeInTheDocument();
  expect(fetchPreview).toHaveBeenCalledTimes(2);
  expect(fetchPreview).toHaveBeenCalledWith(
    'dual_ma',
    expect.objectContaining({
      symbol: '600519.SH',
      timeframe: '1d',
      preview_params: expect.objectContaining({ short_period: 5, long_period: 20 }),
    }),
    expect.any(AbortSignal)
  );
  expect(screen.queryByText(/正式快照/)).toBeNull();
});

it('reads the SSE report ID and releases the stream on unmount', async () => {
  vi.mocked(fetchReport).mockClear();
  vi.mocked(fetchRun).mockResolvedValue({ ...run, status: 'running', reportId: undefined });
  vi.mocked(fetchTask).mockResolvedValue({
    id: 't2',
    type: 'backtest',
    status: 'running',
    payload: {},
    submittedAt: 1,
  });
  const close = vi.fn();
  vi.mocked(streamTask).mockReturnValue(close);
  const view = render(<RunPage language="zh" runId="r1" navigate={vi.fn()} />);
  await waitFor(() => expect(streamTask).toHaveBeenCalled());
  act(() =>
    vi.mocked(streamTask).mock.calls.at(-1)?.[1]({ type: 'progress', taskId: 't2', percent: 42 })
  );
  expect(screen.getByText('42%')).toBeInTheDocument();
  act(() =>
    vi
      .mocked(streamTask)
      .mock.calls.at(
        -1
      )?.[1]({ type: 'result', taskId: 't2', resultId: 'report-1', resultType: 'backtest' })
  );
  expect(await screen.findByRole('link', { name: '查看回测报告' })).toHaveAttribute(
    'href',
    '?page=backtest&reportId=report-1'
  );
  await waitFor(() =>
    expect(fetchReport).toHaveBeenCalledWith('report-1', expect.any(AbortSignal))
  );
  view.unmount();
  expect(close).toHaveBeenCalled();
});
