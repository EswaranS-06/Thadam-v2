import React, {useMemo, useState} from 'react';
import {Copy, Download, Plus, Trash2} from 'lucide-react';
import {computeSha256Hex, exportTransactionsToCsv, formatSha256Manifest} from '../core/csv';
import {
  computeTransactionStatistics,
  exportInsightsMarkdown,
  exportInsightsMermaidPie,
  filterTransactionsByInsightsQuery,
  getIndianFiscalYearBoundsUtc,
  type InsightsFilterRule,
  type InsightsQuery,
} from '../core/insights';
import {computeIncomeExpenseSummary, convertMinorCurrency, formatMinorCurrency} from '../core/money';
import {
  evaluateMovedAndLateness,
  formatDateShort,
  formatDurationMinutesHuman,
  getLocalDateParts,
  getLocalDayBoundsUtc,
  getLocalMonthBoundsUtc,
  localDateTimeToUtcMs,
} from '../core/time';
import {useThadam} from '../state/ThadamContext';

const DONUT_COLORS = ['#15803d', '#0f766e', '#1d4ed8', '#b45309', '#be123c', '#475569', '#6d28d9'];

export const ReportsView: React.FC = () => {
  const {
    tasks,
    timeLogs,
    projects,
    accounts,
    transactions,
    categories,
    exchangeRates,
    settings,
    showNotice,
  } = useThadam();

  const [range, setRange] = useState<InsightsQuery['dateRange']>('month');
  const [combinator, setCombinator] = useState<'AND' | 'OR'>('AND');
  const [rules, setRules] = useState<InsightsFilterRule[]>([]);
  const [chartTab, setChartTab] = useState<'categories' | 'daily' | 'distribution'>('categories');

  const now = Date.now();
  const baseCur = (settings.defaultCurrency ?? 'INR').toUpperCase();
  const fyMeta = useMemo(() => getIndianFiscalYearBoundsUtc(now), [now]);

  const query: InsightsQuery = useMemo(
    () => ({combinator, dateRange: range, rules}),
    [combinator, range, rules]
  );

  const filteredTxs = useMemo(
    () => filterTransactionsByInsightsQuery(transactions, query, categories, now),
    [categories, now, query, transactions]
  );

  const filteredLogs = useMemo(() => {
    let startUtc = 0;
    let endUtc = Number.MAX_SAFE_INTEGER;
    if (range === 'month') {
      const m = getLocalMonthBoundsUtc(now);
      startUtc = m.startUtc;
      endUtc = m.endUtc;
    } else if (range === '14d') {
      const p = getLocalDateParts(now);
      startUtc = localDateTimeToUtcMs({year: p.year, month: p.month, day: p.day - 13, hour: 0, minute: 0, second: 0});
      endUtc = getLocalDayBoundsUtc(now).endUtc;
    } else if (range === 'fy_india') {
      startUtc = fyMeta.startUtc;
      endUtc = fyMeta.endUtc;
    }
    return timeLogs.filter((l) => l.startedUtc >= startUtc && l.startedUtc <= endUtc);
  }, [fyMeta.endUtc, fyMeta.startUtc, now, range, timeLogs]);

  const moneySummary = useMemo(
    () => computeIncomeExpenseSummary(filteredTxs, {baseCurrency: baseCur, rates: exchangeRates}),
    [baseCur, exchangeRates, filteredTxs]
  );

  const stats = useMemo(
    () => computeTransactionStatistics(filteredTxs, categories, baseCur, exchangeRates),
    [baseCur, categories, exchangeRates, filteredTxs]
  );

  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const categoryBreakdown = useMemo(() => {
    const totals = new Map<string, {name: string; minor: number}>();
    for (const tx of filteredTxs) {
      if (tx.type !== 'expense') continue;
      const cat = tx.categoryId ? catMap.get(tx.categoryId) : null;
      const parent = cat?.parentId ? catMap.get(cat.parentId) : cat;
      const key = parent?.id ?? 'uncat';
      const val = convertMinorCurrency(Math.abs(tx.amountPaise), tx.currency ?? 'INR', baseCur, exchangeRates);
      const prev = totals.get(key) ?? {name: parent?.name ?? 'Uncategorized', minor: 0};
      prev.minor += val;
      totals.set(key, prev);
    }
    return Array.from(totals.values()).sort((a, b) => b.minor - a.minor);
  }, [baseCur, catMap, exchangeRates, filteredTxs]);

  const donutSegments = useMemo(() => {
    const total = categoryBreakdown.reduce((s, c) => s + c.minor, 0);
    if (total <= 0) return [];
    const r = 46;
    const c = 2 * Math.PI * r;
    let offset = 0;
    return categoryBreakdown.slice(0, 7).map((item, idx) => {
      const frac = item.minor / total;
      const dash = frac * c;
      const seg = {
        name: item.name,
        minor: item.minor,
        pct: Math.round(frac * 100),
        color: DONUT_COLORS[idx % DONUT_COLORS.length],
        dasharray: `${dash} ${c - dash}`,
        dashoffset: -offset,
      };
      offset += dash;
      return seg;
    });
  }, [categoryBreakdown]);

  const dailySpend = useMemo(() => {
    const days: Array<{label: string; minor: number}> = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const b = getLocalDayBoundsUtc(d.getTime());
      const minor = filteredTxs
        .filter((tx) => tx.type === 'expense' && tx.occurredUtc >= b.startUtc && tx.occurredUtc <= b.endUtc)
        .reduce(
          (s, tx) => s + convertMinorCurrency(Math.abs(tx.amountPaise), tx.currency ?? 'INR', baseCur, exchangeRates),
          0
        );
      days.push({
        label: new Intl.DateTimeFormat('en-IN', {day: 'numeric', month: 'short'}).format(d),
        minor,
      });
    }
    return days;
  }, [baseCur, exchangeRates, filteredTxs]);
  const maxDailyMinor = Math.max(1, ...dailySpend.map((d) => d.minor));

  const weekdaySpend = useMemo(() => {
    const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const buckets = [0, 0, 0, 0, 0, 0, 0];
    for (const tx of filteredTxs) {
      if (tx.type !== 'expense') continue;
      const wd = new Date(tx.occurredUtc).getDay();
      buckets[wd] += convertMinorCurrency(Math.abs(tx.amountPaise), tx.currency ?? 'INR', baseCur, exchangeRates);
    }
    const maxW = Math.max(1, ...buckets);
    return names.map((name, i) => ({name, minor: buckets[i], pct: Math.round((buckets[i] / maxW) * 100)}));
  }, [baseCur, exchangeRates, filteredTxs]);

  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const taskMap = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);

  const timeByProject = useMemo(() => {
    const map = new Map<string, {name: string; seconds: number; valueMinor: number}>();
    for (const l of filteredLogs) {
      const task = taskMap.get(l.taskId);
      const proj = task?.projectId ? projectMap.get(task.projectId) : null;
      const key = proj?.id ?? 'none';
      const prev = map.get(key) ?? {name: proj?.name ?? 'General', seconds: 0, valueMinor: 0};
      prev.seconds += l.durationSeconds;
      const rate = proj?.hourlyRatePaise ?? 0;
      if (rate > 0) {
        prev.valueMinor += Math.round((l.durationSeconds / 3600) * rate);
      }
      map.set(key, prev);
    }
    return Array.from(map.values()).sort((a, b) => b.seconds - a.seconds);
  }, [filteredLogs, projectMap, taskMap]);

  const punctuality = useMemo(() => {
    const firstLog = new Map<string, number>();
    for (const l of timeLogs) {
      const prev = firstLog.get(l.taskId);
      if (prev === undefined || l.startedUtc < prev) firstLog.set(l.taskId, l.startedUtc);
    }
    let onTime = 0;
    let moved = 0;
    let late = 0;
    for (const t of tasks) {
      if (t.plannedStartUtc === null) continue;
      const actual = firstLog.get(t.id) ?? null;
      const v = evaluateMovedAndLateness(t.originalStartUtc, t.plannedStartUtc, actual);
      if (v.movedMinutes !== 0) moved++;
      if (v.status === 'on_time' || v.status === 'early') onTime++;
      else if (v.status === 'late') late++;
    }
    return {onTime, moved, late};
  }, [tasks, timeLogs]);

  const totalTrackedSeconds = filteredLogs.reduce((s, l) => s + l.durationSeconds, 0);

  const addRule = () => {
    setRules((prev) => [
      ...prev,
      {id: `r_${Date.now()}_${prev.length}`, field: 'note', value: ''},
    ]);
  };

  const updateRule = (id: string, patch: Partial<InsightsFilterRule>) => {
    setRules((prev) => prev.map((r) => (r.id === id ? {...r, ...patch} : r)));
  };

  const removeRule = (id: string) => {
    setRules((prev) => prev.filter((r) => r.id !== id));
  };

  const handleCopyMarkdown = async () => {
    const md = exportInsightsMarkdown(
      `Thadam Insights (${range === 'fy_india' ? fyMeta.label : range})`,
      filteredTxs,
      accounts,
      categories,
      baseCur,
      exchangeRates
    );
    try {
      await navigator.clipboard.writeText(md);
      showNotice('Markdown report copied');
    } catch {
      const blob = new Blob([md], {type: 'text/markdown;charset=utf-8'});
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `thadam-insights-${new Date().toISOString().slice(0, 10)}.md`;
      a.click();
      URL.revokeObjectURL(url);
      showNotice('Markdown report downloaded');
    }
  };

  const handleCopyMermaid = async () => {
    const mmd = exportInsightsMermaidPie(filteredTxs, categories, baseCur, exchangeRates);
    try {
      await navigator.clipboard.writeText(mmd);
      showNotice('Mermaid chart copied');
    } catch {
      showNotice('Clipboard unavailable');
    }
  };

  const handleCsvDownload = async () => {
    const csv = exportTransactionsToCsv(filteredTxs, accounts, categories);
    const sha256 = await computeSha256Hex(csv);
    const filename = `thadam-insights-${new Date().toISOString().slice(0, 10)}.csv`;
    const blob = new Blob([csv], {type: 'text/csv;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);

    const manifest = formatSha256Manifest([{filename, sha256}]);
    const mBlob = new Blob([manifest], {type: 'text/plain;charset=utf-8'});
    const mUrl = URL.createObjectURL(mBlob);
    const ma = document.createElement('a');
    ma.href = mUrl;
    ma.download = `${filename.replace(/\.csv$/, '')}.sha256`;
    ma.click();
    URL.revokeObjectURL(mUrl);
    showNotice(`Exported ${filteredTxs.length} rows + .sha256`);
  };

  const maxBoxplot = Math.max(1, stats.p95Minor);

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            Insights & Analytics
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Distribution metrics, Indian FY analysis, and timesheets in {baseCur}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
            {(
              [
                ['month', 'This Month'],
                ['14d', '14 Days'],
                ['fy_india', fyMeta.label],
                ['all', 'All Time'],
              ] as Array<[InsightsQuery['dateRange'], string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setRange(id)}
                className={`min-h-[36px] px-3 rounded-md text-xs font-medium whitespace-nowrap ${
                  range === id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleCopyMarkdown}
            className="min-h-[36px] px-3 rounded-lg surface-card text-xs font-medium flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>Markdown</span>
          </button>
          <button
            type="button"
            onClick={handleCopyMermaid}
            className="min-h-[36px] px-3 rounded-lg surface-card text-xs font-medium flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>Mermaid</span>
          </button>
          <button
            type="button"
            onClick={handleCsvDownload}
            className="min-h-[36px] px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV + SHA-256</span>
          </button>
        </div>
      </div>

      {/* AND/OR Query Builder */}
      <section className="surface-card rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Query Filter</span>
            <select
              aria-label="Filter combinator"
              value={combinator}
              onChange={(e) => setCombinator(e.target.value as 'AND' | 'OR')}
              className="min-h-[36px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium"
            >
              <option value="AND">Match ALL (AND)</option>
              <option value="OR">Match ANY (OR)</option>
            </select>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {filteredTxs.length} entries
            </span>
          </div>
          <button
            type="button"
            onClick={addRule}
            className="min-h-[36px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Rule</span>
          </button>
        </div>

        {rules.length > 0 && (
          <div className="divide-y divide-[var(--border-hairline)] border-t border-[var(--border-hairline)] pt-2">
            {rules.map((r) => (
              <div key={r.id} className="py-2 flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filter field"
                  value={r.field}
                  onChange={(e) => updateRule(r.id, {field: e.target.value as InsightsFilterRule['field'], value: ''})}
                  className="min-h-[36px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="note">Note contains</option>
                  <option value="type">Type</option>
                  <option value="accountId">Account</option>
                  <option value="categoryId">Category</option>
                  <option value="tag">Tag</option>
                  <option value="minPaise">Min Amount ({baseCur})</option>
                  <option value="maxPaise">Max Amount ({baseCur})</option>
                </select>

                {r.field === 'type' ? (
                  <select
                    aria-label="Type value"
                    value={r.value}
                    onChange={(e) => updateRule(r.id, {value: e.target.value})}
                    className="flex-1 min-w-[160px] min-h-[36px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  >
                    <option value="">Any</option>
                    <option value="expense">Expense</option>
                    <option value="income">Income</option>
                    <option value="transfer">Transfer</option>
                    <option value="adjustment">Adjustment</option>
                  </select>
                ) : r.field === 'accountId' ? (
                  <select
                    aria-label="Account value"
                    value={r.value}
                    onChange={(e) => updateRule(r.id, {value: e.target.value})}
                    className="flex-1 min-w-[160px] min-h-[36px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  >
                    <option value="">Select account</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                ) : r.field === 'categoryId' ? (
                  <select
                    aria-label="Category value"
                    value={r.value}
                    onChange={(e) => updateRule(r.id, {value: e.target.value})}
                    className="flex-1 min-w-[160px] min-h-[36px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  >
                    <option value="">Select category</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type={r.field === 'minPaise' || r.field === 'maxPaise' ? 'number' : 'text'}
                    value={r.value}
                    onChange={(e) => updateRule(r.id, {value: e.target.value})}
                    placeholder={
                      r.field === 'tag'
                        ? 'e.g. upi or groceries'
                        : r.field === 'minPaise' || r.field === 'maxPaise'
                          ? 'Amount'
                          : 'Keyword...'
                    }
                    className="flex-1 min-w-[160px] min-h-[36px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                )}

                <button
                  type="button"
                  onClick={() => removeRule(r.id)}
                  aria-label="Remove rule"
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Primary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 rounded-xl surface-card">
          <div className="text-xs text-slate-500">Income ({baseCur})</div>
          <div className="mt-1 font-mono tabular-nums text-xl font-bold text-emerald-700 dark:text-emerald-400">
            {formatMinorCurrency(moneySummary.incomePaise, baseCur)}
          </div>
        </div>
        <div className="p-4 rounded-xl surface-card">
          <div className="text-xs text-slate-500">Expenses ({baseCur})</div>
          <div className="mt-1 font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-slate-100">
            {formatMinorCurrency(moneySummary.expensePaise, baseCur)}
          </div>
        </div>
        <div className="p-4 rounded-xl surface-card">
          <div className="text-xs text-slate-500">Net Cashflow</div>
          <div
            className={`mt-1 font-mono tabular-nums text-xl font-bold ${
              moneySummary.netPaise >= 0
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {formatMinorCurrency(moneySummary.netPaise, baseCur, {showPlus: true})}
          </div>
        </div>
        <div className="p-4 rounded-xl surface-card">
          <div className="text-xs text-slate-500">Tracked & Schedule</div>
          <div className="mt-1 font-mono tabular-nums text-sm font-semibold text-slate-900 dark:text-slate-100">
            {formatDurationMinutesHuman(Math.round(totalTrackedSeconds / 60))} · {punctuality.onTime} on time ·{' '}
            {punctuality.late} late
          </div>
        </div>
      </div>

      {/* Statistical Distribution Metrics */}
      <section className="surface-card rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Expense Distribution & Concentration ({stats.count} entries)
          </h2>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            Mean {formatMinorCurrency(stats.meanMinor, baseCur)}
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 pt-1 border-t border-[var(--border-hairline)]">
          <div>
            <div className="text-[11px] text-slate-500">Median</div>
            <div className="font-mono tabular-nums text-sm font-semibold text-slate-900 dark:text-slate-100">
              {formatMinorCurrency(stats.medianMinor, baseCur)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">IQR (Q1–Q3)</div>
            <div className="font-mono tabular-nums text-sm font-semibold text-slate-900 dark:text-slate-100">
              {formatMinorCurrency(stats.iqrMinor, baseCur)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">P90</div>
            <div className="font-mono tabular-nums text-sm font-semibold text-slate-900 dark:text-slate-100">
              {formatMinorCurrency(stats.p90Minor, baseCur)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">P95</div>
            <div className="font-mono tabular-nums text-sm font-semibold text-slate-900 dark:text-slate-100">
              {formatMinorCurrency(stats.p95Minor, baseCur)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">MAD</div>
            <div className="font-mono tabular-nums text-sm font-semibold text-slate-900 dark:text-slate-100">
              {formatMinorCurrency(stats.madMinor, baseCur)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Gini / HHI</div>
            <div className="font-mono tabular-nums text-sm font-semibold text-slate-900 dark:text-slate-100">
              {stats.gini.toFixed(2)} · {stats.hhi}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Pareto 80%</div>
            <div className="font-mono tabular-nums text-sm font-semibold text-slate-900 dark:text-slate-100">
              {stats.pareto80Count} cat.
            </div>
          </div>
        </div>
      </section>

      {/* Interactive Chart Switcher */}
      <section className="surface-card rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">Visual Analysis</h2>
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
            {(
              [
                ['categories', 'Categories & Donut'],
                ['daily', '14-Day Trend'],
                ['distribution', 'Boxplot & Weekdays'],
              ] as Array<[typeof chartTab, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setChartTab(id)}
                className={`min-h-[36px] px-3 rounded-md text-xs font-medium ${
                  chartTab === id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {chartTab === 'categories' && (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
            <div className="md:col-span-4 flex flex-col items-center justify-center">
              {donutSegments.length === 0 ? (
                <p className="text-sm text-slate-500 py-8 text-center">No expenses match your current filter.</p>
              ) : (
                <svg viewBox="0 0 120 120" className="w-44 h-44" role="img" aria-label="Expense share by category">
                  <g transform="rotate(-90 60 60)">
                    {donutSegments.map((seg) => (
                      <circle
                        key={seg.name}
                        cx="60"
                        cy="60"
                        r="46"
                        fill="transparent"
                        stroke={seg.color}
                        strokeWidth="16"
                        strokeDasharray={seg.dasharray}
                        strokeDashoffset={seg.dashoffset}
                      />
                    ))}
                  </g>
                  <text
                    x="60"
                    y="57"
                    textAnchor="middle"
                    className="fill-slate-500 text-[8px] font-sans"
                  >
                    TOTAL
                  </text>
                  <text
                    x="60"
                    y="69"
                    textAnchor="middle"
                    className="fill-slate-900 dark:fill-slate-100 text-[10px] font-mono font-bold"
                  >
                    {formatMinorCurrency(moneySummary.expensePaise, baseCur, {compact: true})}
                  </text>
                </svg>
              )}
            </div>

            <div className="md:col-span-8 space-y-2.5">
              {categoryBreakdown.map((c, idx) => {
                const pct =
                  moneySummary.expensePaise > 0 ? Math.round((c.minor / moneySummary.expensePaise) * 100) : 0;
                const barColor = DONUT_COLORS[idx % DONUT_COLORS.length];
                return (
                  <div key={c.name} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-800 dark:text-slate-200 flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-xs shrink-0" style={{backgroundColor: barColor}} />
                        <span>{c.name}</span>
                      </span>
                      <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {formatMinorCurrency(c.minor, baseCur)} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div className="h-full rounded-full" style={{width: `${pct}%`, backgroundColor: barColor}} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {chartTab === 'daily' && (
          <div className="h-48 flex items-end gap-1.5 pt-4">
            {dailySpend.map((d) => {
              const hPct = Math.max(4, Math.round((d.minor / maxDailyMinor) * 100));
              return (
                <div key={d.label} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                  <div
                    title={`${d.label}: ${formatMinorCurrency(d.minor, baseCur)}`}
                    className={`w-full rounded-t ${
                      d.minor > 0 ? 'bg-emerald-700 dark:bg-emerald-500' : 'bg-slate-200 dark:bg-slate-800'
                    }`}
                    style={{height: `${d.minor > 0 ? hPct : 4}%`}}
                  />
                  <span className="text-[10px] font-mono text-slate-400 hidden sm:inline truncate max-w-full">
                    {d.label.split(' ')[0]}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {chartTab === 'distribution' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-3">
              <div className="text-xs font-medium text-slate-500">Quartile Boxplot (Q1 · Median · Q3 · P95)</div>
              <svg viewBox="0 0 320 72" className="w-full h-20" role="img" aria-label="Expense quartile boxplot">
                <line x1="16" y1="36" x2="304" y2="36" stroke="currentColor" className="text-slate-200 dark:text-slate-800" strokeWidth="2" />
                {stats.count > 0 && (
                  <>
                    <line
                      x1={16 + (stats.q1Minor / maxBoxplot) * 288}
                      y1="36"
                      x2={16 + (stats.p95Minor / maxBoxplot) * 288}
                      y2="36"
                      stroke="#15803d"
                      strokeWidth="3"
                    />
                    <rect
                      x={16 + (stats.q1Minor / maxBoxplot) * 288}
                      y="20"
                      width={Math.max(4, ((stats.q3Minor - stats.q1Minor) / maxBoxplot) * 288)}
                      height="32"
                      rx="3"
                      fill="#15803d"
                      fillOpacity="0.22"
                      stroke="#15803d"
                      strokeWidth="2"
                    />
                    <line
                      x1={16 + (stats.medianMinor / maxBoxplot) * 288}
                      y1="16"
                      x2={16 + (stats.medianMinor / maxBoxplot) * 288}
                      y2="56"
                      stroke="#14181f"
                      className="dark:stroke-slate-100"
                      strokeWidth="2.5"
                    />
                  </>
                )}
              </svg>
              <div className="flex justify-between text-[11px] font-mono tabular-nums text-slate-500">
                <span>Q1 {formatMinorCurrency(stats.q1Minor, baseCur)}</span>
                <span>Median {formatMinorCurrency(stats.medianMinor, baseCur)}</span>
                <span>Q3 {formatMinorCurrency(stats.q3Minor, baseCur)}</span>
                <span>P95 {formatMinorCurrency(stats.p95Minor, baseCur)}</span>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-500">Spend by Day of Week</div>
              {weekdaySpend.map((w) => (
                <div key={w.name} className="flex items-center gap-3 text-xs">
                  <span className="w-8 font-mono text-slate-500">{w.name}</span>
                  <div className="flex-1 h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div className="h-full bg-emerald-700 dark:bg-emerald-500 rounded-full" style={{width: `${w.pct}%`}} />
                  </div>
                  <span className="w-24 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {formatMinorCurrency(w.minor, baseCur)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Timesheet & Time by Project */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-5 surface-card rounded-xl p-5 space-y-3">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Time & Value by Project
          </h2>
          {timeByProject.length === 0 ? (
            <p className="text-sm text-slate-500 py-4 text-center">No time logs recorded in this range.</p>
          ) : (
            <div className="space-y-3">
              {timeByProject.map((p) => {
                const pct = totalTrackedSeconds > 0 ? Math.round((p.seconds / totalTrackedSeconds) * 100) : 0;
                return (
                  <div key={p.name} className="space-y-1">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-medium text-slate-800 dark:text-slate-200 truncate">{p.name}</span>
                      <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400 shrink-0">
                        {formatDurationMinutesHuman(Math.round(p.seconds / 60))} ({pct}%)
                        {p.valueMinor > 0 ? ` · ${formatMinorCurrency(p.valueMinor, baseCur)}` : ''}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div className="h-full bg-slate-800 dark:bg-slate-300 rounded-full" style={{width: `${pct}%`}} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="lg:col-span-7 surface-card rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[var(--border-hairline)]">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Recent Timesheet Entries
            </h2>
          </div>
          {filteredLogs.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">Start a timer on any task to build your timesheet.</div>
          ) : (
            <div className="divide-y divide-[var(--border-hairline)]">
              {filteredLogs.slice(0, 12).map((l) => {
                const task = taskMap.get(l.taskId);
                return (
                  <div key={l.id} className="px-5 py-2.5 flex items-center justify-between gap-3 text-sm">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                        {task?.title ?? 'Task'}
                      </div>
                      <div className="text-xs text-slate-500">
                        {formatDateShort(l.startedUtc)} · {l.source}
                      </div>
                    </div>
                    <div className="font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200 shrink-0">
                      {formatDurationMinutesHuman(Math.max(1, Math.round(l.durationSeconds / 60)))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
