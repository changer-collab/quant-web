import type {
  SyncAttempt,
  ResearchBatch,
  ResearchDataRepository,
  ResearchRange,
  ResearchRangeQuery,
  ResearchSession,
} from '../../research-data.js';
import { ValidationError } from '../../errors.js';
import type { SqliteContext } from './connection.js';

const SOURCE = 'aistock';
const EXCHANGE = { SH: 'SSE', SZ: 'SZSE', BJ: 'BSE' } as const;
const SHANGHAI_OFFSET = 8 * 60 * 60 * 1000;

function exchangeOf(symbol: string): ResearchRange['exchange'] {
  const match = /^\d{6}\.(SH|SZ|BJ)$/.exec(symbol);
  if (!match) throw new ValidationError('证券代码必须包含规范交易所后缀');
  return EXCHANGE[match[1] as keyof typeof EXCHANGE];
}

function shanghaiDate(timestamp: number): string {
  return new Date(timestamp + SHANGHAI_OFFSET).toISOString().slice(0, 10);
}

function dateTimestamp(date: string): number {
  const timestamp = Date.parse(date + 'T00:00:00+08:00');
  if (!Number.isFinite(timestamp) || shanghaiDate(timestamp) !== date) {
    throw new ValidationError('研究行情日期必须是有效的 YYYY-MM-DD');
  }
  return timestamp;
}

function validSession(session: ResearchSession): boolean {
  const { status, bar, previousClose, upperLimit, lowerLimit, lotSize, priceTick } = session;
  return (
    ((status === 'trading' &&
      bar !== null &&
      [bar.open, bar.high, bar.low, bar.close, bar.volumeShares, bar.turnoverYuan].every(
        Number.isFinite
      )) ||
      (status === 'suspended' && bar === null)) &&
    [previousClose, upperLimit, lowerLimit].every(
      (value) => value === null || Number.isFinite(value)
    ) &&
    Number.isInteger(lotSize) &&
    lotSize > 0 &&
    Number.isFinite(priceTick) &&
    priceTick > 0 &&
    ['none', 'present', 'unknown'].includes(session.corporateAction) &&
    Boolean(session.evidenceRef?.trim())
  );
}

export class SqliteResearchDataRepository implements ResearchDataRepository {
  constructor(private readonly db: SqliteContext['raw']) {}

