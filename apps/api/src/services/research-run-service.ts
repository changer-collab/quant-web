import { createHash, randomUUID } from 'node:crypto';
import type {
  ResearchDataRepository,
  ResearchSession,
  ResearchSnapshotStore,
} from '@quant/data-center';
import type { RunInput, StrategyCategory } from '../types.js';
import type { StrategyConfigService } from './config-service.js';
import type { RunRepository } from '../storage/run-repo.js';
import { resolveStrategyCapability, strategySyncService } from './strategy-sync.js';
import { computeSMA } from './preview-service.js';

export type Preflight = Pick<
  RunInput,
  | 'strategyId'
  | 'configHash'
  | 'symbol'
  | 'benchmark'
  | 'startDate'
  | 'endDate'
  | 'initialCash'
  | 'commissionRate'
  | 'minCommission'
  | 'stampTaxRate'
  | 'slippageRate'
  | 'participationRate'
>;
export class RunError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly date?: string
  ) {
    super(message);
  }
}
function validDate(date: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().startsWith(date)
  );
}
function validate(body: Preflight) {
  const {
    strategyId,
    configHash,
    symbol,
    benchmark,
    startDate,
    endDate,
    initialCash,
    commissionRate,
    minCommission,
    stampTaxRate,
    slippageRate,
    participationRate,
  } = body ?? {};
  if (
    Object.hasOwn(body ?? {}, 'snapshotPath') ||
    ![strategyId, configHash, symbol, benchmark, startDate, endDate].every(
      (s) => typeof s === 'string' && s.trim()
    ) ||
    !/^\d{6}\.(SH|SZ|BJ)$/.test(symbol) ||
    !validDate(startDate) ||
    !validDate(endDate) ||
    startDate > endDate ||
    ![
      initialCash,
      commissionRate,
      minCommission,
      stampTaxRate,
      slippageRate,
      participationRate,
    ].every(Number.isFinite) ||
    initialCash <= 0 ||
    ![initialCash, minCommission].every(
      (value) =>
        Number.isSafeInteger(Math.round(value * 100)) && Math.round(value * 100) / 100 === value
    ) ||
    minCommission < 0 ||
    commissionRate < 0 ||
    commissionRate > 1 ||
    stampTaxRate < 0 ||
    stampTaxRate > 1 ||
    slippageRate < 0 ||
    slippageRate >= 1 ||
    participationRate <= 0 ||
    participationRate > 1
  )
    throw new RunError('INVALID_INPUT', '请检查策略、标的、日期、资金和费率');
  return {
    strategyId,
    configHash,
    symbol,
    benchmark,
    startDate,
    endDate,
    initialCash,
    commissionRate,
    minCommission,
    stampTaxRate,
    slippageRate,
    participationRate,
  };
}
function positive(n: number | null): n is number {
  return n !== null && Number.isFinite(n) && n > 0;
}

function checkedSnapshot(data: ResearchDataRepository, input: Preflight, warmupBars: number) {
  const { symbol, benchmark, startDate, endDate } = input;
  const range = data.readResearchRange({ symbol, benchmark, startDate, endDate, warmupBars });
  const year = (s: string) => Number(s.slice(0, 4));
  for (
    let y = Math.min(year(startDate), year(range.sessions[0]?.date ?? startDate));
    y <= year(endDate);
    y++
  ) {
    if (!range.knownYears.includes(y))
      throw new RunError('CALENDAR_UNAVAILABLE', y + ' 年交易日历缺失');
  }
  const benchmarkByDate = new Map(range.benchmarkBars.map((b) => [b.date, b.close]));
  const sessions: ResearchSession[] = [];
  let warmup = 0,
    trading = 0;
  for (const session of range.sessions) {
    const { date } = session;
    if (session.status === 'unknown' || !session.evidenceRef.trim())
      throw new RunError('MARKET_STATE_UNVERIFIED', '缺少交易或停牌证据', date);
    const { bar, previousClose, upperLimit, lowerLimit } = session;
    if (session.corporateAction !== 'none')
      throw new RunError('CORPORATE_ACTION_UNVERIFIED', '无法确认无公司行为', date);
    if (
      !positive(previousClose) ||
      !positive(upperLimit) ||
      !positive(lowerLimit) ||
      upperLimit < lowerLimit ||
      !positive(session.priceTick) ||
      !positive(session.lotSize)
    )
      throw new RunError('MARKET_STATE_UNVERIFIED', '前收、限价或交易单位无效', date);
    if (session.status === 'trading') {
      if (!bar) throw new RunError('DATA_GAP', '交易日缺少行情', date);
      const { open, high, low, close, volumeShares, turnoverYuan } = bar;
      if (
        ![open, high, low, close, volumeShares, turnoverYuan].every(positive) ||
        high < Math.max(open, close) ||
        low > Math.min(open, close) ||
        low < lowerLimit ||
        high > upperLimit
      )
        throw new RunError('INVALID_PRICE', '日线量价异常', date);
      if (date < startDate) warmup++;
      else trading++;
    }
    if (date >= startDate && !positive(benchmarkByDate.get(date) ?? null))
      throw new RunError('BENCHMARK_GAP', '缺少有效基准收盘价', date);
    sessions.push(session);
  }
  if (warmup < warmupBars) throw new RunError('INSUFFICIENT_WARMUP', '暖机行情不足');
  if (!trading) throw new RunError('DATA_GAP', '区间内没有可交易日期');
  return {
    schemaVersion: 1,
    symbol,
    benchmark,
    exchange: range.exchange,
    source: range.source,
    adjustment: 'raw',
    sessions,
    benchmarkBars: range.benchmarkBars,
  } as const;
}

