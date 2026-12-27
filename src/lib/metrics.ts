/**
 * All dashboard maths. Pure functions over plain data -> easy to unit test.
 * Every amount is integer paise; percentages / ratios are returned as numbers for display only.
 */
import {
  addMonthsKey,
  daysInMonth,
  diffDays,
  fyRange,
  monthKey,
  monthLabel,
  monthRange,
  nextDayOfMonth,
  parseISO,
} from './dates';
import { CORE_CATEGORIES, NON_SPEND_CATEGORIES } from './merchants';
import { roundDiv, sum } from './money';
import type { Account, Data, EpfEntry, Holding, Transaction } from './types';

export interface Opts {
  /** include own-account transfers in income/expense totals (default false) */
  includeTransfers: boolean;
}

/* ---------------- spending / income per transaction ---------------- */

export interface SpendPart {
  category: string;
  /** positive = spend, negative = refund that reduces spend */
  paise: number;
}

/** How a transaction contributes to category spend. Splits are honoured. Refunds are negative. */
export function spendParts(t: Transaction, opts: Opts): SpendPart[] {
  if (t.deleted) return [];
  if (t.isTransfer && !opts.includeTransfers) return [];
  if (t.amountPaise < 0) {
    if (t.splits && t.splits.length) {
      return t.splits.filter((s) => !NON_SPEND_CATEGORIES.has(s.category)).map((s) => ({ category: s.category, paise: s.amountPaise }));
    }
    if (NON_SPEND_CATEGORIES.has(t.category)) return [];
    return [{ category: t.category, paise: -t.amountPaise }];
  }
  if (t.isRefund && !NON_SPEND_CATEGORIES.has(t.category)) return [{ category: t.category, paise: -t.amountPaise }];
  return [];
}

export function incomeOf(t: Transaction, opts: Opts): number {
  if (t.deleted || t.amountPaise <= 0 || t.isRefund) return 0;
  if (t.isTransfer && !opts.includeTransfers) return 0;
  return t.amountPaise;
}

export const inRange = (t: Transaction, from: string, to: string) => t.date >= from && t.date <= to;

export interface Totals {
  income: number;
  spend: number;
  net: number;
  byCategory: Record<string, number>;
  count: number;
}

export function periodTotals(txs: Transaction[], from: string, to: string, opts: Opts): Totals {
  let income = 0;
  let spend = 0;
  let count = 0;
  const byCategory: Record<string, number> = {};
  for (const t of txs) {
    if (t.deleted || !inRange(t, from, to)) continue;
    const inc = incomeOf(t, opts);
    const parts = spendParts(t, opts);
    if (inc === 0 && parts.length === 0) continue;
    count++;
    income += inc;
    for (const p of parts) {
      spend += p.paise;
      byCategory[p.category] = (byCategory[p.category] ?? 0) + p.paise;
    }
  }
  return { income, spend, net: income - spend, byCategory, count };
}

export function rankedCategories(byCategory: Record<string, number>): { category: string; paise: number }[] {
  return Object.entries(byCategory)
    .filter(([, v]) => v > 0)
    .map(([category, paise]) => ({ category, paise }))
    .sort((a, b) => b.paise - a.paise);
}

/* ---------------- accounts & cards ---------------- */

export function accountBalances(d: Pick<Data, 'accounts' | 'transactions'>, upTo?: string): Map<string, number> {
  const m = new Map<string, number>();
  for (const a of d.accounts) m.set(a.id, a.openingPaise);
  for (const t of d.transactions) {
    if (t.deleted) continue;
    if (upTo && t.date > upTo) continue;
    if (!m.has(t.accountId)) continue;
    m.set(t.accountId, (m.get(t.accountId) ?? 0) + t.amountPaise);
  }
  return m;
}

export interface CardInfo {
  account: Account;
  owedPaise: number;
  limitPaise: number | null;
  utilizationPct: number | null;
  dueDate: string | null;
  daysToDue: number | null;
  statementDate: string | null;
}

