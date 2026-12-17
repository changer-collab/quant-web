/**
 * 策略配置服务
 *
 * 纯业务逻辑层，不依赖 Drizzle/sql.js，只依赖 Repository 接口。
 *
 * Phase 3b 新增：
 * - buildDefaultSnapshot() — 构造带 canonical SHA256 hash 的默认快照
 * - getOrDefault() — 有 DB 数据返回 persisted:true，无则返回默认快照
 * - save() — 带 expectedHash 乐观锁，冲突抛 ConfigHashConflictError
 * - 向后兼容：getConfig/saveConfig 保留（旧名，story-9 路由更新后移除）
 */
import { createHash } from 'node:crypto';
import type { PythonStrategyMeta } from './strategy-sync.js';
import type { IConfigRepo } from '../repositories/interfaces.js';
import type { ConfigSnapshot, StrategyCategory } from '../types.js';

// ─── Canonical 分类白名单（与 types.ts StrategyCategory 对齐） ────────
const CANONICAL_CATEGORIES: ReadonlySet<string> = new Set([
  'factor_based',
  'non_factor',
  'transitional',
]);

// ─── 异常类 ────────────────────────────────────────────────────────────

/**
 * 配置 hash 冲突错误
 *
 * expectedHash 与 DB 当前 hash 不一致时抛出，route 层可据此返回 409。
 */
export class ConfigHashConflictError extends Error {
  public readonly statusCode = 409;

  constructor(
    public readonly expectedHash: string,
    public readonly currentHash: string,
    public readonly currentSnapshot: ConfigSnapshot
  ) {
    super(`Config hash conflict: expected ${expectedHash}, current ${currentHash}`);
    this.name = 'ConfigHashConflictError';
  }
}

// ─── 辅助函数 ──────────────────────────────────────────────────────────

/**
 * 生成 canonical JSON 字符串
 *
 * 规则：键按字典序排序 → 无空格序列化。
 * 相同语义对象（键集相同，值相同）不论键定义顺序都产生相同 JSON。
 */
function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_, item: unknown) => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) return item;
    const record = item as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(record)
        .sort()
        .map((key) => [key, record[key]])
    );
  });
}

function configHash(snapshot: ConfigSnapshot): string {
  const { schemaVersion, strategy, strategyVersion, category, subcategory, params } = snapshot;
  return createHash('sha256')
    .update(
      canonicalJson({ schemaVersion, strategy, strategyVersion, category, subcategory, params }),
      'utf8'
    )
    .digest('hex');
}

export class ConfigValidationError extends Error {}

function resolveParams(
  strategy: string,
  params: Record<string, unknown>,
  definitions: PythonStrategyMeta['params']
): Record<string, unknown> {
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    throw new ConfigValidationError('params must be an object');
  }
  const byKey = new Map(definitions.map((definition) => [definition.key, definition]));
  const values = {
    ...Object.fromEntries(definitions.map(({ key, default: value }) => [key, value])),
    ...params,
  };
  for (const [key, value] of Object.entries(values)) {
    const definition = byKey.get(key);
    if (!definition) throw new ConfigValidationError('Unknown parameter: ' + key);
    const { type, min, max, options } = definition;
    const valid =
      type === 'select'
        ? typeof value === 'string' && options?.includes(value)
        : typeof value === type;
    if (
      !valid ||
      (typeof value === 'number' &&
        (!Number.isFinite(value) || value < (min ?? -Infinity) || value > (max ?? Infinity)))
    ) {
      throw new ConfigValidationError('Invalid parameter: ' + key);
    }
  }
  const { short_period, long_period } = values;
  if (
    strategy === 'dual_ma' &&
    typeof short_period === 'number' &&
    typeof long_period === 'number' &&
    (!Number.isInteger(short_period) ||
      !Number.isInteger(long_period) ||
      short_period >= long_period)
  ) {
    throw new ConfigValidationError(
      'short_period and long_period must be integers with short_period < long_period'
    );
  }
  return values;
}

/**
 * 校验策略分类是否属于 canonical 3 值
 */
function assertCanonicalCategory(
  category?: string
): asserts category is StrategyCategory | undefined {
  if (category !== undefined && !CANONICAL_CATEGORIES.has(category)) {
    throw new ConfigValidationError(
      `Invalid category: "${category}". Must be one of: ${[...CANONICAL_CATEGORIES].join(', ')}`
    );
  }
}

// ─── 服务类 ────────────────────────────────────────────────────────────

