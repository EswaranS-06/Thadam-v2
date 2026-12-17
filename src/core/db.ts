import initSqlJs, {type Database, type SqlJsStatic} from 'sql.js';
import type {
  Account,
  ActiveTimer,
  AppSettings,
  AutomationRule,
  Budget,
  Category,
  ExchangeRate,
  Profile,
  Project,
  Reminder,
  Subtask,
  Task,
  TemplateOrScheduled,
  ThadamExportBundle,
  TimeLog,
  Transaction,
} from './types';
import {computeNextRepeatUtc, localDateTimeToUtcMs, getLocalDateParts} from './time';

const IDB_NAME = 'thadam_local_db';
const IDB_STORE = 'sqlite_snapshots';
const IDB_KEY = 'primary_v1';

let sqlPromise: Promise<SqlJsStatic> | null = null;

async function getSqlJs(): Promise<SqlJsStatic> {
  if (!sqlPromise) {
    const isBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';
    sqlPromise = initSqlJs({
      locateFile: (file: string) => (isBrowser ? `/${file}` : `node_modules/sql.js/dist/${file}`),
    });
  }
  return sqlPromise;
}

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function readIdbSnapshot(): Promise<Uint8Array | null> {
  const idb = await openIdb();
  if (!idb) return null;
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(IDB_STORE, 'readonly');
    const store = tx.objectStore(IDB_STORE);
    const req = store.get(IDB_KEY);
    req.onsuccess = () => {
      const val = req.result;
      if (val instanceof Uint8Array) resolve(val);
      else if (val instanceof ArrayBuffer) resolve(new Uint8Array(val));
      else resolve(null);
    };
    req.onerror = () => reject(req.error);
  });
}

