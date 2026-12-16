export const session = {
  symbol: '600519.SH',
  date: '2026-03-02',
  status: 'trading',
  bar: { open: 100, high: 105, low: 98, close: 102, volumeShares: 120000, turnoverYuan: 12120000 },
  previousClose: 100,
  upperLimit: 110,
  lowerLimit: 90,
  lotSize: 100,
  priceTick: 0.01,
  corporateAction: 'none',
  evidenceRef: 'aistock:fixture:600519.SH:2026-03-02:1',
} as const;
export const daily = {
  exchange: 'SSE',
  date: session.date,
  priceBasis: 'raw',
  units: { volume: 'shares', turnover: 'yuan' },
  sessions: [session],
  benchmark: {
    symbol: '000300.SH',
    date: session.date,
    close: 4100,
    evidenceRef: 'aistock:fixture:000300.SH:2026-03-02:1',
  },
};
