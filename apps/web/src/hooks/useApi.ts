import { useState, useEffect, useCallback, useRef } from 'react';
import { ApiError, type ApiErrorBody, type ApiErrorKind } from '../api/client';

export type ApiStatus = 'idle' | 'loading' | 'success' | 'error';

/** 请求错误对象；ApiError 会保留 kind/status/body，普通 Error 也保持可读 message */
export type ApiStateError = Error & {
  readonly kind?: ApiErrorKind;
  readonly status?: number;
  readonly body?: ApiErrorBody;
};

export interface ApiState<T> {
  data: T | null;
  loading: boolean;
  error: ApiStateError | null;
  status: ApiStatus;
  loaded: boolean;
  reload: () => Promise<void>;
}

interface InternalState<T> {
  data: T | null;
  loading: boolean;
  error: ApiStateError | null;
  status: ApiStatus;
  loaded: boolean;
}

function initialState<T>(autoLoad: boolean): InternalState<T> {
  return {
    data: null,
    loading: autoLoad,
    error: null,
    status: autoLoad ? 'loading' : 'idle',
    loaded: false,
  };
}

function toError(error: unknown): ApiStateError {
  if (error instanceof ApiError) return error;
  if (error instanceof Error) return error as ApiStateError;
  if (
    typeof error === 'object' &&
    error !== null &&
    'message' in error &&
    typeof (error as { message?: unknown }).message === 'string'
  ) {
    return new Error((error as { message: string }).message);
  }
  return new Error(typeof error === 'string' ? error : 'Unknown error');
}

/** 通用 API 请求 hook，支持自动加载、手动刷新与请求键隔离 */
export function useApi<T>(
  fetcher: (signal: AbortSignal) => Promise<T>,
  autoLoad = true,
  requestKey?: string
): ApiState<T> {
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const mountedRef = useRef(true);
  const sequenceRef = useRef(0);
  const activeControllerRef = useRef<AbortController | null>(null);
  const lastKeyRef = useRef(requestKey);
  const [state, setState] = useState<InternalState<T>>(() => initialState<T>(autoLoad));

  // 切换查询键时立即丢弃旧键的数据，并作废旧键仍在途的请求
  if (lastKeyRef.current !== requestKey) {
    lastKeyRef.current = requestKey;
    sequenceRef.current += 1;
    setState(initialState<T>(autoLoad));
  }

  const load = useCallback(async () => {
    if (!mountedRef.current) return;
    const sequence = ++sequenceRef.current;
    activeControllerRef.current?.abort();
    const controller = new AbortController();
    activeControllerRef.current = controller;
    setState((prev) => ({
      ...prev,
      loading: true,
      error: null,
      status: 'loading',
    }));
    try {
      const data = await fetcherRef.current(controller.signal);
      if (activeControllerRef.current === controller) activeControllerRef.current = null;
      if (!mountedRef.current || sequence !== sequenceRef.current) return;
      setState({
        data,
        loading: false,
        error: null,
        status: 'success',
        loaded: true,
      });
    } catch (err) {
      if (activeControllerRef.current === controller) activeControllerRef.current = null;
      if (!mountedRef.current || sequence !== sequenceRef.current) return;
      const error = toError(err);
      setState((prev) => ({
        ...prev,
        loading: false,
        error,
        status: 'error',
      }));
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      sequenceRef.current += 1;
      activeControllerRef.current?.abort();
      activeControllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (autoLoad) {
      void load();
    } else {
      setState((prev) => {
        if (!prev.loading && prev.status !== 'loading') return prev;
        return {
          ...prev,
          loading: false,
          status: prev.loaded ? 'success' : 'idle',
        };
      });
    }
    return () => {
      sequenceRef.current += 1;
      activeControllerRef.current?.abort();
      activeControllerRef.current = null;
    };
  }, [autoLoad, requestKey, load]);

  return {
    data: state.data,
    loading: state.loading,
    error: state.error,
    status: state.status,
    loaded: state.loaded,
    reload: load,
  };
}
