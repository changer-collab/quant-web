import { fetchReport } from '../src/api/reports';
vi.mock('../src/api/reports', () => ({ fetchReport: vi.fn().mockResolvedValue(null) }));
import { act, fireEvent, render, screen, waitFor, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { RunPage, RunWorkspace } from '../src/components/run-workspace';
import { PersistedReport } from '../src/components/persisted-report';
import { useBacktestRun } from '../src/hooks/useBacktestRun';
import { fetchRun, startRun, preflightRun, fetchRunPreview } from '../src/api/runs';
import { fetchTask, streamTask } from '../src/api/tasks';
import { ApiError } from '../src/api/client';
import { getStrategies, getUiCopy } from '../src/appData';

vi.mock('../src/components/kline-chart', () => ({ KlineChart: () => null }));
vi.mock('../src/api/tasks', () => ({ fetchTask: vi.fn(), streamTask: vi.fn() }));
vi.mock('../src/api/strategies-config', () => ({
  fetchStrategyConfig: async () => ({ configSnapshot: { params: {} } }),
  saveStrategyConfig: async () => ({ saved: true, configSnapshot: { hash: 'hash1' } }),
}));
vi.mock('../src/api/runs', () => ({
  fetchRun: vi.fn(),
  startRun: vi.fn(),
  preflightRun: vi.fn(),
  fetchRunPreview: vi.fn(),
  fetchRuns: async () => [],
  fetchInstruments: async () => [{ symbol: '600519.SH', timeframes: ['1d'] }],
  fetchResearchCoverage: async () => ({ status: 'covered' }),
}));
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
  expect(screen.getByRole('link', { name: '回测报告' })).toHaveAttribute(
    'href',
    '?page=backtest&reportId=report-1'
  );
  expect(streamTask).not.toHaveBeenCalled();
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
  expect(screen.getByText('0')).toBeDefined();
  expect(screen.getByText('30000')).toBeDefined();
  expect(screen.getByText('未计算')).toBeDefined();
  expect(screen.getByRole('heading', { name: '回测报告 · Dual · 600519.SH' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '运行过程' })).toHaveAttribute(
    'href',
    '?page=jobs&taskId=t2'
  );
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
it('blocks failed preflight and invalidates a prepared input when a date changes', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ status: 'covered' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    )
  );
  vi.mocked(preflightRun)
    .mockRejectedValueOnce(
      new ApiError(422, 'failed', {
        issues: [{ date: '2024-01-05', code: 'GAP', message: 'missing' }],
      })
    )
    .mockResolvedValue({
      runInputId: 'input',
      snapshotId: 'snap',
      startDate: '2024-01-01',
      endDate: '2024-01-10',
      warmupStartDate: '2023-12-01',
    });
  vi.mocked(fetchRunPreview).mockResolvedValue({} as Awaited<ReturnType<typeof fetchRunPreview>>);
  render(
    <RunWorkspace
      language="zh"
      strategy={getStrategies('zh').find((s) => s.id === 'dual_ma')!}
      navigate={vi.fn()}
      ui={getUiCopy('zh')}
    />
  );
  await screen.findByText('600519.SH');
  for (const [label, value] of [
    ['标的', '600519.SH'],
    ['起始日期', '2024-01-01'],
    ['结束日期', '2024-01-10'],
  ])
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const check = screen.getByText('保存并预检');
  fireEvent.submit(check.closest('form')!);
  expect(await screen.findByRole('alert')).toHaveTextContent('2024-01-05');
  expect(screen.getByText('开始回测')).toBeDisabled();
  fireEvent.submit(check.closest('form')!);
  await waitFor(() => expect(screen.getByText('开始回测')).toBeEnabled());
  expect(screen.getByText('已覆盖')).toBeInTheDocument();
  expect(screen.queryByText('covered')).toBeNull();
  fireEvent.change(screen.getByLabelText('结束日期'), { target: { value: '2024-01-11' } });
  expect(screen.getByText('开始回测')).toBeDisabled();
  vi.unstubAllGlobals();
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
    vi
      .mocked(streamTask)
      .mock.calls.at(
        -1
      )?.[1]({ type: 'result', taskId: 't2', resultId: 'report-1', resultType: 'backtest' })
  );
  await waitFor(() =>
    expect(fetchReport).toHaveBeenCalledWith('report-1', expect.any(AbortSignal))
  );
  view.unmount();
  expect(close).toHaveBeenCalled();
});
