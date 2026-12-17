import { useRef, useState } from 'react';
import {
  fetchInstruments,
  fetchResearchCoverage,
  fetchRuns,
  fetchRunPreview,
  preflightRun,
  type PreparedRun,
  type ResearchCoverageStatus,
} from '../api/runs';
import { fetchStrategyConfig, saveStrategyConfig } from '../api/strategies-config';
import { ApiError } from '../api/client';
import { fetchPreview } from '../api/preview';
import { useApi } from '../hooks/useApi';
import { useBacktestRun } from '../hooks/useBacktestRun';
import type { StrategyRow, LanguageCode, UiCopy, PreviewResponse } from '../data/types';
import { hrefFor, type ResearchLocation } from '../navigation';
import buttons from '../styles/buttons.module.css';
import { labels } from '../data/run-copy';
import { PersistedReport } from './persisted-report';
import { fetchReport } from '../api/reports';
import { KlineChart } from './kline-chart';
import s from '../styles/run.module.css';

type Props = {
  language: LanguageCode;
  runId?: string;
  strategyId?: string;
  navigate: (target: ResearchLocation) => void;
};

export function RunHistory({
  language,
  strategyId,
}: {
  language: LanguageCode;
  strategyId?: string;
}) {
  const c = labels(language);
  const history = useApi((signal) => fetchRuns({ strategyId }, signal));
  return (
    <section className={s.panel}>
      <h3>{c.history}</h3>
      {history.loading ? (
        c.loading
      ) : history.error ? (
        <button onClick={history.reload}>
          {c.failed} · {c.retry}
        </button>
      ) : !history.data?.length ? (
        '—'
      ) : (
        history.data.map((r) => (
          <div className={s.row} key={r.runId}>
            <span>
              {r.strategyId} · {new Date(r.submittedAt).toLocaleString(language)}
            </span>
            <strong>{r.status}</strong>
            <a
              className={buttons.secondaryAction}
              href={hrefFor({ page: 'backtest', runId: r.runId })}
            >
              {c.run}
            </a>
            <a
              className={buttons.secondaryAction}
              href={hrefFor({ page: 'jobs', taskId: r.taskId })}
            >
              {c.task}
            </a>
            {r.reportId && (
              <a
                className={buttons.secondaryAction}
                href={hrefFor({ page: 'backtest', reportId: r.reportId })}
              >
                {c.report}
              </a>
            )}
          </div>
        ))
      )}
    </section>
  );
}

function CompletedReport({ id, language }: { id: string; language: LanguageCode }) {
  const report = useApi((signal) => fetchReport(id, signal));
  const c = labels(language);
  if (report.error)
    return (
      <button onClick={report.reload}>
        {c.failed} · {c.retry}
      </button>
    );
  return report.data ? (
    <details>
      <summary>{c.report}</summary>
      <PersistedReport language={language} report={report.data} />
    </details>
  ) : (
    <p>{c.loading}</p>
  );
}
export function RunStatus({
  controller,
  language,
  taskId,
}: {
  controller: ReturnType<typeof useBacktestRun>;
  language: LanguageCode;
  taskId?: string;
}) {
  const { run, busy, error, progress, submit, refresh } = controller;
  const c = labels(language);
  return (
    <section className={s.panel}>
      {error && (
        <p role="alert">
          {error} <button onClick={refresh}>{c.retry}</button>
        </p>
      )}
      {!run ? (
        busy && c.loading
      ) : (
        <>
          <div className={s.row}>
            <a
              className={buttons.secondaryAction}
              href={hrefFor({ page: 'backtest', runId: run.runId })}
            >
              {c.run}
            </a>
            <strong>{run.status}</strong>
            {busy && (progress == null ? c.running : progress + '%')}
            {run.reportId && (
              <a
                className={buttons.secondaryAction}
                href={hrefFor({ page: 'backtest', reportId: run.reportId })}
              >
                {c.report}
              </a>
            )}
            {run.status === 'failed' &&
              run.retryable === true &&
              (!taskId || taskId === run.taskId) && (
                <button disabled={busy} onClick={() => submit()}>
                  {c.retry}
                </button>
              )}
          </div>
          {run.reportId && (
            <CompletedReport key={run.reportId} id={run.reportId} language={language} />
          )}
          {run.error && <p role="alert">{run.error}</p>}
          {(run.attempts?.length ? run.attempts : [run]).map((a, index, attempts) => (
            <p key={a.taskId}>
              <a
                className={buttons.secondaryAction}
                href={hrefFor({ page: 'jobs', taskId: a.taskId })}
              >
                {attempts.length === 1
                  ? c.task
                  : `${c.task} · ${c.attempt.replace('{number}', String(index + 1))}`}
              </a>{' '}
              · {a.taskId === run.taskId ? run.status : a.status}
            </p>
          ))}
          <details>
            <summary>{c.params}</summary>
            <pre>{JSON.stringify(run.runInput, null, 2)}</pre>
          </details>
        </>
      )}
    </section>
  );
}
export function RunPage({ runId, language, navigate, taskId }: Props & { taskId?: string }) {
  const controller = useBacktestRun(runId, undefined, (id) =>
    navigate({ page: 'backtest', runId: id })
  );
  return <RunStatus controller={controller} language={language} taskId={taskId} />;
}

