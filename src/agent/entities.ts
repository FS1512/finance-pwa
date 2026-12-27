import { ALL_CATEGORIES, CATEGORY_SYNONYMS } from '../lib/merchants';
import type { Data, PayMode } from '../lib/types';
import { parseRanges, type Range } from './dateRange';
import { normalizeText, similarity, tokenize } from './text';

export interface Entities {
  categories: string[];
  merchants: string[];
  modes: PayMode[];
  accountIds: string[];
  ranges: Range[];
  /** "top 5" style number */
  n: number | null;
}

const MODE_PATTERNS: [RegExp, PayMode][] = [
  [/\bdebit card\b/, 'Debit Card'],
  [/\bcredit card\b|\bcc\b|\bcard payments?\b|\bby card\b|\bon card\b/, 'Credit Card'],
  [/\bupi\b|\bgpay\b|\bphonepe\b|\bpaytm\b|\bbhim\b/, 'UPI'],
  [/\bcash\b/, 'Cash'],
  [/\bnet ?banking\b|\bneft\b|\bimps\b|\brtgs\b/, 'NetBanking'],
  [/\bauto[- ]?debit\b|\bnach\b|\becs\b|\bmandates?\b/, 'Auto-Debit'],
];

const GENERIC_ACCOUNT_WORDS = new Set(['savings', 'account', 'card', 'credit', 'wallet', 'cash', 'hand', 'pay', 'amazon', 'in', 'bank', 'my', 'the']);

/** Words that look like merchants but are really part of the question. */
const NOT_MERCHANT = new Set([
  'this', 'last', 'month', 'week', 'year', 'spend', 'spent', 'much', 'many', 'much', 'total', 'show', 'what', 'which', 'when',
  'compare', 'top', 'food', 'upi', 'cash', 'card', 'budget', 'left', 'income', 'salary', 'rent', 'fuel', 'due', 'days',
]);

export function extractEntities(question: string, data: Data, today: string): Entities {
  const text = normalizeText(question);
  const tokens = tokenize(question);

  // categories: synonyms + literal names
  const cats = new Set<string>();
  for (const t of tokens) {
    const hit = CATEGORY_SYNONYMS[t];
    if (hit) cats.add(hit);
  }
  for (const c of ALL_CATEGORIES) {
    const lc = c.toLowerCase();
    if (lc !== 'uncategorized' && text.includes(lc)) cats.add(c);
  }
  // fuzzy: "grocerys", "restarant"
  for (const t of tokens) {
    if (t.length < 5 || CATEGORY_SYNONYMS[t]) continue;
    for (const [word, cat] of Object.entries(CATEGORY_SYNONYMS)) {
      if (word.length >= 5 && similarity(t, word) >= 0.84) cats.add(cat);
    }
  }

  // merchants known from the data, with fuzzy matching for typos
  const merchants = new Map<string, string>();
  const known = new Map<string, string>();
  for (const t of data.transactions) if (!t.deleted && t.merchant) known.set(t.merchant.toLowerCase(), t.merchant);
  for (const [lc, name] of known) {
    const escaped = lc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`).test(text)) {
      merchants.set(lc, name);
      continue;
    }
    const first = lc.split(' ')[0];
    for (const t of tokens) {
      if (t.length >= 4 && !NOT_MERCHANT.has(t) && !CATEGORY_SYNONYMS[t] && first.length >= 4 && similarity(t, first) >= 0.82) {
        merchants.set(lc, name);
        break;
      }
    }
  }
  // a category word like "food" must not also pin a merchant by accident
  const modes: PayMode[] = [];
  for (const [re, mode] of MODE_PATTERNS) if (re.test(text) && !modes.includes(mode)) modes.push(mode);

  const accountIds: string[] = [];
  for (const a of data.accounts) {
    if (a.deleted) continue;
    const words = a.name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !GENERIC_ACCOUNT_WORDS.has(w));
    if (words.some((w) => tokens.includes(w))) accountIds.push(a.id);
  }

  const nMatch = /\btop\s+(\d{1,2})\b|\b(\d{1,2})\s+(?:biggest|largest|top)\b/.exec(text);
  const wordNums: Record<string, number> = { three: 3, five: 5, ten: 10, two: 2, four: 4 };
  const wn = /\btop\s+(two|three|four|five|ten)\b/.exec(text);
  const n = nMatch ? Number(nMatch[1] ?? nMatch[2]) : wn ? wordNums[wn[1]] : null;

  return {
    categories: [...cats],
    merchants: [...merchants.values()],
    modes,
    accountIds,
    ranges: parseRanges(question, today),
    n,
  };
}
