import {formatMinorCurrency, parseMoneyAmountToMinor} from './money';
import type {Category, Transaction, TransactionType} from './types';

export type ImportFormat =
  | 'auto'
  | 'thadam_csv'
  | 'upi_india'
  | 'indian_bank_csv'
  | 'brokerage_india'
  | 'qif'
  | 'ofx'
  | 'mt940'
  | 'beancount';

export interface ImportedTransactionCandidate {
  id: string;
  occurredUtc: number;
  type: TransactionType;
  amountPaise: number;
  currency: string;
  note: string;
  tags: string[];
  accountName: string;
  categoryName: string;
  suggestedCategoryId: string | null;
  isDuplicate: boolean;
  detectedFormat: ImportFormat;
  previewAmount: string;
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

/**
 * Parses Indian DD/MM/YYYY, DD-MM-YYYY, DD Mon YYYY, YYYY-MM-DD, or ISO strings into UTC ms.
 */
export function parseFlexibleDateUtc(raw: string): number {
  const s = raw.trim();
  if (!s) return Date.now();

  // DD/MM/YYYY or DD-MM-YYYY or DD/MM/YY
  const dmy = s.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})(?:\s+(\d{1,2}):(\d{2}))?/);
  if (dmy) {
    const day = Number.parseInt(dmy[1], 10);
    const month = Number.parseInt(dmy[2], 10);
    let year = Number.parseInt(dmy[3], 10);
    if (year < 100) year += 2000;
    const hr = dmy[4] ? Number.parseInt(dmy[4], 10) : 12;
    const min = dmy[5] ? Number.parseInt(dmy[5], 10) : 0;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return Date.UTC(year, month - 1, day, hr, min);
    }
  }

  // OFX YYYYMMDDHHMMSS
  const ofxDate = s.match(/^(\d{4})(\d{2})(\d{2})/);
  if (ofxDate && !s.includes('-') && !s.includes('/')) {
    return Date.UTC(
      Number.parseInt(ofxDate[1], 10),
      Number.parseInt(ofxDate[2], 10) - 1,
      Number.parseInt(ofxDate[3], 10),
      12,
      0
    );
  }

  const parsed = Date.parse(s);
  return Number.isNaN(parsed) ? Date.now() : parsed;
}

