import { expect, it } from 'vitest';
import { hrefFor, readLocation } from '../src/navigation';

it('restores stable page and detail IDs', () => {
  const workspace = { page: 'workspace', strategyId: 'dual_ma', runId: 'run-1' } as const;
  const report = { page: 'backtest', reportId: 'report/a+b' } as const;
  const task = { page: 'jobs', taskId: 'task-1' } as const;
  expect(readLocation(hrefFor(workspace))).toEqual(workspace);
  expect(readLocation(hrefFor(report))).toEqual(report);
  expect(readLocation(hrefFor(task))).toEqual(task);
  expect(readLocation('?page=missing')).toEqual({ page: 'strategy' });
  expect(readLocation('?page=backtest&runId=r1&reportId=report-1&taskId=t1')).toEqual({
    page: 'backtest',
    reportId: 'report-1',
  });
});
