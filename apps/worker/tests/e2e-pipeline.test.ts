/**
 * 真实端到端集成测试 — SQLite + PythonBridge 全链路
 *
 * 前置条件:
 * - Python 包已安装 (pip install -e .)
 * - data/quant.db 已有数据 (npx tsx scripts/seed-data.ts)
 *
 * 用法: npx vitest run tests/e2e-pipeline.test.ts
 */
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { pollOnce } from '../src/main.js';
import { PythonBridge } from '../src/python-bridge.js';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const DB_PATH = resolve(import.meta.dirname, '..', '..', '..', 'data', 'quant.db');
const HAS_DB = existsSync(DB_PATH);

describe.skipIf(!HAS_DB)('端到端管道测试', () => {
  let bridge: PythonBridge;

  beforeAll(() => {
    bridge = new PythonBridge({ timeout: 60_000 });
  });

  it('PythonBridge → 双均线策略回测 → 完整结果', async () => {
    const result = await bridge.call({
      command: 'backtest',
      strategy: 'dual_ma',
      config: { initialCash: 1000000, slippage: 0.001 },
      dataRange: {
        dbPath: DB_PATH,
        symbol: '600519',
        timeframe: '1d',
      },
    });

    expect(result.ok).toBe(true);
    expect(result.data).toBeDefined();

    const data = result.data as any;
    // 验证回测配置
    expect(data.config).toBeDefined();
    // 验证交易记录
    expect(Array.isArray(data.trades)).toBe(true);
    expect(data.trades.length).toBeGreaterThan(0);
    // 验证权益曲线 (Python 返回 camelCase: equityCurve)
    expect(Array.isArray(data.equityCurve)).toBe(true);
    expect(data.equityCurve.length).toBeGreaterThan(0);
    // 验证指标 (Python 返回 camelCase)
    expect(data.metrics).toBeDefined();
    expect(typeof data.metrics.totalReturn).toBe('number');
    expect(typeof data.metrics.annualizedReturn).toBe('number');
    expect(typeof data.metrics.sharpeRatio).toBe('number');
    expect(typeof data.metrics.maxDrawdown).toBe('number');
    expect(typeof data.metrics.winRate).toBe('number');
    expect(typeof data.metrics.totalTrades).toBe('number');
    expect(data.metrics.totalTrades).toBeGreaterThan(0);
  });

  it('PythonBridge → 不存在的策略 → 报错', async () => {
    const result = await bridge.call({
      command: 'backtest',
      strategy: 'nonexistent_strategy',
      config: { initialCash: 1000000 },
      dataRange: {
        dbPath: DB_PATH,
        symbol: '600519',
        timeframe: '1d',
      },
    });

    expect(result.ok).toBe(false);
    expect(result.error).toBeDefined();
    expect(result.error!.code).toBeDefined();
  });

  it('PythonBridge → 不存在的标的 → 报错 NO_DATA', async () => {
    const result = await bridge.call({
      command: 'backtest',
      strategy: 'dual_ma',
      config: { initialCash: 1000000 },
      dataRange: {
        dbPath: DB_PATH,
        symbol: '999999',
        timeframe: '1d',
      },
    });

    expect(result.ok).toBe(false);
    expect(result.error).toBeDefined();
    expect(result.error!.code).toBe('NO_DATA');
  });

  it('PythonBridge → 无效 JSON 命令 → 报错', async () => {
    // PythonBridge 本身会发送有效 JSON，但命令不存在
    const result = await bridge.call({
      command: 'invalid_command',
    });

    expect(result.ok).toBe(false);
    expect(result.error!.code).toBe('UNKNOWN_COMMAND');
  });
});

describe('研究任务 HTTP 管道', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it.each([200, 409])('串行领取任务并处理心跳 HTTP %i', async (heartbeatStatus) => {
    vi.useFakeTimers();
    vi.stubEnv('QUANT_WORKER_TOKEN', 'worker-token');
    vi.stubEnv('QUANT_SNAPSHOT_DIR', resolve('test-snapshots'));
    const frozenInput = { snapshotId: 'a'.repeat(64), strategyVersion: '1' };
    const result = { metrics: { totalReturn: 0, sharpeRatio: null } };
    let finish!: () => void;
    let start!: () => void;
    const started = new Promise<void>((done) => {
      start = done;
    });
    const bridge = vi.spyOn(PythonBridge.prototype, 'streamCall').mockImplementation(async () => {
      start();
      await new Promise<void>((done) => {
        finish = done;
      });
      return { ok: true, data: result };
    });
    const calls: string[] = [];
    const fetchMock = vi.fn(async (url: string, options?: RequestInit) => {
      const action = url.split('/').at(-1)!;
      calls.push(action);
      const headers = new Headers(options?.headers);
      expect(headers.get('Authorization')).toBe('Bearer worker-token');
      if (action === 'pending') return Response.json([{ id: 'task-1', type: 'backtest' }]);
      if (action === 'claim') {
        return Response.json({ taskId: 'task-1', leaseToken: 'lease', runInputId: 'input-1' });
      }
      expect(headers.get('X-Quant-Task-Lease')).toBe('lease');
      if (action === 'input') return Response.json(frozenInput);
      if (action === 'heartbeat') return Response.json({}, { status: heartbeatStatus });
      if (action === 'complete') expect(JSON.parse(String(options?.body))).toEqual({ result });
      return Response.json({});
    });
    vi.stubGlobal('fetch', fetchMock);

    const pending = pollOnce();
    await started;
    expect(bridge).toHaveBeenCalledWith(
      {
        command: 'backtestResearch',
        runInput: frozenInput,
        snapshotPath: resolve('test-snapshots', frozenInput.snapshotId + '.json'),
      },
      expect.any(Function)
    );
    await pollOnce();
    await vi.advanceTimersByTimeAsync(15_000);
    finish();
    await pending;
    expect(calls).toEqual([
      'pending',
      'claim',
      'input',
      'heartbeat',
      ...(heartbeatStatus === 200 ? ['complete'] : []),
    ]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
