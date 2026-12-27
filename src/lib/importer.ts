import { parseDate } from './dates';
import { assignHashes } from './hash';
import { categorize, guessMode, guessTransfer, matchRules, normalizeMerchant } from './merchants';
import { parseAmountToPaise, parseDrCr } from './money';
import type { ParsedLine } from './statement';
import type { PayMode, Rule, Transaction } from './types';
import { newId } from './db';

/** Column indexes in the CSV (-1 = not mapped). */
export interface ColumnMap {
  date: number;
  desc: number;
  debit: number;
  credit: number;
  amount: number;
  drcr: number;
  balance: number;
  ref: number;
}

export const emptyMap = (): ColumnMap => ({ date: -1, desc: -1, debit: -1, credit: -1, amount: -1, drcr: -1, balance: -1, ref: -1 });

const HEADER_HINTS: Record<keyof ColumnMap, RegExp> = {
  date: /^(txn |transaction |value |posting )?date$|^date\b/i,
  desc: /narration|description|particulars|details|remarks|transaction (remarks|details)/i,
  debit: /debit|withdrawal|withdrawn|\bdr\b|paid out/i,
  credit: /credit|deposit|\bcr\b|paid in/i,
  amount: /^amount|transaction amount|amount \(inr\)|^amt$/i,
  drcr: /dr\s*\/\s*cr|cr\s*\/\s*dr|debit\s*\/\s*credit|type$/i,
  balance: /balance/i,
  ref: /ref|chq|cheque|utr|transaction id|txn id/i,
};

export function autoMap(header: string[]): ColumnMap {
  const map = emptyMap();
  const order: (keyof ColumnMap)[] = ['drcr', 'balance', 'date', 'debit', 'credit', 'ref', 'desc', 'amount'];
  const used = new Set<number>();
  for (const key of order) {
    const idx = header.findIndex((h, i) => !used.has(i) && HEADER_HINTS[key].test(h.trim()));
    if (idx >= 0) {
      map[key] = idx;
      used.add(idx);
    }
  }
  return map;
}

/** First row that looks like a header (has "date" and at least 2 other recognisable columns). */
export function detectHeaderRow(rows: string[][]): number {
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const m = autoMap(rows[i]);
    const hits = Object.values(m).filter((v) => v >= 0).length;
    if (m.date >= 0 && hits >= 3) return i;
  }
  return 0;
}

export interface DraftRow {
  key: string;
  date: string;
  /** signed paise */
  amountPaise: number;
  description: string;
  merchant: string;
  category: string;
  mode: PayMode;
  refNo: string;
  isTransfer: boolean;
  isRefund: boolean;
  hash: string;
  duplicate: boolean;
  include: boolean;
  error?: string;
}

export interface DraftOptions {
  accountId: string;
  accountIsCard: boolean;
  rules: Rule[];
  /** hashes of transactions already stored (non-deleted) */
  existing: Set<string>;
  /** some card CSVs print purchases as positive numbers */
  invertSign?: boolean;
}

interface RawDraft {
  date: string | null;
  amountPaise: number | null;
  description: string;
  refNo: string;
}

function buildDrafts(raws: RawDraft[], opts: DraftOptions): DraftRow[] {
  const prelim = raws.map((r, i) => {
    const desc = r.description.trim();
    const merchant = normalizeMerchant(desc);
    const credit = (r.amountPaise ?? 0) > 0;
    const refund = credit && /refund|reversal|cashback|cash back|returned|chargeback/i.test(desc);
    const category = refund
      ? matchRules(`${merchant} ${desc}`, opts.rules) ?? 'Uncategorized'
      : categorize(desc, merchant, credit, opts.rules);
    const err = !r.date ? 'Unreadable date' : r.amountPaise === null || r.amountPaise === 0 ? 'Missing amount' : undefined;
    return { r, i, desc, merchant, category, refund, err };
  });

  const valid = prelim.filter((p) => !p.err);
  const hashes = assignHashes(
    valid.map((p) => ({ date: p.r.date as string, amountPaise: p.r.amountPaise as number, merchant: p.merchant, accountId: opts.accountId, refNo: p.r.refNo })),
    opts.existing
  );
  const hashOf = new Map(valid.map((p, k) => [p.i, hashes[k]]));

  return prelim.map((p) => {
    const h = hashOf.get(p.i);
    const isTransfer = !p.err && guessTransfer(p.desc);
    return {
      key: `${p.i}`,
      date: p.r.date ?? '',
      amountPaise: p.r.amountPaise ?? 0,
      description: p.desc,
      merchant: p.merchant,
      category: isTransfer ? 'Uncategorized' : p.category,
      mode: guessMode(p.desc, opts.accountIsCard),
      refNo: p.r.refNo,
      isTransfer,
      isRefund: p.refund,
      hash: h?.hash ?? '',
      duplicate: h?.duplicate ?? false,
      include: !p.err && !(h?.duplicate ?? false),
      error: p.err,
    };
  });
}

