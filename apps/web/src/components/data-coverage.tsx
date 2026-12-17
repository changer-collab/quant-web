import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { UiCopy } from '../appData';
import {
  fetchInstruments,
  fetchResearchCoverage,
  type ResearchCoverage,
  type ResearchCoverageQuery,
} from '../api/runs';
import { useApi } from '../hooks/useApi';
import s from '../styles/data-coverage.module.css';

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
}: {
  count: number;
  unit: string;
  values: Array<string | number>;
}) {
  return (
    <>
      <strong>{count}</strong> {unit}
      {values.length > 0 && <span className={s.dateList}>{values.join(', ')}</span>}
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
      <Metric label={fields.attemptedAt}>{new Date(sync.attemptedAt).toISOString()}</Metric>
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
          />
        </Metric>
        <Metric label={fields.missingBenchmarkDates}>
          <GapValue
            count={actual.missingBenchmarkDates.length}
            unit={fields.daysUnit}
            values={actual.missingBenchmarkDates}
          />
        </Metric>
        <Metric label={fields.unavailableDates}>
          <GapValue
            count={actual.unavailableDates.length}
            unit={fields.daysUnit}
            values={actual.unavailableDates}
          />
        </Metric>
        <Metric label={fields.unknownYears}>
          <GapValue
            count={actual.unknownYears.length}
            unit={fields.yearsUnit}
            values={actual.unknownYears}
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
  const instruments = useApi(fetchInstruments);
  const [symbol, setSymbol] = useState('');
  const [benchmark, setBenchmark] = useState('000300.SH');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [submitted, setSubmitted] = useState<ResearchCoverageQuery>();
  const [result, setResult] = useState<ResearchCoverage>();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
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

  async function runQuery(query: ResearchCoverageQuery) {
    const id = ++requestId.current;
    setSubmitted(query);
    setLoading(true);
    setFailed(false);
    setResult(undefined);
    setValidation(undefined);
    try {
      const data = await fetchResearchCoverage(query);
      if (id !== requestId.current) return;
      setResult(data);
      setLoading(false);
    } catch {
      if (id !== requestId.current) return;
      setFailed(true);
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
    if (query.start > query.end) {
      setValidation(fields.dateOrder);
      return;
    }
    void runQuery(query);
  }

  return (
    <section className={s.panel}>
      <h3>{ui.dataCoverageTitle}</h3>
      {instruments.loading ? (
        <p>{ui.navigation.loading}</p>
      ) : instruments.error ? (
        <p role="alert">{ui.navigation.loadError}</p>
      ) : !dayInstruments.length ? (
        <p>{fields.noInstruments}</p>
      ) : (
        <>
          <form className={s.form} noValidate onSubmit={handleSubmit}>
            <div className={s.fields}>
              <label className={s.field}>
                {fields.symbol}
                <select
                  value={symbol}
                  required
                  onChange={(event) => {
                    setSymbol(event.target.value);
                    setValidation(undefined);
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
                  onChange={(event) => {
                    setBenchmark(event.target.value);
                    setValidation(undefined);
                  }}
                />
              </label>
              <label className={s.field}>
                {fields.start}
                <input
                  type="date"
                  value={start}
                  required
                  onChange={(event) => {
                    setStart(event.target.value);
                    setValidation(undefined);
                  }}
                />
              </label>
              <label className={s.field}>
                {fields.end}
                <input
                  type="date"
                  value={end}
                  required
                  onChange={(event) => {
                    setEnd(event.target.value);
                    setValidation(undefined);
                  }}
                />
              </label>
            </div>
            <div className={s.actions}>
              <button className={s.button} type="submit">
                {fields.query}
              </button>
              {validation && (
                <p className={s.error} role="alert">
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
            <p>{ui.navigation.loading}</p>
          ) : failed ? (
            <div className={s.errorBlock} role="alert">
              <p>{fields.queryFailed}</p>
              <button
                className={s.button}
                type="button"
                onClick={() => submitted && void runQuery(submitted)}
              >
                {fields.retry}
              </button>
            </div>
          ) : result && !dirty ? (
            <CoverageResult coverage={result} ui={ui} />
          ) : null}
        </>
      )}
    </section>
  );
}
