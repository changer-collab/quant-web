import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ResearchPage } from '../src/components/research-page';
import { getResearchCopy } from '../src/appData';
import { ApiError } from '../src/api/client';
import type { ResearchSession, ResearchSessionDetail } from '../src/api/research';

vi.mock('../src/api/research', () => ({
  fetchResearchSessions: vi.fn(),
  fetchResearchSession: vi.fn(),
  fetchUnassignedResearchEvents: vi.fn(),
  addManualInspiration: vi.fn(),
  updateResearchSession: vi.fn(),
  finishResearchSession: vi.fn(),
  excludeResearchEvent: vi.fn(),
  assignResearchEvent: vi.fn(),
}));

import {
  addManualInspiration,
  assignResearchEvent,
  excludeResearchEvent,
  fetchResearchSession,
  fetchResearchSessions,
  fetchUnassignedResearchEvents,
  finishResearchSession,
  updateResearchSession,
} from '../src/api/research';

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

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
const unassignedEvent = {
  id: 're-unassigned',
  eventType: 'git_commit',
  dedupeKey: 'git:a',
  payload: { message: '调整研究导航' },
  occurredAt: 1,
};
const detailFixture: ResearchSessionDetail = {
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

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(fetchResearchSessions).mockResolvedValue([firstSession, secondSession]);
  vi.mocked(fetchUnassignedResearchEvents).mockResolvedValue([unassignedEvent]);
  vi.mocked(fetchResearchSession).mockResolvedValue(detailFixture);
  vi.mocked(updateResearchSession).mockResolvedValue(firstSession);
  vi.mocked(finishResearchSession).mockResolvedValue({
    ...firstSession,
    status: 'pending_review',
  });
  vi.mocked(addManualInspiration).mockResolvedValue({
    session: firstSession,
    event: unassignedEvent,
  });
  vi.mocked(excludeResearchEvent).mockResolvedValue({ ok: true });
  vi.mocked(assignResearchEvent).mockResolvedValue({ ok: true });
});

