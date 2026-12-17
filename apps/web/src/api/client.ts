/** API 请求封装 */

const API_BASE = '/api';

/** 普通请求的统一超时时间（毫秒） */
export const API_TIMEOUT_MS = 15_000;

export type ApiErrorKind =
  | 'auth'
  | 'forbidden'
  | 'not_found'
  | 'http'
  | 'network'
  | 'timeout'
  | 'aborted'
  | 'response';

export interface ApiErrorIssue {
  code: string;
  date?: string;
  message: string;
}

export interface ApiErrorBody {
  code?: string;
  message?: string;
  issues?: ApiErrorIssue[];
  error?: string;
  [key: string]: unknown;
}

export interface ApiRequestOptions {
  /** 覆盖默认超时时间，主要用于测试或特殊请求 */
  timeoutMs?: number;
  /** 调用方取消信号；与内部超时信号组合，取消不会被误报为超时 */
  signal?: AbortSignal;
  /** 响应结构校验；返回 false 时抛出 response 类 ApiError */
  validate?: (value: unknown) => boolean;
  /** 校验失败时用于定位端点的标签 */
  label?: string;
}

function kindForStatus(status: number): ApiErrorKind {
  if (status === 401) return 'auth';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  return 'http';
}

export class ApiError extends Error {
  readonly kind: ApiErrorKind;

  constructor(
    public status: number,
    message: string,
    public body?: ApiErrorBody,
    kind?: ApiErrorKind
  ) {
    super(message);
    this.name = 'ApiError';
    this.kind = kind ?? kindForStatus(status);
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export function isApiError(error: unknown, kind?: ApiErrorKind): error is ApiError {
  return error instanceof ApiError && (kind === undefined || error.kind === kind);
}

/** 返回 ApiError 的分类；非 ApiError 返回 null */
export function getApiErrorKind(error: unknown): ApiErrorKind | null {
  return error instanceof ApiError ? error.kind : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isJsonContentType(contentType: string | null): boolean {
  if (!contentType) return false;
  const mime = contentType.split(';', 1)[0].trim().toLowerCase();
  return mime === 'application/json' || mime.endsWith('+json');
}

function defaultHttpMessage(status: number, kind: ApiErrorKind): string {
  if (kind === 'auth') return `Authentication failed (HTTP ${status})`;
  if (kind === 'forbidden') return `Permission denied (HTTP ${status})`;
  if (kind === 'not_found') return `Record not found (HTTP ${status})`;
  return `Request failed (HTTP ${status})`;
}

function responseError(status: number, code: string, message: string): ApiError {
  return new ApiError(status, message, { code, message }, 'response');
}

function isAbortError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('name' in error)) return false;
  const name = (error as { name?: unknown }).name;
  return name === 'AbortError' || name === 'TimeoutError';
}

type AbortReason = 'timeout' | 'aborted' | null;

interface RequestContext {
  signal: AbortSignal;
  transportError: (error?: unknown) => ApiError;
  cleanup: () => void;
}

function createRequestContext(
  externalSignal: AbortSignal | undefined,
  timeoutMs: number
): RequestContext {
  const controller = new AbortController();
  let abortReason: AbortReason = null;

  const onExternalAbort = () => {
    if (abortReason !== null) return;
    abortReason = 'aborted';
    controller.abort();
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      abortReason = 'aborted';
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timer = setTimeout(() => {
    if (abortReason !== null) return;
    abortReason = 'timeout';
    controller.abort();
  }, timeoutMs);

  const cleanup = () => {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  };

  const transportError = (error?: unknown): ApiError => {
    if (abortReason === 'timeout') {
      return new ApiError(0, `Request timed out after ${timeoutMs}ms. Try again later.`, undefined, 'timeout');
    }
    if (abortReason === 'aborted' || isAbortError(error)) {
      return new ApiError(0, 'Request aborted.', undefined, 'aborted');
    }
    return new ApiError(0, 'Network connection failed. Check your connection and retry.', undefined, 'network');
  };

  return {
    signal: controller.signal,
    transportError,
    cleanup,
  };
}

function runWithContext<T>(work: Promise<T>, ctx: RequestContext): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    let onAbort: () => void = () => {};

    const finish = (action: () => void) => {
      if (settled) return;
      settled = true;
      ctx.signal.removeEventListener('abort', onAbort);
      action();
    };

    onAbort = () => {
      finish(() => reject(ctx.transportError()));
    };

    if (ctx.signal.aborted) {
      work.then(
        () => undefined,
        () => undefined
      );
      onAbort();
      return;
    }

    ctx.signal.addEventListener('abort', onAbort, { once: true });
    work.then(
      (value) => finish(() => resolve(value)),
      (error) => {
        if (error instanceof ApiError) {
          finish(() => reject(error));
        } else {
          finish(() => reject(ctx.transportError(error)));
        }
      }
    );
  });
}

