import { test, expect, vi } from 'vitest';
import { AiStockAdapter } from '../src/adapters/aistock.js';
import { daily, session } from './aistock-fixture.js';
const query = {
  exchange: 'SSE',
  date: session.date,
  symbols: [session.symbol],
  benchmark: daily.benchmark.symbol,
} as const;
const fetcher = vi.fn<typeof fetch>();
const adapter = new AiStockAdapter({ baseUrl: 'http://localhost', token: 'fixture', fetcher });
function read(data: unknown) {
  fetcher.mockResolvedValueOnce(Response.json({ code: 200, data }));
  return adapter.fetchDay({ ...query, symbols: [...query.symbols] });
}
test('one authenticated read', async () => {
  expect(await read(daily)).toMatchObject({
    sessions: [session],
    benchmarkBars: [{ benchmark: query.benchmark, date: session.date, close: 4100 }],
  });
  expect(fetcher).toHaveBeenCalledTimes(1);
  const [url, opts] = fetcher.mock.calls[0];
  expect(String(url)).toEqual(
    'http://localhost/internal/quantforge/v1/daily?exchange=SSE&date=2026-03-02&symbols=600519.SH&benchmark=000300.SH'
  );
  expect(new Headers(opts?.headers).get('x-internal-token')).toBe('fixture');
  expect(opts?.redirect).toBe('error');
});
test.each([
  { sessions: [] },
  { sessions: [session, session] },
  { priceBasis: 'qfq' },
  { units: {} },
  { benchmark: { ...daily.benchmark, close: 0 } },
  { benchmark: { ...daily.benchmark, date: '2026-03-03' } },
  ...[
    { symbol: '600519' },
    { symbol: '600519.SZ' },
    { date: '2026-03-03' },
    { bar: null },
    { previousClose: null },
    { upperLimit: null },
    { lowerLimit: 111 },
    ...[{ low: 101 }, { volumeShares: -1 }, { open: '100' }, { turnoverYuan: -1 }].map((p) => ({
      bar: { ...session.bar, ...p },
    })),
  ].map((p) => ({ sessions: [{ ...session, ...p }] })),
])('invalid %j', async (p) => {
  await expect(read({ ...daily, ...p })).rejects.toMatchObject({ code: 'INVALID_BATCH' });
});
test.each([{ status: 'unknown' }, { evidenceRef: '' }, { corporateAction: 'unknown' }])(
  'unverified %j',
  async (p) => {
    await expect(read({ ...daily, sessions: [{ ...session, ...p }] })).rejects.toMatchObject({
      code: 'UNVERIFIED_EVIDENCE',
    });
  }
);
test('suspended and corporate action', async () => {
  const s = {
    ...session,
    status: 'suspended',
    bar: null,
    lowerLimit: null,
    upperLimit: null,
    corporateAction: 'present',
  };
  await expect(read({ ...daily, sessions: [s] })).resolves.toMatchObject({ sessions: [s] });
});
test.each([401, 403, 404, 429, 502])('http %i', async (status) => {
  fetcher.mockResolvedValueOnce(new Response('private', { status }));
  await expect(adapter.fetchCalendar({ exchange: 'SSE', year: 2026 })).rejects.toMatchObject({
    code: 'UPSTREAM_HTTP',
  });
});
test.each([[], ['2026-02-30'], [session.date]])('invalid calendar %#', async (...holidays) => {
  fetcher.mockResolvedValueOnce(
    Response.json({
      code: 200,
      data: {
        year: 2026,
        exchange: 'SSE',
        holidays,
        tradingDays: [session.date],
        availableThrough: session.date,
        evidenceRef: 'fixture',
      },
    })
  );
  await expect(adapter.fetchCalendar({ exchange: 'SSE', year: 2026 })).rejects.toMatchObject({
    code: 'INVALID_CALENDAR',
  });
});
test('redacts request failure, non-JSON and business errors', async () => {
  fetcher
    .mockRejectedValueOnce(new Error('private'))
    .mockResolvedValueOnce(new Response('private'))
    .mockResolvedValueOnce(Response.json({ code: 500, message: 'private' }));
  for (let i = 0; i < 3; i++)
    await expect(adapter.fetchCalendar({ exchange: 'SSE', year: 2026 })).rejects.toMatchObject({
      message: 'UPSTREAM_UNAVAILABLE',
    });
});
test('unverified benchmark', async () => {
  await expect(
    read({ ...daily, benchmark: { ...daily.benchmark, evidenceRef: ' ' } })
  ).rejects.toMatchObject({ code: 'UNVERIFIED_EVIDENCE' });
});
