import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { UiCopy } from '../appData';
import { ApiError } from '../api/client';
import { describeApiError } from '../api/error-copy';
import {
  fetchInstruments,
  fetchResearchCoverage,
  type ResearchCoverage,
  type ResearchCoverageQuery,
} from '../api/runs';
import { useApi } from '../hooks/useApi';
import buttons from '../styles/buttons.module.css';
import s from '../styles/data-coverage.module.css';

const MAX_GAP_ITEMS = 5;
const VALIDATION_ID = 'data-coverage-validation';
const BENCHMARK_PATTERN = /^\d{6}\.(SH|SZ|BJ)$/;

function isValidIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function formatAttemptedAt(value: number | null | undefined) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function Metric({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={s.metric}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function GapValue({
  count,
  unit,
  values,
  moreLabel,
}: {
  count: number;
  unit: string;
  values: Array<string | number>;
  moreLabel: string;
}) {
  const visible = values.slice(0, MAX_GAP_ITEMS);
  const hidden = values.slice(MAX_GAP_ITEMS);
  return (
    <>
      <strong>{count}</strong> {unit}
      {values.length > 0 && (
        <div className={s.dateList}>
          {visible.join(', ')}
          {hidden.length > 0 && (
            <details className={s.more}>
              <summary>{moreLabel.replace('{count}', String(hidden.length))}</summary>
              <span>{hidden.join(', ')}</span>
            </details>
          )}
        </div>
      )}
    </>
  );
}

function SyncDetails({ sync, ui }: { sync: ResearchCoverage['lastSync']; ui: UiCopy }) {
  const fields = ui.release;
  if (!sync) return <p className={s.meta}>{fields.noSync}</p>;
  const failed = sync.status === 'failed';
  return (
    <dl className={s.metrics}>
      <Metric label={fields.syncStatus}>
        <span className={failed ? s.syncFailed : s.syncSuccess}>
          {failed ? fields.syncFailed : fields.syncSuccess}
        </span>
      </Metric>
      <Metric label={fields.attemptedAt}>{formatAttemptedAt(sync.attemptedAt)}</Metric>
      <Metric label={fields.lastCommittedDate}>{sync.lastCommittedDate ?? '—'}</Metric>
      {failed && (
        <>
          <Metric label={fields.failedDate}>{sync.failedDate ?? '—'}</Metric>
          <Metric label={fields.errorCode}>{sync.errorCode ?? '—'}</Metric>
        </>
      )}
    </dl>
  );
}

function CoverageResult({ coverage, ui }: { coverage: ResearchCoverage; ui: UiCopy }) {
  const fields = ui.release;
  const statusLabels = {
    covered: fields.covered,
    incomplete: fields.incompleteCoverage,
    unavailable: fields.unavailable,
  } as const;
  const statusClasses = {
    covered: s.statusCovered,
    incomplete: s.statusIncomplete,
    unavailable: s.statusUnavailable,
  } as const;
  const { actual } = coverage;
  return (
    <div className={s.result}>
      <div className={s.resultHeader}>
        <span className={`${s.status} ${statusClasses[coverage.status]}`}>
          {statusLabels[coverage.status]}
        </span>
        <span className={s.meta}>
          {fields.symbol}: {coverage.symbol}
        </span>
        <span className={s.meta}>
          {fields.benchmark}: {coverage.benchmark}
        </span>
        <span className={s.meta}>
          {coverage.requested.start} — {coverage.requested.end}
        </span>
      </div>
      <p className={s.meta}>
        {fields.source}: <strong>{coverage.source}</strong>
      </p>
      <dl className={s.metrics}>
        <Metric label={fields.firstDate}>{actual.firstDate ?? '—'}</Metric>
        <Metric label={fields.lastDate}>{actual.lastDate ?? '—'}</Metric>
        <Metric label={fields.expected}>
          <strong>{actual.expectedDays}</strong> {fields.daysUnit}
        </Metric>
        <Metric label={fields.actual}>
          <strong>{actual.tradingDays}</strong> {fields.daysUnit}
        </Metric>
        <Metric label={fields.suspendedDays}>
          <strong>{actual.suspendedDays}</strong> {fields.daysUnit}
        </Metric>
      </dl>
      <h4 className={s.sectionTitle}>{ui.dataCoverageFields.gaps}</h4>
      <dl className={s.metrics}>
        <Metric label={fields.missingDates}>
          <GapValue
            count={actual.missingDates.length}
            unit={fields.daysUnit}
            values={actual.missingDates}
            moreLabel={fields.moreItems}
          />
        </Metric>
        <Metric label={fields.missingBenchmarkDates}>
          <GapValue
            count={actual.missingBenchmarkDates.length}
            unit={fields.daysUnit}
            values={actual.missingBenchmarkDates}
            moreLabel={fields.moreItems}
          />
        </Metric>
        <Metric label={fields.unavailableDates}>
          <GapValue
            count={actual.unavailableDates.length}
            unit={fields.daysUnit}
            values={actual.unavailableDates}
            moreLabel={fields.moreItems}
          />
        </Metric>
        <Metric label={fields.unknownYears}>
          <GapValue
            count={actual.unknownYears.length}
            unit={fields.yearsUnit}
            values={actual.unknownYears}
            moreLabel={fields.moreItems}
          />
        </Metric>
      </dl>
      <section className={s.sync}>
        <h4 className={s.sectionTitle}>{ui.dataCoverageFields.lastSync}</h4>
        <SyncDetails sync={coverage.lastSync} ui={ui} />
      </section>
    </div>
  );
}

export function DataCoveragePanel({ ui }: { ui: UiCopy }) {
  const instruments = useApi((signal) => fetchInstruments(signal));
  const [symbol, setSymbol] = useState('');
  const [benchmark, setBenchmark] = useState('000300.SH');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [submitted, setSubmitted] = useState<ResearchCoverageQuery>();
  const [result, setResult] = useState<ResearchCoverage>();
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState<{
    retryable: boolean;
    error: unknown;
  } | null>(null);
  const [validation, setValidation] = useState<string>();
  const requestId = useRef(0);
  const fields = ui.release;
  const dayInstruments = (instruments.data ?? []).filter((instrument) =>
    instrument.timeframes.includes('1d')
  );
  const dirty =
    submitted !== undefined &&
    (symbol !== submitted.symbol ||
      benchmark.trim() !== submitted.benchmark ||
      start !== submitted.start ||
      end !== submitted.end);

  useEffect(
    () => () => {
      requestId.current += 1;
    },
    []
  );

  function clearFeedback() {
    setValidation(undefined);
    setFailure(null);
  }

  async function runQuery(query: ResearchCoverageQuery) {
    const id = ++requestId.current;
    setSubmitted(query);
    setLoading(true);
    setFailure(null);
    setResult(undefined);
    setValidation(undefined);
    try {
      const data = await fetchResearchCoverage(query);
      if (id !== requestId.current) return;
      setResult(data);
      setLoading(false);
    } catch (error) {
      if (id !== requestId.current) return;
      setFailure({
        retryable: !(error instanceof ApiError && error.status === 400),
        error,
      });
      setLoading(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query: ResearchCoverageQuery = {
      symbol,
      benchmark: benchmark.trim(),
      start,
      end,
    };
    if (!query.symbol || !query.benchmark || !query.start || !query.end) {
      setValidation(fields.validationRequired);
      return;
    }
    if (!BENCHMARK_PATTERN.test(query.benchmark)) {
      setValidation(fields.invalidBenchmark);
      return;
    }
    if (!isValidIsoDate(query.start) || !isValidIsoDate(query.end)) {
      setValidation(fields.invalidDate);
      return;
    }
    if (query.start > query.end) {
      setValidation(fields.dateOrder);
      return;
    }
    void runQuery(query);
  }

  const describedBy = validation ? VALIDATION_ID : undefined;
  return (
    <section className={s.panel}>
      <h3>{ui.dataCoverageTitle}</h3>
      {instruments.loading && !instruments.loaded ? (
        <p role="status">{ui.navigation.loading}</p>
      ) : instruments.error && !instruments.loaded ? (
        <div role="alert">
          <p>{describeApiError(instruments.error, ui)}</p>
          <button
            className={buttons.secondaryAction}
            type="button"
            onClick={() => void instruments.reload()}
          >
            {ui.apiErrors.retry}
          </button>
        </div>
      ) : !dayInstruments.length ? (
        <p>{fields.noInstruments}</p>
      ) : (
        <>
          {instruments.error ? (
            <div role="alert">
              <p>
                {ui.apiErrors.refreshFailed} {describeApiError(instruments.error, ui)}
              </p>
              <button
                className={buttons.secondaryAction}
                type="button"
                onClick={() => void instruments.reload()}
              >
                {ui.apiErrors.retry}
              </button>
            </div>
          ) : null}
          <form className={s.form} noValidate onSubmit={handleSubmit}>
            <div className={s.fields}>
              <label className={s.field}>
                {fields.symbol}
                <select
                  value={symbol}
                  required
                  aria-invalid={validation ? true : undefined}
                  aria-describedby={describedBy}
                  onChange={(event) => {
                    setSymbol(event.target.value);
                    clearFeedback();
                  }}
                >
                  <option value="">—</option>
                  {dayInstruments.map((instrument) => (
                    <option key={instrument.symbol} value={instrument.symbol}>
                      {instrument.name
                        ? `${instrument.symbol} · ${instrument.name}`
                        : instrument.symbol}
                    </option>
                  ))}
                </select>
              </label>
              <label className={s.field}>
                {fields.benchmark}
                <input
                  value={benchmark}
                  required
                  aria-invalid={validation ? true : undefined}
                  aria-describedby={describedBy}
                  onChange={(event) => {
                    setBenchmark(event.target.value);
                    clearFeedback();
                  }}
                />
              </label>
              <label className={s.field}>
                {fields.start}
                <input
                  type="date"
                  value={start}
                  required
                  aria-invalid={validation ? true : undefined}
                  aria-describedby={describedBy}
                  onChange={(event) => {
                    setStart(event.target.value);
                    clearFeedback();
                  }}
                />
              </label>
              <label className={s.field}>
                {fields.end}
                <input
                  type="date"
                  value={end}
                  required
                  aria-invalid={validation ? true : undefined}
                  aria-describedby={describedBy}
                  onChange={(event) => {
                    setEnd(event.target.value);
                    clearFeedback();
                  }}
                />
              </label>
            </div>
            <div className={s.actions}>
              <button type="submit" className={buttons.primaryAction} disabled={loading && !dirty}>
                {fields.query}
              </button>
              {validation && (
                <p id={VALIDATION_ID} className={s.error} role="alert" aria-live="assertive">
                  {validation}
                </p>
              )}
            </div>
          </form>
          {dirty && (
            <p className={s.notice} role="status">
              {fields.staleQuery}
            </p>
          )}
          {!submitted && !dirty ? (
            <p className={s.empty}>{fields.coveragePrompt}</p>
          ) : loading ? (
            <p role="status">{ui.navigation.loading}</p>
          ) : failure ? (
            <div className={s.errorBlock} role="alert">
              <p>{failure.retryable ? fields.queryFailed : fields.queryInvalid}</p>
              {failure.retryable && (
                <>
                  <p>{describeApiError(failure.error, ui)}</p>
                  <button
                    className={buttons.secondaryAction}
                    type="button"
                    onClick={() => submitted && void runQuery(submitted)}
                  >
                    {fields.retry}
                  </button>
                </>
              )}
            </div>
          ) : result && !dirty ? (
            <CoverageResult coverage={result} ui={ui} />
          ) : null}
        </>
      )}
    </section>
  );
}
