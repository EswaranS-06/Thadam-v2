import {EndOfDayModal} from './components/EndOfDayModal';
import {FocusModal} from './components/FocusModal';
import {IdleModal} from './components/IdleModal';
import {MoneyView} from './components/MoneyView';
import {PinLockScreen} from './components/PinLockScreen';
import {PlannerView} from './components/PlannerView';
import {QuickMoneyModal, QuickTaskModal} from './components/QuickModals';
import {ReportsView} from './components/ReportsView';
import {SettingsView} from './components/SettingsView';
import {ShellLayout} from './components/ShellLayout';
import {ShortcutsModal} from './components/ShortcutsModal';
import {TasksView} from './components/TasksView';
import {TodayView} from './components/TodayView';
import {ThadamProvider, useThadam} from './state/ThadamContext';

function ThadamWorkspace() {
  const {ready, locked, view} = useThadam();

  if (!ready) {
    return (
      <div className="min-h-screen bg-[#F6F6F3] dark:bg-[#0B0F14] flex items-center justify-center p-6">
        <div className="text-sm text-slate-500 dark:text-slate-400">Opening workspace…</div>
      </div>
    );
  }

  if (locked) {
    return <PinLockScreen />;
  }

  return (
    <ShellLayout>
      {view === 'today' && <TodayView />}
      {view === 'planner' && <PlannerView />}
      {view === 'tasks' && <TasksView />}
      {view === 'money' && <MoneyView />}
      {view === 'reports' && <ReportsView />}
      {view === 'settings' && <SettingsView />}
      <QuickTaskModal />
      <QuickMoneyModal />
      <FocusModal />
      <IdleModal />
      <EndOfDayModal />
      <ShortcutsModal />
    </ShellLayout>
  );
}

export default function App() {
  return (
    <ThadamProvider>
      <ThadamWorkspace />
    </ThadamProvider>
  );
}
