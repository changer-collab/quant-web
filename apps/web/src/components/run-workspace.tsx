import { useEffect, useRef, useState } from 'react';
import {
  fetchInstruments,
  fetchResearchCoverage,
  fetchRuns,
  fetchRunPreview,
  preflightRun,
  type PreparedRun,
  type ResearchCoverage,
  type ResearchCoverageQuery,
  type ResearchCoverageStatus,
  type RunDraft,
} from '../api/runs';
import {
  fetchStrategyConfig,
  saveStrategyConfig,
  getConfigConflict,
  type PersistedConfigResponse,
} from '../api/strategies-config';
import { ApiError } from '../api/client';
import { describeApiError } from '../api/error-copy';
import { fetchPreview } from '../api/preview';
import { useApi } from '../hooks/useApi';
import { useBacktestRun } from '../hooks/useBacktestRun';
import { getUiCopy } from '../appData';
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
  const ui = getUiCopy(language);
  const history = useApi((signal) => fetchRuns({ strategyId }, signal));
  return (
    <section className={s.panel}>
      <h3>{c.history}</h3>
      {history.loading && !history.loaded ? (
        <p role="status">{c.loading}</p>
      ) : history.error && !history.loaded ? (
        <div role="alert">
          <p>{describeApiError(history.error, ui)}</p>
          <button type="button" onClick={() => void history.reload()}>
            {ui.apiErrors.retry}
          </button>
        </div>
      ) : !history.data?.length ? (
        '—'
      ) : (
        <>
          {history.loading ? <p role="status">{c.loading}</p> : null}
          {history.error ? (
            <div role="alert">
              <p>
                {ui.apiErrors.refreshFailed} {describeApiError(history.error, ui)}
              </p>
              <button type="button" onClick={() => void history.reload()}>
                {ui.apiErrors.retry}
              </button>
            </div>
          ) : null}
          {history.data.map((r) => (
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
          ))}
        </>
      )}
    </section>
  );
}

