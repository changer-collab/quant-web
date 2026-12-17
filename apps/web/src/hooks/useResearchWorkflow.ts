import { useState, useCallback, useEffect, useRef } from 'react';
import type { LanguageCode, ResearchJob } from '../appData';
import { fetchReports, fetchReport, type ApiReportSummary } from '../api/reports';
import { fetchTask, type ApiTask } from '../api/tasks';
import { getApiErrorKind } from '../api/client';
import { isNotFoundApiError, toApiStateError } from '../api/error-copy';
import { hrefFor, readLocation, type ResearchLocation } from '../navigation';
import { useApi, type ApiStateError } from './useApi';

export interface DetailState<T> {
  data: T | null;
  error: ApiStateError | null;
  missing: boolean;
  loading: boolean;
  reload: () => Promise<void>;
}

function useDetail<T>(
  id: string | undefined,
  fetcher: (id: string, signal?: AbortSignal) => Promise<T>
): DetailState<T> {
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const activeIdRef = useRef(id);
  activeIdRef.current = id;
  const mountedRef = useRef(true);
  const sequenceRef = useRef(0);
  const controllerRef = useRef<AbortController | null>(null);
  const lastIdRef = useRef(id);
  const [state, setState] = useState<{
    id: string | undefined;
    data: T | null;
    error: ApiStateError | null;
    missing: boolean;
    loading: boolean;
  }>(() => ({
    id,
    data: null,
    error: null,
    missing: false,
    loading: Boolean(id),
  }));

  if (lastIdRef.current !== id) {
    lastIdRef.current = id;
    sequenceRef.current += 1;
    setState({
      id,
      data: null,
      error: null,
      missing: false,
      loading: Boolean(id),
    });
  }

  const load = useCallback(async () => {
    const currentId = activeIdRef.current;
    if (!currentId || !mountedRef.current) return;
    const sequence = ++sequenceRef.current;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setState((prev) =>
      prev.id === currentId
        ? { ...prev, loading: true, error: null, missing: false }
        : {
            id: currentId,
            data: null,
            error: null,
            missing: false,
            loading: true,
          }
    );
    try {
      const data = await fetcherRef.current(currentId, controller.signal);
      if (controllerRef.current === controller) controllerRef.current = null;
      if (
        !mountedRef.current ||
        sequence !== sequenceRef.current ||
        activeIdRef.current !== currentId
      ) {
        return;
      }
      if (data) {
        setState({
          id: currentId,
          data,
          error: null,
          missing: false,
          loading: false,
        });
      } else {
        setState({
          id: currentId,
          data: null,
          error: null,
          missing: true,
          loading: false,
        });
      }
    } catch (err) {
      if (controllerRef.current === controller) controllerRef.current = null;
      if (
        !mountedRef.current ||
        sequence !== sequenceRef.current ||
        activeIdRef.current !== currentId
      ) {
        return;
      }
      if (getApiErrorKind(err) === 'aborted') {
        setState((prev) =>
          prev.id === currentId ? { ...prev, loading: false } : prev
        );
        return;
      }
      const error = toApiStateError(err);
      const missing = isNotFoundApiError(err);
      setState((prev) => ({
        id: currentId,
        data: missing ? null : prev.id === currentId ? prev.data : null,
        error,
        missing,
        loading: false,
      }));
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      sequenceRef.current += 1;
      controllerRef.current?.abort();
      controllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!id) {
      sequenceRef.current += 1;
      controllerRef.current?.abort();
      controllerRef.current = null;
      return;
    }
    void load();
    return () => {
      sequenceRef.current += 1;
      controllerRef.current?.abort();
      controllerRef.current = null;
    };
  }, [id, load]);

  const current = state.id === id;
  return {
    data: current ? state.data : null,
    error: current ? state.error : null,
    missing: current ? state.missing : false,
    loading: Boolean(id && (!current || state.loading)),
    reload: load,
  };
}

const listReports = (signal: AbortSignal) => fetchReports({ limit: 50 }, signal);

export function useResearchWorkflow(_language: LanguageCode) {
  const [location, setLocation] = useState(() => readLocation(window.location.search));
  const reportList = useApi<ApiReportSummary[]>(
    listReports,
    ['backtest', 'jobs'].includes(location.page)
  );
  const reportDetail = useDetail(
    location.page === 'backtest' ? location.reportId : undefined,
    fetchReport
  );
  const taskDetail = useDetail<ApiTask>(
    location.page === 'jobs' ? location.taskId : undefined,
    fetchTask
  );
  useEffect(() => {
    const restore = () => setLocation(readLocation(window.location.search));
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, []);

  const navigate = useCallback((next: ResearchLocation) => {
    const href = hrefFor(next);
    if (window.location.search !== href) window.history.pushState(null, '', href);
    setLocation(next);
  }, []);

  function handleNavClick(pageId: string) {
    const next = readLocation(hrefFor({ page: pageId } as ResearchLocation));
    if (next.page === pageId) navigate(next);
  }

  const reportJobIds = reportList.data?.map((r) => r.taskId) ?? [];
  function handleViewReport(job: ResearchJob) {
    const report = reportList.data?.find((r) => r.taskId === job.id);
    if (report) navigate({ page: 'backtest', reportId: report.id });
  }
  return {
    state: { activePage: location.page },
    location,
    navigate,
    reportList,
    reportDetail,
    taskDetail,
    reportJobIds,
    handleNavClick,
    handleViewReport,
  };
}
