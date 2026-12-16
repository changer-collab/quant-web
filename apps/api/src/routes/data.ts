import type { FastifyInstance } from 'fastify';
import { ValidationError, InstrumentStatus, TimeFrame } from '@quant/data-center';
import { TaskType } from '../types.js';

export async function dataRoutes(app: FastifyInstance) {
  app.get('/research-instruments', async () =>
    app.dataCenter.repos.researchData.listResearchInstruments()
  );
  app.get('/research-coverage', async (req, reply) => {
    const { symbol, benchmark, start, end } = req.query as Record<string, string>;
    if (
      ![symbol, benchmark, start, end].every((v) => typeof v === 'string' && v.length > 0) ||
      !/^\d{6}\.(SH|SZ|BJ)$/.test(benchmark)
    )
      return reply.code(400).send({ error: 'INVALID_QUERY' });
    const repo = app.dataCenter.repos.researchData;
    let range;
    try {
      range = repo.readResearchRange({
        symbol,
        benchmark,
        startDate: start,
        endDate: end,
        warmupBars: 0,
      });
    } catch (error) {
      if (error instanceof ValidationError) return reply.code(400).send({ error: 'INVALID_QUERY' });
      throw error;
    }
    const { sessions, knownYears, benchmarkBars, exchange, source } = range;
    const unknownYears: number[] = [];
    for (let y = Number(start.slice(0, 4)); y <= Number(end.slice(0, 4)); y++)
      if (!knownYears.includes(y)) unknownYears.push(y);
    const benchmarkDates = new Set(benchmarkBars.map((b) => b.date));
    const known = sessions.filter((s) => s.status !== 'unknown');
    const missingDates = sessions.filter((s) => s.status === 'unknown').map((s) => s.date);
    const unavailableDates = known.filter((s) => s.corporateAction !== 'none').map((s) => s.date);
    const missingBenchmarkDates = sessions
      .filter((s) => !benchmarkDates.has(s.date))
      .map((s) => s.date);
    const status = !known.length
      ? 'unavailable'
      : unknownYears.length ||
          missingDates.length ||
          missingBenchmarkDates.length ||
          unavailableDates.length
        ? 'incomplete'
        : 'covered';
    return {
      status,
      source,
      symbol,
      benchmark,
      requested: { start, end },
      actual: {
        firstDate: known[0]?.date ?? null,
        lastDate: known.at(-1)?.date ?? null,
        expectedDays: sessions.length,
        tradingDays: known.filter((s) => s.status === 'trading').length,
        suspendedDays: known.filter((s) => s.status === 'suspended').length,
        missingDates,
        missingBenchmarkDates,
        unavailableDates,
        unknownYears,
      },
      lastSync: repo.getSyncAttempt(source, exchange),
    };
  });
  /** 触发数据采集任务（异步，由 Worker 执行） */
  app.post('/collect', async (req, reply) => {
    const { source, dataType, symbols, start, end, extra } = req.body as {
      source: string;
      dataType: string;
      symbols?: string[];
      start?: number;
      end?: number;
      extra?: Record<string, unknown>;
    };
    const task = await app.taskService.submit(TaskType.Collect, {
      source,
      dataType,
      symbols: symbols ?? [],
      start,
      end,
      extra,
    });
    return reply.code(202).send({ id: task.id, status: task.status });
  });

  app.get('/instruments', async (req) => {
    const { industry, sector, status } = req.query as {
      industry?: string;
      sector?: string;
      status?: string;
    };
    return app.dataCenter.providers.reference.getInstruments({
      industry,
      sector,
      status: status as InstrumentStatus | undefined,
    });
  });

  app.get('/bars', async (req) => {
    const { symbol, timeframe, start, end } = req.query as {
      symbol: string;
      timeframe: string;
      start?: string;
      end?: string;
    };
    const bars = [];
    for await (const bar of app.dataCenter.providers.market.loadBars(
      symbol,
      timeframe as TimeFrame,
      start ? Number(start) : undefined,
      end ? Number(end) : undefined
    )) {
      bars.push(bar);
    }
    return bars;
  });

  app.get('/coverage', async (req) => {
    const { source, symbol, start, end } = req.query as {
      source: string;
      symbol: string;
      start: string;
      end: string;
    };
    return app.dataCenter.providers.quality.checkCompleteness(
      source,
      symbol,
      Number(start),
      Number(end)
    );
  });

  app.get('/quality', async (req) => {
    const { source, symbol, start, end } = req.query as {
      source: string;
      symbol: string;
      start: string;
      end: string;
    };
    return app.dataCenter.providers.quality.checkConsistency(
      source,
      symbol,
      Number(start),
      Number(end)
    );
  });
}
