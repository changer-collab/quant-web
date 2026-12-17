import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { DataCoveragePanel } from '../src/components/data-coverage';
import {
  fetchInstruments,
  fetchResearchCoverage,
  type ResearchCoverage,
} from '../src/api/runs';
import { getUiCopy } from '../src/appData';

const ui = getUiCopy('zh');

const researchInstruments = [
  { symbol: '600519.SH', exchange: 'SSE', timeframes: ['1d'] },
  { symbol: '000001.SZ', exchange: 'SZSE', timeframes: ['1m'] },
];

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function coverageResponse(overrides: Partial<ResearchCoverage> = {}): ResearchCoverage {
  return {
    status: 'covered',
    source: 'aistock',
    symbol: '600519.SH',
    benchmark: '000300.SH',
    requested: { start: '2026-10-01', end: '2026-12-15' },
    actual: {
      firstDate: '2026-10-09',
      lastDate: '2026-12-15',
      expectedDays: 49,
      tradingDays: 49,
      suspendedDays: 0,
      missingDates: [],
      missingBenchmarkDates: [],
      unavailableDates: [],
      unknownYears: [],
    },
    lastSync: {
      status: 'success',
      attemptedAt: Date.UTC(2026, 11, 15, 8, 0, 0),
      lastCommittedDate: '2026-12-15',
      failedDate: null,
      errorCode: null,
    },
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function installFetch(
  onCoverage: (url: URL) => Response | Promise<Response>,
  instrumentList: unknown[] = researchInstruments
) {
  const fetchMock = vi.fn((input: RequestInfo | URL) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (raw === '/api/data/research-instruments') return Promise.resolve(jsonResponse(instrumentList));
    if (raw.startsWith('/api/data/research-coverage')) {
      return Promise.resolve(onCoverage(new URL(raw, 'http://localhost')));
    }
    return Promise.resolve(jsonResponse([]));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

async function fillQuery(values: {
  symbol?: string;
  benchmark?: string;
  start?: string;
  end?: string;
}) {
  const select = await screen.findByLabelText('标的');
  if (values.symbol !== undefined) fireEvent.change(select, { target: { value: values.symbol } });
  if (values.benchmark !== undefined)
    fireEvent.change(screen.getByLabelText('基准'), { target: { value: values.benchmark } });
  if (values.start !== undefined)
    fireEvent.change(screen.getByLabelText('开始日期'), { target: { value: values.start } });
  if (values.end !== undefined)
    fireEvent.change(screen.getByLabelText('结束日期'), { target: { value: values.end } });
}

function submitQuery() {
  fireEvent.click(screen.getByRole('button', { name: '查询覆盖' }));
}

function metric(label: string): Element {
  const node = screen.getByText(label).closest('div');
  if (!node) throw new Error(`missing metric container for ${label}`);
  return node;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('research coverage API', () => {
  it('requests coverage with the four string parameters and reads instrument types', async () => {
    const fetchMock = installFetch(() => jsonResponse(coverageResponse()));
    const instruments = await fetchInstruments();
    expect(instruments[0]).toMatchObject({
      symbol: '600519.SH',
      exchange: 'SSE',
      timeframes: ['1d'],
    });
    const result = await fetchResearchCoverage({
      symbol: '600519.SH',
      benchmark: '000300.SH',
      start: '2026-10-01',
      end: '2026-12-15',
    });
    expect(result.actual.tradingDays).toBe(49);
    const coverageCall = fetchMock.mock.calls.find(([input]) =>
      String(input).startsWith('/api/data/research-coverage')
    );
    expect(coverageCall).toBeDefined();
    const url = new URL(String(coverageCall![0]), 'http://localhost');
    expect(url.pathname).toBe('/api/data/research-coverage');
    expect(Object.fromEntries(url.searchParams.entries())).toEqual({
      symbol: '600519.SH',
      benchmark: '000300.SH',
      start: '2026-10-01',
      end: '2026-12-15',
    });
  });
});

describe('DataCoveragePanel', () => {
  it('offers only daily instruments and renders a covered query', async () => {
    const fetchMock = installFetch(() => jsonResponse(coverageResponse()));
    render(<DataCoveragePanel ui={ui} />);

    const select = await screen.findByLabelText('标的');
    const options = within(select)
      .getAllByRole('option')
      .map((option) => option.textContent);
    expect(options).toContain('600519.SH');
    expect(options.join(' ')).not.toContain('000001.SZ');
    expect(options.join(' ')).not.toContain('undefined');
    expect(screen.getByLabelText('基准')).toHaveValue('000300.SH');

    await fillQuery({ symbol: '600519.SH', start: '2026-10-01', end: '2026-12-15' });
    submitQuery();

    expect(await screen.findByText('已覆盖')).toBeInTheDocument();
    const coverageCall = fetchMock.mock.calls.find(([input]) =>
      String(input).startsWith('/api/data/research-coverage')
    );
    expect(coverageCall).toBeDefined();
    const url = new URL(String(coverageCall![0]), 'http://localhost');
    expect(Object.fromEntries(url.searchParams.entries())).toEqual({
      symbol: '600519.SH',
      benchmark: '000300.SH',
      start: '2026-10-01',
      end: '2026-12-15',
    });

    expect(metric('覆盖起始日期')).toHaveTextContent('2026-10-09');
    expect(metric('覆盖结束日期')).toHaveTextContent('2026-12-15');
    expect(metric('预期交易日')).toHaveTextContent('49');
    expect(metric('已记录交易日')).toHaveTextContent('49');
    expect(metric('已确认停牌日')).toHaveTextContent('0');
    expect(metric('行情状态未知日期')).toHaveTextContent('0 天');
    expect(metric('基准缺失日期')).toHaveTextContent('0 天');
    expect(metric('受公司行为影响不可用的日期')).toHaveTextContent('0 天');
    expect(metric('缺少交易日历的年份')).toHaveTextContent('0 年');
    expect(screen.getByText('aistock')).toBeInTheDocument();
    expect(screen.getByText('同步成功')).toBeInTheDocument();
    expect(metric('尝试时间')).toHaveTextContent('2026-12-15T08:00:00.000Z');
    expect(metric('最后入库日期')).toHaveTextContent('2026-12-15');
  });

  it('keeps the latest query result when an older response arrives last', async () => {
    const first = deferred<Response>();
    const second = deferred<Response>();
    let calls = 0;
    installFetch(() => {
      calls += 1;
      return calls === 1 ? first.promise : second.promise;
    });
    render(<DataCoveragePanel ui={ui} />);

    await fillQuery({ symbol: '600519.SH', start: '2026-10-01', end: '2026-12-15' });
    submitQuery();
    await waitFor(() => expect(calls).toBe(1));

    await fillQuery({ end: '2026-12-16' });
    submitQuery();
    await waitFor(() => expect(calls).toBe(2));

    const base = coverageResponse();
    await act(async () => {
      second.resolve(
        jsonResponse(
          coverageResponse({
            requested: { start: '2026-10-01', end: '2026-12-16' },
            actual: { ...base.actual, tradingDays: 50, lastDate: '2026-12-16' },
          })
        )
      );
    });
    expect(await screen.findByText('50')).toBeInTheDocument();

    await act(async () => {
      first.resolve(
        jsonResponse(
          coverageResponse({
            actual: { ...base.actual, tradingDays: 41 },
          })
        )
      );
    });
    expect(screen.queryByText('41')).not.toBeInTheDocument();
    expect(screen.getByText('50')).toBeInTheDocument();
  });

  it('keeps the newest A response when querying A then B then A', async () => {
    const pending = [deferred<Response>(), deferred<Response>(), deferred<Response>()];
    let calls = 0;
    installFetch(() => {
      const request = pending[calls];
      calls += 1;
      return request.promise;
    });
    render(<DataCoveragePanel ui={ui} />);

    await fillQuery({ symbol: '600519.SH', start: '2026-10-01', end: '2026-12-15' });
    submitQuery();
    await waitFor(() => expect(calls).toBe(1));

    await fillQuery({ end: '2026-12-16' });
    submitQuery();
    await waitFor(() => expect(calls).toBe(2));

    await fillQuery({ end: '2026-12-15' });
    submitQuery();
    await waitFor(() => expect(calls).toBe(3));

    const base = coverageResponse();
    await act(async () => {
      pending[2].resolve(
        jsonResponse(coverageResponse({ actual: { ...base.actual, tradingDays: 47 } }))
      );
    });
    expect(await screen.findByText('47')).toBeInTheDocument();

    await act(async () => {
      pending[0].resolve(
        jsonResponse(coverageResponse({ actual: { ...base.actual, tradingDays: 40 } }))
      );
      pending[1].resolve(
        jsonResponse(
          coverageResponse({
            requested: { start: '2026-10-01', end: '2026-12-16' },
            actual: { ...base.actual, tradingDays: 30 },
          })
        )
      );
    });
    expect(screen.queryByText('40')).not.toBeInTheDocument();
    expect(screen.queryByText('30')).not.toBeInTheDocument();
    expect(screen.getByText('47')).toBeInTheDocument();
  });

  it('prompts to requery when the form differs from the submitted conditions', async () => {
    installFetch(() => jsonResponse(coverageResponse()));
    render(<DataCoveragePanel ui={ui} />);

    await fillQuery({ symbol: '600519.SH', start: '2026-10-01', end: '2026-12-15' });
    submitQuery();
    expect(await screen.findByText('已覆盖')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('基准'), { target: { value: '000905.SH' } });
    expect(screen.getByText('条件已修改，请重新查询。')).toBeInTheDocument();
    expect(screen.queryByText('已覆盖')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('基准'), { target: { value: '000300.SH' } });
    expect(screen.queryByText('条件已修改，请重新查询。')).not.toBeInTheDocument();
    expect(screen.getByText('已覆盖')).toBeInTheDocument();
  });

  it('shows incomplete coverage gaps and failed sync details', async () => {
    const base = coverageResponse();
    installFetch(() =>
      jsonResponse(
        coverageResponse({
          status: 'incomplete',
          actual: {
            ...base.actual,
            expectedDays: 54,
            tradingDays: 49,
            suspendedDays: 2,
            missingDates: ['2026-10-08'],
            missingBenchmarkDates: ['2026-10-09'],
            unavailableDates: ['2026-10-10'],
            unknownYears: [2025, 2024],
          },
          lastSync: {
            status: 'failed',
            attemptedAt: Date.UTC(2026, 11, 15, 9, 30, 0),
            lastCommittedDate: '2026-12-12',
            failedDate: '2026-12-14',
            errorCode: 'AISTOCK_TIMEOUT',
          },
        })
      )
    );
    render(<DataCoveragePanel ui={ui} />);

    await fillQuery({ symbol: '600519.SH', start: '2026-10-01', end: '2026-12-15' });
    submitQuery();
    expect(await screen.findByText('覆盖不全')).toBeInTheDocument();
    expect(screen.queryByText('暂无可核验覆盖')).not.toBeInTheDocument();

    expect(metric('预期交易日')).toHaveTextContent('54');
    expect(metric('已记录交易日')).toHaveTextContent('49');
    expect(metric('已确认停牌日')).toHaveTextContent('2');
    expect(metric('行情状态未知日期')).toHaveTextContent('1 天');
    expect(metric('行情状态未知日期')).toHaveTextContent('2026-10-08');
    expect(metric('基准缺失日期')).toHaveTextContent('2026-10-09');
    expect(metric('受公司行为影响不可用的日期')).toHaveTextContent('2026-10-10');
    expect(metric('缺少交易日历的年份')).toHaveTextContent('2 年');
    expect(metric('缺少交易日历的年份')).toHaveTextContent('2025, 2024');

    expect(screen.getByText('同步失败')).toBeInTheDocument();
    expect(metric('尝试时间')).toHaveTextContent('2026-12-15T09:30:00.000Z');
    expect(metric('最后入库日期')).toHaveTextContent('2026-12-12');
    expect(metric('失败日期')).toHaveTextContent('2026-12-14');
    expect(metric('错误码')).toHaveTextContent('AISTOCK_TIMEOUT');
  });

  it('shows unavailable coverage and no sync record as distinct states', async () => {
    const base = coverageResponse();
    installFetch(() =>
      jsonResponse(
        coverageResponse({
          status: 'unavailable',
          actual: {
            ...base.actual,
            firstDate: null,
            lastDate: null,
            expectedDays: 0,
            tradingDays: 0,
            suspendedDays: 0,
            unknownYears: [2026],
          },
          lastSync: null,
        })
      )
    );
    render(<DataCoveragePanel ui={ui} />);

    await fillQuery({ symbol: '600519.SH', start: '2026-10-01', end: '2026-12-15' });
    submitQuery();
    expect(await screen.findByText('暂无可核验覆盖')).toBeInTheDocument();
    expect(screen.getByText('无同步记录')).toBeInTheDocument();
    expect(screen.queryByText('覆盖查询失败，请稍后重试。')).not.toBeInTheDocument();
    expect(metric('覆盖起始日期')).toHaveTextContent('—');
    expect(metric('覆盖结束日期')).toHaveTextContent('—');
    expect(metric('已记录交易日')).toHaveTextContent('0');
    expect(metric('行情状态未知日期')).toHaveTextContent('0 天');
  });

  it('shows query failure and retries the submitted query', async () => {
    const seen: string[] = [];
    let calls = 0;
    installFetch((url) => {
      seen.push(url.search);
      calls += 1;
      return calls === 1
        ? jsonResponse({ error: 'FAILED' }, 500)
        : jsonResponse(coverageResponse());
    });
    render(<DataCoveragePanel ui={ui} />);

    await fillQuery({ symbol: '600519.SH', start: '2026-10-01', end: '2026-12-15' });
    submitQuery();
    expect(await screen.findByText('覆盖查询失败，请稍后重试。')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '重试查询' }));
    expect(await screen.findByText('已覆盖')).toBeInTheDocument();
    expect(seen).toHaveLength(2);
    expect(seen[0]).toBe(seen[1]);
    expect(new URLSearchParams(seen[0]).get('symbol')).toBe('600519.SH');
  });

  it('validates required fields and date order before sending a query', async () => {
    const fetchMock = installFetch(() => jsonResponse(coverageResponse()));
    render(<DataCoveragePanel ui={ui} />);

    await fillQuery({ symbol: '600519.SH' });
    submitQuery();
    expect(screen.getByRole('alert')).toHaveTextContent(
      '请填写标的、基准、开始日期和结束日期。'
    );

    await fillQuery({ start: '2026-12-15', end: '2026-10-01' });
    submitQuery();
    expect(screen.getByRole('alert')).toHaveTextContent('开始日期不能晚于结束日期。');
    const coverageCalls = fetchMock.mock.calls.filter(([input]) =>
      String(input).includes('/api/data/research-coverage')
    );
    expect(coverageCalls).toHaveLength(0);
  });

  it('shows a distinct empty state when no daily research instruments exist', async () => {
    installFetch(() => jsonResponse(coverageResponse()), []);
    render(<DataCoveragePanel ui={ui} />);

    expect(await screen.findByText('暂无标的')).toBeInTheDocument();
    expect(screen.queryByText('暂无可核验覆盖')).not.toBeInTheDocument();
    expect(screen.queryByText('覆盖查询失败，请稍后重试。')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '查询覆盖' })).not.toBeInTheDocument();
  });
});
