import { ApiError, type ApiErrorKind } from './client';
import type { UiCopy } from '../data/types';
import type { ApiStateError } from '../hooks/useApi';

export function toApiStateError(error: unknown): ApiStateError {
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

interface ErrorLike {
  kind?: ApiErrorKind;
  status?: number;
  body?: { code?: unknown } | null;
}

function errorKind(error: unknown): ApiErrorKind | undefined {
  if (error instanceof ApiError) return error.kind;
  if (typeof error === 'object' && error !== null && 'kind' in error) {
    const kind = (error as ErrorLike).kind;
    if (typeof kind === 'string') return kind;
  }
  return undefined;
}

function errorStatus(error: unknown): number | undefined {
  if (error instanceof ApiError) return error.status;
  if (typeof error === 'object' && error !== null && 'status' in error) {
    const status = (error as ErrorLike).status;
    if (typeof status === 'number') return status;
  }
  return undefined;
}

function errorCode(error: unknown): unknown {
  if (error instanceof ApiError) return error.body?.code;
  if (typeof error === 'object' && error !== null && 'body' in error) {
    return (error as ErrorLike).body?.code;
  }
  return undefined;
}

export function isNotFoundApiError(error: unknown): boolean {
  return errorKind(error) === 'not_found' || errorStatus(error) === 404;
}

/** 将读取失败映射到统一的分类文案 */
export function describeApiError(error: unknown, ui: UiCopy): string {
  const copy = ui.apiErrors;
  const kind = errorKind(error);
  const status = errorStatus(error);
  if (kind !== undefined || status !== undefined) {
    const code = errorCode(error);
    if (kind === 'response') {
      if (code === 'INVALID_CONTENT_TYPE') return copy.invalidContentType;
      if (code === 'INVALID_JSON') return copy.invalidJson;
      if (code === 'INVALID_STRUCTURE') return copy.invalidStructure;
      return copy.response;
    }
    if (kind === 'auth') return copy.auth;
    if (kind === 'forbidden') return copy.forbidden;
    if (kind === 'not_found') return copy.not_found;
    if (kind === 'network') return copy.network;
    if (kind === 'timeout') return copy.timeout;
    if (kind === 'aborted') return copy.aborted;
    if (kind === 'http') return copy.http;
    if (typeof status === 'number' && status > 0) {
      if (status === 401) return copy.auth;
      if (status === 403) return copy.forbidden;
      if (status === 404) return copy.not_found;
      return copy.http;
    }
    if (code === 'INVALID_CONTENT_TYPE') return copy.invalidContentType;
    if (code === 'INVALID_JSON') return copy.invalidJson;
    if (code === 'INVALID_STRUCTURE') return copy.invalidStructure;
    if (error instanceof ApiError) return copy.response;
    return copy.unknown;
  }
  if (error instanceof Error && error.message.trim()) return error.message;
  if (typeof error === 'string' && error.trim()) return error;
  return copy.unknown;
}
