import React, {useEffect, useState} from 'react';
import {
  BarChart3,
  CalendarClock,
  CheckSquare,
  EyeOff,
  IndianRupee,
  Keyboard,
  LayoutDashboard,
  Lock,
  Maximize2,
  Menu,
  Moon,
  Plus,
  Settings,
  Square,
  Sun,
  Sunset,
  Undo2,
  WifiOff,
  X,
} from 'lucide-react';
import {formatDurationSeconds} from '../core/time';
import {useThadam, type AppView} from '../state/ThadamContext';

const NAV_ITEMS: Array<{
  id: AppView;
  i18nKey: string;
  shortLabel: string;
  icon: React.ComponentType<{className?: string}>;
}> = [
  {id: 'today', i18nKey: 'nav.today', shortLabel: 'Today', icon: LayoutDashboard},
  {id: 'planner', i18nKey: 'nav.planner', shortLabel: 'Plan', icon: CalendarClock},
  {id: 'tasks', i18nKey: 'nav.tasks', shortLabel: 'Tasks', icon: CheckSquare},
  {id: 'money', i18nKey: 'nav.money', shortLabel: 'Money', icon: IndianRupee},
  {id: 'reports', i18nKey: 'nav.reports', shortLabel: 'Insights', icon: BarChart3},
  {id: 'settings', i18nKey: 'nav.settings', shortLabel: 'Settings', icon: Settings},
];