export function cardInfo(acc: Account, balance: number, today: string): CardInfo {
  const owed = Math.max(0, -balance);
  const limit = acc.creditLimitPaise ?? null;
  const dueDate = acc.dueDay ? nextDayOfMonth(today, acc.dueDay) : null;
  return {
    account: acc,
    owedPaise: owed,
    limitPaise: limit,
    utilizationPct: limit && limit > 0 ? Math.round((owed / limit) * 1000) / 10 : null,
    dueDate,
    daysToDue: dueDate ? diffDays(today, dueDate) : null,
    statementDate: acc.billingDay ? nextDayOfMonth(today, acc.billingDay) : null,
  };
}

/* ---------------- investments ---------------- */

export const holdingUnits = (h: Holding) => h.lots.reduce((s, l) => s + l.units, 0);
export const holdingCost = (h: Holding) => sum(h.lots.map((l) => Math.round(l.units * l.pricePaise)));
export const holdingValue = (h: Holding) => Math.round(holdingUnits(h) * h.currentPaise);

/** Annualised money-weighted return (XIRR) from dated cash flows. Returns a fraction (0.12 = 12%) or null. */
export function xirr(flows: { date: string; paise: number }[]): number | null {
  const usable = flows.filter((f) => f.paise !== 0);
  if (!usable.some((f) => f.paise < 0) || !usable.some((f) => f.paise > 0)) return null;
  const t0 = usable.reduce((min, f) => (f.date < min ? f.date : min), usable[0].date);
  const years = usable.map((f) => diffDays(t0, f.date) / 365);
  const npv = (r: number) => usable.reduce((s, f, i) => s + f.paise / Math.pow(1 + r, years[i]), 0);
  let lo = -0.9999;
  let hi = 100;
  let fLo = npv(lo);
  const fHi = npv(hi);
  if (!Number.isFinite(fLo) || !Number.isFinite(fHi) || fLo * fHi > 0) return null;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const fMid = npv(mid);
    if (Math.abs(fMid) < 1e-6) return mid;
    if (fLo * fMid < 0) hi = mid;
    else {
      lo = mid;
      fLo = fMid;
    }
  }
  return (lo + hi) / 2;
}

export function holdingXirr(h: Holding, today: string): number | null {
  const flows = h.lots.map((l) => ({ date: l.date, paise: -Math.round(l.units * l.pricePaise) }));
  flows.push({ date: today, paise: holdingValue(h) });
  const earliest = h.lots.reduce((min, l) => (l.date < min ? l.date : min), today);
  if (diffDays(earliest, today) < 30) return null; // too short for a meaningful annualised figure
  return xirr(flows);
}

export interface HoldingStats {
  holding: Holding;
  units: number;
  cost: number;
  value: number;
  pnl: number;
  returnPct: number;
  xirrPct: number | null;
}

export function holdingStats(h: Holding, today: string): HoldingStats {
  const cost = holdingCost(h);
  const value = holdingValue(h);
  const x = holdingXirr(h, today);
  return {
    holding: h,
    units: holdingUnits(h),
    cost,
    value,
    pnl: value - cost,
    returnPct: cost > 0 ? Math.round(((value - cost) / cost) * 1000) / 10 : 0,
    xirrPct: x === null ? null : Math.round(x * 1000) / 10,
  };
}

/* ---------------- EPFO / PF ---------------- */

export const epfCorpus = (entries: EpfEntry[], upToMonth?: string) =>
  sum(entries.filter((e) => !e.deleted && (!upToMonth || e.month <= upToMonth)).map((e) => e.employeePaise + e.employerPaise + e.interestPaise));

export function epfForFY(entries: EpfEntry[], fyStartYear: number) {
  const { from, to } = fyRange(fyStartYear);
  const inFy = entries.filter((e) => !e.deleted && e.month >= from.slice(0, 7) && e.month <= to.slice(0, 7));
  return {
    employee: sum(inFy.map((e) => e.employeePaise)),
    employer: sum(inFy.map((e) => e.employerPaise)),
    pension: sum(inFy.map((e) => e.pensionPaise)),
    interest: sum(inFy.map((e) => e.interestPaise)),
    contribution: sum(inFy.map((e) => e.employeePaise + e.employerPaise)),
  };
}

