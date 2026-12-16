import { Suspense, lazy, useMemo } from 'react';
import { useLanguage, usePageContent } from './hooks/useLanguage';
import { useResearchWorkflow } from './hooks/useResearchWorkflow';
import {
  useStrategies,
  canEnterWorkspace,
  workspaceUnavailableReason,
} from './hooks/useStrategies';
import { useTasks } from './hooks/useTasks';
import { ErrorBoundary } from './components/error-boundary';
import { MetricCard } from './components/common';
import { ReportSummary } from './components/report-summary';
import { LanguageSettings } from './components/settings';
import { ActivityFeed } from './components/activity-feed';
import { StrategyPage } from './components/strategy-page';
import { WorkspacePage } from './components/workspace-page';
import { BacktestHistory } from './components/backtest-history';
import { DataCoveragePanel } from './components/data-coverage';
import { JobList } from './components/jobs';
import { ResearchPage } from './components/research-page';
import { followLink, hrefFor, type ResearchLocation } from './navigation';
import type { ApiTask } from './api/tasks';
import type { ResearchJob, JobTemplate } from './appData';
import layout from './styles/layout.module.css';
import nav from './styles/nav.module.css';
import hero from './styles/hero.module.css';
import infoPanelStyles from './styles/info-panel.module.css';
import './styles/tokens.css';

const FullReport = lazy(() =>
  import('./components/report').then((module) => ({ default: module.FullReport }))
);

