import React, {useMemo, useState} from 'react';
import {X} from 'lucide-react';
import {uid} from '../core/db';
import {suggestCategoryFromNote} from '../core/importers';
import {
  formatMinorCurrency,
  getCurrencyMeta,
  parseMoneyAmountToMinor,
} from '../core/money';
import {getDeviceTimeZone, getLocalDateParts, localDateTimeToUtcMs} from '../core/time';
import type {Priority, RepeatRule, TransactionType} from '../core/types';
import {useThadam} from '../state/ThadamContext';

export const QuickTaskModal: React.FC = () => {
  const {quickTaskOpen, setQuickTaskOpen, addQuickTask, projects, showNotice} = useThadam();
  const [rawTitle, setRawTitle] = useState('');
  const [projectId, setProjectId] = useState<string>('');
  const [priority, setPriority] = useState<Priority>('medium');
  const [estimateMin, setEstimateMin] = useState(30);
  const [scheduleTime, setScheduleTime] = useState('');
  const [repeatRule, setRepeatRule] = useState<RepeatRule>('none');
  const [notes, setNotes] = useState('');

  if (!quickTaskOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rawTitle.trim()) return;

    let plannedStartUtc: number | null = null;
    if (scheduleTime) {
      const [hh, mm] = scheduleTime.split(':').map((n) => Number.parseInt(n, 10));
      if (!Number.isNaN(hh) && !Number.isNaN(mm)) {
        const parts = getLocalDateParts(Date.now());
        plannedStartUtc = localDateTimeToUtcMs({
          year: parts.year,
          month: parts.month,
          day: parts.day,
          hour: hh,
          minute: mm,
          second: 0,
        });
      }
    }

    const created = addQuickTask(rawTitle, {
      projectId: projectId || undefined,
      priority: rawTitle.includes('!') ? undefined : priority,
      estimateMinutes: rawTitle.includes('~') ? undefined : estimateMin,
      plannedStartUtc,
      originalStartUtc: plannedStartUtc,
      plannedEndUtc: plannedStartUtc ? plannedStartUtc + estimateMin * 60_000 : null,
      repeatRule,
      notes,
    });
    if (created) {
      showNotice(`Added "${created.title}"`);
      setRawTitle('');
      setNotes('');
      setScheduleTime('');
      setQuickTaskOpen(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-4">
      <div className="w-full md:max-w-lg surface-card rounded-t-2xl md:rounded-2xl p-5 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-display text-lg font-semibold">Quick Task</h2>
          <button
            type="button"
            onClick={() => setQuickTaskOpen(false)}
            aria-label="Close"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="qt-title" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Task title (supports #project @tag ~30m !high)
            </label>
            <input
              id="qt-title"
              type="text"
              autoFocus
              required
              value={rawTitle}
              onChange={(e) => setRawTitle(e.target.value)}
              placeholder="e.g. Pay electricity bill #Home @bills ~15m !high"
              className="w-full h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700/40"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="qt-project" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Project
              </label>
              <select
                id="qt-project"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="w-full h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="">None (or #project)</option>
                {projects
                  .filter((p) => !p.archived)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label htmlFor="qt-priority" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Priority
              </label>
              <select
                id="qt-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as Priority)}
                className="w-full h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor="qt-est" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Estimate (min)
              </label>
              <input
                id="qt-est"
                type="number"
                min={5}
                max={480}
                value={estimateMin}
                onChange={(e) => setEstimateMin(Number(e.target.value) || 30)}
                className="w-full h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="qt-time" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Plan today at
              </label>
              <input
                id="qt-time"
                type="time"
                value={scheduleTime}
                onChange={(e) => setScheduleTime(e.target.value)}
                className="w-full h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="qt-repeat" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Repeat
              </label>
              <select
                id="qt-repeat"
                value={repeatRule}
                onChange={(e) => setRepeatRule(e.target.value as RepeatRule)}
                className="w-full h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="none">Does not repeat</option>
                <option value="daily">Daily</option>
                <option value="weekdays">Weekdays</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="month_end">Month end</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="qt-notes" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Notes
            </label>
            <textarea
              id="qt-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional context or checklist"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setQuickTaskOpen(false)}
              className="h-10 px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="h-10 px-5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold whitespace-nowrap"
            >
              Save Task
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export const QuickMoneyModal: React.FC = () => {
  const {
    quickMoneyOpen,
    setQuickMoneyOpen,
    accounts,
    categories,
    transactions,
    templates,
    projects,
    tasks,
    settings,
    saveTransaction,
    saveAccount,
    showNotice,
  } = useThadam();

  const activeAccounts = useMemo(() => accounts.filter((a) => !a.archived), [accounts]);
  const [txType, setTxType] = useState<TransactionType>('expense');
  const [amountStr, setAmountStr] = useState('');
  const [destAmountStr, setDestAmountStr] = useState('');
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [linkedProjectId, setLinkedProjectId] = useState('');
  const [linkedTaskId, setLinkedTaskId] = useState('');
  const [locationLabel, setLocationLabel] = useState('');
  const [note, setNote] = useState('');
  const [tagsRaw, setTagsRaw] = useState('');
  const [dateTimeLocal, setDateTimeLocal] = useState(() => {
    const p = getLocalDateParts(Date.now());
    return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}T${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
  });
  const [error, setError] = useState('');
  const [quickAccName, setQuickAccName] = useState('');

  const effectiveAccountId = accountId || activeAccounts[0]?.id || '';
  const effectiveToAccountId = toAccountId || activeAccounts.find((a) => a.id !== effectiveAccountId)?.id || '';
  const fromAccount = activeAccounts.find((a) => a.id === effectiveAccountId);
  const toAccount = activeAccounts.find((a) => a.id === effectiveToAccountId);
  const activeCurrency = fromAccount?.currency ?? settings.defaultCurrency ?? 'INR';
  const destCurrency = toAccount?.currency ?? activeCurrency;
  const isCrossCurrencyTransfer = txType === 'transfer' && fromAccount && toAccount && activeCurrency !== destCurrency;
  const currencyMeta = getCurrencyMeta(activeCurrency);

  const parsedExprPreview = useMemo(() => {
    if (!amountStr.trim() || !/[+\-*/()]/.test(amountStr.trim().replace(/^-/, ''))) return null;
    try {
      const minor = parseMoneyAmountToMinor(amountStr, activeCurrency);
      return formatMinorCurrency(minor, activeCurrency);
    } catch {
      return null;
    }
  }, [activeCurrency, amountStr]);

  const suggestedCatId = useMemo(() => {
    if (!note.trim() || txType === 'adjustment') return null;
    return suggestCategoryFromNote(note, txType, categories, transactions);
  }, [categories, note, transactions, txType]);

  if (!quickMoneyOpen) return null;

  const relevantCats = categories.filter((c) => {
    if (txType === 'income') return c.kind === 'income';
    if (txType === 'transfer') return c.kind === 'transfer';
    return c.kind === 'expense';
  });
  const parents = relevantCats.filter((c) => !c.parentId);

  const applyTemplate = (tplId: string) => {
    const tpl = templates.find((t) => t.id === tplId);
    if (!tpl) return;
    setTxType(tpl.type);
    setAmountStr((tpl.amountPaise / 100).toFixed(2));
    setAccountId(tpl.accountId);
    setToAccountId(tpl.toAccountId ?? '');
    setCategoryId(tpl.categoryId ?? '');
    setNote(tpl.note || tpl.title);
    setTagsRaw(tpl.tags.join(', '));
  };

  const handleQuickCreateAccount = () => {
    if (!quickAccName.trim()) return;
    const acc = {
      id: uid('acc'),
      profileId: settings.activeProfileId,
      name: quickAccName.trim(),
      kind: 'cash' as const,
      openingBalancePaise: 0,
      currency: settings.defaultCurrency ?? 'INR',
      archived: false,
      createdAtUtc: Date.now(),
    };
    saveAccount(acc);
    setAccountId(acc.id);
    setQuickAccName('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!effectiveAccountId) {
      setError('Create an account first (e.g. Cash Purse or Family Bank).');
      return;
    }
    if (txType === 'transfer' && (!effectiveToAccountId || effectiveToAccountId === effectiveAccountId)) {
      setError('Pick a different destination account for transfers.');
      return;
    }
    let paise = 0;
    try {
      paise = parseMoneyAmountToMinor(amountStr, activeCurrency);
    } catch {
      setError('Enter a valid amount or expression (e.g. 250 or 120+35*2).');
      return;
    }
    if (paise === 0) {
      setError('Amount cannot be zero.');
      return;
    }

    let destPaise: number | null = null;
    if (isCrossCurrencyTransfer && destAmountStr.trim()) {
      try {
        destPaise = Math.abs(parseMoneyAmountToMinor(destAmountStr, destCurrency));
      } catch {
        setError(`Enter a valid destination amount in ${destCurrency}.`);
        return;
      }
    }

    const parsedDate = Date.parse(dateTimeLocal);
    const occurredUtc = Number.isNaN(parsedDate) ? Date.now() : parsedDate;

    saveTransaction({
      id: uid('tx'),
      profileId: settings.activeProfileId,
      type: txType,
      amountPaise: txType === 'adjustment' ? paise : Math.abs(paise),
      accountId: effectiveAccountId,
      toAccountId: txType === 'transfer' ? effectiveToAccountId : null,
      categoryId: txType === 'adjustment' ? null : categoryId || suggestedCatId || relevantCats[0]?.id || null,
      occurredUtc,
      note: note.trim(),
      tags: tagsRaw
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
      templateId: null,
      createdAtUtc: Date.now(),
      currency: activeCurrency,
      destAmountPaise: destPaise,
      timezone: getDeviceTimeZone(),
      reconciled: false,
      deletedUtc: null,
      linkedProjectId: linkedProjectId || null,
      linkedTaskId: linkedTaskId || null,
      locationLabel: locationLabel.trim() || null,
    });

    showNotice('Money entry saved');
    setAmountStr('');
    setDestAmountStr('');
    setNote('');
    setTagsRaw('');
    setLocationLabel('');
    setQuickMoneyOpen(false);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-4">
      <div className="w-full md:max-w-lg surface-card rounded-t-2xl md:rounded-2xl p-5 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-display text-lg font-semibold">Log Money ({activeCurrency})</h2>
          <button
            type="button"
            onClick={() => setQuickMoneyOpen(false)}
            aria-label="Close"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {templates.length > 0 && (
          <div className="mb-4">
            <label htmlFor="qm-template" className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
              Fill from template
            </label>
            <select
              id="qm-template"
              defaultValue=""
              onChange={(e) => applyTemplate(e.target.value)}
              className="w-full h-10 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F6F6F3] dark:bg-slate-800 text-xs font-medium"
            >
              <option value="">Choose a saved template...</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title} ({formatMinorCurrency(t.amountPaise, activeCurrency)})
                </option>
              ))}
            </select>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-[#EFEFE9] dark:bg-slate-800">
            {(['expense', 'income', 'transfer', 'adjustment'] as TransactionType[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTxType(t)}
                className={`h-9 rounded-md text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                  txType === t
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {t === 'adjustment' ? 'Adjust' : t}
              </button>
            ))}
          </div>

          {activeAccounts.length === 0 && (
            <div className="p-3 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 space-y-2">
              <p className="text-xs text-amber-900 dark:text-amber-200">
                No accounts yet. Add your first wallet or bank name (no account numbers needed):
              </p>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={quickAccName}
                  onChange={(e) => setQuickAccName(e.target.value)}
                  placeholder="e.g. Cash Purse"
                  className="flex-1 h-9 px-2.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-sm"
                />
                <button
                  type="button"
                  onClick={handleQuickCreateAccount}
                  className="h-9 px-3 rounded-lg bg-emerald-700 text-white text-xs font-semibold"
                >
                  Add
                </button>
              </div>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="qm-amount" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Amount in {currencyMeta.symbol.trim()} ({activeCurrency}) — math like 120+35*2 supported
              </label>
              {parsedExprPreview && (
                <span className="font-mono tabular-nums text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  = {parsedExprPreview}
                </span>
              )}
            </div>
            <input
              id="qm-amount"
              type="text"
              inputMode="text"
              autoFocus
              required
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value)}
              placeholder="0.00 or 120+35*2"
              className="w-full h-12 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-xl font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-700/40"
            />
          </div>

          {isCrossCurrencyTransfer && (
            <div>
              <label htmlFor="qm-dest-amount" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Received amount in {destCurrency} (optional FX override)
              </label>
              <input
                id="qm-dest-amount"
                type="text"
                inputMode="decimal"
                value={destAmountStr}
                onChange={(e) => setDestAmountStr(e.target.value)}
                placeholder={`Equivalent in ${destCurrency}`}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="qm-account" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                {txType === 'transfer' ? 'From Account' : 'Account'}
              </label>
              <select
                id="qm-account"
                value={effectiveAccountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="w-full h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.currency})
                  </option>
                ))}
              </select>
            </div>

            {txType === 'transfer' ? (
              <div>
                <label htmlFor="qm-to-account" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  To Account
                </label>
                <select
                  id="qm-to-account"
                  value={effectiveToAccountId}
                  onChange={(e) => setToAccountId(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  {activeAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.currency})
                    </option>
                  ))}
                </select>
              </div>
            ) : txType !== 'adjustment' ? (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="qm-category" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Category
                  </label>
                  {suggestedCatId && !categoryId && (
                    <button
                      type="button"
                      onClick={() => setCategoryId(suggestedCatId)}
                      className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
                    >
                      Use suggestion
                    </button>
                  )}
                </div>
                <select
                  id="qm-category"
                  value={categoryId || suggestedCatId || relevantCats[0]?.id || ''}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  {parents.map((parent) => {
                    const subs = relevantCats.filter((c) => c.parentId === parent.id);
                    return (
                      <optgroup key={parent.id} label={parent.name}>
                        <option value={parent.id}>{parent.name} (General)</option>
                        {subs.map((sub) => (
                          <option key={sub.id} value={sub.id}>
                            {parent.name} / {sub.name}
                          </option>
                        ))}
                      </optgroup>
                    );
                  })}
                </select>
              </div>
            ) : (
              <div>
                <label htmlFor="qm-date" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Date & Time
                </label>
                <input
                  id="qm-date"
                  type="datetime-local"
                  value={dateTimeLocal}
                  onChange={(e) => setDateTimeLocal(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                />
              </div>
            )}
          </div>

          {txType !== 'adjustment' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="qm-date2" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Date & Time
                </label>
                <input
                  id="qm-date2"
                  type="datetime-local"
                  value={dateTimeLocal}
                  onChange={(e) => setDateTimeLocal(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                />
              </div>
              <div>
                <label htmlFor="qm-tags" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Tags (comma separated)
                </label>
                <input
                  id="qm-tags"
                  type="text"
                  value={tagsRaw}
                  onChange={(e) => setTagsRaw(e.target.value)}
                  placeholder="groceries, upi"
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="qm-note" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Note
              </label>
              <input
                id="qm-note"
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Merchant or purpose"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label htmlFor="qm-loc" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Place / Locality (optional)
              </label>
              <input
                id="qm-loc"
                type="text"
                value={locationLabel}
                onChange={(e) => setLocationLabel(e.target.value)}
                placeholder="e.g. Indiranagar"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
          </div>

          {(projects.length > 0 || tasks.length > 0) && txType !== 'adjustment' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                aria-label="Link project"
                value={linkedProjectId}
                onChange={(e) => setLinkedProjectId(e.target.value)}
                className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="">Link Project (optional)</option>
                {projects.filter((p) => !p.archived).map((p) => (
                  <option key={p.id} value={p.id}>
                    Project: {p.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Link task"
                value={linkedTaskId}
                onChange={(e) => setLinkedTaskId(e.target.value)}
                className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="">Link Task (optional)</option>
                {tasks.slice(0, 25).map((tk) => (
                  <option key={tk.id} value={tk.id}>
                    Task: {tk.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          {(txType === 'transfer' || txType === 'adjustment') && (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Transfers and balance adjustments update account balances without counting as income or expense.
            </p>
          )}

          {error && <p className="text-xs font-medium text-red-600 dark:text-red-400">{error}</p>}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setQuickMoneyOpen(false)}
              className="h-10 px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="h-10 px-5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold whitespace-nowrap"
            >
              Save Entry
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
