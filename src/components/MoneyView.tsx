import React, {useMemo, useRef, useState} from 'react';
import {
  Calendar,
  CheckCircle2,
  CopyPlus,
  Download,
  List,
  Plus,
  Repeat,
  RotateCcw,
  Scale,
  Search,
  Trash2,
  Upload,
  Wallet,
} from 'lucide-react';
import {computeSha256Hex, exportTransactionsToCsv, formatSha256Manifest} from '../core/csv';
import {uid} from '../core/db';
import {parseStatementText, type ImportFormat, type ImportedTransactionCandidate} from '../core/importers';
import {
  SUPPORTED_CURRENCIES,
  computeAccountBalancePaise,
  computeIncomeExpenseSummary,
  convertMinorCurrency,
  formatMinorCurrency,
  parseMoneyAmountToMinor,
} from '../core/money';
import {
  formatDateShort,
  formatTimeShort,
  getDaysInMonth,
  getLocalDateKey,
  getLocalDateParts,
  getLocalMonthBoundsUtc,
} from '../core/time';
import type {AccountKind, BudgetPeriod, CategoryKind, RepeatRule, Transaction, TransactionType} from '../core/types';
import {useThadam} from '../state/ThadamContext';

type MoneyTab = 'ledger' | 'accounts' | 'budgets' | 'templates' | 'categories';
type LedgerMode = 'timeline' | 'calendar' | 'trash';

