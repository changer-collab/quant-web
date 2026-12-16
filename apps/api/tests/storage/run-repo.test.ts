import { it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initApiDb, closeApiDb } from '../../src/storage/connection.js';
import { RunRepository } from '../../src/storage/run-repo.js';

it('认领与写入报告后进程异常退出，重启可恢复', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'restart-'));
  const file = join(dir, 'api.db');
  const crash = (action: string) => {
    const child = spawnSync(
      process.execPath,
      [
        '--import',
        'tsx',
        '--input-type=module',
        '-e',
        `
 import {initApiDb} from './src/storage/connection.ts';
 import {RunRepository} from './src/storage/run-repo.ts';
 import {ReportRepository} from './src/storage/report-repo.ts';
 import {BacktestResultProcessor} from './src/services/result-processors/backtest-result-processor.ts';
 await initApiDb(${JSON.stringify(file)});
 const runs=new RunRepository(()=>1);
 ${action}
 process.exit(33);`,
      ],
      { encoding: 'utf8' }
    );
    expect(child.status, child.stderr).toBe(33);
  };
  try {
    crash(`runs.saveInput('i',{strategyId:'dual_ma',symbol:'a',timeframe:'1d',startDate:'2025-01-01',endDate:'2025-01-03'});
 runs.claim(runs.submit('a','i').taskId);`);
    await initApiDb(file);
    const runs = new RunRepository();
    runs.expire();
    expect(runs.list()[0].retryable).toBe(true);
    closeApiDb();
    crash(`const {taskId}=runs.submit('b',runs.list()[0].runId,true);
 const {leaseToken}=runs.claim(taskId);
 const save=new BacktestResultProcessor(new ReportRepository()).prepareResearch(taskId,runs.getInput('i'),{engineVersion:'1',metrics:{},orders:[],trades:[],benchmarkCurve:[],equityCurve:[]});
 runs.complete(taskId,leaseToken,save);`);
    await initApiDb(file);
    expect(runs.list()[0]).toMatchObject({ status: 'completed', reportId: expect.any(String) });
  } finally {
    closeApiDb();
    rmSync(dir, { recursive: true, force: true });
  }
});
