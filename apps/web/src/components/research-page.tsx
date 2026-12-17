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
    sessionsHasData,
    reloadSessions,
    unassignedEvents,
    eventsLoading,
    eventsError,
    eventsLoaded,
    eventsHasData,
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
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const detailRequest = useRef(0);
  const writeSeq = useRef(0);
  const editRevision = useRef(0);
  const pendingRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const detailControllerRef = useRef<AbortController | null>(null);
  const c = labels(language);
  const ui = getUiCopy(language);
  const catalogBlocked = Boolean(strategiesLoading || strategiesError);
  const hasSessionData = sessionsHasData ?? (sessionsLoaded || allSessions.length > 0);
  const hasEventData = eventsHasData ?? (eventsLoaded || unassignedEvents.length > 0);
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

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      detailRequest.current += 1;
      writeSeq.current += 1;
      detailControllerRef.current?.abort();
      detailControllerRef.current = null;
    };
  }, []);

  function beginAction(action: string): boolean {
    if (pendingRef.current) return false;
    pendingRef.current = action;
    setPendingAction(action);
    return true;
  }

  function endAction(action: string): void {
    if (pendingRef.current === action) {
      pendingRef.current = null;
      if (mountedRef.current) setPendingAction(null);
    }
  }

  async function selectSession(id: string, clearNotice = true): Promise<void> {
    const request = ++detailRequest.current;
    writeSeq.current += 1;
    editRevision.current += 1;
    detailControllerRef.current?.abort();
    const controller = new AbortController();
    detailControllerRef.current = controller;
    setSelected(null);
    setActiveDetail({ id, status: 'loading' });
    setError('');
    if (clearNotice) setNotice('');
    try {
      const detail = await getDetail(id, controller.signal);
      if (
        !mountedRef.current ||
        controller.signal.aborted ||
        request !== detailRequest.current
      ) {
        return;
      }
      setSelected(detail);
      setActiveDetail({ id, status: 'ready' });
    } catch (detailError) {
      if (
        mountedRef.current &&
        !controller.signal.aborted &&
        request === detailRequest.current
      ) {
        setActiveDetail({ id, status: 'failed', error: detailError });
      }
    } finally {
      if (detailControllerRef.current === controller) {
        detailControllerRef.current = null;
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

  function isCurrentWrite(request: number, seq: number): boolean {
    return (
      mountedRef.current &&
      request === detailRequest.current &&
      seq === writeSeq.current
    );
  }

  function updateSelectedEvents(
    sessionId: string,
    update: (events: ResearchEvent[]) => ResearchEvent[]
  ): void {
    setSelected((current) =>
      current && current.session.id === sessionId
        ? { ...current, events: update(current.events) }
        : current
    );
  }

  async function refreshSelectedDetail(
    sessionId: string,
    request: number,
    seq: number,
    mergeEvents: (events: ResearchEvent[]) => ResearchEvent[]
  ): Promise<void> {
    detailControllerRef.current?.abort();
    const controller = new AbortController();
    detailControllerRef.current = controller;
    try {
      const detail = await getDetail(sessionId, controller.signal);
      if (
        !mountedRef.current ||
        controller.signal.aborted ||
        request !== detailRequest.current ||
        seq !== writeSeq.current
      ) {
        return;
      }
      setSelected((current) => {
        if (!current || current.session.id !== sessionId) return current;
        return {
          ...current,
          session: {
            ...current.session,
            status: detail.session.status,
            updatedAt: detail.session.updatedAt,
          },
          events: mergeEvents(detail.events),
        };
      });
    } catch {
      // 写操作已成功并已在本地更新事件，详情刷新失败不覆盖本地状态
    } finally {
      if (detailControllerRef.current === controller) {
        detailControllerRef.current = null;
      }
    }
  }

  function applySessionResult(
    sessionId: string,
    session: Awaited<ReturnType<typeof save>>,
    editAtStart: number
  ): void {
    setSelected((current) => {
      if (!current || current.session.id !== sessionId) return current;
      if (editRevision.current !== editAtStart) {
        return {
          ...current,
          session: {
            ...current.session,
            status: session.status,
            updatedAt: session.updatedAt,
          },
        };
      }
      return { ...current, session };
    });
  }

  async function handleAddIdea(): Promise<void> {
    if (catalogBlocked || !strategy.trim() || !idea.trim()) return;
    if (!beginAction('addIdea')) return;
    const request = detailRequest.current;
    const seq = ++writeSeq.current;
    const submittedIdea = idea;
    const submittedStrategy = strategy;
    try {
      const session = await addIdea({ strategy: submittedStrategy, content: submittedIdea });
      if (!mountedRef.current) return;
      setIdea((current) => (current === submittedIdea ? '' : current));
      setNotice(copy.ideaAdded);
      setError('');
      if (isCurrentWrite(request, seq)) {
        await selectSession(session.id, false);
      }
    } catch {
      if (!mountedRef.current) return;
      setNotice('');
      setError(copy.saveFailed);
    } finally {
      endAction('addIdea');
    }
  }

  async function handleSave(): Promise<void> {
    if (!selected) return;
    if (!beginAction('save')) return;
    const request = detailRequest.current;
    const seq = ++writeSeq.current;
    const sessionId = selected.session.id;
    const editAtStart = editRevision.current;
    try {
      const session = await save(sessionId, {
        title: selected.session.title,
        candidate: selected.session.candidate,
      });
      if (!isCurrentWrite(request, seq)) return;
      applySessionResult(sessionId, session, editAtStart);
      setNotice(copy.saved);
      setError('');
    } catch {
      if (isCurrentWrite(request, seq)) {
        setNotice('');
        setError(copy.saveFailed);
      }
    } finally {
      endAction('save');
    }
  }

  async function handleFinish(): Promise<void> {
    if (!selected) return;
    if (!beginAction('finish')) return;
    const request = detailRequest.current;
    const seq = ++writeSeq.current;
    const sessionId = selected.session.id;
    const editAtStart = editRevision.current;
    try {
      const session = await finish(sessionId);
      if (!isCurrentWrite(request, seq)) return;
      applySessionResult(sessionId, session, editAtStart);
      setNotice(copy.finished);
      setError('');
    } catch {
      if (isCurrentWrite(request, seq)) {
        setNotice('');
        setError(copy.saveFailed);
      }
    } finally {
      endAction('finish');
    }
  }

  async function handleExclude(eventId: string): Promise<void> {
    if (!selected) return;
    const action = `exclude:${eventId}`;
    if (!beginAction(action)) return;
    const request = detailRequest.current;
    const seq = ++writeSeq.current;
    const sessionId = selected.session.id;
    try {
      await exclude(sessionId, eventId);
      if (!isCurrentWrite(request, seq)) return;
      updateSelectedEvents(sessionId, (events) => events.filter((event) => event.id !== eventId));
      setNotice(copy.excluded);
      setError('');
      await refreshSelectedDetail(sessionId, request, seq, (events) =>
        events.filter((event) => event.id !== eventId)
      );
    } catch {
      if (isCurrentWrite(request, seq)) {
        setNotice('');
        setError(copy.saveFailed);
      }
    } finally {
      endAction(action);
    }
  }

  async function handleAssign(eventId: string): Promise<void> {
    if (!selected || !candidateEditable) return;
    const action = `assign:${eventId}`;
    if (!beginAction(action)) return;
    const request = detailRequest.current;
    const seq = ++writeSeq.current;
    const sessionId = selected.session.id;
    const assignedEvent = unassignedEvents.find((event) => event.id === eventId);
    const localAssigned = assignedEvent ? { ...assignedEvent, sessionId } : undefined;
    const mergeEvents = (events: ResearchEvent[]): ResearchEvent[] => {
      if (!localAssigned || events.some((event) => event.id === localAssigned.id)) {
        return events;
      }
      return [...events, localAssigned];
    };
    try {
      await assign(sessionId, eventId);
      if (!isCurrentWrite(request, seq)) return;
      updateSelectedEvents(sessionId, mergeEvents);
      setNotice(copy.assigned);
      setError('');
      await refreshSelectedDetail(sessionId, request, seq, mergeEvents);
    } catch {
      if (isCurrentWrite(request, seq)) {
        setNotice('');
        setError(copy.saveFailed);
      }
    } finally {
      endAction(action);
    }
  }

  function updateCandidate(field: keyof ResearchCandidate, value: string): void {
    editRevision.current += 1;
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

  const addIdeaPending = pendingAction === 'addIdea';
  return (
    <div className={styles.layout}>
      <section className={styles.sessions} aria-label={copy.sessions}>
        <h2>{copy.sessions}</h2>
        <section aria-label={copy.strategyCatalog}>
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
        </section>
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
        {sessionsLoading && !hasSessionData ? (
          <p className={styles.empty} role="status">
            {c.loading}
          </p>
        ) : sessionsError && !hasSessionData ? (
          <div className={styles.actions} role="alert">
            <p className={styles.error}>{describeApiError(sessionsError, ui)}</p>
            <button type="button" onClick={() => void reloadSessions()}>
              {ui.apiErrors.retry}
            </button>
          </div>
        ) : (
          <>
            {sessionsError ? (
              <div className={styles.actions} role="alert">
                <p className={styles.error}>
                  {sessionsLoaded ? `${ui.apiErrors.refreshFailed} ` : null}
                  {describeApiError(sessionsError, ui)}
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
            disabled={catalogBlocked || addIdeaPending}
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
            disabled={catalogBlocked || addIdeaPending}
            onChange={(event) => setIdea(event.target.value)}
            value={idea}
          />
        </label>
        <button
          disabled={catalogBlocked || pendingAction !== null}
          onClick={() => void handleAddIdea()}
          type="button"
        >
          {copy.addInspiration}
        </button>
        <h3>{copy.unassigned}</h3>
        {eventsLoading && !hasEventData ? (
          <p className={styles.empty} role="status">
            {c.loading}
          </p>
        ) : eventsError && !hasEventData ? (
          <div className={styles.actions} role="alert">
            <p className={styles.error}>{describeApiError(eventsError, ui)}</p>
            <button type="button" onClick={() => void reloadEvents()}>
              {ui.apiErrors.retry}
            </button>
          </div>
        ) : (
          <>
            {eventsError ? (
              <div className={styles.actions} role="alert">
                <p className={styles.error}>
                  {eventsLoaded ? `${ui.apiErrors.refreshFailed} ` : null}
                  {describeApiError(eventsError, ui)}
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
                      <button
                        disabled={pendingAction !== null}
                        onClick={() => void handleAssign(event.id)}
                        type="button"
                      >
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
                onChange={(event) => {
                  editRevision.current += 1;
                  setSelected((current) =>
                    current
                      ? { ...current, session: { ...current.session, title: event.target.value } }
                      : current
                  );
                }}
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
                <button
                  disabled={pendingAction !== null}
                  onClick={() => void handleSave()}
                  type="button"
                >
                  {copy.save}
                </button>
                {selected.session.status === 'collecting' ? (
                  <button
                    disabled={pendingAction !== null}
                    onClick={() => void handleFinish()}
                    type="button"
                  >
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
                    <button
                      disabled={pendingAction !== null}
                      onClick={() => void handleExclude(event.id)}
                      type="button"
                    >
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
