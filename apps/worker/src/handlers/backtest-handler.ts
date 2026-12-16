import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TaskType } from '../types.js';
import { TimeFrame } from '../types.js';
import type { BacktestResult } from '../types.js';
import type { ResearchEventInput, TaskHandler, TaskRecord, TaskEventHandler } from '../types.js';
import { PythonBridge } from '../python-bridge.js';
import { resolveDbPath } from '../db-path.js';

/** 回测任务参数 */
export interface BacktestPayload {
  strategy: string;
  symbol: string;
  timeframe: TimeFrame;
  initialCash?: number;
  slippage?: number;
  startTs?: number;
  endTs?: number;
  configSnapshot: {
    strategy: string;
    params: Record<string, unknown>;
    category?: string;
    subcategory?: string | null;
  };
  dbPath?: string;
}

/** 回测任务结果 */
export interface BacktestTaskResult {
  taskId: string;
  backtestResult: BacktestResult;
  /** AI 分析结果（可选，回测成功后自动生成） */
  analysis?: unknown;
}

/** 回测任务处理器 — 通过 Python CLI 执行回测，完成后触发 AI 分析 */
export class BacktestHandler implements TaskHandler {
  readonly type = TaskType.Backtest;

  constructor(private readonly bridge: PythonBridge) {}

  async handleResearch(
    runInput: Record<string, unknown>,
    onEvent: (event: import('../types.js').StreamEvent) => void
  ): Promise<unknown> {
    if (typeof runInput.strategyVersion !== 'string' || !runInput.strategyVersion) {
      throw new Error('STRATEGY_VERSION_MISMATCH: 缺少冻结的策略版本');
    }
    const { snapshotId } = runInput;
    if (typeof snapshotId !== 'string' || !/^[a-f0-9]{64}$/.test(snapshotId)) {
      throw new Error('INVALID_RUN_INPUT: 快照标识无效');
    }
    const root =
      process.env.QUANT_SNAPSHOT_DIR ||
      fileURLToPath(new URL('../../../../runtime/snapshots/', import.meta.url));
    const response = await this.bridge.streamCall(
      { command: 'backtestResearch', runInput, snapshotPath: resolve(root, snapshotId + '.json') },
      onEvent
    );
    if (!response.ok || response.data === undefined) {
      throw new Error(
        `${response.error?.code ?? 'PYTHON_ERROR'}: ${response.error?.message ?? '回测未返回结果'}`
      );
    }
    return response.data;
  }

  async handle(task: TaskRecord, onEvent?: TaskEventHandler): Promise<Record<string, unknown>> {
    const payload = task.payload as unknown as BacktestPayload;
    const configSnapshot = payload.configSnapshot;

    // configSnapshot 是必需的
    if (!configSnapshot) {
      throw new Error('configSnapshot required for backtest');
    }

    const snapshotParams = configSnapshot.params ?? {};

    const request = {
      command: 'backtest',
      strategy: payload.strategy,
      config: {
        initialCash: payload.initialCash,
        slippage: payload.slippage,
        category: configSnapshot.category,
        subcategory: configSnapshot.subcategory ?? null,
        snapshotParams,
      },
      dataRange: {
        dbPath: payload.dbPath ?? resolveDbPath(),
        symbol: payload.symbol,
        timeframe: payload.timeframe,
        startTs: payload.startTs,
        endTs: payload.endTs,
      },
    };

    await this.emitResearchEvent(onEvent, {
      eventType: 'backtest_submitted',
      dedupeKey: `backtest_submitted:${task.id}`,
      payload: {
        taskId: task.id,
        strategy: payload.strategy,
        symbol: payload.symbol,
        timeframe: payload.timeframe,
        initialCash: payload.initialCash,
        slippage: payload.slippage,
        startTs: payload.startTs,
        endTs: payload.endTs,
        configSnapshot,
      },
      occurredAt: Date.now(),
    });

    // 优先使用流式调用
    let backtestData: Record<string, unknown>;
    if (onEvent) {
      const result = await this.bridge.streamCall(request, onEvent);
      if (!result.ok) {
        throw new Error(result.error?.message ?? 'Python backtest failed');
      }
      backtestData = result.data as Record<string, unknown>;
    } else {
      // fallback: 无回调时用同步调用
      const result = await this.bridge.call(request);
      if (!result.ok) {
        throw new Error(result.error?.message ?? 'Python backtest failed');
      }
      backtestData = result.data as Record<string, unknown>;
    }

    // 回测成功后，触发 AI 分析
    let analysis: unknown = undefined;
    try {
      const analyzeRequest = {
        command: 'analyze',
        config: backtestData.config ?? {},
        metrics: backtestData.metrics ?? {},
        strategyLogic: '',
      };
      const analyzeResult = await this.bridge.call(analyzeRequest);
      if (analyzeResult.ok) {
        analysis = (analyzeResult.data as Record<string, unknown>)?.analysis;
      }
    } catch {
      // AI 分析失败不影响回测结果
    }

    // 回测成功后，同步到 Obsidian（失败不影响结果）
    try {
      const syncRequest = {
        command: 'syncBacktest',
        strategyName: payload.strategy,
        symbol: payload.symbol,
        backtestData,
      };
      await this.bridge.call(syncRequest);
    } catch {
      // sync 失败不影响回测结果
    }

    await this.emitResearchEvent(onEvent, {
      eventType: 'backtest_completed',
      dedupeKey: `backtest_completed:${task.id}`,
      payload: {
        taskId: task.id,
        strategy: payload.strategy,
        metrics: backtestData.metrics ?? {},
        resultSummary: {
          tradeCount: Array.isArray(backtestData.trades) ? backtestData.trades.length : 0,
          equityPoints: Array.isArray(backtestData.equityCurve)
            ? backtestData.equityCurve.length
            : 0,
        },
        analysis: analysis ?? null,
      },
      occurredAt: Date.now(),
    });

    return { taskId: task.id, backtestResult: backtestData, analysis } as Record<string, unknown>;
  }

  private async emitResearchEvent(
    onEvent: TaskEventHandler | undefined,
    data: ResearchEventInput
  ): Promise<void> {
    await onEvent?.({ event: 'research', data });
  }
}
