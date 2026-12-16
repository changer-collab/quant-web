import { SqliteTaskService } from '../plugins/sqlite-task-service.js';
import type { TaskEvent } from '../plugins/task-service.js';
import { RunRepository, reject } from '../storage/run-repo.js';
import { ReportRepository } from '../storage/report-repo.js';
import { BacktestResultProcessor } from '../services/result-processors/backtest-result-processor.js';
import { TaskType, TaskStatus } from '../types.js';
import type { FastifyInstance } from 'fastify';

/** Canonical 策略分类值集（与 Python StrategyCategory 对齐） */
const CANONICAL_CATEGORIES = ['factor_based', 'non_factor', 'transitional'];

/**
 * 校验任务 payload 的 configSnapshot 完整性
 * - backtest/diagnostics: 必须有 configSnapshot，strategy 非空且与顶层一致，category ∈ canonical 3，拒绝顶层 params
 * - collect: 放行
 * - factor_compute/factor_eval/ai_train: 拒绝（此工作流不支持）
 * - 返回 null 表示通过，返回 string 表示错误消息
 */
function validateTaskPayload(type: TaskType, payload: Record<string, unknown>): string | null {
  // 拒绝不受支持的任务类型
  if (
    type === TaskType.FactorCompute ||
    type === TaskType.FactorEval ||
    type === TaskType.AITrain
  ) {
    return 'not supported in this workflow';
  }

  // collect: 不作 configSnapshot 校验
  if (type === TaskType.Collect) {
    return null;
  }

  // backtest/diagnostics: 校验 configSnapshot
  if (type === TaskType.Backtest || type === TaskType.Diagnostics) {
    const configSnapshot = payload.configSnapshot as Record<string, unknown> | undefined;
    if (!configSnapshot) {
      return 'configSnapshot required';
    }

    const snapshotStrategy = configSnapshot.strategy;
    if (typeof snapshotStrategy !== 'string' || snapshotStrategy.trim() === '') {
      return 'configSnapshot.strategy must be a non-empty string';
    }

    if (payload.strategy !== snapshotStrategy) {
      return 'strategy mismatch: payload.strategy does not match configSnapshot.strategy';
    }

    const category = configSnapshot.category;
    if (
      category !== undefined &&
      category !== null &&
      typeof category === 'string' &&
      !CANONICAL_CATEGORIES.includes(category)
    ) {
      return `invalid configSnapshot.category: ${category}`;
    }

    if (payload.params !== undefined) {
      return 'params not allowed at top level, use configSnapshot.params instead';
    }

    return null;
  }

  return null;
}

export async function taskRoutes(app: FastifyInstance) {
  app.post('/', async (req, reply) => {
    const { type, payload } = req.body as { type: TaskType; payload: Record<string, unknown> };

    const validationError = validateTaskPayload(type, payload);
    if (validationError) {
      return reply.code(400).send({ error: validationError });
    }

    if (type === TaskType.Backtest) return reply.code(422).send({ code: 'PREFLIGHT_REQUIRED' });
    if (type === TaskType.Diagnostics && payload.strategy === 'dual_ma') {
      return reply.code(422).send({ code: 'STRATEGY_UNAVAILABLE', message: '双均线尚未开放诊断' });
    }
    const task = await app.taskService.submit(type, payload);
    return reply.code(202).send({ id: task.id, status: task.status });
  });

  app.get('/', async (req) => {
    const { type, status } = req.query as { type?: TaskType; status?: TaskStatus };
    return await app.taskService.list({ type, status });
  });

  app.get<{ Params: { id: string } }>('/:id', async (req, reply) => {
    const task = await app.taskService.get(req.params.id);
    if (!task) return reply.code(404).send({ error: 'Task not found' });
    return task;
  });

  /** SSE: 流式推送任务事件 */
  app.get<{ Params: { id: string } }>('/:id/stream', async (req, reply) => {
    const taskId = (req.params as { id: string }).id;
    const queued: TaskEvent[] = [];
    let ready = false;
    let timer: NodeJS.Timeout | undefined;
    function send(event: TaskEvent) {
      if (!ready) {
        queued.push(event);
        return;
      }
      if (reply.raw.writableEnded) return;
      reply.raw.write(`data: ${JSON.stringify(event)}\n\n`);
      if (event.type === 'result' || event.type === 'error') {
        cleanup();
        reply.raw.end();
      }
    }
    const unsubscribe = app.taskService.subscribe(taskId, send);
    function cleanup() {
      clearInterval(timer);
      unsubscribe();
    }
    reply.raw.once('close', cleanup);
    const task = await app.taskService.get(taskId);
    if (!task) {
      cleanup();
      return reply.code(404).send({ error: 'Task not found' });
    }
    if (reply.raw.destroyed) return;
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    ready = true;
    timer = setInterval(async () => {
      const state = await app.taskService.get(taskId);
      if (state) terminal(state);
      if (!reply.raw.writableEnded) reply.raw.write(': heartbeat\n\n');
    }, 15000);
    function terminal(state: import('../plugins/task-service.js').TaskView) {
      if (state.status === 'completed')
        send({
          type: 'result',
          taskId,
          data: state.result,
          resultId: state.result?.resultId as string,
          resultType: state.result?.resultType as string,
        });
      if (state.status === 'failed')
        send({
          type: 'error',
          taskId,
          error: { code: 'TASK_FAILED', message: state.error ?? 'Unknown error' },
        });
    }
    send({ type: 'status', taskId, message: task.status, percent: task.progress ?? 0 });
    terminal(task);
    queued.forEach(send);
  });
}

