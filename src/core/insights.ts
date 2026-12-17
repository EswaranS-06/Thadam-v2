import {computeIncomeExpenseSummary, convertMinorCurrency, formatMinorCurrency} from './money';
import type {Account, Category, ExchangeRate, Transaction, TransactionType} from './types';

export interface InsightsFilterRule {
  id: string;
  field: 'type' | 'accountId' | 'categoryId' | 'tag' | 'note' | 'minPaise' | 'maxPaise';
  value: string;
}

export interface InsightsQuery {
  combinator: 'AND' | 'OR';
  dateRange: 'month' | '14d' | 'fy_india' | 'all';
  rules: InsightsFilterRule[];
}

export interface StatisticalMetrics {
  count: number;
  sumMinor: number;
  meanMinor: number;
  medianMinor: number;
  q1Minor: number;
  q3Minor: number;
  iqrMinor: number;
  p90Minor: number;
  p95Minor: number;
  madMinor: number; // Median Absolute Deviation
  gini: number; // 0..1 concentration across entries
  hhi: number; // 0..10000 category concentration
  pareto80Count: number; // # of categories driving 80% of spend
}

function quantileSorted(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) {
    return Math.round(sorted[base] + rest * (sorted[base + 1] - sorted[base]));
  }
  return sorted[base];
}

export function getIndianFiscalYearBoundsUtc(nowUtc = Date.now()): {startUtc: number; endUtc: number; label: string} {
  const d = new Date(nowUtc);
  const yr = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1; // April = index 3
  const startUtc = Date.UTC(yr, 3, 1, 0, 0, 0);
  const endUtc = Date.UTC(yr + 1, 3, 1, 0, 0, 0) - 1;
  return {startUtc, endUtc, label: `FY ${yr}-${String(yr + 1).slice(-2)}`};
}

export function filterTransactionsByInsightsQuery(
  transactions: Transaction[],
  query: InsightsQuery,
  categories: Category[],
  nowUtc = Date.now()
): Transaction[] {
  let minUtc = 0;
  let maxUtc = Number.MAX_SAFE_INTEGER;
  if (query.dateRange === '14d') {
    minUtc = nowUtc - 14 * 86_400_000;
  } else if (query.dateRange === 'month') {
    const d = new Date(nowUtc);
    minUtc = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  } else if (query.dateRange === 'fy_india') {
    const fy = getIndianFiscalYearBoundsUtc(nowUtc);
    minUtc = fy.startUtc;
    maxUtc = fy.endUtc;
  }

  const catMap = new Map(categories.map((c) => [c.id, c]));

  return transactions.filter((tx) => {
    if (tx.deletedUtc) return false;
    if (tx.occurredUtc < minUtc || tx.occurredUtc > maxUtc) return false;
    if (query.rules.length === 0) return true;

    const evalRule = (r: InsightsFilterRule): boolean => {
      const val = r.value.trim();
      if (!val) return true;
      if (r.field === 'type') return tx.type === (val as TransactionType);
      if (r.field === 'accountId') return tx.accountId === val || tx.toAccountId === val;
      if (r.field === 'categoryId') {
        if (tx.categoryId === val) return true;
        const c = tx.categoryId ? catMap.get(tx.categoryId) : null;
        return c?.parentId === val;
      }
      if (r.field === 'tag') return tx.tags.some((t) => t.toLowerCase().includes(val.toLowerCase()));
      if (r.field === 'note') return tx.note.toLowerCase().includes(val.toLowerCase());
      if (r.field === 'minPaise') return Math.abs(tx.amountPaise) >= Math.round(Number(val) * 100);
      if (r.field === 'maxPaise') return Math.abs(tx.amountPaise) <= Math.round(Number(val) * 100);
      return true;
    };

    return query.combinator === 'AND' ? query.rules.every(evalRule) : query.rules.some(evalRule);
  });
}

