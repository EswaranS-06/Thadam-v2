import type {Priority, RepeatRule} from './types';

export function getDeviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

interface LocalDateParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  hour: number; // 0..23
  minute: number; // 0..59
  second: number; // 0..59
  weekday: number; // 0 (Sun)..6 (Sat)
}

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function getLocalDateParts(utcMs: number, timeZone: string = getDeviceTimeZone()): LocalDateParts {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
    hour12: false,
  });
  const parts = fmt.formatToParts(new Date(utcMs));
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const hourRaw = Number.parseInt(map.hour ?? '0', 10);
  return {
    year: Number.parseInt(map.year ?? '1970', 10),
    month: Number.parseInt(map.month ?? '1', 10),
    day: Number.parseInt(map.day ?? '1', 10),
    hour: hourRaw === 24 ? 0 : hourRaw,
    minute: Number.parseInt(map.minute ?? '0', 10),
    second: Number.parseInt(map.second ?? '0', 10),
    weekday: WEEKDAY_MAP[map.weekday ?? 'Sun'] ?? 0,
  };
}

/**
 * Converts a local wall-clock date/time in `timeZone` back to UTC epoch ms.
 * Handles DST and arbitrary timezone offsets accurately without external libraries.
 */
export function localDateTimeToUtcMs(
  parts: {year: number; month: number; day: number; hour?: number; minute?: number; second?: number},
  timeZone: string = getDeviceTimeZone()
): number {
  const h = parts.hour ?? 0;
  const m = parts.minute ?? 0;
  const s = parts.second ?? 0;
  const targetUtcGuess = Date.UTC(parts.year, parts.month - 1, parts.day, h, m, s, 0);

  // Two-pass offset refinement handles DST transitions cleanly
  let guess = targetUtcGuess;
  for (let i = 0; i < 2; i++) {
    const observed = getLocalDateParts(guess, timeZone);
    const observedAsUtc = Date.UTC(
      observed.year,
      observed.month - 1,
      observed.day,
      observed.hour,
      observed.minute,
      observed.second,
      0
    );
    const diff = targetUtcGuess - observedAsUtc;
    guess += diff;
    if (diff === 0) break;
  }
  return guess;
}