async function durableRoutes(app: FastifyInstance, tasks: SqliteTaskService) {
  const runs = new RunRepository();
  async function replayEvents() {
    try {
      for (const { occurredAt, metrics, ...ids } of runs.missingEvents()) {
        await app.researchService.ingestEvent({
          eventType: 'backtest_completed',
          dedupeKey: 'backtest_completed:' + ids.taskId,
          occurredAt,
          payload: { ...ids, metrics: JSON.parse(metrics) },
        });
      }
    } catch {
      console.warn('[api] 研究事件补录失败，下次轮询重试');
    }
  }
  await replayEvents();
  const reports = new BacktestResultProcessor(app.reportRepository ?? new ReportRepository());
  type Route = { Params: { id: string } };
  const lease = (req: { headers: Record<string, unknown> }) => req.headers['x-quant-task-lease'];
  app.addHook('preHandler', async () => {
    for (const { id } of runs.expire())
      tasks.publish(id, {
        taskId: id,
        type: 'error',
        error: { code: 'LEASE_EXPIRED', message: 'LEASE_EXPIRED' },
      });
  });
  app.get('/pending', async () => {
    await replayEvents();
    return tasks.list({ status: TaskStatus.Pending });
  });
  app.post<Route>('/:id/claim', async (req) => {
    const taskId = req.params.id;
    const claimed = runs.claim(taskId);
    tasks.publish(taskId, { taskId, type: 'status', message: 'running' });
    return claimed;
  });
  app.get<Route>('/:id/input', async (req) => {
    const task = await tasks.get(req.params.id);
    return runs.leased(
      req.params.id,
      lease(req),
      () => runs.getInput(String(task?.payload.runInputId)) ?? reject('RUN_INPUT_NOT_FOUND', 404)
    );
  });
  app.post<Route>('/:id/heartbeat', async (req) => {
    runs.heartbeat(req.params.id, lease(req));
    return { ok: true };
  });
  app.post<Route & { Body: TaskEvent }>('/:id/event', async (req) => {
    const taskId = req.params.id;
    const { type, percent, message, level } = req.body;
    if (type !== 'log' && type !== 'progress') reject('INVALID_EVENT', 400);
    runs.progress(taskId, lease(req), type === 'progress' ? percent : undefined);
    tasks.publish(taskId, { taskId, type, percent, message, level });
    return { ok: true };
  });
  function fail(taskId: string, token: unknown, message: string) {
    runs.fail(taskId, token, message);
    tasks.publish(taskId, { taskId, type: 'error', error: { code: 'TASK_FAILED', message } });
    return { ok: true, status: 'failed' };
  }
  app.post<Route & { Body: { error: string } }>('/:id/fail', async (req) =>
    fail(req.params.id, lease(req), req.body.error)
  );
  app.post<Route & { Body: { result: Record<string, unknown> } }>('/:id/complete', async (req) => {
    const taskId = req.params.id,
      token = lease(req);
    const task = await tasks.get(taskId);
    if (!task) reject('TASK_NOT_FOUND', 404);
    const prior = runs.leased(taskId, token, () => null, true);
    if (prior) return { ok: true, status: 'completed', ...prior };
    const { result } = req.body;
    if (result && Object.hasOwn(result, 'snapshotPath')) reject('INVALID_RESULT', 400);
    let data;
    try {
      if (task.type === TaskType.Backtest) {
        const input = runs.getInput(String(task.payload.runInputId));
        if (!input) throw new Error('RUN_INPUT_NOT_FOUND');
        const save = reports.prepareResearch(taskId, input, result);
        data = runs.complete(taskId, token, (runId) => save(runId ?? reject('RUN_NOT_FOUND')));
      } else {
        const processor = app.resultProcessorRegistry.get(task.type);
        const envelope = await processor?.process({ task, result });
        data = runs.complete(taskId, token, () => ({
          ...result,
          resultId: envelope?.resultId,
          resultType: envelope?.resultType,
        }));
      }
    } catch (error) {
      if ((error as { statusCode?: number }).statusCode === 409) throw error;
      return fail(taskId, token, error instanceof Error ? error.message : String(error));
    }
    tasks.publish(taskId, {
      taskId,
      type: 'result',
      data,
      resultId: data.resultId,
      resultType: data.resultType,
    });
    await replayEvents();
    return { ...data, ok: true, status: 'completed' };
  });
}

