import React from 'react';
import {Keyboard, X} from 'lucide-react';
import {useThadam} from '../state/ThadamContext';

const SHORTCUTS: Array<[string, string]> = [
  ['N', 'New quick task (#project @tag ~30m !high)'],
  ['M', 'New money entry (supports 120+35*2 math)'],
  ['F', 'Toggle Focus mode when timer is running'],
  ['Space', 'Stop active timer and log time'],
  ['1 – 6', 'Switch Today, Planner, Tasks, Money, Insights, Settings'],
  ['?', 'Open or close keyboard shortcuts'],
];

export const ShortcutsModal: React.FC = () => {
  const {shortcutsOpen, setShortcutsOpen} = useThadam();
  if (!shortcutsOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md surface-card rounded-2xl p-5 shadow-xl space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <h2 className="font-display text-base font-semibold">Keyboard Shortcuts</h2>
          </div>
          <button
            type="button"
            onClick={() => setShortcutsOpen(false)}
            aria-label="Close shortcuts"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="divide-y divide-[#E5E5E0] dark:divide-slate-800">
          {SHORTCUTS.map(([keys, desc]) => (
            <div key={keys} className="py-2.5 flex items-center justify-between gap-4 text-sm">
              <span className="text-slate-600 dark:text-slate-300">{desc}</span>
              <kbd className="px-2 py-1 rounded border border-[#E5E5E0] dark:border-slate-700 bg-[#F6F6F3] dark:bg-slate-800 font-mono text-xs font-semibold shrink-0">
                {keys}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