export function detectStatementFormat(rawText: string): ImportFormat {
  const head = rawText.slice(0, 1500);
  const firstLineLower = (rawText.split(/\r?\n/).find((l) => l.trim().length > 0) ?? '').toLowerCase();
  const lower = head.toLowerCase();

  if (/<ofx>|ofxheader:/i.test(head)) return 'ofx';
  if (/^!type:/im.test(head)) return 'qif';
  if (/^:20:|^:61:/m.test(head)) return 'mt940';
  if (/^\d{4}-\d{2}-\d{2}\s+[\*!]\s+"/m.test(head)) return 'beancount';

  if (
    firstLineLower.includes('utr') ||
    firstLineLower.includes('vpa') ||
    firstLineLower.includes('upi') ||
    firstLineLower.includes('phonepe') ||
    firstLineLower.includes('paytm')
  ) {
    return 'upi_india';
  }
  if (lower.includes('isin') || lower.includes('trade_date') || lower.includes('zerodha') || lower.includes('folio')) {
    return 'brokerage_india';
  }
  if (
    lower.includes('narration') ||
    lower.includes('particulars') ||
    lower.includes('withdrawal') ||
    lower.includes('deposit') ||
    lower.includes('value dt') ||
    lower.includes('debit')
  ) {
    return 'indian_bank_csv';
  }
  if (lower.includes('utr') || lower.includes('vpa') || lower.includes('phonepe') || lower.includes('paytm')) {
    return 'upi_india';
  }
  return 'thadam_csv';
}

export function suggestCategoryFromNote(
  note: string,
  txType: TransactionType,
  categories: Category[],
  pastTransactions: Transaction[]
): string | null {
  const n = note.toLowerCase().trim();
  if (!n || txType === 'adjustment') return null;

  // 1. Check past user history for highest-confidence keyword match
  for (const prev of pastTransactions) {
    if (!prev.categoryId || !prev.note) continue;
    const prevLower = prev.note.toLowerCase();
    if (prevLower === n || (n.length >= 4 && (prevLower.includes(n) || n.includes(prevLower)))) {
      return prev.categoryId;
    }
  }

  // 2. India-first merchant keyword heuristics
  const keywords: Array<[RegExp, string[]]> = [
    [/swiggy|zomato|chai|tea|coffee|hotel|restaurant|bakery|biryani|dosa|cafe/, ['eating out', 'food']],
    [/bigbasket|blinkit|zepto|dmart|more|milk|nandini|amul|veg|grocery|kirana|ration/, ['grocer', 'food']],
    [/petrol|diesel|hpcl|bpcl|iocl|shell|auto|uber|ola|rapido|metro|irctc|train|bus|fastag/, ['fuel', 'metro', 'transport']],
    [/bescom|msedcl|tneb|airtel|jio|act|broadband|wifi|gas|cylinder|electric|water|rent|maintenance/, ['electricity', 'rent', 'home']],
    [/apollo|medplus|1mg|pharmeasy|clinic|hospital|doctor|pharmacy|medical/, ['medical', 'family']],
    [/school|college|tuition|books|stationary|udemy|exam/, ['school', 'family']],
    [/salary|payroll|stipend/, ['salary']],
    [/cashback|refund|dividend|interest/, ['cashback', 'other income']],
  ];

  const relevant = categories.filter((c) => c.kind === (txType === 'income' ? 'income' : txType === 'transfer' ? 'transfer' : 'expense'));
  for (const [rx, catHints] of keywords) {
    if (rx.test(n)) {
      const match = relevant.find((c) => catHints.some((h) => c.name.toLowerCase().includes(h)));
      if (match) return match.id;
    }
  }

  return null;
}

export function parseStatementText(
  rawText: string,
  options: {
    format?: ImportFormat;
    defaultCurrency?: string;
    categories?: Category[];
    existingTransactions?: Transaction[];
  } = {}
): ImportedTransactionCandidate[] {
  const detected = options.format && options.format !== 'auto' ? options.format : detectStatementFormat(rawText);
  const currency = options.defaultCurrency ?? 'INR';
  const categories = options.categories ?? [];
  const existing = options.existingTransactions ?? [];

  const rawRows: Array<{
    occurredUtc: number;
    type: TransactionType;
    amountPaise: number;
    note: string;
    tags: string[];
    accountName: string;
    categoryName: string;
  }> = [];

  if (detected === 'ofx') {
    const blocks = rawText.split(/<STMTTRN>/i).slice(1);
    for (const blk of blocks) {
      const amtStr = blk.match(/<TRNAMT>([^<\r\n]+)/i)?.[1]?.trim() ?? '';
      const dtStr = blk.match(/<DTPOSTED>([^<\r\n]+)/i)?.[1]?.trim() ?? '';
      const nameStr = blk.match(/<NAME>([^<\r\n]+)/i)?.[1]?.trim() ?? '';
      const memoStr = blk.match(/<MEMO>([^<\r\n]+)/i)?.[1]?.trim() ?? '';
      if (!amtStr) continue;
      let paise = 0;
      try {
        paise = parseMoneyAmountToMinor(amtStr, currency);
      } catch {
        continue;
      }
      if (paise === 0) continue;
      rawRows.push({
        occurredUtc: parseFlexibleDateUtc(dtStr),
        type: paise >= 0 ? 'income' : 'expense',
        amountPaise: Math.abs(paise),
        note: [nameStr, memoStr].filter(Boolean).join(' · ') || 'OFX Entry',
        tags: ['ofx'],
        accountName: '',
        categoryName: '',
      });
    }
  } else if (detected === 'qif') {
    const records = rawText.split(/\^\s*\r?\n?/);
    for (const rec of records) {
      const lines = rec
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => Boolean(l) && !l.startsWith('!Type:'));
      if (lines.length === 0) continue;
      let dt = '';
      let amt = '';
      let payee = '';
      let memo = '';
      let cat = '';
      for (const l of lines) {
        if (l.startsWith('D')) dt = l.slice(1);
        else if (l.startsWith('T') || l.startsWith('U')) amt = l.slice(1);
        else if (l.startsWith('P')) payee = l.slice(1);
        else if (l.startsWith('M')) memo = l.slice(1);
        else if (l.startsWith('L')) cat = l.slice(1);
      }
      if (!amt) continue;
      let paise = 0;
      try {
        paise = parseMoneyAmountToMinor(amt, currency);
      } catch {
        continue;
      }
      if (paise === 0) continue;
      rawRows.push({
        occurredUtc: parseFlexibleDateUtc(dt),
        type: paise >= 0 ? 'income' : 'expense',
        amountPaise: Math.abs(paise),
        note: [payee, memo].filter(Boolean).join(' · ') || 'QIF Entry',
        tags: ['qif'],
        accountName: '',
        categoryName: cat,
      });
    }
  } else if (detected === 'mt940') {
    const lines = rawText.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/^:61:(\d{6})(?:\d{4})?(C|D|RC|RD)([\d,.]+)/);
      if (!m) continue;
      const yymmdd = m[1];
      const yr = 2000 + Number.parseInt(yymmdd.slice(0, 2), 10);
      const mo = Number.parseInt(yymmdd.slice(2, 4), 10);
      const dy = Number.parseInt(yymmdd.slice(4, 6), 10);
      const isCredit = m[2].endsWith('C');
      const amtNormalized = m[3].replace(',', '.');
      let paise = 0;
      try {
        paise = Math.abs(parseMoneyAmountToMinor(amtNormalized, currency));
      } catch {
        continue;
      }
      const nextLine = lines[i + 1]?.startsWith(':86:') ? lines[i + 1].slice(4).trim() : '';
      rawRows.push({
        occurredUtc: Date.UTC(yr, mo - 1, dy, 12, 0),
        type: isCredit ? 'income' : 'expense',
        amountPaise: paise,
        note: nextLine || 'MT940 Entry',
        tags: ['mt940'],
        accountName: '',
        categoryName: '',
      });
    }
  } else if (detected === 'beancount') {
    const lines = rawText.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const hdr = lines[i].match(/^(\d{4}-\d{2}-\d{2})\s+[\*!]\s+"([^"]+)"(?:\s+"([^"]+)")?/);
      if (!hdr) continue;
      const dateMs = parseFlexibleDateUtc(hdr[1]);
      const note = [hdr[2], hdr[3]].filter(Boolean).join(' · ');
      let foundAmount = 0;
      let isExpense = true;
      let j = i + 1;
      while (j < lines.length && /^\s+/.test(lines[j])) {
        const post = lines[j].trim().match(/^([A-Za-z0-9:_-]+)\s+([+-]?[\d,.]+)\s+([A-Z]{3})/);
        if (post && foundAmount === 0) {
          try {
            const val = parseMoneyAmountToMinor(post[2], post[3]);
            foundAmount = Math.abs(val);
            isExpense = post[1].startsWith('Expenses') ? true : post[1].startsWith('Income') ? false : val > 0;
          } catch {
            // ignore
          }
        }
        j++;
      }
      if (foundAmount > 0) {
        rawRows.push({
          occurredUtc: dateMs,
          type: isExpense ? 'expense' : 'income',
          amountPaise: foundAmount,
          note,
          tags: ['beancount'],
          accountName: '',
          categoryName: '',
        });
      }
    }
  } else {
    // CSV formats: Thadam CSV, Indian Bank CSV, Indian UPI CSV, Indian Brokerage CSV
    const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length >= 2) {
      const headerIdx = lines.findIndex((l) => {
        const low = l.toLowerCase();
        return (low.includes('date') || low.includes('dt')) && (low.includes('amount') || low.includes('debit') || low.includes('withdrawal') || low.includes('paise'));
      });
      const startRow = headerIdx >= 0 ? headerIdx : 0;
      const header = splitCsvLine(lines[startRow]).map((h) => h.toLowerCase().trim());

      const dateIdx = header.findIndex((h) => h.includes('date') || h === 'dt' || h.includes('value dt'));
      const typeIdx = header.findIndex((h) => h === 'type' || h.includes('dr/cr') || h.includes('drcr'));
      const paiseIdx = header.findIndex((h) => h.includes('paise'));
      const amtIdx = header.findIndex((h) => h.includes('amount') && !h.includes('paise'));
      const debitIdx = header.findIndex((h) => h.includes('withdrawal') || h.includes('debit') || h === 'dr');
      const creditIdx = header.findIndex((h) => h.includes('deposit') || h.includes('credit') || h === 'cr');
      const noteIdx = header.findIndex(
        (h) => h.includes('narration') || h.includes('particulars') || h.includes('description') || h.includes('note') || h.includes('merchant') || h.includes('remark')
      );
      const catIdx = header.findIndex((h) => h.includes('cat'));
      const accIdx = header.findIndex((h) => h === 'account' || h.includes('from') || h.includes('bank'));
      const tagsIdx = header.findIndex((h) => h.includes('tag'));

      for (let i = startRow + 1; i < lines.length; i++) {
        const cols = splitCsvLine(lines[i]);
        if (cols.length < 2) continue;

        const occurredUtc = parseFlexibleDateUtc(dateIdx >= 0 ? cols[dateIdx] ?? '' : '');
        let amountPaise = 0;
        let type: TransactionType = 'expense';

        if (paiseIdx >= 0 && cols[paiseIdx]?.trim()) {
          amountPaise = Math.trunc(Number.parseInt(cols[paiseIdx], 10) || 0);
          const rawT = (typeIdx >= 0 ? cols[typeIdx] : 'expense').toLowerCase().trim();
          type = rawT === 'income' || rawT === 'transfer' || rawT === 'adjustment' ? rawT : 'expense';
        } else if (debitIdx >= 0 || creditIdx >= 0) {
          const drStr = debitIdx >= 0 ? (cols[debitIdx] ?? '').trim() : '';
          const crStr = creditIdx >= 0 ? (cols[creditIdx] ?? '').trim() : '';
          try {
            const dr = drStr ? Math.abs(parseMoneyAmountToMinor(drStr, currency)) : 0;
            const cr = crStr ? Math.abs(parseMoneyAmountToMinor(crStr, currency)) : 0;
            if (cr > 0 && dr === 0) {
              amountPaise = cr;
              type = 'income';
            } else if (dr > 0) {
              amountPaise = dr;
              type = 'expense';
            }
          } catch {
            continue;
          }
        } else if (amtIdx >= 0 && cols[amtIdx]?.trim()) {
          try {
            const parsedAmt = parseMoneyAmountToMinor(cols[amtIdx], currency);
            amountPaise = Math.abs(parsedAmt);
            const rawT = (typeIdx >= 0 ? cols[typeIdx] : '').toLowerCase().trim();
            if (rawT === 'cr' || rawT === 'credit' || rawT === 'income' || rawT === 'received') {
              type = 'income';
            } else if (rawT === 'transfer') {
              type = 'transfer';
            } else if (rawT === 'adjustment') {
              type = 'adjustment';
              amountPaise = parsedAmt;
            } else {
              type = parsedAmt < 0 ? 'expense' : rawT === 'dr' || rawT === 'debit' || rawT === 'expense' ? 'expense' : 'expense';
            }
          } catch {
            continue;
          }
        }

        if (amountPaise === 0) continue;

        const note = (noteIdx >= 0 ? cols[noteIdx] ?? '' : '').replace(/^'/, '').trim();
        const categoryName = catIdx >= 0 ? (cols[catIdx] ?? '').replace(/^'/, '').trim() : '';
        const accountName = accIdx >= 0 ? (cols[accIdx] ?? '').replace(/^'/, '').trim() : '';
        const tags = tagsIdx >= 0 && cols[tagsIdx] ? cols[tagsIdx].split(';').map((t) => t.trim()).filter(Boolean) : [];

        rawRows.push({
          occurredUtc,
          type,
          amountPaise,
          note: note || categoryName || 'Imported Entry',
          tags,
          accountName,
          categoryName,
        });
      }
    }
  }

  return rawRows.map((r, idx) => {
    const dayBucket = Math.floor(r.occurredUtc / 86_400_000);
    const normNote = r.note.toLowerCase().trim();
    const isDuplicate = existing.some(
      (ex) =>
        !ex.deletedUtc &&
        Math.abs(ex.amountPaise) === Math.abs(r.amountPaise) &&
        Math.abs(Math.floor(ex.occurredUtc / 86_400_000) - dayBucket) <= 1 &&
        (ex.note.toLowerCase().trim() === normNote || ex.type === r.type)
    );
    const matchedCatByName = r.categoryName
      ? categories.find((c) => c.name.toLowerCase() === r.categoryName.toLowerCase())?.id ?? null
      : null;
    const suggestedCategoryId =
      matchedCatByName ?? suggestCategoryFromNote(r.note, r.type, categories, existing);

    return {
      id: `imp_${idx}_${r.occurredUtc}`,
      occurredUtc: r.occurredUtc,
      type: r.type,
      amountPaise: r.amountPaise,
      currency,
      note: r.note,
      tags: r.tags,
      accountName: r.accountName,
      categoryName: r.categoryName,
      suggestedCategoryId,
      isDuplicate,
      detectedFormat: detected,
      previewAmount: formatMinorCurrency(r.amountPaise, currency),
    };
  });
}
