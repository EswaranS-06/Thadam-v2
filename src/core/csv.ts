import {formatPaiseInr, parseInrToPaise} from './money';
import {evaluateMovedAndLateness} from './time';
import type {Account, Category, Profile, Project, Task, TimeLog, Transaction, TransactionType} from './types';

function neutralizeFormula(val: string, allowSignedNumber = false): string {
  if (allowSignedNumber && /^-?\d+(\.\d+)?$/.test(val.trim())) {
    return val;
  }
  if (/^[=+\-@\t\r]/.test(val)) {
    return `'${val}`;
  }
  return val;
}

function escapeCsvCell(val: string, allowSignedNumber = false): string {
  const safe = neutralizeFormula(val, allowSignedNumber);
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function exportTransactionsToCsv(
  transactions: Transaction[],
  accounts: Account[],
  categories: Category[],
  profiles?: Profile[]
): string {
  const accMap = new Map(accounts.map((a) => [a.id, a.name]));
  const catMap = new Map(categories.map((c) => [c.id, c.name]));
  const profMap = profiles ? new Map(profiles.map((p) => [p.id, p.name])) : null;

  const headers = [
    ...(profMap ? ['Profile'] : []),
    'Transaction ID',
    'Date (ISO UTC)',
    'Type',
    'Amount (INR)',
    'Amount (Paise)',
    'Account',
    'To Account',
    'Category',
    'Tags',
    'Note',
  ];
  const lines = [headers.join(',')];

  for (const tx of transactions) {
    const row: Array<[string, boolean]> = [
      ...(profMap ? [[profMap.get(tx.profileId) ?? tx.profileId, false] as [string, boolean]] : []),
      [tx.id, false],
      [new Date(tx.occurredUtc).toISOString(), false],
      [tx.type, false],
      [(tx.amountPaise / 100).toFixed(2), true],
      [String(tx.amountPaise), true],
      [accMap.get(tx.accountId) ?? tx.accountId, false],
      [tx.toAccountId ? accMap.get(tx.toAccountId) ?? tx.toAccountId : '', false],
      [tx.categoryId ? catMap.get(tx.categoryId) ?? tx.categoryId : '', false],
      [tx.tags.join(';'), false],
      [tx.note, false],
    ];
    lines.push(row.map(([cell, isNum]) => escapeCsvCell(cell, isNum)).join(','));
  }

  return lines.join('\n');
}

export function exportTasksHistoryToCsv(
  tasks: Task[],
  projects: Project[],
  timeLogs: TimeLog[],
  profiles?: Profile[]
): string {
  const projMap = new Map(projects.map((p) => [p.id, p.name]));
  const profMap = profiles ? new Map(profiles.map((p) => [p.id, p.name])) : null;

  const logsByTask = new Map<string, {totalSeconds: number; count: number; firstStartedUtc: number | null}>();
  for (const l of timeLogs) {
    const prev = logsByTask.get(l.taskId) ?? {totalSeconds: 0, count: 0, firstStartedUtc: null};
    prev.totalSeconds += l.durationSeconds;
    prev.count += 1;
    if (prev.firstStartedUtc === null || l.startedUtc < prev.firstStartedUtc) {
      prev.firstStartedUtc = l.startedUtc;
    }
    logsByTask.set(l.taskId, prev);
  }

  const headers = [
    ...(profMap ? ['Profile'] : []),
    'Task ID',
    'Title',
    'Project',
    'Status',
    'Priority',
    'Estimate (Min)',
    'Tracked (Min)',
    'Sessions',
    'Tags',
    'Repeat Rule',
    'Original Start (ISO UTC)',
    'Planned Start (ISO UTC)',
    'Actual First Start (ISO UTC)',
    'Schedule Verdict',
    'Moved Delta',
    'Due (ISO UTC)',
    'Completed At (ISO UTC)',
    'Created At (ISO UTC)',
    'Notes',
  ];
  const lines = [headers.join(',')];

  for (const t of tasks) {
    const logStats = logsByTask.get(t.id);
    const trackedMin = Math.round((logStats?.totalSeconds ?? 0) / 60);
    const verdict = evaluateMovedAndLateness(t.originalStartUtc, t.plannedStartUtc, logStats?.firstStartedUtc ?? null);

    const row: Array<[string, boolean]> = [
      ...(profMap ? [[profMap.get(t.profileId) ?? t.profileId, false] as [string, boolean]] : []),
      [t.id, false],
      [t.title, false],
      [t.projectId ? projMap.get(t.projectId) ?? t.projectId : '', false],
      [t.status, false],
      [t.priority, false],
      [String(t.estimateMinutes), true],
      [String(trackedMin), true],
      [String(logStats?.count ?? 0), true],
      [t.tags.join(';'), false],
      [t.repeatRule, false],
      [t.originalStartUtc !== null ? new Date(t.originalStartUtc).toISOString() : '', false],
      [t.plannedStartUtc !== null ? new Date(t.plannedStartUtc).toISOString() : '', false],
      [logStats?.firstStartedUtc !== null && logStats?.firstStartedUtc !== undefined ? new Date(logStats.firstStartedUtc).toISOString() : '', false],
      [verdict.statusLabel, false],
      [verdict.movedLabel ?? '', false],
      [t.dueUtc !== null ? new Date(t.dueUtc).toISOString() : '', false],
      [t.completedUtc !== null ? new Date(t.completedUtc).toISOString() : '', false],
      [new Date(t.createdAtUtc).toISOString(), false],
      [t.notes, false],
    ];
    lines.push(row.map(([cell, isNum]) => escapeCsvCell(cell, isNum)).join(','));
  }

  return lines.join('\n');
}

export async function computeSha256Hex(content: string): Promise<string> {
  const bytes = new TextEncoder().encode(content);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function extractExpectedSha256Hex(input: string, targetFilename?: string): string {
  const lines = input
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return '';

  if (targetFilename && lines.length > 1) {
    const matched = lines.find((l) => l.endsWith(targetFilename));
    if (matched) {
      return (matched.match(/[a-fA-F0-9]{64}/)?.[0] ?? '').toLowerCase();
    }
  }
  return (lines[0].match(/[a-fA-F0-9]{64}/)?.[0] ?? '').toLowerCase();
}

export async function verifyCsvChecksum(
  csvContent: string,
  expectedHashOrManifest: string,
  targetFilename?: string
): Promise<{valid: boolean; actualHex: string; expectedHex: string}> {
  const actualHex = await computeSha256Hex(csvContent);
  const expectedHex = extractExpectedSha256Hex(expectedHashOrManifest, targetFilename);
  return {
    valid: expectedHex.length === 64 && actualHex === expectedHex,
    actualHex,
    expectedHex,
  };
}

export function formatSha256Manifest(entries: Array<{filename: string; sha256: string}>): string {
  return entries.map((e) => `${e.sha256}  ${e.filename}`).join('\n') + '\n';
}

function parseCsvLine(line: string): string[] {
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

export interface ParsedCsvImportRow {
  occurredUtc: number;
  type: TransactionType;
  amountPaise: number;
  note: string;
  tags: string[];
  categoryName: string;
  accountName: string;
  previewFormatted: string;
}

export function parseTransactionsCsv(csvText: string): ParsedCsvImportRow[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const header = parseCsvLine(lines[0]).map((h) => h.toLowerCase().trim());
  const dateIdx = header.findIndex((h) => h.includes('date'));
  const typeIdx = header.findIndex((h) => h.includes('type'));
  const paiseIdx = header.findIndex((h) => h.includes('paise'));
  const inrIdx = header.findIndex((h) => h.includes('amount') && !h.includes('paise'));
  const noteIdx = header.findIndex((h) => h.includes('note') || h.includes('desc'));
  const catIdx = header.findIndex((h) => h.includes('cat'));
  const accIdx = header.findIndex((h) => h === 'account' || h.includes('from'));
  const tagsIdx = header.findIndex((h) => h.includes('tag'));

  const results: ParsedCsvImportRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    if (cols.length < 2) continue;

    const rawDate = dateIdx >= 0 ? cols[dateIdx] : '';
    const parsedTime = rawDate ? Date.parse(rawDate) : Date.now();
    const occurredUtc = Number.isNaN(parsedTime) ? Date.now() : parsedTime;

    const rawType = (typeIdx >= 0 ? cols[typeIdx] : 'expense').toLowerCase().trim();
    const type: TransactionType =
      rawType === 'income' || rawType === 'transfer' || rawType === 'adjustment' ? rawType : 'expense';

    let amountPaise = 0;
    if (paiseIdx >= 0 && cols[paiseIdx]) {
      amountPaise = Math.trunc(Number.parseInt(cols[paiseIdx], 10) || 0);
    } else if (inrIdx >= 0 && cols[inrIdx]) {
      amountPaise = parseInrToPaise(cols[inrIdx]);
    }
    if (amountPaise === 0) continue;

    const tags = tagsIdx >= 0 && cols[tagsIdx] ? cols[tagsIdx].split(';').map((t) => t.trim()).filter(Boolean) : [];
    const note = noteIdx >= 0 ? cols[noteIdx] ?? '' : '';
    const categoryName = catIdx >= 0 ? cols[catIdx] ?? '' : '';
    const accountName = accIdx >= 0 ? cols[accIdx] ?? '' : '';

    results.push({
      occurredUtc,
      type,
      amountPaise,
      note,
      tags,
      categoryName,
      accountName,
      previewFormatted: formatPaiseInr(amountPaise),
    });
  }
  return results;
}