async function readErrorBody(res: Response): Promise<ApiErrorBody | undefined> {
  if (res.status === 204 || res.status === 205) return undefined;
  try {
    const text = await res.text();
    if (!text.trim()) return undefined;
    const parsed: unknown = JSON.parse(text);
    if (!isRecord(parsed)) return undefined;
    const body: ApiErrorBody = { ...parsed };
    if (typeof body.code !== 'string' && typeof body.error === 'string') body.code = body.error;
    return body;
  } catch {
    return undefined;
  }
}

function serverMessage(body: ApiErrorBody | undefined): string | undefined {
  if (!body) return undefined;
  const message = body.message;
  return typeof message === 'string' && message.trim() ? message : undefined;
}

type ResponseMode = 'json' | 'none';

async function performRequest<T>(
  path: string,
  init: RequestInit,
  mode: ResponseMode,
  options: ApiRequestOptions | undefined,
  ctx: RequestContext
): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, { ...init, signal: ctx.signal });
  if (!res.ok) {
    const body = await readErrorBody(res);
    const kind = kindForStatus(res.status);
    const message = serverMessage(body) ?? defaultHttpMessage(res.status, kind);
    throw new ApiError(res.status, message, body, kind);
  }

  if (mode === 'none' || res.status === 204 || res.status === 205) {
    return undefined as T;
  }

  const text = await res.text();
  if (text.trim() === '') {
    throw responseError(res.status, 'INVALID_JSON', `The server returned an empty JSON response (${path}).`);
  }

  const contentType = res.headers.get('content-type');
  if (!isJsonContentType(contentType)) {
    throw responseError(
      res.status,
      'INVALID_CONTENT_TYPE',
      `The server returned a non-JSON response (Content-Type: ${contentType ?? 'unknown'}).`
    );
  }

  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw responseError(res.status, 'INVALID_JSON', 'The server response could not be parsed as JSON.');
  }

  if (options?.validate) {
    let valid = false;
    try {
      valid = options.validate(data);
    } catch {
      valid = false;
    }
    if (!valid) {
      const target = options.label ? ` (${options.label})` : '';
      throw responseError(
        res.status,
        'INVALID_STRUCTURE',
        `The server response structure does not match the expected shape${target}.`
      );
    }
  }

  return data as T;
}

async function request<T>(
  path: string,
  init: RequestInit,
  mode: ResponseMode,
  options?: ApiRequestOptions
): Promise<T> {
  const timeoutMs = options?.timeoutMs ?? API_TIMEOUT_MS;
  const ctx = createRequestContext(options?.signal, timeoutMs);
  try {
    if (ctx.signal.aborted) {
      throw ctx.transportError();
    }
    const work = performRequest<T>(path, init, mode, options, ctx);
    return await runWithContext(work, ctx);
  } finally {
    ctx.cleanup();
  }
}

export async function apiGet<T>(path: string, options?: ApiRequestOptions): Promise<T> {
  return request<T>(path, {}, 'json', options);
}

export async function apiPost<T>(
  path: string,
  body?: unknown,
  options?: ApiRequestOptions
): Promise<T> {
  return request<T>(
    path,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    },
    'json',
    options
  );
}

export async function apiPut<T>(
  path: string,
  body: unknown,
  options?: ApiRequestOptions
): Promise<T> {
  return request<T>(
    path,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
    'json',
    options
  );
}

export async function apiDelete(path: string, options?: ApiRequestOptions): Promise<void> {
  return request<void>(path, { method: 'DELETE' }, 'none', options);
}
