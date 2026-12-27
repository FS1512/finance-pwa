/**
 * Exact money helpers. Every amount in the app is an integer number of paise.
 * Parsing works on the decimal STRING (never via floating point) so 0.1 + 0.2 style drift cannot happen.
 */

export interface MoneyFormatOptions {
  /** true = Indian grouping 12,34,567.89 ; false = international 1,234,567.89 */
  indian?: boolean;
  symbol?: string;
  /** show paise (default true) */
  decimals?: boolean;
  /** prefix + for positive numbers */
  showPlus?: boolean;
}

/** Insert thousands separators into a string of digits. */
export function groupDigits(digits: string, indian: boolean): string {
  if (!indian) return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  if (digits.length <= 3) return digits;
  const last3 = digits.slice(-3);
  const rest = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${rest},${last3}`;
}

export function formatMoney(paise: number, opts: MoneyFormatOptions = {}): string {
  const { indian = true, symbol = '₹', decimals = true, showPlus = false } = opts;
  const neg = paise < 0;
  const abs = Math.abs(Math.round(paise));
  let whole = Math.floor(abs / 100);
  let frac = abs % 100;
  if (!decimals) {
    // round half up to whole rupees
    if (frac >= 50) whole += 1;
    frac = 0;
  }
  const body = groupDigits(String(whole), indian) + (decimals ? '.' + String(frac).padStart(2, '0') : '');
  const sign = neg ? '-' : showPlus && abs > 0 ? '+' : '';
  return `${sign}${symbol}${body}`;
}

/** Short labels for chart axes: ₹1.2 Cr / ₹4.5 L / ₹12K  (or M / K in international mode). */
export function formatCompact(paise: number, indian = true, symbol = '₹'): string {
  const neg = paise < 0 ? '-' : '';
  const rupees = Math.abs(paise) / 100;
  const trim = (n: number) => String(Math.round(n * 100) / 100);
  if (indian) {
    if (rupees >= 1e7) return `${neg}${symbol}${trim(rupees / 1e7)} Cr`;
    if (rupees >= 1e5) return `${neg}${symbol}${trim(rupees / 1e5)} L`;
    if (rupees >= 1e3) return `${neg}${symbol}${trim(rupees / 1e3)}K`;
  } else {
    if (rupees >= 1e9) return `${neg}${symbol}${trim(rupees / 1e9)}B`;
    if (rupees >= 1e6) return `${neg}${symbol}${trim(rupees / 1e6)}M`;
    if (rupees >= 1e3) return `${neg}${symbol}${trim(rupees / 1e3)}K`;
  }
  return `${neg}${symbol}${Math.round(rupees)}`;
}

/**
 * Parse a money string ("1,23,456.78", "₹ 240", "(500.00)", "-12.5", "Rs. 99") into SIGNED integer paise.
 * Returns null when the text is not a number. Parentheses mean negative.
 */
export function parseAmountToPaise(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return null;
    return Math.round(input * 100);
  }
  let s = String(input).trim();
  if (!s) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/₹|rs\.?|inr|\s|,/gi, '');
  if (s.startsWith('-')) {
    negative = !negative;
    s = s.slice(1);
  } else if (s.startsWith('+')) {
    s = s.slice(1);
  }
  const m = /^(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m || (m[1] === '' && (m[2] === undefined || m[2] === ''))) return null;
  const whole = m[1] === '' ? 0 : parseInt(m[1], 10);
  const fracDigits = (m[2] ?? '').padEnd(3, '0');
  let frac = parseInt(fracDigits.slice(0, 2), 10);
  if (parseInt(fracDigits[2], 10) >= 5) frac += 1; // round half up on the third decimal
  const paise = whole * 100 + frac;
  return negative ? -paise : paise;
}

/** Parse a debit/credit marker next to an amount. Returns 'dr' | 'cr' | null. */
export function parseDrCr(s: string | undefined | null): 'dr' | 'cr' | null {
  if (!s) return null;
  const t = s.trim().toLowerCase();
  if (/^(dr|d|debit|withdrawal|w)\.?$/.test(t) || /\bdr\b/.test(t)) return 'dr';
  if (/^(cr|c|credit|deposit)\.?$/.test(t) || /\bcr\b/.test(t)) return 'cr';
  return null;
}

/** Integer division rounding half away from zero. */
export function roundDiv(a: number, b: number): number {
  if (b === 0) return 0;
  const q = a / b;
  return q < 0 ? -Math.round(-q) : Math.round(q);
}

/** Percentage with one decimal, for DISPLAY only. */
export function pct(part: number, whole: number): number {
  if (whole === 0) return 0;
  return Math.round((part / whole) * 1000) / 10;
}

/** Sum an array of integer paise. */
export function sum(values: number[]): number {
  let t = 0;
  for (const v of values) t += v;
  return t;
}

/** Convert a user-typed rupee string to paise, throwing a friendly error when invalid. */
export function rupeesToPaiseStrict(input: string): number {
  const p = parseAmountToPaise(input);
  if (p === null) throw new Error(`"${input}" is not a valid amount`);
  return p;
}

/** Paise -> plain editable string like "1234.50" (no symbols, no grouping). */
export function paiseToInput(paise: number): string {
  const neg = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  return `${neg}${whole}.${String(frac).padStart(2, '0')}`;
}
