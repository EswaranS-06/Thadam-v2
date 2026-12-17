import React, {createContext, useCallback, useContext, useEffect, useMemo, useRef, useState} from 'react';
import {ThadamDb, uid} from '../core/db';
import {computeNextRepeatUtc, parseQuickTaskShorthand} from '../core/time';
import {hashPin, verifyPin} from '../core/crypto';
import {tr} from '../core/i18n';
import type {ImportedTransactionCandidate} from '../core/importers';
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
  TimeLog,
  TimerMode,
  Transaction,
} from '../core/types';

export type AppView = 'today' | 'planner' | 'tasks' | 'money' | 'reports' | 'settings';

export interface UndoToastItem {
  id: string;
  message: string;
  onUndo: () => void;
}

export interface IdleEvent {
  idleStartedUtc: number;
  idleEndedUtc: number;
  idleSeconds: number;
  taskId: string;
}

interface ThadamContextValue {
  ready: boolean;
  db: ThadamDb | null;
  view: AppView;
  setView: (v: AppView) => void;
  locked: boolean;
  unlockWithPin: (pin: string) => Promise<boolean>;
  lockApp: () => void;
  profiles: Profile[];
  activeProfile: Profile | null;
  settings: AppSettings;
  t: (key: string) => string;
  projects: Project[];
  tasks: Task[];
  subtasks: Subtask[];
  timeLogs: TimeLog[];
  activeTimer: ActiveTimer | null;
  elapsedSeconds: number;
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  deletedTransactions: Transaction[];
  templates: TemplateOrScheduled[];
  budgets: Budget[];
  reminders: Reminder[];
  exchangeRates: ExchangeRate[];
  automations: AutomationRule[];
  focusOpen: boolean;
  setFocusOpen: (open: boolean) => void;
  eodOpen: boolean;
  setEodOpen: (open: boolean) => void;
  quickTaskOpen: boolean;
  setQuickTaskOpen: (open: boolean) => void;
  quickMoneyOpen: boolean;
  setQuickMoneyOpen: (open: boolean) => void;
  shortcutsOpen: boolean;
  setShortcutsOpen: (open: boolean) => void;
  idleEvent: IdleEvent | null;
  resolveIdle: (action: 'keep' | 'discard' | 'split_break') => void;
  breakBannerMinutes: number | null;
  dismissBreakBanner: () => void;
  toast: UndoToastItem | null;
  dismissToast: () => void;
  showNotice: (message: string, onUndo?: () => void) => void;
  refresh: () => void;
  // Actions
  switchProfile: (profileId: string) => void;
  createProfile: (name: string, color?: string) => void;
  updateSettings: (patch: Partial<AppSettings>) => void;
  setAppPin: (pin: string | null) => Promise<void>;
  addQuickTask: (rawInput: string, extra?: Partial<Task>) => Task | null;
  saveTask: (task: Task) => void;
  toggleTaskDone: (taskId: string) => void;
  moveTaskSchedule: (taskId: string, newPlannedStartUtc: number, newPlannedEndUtc?: number | null) => void;
  removeTask: (taskId: string) => void;
  saveSubtask: (sub: Subtask) => void;
  removeSubtask: (id: string) => void;
  saveProject: (project: Project) => void;
  startTimer: (taskId: string, mode?: TimerMode) => void;
  stopTimer: (discardSeconds?: number) => void;
  switchPomodoroPhase: (phase: ActiveTimer['pomodoroPhase']) => void;
  saveAccount: (acc: Account) => void;
  removeAccount: (id: string) => void;
  saveTransaction: (tx: Transaction) => void;
  removeTransaction: (id: string) => void;
  restoreTransaction: (id: string) => void;
  importTransactionsBatch: (rows: ImportedTransactionCandidate[], accountId: string) => number;
  saveCategory: (cat: Category) => void;
  saveTemplate: (tpl: TemplateOrScheduled) => void;
  removeTemplate: (id: string) => void;
  runTemplateNow: (tpl: TemplateOrScheduled) => void;
  saveBudget: (budget: Budget) => void;
  removeBudget: (id: string) => void;
  saveReminder: (rem: Reminder) => void;
  dismissReminder: (id: string) => void;
  saveExchangeRate: (rate: ExchangeRate) => void;
  saveAutomation: (rule: AutomationRule) => void;
  removeAutomation: (id: string) => void;
  loadSampleFamilyData: () => void;
  eraseAllData: () => Promise<void>;
}

