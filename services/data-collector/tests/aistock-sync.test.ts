import { expect, test, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { ResearchSnapshotStore, type ResearchSession } from '@quant/data-center';
import { createDataCenter } from '@quant/data-center/storage';
import { AiStockAdapter } from '../src/adapters/aistock.js';
import { syncAiStock } from '../src/aistock-sync.js';
import { daily, session } from './aistock-fixture.js';
test('resume, repair and preserve snapshot', async () => {
  const dc = await createDataCenter({ dbPath: ':memory:' });
  const dir = await mkdtemp('./snapshot-test-');
  try {
    const from = session.date,
      through = '2026-03-04',
      tradingDays = [from, through];
    const holidays = Array.from({ length: 365 }, (_, i) =>
      new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10)
    ).filter((d) => !tradingDays.includes(d));
    const calls: string[] = [];
    let fail = true,
      close = 102;
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const date = new URL(String(input)).searchParams.get('date');
      if (!date)
        return Response.json({
          code: 200,
          data: {
            exchange: 'SSE',
            year: 2026,
            tradingDays,
            holidays,
            availableThrough: through,
            evidenceRef: 'fixture',
          },
        });
      calls.push(date);
      if (date === through && fail) return new Response(null, { status: 502 });
      return Response.json({
        code: 200,
        data: {
          ...daily,
          date,
          sessions: [
            { ...session, date, bar: { ...session.bar, close }, evidenceRef: String(close) },
          ],
          benchmark: { ...daily.benchmark, date },
        },
      });
    });
    const adapter = new AiStockAdapter({ baseUrl: 'http://localhost', token: 'fixture', fetcher });
    const { researchData: marketData, calendars, watermarks } = dc.repos;
    const options = {
      adapter,
      marketData,
      calendars,
      watermarks,
      from,
      through,
      exchange: 'SSE' as const,
      symbols: [session.symbol],
      benchmark: daily.benchmark.symbol,
    };
    const read = () =>
      marketData.readResearchRange({
        symbol: session.symbol,
        benchmark: options.benchmark,
        startDate: from,
        endDate: through,
        warmupBars: 0,
      });
    await expect(syncAiStock(options)).rejects.toMatchObject({ code: 'UPSTREAM_HTTP' });
    expect(marketData.getSyncAttempt('aistock', 'SSE')).toMatchObject({
      status: 'failed',
      lastCommittedDate: from,
      failedDate: through,
    });
    expect(read().benchmarkBars).toHaveLength(1);
    expect(read().sessions[1].status).toBe('unknown');
    await expect(syncAiStock({ ...options, through: from })).resolves.toEqual({
      committed: 0,
      lastCommittedDate: from,
    });
    expect(marketData.getSyncAttempt('aistock', 'SSE')?.status).toBe('failed');
    fail = false;
    await syncAiStock(options);
    expect(calls).toEqual([from, through, through]);
    const store = new ResearchSnapshotStore(dir),
      range = read();
    const id = await store.publish({
      ...range,
      schemaVersion: 1,
      adjustment: 'raw',
      sessions: range.sessions as ResearchSession[],
    });
    close = 103;
    await syncAiStock({ ...options, repair: true, through: from });
    expect(read().sessions).toHaveLength(2);
    expect(read().sessions[0]).toMatchObject({ bar: { close }, evidenceRef: '103' });
    expect((await store.read(id)).sessions[0].bar?.close).toBe(102);
    expect(marketData.getSyncAttempt('aistock', 'SSE')?.lastCommittedDate).toBe(through);
  } finally {
    await dc.close();
    await rm(dir, { recursive: true });
  }
});
