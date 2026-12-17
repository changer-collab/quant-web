import { useCallback, useEffect, useRef, useState } from 'react';
import {
  addManualInspiration,
  assignResearchEvent,
  excludeResearchEvent,
  fetchResearchSession,
  fetchResearchSessions,
  fetchUnassignedResearchEvents,
  finishResearchSession,
  updateResearchSession,
  type ResearchCandidate,
  type ResearchEvent,
  type ResearchSession,
  type ResearchSessionDetail,
} from '../api/research';
import { toApiStateError } from '../api/error-copy';
import type { ApiStateError } from './useApi';

interface ResourceState<T> {
  data: T | null;
  loading: boolean;
  error: ApiStateError | null;
  loaded: boolean;
}

function initialResource<T>(): ResourceState<T> {
  return { data: null, loading: true, error: null, loaded: false };
}

export function useResearchSessions() {
  const [sessionState, setSessionState] =
    useState<ResourceState<ResearchSession[]>>(initialResource);
  const [eventState, setEventState] =
    useState<ResourceState<ResearchEvent[]>>(initialResource);
  const mountedRef = useRef(true);
  const sessionSeqRef = useRef(0);
  const eventSeqRef = useRef(0);
  const sessionControllerRef = useRef<AbortController | null>(null);
  const eventControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      sessionSeqRef.current += 1;
      eventSeqRef.current += 1;
      sessionControllerRef.current?.abort();
      eventControllerRef.current?.abort();
      sessionControllerRef.current = null;
      eventControllerRef.current = null;
    };
  }, []);

  const invalidateSessionLoad = useCallback(() => {
    sessionSeqRef.current += 1;
    sessionControllerRef.current?.abort();
    sessionControllerRef.current = null;
  }, []);

  const applySessionLocally = useCallback((session: ResearchSession) => {
    setSessionState((prev) => {
      const list = prev.data ?? [];
      const exists = list.some((item) => item.id === session.id);
      return {
        ...prev,
        data: exists
          ? list.map((item) => (item.id === session.id ? session : item))
          : [session, ...list],
        error: null,
        loaded: true,
      };
    });
  }, []);

  const reloadSessions = useCallback(async (): Promise<void> => {
    if (!mountedRef.current) return;
    const sequence = ++sessionSeqRef.current;
    sessionControllerRef.current?.abort();
    const controller = new AbortController();
    sessionControllerRef.current = controller;
    setSessionState((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const data = await fetchResearchSessions(controller.signal);
      if (sessionControllerRef.current === controller) sessionControllerRef.current = null;
      if (!mountedRef.current || sequence !== sessionSeqRef.current) return;
      setSessionState({ data, loading: false, error: null, loaded: true });
    } catch (error) {
      if (sessionControllerRef.current === controller) sessionControllerRef.current = null;
      if (!mountedRef.current || sequence !== sessionSeqRef.current) return;
      setSessionState((prev) => ({
        ...prev,
        loading: false,
        error: toApiStateError(error),
      }));
    }
  }, []);

  const reloadEvents = useCallback(async (): Promise<void> => {
    if (!mountedRef.current) return;
    const sequence = ++eventSeqRef.current;
    eventControllerRef.current?.abort();
    const controller = new AbortController();
    eventControllerRef.current = controller;
    setEventState((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const data = await fetchUnassignedResearchEvents(controller.signal);
      if (eventControllerRef.current === controller) eventControllerRef.current = null;
      if (!mountedRef.current || sequence !== eventSeqRef.current) return;
      setEventState({ data, loading: false, error: null, loaded: true });
    } catch (error) {
      if (eventControllerRef.current === controller) eventControllerRef.current = null;
      if (!mountedRef.current || sequence !== eventSeqRef.current) return;
      setEventState((prev) => ({
        ...prev,
        loading: false,
        error: toApiStateError(error),
      }));
    }
  }, []);

  useEffect(() => {
    void reloadSessions();
    void reloadEvents();
  }, [reloadSessions, reloadEvents]);

  const getDetail = useCallback(async (id: string): Promise<ResearchSessionDetail> => {
    return fetchResearchSession(id);
  }, []);

  const save = useCallback(
    async (
      id: string,
      update: { title?: string; candidate?: ResearchCandidate }
    ): Promise<ResearchSession> => {
      const session = await updateResearchSession(id, update);
      invalidateSessionLoad();
      applySessionLocally(session);
      await reloadSessions();
      return session;
    },
    [applySessionLocally, invalidateSessionLoad, reloadSessions]
  );

  const finish = useCallback(
    async (id: string): Promise<ResearchSession> => {
      const session = await finishResearchSession(id);
      invalidateSessionLoad();
      applySessionLocally(session);
      await reloadSessions();
      return session;
    },
    [applySessionLocally, invalidateSessionLoad, reloadSessions]
  );

  const addIdea = useCallback(
    async (input: {
      strategy: string;
      title?: string;
      content: string;
    }): Promise<ResearchSession> => {
      const result = await addManualInspiration(input);
      invalidateSessionLoad();
      applySessionLocally(result.session);
      await Promise.all([reloadSessions(), reloadEvents()]);
      return result.session;
    },
    [applySessionLocally, invalidateSessionLoad, reloadEvents, reloadSessions]
  );

  const exclude = useCallback(
    async (sessionId: string, eventId: string): Promise<void> => {
      await excludeResearchEvent(sessionId, eventId);
      await Promise.all([reloadSessions(), reloadEvents()]);
    },
    [reloadEvents, reloadSessions]
  );

  const assign = useCallback(
    async (sessionId: string, eventId: string): Promise<void> => {
      await assignResearchEvent(sessionId, eventId);
      await Promise.all([reloadSessions(), reloadEvents()]);
    },
    [reloadEvents, reloadSessions]
  );

  return {
    sessions: sessionState.data ?? [],
    sessionsLoading: sessionState.loading,
    sessionsError: sessionState.error,
    sessionsLoaded: sessionState.loaded,
    sessionsRefreshError: sessionState.loaded ? sessionState.error : null,
    reloadSessions,
    unassignedEvents: eventState.data ?? [],
    eventsLoading: eventState.loading,
    eventsError: eventState.error,
    eventsLoaded: eventState.loaded,
    eventsRefreshError: eventState.loaded ? eventState.error : null,
    reloadEvents,
    getDetail,
    save,
    finish,
    addIdea,
    exclude,
    assign,
  };
}