const defaults = {
  symbol: '',
  benchmark: '000300.SH',
  startDate: '',
  endDate: '',
  initialCash: 100000,
  commissionRate: 0.0003,
  minCommission: 5,
  stampTaxRate: 0.0005,
  slippageRate: 0,
  participationRate: 0.1,
};
export function RunWorkspace({
  strategy,
  language,
  runId,
  navigate,
  ui,
}: Props & { strategy: StrategyRow; ui: UiCopy }) {
  const strategyId = strategy.id;
  const c = labels(language);
  const controller = useBacktestRun(runId, strategyId, (id) =>
    navigate({ page: 'workspace', strategyId, runId: id })
  );
  const instruments = useApi((signal) => fetchInstruments(signal));
  const hash = useRef<string | undefined>(undefined);
  const config = useApi(async (signal) => {
    const record = await fetchStrategyConfig(strategyId, signal);
    if (!record) throw Error(c.failed);
    hash.current = record.persisted ? record.configSnapshot.hash : undefined;
    return record.configSnapshot.params;
  });
  const [params, setParams] = useState<Record<string, number>>({});
  const [draft, setDraft] = useState(defaults);
  const [prepared, setPrepared] = useState<PreparedRun>();
  const [preview, setPreview] = useState<PreviewResponse>();
  const [coverage, setCoverage] = useState<ResearchCoverageStatus>();
  const [error, setError] = useState('');
  const coverageLabels: Record<ResearchCoverageStatus, string> = {
    covered: ui.release.covered,
    incomplete: ui.release.incompleteCoverage,
    unavailable: ui.release.unavailable,
  };
  const [checking, setChecking] = useState(false);
  const version = useRef(0);
  function invalidate() {
    version.current++;
    setPrepared(undefined);
    setPreview(undefined);
    setCoverage(undefined);
    setError('');
  }
  async function check(formal: boolean) {
    invalidate();
    const request = version.current;
    setChecking(true);
    const values = { ...config.data, ...params };
    try {
      if (!formal) {
        const data = await fetchPreview(strategyId, {
          symbol: draft.symbol,
          timeframe: '1d',
          preview_params: values,
        });
        if (request === version.current) setPreview(data);
        return;
      }
      const saved = await saveStrategyConfig(
        strategyId,
        strategy.category ?? 'non_factor',
        strategy.subcategory,
        values,
        hash.current
      );
      if (!saved.saved || !saved.configSnapshot.hash) throw Error(c.save);
      hash.current = saved.configSnapshot.hash;
      if (request !== version.current) return;
      const { symbol, benchmark, startDate: start, endDate: end } = draft;
      const result = await fetchResearchCoverage({ symbol, benchmark, start, end });
      if (request !== version.current) return;
      setCoverage(result.status);
      const input = await preflightRun({ ...draft, strategyId, configHash: hash.current });
      if (request !== version.current) return;
      const data = await fetchRunPreview(input.runInputId);
      if (request === version.current) {
        setPrepared(input);
        setPreview(data);
      }
    } catch (e) {
      if (request === version.current)
        setError(
          e instanceof ApiError
            ? e.body?.issues?.map((i) => [i.date, i.code, i.message].join(' ')).join(', ') ||
                e.body?.message ||
                e.body?.code ||
                e.message
            : String(e)
        );
    } finally {
      setChecking(false);
    }
  }
  return (
    <>
      <section className={s.panel}>
        <div className={s.row}>
          <h2>{strategy.name} · 1d</h2>
          <a className={buttons.secondaryAction} href={hrefFor({ page: 'research', strategyId })}>
            {c.research}
          </a>
        </div>
        {!strategy.capability?.canDiagnose && <p>{c.diagnostics}</p>}
        {config.error || instruments.error ? (
          <button
            onClick={() => {
              void config.reload();
              void instruments.reload();
            }}
          >
            {c.failed} · {c.retry}
          </button>
        ) : config.loading || instruments.loading ? (
          c.loading
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void check(true);
            }}
          >
            <div className={s.fields}>
              {strategy.params?.map((p) => (
                <label key={p.name}>
                  {p.label || p.name}
                  <input
                    required
                    type="number"
                    value={params[p.name] ?? Number(config.data?.[p.name] ?? p.default)}
                    onChange={(e) => {
                      invalidate();
                      setParams({ ...params, [p.name]: Number(e.target.value) });
                    }}
                  />
                </label>
              ))}
              {(Object.keys(defaults) as (keyof typeof defaults)[]).map((k) => (
                <label key={k}>
                  {c[k]}
                  {k === 'symbol' ? (
                    <select
                      required
                      value={draft.symbol}
                      onChange={(e) => {
                        invalidate();
                        setDraft({ ...draft, symbol: e.target.value });
                      }}
                    >
                      <option value="">—</option>
                      {instruments.data
                        ?.filter(
                          (i) =>
                            i.timeframes.includes('1d') &&
                            strategy.capability?.timeframes.includes('1d') !== false
                        )
                        .map((i) => (
                          <option key={i.symbol}>{i.symbol}</option>
                        ))}
                    </select>
                  ) : (
                    <input
                      required
                      type={k.endsWith('Date') ? 'date' : k === 'benchmark' ? 'text' : 'number'}
                      step="any"
                      value={draft[k]}
                      onChange={(e) => {
                        invalidate();
                        setDraft({
                          ...draft,
                          [k]:
                            typeof defaults[k] === 'number'
                              ? Number(e.target.value)
                              : e.target.value,
                        });
                      }}
                    />
                  )}
                </label>
              ))}
            </div>
            <div className={s.row}>
              <button
                type="button"
                disabled={checking || !draft.symbol}
                onClick={() => check(false)}
              >
                {c.draft}
              </button>
              <button disabled={checking}>{checking ? c.loading : c.preflight}</button>
              <button
                type="button"
                disabled={!prepared || controller.busy}
                onClick={() => prepared && controller.submit(prepared.runInputId)}
              >
                {c.start}
              </button>
              {coverage && coverageLabels[coverage]}
            </div>
          </form>
        )}
        {error && <p role="alert">{error}</p>}
        {preview && (
          <>
            <p>
              {prepared
                ? c.snapshot +
                  ' ' +
                  prepared.snapshotId +
                  ' · ' +
                  prepared.startDate +
                  ' — ' +
                  prepared.endDate +
                  ' · ' +
                  c.warmup +
                  ' ' +
                  prepared.warmupStartDate
                : c.draft}
            </p>
            <KlineChart ui={ui} language={language} previewData={preview} />
          </>
        )}
      </section>
      {(runId || controller.error) && <RunStatus controller={controller} language={language} />}
      <RunHistory
        key={controller.run?.taskId + String(controller.run?.status)}
        strategyId={strategyId}
        language={language}
      />
    </>
  );
}
