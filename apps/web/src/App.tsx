import { useMemo } from 'react';
import { useLanguage, usePageContent } from './hooks/useLanguage';
import { useResearchWorkflow } from './hooks/useResearchWorkflow';
import {
  useStrategies,
  canEnterWorkspace,
  workspaceUnavailableReason,
} from './hooks/useStrategies';
import { useTasks } from './hooks/useTasks';
import type { ApiStateError } from './hooks/useApi';
import { describeApiError } from './api/error-copy';
import { ErrorBoundary } from './components/error-boundary';
import { PersistedReport } from './components/persisted-report';
import { LanguageSettings } from './components/settings';
import { ActivityFeed } from './components/activity-feed';
import { StrategyPage } from './components/strategy-page';
import { RunWorkspace, RunPage, RunHistory } from './components/run-workspace';
import { ExperimentTable } from './components/experiment-table';
import { BacktestHistory } from './components/backtest-history';
import { DataCoveragePanel } from './components/data-coverage';
import { JobList } from './components/jobs';
import { labels } from './data/run-copy';
import { ResearchPage } from './components/research-page';
import { followLink, hrefFor, type ResearchLocation } from './navigation';
import type { ApiTask } from './api/tasks';
import type { ResearchJob, JobTemplate } from './appData';
import buttons from './styles/buttons.module.css';
import layout from './styles/layout.module.css';
import nav from './styles/nav.module.css';
import hero from './styles/hero.module.css';
import './styles/tokens.css';

