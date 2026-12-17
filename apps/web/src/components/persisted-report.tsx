import type { ApiReportDetail } from '../api/reports';
import { hrefFor } from '../navigation';
import type { LanguageCode } from '../data/types';
import buttons from '../styles/buttons.module.css';
import { labels } from '../data/run-copy';
import s from '../styles/run.module.css';

type Point = { date: string; equity: number };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function firstNumber(...values: unknown[]): number | null {
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
  }
  return null;
}

function normalizePoints(value: unknown): Point[] {
  if (!Array.isArray(value)) return [];
  const points: Point[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const date = typeof item.date === 'string' ? item.date.trim() : '';
    const equity = item.equity;
    if (!date || typeof equity !== 'number' || !Number.isFinite(equity)) continue;
    points.push({ date, equity });
  }
  return points;
}

function EquityChart({
  equity: equityInput,
  benchmark: benchmarkInput,
  language,
}: {
  equity: unknown;
  benchmark: unknown;
  language: LanguageCode;
}) {
  const c = labels(language);
  const equity = normalizePoints(equityInput);
  if (!equity.length) return null;
  const benchmark = normalizePoints(benchmarkInput);
  const points = [...equity, ...benchmark].map((p) => p.equity);
  const min = Math.min(...points),
    max = Math.max(...points);
  const path = (series: Point[]) =>
    series
      .map(({ equity }, i) =>
        [
          8 + (784 * i) / Math.max(1, series.length - 1),
          max === min ? 95 : 180 - (170 * (equity - min)) / (max - min),
        ].join(',')
      )
      .join(' ');
  return (
    <figure>
      <figcaption className={s.row}>
        <strong className={s.chartLegend}>{c.curve}</strong>
        {benchmark.length > 0 && <span className={s.chartBenchmark}>{c.benchmark}</span>}{' '}
        {min.toLocaleString(language)} – {max.toLocaleString(language)}
      </figcaption>
      <svg viewBox="0 0 800 190" role="img" aria-label={c.curve}>
        <polyline
          className={s.benchmarkLine}
          points={path(benchmark)}
          strokeWidth="2"
          fill="none"
        />
        <polyline className={s.equityLine} points={path(equity)} strokeWidth="2.5" fill="none" />
      </svg>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        <span>{equity[0].date}</span>
        <span>{equity[equity.length - 1].date}</span>
      </div>
    </figure>
  );
}

const renderedDetailKeys = new Set([
  'runInput',
  'runId',
  'taskId',
  'reportId',
  'orders',
  'trades',
  'equityCurve',
  'benchmarkCurve',
]);