export default function App() {
  const { language, handleLanguageChange, navItems, ui, researchCopy, reportUiCopy } =
    useLanguage();
  const { strategies, loading: strategiesLoading, error: strategiesError } = useStrategies();
  const { tasks: apiTasks, loading: tasksLoading, error: tasksError } = useTasks();
  const {
    state,
    location,
    navigate,
    reportList,
    reportDetail,
    taskDetail,
    activeReport,
    activeBacktestReport,
    backtestReports,
    reportJobIds,
    registerBacktestResult,
    handleViewReport,
    handleSwitchBacktestReport,
  } = useResearchWorkflow(language);
  const workspaceEntryStrategy =
    location.page === 'workspace'
      ? strategies.find((strategy) => strategy.id === location.strategyId)
      : undefined;
  const link = (target: ResearchLocation, label: string) => (
    <a href={hrefFor(target)} onClick={(event) => followLink(event, () => navigate(target))}>
      {label}
    </a>
  );
  const detailMessage = (detail: { loading: boolean; error?: 'missing' | 'error' }) =>
    detail.loading
      ? ui.navigation.loading
      : detail.error === 'missing'
        ? ui.navigation.notFound
        : ui.navigation.loadError;
  const { activePage } = usePageContent(state.activePage, language);

  // 将 API 任务映射为 ResearchJob 并与本地任务合并
  const { allJobs, activeJob } = useMemo(() => {
    // 策略 id → 显示名映射（用于刷新后从 API 任务还原真实策略名）
    const strategyNameById = new Map(strategies.map((s) => [s.id, s.name]));
    function mapTask(task: ApiTask): ResearchJob {
      const strategyId = (task.payload.strategy as string) ?? '';
      const strategyName = strategyNameById.get(strategyId) ?? strategyId;
      return {
        id: task.id,
        name: strategyName || `${task.type} #${task.id}`,
        kind: task.type,
        state: task.status,
        progress:
          task.progress ?? (task.status === 'completed' ? 100 : task.status === 'running' ? 50 : 0),
        strategyName,
        errorMessage: task.error,
        mode: 'non_factor',
        template: task.type as JobTemplate,
      };
    }
    return {
      allJobs: apiTasks.map(mapTask),
      activeJob: taskDetail.data ? mapTask(taskDetail.data) : undefined,
    };
  }, [apiTasks, strategies, taskDetail.data]);

  const isGeneratedReportPage = state.activePage === 'backtest' && Boolean(activeReport);
  const pageTitle = isGeneratedReportPage && activeReport ? activeReport.title : activePage.title;
  const pageStatus =
    state.activePage === 'workspace'
      ? activePage.status
      : isGeneratedReportPage && activeReport
        ? activeReport.status
        : activePage.status;
  const heroMetrics = useMemo(() => {
    if (state.activePage === 'workspace') return activePage.heroMetrics;
    if (isGeneratedReportPage && activeBacktestReport) {
      const rm = activeBacktestReport.returnMetrics;
      const rs = activeBacktestReport.riskAdjMetrics;
      return [
        {
          label: '年化收益',
          value: `${(rm.annualizedReturn * 100).toFixed(1)}%`,
          tone: rm.annualizedReturn > 0 ? ('good' as const) : ('warn' as const),
        },
        {
          label: '最大回撤',
          value: `${(activeBacktestReport.riskMetrics.maxDrawdown * 100).toFixed(1)}%`,
          tone: 'warn' as const,
        },
        {
          label: '夏普比率',
          value: rs.sharpeRatio.toFixed(2),
          tone: rs.sharpeRatio > 1 ? ('good' as const) : ('warn' as const),
        },
        {
          label: '交易次数',
          value: activeBacktestReport.tradeStats.totalTrades.toLocaleString(),
          tone: 'info' as const,
        },
      ];
    }
    return activePage.heroMetrics;
  }, [state.activePage, isGeneratedReportPage, activeBacktestReport, activePage.heroMetrics]);
  const sections =
    state.activePage === 'workspace'
      ? activePage.sections
      : isGeneratedReportPage && activeReport
        ? activeReport.diagnostics
        : activePage.sections;

  return (
    <ErrorBoundary>
      <div id="app" className={`${layout.shell} ${layout.pageTransition}`} key={state.activePage}>
        <aside className={layout.sidebar}>
          <div className={layout.brand}>
            <span className={`${layout.brandIcon} pulseGlow`}>Q</span>
            <div>
              <strong className={layout.brandName}>QuantForge</strong>
              <small className={layout.brandTagline}>{ui.brandTagline}</small>
            </div>
          </div>
          <nav aria-label={ui.navAriaLabel} className={nav.navList}>
            {navItems
              .filter((item) => item.id === 'dashboard' || item.id === 'settings')
              .map((item) => (
                <div key={item.id}>
                  {link({ page: item.id as 'dashboard' | 'settings' }, item.label)}
                </div>
              ))}
          </nav>
        </aside>
        <main className={layout.mainShell}>
          <header className={layout.topbar}>
            <nav aria-label={ui.navAriaLabel} className={nav.topNav}>
              {navItems
                .filter(
                  (item) =>
                    item.id !== 'workspace' &&
                    item.id !== 'factor-lab' &&
                    item.id !== 'experiments' &&
                    item.id !== 'dashboard' &&
                    item.id !== 'settings'
                )
                .map((item) => {
                  const target = { page: item.id } as ResearchLocation;
                  return (
                    <a
                      className={`${nav.navItem} ${item.id === state.activePage ? nav.navItemActive : ''}`}
                      aria-current={item.id === state.activePage ? 'page' : undefined}
                      data-page={item.id}
                      key={item.id}
                      href={hrefFor(target)}
                      onClick={(event) => followLink(event, () => navigate(target))}
                    >
                      <span className={nav.navLabel}>{item.label}</span>
                    </a>
                  );
                })}
            </nav>
            <div className={layout.topbarStatus}>
              <span className={`${layout.statusLight} statusPulse`} />
              <span>{pageStatus}</span>
            </div>
          </header>
          <section className={hero.hero}>
            <div>
              <p className={hero.heroEyebrow}>{ui.heroEyebrow}</p>
              <h1 className={hero.heroTitle}>{pageTitle}</h1>
              <span className={hero.heroSubtitle}>{activePage.subtitle}</span>
            </div>
            <div className={hero.metricGrid}>
              {heroMetrics.map((metric) => (
                <MetricCard key={metric.label} metric={metric} />
              ))}
            </div>
          </section>
          {state.activePage === 'settings' && (
            <LanguageSettings language={language} onChange={handleLanguageChange} ui={ui} />
          )}
          <section className={layout.contentGrid}>
            <div className={layout.primaryColumn}>
              {isGeneratedReportPage && activeReport ? (
                activeBacktestReport ? (
                  <Suspense fallback={<ReportSummary report={activeReport} ui={ui} />}>
                    <FullReport
                      report={activeBacktestReport}
                      ui={reportUiCopy}
                      allReports={backtestReports}
                      onSwitchReport={handleSwitchBacktestReport}
                    />
                  </Suspense>
                ) : (
                  <>
                    <ReportSummary report={activeReport} ui={ui} />
                  </>
                )
              ) : (
                <>
                  {location.page === 'workspace' && (
                    <>
                      {link({ page: 'strategy' }, ui.navigation.chooseStrategy)}
                      {location.strategyId &&
                        (strategiesLoading ? (
                          <p>{ui.navigation.loading}</p>
                        ) : strategiesError ? (
                          <p>{ui.navigation.loadError}</p>
                        ) : !workspaceEntryStrategy ? (
                          <p>{ui.navigation.notFound}</p>
                        ) : !canEnterWorkspace(workspaceEntryStrategy) ? (
                          <p>{workspaceUnavailableReason(workspaceEntryStrategy, ui)}</p>
                        ) : (
                          <WorkspacePage
                            key={workspaceEntryStrategy.id}
                            strategy={workspaceEntryStrategy}
                            onBack={() => navigate({ page: 'strategy' })}
                            language={language}
                            ui={ui}
                            onBacktestComplete={(result) =>
                              registerBacktestResult({
                                ...result,
                                strategy: workspaceEntryStrategy,
                              })
                            }
                          />
                        ))}
                    </>
                  )}
                  {location.page === 'dashboard' && <ActivityFeed jobs={allJobs} ui={ui} />}
                  {location.page === 'strategy' &&
                    (strategiesLoading ? (
                      <p>{ui.navigation.loading}</p>
                    ) : strategiesError ? (
                      <p>{ui.navigation.loadError}</p>
                    ) : (
                      <StrategyPage
                        strategies={strategies}
                        onEnterWorkspace={(strategy) =>
                          navigate({ page: 'workspace', strategyId: strategy.id })
                        }
                        ui={ui}
                        language={language}
                      />
                    ))}
                  {location.page === 'backtest' &&
                    (location.reportId ? (
                      <p>{detailMessage(reportDetail)}</p>
                    ) : location.runId ? (
                      <p>{ui.navigation.runUnavailable}</p>
                    ) : reportList.loading ? (
                      <p>{ui.navigation.loading}</p>
                    ) : reportList.error ? (
                      <p>{ui.navigation.loadError}</p>
                    ) : (
                      <BacktestHistory
                        reports={reportList.data ?? []}
                        navigate={navigate}
                        ui={ui}
                        language={language}
                      />
                    ))}
                  {location.page === 'data' && <DataCoveragePanel ui={ui} />}
                  {location.page === 'jobs' &&
                    (location.taskId ? (
                      activeJob ? (
                        <JobList
                          jobs={[activeJob]}
                          onViewReport={handleViewReport}
                          reportJobIds={reportJobIds}
                          ui={ui}
                        />
                      ) : (
                        <p>{detailMessage(taskDetail)}</p>
                      )
                    ) : tasksLoading ? (
                      <p>{ui.navigation.loading}</p>
                    ) : tasksError ? (
                      <p>{ui.navigation.loadError}</p>
                    ) : allJobs.length === 0 ? (
                      <p>{ui.navigation.emptyTasks}</p>
                    ) : (
                      <JobList
                        jobs={allJobs}
                        taskLink={(job) => link({ page: 'jobs', taskId: job.id }, job.name)}
                        onViewReport={handleViewReport}
                        reportJobIds={reportJobIds}
                        ui={ui}
                      />
                    ))}
                  {location.page === 'research' && <ResearchPage copy={researchCopy} />}
                </>
              )}
            </div>
            <div className={layout.secondaryColumn}>
              {sections.map((section) => (
                <InfoPanel key={section.title} section={section} />
              ))}
            </div>
          </section>
        </main>
      </div>
    </ErrorBoundary>
  );
}

function InfoPanel({ section }: { section: { title: string; items: string[] } }) {
  return (
    <section className={infoPanelStyles.infoPanel}>
      <h3>{section.title}</h3>
      <div className={infoPanelStyles.chipRow}>
        {section.items.map((item) => (
          <span className={infoPanelStyles.chip} key={item}>
            {item}
          </span>
        ))}
      </div>
    </section>
  );
}
