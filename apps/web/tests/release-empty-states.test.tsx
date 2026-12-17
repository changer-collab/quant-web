import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from '../src/App';

afterEach(() => vi.unstubAllGlobals());

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function open(page: string, tasks: object[] = []) {
  window.history.replaceState(null, '', '?page=' + page);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const body = url === '/api/tasks' ? tasks : [];
      return json(body);
    })
  );
  render(<App />);
}

const session = {
  id: 'rs-1',
  strategy: 'dual_ma',
  title: '双均线研究',
  status: 'collecting',
  candidate: {
    goal: '',
    initialHypothesis: '',
    implementationChanges: '',
    experiments: '',
    currentConclusion: '',
    failedAttempts: '',
    learnings: '',
    openQuestions: '',
  },
  createdAt: 1,
  updatedAt: 1,
};

it('shows no invented market coverage', async () => {
  open('data');
  expect(await screen.findByText('暂无标的')).toBeDefined();
  expect(screen.queryByText('暂无可核验覆盖')).toBeNull();
  expect(screen.queryByText('99.1%')).toBeNull();
  expect(screen.queryByText('CSI 500')).toBeNull();
});

it('shows reported progress and an indeterminate running state', async () => {
  const running = { type: 'backtest', status: 'running', payload: {} };
  open('jobs', [
    { ...running, id: 'a' },
    { ...running, id: 'b', progress: 17 },
  ]);
  expect(await screen.findByText('进行中')).toBeDefined();
  expect(screen.getByText('17%')).toBeDefined();
  expect(screen.queryByLabelText('50%')).toBeNull();
});

it('shows an empty report comparison without demo results', async () => {
  open('backtest');
  expect(await screen.findByText('暂无可比较报告')).toBeDefined();
  expect(screen.queryByText('Fee stress 8bp')).toBeNull();
});

it('shows an empty task state for an empty task list', async () => {
  open('jobs', []);
  expect(await screen.findByText('暂无任务。')).toBeDefined();
});

it('keeps run history visible when reports fail and retries only reports', async () => {
  window.history.replaceState(null, '', '?page=backtest');
  const calls = { reports: 0, runs: 0 };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.startsWith('/api/reports')) {
        calls.reports += 1;
        return calls.reports === 1 ? json({ error: 'REPORT_DOWN' }, 503) : json([]);
      }
      if (url === '/api/runs') {
        calls.runs += 1;
        return json([
          {
            runId: 'r1',
            taskId: 't1',
            strategyId: 'dual_ma',
            status: 'completed',
            retryable: false,
            submittedAt: 1,
            reportId: 'rep-1',
          },
        ]);
      }
      return json([]);
    })
  );
  render(<App />);
  expect(await screen.findByRole('link', { name: '运行详情' })).toHaveAttribute(
    'href',
    '?page=backtest&runId=r1'
  );
  expect(await screen.findByText('服务端请求失败，请稍后重试。')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '重试' }));
  expect(await screen.findByText('暂无可比较报告')).toBeInTheDocument();
  expect(calls.reports).toBe(2);
  expect(calls.runs).toBe(1);
  expect(screen.getByRole('link', { name: '运行详情' })).toHaveAttribute(
    'href',
    '?page=backtest&runId=r1'
  );
});

it('keeps research records readable when the strategy catalog fails and retries only strategies', async () => {
  window.history.replaceState(null, '', '?page=research');
  const calls = { strategies: 0, sessions: 0, events: 0 };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url === '/api/strategies') {
        calls.strategies += 1;
        return calls.strategies === 1
          ? json({ error: 'STRATEGY_DOWN' }, 503)
          : json([{ name: 'dual_ma', description: '双均线', params: [], version: '1' }]);
      }
      if (url === '/api/research/sessions') {
        calls.sessions += 1;
        return json([session]);
      }
      if (url.startsWith('/api/research/sessions/')) {
        return json({ session, events: [] });
      }
      if (url === '/api/research/events/unassigned') {
        calls.events += 1;
        return json([
          {
            id: 're-1',
            eventType: 'git_commit',
            dedupeKey: 'git:a',
            payload: { message: '调整研究导航' },
            occurredAt: 1,
          },
        ]);
      }
      return json([]);
    })
  );
  render(<App />);
  expect(await screen.findByRole('button', { name: /双均线研究/u })).toBeInTheDocument();
  expect(screen.getByText('调整研究导航')).toBeInTheDocument();
  expect(screen.getByText('服务端请求失败，请稍后重试。')).toBeInTheDocument();
  expect(screen.getByLabelText('按策略筛选')).toBeDisabled();
  expect(screen.getByLabelText('策略')).toBeDisabled();
  expect(screen.getByLabelText('灵感内容')).toBeDisabled();
  expect(screen.getByRole('button', { name: '添加灵感' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: /双均线研究/u }));
  expect(await screen.findByDisplayValue('双均线研究')).toBeInTheDocument();
  const before = { ...calls };
  fireEvent.click(screen.getByRole('button', { name: '重试' }));
  await waitFor(() => expect(screen.getByLabelText('按策略筛选')).toBeEnabled());
  expect(calls.strategies).toBe(before.strategies + 1);
  expect(calls.sessions).toBe(before.sessions);
  expect(calls.events).toBe(before.events);
  expect(screen.getByLabelText('策略')).toBeEnabled();
  expect(screen.getByRole('button', { name: '添加灵感' })).toBeEnabled();
});

it('keeps research records and catalog readable when unassigned events fail and retries only events', async () => {
  window.history.replaceState(null, '', '?page=research');
  const calls = { strategies: 0, sessions: 0, events: 0 };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url === '/api/strategies') {
        calls.strategies += 1;
        return json([{ name: 'dual_ma', description: '双均线', params: [], version: '1' }]);
      }
      if (url === '/api/research/sessions') {
        calls.sessions += 1;
        return json([session]);
      }
      if (url === '/api/research/events/unassigned') {
        calls.events += 1;
        return calls.events === 1
          ? json({ error: 'EVENTS_DOWN' }, 503)
          : json([
              {
                id: 're-1',
                eventType: 'git_commit',
                dedupeKey: 'git:a',
                payload: { message: '调整研究导航' },
                occurredAt: 1,
              },
            ]);
      }
      return json([]);
    })
  );
  render(<App />);
  expect(await screen.findByRole('button', { name: /双均线研究/u })).toBeInTheDocument();
  expect(screen.getByLabelText('按策略筛选')).toBeEnabled();
  expect(await screen.findByText('服务端请求失败，请稍后重试。')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '重试' }));
  expect(await screen.findByText('调整研究导航')).toBeInTheDocument();
  expect(calls.events).toBe(2);
  expect(calls.strategies).toBe(1);
  expect(calls.sessions).toBe(1);
});
