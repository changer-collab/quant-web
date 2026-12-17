import { it, expect, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useResearchWorkflow } from '../src/hooks/useResearchWorkflow';
import { fetchReport } from '../src/api/reports';
vi.mock('../src/api/reports', () => ({
  fetchReports: vi.fn().mockResolvedValue([{ id: 'report-1', taskId: 'task-1' }]),
  fetchReport: vi.fn().mockResolvedValue({
    id: 'report-1',
    taskId: 'task-1',
    reportData: { metrics: { totalFees: 0 }, runInput: { initialCash: 2000000 } },
  }),
}));
it.each(['en', 'zh'] as const)(
  'opens the persisted task report and restores its original input in %s',
  async (language) => {
    window.history.replaceState(null, '', '?page=jobs');
    const { result } = renderHook(() => useResearchWorkflow(language));
    await waitFor(() => expect(result.current.reportJobIds).toContain('task-1'));
    act(() =>
      result.current.handleViewReport({ id: 'task-1' } as Parameters<
        typeof result.current.handleViewReport
      >[0])
    );
    await waitFor(() =>
      expect(result.current.reportDetail.data?.reportData).toEqual({
        metrics: { totalFees: 0 },
        runInput: { initialCash: 2000000 },
      })
    );
    expect(fetchReport).toHaveBeenCalledWith('report-1', expect.any(AbortSignal));
    expect(window.location.search).toBe('?page=backtest&reportId=report-1');
  }
);
