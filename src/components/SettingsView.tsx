import React, {useEffect, useRef, useState} from 'react';
import QRCode from 'qrcode';
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  Copy,
  Download,
  FileCheck2,
  Lock,
  Plus,
  QrCode,
  ShieldAlert,
  Smartphone,
  Trash2,
  Upload,
  UserPlus,
  Zap,
} from 'lucide-react';
import {
  computeSha256Hex,
  exportTasksHistoryToCsv,
  exportTransactionsToCsv,
  formatSha256Manifest,
  verifyCsvChecksum,
} from '../core/csv';
import {decryptBackupPayload, encryptBackupPayload, type EncryptedEnvelope} from '../core/crypto';
import {uid} from '../core/db';
import {LOCALE_LABELS} from '../core/i18n';
import {SUPPORTED_CURRENCIES} from '../core/money';
import type {AiProvider, AutomationRule, FiscalYearStartMonth, LocaleCode, ThemeMode} from '../core/types';
import {usePWAInstall} from '../hooks/usePWAInstall';
import {useThadam} from '../state/ThadamContext';

export const SettingsView: React.FC = () => {
  const {
    db,
    profiles,
    activeProfile,
    projects,
    tasks,
    timeLogs,
    accounts,
    categories,
    transactions,
    automations,
    settings,
    switchProfile,
    createProfile,
    updateSettings,
    setAppPin,
    saveAutomation,
    removeAutomation,
    refresh,
    showNotice,
    eraseAllData,
    loadSampleFamilyData,
  } = useThadam();

  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  const [newProfileName, setNewProfileName] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [backupPass, setBackupPass] = useState('');
  const [restorePass, setRestorePass] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [eraseConfirmText, setEraseConfirmText] = useState('');
  const [showEraseBox, setShowEraseBox] = useState(false);

  // Automations
  const [ruleName, setRuleName] = useState('');
  const [ruleTrigger, setRuleTrigger] = useState<AutomationRule['triggerType']>('tx_note_match');
  const [ruleMatch, setRuleMatch] = useState('');
  const [ruleAction, setRuleAction] = useState<AutomationRule['actionType']>('add_tag');
  const [ruleActionValue, setRuleActionValue] = useState('');

  // CSV + SHA-256 export & verification
  const [csvScope, setCsvScope] = useState<'active' | 'all'>('active');
  const [csvExports, setCsvExports] = useState<
    Array<{filename: string; rows: number; bytes: number; sha256: string}>
  >([]);
  const [verifyFileInfo, setVerifyFileInfo] = useState<{name: string; bytes: number; content: string} | null>(null);
  const [verifyExpectedInput, setVerifyExpectedInput] = useState('');
  const [verifyResult, setVerifyResult] = useState<{
    actualHex: string;
    expectedHex: string;
    valid: boolean | null;
  } | null>(null);

  const encFileRef = useRef<HTMLInputElement | null>(null);
  const jsonFileRef = useRef<HTMLInputElement | null>(null);
  const verifyCsvRef = useRef<HTMLInputElement | null>(null);
  const verifyHashRef = useRef<HTMLInputElement | null>(null);

  const handleCreateProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProfileName.trim()) return;
    createProfile(newProfileName.trim());
    setNewProfileName('');
  };

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pinInput.trim().length < 4) {
      showNotice('PIN must be at least 4 digits');
      return;
    }
    await setAppPin(pinInput.trim());
    setPinInput('');
    showNotice('App lock PIN saved');
  };

  const handleAddAutomation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProfile || !ruleMatch.trim() || !ruleActionValue.trim()) return;
    saveAutomation({
      id: uid('auto'),
      profileId: activeProfile.id,
      name: ruleName.trim() || `${ruleMatch.trim()} → ${ruleActionValue.trim()}`,
      triggerType: ruleTrigger,
      triggerMatch: ruleMatch.trim(),
      actionType: ruleAction,
      actionValue: ruleActionValue.trim(),
      enabled: true,
      createdAtUtc: Date.now(),
    });
    setRuleName('');
    setRuleMatch('');
    setRuleActionValue('');
    showNotice('Automation rule added');
  };

  const handleEncryptedExport = async () => {
    if (!db) return;
    if (backupPass.length < 4) {
      showNotice('Enter a passphrase (at least 4 characters)');
      return;
    }
    const bundle = db.exportBundle();
    const env = await encryptBackupPayload(JSON.stringify(bundle), backupPass);
    const blob = new Blob([JSON.stringify(env, null, 2)], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `thadam-backup-${new Date().toISOString().slice(0, 10)}.thadam.json`;
    a.click();
    URL.revokeObjectURL(url);
    showNotice('Encrypted backup downloaded');
  };

  const handleEncryptedRestore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !db) return;
    if (!restorePass) {
      showNotice('Enter your backup passphrase first');
      e.target.value = '';
      return;
    }
    try {
      const text = await file.text();
      const env = JSON.parse(text) as EncryptedEnvelope;
      const plain = await decryptBackupPayload(env, restorePass);
      const bundle = JSON.parse(plain);
      db.importBundle(bundle);
      await db.persistNow();
      refresh();
      showNotice('Encrypted backup restored');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Could not restore backup');
    } finally {
      e.target.value = '';
    }
  };

  const handlePlainJsonExport = () => {
    if (!db) return;
    const bundle = db.exportBundle();
    const blob = new Blob([JSON.stringify(bundle, null, 2)], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `thadam-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showNotice('JSON export downloaded');
  };

  const handlePlainJsonRestore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !db) return;
    try {
      const text = await file.text();
      const bundle = JSON.parse(text);
      db.importBundle(bundle);
      await db.persistNow();
      refresh();
      showNotice('JSON backup restored');
    } catch {
      showNotice('Invalid JSON backup file');
    } finally {
      e.target.value = '';
    }
  };

  const generateOfflineQr = async () => {
    if (!db) return;
    const bundle = db.exportBundle();
    const compactPayload = JSON.stringify({
      app: 'thadam',
      v: 1,
      profile: activeProfile?.name ?? 'Personal',
      ts: Date.now(),
      tasks: bundle.tasks
        .filter((t) => t.profileId === settings.activeProfileId)
        .slice(0, 8)
        .map((t) => ({t: t.title, s: t.status})),
      txCount: bundle.transactions.filter((tx) => tx.profileId === settings.activeProfileId).length,
    });
    const url = await QRCode.toDataURL(compactPayload, {width: 220, margin: 2});
    setQrDataUrl(url);
  };

  useEffect(() => {
    setQrDataUrl(null);
  }, [settings.activeProfileId]);

  const triggerBlobDownload = (content: string, filename: string, mimeType: string) => {
    const blob = new Blob([content], {type: mimeType});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleCsvExport = async (kind: 'transactions' | 'tasks' | 'both') => {
    if (!db) return;
    const dateStamp = new Date().toISOString().slice(0, 10);
    const scopeSuffix =
      csvScope === 'all' ? 'all-profiles' : (activeProfile?.name ?? 'profile').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const bundle = csvScope === 'all' ? db.exportBundle() : null;

    const exportTx = bundle ? bundle.transactions : transactions;
    const exportAcc = bundle ? bundle.accounts : accounts;
    const exportCat = bundle ? bundle.categories : categories;
    const exportTasks = bundle ? bundle.tasks : tasks;
    const exportProjects = bundle ? bundle.projects : projects;
    const exportLogs = bundle ? bundle.timeLogs : timeLogs;
    const exportProfiles = bundle ? bundle.profiles : undefined;

    const results: Array<{filename: string; rows: number; bytes: number; sha256: string}> = [];

    if (kind === 'transactions' || kind === 'both') {
      const csv = exportTransactionsToCsv(exportTx, exportAcc, exportCat, exportProfiles);
      const sha256 = await computeSha256Hex(csv);
      const filename = `thadam-transactions-${scopeSuffix}-${dateStamp}.csv`;
      triggerBlobDownload(csv, filename, 'text/csv;charset=utf-8');
      results.push({
        filename,
        rows: exportTx.length,
        bytes: new TextEncoder().encode(csv).length,
        sha256,
      });
    }

    if (kind === 'tasks' || kind === 'both') {
      const csv = exportTasksHistoryToCsv(exportTasks, exportProjects, exportLogs, exportProfiles);
      const sha256 = await computeSha256Hex(csv);
      const filename = `thadam-tasks-${scopeSuffix}-${dateStamp}.csv`;
      triggerBlobDownload(csv, filename, 'text/csv;charset=utf-8');
      results.push({
        filename,
        rows: exportTasks.length,
        bytes: new TextEncoder().encode(csv).length,
        sha256,
      });
    }

    const manifest = formatSha256Manifest(results);
    const manifestName =
      kind === 'both'
        ? `thadam-checksums-${scopeSuffix}-${dateStamp}.sha256`
        : `${results[0].filename.replace(/\.csv$/, '')}.sha256`;
    triggerBlobDownload(manifest, manifestName, 'text/plain;charset=utf-8');

    setCsvExports(results);
    showNotice(
      kind === 'both'
        ? 'Exported transactions, task history, and SHA-256 manifest'
        : `Exported ${results[0].rows} rows with SHA-256 checksum`
    );
  };

  const handleCopyHash = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showNotice(`${label} copied`);
    } catch {
      showNotice('Clipboard unavailable');
    }
  };

  const handleSelectVerifyCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      setVerifyFileInfo({name: file.name, bytes: file.size, content});
    } catch {
      showNotice('Could not read CSV file');
    } finally {
      e.target.value = '';
    }
  };

  const handleSelectVerifyHashFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      setVerifyExpectedInput(content.trim());
    } catch {
      showNotice('Could not read checksum file');
    } finally {
      e.target.value = '';
    }
  };

  useEffect(() => {
    let cancelled = false;
    if (!verifyFileInfo) {
      setVerifyResult(null);
      return;
    }
    const run = async () => {
      if (!verifyExpectedInput.trim()) {
        const actualHex = await computeSha256Hex(verifyFileInfo.content);
        if (!cancelled) {
          setVerifyResult({actualHex, expectedHex: '', valid: null});
        }
        return;
      }
      const res = await verifyCsvChecksum(verifyFileInfo.content, verifyExpectedInput, verifyFileInfo.name);
      if (!cancelled) {
        setVerifyResult(res);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [verifyFileInfo, verifyExpectedInput]);

  const handleEraseAll = async () => {
    if (eraseConfirmText.trim().toUpperCase() !== 'ERASE') return;
    await eraseAllData();
    setEraseConfirmText('');
    setShowEraseBox(false);
  };

  return (
    <div className="max-w-3xl space-y-6">
      {/* Install PWA Card */}
      {!isInstalled && (isInstallable || isIOS) && (
        <section className="p-5 rounded-xl surface-card flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Smartphone className="w-5 h-5 text-emerald-700 dark:text-emerald-400 mt-0.5 shrink-0" />
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Install Thadam on this device
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Works offline with instant launch from your phone home screen or desktop.
              </p>
            </div>
          </div>
          {isInstallable ? (
            <button
              type="button"
              onClick={install}
              className="h-10 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold whitespace-nowrap shrink-0"
            >
              Install App
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowIOSGuide((v) => !v)}
              className="h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold whitespace-nowrap shrink-0"
            >
              How to Install on iOS
            </button>
          )}
        </section>
      )}

      {showIOSGuide && (
        <div className="p-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-300">
          In Safari, tap the <strong>Share</strong> icon and choose <strong>Add to Home Screen</strong>.
        </div>
      )}

      {/* Family Profiles */}
      <section className="p-5 rounded-xl surface-card space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">Family Profiles</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Keep each family member’s tasks, timers, and accounts separated.
            </p>
          </div>
          <button
            type="button"
            onClick={loadSampleFamilyData}
            className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            Load Sample Data
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {profiles.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => switchProfile(p.id)}
              className={`min-h-[36px] px-3.5 rounded-lg text-xs font-medium border transition-colors ${
                p.id === activeProfile?.id
                  ? 'border-emerald-700 bg-emerald-700/10 text-emerald-800 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              {p.name}
            </button>
          ))}
        </div>

        <form onSubmit={handleCreateProfile} className="flex gap-2">
          <input
            type="text"
            value={newProfileName}
            onChange={(e) => setNewProfileName(e.target.value)}
            placeholder="New family member name"
            className="flex-1 h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          />
          <button
            type="submit"
            className="h-10 px-4 rounded-lg bg-slate-900 dark:bg-slate-700 text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Add Profile</span>
          </button>
        </form>
      </section>

      {/* Locale, Currency, Theme, Timer & Idle Preferences */}
      <section className="p-5 rounded-xl surface-card space-y-4">
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          Language, Currency, Theme & Timers
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label htmlFor="set-locale" className="block text-xs font-medium text-slate-500 mb-1">
              Language
            </label>
            <select
              id="set-locale"
              value={settings.locale ?? 'en'}
              onChange={(e) => updateSettings({locale: e.target.value as LocaleCode})}
              className="w-full h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            >
              {(Object.keys(LOCALE_LABELS) as LocaleCode[]).map((code) => (
                <option key={code} value={code}>
                  {LOCALE_LABELS[code]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="set-currency" className="block text-xs font-medium text-slate-500 mb-1">
              Default Currency
            </label>
            <select
              id="set-currency"
              value={settings.defaultCurrency ?? 'INR'}
              onChange={(e) => updateSettings({defaultCurrency: e.target.value})}
              className="w-full h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            >
              {SUPPORTED_CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="set-fy" className="block text-xs font-medium text-slate-500 mb-1">
              Fiscal Year Start
            </label>
            <select
              id="set-fy"
              value={settings.fiscalStartMonth ?? 4}
              onChange={(e) => updateSettings({fiscalStartMonth: Number(e.target.value) as FiscalYearStartMonth})}
              className="w-full h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            >
              <option value={4}>April – March (India FY)</option>
              <option value={1}>January – December</option>
            </select>
          </div>
          <div>
            <label htmlFor="set-theme" className="block text-xs font-medium text-slate-500 mb-1">
              Theme
            </label>
            <select
              id="set-theme"
              value={settings.theme}
              onChange={(e) => updateSettings({theme: e.target.value as ThemeMode})}
              className="w-full h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            >
              <option value="system">Match device</option>
              <option value="light">Quiet Daylight (Light)</option>
              <option value="dark">Evening Slate (Dark)</option>
              <option value="zen">Zen Focus (Minimal)</option>
            </select>
          </div>
          <div>
            <label htmlFor="set-pomo" className="block text-xs font-medium text-slate-500 mb-1">
              Pomodoro work (min)
            </label>
            <input
              id="set-pomo"
              type="number"
              min={5}
              max={120}
              value={settings.pomodoroWorkMin}
              onChange={(e) => updateSettings({pomodoroWorkMin: Number(e.target.value) || 25})}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
            />
          </div>
          <div>
            <label htmlFor="set-break" className="block text-xs font-medium text-slate-500 mb-1">
              Pomodoro break (min)
            </label>
            <input
              id="set-break"
              type="number"
              min={1}
              max={60}
              value={settings.pomodoroBreakMin}
              onChange={(e) => updateSettings({pomodoroBreakMin: Number(e.target.value) || 5})}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
            />
          </div>
          <div>
            <label htmlFor="set-idle" className="block text-xs font-medium text-slate-500 mb-1">
              Idle prompt after (min)
            </label>
            <input
              id="set-idle"
              type="number"
              min={1}
              max={120}
              value={settings.idleThresholdMin}
              onChange={(e) => updateSettings({idleThresholdMin: Number(e.target.value) || 5})}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
            />
          </div>
          <div>
            <label htmlFor="set-brem" className="block text-xs font-medium text-slate-500 mb-1">
              Break reminder every (min)
            </label>
            <input
              id="set-brem"
              type="number"
              min={15}
              max={240}
              value={settings.breakReminderMin}
              onChange={(e) => updateSettings({breakReminderMin: Number(e.target.value) || 60})}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
            />
          </div>
        </div>
      </section>

      {/* Automations */}
      <section className="p-5 rounded-xl surface-card space-y-4">
        <div className="flex items-center gap-2">
          <Zap className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Local Automations
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Simple offline If/Then triggers evaluated when saving transactions or completing tasks.
            </p>
          </div>
        </div>

        <form onSubmit={handleAddAutomation} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
          <select
            aria-label="Automation trigger"
            value={ruleTrigger}
            onChange={(e) => {
              const t = e.target.value as AutomationRule['triggerType'];
              setRuleTrigger(t);
              if (t === 'task_done_tag') setRuleAction('create_reminder');
            }}
            className="sm:col-span-3 h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
          >
            <option value="tx_note_match">If Tx note contains</option>
            <option value="task_done_tag">If Task done has tag</option>
          </select>
          <input
            type="text"
            value={ruleMatch}
            onChange={(e) => setRuleMatch(e.target.value)}
            placeholder={ruleTrigger === 'tx_note_match' ? 'swiggy, metro...' : 'tax, bill...'}
            className="sm:col-span-3 h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
          />
          <select
            aria-label="Automation action"
            value={ruleAction}
            onChange={(e) => setRuleAction(e.target.value as AutomationRule['actionType'])}
            className="sm:col-span-3 h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
          >
            {ruleTrigger === 'tx_note_match' && <option value="add_tag">Add tag</option>}
            {ruleTrigger === 'tx_note_match' && <option value="set_category">Set category ID</option>}
            <option value="create_reminder">Create tomorrow reminder</option>
          </select>
          <div className="sm:col-span-3 flex gap-1.5">
            <input
              type="text"
              value={ruleActionValue}
              onChange={(e) => setRuleActionValue(e.target.value)}
              placeholder={ruleAction === 'set_category' ? 'cat_id' : 'Value'}
              className="flex-1 min-w-0 h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
            <button
              type="submit"
              aria-label="Add rule"
              className="h-10 w-10 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white flex items-center justify-center shrink-0"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </form>

        {automations.length > 0 && (
          <div className="divide-y divide-[var(--border-hairline)] border-t border-[var(--border-hairline)] pt-2">
            {automations.map((rule) => (
              <div key={rule.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <span className="font-medium text-slate-900 dark:text-slate-100">{rule.name}</span>
                  <span className="ml-2 font-mono text-slate-500">
                    ({rule.triggerType}: "{rule.triggerMatch}" → {rule.actionType}: "{rule.actionValue}")
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => saveAutomation({...rule, enabled: !rule.enabled})}
                    className={`min-h-[36px] px-2.5 rounded-lg border text-xs font-medium ${
                      rule.enabled
                        ? 'border-emerald-700 text-emerald-700 dark:text-emerald-400'
                        : 'border-slate-300 dark:border-slate-700 text-slate-500'
                    }`}
                  >
                    {rule.enabled ? 'Active' : 'Paused'}
                  </button>
                  <button
                    type="button"
                    onClick={() => removeAutomation(rule.id)}
                    aria-label={`Delete ${rule.name}`}
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-400 hover:text-red-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Optional BYOK AI Assistant (Off by Default) */}
      <section className="p-5 rounded-xl surface-card space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Bot className="w-4 h-4 text-slate-500 mt-1 shrink-0" />
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Optional AI Assistant (Off by Default)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Bring your own key or local Ollama endpoint. Keys are stored only in this browser and excluded from all backups. No automatic network requests are ever sent.
              </p>
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs font-medium cursor-pointer shrink-0 min-h-[36px]">
            <input
              type="checkbox"
              checked={Boolean(settings.aiEnabled)}
              onChange={(e) => updateSettings({aiEnabled: e.target.checked})}
              className="w-4 h-4 accent-emerald-700"
            />
            <span>{settings.aiEnabled ? 'Enabled' : 'Disabled'}</span>
          </label>
        </div>

        {settings.aiEnabled && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-[var(--border-hairline)]">
            <div>
              <label htmlFor="ai-provider" className="block text-xs font-medium text-slate-500 mb-1">
                Provider
              </label>
              <select
                id="ai-provider"
                value={settings.aiProvider ?? 'none'}
                onChange={(e) => updateSettings({aiProvider: e.target.value as AiProvider})}
                className="w-full h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="none">Select provider</option>
                <option value="ollama">Local Ollama (Offline)</option>
                <option value="openai">OpenAI-compatible</option>
                <option value="anthropic">Anthropic</option>
                <option value="google">Google Gemini</option>
              </select>
            </div>
            <div>
              <label htmlFor="ai-model" className="block text-xs font-medium text-slate-500 mb-1">
                Model
              </label>
              <input
                id="ai-model"
                type="text"
                value={settings.aiModel ?? ''}
                onChange={(e) => updateSettings({aiModel: e.target.value})}
                placeholder={settings.aiProvider === 'ollama' ? 'llama3.2' : 'Model name'}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
              />
            </div>
            <div>
              <label htmlFor="ai-url" className="block text-xs font-medium text-slate-500 mb-1">
                Endpoint Base URL (optional)
              </label>
              <input
                id="ai-url"
                type="url"
                value={settings.aiBaseUrl ?? ''}
                onChange={(e) => updateSettings({aiBaseUrl: e.target.value})}
                placeholder={settings.aiProvider === 'ollama' ? 'http://localhost:11434' : 'https://...'}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
              />
            </div>
            <div>
              <label htmlFor="ai-key" className="block text-xs font-medium text-slate-500 mb-1">
                Local Key (never exported)
              </label>
              <input
                id="ai-key"
                type="password"
                value={settings.aiApiKey ?? ''}
                onChange={(e) => updateSettings({aiApiKey: e.target.value})}
                placeholder="Stored locally only"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
              />
            </div>
          </div>
        )}
      </section>

      {/* App Lock */}
      <section className="p-5 rounded-xl surface-card space-y-4">
        <div className="flex items-center gap-2">
          <Lock className="w-4 h-4 text-slate-500" />
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">App Lock (PIN)</h2>
        </div>
        <form onSubmit={handleSavePin} className="flex flex-col sm:flex-row gap-2">
          <input
            type="password"
            inputMode="numeric"
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value)}
            placeholder={settings.pinHash ? 'Enter new PIN to change' : 'Set a 4-6 digit PIN'}
            className="flex-1 h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
          />
          <button
            type="submit"
            className="h-10 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
          >
            {settings.pinHash ? 'Update PIN' : 'Enable PIN Lock'}
          </button>
          {settings.pinHash && (
            <button
              type="button"
              onClick={async () => {
                await setAppPin(null);
                showNotice('App lock removed');
              }}
              className="h-10 px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-red-600"
            >
              Remove PIN
            </button>
          )}
        </form>
      </section>

      {/* Encrypted Backup, Export & Offline QR */}
      <section className="p-5 rounded-xl surface-card space-y-5">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Encrypted Backup, Restore & Offline QR
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Protected locally with AES-256-GCM and PBKDF2-SHA256. Never uploaded anywhere.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label htmlFor="bk-pass" className="block text-xs font-medium text-slate-500">
              Export encrypted `.thadam.json`
            </label>
            <div className="flex gap-2">
              <input
                id="bk-pass"
                type="password"
                value={backupPass}
                onChange={(e) => setBackupPass(e.target.value)}
                placeholder="Backup passphrase"
                className="flex-1 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
              <button
                type="button"
                onClick={handleEncryptedExport}
                className="h-9 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Backup</span>
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <label htmlFor="rs-pass" className="block text-xs font-medium text-slate-500">
              Restore encrypted `.thadam.json`
            </label>
            <div className="flex gap-2">
              <input
                id="rs-pass"
                type="password"
                value={restorePass}
                onChange={(e) => setRestorePass(e.target.value)}
                placeholder="Backup passphrase"
                className="flex-1 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
              <input ref={encFileRef} type="file" accept=".json" onChange={handleEncryptedRestore} className="hidden" />
              <button
                type="button"
                onClick={() => encFileRef.current?.click()}
                className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Restore</span>
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[var(--border-hairline)]">
          <button
            type="button"
            onClick={handlePlainJsonExport}
            className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export JSON</span>
          </button>
          <input ref={jsonFileRef} type="file" accept=".json" onChange={handlePlainJsonRestore} className="hidden" />
          <button
            type="button"
            onClick={() => jsonFileRef.current?.click()}
            className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import JSON</span>
          </button>
          <button
            type="button"
            onClick={generateOfflineQr}
            className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center gap-1.5"
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>Generate Offline QR Snapshot</span>
          </button>
        </div>

        {qrDataUrl && (
          <div className="pt-4 border-t border-[var(--border-hairline)] flex flex-col sm:flex-row items-center gap-4">
            <img src={qrDataUrl} alt="Offline QR summary" className="w-40 h-40 rounded-lg bg-white p-1" />
            <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
              <div className="font-semibold text-slate-900 dark:text-slate-100">Offline QR Payload</div>
              <p>
                Scan directly between family devices offline. Companion Rust sync server and Tauri 2 boilerplates are included in the repository.
              </p>
            </div>
          </div>
        )}
      </section>

      {/* CSV Data Export & SHA-256 Checksum Verification */}
      <section className="p-5 rounded-xl surface-card space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              CSV Data Export & Checksum Verification
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Download all transactions and task history as spreadsheet-safe CSV files paired with SHA-256 digests.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 self-start">
            <button
              type="button"
              onClick={() => setCsvScope('active')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                csvScope === 'active'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Active Profile
            </button>
            <button
              type="button"
              onClick={() => setCsvScope('all')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                csvScope === 'all'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              All Family Profiles
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleCsvExport('transactions')}
            className="h-10 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Transactions CSV + .sha256</span>
          </button>
          <button
            type="button"
            onClick={() => handleCsvExport('tasks')}
            className="h-10 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Task History CSV + .sha256</span>
          </button>
          <button
            type="button"
            onClick={() => handleCsvExport('both')}
            className="h-10 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download Both + Manifest</span>
          </button>
        </div>

        {csvExports.length > 0 && (
          <div className="pt-4 border-t border-[var(--border-hairline)] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">Latest Export Checksums</div>
              {csvExports.length > 1 && (
                <button
                  type="button"
                  onClick={() => handleCopyHash(formatSha256Manifest(csvExports), 'SHA-256 manifest')}
                  className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline flex items-center gap-1"
                >
                  <Copy className="w-3 h-3" />
                  <span>Copy Manifest</span>
                </button>
              )}
            </div>
            <div className="divide-y divide-[var(--border-hairline)]">
              {csvExports.map((item) => (
                <div
                  key={item.filename}
                  className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                      {item.filename}
                    </div>
                    <div className="text-xs text-slate-500 font-mono tabular-nums">
                      {item.rows} rows · {item.bytes.toLocaleString('en-IN')} bytes
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300 font-mono break-all">
                      {item.sha256}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyHash(item.sha256, 'SHA-256')}
                    aria-label={`Copy SHA-256 for ${item.filename}`}
                    className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center gap-1 shrink-0 self-start sm:self-center"
                  >
                    <Copy className="w-3 h-3" />
                    <span>Copy</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="pt-4 border-t border-[var(--border-hairline)] space-y-3">
          <div className="flex items-center gap-2">
            <FileCheck2 className="w-4 h-4 text-slate-500" />
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Verify Exported CSV Integrity
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Select a downloaded CSV file and paste its SHA-256 hash or load its `.sha256` manifest to confirm it has not changed.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-slate-500">1. CSV file to check</span>
              <input ref={verifyCsvRef} type="file" accept=".csv,text/csv" onChange={handleSelectVerifyCsv} className="hidden" />
              <button
                type="button"
                onClick={() => verifyCsvRef.current?.click()}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium flex items-center justify-between gap-2"
              >
                <span className="truncate text-left">
                  {verifyFileInfo ? `${verifyFileInfo.name} (${verifyFileInfo.bytes.toLocaleString('en-IN')} B)` : 'Choose .csv file...'}
                </span>
                <Upload className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </button>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="verify-sha-input" className="block text-xs font-medium text-slate-500">
                  2. Expected SHA-256 or manifest
                </label>
                <input
                  ref={verifyHashRef}
                  type="file"
                  accept=".sha256,.txt,text/plain"
                  onChange={handleSelectVerifyHashFile}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => verifyHashRef.current?.click()}
                  className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
                >
                  Load .sha256 file
                </button>
              </div>
              <input
                id="verify-sha-input"
                type="text"
                value={verifyExpectedInput}
                onChange={(e) => setVerifyExpectedInput(e.target.value)}
                placeholder="Paste 64-character SHA-256 digest or manifest line"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
              />
            </div>
          </div>

          {verifyResult && (
            <div
              className={`p-3.5 rounded-lg border text-xs space-y-1.5 ${
                verifyResult.valid === true
                  ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/20 text-emerald-900 dark:text-emerald-200'
                  : verifyResult.valid === false
                    ? 'border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/20 text-red-900 dark:text-red-200'
                    : 'border-[var(--border-hairline)] text-slate-700 dark:text-slate-300'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold">
                {verifyResult.valid === true ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                    <span>Verified: File SHA-256 matches the expected checksum.</span>
                  </>
                ) : verifyResult.valid === false ? (
                  <>
                    <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
                    <span>
                      {verifyResult.expectedHex
                        ? 'Mismatch: File content does not match the expected checksum.'
                        : 'Invalid checksum format: Provide a 64-character SHA-256 hex digest.'}
                    </span>
                  </>
                ) : (
                  <>
                    <FileCheck2 className="w-4 h-4 text-slate-500 shrink-0" />
                    <span>Computed file SHA-256 (enter expected checksum above to verify):</span>
                  </>
                )}
              </div>
              <div className="font-mono text-[11px] break-all">Actual: {verifyResult.actualHex}</div>
              {verifyResult.expectedHex && (
                <div className="font-mono text-[11px] break-all">Expected: {verifyResult.expectedHex}</div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Danger Zone: Real Erase All */}
      <section className="p-5 rounded-xl surface-card border-red-200 dark:border-red-900/60 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-red-700 dark:text-red-400">
            <ShieldAlert className="w-4 h-4" />
            <h2 className="font-display text-base font-semibold">Erase All Data</h2>
          </div>
          {!showEraseBox && (
            <button
              type="button"
              onClick={() => setShowEraseBox(true)}
              className="min-h-[36px] px-3 rounded-lg border border-red-300 dark:border-red-800 text-xs font-semibold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
            >
              Erase Everything...
            </button>
          )}
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-400">
          Permanently wipes your local database, snapshots, PIN, and all profiles from this device.
        </p>

        {showEraseBox && (
          <div className="pt-2 flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={eraseConfirmText}
              onChange={(e) => setEraseConfirmText(e.target.value)}
              placeholder='Type "ERASE" to confirm'
              className="flex-1 h-9 px-3 rounded-lg border border-red-300 dark:border-red-800 bg-white dark:bg-slate-950 text-sm font-mono"
            />
            <button
              type="button"
              disabled={eraseConfirmText.trim().toUpperCase() !== 'ERASE'}
              onClick={handleEraseAll}
              className="h-9 px-4 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-40 text-white text-xs font-semibold"
            >
              Confirm Permanent Erase
            </button>
            <button
              type="button"
              onClick={() => {
                setShowEraseBox(false);
                setEraseConfirmText('');
              }}
              className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs"
            >
              Cancel
            </button>
          </div>
        )}
      </section>
    </div>
  );
};
