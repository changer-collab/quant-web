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
  if (kind === 'auth') return `认证失败（HTTP ${status}）`;
  if (kind === 'forbidden') return `无权限访问（HTTP ${status}）`;
  if (kind === 'not_found') return `请求的记录不存在（HTTP ${status}）`;
  return `请求失败（HTTP ${status}）`;
}

function responseError(status: number, code: string, message: string): ApiError {
  return new ApiError(status, message, { code, message }, 'response');
}

function isAbortError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('name' in error)) return false;
  const name = (error as { name?: unknown }).name;
  return name === 'AbortError' || name === 'TimeoutError';
}

function transportError(error: unknown, aborted: boolean, timeoutMs: number): ApiError {
  if (aborted || isAbortError(error)) {
    return new ApiError(0, `请求超时（${timeoutMs}ms），请稍后重试。`, undefined, 'timeout');
  }
  return new ApiError(0, '网络连接失败，请检查网络后重试。', undefined, 'network');
}

function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  return new Promise<Response>((resolve, reject) => {
    let settled = false;
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout>;
    const finish = (action: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      action();
    };
    const timeout = () =>
      new ApiError(0, `请求超时（${timeoutMs}ms），请稍后重试。`, undefined, 'timeout');

    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      finish(() => reject(timeout()));
    }, timeoutMs);

    let pending: Promise<Response>;
    try {
      pending = Promise.resolve(fetch(url, { ...init, signal: controller.signal }));
    } catch (error) {
      finish(() => reject(transportError(error, timedOut || controller.signal.aborted, timeoutMs)));
      return;
    }
    pending.then(
      (response) => finish(() => resolve(response)),
      (error) =>
        finish(() =>
          reject(transportError(error, timedOut || controller.signal.aborted, timeoutMs))
        )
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

type ResponseMode = 'json' | 'optional-json' | 'none';

async function request<T>(
  path: string,
  init: RequestInit,
  mode: ResponseMode,
  options?: ApiRequestOptions
): Promise<T> {
  const res = await fetchWithTimeout(
    `${API_BASE}${path}`,
    init,
    options?.timeoutMs ?? API_TIMEOUT_MS
  );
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
  if (mode === 'optional-json' && text.trim() === '') {
    return undefined as T;
  }
  if (text.trim() === '') {
    throw responseError(res.status, 'INVALID_JSON', `服务端返回了空的 JSON 响应（${path}）。`);
  }

  const contentType = res.headers.get('content-type');
  if (!isJsonContentType(contentType)) {
    throw responseError(
      res.status,
      'INVALID_CONTENT_TYPE',
      `服务端返回了非 JSON 响应（Content-Type: ${contentType ?? '未知'}）。`
    );
  }

  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw responseError(res.status, 'INVALID_JSON', '服务端返回的 JSON 无法解析。');
  }

  if (options?.validate) {
    let valid = false;
    try {
      valid = options.validate(data);
    } catch {
      valid = false;
    }
    if (!valid) {
      const target = options.label ? `（${options.label}）` : '';
      throw responseError(res.status, 'INVALID_STRUCTURE', `服务端返回的数据结构不符合预期${target}。`);
    }
  }

  return data as T;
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
    'optional-json',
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
    'optional-json',
    options
  );
}

export async function apiDelete(path: string, options?: ApiRequestOptions): Promise<void> {
  return request<void>(path, { method: 'DELETE' }, 'none', options);
}
