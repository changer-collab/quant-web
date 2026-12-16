import type { ApiReportSummary } from '../api/reports';
import type { LanguageCode, UiCopy } from '../appData';
import { followLink, hrefFor, type ResearchLocation } from '../navigation';
import s from '../styles/backtest-history.module.css';

export function BacktestHistory({
  reports,
  navigate,
  ui,
  language,
}: {
  reports: ApiReportSummary[];
  navigate: (location: ResearchLocation) => void;
  ui: UiCopy;
  language: LanguageCode;
}) {
  return (
    <section className={s.panel}>
      <h3>{ui.backtestHistoryTitle}</h3>
      {reports.length === 0 ? (
        <p className={s.empty}>{ui.backtestHistoryEmpty}</p>
      ) : (
        <div className={s.list}>
          {reports.map((report) => {
            const target = { page: 'backtest', reportId: report.id } as const;
            return (
              <article className={s.item} key={report.id}>
                <div className={s.itemInfo}>
                  <div className={s.itemName}>{report.strategyName}</div>
                  <div className={s.itemMeta}>
                    <span>{report.symbol}</span>
                    <span>{report.timeframe}</span>
                    <time>{new Date(report.createdAt).toLocaleDateString(language)}</time>
                  </div>
                </div>
                <a
                  className={s.viewBtn}
                  href={hrefFor(target)}
                  onClick={(event) => followLink(event, () => navigate(target))}
                >
                  {ui.viewReport}
                </a>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
