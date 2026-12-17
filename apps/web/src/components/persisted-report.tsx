import type { ApiReportDetail } from '../api/reports';
import { hrefFor } from '../navigation';
import type { LanguageCode } from '../data/types';
import buttons from '../styles/buttons.module.css';
import { labels } from '../data/run-copy';
import s from '../styles/run.module.css';

type Point = { date: string; equity: number };
function EquityChart({
  equity,
  benchmark,
  language,
}: {
  equity: Point[];
  benchmark: Point[];
  language: LanguageCode;
}) {
  const c = labels(language);
  if (!equity?.length || !equity.every((p) => typeof p.equity === 'number' && p.date)) return null;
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
export function PersistedReport({
  report,
  language,
}: {
  report: ApiReportDetail;
  language: LanguageCode;
}) {
  const c = labels(language);
  const data = report.reportData ?? {};
  const metrics = (data.metrics ?? {}) as Record<string, unknown>;
  const input = data.runInput as Record<string, unknown> | undefined;
  const missing = input ? c.unavailable : c.missing;
  const ratio = (v: unknown) => (typeof v === 'number' ? (100 * v).toFixed(2) + '%' : missing);
  const runId = report.runId ?? (typeof data.runId === 'string' ? data.runId : undefined);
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
      </div>
      <div className={s.fields}>
        <div>
          {c.returns}{' '}
          <strong>{ratio(metrics.totalReturn ?? (!input ? report.totalReturn : null))}</strong>
        </div>
        <div>
          {c.fees} <strong>{String(metrics.totalFees ?? missing)}</strong>
        </div>
        <div>
          {c.winRate}{' '}
          <strong>
            {ratio(metrics.tradeWinRate ?? (!input ? (metrics.winRate ?? report.winRate) : null))}
          </strong>
        </div>
        <div>
          {c.benchmark} {String(input?.benchmark ?? '')}{' '}
          <strong>{ratio(metrics.benchmarkReturn)}</strong>
        </div>
      </div>
      {input && Array.isArray(data.equityCurve) && (
        <EquityChart
          equity={data.equityCurve}
          benchmark={Array.isArray(data.benchmarkCurve) ? data.benchmarkCurve : []}
          language={language}
        />
      )}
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
        .filter(([k]) => k !== 'runInput' && k !== 'runId' && k !== 'taskId' && k !== 'reportId')
        .map(([k, v]) => (
          <details key={k}>
            <summary>
              {k === 'equityCurve'
                ? c.curve
                : k === 'orders'
                  ? c.orders
                  : k === 'trades'
                    ? c.trades
                    : k}
            </summary>
            <pre>{v == null ? missing : JSON.stringify(v, null, 2)}</pre>
          </details>
        ))}
    </article>
  );
}