export function computeTransactionStatistics(
  transactions: Transaction[],
  categories: Category[],
  baseCurrency = 'INR',
  rates: ExchangeRate[] = []
): StatisticalMetrics {
  const expenses = transactions.filter((tx) => !tx.deletedUtc && tx.type === 'expense');
  if (expenses.length === 0) {
    return {
      count: 0,
      sumMinor: 0,
      meanMinor: 0,
      medianMinor: 0,
      q1Minor: 0,
      q3Minor: 0,
      iqrMinor: 0,
      p90Minor: 0,
      p95Minor: 0,
      madMinor: 0,
      gini: 0,
      hhi: 0,
      pareto80Count: 0,
    };
  }

  const amounts = expenses
    .map((tx) => convertMinorCurrency(Math.abs(tx.amountPaise), tx.currency ?? 'INR', baseCurrency, rates))
    .sort((a, b) => a - b);

  const count = amounts.length;
  const sumMinor = amounts.reduce((s, a) => s + a, 0);
  const meanMinor = Math.round(sumMinor / count);
  const medianMinor = quantileSorted(amounts, 0.5);
  const q1Minor = quantileSorted(amounts, 0.25);
  const q3Minor = quantileSorted(amounts, 0.75);
  const iqrMinor = q3Minor - q1Minor;
  const p90Minor = quantileSorted(amounts, 0.9);
  const p95Minor = quantileSorted(amounts, 0.95);

  const absDevs = amounts.map((a) => Math.abs(a - medianMinor)).sort((a, b) => a - b);
  const madMinor = quantileSorted(absDevs, 0.5);

  // Gini coefficient
  let giniNum = 0;
  for (let i = 0; i < count; i++) {
    giniNum += (2 * (i + 1) - count - 1) * amounts[i];
  }
  const gini = sumMinor > 0 ? Number((giniNum / (count * sumMinor)).toFixed(3)) : 0;

  // Category HHI & Pareto 80%
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const catTotals = new Map<string, number>();
  for (const tx of expenses) {
    const c = tx.categoryId ? catMap.get(tx.categoryId) : null;
    const parent = c?.parentId ? catMap.get(c.parentId) : c;
    const key = parent?.name ?? 'Uncategorized';
    const val = convertMinorCurrency(Math.abs(tx.amountPaise), tx.currency ?? 'INR', baseCurrency, rates);
    catTotals.set(key, (catTotals.get(key) ?? 0) + val);
  }
  const catSorted = Array.from(catTotals.values()).sort((a, b) => b - a);
  let hhi = 0;
  let running = 0;
  let pareto80Count = 0;
  for (const v of catSorted) {
    const sharePct = sumMinor > 0 ? (v / sumMinor) * 100 : 0;
    hhi += sharePct * sharePct;
    if (running < sumMinor * 0.8) {
      running += v;
      pareto80Count++;
    }
  }

  return {
    count,
    sumMinor,
    meanMinor,
    medianMinor,
    q1Minor,
    q3Minor,
    iqrMinor,
    p90Minor,
    p95Minor,
    madMinor,
    gini,
    hhi: Math.round(hhi),
    pareto80Count,
  };
}

export function exportInsightsMarkdown(
  title: string,
  transactions: Transaction[],
  accounts: Account[],
  categories: Category[],
  baseCurrency = 'INR',
  rates: ExchangeRate[] = []
): string {
  const summary = computeIncomeExpenseSummary(transactions, {baseCurrency, rates});
  const stats = computeTransactionStatistics(transactions, categories, baseCurrency, rates);
  const accMap = new Map(accounts.map((a) => [a.id, a.name]));
  const catMap = new Map(categories.map((c) => [c.id, c.name]));

  const lines = [
    `# ${title}`,
    '',
    `- **Income**: ${formatMinorCurrency(summary.incomePaise, baseCurrency)}`,
    `- **Expenses**: ${formatMinorCurrency(summary.expensePaise, baseCurrency)}`,
    `- **Net Cashflow**: ${formatMinorCurrency(summary.netPaise, baseCurrency, {showPlus: true})}`,
    `- **Median Expense**: ${formatMinorCurrency(stats.medianMinor, baseCurrency)} · **P90**: ${formatMinorCurrency(stats.p90Minor, baseCurrency)} · **Gini**: ${stats.gini}`,
    '',
    '| Date | Type | Category | Account | Amount | Note |',
    '| --- | --- | --- | --- | ---: | --- |',
  ];

  for (const tx of transactions.slice(0, 100)) {
    const dt = new Date(tx.occurredUtc).toISOString().slice(0, 10);
    const cat = tx.categoryId ? catMap.get(tx.categoryId) ?? 'Other' : 'Adjustment';
    const acc = accMap.get(tx.accountId) ?? tx.accountId;
    const amt = formatMinorCurrency(tx.amountPaise, tx.currency ?? baseCurrency);
    const safeNote = tx.note.replace(/\|/g, '/');
    lines.push(`| ${dt} | ${tx.type} | ${cat} | ${acc} | ${amt} | ${safeNote} |`);
  }
  return lines.join('\n');
}

export function exportInsightsMermaidPie(
  transactions: Transaction[],
  categories: Category[],
  baseCurrency = 'INR',
  rates: ExchangeRate[] = []
): string {
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const totals = new Map<string, number>();
  for (const tx of transactions) {
    if (tx.deletedUtc || tx.type !== 'expense') continue;
    const c = tx.categoryId ? catMap.get(tx.categoryId) : null;
    const parent = c?.parentId ? catMap.get(c.parentId) : c;
    const name = (parent?.name ?? 'Uncategorized').replace(/"/g, "'");
    const val = convertMinorCurrency(Math.abs(tx.amountPaise), tx.currency ?? 'INR', baseCurrency, rates);
    totals.set(name, (totals.get(name) ?? 0) + val);
  }
  const lines = [`pie showData`, `  title Expenses (${baseCurrency})`];
  for (const [k, v] of totals.entries()) {
    lines.push(`  "${k}" : ${(v / 100).toFixed(2)}`);
  }
  return lines.join('\n');
}
