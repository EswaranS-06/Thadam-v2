import React, {useMemo} from 'react';
import {ArrowRight, CheckCircle2, X} from 'lucide-react';
import {computeIncomeExpenseSummary, formatMinorCurrency} from '../core/money';
import {formatDurationMinutesHuman, getLocalDayBoundsUtc} from '../core/time';
import {useThadam} from '../state/ThadamContext';

export const EndOfDayModal: React.FC = () => {
  const {eodOpen, setEodOpen, tasks, timeLogs, transactions, exchangeRates, settings, saveTask, showNotice} =
    useThadam();
  const baseCur = (settings.defaultCurrency ?? 'INR').toUpperCase();

  const summary = useMemo(() => {
    const {startUtc, endUtc} = getLocalDayBoundsUtc(Date.now());
    const todayTasks = tasks.filter(
      (t) =>
        (t.plannedStartUtc !== null && t.plannedStartUtc >= startUtc && t.plannedStartUtc <= endUtc) ||
        (t.completedUtc !== null && t.completedUtc >= startUtc && t.completedUtc <= endUtc)
    );
    const doneCount = todayTasks.filter((t) => t.status === 'done').length;
    const unfinished = todayTasks.filter((t) => t.status !== 'done');
    const plannedMin = todayTasks.reduce((acc, t) => acc + t.estimateMinutes, 0);
    const todayLogs = timeLogs.filter((l) => l.startedUtc >= startUtc && l.startedUtc <= endUtc);
    const actualMin = Math.round(todayLogs.reduce((acc, l) => acc + l.durationSeconds, 0) / 60);
    const todayTx = transactions.filter((tx) => tx.occurredUtc >= startUtc && tx.occurredUtc <= endUtc);
    const money = computeIncomeExpenseSummary(todayTx, {baseCurrency: baseCur, rates: exchangeRates});

    return {todayTasks, doneCount, unfinished, plannedMin, actualMin, money};
  }, [baseCur, exchangeRates, tasks, timeLogs, transactions]);

  if (!eodOpen) return null;

  const moveUnfinishedToTomorrow = () => {
    const dayMs = 24 * 60 * 60 * 1000;
    for (const t of summary.unfinished) {
      const nextStart = t.plannedStartUtc ? t.plannedStartUtc + dayMs : null;
      const nextEnd = t.plannedEndUtc ? t.plannedEndUtc + dayMs : null;
      saveTask({
        ...t,
        originalStartUtc: nextStart,
        plannedStartUtc: nextStart,
        plannedEndUtc: nextEnd,
      });
    }
    showNotice(`Moved ${summary.unfinished.length} task(s) to tomorrow`);
    setEodOpen(false);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-4">
      <div className="w-full md:max-w-xl surface-card rounded-t-2xl md:rounded-2xl p-6 max-h-[90vh] overflow-y-auto space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">End-of-Day Review</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">Compare what you planned today with what happened</p>
          </div>
          <button
            type="button"
            onClick={() => setEodOpen(false)}
            aria-label="Close"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-3 border-y border-[var(--border-hairline)] py-3">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Tasks Done</div>
            <div className="mt-1 font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-slate-100">
              {summary.doneCount} / {summary.todayTasks.length}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Tracked vs Planned</div>
            <div className="mt-1 font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-slate-100">
              {formatDurationMinutesHuman(summary.actualMin)}
              <span className="text-xs font-normal text-slate-500"> / {formatDurationMinutesHuman(summary.plannedMin)}</span>
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Today Spent</div>
            <div className="mt-1 font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-slate-100">
              {formatMinorCurrency(summary.money.expensePaise, baseCur)}
            </div>
          </div>
        </div>

        {summary.unfinished.length > 0 ? (
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Unfinished items ({summary.unfinished.length})
            </div>
            <div className="divide-y divide-[var(--border-hairline)]">
              {summary.unfinished.map((t) => (
                <div key={t.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                  <span className="truncate text-slate-800 dark:text-slate-200">{t.title}</span>
                  <span className="font-mono tabular-nums text-xs text-slate-500 shrink-0">{t.estimateMinutes}m</span>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={moveUnfinishedToTomorrow}
              className="w-full h-10 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-medium flex items-center justify-center gap-2"
            >
              <span>Roll Unfinished Tasks to Tomorrow</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 flex items-center gap-3 text-sm text-emerald-900 dark:text-emerald-200">
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            <span>Everything planned for today is wrapped up.</span>
          </div>
        )}
      </div>
    </div>
  );
};
