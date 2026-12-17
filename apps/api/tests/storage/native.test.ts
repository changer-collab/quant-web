import { test, expect } from 'vitest';
import Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeApiDb, initApiDb } from '../../src/storage/connection.js';

test('迁移旧库一次，保留历史并隔离无租约或缺少预检的任务', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'api-native-'));
  const path = join(dir, 'api.db');
  const market = join(dir, 'quant.db');
  try {
    const old = new Database(market);
    old.exec(`CREATE TABLE tasks(id TEXT PRIMARY KEY,type,status,payload,submitted_at,started_at,completed_at,result,error,progress,lines);
      INSERT INTO tasks(id,type,status,payload,submitted_at) VALUES
      ('1','backtest','completed','{}',1),('2','diagnostics','running','{}',1),
      ('3','backtest','pending','{}',1),('4','diagnostics','pending','{}',1)`);
    old.close();
    const api = new Database(path);
    api.exec(`CREATE TABLE strategy_configs(strategy TEXT PRIMARY KEY,config_json TEXT,hash TEXT,updated_at INTEGER);
      INSERT INTO strategy_configs VALUES ('demo','{}','abc',1);
      CREATE TABLE backtest_reports(id TEXT PRIMARY KEY,strategy_name TEXT,symbol TEXT,created_at INTEGER);
      INSERT INTO backtest_reports VALUES ('report','demo','abc',1);
      CREATE TABLE research_collector_state(source TEXT PRIMARY KEY,last_value TEXT,updated_at INTEGER);
      INSERT INTO research_collector_state VALUES ('git','head',1)`);
    api.close();
    for (let i = 0; i < 2; i++) {
      const db = (await initApiDb(path, market)).$client;
      expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
      expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
      expect(db.prepare('SELECT status FROM tasks ORDER BY id').pluck().all()).toEqual([
        'completed',
        'failed',
        'failed',
        'pending',
      ]);
      expect(db.prepare('SELECT id,run_id FROM backtest_reports').get()).toEqual({
        id: 'report',
        run_id: null,
      });
      expect(db.prepare('SELECT hash,category FROM strategy_configs').get()).toEqual({
        hash: 'abc',
        category: 'non_factor',
      });
      expect(db.prepare('SELECT last_value FROM research_collector_state').get()).toEqual({
        last_value: 'head',
      });
      closeApiDb();
      const extra = new Database(market);
      extra.exec(
        "INSERT OR IGNORE INTO tasks(id,type,status,payload,submitted_at) VALUES ('5','diagnostics','pending','{}',1)"
      );
      extra.close();
    }
  } finally {
    closeApiDb();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('迁移中断会回滚所有任务，修复旧库后可重试', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'api-rollback-'));
  const path = join(dir, 'api.db');
  const market = join(dir, 'quant.db');
  const old = new Database(market);
  try {
    await initApiDb(path);
    closeApiDb();
    old.exec(`CREATE TABLE tasks(id TEXT PRIMARY KEY,type,status,payload,submitted_at,started_at,completed_at,result,error,progress,lines);
      INSERT INTO tasks(id,type,status,payload,submitted_at) VALUES
      ('1','diagnostics','completed','{}',1),('2','diagnostics','pending',NULL,1)`);
    await expect(initApiDb(path, market)).rejects.toThrow('tasks.payload');
    const api = new Database(path, { readonly: true });
    try {
      expect(api.prepare('SELECT * FROM tasks').all()).toEqual([]);
      expect(api.prepare('SELECT * FROM api_migrations').all()).toEqual([]);
    } finally {
      api.close();
    }
    old.exec("UPDATE tasks SET payload='{}' WHERE id='2'");
    const db = await initApiDb(path, market);
    expect(db.$client.prepare('SELECT id FROM tasks').all()).toHaveLength(2);
  } finally {
    old.close();
    closeApiDb();
    rmSync(dir, { recursive: true, force: true });
  }
});
