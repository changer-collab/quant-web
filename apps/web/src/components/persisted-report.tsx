import type { ApiReportDetail } from '../api/reports';
import { hrefFor } from '../navigation';
import type { LanguageCode } from '../data/types';
import { labels } from '../data/run-copy';
import s from '../styles/run.module.css';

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
        {report.strategyName} · {report.symbol} · {report.id}
      </h2>
      <div className={s.row}>
        {runId ? (
          <a href={hrefFor({ page: 'backtest', runId })}>
            {c.run} {runId}
          </a>
        ) : (
          c.missing
        )}
        <a href={hrefFor({ page: 'jobs', taskId: report.taskId })}>
          {c.task} {report.taskId}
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
        .filter(([k]) => k !== 'runInput')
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
