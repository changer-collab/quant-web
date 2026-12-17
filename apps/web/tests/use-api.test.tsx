import { describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useApi } from '../src/hooks/useApi';
import { ApiError } from '../src/api/client';

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('useApi', () => {
  it('stays idle with autoLoad=false and loads on manual reload', async () => {
    const fetcher = vi.fn().mockResolvedValue('value');
    const { result } = renderHook(() => useApi(fetcher, false));

    expect(fetcher).not.toHaveBeenCalled();
    expect(result.current.data).toBeNull();
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeNull();
    expect(result.current.status).toBe('idle');
    expect(result.current.loaded).toBe(false);

    await act(async () => {
      await result.current.reload();
    });

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(result.current.data).toBe('value');
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeNull();
    expect(result.current.status).toBe('success');
    expect(result.current.loaded).toBe(true);
  });

  it('distinguishes initial loading from a successful empty array result', async () => {
    const pending = deferred<string[]>();
    const { result } = renderHook(() => useApi(() => pending.promise));

    expect(result.current.loading).toBe(true);
    expect(result.current.status).toBe('loading');
    expect(result.current.loaded).toBe(false);
    expect(result.current.data).toBeNull();

    await act(async () => {
      pending.resolve([]);
    });

    expect(result.current.data).toEqual([]);
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeNull();
    expect(result.current.status).toBe('success');
    expect(result.current.loaded).toBe(true);
  });

  it('distinguishes initial loading from a successful null value', async () => {
    const pending = deferred<null>();
    const { result } = renderHook(() => useApi<null>(() => pending.promise));

    expect(result.current.loading).toBe(true);
    expect(result.current.loaded).toBe(false);

    await act(async () => {
      pending.resolve(null);
    });

    expect(result.current.data).toBeNull();
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeNull();
    expect(result.current.status).toBe('success');
    expect(result.current.loaded).toBe(true);
  });

  it('keeps the structured ApiError when a request fails', async () => {
    const failure = new ApiError(403, '无权限访问', { code: 'FORBIDDEN' });
    const { result } = renderHook(() => useApi(() => Promise.reject(failure)));

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.error).toBe(failure);
    expect(result.current.error).toBeInstanceOf(ApiError);
    const error = result.current.error as ApiError;
    expect(error.kind).toBe('forbidden');
    expect(error.status).toBe(403);
    expect(error.body?.code).toBe('FORBIDDEN');
    expect(result.current.data).toBeNull();
    expect(result.current.status).toBe('error');
    expect(result.current.loaded).toBe(false);
  });

  it('retains previous data during refresh and marks refresh failures', async () => {
    const second = deferred<string>();
    const third = deferred<string>();
    let calls = 0;
    const fetcher = vi.fn(() => {
      calls += 1;
      if (calls === 1) return Promise.resolve('first');
      return calls === 2 ? second.promise : third.promise;
    });
    const { result } = renderHook(() => useApi(fetcher));

    await waitFor(() => expect(result.current.data).toBe('first'));
    expect(result.current.loaded).toBe(true);

    let refresh!: Promise<void>;
    act(() => {
      refresh = result.current.reload();
    });
    expect(result.current.loading).toBe(true);
    expect(result.current.data).toBe('first');
    expect(result.current.error).toBeNull();

    await act(async () => {
      second.reject(new ApiError(503, '服务暂不可用', { code: 'UNAVAILABLE' }));
      await refresh;
    });

    expect(result.current.data).toBe('first');
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeInstanceOf(ApiError);
    expect((result.current.error as ApiError).status).toBe(503);
    expect(result.current.status).toBe('error');
    expect(result.current.loaded).toBe(true);

    act(() => {
      refresh = result.current.reload();
    });
    expect(result.current.loading).toBe(true);
    expect(result.current.error).toBeNull();
    expect(result.current.data).toBe('first');

    await act(async () => {
      third.resolve('recovered');
      await refresh;
    });
    expect(result.current.data).toBe('recovered');
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeNull();
    expect(result.current.status).toBe('success');
    expect(result.current.loaded).toBe(true);
  });

  it('hides previous data immediately on requestKey change and ignores stale responses', async () => {
    const pendingA = deferred<string>();
    const pendingB = deferred<string>();
    let key = 'a';
    const fetcher = vi.fn(() => (key === 'a' ? pendingA.promise : pendingB.promise));
    const { result, rerender } = renderHook(() => useApi(fetcher, true, key));

    await act(async () => {
      pendingA.resolve('A');
    });
    expect(result.current.data).toBe('A');

    key = 'b';
    rerender();
    expect(result.current.data).toBeNull();
    expect(result.current.loading).toBe(true);
    expect(result.current.error).toBeNull();
    expect(result.current.status).toBe('loading');

    await act(async () => {
      pendingB.resolve('B');
    });
    expect(result.current.data).toBe('B');
    expect(result.current.loading).toBe(false);

    await act(async () => {
      pendingA.resolve('late A');
    });
    expect(result.current.data).toBe('B');
  });

  it('ignores an earlier key response that resolves after the latest key', async () => {
    const pendingA = deferred<string>();
    const pendingB = deferred<string>();
    let key = 'a';
    const fetcher = vi.fn(() => (key === 'a' ? pendingA.promise : pendingB.promise));
    const { result, rerender } = renderHook(() => useApi(fetcher, true, key));

    key = 'b';
    rerender();
    expect(result.current.data).toBeNull();

    await act(async () => {
      pendingB.resolve('B');
    });
    expect(result.current.data).toBe('B');

    await act(async () => {
      pendingA.resolve('A');
    });
    expect(result.current.data).toBe('B');
    expect(result.current.loading).toBe(false);
  });

  it('accepts only the latest reload for the same requestKey', async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    const requests = [first, second];
    let index = 0;
    const fetcher = vi.fn(() => requests[index++].promise);
    const { result } = renderHook(() => useApi(fetcher));

    let latest!: Promise<void>;
    act(() => {
      latest = result.current.reload();
    });
    expect(fetcher).toHaveBeenCalledTimes(2);

    await act(async () => {
      second.resolve('new');
      await latest;
    });
    expect(result.current.data).toBe('new');
    expect(result.current.loading).toBe(false);

    await act(async () => {
      first.resolve('old');
    });
    expect(result.current.data).toBe('new');
    expect(result.current.loading).toBe(false);
  });

  it('does not refetch when the fetcher identity changes but uses the latest fetcher on reload', async () => {
    let version = 1;
    const firstFetcher = vi.fn(() => Promise.resolve(`v${version}`));
    const { result, rerender } = renderHook(
      ({ fetcher }: { fetcher: () => Promise<string> }) => useApi(fetcher),
      { initialProps: { fetcher: firstFetcher } }
    );

    await waitFor(() => expect(result.current.data).toBe('v1'));
    expect(firstFetcher).toHaveBeenCalledTimes(1);

    version = 2;
    const secondFetcher = vi.fn(() => Promise.resolve(`v${version}`));
    rerender({ fetcher: secondFetcher });
    await act(async () => {
      await Promise.resolve();
    });
    expect(secondFetcher).not.toHaveBeenCalled();
    expect(firstFetcher).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.reload();
    });
    expect(secondFetcher).toHaveBeenCalledTimes(1);
    expect(result.current.data).toBe('v2');
  });

  it('does not auto-load after key changes when autoLoad is false', async () => {
    let key = 'a';
    const fetcher = vi.fn(() => Promise.resolve(key));
    const { result, rerender } = renderHook(
      ({ requestKey }: { requestKey: string }) => useApi(fetcher, false, requestKey),
      { initialProps: { requestKey: 'a' } }
    );

    expect(fetcher).not.toHaveBeenCalled();
    expect(result.current.status).toBe('idle');

    await act(async () => {
      await result.current.reload();
    });
    expect(result.current.data).toBe('a');

    key = 'b';
    rerender({ requestKey: 'b' });
    expect(result.current.data).toBeNull();
    expect(result.current.loading).toBe(false);
    expect(result.current.status).toBe('idle');
    expect(fetcher).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.reload();
    });
    expect(result.current.data).toBe('b');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('aborts in-flight requests on unmount and ignores reload afterwards', async () => {
    const pending = deferred<string>();
    let signal: AbortSignal | undefined;
    const fetcher = vi.fn((nextSignal?: AbortSignal) => {
      signal = nextSignal;
      return pending.promise;
    });
    const { result, unmount } = renderHook(() => useApi(fetcher));

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(signal?.aborted).toBe(false);
    const reload = result.current.reload;

    unmount();
    expect(signal?.aborted).toBe(true);

    await act(async () => {
      await reload();
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('aborts previous requests on key changes and when a new reload starts', async () => {
    const pending = [deferred<string>(), deferred<string>(), deferred<string>()];
    const signals: AbortSignal[] = [];
    let call = 0;
    let key = 'a';
    const fetcher = vi.fn((signal?: AbortSignal) => {
      signals.push(signal!);
      return pending[call++].promise;
    });
    const { result, rerender } = renderHook(() => useApi(fetcher, true, key));

    expect(signals).toHaveLength(1);
    expect(signals[0].aborted).toBe(false);

    key = 'b';
    rerender();
    expect(signals[0].aborted).toBe(true);
    expect(signals).toHaveLength(2);
    expect(signals[1].aborted).toBe(false);

    let latest!: Promise<void>;
    act(() => {
      latest = result.current.reload();
    });
    expect(signals[1].aborted).toBe(true);
    expect(signals).toHaveLength(3);
    expect(signals[2].aborted).toBe(false);

    await act(async () => {
      pending[2].resolve('B2');
      await latest;
    });
    expect(result.current.data).toBe('B2');
  });

  it('resets loading to idle when autoLoad turns false during an in-flight request', async () => {
    const pending = deferred<string>();
    let signal: AbortSignal | undefined;
    const fetcher = vi.fn((nextSignal?: AbortSignal) => {
      signal = nextSignal;
      return pending.promise;
    });
    const { result, rerender } = renderHook(
      ({ autoLoad }: { autoLoad: boolean }) => useApi(fetcher, autoLoad),
      { initialProps: { autoLoad: true } }
    );

    expect(result.current.loading).toBe(true);
    expect(result.current.status).toBe('loading');
    expect(signal?.aborted).toBe(false);

    rerender({ autoLoad: false });
    expect(signal?.aborted).toBe(true);
    expect(result.current.loading).toBe(false);
    expect(result.current.status).toBe('idle');
    expect(result.current.error).toBeNull();

    await act(async () => {
      pending.resolve('late');
    });
    expect(result.current.data).toBeNull();
    expect(result.current.loading).toBe(false);
    expect(result.current.status).toBe('idle');
  });

  it('preserves a message from plain object rejections', async () => {
    const { result } = renderHook(() =>
      useApi<string>(() => Promise.reject({ message: 'plain failure' }))
    );

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBeInstanceOf(Error);
    expect(result.current.error?.message).toBe('plain failure');
    expect(result.current.status).toBe('error');
  });
});
