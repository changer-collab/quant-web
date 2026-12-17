import { useEffect, useRef, useState } from 'react';
import { fetchRun, retryRun, startRun, type RunDetail } from '../api/runs';
import { fetchTask, streamTask } from '../api/tasks';
import { getApiErrorKind } from '../api/client';
import { toApiStateError } from '../api/error-copy';
import type { ApiStateError } from './useApi';

export function useBacktestRun(
  runId: string | undefined,
  strategyId: string | undefined,
  onStart: (id: string) => void
) {
  const [run, setRun] = useState<RunDetail>();
  const [runError, setRunError] = useState<ApiStateError | null>(null);
  const [taskError, setTaskError] = useState<ApiStateError | null>(null);
  const [error, setError] = useState<ApiStateError | null>(null);
  const [progress, setProgress] = useState<number>();
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(Boolean(runId));
  const [revision, setRevision] = useState(0);
  const intent = useRef({ action: '', key: '' });
  const lock = useRef(false);
  const mountedRef = useRef(true);
  const activeRunIdRef = useRef(runId);
  activeRunIdRef.current = runId;
  const runDataRef = useRef(run);
  runDataRef.current = run;
  const strategyIdRef = useRef(strategyId);
  strategyIdRef.current = strategyId;
  const runSeqRef = useRef(0);
  const taskSeqRef = useRef(0);
  const runAbortRef = useRef<AbortController | null>(null);
  const taskAbortRef = useRef<AbortController | null>(null);
  const reloadTaskRef = useRef<() => void>(() => {});
  const lastRunIdRef = useRef(runId);

  if (lastRunIdRef.current !== runId) {
    lastRunIdRef.current = runId;
    setRun(undefined);
    setRunError(null);
    setTaskError(null);
    setError(null);
    setProgress(undefined);
    setLoading(Boolean(runId));
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      runSeqRef.current += 1;
      taskSeqRef.current += 1;
      runAbortRef.current?.abort();
      runAbortRef.current = null;
      taskAbortRef.current?.abort();
      taskAbortRef.current = null;
      reloadTaskRef.current = () => {};
    };
  }, []);

  useEffect(() => {
    const id = runId;
    let active = true;
    let close: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      if (close) {
        const current = close;
        close = undefined;
        current();
      }
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
    };
    if (!id) {
      setLoading(false);
      reloadTaskRef.current = () => {};
      return () => {
        active = false;
        stop();
      };
    }
    const currentId: string = id;
    setRunError(null);
    setTaskError(null);
    setLoading(true);

    const isActive = () => active && mountedRef.current && activeRunIdRef.current === id;

    async function readTask(detail: RunDetail): Promise<void> {
      const taskSeq = ++taskSeqRef.current;
      taskAbortRef.current?.abort();
      const controller = new AbortController();
      taskAbortRef.current = controller;
      stop();
      const isTaskActive = () =>
        isActive() && taskSeq === taskSeqRef.current && activeRunIdRef.current === id;
      try {
        const task = await fetchTask(detail.taskId, controller.signal);
        if (taskAbortRef.current === controller) taskAbortRef.current = null;
        if (!isTaskActive()) return;
        setTaskError(null);
        setProgress(task.progress);
        if (task.status === 'completed' || task.status === 'failed') {
          const latestController = new AbortController();
          runAbortRef.current?.abort();
          runAbortRef.current = latestController;
          try {
            const latest = await fetchRun(currentId, latestController.signal);
            if (runAbortRef.current === latestController) runAbortRef.current = null;
            if (!isTaskActive()) return;
            if (strategyIdRef.current && latest.strategyId !== strategyIdRef.current) {
              throw Error('STRATEGY_MISMATCH');
            }
            setRun((previous) => ({
              ...latest,
              reportId:
                latest.reportId ??
                (previous && previous.runId === currentId ? previous.reportId : undefined),
            }));
            setRunError(null);
            setLoading(false);
          } catch (latestError) {
            if (runAbortRef.current === latestController) runAbortRef.current = null;
            if (!isTaskActive()) return;
            if (getApiErrorKind(latestError) === 'aborted') return;
            setRunError(toApiStateError(latestError));
            setLoading(false);
          }
          return;
        }
        close = streamTask(
          task.id,
          (event) => {
            if (!isTaskActive() || event.taskId !== task.id) return;
            if (event.type === 'progress') setProgress(event.percent);
            if (event.type === 'result' && event.resultType === 'backtest' && event.resultId) {
              setRun((previous) => {
                const base = previous && previous.runId === id ? previous : detail;
                return { ...base, status: 'completed', reportId: event.resultId };
              });
            } else if (event.type === 'result' || event.type === 'error') {
              void readRun();
            }
          },
          () => {
            if (!isTaskActive()) return;
            if (timer !== undefined) clearTimeout(timer);
            timer = setTimeout(() => {
              timer = undefined;
              if (!isTaskActive()) return;
              void readRun();
            }, 800);
          }
        );
      } catch (taskFailure) {
        if (taskAbortRef.current === controller) taskAbortRef.current = null;
        if (!isTaskActive()) return;
        if (getApiErrorKind(taskFailure) === 'aborted') return;
        setTaskError(toApiStateError(taskFailure));
      }
    }

    async function readRun(): Promise<void> {
      const runSeq = ++runSeqRef.current;
      runAbortRef.current?.abort();
      const controller = new AbortController();
      runAbortRef.current = controller;
      stop();
      taskSeqRef.current += 1;
      taskAbortRef.current?.abort();
      taskAbortRef.current = null;
      const isRunActive = () =>
        isActive() && runSeq === runSeqRef.current && activeRunIdRef.current === id;
      setRunError(null);
      setLoading(true);
      try {
        const detail = await fetchRun(currentId, controller.signal);
        if (runAbortRef.current === controller) runAbortRef.current = null;
        if (!isRunActive()) return;
        if (strategyIdRef.current && detail.strategyId !== strategyIdRef.current) {
          throw Error('STRATEGY_MISMATCH');
        }
        setRun(detail);
        setRunError(null);
        setLoading(false);
        await readTask(detail);
      } catch (runFailure) {
        if (runAbortRef.current === controller) runAbortRef.current = null;
        if (!isRunActive()) return;
        if (getApiErrorKind(runFailure) === 'aborted') return;
        setRunError(toApiStateError(runFailure));
        setLoading(false);
      }
    }

    reloadTaskRef.current = () => {
      const detail = runDataRef.current;
      if (isActive() && detail && detail.runId === id) void readTask(detail);
    };

    void readRun();

    return () => {
      active = false;
      runSeqRef.current += 1;
      taskSeqRef.current += 1;
      runAbortRef.current?.abort();
      runAbortRef.current = null;
      taskAbortRef.current?.abort();
      taskAbortRef.current = null;
      stop();
      reloadTaskRef.current = () => {};
    };
  }, [runId, strategyId, revision]);

  const current = run?.runId === runId ? run : undefined;
  const busy =
    sending ||
    Boolean(runId && (!current || current.status === 'pending' || current.status === 'running'));

  async function submit(inputId?: string) {
    if (lock.current || busy || (!inputId && !current?.retryable)) return;
    const target = inputId ?? current?.runId;
    if (!target) return;
    lock.current = true;
    setSending(true);
    setError(null);
    const action = inputId ?? 'retry:' + current?.taskId;
    if (intent.current.action !== action) {
      intent.current = { action, key: window.crypto.randomUUID() };
    }
    try {
      const next = inputId
        ? await startRun(inputId, intent.current.key)
        : await retryRun(target, intent.current.key);
      intent.current.action = '';
      setRun(undefined);
      setRunError(null);
      setTaskError(null);
      setError(null);
      if (next.runId === runId) setRevision((value) => value + 1);
      else onStart(next.runId);
    } catch (submitFailure) {
      setError(toApiStateError(submitFailure));
    } finally {
      lock.current = false;
      setSending(false);
    }
  }

  const reloadRun = () => setRevision((value) => value + 1);

  return {
    run: current,
    runError,
    taskError,
    error,
    progress: current ? progress : undefined,
    loading,
    busy,
    submit,
    refresh: reloadRun,
    reloadRun,
    reloadTask: () => reloadTaskRef.current(),
  };
}