export class ResearchRunService {
  constructor(
    private data: ResearchDataRepository,
    private configs: StrategyConfigService,
    private runs: RunRepository,
    private snapshots: ResearchSnapshotStore
  ) {}
  async preflight(body: Preflight) {
    const input = validate(body);
    const { strategyId, startDate, endDate } = input;
    const meta = (await strategySyncService.syncFromPython()).find((m) => m.name === strategyId);
    if (strategyId !== 'dual_ma' || !meta || !resolveStrategyCapability(meta).canBacktest)
      throw new RunError('STRATEGY_UNAVAILABLE', '策略未开放回测');
    const { configSnapshot: config } = await this.configs.getOrDefault(
      strategyId,
      meta.version,
      meta.category as StrategyCategory,
      meta
    );
    if (config.hash !== input.configHash || config.strategyVersion !== meta.version)
      throw new RunError('CONFIG_HASH_CONFLICT', '配置已更新，请刷新');
    const params = config.params as RunInput['params'];
    const { short_period: short, long_period: long } = params;
    if (
      typeof short !== 'number' ||
      typeof long !== 'number' ||
      !Number.isInteger(short) ||
      !Number.isInteger(long) ||
      short <= 0 ||
      short >= long
    )
      throw new RunError('INVALID_INPUT', '双均线周期无效');
    const snapshot = checkedSnapshot(this.data, input, long);
    const warmupStartDate = snapshot.sessions[0].date;
    const snapshotId = await this.snapshots.publish(snapshot);
    const runInputId = randomUUID();
    this.runs.saveInput(runInputId, {
      ...input,
      strategyVersion: meta.version,
      params,
      exchange: snapshot.exchange,
      timeframe: '1d',
      warmupStartDate,
      executionRulesVersion: 'cn-equity-daily-v1',
      dataSource: snapshot.source,
      adjustment: snapshot.adjustment,
      snapshotId,
    });
    return { runInputId, snapshotId, startDate, endDate, warmupStartDate };
  }
  async preview(runInputId: string) {
    const input = this.runs.getInput(runInputId);
    if (!input) return null;
    const { snapshotId, params, startDate, symbol, timeframe } = input;
    const snapshot = await this.snapshots.read(snapshotId).catch(() => {
      throw new RunError('SNAPSHOT_UNAVAILABLE', '快照缺失或校验失败');
    });
    const all = snapshot.sessions.flatMap(({ date, bar }) =>
      bar
        ? [
            {
              ...bar,
              symbol,
              timeframe,
              date,
              timestamp: Date.parse(date + 'T00:00:00+08:00'),
              volume: bar.volumeShares,
              turnover: bar.turnoverYuan,
            },
          ]
        : []
    );
    const offset = all.findIndex((b) => b.date >= startDate);
    const bars = all.slice(offset);
    const closes = all.map((b) => b.close);
    const overlays = [Number(params.short_period), Number(params.long_period)].map((period) => {
      const values = computeSMA(closes, period);
      return {
        name: 'SMA(' + period + ')',
        type: 'line',
        data: bars.map(({ timestamp }, i) => ({ timestamp, value: values[offset + i] })),
      };
    });
    const fingerprint = createHash('sha256').update(JSON.stringify(input)).digest('hex');
    return {
      runInputId,
      snapshotId,
      symbol,
      bars,
      overlays,
      signals: [],
      pagination: { has_more: false, next_cursor: null },
      fingerprint,
    };
  }
}
