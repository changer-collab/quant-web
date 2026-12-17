import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ResearchPage } from '../src/components/research-page';
import { getResearchCopy } from '../src/appData';
import type { ResearchSession, ResearchSessionDetail } from '../src/api/research';

const getDetail = vi.fn();
const save = vi.fn();
const finish = vi.fn();
const addIdea = vi.fn();
const exclude = vi.fn();
const assign = vi.fn();
const firstSession: ResearchSession = {
  id: 'rs-1',
  strategy: 'dual_ma',
  title: '双均线研究',
  status: 'collecting',
  candidate: {
    goal: '',
    initialHypothesis: '',
    implementationChanges: '',
    experiments: '',
    currentConclusion: '',
    failedAttempts: '',
    learnings: '',
    openQuestions: '',
  },
  createdAt: 1,
  updatedAt: 1,
};
const secondSession = { ...firstSession, id: 'rs-2', title: '波动率研究' };

vi.mock('../src/hooks/useResearchSessions', () => ({
  useResearchSessions: () => ({
    sessions: [firstSession, secondSession],
    unassignedEvents: [
      {
        id: 're-unassigned',
        eventType: 'git_commit',
        dedupeKey: 'git:a',
        payload: { message: '调整研究导航' },
        occurredAt: 1,
      },
    ],
    loading: false,
    getDetail,
    save,
    finish,
    addIdea,
    exclude,
    assign,
  }),
}));

describe('ResearchPage', () => {
  it('编辑候选并结束当前研究过程', async () => {
    const detail = {
      session: firstSession,
      events: [
        {
          id: 're-1',
          sessionId: 'rs-1',
          eventType: 'backtest_completed',
          dedupeKey: 'manual:1',
          payload: { runId: 'r1', taskId: 't1', reportId: 'b1' },
          occurredAt: 1,
        },
      ],
    };
    getDetail.mockResolvedValue(detail);
    save.mockResolvedValue(detail.session);
    finish.mockResolvedValue({ ...detail.session, status: 'pending_review' });

    render(
      <ResearchPage strategies={[{ id: 'dual_ma', name: '双均线' }]} copy={getResearchCopy('zh')} />
    );

    fireEvent.click(screen.getByRole('button', { name: /双均线研究/u }));
    await screen.findByDisplayValue('双均线研究');
    fireEvent.change(screen.getByLabelText('研究目标'), { target: { value: '验证趋势过滤' } });
    fireEvent.click(screen.getByRole('button', { name: '保存候选' }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(
        'rs-1',
        expect.objectContaining({ candidate: expect.objectContaining({ goal: '验证趋势过滤' }) })
      )
    );

    fireEvent.click(screen.getByRole('button', { name: '结束本轮研究' }));
    await waitFor(() => expect(finish).toHaveBeenCalledWith('rs-1'));
    expect(screen.getByText('待归类事件')).toBeDefined();
    expect(screen.getByText('调整研究导航')).toBeDefined();
    expect(screen.getByText('回测已完成')).toBeInTheDocument();
    expect(screen.queryByText(/backtest_completed · t1/u)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: '运行详情' })).toHaveAttribute(
      'href',
      '?page=backtest&runId=r1'
    );
    expect(screen.getByRole('link', { name: '运行过程' })).toHaveAttribute(
      'href',
      '?page=jobs&taskId=t1'
    );
    expect(screen.getByRole('link', { name: '回测报告' })).toHaveAttribute(
      'href',
      '?page=backtest&reportId=b1'
    );
    addIdea.mockResolvedValue(detail.session);
    fireEvent.change(screen.getByRole('combobox', { name: '策略' }), {
      target: { value: 'dual_ma' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: '灵感内容' }), {
      target: { value: '记录' },
    });
    fireEvent.click(screen.getByRole('button', { name: '添加灵感' }));
    await waitFor(() =>
      expect(addIdea).toHaveBeenCalledWith({ strategy: 'dual_ma', content: '记录' })
    );
  });

  it('快速切换研究时只显示最后一次选择的详情', async () => {
    let resolveFirst!: (detail: ResearchSessionDetail) => void;
    const firstDetail = new Promise<ResearchSessionDetail>((resolve) => {
      resolveFirst = resolve;
    });
    getDetail
      .mockReturnValueOnce(firstDetail)
      .mockResolvedValueOnce({ session: secondSession, events: [] });

    render(
      <ResearchPage strategies={[{ id: 'dual_ma', name: '双均线' }]} copy={getResearchCopy('zh')} />
    );
    fireEvent.click(screen.getByRole('button', { name: /双均线研究/u }));
    fireEvent.click(screen.getByRole('button', { name: /波动率研究/u }));
    await screen.findByDisplayValue('波动率研究');
    await act(async () => resolveFirst({ session: firstSession, events: [] }));
    expect(screen.getByDisplayValue('波动率研究')).toBeInTheDocument();
  });
});
