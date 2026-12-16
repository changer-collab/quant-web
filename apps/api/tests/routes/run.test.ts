import { SqliteTaskService } from '../../src/plugins/sqlite-task-service.js';
import { SqliteTaskRepository } from '../../src/storage/task-repo.js';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { buildApp, type AppOptions } from '../../src/app.js';
import { initApiDb, closeApiDb, getApiDb } from '../../src/storage/connection.js';
import { runInputs } from '../../src/storage/schema.js';
import { strategySyncService } from '../../src/services/strategy-sync.js';
import type { ResearchRange, ResearchSession } from '@quant/data-center';

const payload = {
  strategyId: 'dual_ma',
  configHash: 'current',
  symbol: '600000.SH',
  benchmark: '000300.SH',
  startDate: '2026-01-10',
  endDate: '2026-01-17',
  initialCash: 10000,
  commissionRate: 0,
  minCommission: 0,
  stampTaxRate: 0,
  slippageRate: 0,
  participationRate: 1,
};
let app: Awaited<ReturnType<typeof buildApp>>,
  range: ResearchRange,
  sessions: ResearchSession[],
  dir: string;
const submit = (overrides = {}) =>
  app.inject({ method: 'POST', url: '/api/runs/preflight', payload: { ...payload, ...overrides } });

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'run-'));
  vi.stubEnv('QUANT_SNAPSHOT_DIR', dir);
  await initApiDb(join(dir, 'api.db'));
  vi.spyOn(strategySyncService, 'syncFromPython').mockResolvedValue([
    {
      name: 'dual_ma',
      version: '1',
      category: 'non_factor',
      capability: { role: 'standalone', markets: ['CN_A'], timeframes: ['1d'], canBacktest: true },
    },
  ] as never);
  sessions = ['08', '09', '12', '13'].map((day) => ({
    date: '2026-01-' + day,
    status: 'trading',
    bar: { open: 10, high: 11, low: 9, close: 10, volumeShares: 100, turnoverYuan: 1000 },
    previousClose: 10,
    upperLimit: 11,
    lowerLimit: 9,
    lotSize: 100,
    priceTick: 0.01,
    corporateAction: 'none',
    evidenceRef: 'verified',
  }));
  sessions[2].status = 'suspended';
  sessions[2].bar = null;
  range = {
    ...payload,
    source: 'aistock',
    exchange: 'SSE',
    knownYears: [2026],
    sessions,
    benchmarkBars: sessions.slice(2).map(({ date }) => ({ date, close: 100 })),
  };
  app = await buildApp({
    taskService: new SqliteTaskService(new SqliteTaskRepository(getApiDb())),
    dataCenter: { repos: { researchData: { readResearchRange: () => range } } },
    configService: {
      getOrDefault: async () => ({
        configSnapshot: {
          strategyVersion: '1',
          hash: 'current',
          params: { short_period: 1, long_period: 2 },
        },
      }),
    },
    diagnosticService: {},
  } as unknown as AppOptions);
});
afterEach(async () => {
  await app.close();
  closeApiDb(false);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});
