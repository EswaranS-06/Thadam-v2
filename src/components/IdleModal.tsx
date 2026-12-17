import React from 'react';
import {Clock} from 'lucide-react';
import {formatDurationMinutesHuman} from '../core/time';
import {useThadam} from '../state/ThadamContext';

export const IdleModal: React.FC = () => {
  const {idleEvent, resolveIdle, tasks} = useThadam();
  if (!idleEvent) return null;

  const task = tasks.find((t) => t.id === idleEvent.taskId);
  const idleMinutes = Math.max(1, Math.round(idleEvent.idleSeconds / 60));

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
        <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-400 flex items-center justify-center">
          <Clock className="w-5 h-5" />
        </div>
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            You were away for {formatDurationMinutesHuman(idleMinutes)}
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Your timer was running on <span className="font-medium text-slate-900 dark:text-slate-200">{task?.title ?? 'your active task'}</span>. What would you like to do with that time?
          </p>
        </div>

        <div className="space-y-2 pt-2">
          <button
            type="button"
            onClick={() => resolveIdle('keep')}
            className="w-full h-11 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold text-left flex items-center justify-between"
          >
            <span>Keep this time on the task</span>
            <span className="text-xs font-normal text-emerald-100">Reading / offline work</span>
          </button>
          <button
            type="button"
            onClick={() => resolveIdle('split_break')}
            className="w-full h-11 px-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm font-medium text-left flex items-center justify-between"
          >
            <span>Count away time as break & resume</span>
            <span className="text-xs text-slate-500">Fresh timer</span>
          </button>
          <button
            type="button"
            onClick={() => resolveIdle('discard')}
            className="w-full h-11 px-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-red-50 dark:hover:bg-red-950/30 text-red-700 dark:text-red-400 text-sm font-medium text-left flex items-center justify-between"
          >
            <span>Discard away time & pause</span>
            <span className="text-xs opacity-75">Subtract {idleMinutes}m</span>
          </button>
        </div>
      </div>
    </div>
  );
};
