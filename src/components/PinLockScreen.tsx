import React, {useState} from 'react';
import {Lock} from 'lucide-react';
import {useThadam} from '../state/ThadamContext';

export const PinLockScreen: React.FC = () => {
  const {unlockWithPin, activeProfile} = useThadam();
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pin.trim()) return;
    setBusy(true);
    setError('');
    const ok = await unlockWithPin(pin.trim());
    setBusy(false);
    if (!ok) {
      setError('Incorrect PIN. Please try again.');
      setPin('');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
        <div className="w-11 h-11 rounded-xl bg-emerald-700/10 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 flex items-center justify-center mb-4">
          <Lock className="w-5 h-5" />
        </div>
        <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">Unlock Thadam</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Enter your local PIN for {activeProfile?.name ?? 'this workspace'}.
        </p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="unlock-pin" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              PIN Code
            </label>
            <input
              id="unlock-pin"
              type="password"
              inputMode="numeric"
              autoFocus
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="Enter PIN"
              className="w-full h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono tracking-widest text-center text-lg focus:outline-none focus:ring-2 focus:ring-emerald-700/40"
            />
          </div>

          {error && <p className="text-xs font-medium text-red-600 dark:text-red-400">{error}</p>}

          <button
            type="submit"
            disabled={busy || !pin.trim()}
            className="w-full h-11 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-sm font-semibold transition-colors"
          >
            {busy ? 'Checking...' : 'Unlock'}
          </button>
        </form>
      </div>
    </div>
  );
};
