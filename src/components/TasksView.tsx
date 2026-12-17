import React, {useMemo, useState} from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  FolderPlus,
  ListPlus,
  Play,
  Plus,
  Search,
  Square,
  Timer,
  Trash2,
} from 'lucide-react';
import {computeSha256Hex, exportTasksHistoryToCsv, formatSha256Manifest} from '../core/csv';
import {uid} from '../core/db';
import {formatMinorCurrency, parseMoneyAmountToMinor} from '../core/money';
import {formatDateShort, formatDurationMinutesHuman} from '../core/time';
import type {Priority, TaskStatus} from '../core/types';
import {useThadam} from '../state/ThadamContext';

export const TasksView: React.FC = () => {
  const {
    tasks,
    subtasks,
    projects,
    timeLogs,
    activeTimer,
    settings,
    addQuickTask,
    saveTask,
    toggleTaskDone,
    removeTask,
    saveSubtask,
    removeSubtask,
    saveProject,
    startTimer,
    stopTimer,
    showNotice,
  } = useThadam();

  const baseCur = (settings.defaultCurrency ?? 'INR').toUpperCase();
  const [viewMode, setViewMode] = useState<'list' | 'board' | 'matrix'>('list');
  const [quickInput, setQuickInput] = useState('');
  const [search, setSearch] = useState('');
  const [projectFilter, setProjectFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | Priority>('all');
  const [showDone, setShowDone] = useState(true);
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);
  const [newSubTitle, setNewSubTitle] = useState('');
  const [newProjName, setNewProjName] = useState('');
  const [newProjRate, setNewProjRate] = useState('');
  const [showNewProj, setShowNewProj] = useState(false);
  const [showBrainDump, setShowBrainDump] = useState(false);
  const [brainDumpText, setBrainDumpText] = useState('');

  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  const secondsByTask = useMemo(() => {
    const map = new Map<string, number>();
    for (const l of timeLogs) {
      map.set(l.taskId, (map.get(l.taskId) ?? 0) + l.durationSeconds);
    }
    return map;
  }, [timeLogs]);

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks.filter((t) => {
      if (!showDone && t.status === 'done') return false;
      if (projectFilter !== 'all' && t.projectId !== projectFilter) return false;
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (q) {
        const hay = `${t.title} ${t.notes} ${t.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [priorityFilter, projectFilter, search, showDone, tasks]);

  const handleQuickAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickInput.trim()) return;
    const created = addQuickTask(quickInput, {
      projectId: projectFilter !== 'all' ? projectFilter : undefined,
    });
    if (created) {
      showNotice(`Added "${created.title}"`);
      setQuickInput('');
    }
  };

  const handleBrainDumpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const lines = brainDumpText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;
    let count = 0;
    for (const line of lines) {
      const created = addQuickTask(line, {
        projectId: projectFilter !== 'all' ? projectFilter : undefined,
      });
      if (created) count++;
    }
    setBrainDumpText('');
    setShowBrainDump(false);
    showNotice(`Captured ${count} tasks`);
  };

  const handleCreateProject = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjName.trim()) return;
    let hourlyRatePaise = 0;
    if (newProjRate.trim()) {
      try {
        hourlyRatePaise = Math.max(0, parseMoneyAmountToMinor(newProjRate, baseCur));
      } catch {
        hourlyRatePaise = 0;
      }
    }
    saveProject({
      id: uid('prj'),
      profileId: settings.activeProfileId,
      name: newProjName.trim(),
      color: '#15803D',
      archived: false,
      hourlyRatePaise,
    });
    setNewProjName('');
    setNewProjRate('');
    setShowNewProj(false);
    showNotice('Project created');
  };

  const handleAddSubtask = (taskId: string) => {
    if (!newSubTitle.trim()) return;
    const count = subtasks.filter((s) => s.taskId === taskId).length;
    saveSubtask({
      id: uid('sub'),
      taskId,
      title: newSubTitle.trim(),
      done: false,
      sortOrder: count + 1,
    });
    setNewSubTitle('');
  };

  const moveBoardStatus = (taskId: string, status: TaskStatus) => {
    const t = tasks.find((x) => x.id === taskId);
    if (!t) return;
    if (status === 'done' && t.status !== 'done') {
      toggleTaskDone(taskId);
    } else {
      saveTask({...t, status, completedUtc: status === 'done' ? Date.now() : null});
    }
  };

  const handleExportTasksCsv = async () => {
    const dateStamp = new Date().toISOString().slice(0, 10);
    const filename = `thadam-tasks-${dateStamp}.csv`;
    const csv = exportTasksHistoryToCsv(filteredTasks, projects, timeLogs);
    const sha256 = await computeSha256Hex(csv);
    const manifest = formatSha256Manifest([{filename, sha256}]);

    const csvBlob = new Blob([csv], {type: 'text/csv;charset=utf-8'});
    const csvUrl = URL.createObjectURL(csvBlob);
    const a = document.createElement('a');
    a.href = csvUrl;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(csvUrl), 1000);

    const shaBlob = new Blob([manifest], {type: 'text/plain;charset=utf-8'});
    const shaUrl = URL.createObjectURL(shaBlob);
    const a2 = document.createElement('a');
    a2.href = shaUrl;
    a2.download = `thadam-tasks-${dateStamp}.sha256`;
    a2.click();
    setTimeout(() => URL.revokeObjectURL(shaUrl), 1000);

    showNotice(`Exported ${filteredTasks.length} tasks (SHA-256: ${sha256.slice(0, 12)}…)`);
  };

  const matrixBuckets = useMemo(() => {
    const active = filteredTasks.filter((t) => t.status !== 'done');
    return [
      {
        title: 'Do First (High · Scheduled/Due)',
        items: active.filter((t) => t.priority === 'high' && (t.plannedStartUtc !== null || t.dueUtc !== null)),
      },
      {
        title: 'Schedule (High · Unscheduled)',
        items: active.filter((t) => t.priority === 'high' && t.plannedStartUtc === null && t.dueUtc === null),
      },
      {
        title: 'Steady Progress (Medium)',
        items: active.filter((t) => t.priority === 'medium'),
      },
      {
        title: 'Later / Backlog (Low)',
        items: active.filter((t) => t.priority === 'low'),
      },
    ];
  }, [filteredTasks]);

  return (
    <div className="space-y-5">
      {/* Quick Capture Bar */}
      <form onSubmit={handleQuickAdd} className="flex gap-2">
        <input
          type="text"
          value={quickInput}
          onChange={(e) => setQuickInput(e.target.value)}
          placeholder="Capture task: Pay electricity bill #Home @bills ~15m !high"
          className="flex-1 h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#121821] text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700/40"
        />
        <button
          type="button"
          onClick={() => setShowBrainDump((v) => !v)}
          title="Multi-line brain dump"
          className="h-11 px-3 rounded-xl surface-card text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <ListPlus className="w-4 h-4" />
          <span className="hidden sm:inline">Dump</span>
        </button>
        <button
          type="submit"
          className="h-11 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Add</span>
        </button>
      </form>

      {showBrainDump && (
        <form onSubmit={handleBrainDumpSubmit} className="p-4 rounded-xl surface-card space-y-3">
          <div className="text-xs font-semibold">Brain Dump — one task per line (supports #project @tag ~30m !high)</div>
          <textarea
            rows={4}
            value={brainDumpText}
            onChange={(e) => setBrainDumpText(e.target.value)}
            placeholder={'Buy milk & vegetables #Home ~15m\nPrepare Q1 GST notes #Office !high ~45m'}
            className="w-full p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowBrainDump(false)}
              className="h-9 px-3 rounded-lg border border-[#E5E5E0] dark:border-slate-700 text-xs font-medium"
            >
              Cancel
            </button>
            <button type="submit" className="h-9 px-4 rounded-lg bg-emerald-700 text-white text-xs font-semibold">
              Add All Lines
            </button>
          </div>
        </form>
      )}

      {/* Filter & View Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:flex-initial">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tasks or @tags..."
              className="w-full sm:w-52 h-9 pl-9 pr-3 rounded-lg border border-[#E5E5E0] dark:border-slate-700 bg-white dark:bg-[#121821] text-sm"
            />
          </div>

          <select
            aria-label="Filter by project"
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="h-9 px-2.5 rounded-lg border border-[#E5E5E0] dark:border-slate-700 bg-white dark:bg-[#121821] text-xs font-medium"
          >
            <option value="all">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.hourlyRatePaise ? ` (${formatMinorCurrency(p.hourlyRatePaise, baseCur)}/h)` : ''}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by priority"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as 'all' | Priority)}
            className="h-9 px-2.5 rounded-lg border border-[#E5E5E0] dark:border-slate-700 bg-white dark:bg-[#121821] text-xs font-medium"
          >
            <option value="all">All Priorities</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>

          <button
            type="button"
            onClick={() => setShowNewProj((v) => !v)}
            className="h-9 px-2.5 rounded-lg surface-card text-xs font-medium flex items-center gap-1 whitespace-nowrap"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            <span>Project</span>
          </button>

          <label className="inline-flex items-center gap-1.5 text-xs text-[#525B66] dark:text-slate-400 px-1 cursor-pointer">
            <input
              type="checkbox"
              checked={showDone}
              onChange={(e) => setShowDone(e.target.checked)}
              className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-700"
            />
            <span>Show done</span>
          </label>
        </div>

        <div className="flex items-center gap-2 self-start">
          <button
            type="button"
            onClick={handleExportTasksCsv}
            className="h-9 px-3 rounded-lg surface-card text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#EFEFE9] dark:bg-slate-800">
            {([
              ['list', 'List'],
              ['board', 'Board'],
              ['matrix', 'Matrix'],
            ] as const).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => setViewMode(m)}
                className={`min-h-[32px] px-3 rounded-md text-xs font-medium whitespace-nowrap ${
                  viewMode === m ? 'bg-white dark:bg-slate-900 shadow-xs' : 'text-[#525B66] dark:text-slate-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {showNewProj && (
        <form onSubmit={handleCreateProject} className="flex flex-wrap gap-2 p-3 rounded-xl surface-card">
          <input
            type="text"
            value={newProjName}
            onChange={(e) => setNewProjName(e.target.value)}
            placeholder="Project name (e.g. Client Consulting, Home)"
            className="flex-1 min-w-[180px] h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          />
          <input
            type="text"
            inputMode="decimal"
            value={newProjRate}
            onChange={(e) => setNewProjRate(e.target.value)}
            placeholder={`Hourly rate (${baseCur}, optional)`}
            className="w-44 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
          />
          <button type="submit" className="h-9 px-4 rounded-lg bg-emerald-700 text-white text-xs font-semibold">
            Create
          </button>
        </form>
      )}

      {viewMode === 'list' && (
        <div className="surface-card rounded-xl divide-y divide-[#E5E5E0] dark:divide-[#1F2937]">
          {filteredTasks.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#525B66] dark:text-slate-400">
              No tasks match your filters. Use the box above to capture a task in seconds.
            </div>
          ) : (
            filteredTasks.map((t) => {
              const proj = t.projectId ? projectMap.get(t.projectId) : null;
              const taskSubs = subtasks.filter((s) => s.taskId === t.id);
              const trackedMin = Math.round((secondsByTask.get(t.id) ?? 0) / 60);
              const isExpanded = expandedTaskId === t.id;
              const isRunning = activeTimer?.taskId === t.id;

              return (
                <div key={t.id} className="p-3.5 md:px-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => toggleTaskDone(t.id)}
                        aria-label={`Toggle ${t.title}`}
                        className={`mt-0.5 w-6 h-6 rounded border flex items-center justify-center shrink-0 ${
                          t.status === 'done'
                            ? 'bg-emerald-700 border-emerald-700 text-white'
                            : 'border-slate-300 dark:border-slate-600'
                        }`}
                      >
                        {t.status === 'done' && <Check className="w-3.5 h-3.5" />}
                      </button>

                      <div className="min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => setExpandedTaskId(isExpanded ? null : t.id)}
                          className="text-left flex items-center gap-1.5 w-full min-h-[28px]"
                        >
                          {isExpanded ? (
                            <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                          ) : (
                            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                          )}
                          <span
                            className={`text-sm font-medium truncate ${
                              t.status === 'done' ? 'line-through text-slate-400' : ''
                            }`}
                          >
                            {t.title}
                          </span>
                        </button>
                        <div className="mt-0.5 pl-5 flex flex-wrap items-center gap-x-2 text-xs text-[#525B66] dark:text-slate-400">
                          {proj && <span>{proj.name}</span>}
                          {proj && <span aria-hidden="true">·</span>}
                          <span className={t.priority === 'high' ? 'text-red-600 dark:text-red-400 font-medium' : ''}>
                            {t.priority}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {formatDurationMinutesHuman(trackedMin)} / {formatDurationMinutesHuman(t.estimateMinutes)}
                          </span>
                          {taskSubs.length > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>
                                {taskSubs.filter((s) => s.done).length}/{taskSubs.length} sub-tasks
                              </span>
                            </>
                          )}
                          {t.repeatRule !== 'none' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>repeats {t.repeatRule.replace('_', ' ')}</span>
                            </>
                          )}
                          {t.dueUtc && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>due {formatDateShort(t.dueUtc)}</span>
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
                          className="h-9 px-3 rounded-lg bg-red-600 text-white text-xs font-medium flex items-center gap-1"
                        >
                          <Square className="w-3 h-3 fill-current" />
                          <span>Stop</span>
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => startTimer(t.id, 'stopwatch')}
                            aria-label="Start stopwatch"
                            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-[#E5E5E0] dark:border-slate-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
                          >
                            <Play className="w-3.5 h-3.5 fill-current" />
                          </button>
                          <button
                            type="button"
                            onClick={() => startTimer(t.id, 'pomodoro')}
                            aria-label="Start Pomodoro"
                            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-[#E5E5E0] dark:border-slate-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
                          >
                            <Timer className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => removeTask(t.id)}
                        aria-label={`Delete ${t.title}`}
                        className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="mt-3 pl-8 space-y-3 border-t border-[#E5E5E0] dark:border-[#1F2937] pt-3">
                      {t.notes && <p className="text-xs text-[#525B66] dark:text-slate-400">{t.notes}</p>}
                      <div className="space-y-1.5">
                        <div className="text-xs font-semibold">Sub-tasks</div>
                        {taskSubs.map((sub) => (
                          <div key={sub.id} className="flex items-center justify-between gap-2 text-sm">
                            <button
                              type="button"
                              onClick={() => saveSubtask({...sub, done: !sub.done})}
                              className="flex items-center gap-2 text-left min-h-[32px]"
                            >
                              <span
                                className={`w-4 h-4 rounded border flex items-center justify-center ${
                                  sub.done ? 'bg-emerald-700 border-emerald-700 text-white' : 'border-slate-300 dark:border-slate-600'
                                }`}
                              >
                                {sub.done && <Check className="w-3 h-3" />}
                              </span>
                              <span className={sub.done ? 'line-through text-slate-400' : ''}>{sub.title}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => removeSubtask(sub.id)}
                              className="text-xs text-slate-400 hover:text-red-600 px-2 py-1"
                            >
                              Remove
                            </button>
                          </div>
                        ))}
                        <div className="flex gap-2 pt-1">
                          <input
                            type="text"
                            value={newSubTitle}
                            onChange={(e) => setNewSubTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddSubtask(t.id);
                              }
                            }}
                            placeholder="Add sub-task..."
                            className="flex-1 h-9 px-2.5 rounded-lg border border-[#E5E5E0] dark:border-slate-700 bg-[#F6F6F3] dark:bg-slate-950 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => handleAddSubtask(t.id)}
                            className="h-9 px-3 rounded-lg bg-slate-800 dark:bg-slate-700 text-white text-xs font-medium"
                          >
                            Add
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {viewMode === 'board' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {(['todo', 'in_progress', 'done'] as TaskStatus[]).map((col) => {
            const colTasks = filteredTasks.filter((t) => t.status === col);
            const title = col === 'todo' ? 'To Do' : col === 'in_progress' ? 'In Progress' : 'Done';
            return (
              <div key={col} className="surface-card rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-[#E5E5E0] dark:border-[#1F2937] flex items-center justify-between">
                  <h3 className="font-display text-sm font-semibold">{title}</h3>
                  <span className="font-mono text-xs text-[#525B66]">{colTasks.length}</span>
                </div>
                <div className="divide-y divide-[#E5E5E0] dark:divide-[#1F2937]">
                  {colTasks.length === 0 ? (
                    <div className="p-6 text-center text-xs text-[#525B66]">Empty</div>
                  ) : (
                    colTasks.map((t) => (
                      <div key={t.id} className="p-3.5 space-y-2">
                        <div className="text-sm font-medium">{t.title}</div>
                        <div className="flex items-center justify-between text-xs text-[#525B66]">
                          <span className="font-mono">
                            ~{t.estimateMinutes}m · {t.priority}
                          </span>
                          <div className="flex items-center gap-1">
                            {col !== 'todo' && (
                              <button
                                type="button"
                                onClick={() => moveBoardStatus(t.id, 'todo')}
                                className="min-h-[32px] px-2.5 rounded border border-[#E5E5E0] dark:border-slate-700 text-xs"
                              >
                                To Do
                              </button>
                            )}
                            {col !== 'in_progress' && (
                              <button
                                type="button"
                                onClick={() => moveBoardStatus(t.id, 'in_progress')}
                                className="min-h-[32px] px-2.5 rounded border border-[#E5E5E0] dark:border-slate-700 text-xs"
                              >
                                Doing
                              </button>
                            )}
                            {col !== 'done' && (
                              <button
                                type="button"
                                onClick={() => moveBoardStatus(t.id, 'done')}
                                className="min-h-[32px] px-2.5 rounded bg-emerald-700 text-white text-xs"
                              >
                                Done
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {viewMode === 'matrix' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {matrixBuckets.map((bucket) => (
            <div key={bucket.title} className="surface-card rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-[#E5E5E0] dark:border-[#1F2937] flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold">{bucket.title}</h3>
                <span className="font-mono text-xs text-[#525B66]">{bucket.items.length}</span>
              </div>
              <div className="divide-y divide-[#E5E5E0] dark:divide-[#1F2937]">
                {bucket.items.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#525B66]">No active tasks here</div>
                ) : (
                  bucket.items.map((t) => (
                    <div key={t.id} className="px-4 py-2.5 flex items-center justify-between gap-2 text-sm">
                      <span className="truncate">{t.title}</span>
                      <button
                        type="button"
                        onClick={() => startTimer(t.id, 'stopwatch')}
                        aria-label={`Start ${t.title}`}
                        className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-[#E5E5E0] dark:border-slate-700 shrink-0"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
