import type {ExchangeRate, Transaction} from './types';

export interface CurrencyDescriptor {
  code: string;
  symbol: string;
  decimals: number;
  locale: string;
  label: string;
}

export const SUPPORTED_CURRENCIES: CurrencyDescriptor[] = [
  {code: 'INR', symbol: '₹', decimals: 2, locale: 'en-IN', label: 'Indian Rupee (INR)'},
  {code: 'USD', symbol: '$', decimals: 2, locale: 'en-US', label: 'US Dollar (USD)'},
  {code: 'EUR', symbol: '€', decimals: 2, locale: 'en-IE', label: 'Euro (EUR)'},
  {code: 'GBP', symbol: '£', decimals: 2, locale: 'en-GB', label: 'British Pound (GBP)'},
  {code: 'AED', symbol: 'AED ', decimals: 2, locale: 'en-AE', label: 'UAE Dirham (AED)'},
  {code: 'SGD', symbol: 'S$', decimals: 2, locale: 'en-SG', label: 'Singapore Dollar (SGD)'},
  {code: 'JPY', symbol: '¥', decimals: 0, locale: 'ja-JP', label: 'Japanese Yen (JPY)'},
];

const CURRENCY_MAP = new Map(SUPPORTED_CURRENCIES.map((c) => [c.code, c]));

export function getCurrencyMeta(code = 'INR'): CurrencyDescriptor {
  const upper = code.toUpperCase();
  return CURRENCY_MAP.get(upper) ?? {code: upper, symbol: `${upper} `, decimals: 2, locale: 'en-IN', label: upper};
}

/**
 * Safe recursive-descent arithmetic expression evaluator (supports +, -, *, /, parentheses).
 * Never calls eval() or Function().
 */