/* ---------------- KPI strip ---------------- */

export interface Kpis {
  netWorth: number;
  monthIncome: number;
  monthSpend: number;
  savingsRatePct: number;
  liquid: number;
  investments: number;
  epf: number;
  debt: number;
  runwayMonths: number | null;
  avgCoreMonthly: number;
}

export function computeKpis(d: Data, today: string, opts: Opts): Kpis {
  const bal = accountBalances(d);
  let liquid = 0;
  let debt = 0;
  let cardCredit = 0;
  for (const a of d.accounts) {
    const b = bal.get(a.id) ?? 0;
    if (a.type === 'credit_card') {
      if (b < 0) debt += -b;
      else cardCredit += b;
    } else liquid += b;
  }
  const investments = sum(d.holdings.map(holdingValue));
  const epf = epfCorpus(d.epf);
  const netWorth = liquid + cardCredit - debt + investments + epf;

  const key = monthKey(today);
  const mr = monthRange(key);
  const m = periodTotals(d.transactions, mr.from, mr.to, opts);
  const savingsRatePct = m.income > 0 ? Math.round(((m.income - m.spend) / m.income) * 1000) / 10 : 0;

  const avgCoreMonthly = averageCoreMonthly(d.transactions, today, opts);
  return {
    netWorth,
    monthIncome: m.income,
    monthSpend: m.spend,
    savingsRatePct,
    liquid,
    investments,
    epf,
    debt,
    runwayMonths: avgCoreMonthly > 0 ? Math.round((liquid / avgCoreMonthly) * 10) / 10 : null,
    avgCoreMonthly,
  };
}

/** Average monthly spend on essentials over the last 3 COMPLETE months (falls back to this month, then all spend). */
export function averageCoreMonthly(txs: Transaction[], today: string, opts: Opts): number {
  const cur = monthKey(today);
  const coreOf = (t: Totals) => sum(Object.entries(t.byCategory).filter(([c, v]) => CORE_CATEGORIES.has(c) && v > 0).map(([, v]) => v));
  const monthsData: number[] = [];
  for (let k = 1; k <= 3; k++) {
    const r = monthRange(addMonthsKey(cur, -k));
    const t = periodTotals(txs, r.from, r.to, opts);
    if (t.count > 0) monthsData.push(coreOf(t) || t.spend);
  }
  if (monthsData.length) return roundDiv(sum(monthsData), monthsData.length);
  const r = monthRange(cur);
  const t = periodTotals(txs, r.from, r.to, opts);
  return coreOf(t) || t.spend;
}

/* ---------------- chart series ---------------- */

export function monthlySeries(txs: Transaction[], today: string, n: number, opts: Opts) {
  const cur = monthKey(today);
  const rows: { key: string; label: string; income: number; spend: number; net: number }[] = [];
  for (let k = n - 1; k >= 0; k--) {
    const key = addMonthsKey(cur, -k);
    const r = monthRange(key);
    const t = periodTotals(txs, r.from, r.to, opts);
    rows.push({ key, label: monthLabel(key), income: t.income, spend: t.spend, net: t.net });
  }
  return rows;
}

export interface BurnRow {
  day: number;
  actual: number | null;
  projected: number | null;
  budget: number | null;
}