export default function App() {
  const { language, handleLanguageChange, navItems, ui, researchCopy } = useLanguage();
  const {
    strategies,
    loading: strategiesLoading,
    error: strategiesError,
    reload: reloadStrategies,
  } = useStrategies();
  const {
    tasks: apiTasks,
    loading: tasksLoading,
    error: tasksError,
    reload: reloadTasks,
  } = useTasks();
  const {
    state,
    location,
    navigate,
    reportList,
    reportDetail,
    taskDetail,
    reportJobIds,
    handleViewReport,
  } = useResearchWorkflow(language);
  const workspaceEntryStrategy =
    location.page === 'workspace'
      ? strategies.find((strategy) => strategy.id === location.strategyId)
      : undefined;
  const link = (target: ResearchLocation, label: string) => (
    <a
      className={buttons.secondaryAction}
      href={hrefFor(target)}
      onClick={(event) => followLink(event, () => navigate(target))}
    >
      {label}
    </a>
  );
  const detailFallback = (detail: {
    loading: boolean;
    missing: boolean;
    error: ApiStateError | null;
    reload: () => Promise<void>;
  }) => {
    if (detail.loading) return <p role="status">{ui.navigation.loading}</p>;
    if (detail.missing) return <p role="alert">{ui.navigation.notFound}</p>;
    if (detail.error) {
      return (
        <div role="alert">
          <p>{describeApiError(detail.error, ui)}</p>
          <button type="button" onClick={() => void detail.reload()}>
            {ui.apiErrors.retry}
          </button>
        </div>
      );
    }
    return null;
  };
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
        name: strategyName || labels(language).task,
        kind: task.type,
        state: task.status,
        progress: task.progress,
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
  }, [apiTasks, strategies, taskDetail.data, language]);

  const pageTitle = reportDetail.data?.strategyName ?? activePage.title;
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
              .map((item) => {
                const target = { page: item.id as 'dashboard' | 'settings' };
                return (
                  <a
                    className={`${nav.navItem} ${item.id === state.activePage ? nav.navItemActive : ''}`}
                    aria-current={item.id === state.activePage ? 'page' : undefined}
                    key={item.id}
                    href={hrefFor(target)}
                    onClick={(event) => followLink(event, () => navigate(target))}
                  >
                    <span className={nav.navLabel}>{item.label}</span>
                  </a>
                );
              })}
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
          </header>
          <section className={hero.hero}>
            <div>
              <p className={hero.heroEyebrow}>{ui.heroEyebrow}</p>
              <h1 className={hero.heroTitle}>{pageTitle}</h1>
              <span className={hero.heroSubtitle}>{activePage.subtitle}</span>
            </div>
          </section>
          {state.activePage === 'settings' && (
            <LanguageSettings language={language} onChange={handleLanguageChange} ui={ui} />
          )}
          <section className={layout.contentGrid}>
            <div className={layout.primaryColumn}>
              {reportDetail.data ? (
                <PersistedReport report={reportDetail.data} language={language} />
              ) : (
                <>
                  {location.page === 'workspace' && (
                    <>
                      {link({ page: 'strategy' }, ui.navigation.chooseStrategy)}
                      {location.strategyId &&
                        (strategiesLoading ? (
                          <p role="status">{ui.navigation.loading}</p>
                        ) : strategiesError ? (
                          <div role="alert">
                            <p>{describeApiError(strategiesError, ui)}</p>
                            <button type="button" onClick={() => void reloadStrategies()}>
                              {ui.apiErrors.retry}
                            </button>
                          </div>
                        ) : !workspaceEntryStrategy ? (
                          <p>{ui.navigation.notFound}</p>
                        ) : !canEnterWorkspace(workspaceEntryStrategy) ? (
                          <p>{workspaceUnavailableReason(workspaceEntryStrategy, ui)}</p>
                        ) : (
                          <RunWorkspace
                            key={workspaceEntryStrategy.id}
                            strategy={workspaceEntryStrategy}
                            language={language}
                            ui={ui}
                            navigate={navigate}
                            runId={location.runId}
                          />
                        ))}
                    </>
                  )}
                  {location.page === 'dashboard' && <ActivityFeed jobs={allJobs} ui={ui} />}
                  {location.page === 'strategy' &&
                    (strategiesLoading ? (
                      <p role="status">{ui.navigation.loading}</p>
                    ) : strategiesError ? (
                      <div role="alert">
                        <p>{describeApiError(strategiesError, ui)}</p>
                        <button type="button" onClick={() => void reloadStrategies()}>
                          {ui.apiErrors.retry}
                        </button>
                      </div>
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
                      detailFallback(reportDetail)
                    ) : location.runId ? (
                      <RunPage language={language} navigate={navigate} runId={location.runId} />
                    ) : (
                      <>
                        <RunHistory language={language} />
                        {reportList.loading && !reportList.loaded ? (
                          <p role="status">{ui.navigation.loading}</p>
                        ) : reportList.error && !reportList.loaded ? (
                          <div role="alert">
                            <p>{describeApiError(reportList.error, ui)}</p>
                            <button
                              type="button"
                              onClick={() => void reportList.reload()}
                            >
                              {ui.apiErrors.retry}
                            </button>
                          </div>
                        ) : reportList.loaded ? (
                          <>
                            {reportList.loading ? (
                              <p role="status">{ui.navigation.loading}</p>
                            ) : null}
                            {reportList.error ? (
                              <div role="alert">
                                <p>
                                  {ui.apiErrors.refreshFailed}{' '}
                                  {describeApiError(reportList.error, ui)}
                                </p>
                                <button
                                  type="button"
                                  onClick={() => void reportList.reload()}
                                >
                                  {ui.apiErrors.retry}
                                </button>
                              </div>
                            ) : null}
                            <BacktestHistory
                              reports={reportList.data ?? []}
                              navigate={navigate}
                              ui={ui}
                              language={language}
                            />
                            <ExperimentTable reports={reportList.data ?? []} ui={ui} />
                          </>
                        ) : (
                          <p role="status">{ui.navigation.loading}</p>
                        )}
                      </>
                    ))}
                  {location.page === 'data' && <DataCoveragePanel ui={ui} />}
                  {location.page === 'jobs' &&
                    (location.taskId ? (
                      taskDetail.data && activeJob ? (
                        <>
                          {taskDetail.error ? (
                            <div role="alert">
                              <p>
                                {ui.apiErrors.refreshFailed}{' '}
                                {describeApiError(taskDetail.error, ui)}
                              </p>
                              <button
                                type="button"
                                onClick={() => void taskDetail.reload()}
                              >
                                {ui.apiErrors.retry}
                              </button>
                            </div>
                          ) : null}
                          {taskDetail.data.runId && (
                            <RunPage
                              language={language}
                              navigate={navigate}
                              runId={taskDetail.data.runId}
                              taskId={location.taskId}
                            />
                          )}
                          <JobList
                            jobs={[activeJob]}
                            onViewReport={handleViewReport}
                            reportJobIds={reportJobIds}
                            ui={ui}
                          />
                        </>
                      ) : (
                        detailFallback(taskDetail)
                      )
                    ) : tasksLoading && !tasksError && apiTasks.length === 0 ? (
                      <p role="status">{ui.navigation.loading}</p>
                    ) : tasksError && apiTasks.length === 0 ? (
                      <div role="alert">
                        <p>{describeApiError(tasksError, ui)}</p>
                        <button type="button" onClick={() => void reloadTasks()}>
                          {ui.apiErrors.retry}
                        </button>
                      </div>
                    ) : (
                      <>
                        {tasksError ? (
                          <div role="alert">
                            <p>
                              {ui.apiErrors.refreshFailed} {describeApiError(tasksError, ui)}
                            </p>
                            <button type="button" onClick={() => void reloadTasks()}>
                              {ui.apiErrors.retry}
                            </button>
                          </div>
                        ) : null}
                        {allJobs.length === 0 ? (
                          <p>{ui.navigation.emptyTasks}</p>
                        ) : (
                          <JobList
                            jobs={allJobs}
                            taskLink={(job) => link({ page: 'jobs', taskId: job.id }, job.name)}
                            onViewReport={handleViewReport}
                            reportJobIds={reportJobIds}
                            ui={ui}
                          />
                        )}
                      </>
                    ))}
                  {location.page === 'research' && (
                    <ResearchPage
                      key={location.strategyId}
                      copy={researchCopy}
                      language={language}
                      strategies={strategies}
                      strategyId={location.strategyId}
                      onFilter={(strategyId) => navigate({ page: 'research', strategyId })}
                      strategiesLoading={strategiesLoading}
                      strategiesError={strategiesError}
                      reloadStrategies={reloadStrategies}
                    />
                  )}
                </>
              )}
            </div>
          </section>
        </main>
      </div>
    </ErrorBoundary>
  );
}