it('修订行情不改变冻结预览', async () => {
  const first = (await submit()).json();
  expect(first).toMatchObject({
    warmupStartDate: '2026-01-08',
    runInputId: expect.any(String),
    snapshotId: expect.stringMatching(/^[a-f0-9]{64}$/),
  });
  sessions[3].bar!.close = 11;
  const result = (await app.inject('/api/runs/preview/' + first.runInputId)).json();
  expect(result.bars.map((b: { close: number }) => b.close)).toEqual([10]);
  expect(result.snapshotId).toBe(first.snapshotId);
  expect((await submit()).json().snapshotId).not.toBe(first.snapshotId);
});
it.each([
  [
    'DATA_GAP',
    () => {
      sessions[3].bar = null;
    },
  ],
  [
    'CALENDAR_UNAVAILABLE',
    () => {
      range.knownYears = [];
    },
  ],
  [
    'INSUFFICIENT_WARMUP',
    () => {
      sessions.shift();
    },
  ],
  [
    'INVALID_PRICE',
    () => {
      sessions[3].bar!.close = -1;
    },
  ],
  [
    'BENCHMARK_GAP',
    () => {
      range.benchmarkBars.shift();
    },
  ],
  [
    'MARKET_STATE_UNVERIFIED',
    () => {
      sessions[0].upperLimit = null;
    },
  ],
  [
    'CORPORATE_ACTION_UNVERIFIED',
    () => {
      sessions[0].corporateAction = 'unknown';
    },
  ],
  ['STRATEGY_UNAVAILABLE', () => ({ strategyId: 'other' })],
  ['CONFIG_HASH_CONFLICT', () => ({ configHash: 'old' })],
  ['INVALID_INPUT', () => ({ participationRate: 0 })],
] as const)('%s 不写入', async (code, change) => {
  const response = await submit(change() ?? {});
  expect(response.statusCode).toBe(code === 'CONFIG_HASH_CONFLICT' ? 409 : 422);
  expect(response.json().code).toBe(code);
  expect(getApiDb().select().from(runInputs).all()).toEqual([]);
  expect(await app.taskService.list()).toHaveLength(0);
});
it('正式预览拒绝内容被篡改的快照', async () => {
  const { runInputId, snapshotId } = (await submit()).json();
  const { writeFileSync } = await import('node:fs');
  writeFileSync(join(dir, snapshotId + '.json'), '{}');
  const response = await app.inject('/api/runs/preview/' + runInputId);
  expect(response.statusCode).toBe(422);
  expect(response.json().code).toBe('SNAPSHOT_UNAVAILABLE');
});
it('不接受直接提交双均线诊断', async () => {
  const response = await app.inject({
    method: 'POST',
    url: '/api/tasks',
    payload: {
      type: 'diagnostics',
      payload: { strategy: 'dual_ma', configSnapshot: { strategy: 'dual_ma' } },
    },
  });
  expect(response.statusCode).toBe(422);
  expect(await app.taskService.list()).toHaveLength(0);
});

const post = (url: string, payload: Record<string, unknown> = {}, token = '') =>
  app.inject({ url, method: 'POST', payload, headers: { 'X-Quant-Task-Lease': token } });
it('提交幂等，冲突及写入失败不留下额外任务', async () => {
  expect((await submit({ snapshotPath: 'bad' })).statusCode).toBe(422);
  expect((await submit({ initialCash: 1.001 })).statusCode).toBe(422);
  const { runInputId } = (await submit()).json();
  const body = { runInputId, idempotencyKey: 'create' };
  const res = await post('/api/runs', body);
  expect(res.statusCode).toBe(202);
  expect((await post('/api/runs', body)).json()).toEqual(res.json());
  expect((await post('/api/runs', { ...body, runInputId: 'other' })).statusCode).toBe(409);
  expect((await app.inject('/api/runs?strategyId=dual_ma&status=pending')).json()).toHaveLength(1);
  const db = getApiDb().$client;
  db.exec(
    "CREATE TRIGGER rollback_test BEFORE INSERT ON run_operations BEGIN SELECT RAISE(ABORT,'rollback'); END"
  );
  expect((await post('/api/runs', { ...body, idempotencyKey: 'again' })).statusCode).toBe(500);
  expect(db.prepare('select id from tasks').all()).toHaveLength(1);
});

