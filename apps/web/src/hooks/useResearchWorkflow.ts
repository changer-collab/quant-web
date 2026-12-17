import { useState, useCallback, useEffect } from 'react';
import type { LanguageCode, ResearchJob } from '../appData';
import { fetchReports, fetchReport, type ApiReportSummary } from '../api/reports';
import { fetchTask, type ApiTask } from '../api/tasks';
import { ApiError } from '../api/client';
import { hrefFor, readLocation, type ResearchLocation } from '../navigation';
import { useApi } from './useApi';

function useDetail<T>(
  id: string | undefined,
  fetcher: (id: string, signal?: AbortSignal) => Promise<T>
) {
  const [result, setResult] = useState<{ id: string; data?: T; error?: 'missing' | 'error' }>();
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    let cancelled = false;
    setResult(undefined);
    fetcher(id, controller.signal).then(
      (data) => {
        if (!cancelled) setResult(data ? { id, data } : { id, error: 'missing' });
      },
      (error: unknown) => {
        if (!cancelled)
          setResult({
            id,
            error: error instanceof ApiError && error.status === 404 ? 'missing' : 'error',
          });
      }
    );
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [id, fetcher]);
  return {
    data: result?.id === id ? result?.data : undefined,
    error: result?.id === id ? result?.error : undefined,
    loading: Boolean(id && result?.id !== id),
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