const DEFAULT_SETTINGS: AppSettings = {
  activeProfileId: 'prof_personal',
  theme: 'system',
  pomodoroWorkMin: 25,
  pomodoroBreakMin: 5,
  idleThresholdMin: 5,
  breakReminderMin: 60,
  pinHash: null,
  pinSalt: null,
  autoLockMin: 5,
  locale: 'en',
  defaultCurrency: 'INR',
  fiscalStartMonth: 4,
  aiEnabled: false,
  aiProvider: 'none',
  aiBaseUrl: '',
  aiModel: '',
  aiApiKey: '',
};

const ThadamContext = createContext<ThadamContextValue | null>(null);

export const ThadamProvider: React.FC<{children: React.ReactNode}> = ({children}) => {
  const dbRef = useRef<ThadamDb | null>(null);
  const [ready, setReady] = useState(false);
  const [tick, setTick] = useState(0);
  const [view, setView] = useState<AppView>('today');
  const [locked, setLocked] = useState(false);

  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [projects, setProjects] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [subtasks, setSubtasks] = useState<Subtask[]>([]);
  const [timeLogs, setTimeLogs] = useState<TimeLog[]>([]);
  const [activeTimer, setActiveTimer] = useState<ActiveTimer | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [deletedTransactions, setDeletedTransactions] = useState<Transaction[]>([]);
  const [templates, setTemplates] = useState<TemplateOrScheduled[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [exchangeRates, setExchangeRates] = useState<ExchangeRate[]>([]);
  const [automations, setAutomations] = useState<AutomationRule[]>([]);

  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [focusOpen, setFocusOpen] = useState(false);
  const [eodOpen, setEodOpen] = useState(false);
  const [quickTaskOpen, setQuickTaskOpen] = useState(false);
  const [quickMoneyOpen, setQuickMoneyOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [idleEvent, setIdleEvent] = useState<IdleEvent | null>(null);
  const [breakBannerMinutes, setBreakBannerMinutes] = useState<number | null>(null);
  const [toast, setToast] = useState<UndoToastItem | null>(null);

  const lastActivityRef = useRef<number>(Date.now());
  const breakDismissedAtRef = useRef<number>(0);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showNotice = useCallback((message: string, onUndo?: () => void) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    const id = uid('toast');
    setToast({id, message, onUndo: onUndo ?? (() => {})});
    toastTimerRef.current = setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 6000);
  }, []);

  const dismissToast = useCallback(() => setToast(null), []);

  const syncFromDb = useCallback((db: ThadamDb) => {
    const s = db.getSettings();
    db.runDueScheduledItems(s.activeProfileId);
    const pId = s.activeProfileId;
    const pTasks = db.getTasks(pId);
    setSettings(s);
    setProfiles(db.getProfiles());
    setProjects(db.getProjects(pId));
    setTasks(pTasks);
    setSubtasks(db.getSubtasks(pTasks.map((t) => t.id)));
    setTimeLogs(db.getTimeLogs(pId));
    const at = db.getActiveTimer();
    setActiveTimer(at);
    if (at) {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - at.startedUtc) / 1000)));
    } else {
      setElapsedSeconds(0);
    }
    setAccounts(db.getAccounts(pId));
    setCategories(db.getCategories(pId));
    setTransactions(db.getTransactions(pId));
    setDeletedTransactions(db.getDeletedTransactions(pId));
    setTemplates(db.getTemplates(pId));
    setBudgets(db.getBudgets(pId));
    setReminders(db.getReminders(pId));
    setExchangeRates(db.getExchangeRates());
    setAutomations(db.getAutomations(pId));
    setTick((n) => n + 1);
  }, []);

  const refresh = useCallback(() => {
    if (dbRef.current) syncFromDb(dbRef.current);
  }, [syncFromDb]);

  // Boot SQLite WASM database
  useEffect(() => {
    let mounted = true;
    ThadamDb.open()
      .then((db) => {
        if (!mounted) return;
        dbRef.current = db;
        const s = db.getSettings();
        if (s.pinHash && s.pinSalt) {
          setLocked(true);
        }
        syncFromDb(db);
        setReady(true);
      })
      .catch((err) => {
        console.error('Failed to open Thadam SQLite database:', err);
      });
    return () => {
      mounted = false;
    };
  }, [syncFromDb]);

  // Apply light/dark/zen theme to <html>
  useEffect(() => {
    const applyTheme = () => {
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      const isDark = settings.theme === 'dark' || (settings.theme === 'system' && prefersDark);
      document.documentElement.classList.toggle('dark', isDark);
      document.documentElement.classList.toggle('zen', settings.theme === 'zen');
    };
    applyTheme();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', applyTheme);
    return () => mq.removeEventListener('change', applyTheme);
  }, [settings.theme]);

  // Live timer ticker + Idle detection + Break reminder + Auto-lock
  useEffect(() => {
    const bumpActivity = () => {
      const now = Date.now();
      const gapMs = now - lastActivityRef.current;
      // If active timer is running and user was away beyond threshold, trigger Idle Dialog
      if (
        activeTimer &&
        activeTimer.pomodoroPhase === 'work' &&
        !focusOpen &&
        gapMs >= settings.idleThresholdMin * 60_000 &&
        !idleEvent
      ) {
        setIdleEvent({
          idleStartedUtc: lastActivityRef.current,
          idleEndedUtc: now,
          idleSeconds: Math.floor(gapMs / 1000),
          taskId: activeTimer.taskId,
        });
      }
      lastActivityRef.current = now;
    };

    const events = ['pointerdown', 'keydown', 'mousemove', 'touchstart'];
    events.forEach((ev) => window.addEventListener(ev, bumpActivity, {passive: true}));

    const interval = setInterval(() => {
      const now = Date.now();
      if (activeTimer) {
        const secs = Math.max(0, Math.floor((now - activeTimer.startedUtc) / 1000));
        setElapsedSeconds(secs);

        // Break reminder check
        const breakThresholdSec = settings.breakReminderMin * 60;
        if (
          activeTimer.pomodoroPhase === 'work' &&
          secs >= breakThresholdSec &&
          now - breakDismissedAtRef.current > 10 * 60_000
        ) {
          setBreakBannerMinutes(Math.floor(secs / 60));
        }
      } else {
        setElapsedSeconds(0);
      }

      // Auto-lock check
      if (
        settings.pinHash &&
        settings.pinSalt &&
        settings.autoLockMin > 0 &&
        !locked &&
        now - lastActivityRef.current >= settings.autoLockMin * 60_000
      ) {
        setLocked(true);
      }
    }, 1000);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, bumpActivity));
      clearInterval(interval);
    };
  }, [activeTimer, focusOpen, idleEvent, locked, settings.autoLockMin, settings.breakReminderMin, settings.idleThresholdMin, settings.pinHash, settings.pinSalt]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (locked) return;
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isTyping) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        setQuickTaskOpen(true);
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        setQuickMoneyOpen(true);
      } else if (e.key === 'f' || e.key === 'F') {
        if (activeTimer) {
          e.preventDefault();
          setFocusOpen((v) => !v);
        }
      } else if (e.key === ' ') {
        if (activeTimer) {
          e.preventDefault();
          if (dbRef.current) {
            dbRef.current.stopActiveTimer();
            syncFromDb(dbRef.current);
          }
        }
      } else if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
      } else if (e.key === '1') setView('today');
      else if (e.key === '2') setView('planner');
      else if (e.key === '3') setView('tasks');
      else if (e.key === '4') setView('money');
      else if (e.key === '5') setView('reports');
      else if (e.key === '6') setView('settings');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTimer, locked, syncFromDb]);

  const unlockWithPin = useCallback(
    async (pin: string) => {
      if (!settings.pinHash || !settings.pinSalt) return true;
      const ok = await verifyPin(pin, settings.pinHash, settings.pinSalt);
      if (ok) {
        lastActivityRef.current = Date.now();
        setLocked(false);
      }
      return ok;
    },
    [settings.pinHash, settings.pinSalt]
  );

  const lockApp = useCallback(() => {
    if (settings.pinHash && settings.pinSalt) {
      setLocked(true);
    }
  }, [settings.pinHash, settings.pinSalt]);

  const switchProfile = useCallback(
    (profileId: string) => {
      const db = dbRef.current;
      if (!db) return;
      db.updateSettings({activeProfileId: profileId});
      syncFromDb(db);
    },
    [syncFromDb]
  );

  const createProfile = useCallback(
    (name: string, color = '#15803D') => {
      const db = dbRef.current;
      if (!db || !name.trim()) return;
      const p = db.createProfile(name, color);
      db.updateSettings({activeProfileId: p.id});
      syncFromDb(db);
      showNotice(`Switched to profile "${p.name}"`);
    },
    [showNotice, syncFromDb]
  );

  const updateSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      const db = dbRef.current;
      if (!db) return;
      db.updateSettings(patch);
      syncFromDb(db);
    },
    [syncFromDb]
  );

  const setAppPin = useCallback(
    async (pin: string | null) => {
      const db = dbRef.current;
      if (!db) return;
      if (!pin) {
        db.updateSettings({pinHash: null, pinSalt: null});
        setLocked(false);
      } else {
        const {hashB64, saltB64} = await hashPin(pin);
        db.updateSettings({pinHash: hashB64, pinSalt: saltB64});
      }
      syncFromDb(db);
    },
    [syncFromDb]
  );

  const addQuickTask = useCallback(
    (rawInput: string, extra?: Partial<Task>): Task | null => {
      const db = dbRef.current;
      if (!db || !rawInput.trim()) return null;
      const parsed = parseQuickTaskShorthand(rawInput);
      const profileId = settings.activeProfileId;

      let projectId = extra?.projectId ?? null;
      if (!projectId && parsed.projectHint) {
        const existingProj = projects.find((p) => p.name.toLowerCase().includes(parsed.projectHint!.toLowerCase()));
        if (existingProj) {
          projectId = existingProj.id;
        } else {
          const newProj: Project = {
            id: uid('prj'),
            profileId,
            name: parsed.projectHint,
            color: '#15803D',
            archived: false,
          };
          db.upsertProject(newProj);
          projectId = newProj.id;
        }
      }

      const now = Date.now();
      const plannedStart = extra?.plannedStartUtc ?? null;
      const est = extra?.estimateMinutes ?? parsed.estimateMinutes;
      const task: Task = {
        id: uid('tsk'),
        profileId,
        projectId,
        title: parsed.title,
        notes: extra?.notes ?? '',
        priority: extra?.priority ?? parsed.priority,
        status: extra?.status ?? 'todo',
        tags: extra?.tags ?? parsed.tags,
        estimateMinutes: est,
        dueUtc: extra?.dueUtc ?? null,
        originalStartUtc: extra?.originalStartUtc ?? plannedStart,
        plannedStartUtc: plannedStart,
        plannedEndUtc: extra?.plannedEndUtc ?? (plannedStart ? plannedStart + est * 60_000 : null),
        repeatRule: extra?.repeatRule ?? 'none',
        completedUtc: null,
        createdAtUtc: now,
        updatedAtUtc: now,
      };
      db.upsertTask(task);
      syncFromDb(db);
      return task;
    },
    [projects, settings.activeProfileId, syncFromDb]
  );

  const saveTask = useCallback(
    (task: Task) => {
      const db = dbRef.current;
      if (!db) return;
      db.upsertTask({...task, updatedAtUtc: Date.now()});
      syncFromDb(db);
    },
    [syncFromDb]
  );

  const toggleTaskDone = useCallback(
    (taskId: string) => {
      const db = dbRef.current;
      if (!db) return;
      const t = tasks.find((x) => x.id === taskId);
      if (!t) return;
      const prev = {...t};
      const now = Date.now();
      const nextDone = t.status !== 'done';
      if (nextDone && activeTimer?.taskId === taskId) {
        db.stopActiveTimer(now);
      }
      db.upsertTask({
        ...t,
        status: nextDone ? 'done' : 'todo',
        completedUtc: nextDone ? now : null,
        updatedAtUtc: now,
      });

      // Spawn next repeating occurrence when completed
      if (nextDone && t.repeatRule !== 'none') {
        const base = t.plannedStartUtc ?? t.dueUtc ?? now;
        const nextBase = computeNextRepeatUtc(base, t.repeatRule);
        if (nextBase) {
          const durMs = (t.plannedEndUtc && t.plannedStartUtc ? t.plannedEndUtc - t.plannedStartUtc : t.estimateMinutes * 60_000);
          db.upsertTask({
            ...t,
            id: uid('tsk'),
            status: 'todo',
            completedUtc: null,
            originalStartUtc: t.plannedStartUtc ? nextBase : null,
            plannedStartUtc: t.plannedStartUtc ? nextBase : null,
            plannedEndUtc: t.plannedStartUtc ? nextBase + durMs : null,
            dueUtc: t.dueUtc ? computeNextRepeatUtc(t.dueUtc, t.repeatRule) : null,
            createdAtUtc: now,
            updatedAtUtc: now,
          });
        }
      }

      // Run enabled task-done automations
      if (nextDone) {
        for (const rule of automations) {
          if (!rule.enabled || rule.triggerType !== 'task_done_tag') continue;
          const needle = rule.triggerMatch.trim().toLowerCase();
          if (needle && t.tags.some((tg) => tg.toLowerCase() === needle) && rule.actionType === 'create_reminder') {
            db.upsertReminder({
              id: uid('rem'),
              profileId: t.profileId,
              title: rule.actionValue || `Follow up on "${t.title}"`,
              remindAtUtc: now + 3_600_000,
              linkedType: 'task',
              linkedId: t.id,
              dismissed: false,
            });
          }
        }
      }
      syncFromDb(db);
      showNotice(nextDone ? `Completed "${t.title}"` : `Reopened "${t.title}"`, () => {
        db.upsertTask(prev);
        syncFromDb(db);
      });
    },
    [activeTimer?.taskId, automations, showNotice, syncFromDb, tasks]
  );

  const moveTaskSchedule = useCallback(
    (taskId: string, newPlannedStartUtc: number, newPlannedEndUtc?: number | null) => {
      const db = dbRef.current;
      if (!db) return;
      const t = tasks.find((x) => x.id === taskId);
      if (!t) return;
      const prev = {...t};
      const original = t.originalStartUtc ?? t.plannedStartUtc ?? newPlannedStartUtc;
      const durationMs =
        t.plannedEndUtc && t.plannedStartUtc ? t.plannedEndUtc - t.plannedStartUtc : t.estimateMinutes * 60_000;
      db.upsertTask({
        ...t,
        originalStartUtc: original,
        plannedStartUtc: newPlannedStartUtc,
        plannedEndUtc: newPlannedEndUtc !== undefined ? newPlannedEndUtc : newPlannedStartUtc + durationMs,
        updatedAtUtc: Date.now(),
      });
      syncFromDb(db);
      showNotice(`Moved "${t.title}"`, () => {
        db.upsertTask(prev);
        syncFromDb(db);
      });
    },
    [showNotice, syncFromDb, tasks]
  );

  const removeTask = useCallback(
    (taskId: string) => {
      const db = dbRef.current;
      if (!db) return;
      const t = tasks.find((x) => x.id === taskId);
      const subs = subtasks.filter((s) => s.taskId === taskId);
      const logs = timeLogs.filter((l) => l.taskId === taskId);
      db.deleteTask(taskId);
      syncFromDb(db);
      if (t) {
        showNotice(`Deleted "${t.title}"`, () => {
          db.upsertTask(t);
          subs.forEach((s) => db.upsertSubtask(s));
          logs.forEach((l) => db.insertTimeLog(l));
          syncFromDb(db);
        });
      }
    },
    [showNotice, subtasks, syncFromDb, tasks, timeLogs]
  );

  const saveSubtask = useCallback(
    (sub: Subtask) => {
      const db = dbRef.current;
      if (!db) return;
      db.upsertSubtask(sub);
      syncFromDb(db);
    },
    [syncFromDb]
  );

  const removeSubtask = useCallback(
    (id: string) => {
      const db = dbRef.current;
      if (!db) return;
      db.deleteSubtask(id);
      syncFromDb(db);
    },
    [syncFromDb]
  );

  const saveProject = useCallback(
    (project: Project) => {
      const db = dbRef.current;
      if (!db) return;
      db.upsertProject(project);
      syncFromDb(db);
    },
    [syncFromDb]
  );

  const startTimer = useCallback(
    (taskId: string, mode: TimerMode = 'stopwatch') => {
      const db = dbRef.current;
      if (!db) return;
      const now = Date.now();
      db.startSingleTimer(
        {
          profileId: settings.activeProfileId,
          taskId,
          startedUtc: now,
          mode,
          pomodoroPhase: 'work',
          pomodoroMinutes: settings.pomodoroWorkMin,
          breakMinutes: settings.pomodoroBreakMin,
        },
        now
      );
      syncFromDb(db);
    },
    [settings.activeProfileId, settings.pomodoroBreakMin, settings.pomodoroWorkMin, syncFromDb]
  );

  const stopTimer = useCallback(
    (discardSeconds = 0) => {
      const db = dbRef.current;
      if (!db) return;
      const log = db.stopActiveTimer(Date.now(), discardSeconds);
      syncFromDb(db);
      if (log) {
        showNotice(`Logged ${Math.max(1, Math.round(log.durationSeconds / 60))}m to task`);
      }
    },
    [showNotice, syncFromDb]
  );

  const switchPomodoroPhase = useCallback(
    (phase: ActiveTimer['pomodoroPhase']) => {
      const db = dbRef.current;
      if (!db || !activeTimer) return;
      const now = Date.now();
      const taskId = activeTimer.taskId;
      // Log work session before starting break
      db.stopActiveTimer(now);
      db.startSingleTimer(
        {
          ...activeTimer,
          taskId,
          startedUtc: now,
          pomodoroPhase: phase,
        },
        now
      );
      syncFromDb(db);
    },
    [activeTimer, syncFromDb]
  );

  const resolveIdle = useCallback(
    (action: 'keep' | 'discard' | 'split_break') => {
      const db = dbRef.current;
      if (!db || !idleEvent) return;
      if (action === 'discard') {
        db.stopActiveTimer(idleEvent.idleEndedUtc, idleEvent.idleSeconds);
        showNotice('Discarded idle time and paused timer');
      } else if (action === 'split_break') {
        db.stopActiveTimer(idleEvent.idleEndedUtc, idleEvent.idleSeconds);
        // Restart fresh timer from now
        db.startSingleTimer({
          profileId: settings.activeProfileId,
          taskId: idleEvent.taskId,
          startedUtc: Date.now(),
          mode: activeTimer?.mode ?? 'stopwatch',
          pomodoroPhase: 'work',
          pomodoroMinutes: settings.pomodoroWorkMin,
          breakMinutes: settings.pomodoroBreakMin,
        });
        showNotice('Counted away time as break and resumed timer');
      } else {
        showNotice('Kept away time on active task');
      }
      lastActivityRef.current = Date.now();
      setIdleEvent(null);
      syncFromDb(db);
    },
    [activeTimer?.mode, idleEvent, settings.activeProfileId, settings.pomodoroBreakMin, settings.pomodoroWorkMin, showNotice, syncFromDb]
  );

  const dismissBreakBanner = useCallback(() => {
    breakDismissedAtRef.current = Date.now();
    setBreakBannerMinutes(null);
  }, []);

  const saveAccount = useCallback(
    (acc: Account) => {
      const db = dbRef.current;
      if (!db) return;
      db.upsertAccount(acc);
      syncFromDb(db);
    },
    [syncFromDb]
  );

  const removeAccount = useCallback(
    (id: string) => {
      const db = dbRef.current;
      if (!db) return;
      db.deleteAccount(id);
      syncFromDb(db);
    },
    [syncFromDb]
  );

  const saveTransaction = useCallback(
    (tx: Transaction) => {
      const db = dbRef.current;
      if (!db) return;
      let nextTx = {...tx};
      for (const rule of automations) {
        if (!rule.enabled || rule.triggerType !== 'tx_note_match') continue;
        const needle = rule.triggerMatch.trim().toLowerCase();
        if (!needle || !nextTx.note.toLowerCase().includes(needle)) continue;
        if (rule.actionType === 'set_category') {
          const matchedCat = categories.find((c) => c.name.toLowerCase() === rule.actionValue.trim().toLowerCase());
          if (matchedCat) nextTx.categoryId = matchedCat.id;
        } else if (rule.actionType === 'add_tag' && rule.actionValue.trim()) {
          nextTx.tags = Array.from(new Set([...nextTx.tags, rule.actionValue.trim().toLowerCase()]));
        } else if (rule.actionType === 'create_reminder') {
          db.upsertReminder({
            id: uid('rem'),
            profileId: nextTx.profileId,
            title: rule.actionValue || `Review entry: ${nextTx.note}`,
            remindAtUtc: Date.now() + 3_600_000,
            linkedType: 'money',
            linkedId: nextTx.id,
            dismissed: false,
          });
        }
      }
      db.upsertTransaction(nextTx);
      syncFromDb(db);
    },
    [automations, categories, syncFromDb]
  );

  const removeTransaction = useCallback(
    (id: string) => {
      const db = dbRef.current;
      if (!db) return;
      const prev = transactions.find((x) => x.id === id);
      db.deleteTransaction(id, false);
      syncFromDb(db);
      if (prev) {
        showNotice('Deleted money entry', () => {
          db.restoreTransaction(id);
          syncFromDb(db);
        });
      }
    },
    [showNotice, syncFromDb, transactions]
  );

  const restoreTransaction = useCallback(
    (id: string) => {
      const db = dbRef.current;
      if (!db) return;
      db.restoreTransaction(id);
      syncFromDb(db);
      showNotice('Restored money entry');
    },
    [showNotice, syncFromDb]
  );

  const importTransactionsBatch = useCallback(
    (rows: ImportedTransactionCandidate[], accountId: string): number => {
      const db = dbRef.current;
      if (!db || rows.length === 0) return 0;
      const profileId = settings.activeProfileId;
      const now = Date.now();
      const acc = accounts.find((a) => a.id === accountId);
      const currency = acc?.currency ?? settings.defaultCurrency ?? 'INR';
      db.db.run('BEGIN TRANSACTION');
      let added = 0;
      try {
        for (const r of rows) {
          db.upsertTransaction({
            id: uid('tx'),
            profileId,
            type: r.type,
            amountPaise: r.amountPaise,
            accountId,
            toAccountId: null,
            categoryId: r.suggestedCategoryId,
            occurredUtc: r.occurredUtc,
            note: r.note,
            tags: r.tags,
            templateId: null,
            createdAtUtc: now,
            currency,
          });
          added++;
        }
        db.db.run('COMMIT');
      } catch (err) {
        db.db.run('ROLLBACK');
        throw err;
      }
      syncFromDb(db);
      showNotice(`Imported ${added} entries`);
      return added;
    },
    [accounts, settings.activeProfileId, settings.defaultCurrency, showNotice, syncFromDb]
  );

  const saveCategory = useCallback(
    (cat: Category) => {
      const db = dbRef.current;
      if (!db) return;
      db.upsertCategory(cat);
      syncFromDb(db);
    },
    [syncFromDb]
  );

  const saveTemplate = useCallback(
    (tpl: TemplateOrScheduled) => {
      const db = dbRef.current;
      if (!db) return;
      db.upsertTemplate(tpl);
      syncFromDb(db);
    },
    [syncFromDb]
  );

  const removeTemplate = useCallback(
    (id: string) => {
      const db = dbRef.current;
      if (!db) return;
      db.deleteTemplate(id);
      syncFromDb(db);
    },
    [syncFromDb]
  );

  const runTemplateNow = useCallback(
    (tpl: TemplateOrScheduled) => {
      const db = dbRef.current;
      if (!db) return;
      const now = Date.now();
      db.upsertTransaction({
        id: uid('tx'),
        profileId: tpl.profileId,
        type: tpl.type,
        amountPaise: tpl.amountPaise,
        accountId: tpl.accountId,
        toAccountId: tpl.toAccountId,
        categoryId: tpl.categoryId,
        occurredUtc: now,
        note: tpl.note || tpl.title,
        tags: tpl.tags,
        templateId: tpl.id,
        createdAtUtc: now,
      });
      syncFromDb(db);
      showNotice(`Logged "${tpl.title}"`);
    },
    [showNotice, syncFromDb]
  );

  const saveBudget = useCallback(
    (budget: Budget) => {
      const db = dbRef.current;
      if (!db) return;
      db.upsertBudget(budget);
      syncFromDb(db);
    },
    [syncFromDb]
  );

  const removeBudget = useCallback(
    (id: string) => {
      const db = dbRef.current;
      if (!db) return;
      db.deleteBudget(id);
      syncFromDb(db);
    },
    [syncFromDb]
  );

  const saveReminder = useCallback(
    (rem: Reminder) => {
      const db = dbRef.current;
      if (!db) return;
      db.upsertReminder(rem);
      syncFromDb(db);
    },
    [syncFromDb]
  );

  const dismissReminder = useCallback(
    (id: string) => {
      const db = dbRef.current;
      if (!db) return;
      const rem = reminders.find((r) => r.id === id);
      if (rem) {
        db.upsertReminder({...rem, dismissed: true});
        syncFromDb(db);
      }
    },
    [reminders, syncFromDb]
  );

  const saveExchangeRate = useCallback(
    (rate: ExchangeRate) => {
      const db = dbRef.current;
      if (!db) return;
      db.upsertExchangeRate(rate);
      syncFromDb(db);
      showNotice(`Saved rate 1 ${rate.baseCurrency} = ${(rate.rateMicros / 1_000_000).toFixed(4)} ${rate.quoteCurrency}`);
    },
    [showNotice, syncFromDb]
  );

  const saveAutomation = useCallback(
    (rule: AutomationRule) => {
      const db = dbRef.current;
      if (!db) return;
      db.upsertAutomation(rule);
      syncFromDb(db);
    },
    [syncFromDb]
  );

  const removeAutomation = useCallback(
    (id: string) => {
      const db = dbRef.current;
      if (!db) return;
      db.deleteAutomation(id);
      syncFromDb(db);
    },
    [syncFromDb]
  );

  const loadSampleFamilyData = useCallback(() => {
    const db = dbRef.current;
    if (!db) return;
    db.seedSampleFamilyData();
    syncFromDb(db);
    showNotice('Loaded sample family tasks, time logs, and INR accounts');
  }, [showNotice, syncFromDb]);

  const eraseAllData = useCallback(async () => {
    const db = dbRef.current;
    if (!db) return;
    await db.eraseAll();
    setLocked(false);
    setFocusOpen(false);
    setIdleEvent(null);
    syncFromDb(db);
    showNotice('All local data permanently erased');
  }, [showNotice, syncFromDb]);

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === settings.activeProfileId) ?? profiles[0] ?? null,
    [profiles, settings.activeProfileId]
  );

  const t = useCallback((key: string) => tr(settings.locale, key), [settings.locale]);

  const value: ThadamContextValue = useMemo(
    () => ({
      ready,
      db: dbRef.current,
      view,
      setView,
      locked,
      unlockWithPin,
      lockApp,
      profiles,
      activeProfile,
      settings,
      t,
      projects,
      tasks,
      subtasks,
      timeLogs,
      activeTimer,
      elapsedSeconds,
      accounts,
      categories,
      transactions,
      deletedTransactions,
      templates,
      budgets,
      reminders,
      exchangeRates,
      automations,
      focusOpen,
      setFocusOpen,
      eodOpen,
      setEodOpen,
      quickTaskOpen,
      setQuickTaskOpen,
      quickMoneyOpen,
      setQuickMoneyOpen,
      shortcutsOpen,
      setShortcutsOpen,
      idleEvent,
      resolveIdle,
      breakBannerMinutes,
      dismissBreakBanner,
      toast,
      dismissToast,
      showNotice,
      refresh,
      switchProfile,
      createProfile,
      updateSettings,
      setAppPin,
      addQuickTask,
      saveTask,
      toggleTaskDone,
      moveTaskSchedule,
      removeTask,
      saveSubtask,
      removeSubtask,
      saveProject,
      startTimer,
      stopTimer,
      switchPomodoroPhase,
      saveAccount,
      removeAccount,
      saveTransaction,
      removeTransaction,
      restoreTransaction,
      importTransactionsBatch,
      saveCategory,
      saveTemplate,
      removeTemplate,
      runTemplateNow,
      saveBudget,
      removeBudget,
      saveReminder,
      dismissReminder,
      saveExchangeRate,
      saveAutomation,
      removeAutomation,
      loadSampleFamilyData,
      eraseAllData,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      ready,
      tick,
      view,
      locked,
      profiles,
      activeProfile,
      settings,
      t,
      projects,
      tasks,
      subtasks,
      timeLogs,
      activeTimer,
      elapsedSeconds,
      accounts,
      categories,
      transactions,
      deletedTransactions,
      templates,
      budgets,
      reminders,
      exchangeRates,
      automations,
      focusOpen,
      eodOpen,
      quickTaskOpen,
      quickMoneyOpen,
      shortcutsOpen,
      idleEvent,
      breakBannerMinutes,
      toast,
    ]
  );

  return <ThadamContext.Provider value={value}>{children}</ThadamContext.Provider>;
};

export function useThadam(): ThadamContextValue {
  const ctx = useContext(ThadamContext);
  if (!ctx) throw new Error('useThadam must be used inside ThadamProvider');
  return ctx;
}