async function writeIdbSnapshot(bytes: Uint8Array): Promise<void> {
  const idb = await openIdb();
  if (!idb) return;
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(IDB_STORE, 'readwrite');
    const store = tx.objectStore(IDB_STORE);
    const req = store.put(bytes, IDB_KEY);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function clearIdbSnapshot(): Promise<void> {
  const idb = await openIdb();
  if (!idb) return;
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(IDB_STORE, 'readwrite');
    const store = tx.objectStore(IDB_STORE);
    const req = store.delete(IDB_KEY);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export function uid(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  created_at_utc INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
  singleton_id INTEGER PRIMARY KEY CHECK (singleton_id = 1),
  active_profile_id TEXT NOT NULL,
  theme TEXT NOT NULL DEFAULT 'system',
  pomodoro_work_min INTEGER NOT NULL DEFAULT 25,
  pomodoro_break_min INTEGER NOT NULL DEFAULT 5,
  idle_threshold_min INTEGER NOT NULL DEFAULT 5,
  break_reminder_min INTEGER NOT NULL DEFAULT 60,
  pin_hash TEXT,
  pin_salt TEXT,
  auto_lock_min INTEGER NOT NULL DEFAULT 5
);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  archived INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  project_id TEXT,
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL DEFAULT 'medium',
  status TEXT NOT NULL DEFAULT 'todo',
  tags_json TEXT NOT NULL DEFAULT '[]',
  estimate_minutes INTEGER NOT NULL DEFAULT 30,
  due_utc INTEGER,
  original_start_utc INTEGER,
  planned_start_utc INTEGER,
  planned_end_utc INTEGER,
  repeat_rule TEXT NOT NULL DEFAULT 'none',
  completed_utc INTEGER,
  created_at_utc INTEGER NOT NULL,
  updated_at_utc INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS subtasks (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  title TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS time_logs (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  started_utc INTEGER NOT NULL,
  ended_utc INTEGER NOT NULL,
  duration_seconds INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT 'timer'
);

CREATE TABLE IF NOT EXISTS active_timer (
  singleton_id INTEGER PRIMARY KEY CHECK (singleton_id = 1),
  profile_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  started_utc INTEGER NOT NULL,
  mode TEXT NOT NULL DEFAULT 'stopwatch',
  pomodoro_phase TEXT NOT NULL DEFAULT 'work',
  pomodoro_minutes INTEGER NOT NULL DEFAULT 25,
  break_minutes INTEGER NOT NULL DEFAULT 5
);

CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  opening_balance_paise INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'INR',
  archived INTEGER NOT NULL DEFAULT 0,
  created_at_utc INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  parent_id TEXT,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  type TEXT NOT NULL,
  amount_paise INTEGER NOT NULL,
  account_id TEXT NOT NULL,
  to_account_id TEXT,
  category_id TEXT,
  occurred_utc INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  template_id TEXT,
  created_at_utc INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS templates_scheduled (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  title TEXT NOT NULL,
  type TEXT NOT NULL,
  amount_paise INTEGER NOT NULL,
  account_id TEXT NOT NULL,
  to_account_id TEXT,
  category_id TEXT,
  note TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  repeat_rule TEXT NOT NULL DEFAULT 'none',
  next_run_utc INTEGER,
  is_scheduled INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS budgets (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  category_id TEXT,
  period TEXT NOT NULL DEFAULT 'monthly',
  limit_paise INTEGER NOT NULL,
  created_at_utc INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS reminders (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  title TEXT NOT NULL,
  remind_at_utc INTEGER NOT NULL,
  linked_type TEXT NOT NULL DEFAULT 'general',
  linked_id TEXT,
  dismissed INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  applied_at_utc INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS exchange_rates (
  id TEXT PRIMARY KEY,
  base_currency TEXT NOT NULL,
  quote_currency TEXT NOT NULL,
  rate_micros INTEGER NOT NULL,
  updated_at_utc INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT 'manual'
);

CREATE TABLE IF NOT EXISTS automations (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  name TEXT NOT NULL,
  trigger_type TEXT NOT NULL,
  trigger_match TEXT NOT NULL,
  action_type TEXT NOT NULL,
  action_value TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at_utc INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tasks_profile ON tasks(profile_id, status);
CREATE INDEX IF NOT EXISTS idx_timelogs_profile ON time_logs(profile_id, started_utc);
CREATE INDEX IF NOT EXISTS idx_tx_profile_date ON transactions(profile_id, occurred_utc);
CREATE INDEX IF NOT EXISTS idx_categories_profile ON categories(profile_id, kind);
`;

export function createDefaultCategoriesForProfile(db: Database, profileId: string): void {
  const rows: Array<[string, string | null, string, string, string, number]> = [
    // Expense Parents & Sub-categories
    ['cat_exp_food', null, 'expense', 'Food & Dining', '#15803D', 1],
    ['cat_exp_food_groceries', 'cat_exp_food', 'expense', 'Groceries & Vegetables', '#15803D', 2],
    ['cat_exp_food_dining', 'cat_exp_food', 'expense', 'Eating Out & Tea', '#16A34A', 3],
    ['cat_exp_travel', null, 'expense', 'Transport & Travel', '#0284C7', 4],
    ['cat_exp_travel_fuel', 'cat_exp_travel', 'expense', 'Fuel & Auto', '#0284C7', 5],
    ['cat_exp_travel_transit', 'cat_exp_travel', 'expense', 'Metro, Bus & Train', '#0EA5E9', 6],
    ['cat_exp_home', null, 'expense', 'Home & Bills', '#D97706', 7],
    ['cat_exp_home_rent', 'cat_exp_home', 'expense', 'Rent & Maintenance', '#D97706', 8],
    ['cat_exp_home_util', 'cat_exp_home', 'expense', 'Electricity, Water & Internet', '#F59E0B', 9],
    ['cat_exp_family', null, 'expense', 'Family & Health', '#7C3AED', 10],
    ['cat_exp_family_med', 'cat_exp_family', 'expense', 'Medical & Pharmacy', '#7C3AED', 11],
    ['cat_exp_family_edu', 'cat_exp_family', 'expense', 'School & Books', '#8B5CF6', 12],
    ['cat_exp_other', null, 'expense', 'Miscellaneous', '#64748B', 13],
    // Income Parents & Sub-categories
    ['cat_inc_work', null, 'income', 'Salary & Work', '#15803D', 1],
    ['cat_inc_work_sal', 'cat_inc_work', 'income', 'Monthly Salary', '#15803D', 2],
    ['cat_inc_work_bonus', 'cat_inc_work', 'income', 'Bonus & Freelance', '#16A34A', 3],
    ['cat_inc_other', null, 'income', 'Other Income', '#0D9488', 4],
    ['cat_inc_other_cashback', 'cat_inc_other', 'income', 'Cashback & Refunds', '#0D9488', 5],
    // Transfer
    ['cat_tr_self', null, 'transfer', 'Self Transfer', '#475569', 1],
    ['cat_tr_wallet', 'cat_tr_self', 'transfer', 'UPI / Wallet Top-up', '#475569', 2],
  ];

  const idPrefix = `${profileId}_`;
  const stmt = db.prepare(
    'INSERT OR IGNORE INTO categories (id, profile_id, parent_id, kind, name, color, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  for (const [slug, parentSlug, kind, name, color, sortOrder] of rows) {
    stmt.run([
      idPrefix + slug,
      profileId,
      parentSlug ? idPrefix + parentSlug : null,
      kind,
      name,
      color,
      sortOrder,
    ]);
  }
  stmt.free();
}

export class ThadamDb {
  public db: Database;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;

  private constructor(db: Database) {
    this.db = db;
  }

  static async open(): Promise<ThadamDb> {
    const SQL = await getSqlJs();
    const saved = await readIdbSnapshot();
    const db = saved ? new SQL.Database(saved) : new SQL.Database();
    db.run(SCHEMA_SQL);

    const instance = new ThadamDb(db);
    instance.runMigrations();
    instance.ensureBootstrapProfile();
    await instance.persistNow();
    return instance;
  }

  static async createInMemoryForTest(): Promise<ThadamDb> {
    const SQL = await getSqlJs();
    const db = new SQL.Database();
    db.run(SCHEMA_SQL);
    const instance = new ThadamDb(db);
    instance.runMigrations();
    instance.ensureBootstrapProfile();
    return instance;
  }

  private ensureColumn(table: string, column: string, definition: string): void {
    const res = this.db.exec(`PRAGMA table_info(${table})`);
    const cols = (res[0]?.values ?? []).map((row) => String(row[1]));
    if (!cols.includes(column)) {
      this.db.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  }

  private runMigrations(): void {
    const now = Date.now();
    const vRes = this.db.exec('SELECT MAX(version) FROM schema_migrations');
    const currentVersion = Number(vRes[0]?.values[0]?.[0] ?? 0);

    if (currentVersion < 2) {
      this.ensureColumn('app_settings', 'locale', "TEXT NOT NULL DEFAULT 'en'");
      this.ensureColumn('app_settings', 'default_currency', "TEXT NOT NULL DEFAULT 'INR'");
      this.ensureColumn('app_settings', 'fiscal_start_month', 'INTEGER NOT NULL DEFAULT 4');
      this.ensureColumn('app_settings', 'ai_enabled', 'INTEGER NOT NULL DEFAULT 0');
      this.ensureColumn('app_settings', 'ai_provider', "TEXT NOT NULL DEFAULT 'none'");
      this.ensureColumn('app_settings', 'ai_base_url', "TEXT NOT NULL DEFAULT ''");
      this.ensureColumn('app_settings', 'ai_model', "TEXT NOT NULL DEFAULT ''");
      this.ensureColumn('app_settings', 'ai_api_key', "TEXT NOT NULL DEFAULT ''");

      this.ensureColumn('projects', 'hourly_rate_paise', 'INTEGER NOT NULL DEFAULT 0');
      this.ensureColumn('projects', 'notes', "TEXT NOT NULL DEFAULT ''");

      this.ensureColumn('accounts', 'parent_id', 'TEXT');
      this.ensureColumn('accounts', 'include_in_overview', 'INTEGER NOT NULL DEFAULT 1');
      this.ensureColumn('accounts', 'credit_limit_paise', 'INTEGER');
      this.ensureColumn('accounts', 'statement_day', 'INTEGER');
      this.ensureColumn('accounts', 'last_reconciled_utc', 'INTEGER');
      this.ensureColumn('accounts', 'notes', "TEXT NOT NULL DEFAULT ''");

      this.ensureColumn('transactions', 'currency', "TEXT NOT NULL DEFAULT 'INR'");
      this.ensureColumn('transactions', 'dest_amount_paise', 'INTEGER');
      this.ensureColumn('transactions', 'timezone', "TEXT NOT NULL DEFAULT 'Asia/Kolkata'");
      this.ensureColumn('transactions', 'reconciled', 'INTEGER NOT NULL DEFAULT 0');
      this.ensureColumn('transactions', 'deleted_utc', 'INTEGER');
      this.ensureColumn('transactions', 'linked_task_id', 'TEXT');
      this.ensureColumn('transactions', 'linked_project_id', 'TEXT');
      this.ensureColumn('transactions', 'location_label', 'TEXT');

      this.db.run('INSERT OR REPLACE INTO schema_migrations (version, applied_at_utc) VALUES (2, ?)', [now]);
    }
    if (currentVersion < 3) {
      this.db.run('INSERT OR REPLACE INTO schema_migrations (version, applied_at_utc) VALUES (3, ?)', [now]);
    }
  }

  getSchemaVersion(): number {
    const vRes = this.db.exec('SELECT MAX(version) FROM schema_migrations');
    return Number(vRes[0]?.values[0]?.[0] ?? 0);
  }

  private ensureBootstrapProfile(): void {
    const countRes = this.db.exec('SELECT COUNT(*) FROM profiles');
    const count = Number(countRes[0]?.values[0]?.[0] ?? 0);
    if (count === 0) {
      const now = Date.now();
      const profileId = 'prof_personal';
      this.db.run('INSERT INTO profiles (id, name, color, created_at_utc) VALUES (?, ?, ?, ?)', [
        profileId,
        'Personal',
        '#15803D',
        now,
      ]);
      this.db.run(
        `INSERT INTO app_settings (singleton_id, active_profile_id, theme, pomodoro_work_min, pomodoro_break_min, idle_threshold_min, break_reminder_min, auto_lock_min)
         VALUES (1, ?, 'system', 25, 5, 5, 60, 5)`,
        [profileId]
      );
      createDefaultCategoriesForProfile(this.db, profileId);
    }
  }

  schedulePersist(): void {
    if (typeof indexedDB === 'undefined') return;
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => {
      void this.persistNow();
    }, 60);
  }

  async persistNow(): Promise<void> {
    if (typeof indexedDB === 'undefined') return;
    const bytes = this.db.export();
    await writeIdbSnapshot(bytes);
  }

  async eraseAll(): Promise<void> {
    if (this.persistTimer) clearTimeout(this.persistTimer);
    await clearIdbSnapshot();
    if (typeof localStorage !== 'undefined') {
      localStorage.clear();
    }
    const SQL = await getSqlJs();
    this.db.close();
    this.db = new SQL.Database();
    this.db.run(SCHEMA_SQL);
    this.ensureBootstrapProfile();
    await this.persistNow();
  }

  private queryAll<T>(sql: string, params: Array<string | number | null> = [], mapRow?: (row: Record<string, unknown>) => T): T[] {
    const stmt = this.db.prepare(sql);
    stmt.bind(params);
    const out: T[] = [];
    while (stmt.step()) {
      const obj = stmt.getAsObject() as Record<string, unknown>;
      out.push(mapRow ? mapRow(obj) : (obj as T));
    }
    stmt.free();
    return out;
  }

  getSettings(): AppSettings {
    const rows = this.queryAll<AppSettings>('SELECT * FROM app_settings WHERE singleton_id = 1', [], (r) => ({
      activeProfileId: String(r.active_profile_id),
      theme: (r.theme as AppSettings['theme']) || 'system',
      pomodoroWorkMin: Number(r.pomodoro_work_min ?? 25),
      pomodoroBreakMin: Number(r.pomodoro_break_min ?? 5),
      idleThresholdMin: Number(r.idle_threshold_min ?? 5),
      breakReminderMin: Number(r.break_reminder_min ?? 60),
      pinHash: r.pin_hash ? String(r.pin_hash) : null,
      pinSalt: r.pin_salt ? String(r.pin_salt) : null,
      autoLockMin: Number(r.auto_lock_min ?? 5),
      locale: ((r.locale as AppSettings['locale']) || 'en'),
      defaultCurrency: r.default_currency ? String(r.default_currency) : 'INR',
      fiscalStartMonth: Number(r.fiscal_start_month ?? 4) === 1 ? 1 : 4,
      aiEnabled: Boolean(r.ai_enabled),
      aiProvider: ((r.ai_provider as AppSettings['aiProvider']) || 'none'),
      aiBaseUrl: r.ai_base_url ? String(r.ai_base_url) : '',
      aiModel: r.ai_model ? String(r.ai_model) : '',
      aiApiKey: r.ai_api_key ? String(r.ai_api_key) : '',
    }));
    return rows[0];
  }

  updateSettings(patch: Partial<AppSettings>): void {
    const curr = this.getSettings();
    const next = {...curr, ...patch};
    this.db.run(
      `UPDATE app_settings SET
        active_profile_id = ?,
        theme = ?,
        pomodoro_work_min = ?,
        pomodoro_break_min = ?,
        idle_threshold_min = ?,
        break_reminder_min = ?,
        pin_hash = ?,
        pin_salt = ?,
        auto_lock_min = ?,
        locale = ?,
        default_currency = ?,
        fiscal_start_month = ?,
        ai_enabled = ?,
        ai_provider = ?,
        ai_base_url = ?,
        ai_model = ?,
        ai_api_key = ?
      WHERE singleton_id = 1`,
      [
        next.activeProfileId,
        next.theme,
        next.pomodoroWorkMin,
        next.pomodoroBreakMin,
        next.idleThresholdMin,
        next.breakReminderMin,
        next.pinHash,
        next.pinSalt,
        next.autoLockMin,
        next.locale ?? 'en',
        next.defaultCurrency ?? 'INR',
        next.fiscalStartMonth ?? 4,
        next.aiEnabled ? 1 : 0,
        next.aiProvider ?? 'none',
        next.aiBaseUrl ?? '',
        next.aiModel ?? '',
        next.aiApiKey ?? '',
      ]
    );
    this.schedulePersist();
  }

  getProfiles(): Profile[] {
    return this.queryAll('SELECT * FROM profiles ORDER BY created_at_utc ASC', [], (r) => ({
      id: String(r.id),
      name: String(r.name),
      color: String(r.color),
      createdAtUtc: Number(r.created_at_utc),
    }));
  }

  createProfile(name: string, color = '#15803D'): Profile {
    const p: Profile = {
      id: uid('prof'),
      name: name.trim(),
      color,
      createdAtUtc: Date.now(),
    };
    this.db.run('INSERT INTO profiles (id, name, color, created_at_utc) VALUES (?, ?, ?, ?)', [
      p.id,
      p.name,
      p.color,
      p.createdAtUtc,
    ]);
    createDefaultCategoriesForProfile(this.db, p.id);
    this.schedulePersist();
    return p;
  }

  getProjects(profileId: string): Project[] {
    return this.queryAll('SELECT * FROM projects WHERE profile_id = ? ORDER BY name ASC', [profileId], (r) => ({
      id: String(r.id),
      profileId: String(r.profile_id),
      name: String(r.name),
      color: String(r.color),
      archived: Boolean(r.archived),
      hourlyRatePaise: Number(r.hourly_rate_paise ?? 0),
      notes: String(r.notes ?? ''),
    }));
  }

  upsertProject(project: Project): void {
    this.db.run(
      'INSERT OR REPLACE INTO projects (id, profile_id, name, color, archived, hourly_rate_paise, notes) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [
        project.id,
        project.profileId,
        project.name,
        project.color,
        project.archived ? 1 : 0,
        Math.trunc(project.hourlyRatePaise ?? 0),
        project.notes ?? '',
      ]
    );
    this.schedulePersist();
  }

  getTasks(profileId: string): Task[] {
    return this.queryAll('SELECT * FROM tasks WHERE profile_id = ? ORDER BY created_at_utc DESC', [profileId], (r) => ({
      id: String(r.id),
      profileId: String(r.profile_id),
      projectId: r.project_id ? String(r.project_id) : null,
      title: String(r.title),
      notes: String(r.notes ?? ''),
      priority: (r.priority as Task['priority']) || 'medium',
      status: (r.status as Task['status']) || 'todo',
      tags: JSON.parse(String(r.tags_json || '[]')),
      estimateMinutes: Number(r.estimate_minutes ?? 30),
      dueUtc: r.due_utc !== null && r.due_utc !== undefined ? Number(r.due_utc) : null,
      originalStartUtc: r.original_start_utc !== null && r.original_start_utc !== undefined ? Number(r.original_start_utc) : null,
      plannedStartUtc: r.planned_start_utc !== null && r.planned_start_utc !== undefined ? Number(r.planned_start_utc) : null,
      plannedEndUtc: r.planned_end_utc !== null && r.planned_end_utc !== undefined ? Number(r.planned_end_utc) : null,
      repeatRule: (r.repeat_rule as Task['repeatRule']) || 'none',
      completedUtc: r.completed_utc !== null && r.completed_utc !== undefined ? Number(r.completed_utc) : null,
      createdAtUtc: Number(r.created_at_utc),
      updatedAtUtc: Number(r.updated_at_utc),
    }));
  }

  upsertTask(task: Task): void {
    this.db.run(
      `INSERT OR REPLACE INTO tasks (
        id, profile_id, project_id, title, notes, priority, status, tags_json, estimate_minutes,
        due_utc, original_start_utc, planned_start_utc, planned_end_utc, repeat_rule, completed_utc,
        created_at_utc, updated_at_utc
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        task.id,
        task.profileId,
        task.projectId,
        task.title,
        task.notes,
        task.priority,
        task.status,
        JSON.stringify(task.tags),
        task.estimateMinutes,
        task.dueUtc,
        task.originalStartUtc,
        task.plannedStartUtc,
        task.plannedEndUtc,
        task.repeatRule,
        task.completedUtc,
        task.createdAtUtc,
        task.updatedAtUtc,
      ]
    );
    this.schedulePersist();
  }

  deleteTask(taskId: string): void {
    this.db.run('DELETE FROM subtasks WHERE task_id = ?', [taskId]);
    this.db.run('DELETE FROM time_logs WHERE task_id = ?', [taskId]);
    this.db.run('DELETE FROM active_timer WHERE task_id = ?', [taskId]);
    this.db.run('DELETE FROM tasks WHERE id = ?', [taskId]);
    this.schedulePersist();
  }

  getSubtasks(taskIds?: string[]): Subtask[] {
    if (taskIds && taskIds.length === 0) return [];
    const sql = taskIds
      ? `SELECT * FROM subtasks WHERE task_id IN (${taskIds.map(() => '?').join(',')}) ORDER BY sort_order ASC`
      : 'SELECT * FROM subtasks ORDER BY sort_order ASC';
    return this.queryAll(sql, taskIds ?? [], (r) => ({
      id: String(r.id),
      taskId: String(r.task_id),
      title: String(r.title),
      done: Boolean(r.done),
      sortOrder: Number(r.sort_order),
    }));
  }

  upsertSubtask(sub: Subtask): void {
    this.db.run('INSERT OR REPLACE INTO subtasks (id, task_id, title, done, sort_order) VALUES (?, ?, ?, ?, ?)', [
      sub.id,
      sub.taskId,
      sub.title,
      sub.done ? 1 : 0,
      sub.sortOrder,
    ]);
    this.schedulePersist();
  }

  deleteSubtask(id: string): void {
    this.db.run('DELETE FROM subtasks WHERE id = ?', [id]);
    this.schedulePersist();
  }

  getTimeLogs(profileId: string): TimeLog[] {
    return this.queryAll('SELECT * FROM time_logs WHERE profile_id = ? ORDER BY started_utc DESC', [profileId], (r) => ({
      id: String(r.id),
      profileId: String(r.profile_id),
      taskId: String(r.task_id),
      startedUtc: Number(r.started_utc),
      endedUtc: Number(r.ended_utc),
      durationSeconds: Number(r.duration_seconds),
      source: (r.source as TimeLog['source']) || 'stopwatch',
    }));
  }

  insertTimeLog(log: TimeLog): void {
    this.db.run(
      'INSERT OR REPLACE INTO time_logs (id, profile_id, task_id, started_utc, ended_utc, duration_seconds, source) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [log.id, log.profileId, log.taskId, log.startedUtc, log.endedUtc, log.durationSeconds, log.source]
    );
    this.schedulePersist();
  }

  deleteTimeLog(id: string): void {
    this.db.run('DELETE FROM time_logs WHERE id = ?', [id]);
    this.schedulePersist();
  }

  getActiveTimer(): ActiveTimer | null {
    const rows = this.queryAll<ActiveTimer>('SELECT * FROM active_timer WHERE singleton_id = 1', [], (r) => ({
      profileId: String(r.profile_id),
      taskId: String(r.task_id),
      startedUtc: Number(r.started_utc),
      mode: (r.mode as ActiveTimer['mode']) || 'stopwatch',
      pomodoroPhase: (r.pomodoro_phase as ActiveTimer['pomodoroPhase']) || 'work',
      pomodoroMinutes: Number(r.pomodoro_minutes ?? 25),
      breakMinutes: Number(r.break_minutes ?? 5),
    }));
    return rows[0] ?? null;
  }

  /**
   * Enforces the single-active-timer rule atomically:
   * If a timer is already running, stops and logs it first, then starts the new timer.
   */
  startSingleTimer(timer: ActiveTimer, nowUtc = Date.now()): TimeLog | null {
    const existing = this.getActiveTimer();
    let finalizedLog: TimeLog | null = null;
    if (existing) {
      finalizedLog = this.stopActiveTimer(nowUtc);
    }
    this.db.run(
      `INSERT OR REPLACE INTO active_timer (singleton_id, profile_id, task_id, started_utc, mode, pomodoro_phase, pomodoro_minutes, break_minutes)
       VALUES (1, ?, ?, ?, ?, ?, ?, ?)`,
      [
        timer.profileId,
        timer.taskId,
        timer.startedUtc,
        timer.mode,
        timer.pomodoroPhase,
        timer.pomodoroMinutes,
        timer.breakMinutes,
      ]
    );
    // Mark task in_progress if it was todo
    this.db.run(`UPDATE tasks SET status = 'in_progress', updated_at_utc = ? WHERE id = ? AND status = 'todo'`, [
      nowUtc,
      timer.taskId,
    ]);
    this.schedulePersist();
    return finalizedLog;
  }

  stopActiveTimer(endedUtc = Date.now(), discardSeconds = 0): TimeLog | null {
    const existing = this.getActiveTimer();
    if (!existing) return null;
    this.db.run('DELETE FROM active_timer WHERE singleton_id = 1');

    const rawSeconds = Math.max(0, Math.floor((endedUtc - existing.startedUtc) / 1000));
    const keptSeconds = Math.max(0, rawSeconds - Math.max(0, Math.floor(discardSeconds)));
    let log: TimeLog | null = null;
    if (keptSeconds > 0 && existing.pomodoroPhase === 'work') {
      log = {
        id: uid('tlog'),
        profileId: existing.profileId,
        taskId: existing.taskId,
        startedUtc: existing.startedUtc,
        endedUtc: existing.startedUtc + keptSeconds * 1000,
        durationSeconds: keptSeconds,
        source: existing.mode,
      };
      this.insertTimeLog(log);
    }
    this.schedulePersist();
    return log;
  }

  getAccounts(profileId: string): Account[] {
    return this.queryAll('SELECT * FROM accounts WHERE profile_id = ? ORDER BY created_at_utc ASC', [profileId], (r) => ({
      id: String(r.id),
      profileId: String(r.profile_id),
      name: String(r.name),
      kind: (r.kind as Account['kind']) || 'cash',
      openingBalancePaise: Number(r.opening_balance_paise ?? 0),
      currency: String(r.currency || 'INR'),
      archived: Boolean(r.archived),
      createdAtUtc: Number(r.created_at_utc),
      parentId: r.parent_id ? String(r.parent_id) : null,
      includeInOverview: r.include_in_overview === undefined ? true : Boolean(r.include_in_overview),
      creditLimitPaise: r.credit_limit_paise !== null && r.credit_limit_paise !== undefined ? Number(r.credit_limit_paise) : null,
      statementDay: r.statement_day !== null && r.statement_day !== undefined ? Number(r.statement_day) : null,
      lastReconciledUtc: r.last_reconciled_utc !== null && r.last_reconciled_utc !== undefined ? Number(r.last_reconciled_utc) : null,
      notes: String(r.notes ?? ''),
    }));
  }

  upsertAccount(account: Account): void {
    this.db.run(
      `INSERT OR REPLACE INTO accounts (
        id, profile_id, name, kind, opening_balance_paise, currency, archived, created_at_utc,
        parent_id, include_in_overview, credit_limit_paise, statement_day, last_reconciled_utc, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        account.id,
        account.profileId,
        account.name,
        account.kind,
        Math.trunc(account.openingBalancePaise),
        (account.currency || 'INR').toUpperCase(),
        account.archived ? 1 : 0,
        account.createdAtUtc,
        account.parentId ?? null,
        account.includeInOverview === false ? 0 : 1,
        account.creditLimitPaise ?? null,
        account.statementDay ?? null,
        account.lastReconciledUtc ?? null,
        account.notes ?? '',
      ]
    );
    this.schedulePersist();
  }

  deleteAccount(accountId: string): void {
    this.db.run('DELETE FROM transactions WHERE account_id = ? OR to_account_id = ?', [accountId, accountId]);
    this.db.run('DELETE FROM accounts WHERE id = ?', [accountId]);
    this.schedulePersist();
  }

  getCategories(profileId: string): Category[] {
    return this.queryAll('SELECT * FROM categories WHERE profile_id = ? ORDER BY sort_order ASC, name ASC', [profileId], (r) => ({
      id: String(r.id),
      profileId: String(r.profile_id),
      parentId: r.parent_id ? String(r.parent_id) : null,
      kind: (r.kind as Category['kind']) || 'expense',
      name: String(r.name),
      color: String(r.color),
      sortOrder: Number(r.sort_order ?? 0),
    }));
  }

  upsertCategory(cat: Category): void {
    this.db.run(
      'INSERT OR REPLACE INTO categories (id, profile_id, parent_id, kind, name, color, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [cat.id, cat.profileId, cat.parentId, cat.kind, cat.name, cat.color, cat.sortOrder]
    );
    this.schedulePersist();
  }

  getTransactions(profileId: string, includeDeleted = false): Transaction[] {
    const whereClause = includeDeleted ? 'WHERE profile_id = ?' : 'WHERE profile_id = ? AND deleted_utc IS NULL';
    const res = this.db.exec(
      `SELECT id, profile_id, type, amount_paise, account_id, to_account_id, category_id, occurred_utc, note, tags_json, template_id, created_at_utc,
              currency, dest_amount_paise, timezone, reconciled, deleted_utc, linked_task_id, linked_project_id, location_label
       FROM transactions
       ${whereClause}
       ORDER BY occurred_utc DESC, created_at_utc DESC`,
      [profileId]
    );
    const values = res[0]?.values;
    if (!values || values.length === 0) return [];
    const out: Transaction[] = new Array(values.length);
    for (let i = 0; i < values.length; i++) {
      const r = values[i];
      const rawTags = r[9] as string | null;
      out[i] = {
        id: r[0] as string,
        profileId: r[1] as string,
        type: (r[2] as Transaction['type']) || 'expense',
        amountPaise: Math.trunc(r[3] as number),
        accountId: r[4] as string,
        toAccountId: r[5] !== null ? (r[5] as string) : null,
        categoryId: r[6] !== null ? (r[6] as string) : null,
        occurredUtc: r[7] as number,
        note: (r[8] as string) ?? '',
        tags: !rawTags || rawTags === '[]' ? [] : JSON.parse(rawTags),
        templateId: r[10] !== null ? (r[10] as string) : null,
        createdAtUtc: r[11] as number,
        currency: (r[12] as string) || 'INR',
        destAmountPaise: r[13] !== null && r[13] !== undefined ? Math.trunc(r[13] as number) : null,
        timezone: (r[14] as string) || undefined,
        reconciled: Boolean(r[15]),
        deletedUtc: r[16] !== null && r[16] !== undefined ? Number(r[16]) : null,
        linkedTaskId: r[17] !== null && r[17] !== undefined ? (r[17] as string) : null,
        linkedProjectId: r[18] !== null && r[18] !== undefined ? (r[18] as string) : null,
        locationLabel: r[19] !== null && r[19] !== undefined ? (r[19] as string) : null,
      };
    }
    return out;
  }

  upsertTransaction(tx: Transaction): void {
    this.db.run(
      `INSERT OR REPLACE INTO transactions (
        id, profile_id, type, amount_paise, account_id, to_account_id, category_id,
        occurred_utc, note, tags_json, template_id, created_at_utc,
        currency, dest_amount_paise, timezone, reconciled, deleted_utc, linked_task_id, linked_project_id, location_label
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        tx.id,
        tx.profileId,
        tx.type,
        Math.trunc(tx.amountPaise),
        tx.accountId,
        tx.toAccountId,
        tx.categoryId,
        tx.occurredUtc,
        tx.note,
        JSON.stringify(tx.tags),
        tx.templateId,
        tx.createdAtUtc,
        (tx.currency || 'INR').toUpperCase(),
        tx.destAmountPaise ?? null,
        tx.timezone ?? 'Asia/Kolkata',
        tx.reconciled ? 1 : 0,
        tx.deletedUtc ?? null,
        tx.linkedTaskId ?? null,
        tx.linkedProjectId ?? null,
        tx.locationLabel ?? null,
      ]
    );
    this.schedulePersist();
  }

  deleteTransaction(txId: string, hard = false): void {
    if (hard) {
      this.db.run('DELETE FROM transactions WHERE id = ?', [txId]);
    } else {
      this.db.run('UPDATE transactions SET deleted_utc = ? WHERE id = ?', [Date.now(), txId]);
    }
    this.schedulePersist();
  }

  restoreTransaction(txId: string): void {
    this.db.run('UPDATE transactions SET deleted_utc = NULL WHERE id = ?', [txId]);
    this.schedulePersist();
  }

  getDeletedTransactions(profileId: string): Transaction[] {
    return this.getTransactions(profileId, true).filter((tx) => Boolean(tx.deletedUtc));
  }

  getExchangeRates(): ExchangeRate[] {
    return this.queryAll('SELECT * FROM exchange_rates ORDER BY base_currency ASC, quote_currency ASC', [], (r) => ({
      id: String(r.id),
      baseCurrency: String(r.base_currency),
      quoteCurrency: String(r.quote_currency),
      rateMicros: Math.trunc(Number(r.rate_micros)),
      updatedAtUtc: Number(r.updated_at_utc),
      source: ((r.source as ExchangeRate['source']) || 'manual'),
    }));
  }

  upsertExchangeRate(rate: ExchangeRate): void {
    this.db.run(
      'INSERT OR REPLACE INTO exchange_rates (id, base_currency, quote_currency, rate_micros, updated_at_utc, source) VALUES (?, ?, ?, ?, ?, ?)',
      [rate.id, rate.baseCurrency.toUpperCase(), rate.quoteCurrency.toUpperCase(), Math.trunc(rate.rateMicros), rate.updatedAtUtc, rate.source]
    );
    this.schedulePersist();
  }

  getAutomations(profileId: string): AutomationRule[] {
    return this.queryAll('SELECT * FROM automations WHERE profile_id = ? ORDER BY created_at_utc DESC', [profileId], (r) => ({
      id: String(r.id),
      profileId: String(r.profile_id),
      name: String(r.name),
      triggerType: (r.trigger_type as AutomationRule['triggerType']) || 'task_done_tag',
      triggerMatch: String(r.trigger_match),
      actionType: (r.action_type as AutomationRule['actionType']) || 'create_reminder',
      actionValue: String(r.action_value),
      enabled: Boolean(r.enabled),
      createdAtUtc: Number(r.created_at_utc),
    }));
  }

  upsertAutomation(rule: AutomationRule): void {
    this.db.run(
      'INSERT OR REPLACE INTO automations (id, profile_id, name, trigger_type, trigger_match, action_type, action_value, enabled, created_at_utc) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        rule.id,
        rule.profileId,
        rule.name,
        rule.triggerType,
        rule.triggerMatch,
        rule.actionType,
        rule.actionValue,
        rule.enabled ? 1 : 0,
        rule.createdAtUtc,
      ]
    );
    this.schedulePersist();
  }

  deleteAutomation(id: string): void {
    this.db.run('DELETE FROM automations WHERE id = ?', [id]);
    this.schedulePersist();
  }

  getTemplates(profileId: string): TemplateOrScheduled[] {
    return this.queryAll('SELECT * FROM templates_scheduled WHERE profile_id = ? ORDER BY title ASC', [profileId], (r) => ({
      id: String(r.id),
      profileId: String(r.profile_id),
      title: String(r.title),
      type: (r.type as TemplateOrScheduled['type']) || 'expense',
      amountPaise: Math.trunc(Number(r.amount_paise)),
      accountId: String(r.account_id),
      toAccountId: r.to_account_id ? String(r.to_account_id) : null,
      categoryId: r.category_id ? String(r.category_id) : null,
      note: String(r.note ?? ''),
      tags: JSON.parse(String(r.tags_json || '[]')),
      repeatRule: (r.repeat_rule as TemplateOrScheduled['repeatRule']) || 'none',
      nextRunUtc: r.next_run_utc !== null && r.next_run_utc !== undefined ? Number(r.next_run_utc) : null,
      isScheduled: Boolean(r.is_scheduled),
    }));
  }

  upsertTemplate(tpl: TemplateOrScheduled): void {
    this.db.run(
      `INSERT OR REPLACE INTO templates_scheduled (
        id, profile_id, title, type, amount_paise, account_id, to_account_id, category_id,
        note, tags_json, repeat_rule, next_run_utc, is_scheduled
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        tpl.id,
        tpl.profileId,
        tpl.title,
        tpl.type,
        Math.trunc(tpl.amountPaise),
        tpl.accountId,
        tpl.toAccountId,
        tpl.categoryId,
        tpl.note,
        JSON.stringify(tpl.tags),
        tpl.repeatRule,
        tpl.nextRunUtc,
        tpl.isScheduled ? 1 : 0,
      ]
    );
    this.schedulePersist();
  }

  deleteTemplate(id: string): void {
    this.db.run('DELETE FROM templates_scheduled WHERE id = ?', [id]);
    this.schedulePersist();
  }

  runDueScheduledItems(profileId: string, nowUtc = Date.now()): number {
    const templates = this.getTemplates(profileId).filter((t) => t.isScheduled && t.nextRunUtc !== null && t.nextRunUtc <= nowUtc);
    let createdCount = 0;
    for (const tpl of templates) {
      let runAt = tpl.nextRunUtc!;
      let safety = 0;
      while (runAt <= nowUtc && safety < 12) {
        this.upsertTransaction({
          id: uid('tx'),
          profileId: tpl.profileId,
          type: tpl.type,
          amountPaise: tpl.amountPaise,
          accountId: tpl.accountId,
          toAccountId: tpl.toAccountId,
          categoryId: tpl.categoryId,
          occurredUtc: runAt,
          note: tpl.note || tpl.title,
          tags: tpl.tags,
          templateId: tpl.id,
          createdAtUtc: nowUtc,
        });
        createdCount++;
        const next = computeNextRepeatUtc(runAt, tpl.repeatRule);
        if (!next) {
          runAt = Number.MAX_SAFE_INTEGER;
          this.upsertTemplate({...tpl, isScheduled: false, nextRunUtc: null});
          break;
        }
        runAt = next;
        this.upsertTemplate({...tpl, nextRunUtc: runAt});
        safety++;
      }
    }
    return createdCount;
  }

  getBudgets(profileId: string): Budget[] {
    return this.queryAll('SELECT * FROM budgets WHERE profile_id = ? ORDER BY created_at_utc ASC', [profileId], (r) => ({
      id: String(r.id),
      profileId: String(r.profile_id),
      categoryId: r.category_id ? String(r.category_id) : null,
      period: (r.period as Budget['period']) || 'monthly',
      limitPaise: Math.trunc(Number(r.limit_paise)),
      createdAtUtc: Number(r.created_at_utc),
    }));
  }

  upsertBudget(budget: Budget): void {
    this.db.run(
      'INSERT OR REPLACE INTO budgets (id, profile_id, category_id, period, limit_paise, created_at_utc) VALUES (?, ?, ?, ?, ?, ?)',
      [budget.id, budget.profileId, budget.categoryId, budget.period, Math.trunc(budget.limitPaise), budget.createdAtUtc]
    );
    this.schedulePersist();
  }

  deleteBudget(id: string): void {
    this.db.run('DELETE FROM budgets WHERE id = ?', [id]);
    this.schedulePersist();
  }

  getReminders(profileId: string): Reminder[] {
    return this.queryAll('SELECT * FROM reminders WHERE profile_id = ? ORDER BY remind_at_utc ASC', [profileId], (r) => ({
      id: String(r.id),
      profileId: String(r.profile_id),
      title: String(r.title),
      remindAtUtc: Number(r.remind_at_utc),
      linkedType: (r.linked_type as Reminder['linkedType']) || 'general',
      linkedId: r.linked_id ? String(r.linked_id) : null,
      dismissed: Boolean(r.dismissed),
    }));
  }

  upsertReminder(rem: Reminder): void {
    this.db.run(
      'INSERT OR REPLACE INTO reminders (id, profile_id, title, remind_at_utc, linked_type, linked_id, dismissed) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [rem.id, rem.profileId, rem.title, rem.remindAtUtc, rem.linkedType, rem.linkedId, rem.dismissed ? 1 : 0]
    );
    this.schedulePersist();
  }

  exportBundle(): ThadamExportBundle {
    const settings = this.getSettings();
    const profiles = this.getProfiles();
    const projects: Project[] = [];
    const tasks: Task[] = [];
    const timeLogs: TimeLog[] = [];
    const accounts: Account[] = [];
    const categories: Category[] = [];
    const transactions: Transaction[] = [];
    const templates: TemplateOrScheduled[] = [];
    const budgets: Budget[] = [];
    const reminders: Reminder[] = [];
    const automations: AutomationRule[] = [];

    for (const p of profiles) {
      projects.push(...this.getProjects(p.id));
      tasks.push(...this.getTasks(p.id));
      timeLogs.push(...this.getTimeLogs(p.id));
      accounts.push(...this.getAccounts(p.id));
      categories.push(...this.getCategories(p.id));
      transactions.push(...this.getTransactions(p.id, true));
      templates.push(...this.getTemplates(p.id));
      budgets.push(...this.getBudgets(p.id));
      reminders.push(...this.getReminders(p.id));
      automations.push(...this.getAutomations(p.id));
    }

    const {pinHash: _ph, pinSalt: _ps, aiApiKey: _ak, ...safeSettings} = settings;
    return {
      schemaVersion: 1,
      exportedAtUtc: Date.now(),
      profiles,
      projects,
      tasks,
      subtasks: this.getSubtasks(),
      timeLogs,
      activeTimer: this.getActiveTimer(),
      accounts,
      categories,
      transactions,
      templates,
      budgets,
      reminders,
      exchangeRates: this.getExchangeRates(),
      automations,
      settings: safeSettings,
    };
  }

  importBundle(bundle: ThadamExportBundle): void {
    if (bundle.schemaVersion !== 1 || !Array.isArray(bundle.profiles) || bundle.profiles.length === 0) {
      throw new Error('Invalid Thadam backup bundle.');
    }

    this.db.run('BEGIN TRANSACTION');
    try {
      const tables = [
        'profiles',
        'projects',
        'tasks',
        'subtasks',
        'time_logs',
        'active_timer',
        'accounts',
        'categories',
        'transactions',
        'templates_scheduled',
        'budgets',
        'reminders',
        'exchange_rates',
        'automations',
      ];
      for (const t of tables) {
        this.db.run(`DELETE FROM ${t}`);
      }

      for (const p of bundle.profiles) {
        this.db.run('INSERT INTO profiles (id, name, color, created_at_utc) VALUES (?, ?, ?, ?)', [
          p.id,
          p.name,
          p.color,
          p.createdAtUtc,
        ]);
      }
      for (const pr of bundle.projects) {
        this.db.run(
          'INSERT INTO projects (id, profile_id, name, color, archived, hourly_rate_paise, notes) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [
            pr.id,
            pr.profileId,
            pr.name,
            pr.color,
            pr.archived ? 1 : 0,
            Math.trunc(pr.hourlyRatePaise ?? 0),
            pr.notes ?? '',
          ]
        );
      }
      for (const t of bundle.tasks) {
        this.db.run(
          `INSERT INTO tasks (id, profile_id, project_id, title, notes, priority, status, tags_json, estimate_minutes, due_utc, original_start_utc, planned_start_utc, planned_end_utc, repeat_rule, completed_utc, created_at_utc, updated_at_utc)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            t.id,
            t.profileId,
            t.projectId,
            t.title,
            t.notes,
            t.priority,
            t.status,
            JSON.stringify(t.tags ?? []),
            t.estimateMinutes,
            t.dueUtc,
            t.originalStartUtc,
            t.plannedStartUtc,
            t.plannedEndUtc,
            t.repeatRule,
            t.completedUtc,
            t.createdAtUtc,
            t.updatedAtUtc,
          ]
        );
      }
      for (const s of bundle.subtasks) {
        this.db.run('INSERT INTO subtasks (id, task_id, title, done, sort_order) VALUES (?, ?, ?, ?, ?)', [
          s.id,
          s.taskId,
          s.title,
          s.done ? 1 : 0,
          s.sortOrder,
        ]);
      }
      for (const l of bundle.timeLogs) {
        this.db.run(
          'INSERT INTO time_logs (id, profile_id, task_id, started_utc, ended_utc, duration_seconds, source) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [l.id, l.profileId, l.taskId, l.startedUtc, l.endedUtc, l.durationSeconds, l.source]
        );
      }
      if (bundle.activeTimer) {
        const at = bundle.activeTimer;
        this.db.run(
          'INSERT INTO active_timer (singleton_id, profile_id, task_id, started_utc, mode, pomodoro_phase, pomodoro_minutes, break_minutes) VALUES (1, ?, ?, ?, ?, ?, ?, ?)',
          [at.profileId, at.taskId, at.startedUtc, at.mode, at.pomodoroPhase, at.pomodoroMinutes, at.breakMinutes]
        );
      }
      for (const a of bundle.accounts) {
        this.db.run(
          `INSERT INTO accounts (
            id, profile_id, name, kind, opening_balance_paise, currency, archived, created_at_utc,
            parent_id, include_in_overview, credit_limit_paise, statement_day, last_reconciled_utc, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            a.id,
            a.profileId,
            a.name,
            a.kind,
            Math.trunc(a.openingBalancePaise),
            (a.currency || 'INR').toUpperCase(),
            a.archived ? 1 : 0,
            a.createdAtUtc,
            a.parentId ?? null,
            a.includeInOverview === false ? 0 : 1,
            a.creditLimitPaise ?? null,
            a.statementDay ?? null,
            a.lastReconciledUtc ?? null,
            a.notes ?? '',
          ]
        );
      }
      for (const c of bundle.categories) {
        this.db.run(
          'INSERT INTO categories (id, profile_id, parent_id, kind, name, color, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [c.id, c.profileId, c.parentId, c.kind, c.name, c.color, c.sortOrder]
        );
      }
      for (const tx of bundle.transactions) {
        this.db.run(
          `INSERT INTO transactions (
            id, profile_id, type, amount_paise, account_id, to_account_id, category_id,
            occurred_utc, note, tags_json, template_id, created_at_utc,
            currency, dest_amount_paise, timezone, reconciled, deleted_utc, linked_task_id, linked_project_id, location_label
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            tx.id,
            tx.profileId,
            tx.type,
            Math.trunc(tx.amountPaise),
            tx.accountId,
            tx.toAccountId,
            tx.categoryId,
            tx.occurredUtc,
            tx.note,
            JSON.stringify(tx.tags ?? []),
            tx.templateId,
            tx.createdAtUtc,
            (tx.currency || 'INR').toUpperCase(),
            tx.destAmountPaise ?? null,
            tx.timezone ?? 'Asia/Kolkata',
            tx.reconciled ? 1 : 0,
            tx.deletedUtc ?? null,
            tx.linkedTaskId ?? null,
            tx.linkedProjectId ?? null,
            tx.locationLabel ?? null,
          ]
        );
      }
      for (const tp of bundle.templates) {
        this.db.run(
          `INSERT INTO templates_scheduled (id, profile_id, title, type, amount_paise, account_id, to_account_id, category_id, note, tags_json, repeat_rule, next_run_utc, is_scheduled)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            tp.id,
            tp.profileId,
            tp.title,
            tp.type,
            Math.trunc(tp.amountPaise),
            tp.accountId,
            tp.toAccountId,
            tp.categoryId,
            tp.note,
            JSON.stringify(tp.tags ?? []),
            tp.repeatRule,
            tp.nextRunUtc,
            tp.isScheduled ? 1 : 0,
          ]
        );
      }
      for (const b of bundle.budgets) {
        this.db.run(
          'INSERT INTO budgets (id, profile_id, category_id, period, limit_paise, created_at_utc) VALUES (?, ?, ?, ?, ?, ?)',
          [b.id, b.profileId, b.categoryId, b.period, Math.trunc(b.limitPaise), b.createdAtUtc]
        );
      }
      for (const r of bundle.reminders) {
        this.db.run(
          'INSERT INTO reminders (id, profile_id, title, remind_at_utc, linked_type, linked_id, dismissed) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [r.id, r.profileId, r.title, r.remindAtUtc, r.linkedType, r.linkedId, r.dismissed ? 1 : 0]
        );
      }
      for (const er of bundle.exchangeRates ?? []) {
        this.db.run(
          'INSERT INTO exchange_rates (id, base_currency, quote_currency, rate_micros, updated_at_utc, source) VALUES (?, ?, ?, ?, ?, ?)',
          [er.id, er.baseCurrency.toUpperCase(), er.quoteCurrency.toUpperCase(), Math.trunc(er.rateMicros), er.updatedAtUtc, er.source]
        );
      }
      for (const au of bundle.automations ?? []) {
        this.db.run(
          'INSERT INTO automations (id, profile_id, name, trigger_type, trigger_match, action_type, action_value, enabled, created_at_utc) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [au.id, au.profileId, au.name, au.triggerType, au.triggerMatch, au.actionType, au.actionValue, au.enabled ? 1 : 0, au.createdAtUtc]
        );
      }
      if (bundle.settings) {
        this.updateSettings(bundle.settings);
      }
      this.db.run('COMMIT');
    } catch (err) {
      this.db.run('ROLLBACK');
      throw err;
    }
    this.schedulePersist();
  }

  /**
   * One-click sample family data loader (only invoked explicitly by the user).
   */
  seedSampleFamilyData(nowUtc = Date.now()): void {
    const settings = this.getSettings();
    const activeId = settings.activeProfileId;
    const parts = getLocalDateParts(nowUtc);
    const todayAt = (hour: number, minute: number) =>
      localDateTimeToUtcMs({year: parts.year, month: parts.month, day: parts.day, hour, minute, second: 0});
    const daysAgoAt = (days: number, hour: number, minute: number) =>
      localDateTimeToUtcMs({year: parts.year, month: parts.month, day: parts.day - days, hour, minute, second: 0});

    // Add second family profile if only 1 exists
    const existingProfiles = this.getProfiles();
    if (existingProfiles.length === 1) {
      this.createProfile('Family Shared', '#0284C7');
    }

    // Projects
    const projOffice: Project = {id: uid('prj'), profileId: activeId, name: 'Office & Deep Work', color: '#15803D', archived: false};
    const projHome: Project = {id: uid('prj'), profileId: activeId, name: 'Home & Family', color: '#D97706', archived: false};
    const projTravel: Project = {id: uid('prj'), profileId: activeId, name: 'Commute & Errands', color: '#0284C7', archived: false};
    this.upsertProject(projOffice);
    this.upsertProject(projHome);
    this.upsertProject(projTravel);

    // Tasks including a moved timebox example (4:00 -> 4:15, started at 4:15 => On time · moved 15 min later)
    const t1: Task = {
      id: uid('tsk'),
      profileId: activeId,
      projectId: projOffice.id,
      title: 'Review monthly sprint report & notes',
      notes: 'Prepare slides and check pending client deliverables.',
      priority: 'high',
      status: 'done',
      tags: ['office', 'focus'],
      estimateMinutes: 45,
      dueUtc: todayAt(18, 0),
      originalStartUtc: todayAt(9, 30),
      plannedStartUtc: todayAt(9, 30),
      plannedEndUtc: todayAt(10, 15),
      repeatRule: 'none',
      completedUtc: todayAt(10, 12),
      createdAtUtc: daysAgoAt(1, 20, 0),
      updatedAtUtc: todayAt(10, 12),
    };
    const t2: Task = {
      id: uid('tsk'),
      profileId: activeId,
      projectId: projTravel.id,
      title: 'Commute & pick up groceries on way back',
      notes: 'Moved 15 min later due to team standup; started right at 4:15.',
      priority: 'medium',
      status: 'done',
      tags: ['travel', 'errand'],
      estimateMinutes: 40,
      dueUtc: todayAt(19, 0),
      originalStartUtc: todayAt(16, 0),
      plannedStartUtc: todayAt(16, 15),
      plannedEndUtc: todayAt(16, 55),
      repeatRule: 'none',
      completedUtc: todayAt(16, 52),
      createdAtUtc: todayAt(8, 0),
      updatedAtUtc: todayAt(16, 52),
    };
    const t3: Task = {
      id: uid('tsk'),
      profileId: activeId,
      projectId: projHome.id,
      title: 'Pay electricity & broadband bills',
      notes: 'Check meter reading and log exact INR total.',
      priority: 'high',
      status: 'todo',
      tags: ['bills', 'home'],
      estimateMinutes: 20,
      dueUtc: todayAt(21, 0),
      originalStartUtc: todayAt(19, 30),
      plannedStartUtc: todayAt(19, 30),
      plannedEndUtc: todayAt(19, 50),
      repeatRule: 'monthly',
      completedUtc: null,
      createdAtUtc: todayAt(8, 30),
      updatedAtUtc: todayAt(8, 30),
    };
    const t4: Task = {
      id: uid('tsk'),
      profileId: activeId,
      projectId: projOffice.id,
      title: 'Prepare tomorrow morning priorities',
      notes: 'Short 15 min planning block before dinner.',
      priority: 'low',
      status: 'todo',
      tags: ['planning'],
      estimateMinutes: 15,
      dueUtc: null,
      originalStartUtc: todayAt(20, 30),
      plannedStartUtc: todayAt(20, 30),
      plannedEndUtc: todayAt(20, 45),
      repeatRule: 'weekdays',
      completedUtc: null,
      createdAtUtc: todayAt(9, 0),
      updatedAtUtc: todayAt(9, 0),
    };
    for (const t of [t1, t2, t3, t4]) this.upsertTask(t);

    this.upsertSubtask({id: uid('sub'), taskId: t3.id, title: 'Verify BESCOM bill amount', done: true, sortOrder: 1});
    this.upsertSubtask({id: uid('sub'), taskId: t3.id, title: 'Pay broadband via UPI', done: false, sortOrder: 2});

    // Time logs (t2 started right at 16:15 -> On time, moved 15 min later)
    this.insertTimeLog({
      id: uid('tlog'),
      profileId: activeId,
      taskId: t1.id,
      startedUtc: todayAt(9, 32),
      endedUtc: todayAt(10, 12),
      durationSeconds: 40 * 60,
      source: 'pomodoro',
    });
    this.insertTimeLog({
      id: uid('tlog'),
      profileId: activeId,
      taskId: t2.id,
      startedUtc: todayAt(16, 15),
      endedUtc: todayAt(16, 52),
      durationSeconds: 37 * 60,
      source: 'stopwatch',
    });

    // Accounts (no account numbers, card numbers, or passwords!)
    const accBank: Account = {
      id: uid('acc'),
      profileId: activeId,
      name: 'Salary Bank',
      kind: 'bank',
      openingBalancePaise: 4250000, // ₹42,500.00
      currency: 'INR',
      archived: false,
      createdAtUtc: daysAgoAt(10, 9, 0),
    };
    const accUpi: Account = {
      id: uid('acc'),
      profileId: activeId,
      name: 'UPI Wallet',
      kind: 'wallet',
      openingBalancePaise: 320000, // ₹3,200.00
      currency: 'INR',
      archived: false,
      createdAtUtc: daysAgoAt(10, 9, 0),
    };
    const accCash: Account = {
      id: uid('acc'),
      profileId: activeId,
      name: 'Cash Purse',
      kind: 'cash',
      openingBalancePaise: 185000, // ₹1,850.00
      currency: 'INR',
      archived: false,
      createdAtUtc: daysAgoAt(10, 9, 0),
    };
    for (const a of [accBank, accUpi, accCash]) this.upsertAccount(a);

    const cat = (slug: string) => `${activeId}_${slug}`;

    // Transactions: Income, Expense, Transfer, Adjustment
    const sampleTxs: Transaction[] = [
      {
        id: uid('tx'),
        profileId: activeId,
        type: 'income',
        amountPaise: 6500000, // ₹65,000.00
        accountId: accBank.id,
        toAccountId: null,
        categoryId: cat('cat_inc_work_sal'),
        occurredUtc: daysAgoAt(5, 10, 30),
        note: 'Monthly salary credit',
        tags: ['salary'],
        templateId: null,
        createdAtUtc: daysAgoAt(5, 10, 30),
      },
      {
        id: uid('tx'),
        profileId: activeId,
        type: 'transfer',
        amountPaise: 500000, // ₹5,000.00 transfer (must NOT count as expense/income)
        accountId: accBank.id,
        toAccountId: accUpi.id,
        categoryId: cat('cat_tr_wallet'),
        occurredUtc: daysAgoAt(4, 11, 0),
        note: 'Top up UPI wallet for weekly expenses',
        tags: ['upi'],
        templateId: null,
        createdAtUtc: daysAgoAt(4, 11, 0),
      },
      {
        id: uid('tx'),
        profileId: activeId,
        type: 'expense',
        amountPaise: 1450000, // ₹14,500.00
        accountId: accBank.id,
        toAccountId: null,
        categoryId: cat('cat_exp_home_rent'),
        occurredUtc: daysAgoAt(3, 9, 15),
        note: 'Monthly house rent',
        tags: ['fixed', 'home'],
        templateId: null,
        createdAtUtc: daysAgoAt(3, 9, 15),
      },
      {
        id: uid('tx'),
        profileId: activeId,
        type: 'expense',
        amountPaise: 124550, // ₹1,245.50
        accountId: accUpi.id,
        toAccountId: null,
        categoryId: cat('cat_exp_food_groceries'),
        occurredUtc: todayAt(16, 45),
        note: 'Fresh vegetables, milk, and rice',
        tags: ['groceries'],
        templateId: null,
        createdAtUtc: todayAt(16, 45),
      },
      {
        id: uid('tx'),
        profileId: activeId,
        type: 'expense',
        amountPaise: 24000, // ₹240.00
        accountId: accCash.id,
        toAccountId: null,
        categoryId: cat('cat_exp_travel_fuel'),
        occurredUtc: todayAt(16, 20),
        note: 'Auto rickshaw & metro card',
        tags: ['commute'],
        templateId: null,
        createdAtUtc: todayAt(16, 20),
      },
      {
        id: uid('tx'),
        profileId: activeId,
        type: 'expense',
        amountPaise: 18000, // ₹180.00
        accountId: accUpi.id,
        toAccountId: null,
        categoryId: cat('cat_exp_food_dining'),
        occurredUtc: daysAgoAt(1, 17, 10),
        note: 'Evening filter coffee & snacks',
        tags: ['tea'],
        templateId: null,
        createdAtUtc: daysAgoAt(1, 17, 10),
      },
    ];
    for (const tx of sampleTxs) this.upsertTransaction(tx);

    // Budgets
    this.upsertBudget({
      id: uid('bdg'),
      profileId: activeId,
      categoryId: cat('cat_exp_food'),
      period: 'monthly',
      limitPaise: 1000000, // ₹10,000.00
      createdAtUtc: daysAgoAt(10, 9, 0),
    });
    this.upsertBudget({
      id: uid('bdg'),
      profileId: activeId,
      categoryId: cat('cat_exp_travel'),
      period: 'monthly',
      limitPaise: 350000, // ₹3,500.00
      createdAtUtc: daysAgoAt(10, 9, 0),
    });

    // Templates & Scheduled
    this.upsertTemplate({
      id: uid('tpl'),
      profileId: activeId,
      title: 'Filter Coffee & Snacks',
      type: 'expense',
      amountPaise: 12000,
      accountId: accCash.id,
      toAccountId: null,
      categoryId: cat('cat_exp_food_dining'),
      note: 'Quick tea break',
      tags: ['tea'],
      repeatRule: 'none',
      nextRunUtc: null,
      isScheduled: false,
    });
    this.upsertTemplate({
      id: uid('tpl'),
      profileId: activeId,
      title: 'Monthly Rent',
      type: 'expense',
      amountPaise: 1450000,
      accountId: accBank.id,
      toAccountId: null,
      categoryId: cat('cat_exp_home_rent'),
      note: 'Monthly house rent',
      tags: ['fixed'],
      repeatRule: 'monthly',
      nextRunUtc: computeNextRepeatUtc(daysAgoAt(3, 9, 15), 'monthly'),
      isScheduled: true,
    });

    // Reminder
    this.upsertReminder({
      id: uid('rem'),
      profileId: activeId,
      title: 'Evening wrap-up: review tasks & log cash spend',
      remindAtUtc: todayAt(20, 45),
      linkedType: 'general',
      linkedId: null,
      dismissed: false,
    });

    this.schedulePersist();
  }
}
