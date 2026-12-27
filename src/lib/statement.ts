/**
 * Pure text -> transactions parser for bank / credit-card / UPI statements.
 * It works on the plain text lines pulled out of a PDF (see pdf.ts), so it is fully testable.
 * It is heuristic: every parsed row is shown in a review table before anything is saved.
 */
import { parseDate } from './dates';
import { parseAmountToPaise } from './money';

export interface ParsedLine {
  /** ISO date */
  date: string;
  /** SIGNED paise (debit negative) */
  amountPaise: number;
  description: string;
  refNo: string;
  balancePaise?: number;
}

export interface ParseOptions {
  /** credit-card statements: one amount per row, "Cr" marks payments/refunds, everything else is a purchase */
  isCreditCard: boolean;
  /** opening balance in paise, helps decide debit vs credit from balance movement */
  openingBalancePaise?: number;
}

const DATE_RE = /^\s*(\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}|\d{1,2}[ \-][A-Za-z]{3,9}[ \-,]*\d{2,4})(?=\s|$)/;
const AMT_TOKEN = /^\(?-?(?:₹|Rs\.?|INR)?\d[\d,]*\.\d{1,2}\)?(?:Dr|Cr|DR|CR)?$/;
const MARKER = /^(Dr|Cr|DR|CR)\.?$/;
const SKIP_LINE = /(page \d|statement (of|for|period)|opening balance|closing balance|total (debit|credit|amount)|summary|www\.|toll.?free|customer care|registered office|gstin|account (no|number)|ifsc|branch|generated on|this is a computer)/i;
const CREDIT_WORDS = /\b(credit(ed)?|received|refund|reversal|cashback|cash back|salary|interest|dividend|deposit|cr)\b/i;

interface Amt {
  idx: number;
  paise: number;
  marker: 'dr' | 'cr' | null;
}

function readAmounts(tokens: string[]): Amt[] {
  const out: Amt[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!AMT_TOKEN.test(tok)) continue;
    let marker: 'dr' | 'cr' | null = null;
    let core = tok;
    const suffix = /(Dr|Cr|DR|CR)$/.exec(tok);
    if (suffix) {
      marker = suffix[1].toLowerCase() as 'dr' | 'cr';
      core = tok.slice(0, -2);
    } else if (tokens[i + 1] && MARKER.test(tokens[i + 1])) {
      marker = tokens[i + 1].slice(0, 2).toLowerCase() as 'dr' | 'cr';
    }
    const paise = parseAmountToPaise(core);
    if (paise === null) continue;
    out.push({ idx: i, paise: Math.abs(paise), marker });
  }
  return out;
}

export function parseStatementLines(lines: string[], opts: ParseOptions): ParsedLine[] {
  const out: ParsedLine[] = [];
  let prevBalance: number | null = opts.openingBalancePaise ?? null;
  let appended = 0;

  for (const raw of lines) {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (!line) continue;
    const dm = DATE_RE.exec(line);

    if (!dm) {
      // continuation of a multi-line narration
      const last = out[out.length - 1];
      if (last && appended < 2 && line.length < 90 && !SKIP_LINE.test(line) && readAmounts(line.split(' ')).length === 0) {
        last.description = `${last.description} ${line}`.trim();
        appended++;
      }
      continue;
    }

    const date = parseDate(dm[1].trim());
    if (!date) continue;
    let rest = line.slice(dm[0].length).trim();
    const dm2 = DATE_RE.exec(rest); // value date column
    if (dm2) rest = rest.slice(dm2[0].length).trim();
    if (SKIP_LINE.test(rest) && readAmounts(rest.split(' ')).length === 0) continue;

    const tokens = rest.split(' ');
    const amts = readAmounts(tokens);
    if (amts.length === 0) continue;

    const description = tokens.slice(0, amts[0].idx).join(' ').trim();
    if (!description) continue;

    let amount: Amt;
    let balance: number | undefined;
    let columnDirection: 'dr' | 'cr' | null = null;

    if (opts.isCreditCard || amts.length === 1) {
      amount = amts[0];
    } else {
      balance = amts[amts.length - 1].paise;
      const cands = amts.slice(0, -1);
      if (cands.length === 1) {
        amount = cands[0];
      } else {
        // separate withdrawal / deposit columns where the empty one is printed as 0.00
        const nonZero = cands.filter((c) => c.paise !== 0);
        if (nonZero.length === 0) continue;
        amount = nonZero[0];
        if (nonZero.length === 1) columnDirection = cands.indexOf(nonZero[0]) === 0 ? 'dr' : 'cr';
      }
    }

    let dir: 'dr' | 'cr' | null = amount.marker ?? columnDirection;
    if (!dir && balance !== undefined && prevBalance !== null) {
      if (Math.abs(prevBalance + amount.paise - balance) <= 1) dir = 'cr';
      else if (Math.abs(prevBalance - amount.paise - balance) <= 1) dir = 'dr';
    }
    if (!dir) dir = !opts.isCreditCard && CREDIT_WORDS.test(description) ? 'cr' : 'dr';
    if (balance !== undefined) prevBalance = balance;

    const refMatch = /\b(\d{8,})\b/.exec(description);
    appended = 0;
    out.push({
      date,
      amountPaise: dir === 'cr' ? amount.paise : -amount.paise,
      description,
      refNo: refMatch ? refMatch[1] : '',
      balancePaise: balance,
    });
  }
  return out;
}
