import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema.js';
import { resolve, dirname } from 'node:path';
import { existsSync, mkdirSync } from 'node:fs';

export type ApiDb = BetterSQLite3Database<typeof schema> & { $client: Database.Database };
let db: ApiDb | null = null;

export async function initApiDb(
  dbPath = resolve(process.cwd(), 'data', 'api.db'),
  legacyTaskDbPath?: string
): Promise<ApiDb> {
  if (db) return db;
  mkdirSync(dirname(dbPath), { recursive: true });
  const sqlite = new Database(dbPath);
  try {
    sqlite.pragma('journal_mode = WAL');
    sqlite.pragma('foreign_keys = ON');
    sqlite
      .transaction(() => {
        migrate(sqlite);
        if (legacyTaskDbPath && existsSync(legacyTaskDbPath))
          copyLegacyTasks(sqlite, legacyTaskDbPath);
      })
      .immediate();
    db = drizzle(sqlite, { schema });
    return db;
  } catch (error) {
    sqlite.close();
    throw error;
  }
}

function copyLegacyTasks(sqlite: Database.Database, path: string) {
  if (sqlite.prepare('SELECT 1 FROM api_migrations WHERE name=?').get('legacy_tasks')) return;
  const legacy = new Database(path, { readonly: true });
  try {
    if (!legacy.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='tasks'").get())
      return;
    const columns =
      'id,type,status,payload,submitted_at,started_at,completed_at,result,error,progress,lines';
    const insert = sqlite.prepare(
      `INSERT INTO tasks (${columns}) VALUES (@id,@type,@status,@payload,@submitted_at,@started_at,@completed_at,@result,@error,@progress,@lines) ON CONFLICT(id) DO NOTHING`
    );
    for (const row of legacy
      .prepare<[], Record<string, unknown>>(`SELECT ${columns} FROM tasks`)
      .iterate()) {
      if (row.status === 'running' || (row.status === 'pending' && row.type === 'backtest')) {
        row.error =
          row.status === 'running'
            ? '旧任务缺少运行租约，迁移时已终止'
            : '旧回测缺少冻结输入，请从工作台重新预检';
        row.status = 'failed';
        row.completed_at = Date.now();
      }
      insert.run(row);
    }
    sqlite.prepare('INSERT INTO api_migrations(name) VALUES (?)').run('legacy_tasks');
  } finally {
    legacy.close();
  }
}

const reportDDL = `    CREATE TABLE IF NOT EXISTS backtest_reports (
      id TEXT PRIMARY KEY, run_id TEXT,
      task_id TEXT NOT NULL,
      strategy_name TEXT NOT NULL,
      symbol TEXT NOT NULL,
      timeframe TEXT NOT NULL,
      start_time INTEGER,
      end_time INTEGER,
      created_at INTEGER NOT NULL,
      total_return REAL,
      annualized_return REAL,
      sharpe_ratio REAL,
      max_drawdown REAL,
      win_rate REAL,
      total_trades INTEGER,
      report_data TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_reports_strategy ON backtest_reports(strategy_name);
    CREATE INDEX IF NOT EXISTS idx_reports_symbol ON backtest_reports(symbol);
    CREATE INDEX IF NOT EXISTS idx_reports_created ON backtest_reports(created_at);

`;
function migrate(sqlite: Database.Database) {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS api_migrations(name TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,type TEXT NOT NULL,status TEXT NOT NULL,payload TEXT NOT NULL,
      submitted_at INTEGER NOT NULL,started_at INTEGER,completed_at INTEGER,result TEXT,
      error TEXT,progress INTEGER,lines TEXT,run_id TEXT,lease_token TEXT,lease_until INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status,submitted_at);
    CREATE TABLE IF NOT EXISTS run_inputs (id TEXT PRIMARY KEY, input_json TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS runs (
      id TEXT PRIMARY KEY, input_id TEXT NOT NULL REFERENCES run_inputs(id),
      task_id TEXT NOT NULL REFERENCES tasks(id), submitted_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS run_operations (
      key TEXT PRIMARY KEY, operation TEXT NOT NULL, response TEXT NOT NULL
    );
${reportDDL}
    CREATE TABLE IF NOT EXISTS factor_evaluations (
      id TEXT PRIMARY KEY,
      factor_id TEXT NOT NULL,
      task_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      ic_mean REAL,
      ic_std REAL,
      rank_ic_mean REAL,
      rank_ic_std REAL,
      icir REAL,
      rank_icir REAL,
      group_returns TEXT,
      eval_data TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_evals_factor ON factor_evaluations(factor_id);
    CREATE INDEX IF NOT EXISTS idx_evals_created ON factor_evaluations(created_at);

    CREATE TABLE IF NOT EXISTS strategy_configs (
      strategy_version TEXT,
      strategy TEXT PRIMARY KEY,
      config_json TEXT NOT NULL,
      hash TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      category TEXT NOT NULL DEFAULT 'non_factor',
      subcategory TEXT,
      schema_version INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS config_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      strategy TEXT NOT NULL,
      config_json TEXT NOT NULL,
      hash TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      strategy_version TEXT,
      category TEXT,
      subcategory TEXT,
      schema_version INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_cfg_hist_strategy ON config_history(strategy);

    CREATE TABLE IF NOT EXISTS diagnostic_results (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL,
      strategy TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'non_factor',
      config_snapshot TEXT NOT NULL,
      data_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      subcategory TEXT,
      engine_version TEXT NOT NULL DEFAULT 'legacy',
      expires_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_diag_strategy ON diagnostic_results(strategy);
    CREATE INDEX IF NOT EXISTS idx_diag_created ON diagnostic_results(created_at);

    CREATE TABLE IF NOT EXISTS research_sessions (
      id TEXT PRIMARY KEY,
      strategy TEXT NOT NULL,
      title TEXT NOT NULL,
      status TEXT NOT NULL,
      candidate_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      raw_path TEXT,
      raw_published_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_research_sessions_strategy ON research_sessions(strategy);

    CREATE TABLE IF NOT EXISTS research_events (
      id TEXT PRIMARY KEY,
      session_id TEXT,
      event_type TEXT NOT NULL,
      dedupe_key TEXT NOT NULL UNIQUE,
      payload_json TEXT NOT NULL,
      occurred_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_research_events_session ON research_events(session_id);
    CREATE INDEX IF NOT EXISTS idx_research_events_occurred ON research_events(occurred_at);

    CREATE TABLE IF NOT EXISTS research_collector_state (
      source TEXT PRIMARY KEY,
      last_value TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);

  // 迁移：为已有表安全添加新列（兼容旧 DB 文件，仅当列不存在时执行）
  const migrationColumns: Array<{ table: string; column: string; def: string }> = [
    { table: 'backtest_reports', column: 'run_id', def: 'run_id TEXT' },
    // strategy_configs
    { table: 'strategy_configs', column: 'strategy_version', def: 'strategy_version TEXT' },
    {
      table: 'strategy_configs',
      column: 'category',
      def: "category TEXT NOT NULL DEFAULT 'non_factor'",
    },
    { table: 'strategy_configs', column: 'subcategory', def: 'subcategory TEXT' },
    {
      table: 'strategy_configs',
      column: 'schema_version',
      def: 'schema_version INTEGER NOT NULL DEFAULT 1',
    },
    // diagnostic_results
    { table: 'diagnostic_results', column: 'subcategory', def: 'subcategory TEXT' },
    {
      table: 'diagnostic_results',
      column: 'engine_version',
      def: "engine_version TEXT NOT NULL DEFAULT 'legacy'",
    },
    {
      table: 'diagnostic_results',
      column: 'expires_at',
      def: 'expires_at INTEGER NOT NULL DEFAULT 0',
    },
    // config_history
    { table: 'config_history', column: 'strategy_version', def: 'strategy_version TEXT' },
    { table: 'config_history', column: 'category', def: 'category TEXT' },
    { table: 'config_history', column: 'subcategory', def: 'subcategory TEXT' },
    { table: 'config_history', column: 'schema_version', def: 'schema_version INTEGER' },
  ];

  for (const { table, column, def } of migrationColumns) {
    const info = sqlite.pragma(`table_info('${table}')`) as { name: string }[];
    if (!info.some((c) => c.name === column)) sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${def}`);
  }
  if (
    sqlite
      .prepare(
        "SELECT 1 FROM pragma_table_info('backtest_reports') WHERE name='annualized_return' AND [notnull]=1"
      )
      .get()
  ) {
    const columns =
      'id,run_id,task_id,strategy_name,symbol,timeframe,start_time,end_time,created_at,total_return,annualized_return,sharpe_ratio,max_drawdown,win_rate,total_trades,report_data';
    sqlite.exec(`ALTER TABLE backtest_reports RENAME TO legacy_reports;
      ${reportDDL}
      INSERT INTO backtest_reports (${columns}) SELECT ${columns} FROM legacy_reports;
      DROP TABLE legacy_reports;
      ${reportDDL}`);
  }
  sqlite.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_reports_run ON backtest_reports(run_id)');
}

export function getApiDb(): ApiDb {
  if (!db) {
    throw new Error('API database not initialized. Call initApiDb() first.');
  }
  return db;
}

export function closeApiDb(_persist?: boolean): void {
  db?.$client.close();
  db = null;
}