export function PersistedReport({
  report,
  language,
}: {
  report: ApiReportDetail;
  language: LanguageCode;
}) {
  const c = labels(language);
  const data = isRecord(report.reportData) ? report.reportData : {};
  const metrics = isRecord(data.metrics) ? data.metrics : {};
  const tradeStats = isRecord(data.tradeStats) ? data.tradeStats : {};
  const input = isRecord(data.runInput) ? data.runInput : undefined;
  const missing = input ? c.unavailable : c.missing;
  const ratio = (value: unknown) =>
    typeof value === 'number' && Number.isFinite(value)
      ? (100 * value).toFixed(2) + '%'
      : missing;
  const numeric = (value: unknown) =>
    typeof value === 'number' && Number.isFinite(value) ? String(value) : missing;
  const legacy = (value: unknown) => (input ? undefined : value);
  const totalReturn = firstNumber(metrics.totalReturn, legacy(report.totalReturn));
  const annualizedReturn = firstNumber(metrics.annualizedReturn, legacy(report.annualizedReturn));
  const benchmarkReturn = firstNumber(metrics.benchmarkReturn);
  const maxDrawdown = firstNumber(metrics.maxDrawdown, legacy(report.maxDrawdown));
  const totalFees = firstNumber(metrics.totalFees);
  const totalTrades = firstNumber(
    metrics.totalTrades,
    tradeStats.totalTrades,
    legacy(report.totalTrades)
  );
  const winRate = firstNumber(
    metrics.tradeWinRate,
    metrics.winRate,
    tradeStats.winRate,
    legacy(report.winRate)
  );
  const runId = report.runId ?? (typeof data.runId === 'string' ? data.runId : undefined);
  const strategyName = typeof report.strategyName === 'string' ? report.strategyName.trim() : '';
  const runInputStrategyId = typeof input?.strategyId === 'string' ? input.strategyId.trim() : '';
  const fallbackStrategyId = /^[a-z][a-z0-9_]*$/.test(strategyName) ? strategyName : '';
  const strategyId = runInputStrategyId || fallbackStrategyId || undefined;

  const textValue = (value: unknown) => {
    if (typeof value === 'string') return value.trim() ? value : c.fieldMissing;
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    return c.fieldMissing;
  };
  const numberValue = (value: unknown) =>
    typeof value === 'number' && Number.isFinite(value) ? String(value) : c.fieldMissing;

  const orders = data.orders;
  const trades = data.trades;

  return (
    <article className={s.panel}>
      <h2>
        {c.report} · {report.strategyName} · {report.symbol}
      </h2>
      <div className={s.row}>
        {runId ? (
          <a className={buttons.secondaryAction} href={hrefFor({ page: 'backtest', runId })}>
            {c.run}
          </a>
        ) : (
          c.missing
        )}
        <a
          className={buttons.secondaryAction}
          href={hrefFor({ page: 'jobs', taskId: report.taskId })}
        >
          {c.task}
        </a>
        {strategyId && (
          <a
            className={buttons.secondaryAction}
            href={hrefFor({ page: 'research', strategyId })}
          >
            {c.researchStrategy}
          </a>
        )}
      </div>
      <div className={s.fields}>
        <div>
          <span>{c.returns}</span> <strong>{ratio(totalReturn)}</strong>
        </div>
        <div>
          <span>{c.annualizedReturn}</span> <strong>{ratio(annualizedReturn)}</strong>
        </div>
        <div>
          <span>{c.benchmarkReturn}</span> <strong>{ratio(benchmarkReturn)}</strong>
        </div>
        <div>
          <span>{c.maxDrawdown}</span> <strong>{ratio(maxDrawdown)}</strong>
        </div>
        <div>
          <span>{c.totalTrades}</span> <strong>{numeric(totalTrades)}</strong>
        </div>
        <div>
          <span>{c.fees}</span> <strong>{numeric(totalFees)}</strong>
        </div>
        <div>
          <span>{c.winRate}</span> <strong>{ratio(winRate)}</strong>
        </div>
      </div>
      {input && (
        <EquityChart
          equity={data.equityCurve}
          benchmark={data.benchmarkCurve}
          language={language}
        />
      )}
      <section className={s.detailSection}>
        <h3>{c.orders}</h3>
        {Array.isArray(orders) ? (
          orders.length === 0 ? (
            <p className={s.detailEmpty}>{c.noOrders}</p>
          ) : (
            <div className={s.tableScroll} data-table-scroll="true">
              <table className={s.detailTable} aria-label={c.orders}>
                <thead>
                  <tr>
                    <th scope="col">{c.orderId}</th>
                    <th scope="col">{c.submittedDate}</th>
                    <th scope="col">{c.attemptDate}</th>
                    <th scope="col">{c.side}</th>
                    <th scope="col">{c.quantity}</th>
                    <th scope="col">{c.filledQty}</th>
                    <th scope="col">{c.status}</th>
                    <th scope="col">{c.reason}</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((value, index) => {
                    const row = isRecord(value) ? value : {};
                    const rowKey =
                      typeof row.id === 'string' && row.id ? `${row.id}-${index}` : String(index);
                    return (
                      <tr key={rowKey}>
                        <td>{textValue(row.id)}</td>
                        <td>{textValue(row.submittedDate)}</td>
                        <td>{textValue(row.attemptDate)}</td>
                        <td>{textValue(row.side)}</td>
                        <td>{numberValue(row.quantity)}</td>
                        <td>{numberValue(row.filledQty)}</td>
                        <td>{textValue(row.status)}</td>
                        <td>{textValue(row.reason)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : (
          <p className={s.detailEmpty}>{c.detailUnavailable}</p>
        )}
      </section>
      <section className={s.detailSection}>
        <h3>{c.trades}</h3>
        {Array.isArray(trades) ? (
          trades.length === 0 ? (
            <p className={s.detailEmpty}>{c.noTrades}</p>
          ) : (
            <div className={s.tableScroll} data-table-scroll="true">
              <table className={s.detailTable} aria-label={c.trades}>
                <thead>
                  <tr>
                    <th scope="col">{c.date}</th>
                    <th scope="col">{c.side}</th>
                    <th scope="col">{c.price}</th>
                    <th scope="col">{c.tradeQuantity}</th>
                    <th scope="col">{c.commission}</th>
                    <th scope="col">{c.stampTax}</th>
                    <th scope="col">{c.totalFees}</th>
                    <th scope="col">{c.relatedOrderId}</th>
                  </tr>
                </thead>
                <tbody>
                  {trades.map((value, index) => {
                    const row = isRecord(value) ? value : {};
                    const rowKey =
                      typeof row.id === 'string' && row.id ? `${row.id}-${index}` : String(index);
                    return (
                      <tr key={rowKey}>
                        <td>{textValue(row.date)}</td>
                        <td>{textValue(row.side)}</td>
                        <td>{numberValue(row.price)}</td>
                        <td>{numberValue(row.quantity)}</td>
                        <td>{numberValue(row.commission)}</td>
                        <td>{numberValue(row.stampTax)}</td>
                        <td>{numberValue(row.totalFees)}</td>
                        <td>{textValue(row.orderId)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : (
          <p className={s.detailEmpty}>{c.detailUnavailable}</p>
        )}
      </section>
      <h3>{c.params}</h3>
      <div className={s.fields}>
        {Object.entries(input ?? {}).map(([k, v]) => (
          <div key={k}>
            {Object.hasOwn(c, k) ? c[k as keyof typeof c] : k}
            <br />
            <strong>
              {v == null ? missing : typeof v === 'object' ? JSON.stringify(v) : String(v)}
            </strong>
          </div>
        ))}
      </div>
      {!input && <p>{c.missing}</p>}
      {Object.entries(data)
        .filter(([k]) => !renderedDetailKeys.has(k))
        .map(([k, v]) => (
          <details key={k}>
            <summary>{k}</summary>
            <pre>{v == null ? missing : JSON.stringify(v, null, 2)}</pre>
          </details>
        ))}
    </article>
  );
}
