import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { RunInput } from '../types.js';
import { getApiDb } from './connection.js';
import { runInputs } from './schema.js';

export function reject(code: string, statusCode = 409): never {
  throw Object.assign(new Error(code), { code, statusCode });
}

type Summary = {
  runId: string;
  strategyId: string;
  runInputId: string;
  taskId: string;
  status: string;
  error: string | null;
  submittedAt: number;
  reportId: string | null;
};
export class RunRepository {
  constructor(private clock: () => number = () => Date.now()) {}
  private get db() {
    return getApiDb().$client;
  }

  attempts(runId: string) {
    return this.db
      .prepare('SELECT id taskId,status FROM tasks WHERE run_id=? ORDER BY submitted_at,rowid')
      .all(runId);
  }

  missingEvents() {
    return this.db
      .prepare(
        `SELECT b.strategy_name strategyId,b.run_id runId,b.task_id taskId,
      b.id reportId,t.completed_at occurredAt,json_extract(b.report_data,'$.metrics') metrics
      FROM backtest_reports b JOIN tasks t ON t.id=b.task_id AND t.run_id=b.run_id
      WHERE t.status='completed' AND NOT EXISTS (
        SELECT 1 FROM research_events e WHERE e.dedupe_key='backtest_completed:'||b.task_id
      )`
      )
      .all() as {
      strategyId: string;
      runId: string;
      taskId: string;
      reportId: string;
      occurredAt: number;
      metrics: string;
    }[];
  }

  expire() {
    const now = this.clock();
    return this.db
      .prepare(
        "UPDATE tasks SET status='failed',error='LEASE_EXPIRED',completed_at=? WHERE status='running' AND lease_until<=? RETURNING id"
      )
      .all(now, now) as { id: string }[];
  }

  list(
    filter: {
      strategyId?: string;
      status?: string;
      from?: string;
      to?: string;
      runId?: string;
    } = {}
  ) {
    const { strategyId, status, from, to, runId } = filter;
    const timestamp = (value?: string) => (value ? Number(value) || Date.parse(value) || 0 : null);
    const rows = this.db
      .prepare(
        `SELECT r.id runId,r.input_id runInputId,r.task_id taskId,r.submitted_at submittedAt,
      json_extract(i.input_json,'$.strategyId') strategyId,t.status,t.error,b.id reportId,t.progress
      FROM runs r JOIN tasks t ON t.id=r.task_id JOIN run_inputs i ON i.id=r.input_id
      LEFT JOIN backtest_reports b ON b.run_id=r.id
      WHERE (@runId IS NULL OR r.id=@runId) AND (@strategyId IS NULL OR strategyId=@strategyId)
      AND (@status IS NULL OR t.status=@status) AND (@start IS NULL OR r.submitted_at>=@start)
      AND (@end IS NULL OR r.submitted_at<=@end) ORDER BY r.submitted_at DESC`
      )
      .all({
        runId: runId ?? null,
        strategyId: strategyId ?? null,
        status: status ?? null,
        start: timestamp(from),
        end: timestamp(to),
      }) as Summary[];
    return rows.map((row) => ({
      ...row,
      retryable:
        row.status === 'failed' &&
        Boolean(row.runInputId) &&
        !/STRATEGY_UNAVAILABLE|SNAPSHOT_|VERSION_MISMATCH|INVALID_INPUT|RUN_INPUT_NOT_FOUND|INVALID_RESULT/.test(
          row.error ?? ''
        ),
    }));
  }

