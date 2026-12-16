import { useMemo, useState, useCallback, useEffect } from 'react';
import {
  createResearchReport,
  createBacktestReportFull,
  mapBacktestResultToReport,
  type LanguageCode,
  type ResearchJob,
  type ResearchReport,
  type BacktestReportFull,
  type StrategyRow,
} from '../appData';
import { fetchReports, fetchReport, type ApiReportSummary } from '../api/reports';
import { fetchTask, type ApiTask } from '../api/tasks';
import { ApiError } from '../api/client';
import { hrefFor, readLocation, type ResearchLocation } from '../navigation';
import { useApi } from './useApi';

function useDetail<T>(id: string | undefined, fetcher: (id: string) => Promise<T>) {
  const [result, setResult] = useState<{ id: string; data?: T; error?: 'missing' | 'error' }>();
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setResult(undefined);
    fetcher(id).then(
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
    };
  }, [id, fetcher]);
  return {
    data: result?.id === id ? result?.data : undefined,
    error: result?.id === id ? result?.error : undefined,
    loading: Boolean(id && result?.id !== id),
  };
}

const listReports = () => fetchReports({ limit: 50 });

function formatReportTime(language: LanguageCode): string {
  return new Date().toLocaleTimeString(language === 'zh' ? 'zh-CN' : 'en-US', { hour12: false });
}

function formatDate(ts: number): string {
  const date = new Date(ts);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function useResearchWorkflow(language: LanguageCode) {
  const [location, setLocation] = useState(() => readLocation(window.location.search));
  const [reports, setReports] = useState<ResearchReport[]>([]);
  const [backtestReports, setBacktestReports] = useState<BacktestReportFull[]>([]);
  const reportList = useApi<ApiReportSummary[]>(
    listReports,
    ['backtest', 'jobs'].includes(location.page)
  );
  const reportId = location.page === 'backtest' ? location.reportId : undefined;
  const taskId = location.page === 'jobs' ? location.taskId : undefined;
  const localReport = reports.find((report) => report.id === reportId);
  const reportDetail = useDetail(localReport ? undefined : reportId, fetchReport);
  const taskDetail = useDetail<ApiTask>(taskId, fetchTask);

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

  const activeReport = useMemo(() => {
    if (localReport) return localReport;
    const detail = reportDetail.data;
    if (!detail) return undefined;
    return createResearchReport(
      {
        id: detail.id,
        jobId: detail.taskId,
        sequence: 1,
        generatedAt: new Date(detail.createdAt).toLocaleTimeString(
          language === 'zh' ? 'zh-CN' : 'en-US'
        ),
      },
      language
    );
  }, [localReport, reportDetail.data, language]);

  const activeBacktestReport = useMemo(() => {
    if (localReport)
      return backtestReports.find((report) => report.id === `backtest-full-${reportId}`);
    const detail = reportDetail.data;
    if (!detail?.reportData) return undefined;
    return createBacktestReportFull({
      ...detail.reportData,
      id: `backtest-full-${detail.id}`,
      taskId: detail.taskId,
      status: 'completed',
      generatedAt: activeReport?.generatedAt,
      strategyName: detail.strategyName,
    });
  }, [activeReport, backtestReports, localReport, reportDetail.data, reportId]);

  const reportJobIds = [
    ...reports.map((report) => report.jobId),
    ...(reportList.data ?? []).map((report) => report.taskId),
  ];

  const reportOptions = [
    ...new Map(
      [
        ...(reportList.data ?? []).map((report) => ({
          id: `backtest-full-${report.id}`,
          strategyName: report.strategyName,
          generatedAt: new Date(report.createdAt).toLocaleDateString(language),
        })),
        ...backtestReports,
        ...(activeBacktestReport ? [activeBacktestReport] : []),
      ].map((report) => [report.id, report])
    ).values(),
  ];

  function handleNavClick(pageId: string) {
    const next = readLocation(hrefFor({ page: pageId } as ResearchLocation));
    if (next.page === pageId) navigate(next);
  }

  /** 注册回测结果（从 WorkspacePage 回流，让"回测报告"和"任务中心"可见） */
  const registerBacktestResult = useCallback(
    (params: {
      taskId: string;
      reportId?: string;
      taskResult: Record<string, unknown> | undefined;
      strategy: StrategyRow;
      config: {
        symbol: string;
        timeframe: string;
        initialCash: number;
        startTs: number;
        endTs: number;
      };
    }) => {
      const { taskId, taskResult, strategy, config } = params;
      const generatedAt = formatReportTime(language);
      const persistedReportId = params.reportId;
      const reportId = persistedReportId ?? `report-${Date.now()}`;
      const fullReportId = `backtest-full-${reportId}`;

      const nextReport = createResearchReport(
        {
          id: reportId,
          jobId: taskId,
          mode: strategy.category ?? 'non_factor',
          sequence: reports.length + 1,
          strategy,
          generatedAt,
        },
        language
      );

      const nextBacktestReport = mapBacktestResultToReport(
        { backtestResult: taskResult },
        {
          id: fullReportId,
          taskId,
          status: 'completed',
          generatedAt,
          strategyName: strategy.name,
          overview: {
            name: strategy.name,
            version: strategy.version ?? '',
            logic: strategy.description ?? '',
            instruments: [config.symbol],
            timeRange: {
              start: formatDate(config.startTs),
              end: formatDate(config.endTs),
            },
            frequency: config.timeframe,
            benchmark: '',
            strategyCategory: strategy.kind ?? 'timing',
          },
          dataParams: {
            dataSource: 'local',
            adjustmentType: '',
            fee: { commission: 0, stampTax: 0 },
            slippage: { model: 'fixed', value: 0.001 },
            capital: {
              initialCash: config.initialCash,
              maxLeverage: 1.0,
              positionLimit: 0.95,
            },
            params: (strategy.params ?? []).map((param) => ({
              label: param.label,
              value: String(param.default),
            })),
          },
        }
      );

      setReports((current) => [nextReport, ...current]);
      setBacktestReports((current) => [nextBacktestReport, ...current]);
      navigate({ page: 'backtest', reportId });
    },
    [language, navigate, reports.length]
  );

  function handleViewReport(job: ResearchJob) {
    const report =
      reports.find((item) => item.jobId === job.id) ??
      reportList.data?.find((item) => item.taskId === job.id);
    if (report) navigate({ page: 'backtest', reportId: report.id });
  }

  function handleSwitchBacktestReport(id: string) {
    if (id.startsWith('backtest-full-'))
      navigate({ page: 'backtest', reportId: id.slice('backtest-full-'.length) });
  }

  return {
    state: { activePage: location.page },
    location,
    navigate,
    reportList,
    reportDetail,
    taskDetail,
    activeReport,
    activeBacktestReport,
    backtestReports,
    reportJobIds,
    reportOptions,
    handleNavClick,
    registerBacktestResult,
    handleViewReport,
    handleSwitchBacktestReport,
  };
}
