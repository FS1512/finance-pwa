/**
 * Date helpers. All dates are ISO strings (YYYY-MM-DD) in the user's LOCAL calendar.
 * Arithmetic uses UTC internally so daylight-saving can never shift a day.
 */

export const MONTH_NAMES = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
];
export const MONTH_SHORT = MONTH_NAMES.map((m) => m.slice(0, 3));

export const pad2 = (n: number) => String(n).padStart(2, '0');

export function isValidYMD(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1) return false;
  return d <= daysInMonth(y, m);
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function toISO(y: number, m: number, d: number): string {
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

export function todayISO(now: Date = new Date()): string {
  return toISO(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export function parseISO(iso: string): { y: number; m: number; d: number } {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return { y, m, d };
}

function monthFromName(name: string): number | null {
  const n = name.toLowerCase();
  const idx = MONTH_NAMES.findIndex((full) => full === n || full.slice(0, 3) === n.slice(0, 3));
  return idx >= 0 && n.length >= 3 ? idx + 1 : null;
}

function fullYear(y: number): number {
  if (y >= 100) return y;
  return y >= 70 ? 1900 + y : 2000 + y;
}

/**
 * Parse the date formats Indian banks use. Day-first is assumed for numeric dates.
 * Accepts: DD/MM/YYYY, DD-MM-YYYY, DD-MM-YY, DD.MM.YYYY, YYYY-MM-DD, 05 Nov 2025, 05-Nov-25, Nov 5, 2025.
 */
export function parseDate(input: string | null | undefined): string | null {
  if (!input) return null;
  const s = String(input).trim();
  let m: RegExpExecArray | null;

  m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/.exec(s);
  if (m) return isValidYMD(+m[1], +m[2], +m[3]) ? toISO(+m[1], +m[2], +m[3]) : null;

  m = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2}|\d{4})(?:\s.*)?$/.exec(s);
  if (m) {
    const y = fullYear(+m[3]);
    return isValidYMD(y, +m[2], +m[1]) ? toISO(y, +m[2], +m[1]) : null;
  }

  m = /^(\d{1,2})(?:st|nd|rd|th)?[\s\-.,]+([A-Za-z]{3,9})[\s\-.,]+(\d{2}|\d{4})$/.exec(s);
  if (m) {
    const mo = monthFromName(m[2]);
    const y = fullYear(+m[3]);
    return mo && isValidYMD(y, mo, +m[1]) ? toISO(y, mo, +m[1]) : null;
  }

  m = /^([A-Za-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{2}|\d{4})$/.exec(s);
  if (m) {
    const mo = monthFromName(m[1]);
    const y = fullYear(+m[3]);
    return mo && isValidYMD(y, mo, +m[2]) ? toISO(y, mo, +m[2]) : null;
  }
  return null;
}

/** ISO -> DD/MM/YYYY */
export function formatDate(iso: string): string {
  if (!iso) return '';
  const { y, m, d } = parseISO(iso);
  return `${pad2(d)}/${pad2(m)}/${y}`;
}

/** ISO -> "5 Nov" */
export function formatShort(iso: string): string {
  const { m, d } = parseISO(iso);
  return `${d} ${MONTH_SHORT[m - 1][0].toUpperCase()}${MONTH_SHORT[m - 1].slice(1)}`;
}

export function addDays(iso: string, n: number): string {
  const { y, m, d } = parseISO(iso);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return toISO(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function diffDays(a: string, b: string): number {
  const pa = parseISO(a);
  const pb = parseISO(b);
  return Math.round((Date.UTC(pb.y, pb.m - 1, pb.d) - Date.UTC(pa.y, pa.m - 1, pa.d)) / 86400000);
}

/** YYYY-MM key of a date */
export const monthKey = (iso: string) => iso.slice(0, 7);

export function addMonthsKey(key: string, n: number): string {
  const [y, m] = key.split('-').map(Number);
  const idx = y * 12 + (m - 1) + n;
  return `${Math.floor(idx / 12)}-${pad2((idx % 12) + 1)}`;
}

export function monthRange(key: string): { from: string; to: string } {
  const [y, m] = key.split('-').map(Number);
  return { from: toISO(y, m, 1), to: toISO(y, m, daysInMonth(y, m)) };
}

export function monthLabel(key: string, withYear = true): string {
  const [y, m] = key.split('-').map(Number);
  const name = MONTH_SHORT[m - 1][0].toUpperCase() + MONTH_SHORT[m - 1].slice(1);
  return withYear ? `${name} ${String(y).slice(2)}` : name;
}

/** Indian financial year (April - March) that contains the date. */
export function fyStartYear(iso: string): number {
  const { y, m } = parseISO(iso);
  return m >= 4 ? y : y - 1;
}

export function fyLabel(startYear: number): string {
  return `FY ${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
}

export const fyOf = (iso: string) => fyLabel(fyStartYear(iso));

export function fyRange(startYear: number): { from: string; to: string } {
  return { from: `${startYear}-04-01`, to: `${startYear + 1}-03-31` };
}

/** Quarter of an Indian FY: Q1 = Apr-Jun, Q2 = Jul-Sep, Q3 = Oct-Dec, Q4 = Jan-Mar. */
export function fyQuarterRange(startYear: number, q: 1 | 2 | 3 | 4): { from: string; to: string } {
  const startMonthIdx = 3 + (q - 1) * 3; // 0-based month index counted from Jan of startYear
  const y1 = startYear + Math.floor(startMonthIdx / 12);
  const m1 = (startMonthIdx % 12) + 1;
  const endIdx = startMonthIdx + 2;
  const y2 = startYear + Math.floor(endIdx / 12);
  const m2 = (endIdx % 12) + 1;
  return { from: toISO(y1, m1, 1), to: toISO(y2, m2, daysInMonth(y2, m2)) };
}

/** Parse "FY 2025-26", "fy25-26", "FY2025-2026", "2025-26" -> start year. */
export function parseFY(text: string): number | null {
  const m = /(?:fy\s*)?(\d{2,4})\s*[-/]\s*(\d{2,4})/i.exec(text);
  if (!m) return null;
  const a = +m[1];
  const b = +m[2];
  const start = a < 100 ? 2000 + a : a;
  const end = b < 100 ? Math.floor(start / 100) * 100 + b : b;
  return end === start + 1 ? start : null;
}

/** Monday-based start of the week containing iso. */
export function weekStart(iso: string): string {
  const { y, m, d } = parseISO(iso);
  const dow = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; // 0 = Monday
  return addDays(iso, -dow);
}

export function dayOfWeek(iso: string): number {
  const { y, m, d } = parseISO(iso);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; // 0 = Monday
}

/** Next occurrence (>= today) of a given day-of-month, clamped to month length. */
export function nextDayOfMonth(today: string, day: number): string {
  const { y, m } = parseISO(today);
  const clamp = (yy: number, mm: number) => Math.min(day, daysInMonth(yy, mm));
  const thisMonth = toISO(y, m, clamp(y, m));
  if (thisMonth >= today) return thisMonth;
  const key = addMonthsKey(`${y}-${pad2(m)}`, 1);
  const [ny, nm] = key.split('-').map(Number);
  return toISO(ny, nm, clamp(ny, nm));
}
