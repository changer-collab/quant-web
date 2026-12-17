import { useMemo, useRef, useState } from 'react';
import type { ResearchCandidate, ResearchEvent, ResearchSessionDetail } from '../api/research';
import { useResearchSessions } from '../hooks/useResearchSessions';
import { hrefFor } from '../navigation';
import buttons from '../styles/buttons.module.css';
import { labels } from '../data/run-copy';
import type { StrategyRow, LanguageCode, ResearchCopy } from '../appData';
import styles from '../styles/research-page.module.css';

interface ResearchPageProps {
  copy: ResearchCopy;
  strategies?: Pick<StrategyRow, 'id' | 'name'>[];
  strategyId?: string;
  language?: LanguageCode;
  onFilter?: (id: string) => void;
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
}: ResearchPageProps) {
  const {
    sessions: allSessions,
    loadError,
    retry,
    unassignedEvents,
    loading,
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
  } | null>(null);
  const detailRequest = useRef(0);
  const c = labels(language);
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
    } catch {
      if (request === detailRequest.current) setActiveDetail({ id, status: 'failed' });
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
    if (!strategy.trim() || !idea.trim()) return;
    const request = detailRequest.current;
    try {
      const session = await addIdea({ strategy, content: idea });
      setIdea('');
      if (request === detailRequest.current) await selectSession(session.id);
    } catch {
      setError(copy.saveFailed);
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
      setError('');
    } catch {
      if (request === detailRequest.current) setError(copy.saveFailed);
    }
  }

  async function handleFinish(): Promise<void> {
    if (!selected) return;
    const request = detailRequest.current;
    try {
      const session = await finish(selected.session.id);
      if (request !== detailRequest.current) return;
      setSelected((current) => (current ? { ...current, session } : current));
      setError('');
    } catch {
      if (request === detailRequest.current) setError(copy.saveFailed);
    }
  }

  async function handleExclude(eventId: string): Promise<void> {
    if (!selected) return;
    const request = detailRequest.current;
    try {
      await exclude(selected.session.id, eventId);
      if (request === detailRequest.current) await selectSession(selected.session.id);
    } catch {
      if (request === detailRequest.current) setError(copy.saveFailed);
    }
  }

  async function handleAssign(eventId: string): Promise<void> {
    if (!selected || !candidateEditable) return;
    const request = detailRequest.current;
    try {
      await assign(selected.session.id, eventId);
      if (request === detailRequest.current) await selectSession(selected.session.id);
    } catch {
      if (request === detailRequest.current) setError(copy.saveFailed);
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

  if (loading) return <p className={styles.empty}>{c.loading}</p>;
  if (loadError)
    return (
      <button onClick={retry}>
        {c.failed} · {c.retry}
      </button>
    );

  return (
    <div className={styles.layout}>
      <section className={styles.sessions}>
        <h2>{copy.sessions}</h2>
        <label>
          {c.filter}
          <select value={strategyId ?? ''} onChange={(e) => onFilter?.(e.target.value)}>
            <option value="">—</option>
            {options}
          </select>
        </label>
        {sessions.length === 0 ? <p className={styles.empty}>{copy.empty}</p> : null}
        {sessions.map((session) => (
          <button
            aria-pressed={activeDetail?.id === session.id}
            className={activeDetail?.id === session.id ? styles.sessionActive : styles.session}
            key={session.id}
            onClick={() => void selectSession(session.id)}
            type="button"
          >
            <strong>{session.title}</strong>
            <small>
              {session.strategy} · {session.status}
            </small>
          </button>
        ))}
        <h3>{copy.addInspiration}</h3>
        <label>
          {copy.strategy}
          <select onChange={(event) => setStrategy(event.target.value)} value={strategy}>
            <option value="">—</option>
            {options}
          </select>
        </label>
        <label>
          {copy.inspiration}
          <textarea onChange={(event) => setIdea(event.target.value)} value={idea} />
        </label>
        <button onClick={() => void handleAddIdea()} type="button">
          {copy.addInspiration}
        </button>
        <h3>{copy.unassigned}</h3>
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
                  href={hrefFor({ page: 'backtest', reportId: event.payload.reportId })}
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
      </section>

      <section className={styles.detail}>
        {activeDetail?.status === 'loading' ? (
          <p className={styles.empty} role="status">
            {c.loading}
          </p>
        ) : activeDetail?.status === 'failed' ? (
          <div className={styles.actions}>
            <p className={styles.error} role="alert">
              {c.failed}
            </p>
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
                      href={hrefFor({ page: 'backtest', reportId: event.payload.reportId })}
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
        {error ? <p className={styles.error}>{error}</p> : null}
      </section>
    </div>
  );
}