describe('ResearchPage', () => {
  it('编辑候选并结束当前研究过程', async () => {
    vi.mocked(fetchResearchSession).mockResolvedValue(detailFixture);
    vi.mocked(addManualInspiration).mockResolvedValue({
      session: firstSession,
      event: unassignedEvent,
    });

    render(
      <ResearchPage strategies={[{ id: 'dual_ma', name: '双均线' }]} copy={getResearchCopy('zh')} />
    );

    const sessionButton = await screen.findByRole('button', { name: /双均线研究/u });
    fireEvent.click(sessionButton);
    await screen.findByDisplayValue('双均线研究');
    fireEvent.change(screen.getByLabelText('研究目标'), { target: { value: '验证趋势过滤' } });
    fireEvent.click(screen.getByRole('button', { name: '保存候选' }));
    await waitFor(() =>
      expect(updateResearchSession).toHaveBeenCalledWith(
        'rs-1',
        expect.objectContaining({ candidate: expect.objectContaining({ goal: '验证趋势过滤' }) })
      )
    );

    fireEvent.click(screen.getByRole('button', { name: '结束本轮研究' }));
    await waitFor(() => expect(finishResearchSession).toHaveBeenCalledWith('rs-1'));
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
    fireEvent.change(screen.getByRole('combobox', { name: '策略' }), {
      target: { value: 'dual_ma' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: '灵感内容' }), {
      target: { value: '记录' },
    });
    fireEvent.click(screen.getByRole('button', { name: '添加灵感' }));
    await waitFor(() =>
      expect(addManualInspiration).toHaveBeenCalledWith({ strategy: 'dual_ma', content: '记录' })
    );
  });

  it('快速切换研究时只显示最后一次选择的详情', async () => {
    let resolveFirst!: (detail: ResearchSessionDetail) => void;
    const firstDetail = new Promise<ResearchSessionDetail>((resolve) => {
      resolveFirst = resolve;
    });
    vi.mocked(fetchResearchSession)
      .mockReturnValueOnce(firstDetail)
      .mockResolvedValueOnce({ session: secondSession, events: [] });

    render(
      <ResearchPage strategies={[{ id: 'dual_ma', name: '双均线' }]} copy={getResearchCopy('zh')} />
    );
    fireEvent.click(await screen.findByRole('button', { name: /双均线研究/u }));
    fireEvent.click(screen.getByRole('button', { name: /波动率研究/u }));
    await screen.findByDisplayValue('波动率研究');
    await act(async () => resolveFirst({ session: firstSession, events: [] }));
    expect(screen.getByDisplayValue('波动率研究')).toBeInTheDocument();
  });

  it('keeps save success and the open detail when refresh fails, and only reads on retry', async () => {
    const updated = {
      ...firstSession,
      candidate: { ...firstSession.candidate, goal: '验证趋势过滤' },
    };
    vi.mocked(fetchResearchSessions)
      .mockResolvedValueOnce([firstSession])
      .mockRejectedValueOnce(new ApiError(503, 'refresh down'))
      .mockResolvedValueOnce([updated]);
    vi.mocked(fetchUnassignedResearchEvents).mockResolvedValue([]);
    vi.mocked(fetchResearchSession).mockResolvedValue({ session: firstSession, events: [] });
    vi.mocked(updateResearchSession).mockResolvedValue(updated);

    render(
      <ResearchPage strategies={[{ id: 'dual_ma', name: '双均线' }]} copy={getResearchCopy('zh')} />
    );
    fireEvent.click(await screen.findByRole('button', { name: /双均线研究/u }));
    await screen.findByDisplayValue('双均线研究');
    fireEvent.change(screen.getByLabelText('研究目标'), { target: { value: '验证趋势过滤' } });
    fireEvent.click(screen.getByRole('button', { name: '保存候选' }));

    expect(await screen.findByText('候选已保存。')).toBeInTheDocument();
    expect(
      await screen.findByText(/刷新失败，当前显示的是上次成功加载的内容/u)
    ).toBeInTheDocument();
    expect(updateResearchSession).toHaveBeenCalledTimes(1);
    expect(fetchResearchSessions).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText('研究目标')).toHaveValue('验证趋势过滤');

    fireEvent.change(screen.getByLabelText('待验证问题'), { target: { value: '未提交问题' } });
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    await waitFor(() => expect(fetchResearchSessions).toHaveBeenCalledTimes(3));
    await waitFor(() =>
      expect(screen.queryByText(/刷新失败，当前显示的是上次成功加载的内容/u)).not.toBeInTheDocument()
    );
    expect(updateResearchSession).toHaveBeenCalledTimes(1);
    expect(screen.getByText('候选已保存。')).toBeInTheDocument();
    expect(screen.getByLabelText('待验证问题')).toHaveValue('未提交问题');
  });

  it('keeps sessions readable and disables catalog-dependent controls when catalog fails', async () => {
    const reloadStrategies = vi.fn().mockResolvedValue(undefined);
    const strategies = [{ id: 'dual_ma', name: '双均线' }];
    const view = render(
      <ResearchPage
        strategies={strategies}
        strategiesError={new ApiError(403, 'forbidden')}
        reloadStrategies={reloadStrategies}
        copy={getResearchCopy('zh')}
      />
    );
    expect(await screen.findByRole('button', { name: /双均线研究/u })).toBeInTheDocument();
    expect(screen.getByText('当前工作台无权访问该内容。')).toBeInTheDocument();
    expect(screen.getByLabelText('按策略筛选')).toBeDisabled();
    expect(screen.getByLabelText('策略')).toBeDisabled();
    expect(screen.getByLabelText('灵感内容')).toBeDisabled();
    expect(screen.getByRole('button', { name: '添加灵感' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(reloadStrategies).toHaveBeenCalledTimes(1);
    expect(fetchResearchSessions).toHaveBeenCalledTimes(1);

    view.rerender(
      <ResearchPage strategies={strategies} copy={getResearchCopy('zh')} />
    );
    expect(screen.getByLabelText('按策略筛选')).toBeEnabled();
    expect(screen.getByLabelText('策略')).toBeEnabled();
    expect(screen.getByRole('button', { name: '添加灵感' })).toBeEnabled();
  });

  it('locks pending saves, ignores duplicate clicks, and preserves newer edits on late responses', async () => {
    const saveRequest = deferred<ResearchSession>();
    vi.mocked(updateResearchSession).mockReturnValueOnce(saveRequest.promise);
    vi.mocked(fetchResearchSession)
      .mockResolvedValueOnce({ session: firstSession, events: [] })
      .mockResolvedValueOnce({ session: secondSession, events: [] });

    render(
      <ResearchPage strategies={[{ id: 'dual_ma', name: '双均线' }]} copy={getResearchCopy('zh')} />
    );
    fireEvent.click(await screen.findByRole('button', { name: /双均线研究/u }));
    await screen.findByDisplayValue('双均线研究');
    fireEvent.change(screen.getByLabelText('研究目标'), { target: { value: '保存前目标' } });
    const saveButton = screen.getByRole('button', { name: '保存候选' });
    fireEvent.click(saveButton);
    fireEvent.click(saveButton);
    expect(updateResearchSession).toHaveBeenCalledTimes(1);
    expect(saveButton).toBeDisabled();
    fireEvent.change(screen.getByLabelText('待验证问题'), {
      target: { value: '保存期间的新编辑' },
    });
    await act(async () => {
      saveRequest.resolve({
        ...firstSession,
        candidate: { ...firstSession.candidate, goal: '保存前目标' },
      });
      await Promise.resolve();
    });
    expect(await screen.findByText('候选已保存。')).toBeInTheDocument();
    expect(screen.getByLabelText('待验证问题')).toHaveValue('保存期间的新编辑');
    expect(screen.getByLabelText('研究目标')).toHaveValue('保存前目标');
    expect(saveButton).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: /波动率研究/u }));
    await screen.findByDisplayValue('波动率研究');
    expect(screen.queryByText('候选已保存。')).toBeNull();
  });

  it('ignores a late save response after switching to another session', async () => {
    const saveRequest = deferred<ResearchSession>();
    vi.mocked(updateResearchSession).mockReturnValueOnce(saveRequest.promise);
    vi.mocked(fetchResearchSession)
      .mockResolvedValueOnce({ session: firstSession, events: [] })
      .mockResolvedValueOnce({ session: secondSession, events: [] });

    render(
      <ResearchPage strategies={[{ id: 'dual_ma', name: '双均线' }]} copy={getResearchCopy('zh')} />
    );
    fireEvent.click(await screen.findByRole('button', { name: /双均线研究/u }));
    await screen.findByDisplayValue('双均线研究');
    fireEvent.click(screen.getByRole('button', { name: '保存候选' }));
    expect(updateResearchSession).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: /波动率研究/u }));
    await screen.findByDisplayValue('波动率研究');
    await act(async () => {
      saveRequest.resolve({ ...firstSession, title: '旧的晚到响应' });
      await Promise.resolve();
    });
    await waitFor(() => expect(screen.getByRole('button', { name: '保存候选' })).toBeEnabled());
    expect(screen.getByDisplayValue('波动率研究')).toBeInTheDocument();
    expect(screen.queryByText('候选已保存。')).toBeNull();
  });

  it('keeps local write results without refresh-failed copy after an initial load failure', async () => {
    vi.mocked(fetchResearchSessions)
      .mockRejectedValueOnce(new ApiError(503, 'down'))
      .mockRejectedValueOnce(new ApiError(503, 'down'));
    vi.mocked(fetchUnassignedResearchEvents).mockResolvedValue([]);
    vi.mocked(addManualInspiration).mockResolvedValue({
      session: firstSession,
      event: unassignedEvent,
    });
    vi.mocked(fetchResearchSession).mockResolvedValue({ session: firstSession, events: [] });

    render(
      <ResearchPage strategies={[{ id: 'dual_ma', name: '双均线' }]} copy={getResearchCopy('zh')} />
    );
    expect(await screen.findByText('服务端请求失败，请稍后重试。')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: '策略' }), {
      target: { value: 'dual_ma' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: '灵感内容' }), {
      target: { value: '记录' },
    });
    fireEvent.click(screen.getByRole('button', { name: '添加灵感' }));
    await waitFor(() => expect(addManualInspiration).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('灵感已添加。')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /双均线研究/u })).toBeInTheDocument();
    expect(screen.getByText('服务端请求失败，请稍后重试。')).toBeInTheDocument();
    expect(screen.queryByText(/刷新失败，当前显示的是上次成功加载的内容/u)).toBeNull();
  });

  it('shows unassigned event failure separately and retries only the event read', async () => {
    vi.mocked(fetchUnassignedResearchEvents)
      .mockRejectedValueOnce(new ApiError(503, 'events down'))
      .mockResolvedValueOnce([unassignedEvent]);

    render(
      <ResearchPage strategies={[{ id: 'dual_ma', name: '双均线' }]} copy={getResearchCopy('zh')} />
    );
    expect(await screen.findByRole('button', { name: /双均线研究/u })).toBeInTheDocument();
    expect(await screen.findByText('服务端请求失败，请稍后重试。')).toBeInTheDocument();
    expect(fetchResearchSessions).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByText('调整研究导航')).toBeInTheDocument();
    expect(fetchUnassignedResearchEvents).toHaveBeenCalledTimes(2);
    expect(fetchResearchSessions).toHaveBeenCalledTimes(1);
  });

  it('removes an excluded event while preserving unsaved edits and gives feedback', async () => {
    render(
      <ResearchPage strategies={[{ id: 'dual_ma', name: '双均线' }]} copy={getResearchCopy('zh')} />
    );
    fireEvent.click(await screen.findByRole('button', { name: /双均线研究/u }));
    await screen.findByDisplayValue('双均线研究');
    fireEvent.change(screen.getByLabelText('研究目标'), { target: { value: '未保存目标' } });
    expect(screen.getByText('回测已完成')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '排除' }));
    expect(await screen.findByText('事件已排除。')).toBeInTheDocument();
    await waitFor(() => expect(excludeResearchEvent).toHaveBeenCalledWith('rs-1', 're-1'));
    expect(fetchResearchSession).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('回测已完成')).toBeNull();
    expect(screen.queryByRole('button', { name: '排除' })).toBeNull();
    expect(screen.getByLabelText('研究目标')).toHaveValue('未保存目标');
  });

  it('adds an assigned event to the detail timeline while preserving unsaved edits', async () => {
    render(
      <ResearchPage strategies={[{ id: 'dual_ma', name: '双均线' }]} copy={getResearchCopy('zh')} />
    );
    fireEvent.click(await screen.findByRole('button', { name: /双均线研究/u }));
    await screen.findByDisplayValue('双均线研究');
    fireEvent.change(screen.getByLabelText('待验证问题'), { target: { value: '未保存问题' } });
    const detailPanel = screen.getByRole('region', { name: '候选内容' });
    expect(within(detailPanel).queryByText('调整研究导航')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '归入当前研究' }));
    expect(await screen.findByText('事件已归入当前研究。')).toBeInTheDocument();
    await waitFor(() => expect(assignResearchEvent).toHaveBeenCalledWith('rs-1', 're-unassigned'));
    expect(fetchResearchSession).toHaveBeenCalledTimes(2);
    expect(within(detailPanel).getByText('调整研究导航')).toBeInTheDocument();
    expect(within(detailPanel).getByText('回测已完成')).toBeInTheDocument();
    expect(screen.getByLabelText('待验证问题')).toHaveValue('未保存问题');
  });

  it('reports idea success after switching sessions and locks the inspiration input while pending', async () => {
    const addRequest = deferred<{ session: ResearchSession; event: typeof unassignedEvent }>();
    vi.mocked(addManualInspiration).mockReturnValueOnce(addRequest.promise);
    vi.mocked(fetchResearchSession)
      .mockResolvedValueOnce({ session: firstSession, events: [] })
      .mockResolvedValueOnce({ session: secondSession, events: [] });

    render(
      <ResearchPage strategies={[{ id: 'dual_ma', name: '双均线' }]} copy={getResearchCopy('zh')} />
    );
    fireEvent.click(await screen.findByRole('button', { name: /双均线研究/u }));
    await screen.findByDisplayValue('双均线研究');
    const strategySelect = screen.getByRole('combobox', { name: '策略' });
    const ideaInput = screen.getByRole('textbox', { name: '灵感内容' });
    const addButton = screen.getByRole('button', { name: '添加灵感' });
    fireEvent.change(strategySelect, { target: { value: 'dual_ma' } });
    fireEvent.change(ideaInput, { target: { value: '提交的灵感' } });
    fireEvent.click(addButton);
    expect(addManualInspiration).toHaveBeenCalledTimes(1);
    expect(addButton).toBeDisabled();
    expect(ideaInput).toBeDisabled();
    expect(strategySelect).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /波动率研究/u }));
    await screen.findByDisplayValue('波动率研究');
    await act(async () => {
      addRequest.resolve({
        session: { ...firstSession, id: 'rs-new', title: '新灵感研究' },
        event: unassignedEvent,
      });
      await Promise.resolve();
    });
    expect(await screen.findByText('灵感已添加。')).toBeInTheDocument();
    expect(screen.getByDisplayValue('波动率研究')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: '灵感内容' })).toHaveValue('');
    expect(screen.getByRole('button', { name: '添加灵感' })).toBeEnabled();
  });

  it('aborts the previous detail request when switching sessions and on unmount', async () => {
    const firstDetail = deferred<ResearchSessionDetail>();
    const signals: Array<AbortSignal | undefined> = [];
    vi.mocked(fetchResearchSession).mockImplementation((id, signal) => {
      signals.push(signal);
      if (id === 'rs-1') return firstDetail.promise;
      return Promise.resolve({ session: secondSession, events: [] });
    });

    const view = render(
      <ResearchPage strategies={[{ id: 'dual_ma', name: '双均线' }]} copy={getResearchCopy('zh')} />
    );
    fireEvent.click(await screen.findByRole('button', { name: /双均线研究/u }));
    await waitFor(() => expect(signals.length).toBe(1));
    expect(signals[0]).toBeInstanceOf(AbortSignal);
    expect(signals[0]?.aborted).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /波动率研究/u }));
    await screen.findByDisplayValue('波动率研究');
    expect(signals[0]?.aborted).toBe(true);
    expect(signals.length).toBe(2);
    expect(signals[1]?.aborted).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /双均线研究/u }));
    await waitFor(() => expect(signals.length).toBe(3));
    expect(signals[2]?.aborted).toBe(false);
    view.unmount();
    expect(signals[2]?.aborted).toBe(true);
  });
});
