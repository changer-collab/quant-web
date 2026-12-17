export type ResearchSession = {
  date: string;
  status: 'trading' | 'suspended';
  bar: {
    open: number;
    high: number;
    low: number;
    close: number;
    volumeShares: number;
    turnoverYuan: number;
  } | null;
  previousClose: number | null;
  upperLimit: number | null;
  lowerLimit: number | null;
  lotSize: number;
  priceTick: number;
  corporateAction: 'none' | 'present' | 'unknown';
  evidenceRef: string;
};

export type ResearchRangeQuery = {
  symbol: string;
  benchmark: string;
  startDate: string;
  endDate: string;
  warmupBars: number;
};

export type ResearchRange = {
  symbol: string;
  exchange: 'SSE' | 'SZSE' | 'BSE';
  benchmark: string;
  source: 'aistock';
  knownYears: number[];
  sessions: Array<ResearchSession | { date: string; status: 'unknown' }>;
  benchmarkBars: Array<{ date: string; close: number }>;
};

export type ResearchBatch = {
  source: 'aistock';
  exchange: ResearchRange['exchange'];
  date: string;
  sessions: Array<{ symbol: string } & ResearchSession>;
  benchmarkBars: Array<{ benchmark: string; date: string; close: number }>;
  nextWatermark: number;
};

export type SyncAttempt = {
  status: 'failed' | 'success';
  attemptedAt: number;
  lastCommittedDate: string | null;
  failedDate: string | null;
  errorCode: string | null;
};
export interface ResearchDataRepository {
  recordSyncAttempt(source: string, exchange: string, result: SyncAttempt): void;
  getSyncAttempt(source: string, exchange: string): SyncAttempt | null;
  listResearchInstruments(): Array<{
    symbol: string;
    exchange: ResearchRange['exchange'];
    timeframes: ['1d'];
  }>;
  readResearchRange(query: ResearchRangeQuery): ResearchRange;
  commitResearchBatch(batch: ResearchBatch): void;
}
