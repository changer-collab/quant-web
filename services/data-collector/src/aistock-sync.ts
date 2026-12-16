import type {
  ResearchDataRepository,
  CalendarRepository,
  WatermarkRepository,
} from '@quant/data-center';
import {
  type AiStockAdapter,
  type Market,
  AiStockSyncError,
  validateMarket,
  dayTimestamp,
} from './adapters/aistock.js';
const asDate = (timestamp: number) => new Date(timestamp + 28800000).toISOString().slice(0, 10);
type Options = Market & {
  adapter: AiStockAdapter;
  marketData: ResearchDataRepository;
  calendars: CalendarRepository;
  watermarks: WatermarkRepository;
  from: string;
  through: string;
  repair?: boolean;
};
export async function syncAiStock(options: Options) {
  const {
    adapter,
    marketData,
    calendars,
    watermarks,
    exchange,
    symbols,
    benchmark,
    from,
    through,
    repair,
  } = options;
  validateMarket(options);
  const start = dayTimestamp(from),
    end = dayTimestamp(through);
  const source = 'aistock',
    attemptedAt = Date.now();
  const watermark = async () =>
    (await watermarks.get(source, 'research_daily', exchange))?.lastTimestamp;
  const previous = await watermark();
  if (start > end || (repair && (previous === undefined || end > previous)))
    throw new AiStockSyncError('INVALID_BATCH');
  const first = repair || previous === undefined ? start : previous + 86400000;
  let failedDate: string | null = null;
  let committed = 0;
  try {
    const days: Array<{ timestamp: number; availableThrough: string | null }> = [];
    for (
      let year = Number(asDate(first).slice(0, 4));
      first <= end && year <= Number(through.slice(0, 4));
      year++
    ) {
      const { calendar, availableThrough } = await adapter.fetchCalendar({ exchange, year });
      await calendars.save(calendar);
      for (const timestamp of calendar.tradingDays)
        if (timestamp >= first && timestamp <= end) days.push({ timestamp, availableThrough });
    }
    for (const { timestamp, availableThrough } of days) {
      const date = asDate(timestamp);
      failedDate = date;
      if (!availableThrough || date > availableThrough)
        throw new AiStockSyncError('UPSTREAM_UNAVAILABLE', date);
      const { sessions, benchmarkBars } = await adapter.fetchDay({
        exchange,
        date,
        symbols,
        benchmark,
      });
      marketData.commitResearchBatch({
        source,
        exchange,
        date,
        sessions,
        benchmarkBars,
        nextWatermark: timestamp,
      });
      committed++;
      failedDate = null;
    }
    const last = await watermark();
    const lastCommittedDate = last === undefined ? null : asDate(last);
    if (committed)
      marketData.recordSyncAttempt(source, exchange, {
        attemptedAt,
        lastCommittedDate,
        status: 'success',
        failedDate: null,
        errorCode: null,
      });
    return { committed, lastCommittedDate };
  } catch (error) {
    const last = await watermark();
    const failure =
      error instanceof AiStockSyncError ? error : new AiStockSyncError('STORAGE_ERROR');
    marketData.recordSyncAttempt(source, exchange, {
      attemptedAt,
      lastCommittedDate: last === undefined ? null : asDate(last),
      status: 'failed',
      failedDate,
      errorCode: failure.code,
    });
    throw failure;
  }
}
