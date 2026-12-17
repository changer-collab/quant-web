import { useEffect, useMemo, useRef, useState } from 'react';
import type { ResearchCandidate, ResearchEvent, ResearchSessionDetail } from '../api/research';
import { describeApiError } from '../api/error-copy';
import { useResearchSessions } from '../hooks/useResearchSessions';
import type { ApiStateError } from '../hooks/useApi';
import { hrefFor } from '../navigation';
import buttons from '../styles/buttons.module.css';
import { labels } from '../data/run-copy';
import { getUiCopy, type StrategyRow, type LanguageCode, type ResearchCopy } from '../appData';
import styles from '../styles/research-page.module.css';

interface ResearchPageProps {
  copy: ResearchCopy;
  strategies?: Pick<StrategyRow, 'id' | 'name'>[];
  strategyId?: string;
  language?: LanguageCode;
  onFilter?: (id: string) => void;
  strategiesLoading?: boolean;
  strategiesError?: ApiStateError | null;
  reloadStrategies?: () => void | Promise<void>;
}

const candidateFields: Array<keyof ResearchCandidate> = [
  'goal',
  'initialHypothesis',
  'implementationChanges',
  'experiments',
  'currentConclusion',
  'failedAttempts',
  'learnings',
  'openQuestions',
];

function getEventSummary(event: ResearchEvent, copy: ReturnType<typeof labels>): string {
  if (event.eventType === 'backtest_submitted') return copy.backtestSubmitted;
  if (event.eventType === 'backtest_completed') return copy.backtestCompleted;
  const message = event.payload.message;
  if (typeof message === 'string' && message) return message;
  const content = event.payload.content;
  if (typeof content === 'string' && content) return content;
  return event.eventType;
}

