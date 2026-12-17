import React from 'react';
import {Check, Coffee, Minimize2, Square} from 'lucide-react';
import {formatDurationSeconds} from '../core/time';
import {useThadam} from '../state/ThadamContext';

export const FocusModal: React.FC = () => {
  const {
    focusOpen,
    setFocusOpen,
    activeTimer,
    elapsedSeconds,
    tasks,
    subtasks,
    saveSubtask,
    toggleTaskDone,
    stopTimer,
    switchPomodoroPhase,
  } = useThadam();

  if (!focusOpen || !activeTimer) return null;

  const task = tasks.find((t) => t.id === activeTimer.taskId);
  if (!task) return null;

  const taskSubs = subtasks.filter((s) => s.taskId === task.id);
  const isPomodoro = activeTimer.mode === 'pomodoro';
  const targetSec =
    activeTimer.pomodoroPhase === 'work' ? activeTimer.pomodoroMinutes * 60 : activeTimer.breakMinutes * 60;
  const remainingSec = Math.max(0, targetSec - elapsedSeconds);
  const displayClock = isPomodoro ? formatDurationSeconds(remainingSec) : formatDurationSeconds(elapsedSeconds);

  return (
    <div className="fixed inset-0 z-50 bg-slate-950 text-slate-100 flex flex-col justify-between p-6 md:p-10">
      <div className="flex items-center justify-between max-w-3xl w-full mx-auto">
        <div className="text-xs font-medium text-slate-400">
          {isPomodoro
            ? activeTimer.pomodoroPhase === 'work'
              ? `Pomodoro Focus · ${activeTimer.pomodoroMinutes} min`
              : `Break · ${activeTimer.breakMinutes} min`
            : activeTimer.mode === 'flowtime'
              ? 'Flowtime Focus'
              : 'Focus Mode'}
        </div>
        <button
          type="button"
          onClick={() => setFocusOpen(false)}
          className="h-10 px-3 rounded-lg border border-slate-800 hover:bg-slate-900 text-slate-300 text-xs font-medium flex items-center gap-1.5"
        >
          <Minimize2 className="w-4 h-4" />
          <span>Exit Focus</span>
        </button>
      </div>

      <div className="max-w-2xl w-full mx-auto text-center space-y-6 my-auto">
        <div className="font-mono tabular-nums text-6xl md:text-8xl font-bold tracking-tight text-white">
          {displayClock}
        </div>
        {isPomodoro && remainingSec === 0 && (
          <p className="text-sm font-medium text-emerald-400">
            Block complete. Ready to take a break or continue.
          </p>
        )}
        <h2 className="font-display text-2xl md:text-3xl font-semibold text-slate-100 text-balance">
          {task.title}
        </h2>
        {task.notes && <p className="text-sm text-slate-400 max-w-lg mx-auto">{task.notes}</p>}

        {taskSubs.length > 0 && (
          <div className="text-left max-w-md mx-auto bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
            {taskSubs.map((sub) => (
              <button
                key={sub.id}
                type="button"
                onClick={() => saveSubtask({...sub, done: !sub.done})}
                className="w-full flex items-center gap-3 text-left py-1.5 text-sm text-slate-200 hover:text-white"
              >
                <span
                  className={`w-5 h-5 rounded border flex items-center justify-center shrink-0 ${
                    sub.done ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-slate-600'
                  }`}
                >
                  {sub.done && <Check className="w-3.5 h-3.5" />}
                </span>
                <span className={sub.done ? 'line-through text-slate-500' : ''}>{sub.title}</span>
              </button>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-center gap-3 pt-4">
          <button
            type="button"
            onClick={() => {
              stopTimer();
              setFocusOpen(false);
            }}
            className="h-11 px-5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-sm font-medium flex items-center gap-2"
          >
            <Square className="w-4 h-4 fill-current" />
            <span>Stop & Save Time</span>
          </button>

          {isPomodoro && (
            <button
              type="button"
              onClick={() =>
                switchPomodoroPhase(activeTimer.pomodoroPhase === 'work' ? 'short_break' : 'work')
              }
              className="h-11 px-5 rounded-xl border border-slate-700 hover:bg-slate-900 text-slate-200 text-sm font-medium flex items-center gap-2"
            >
              <Coffee className="w-4 h-4" />
              <span>{activeTimer.pomodoroPhase === 'work' ? 'Start Break' : 'Back to Work'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              toggleTaskDone(task.id);
              setFocusOpen(false);
            }}
            className="h-11 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold flex items-center gap-2"
          >
            <Check className="w-4 h-4" />
            <span>Complete Task</span>
          </button>
        </div>
      </div>

      <div className="text-center text-xs text-slate-500">
        Only one timer runs at a time · Press F to exit
      </div>
    </div>
  );
};
