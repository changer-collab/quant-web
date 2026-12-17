import { useState } from 'react';
import { fetchReport, type ApiReportSummary } from '../api/reports';
import { describeApiError } from '../api/error-copy';
import type { UiCopy } from '../appData';
import { useApi } from '../hooks/useApi';
import s from '../styles/experiment-table.module.css';

export function ExperimentTable({ reports, ui }: { reports: ApiReportSummary[]; ui: UiCopy }) {
  const [selected, setSelected] = useState<string[]>([]);
  const selectionKey = selected.join('|');
  const comparison = useApi(async (signal) => {
    const details = await Promise.all(selected.map((id) => fetchReport(id, signal)));
    const basis = details.map((report) => {
      const input = report.reportData?.runInput as Record<string, unknown> | undefined;
      if (input) {
        const basis = [
          input.timeframe,
          input.startDate,
          input.endDate,
          input.benchmark,
          report.reportData.engineVersion,
          report.reportData.executionRulesVersion,
        ];
        return basis.every(Boolean) &&
          typeof (report.reportData.metrics as Record<string, unknown>)?.totalReturn === 'number'
          ? JSON.stringify(basis)
          : undefined;
      }
      const overview = report.reportData?.overview as { benchmark?: string } | undefined;
      const metrics = report.reportData?.metricDefinitions;
      return report.timeframe &&
        report.startTime &&
        report.endTime &&
        overview?.benchmark &&
        metrics
        ? JSON.stringify([
            report.timeframe,
            report.startTime,
            report.endTime,
            overview.benchmark,
            metrics,
          ])
        : undefined;
    });
    const reason = basis.some((item) => !item)
      ? ui.release.incomplete
      : basis[0] !== basis[1]
        ? ui.release.different
        : undefined;
    return { details, reason };
  }, false, selectionKey);

  const result = comparison.data?.details.every((report) => selected.includes(report.id))
    ? comparison.data
    : undefined;
  return (
    <section className={s.panel}>
      <h3>{ui.experimentTableTitle}</h3>
      {reports.length < 2 ? (
        <p className={s.empty}>{ui.release.noComparison}</p>
      ) : (
        <>
          {reports.map((report) => (
            <label key={report.id}>
              <input
                type="checkbox"
                checked={selected.includes(report.id)}
                disabled={
                  comparison.loading || (selected.length === 2 && !selected.includes(report.id))
                }
                onChange={(event) =>
                  setSelected(
                    event.target.checked
                      ? [...selected, report.id]
                      : selected.filter((id) => id !== report.id)
                  )
                }
              />
              {report.strategyName} · {report.symbol} ·{' '}
              {new Date(report.createdAt).toLocaleDateString()}
            </label>
          ))}
          <button
            type="button"
            disabled={selected.length !== 2 || comparison.loading}
            onClick={comparison.reload}
          >
            {ui.experimentTableTitle}
          </button>
          {comparison.loading && !comparison.loaded ? (
            <p role="status">{ui.navigation.loading}</p>
          ) : (
            <>
              {comparison.error ? (
                <div role="alert">
                  <p>
                    {comparison.loaded ? `${ui.apiErrors.refreshFailed} ` : null}
                    {describeApiError(comparison.error, ui)}
                  </p>
                  <button type="button" onClick={() => void comparison.reload()}>
                    {ui.apiErrors.retry}
                  </button>
                </div>
              ) : null}
              {result?.reason ? (
                <p>{result.reason}</p>
              ) : (
                result && (
                  <table className={s.table}>
                    <thead>
                      <tr>
                        <th>{ui.release.symbol}</th>
                        <th>{ui.release.totalReturn}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.details.map((report) => (
                        <tr key={report.id}>
                          <td>{report.strategyName}</td>
                          <td>
                            {(
                              ((report.reportData.metrics as { totalReturn?: number })
                                ?.totalReturn ?? report.totalReturn) * 100
                            ).toFixed(2)}
                            %
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
