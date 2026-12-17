import React, {useMemo, useState} from 'react';
import {
  Bell,
  Check,
  Clock,
  IndianRupee,
  Play,
  Plus,
  Sparkles,
  Square,
  Sunset,
  Timer,
  X,
} from 'lucide-react';
import {uid} from '../core/db';
import {
  computeAccountBalancePaise,
  computeIncomeExpenseSummary,
  convertMinorCurrency,
  formatMinorCurrency,
} from '../core/money';
import {
  evaluateMovedAndLateness,
  formatDateShort,
  formatDurationMinutesHuman,
  formatTimeShort,
  getDaysInMonth,
  getLocalDateParts,
  getLocalDayBoundsUtc,
  getLocalMonthBoundsUtc,
} from '../core/time';
import {useThadam} from '../state/ThadamContext';

export const TodayView: React.FC = () => {
  const {
    activeProfile,
    projects,
    tasks,
    timeLogs,
    activeTimer,
    accounts,
    categories,
    transactions,
    budgets,
    reminders,
    exchangeRates,
    settings,
    t,
    setView,
    setQuickTaskOpen,
    setQuickMoneyOpen,
    setEodOpen,
    toggleTaskDone,
    startTimer,
    stopTimer,
    saveReminder,
    dismissReminder,
    loadSampleFamilyData,
  } = useThadam();

  const [newRemTitle, setNewRemTitle] = useState('');
  const [newRemTime, setNewRemTime] = useState('18:00');
  const [showRemForm, setShowRemForm] = useState(false);

  const now = Date.now();
  const baseCur = (settings.defaultCurrency ?? 'INR').toUpperCase();
  const isEmpty = tasks.length === 0 && accounts.length === 0 && transactions.length === 0;

  const stats = useMemo(() => {
    const dayBounds = getLocalDayBoundsUtc(now);
    const monthBounds = getLocalMonthBoundsUtc(now);
    const dateParts = getLocalDateParts(now);
    const daysRemaining = Math.max(1, getDaysInMonth(dateParts.year, dateParts.month) - dateParts.day + 1);

    const todayTasks = tasks.filter(
      (tk) =>
        (tk.plannedStartUtc !== null && tk.plannedStartUtc >= dayBounds.startUtc && tk.plannedStartUtc <= dayBounds.endUtc) ||
        (tk.dueUtc !== null && tk.dueUtc >= dayBounds.startUtc && tk.dueUtc <= dayBounds.endUtc) ||
        (tk.status !== 'done' && tk.plannedStartUtc === null)
    );
    const scheduledToday = tasks
      .filter((tk) => tk.plannedStartUtc !== null && tk.plannedStartUtc >= dayBounds.startUtc && tk.plannedStartUtc <= dayBounds.endUtc)
      .sort((a, b) => (a.plannedStartUtc ?? 0) - (b.plannedStartUtc ?? 0));

    const plannedMin = scheduledToday.reduce((sum, tk) => sum + tk.estimateMinutes, 0);
    const todayLogs = timeLogs.filter((l) => l.startedUtc >= dayBounds.startUtc && l.startedUtc <= dayBounds.endUtc);
    const trackedMin = Math.round(todayLogs.reduce((sum, l) => sum + l.durationSeconds, 0) / 60);

    const firstLogByTask = new Map<string, number>();
    for (const l of timeLogs) {
      const prev = firstLogByTask.get(l.taskId);
      if (prev === undefined || l.startedUtc < prev) firstLogByTask.set(l.taskId, l.startedUtc);
    }

    let onTimeCount = 0;
    let movedCount = 0;
    let lateCount = 0;
    for (const tk of scheduledToday) {
      const actual = firstLogByTask.get(tk.id) ?? null;
      const v = evaluateMovedAndLateness(tk.originalStartUtc, tk.plannedStartUtc, actual);
      if (v.movedMinutes !== 0) movedCount++;
      if (v.status === 'on_time' || v.status === 'early') onTimeCount++;
      else if (v.status === 'late') lateCount++;
    }

    const todayTxs = transactions.filter((tx) => tx.occurredUtc >= dayBounds.startUtc && tx.occurredUtc <= dayBounds.endUtc);
    const todaySummary = computeIncomeExpenseSummary(todayTxs, {baseCurrency: baseCur, rates: exchangeRates});

    const monthTxs = transactions.filter(
      (tx) => tx.occurredUtc >= monthBounds.startUtc && tx.occurredUtc <= monthBounds.endUtc
    );
    const monthSummary = computeIncomeExpenseSummary(monthTxs, {baseCurrency: baseCur, rates: exchangeRates});

    // Multi-currency Net Worth honoring includeInOverview and liability sign
    let totalAssetsMinor = 0;
    let totalLiabilitiesMinor = 0;
    for (const a of accounts) {
      if (a.archived || a.includeInOverview === false) continue;
      const bal = computeAccountBalancePaise(a.openingBalancePaise, transactions, a.id);
      const inBase = convertMinorCurrency(bal, a.currency, baseCur, exchangeRates);
      if (a.kind === 'card' || a.kind === 'debt') {
        totalLiabilitiesMinor += Math.max(0, -inBase);
        if (inBase > 0) totalAssetsMinor += inBase;
      } else {
        totalAssetsMinor += inBase;
      }
    }
    const netWorthMinor = totalAssetsMinor - totalLiabilitiesMinor;

    // Project time value (billable / value tracked this month)
    const projMap = new Map(projects.map((p) => [p.id, p]));
    const taskMap = new Map(tasks.map((tk) => [tk.id, tk]));
    let timeValueMinor = 0;
    for (const l of timeLogs) {
      if (l.startedUtc < monthBounds.startUtc || l.startedUtc > monthBounds.endUtc) continue;
      const tk = taskMap.get(l.taskId);
      const pr = tk?.projectId ? projMap.get(tk.projectId) : null;
      if (pr?.hourlyRatePaise && pr.hourlyRatePaise > 0) {
        timeValueMinor += Math.round((l.durationSeconds * pr.hourlyRatePaise) / 3600);
      }
    }

    return {
      todayTasks,
      scheduledToday,
      plannedMin,
      trackedMin,
      firstLogByTask,
      onTimeCount,
      movedCount,
      lateCount,
      todaySummary,
      monthSummary,
      netWorthMinor,
      monthTxs,
      daysRemaining,
      timeValueMinor,
    };
  }, [accounts, baseCur, exchangeRates, now, projects, tasks, timeLogs, transactions]);

  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const accMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const activeReminders = reminders.filter((r) => !r.dismissed);

  const handleAddReminder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRemTitle.trim()) return;
    const [hh, mm] = newRemTime.split(':').map((n) => Number.parseInt(n, 10));
    const d = new Date();
    d.setHours(hh || 18, mm || 0, 0, 0);
    saveReminder({
      id: uid('rem'),
      profileId: settings.activeProfileId,
      title: newRemTitle.trim(),
      remindAtUtc: d.getTime(),
      linkedType: 'general',
      linkedId: null,
      dismissed: false,
    });
    setNewRemTitle('');
    setShowRemForm(false);
  };

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">
            {t('nav.today')} · {activeProfile?.name}
          </h1>
          <p className="text-sm text-[#525B66] dark:text-slate-400 font-mono tabular-nums">{formatDateShort(now)}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowRemForm((v) => !v)}
            className="h-9 px-3 rounded-lg surface-card text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-[#EFEFE9] dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap"
          >
            <Bell className="w-3.5 h-3.5" />
            <span>{t('action.reminder')}</span>
          </button>
          <button
            type="button"
            onClick={() => setEodOpen(true)}
            className="h-9 px-3 rounded-lg surface-card text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-[#EFEFE9] dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap"
          >
            <Sunset className="w-3.5 h-3.5" />
            <span>{t('action.endOfDay')}</span>
          </button>
        </div>
      </div>

      {/* Inline Reminder Creator */}
      {showRemForm && (
        <form
          onSubmit={handleAddReminder}
          className="p-4 rounded-xl surface-card flex flex-col sm:flex-row gap-3 items-stretch sm:items-end"
        >
          <div className="flex-1">
            <label htmlFor="rem-title" className="block text-xs font-medium text-[#525B66] mb-1">
              Reminder
            </label>
            <input
              id="rem-title"
              type="text"
              required
              value={newRemTitle}
              onChange={(e) => setNewRemTitle(e.target.value)}
              placeholder="e.g. Pay broadband bill or call clinic at 5 PM"
              className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>
          <div className="w-full sm:w-32">
            <label htmlFor="rem-time" className="block text-xs font-medium text-[#525B66] mb-1">
              Time
            </label>
            <input
              id="rem-time"
              type="time"
              value={newRemTime}
              onChange={(e) => setNewRemTime(e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
            />
          </div>
          <button
            type="submit"
            className="h-9 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold whitespace-nowrap"
          >
            Save
          </button>
        </form>
      )}

      {/* Active Reminders Strip */}
      {activeReminders.length > 0 && (
        <div className="divide-y divide-[#E5E5E0] dark:divide-[#1F2937] rounded-xl surface-card">
          {activeReminders.map((rem) => (
            <div key={rem.id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-sm">
              <div className="flex items-center gap-2.5 min-w-0">
                <Bell className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span className="font-mono text-xs text-[#525B66] shrink-0">{formatTimeShort(rem.remindAtUtc)}</span>
                <span className="truncate">{rem.title}</span>
              </div>
              <button
                type="button"
                onClick={() => dismissReminder(rem.id)}
                aria-label="Dismiss reminder"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Empty Workspace Onboarding Card */}
      {isEmpty && (
        <section className="rounded-2xl surface-card p-6 md:p-8">
          <div className="max-w-2xl space-y-4">
            <h2 className="font-display text-xl font-bold text-balance">{t('empty.workspaceTitle')}</h2>
            <p className="text-sm text-[#525B66] dark:text-slate-400 leading-relaxed">{t('empty.workspaceHint')}</p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => setQuickTaskOpen(true)}
                className="h-10 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold flex items-center gap-2 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>Add First Task</span>
              </button>
              <button
                type="button"
                onClick={() => setQuickMoneyOpen(true)}
                className="h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-[#EFEFE9] dark:hover:bg-slate-800 text-sm font-medium flex items-center gap-2 whitespace-nowrap"
              >
                <IndianRupee className="w-4 h-4" />
                <span>Log First Entry</span>
              </button>
              <button
                type="button"
                onClick={loadSampleFamilyData}
                className="h-10 px-4 rounded-lg border border-emerald-700/30 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-950/30 hover:bg-emerald-100/70 dark:hover:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 text-sm font-medium flex items-center gap-2 whitespace-nowrap"
              >
                <Sparkles className="w-4 h-4" />
                <span>Load Sample Family Data</span>
              </button>
            </div>
          </div>
        </section>
      )}

      {/* 4-Column KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
        <div className="p-4 rounded-xl surface-card">
          <div className="text-xs font-medium text-[#525B66] dark:text-slate-400">{t('kpi.tracked')}</div>
          <div className="mt-1.5 font-mono tabular-nums text-xl font-bold">
            {formatDurationMinutesHuman(stats.trackedMin)}
            <span className="text-xs font-normal text-[#525B66]"> / {formatDurationMinutesHuman(stats.plannedMin)}</span>
          </div>
          <div className="mt-1 text-xs text-[#525B66] dark:text-slate-400 zen-hide">
            {stats.scheduledToday.length} blocks
            {stats.timeValueMinor > 0 ? ` · Value ${formatMinorCurrency(stats.timeValueMinor, baseCur)}` : ''}
          </div>
        </div>

        <div className="p-4 rounded-xl surface-card zen-hide">
          <div className="text-xs font-medium text-[#525B66] dark:text-slate-400">{t('kpi.schedule')}</div>
          <div className="mt-1.5 font-mono tabular-nums text-xl font-bold">{stats.onTimeCount} On time</div>
          <div className="mt-1 text-xs text-[#525B66] dark:text-slate-400">
            {stats.movedCount} moved · {stats.lateCount} late
          </div>
        </div>

        <div className="p-4 rounded-xl surface-card">
          <div className="text-xs font-medium text-[#525B66] dark:text-slate-400">{t('kpi.todaySpent')}</div>
          <div className="mt-1.5 font-mono tabular-nums text-xl font-bold">
            {formatMinorCurrency(stats.todaySummary.expensePaise, baseCur)}
          </div>
          <div className="mt-1 text-xs text-[#525B66] dark:text-slate-400 tabular-nums zen-hide">
            Month net: {formatMinorCurrency(stats.monthSummary.netPaise, baseCur, {showPlus: true})}
          </div>
        </div>

        <div className="p-4 rounded-xl surface-card">
          <div className="text-xs font-medium text-[#525B66] dark:text-slate-400">{t('kpi.balances')}</div>
          <div className="mt-1.5 font-mono tabular-nums text-xl font-bold">
            {formatMinorCurrency(stats.netWorthMinor, baseCur)}
          </div>
          <div className="mt-1 text-xs text-[#525B66] dark:text-slate-400 zen-hide">
            {accounts.filter((a) => !a.archived).length} active accounts
          </div>
        </div>
      </section>

      {/* Main Two-Column Content */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Today's Schedule & Tasks (7 cols) */}
        <section className="lg:col-span-7 surface-card rounded-xl overflow-hidden">
          <div className="px-4 py-3.5 border-b border-[#E5E5E0] dark:border-[#1F2937] flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold">{t('today.planTitle')}</h2>
            <button
              type="button"
              onClick={() => setView('planner')}
              className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap"
            >
              Open Planner
            </button>
          </div>

          {stats.todayTasks.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <p className="text-sm text-[#525B66] dark:text-slate-400">No tasks planned for today yet.</p>
              <button
                type="button"
                onClick={() => setQuickTaskOpen(true)}
                className="h-9 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
              >
                Plan a Task
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[#E5E5E0] dark:divide-[#1F2937]">
              {stats.todayTasks.slice(0, 10).map((task) => {
                const isRunning = activeTimer?.taskId === task.id;
                const actualStart = stats.firstLogByTask.get(task.id) ?? null;
                const verdict = evaluateMovedAndLateness(task.originalStartUtc, task.plannedStartUtc, actualStart);

                return (
                  <div
                    key={task.id}
                    className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#F6F6F3]/70 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => toggleTaskDone(task.id)}
                        aria-label={task.status === 'done' ? 'Mark as not done' : 'Mark as done'}
                        className={`mt-0.5 w-6 h-6 rounded border flex items-center justify-center shrink-0 transition-colors ${
                          task.status === 'done'
                            ? 'bg-emerald-700 border-emerald-700 text-white'
                            : 'border-slate-300 dark:border-slate-600 hover:border-emerald-700'
                        }`}
                      >
                        {task.status === 'done' && <Check className="w-3.5 h-3.5" />}
                      </button>

                      <div className="min-w-0">
                        <div
                          className={`text-sm font-medium truncate ${
                            task.status === 'done' ? 'line-through text-slate-400 dark:text-slate-500' : ''
                          }`}
                        >
                          {task.title}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#525B66] dark:text-slate-400">
                          {task.plannedStartUtc !== null && (
                            <span className="font-mono tabular-nums">{formatTimeShort(task.plannedStartUtc)}</span>
                          )}
                          <span>~{task.estimateMinutes}m</span>
                          {task.plannedStartUtc !== null && actualStart !== null && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span
                                className={
                                  verdict.status === 'late'
                                    ? 'text-red-600 dark:text-red-400 font-medium'
                                    : 'text-emerald-700 dark:text-emerald-400 font-medium'
                                }
                              >
                                {verdict.statusLabel}
                              </span>
                            </>
                          )}
                          {verdict.movedLabel && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-amber-700 dark:text-amber-400">{verdict.movedLabel}</span>
                            </>
                          )}
                          {task.tags.length > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{task.tags.map((tg) => `@${tg}`).join(' ')}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {isRunning ? (
                        <button
                          type="button"
                          onClick={() => stopTimer()}
                          className="h-9 px-3 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-medium flex items-center gap-1"
                        >
                          <Square className="w-3 h-3 fill-current" />
                          <span>Stop</span>
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => startTimer(task.id, 'stopwatch')}
                            title="Start timer"
                            aria-label={`Start timer for ${task.title}`}
                            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-[#E5E5E0] dark:border-slate-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-slate-700 dark:text-slate-300 hover:text-emerald-700"
                          >
                            <Play className="w-3.5 h-3.5 fill-current" />
                          </button>
                          <button
                            type="button"
                            onClick={() => startTimer(task.id, 'pomodoro')}
                            title="Start Pomodoro"
                            aria-label={`Start Pomodoro for ${task.title}`}
                            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-[#E5E5E0] dark:border-slate-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-slate-700 dark:text-slate-300 hover:text-emerald-700"
                          >
                            <Timer className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Right: Money Activity & Budgets (5 cols) */}
        <section className="lg:col-span-5 space-y-5">
          <div className="surface-card rounded-xl overflow-hidden">
            <div className="px-4 py-3.5 border-b border-[#E5E5E0] dark:border-[#1F2937] flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold">{t('today.recentMoney')}</h2>
              <button
                type="button"
                onClick={() => setView('money')}
                className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap"
              >
                All Transactions
              </button>
            </div>

            {transactions.length === 0 ? (
              <div className="p-6 text-center space-y-2.5">
                <p className="text-sm text-[#525B66] dark:text-slate-400">No money entries logged yet.</p>
                <button
                  type="button"
                  onClick={() => setQuickMoneyOpen(true)}
                  className="h-9 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
                >
                  Log Expense or Income
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[#E5E5E0] dark:divide-[#1F2937]">
                {transactions.slice(0, 6).map((tx) => {
                  const cat = tx.categoryId ? catMap.get(tx.categoryId) : null;
                  const acc = accMap.get(tx.accountId);
                  const toAcc = tx.toAccountId ? accMap.get(tx.toAccountId) : null;
                  const cur = tx.currency ?? acc?.currency ?? baseCur;
                  return (
                    <div key={tx.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-medium truncate">{tx.note || cat?.name || tx.type}</div>
                        <div className="text-xs text-[#525B66] dark:text-slate-400 truncate">
                          {tx.type === 'transfer' && toAcc
                            ? `${acc?.name ?? ''} → ${toAcc.name}`
                            : `${cat?.name ?? 'Adjustment'} · ${acc?.name ?? ''}`}{' '}
                          · {formatTimeShort(tx.occurredUtc)}
                        </div>
                      </div>
                      <div
                        className={`font-mono tabular-nums text-sm font-semibold shrink-0 ${
                          tx.type === 'income'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : tx.type === 'expense'
                              ? ''
                              : 'text-[#525B66] dark:text-slate-400'
                        }`}
                      >
                        {tx.type === 'income' ? '+' : tx.type === 'expense' ? '-' : ''}
                        {formatMinorCurrency(Math.abs(tx.amountPaise), cur)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {budgets.length > 0 && (
            <div className="surface-card rounded-xl p-4 space-y-3 zen-hide">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold">Monthly Budgets</h2>
                <Clock className="w-4 h-4 text-slate-400" />
              </div>
              <div className="space-y-3">
                {budgets.map((b) => {
                  const cat = b.categoryId ? catMap.get(b.categoryId) : null;
                  const childIds = new Set(
                    categories.filter((c) => c.id === b.categoryId || c.parentId === b.categoryId).map((c) => c.id)
                  );
                  const spentPaise = stats.monthTxs
                    .filter((tx) => tx.type === 'expense' && (!b.categoryId || (tx.categoryId && childIds.has(tx.categoryId))))
                    .reduce((sum, tx) => sum + convertMinorCurrency(tx.amountPaise, tx.currency ?? baseCur, baseCur, exchangeRates), 0);
                  const pct = b.limitPaise > 0 ? Math.min(100, Math.round((spentPaise / b.limitPaise) * 100)) : 0;
                  const over = spentPaise > b.limitPaise;
                  const safePerDay = Math.max(0, Math.round((b.limitPaise - spentPaise) / stats.daysRemaining));

                  return (
                    <div key={b.id} className="space-y-1">
                      <div className="flex items-center justify-between text-xs gap-2">
                        <span className="font-medium truncate">{cat?.name ?? 'All Expenses'}</span>
                        <span className="font-mono tabular-nums text-[#525B66] dark:text-slate-400 shrink-0">
                          {formatMinorCurrency(spentPaise, baseCur)} / {formatMinorCurrency(b.limitPaise, baseCur)}
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-[#EFEFE9] dark:bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            over ? 'bg-red-600' : pct >= 80 ? 'bg-amber-500' : 'bg-emerald-700 dark:bg-emerald-500'
                          }`}
                          style={{width: `${pct}%`}}
                        />
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-[#525B66] dark:text-slate-400">
                        {over
                          ? `Over by ${formatMinorCurrency(spentPaise - b.limitPaise, baseCur)}`
                          : `Safe to spend/day: ${formatMinorCurrency(safePerDay, baseCur)}`}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