/** Current-month cumulative spend, linear projection to month end, and the budget pace line. */
export function burnProjection(d: Data, today: string, opts: Opts) {
  const { y, m, d: dom } = parseISO(today);
  const dim = daysInMonth(y, m);
  const key = monthKey(today);
  const perDay = new Array<number>(dim + 1).fill(0);
  for (const t of d.transactions) {
    if (t.deleted || monthKey(t.date) !== key) continue;
    const day = parseISO(t.date).d;
    perDay[day] += sum(spendParts(t, opts).map((p) => p.paise));
  }
  const totalBudget = sum(d.budgets.filter((b) => !b.deleted).map((b) => b.monthlyPaise));
  let running = 0;
  const cumulative: number[] = [];
  for (let day = 1; day <= dim; day++) {
    running += perDay[day];
    cumulative[day] = running;
  }
  const spentSoFar = cumulative[dom] ?? 0;
  const projectedEnd = dom > 0 ? roundDiv(spentSoFar * dim, dom) : 0;
  const rows: BurnRow[] = [];
  for (let day = 1; day <= dim; day++) {
    rows.push({
      day,
      actual: day <= dom ? cumulative[day] : null,
      projected: day >= dom ? (day === dom ? spentSoFar : roundDiv(spentSoFar * day, dom)) : null,
      budget: totalBudget > 0 ? roundDiv(totalBudget * day, dim) : null,
    });
  }
  return { rows, spentSoFar, projectedEnd, totalBudget, daysLeft: dim - dom, dim, dom };
}

/** Net worth & asset mix by month. Past months use cost basis for investments; the latest month uses current value. */
export function netWorthSeries(d: Data, today: string, n: number) {
  const cur = monthKey(today);
  const rows: { key: string; label: string; Cash: number; Investments: number; 'EPF / PF': number; netWorth: number }[] = [];
  for (let k = n - 1; k >= 0; k--) {
    const key = addMonthsKey(cur, -k);
    const end = key === cur ? today : monthRange(key).to;
    const bal = accountBalances(d, end);
    let cash = 0;
    let debt = 0;
    for (const a of d.accounts) {
      const b = bal.get(a.id) ?? 0;
      if (a.type === 'credit_card') debt += b; // negative when owed
      else cash += b;
    }
    const inv = sum(
      d.holdings.map((h) => (key === cur ? holdingValue(h) : sum(h.lots.filter((l) => l.date <= end).map((l) => Math.round(l.units * l.pricePaise)))))
    );
    const epf = epfCorpus(d.epf, key);
    rows.push({ key, label: monthLabel(key), Cash: cash + Math.max(0, debt), Investments: inv, 'EPF / PF': epf, netWorth: cash + debt + inv + epf });
  }
  return rows;
}

/* ---------------- merchants, subscriptions, anomalies ---------------- */

export function topMerchants(txs: Transaction[], from: string, to: string, opts: Opts, n = 5) {
  const map = new Map<string, { merchant: string; paise: number; count: number }>();
  for (const t of txs) {
    if (t.deleted || !inRange(t, from, to)) continue;
    const parts = sum(spendParts(t, opts).map((p) => p.paise));
    if (parts === 0) continue;
    const k = t.merchant.toLowerCase();
    const e = map.get(k) ?? { merchant: t.merchant, paise: 0, count: 0 };
    e.paise += parts;
    if (parts > 0) e.count++;
    map.set(k, e);
  }
  return [...map.values()].filter((e) => e.paise > 0).sort((a, b) => b.paise - a.paise).slice(0, n);
}

const RECURRING_EXCLUDED = new Set(['Rent', 'EMI & Loans', 'Investments', 'Groceries', 'Food & Dining', 'Fuel', 'Transport', 'Shopping', 'Travel', 'Salary']);

export interface Subscription {
  merchant: string;
  category: string;
  typicalPaise: number;
  months: number;
  lastDate: string;
  nextExpected: string;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
};

