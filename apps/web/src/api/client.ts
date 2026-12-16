/** API 请求封装 */

const API_BASE = '/api';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public body?: {
      code?: string;
      message?: string;
      issues?: { code: string; date?: string; message: string }[];
    }
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function apiGet<T>(path: string): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`);
  if (!res.ok) {
    throw new ApiError(
      res.status,
      `API error: ${res.status} ${res.statusText}`,
      await res.json().catch(() => undefined)
    );
  }
  return res.json() as Promise<T>;
}

export async function apiPost<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    throw new ApiError(
      res.status,
      `API error: ${res.status} ${res.statusText}`,
      await res.json().catch(() => undefined)
    );
  }
  return res.json() as Promise<T>;
}

export async function apiPut<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new ApiError(
      res.status,
      `API error: ${res.status} ${res.statusText}`,
      await res.json().catch(() => undefined)
    );
  }
  return res.json() as Promise<T>;
}

export async function apiDelete(path: string): Promise<void> {
  const res = await fetch(`${API_BASE}${path}`, { method: 'DELETE' });
  if (!res.ok) {
    throw new ApiError(
      res.status,
      `API error: ${res.status} ${res.statusText}`,
      await res.json().catch(() => undefined)
    );
  }
}