  recordSyncAttempt(source: string, exchange: string, result: SyncAttempt) {
    this.db
      .prepare(
        'INSERT INTO research_sync_status(source,exchange,payload) VALUES(?,?,?) ON CONFLICT(source,exchange) DO UPDATE SET payload=excluded.payload'
      )
      .run(source, exchange, JSON.stringify(result));
  }
  getSyncAttempt(source: string, exchange: string): SyncAttempt | null {
    const row = this.db
      .prepare<
        [string, string],
        { payload: string }
      >('SELECT payload FROM research_sync_status WHERE source=? AND exchange=?')
      .get(source, exchange);
    return row ? JSON.parse(row.payload) : null;
  }
  listResearchInstruments() {
    const rows = this.db
      .prepare<[string], { symbol: string; exchange: ResearchRange['exchange'] }>(
        `SELECT DISTINCT symbol,exchange FROM research_sessions WHERE source=?
AND json_extract(payload,'$.status')='trading' AND json_extract(payload,'$.corporateAction')='none'
AND trim(json_extract(payload,'$.evidenceRef'))!=''
AND json_extract(payload,'$.bar.low')>0
AND json_extract(payload,'$.bar.open') BETWEEN json_extract(payload,'$.bar.low') AND json_extract(payload,'$.bar.high')
AND json_extract(payload,'$.bar.close') BETWEEN json_extract(payload,'$.bar.low') AND json_extract(payload,'$.bar.high')
AND json_extract(payload,'$.bar.turnoverYuan')>=0 AND json_extract(payload,'$.bar.volumeShares')>=0
AND json_type(payload,'$.bar.volumeShares')='integer'
ORDER BY symbol`
      )
      .all(SOURCE);
    return rows.map((row) => ({ ...row, timeframes: ['1d'] as ['1d'] }));
  }
  readResearchRange(query: ResearchRangeQuery): ResearchRange {
    const { symbol, benchmark, startDate, endDate, warmupBars } = query;
    const exchange = exchangeOf(symbol);
    if (
      dateTimestamp(startDate) > dateTimestamp(endDate) ||
      !Number.isInteger(warmupBars) ||
      warmupBars < 0
    ) {
      throw new ValidationError('研究行情查询范围或暖机数量无效');
    }
    return this.db.transaction((): ResearchRange => {
      const startYear = Number(startDate.slice(0, 4));
      const endYear = Number(endDate.slice(0, 4));
      const calendars = this.db
        .prepare<
          [string, number, number],
          { year: number; tradingDays: string }
        >('SELECT year, trading_days AS tradingDays FROM trading_calendars WHERE exchange = ? AND year BETWEEN ? AND ? ORDER BY year')
        .all(exchange, warmupBars ? 0 : startYear, endYear);
      const rows = this.db
        .prepare<
          [string, string, string, string],
          { exchange: string; date: string; payload: string }
        >('SELECT exchange, date, payload FROM research_sessions WHERE source = ? AND symbol = ? AND date BETWEEN ? AND ?')
        .all(SOURCE, symbol, warmupBars ? '0000-01-01' : startDate, endDate);
      const sessionsByDate = new Map(rows.map((row) => [row.date, row]));
      const tradingDays = [
        ...new Set(
          calendars.flatMap((row) => (JSON.parse(row.tradingDays) as number[]).map(shanghaiDate))
        ),
      ].sort();
      const sessions: ResearchRange['sessions'] = [];
      let remainingWarmup = warmupBars;
      for (const date of tradingDays.reverse()) {
        if (date > endDate) continue;
        if (date < startDate && remainingWarmup === 0) break;

        const row = sessionsByDate.get(date);
        if (row && row.exchange !== exchange) {
          throw new ValidationError('证券代码与落库交易所不一致');
        }
        const session = row
          ? (JSON.parse(row.payload) as ResearchSession)
          : { date, status: 'unknown' as const };
        sessions.push(session);
        if (date < startDate && session.status === 'trading') remainingWarmup--;
      }
      sessions.reverse();
      const firstDate = sessions[0]?.date ?? startDate;
      const firstYear = Math.min(startYear, Number(firstDate.slice(0, 4)));
      const knownYears = calendars.filter((row) => row.year >= firstYear).map((row) => row.year);
      const benchmarkBars = this.db
        .prepare<
          [string, string, string, string],
          { date: string; close: number }
        >('SELECT date, close FROM research_benchmark_bars WHERE source = ? AND benchmark = ? AND date BETWEEN ? AND ? ORDER BY date')
        .all(SOURCE, benchmark, firstDate < startDate ? firstDate : startDate, endDate);

      return { symbol, exchange, benchmark, source: SOURCE, knownYears, sessions, benchmarkBars };
    })();
  }

  commitResearchBatch(batch: ResearchBatch): void {
    const { source, exchange, date, sessions, benchmarkBars, nextWatermark } = batch;
    if (
      source !== SOURCE ||
      !Object.values(EXCHANGE).includes(exchange) ||
      nextWatermark !== dateTimestamp(date)
    ) {
      throw new ValidationError('研究行情批次的来源、交易所或水位无效');
    }

    this.db.transaction(() => {
      const saveSession = this.db.prepare(
        'INSERT INTO research_sessions (source, symbol, date, exchange, payload) VALUES (?, ?, ?, ?, ?)' +
          ' ON CONFLICT (source, symbol, date) DO UPDATE SET exchange = excluded.exchange, payload = excluded.payload'
      );
      for (const { symbol, ...session } of sessions) {
        if (session.date !== date || exchangeOf(symbol) !== exchange || !validSession(session)) {
          throw new ValidationError('研究行情批次包含非法证券日状态');
        }
        saveSession.run(source, symbol, date, exchange, JSON.stringify(session));
      }
      const saveBenchmark = this.db.prepare(
        'INSERT INTO research_benchmark_bars (source, benchmark, date, close) VALUES (?, ?, ?, ?)' +
          ' ON CONFLICT (source, benchmark, date) DO UPDATE SET close = excluded.close'
      );
      for (const bar of benchmarkBars) {
        if (
          bar.date !== date ||
          !bar.benchmark?.trim() ||
          !Number.isFinite(bar.close) ||
          bar.close <= 0
        ) {
          throw new ValidationError('研究行情批次包含非法基准日线');
        }
        saveBenchmark.run(source, bar.benchmark, date, bar.close);
      }
      this.db
        .prepare(
          "INSERT INTO watermarks (source, data_type, symbol, last_timestamp, updated_at) VALUES (?, 'research_daily', ?, ?, ?)" +
            ' ON CONFLICT (source, data_type, symbol) DO UPDATE SET' +
            ' last_timestamp = max(watermarks.last_timestamp, excluded.last_timestamp), updated_at = excluded.updated_at'
        )
        .run(source, exchange, nextWatermark, Date.now());
    })();
  }
}