export const ShellLayout: React.FC<{children: React.ReactNode}> = ({children}) => {
  const {
    view,
    setView,
    profiles,
    activeProfile,
    switchProfile,
    settings,
    t,
    updateSettings,
    activeTimer,
    elapsedSeconds,
    tasks,
    stopTimer,
    setFocusOpen,
    setQuickTaskOpen,
    setQuickMoneyOpen,
    setShortcutsOpen,
    setEodOpen,
    breakBannerMinutes,
    dismissBreakBanner,
    toast,
    dismissToast,
    lockApp,
  } = useThadam();

  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  useEffect(() => {
    const up = () => setIsOnline(true);
    const down = () => setIsOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);

  const activeTask = activeTimer ? tasks.find((tk) => tk.id === activeTimer.taskId) : null;
  const isDark =
    settings.theme === 'dark' ||
    (settings.theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);
  const isZen = settings.theme === 'zen';

  const cycleTheme = () => {
    updateSettings({theme: isDark ? 'light' : 'dark'});
  };

  const toggleZen = () => {
    updateSettings({theme: isZen ? 'light' : 'zen'});
  };

  return (
    <div className="min-h-screen bg-[#F6F6F3] text-[#14181F] dark:bg-[#0B0F14] dark:text-[#F1F5F9] flex flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-60 lg:w-64 md:flex-col md:fixed md:inset-y-0 border-r border-[#E5E5E0] dark:border-[#1F2937] bg-white dark:bg-[#121821] z-30">
        <div className="h-14 px-5 flex items-center justify-between border-b border-[#E5E5E0] dark:border-[#1F2937]">
          <span className="font-display text-lg font-bold tracking-tight whitespace-nowrap shrink-0">Thadam</span>
          <div className="flex items-center gap-1">
            {settings.pinHash && (
              <button
                type="button"
                onClick={lockApp}
                title="Lock workspace"
                aria-label="Lock workspace"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-[#EFEFE9] dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <Lock className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={toggleZen}
              title={isZen ? 'Exit Zen mode' : 'Zen mode'}
              aria-label="Toggle Zen mode"
              className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg transition-colors ${
                isZen
                  ? 'bg-emerald-700/10 text-emerald-800 dark:text-emerald-300'
                  : 'text-slate-500 hover:text-slate-900 hover:bg-[#EFEFE9] dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <EyeOff className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={cycleTheme}
              title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label="Toggle theme"
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-[#EFEFE9] dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Profile Selector */}
        <div className="px-4 py-3 border-b border-[#E5E5E0] dark:border-[#1F2937]">
          <label htmlFor="desktop-profile-select" className="block text-xs font-medium text-[#525B66] dark:text-slate-400 mb-1.5">
            Profile
          </label>
          <select
            id="desktop-profile-select"
            value={activeProfile?.id ?? ''}
            onChange={(e) => switchProfile(e.target.value)}
            className="w-full h-9 px-2.5 text-sm font-medium rounded-lg border border-[#E5E5E0] dark:border-slate-700 bg-[#F6F6F3] dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-700/40"
          >
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setView(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-emerald-700/10 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'
                    : 'text-[#525B66] hover:text-[#14181F] hover:bg-[#EFEFE9] dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800/70'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{t(item.i18nKey)}</span>
              </button>
            );
          })}
        </nav>

        {/* Quick Actions Footer */}
        <div className="p-3 border-t border-[#E5E5E0] dark:border-[#1F2937] space-y-2">
          <button
            type="button"
            onClick={() => setQuickTaskOpen(true)}
            className="w-full h-10 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-sm font-medium flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{t('action.newTask')}</span>
          </button>
          <button
            type="button"
            onClick={() => setQuickMoneyOpen(true)}
            className="w-full h-10 px-3 rounded-lg border border-[#E5E5E0] dark:border-slate-700 hover:bg-[#EFEFE9] dark:hover:bg-slate-800 text-sm font-medium flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
          >
            <IndianRupee className="w-4 h-4" />
            <span>{t('action.logMoney')}</span>
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 md:pl-60 lg:pl-64 flex flex-col min-w-0">
        {/* Compact Top Bar */}
        <header className="sticky top-0 z-20 h-13 md:h-14 bg-white/95 dark:bg-[#121821]/95 backdrop-blur border-b border-[#E5E5E0] dark:border-[#1F2937] px-4 md:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="md:hidden font-display text-base font-bold tracking-tight whitespace-nowrap shrink-0">
              Thadam
            </span>
            <span className="hidden md:inline font-display text-base font-semibold whitespace-nowrap shrink-0">
              {t(NAV_ITEMS.find((i) => i.id === view)?.i18nKey ?? 'nav.today')}
            </span>
            {!isOnline && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap">
                <WifiOff className="w-3.5 h-3.5" />
                <span>Offline</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={cycleTheme}
              aria-label="Toggle theme"
              className="md:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-[#EFEFE9] dark:hover:bg-slate-800"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setQuickTaskOpen(true)}
              className="md:hidden min-h-[40px] px-3 rounded-lg bg-emerald-700 text-white text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Task</span>
            </button>
            <button
              type="button"
              onClick={() => setQuickMoneyOpen(true)}
              className="md:hidden min-h-[40px] px-3 rounded-lg border border-[#E5E5E0] dark:border-slate-700 text-xs font-medium flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <IndianRupee className="w-3.5 h-3.5" />
              <span>Entry</span>
            </button>

            <div className="hidden md:flex items-center gap-2 text-xs text-[#525B66] dark:text-slate-400">
              <span>{activeProfile?.name}</span>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => setShortcutsOpen(true)}
                title="Keyboard shortcuts (?)"
                aria-label="Keyboard shortcuts"
                className="min-h-[32px] px-2 rounded-md hover:bg-[#EFEFE9] dark:hover:bg-slate-800 flex items-center gap-1 text-[#525B66] dark:text-slate-400 whitespace-nowrap"
              >
                <Keyboard className="w-3.5 h-3.5" />
                <span className="font-mono">?</span>
              </button>
            </div>
          </div>
        </header>

        {/* Active Timer Strip */}
        {activeTimer && activeTask && (
          <div className="bg-emerald-700 dark:bg-emerald-800 text-white px-4 md:px-6 py-2 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="font-mono tabular-nums text-sm font-semibold shrink-0">
                {formatDurationSeconds(elapsedSeconds)}
              </span>
              <span className="text-sm font-medium truncate">{activeTask.title}</span>
              <span className="hidden sm:inline text-xs text-emerald-100 whitespace-nowrap">
                {activeTimer.mode === 'pomodoro'
                  ? activeTimer.pomodoroPhase === 'work'
                    ? 'Focus block'
                    : 'Break'
                  : activeTimer.mode === 'flowtime'
                    ? 'Flowtime'
                    : 'Timer'}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setFocusOpen(true)}
                className="h-8 px-2.5 rounded-md bg-white/15 hover:bg-white/25 text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span>Focus</span>
              </button>
              <button
                type="button"
                onClick={() => stopTimer()}
                className="h-8 px-2.5 rounded-md bg-white text-emerald-900 hover:bg-emerald-50 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Square className="w-3 h-3 fill-current" />
                <span>Stop</span>
              </button>
            </div>
          </div>
        )}

        {/* Break Reminder Banner */}
        {breakBannerMinutes !== null && (
          <div className="bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-800 px-4 md:px-6 py-2.5 flex items-center justify-between gap-3 text-sm">
            <p className="text-amber-900 dark:text-amber-200">
              Focused for <span className="font-mono font-semibold tabular-nums">{breakBannerMinutes} min</span>. Take a short stretch break.
            </p>
            <button
              type="button"
              onClick={dismissBreakBanner}
              className="px-3 py-1 rounded-md text-xs font-medium bg-amber-100 hover:bg-amber-200 dark:bg-amber-900 dark:hover:bg-amber-800 text-amber-900 dark:text-amber-100 whitespace-nowrap shrink-0"
            >
              Got it
            </button>
          </div>
        )}

        {/* Main Viewport */}
        <main className="flex-1 w-full max-w-6xl mx-auto px-4 md:px-6 py-5 pb-24 md:pb-8">{children}</main>
      </div>

      {/* Undo Toast */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-20 md:bottom-6 right-4 md:right-6 z-50 flex items-center gap-3 px-4 py-3 rounded-xl bg-[#14181F] dark:bg-slate-800 text-white shadow-lg border border-slate-700 max-w-sm"
        >
          <span className="text-sm">{toast.message}</span>
          {toast.onUndo && (
            <button
              type="button"
              onClick={() => {
                toast.onUndo();
                dismissToast();
              }}
              className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-300 hover:text-emerald-200 whitespace-nowrap shrink-0"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>Undo</span>
            </button>
          )}
          <button
            type="button"
            onClick={dismissToast}
            aria-label="Dismiss notification"
            className="p-1 text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Mobile More Bottom Sheet */}
      {moreSheetOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-xs flex items-end"
          onClick={() => setMoreSheetOpen(false)}
        >
          <div
            className="w-full surface-card rounded-t-2xl p-5 pb-safe space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="font-display text-base font-semibold">Workspace & Tools</span>
              <button
                type="button"
                onClick={() => setMoreSheetOpen(false)}
                aria-label="Close menu"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setView('reports');
                  setMoreSheetOpen(false);
                }}
                className="min-h-[48px] px-3 rounded-xl border border-[#E5E5E0] dark:border-slate-700 flex items-center gap-2.5 text-sm font-medium"
              >
                <BarChart3 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                <span>{t('nav.reports')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setView('settings');
                  setMoreSheetOpen(false);
                }}
                className="min-h-[48px] px-3 rounded-xl border border-[#E5E5E0] dark:border-slate-700 flex items-center gap-2.5 text-sm font-medium"
              >
                <Settings className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                <span>{t('nav.settings')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setEodOpen(true);
                  setMoreSheetOpen(false);
                }}
                className="min-h-[48px] px-3 rounded-xl border border-[#E5E5E0] dark:border-slate-700 flex items-center gap-2.5 text-sm font-medium"
              >
                <Sunset className="w-4 h-4 text-amber-600" />
                <span>{t('action.endOfDay')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  toggleZen();
                  setMoreSheetOpen(false);
                }}
                className="min-h-[48px] px-3 rounded-xl border border-[#E5E5E0] dark:border-slate-700 flex items-center gap-2.5 text-sm font-medium"
              >
                <EyeOff className="w-4 h-4" />
                <span>{isZen ? 'Exit Zen' : 'Zen Mode'}</span>
              </button>
            </div>
            <div>
              <label htmlFor="mobile-profile-select" className="block text-xs font-medium text-[#525B66] mb-1">
                Active Profile
              </label>
              <select
                id="mobile-profile-select"
                value={activeProfile?.id ?? ''}
                onChange={(e) => switchProfile(e.target.value)}
                className="w-full h-11 px-3 rounded-lg border border-[#E5E5E0] dark:border-slate-700 bg-[#F6F6F3] dark:bg-slate-800 text-sm font-medium"
              >
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 dark:bg-[#121821]/95 backdrop-blur border-t border-[#E5E5E0] dark:border-[#1F2937] pb-safe"
      >
        <div className="grid grid-cols-5 h-14 items-center">
          {NAV_ITEMS.slice(0, 4).map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setView(item.id)}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                  active ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[11px] leading-none">{item.shortLabel}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMoreSheetOpen(true)}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
              view === 'reports' || view === 'settings'
                ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Menu className="w-5 h-5" />
            <span className="text-[11px] leading-none">More</span>
          </button>
        </div>
      </nav>
    </div>
  );
};