function CompletedReport({ id, language }: { id: string; language: LanguageCode }) {
  const report = useApi((signal) => fetchReport(id, signal));
  const c = labels(language);
  const ui = getUiCopy(language);
  if (report.error)
    return (
      <div role="alert">
        <p>{describeApiError(report.error, ui)}</p>
        <button type="button" onClick={() => void report.reload()}>
          {ui.apiErrors.retry}
        </button>
      </div>
    );
  return report.data ? (
    <details>
      <summary>{c.report}</summary>
      <PersistedReport language={language} report={report.data} />
    </details>
  ) : (
    <p role="status">{c.loading}</p>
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
  const {
    run,
    busy,
    error,
    runError,
    taskError,
    progress,
    loading,
    taskLoading,
    submit,
    retrySubmit,
    reloadRun,
    reloadTask,
  } = controller;
  const c = labels(language);
  const ui = getUiCopy(language);
  return (
    <section className={s.panel}>
      {error && (
        <div role="alert">
          <p>{describeApiError(error, ui)}</p>
          <button type="button" onClick={retrySubmit}>
            {c.retry}
          </button>
        </div>
      )}
      {runError && (
        <div role="alert">
          <p>{describeApiError(runError, ui)}</p>
          <button type="button" onClick={reloadRun}>
            {c.retry}
          </button>
        </div>
      )}
      {!run ? (
        !runError && !error && (loading || busy) ? (
          <p role="status">{c.loading}</p>
        ) : null
      ) : (
        <>
          <div className={s.row}>
            <strong>{run.status}</strong>
            {busy && (progress == null ? c.running : progress + '%')}
            {run.status === 'completed' && run.reportId ? (
              <a
                className={`${buttons.primaryAction} ${s.primaryLink}`}
                href={hrefFor({ page: 'backtest', reportId: run.reportId })}
              >
                {c.viewReport}
              </a>
            ) : run.reportId ? (
              <a
                className={buttons.secondaryAction}
                href={hrefFor({ page: 'backtest', reportId: run.reportId })}
              >
                {c.report}
              </a>
            ) : null}
            <a
              className={buttons.secondaryAction}
              href={hrefFor({ page: 'backtest', runId: run.runId })}
            >
              {c.run}
            </a>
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
          {taskLoading && <p role="status">{c.loading}</p>}
          {taskError && (
            <div role="alert">
              <p>{describeApiError(taskError, ui)}</p>
              <button type="button" disabled={taskLoading} onClick={reloadTask}>
                {c.retry}
              </button>
            </div>
          )}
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

type SavedConfig = {
  persisted: boolean;
  hash?: string;
  params: Record<string, unknown>;
};

type ConfigLoadState =
  | { status: 'loading' }
  | { status: 'ready'; record: PersistedConfigResponse }
  | { status: 'error'; error: unknown };

type SaveState =
  | { status: 'idle' }
  | { status: 'saving' }
  | { status: 'saved' }
  | { status: 'reloaded' }
  | { status: 'conflict'; error: unknown }
  | { status: 'error'; error: unknown };

type PreflightState =
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'ready' }
  | { status: 'failed'; error: unknown };

type CoverageState =
  | { status: 'idle' }
  | { status: 'loading'; query: ResearchCoverageQuery }
  | { status: 'ready'; data: ResearchCoverage; query: ResearchCoverageQuery }
  | { status: 'error'; error: unknown; query: ResearchCoverageQuery };

type PreviewState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; data: PreviewResponse }
  | { status: 'error'; error: unknown };

type LatestConfigState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; error: unknown };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function deriveSavedConfig(record: PersistedConfigResponse): SavedConfig {
  const snapshot = record.configSnapshot;
  const hash = snapshot?.hash;
  const persisted = record.persisted === true && typeof hash === 'string' && hash.length > 0;
  return {
    persisted,
    hash: persisted ? hash : undefined,
    params: isRecord(snapshot?.params) ? snapshot.params : {},
  };
}

function formatIssues(error: ApiError): string | undefined {
  const issues = error.body?.issues;
  if (!Array.isArray(issues) || issues.length === 0) return undefined;
  return issues
    .map((issue) => [issue.date, issue.code, issue.message].filter(Boolean).join(' '))
    .join('; ');
}

function errorMessage(error: unknown, ui: UiCopy, fallback: string): string {
  const classified = describeApiError(error, ui) || fallback;
  if (error instanceof ApiError) {
    const issues = formatIssues(error);
    if (issues) return formatDetail(classified, issues);
  }
  return classified;
}

function formatDetail(prefix: string, detail: string): string {
  const trimmed = detail.trim();
  if (!trimmed || trimmed === prefix) return prefix;
  const separator = /[。.!！?？:]$/.test(prefix) ? ' ' : ': ';
  return `${prefix}${separator}${trimmed}`;
}

function preflightErrorMessage(error: unknown, ui: UiCopy, fallback: string): string {
  if (error instanceof ApiError) {
    const issues = formatIssues(error);
    if (issues) return issues;
  }
  return errorMessage(error, ui, fallback);
}

function isPreflightConfigConflict(error: unknown): boolean {
  return (
    error instanceof ApiError && error.status === 409 && error.body?.code === 'CONFIG_HASH_CONFLICT'
  );
}

function effectiveParams(
  strategy: StrategyRow,
  overrides: Record<string, number>,
  saved?: Record<string, unknown>
): Record<string, unknown> {
  const result: Record<string, unknown> = { ...(saved ?? {}) };
  for (const param of strategy.params ?? []) {
    if (Object.prototype.hasOwnProperty.call(overrides, param.name)) {
      result[param.name] = overrides[param.name];
    } else if (result[param.name] === undefined) {
      result[param.name] = param.default;
    }
  }
  return result;
}

function fillDefaults(
  strategy: StrategyRow,
  params: Record<string, unknown>
): Record<string, unknown> {
  const result = { ...params };
  for (const param of strategy.params ?? []) {
    if (result[param.name] === undefined) result[param.name] = param.default;
  }
  return result;
}

function sameParams(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    const left = a[key];
    const right = b[key];
    if (left === right) continue;
    if (left === undefined || right === undefined) return false;
    if (typeof left === 'number' || typeof right === 'number') {
      const ln = typeof left === 'number' ? left : Number(left);
      const rn = typeof right === 'number' ? right : Number(right);
      if (Number.isFinite(ln) && Number.isFinite(rn)) {
        if (ln !== rn) return false;
        continue;
      }
    }
    if (JSON.stringify(left) !== JSON.stringify(right)) return false;
  }
  return true;
}

function paramInputValue(
  param: { name: string; default: number | string | boolean },
  overrides: Record<string, number>,
  saved?: Record<string, unknown>
): number {
  const override = overrides[param.name];
  if (override !== undefined) return override;
  const fallback = typeof param.default === 'number' ? param.default : Number(param.default);
  const savedValue = saved?.[param.name];
  const numeric = savedValue === undefined ? fallback : Number(savedValue);
  return Number.isFinite(numeric) ? numeric : Number.isFinite(fallback) ? fallback : 0;
}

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
  const copyRef = useRef(c);
  copyRef.current = c;

  const [configState, setConfigState] = useState<ConfigLoadState>({ status: 'loading' });
  const [configReloadKey, setConfigReloadKey] = useState(0);
  const [savedConfig, setSavedConfig] = useState<SavedConfig | null>(null);
  const [params, setParams] = useState<Record<string, number>>({});
  const [draft, setDraft] = useState(defaults);
  const [saveState, setSaveState] = useState<SaveState>({ status: 'idle' });
  const [reloadedFor, setReloadedFor] = useState<'save' | 'preflight' | null>(null);
  const [latestState, setLatestState] = useState<LatestConfigState>({ status: 'idle' });
  const [prepared, setPrepared] = useState<PreparedRun | null>(null);
  const [preflightState, setPreflightState] = useState<PreflightState>({ status: 'idle' });
  const [preflightConflict, setPreflightConflict] = useState<unknown | null>(null);
  const [coverageState, setCoverageState] = useState<CoverageState>({ status: 'idle' });
  const [formalChart, setFormalChart] = useState<PreviewState>({ status: 'idle' });
  const [draftChart, setDraftChart] = useState<PreviewState>({ status: 'idle' });

  const configSeq = useRef(0);
  const configController = useRef<AbortController | null>(null);
  const version = useRef(0);
  const coverageSeq = useRef(0);
  const chartSeq = useRef(0);
  const draftSeq = useRef(0);
  const saveSeq = useRef(0);
  const latestSeq = useRef(0);
  const paramsRevision = useRef(0);
  const coverageController = useRef<AbortController | null>(null);
  const chartController = useRef<AbortController | null>(null);
  const draftController = useRef<AbortController | null>(null);
  const latestController = useRef<AbortController | null>(null);

  useEffect(() => {
    const seq = ++configSeq.current;
    configController.current?.abort();
    const controller = new AbortController();
    configController.current = controller;
    setConfigState({ status: 'loading' });
    void (async () => {
      try {
        const record = await fetchStrategyConfig(strategyId, controller.signal, {
          throwOnError: true,
        });
        if (seq !== configSeq.current) return;
        if (!record) throw new Error(copyRef.current.failed);
        setSavedConfig(deriveSavedConfig(record));
        setParams({});
        setConfigState({ status: 'ready', record });
      } catch (error) {
        if (seq !== configSeq.current) return;
        setConfigState({ status: 'error', error });
      }
    })();
    return () => {
      configSeq.current += 1;
      configController.current?.abort();
    };
  }, [strategyId, configReloadKey]);

  useEffect(() => {
    return () => {
      version.current += 1;
      coverageSeq.current += 1;
      chartSeq.current += 1;
      draftSeq.current += 1;
      latestSeq.current += 1;
      saveSeq.current += 1;
      coverageController.current?.abort();
      chartController.current?.abort();
      draftController.current?.abort();
      latestController.current?.abort();
      coverageController.current = null;
      chartController.current = null;
      draftController.current = null;
      latestController.current = null;
    };
  }, []);

  const effective = effectiveParams(strategy, params, savedConfig?.params);
  const normalizedSaved = fillDefaults(strategy, savedConfig?.params ?? {});
  const needsSave =
    !savedConfig?.persisted || !savedConfig.hash || !sameParams(effective, normalizedSaved);
  const coverageLabels: Record<ResearchCoverageStatus, string> = {
    covered: ui.release.covered,
    incomplete: ui.release.incompleteCoverage,
    unavailable: ui.release.unavailable,
  };

  function abortCoverage() {
    coverageSeq.current += 1;
    coverageController.current?.abort();
    coverageController.current = null;
  }

  function abortFormalChart() {
    chartSeq.current += 1;
    chartController.current?.abort();
    chartController.current = null;
  }

  function abortDraft() {
    draftSeq.current += 1;
    draftController.current?.abort();
    draftController.current = null;
  }

  function cancelLatest() {
    latestSeq.current += 1;
    latestController.current?.abort();
    latestController.current = null;
    setLatestState((prev) => (prev.status === 'idle' ? prev : { status: 'idle' }));
  }

  function clearDraftChart() {
    abortDraft();
    setDraftChart({ status: 'idle' });
  }

  function resetPreflightStages() {
    controller.invalidatePreparedSubmit();
    version.current += 1;
    abortCoverage();
    abortFormalChart();
    setPrepared(null);
    setPreflightState({ status: 'idle' });
    setCoverageState({ status: 'idle' });
    setFormalChart({ status: 'idle' });
  }

  function invalidateRunState() {
    resetPreflightStages();
    clearDraftChart();
    cancelLatest();
  }

  function resetSaveStateAfterInputChange() {
    setSaveState((prev) =>
      prev.status === 'idle' || prev.status === 'saving' || prev.status === 'conflict'
        ? prev
        : { status: 'idle' }
    );
  }

  function markInputsChanged() {
    invalidateRunState();
    resetSaveStateAfterInputChange();
  }

  async function runCoverage(query: ResearchCoverageQuery, requestVersion: number) {
    const seq = ++coverageSeq.current;
    coverageController.current?.abort();
    const controller = new AbortController();
    coverageController.current = controller;
    setCoverageState({ status: 'loading', query });
    try {
      const data = await fetchResearchCoverage(query, controller.signal);
      if (coverageController.current === controller) coverageController.current = null;
      if (seq !== coverageSeq.current || requestVersion !== version.current) return;
      setCoverageState({ status: 'ready', data, query });
    } catch (error) {
      if (coverageController.current === controller) coverageController.current = null;
      if (seq !== coverageSeq.current || requestVersion !== version.current) return;
      setCoverageState({ status: 'error', error, query });
    }
  }

  function retryCoverage() {
    if (coverageState.status !== 'error') return;
    void runCoverage(coverageState.query, version.current);
  }

  async function loadFormalChart(runInputId: string, requestVersion: number) {
    const seq = ++chartSeq.current;
    chartController.current?.abort();
    const controller = new AbortController();
    chartController.current = controller;
    setFormalChart({ status: 'loading' });
    try {
      const data = await fetchRunPreview(runInputId, controller.signal);
      if (chartController.current === controller) chartController.current = null;
      if (seq !== chartSeq.current || requestVersion !== version.current) return;
      setFormalChart({ status: 'ready', data });
    } catch (error) {
      if (chartController.current === controller) chartController.current = null;
      if (seq !== chartSeq.current || requestVersion !== version.current) return;
      setFormalChart({ status: 'error', error });
    }
  }

  function retryFormalChart() {
    if (!prepared) return;
    void loadFormalChart(prepared.runInputId, version.current);
  }

  async function handleDraftPreview() {
    if (!draft.symbol) return;
    const seq = ++draftSeq.current;
    draftController.current?.abort();
    const controller = new AbortController();
    draftController.current = controller;
    const values = effectiveParams(strategy, params, savedConfig?.params);
    setDraftChart({ status: 'loading' });
    try {
      const data = await fetchPreview(
        strategyId,
        {
          symbol: draft.symbol,
          timeframe: '1d',
          preview_params: values,
        },
        controller.signal
      );
      if (draftController.current === controller) draftController.current = null;
      if (seq !== draftSeq.current) return;
      setDraftChart({ status: 'ready', data });
    } catch (error) {
      if (draftController.current === controller) draftController.current = null;
      if (seq !== draftSeq.current) return;
      setDraftChart({ status: 'error', error });
    }
  }

  async function handlePreflight() {
    if (
      needsSave ||
      !savedConfig?.hash ||
      preflightState.status === 'checking' ||
      saveState.status === 'conflict' ||
      preflightConflict !== null
    )
      return;
    resetPreflightStages();
    const requestVersion = version.current;
    setPreflightState({ status: 'checking' });
    const query: ResearchCoverageQuery = {
      symbol: draft.symbol,
      benchmark: draft.benchmark,
      start: draft.startDate,
      end: draft.endDate,
    };
    void runCoverage(query, requestVersion);
    const runDraft: RunDraft = {
      ...draft,
      strategyId,
      configHash: savedConfig.hash,
    };
    try {
      const result = await preflightRun(runDraft);
      if (requestVersion !== version.current) return;
      setPrepared(result);
      setPreflightState({ status: 'ready' });
      void loadFormalChart(result.runInputId, requestVersion);
    } catch (error) {
      if (requestVersion !== version.current) return;
      setPrepared(null);
      if (isPreflightConfigConflict(error)) {
        setLatestState({ status: 'idle' });
        setPreflightState({ status: 'idle' });
        setPreflightConflict(error);
      } else {
        setPreflightState({ status: 'failed', error });
      }
    }
  }

  async function handleSave() {
    if (saveState.status === 'saving' || latestState.status === 'loading') return;
    const seq = ++saveSeq.current;
    const requestVersion = version.current;
    const requestParamsRevision = paramsRevision.current;
    const values = effectiveParams(strategy, params, savedConfig?.params);
    const expectedHash = savedConfig?.hash;
    cancelLatest();
    setReloadedFor(null);
    setSaveState({ status: 'saving' });
    try {
      const result = await saveStrategyConfig(
        strategyId,
        strategy.category ?? 'non_factor',
        strategy.subcategory,
        values,
        expectedHash,
        { throwOnError: true }
      );
      if (seq !== saveSeq.current) return;
      if (
        !result ||
        !result.saved ||
        !('configSnapshot' in result) ||
        !isRecord(result.configSnapshot) ||
        typeof result.configSnapshot.hash !== 'string' ||
        !result.configSnapshot.hash.trim() ||
        !isRecord(result.configSnapshot.params)
      ) {
        throw new Error(copyRef.current.save);
      }
      const nextSaved: SavedConfig = {
        persisted: true,
        hash: result.configSnapshot.hash,
        params: result.configSnapshot.params,
      };
      setSavedConfig(nextSaved);
      setPreflightConflict(null);
      if (requestParamsRevision !== paramsRevision.current) {
        setSaveState((prev) => (prev.status === 'saving' ? { status: 'idle' } : prev));
        return;
      }
      setParams({});
      setSaveState({ status: 'saved' });
      if (requestVersion === version.current) {
        resetPreflightStages();
        clearDraftChart();
      }
    } catch (error) {
      if (seq !== saveSeq.current) return;
      if (requestParamsRevision !== paramsRevision.current) {
        setSaveState((prev) => (prev.status === 'saving' ? { status: 'idle' } : prev));
        return;
      }
      if (getConfigConflict(error)) {
        setLatestState({ status: 'idle' });
        setSaveState({ status: 'conflict', error });
      } else {
        setSaveState({ status: 'error', error });
      }
    }
  }

  async function handleLoadLatest() {
    if (latestState.status === 'loading') return;
    const reloadSource =
      saveState.status === 'conflict' ? 'save' : preflightConflict !== null ? 'preflight' : 'save';
    const seq = ++latestSeq.current;
    latestController.current?.abort();
    const controller = new AbortController();
    latestController.current = controller;
    setLatestState({ status: 'loading' });
    try {
      const record = await fetchStrategyConfig(strategyId, controller.signal, {
        throwOnError: true,
      });
      if (latestController.current === controller) latestController.current = null;
      if (seq !== latestSeq.current) return;
      if (!record) throw new Error(copyRef.current.failed);
      setSavedConfig(deriveSavedConfig(record));
      setParams({});
      setConfigState({ status: 'ready', record });
      setSaveState({ status: 'reloaded' });
      setReloadedFor(reloadSource);
      setLatestState({ status: 'idle' });
      setPreflightConflict(null);
      resetPreflightStages();
      clearDraftChart();
    } catch (error) {
      if (latestController.current === controller) latestController.current = null;
      if (seq !== latestSeq.current) return;
      setLatestState({ status: 'error', error });
    }
  }

  const configError = configState.status === 'error' ? configState.error : null;
  const conflictKind =
    saveState.status === 'conflict' ? 'save' : preflightConflict !== null ? 'preflight' : null;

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
        {configError || instruments.error ? (
          <>
            <p role="alert">
              {formatDetail(
                configError ? c.configLoadFailed : c.failed,
                errorMessage(configError ?? instruments.error, ui, c.failed)
              )}
            </p>
            <button
              type="button"
              onClick={() => {
                if (configError) setConfigReloadKey((key) => key + 1);
                if (instruments.error) void instruments.reload();
              }}
            >
              {c.failed} · {c.retry}
            </button>
          </>
        ) : configState.status === 'loading' || instruments.loading ? (
          <p role="status">{c.loading}</p>
        ) : (
          <>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handlePreflight();
              }}
            >
              <div className={s.fields}>
                {strategy.params?.map((p) => (
                  <label key={p.name}>
                    {p.label || p.name}
                    <input
                      required
                      type="number"
                      value={paramInputValue(p, params, savedConfig?.params)}
                      onChange={(e) => {
                        markInputsChanged();
                        paramsRevision.current += 1;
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
                          markInputsChanged();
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
                          markInputsChanged();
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
                  disabled={draftChart.status === 'loading' || !draft.symbol}
                  onClick={() => void handleDraftPreview()}
                >
                  {c.draft}
                </button>
                <button
                  type="button"
                  disabled={saveState.status === 'saving' || latestState.status === 'loading'}
                  onClick={() => void handleSave()}
                >
                  {c.saveConfig}
                </button>
                <button
                  type="submit"
                  disabled={
                    preflightState.status === 'checking' ||
                    needsSave ||
                    saveState.status === 'saving' ||
                    latestState.status === 'loading' ||
                    conflictKind !== null
                  }
                >
                  {c.preflight}
                </button>
                <button
                  type="button"
                  disabled={!prepared || controller.busy}
                  onClick={() => prepared && controller.submit(prepared.runInputId)}
                >
                  {c.start}
                </button>
              </div>
            </form>
            {conflictKind ? (
              <div>
                <p role="alert">
                  {conflictKind === 'preflight' ? c.preflightConfigConflict : c.configConflict}
                  {latestState.status === 'error' && (
                    <>
                      {' '}
                      {formatDetail(
                        c.loadLatestFailed,
                        errorMessage(latestState.error, ui, c.loadLatestFailed)
                      )}
                    </>
                  )}
                </p>
                {latestState.status === 'loading' && <p role="status">{c.loadingLatest}</p>}
                <button
                  type="button"
                  disabled={latestState.status === 'loading'}
                  onClick={() => void handleLoadLatest()}
                >
                  {c.loadLatest}
                </button>
              </div>
            ) : saveState.status === 'error' ? (
              <p role="alert">{formatDetail(c.save, errorMessage(saveState.error, ui, c.save))}</p>
            ) : saveState.status === 'saving' ? (
              <p role="status">{c.savingConfig}</p>
            ) : saveState.status === 'saved' && !needsSave ? (
              <p role="status">{c.configSaved}</p>
            ) : saveState.status === 'reloaded' && !needsSave ? (
              <p role="status">
                {reloadedFor === 'preflight' ? c.preflightConfigReloaded : c.configReloaded}
              </p>
            ) : needsSave ? (
              <p role="status">{c.saveRequired}</p>
            ) : (
              <p role="status">{c.configSaved}</p>
            )}
            {preflightState.status === 'checking' && <p role="status">{c.preflightChecking}</p>}
            {preflightState.status === 'ready' && <p role="status">{c.preflightPassed}</p>}
            {preflightState.status === 'failed' && (
              <p role="alert">
                {formatDetail(
                  c.preflightFailed,
                  preflightErrorMessage(preflightState.error, ui, c.preflightFailed)
                )}
              </p>
            )}
            <div className={s.row}>
              <span>{c.coverage}</span>
              {coverageState.status === 'loading' && <span role="status">{c.coverageLoading}</span>}
              {coverageState.status === 'ready' && (
                <>
                  <strong>
                    {coverageLabels[coverageState.data.status] ?? coverageState.data.status}
                  </strong>
                  <span>
                    {coverageState.data.actual?.firstDate ?? '—'} —{' '}
                    {coverageState.data.actual?.lastDate ?? '—'} · {ui.release.actual}{' '}
                    {coverageState.data.actual?.tradingDays ?? '—'}/
                    {coverageState.data.actual?.expectedDays ?? '—'}
                  </span>
                </>
              )}
              {coverageState.status === 'error' && (
                <>
                  <span>
                    {formatDetail(
                      ui.release.queryFailed,
                      errorMessage(coverageState.error, ui, '')
                    )}
                  </span>
                  <button type="button" onClick={retryCoverage}>
                    {ui.release.retry}
                  </button>
                </>
              )}
            </div>
            {prepared && (
              <p>
                {c.snapshot +
                  ' ' +
                  prepared.snapshotId +
                  ' · ' +
                  prepared.startDate +
                  ' — ' +
                  prepared.endDate +
                  ' · ' +
                  c.warmup +
                  ' ' +
                  prepared.warmupStartDate}
              </p>
            )}
            {prepared && (
              <div>
                {formalChart.status === 'loading' && <p role="status">{c.chartLoading}</p>}
                {formalChart.status === 'error' && (
                  <>
                    <p role="alert">
                      {formatDetail(
                        c.chartFailed,
                        errorMessage(formalChart.error, ui, c.chartFailed)
                      )}
                    </p>
                    <button type="button" onClick={retryFormalChart}>
                      {c.retryChart}
                    </button>
                  </>
                )}
                {formalChart.status === 'ready' && (
                  <KlineChart ui={ui} language={language} previewData={formalChart.data} />
                )}
              </div>
            )}
            {draftChart.status !== 'idle' && (
              <div>
                <p>{c.draft}</p>
                {draftChart.status === 'loading' && <p role="status">{c.draftLoading}</p>}
                {draftChart.status === 'error' && (
                  <>
                    <p role="alert">
                      {formatDetail(
                        c.draftFailed,
                        errorMessage(draftChart.error, ui, c.draftFailed)
                      )}
                    </p>
                    <button type="button" onClick={() => void handleDraftPreview()}>
                      {c.retryDraft}
                    </button>
                  </>
                )}
                {draftChart.status === 'ready' &&
                  (Array.isArray(draftChart.data.bars) && draftChart.data.bars.length > 0 ? (
                    <KlineChart ui={ui} language={language} previewData={draftChart.data} />
                  ) : (
                    <p>{c.draftEmpty}</p>
                  ))}
              </div>
            )}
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