export class StrategyConfigService {
  constructor(private repo: IConfigRepo) {}

  /**
   * 构建默认配置快照
   *
   * 当策略尚无持久化配置时，生成一个语义确定且可追踪的默认值。
   */
  buildDefaultSnapshot(
    strategy: string,
    strategyVersion: string,
    category?: StrategyCategory,
    meta?: PythonStrategyMeta
  ): ConfigSnapshot {
    assertCanonicalCategory(category);

    const snapshot: ConfigSnapshot = {
      strategy,
      schemaVersion: 1,
      strategyVersion,
      category: category ?? 'non_factor',
      subcategory: meta?.subcategory ?? undefined,
      params: Object.fromEntries(
        (meta?.params ?? []).map(({ key, default: value }) => [key, value])
      ),
      updatedAt: Date.now(),
    };
    return { ...snapshot, hash: configHash(snapshot) };
  }

  /**
   * 获取或构造策略配置
   *
   * - DB 有数据 → { persisted: true,  configSnapshot: 持久化值 }
   * - DB 无数据 → { persisted: false, configSnapshot: 默认快照 }
   */
  async getOrDefault(
    strategy: string,
    strategyVersion: string,
    category?: StrategyCategory,
    meta?: PythonStrategyMeta
  ): Promise<{ persisted: boolean; configSnapshot: ConfigSnapshot }> {
    const existing = await this.repo.get(strategy);

    if (existing) {
      return {
        persisted: true,
        configSnapshot: {
          ...existing,
          strategyVersion: existing.strategyVersion ?? strategyVersion,
        },
      };
    }

    return {
      persisted: false,
      configSnapshot: this.buildDefaultSnapshot(strategy, strategyVersion, category, meta),
    };
  }

  /**
   * 保存配置（含乐观锁）
   *
   * - expectedHash 提供且与 DB 当前 hash 不匹配 → 抛 ConfigHashConflictError
   * - 旧协议可显式启用无条件保存
   * - 保存成功 → 返回保存后的 ConfigSnapshot
   */
  async save(
    snapshot: ConfigSnapshot,
    expectedHash?: string,
    meta?: PythonStrategyMeta,
    legacy = false
  ): Promise<ConfigSnapshot & { unchanged?: true }> {
    if (!snapshot.strategy) throw new Error('strategy is required');
    assertCanonicalCategory(snapshot.category);
    const normalized: ConfigSnapshot = {
      ...snapshot,
      schemaVersion: snapshot.schemaVersion ?? 1,
      strategyVersion: meta?.version ?? snapshot.strategyVersion ?? '',
      category: snapshot.category ?? 'non_factor',
      subcategory: snapshot.subcategory ?? meta?.subcategory ?? undefined,
      params: meta
        ? resolveParams(snapshot.strategy, snapshot.params, meta.params)
        : snapshot.params,
      updatedAt: Date.now(),
    };
    normalized.hash = configHash(normalized);

    if (legacy && expectedHash === undefined) {
      await this.repo.save(normalized);
      return normalized;
    }

    const current = await this.repo.get(snapshot.strategy);
    if (current && expectedHash !== (current.hash ?? '')) {
      throw new ConfigHashConflictError(expectedHash ?? '', current.hash ?? '', current);
    }
    if (current && current.hash === normalized.hash) {
      return { ...current, unchanged: true };
    }
    if ((await this.repo.save(normalized, current ? (current.hash ?? '') : null)) === false) {
      const latest = (await this.repo.get(snapshot.strategy))!;
      throw new ConfigHashConflictError(expectedHash ?? '', latest.hash ?? '', latest);
    }
    return normalized;
  }

  // ─── 向后兼容方法（供旧路由 config.ts 使用，story-9 后移除） ────────

  /** @deprecated 使用 getOrDefault 替代 */
  async getConfig(strategy: string): Promise<ConfigSnapshot | null> {
    const result = await this.getOrDefault(strategy, '');
    return result.persisted ? result.configSnapshot : null;
  }

  /** @deprecated 使用 save(snapshot, expectedHash?) 替代 */
  async saveConfig(
    strategy: string,
    configJson: Record<string, unknown>,
    hash: string
  ): Promise<void> {
    await this.save({ strategy, params: configJson, hash }, undefined, undefined, true);
  }
}

// Fastify 实例类型扩展，使路由可通过 app.configService 访问
declare module 'fastify' {
  interface FastifyInstance {
    configService: StrategyConfigService;
  }
}
