import type { ResearchBatch, TradingCalendar } from '@quant/data-center';
type Code =
  | 'UPSTREAM_HTTP'
  | 'UPSTREAM_UNAVAILABLE'
  | 'INVALID_CALENDAR'
  | 'INVALID_BATCH'
  | 'UNVERIFIED_EVIDENCE'
  | 'STORAGE_ERROR';
export class AiStockSyncError extends Error {
  constructor(
    readonly code: Code,
    detail?: string | number
  ) {
    super([code, detail].filter(Boolean).join(' '));
  }
}
export type Market = { exchange: ResearchBatch['exchange']; symbols: string[]; benchmark: string };
const suffix = { SSE: 'SH', SZSE: 'SZ', BSE: 'BJ' };
const symbolPattern = /^\d{6}\.(SH|SZ|BJ)$/;
export function validateMarket({ exchange, symbols, benchmark }: Market) {
  if (
    !Object.hasOwn(suffix, exchange) ||
    !symbolPattern.test(benchmark) ||
    !symbols.length ||
    new Set(symbols).size !== symbols.length ||
    symbols.some((s) => !symbolPattern.test(s) || !s.endsWith('.' + suffix[exchange]))
  )
    throw new AiStockSyncError('INVALID_BATCH');
}
export function dayTimestamp(date: string) {
  const t = Date.parse(date + 'T00:00:00+08:00');
  if (
    typeof date !== 'string' ||
    !Number.isFinite(t) ||
    new Date(t + 28800000).toISOString().slice(0, 10) !== date
  )
    throw new AiStockSyncError('INVALID_CALENDAR');
  return t;
}
function evidence(ref: unknown) {
  if (typeof ref !== 'string' || !ref.trim()) throw new AiStockSyncError('UNVERIFIED_EVIDENCE');
}
const positive = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0;
function validateSession(s: ResearchBatch['sessions'][number]) {
  const {
    status,
    corporateAction,
    bar,
    previousClose,
    upperLimit,
    lowerLimit,
    lotSize,
    priceTick,
  } = s;
  evidence(s.evidenceRef);
  if (!['trading', 'suspended'].includes(status) || !['none', 'present'].includes(corporateAction))
    throw new AiStockSyncError('UNVERIFIED_EVIDENCE');
  if (
    !positive(previousClose) ||
    !positive(priceTick) ||
    !Number.isSafeInteger(lotSize) ||
    lotSize <= 0 ||
    ![upperLimit, lowerLimit].every((v) => positive(v) || (status === 'suspended' && v === null)) ||
    (lowerLimit !== null && upperLimit !== null && lowerLimit > upperLimit)
  )
    throw new AiStockSyncError('INVALID_BATCH');
  if (status === 'suspended' && bar === null) return;
  if (
    status !== 'trading' ||
    !bar ||
    ![bar.open, bar.close, bar.high, bar.low].every(positive) ||
    bar.low > Math.min(bar.open, bar.close) ||
    bar.high < Math.max(bar.open, bar.close) ||
    !Number.isSafeInteger(bar.volumeShares) ||
    bar.volumeShares < 0 ||
    !Number.isFinite(bar.turnoverYuan) ||
    bar.turnoverYuan < 0
  )
    throw new AiStockSyncError('INVALID_BATCH');
}
export class AiStockAdapter {
  private origin: string;
  constructor(private config: { baseUrl: string; token: string; fetcher?: typeof fetch }) {
    try {
      const url = new URL(config.baseUrl);
      if (
        !['http:', 'https:'].includes(url.protocol) ||
        url.username ||
        url.password ||
        !config.token.trim()
      )
        throw Error();
      this.origin = url.origin;
    } catch {
      throw new AiStockSyncError('UPSTREAM_UNAVAILABLE');
    }
  }
  private async request(path: string, params: Record<string, string>) {
    const url = new URL('/internal/quantforge/v1/' + path, this.origin);
    url.search = new URLSearchParams(params).toString();
    try {
      const res = await (this.config.fetcher ?? fetch)(url, {
        headers: { 'X-Internal-Token': this.config.token },
        redirect: 'error',
        signal: AbortSignal.timeout(30000),
      });
      if (res.status !== 200) throw new AiStockSyncError('UPSTREAM_HTTP', res.status);
      const body = (await res.json()) as { code?: number; data?: Record<string, any> };
      if (body?.code !== 200 || !body.data) throw new AiStockSyncError('UPSTREAM_UNAVAILABLE');
      return body.data;
    } catch (e) {
      if (e instanceof AiStockSyncError) throw e;
      throw new AiStockSyncError('UPSTREAM_UNAVAILABLE');
    }
  }
  async fetchCalendar({
    exchange,
    year,
  }: {
    exchange: Market['exchange'];
    year: number;
  }): Promise<{ calendar: TradingCalendar; availableThrough: string | null }> {
    const data = await this.request('calendar', { exchange, year: String(year) });
    const { tradingDays, holidays, availableThrough } = data;
    const valid = (days: string[]) =>
      Array.isArray(days) &&
      days.every(
        (d, i) => typeof d === 'string' && d.startsWith(year + '-') && (!i || days[i - 1] < d)
      );
    if (
      data.exchange !== exchange ||
      data.year !== year ||
      !valid(tradingDays) ||
      !valid(holidays) ||
      (availableThrough !== null && !tradingDays.includes(availableThrough))
    )
      throw new AiStockSyncError('INVALID_CALENDAR');
    const days = [...tradingDays, ...holidays];
    if (
      new Set(days).size !== days.length ||
      days.length !== (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86400000
    )
      throw new AiStockSyncError('INVALID_CALENDAR');
    evidence(data.evidenceRef);
    return {
      calendar: {
        exchange,
        year,
        tradingDays: tradingDays.map(dayTimestamp),
        holidays: holidays.map(dayTimestamp),
      },
      availableThrough,
    };
  }
  async fetchDay(query: Market & { date: string }) {
    validateMarket(query);
    const { exchange, date, symbols, benchmark } = query;
    dayTimestamp(date);
    const data = await this.request('daily', {
      exchange,
      date,
      symbols: symbols.join(','),
      benchmark,
    });
    const b = data.benchmark;
    if (
      data.exchange !== exchange ||
      data.date !== date ||
      data.priceBasis !== 'raw' ||
      data.units?.volume !== 'shares' ||
      data.units?.turnover !== 'yuan' ||
      !Array.isArray(data.sessions) ||
      data.sessions.length !== symbols.length ||
      b?.symbol !== benchmark ||
      b.date !== date ||
      !positive(b.close)
    )
      throw new AiStockSyncError('INVALID_BATCH');
    evidence(b.evidenceRef);
    const remaining = new Set(symbols);
    const sessions: ResearchBatch['sessions'] = data.sessions;
    for (const s of sessions) {
      if (s?.date !== date || !remaining.delete(s.symbol))
        throw new AiStockSyncError('INVALID_BATCH');
      validateSession(s);
    }
    return {
      sessions,
      benchmarkBars: [{ benchmark, date, close: b.close as number }],
      evidenceRef: b.evidenceRef as string,
    };
  }
}