/** Merchants that charge a similar amount in 3+ different months of the last 7 -> likely subscriptions. */
export function detectSubscriptions(txs: Transaction[], today: string): Subscription[] {
  const startKey = addMonthsKey(monthKey(today), -6);
  const groups = new Map<string, Transaction[]>();
  for (const t of txs) {
    if (t.deleted || t.isTransfer || t.amountPaise >= 0 || monthKey(t.date) < startKey) continue;
    if (RECURRING_EXCLUDED.has(t.category)) continue;
    const k = t.merchant.toLowerCase();
    groups.set(k, [...(groups.get(k) ?? []), t]);
  }
  const subs: Subscription[] = [];
  for (const list of groups.values()) {
    const monthsSet = new Set(list.map((t) => monthKey(t.date)));
    if (monthsSet.size < 3) continue;
    const perMonthCounts = [...monthsSet].map((m) => list.filter((t) => monthKey(t.date) === m).length);
    if (Math.max(...perMonthCounts) > 2) continue;
    const amounts = list.map((t) => -t.amountPaise);
    const med = median(amounts);
    const close = amounts.filter((a) => Math.abs(a - med) <= med * 0.12).length;
    if (close / amounts.length < 0.7) continue;
    const last = list.reduce((a, b) => (a.date > b.date ? a : b));
    const next = addMonthsKey(monthKey(last.date), 1);
    subs.push({
      merchant: list[0].merchant,
      category: last.category,
      typicalPaise: med,
      months: monthsSet.size,
      lastDate: last.date,
      nextExpected: `${next}-${String(parseISO(last.date).d).padStart(2, '0')}`,
    });
  }
  return subs.sort((a, b) => b.typicalPaise - a.typicalPaise);
}

/** Total of detected subscription charges per month (for the "subscription creep" chart). */
export function subscriptionCreep(txs: Transaction[], today: string, n = 6) {
  const subs = new Set(detectSubscriptions(txs, today).map((s) => s.merchant.toLowerCase()));
  const cur = monthKey(today);
  const rows: { key: string; label: string; paise: number }[] = [];
  for (let k = n - 1; k >= 0; k--) {
    const key = addMonthsKey(cur, -k);
    const total = sum(
      txs.filter((t) => !t.deleted && !t.isTransfer && t.amountPaise < 0 && monthKey(t.date) === key && subs.has(t.merchant.toLowerCase())).map((t) => -t.amountPaise)
    );
    rows.push({ key, label: monthLabel(key), paise: total });
  }
  return rows;
}

export interface Anomaly {
  kind: 'duplicate' | 'high';
  tx: Transaction;
  other?: Transaction;
  reason: string;
}

export function findAnomalies(txs: Transaction[], from: string, to: string): Anomaly[] {
  const live = txs.filter((t) => !t.deleted && !t.isTransfer && t.amountPaise < 0 && !NON_SPEND_CATEGORIES.has(t.category));
  const out: Anomaly[] = [];

  // possible duplicates: same merchant + amount on the same or consecutive day
  const sorted = [...live].sort((a, b) => a.date.localeCompare(b.date));
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length && diffDays(sorted[i].date, sorted[j].date) <= 1; j++) {
      const a = sorted[i];
      const b = sorted[j];
      if (a.merchant.toLowerCase() === b.merchant.toLowerCase() && a.amountPaise === b.amountPaise && a.accountId === b.accountId) {
        if (b.date >= from && b.date <= to) out.push({ kind: 'duplicate', tx: b, other: a, reason: 'Same merchant and amount charged twice within a day' });
      }
    }
  }

  // unusually high versus that merchant's own history
  const byMerchant = new Map<string, Transaction[]>();
  for (const t of live) byMerchant.set(t.merchant.toLowerCase(), [...(byMerchant.get(t.merchant.toLowerCase()) ?? []), t]);
  for (const list of byMerchant.values()) {
    if (list.length < 5) continue;
    for (const t of list) {
      if (t.date < from || t.date > to) continue;
      const others = list.filter((o) => o.id !== t.id).map((o) => -o.amountPaise);
      const med = median(others);
      const amt = -t.amountPaise;
      if (amt > med * 2.5 && amt - med > 50000) {
        out.push({ kind: 'high', tx: t, reason: `Much higher than your usual ${t.merchant} charge` });
      }
    }
  }
  return out.sort((a, b) => b.tx.date.localeCompare(a.tx.date));
}

/* ---------------- budgets, goals, tax ---------------- */

export interface BudgetRow {
  id: string;
  category: string;
  budget: number;
  spent: number;
  left: number;
  pct: number;
}

