import { test, expect } from 'vitest';
import { createDataCenter } from '@quant/data-center/storage';
import { buildApp } from '../src/app.js';
import { InMemoryTaskService } from '../src/plugins/task-service.js';
test('read-only market coverage and eligible symbols', async () => {
  const dataCenter = await createDataCenter({ dbPath: ':memory:' });
  const app = await buildApp({ dataCenter, taskService: new InMemoryTaskService() });
  try {
    const symbol = '600519.SH',
      benchmark = '000300.SH',
      dates = ['2026-03-02', '2026-03-03', '2026-03-04'];
    const timestamp = (d: string) => Date.parse(d + 'T00:00:00+08:00');
    const url =
      '/api/data/research-coverage?symbol=' +
      symbol +
      '&benchmark=' +
      benchmark +
      '&start=' +
      dates[0] +
      '&end=';
    const coverage = async () => (await app.inject(url + dates[2])).json();
    const list = async () => (await app.inject('/api/data/research-instruments')).json();
    expect(await list()).toEqual([]);
    expect(await coverage()).toMatchObject({
      status: 'unavailable',
      actual: { unknownYears: [2026] },
    });
    expect((await app.inject(url + '2026-02-30')).statusCode).toBe(400);
    const repo = dataCenter.repos.researchData;
    await dataCenter.repos.calendars.save({
      exchange: 'SSE',
      year: 2026,
      tradingDays: dates.map(timestamp),
      holidays: [],
    });
    function save(date: string, corporateAction: 'present' | 'none' = 'none') {
      const suspended = date === dates[1];
      repo.commitResearchBatch({
        source: 'aistock',
        exchange: 'SSE',
        date,
        nextWatermark: timestamp(date),
        benchmarkBars: [{ benchmark, date, close: 10 }],
        sessions: [
          {
            symbol,
            date,
            status: suspended ? 'suspended' : 'trading',
            bar: suspended
              ? null
              : { open: 10, high: 11, low: 9, close: 10, volumeShares: 100, turnoverYuan: 1000 },
            previousClose: 10,
            upperLimit: 11,
            lowerLimit: 9,
            lotSize: 100,
            priceTick: 0.01,
            corporateAction,
            evidenceRef: 'fixture',
          },
        ],
      });
    }
    save(dates[1]);
    expect(await list()).toEqual([]);
    save(dates[0]);
    repo.recordSyncAttempt('aistock', 'SSE', {
      status: 'failed',
      attemptedAt: 1,
      failedDate: dates[2],
      lastCommittedDate: dates[1],
      errorCode: 'UPSTREAM_HTTP',
    });
    expect(await coverage()).toMatchObject({
      status: 'incomplete',
      actual: {
        tradingDays: 1,
        suspendedDays: 1,
        missingDates: [dates[2]],
        missingBenchmarkDates: [dates[2]],
      },
      lastSync: { status: 'failed' },
    });
    save(dates[2], 'present');
    expect(await coverage()).toMatchObject({
      status: 'incomplete',
      actual: { unavailableDates: [dates[2]] },
    });
    save(dates[2]);
    expect(await coverage()).toMatchObject({ status: 'covered' });
    expect(await list()).toEqual([{ symbol, exchange: 'SSE', timeframes: ['1d'] }]);
  } finally {
    await app.close();
    if (!dataCenter.isClosed()) await dataCenter.close();
  }
});
