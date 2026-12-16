import { useState, useEffect, useRef } from 'react';
import { fetchRun, retryRun, startRun, type RunDetail } from '../api/runs';
import { fetchTask, streamTask } from '../api/tasks';

export function useBacktestRun(
  runId: string | undefined,
  strategyId: string | undefined,
  onStart: (id: string) => void
) {
  const [run, setRun] = useState<RunDetail>();
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [revision, refresh] = useState(0);
  const [progress, setProgress] = useState<number>();
  const intent = useRef({ action: '', key: '' });
  const lock = useRef(false);
  useEffect(() => {
    let stale = false,
      close: (() => void) | undefined,
      timer: ReturnType<typeof setTimeout>;
    setRun(undefined);
    setProgress(undefined);
    setError('');
    if (!runId) return;
    const id = runId;
    async function read() {
      try {
        const detail = await fetchRun(id);
        if (stale) return;
        if (strategyId && detail.strategyId !== strategyId) throw Error('STRATEGY_MISMATCH');
        setRun(detail);
        const task = await fetchTask(detail.taskId);
        if (stale) return;
        setProgress(task.progress);
        if (task.status === 'completed' || task.status === 'failed') {
          const latest = await fetchRun(id);
          if (!stale) setRun(latest);
          return;
        }
        close = streamTask(
          task.id,
          (event) => {
            if (stale || event.taskId !== task.id) return;
            if (event.type === 'progress') setProgress(event.percent);
            if (event.type === 'result' && event.resultType === 'backtest' && event.resultId) {
              setRun({ ...detail, status: 'completed', reportId: event.resultId });
            } else if (event.type === 'result' || event.type === 'error') void read();
          },
          () => {
            if (!stale) timer = setTimeout(read, 800);
          }
        );
      } catch (e) {
        if (!stale) setError(String(e));
      }
    }
    void read();
    return () => {
      stale = true;
      close?.();
      clearTimeout(timer);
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
    setError('');
    const action = inputId ?? 'retry:' + current?.taskId;
    if (intent.current.action !== action)
      intent.current = { action, key: window.crypto.randomUUID() };
    try {
      const next = inputId
        ? await startRun(inputId, intent.current.key)
        : await retryRun(target, intent.current.key);
      intent.current.action = '';
      setRun(undefined);
      if (next.runId === runId) refresh((n) => n + 1);
      else onStart(next.runId);
    } catch (e) {
      setError(String(e));
    } finally {
      lock.current = false;
      setSending(false);
    }
  }
  return { run: current, error, progress, busy, submit, refresh: () => refresh((n) => n + 1) };
}