it('租约失效后重试复用输入，完成写入唯一报告，重连读取信封', async () => {
  const { runInputId } = (await submit()).json();
  const { runId, taskId } = (await post('/api/runs', { runInputId, idempotencyKey: 'a' })).json();
  const base = '/api/internal/tasks/';
  const first = base + taskId;
  const token = (await post(first + '/claim')).json().leaseToken;
  expect(token).toBeTruthy();
  expect((await post(first + '/claim')).statusCode).toBe(409);
  expect((await post(first + '/heartbeat', {}, token)).statusCode).toBe(200);
  expect((await post(first + '/event', { type: 'progress', percent: 55 }, 'bad')).statusCode).toBe(
    409
  );
  expect((await post(first + '/event', { type: 'progress', percent: 55 }, token)).statusCode).toBe(
    200
  );
  expect((await app.inject('/api/tasks/' + taskId)).json().progress).toBe(55);
  const db = getApiDb().$client;
  db.prepare('UPDATE tasks SET lease_until=0 WHERE id=?').run(taskId);
  expect((await post(first + '/complete', {}, token)).statusCode).toBe(409);
  const detail = '/api/runs/' + runId;
  expect((await app.inject(detail)).json()).toMatchObject({
    retryable: true,
    error: 'LEASE_EXPIRED',
  });
  const retry = async (key: string) => {
    const next = (await post(detail + '/retry', { idempotencyKey: key })).json();
    expect(next.runId).toBe(runId);
    expect(next.taskId).not.toBe(taskId);
    const path = base + next.taskId;
    const claim = (await post(path + '/claim')).json();
    expect(claim.runInputId).toBe(runInputId);
    const input = await app.inject({
      url: path + '/input',
      headers: { 'x-quant-task-lease': claim.leaseToken },
    });
    expect(input.json()).toEqual((await app.inject(detail)).json().runInput);
    return {
      id: next.taskId,
      complete: () =>
        post(
          path + '/complete',
          {
            result: {
              engineVersion: '1',
              metrics: { annualizedReturn: null, totalReturn: 0 },
              orders: [],
              trades: [],
              equityCurve: [],
              benchmarkCurve: [],
            },
          },
          claim.leaseToken
        ),
    };
  };
  const broken = await retry('b');
  db.exec(
    "CREATE TRIGGER bad_report BEFORE INSERT ON backtest_reports BEGIN SELECT RAISE(ABORT,'broken'); END"
  );
  expect((await broken.complete()).json().status).toBe('failed');
  db.exec('DROP TRIGGER bad_report');
  const interrupted = await retry('c');
  const events: string[] = [];
  const unsubscribe = app.taskService.subscribe(interrupted.id, (event) => events.push(event.type));
  db.exec(`CREATE TRIGGER bad_completion BEFORE UPDATE OF status ON tasks
    WHEN NEW.status='completed' AND EXISTS(SELECT 1 FROM backtest_reports WHERE task_id=NEW.id)
    BEGIN SELECT RAISE(ABORT,'completion interrupted'); END`);
  expect((await interrupted.complete()).json().status).toBe('failed');
  unsubscribe();
  db.exec('DROP TRIGGER bad_completion');
  expect(events).toEqual(['error']);
  expect(db.prepare('SELECT id FROM backtest_reports WHERE run_id=?').get(runId)).toBeUndefined();
  expect((await app.inject(detail)).json()).toMatchObject({ status: 'failed', retryable: true });
  const last = await retry('d');
  const fail = vi
    .spyOn(app.researchService, 'ingestEvent')
    .mockRejectedValueOnce(new Error('offline'));
  const done = (await last.complete()).json();
  expect(done).toMatchObject({ status: 'completed', resultType: 'backtest' });
  expect((await last.complete()).json()).toEqual(done);
  expect((await app.inject('/api/reports/' + done.resultId)).json()).toMatchObject({
    runId,
    annualizedReturn: null,
    totalReturn: 0,
  });
  expect(fail).toHaveBeenCalledTimes(1);
  await app.inject('/api/internal/tasks/pending');
  await app.inject('/api/internal/tasks/pending');
  const [session] = await app.researchService.listSessions();
  expect((await app.researchService.getSessionDetail(session.id))?.events).toMatchObject([
    { payload: { runId, taskId: last.id, reportId: done.resultId, metrics: { totalReturn: 0 } } },
  ]);
  expect((await app.inject(detail)).json().attempts).toHaveLength(4);
  expect((await app.inject('/api/tasks/' + last.id)).json().runId).toBe(runId);
  expect((await app.inject('/api/tasks/' + last.id + '/stream')).body).toContain(done.resultId);
});
