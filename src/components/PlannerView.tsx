import React, {useMemo, useState} from 'react';
import {ChevronLeft, ChevronRight, MoveRight, Play, Square} from 'lucide-react';
import {formatMinorCurrency} from '../core/money';
import {
  evaluateMovedAndLateness,
  formatDateShort,
  formatDurationMinutesHuman,
  formatTimeShort,
  getLocalDateParts,
  getLocalDayBoundsUtc,
  localDateTimeToUtcMs,
} from '../core/time';
import {useThadam} from '../state/ThadamContext';

const HOURS = Array.from({length: 17}, (_, i) => i + 6); // 6 AM .. 10 PM

export const PlannerView: React.FC = () => {
  const {
    tasks,
    timeLogs,
    transactions,
    activeTimer,
    settings,
    moveTaskSchedule,
    startTimer,
    stopTimer,
    toggleTaskDone,
  } = useThadam();

  const baseCur = (settings.defaultCurrency ?? 'INR').toUpperCase();
  const [mode, setMode] = useState<'day' | 'week'>('day');
  const [dayOffset, setDayOffset] = useState(0);
  const [draggingTaskId, setDraggingTaskId] = useState<string | null>(null);

  const selectedDateUtc = useMemo(() => {
    const base = new Date();
    base.setDate(base.getDate() + dayOffset);
    return base.getTime();
  }, [dayOffset]);

  const dayBounds = useMemo(() => getLocalDayBoundsUtc(selectedDateUtc), [selectedDateUtc]);
  const dayParts = useMemo(() => getLocalDateParts(selectedDateUtc), [selectedDateUtc]);

  const firstLogByTask = useMemo(() => {
    const map = new Map<string, number>();
    for (const l of timeLogs) {
      const prev = map.get(l.taskId);
      if (prev === undefined || l.startedUtc < prev) map.set(l.taskId, l.startedUtc);
    }
    return map;
  }, [timeLogs]);

  const dayTasks = useMemo(
    () =>
      tasks
        .filter(
          (t) =>
            t.plannedStartUtc !== null &&
            t.plannedStartUtc >= dayBounds.startUtc &&
            t.plannedStartUtc <= dayBounds.endUtc
        )
        .sort((a, b) => (a.plannedStartUtc ?? 0) - (b.plannedStartUtc ?? 0)),
    [dayBounds.endUtc, dayBounds.startUtc, tasks]
  );

  const unscheduledTasks = useMemo(
    () => tasks.filter((t) => t.status !== 'done' && t.plannedStartUtc === null),
    [tasks]
  );

  const plannedMinutesToday = dayTasks.reduce((s, t) => s + t.estimateMinutes, 0);
  const workdayCapacityMin = 8 * 60;
  const capacityPct = Math.min(100, Math.round((plannedMinutesToday / workdayCapacityMin) * 100));

  const scheduleTaskAtHour = (taskId: string, hour: number) => {
    const targetUtc = localDateTimeToUtcMs({
      year: dayParts.year,
      month: dayParts.month,
      day: dayParts.day,
      hour,
      minute: 0,
      second: 0,
    });
    moveTaskSchedule(taskId, targetUtc);
  };

  const nudgeTask = (taskId: string, currentStartUtc: number, deltaMinutes: number) => {
    moveTaskSchedule(taskId, currentStartUtc + deltaMinutes * 60_000);
  };

  const weekDays = useMemo(() => {
    return Array.from({length: 7}, (_, idx) => {
      const d = new Date(selectedDateUtc);
      d.setDate(d.getDate() - d.getDay() + idx);
      const bounds = getLocalDayBoundsUtc(d.getTime());
      const items = tasks
        .filter((t) => t.plannedStartUtc !== null && t.plannedStartUtc >= bounds.startUtc && t.plannedStartUtc <= bounds.endUtc)
        .sort((a, b) => (a.plannedStartUtc ?? 0) - (b.plannedStartUtc ?? 0));
      const spentPaise = transactions
        .filter((tx) => tx.type === 'expense' && tx.occurredUtc >= bounds.startUtc && tx.occurredUtc <= bounds.endUtc)
        .reduce((s, tx) => s + tx.amountPaise, 0);
      return {
        dateUtc: d.getTime(),
        label: new Intl.DateTimeFormat('en-IN', {weekday: 'short', day: 'numeric', month: 'short'}).format(d),
        items,
        totalMin: items.reduce((s, t) => s + t.estimateMinutes, 0),
        spentPaise,
      };
    });
  }, [selectedDateUtc, tasks, transactions]);

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setDayOffset((d) => d - (mode === 'week' ? 7 : 1))}
            aria-label="Previous"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg surface-card hover:bg-[#EFEFE9] dark:hover:bg-slate-800"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setDayOffset(0)}
            className="h-10 px-3.5 rounded-lg surface-card text-xs font-medium hover:bg-[#EFEFE9] dark:hover:bg-slate-800 whitespace-nowrap"
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => setDayOffset((d) => d + (mode === 'week' ? 7 : 1))}
            aria-label="Next"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg surface-card hover:bg-[#EFEFE9] dark:hover:bg-slate-800"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <span className="ml-1 font-display text-base font-semibold">{formatDateShort(selectedDateUtc)}</span>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#EFEFE9] dark:bg-slate-800 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setMode('day')}
            className={`min-h-[34px] px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              mode === 'day' ? 'bg-white dark:bg-slate-900 shadow-xs' : 'text-[#525B66] dark:text-slate-400'
            }`}
          >
            Day Timeline
          </button>
          <button
            type="button"
            onClick={() => setMode('week')}
            className={`min-h-[34px] px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              mode === 'week' ? 'bg-white dark:bg-slate-900 shadow-xs' : 'text-[#525B66] dark:text-slate-400'
            }`}
          >
            Week Schedule
          </button>
        </div>
      </div>

      {mode === 'day' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Day Timeline */}
          <div className="lg:col-span-8 surface-card rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E5E5E0] dark:border-[#1F2937] flex items-center justify-between gap-4">
              <div className="text-xs text-[#525B66] dark:text-slate-400">
                Planned load:{' '}
                <span className="font-mono font-semibold tabular-nums text-[#14181F] dark:text-slate-100">
                  {formatDurationMinutesHuman(plannedMinutesToday)}
                </span>{' '}
                / 8h capacity
              </div>
              <div className="w-32 h-2 rounded-full bg-[#EFEFE9] dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full ${
                    plannedMinutesToday > workdayCapacityMin ? 'bg-amber-500' : 'bg-emerald-700 dark:bg-emerald-500'
                  }`}
                  style={{width: `${capacityPct}%`}}
                />
              </div>
            </div>

            <div className="divide-y divide-[#E5E5E0] dark:divide-[#1F2937]">
              {HOURS.map((hr) => {
                const slotTasks = dayTasks.filter((t) => getLocalDateParts(t.plannedStartUtc!).hour === hr);
                const label = hr === 12 ? '12 PM' : hr > 12 ? `${hr - 12} PM` : `${hr} AM`;

                return (
                  <div
                    key={hr}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (draggingTaskId) {
                        scheduleTaskAtHour(draggingTaskId, hr);
                        setDraggingTaskId(null);
                      }
                    }}
                    className="flex items-stretch min-h-[60px] hover:bg-[#F6F6F3]/70 dark:hover:bg-slate-800/30 transition-colors"
                  >
                    <div className="w-16 sm:w-20 px-3 py-3 text-right font-mono text-xs text-slate-400 border-r border-[#E5E5E0] dark:border-[#1F2937] shrink-0">
                      {label}
                    </div>
                    <div className="flex-1 p-2 space-y-2">
                      {slotTasks.map((t) => {
                        const actual = firstLogByTask.get(t.id) ?? null;
                        const verdict = evaluateMovedAndLateness(t.originalStartUtc, t.plannedStartUtc, actual);
                        const isRunning = activeTimer?.taskId === t.id;

                        return (
                          <div
                            key={t.id}
                            draggable
                            onDragStart={() => setDraggingTaskId(t.id)}
                            className="p-2.5 rounded-lg bg-[#F6F6F3] dark:bg-slate-800/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-grab active:cursor-grabbing"
                          >
                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={() => toggleTaskDone(t.id)}
                                className={`text-sm font-medium text-left truncate ${
                                  t.status === 'done' ? 'line-through text-slate-400' : ''
                                }`}
                              >
                                {t.title}
                              </button>
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-[#525B66] dark:text-slate-400">
                                <span className="font-mono tabular-nums">{formatTimeShort(t.plannedStartUtc!)}</span>
                                <span>~{t.estimateMinutes}m</span>
                                {actual !== null && (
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
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => nudgeTask(t.id, t.plannedStartUtc!, -15)}
                                title="Move 15 min earlier"
                                className="min-h-[36px] px-2.5 rounded bg-white dark:bg-slate-900 border border-[#E5E5E0] dark:border-slate-700 text-xs font-mono hover:bg-slate-100"
                              >
                                -15m
                              </button>
                              <button
                                type="button"
                                onClick={() => nudgeTask(t.id, t.plannedStartUtc!, 15)}
                                title="Move 15 min later"
                                className="min-h-[36px] px-2.5 rounded bg-white dark:bg-slate-900 border border-[#E5E5E0] dark:border-slate-700 text-xs font-mono hover:bg-slate-100"
                              >
                                +15m
                              </button>
                              {isRunning ? (
                                <button
                                  type="button"
                                  onClick={() => stopTimer()}
                                  aria-label="Stop timer"
                                  className="min-h-[36px] min-w-[36px] px-2.5 rounded bg-red-600 text-white text-xs font-medium flex items-center justify-center"
                                >
                                  <Square className="w-3.5 h-3.5 fill-current" />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => startTimer(t.id)}
                                  aria-label={`Start timer for ${t.title}`}
                                  className="min-h-[36px] min-w-[36px] px-2.5 rounded bg-emerald-700 text-white text-xs font-medium flex items-center justify-center"
                                >
                                  <Play className="w-3.5 h-3.5 fill-current" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Unscheduled Queue */}
          <aside className="lg:col-span-4 surface-card rounded-xl overflow-hidden h-fit">
            <div className="p-4 border-b border-[#E5E5E0] dark:border-[#1F2937]">
              <h2 className="font-display text-base font-semibold">Unscheduled Tasks</h2>
              <p className="text-xs text-[#525B66] dark:text-slate-400">Drag onto a time slot or tap Plan</p>
            </div>

            {unscheduledTasks.length === 0 ? (
              <p className="text-xs text-[#525B66] py-6 text-center">All active tasks are scheduled.</p>
            ) : (
              <div className="divide-y divide-[#E5E5E0] dark:divide-[#1F2937]">
                {unscheduledTasks.map((t) => (
                  <div
                    key={t.id}
                    draggable
                    onDragStart={() => setDraggingTaskId(t.id)}
                    className="p-3.5 hover:bg-[#F6F6F3] dark:hover:bg-slate-800/50 flex items-center justify-between gap-2 cursor-grab"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium truncate">{t.title}</div>
                      <div className="text-xs text-[#525B66] font-mono">
                        ~{t.estimateMinutes}m · {t.priority}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => scheduleTaskAtHour(t.id, 9)}
                      title="Schedule at 9:00 AM"
                      className="min-h-[36px] px-2.5 rounded-md border border-[#E5E5E0] dark:border-slate-700 text-xs font-medium text-emerald-700 dark:text-emerald-400 flex items-center gap-1 shrink-0"
                    >
                      <span>Plan</span>
                      <MoveRight className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </aside>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-7 gap-3">
          {weekDays.map((wd) => (
            <div key={wd.label} className="surface-card rounded-xl p-3 flex flex-col justify-between min-h-[220px]">
              <div>
                <div className="flex items-center justify-between pb-2 border-b border-[#E5E5E0] dark:border-[#1F2937]">
                  <span className="text-xs font-semibold">{wd.label}</span>
                  <span className="font-mono text-xs text-[#525B66]">{formatDurationMinutesHuman(wd.totalMin)}</span>
                </div>
                <div className="mt-2.5 divide-y divide-[#E5E5E0] dark:divide-[#1F2937]">
                  {wd.items.length === 0 ? (
                    <p className="text-xs text-slate-400 py-4 text-center">Free</p>
                  ) : (
                    wd.items.map((t) => (
                      <div key={t.id} className="py-2 text-xs">
                        <div className="font-mono text-[11px] text-[#525B66]">{formatTimeShort(t.plannedStartUtc!)}</div>
                        <div className={`font-medium mt-0.5 line-clamp-2 ${t.status === 'done' ? 'line-through text-slate-400' : ''}`}>
                          {t.title}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
              {wd.spentPaise > 0 && (
                <div className="pt-2 mt-3 border-t border-[#E5E5E0] dark:border-[#1F2937] text-xs font-mono tabular-nums text-[#525B66]">
                  Spent: {formatMinorCurrency(wd.spentPaise, baseCur)}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
