import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/api/client';
import {
  fetchStrategyConfig,
  saveStrategyConfig,
  getConfigConflict,
} from '../src/api/strategies-config';

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function stubFetch(responseOrFactory: Response | (() => Response | Promise<Response>)) {
  const fetchMock = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) => {
    const response =
      typeof responseOrFactory === 'function' ? responseOrFactory() : responseOrFactory.clone();
    return Promise.resolve(response);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const configResponse = {
  persisted: true,
  configSnapshot: { strategy: 'dual_ma', hash: 'hash-1', params: { short_period: 5 } },
  config_json: { short_period: 5 },
  hash: 'hash-1',
  updated_at: 1,
};

const savedResponse = {
  saved: true,
  configSnapshot: {
    strategy: 'dual_ma',
    hash: 'server-hash',
    params: { short_period: 8 },
  },
};

describe('strategies config client', () => {
  it('returns null by default when loading the config fails', async () => {
    stubFetch(() => jsonResponse({ error: 'boom' }, 500));
    await expect(fetchStrategyConfig('dual_ma')).resolves.toBeNull();
  });

  it('preserves structured errors when loading with throwOnError', async () => {
    stubFetch(() => jsonResponse({ error: 'missing' }, 404));
    let caught: unknown;
    try {
      await fetchStrategyConfig('dual_ma', undefined, { throwOnError: true });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ApiError);
    const apiError = caught as ApiError;
    expect(apiError.status).toBe(404);
    expect(apiError.kind).toBe('not_found');
    expect(apiError.body).toMatchObject({ error: 'missing' });
  });

  it('returns the persisted config snapshot for a successful load', async () => {
    const fetchMock = stubFetch(() => jsonResponse(configResponse));
    await expect(
      fetchStrategyConfig('dual_ma', undefined, { throwOnError: true })
    ).resolves.toEqual(configResponse);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/strategies/dual_ma/config',
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
  });

  it('keeps the legacy object signature compatible on success and failure', async () => {
    const fetchMock = stubFetch(() => jsonResponse(savedResponse));
    await expect(saveStrategyConfig('dual_ma', { short_period: 8 }, 'hash-0')).resolves.toEqual(
      savedResponse
    );
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/strategies/dual_ma/config');
    expect(init?.method).toBe('PUT');
    expect(JSON.parse(String(init?.body))).toEqual({
      config: { short_period: 8 },
      hash: 'hash-0',
    });

    stubFetch(() => jsonResponse({ error: 'server down' }, 500));
    await expect(saveStrategyConfig('dual_ma', { short_period: 8 }, 'hash-0')).resolves.toEqual({
      saved: false,
    });
  });

  it('uses the new signature and returns the saved response hash', async () => {
    const fetchMock = stubFetch(() => jsonResponse(savedResponse, 201));
    const result = await saveStrategyConfig(
      'dual_ma',
      'non_factor',
      'trend_cta',
      { short_period: 8 },
      'expected-hash',
      { throwOnError: true }
    );
    expect(result).toEqual(savedResponse);
    expect(result && result.saved && result.configSnapshot.hash).toBe('server-hash');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/strategies/dual_ma/config');
    expect(JSON.parse(String(init?.body))).toEqual({
      category: 'non_factor',
      subcategory: 'trend_cta',
      params: { short_period: 8 },
      expectedHash: 'expected-hash',
    });
  });

  it('validates saved snapshot hash and params in responses', async () => {
    const malformed = { saved: true, configSnapshot: { hash: '', params: null } };
    stubFetch(() => jsonResponse(malformed));
    let caught: unknown;
    try {
      await saveStrategyConfig('dual_ma', 'non_factor', 'trend_cta', {}, undefined, {
        throwOnError: true,
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ApiError);
    expect((caught as ApiError).kind).toBe('response');

    stubFetch(() => jsonResponse(malformed));
    await expect(saveStrategyConfig('dual_ma', 'non_factor', 'trend_cta', {})).resolves.toEqual({
      saved: false,
    });
  });

  it('parses 409 conflict details and exposes currentHash/currentSnapshot', async () => {
    const conflictBody = {
      error: 'Config hash conflict',
      currentHash: 'hash-current',
      currentSnapshot: {
        strategy: 'dual_ma',
        hash: 'hash-current',
        params: { short_period: 9 },
      },
    };
    stubFetch(() => jsonResponse(conflictBody, 409));
    let caught: unknown;
    try {
      await saveStrategyConfig(
        'dual_ma',
        'non_factor',
        'trend_cta',
        { short_period: 7 },
        'hash-old',
        { throwOnError: true }
      );
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ApiError);
    const apiError = caught as ApiError;
    expect(apiError.status).toBe(409);
    expect(apiError.body).toMatchObject(conflictBody);
    expect(getConfigConflict(apiError)).toEqual({
      currentHash: 'hash-current',
      currentSnapshot: conflictBody.currentSnapshot,
    });

    stubFetch(() => jsonResponse(conflictBody, 409));
    await expect(
      saveStrategyConfig('dual_ma', 'non_factor', 'trend_cta', { short_period: 7 }, 'hash-old')
    ).resolves.toEqual({ saved: false });
  });

  it('keeps non-409 failures as structured errors rather than conflicts', async () => {
    stubFetch(() => jsonResponse({ error: 'validation failed', message: 'params invalid' }, 422));
    let caught: unknown;
    try {
      await saveStrategyConfig('dual_ma', 'non_factor', 'trend_cta', {}, 'hash-1', {
        throwOnError: true,
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ApiError);
    const apiError = caught as ApiError;
    expect(apiError.status).toBe(422);
    expect(apiError.body).toMatchObject({ error: 'validation failed', message: 'params invalid' });
    expect(getConfigConflict(apiError)).toBeNull();
    expect(getConfigConflict(new Error('plain'))).toBeNull();

    stubFetch(() => jsonResponse({ error: 'validation failed' }, 422));
    await expect(
      saveStrategyConfig('dual_ma', 'non_factor', 'trend_cta', {})
    ).resolves.toEqual({ saved: false });
  });
});
