/**
 * Natural-language date ranges: "last month", "this week", "last 90 days", "Q3", "November vs December",
 * "FY 2025-26", "november 2025", "today", "this year" ...
 * Quarters are Indian financial-year quarters (Q1 = Apr-Jun ... Q4 = Jan-Mar).
 */
import {
  addDays,
  addMonthsKey,
  fyLabel,
  fyQuarterRange,
  fyRange,
  fyStartYear,
  MONTH_NAMES,
  monthKey,
  monthRange,
  parseFY,
  parseISO,
  weekStart,
} from '../lib/dates';

export interface Range {
  from: string;
  to: string;
  label: string;
}

interface Found {
  index: number;
  length: number;
  range: Range;
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export function monthRangeLabeled(key: string): Range {
  const r = monthRange(key);
  const [y, m] = key.split('-').map(Number);
  return { ...r, label: `${cap(MONTH_NAMES[m - 1])} ${y}` };
}

export function parseRanges(textRaw: string, today: string): Range[] {
  const text = textRaw.toLowerCase();
  const found: Found[] = [];
  const push = (m: RegExpExecArray, range: Range) => found.push({ index: m.index, length: m[0].length, range });
  const curKey = monthKey(today);
  const curFY = fyStartYear(today);

  // financial year: "fy 2025-26", "fy25-26", "2025-26", "this financial year", "last financial year"
  let m: RegExpExecArray | null;
  const fyRe = /\b(?:fy\s*)?(\d{2,4})\s*[-/]\s*(\d{2,4})\b/g;
  while ((m = fyRe.exec(text))) {
    const sy = parseFY(m[0]);
    if (sy !== null) push(m, { ...fyRange(sy), label: fyLabel(sy) });
  }
  const fyWords = /\b(this|current|last|previous)\s+(?:financial\s+year|fiscal\s+year|fy)\b/g;
  while ((m = fyWords.exec(text))) {
    const sy = m[1] === 'this' || m[1] === 'current' ? curFY : curFY - 1;
    push(m, { ...fyRange(sy), label: fyLabel(sy) });
  }

  // quarters
  const qRe = /\bq([1-4])\b(?:\s*(?:of\s*)?(?:fy\s*)?(\d{2,4}\s*[-/]\s*\d{2,4}))?/g;
  while ((m = qRe.exec(text))) {
    let sy = m[2] ? parseFY(m[2]) : null;
    if (sy === null) {
      sy = curFY;
      const probe = fyQuarterRange(sy, Number(m[1]) as 1 | 2 | 3 | 4);
      if (probe.from > today) sy -= 1; // asked for a quarter that has not started yet -> use the last one
    }
    const q = Number(m[1]) as 1 | 2 | 3 | 4;
    push(m, { ...fyQuarterRange(sy, q), label: `Q${q} ${fyLabel(sy)}` });
  }
  const thisQ = /\b(this|current|last|previous)\s+quarter\b/g;
  while ((m = thisQ.exec(text))) {
    const { y, m: mo } = parseISO(today);
    const monthsSinceApr = (mo + 12 - 4) % 12;
    let q = Math.floor(monthsSinceApr / 3) + 1;
    let sy = curFY;
    if (m[1] === 'last' || m[1] === 'previous') {
      q -= 1;
      if (q === 0) {
        q = 4;
        sy -= 1;
      }
    }
    void y;
    push(m, { ...fyQuarterRange(sy, q as 1 | 2 | 3 | 4), label: `Q${q} ${fyLabel(sy)}` });
  }

  // relative windows
  const relRe = /\b(?:last|past|previous)\s+(\d{1,4})\s+(day|days|week|weeks|month|months)\b/g;
  while ((m = relRe.exec(text))) {
    const n = Number(m[1]);
    const unit = m[2].startsWith('day') ? 1 : m[2].startsWith('week') ? 7 : 0;
    if (unit) push(m, { from: addDays(today, -(n * unit) + 1), to: today, label: `last ${n} ${m[2]}` });
    else {
      const startKey = addMonthsKey(curKey, -n);
      const from = `${startKey}-${String(parseISO(today).d).padStart(2, '0')}`;
      push(m, { from: addDays(from, 1) > today ? today : addDays(from, 1), to: today, label: `last ${n} ${m[2]}` });
    }
  }

  const simple: [RegExp, () => Range][] = [
    [/\btoday\b/g, () => ({ from: today, to: today, label: 'today' })],
    [/\byesterday\b/g, () => ({ from: addDays(today, -1), to: addDays(today, -1), label: 'yesterday' })],
    [/\bthis week\b/g, () => ({ from: weekStart(today), to: today, label: 'this week' })],
    [/\blast week\b/g, () => {
      const s = addDays(weekStart(today), -7);
      return { from: s, to: addDays(s, 6), label: 'last week' };
    }],
    [/\b(?:this|current) month\b/g, () => ({ ...monthRange(curKey), to: today, label: `this month (${monthRangeLabeled(curKey).label})` })],
    [/\b(?:last|previous|prior) month\b/g, () => monthRangeLabeled(addMonthsKey(curKey, -1))],
    [/\bthis year\b/g, () => ({ from: `${parseISO(today).y}-01-01`, to: today, label: `${parseISO(today).y} so far` })],
    [/\blast year\b/g, () => ({ from: `${parseISO(today).y - 1}-01-01`, to: `${parseISO(today).y - 1}-12-31`, label: String(parseISO(today).y - 1) })],
    [/\bytd\b|\byear to date\b/g, () => ({ from: fyRange(curFY).from, to: today, label: `${fyLabel(curFY)} so far` })],
  ];
  for (const [re, make] of simple) {
    while ((m = re.exec(text))) push(m, make());
  }

  // month names, optionally with a year: "november", "nov 2025", "in december"
  const monthRe = new RegExp(`\\b(${MONTH_NAMES.map((x) => x.slice(0, 3)).join('|')})[a-z]*\\.?(?:\\s+(20\\d{2}))?\\b`, 'g');
  while ((m = monthRe.exec(text))) {
    const word = m[0].trim().split(/\s+/)[0].replace('.', '');
    const idx = MONTH_NAMES.findIndex((n) => n === word || (word.length >= 3 && n.startsWith(word) && word.length <= n.length));
    if (idx < 0) continue;
    // "may" is also a verb: only treat it as a month when clearly used as one
    if (word === 'may' && !m[2] && !/\b(in|of|for|during|vs|versus|and|to|from|between)\s+may\b/.test(text)) continue;
    // avoid matching ordinary words that begin with a month abbreviation (e.g. "market", "decide")
    if (!MONTH_NAMES.includes(word) && !['jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec'].includes(word)) continue;
    const { y } = parseISO(today);
    let year = m[2] ? Number(m[2]) : y;
    const key = `${year}-${String(idx + 1).padStart(2, '0')}`;
    if (!m[2] && key > curKey) year -= 1; // a month later than this one means last year's
    push(m, monthRangeLabeled(`${year}-${String(idx + 1).padStart(2, '0')}`));
  }

  // keep earliest-first, drop overlaps (prefer the longer match)
  found.sort((a, b) => a.index - b.index || b.length - a.length);
  const kept: Found[] = [];
  for (const f of found) {
    const last = kept[kept.length - 1];
    if (last && f.index < last.index + last.length) continue;
    kept.push(f);
  }
  return kept.map((k) => k.range);
}

/** The window of equal length immediately before r (for "compared with before"). */
export function previousPeriod(r: Range): Range {
  const days = Math.round((Date.parse(r.to) - Date.parse(r.from)) / 86400000) + 1;
  const to = addDays(r.from, -1);
  return { from: addDays(to, -(days - 1)), to, label: 'the period before' };
}
