import { apiGet, apiPut, ApiError } from './client';
import type { ConfigSnapshot } from '../data/types';

/** 策略配置响应（Phase 3c 新契约 — persisted + configSnapshot） */
export interface PersistedConfigResponse {
  persisted: boolean;
  configSnapshot: ConfigSnapshot;
  /** @deprecated 过渡期保留 — 组件迁移到 configSnapshot 后移除 */
  config_json: Record<string, unknown>;
  /** @deprecated */
  hash: string;
  /** @deprecated */
  updated_at: number;
}

/** 保存策略配置响应 */
export interface ApiConfigSaveResponse {
  saved: boolean;
  configSnapshot: ConfigSnapshot;
}

/** 配置请求选项：默认保持旧调用者「错误吞掉或降级」的兼容行为 */
export interface StrategyConfigRequestOptions {
  /** 为 true 时保留 ApiError（含 409 冲突响应体），供调用方进入结构化错误状态 */
  throwOnError?: boolean;
}

/** 保存冲突（409）中的最新配置信息 */
export interface ConfigConflictDetails {
  currentHash?: string;
  currentSnapshot?: ConfigSnapshot;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSaveResponse(value: unknown): boolean {
  if (!isRecord(value) || typeof value.saved !== 'boolean') return false;
  if (!isRecord(value.configSnapshot)) return false;
  return (
    typeof value.configSnapshot.hash === 'string' &&
    value.configSnapshot.hash.length > 0 &&
    isRecord(value.configSnapshot.params)
  );
}

/** 从保存失败中识别配置哈希冲突，兼容无响应体的 409 */
export function getConfigConflict(error: unknown): ConfigConflictDetails | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  const body = isRecord(error.body) ? error.body : {};
  const rawSnapshot = body.currentSnapshot;
  const currentSnapshot = isRecord(rawSnapshot)
    ? (rawSnapshot as unknown as ConfigSnapshot)
    : undefined;
  const currentHash =
    typeof body.currentHash === 'string'
      ? body.currentHash
      : typeof currentSnapshot?.hash === 'string'
        ? currentSnapshot.hash
        : undefined;
  return { currentHash, currentSnapshot };
}

/** 获取策略配置（默认失败返回 null，兼容旧调用者） */
export function fetchStrategyConfig(
  name: string,
  signal?: AbortSignal,
  options?: StrategyConfigRequestOptions
): Promise<PersistedConfigResponse | null> {
  const request = apiGet<PersistedConfigResponse>(`/strategies/${encodeURIComponent(name)}/config`, {
    signal,
  });
  return options?.throwOnError ? request : request.catch(() => null);
}

/**
 * 保存策略配置
 *
 * 支持新旧两种调用签名（过渡期向后兼容）：
 * - 新签名: (name, category, subcategory, params, expectedHash?, options?)
 * - 旧签名: (name, config, hash?, undefined, undefined, options?)
 */
export function saveStrategyConfig(
  name: string,
  categoryOrConfig: string | Record<string, unknown>,
  subcategoryOrHash?: string | null,
  paramsOrVoid?: Record<string, unknown>,
  expectedHash?: string,
  options?: StrategyConfigRequestOptions
): Promise<ApiConfigSaveResponse | { saved: false }> {
  // 旧签名兼容: saveStrategyConfig(name, configPayload, hash?)
  if (typeof categoryOrConfig === 'object') {
    const request = apiPut<ApiConfigSaveResponse>(
      `/strategies/${encodeURIComponent(name)}/config`,
      { config: categoryOrConfig, hash: subcategoryOrHash ?? '' },
      { validate: isSaveResponse, label: 'save strategy config' }
    );
    return options?.throwOnError ? request : request.catch(() => ({ saved: false }));
  }
  // 新签名: saveStrategyConfig(name, category, subcategory, params, expectedHash?, options?)
  const request = apiPut<ApiConfigSaveResponse>(
    `/strategies/${encodeURIComponent(name)}/config`,
    {
      category: categoryOrConfig,
      subcategory: subcategoryOrHash ?? undefined,
      params: paramsOrVoid ?? {},
      expectedHash: expectedHash ?? undefined,
    },
    { validate: isSaveResponse, label: 'save strategy config' }
  );
  return options?.throwOnError ? request : request.catch(() => ({ saved: false }));
}
