import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDataCenter } from '../../src/storage.js';
import type { DataCenter, ResearchBatch, ResearchSession } from '../../src/index.js';
import { createSqliteContext } from '../../src/storage/sqlite/connection.js';
import { SqliteResearchDataRepository } from '../../src/storage/sqlite/research-data-repo.js';

const symbol = '600000.SH';
const benchmark = '000300.SH';
const dates = ['2024-12-27', '2024-12-30', '2024-12-31', '2025-01-02', '2025-01-03'];
const timestamp = (date: string) => Date.parse(date + 'T00:00:00+08:00');

function daily(date: string, status: ResearchSession['status'], close = 10): ResearchBatch {
  return {
    source: 'aistock',
    exchange: 'SSE',
    date,
    nextWatermark: timestamp(date),
    sessions: [
      {
        symbol,
        date,
        status,
        bar:
          status === 'trading'
            ? { open: 10, high: 12, low: 9, close, volumeShares: 100, turnoverYuan: 1000 }
            : null,
        previousClose: 10,
        upperLimit: 12,
        lowerLimit: 9,
        lotSize: 100,
        priceTick: 0.01,
        corporateAction: 'none',
        evidenceRef: 'source-row',
      },
    ],
    benchmarkBars: [{ benchmark, date, close: 100 }],
  };
}

describe('研究行情存储', () => {
  let dc: DataCenter;
  beforeEach(async () => {
    dc = await createDataCenter({ dbPath: ':memory:' });
    for (const year of [2024, 2025]) {
      await dc.repos.calendars.save({
        exchange: 'SSE',
        year,
        holidays: [],
        tradingDays: dates.filter((date) => date.startsWith(String(year))).map(timestamp),
      });
    }
  });
  afterEach(async () => {
    await dc.close();
  });

  it('识别规范后缀，区分未知年份和已知交易日缺失，暖机计有效行情', () => {
    const repo = dc.repos.researchData;
    repo.commitResearchBatch(daily(dates[0], 'trading'));
    repo.commitResearchBatch(daily(dates[1], 'suspended'));
    repo.commitResearchBatch(daily(dates[2], 'trading'));
    repo.commitResearchBatch(daily(dates[4], 'trading'));
    const query = { symbol, benchmark, startDate: dates[2], endDate: '2026-01-02', warmupBars: 1 };
    const range = repo.readResearchRange(query);
    expect(range.exchange).toBe('SSE');
    expect(range.knownYears).toEqual([2024, 2025]);
    expect(range.sessions.map((row) => [row.date, row.status])).toEqual(
      dates.map((date, index) => [
        date,
        ['trading', 'suspended', 'trading', 'unknown', 'trading'][index],
      ])
    );
    expect(range.benchmarkBars.map((row) => row.date)).toEqual([
      dates[0],
      dates[1],
      dates[2],
      dates[4],
    ]);
    expect(
      repo.readResearchRange({ ...query, endDate: dates[2], warmupBars: 0 }).sessions
    ).toHaveLength(1);
    expect(
      repo
        .readResearchRange({ ...query, startDate: dates[3], warmupBars: 2 })
        .sessions.slice(0, 3)
        .map(({ date, status }) => [date, status])
    ).toEqual([
      [dates[0], 'trading'],
      [dates[1], 'suspended'],
      [dates[2], 'trading'],
    ]);
    expect(repo.readResearchRange({ ...query, symbol: '000001.SZ' }).exchange).toBe('SZSE');
    expect(repo.readResearchRange({ ...query, symbol: '920001.BJ' }).exchange).toBe('BSE');
    expect(() => repo.readResearchRange({ ...query, symbol: '600000' })).toThrow();
  });

  it('同日修订覆盖原数据，历史修订保留较新水位，非法批次回滚', async () => {
    const repo = dc.repos.researchData;
    const query = { symbol, benchmark, startDate: dates[0], endDate: dates[4], warmupBars: 0 };
    const watermark = () => dc.repos.watermarks.get('aistock', 'research_daily', 'SSE');
    repo.commitResearchBatch(daily(dates[0], 'trading'));
    repo.commitResearchBatch(daily(dates[4], 'trading'));
    repo.commitResearchBatch(daily(dates[0], 'trading', 11));
    expect(repo.readResearchRange(query).sessions[0]).toMatchObject({ bar: { close: 11 } });
    expect((await watermark())?.lastTimestamp).toBe(timestamp(dates[4]));

    const invalid = daily(dates[0], 'trading', 12);
    invalid.benchmarkBars[0].close = Number.NaN;
    expect(() => repo.commitResearchBatch(invalid)).toThrow();
    expect(repo.readResearchRange(query).sessions[0]).toMatchObject({ bar: { close: 11 } });
    expect(repo.readResearchRange(query).benchmarkBars[0]).toEqual({ date: dates[0], close: 100 });
    expect((await watermark())?.lastTimestamp).toBe(timestamp(dates[4]));
    expect(() =>
      repo.commitResearchBatch({ ...daily(dates[0], 'trading'), exchange: 'SZSE' })
    ).toThrow();
  });

  it('水位写入失败时，回滚一个新交易日已写入的证券状态与基准', async () => {
    const { raw } = await createSqliteContext(':memory:');
    try {
      const repo = new SqliteResearchDataRepository(raw);
      repo.commitResearchBatch(daily(dates[0], 'trading'));
      raw.exec(`CREATE TRIGGER reject_research_watermark BEFORE UPDATE ON watermarks
        BEGIN SELECT RAISE(ABORT, 'watermark rejected'); END`);
      expect(() => repo.commitResearchBatch(daily(dates[1], 'trading'))).toThrow(
        'watermark rejected'
      );
      expect(raw.prepare('SELECT date FROM research_sessions').all()).toEqual([{ date: dates[0] }]);
      expect(raw.prepare('SELECT date FROM research_benchmark_bars').all()).toEqual([
        { date: dates[0] },
      ]);
      expect(raw.prepare('SELECT last_timestamp FROM watermarks').all()).toEqual([
        { last_timestamp: timestamp(dates[0]) },
      ]);
    } finally {
      raw.close();
    }
  });
});