export function budgetRows(d: Data, key: string, opts: Opts): BudgetRow[] {
  const r = monthRange(key);
  const t = periodTotals(d.transactions, r.from, r.to, opts);
  return d.budgets
    .filter((b) => !b.deleted)
    .map((b) => {
      const spent = t.byCategory[b.category] ?? 0;
      return {
        id: b.id,
        category: b.category,
        budget: b.monthlyPaise,
        spent,
        left: b.monthlyPaise - spent,
        pct: b.monthlyPaise > 0 ? Math.round((spent / b.monthlyPaise) * 1000) / 10 : 0,
      };
    })
    .sort((a, b) => b.pct - a.pct);
}

export interface SafeSpend {
  target: number;
  spent: number;
  left: number;
  daysLeft: number;
  perDay: number;
  basis: 'budgets' | 'average';
}

/** "Safe daily spend": what is left of the month's budget, spread over the remaining days (today included). */
export function safeDailySpend(d: Data, today: string, opts: Opts): SafeSpend {
  const { y, m, d: dom } = parseISO(today);
  const dim = daysInMonth(y, m);
  const daysLeft = dim - dom + 1;
  const r = monthRange(monthKey(today));
  const spent = periodTotals(d.transactions, r.from, r.to, opts).spend;
  let target = sum(d.budgets.filter((b) => !b.deleted).map((b) => b.monthlyPaise));
  let basis: SafeSpend['basis'] = 'budgets';
  if (target <= 0) {
    basis = 'average';
    const cur = monthKey(today);
    const prev: number[] = [];
    for (let k = 1; k <= 3; k++) {
      const pr = monthRange(addMonthsKey(cur, -k));
      const t = periodTotals(d.transactions, pr.from, pr.to, opts);
      if (t.count > 0) prev.push(t.spend);
    }
    target = prev.length ? roundDiv(sum(prev), prev.length) : 0;
  }
  const left = target - spent;
  return { target, spent, left, daysLeft, perDay: left > 0 ? roundDiv(left, daysLeft) : 0, basis };
}

export function taxStatus(d: Data, fyStartYear: number) {
  const { from, to } = fyRange(fyStartYear);
  return d.taxBuckets
    .filter((b) => !b.deleted)
    .map((b) => {
      const used = sum(d.taxEntries.filter((e) => !e.deleted && e.bucketId === b.id && e.date >= from && e.date <= to).map((e) => e.amountPaise));
      return { bucket: b, used, remaining: Math.max(0, b.capPaise - used), pct: b.capPaise > 0 ? Math.round((used / b.capPaise) * 1000) / 10 : 0 };
    });
}

/* ---------------- filtering ---------------- */

export interface TxFilter {
  from?: string;
  to?: string;
  category?: string;
  merchant?: string;
  mode?: string;
  accountId?: string;
  q?: string;
  /** 'spend' = debits only, 'income' = credits only */
  kind?: 'spend' | 'income';
  /** hide own-account transfers */
  hideTransfers?: boolean;
}

export function filterTransactions(txs: Transaction[], f: TxFilter): Transaction[] {
  const q = f.q?.trim().toLowerCase();
  const mer = f.merchant?.trim().toLowerCase();
  return txs.filter((t) => {
    if (t.deleted) return false;
    if (f.from && t.date < f.from) return false;
    if (f.to && t.date > f.to) return false;
    if (f.category && t.category !== f.category && !(t.splits ?? []).some((s) => s.category === f.category)) return false;
    if (mer && !t.merchant.toLowerCase().includes(mer)) return false;
    if (f.mode && t.mode !== f.mode) return false;
    if (f.accountId && t.accountId !== f.accountId) return false;
    if (f.hideTransfers && t.isTransfer) return false;
    if (f.kind === 'spend' && t.amountPaise >= 0) return false;
    if (f.kind === 'income' && t.amountPaise <= 0) return false;
    if (q && !`${t.merchant} ${t.description} ${t.category} ${t.tags.join(' ')} ${t.note ?? ''}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

export const sortByDateDesc = (txs: Transaction[]) =>
  [...txs].sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt - a.updatedAt);