export function draftsFromCsv(rows: string[][], map: ColumnMap, opts: DraftOptions): DraftRow[] {
  const cell = (row: string[], idx: number) => (idx >= 0 && idx < row.length ? row[idx] : '');
  const raws: RawDraft[] = [];
  for (const row of rows) {
    if (row.every((c) => !c.trim())) continue;
    const date = parseDate(cell(row, map.date));
    let paise: number | null = null;

    if (map.debit >= 0 || map.credit >= 0) {
      const d = parseAmountToPaise(cell(row, map.debit));
      const c = parseAmountToPaise(cell(row, map.credit));
      if (d && Math.abs(d) > 0) paise = -Math.abs(d);
      else if (c && Math.abs(c) > 0) paise = Math.abs(c);
    } else if (map.amount >= 0) {
      const a = parseAmountToPaise(cell(row, map.amount));
      if (a !== null) {
        const dir = parseDrCr(cell(row, map.drcr)) ?? parseDrCr(cell(row, map.amount).replace(/[\d.,\s₹-]/g, ''));
        if (dir === 'dr') paise = -Math.abs(a);
        else if (dir === 'cr') paise = Math.abs(a);
        else paise = a;
      }
    }
    if (paise !== null && opts.invertSign) paise = -paise;
    // skip obvious non-transaction rows (no date and no amount at all)
    if (!date && paise === null) continue;
    raws.push({ date, amountPaise: paise, description: cell(row, map.desc), refNo: cell(row, map.ref) });
  }
  return buildDrafts(raws, opts);
}

export function draftsFromParsed(parsed: ParsedLine[], opts: DraftOptions): DraftRow[] {
  return buildDrafts(
    parsed.map((p) => ({ date: p.date, amountPaise: opts.invertSign ? -p.amountPaise : p.amountPaise, description: p.description, refNo: p.refNo })),
    opts
  );
}

export function draftsToTransactions(drafts: DraftRow[], accountId: string): Transaction[] {
  const now = Date.now();
  return drafts
    .filter((d) => d.include && !d.error && d.hash)
    .map((d) => ({
      id: newId(),
      updatedAt: now,
      date: d.date,
      amountPaise: d.amountPaise,
      accountId,
      merchant: d.merchant,
      description: d.description,
      category: d.category,
      mode: d.mode,
      tags: [],
      isTransfer: d.isTransfer,
      isRefund: d.isRefund,
      refNo: d.refNo,
      hash: d.hash,
    }));
}

/* ---------- remembered column presets (per bank) ---------- */

const PRESET_KEY = 'fd.csvPresets';
export interface CsvPreset {
  name: string;
  map: ColumnMap;
  invertSign: boolean;
}

export function loadPresets(): CsvPreset[] {
  try {
    return JSON.parse(localStorage.getItem(PRESET_KEY) || '[]') as CsvPreset[];
  } catch {
    return [];
  }
}

export function savePreset(p: CsvPreset): void {
  const all = loadPresets().filter((x) => x.name !== p.name);
  all.push(p);
  try {
    localStorage.setItem(PRESET_KEY, JSON.stringify(all));
  } catch {
    /* ignore */
  }
}

export function deletePreset(name: string): void {
  try {
    localStorage.setItem(PRESET_KEY, JSON.stringify(loadPresets().filter((x) => x.name !== name)));
  } catch {
    /* ignore */
  }
}