export const MoneyView: React.FC = () => {
  const {
    accounts,
    categories,
    transactions,
    deletedTransactions,
    templates,
    budgets,
    exchangeRates,
    settings,
    setQuickMoneyOpen,
    saveAccount,
    removeAccount,
    removeTransaction,
    restoreTransaction,
    saveTransaction,
    importTransactionsBatch,
    saveCategory,
    saveTemplate,
    removeTemplate,
    runTemplateNow,
    saveBudget,
    removeBudget,
    saveExchangeRate,
    showNotice,
  } = useThadam();

  const baseCur = (settings.defaultCurrency ?? 'INR').toUpperCase();
  const [tab, setTab] = useState<MoneyTab>('ledger');
  const [ledgerMode, setLedgerMode] = useState<LedgerMode>('timeline');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | TransactionType>('all');
  const [accountFilter, setAccountFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'date_desc' | 'amount_desc' | 'amount_asc'>('date_desc');

  // Statement Importer Modal State
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [importCandidates, setImportCandidates] = useState<ImportedTransactionCandidate[] | null>(null);
  const [importTargetAccId, setImportTargetAccId] = useState('');
  const [importSkipDupes, setImportSkipDupes] = useState(true);
  const [importFormatChoice, setImportFormatChoice] = useState<ImportFormat>('auto');
  const [importRawText, setImportRawText] = useState('');

  // Account form & reconciliation state
  const [accName, setAccName] = useState('');
  const [accKind, setAccKind] = useState<AccountKind>('bank');
  const [accCurrency, setAccCurrency] = useState(baseCur);
  const [accOpening, setAccOpening] = useState('0');
  const [accParentId, setAccParentId] = useState('');
  const [accCreditLimit, setAccCreditLimit] = useState('');
  const [accStatementDay, setAccStatementDay] = useState('');
  const [reconcileAccId, setReconcileAccId] = useState<string | null>(null);
  const [reconcileActualStr, setReconcileActualStr] = useState('');

  // FX rate form state
  const [fxBase, setFxBase] = useState('USD');
  const [fxQuote, setFxQuote] = useState(baseCur);
  const [fxRateStr, setFxRateStr] = useState('85.50');

  // Budget form state
  const [bdgCatId, setBdgCatId] = useState('');
  const [bdgPeriod, setBdgPeriod] = useState<BudgetPeriod>('monthly');
  const [bdgLimit, setBdgLimit] = useState('');

  // Template / Scheduled form state
  const [tplTitle, setTplTitle] = useState('');
  const [tplType, setTplType] = useState<TransactionType>('expense');
  const [tplAmount, setTplAmount] = useState('');
  const [tplAccId, setTplAccId] = useState('');
  const [tplCatId, setTplCatId] = useState('');
  const [tplRepeat, setTplRepeat] = useState<RepeatRule>('none');

  // Category form state
  const [catName, setCatName] = useState('');
  const [catKind, setCatKind] = useState<CategoryKind>('expense');
  const [catParentId, setCatParentId] = useState('');

  const accMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const filteredTx = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = transactions.filter((tx) => {
      if (typeFilter !== 'all' && tx.type !== typeFilter) return false;
      if (accountFilter !== 'all' && tx.accountId !== accountFilter && tx.toAccountId !== accountFilter) return false;
      if (categoryFilter !== 'all' && tx.categoryId !== categoryFilter) {
        const cat = tx.categoryId ? catMap.get(tx.categoryId) : null;
        if (!cat || cat.parentId !== categoryFilter) return false;
      }
      if (q) {
        const catNameStr = tx.categoryId ? catMap.get(tx.categoryId)?.name ?? '' : '';
        const accNameStr = accMap.get(tx.accountId)?.name ?? '';
        const hay = `${tx.note} ${tx.tags.join(' ')} ${catNameStr} ${accNameStr} ${tx.locationLabel ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortBy === 'amount_desc') {
      return [...list].sort((a, b) => Math.abs(b.amountPaise) - Math.abs(a.amountPaise));
    }
    if (sortBy === 'amount_asc') {
      return [...list].sort((a, b) => Math.abs(a.amountPaise) - Math.abs(b.amountPaise));
    }
    return list;
  }, [accMap, accountFilter, catMap, categoryFilter, search, sortBy, transactions, typeFilter]);

  const summary = useMemo(
    () => computeIncomeExpenseSummary(filteredTx, {baseCurrency: baseCur, rates: exchangeRates}),
    [baseCur, exchangeRates, filteredTx]
  );

  const monthBounds = useMemo(() => getLocalMonthBoundsUtc(Date.now()), []);
  const monthTxs = useMemo(
    () => transactions.filter((tx) => tx.occurredUtc >= monthBounds.startUtc && tx.occurredUtc <= monthBounds.endUtc),
    [monthBounds.endUtc, monthBounds.startUtc, transactions]
  );

  const dateParts = getLocalDateParts(Date.now());
  const daysRemaining = Math.max(1, getDaysInMonth(dateParts.year, dateParts.month) - dateParts.day + 1);

  const calendarDays = useMemo(() => {
    const map = new Map<string, {income: number; expense: number; count: number}>();
    for (const tx of filteredTx) {
      const k = getLocalDateKey(tx.occurredUtc);
      const cur = map.get(k) ?? {income: 0, expense: 0, count: 0};
      const val = convertMinorCurrency(Math.abs(tx.amountPaise), tx.currency ?? baseCur, baseCur, exchangeRates);
      if (tx.type === 'income') cur.income += val;
      else if (tx.type === 'expense') cur.expense += val;
      cur.count += 1;
      map.set(k, cur);
    }
    return Array.from(map.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [baseCur, exchangeRates, filteredTx]);

  const accountBalances = useMemo(() => {
    const balMap = new Map<string, number>();
    let assets = 0;
    let liabilities = 0;
    for (const a of accounts) {
      const bal = computeAccountBalancePaise(a.openingBalancePaise, transactions, a.id);
      balMap.set(a.id, bal);
      if (!a.archived && a.includeInOverview !== false) {
        const baseBal = convertMinorCurrency(bal, a.currency, baseCur, exchangeRates);
        if (a.kind === 'card' || a.kind === 'debt') {
          liabilities += Math.max(0, -baseBal);
          if (baseBal > 0) assets += baseBal;
        } else {
          assets += baseBal;
        }
      }
    }
    return {balMap, assets, liabilities, netWorth: assets - liabilities};
  }, [accounts, baseCur, exchangeRates, transactions]);

  const handleExportCsv = async () => {
    const dateStamp = new Date().toISOString().slice(0, 10);
    const filename = `thadam-ledger-${dateStamp}.csv`;
    const csv = exportTransactionsToCsv(filteredTx, accounts, categories);
    const sha256 = await computeSha256Hex(csv);
    const manifest = formatSha256Manifest([{filename, sha256}]);

    const blob = new Blob([csv], {type: 'text/csv;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    const shaBlob = new Blob([manifest], {type: 'text/plain;charset=utf-8'});
    const shaUrl = URL.createObjectURL(shaBlob);
    const a2 = document.createElement('a');
    a2.href = shaUrl;
    a2.download = `thadam-ledger-${dateStamp}.sha256`;
    a2.click();
    setTimeout(() => URL.revokeObjectURL(shaUrl), 1000);

    showNotice(`Exported ${filteredTx.length} transactions (SHA-256: ${sha256.slice(0, 12)}…)`);
  };

  const handleSelectImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const parsed = parseStatementText(text, {
      format: 'auto',
      defaultCurrency: baseCur,
      categories,
      existingTransactions: transactions,
    });
    if (parsed.length === 0) {
      showNotice('No transactions recognized in file');
      e.target.value = '';
      return;
    }
    setImportRawText(text);
    setImportFormatChoice(parsed[0].detectedFormat);
    setImportCandidates(parsed);
    setImportTargetAccId(accounts[0]?.id ?? '');
    e.target.value = '';
  };

  const handleReParseImport = (nextFmt: ImportFormat) => {
    setImportFormatChoice(nextFmt);
    if (!importRawText) return;
    const parsed = parseStatementText(importRawText, {
      format: nextFmt,
      defaultCurrency: baseCur,
      categories,
      existingTransactions: transactions,
    });
    setImportCandidates(parsed);
  };

  const handleConfirmImport = () => {
    if (!importCandidates) return;
    let targetId = importTargetAccId || accounts[0]?.id;
    if (!targetId) {
      const createdId = uid('acc');
      saveAccount({
        id: createdId,
        profileId: settings.activeProfileId,
        name: 'Imported Bank',
        kind: 'bank',
        openingBalancePaise: 0,
        currency: baseCur,
        archived: false,
        createdAtUtc: Date.now(),
      });
      targetId = createdId;
    }
    const rowsToImport = importSkipDupes ? importCandidates.filter((c) => !c.isDuplicate) : importCandidates;
    importTransactionsBatch(rowsToImport, targetId);
    setImportCandidates(null);
    setImportRawText('');
  };

  const handleRepeatTx = (tx: Transaction) => {
    const now = Date.now();
    saveTransaction({
      ...tx,
      id: uid('tx'),
      occurredUtc: now,
      createdAtUtc: now,
      reconciled: false,
    });
    showNotice('Repeated entry today');
  };

  const handleAddAccount = (e: React.FormEvent) => {
    e.preventDefault();
    if (!accName.trim()) return;
    let opening = 0;
    try {
      opening = parseMoneyAmountToMinor(accOpening || '0', accCurrency);
    } catch {
      showNotice('Enter a valid opening balance');
      return;
    }
    let creditLimitPaise: number | null = null;
    if (accKind === 'card' && accCreditLimit.trim()) {
      try {
        creditLimitPaise = Math.abs(parseMoneyAmountToMinor(accCreditLimit, accCurrency));
      } catch {
        // ignore invalid optional limit
      }
    }
    saveAccount({
      id: uid('acc'),
      profileId: settings.activeProfileId,
      name: accName.trim(),
      kind: accKind,
      openingBalancePaise: opening,
      currency: accCurrency,
      archived: false,
      createdAtUtc: Date.now(),
      parentId: accParentId || null,
      includeInOverview: true,
      creditLimitPaise,
      statementDay: accStatementDay ? Number.parseInt(accStatementDay, 10) : null,
    });
    setAccName('');
    setAccOpening('0');
    setAccCreditLimit('');
    setAccStatementDay('');
    showNotice('Account added');
  };

  const handleReconcileSubmit = (accId: string) => {
    const acc = accMap.get(accId);
    if (!acc) return;
    let targetMinor = 0;
    try {
      targetMinor = parseMoneyAmountToMinor(reconcileActualStr, acc.currency);
    } catch {
      showNotice('Enter a valid reconciled balance');
      return;
    }
    const currentMinor = accountBalances.balMap.get(accId) ?? 0;
    const diffMinor = targetMinor - currentMinor;
    const now = Date.now();
    if (diffMinor !== 0) {
      saveTransaction({
        id: uid('tx'),
        profileId: settings.activeProfileId,
        type: 'adjustment',
        amountPaise: diffMinor,
        accountId: acc.id,
        toAccountId: null,
        categoryId: null,
        occurredUtc: now,
        note: `Reconciliation adjustment (${formatMinorCurrency(targetMinor, acc.currency)})`,
        tags: ['reconciled'],
        templateId: null,
        createdAtUtc: now,
        currency: acc.currency,
        reconciled: true,
      });
    }
    saveAccount({...acc, lastReconciledUtc: now});
    setReconcileAccId(null);
    setReconcileActualStr('');
    showNotice(`Reconciled ${acc.name}`);
  };

  const handleSaveFxRate = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number.parseFloat(fxRateStr);
    if (!Number.isFinite(num) || num <= 0 || fxBase === fxQuote) {
      showNotice('Enter a valid positive FX rate');
      return;
    }
    saveExchangeRate({
      id: `fx_${fxBase}_${fxQuote}`,
      baseCurrency: fxBase,
      quoteCurrency: fxQuote,
      rateMicros: Math.round(num * 1_000_000),
      updatedAtUtc: Date.now(),
      source: 'manual',
    });
  };

  const handleAddBudget = (e: React.FormEvent) => {
    e.preventDefault();
    let limit = 0;
    try {
      limit = parseMoneyAmountToMinor(bdgLimit, baseCur);
    } catch {
      showNotice('Enter a valid budget limit');
      return;
    }
    if (limit <= 0) return;
    saveBudget({
      id: uid('bdg'),
      profileId: settings.activeProfileId,
      categoryId: bdgCatId || null,
      period: bdgPeriod,
      limitPaise: limit,
      createdAtUtc: Date.now(),
    });
    setBdgLimit('');
    showNotice('Budget saved');
  };

  const handleAddTemplate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!tplTitle.trim()) return;
    const accId = tplAccId || accounts[0]?.id;
    if (!accId) {
      showNotice('Create an account first');
      return;
    }
    const accCur = accMap.get(accId)?.currency ?? baseCur;
    let paise = 0;
    try {
      paise = parseMoneyAmountToMinor(tplAmount, accCur);
    } catch {
      showNotice('Enter a valid amount');
      return;
    }
    saveTemplate({
      id: uid('tpl'),
      profileId: settings.activeProfileId,
      title: tplTitle.trim(),
      type: tplType,
      amountPaise: Math.abs(paise),
      accountId: accId,
      toAccountId: null,
      categoryId: tplCatId || null,
      note: tplTitle.trim(),
      tags: [],
      repeatRule: tplRepeat,
      nextRunUtc: tplRepeat !== 'none' ? Date.now() + 24 * 60 * 60 * 1000 : null,
      isScheduled: tplRepeat !== 'none',
    });
    setTplTitle('');
    setTplAmount('');
    showNotice('Template saved');
  };

  const handleAddCategory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    saveCategory({
      id: uid('cat'),
      profileId: settings.activeProfileId,
      parentId: catParentId || null,
      kind: catKind,
      name: catName.trim(),
      color: '#15803D',
      sortOrder: categories.length + 1,
    });
    setCatName('');
    showNotice('Category added');
  };

  return (
    <div className="space-y-5">
      {/* Sub-navigation & Primary Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#EFEFE9] dark:bg-slate-800 self-start">
          {([
            ['ledger', 'Transactions'],
            ['accounts', 'Accounts'],
            ['budgets', 'Budgets'],
            ['templates', 'Templates'],
            ['categories', 'Categories'],
          ] as Array<[MoneyTab, string]>).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`min-h-[36px] px-3 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                tab === id
                  ? 'bg-white dark:bg-slate-900 text-[#14181F] dark:text-slate-100 shadow-xs'
                  : 'text-[#525B66] dark:text-slate-400'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setQuickMoneyOpen(true)}
          className="h-10 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1.5 self-start sm:self-auto whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>New Entry</span>
        </button>
      </div>

      {/* Statement Import Preview Modal */}
      {importCandidates && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-2xl surface-card rounded-2xl p-5 max-h-[88vh] flex flex-col gap-4 shadow-xl">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold">Import Statement Preview</h2>
                <p className="text-xs text-[#525B66] dark:text-slate-400">
                  {importCandidates.length} rows detected · {importCandidates.filter((c) => c.isDuplicate).length} potential duplicates
                </p>
              </div>
              <select
                aria-label="Statement format"
                value={importFormatChoice}
                onChange={(e) => handleReParseImport(e.target.value as ImportFormat)}
                className="h-9 px-2.5 rounded-lg border border-[#E5E5E0] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium"
              >
                <option value="upi_india">India UPI (GPay/PhonePe/Paytm)</option>
                <option value="indian_bank_csv">Indian Bank CSV (HDFC/SBI/ICICI)</option>
                <option value="brokerage_india">India Brokerage (Zerodha/Groww)</option>
                <option value="thadam_csv">Thadam CSV</option>
                <option value="ofx">OFX / QFX</option>
                <option value="qif">QIF</option>
                <option value="mt940">MT940</option>
                <option value="beancount">Beancount</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                aria-label="Target account"
                value={importTargetAccId}
                onChange={(e) => setImportTargetAccId(e.target.value)}
                className="h-10 px-2.5 rounded-lg border border-[#E5E5E0] dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    Import into: {a.name} ({a.currency})
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer px-2">
                <input
                  type="checkbox"
                  checked={importSkipDupes}
                  onChange={(e) => setImportSkipDupes(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-700"
                />
                <span>Skip likely duplicates automatically</span>
              </label>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#E5E5E0] dark:divide-[#1F2937] border border-[#E5E5E0] dark:border-[#1F2937] rounded-xl">
              {importCandidates.slice(0, 60).map((row) => (
                <div
                  key={row.id}
                  className={`px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs ${
                    row.isDuplicate && importSkipDupes ? 'opacity-45' : ''
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-medium truncate">{row.note}</div>
                    <div className="text-[#525B66] dark:text-slate-400 font-mono">
                      {formatDateShort(row.occurredUtc)} · {row.type}
                      {row.isDuplicate ? ' · likely duplicate' : ''}
                    </div>
                  </div>
                  <span className="font-mono tabular-nums font-semibold shrink-0">{row.previewAmount}</span>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setImportCandidates(null);
                  setImportRawText('');
                }}
                className="h-10 px-4 rounded-lg border border-[#E5E5E0] dark:border-slate-700 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmImport}
                className="h-10 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
              >
                Import {importSkipDupes ? importCandidates.filter((c) => !c.isDuplicate).length : importCandidates.length} Entries
              </button>
            </div>
          </div>
        </div>
      )}

      {tab === 'ledger' && (
        <div className="space-y-4">
          {/* Summary Bar */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-xl surface-card">
              <div className="text-xs text-[#525B66] dark:text-slate-400">Income ({baseCur})</div>
              <div className="mt-1 font-mono tabular-nums text-lg font-bold text-emerald-700 dark:text-emerald-400">
                {formatMinorCurrency(summary.incomePaise, baseCur)}
              </div>
            </div>
            <div className="p-3.5 rounded-xl surface-card">
              <div className="text-xs text-[#525B66] dark:text-slate-400">Expenses ({baseCur})</div>
              <div className="mt-1 font-mono tabular-nums text-lg font-bold">
                {formatMinorCurrency(summary.expensePaise, baseCur)}
              </div>
            </div>
            <div className="p-3.5 rounded-xl surface-card">
              <div className="text-xs text-[#525B66] dark:text-slate-400">Net Cashflow</div>
              <div className="mt-1 font-mono tabular-nums text-lg font-bold">
                {formatMinorCurrency(summary.netPaise, baseCur, {showPlus: true})}
              </div>
            </div>
            <div className="p-3.5 rounded-xl surface-card">
              <div className="text-xs text-[#525B66] dark:text-slate-400">Transfers (Excluded)</div>
              <div className="mt-1 font-mono tabular-nums text-lg font-bold text-[#525B66]">
                {formatMinorCurrency(summary.transferVolumePaise, baseCur)}
              </div>
            </div>
          </div>

          {/* Filters, Mode Switcher & Import/Export */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search note, tag, place..."
                  className="h-9 pl-9 pr-3 w-48 rounded-lg border border-[#E5E5E0] dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                />
              </div>
              <select
                aria-label="Filter type"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as 'all' | TransactionType)}
                className="h-9 px-2.5 rounded-lg border border-[#E5E5E0] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
              >
                <option value="all">All Types</option>
                <option value="expense">Expense</option>
                <option value="income">Income</option>
                <option value="transfer">Transfer</option>
                <option value="adjustment">Adjustment</option>
              </select>
              <select
                aria-label="Filter account"
                value={accountFilter}
                onChange={(e) => setAccountFilter(e.target.value)}
                className="h-9 px-2.5 rounded-lg border border-[#E5E5E0] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
              >
                <option value="all">All Accounts</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="h-9 px-2.5 rounded-lg border border-[#E5E5E0] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
              >
                <option value="all">All Categories</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.parentId ? `  ${c.name}` : c.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Sort transactions"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                className="h-9 px-2.5 rounded-lg border border-[#E5E5E0] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
              >
                <option value="date_desc">Newest First</option>
                <option value="amount_desc">Largest Amount</option>
                <option value="amount_asc">Smallest Amount</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 p-1 rounded-lg bg-[#EFEFE9] dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setLedgerMode('timeline')}
                  className={`h-8 px-2.5 rounded-md text-xs font-medium flex items-center gap-1 ${
                    ledgerMode === 'timeline' ? 'bg-white dark:bg-slate-900 shadow-xs' : 'text-[#525B66]'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                  <span>List</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLedgerMode('calendar')}
                  className={`h-8 px-2.5 rounded-md text-xs font-medium flex items-center gap-1 ${
                    ledgerMode === 'calendar' ? 'bg-white dark:bg-slate-900 shadow-xs' : 'text-[#525B66]'
                  }`}
                >
                  <Calendar className="w-3.5 h-3.5" />
                  <span>By Day</span>
                </button>
                {deletedTransactions.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setLedgerMode('trash')}
                    className={`h-8 px-2.5 rounded-md text-xs font-medium ${
                      ledgerMode === 'trash' ? 'bg-white dark:bg-slate-900 shadow-xs' : 'text-[#525B66]'
                    }`}
                  >
                    Trash ({deletedTransactions.length})
                  </button>
                )}
              </div>

              <input
                ref={importInputRef}
                type="file"
                accept=".csv,.ofx,.qfx,.qif,.mt940,.sta,.beancount,.txt"
                onChange={handleSelectImportFile}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                className="h-9 px-3 rounded-lg surface-card text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Import Statement</span>
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                className="h-9 px-3 rounded-lg surface-card text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
            </div>
          </div>

          {ledgerMode === 'timeline' && (
            <div className="surface-card rounded-xl divide-y divide-[#E5E5E0] dark:divide-[#1F2937]">
              {filteredTx.length === 0 ? (
                <div className="p-10 text-center text-sm text-[#525B66]">
                  No money entries match your filter. Tap New Entry to record income, expenses, or transfers.
                </div>
              ) : (
                filteredTx.map((tx) => {
                  const cat = tx.categoryId ? catMap.get(tx.categoryId) : null;
                  const parentCat = cat?.parentId ? catMap.get(cat.parentId) : null;
                  const acc = accMap.get(tx.accountId);
                  const toAcc = tx.toAccountId ? accMap.get(tx.toAccountId) : null;
                  const cur = tx.currency ?? acc?.currency ?? baseCur;

                  return (
                    <div key={tx.id} className="px-4 py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-medium truncate">{tx.note || cat?.name || tx.type}</div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-[#525B66] dark:text-slate-400">
                          <span className="capitalize">{tx.type}</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {tx.type === 'transfer' && toAcc
                              ? `${acc?.name ?? ''} → ${toAcc.name}`
                              : `${parentCat ? `${parentCat.name} / ` : ''}${cat?.name ?? 'Adjustment'} · ${acc?.name ?? ''}`}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">
                            {formatDateShort(tx.occurredUtc)} {formatTimeShort(tx.occurredUtc)}
                          </span>
                          {tx.locationLabel && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{tx.locationLabel}</span>
                            </>
                          )}
                          {tx.tags.length > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{tx.tags.map((tg) => `#${tg}`).join(' ')}</span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`font-mono tabular-nums text-sm font-semibold mr-1 ${
                            tx.type === 'income'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : tx.type === 'expense'
                                ? ''
                                : 'text-[#525B66]'
                          }`}
                        >
                          {tx.type === 'income' ? '+' : tx.type === 'expense' ? '-' : ''}
                          {formatMinorCurrency(Math.abs(tx.amountPaise), cur)}
                        </span>
                        <button
                          type="button"
                          onClick={() => saveTransaction({...tx, reconciled: !tx.reconciled})}
                          title={tx.reconciled ? 'Reconciled' : 'Mark reconciled'}
                          aria-label="Toggle reconciled"
                          className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg transition-colors ${
                            tx.reconciled
                              ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30'
                              : 'text-slate-400 hover:text-slate-700'
                          }`}
                        >
                          <CheckCircle2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRepeatTx(tx)}
                          title="Repeat today"
                          aria-label="Repeat entry today"
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-emerald-700"
                        >
                          <CopyPlus className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeTransaction(tx.id)}
                          aria-label="Delete entry"
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {ledgerMode === 'calendar' && (
            <div className="surface-card rounded-xl divide-y divide-[#E5E5E0] dark:divide-[#1F2937]">
              {calendarDays.length === 0 ? (
                <div className="p-8 text-center text-sm text-[#525B66]">No entries in this view.</div>
              ) : (
                calendarDays.map(([dateKey, d]) => (
                  <div key={dateKey} className="px-4 py-3 flex items-center justify-between gap-4 text-sm">
                    <div>
                      <div className="font-mono font-semibold">{dateKey}</div>
                      <div className="text-xs text-[#525B66]">{d.count} entries</div>
                    </div>
                    <div className="flex items-center gap-4 font-mono tabular-nums text-xs">
                      <span className="text-emerald-700 dark:text-emerald-400">
                        +{formatMinorCurrency(d.income, baseCur)}
                      </span>
                      <span>-{formatMinorCurrency(d.expense, baseCur)}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {ledgerMode === 'trash' && (
            <div className="surface-card rounded-xl divide-y divide-[#E5E5E0] dark:divide-[#1F2937]">
              {deletedTransactions.map((tx) => (
                <div key={tx.id} className="px-4 py-3 flex items-center justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <div className="font-medium truncate">{tx.note || tx.type}</div>
                    <div className="text-xs text-[#525B66] font-mono">
                      {formatDateShort(tx.occurredUtc)} · {formatMinorCurrency(Math.abs(tx.amountPaise), tx.currency ?? baseCur)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => restoreTransaction(tx.id)}
                    className="h-9 px-3 rounded-lg border border-[#E5E5E0] dark:border-slate-700 text-xs font-medium flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Restore</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'accounts' && (
        <div className="space-y-5">
          {/* Assets / Liabilities / Net Worth Strip */}
          <div className="grid grid-cols-3 gap-3">
            <div className="p-4 rounded-xl surface-card">
              <div className="text-xs text-[#525B66]">Total Assets</div>
              <div className="mt-1 font-mono tabular-nums text-lg font-bold text-emerald-700 dark:text-emerald-400">
                {formatMinorCurrency(accountBalances.assets, baseCur)}
              </div>
            </div>
            <div className="p-4 rounded-xl surface-card">
              <div className="text-xs text-[#525B66]">Liabilities</div>
              <div className="mt-1 font-mono tabular-nums text-lg font-bold">
                {formatMinorCurrency(accountBalances.liabilities, baseCur)}
              </div>
            </div>
            <div className="p-4 rounded-xl surface-card">
              <div className="text-xs text-[#525B66]">Net Worth ({baseCur})</div>
              <div className="mt-1 font-mono tabular-nums text-lg font-bold">
                {formatMinorCurrency(accountBalances.netWorth, baseCur)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 surface-card rounded-xl divide-y divide-[#E5E5E0] dark:divide-[#1F2937]">
              {accounts.length === 0 ? (
                <div className="p-8 text-center text-sm text-[#525B66]">
                  No accounts added yet. Add a Bank, Cash, UPI Wallet, or Card on the right.
                </div>
              ) : (
                accounts.map((a) => {
                  const bal = accountBalances.balMap.get(a.id) ?? 0;
                  const parent = a.parentId ? accMap.get(a.parentId) : null;
                  const isReconciling = reconcileAccId === a.id;

                  return (
                    <div key={a.id} className="p-4 space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-lg bg-[#EFEFE9] dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 shrink-0">
                            <Wallet className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-semibold truncate">
                              {parent ? `${parent.name} / ` : ''}
                              {a.name}
                            </div>
                            <div className="text-xs text-[#525B66] dark:text-slate-400">
                              <span className="capitalize">{a.kind}</span> · {a.currency}
                              {a.lastReconciledUtc ? ` · Reconciled ${formatDateShort(a.lastReconciledUtc)}` : ''}
                              {a.creditLimitPaise
                                ? ` · Avail ${formatMinorCurrency(Math.max(0, a.creditLimitPaise + bal), a.currency)}`
                                : ''}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono tabular-nums text-base font-bold">
                            {formatMinorCurrency(bal, a.currency)}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setReconcileAccId(isReconciling ? null : a.id);
                              setReconcileActualStr('');
                            }}
                            title="Reconcile statement balance"
                            aria-label={`Reconcile ${a.name}`}
                            className="min-h-[36px] px-2.5 rounded-lg border border-[#E5E5E0] dark:border-slate-700 text-xs font-medium flex items-center gap-1"
                          >
                            <Scale className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">Reconcile</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => removeAccount(a.id)}
                            aria-label={`Delete ${a.name}`}
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {isReconciling && (
                        <div className="pt-2 border-t border-[#E5E5E0] dark:border-[#1F2937] flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={reconcileActualStr}
                            onChange={(e) => setReconcileActualStr(e.target.value)}
                            placeholder={`Actual ${a.currency} balance`}
                            className="flex-1 min-w-[160px] h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm"
                          />
                          <button
                            type="button"
                            onClick={() => handleReconcileSubmit(a.id)}
                            className="h-9 px-3 rounded-lg bg-emerald-700 text-white text-xs font-semibold"
                          >
                            Adjust & Reconcile
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <div className="lg:col-span-5 space-y-5">
              <form onSubmit={handleAddAccount} className="surface-card rounded-xl p-5 space-y-4">
                <div>
                  <h3 className="font-display text-base font-semibold">Add Account</h3>
                  <p className="text-xs text-[#525B66] mt-0.5">
                    Nickname only. Never enter bank account numbers, card numbers, or passwords.
                  </p>
                </div>
                <input
                  type="text"
                  required
                  value={accName}
                  onChange={(e) => setAccName(e.target.value)}
                  placeholder="Account name (e.g. Salary Bank, USD Travel)"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
                <div className="grid grid-cols-2 gap-3">
                  <select
                    aria-label="Account type"
                    value={accKind}
                    onChange={(e) => setAccKind(e.target.value as AccountKind)}
                    className="h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value="bank">Bank / Checking</option>
                    <option value="cash">Cash</option>
                    <option value="wallet">UPI / Wallet</option>
                    <option value="card">Credit Card</option>
                    <option value="savings">Savings</option>
                    <option value="debt">Debt / Loan</option>
                    <option value="investment">Investment</option>
                    <option value="other">Other</option>
                  </select>
                  <select
                    aria-label="Currency"
                    value={accCurrency}
                    onChange={(e) => setAccCurrency(e.target.value)}
                    className="h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                  >
                    {SUPPORTED_CURRENCIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} ({c.symbol.trim()})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={accOpening}
                    onChange={(e) => setAccOpening(e.target.value)}
                    placeholder="Opening balance"
                    className="h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono tabular-nums"
                  />
                  <select
                    aria-label="Parent account"
                    value={accParentId}
                    onChange={(e) => setAccParentId(e.target.value)}
                    className="h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value="">Top-level account</option>
                    {accounts.filter((a) => !a.parentId).map((p) => (
                      <option key={p.id} value={p.id}>
                        Under: {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                {accKind === 'card' && (
                  <div className="grid grid-cols-2 gap-3">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={accCreditLimit}
                      onChange={(e) => setAccCreditLimit(e.target.value)}
                      placeholder="Credit limit"
                      className="h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                    />
                    <input
                      type="number"
                      min={1}
                      max={31}
                      value={accStatementDay}
                      onChange={(e) => setAccStatementDay(e.target.value)}
                      placeholder="Statement day (1-31)"
                      className="h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                    />
                  </div>
                )}
                <button
                  type="submit"
                  className="w-full h-10 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold"
                >
                  Create Account
                </button>
              </form>

              {/* Multi-Currency FX Rates */}
              <form onSubmit={handleSaveFxRate} className="surface-card rounded-xl p-5 space-y-3">
                <h3 className="font-display text-sm font-semibold">Custom FX Rates (Offline)</h3>
                <div className="grid grid-cols-3 gap-2">
                  <select
                    aria-label="FX base currency"
                    value={fxBase}
                    onChange={(e) => setFxBase(e.target.value)}
                    className="h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
                  >
                    {SUPPORTED_CURRENCIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        1 {c.code}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={fxRateStr}
                    onChange={(e) => setFxRateStr(e.target.value)}
                    className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono tabular-nums"
                  />
                  <select
                    aria-label="FX quote currency"
                    value={fxQuote}
                    onChange={(e) => setFxQuote(e.target.value)}
                    className="h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
                  >
                    {SUPPORTED_CURRENCIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="submit"
                  className="w-full h-9 rounded-lg border border-[#E5E5E0] dark:border-slate-700 text-xs font-semibold hover:bg-[#EFEFE9] dark:hover:bg-slate-800"
                >
                  Save FX Rate
                </button>
                {exchangeRates.length > 0 && (
                  <div className="pt-2 divide-y divide-[#E5E5E0] dark:divide-[#1F2937] text-xs font-mono">
                    {exchangeRates.map((r) => (
                      <div key={r.id} className="py-1.5 flex justify-between">
                        <span>
                          1 {r.baseCurrency} → {r.quoteCurrency}
                        </span>
                        <span>{(r.rateMicros / 1_000_000).toFixed(4)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </form>
            </div>
          </div>
        </div>
      )}

      {tab === 'budgets' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 space-y-3">
            {budgets.length === 0 ? (
              <div className="p-8 rounded-xl surface-card text-center text-sm text-[#525B66]">
                No budgets set yet. Set a monthly limit per category or overall.
              </div>
            ) : (
              budgets.map((b) => {
                const cat = b.categoryId ? catMap.get(b.categoryId) : null;
                const childIds = new Set(
                  categories.filter((c) => c.id === b.categoryId || c.parentId === b.categoryId).map((c) => c.id)
                );
                const spent = monthTxs
                  .filter((tx) => tx.type === 'expense' && (!b.categoryId || (tx.categoryId && childIds.has(tx.categoryId))))
                  .reduce((sum, tx) => sum + convertMinorCurrency(tx.amountPaise, tx.currency ?? baseCur, baseCur, exchangeRates), 0);
                const pct = b.limitPaise > 0 ? Math.min(100, Math.round((spent / b.limitPaise) * 100)) : 0;
                const over = spent > b.limitPaise;
                const safePerDay = Math.max(0, Math.round((b.limitPaise - spent) / daysRemaining));

                return (
                  <div key={b.id} className="p-4 rounded-xl surface-card space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold">
                          {cat?.name ?? 'All Expenses'} ({b.period})
                        </div>
                        <div className="text-xs text-[#525B66] font-mono tabular-nums">
                          {formatMinorCurrency(spent, baseCur)} / {formatMinorCurrency(b.limitPaise, baseCur)} · {pct}% ·{' '}
                          {over
                            ? `Over by ${formatMinorCurrency(spent - b.limitPaise, baseCur)}`
                            : `Safe/day: ${formatMinorCurrency(safePerDay, baseCur)}`}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeBudget(b.id)}
                        aria-label="Remove budget"
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="h-2.5 rounded-full bg-[#EFEFE9] dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          over ? 'bg-red-600' : pct >= 80 ? 'bg-amber-500' : 'bg-emerald-700 dark:bg-emerald-500'
                        }`}
                        style={{width: `${pct}%`}}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <form onSubmit={handleAddBudget} className="lg:col-span-5 surface-card rounded-xl p-5 space-y-4 h-fit">
            <h3 className="font-display text-base font-semibold">Set Budget ({baseCur})</h3>
            <div>
              <label htmlFor="bdg-cat" className="block text-xs font-medium text-[#525B66] mb-1">
                Category
              </label>
              <select
                id="bdg-cat"
                value={bdgCatId}
                onChange={(e) => setBdgCatId(e.target.value)}
                className="w-full h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="">All Household Expenses</option>
                {categories
                  .filter((c) => c.kind === 'expense')
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.parentId ? `  ${c.name}` : c.name}
                    </option>
                  ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="bdg-period" className="block text-xs font-medium text-[#525B66] mb-1">
                  Period
                </label>
                <select
                  id="bdg-period"
                  value={bdgPeriod}
                  onChange={(e) => setBdgPeriod(e.target.value as BudgetPeriod)}
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  <option value="monthly">Monthly</option>
                  <option value="weekly">Weekly</option>
                </select>
              </div>
              <div>
                <label htmlFor="bdg-limit" className="block text-xs font-medium text-[#525B66] mb-1">
                  Limit ({baseCur})
                </label>
                <input
                  id="bdg-limit"
                  type="text"
                  inputMode="decimal"
                  required
                  value={bdgLimit}
                  onChange={(e) => setBdgLimit(e.target.value)}
                  placeholder="10000"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono tabular-nums"
                />
              </div>
            </div>
            <button
              type="submit"
              className="w-full h-10 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold"
            >
              Save Budget
            </button>
          </form>
        </div>
      )}

      {tab === 'templates' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 surface-card rounded-xl divide-y divide-[#E5E5E0] dark:divide-[#1F2937]">
            {templates.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#525B66]">
                Save frequent expenses for one-tap logging or automatic schedules.
              </div>
            ) : (
              templates.map((tpl) => (
                <div key={tpl.id} className="p-4 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold">{tpl.title}</div>
                    <div className="text-xs text-[#525B66] font-mono">
                      {formatMinorCurrency(tpl.amountPaise, accMap.get(tpl.accountId)?.currency ?? baseCur)} · {tpl.type}
                      {tpl.isScheduled ? ` · auto ${tpl.repeatRule.replace('_', ' ')}` : ' · template'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => runTemplateNow(tpl)}
                      className="h-9 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1"
                    >
                      <Repeat className="w-3 h-3" />
                      <span>Log Now</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => removeTemplate(tpl.id)}
                      aria-label={`Delete ${tpl.title}`}
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleAddTemplate} className="lg:col-span-5 surface-card rounded-xl p-5 space-y-4 h-fit">
            <h3 className="font-display text-base font-semibold">New Template / Scheduled Entry</h3>
            <input
              type="text"
              required
              value={tplTitle}
              onChange={(e) => setTplTitle(e.target.value)}
              placeholder="Title (e.g. Monthly Rent or Milk)"
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <select
                aria-label="Template type"
                value={tplType}
                onChange={(e) => setTplType(e.target.value as TransactionType)}
                className="h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="expense">Expense</option>
                <option value="income">Income</option>
              </select>
              <input
                type="text"
                inputMode="decimal"
                required
                value={tplAmount}
                onChange={(e) => setTplAmount(e.target.value)}
                placeholder="Amount"
                className="h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono tabular-nums"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <select
                aria-label="Template account"
                value={tplAccId || accounts[0]?.id || ''}
                onChange={(e) => setTplAccId(e.target.value)}
                className="h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Template repeat rule"
                value={tplRepeat}
                onChange={(e) => setTplRepeat(e.target.value as RepeatRule)}
                className="h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="none">Manual template only</option>
                <option value="daily">Auto Daily</option>
                <option value="weekly">Auto Weekly</option>
                <option value="monthly">Auto Monthly</option>
                <option value="month_end">Auto Month End</option>
              </select>
            </div>
            <select
              aria-label="Template category"
              value={tplCatId}
              onChange={(e) => setTplCatId(e.target.value)}
              className="w-full h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            >
              <option value="">Choose category...</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.parentId ? `  ${c.name}` : c.name}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="w-full h-10 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold"
            >
              Save Template
            </button>
          </form>
        </div>
      )}

      {tab === 'categories' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 surface-card rounded-xl p-5 space-y-5">
            {(['expense', 'income', 'transfer'] as CategoryKind[]).map((kind) => {
              const parents = categories.filter((c) => c.kind === kind && !c.parentId);
              return (
                <div key={kind} className="space-y-2">
                  <h3 className="font-display text-sm font-semibold capitalize">{kind} Categories</h3>
                  <div className="divide-y divide-[#E5E5E0] dark:divide-[#1F2937] border-t border-[#E5E5E0] dark:border-[#1F2937]">
                    {parents.map((p) => {
                      const subs = categories.filter((c) => c.parentId === p.id);
                      return (
                        <div key={p.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                          <span className="text-sm font-medium">{p.name}</span>
                          {subs.length > 0 && (
                            <span className="text-xs text-[#525B66] dark:text-slate-400">
                              {subs.map((s) => s.name).join(' · ')}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          <form onSubmit={handleAddCategory} className="lg:col-span-5 surface-card rounded-xl p-5 space-y-4 h-fit">
            <h3 className="font-display text-base font-semibold">Add Category</h3>
            <input
              type="text"
              required
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="Category name"
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <select
                aria-label="Category kind"
                value={catKind}
                onChange={(e) => {
                  setCatKind(e.target.value as CategoryKind);
                  setCatParentId('');
                }}
                className="h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="expense">Expense</option>
                <option value="income">Income</option>
                <option value="transfer">Transfer</option>
              </select>
              <select
                aria-label="Parent category"
                value={catParentId}
                onChange={(e) => setCatParentId(e.target.value)}
                className="h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="">Top-level category</option>
                {categories
                  .filter((c) => c.kind === catKind && !c.parentId)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      Under: {p.name}
                    </option>
                  ))}
              </select>
            </div>
            <button
              type="submit"
              className="w-full h-10 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold"
            >
              Add Category
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
