import { describe, expect, it } from 'vitest';
import { ApiError, type ApiErrorKind } from '../src/api/client';
import { describeApiError, isNotFoundApiError } from '../src/api/error-copy';
import { getUiCopy } from '../src/appData';
import { toError } from '../src/hooks/useApi';

const zh = getUiCopy('zh');
const en = getUiCopy('en');
const cjk = /[\u4e00-\u9fff]/u;

describe('describeApiError', () => {
  const statusByKind: Record<ApiErrorKind, number> = {
    auth: 401,
    forbidden: 403,
    not_found: 404,
    http: 500,
    network: 0,
    timeout: 0,
    aborted: 0,
    response: 200,
  };

  it.each([
    'auth',
    'forbidden',
    'not_found',
    'http',
    'network',
    'timeout',
    'aborted',
  ] as const)('maps the %s kind to localized copy', (kind) => {
    const error = new ApiError(statusByKind[kind], 'raw detail', undefined, kind);
    expect(describeApiError(error, zh)).toBe(zh.apiErrors[kind]);
    expect(describeApiError(error, en)).toBe(en.apiErrors[kind]);
  });

  it.each([
    ['INVALID_CONTENT_TYPE', 'invalidContentType'],
    ['INVALID_JSON', 'invalidJson'],
    ['INVALID_STRUCTURE', 'invalidStructure'],
    ['STRATEGY_MISMATCH', 'strategyMismatch'],
  ] as const)('maps response code %s to %s', (code, key) => {
    const error = new ApiError(200, 'raw detail', { code }, 'response');
    expect(describeApiError(error, zh)).toBe(zh.apiErrors[key]);
    expect(describeApiError(error, en)).toBe(en.apiErrors[key]);
    expect(describeApiError({ kind: 'response', body: { code } }, zh)).toBe(zh.apiErrors[key]);
  });

  it('falls back to response copy for unknown response codes', () => {
    const error = new ApiError(200, 'raw detail', { code: 'SOMETHING_ELSE' }, 'response');
    expect(describeApiError(error, zh)).toBe(zh.apiErrors.response);
    expect(describeApiError(error, en)).toBe(en.apiErrors.response);
  });

  it('maps plain objects with status and kind fields', () => {
    expect(describeApiError({ status: 401 }, zh)).toBe(zh.apiErrors.auth);
    expect(describeApiError({ status: 403 }, en)).toBe(en.apiErrors.forbidden);
    expect(describeApiError({ status: 404 }, zh)).toBe(zh.apiErrors.not_found);
    expect(describeApiError({ status: 502 }, en)).toBe(en.apiErrors.http);
    expect(describeApiError({ kind: 'network' }, zh)).toBe(zh.apiErrors.network);
    expect(describeApiError({ kind: 'something-else' }, en)).toBe(en.apiErrors.unknown);
    expect(describeApiError(new ApiError(0, 'raw', undefined, 'something-else' as never), en)).toBe(
      en.apiErrors.unknown
    );
  });

  it('maps STRATEGY_MISMATCH errors without exposing the internal token', () => {
    const error = new Error('STRATEGY_MISMATCH');
    expect(describeApiError(error, zh)).toBe(zh.apiErrors.strategyMismatch);
    expect(describeApiError(error, en)).toBe(en.apiErrors.strategyMismatch);
    expect(describeApiError(error, en)).not.toContain('STRATEGY_MISMATCH');
    expect(describeApiError(new ApiError(200, '', { code: 'STRATEGY_MISMATCH' }, 'response'), en)).toBe(
      en.apiErrors.strategyMismatch
    );
    expect(describeApiError('STRATEGY_MISMATCH', zh)).toBe(zh.apiErrors.strategyMismatch);
  });

  it('prioritizes explicit client response codes even when kind is omitted', () => {
    expect(describeApiError(new ApiError(500, '', { code: 'INVALID_JSON' }), en)).toBe(
      en.apiErrors.invalidJson
    );
  });

  it('does not return raw messages for plain errors or strings', () => {
    for (const input of [
      new Error('Unknown error'),
      new Error('服务端内部细节'),
      new Error('raw token XYZ'),
      'raw string failure',
      null,
      undefined,
    ]) {
      expect(describeApiError(input, zh)).toBe(zh.apiErrors.unknown);
      expect(describeApiError(input, en)).toBe(en.apiErrors.unknown);
    }
  });

  it('never exposes Chinese text or internal tokens in the English copy', () => {
    const samples: unknown[] = [
      ...(['auth', 'forbidden', 'not_found', 'http', 'network', 'timeout', 'aborted'] as const).map(
        (kind) => new ApiError(statusByKind[kind], '中文原始消息', undefined, kind)
      ),
      ...['INVALID_CONTENT_TYPE', 'INVALID_JSON', 'INVALID_STRUCTURE', 'STRATEGY_MISMATCH'].map(
        (code) => new ApiError(200, '中文原始消息', { code }, 'response')
      ),
      new ApiError(500, '中文原始消息', { message: '中文原始消息' }),
      new Error('STRATEGY_MISMATCH'),
      new Error('中文错误'),
      new Error('Unknown error'),
      '中文错误',
      {},
    ];
    for (const sample of samples) {
      const text = describeApiError(sample, en);
      expect(text).not.toMatch(cjk);
      expect(text).not.toContain('STRATEGY_MISMATCH');
      expect(text).not.toContain('Unknown error');
      expect(text).not.toContain('raw token');
    }
  });

  it('classifies not-found errors by kind or status', () => {
    expect(isNotFoundApiError(new ApiError(404, 'missing'))).toBe(true);
    expect(isNotFoundApiError({ status: 404 })).toBe(true);
    expect(isNotFoundApiError(new ApiError(500, 'down'))).toBe(false);
    expect(isNotFoundApiError(new Error('missing'))).toBe(false);
  });

  it('keeps a non-leaky fallback error in toError', () => {
    const error = toError(undefined);
    expect(error).toBeInstanceOf(Error);
    expect(error.message).not.toContain('Unknown error');
    expect(describeApiError(error, zh)).toBe(zh.apiErrors.unknown);
    expect(describeApiError(error, en)).toBe(en.apiErrors.unknown);
  });
});