export function evaluateMoneyExpression(rawInput: string): number {
  const expr = rawInput.replace(/[₹$€£,\s]/g, '').trim();
  if (!expr) return 0;

  // Fast path if plain signed decimal number
  if (/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(expr)) {
    const num = Number(expr);
    if (!Number.isFinite(num)) throw new Error(`Invalid number: "${rawInput}"`);
    return num;
  }

  let pos = 0;

  const peek = () => expr[pos] ?? '';
  const skipWs = () => {
    while (pos < expr.length && /\s/.test(expr[pos])) pos++;
  };

  const parseNumber = (): number => {
    skipWs();
    const start = pos;
    let seenDot = false;
    while (pos < expr.length) {
      const ch = expr[pos];
      if (ch >= '0' && ch <= '9') {
        pos++;
      } else if (ch === '.' && !seenDot) {
        seenDot = true;
        pos++;
      } else {
        break;
      }
    }
    if (pos === start) {
      throw new Error(`Unexpected token near "${expr.slice(pos)}"`);
    }
    const val = Number(expr.slice(start, pos));
    if (!Number.isFinite(val)) throw new Error('Numeric overflow');
    return val;
  };

  const parseFactor = (): number => {
    skipWs();
    const ch = peek();
    if (ch === '+') {
      pos++;
      return parseFactor();
    }
    if (ch === '-') {
      pos++;
      return -parseFactor();
    }
    if (ch === '(') {
      pos++;
      const val = parseExpr();
      skipWs();
      if (peek() !== ')') throw new Error('Mismatched parentheses');
      pos++;
      return val;
    }
    return parseNumber();
  };

  const parseTerm = (): number => {
    let left = parseFactor();
    while (true) {
      skipWs();
      const op = peek();
      if (op === '*' || op === '/') {
        pos++;
        const right = parseFactor();
        if (op === '*') left *= right;
        else {
          if (right === 0) throw new Error('Division by zero');
          left /= right;
        }
      } else {
        break;
      }
    }
    return left;
  };

  const parseExpr = (): number => {
    let left = parseTerm();
    while (true) {
      skipWs();
      const op = peek();
      if (op === '+' || op === '-') {
        pos++;
        const right = parseTerm();
        left = op === '+' ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  };

  const result = parseExpr();
  skipWs();
  if (pos < expr.length || !Number.isFinite(result)) {
    throw new Error(`Invalid expression: "${rawInput}"`);
  }
  return result;
}

/**
 * Parses an amount or arithmetic expression (e.g. "120+35*2", "1,250.50", "₹99.99")
 * into exact integer minor units (paise/cents/yen).
 * Plain decimals use strict string-splitting to guarantee zero float drift (19.99 -> 1999).
 */
export function parseMoneyAmountToMinor(input: string, currency = 'INR'): number {
  const meta = getCurrencyMeta(currency);
  const cleaned = input.replace(/[₹$€£,\s]/g, '').trim();
  if (!cleaned) return 0;

  // Exact string path for plain signed numbers (guarantees zero float drift)
  if (/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(cleaned)) {
    let sign = 1;
    let unsigned = cleaned;
    if (unsigned.startsWith('-')) {
      sign = -1;
      unsigned = unsigned.slice(1);
    } else if (unsigned.startsWith('+')) {
      unsigned = unsigned.slice(1);
    }

    const [wholeRaw = '0', fracRaw = ''] = unsigned.split('.');
    const whole = Number.parseInt(wholeRaw || '0', 10);
    if (meta.decimals === 0) {
      const roundUp = fracRaw.length > 0 && Number.parseInt(fracRaw[0], 10) >= 5 ? 1 : 0;
      const total = whole + roundUp;
      if (!Number.isSafeInteger(total)) throw new Error(`Amount out of range: "${input}"`);
      return total === 0 ? 0 : sign * total;
    }

    const factor = 10 ** meta.decimals;
    const paddedFrac = (fracRaw + '0'.repeat(meta.decimals)).slice(0, meta.decimals);
    const minorPart = Number.parseInt(paddedFrac, 10);
    const total = whole * factor + minorPart;
    if (!Number.isSafeInteger(total)) {
      throw new Error(`Amount exceeds safe integer range: "${input}"`);
    }
    return total === 0 ? 0 : sign * total;
  }

  // Safe arithmetic expression path
  const computed = evaluateMoneyExpression(cleaned);
  const factor = 10 ** meta.decimals;
  const minor = Math.round(computed * factor);
  if (!Number.isSafeInteger(minor)) {
    throw new Error(`Amount exceeds safe integer range: "${input}"`);
  }
  return minor === 0 ? 0 : minor;
}

/**
 * Parses an INR string (e.g. "1,250.50", "₹99.99", "-40.5", "120+35*2") into exact integer paise.
 */
export function parseInrToPaise(input: string): number {
  return parseMoneyAmountToMinor(input, 'INR');
}

/**
 * Formats integer minor units into currency string using Indian lakhs/crores grouping for INR.
 */
export function formatMinorCurrency(
  minor: number,
  currency = 'INR',
  options?: {showPlus?: boolean; compact?: boolean}
): string {
  const meta = getCurrencyMeta(currency);
  const safe = Math.trunc(minor);
  const sign = safe < 0 ? '-' : options?.showPlus && safe > 0 ? '+' : '';
  const abs = Math.abs(safe);

  if (meta.decimals === 0) {
    return `${sign}${meta.symbol}${abs.toLocaleString(meta.locale)}`;
  }

  if (options?.compact && meta.code === 'INR' && abs >= 10_000_000) {
    const lakhsTenths = Math.round(abs / 1_000_000);
    return `${sign}₹${(lakhsTenths / 10).toFixed(1)}L`;
  }

  const factor = 10 ** meta.decimals;
  const major = Math.trunc(abs / factor);
  const remMinor = abs % factor;
  const formattedMajor = major.toLocaleString(meta.locale);
  const formattedMinor = String(remMinor).padStart(meta.decimals, '0');

  return `${sign}${meta.symbol}${formattedMajor}.${formattedMinor}`;
}

/**
 * Formats integer paise into Indian Rupee notation (e.g. 12540050 -> "₹1,25,400.50").
 * Strictly integer arithmetic only.
 */
export function formatPaiseInr(paise: number, options?: {showPlus?: boolean; compact?: boolean}): string {
  return formatMinorCurrency(paise, 'INR', options);
}

/**
 * Default approximate fallback rates to INR (scaled by 1,000,000 micros per 1 unit -> INR),
 * overridden whenever user enters/fetches rates in `exchange_rates`.
 */
export const DEFAULT_RATES_TO_INR_MICROS: Record<string, number> = {
  INR: 1_000_000,
  USD: 85_500_000,
  EUR: 92_400_000,
  GBP: 108_200_000,
  AED: 23_280_000,
  SGD: 63_800_000,
  JPY: 570_000,
};

export function findRateToBaseMicros(
  fromCurrency: string,
  toCurrency: string,
  rates: ExchangeRate[]
): number {
  const from = fromCurrency.toUpperCase();
  const to = toCurrency.toUpperCase();
  if (from === to) return 1_000_000;

  const direct = rates.find((r) => r.baseCurrency.toUpperCase() === from && r.quoteCurrency.toUpperCase() === to);
  if (direct && direct.rateMicros > 0) return direct.rateMicros;

  const inverse = rates.find((r) => r.baseCurrency.toUpperCase() === to && r.quoteCurrency.toUpperCase() === from);
  if (inverse && inverse.rateMicros > 0) {
    return Math.round((1_000_000 * 1_000_000) / inverse.rateMicros);
  }

  // Pivot via INR
  const fromInr =
    rates.find((r) => r.baseCurrency.toUpperCase() === from && r.quoteCurrency.toUpperCase() === 'INR')?.rateMicros ??
    DEFAULT_RATES_TO_INR_MICROS[from];
  const toInr =
    rates.find((r) => r.baseCurrency.toUpperCase() === to && r.quoteCurrency.toUpperCase() === 'INR')?.rateMicros ??
    DEFAULT_RATES_TO_INR_MICROS[to];

  if (fromInr && toInr) {
    return Math.round((fromInr * 1_000_000) / toInr);
  }
  return 1_000_000;
}

/**
 * Converts integer minor units between currencies using scaled integer arithmetic (rateMicros).
 * Accounts for zero-decimal currencies like JPY automatically.
 */
export function convertMinorCurrency(
  minor: number,
  fromCurrency: string,
  toCurrency: string,
  rates: ExchangeRate[]
): number {
  const from = fromCurrency.toUpperCase();
  const to = toCurrency.toUpperCase();
  if (from === to) return Math.trunc(minor);

  const fromDec = getCurrencyMeta(from).decimals;
  const toDec = getCurrencyMeta(to).decimals;
  const rateMicros = findRateToBaseMicros(from, to, rates);

  // Convert minor -> base normalized -> target minor with integer rounding
  const decAdjustNum = 10 ** toDec;
  const decAdjustDen = 10 ** fromDec;
  return Math.round((Math.trunc(minor) * rateMicros * decAdjustNum) / (1_000_000 * decAdjustDen));
}

/**
 * Computes an account's current balance in integer minor units from its opening balance + ledger entries.
 */
export function computeAccountBalancePaise(
  openingBalancePaise: number,
  transactions: Transaction[],
  accountId: string
): number {
  let balance = Math.trunc(openingBalancePaise);
  for (const tx of transactions) {
    if (tx.deletedUtc) continue;
    const amt = Math.trunc(tx.amountPaise);
    if (tx.type === 'income' && tx.accountId === accountId) {
      balance += amt;
    } else if (tx.type === 'expense' && tx.accountId === accountId) {
      balance -= amt;
    } else if (tx.type === 'transfer') {
      if (tx.accountId === accountId) balance -= amt;
      if (tx.toAccountId === accountId) {
        balance += Math.trunc(tx.destAmountPaise ?? amt);
      }
    } else if (tx.type === 'adjustment' && tx.accountId === accountId) {
      balance += amt;
    }
  }
  return balance;
}

export interface IncomeExpenseTotals {
  incomePaise: number;
  expensePaise: number;
  netPaise: number;
  transferVolumePaise: number;
  adjustmentNetPaise: number;
}

/**
 * Summarizes income and expenses strictly in integer minor units (converted to baseCurrency if FX rates provided).
 * Transfers and balance adjustments NEVER count as income or expense.
 */
export function computeIncomeExpenseSummary(
  transactions: Transaction[],
  options?: {baseCurrency?: string; rates?: ExchangeRate[]}
): IncomeExpenseTotals {
  let incomePaise = 0;
  let expensePaise = 0;
  let transferVolumePaise = 0;
  let adjustmentNetPaise = 0;

  const base = (options?.baseCurrency ?? 'INR').toUpperCase();
  const rates = options?.rates ?? [];

  for (const tx of transactions) {
    if (tx.deletedUtc) continue;
    const txCur = (tx.currency ?? 'INR').toUpperCase();
    const amt =
      txCur === base
        ? Math.trunc(tx.amountPaise)
        : convertMinorCurrency(Math.trunc(tx.amountPaise), txCur, base, rates);

    if (tx.type === 'income') {
      incomePaise += amt;
    } else if (tx.type === 'expense') {
      expensePaise += amt;
    } else if (tx.type === 'transfer') {
      transferVolumePaise += Math.abs(amt);
    } else if (tx.type === 'adjustment') {
      adjustmentNetPaise += amt;
    }
  }

  return {
    incomePaise,
    expensePaise,
    netPaise: incomePaise - expensePaise,
    transferVolumePaise,
    adjustmentNetPaise,
  };
}