export function getLocalDateKey(utcMs: number, timeZone: string = getDeviceTimeZone()): string {
  const p = getLocalDateParts(utcMs, timeZone);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

export function getLocalDayBoundsUtc(
  utcMs: number,
  timeZone: string = getDeviceTimeZone()
): {startUtc: number; endUtc: number; dateKey: string} {
  const p = getLocalDateParts(utcMs, timeZone);
  const startUtc = localDateTimeToUtcMs({year: p.year, month: p.month, day: p.day, hour: 0, minute: 0, second: 0}, timeZone);
  // Next calendar day midnight in the same timezone
  const nextCal = new Date(Date.UTC(p.year, p.month - 1, p.day + 1));
  const endUtc =
    localDateTimeToUtcMs(
      {
        year: nextCal.getUTCFullYear(),
        month: nextCal.getUTCMonth() + 1,
        day: nextCal.getUTCDate(),
        hour: 0,
        minute: 0,
        second: 0,
      },
      timeZone
    ) - 1;
  return {
    startUtc,
    endUtc,
    dateKey: `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`,
  };
}

export function getLocalMonthBoundsUtc(
  utcMs: number,
  timeZone: string = getDeviceTimeZone()
): {startUtc: number; endUtc: number; monthKey: string} {
  const p = getLocalDateParts(utcMs, timeZone);
  const startUtc = localDateTimeToUtcMs({year: p.year, month: p.month, day: 1, hour: 0, minute: 0, second: 0}, timeZone);
  const nextMonth = p.month === 12 ? {year: p.year + 1, month: 1} : {year: p.year, month: p.month + 1};
  const endUtc =
    localDateTimeToUtcMs({year: nextMonth.year, month: nextMonth.month, day: 1, hour: 0, minute: 0, second: 0}, timeZone) - 1;
  return {
    startUtc,
    endUtc,
    monthKey: `${p.year}-${String(p.month).padStart(2, '0')}`,
  };
}

export function getDaysInMonth(year: number, month1To12: number): number {
  return new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
}

/**
 * Advances a UTC timestamp to its next occurrence according to `rule` in the given timezone.
 * Clamps month-end dates properly (e.g., Jan 31 monthly -> Feb 28 / Feb 29).
 */
export function computeNextRepeatUtc(
  currentUtc: number,
  rule: RepeatRule,
  timeZone: string = getDeviceTimeZone()
): number | null {
  if (rule === 'none') return null;
  const p = getLocalDateParts(currentUtc, timeZone);

  if (rule === 'daily') {
    const next = new Date(Date.UTC(p.year, p.month - 1, p.day + 1));
    return localDateTimeToUtcMs(
      {year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate(), hour: p.hour, minute: p.minute, second: p.second},
      timeZone
    );
  }

  if (rule === 'weekdays') {
    let addDays = 1;
    if (p.weekday === 5) addDays = 3; // Fri -> Mon
    else if (p.weekday === 6) addDays = 2; // Sat -> Mon
    const next = new Date(Date.UTC(p.year, p.month - 1, p.day + addDays));
    return localDateTimeToUtcMs(
      {year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate(), hour: p.hour, minute: p.minute, second: p.second},
      timeZone
    );
  }

  if (rule === 'weekly') {
    const next = new Date(Date.UTC(p.year, p.month - 1, p.day + 7));
    return localDateTimeToUtcMs(
      {year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate(), hour: p.hour, minute: p.minute, second: p.second},
      timeZone
    );
  }

  if (rule === 'monthly' || rule === 'month_end') {
    const nextYear = p.month === 12 ? p.year + 1 : p.year;
    const nextMonth = p.month === 12 ? 1 : p.month + 1;
    const maxDay = getDaysInMonth(nextYear, nextMonth);
    const targetDay = rule === 'month_end' ? maxDay : Math.min(p.day, maxDay);
    return localDateTimeToUtcMs(
      {year: nextYear, month: nextMonth, day: targetDay, hour: p.hour, minute: p.minute, second: p.second},
      timeZone
    );
  }

  return null;
}

export interface ScheduleVerdict {
  status: 'unscheduled' | 'planned' | 'on_time' | 'early' | 'late';
  statusLabel: string;
  movedLabel: string | null;
  movedMinutes: number;
  latenessMinutes: number;
}

/**
 * Evaluates moved-time and lateness rules:
 * - If moved from 4:00 to 4:15 and started at 4:15:
 *   status = 'on_time', statusLabel = 'On time', movedLabel = 'moved 15 min later'
 * - Lateness is ALWAYS measured against the moved (plannedStartUtc) time.
 */
export function evaluateMovedAndLateness(
  originalStartUtc: number | null,
  plannedStartUtc: number | null,
  actualStartUtc: number | null,
  toleranceMinutes = 5
): ScheduleVerdict {
  if (plannedStartUtc === null) {
    return {
      status: 'unscheduled',
      statusLabel: 'Unscheduled',
      movedLabel: null,
      movedMinutes: 0,
      latenessMinutes: 0,
    };
  }

  let movedMinutes = 0;
  let movedLabel: string | null = null;
  if (originalStartUtc !== null && originalStartUtc !== plannedStartUtc) {
    movedMinutes = Math.round((plannedStartUtc - originalStartUtc) / 60_000);
    if (movedMinutes > 0) {
      movedLabel = `moved ${movedMinutes} min later`;
    } else if (movedMinutes < 0) {
      movedLabel = `moved ${Math.abs(movedMinutes)} min earlier`;
    }
  }

  if (actualStartUtc === null) {
    return {
      status: 'planned',
      statusLabel: 'Planned',
      movedLabel,
      movedMinutes,
      latenessMinutes: 0,
    };
  }

  const latenessMinutes = Math.round((actualStartUtc - plannedStartUtc) / 60_000);
  if (Math.abs(latenessMinutes) <= toleranceMinutes) {
    return {
      status: 'on_time',
      statusLabel: 'On time',
      movedLabel,
      movedMinutes,
      latenessMinutes,
    };
  }

  if (latenessMinutes > toleranceMinutes) {
    return {
      status: 'late',
      statusLabel: `${latenessMinutes} min late`,
      movedLabel,
      movedMinutes,
      latenessMinutes,
    };
  }

  return {
    status: 'early',
    statusLabel: `${Math.abs(latenessMinutes)} min early`,
    movedLabel,
    movedMinutes,
    latenessMinutes,
  };
}

export function formatTimeShort(utcMs: number, timeZone: string = getDeviceTimeZone()): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(utcMs));
}

export function formatDateShort(utcMs: number, timeZone: string = getDeviceTimeZone()): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(utcMs));
}

export function formatDurationSeconds(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatDurationMinutesHuman(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const hrs = Math.floor(m / 60);
  const rem = m % 60;
  if (hrs === 0) return `${rem}m`;
  if (rem === 0) return `${hrs}h`;
  return `${hrs}h ${rem}m`;
}

/**
 * Parses quick task shorthand like:
 * "Pay electricity bill #Home @bills ~15m !high"
 */
export function parseQuickTaskShorthand(raw: string): {
  title: string;
  projectHint: string | null;
  tags: string[];
  estimateMinutes: number;
  priority: Priority;
} {
  let projectHint: string | null = null;
  const tags: string[] = [];
  let estimateMinutes = 30;
  let priority: Priority = 'medium';

  const tokens = raw.trim().split(/\s+/);
  const titleParts: string[] = [];

  for (const tok of tokens) {
    if ((tok.startsWith('#') || tok.startsWith('+')) && tok.length > 1 && !projectHint) {
      projectHint = tok.slice(1);
    } else if (tok.startsWith('@') && tok.length > 1) {
      tags.push(tok.slice(1).toLowerCase());
    } else if (/^~(\d+)(m|h)$/i.test(tok)) {
      const m = tok.match(/^~(\d+)(m|h)$/i)!;
      const val = Number.parseInt(m[1], 10);
      estimateMinutes = m[2].toLowerCase() === 'h' ? val * 60 : val;
    } else if (/^!(low|medium|med|high)$/i.test(tok)) {
      const p = tok.slice(1).toLowerCase();
      priority = p === 'med' ? 'medium' : (p as Priority);
    } else {
      titleParts.push(tok);
    }
  }

  return {
    title: titleParts.join(' ').trim() || raw.trim(),
    projectHint,
    tags: Array.from(new Set(tags)),
    estimateMinutes: Math.max(5, Math.min(480, estimateMinutes)),
    priority,
  };
}
