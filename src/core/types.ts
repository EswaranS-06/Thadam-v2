export type Priority = 'low' | 'medium' | 'high';
export type TaskStatus = 'todo' | 'in_progress' | 'done';
export type RepeatRule = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'month_end';
export type TimerMode = 'stopwatch' | 'pomodoro' | 'flowtime';
export type PomodoroPhase = 'work' | 'short_break' | 'long_break';
export type AccountKind = 'cash' | 'bank' | 'wallet' | 'card' | 'savings' | 'debt' | 'investment' | 'other';
export type CategoryKind = 'expense' | 'income' | 'transfer';
export type TransactionType = 'expense' | 'income' | 'transfer' | 'adjustment';
export type BudgetPeriod = 'monthly' | 'weekly';
export type ThemeMode = 'light' | 'dark' | 'zen' | 'system';
export type LocaleCode = 'en' | 'hi' | 'ta' | 'kn';
export type FiscalYearStartMonth = 1 | 4; // 4 = April-March (India FY), 1 = Jan-Dec
export type AiProvider = 'none' | 'openai' | 'anthropic' | 'google' | 'ollama';

export interface Profile {
  id: string;
  name: string;
  color: string;
  createdAtUtc: number;
}

export interface Project {
  id: string;
  profileId: string;
  name: string;
  color: string;
  archived: boolean;
  hourlyRatePaise?: number;
  notes?: string;
}

export interface Task {
  id: string;
  profileId: string;
  projectId: string | null;
  title: string;
  notes: string;
  priority: Priority;
  status: TaskStatus;
  tags: string[];
  estimateMinutes: number;
  dueUtc: number | null;
  originalStartUtc: number | null;
  plannedStartUtc: number | null;
  plannedEndUtc: number | null;
  repeatRule: RepeatRule;
  completedUtc: number | null;
  createdAtUtc: number;
  updatedAtUtc: number;
}

export interface Subtask {
  id: string;
  taskId: string;
  title: string;
  done: boolean;
  sortOrder: number;
}

export interface TimeLog {
  id: string;
  profileId: string;
  taskId: string;
  startedUtc: number;
  endedUtc: number;
  durationSeconds: number;
  source: TimerMode | 'manual';
}

export interface ActiveTimer {
  profileId: string;
  taskId: string;
  startedUtc: number;
  mode: TimerMode;
  pomodoroPhase: PomodoroPhase;
  pomodoroMinutes: number;
  breakMinutes: number;
}

export interface Account {
  id: string;
  profileId: string;
  name: string;
  kind: AccountKind;
  openingBalancePaise: number;
  currency: string;
  archived: boolean;
  createdAtUtc: number;
  parentId?: string | null;
  includeInOverview?: boolean;
  creditLimitPaise?: number | null;
  statementDay?: number | null;
  lastReconciledUtc?: number | null;
  notes?: string;
}

export interface Category {
  id: string;
  profileId: string;
  parentId: string | null;
  kind: CategoryKind;
  name: string;
  color: string;
  sortOrder: number;
}

export interface Transaction {
  id: string;
  profileId: string;
  type: TransactionType;
  amountPaise: number;
  accountId: string;
  toAccountId: string | null;
  categoryId: string | null;
  occurredUtc: number;
  note: string;
  tags: string[];
  templateId: string | null;
  createdAtUtc: number;
  currency?: string;
  destAmountPaise?: number | null;
  timezone?: string;
  reconciled?: boolean;
  deletedUtc?: number | null;
  linkedTaskId?: string | null;
  linkedProjectId?: string | null;
  locationLabel?: string | null;
}

export interface TemplateOrScheduled {
  id: string;
  profileId: string;
  title: string;
  type: TransactionType;
  amountPaise: number;
  accountId: string;
  toAccountId: string | null;
  categoryId: string | null;
  note: string;
  tags: string[];
  repeatRule: RepeatRule;
  nextRunUtc: number | null;
  isScheduled: boolean;
}

export interface Budget {
  id: string;
  profileId: string;
  categoryId: string | null;
  period: BudgetPeriod;
  limitPaise: number;
  createdAtUtc: number;
}

export interface Reminder {
  id: string;
  profileId: string;
  title: string;
  remindAtUtc: number;
  linkedType: 'task' | 'money' | 'general';
  linkedId: string | null;
  dismissed: boolean;
}

export interface ExchangeRate {
  id: string;
  baseCurrency: string;
  quoteCurrency: string;
  rateMicros: number; // e.g., 1 USD = 85.50 INR -> rateMicros = 85_500_000 (scaled by 1,000,000)
  updatedAtUtc: number;
  source: 'manual' | 'ecb';
}

export interface AutomationRule {
  id: string;
  profileId: string;
  name: string;
  triggerType: 'task_done_tag' | 'tx_note_match';
  triggerMatch: string;
  actionType: 'set_category' | 'add_tag' | 'create_reminder';
  actionValue: string;
  enabled: boolean;
  createdAtUtc: number;
}

export interface AppSettings {
  activeProfileId: string;
  theme: ThemeMode;
  pomodoroWorkMin: number;
  pomodoroBreakMin: number;
  idleThresholdMin: number;
  breakReminderMin: number;
  pinHash: string | null;
  pinSalt: string | null;
  autoLockMin: number;
  locale?: LocaleCode;
  defaultCurrency?: string;
  fiscalStartMonth?: FiscalYearStartMonth;
  aiEnabled?: boolean;
  aiProvider?: AiProvider;
  aiBaseUrl?: string;
  aiModel?: string;
  aiApiKey?: string;
}

export interface ThadamExportBundle {
  schemaVersion: 1;
  exportedAtUtc: number;
  profiles: Profile[];
  projects: Project[];
  tasks: Task[];
  subtasks: Subtask[];
  timeLogs: TimeLog[];
  activeTimer: ActiveTimer | null;
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  templates: TemplateOrScheduled[];
  budgets: Budget[];
  reminders: Reminder[];
  exchangeRates?: ExchangeRate[];
  automations?: AutomationRule[];
  settings: Omit<AppSettings, 'pinHash' | 'pinSalt' | 'aiApiKey'>;
}