export function ResearchPage({
  copy,
  strategies = [],
  strategyId,
  language = 'zh',
  onFilter,
  strategiesLoading = false,
  strategiesError = null,
  reloadStrategies,
}: ResearchPageProps) {
  const {
    sessions: allSessions,
    sessionsLoading,
    sessionsError,
    sessionsLoaded,
    reloadSessions,
    unassignedEvents,
    eventsLoading,
    eventsError,
    eventsLoaded,
    reloadEvents,
    getDetail,
    save,
    finish,
    addIdea,
    exclude,
    assign,
  } = useResearchSessions();
  const [selected, setSelected] = useState<ResearchSessionDetail | null>(null);
  const [activeDetail, setActiveDetail] = useState<{
    id: string;
    status: 'loading' | 'ready' | 'failed';
    error?: unknown;
  } | null>(null);
  const detailRequest = useRef(0);
  const c = labels(language);
  const ui = getUiCopy(language);
  const catalogBlocked = Boolean(strategiesLoading || strategiesError);
  const sessions = strategyId
    ? allSessions.filter((item) => item.strategy === strategyId)
    : allSessions;
  const options = strategies.map((item) => (
    <option key={item.id} value={item.id}>
      {item.name} · {item.id}
    </option>
  ));
  const [strategy, setStrategy] = useState(
    strategies.some((item) => item.id === strategyId) ? (strategyId ?? '') : ''
  );
  const [idea, setIdea] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!strategy && strategyId && strategies.some((item) => item.id === strategyId)) {
      setStrategy(strategyId);
    }
  }, [strategies, strategy, strategyId]);

  async function selectSession(id: string): Promise<void> {
    const request = ++detailRequest.current;
    setSelected(null);
    setActiveDetail({ id, status: 'loading' });
    setError('');
    try {
      const detail = await getDetail(id);
      if (request !== detailRequest.current) return;
      setSelected(detail);
      setActiveDetail({ id, status: 'ready' });
    } catch (detailError) {
      if (request === detailRequest.current) {
        setActiveDetail({ id, status: 'failed', error: detailError });
      }
    }
  }

  const fieldLabels = useMemo(
    () => ({
      goal: copy.goal,
      initialHypothesis: copy.initialHypothesis,
      implementationChanges: copy.implementationChanges,
      experiments: copy.experiments,
      currentConclusion: copy.currentConclusion,
      failedAttempts: copy.failedAttempts,
      learnings: copy.learnings,
      openQuestions: copy.openQuestions,
    }),
    [copy]
  );
  const candidateEditable =
    selected?.session.status === 'collecting' || selected?.session.status === 'pending_review';

  async function handleAddIdea(): Promise<void> {
    if (catalogBlocked || !strategy.trim() || !idea.trim()) return;
    const request = detailRequest.current;
    try {
      const session = await addIdea({ strategy, content: idea });
      setIdea('');
      setNotice(copy.ideaAdded);
      setError('');
      if (request === detailRequest.current) await selectSession(session.id);
    } catch {
      if (request === detailRequest.current) {
        setNotice('');
        setError(copy.saveFailed);
      }
    }
  }

  async function handleSave(): Promise<void> {
    if (!selected) return;
    const request = detailRequest.current;
    try {
      const session = await save(selected.session.id, {
        title: selected.session.title,
        candidate: selected.session.candidate,
      });
      if (request !== detailRequest.current) return;
      setSelected((current) => (current ? { ...current, session } : current));
      setNotice(copy.saved);
      setError('');
    } catch {
      if (request === detailRequest.current) {
        setNotice('');
        setError(copy.saveFailed);
      }
    }
  }

  async function handleFinish(): Promise<void> {
    if (!selected) return;
    const request = detailRequest.current;
    try {
      const session = await finish(selected.session.id);
      if (request !== detailRequest.current) return;
      setSelected((current) => (current ? { ...current, session } : current));
      setNotice(copy.finished);
      setError('');
    } catch {
      if (request === detailRequest.current) {
        setNotice('');
        setError(copy.saveFailed);
      }
    }
  }

  async function handleExclude(eventId: string): Promise<void> {
    if (!selected) return;
    const request = detailRequest.current;
    try {
      await exclude(selected.session.id, eventId);
      if (request === detailRequest.current) await selectSession(selected.session.id);
    } catch {
      if (request === detailRequest.current) {
        setNotice('');
        setError(copy.saveFailed);
      }
    }
  }

  async function handleAssign(eventId: string): Promise<void> {
    if (!selected || !candidateEditable) return;
    const request = detailRequest.current;
    try {
      await assign(selected.session.id, eventId);
      if (request === detailRequest.current) await selectSession(selected.session.id);
    } catch {
      if (request === detailRequest.current) {
        setNotice('');
        setError(copy.saveFailed);
      }
    }
  }

  function updateCandidate(field: keyof ResearchCandidate, value: string): void {
    setSelected((current) =>
      current
        ? {
            ...current,
            session: {
              ...current.session,
              candidate: { ...current.session.candidate, [field]: value },
            },
          }
        : current
    );
  }

  return (
    <div className={styles.layout}>
      <section className={styles.sessions} aria-label={copy.sessions}>
        <h2>{copy.sessions}</h2>
        <div aria-label={copy.strategyCatalog}>
          <h3>{copy.strategyCatalog}</h3>
          {strategiesLoading && !strategiesError ? (
            <p className={styles.empty} role="status">
              {c.loading}
            </p>
          ) : null}
          {strategiesError ? (
            <>
              <div className={styles.actions} role="alert">
                <p className={styles.error}>{describeApiError(strategiesError, ui)}</p>
                {reloadStrategies ? (
                  <button type="button" onClick={() => void reloadStrategies()}>
                    {ui.apiErrors.retry}
                  </button>
                ) : null}
              </div>
              <p className={styles.error}>{copy.strategyCatalogUnavailable}</p>
            </>
          ) : !strategiesLoading && strategies.length === 0 ? (
            <p className={styles.empty}>{copy.strategyCatalogEmpty}</p>
          ) : null}
        </div>
        <label>
          {c.filter}
          <select
            disabled={catalogBlocked}
            value={strategyId ?? ''}
            onChange={(e) => onFilter?.(e.target.value)}
          >
            <option value="">—</option>
            {options}
          </select>
        </label>
        {sessionsLoading && !sessionsLoaded ? (
          <p className={styles.empty} role="status">
            {c.loading}
          </p>
        ) : sessionsError && !sessionsLoaded ? (
          <div className={styles.actions} role="alert">
            <p className={styles.error}>{describeApiError(sessionsError, ui)}</p>
            <button type="button" onClick={() => void reloadSessions()}>
              {ui.apiErrors.retry}
            </button>
          </div>
        ) : (
          <>
            {sessionsLoaded && sessionsError ? (
              <div className={styles.actions} role="alert">
                <p className={styles.error}>
                  {ui.apiErrors.refreshFailed} {describeApiError(sessionsError, ui)}
                </p>
                <button type="button" onClick={() => void reloadSessions()}>
                  {ui.apiErrors.retry}
                </button>
              </div>
            ) : null}
            {sessions.length === 0 ? (
              <p className={styles.empty}>{copy.empty}</p>
            ) : (
              sessions.map((session) => (
                <button
                  aria-pressed={activeDetail?.id === session.id}
                  className={
                    activeDetail?.id === session.id ? styles.sessionActive : styles.session
                  }
                  key={session.id}
                  onClick={() => void selectSession(session.id)}
                  type="button"
                >
                  <strong>{session.title}</strong>
                  <small>
                    {session.strategy} · {session.status}
                  </small>
                </button>
              ))
            )}
          </>
        )}
        <h3>{copy.addInspiration}</h3>
        <label>
          {copy.strategy}
          <select
            disabled={catalogBlocked}
            onChange={(event) => setStrategy(event.target.value)}
            value={strategy}
          >
            <option value="">—</option>
            {options}
          </select>
        </label>
        <label>
          {copy.inspiration}
          <textarea
            disabled={catalogBlocked}
            onChange={(event) => setIdea(event.target.value)}
            value={idea}
          />
        </label>
        <button
          disabled={catalogBlocked}
          onClick={() => void handleAddIdea()}
          type="button"
        >
          {copy.addInspiration}
        </button>
        <h3>{copy.unassigned}</h3>
        {eventsLoading && !eventsLoaded ? (
          <p className={styles.empty} role="status">
            {c.loading}
          </p>
        ) : eventsError && !eventsLoaded ? (
          <div className={styles.actions} role="alert">
            <p className={styles.error}>{describeApiError(eventsError, ui)}</p>
            <button type="button" onClick={() => void reloadEvents()}>
              {ui.apiErrors.retry}
            </button>
          </div>
        ) : (
          <>
            {eventsLoaded && eventsError ? (
              <div className={styles.actions} role="alert">
                <p className={styles.error}>
                  {ui.apiErrors.refreshFailed} {describeApiError(eventsError, ui)}
                </p>
                <button type="button" onClick={() => void reloadEvents()}>
                  {ui.apiErrors.retry}
                </button>
              </div>
            ) : null}
            {unassignedEvents.length === 0 ? (
              <p className={styles.empty}>{copy.unassignedEmpty}</p>
            ) : (
              <ul className={styles.timeline}>
                {unassignedEvents.map((event) => (
                  <li key={event.id}>
                    <span>{getEventSummary(event, c)}</span>
                    {typeof event.payload.runId === 'string' && event.payload.runId && (
                      <a
                        className={buttons.secondaryAction}
                        href={hrefFor({ page: 'backtest', runId: event.payload.runId })}
                      >
                        {c.run}
                      </a>
                    )}
                    {typeof event.payload.taskId === 'string' && event.payload.taskId && (
                      <a
                        className={buttons.secondaryAction}
                        href={hrefFor({ page: 'jobs', taskId: event.payload.taskId })}
                      >
                        {c.task}
                      </a>
                    )}
                    {typeof event.payload.reportId === 'string' && event.payload.reportId && (
                      <a
                        className={buttons.secondaryAction}
                        href={hrefFor({
                          page: 'backtest',
                          reportId: event.payload.reportId,
                        })}
                      >
                        {c.report}
                      </a>
                    )}
                    {candidateEditable ? (
                      <button onClick={() => void handleAssign(event.id)} type="button">
                        {copy.assign}
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      <section className={styles.detail} aria-label={copy.candidate}>
        {activeDetail?.status === 'loading' ? (
          <p className={styles.empty} role="status">
            {c.loading}
          </p>
        ) : activeDetail?.status === 'failed' ? (
          <div className={styles.actions} role="alert">
            <p className={styles.error}>{describeApiError(activeDetail.error, ui)}</p>
            <button onClick={() => void selectSession(activeDetail.id)} type="button">
              {c.retry}
            </button>
          </div>
        ) : selected ? (
          <>
            <label>
              {copy.title}
              <input
                disabled={!candidateEditable}
                onChange={(event) =>
                  setSelected((current) =>
                    current
                      ? { ...current, session: { ...current.session, title: event.target.value } }
                      : current
                  )
                }
                value={selected.session.title}
              />
            </label>
            <h2>{copy.candidate}</h2>
            {candidateFields.map((field) => (
              <label key={field}>
                {fieldLabels[field]}
                <textarea
                  disabled={!candidateEditable}
                  onChange={(event) => updateCandidate(field, event.target.value)}
                  value={selected.session.candidate?.[field] ?? ''}
                />
              </label>
            ))}
            {candidateEditable ? (
              <div className={styles.actions}>
                <button onClick={() => void handleSave()} type="button">
                  {copy.save}
                </button>
                {selected.session.status === 'collecting' ? (
                  <button onClick={() => void handleFinish()} type="button">
                    {copy.finish}
                  </button>
                ) : null}
              </div>
            ) : null}
            <h2>{copy.timeline}</h2>
            <ul className={styles.timeline}>
              {selected.events.map((event) => (
                <li key={event.id}>
                  <span>{getEventSummary(event, c)}</span>
                  {typeof event.payload.runId === 'string' && event.payload.runId && (
                    <a
                      className={buttons.secondaryAction}
                      href={hrefFor({ page: 'backtest', runId: event.payload.runId })}
                    >
                      {c.run}
                    </a>
                  )}
                  {typeof event.payload.taskId === 'string' && event.payload.taskId && (
                    <a
                      className={buttons.secondaryAction}
                      href={hrefFor({ page: 'jobs', taskId: event.payload.taskId })}
                    >
                      {c.task}
                    </a>
                  )}
                  {typeof event.payload.reportId === 'string' && event.payload.reportId && (
                    <a
                      className={buttons.secondaryAction}
                      href={hrefFor({
                        page: 'backtest',
                        reportId: event.payload.reportId,
                      })}
                    >
                      {c.report}
                    </a>
                  )}
                  {candidateEditable ? (
                    <button onClick={() => void handleExclude(event.id)} type="button">
                      {copy.exclude}
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className={styles.empty}>{copy.empty}</p>
        )}
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
        {notice ? <p role="status">{notice}</p> : null}
      </section>
    </div>
  );
}
