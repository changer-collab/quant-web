import { ApiError, type ApiErrorKind } from './client';
import type { UiCopy } from '../data/types';

interface ErrorLike {
  kind?: ApiErrorKind;
  status?: number;
  body?: { code?: unknown } | null;
  message?: unknown;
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

function errorMessageToken(error: unknown): unknown {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    return (error as ErrorLike).message;
  }
  return undefined;
}

function responseErrorMessage(code: unknown, copy: UiCopy['apiErrors']): string {
  if (code === 'INVALID_CONTENT_TYPE') return copy.invalidContentType;
  if (code === 'INVALID_JSON') return copy.invalidJson;
  if (code === 'INVALID_STRUCTURE') return copy.invalidStructure;
  if (code === 'STRATEGY_MISMATCH') return copy.strategyMismatch;
  return copy.response;
}

export function isNotFoundApiError(error: unknown): boolean {
  return errorKind(error) === 'not_found' || errorStatus(error) === 404;
}

/** 将读取失败映射到统一的分类文案；不直接透出原始错误消息或内部 token */
export function describeApiError(error: unknown, ui: UiCopy): string {
  const copy = ui.apiErrors;
  const kind = errorKind(error);
  const status = errorStatus(error);
  const code = errorCode(error);
  const message = errorMessageToken(error);
  if (message === 'STRATEGY_MISMATCH' || code === 'STRATEGY_MISMATCH') {
    return copy.strategyMismatch;
  }
  if (
    code === 'INVALID_CONTENT_TYPE' ||
    code === 'INVALID_JSON' ||
    code === 'INVALID_STRUCTURE'
  ) {
    return responseErrorMessage(code, copy);
  }
  if (kind !== undefined || status !== undefined) {
    if (kind === 'response') return responseErrorMessage(code, copy);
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
      if (code !== undefined && status < 400) return responseErrorMessage(code, copy);
      return copy.http;
    }
    if (code !== undefined) return responseErrorMessage(code, copy);
    return copy.unknown;
  }
  if (code !== undefined) return responseErrorMessage(code, copy);
  return copy.unknown;
}