  submit(key: string, id: string, retry = false) {
    if (typeof key !== 'string' || !key.trim() || typeof id !== 'string' || !id)
      reject('INVALID_REQUEST', 400);
    const operation = JSON.stringify([retry, id]);
    return this.db
      .transaction(() => {
        const prior = this.db
          .prepare('SELECT operation,response FROM run_operations WHERE key=?')
          .get(key) as { operation: string; response: string } | undefined;
        if (prior) {
          if (prior.operation !== operation) reject('IDEMPOTENCY_CONFLICT');
          return JSON.parse(prior.response);
        }
        const runId = retry ? id : randomUUID();
        const previous = retry ? this.list({ runId })[0] : undefined;
        if (retry && !previous) reject('RUN_NOT_FOUND', 404);
        if (previous && !previous.retryable) reject('NOT_RETRYABLE');
        const runInputId = previous?.runInputId ?? id;
        const input = this.getInput(runInputId);
        if (!input) reject('RUN_INPUT_NOT_FOUND', 404);
        if (input.strategyId !== 'dual_ma') reject('STRATEGY_UNAVAILABLE', 422);
        const taskId = randomUUID(),
          now = this.clock();
        this.db
          .prepare(
            "INSERT INTO tasks(id,type,status,payload,submitted_at,progress,run_id) VALUES (?,'backtest','pending',?,?,0,?)"
          )
          .run(taskId, JSON.stringify({ runInputId, strategy: input.strategyId }), now, runId);
        if (previous) this.db.prepare('UPDATE runs SET task_id=? WHERE id=?').run(taskId, runId);
        else
          this.db.prepare('INSERT INTO runs VALUES (?,?,?,?)').run(runId, runInputId, taskId, now);
        const response = { runId, taskId, status: 'pending' };
        this.db
          .prepare('INSERT INTO run_operations VALUES (?,?,?)')
          .run(key, operation, JSON.stringify(response));
        return response;
      })
      .immediate();
  }

  heartbeat(taskId: string, token: unknown) {
    this.leased(taskId, token, (_, now) =>
      this.db.prepare('UPDATE tasks SET lease_until=? WHERE id=?').run(now + 60000, taskId)
    );
  }
  progress(taskId: string, token: unknown, percent?: number) {
    this.leased(taskId, token, () => {
      if (percent !== undefined)
        this.db.prepare('UPDATE tasks SET progress=? WHERE id=?').run(percent, taskId);
    });
  }
  fail(taskId: string, token: unknown, error: string) {
    this.leased(taskId, token, (_, now) =>
      this.db
        .prepare("UPDATE tasks SET status='failed',error=?,completed_at=? WHERE id=?")
        .run(error, now, taskId)
    );
  }
  complete(
    taskId: string,
    token: unknown,
    save: (runId: string | null) => Record<string, unknown>
  ) {
    return this.leased(
      taskId,
      token,
      (runId, now) => {
        const result = save(runId);
        this.db
          .prepare(
            "UPDATE tasks SET status='completed',result=?,progress=100,completed_at=? WHERE id=?"
          )
          .run(JSON.stringify(result), now, taskId);
        return result;
      },
      true
    );
  }
  claim(taskId: string) {
    const leaseToken = randomUUID(),
      now = this.clock();
    const row = this.db
      .prepare(
        `UPDATE tasks SET status='running',lease_token=?,lease_until=?,started_at=?
      WHERE id=? AND status='pending' AND (type!='backtest' OR run_id IS NOT NULL) RETURNING payload`
      )
      .get(leaseToken, now + 60000, now, taskId) as { payload: string } | undefined;
    if (!row) reject('NOT_PENDING');
    return { taskId, leaseToken, runInputId: JSON.parse(row.payload).runInputId };
  }

  leased<T>(
    taskId: string,
    token: unknown,
    action: (runId: string | null, now: number) => T,
    replay = false
  ) {
    return this.db
      .transaction(() => {
        if (typeof token !== 'string') reject('INVALID_LEASE');
        const row = this.db
          .prepare(
            'SELECT run_id,status,lease_until,result FROM tasks WHERE id=? AND lease_token=?'
          )
          .get(taskId, token) as
          | { run_id: string | null; status: string; lease_until: number; result: string }
          | undefined;
        if (!row) reject('INVALID_LEASE');
        if (replay && row.status === 'completed') return JSON.parse(row.result);
        const now = this.clock();
        if (row.status !== 'running' || row.lease_until <= now) reject('INVALID_LEASE');
        return action(row.run_id, now);
      })
      .immediate();
  }

  saveInput(id: string, input: RunInput) {
    getApiDb().insert(runInputs).values({ id, input }).run();
  }
  getInput(id: string) {
    return getApiDb().select().from(runInputs).where(eq(runInputs.id, id)).get()?.input;
  }
}