/** 内部路由 — 供 Worker 通过 HTTP 调用，不对外暴露 */
export async function internalTaskRoutes(app: FastifyInstance) {
  if (app.taskService instanceof SqliteTaskService) return durableRoutes(app, app.taskService);
  /** Worker 获取 pending 任务 */
  app.get('/pending', async () => {
    return await app.taskService.list({ status: TaskStatus.Pending });
  });

  /** Worker 认领任务（pending → running） */
  app.post<{ Params: { id: string } }>('/:id/claim', async (req, reply) => {
    const task = await app.taskService.get(req.params.id);
    if (!task) return reply.code(404).send({ error: 'Task not found' });
    if (task.status !== TaskStatus.Pending) {
      return reply.code(409).send({ error: 'Task is not pending' });
    }
    await app.taskService.updateTask(
      req.params.id,
      {
        status: TaskStatus.Running,
        startedAt: Date.now(),
      },
      { type: 'status', taskId: req.params.id, message: TaskStatus.Running }
    );
    return { ok: true };
  });

  /** Worker 推送事件（progress/log） */
  app.post<{ Params: { id: string } }>('/:id/event', async (req, reply) => {
    const task = await app.taskService.get(req.params.id);
    if (!task) return reply.code(404).send({ error: 'Task not found' });
    const event = req.body as {
      type: 'progress' | 'log';
      percent?: number;
      message?: string;
      level?: string;
    };
    await app.taskService.updateTask(
      req.params.id,
      {},
      {
        type: event.type,
        taskId: req.params.id,
        percent: event.percent,
        message: event.message,
        level: event.level,
      }
    );
    if (event.type === 'progress' && event.percent !== undefined) {
      await app.taskService.updateTask(req.params.id, { progress: event.percent });
    }
    return { ok: true };
  });

  /**
   * Worker 完成任务（退化为统一分派）
   *
   * 1) 查注册表获取 task.type 对应的 ResultProcessor
   * 2) 有 processor → 调用 process() 产出信封 {resultId, resultType, data}
   * 3) 无 processor → 原样完成
   * 4) processor 抛异常 → 标记任务 failed
   * 5) 统一更新 task + 推送 SSE result/error 事件
   */
  app.post<{ Params: { id: string } }>('/:id/complete', async (req, reply) => {
    const task = await app.taskService.get(req.params.id);
    if (!task) return reply.code(404).send({ error: 'Task not found' });
    const { result } = req.body as { result: Record<string, unknown> };

    let enrichedResult = result;
    let sseResultId: string | undefined;
    let sseResultType: string | undefined;

    const processor = app.resultProcessorRegistry.get(task.type);
    if (processor) {
      try {
        const envelope = await processor.process({
          task: { id: task.id, type: task.type, payload: task.payload as Record<string, unknown> },
          result,
        });
        enrichedResult = {
          ...result,
          resultId: envelope.resultId,
          resultType: envelope.resultType,
        };
        sseResultId = envelope.resultId;
        sseResultType = envelope.resultType;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await app.taskService.updateTask(
          req.params.id,
          {
            status: TaskStatus.Failed,
            error: msg,
            completedAt: Date.now(),
          },
          { type: 'error', taskId: req.params.id, error: { code: 'PROCESSOR_ERROR', message: msg } }
        );
        return { ok: true };
      }
    }

    await app.taskService.updateTask(
      req.params.id,
      {
        status: TaskStatus.Completed,
        result: enrichedResult,
        completedAt: Date.now(),
        progress: 100,
      },
      {
        type: 'result',
        taskId: req.params.id,
        resultId: sseResultId,
        resultType: sseResultType,
        data: enrichedResult,
      }
    );

    return { ok: true };
  });

  /** Worker 报告任务失败 */
  app.post<{ Params: { id: string } }>('/:id/fail', async (req, reply) => {
    const task = await app.taskService.get(req.params.id);
    if (!task) return reply.code(404).send({ error: 'Task not found' });
    const { error } = req.body as { error: string };
    await app.taskService.updateTask(
      req.params.id,
      {
        status: TaskStatus.Failed,
        error,
        completedAt: Date.now(),
      },
      { type: 'error', taskId: req.params.id, error: { code: 'TASK_FAILED', message: error } }
    );
    return { ok: true };
  });
}
