import { afterEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import App from '../src/App';

afterEach(() => vi.unstubAllGlobals());

function open(page: string, tasks: object[] = []) {
  window.history.replaceState(null, '', '?page=' + page);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const body = url === '/api/tasks' ? tasks : [];
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    })
  );
  render(<App />);
}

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
