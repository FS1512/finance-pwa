/**
 * The "Simple Answers" agent: 100% offline, deterministic, zero API calls.
 * question -> (tokenize, extract entities & date ranges) -> intent -> exact figures straight from IndexedDB data.
 */
import { addDays, diffDays, formatDate, fyLabel, fyRange, fyStartYear, monthKey, parseDate, parseFY, parseISO, todayISO } from '../lib/dates';
import { CATEGORY_SYNONYMS, matchRules, normalizeMerchant } from '../lib/merchants';
import { sum } from '../lib/money';
import {
  accountBalances,
  budgetRows,
  cardInfo,
  computeKpis,
  detectSubscriptions,
  epfCorpus,
  epfForFY,
  filterTransactions,
  findAnomalies,
  holdingStats,
  incomeOf,
  periodTotals,
  rankedCategories,
  safeDailySpend,
  sortByDateDesc,
  spendParts,
  taxStatus,
  topMerchants,
  type Opts,
} from '../lib/metrics';
import type { Data, PayMode, Transaction } from '../lib/types';
import { monthRangeLabeled, previousPeriod, type Range } from './dateRange';
import { extractEntities, type Entities } from './entities';
import { normalizeText, parseRupeeWord, tokenize } from './text';
import { addMonthsKey } from '../lib/dates';

export type Intent =
  | 'add_entry'
  | 'card_due'
  | 'runway'
  | 'epf'
  | 'net_worth'
  | 'savings_rate'
  | 'budget_left'
  | 'safe_daily'
  | 'subscriptions'
  | 'anomalies'
  | 'top_merchants'
  | 'top_categories'
  | 'compare'
  | 'total_spend'
  | 'total_income'
  | 'portfolio'
  | 'goals'
  | 'tax'
  | 'help';

export interface DraftTx {
  date: string;
  /** signed paise */
  amountPaise: number;
  description: string;
  merchant: string;
  category: string;
  mode: PayMode;
  accountId: string;
}

export interface DrillLink {
  from?: string;
  to?: string;
  category?: string;
  merchant?: string;
  mode?: string;
  accountId?: string;
  q?: string;
  kind?: 'spend' | 'income';
  hideTransfers?: boolean;
}

export interface AgentAnswer {
  intent: Intent;
  /** headline; **double asterisks** mark bold */
  text: string;
  bullets?: string[];
  /** up to 8 related transactions, shown as clickable rows */
  txIds?: string[];
  /** "see all" link into the Transactions ledger */
  drill?: DrillLink;
  /** quick-add: pre-filled confirmation card, NEVER saved silently */
  draft?: DraftTx;
  note?: string;
  suggestions?: string[];
}

export interface AgentContext {
  data: Data;
  today: string;
  opts: Opts;
  fmt: (paise: number) => string;
}

export const EXAMPLE_QUESTIONS = [
  'How much did I spend on food last month?',
  'Compare my groceries in November vs December',
  'How much dining budget is left?',
  'Safe daily spend for rest of month?',
  'Top 5 merchants this year',
  'Which subscriptions renewed in the last 60 days?',
  'Any duplicate or unusually high charges?',
  'When is my next credit card due?',
  'How many months does my cash cover?',
  'Total EPFO balance and FY contribution?',
  'Add 240 UPI lunch today',
];

/* ---------------------------- intent detection ---------------------------- */

export function detectIntent(question: string, ent: Entities): Intent {
  const q = normalizeText(question);
  const hasAmount = /(^|\s)(₹|rs\.?\s*)?\d[\d,]*(\.\d+)?\s*(k|lakh|lac)?(\s|$)/.test(q);

  if ((/^(add|log|record|enter|new|save)\b/.test(q) && hasAmount) || /^(spent|paid|bought|received|got)\s+(₹|rs\.?\s*)?\d/.test(q)) return 'add_entry';
  if ((/\b(due|bill|payment)\b/.test(q) && /\b(credit card|card|cc)\b/.test(q) && !/how much|spend|spent/.test(q)) || /when (is|are|do).*\bdue\b|next (card )?(payment|due)/.test(q)) return 'card_due';
  if (/runway|how many months|months? (does|do|will|would|can).*(cash|savings|money|cover)|how long.*(last|survive)|months of (expenses|cover)/.test(q)) return 'runway';
  if (/\bepf\b|epfo|provident|\bpf\b/.test(q)) return 'epf';
  if (/net ?worth/.test(q)) return 'net_worth';
  if (/savings? rate|how much (did i |do i |have i )?save/.test(q)) return 'savings_rate';
  if (/safe.*(spend|daily)|spend (per|a) day|daily (spend|limit|budget|allowance)|per day/.test(q)) return 'safe_daily';
  if (/budget/.test(q) && /(left|remaining|remain|over|exceed|used|status|how much|spent)/.test(q)) return 'budget_left';
  if (/overspen[dt]/.test(q)) return 'budget_left';
  if (/subscriptions?|renew|recurring|auto.?renew/.test(q)) return 'subscriptions';
  if (/duplicate|unusual|suspicious|double.?charg|overcharg|anomal|too high|spike|leak/.test(q)) return 'anomalies';
  if (/\btop\b.*(merchant|shop|store|place|payee|vendor)|(merchants?|shops|stores).*\bmost\b|biggest merchants?|where.*spen[dt].*most/.test(q)) return 'top_merchants';
  if (/\btop\b.*categor|biggest (expense|spend|categor)|where (does|did|is) my money (go|went)|spending breakdown|\bbreakdown\b/.test(q)) return 'top_categories';
  if (/\bcompar|\bvs\b|\bversus\b|difference between/.test(q) || ent.ranges.length >= 2) return 'compare';
  if (/portfolio|holdings|investments? (value|worth)|\betfs?\b|\bstocks?\b|mutual funds?|xirr|\breturns?\b/.test(q)) return 'portfolio';
  if (/\bgoals?\b|sinking|saving for/.test(q)) return 'goals';
  if (/\b80c\b|\b80d\b|tax (saving|bucket|deduction|limit)|\bnps\b/.test(q)) return 'tax';
  if (/income|earn|earned|salary|received|credited|came in/.test(q) && !/spen[dt]/.test(q)) return 'total_income';
  if (/how much|total|spen[dt]|paid|expenses?|cost|spending/.test(q) || ent.categories.length || ent.merchants.length) return 'total_spend';
  return 'help';
}

/* ---------------------------- helpers ---------------------------- */

function defaultRange(ent: Entities, today: string): { range: Range; assumed: boolean } {
  if (ent.ranges.length) return { range: ent.ranges[0], assumed: false };
  const r = monthRangeLabeled(monthKey(today));
  return { range: { ...r, to: today, label: `this month (${r.label})` }, assumed: true };
}

function filterLabel(ent: Entities): string {
  const bits = [...ent.merchants, ...ent.categories, ...ent.modes.map((m) => `${m} payments`)];
  return bits.length ? bits.join(' · ') : 'everything';
}

interface Collected {
  total: number;
  txs: Transaction[];
}

/** Sum spending (or income) for all transactions matching the entity filters within a range. */
function collect(ctx: AgentContext, ent: Entities, range: Range, kind: 'spend' | 'income'): Collected {
  const txs: Transaction[] = [];
  let total = 0;
  for (const t of ctx.data.transactions) {
    if (t.deleted || t.date < range.from || t.date > range.to) continue;
    if (ent.merchants.length && !ent.merchants.some((m) => m.toLowerCase() === t.merchant.toLowerCase())) continue;
    if (ent.modes.length && !ent.modes.includes(t.mode)) continue;
    if (ent.accountIds.length && !ent.accountIds.includes(t.accountId)) continue;
    let amount = 0;
    if (kind === 'spend') {
      let parts = spendParts(t, ctx.opts);
      if (ent.categories.length) parts = parts.filter((p) => ent.categories.includes(p.category));
      amount = sum(parts.map((p) => p.paise));
      if (parts.length === 0) continue;
    } else {
      if (ent.categories.length && !ent.categories.includes(t.category)) continue;
      amount = incomeOf(t, ctx.opts);
      if (amount === 0) continue;
    }
    total += amount;
    txs.push(t);
  }
  return { total, txs };
}

function drillFor(ctx: AgentContext, ent: Entities, range: Range, kind: 'spend' | 'income'): DrillLink {
  return {
    from: range.from,
    to: range.to,
    category: ent.categories.length === 1 ? ent.categories[0] : undefined,
    merchant: ent.merchants.length === 1 ? ent.merchants[0] : undefined,
    mode: ent.modes.length === 1 ? ent.modes[0] : undefined,
    accountId: ent.accountIds.length === 1 ? ent.accountIds[0] : undefined,
    kind,
    hideTransfers: !ctx.opts.includeTransfers,
  };
}

const ids = (txs: Transaction[], n = 8) => sortByDateDesc(txs).slice(0, n).map((t) => t.id);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const pctChange = (from: number, to: number) => (from === 0 ? null : Math.round(((to - from) / Math.abs(from)) * 1000) / 10);

/* ---------------------------- answers ---------------------------- */

function answerTotals(ctx: AgentContext, ent: Entities, kind: 'spend' | 'income'): AgentAnswer {
  const { range, assumed } = defaultRange(ent, ctx.today);
  const { total, txs } = collect(ctx, ent, range, kind);
  const what = filterLabel(ent);
  const verb = kind === 'spend' ? 'spent' : 'received';
  if (txs.length === 0) {
    return {
      intent: kind === 'spend' ? 'total_spend' : 'total_income',
      text: `I found **no ${kind === 'spend' ? 'spending' : 'income'}** for ${what} in ${range.label}.`,
      drill: drillFor(ctx, ent, range, kind),
      note: assumed ? 'I assumed this month because you did not mention a period.' : undefined,
    };
  }
  const avg = Math.round(total / Math.max(1, txs.length));
  return {
    intent: kind === 'spend' ? 'total_spend' : 'total_income',
    text: `You ${verb} **${ctx.fmt(total)}** on ${what} in ${range.label}.`,
    bullets: [`${plural(txs.length, 'transaction')} · ${ctx.fmt(avg)} average`, `${formatDate(range.from)} to ${formatDate(range.to)}`],
    txIds: ids(txs),
    drill: drillFor(ctx, ent, range, kind),
    note: assumed ? 'I assumed this month because you did not mention a period.' : undefined,
  };
}

function answerCompare(ctx: AgentContext, ent: Entities, question: string): AgentAnswer {
  let r1: Range;
  let r2: Range;
  if (ent.ranges.length >= 2) [r1, r2] = ent.ranges;
  else if (ent.ranges.length === 1) {
    r2 = ent.ranges[0];
    r1 = previousPeriod(r2);
  } else {
    const cur = monthKey(ctx.today);
    r2 = monthRangeLabeled(cur);
    r1 = monthRangeLabeled(addMonthsKey(cur, -1));
  }
  const kind = /income|earn|salary/.test(normalizeText(question)) && !/spen[dt]/.test(normalizeText(question)) ? 'income' : 'spend';
  const a = collect(ctx, ent, r1, kind);
  const b = collect(ctx, ent, r2, kind);
  const diff = b.total - a.total;
  const pc = pctChange(a.total, b.total);
  const what = ent.categories.length || ent.merchants.length || ent.modes.length ? filterLabel(ent) : kind === 'spend' ? 'total spending' : 'total income';
  const dir = diff === 0 ? 'unchanged' : diff > 0 ? 'higher' : 'lower';
  const tail = diff === 0 ? '' : ` — **${ctx.fmt(Math.abs(diff))} ${dir}**${pc === null ? '' : ` (${pc > 0 ? '+' : ''}${pc}%)`}`;
  const from = r1.from < r2.from ? r1.from : r2.from;
  const to = r1.to > r2.to ? r1.to : r2.to;
  return {
    intent: 'compare',
    text: `${what[0].toUpperCase()}${what.slice(1)}: **${r1.label} ${ctx.fmt(a.total)}** vs **${r2.label} ${ctx.fmt(b.total)}**${tail}.`,
    bullets: [`${r1.label}: ${plural(a.txs.length, 'transaction')}`, `${r2.label}: ${plural(b.txs.length, 'transaction')}`],
    txIds: ids([...a.txs, ...b.txs]),
    drill: { ...drillFor(ctx, ent, { from, to, label: '' }, kind) },
    note: ent.ranges.length < 2 ? `Compared with ${ent.ranges.length === 1 ? 'the period just before it' : 'last month'}.` : undefined,
  };
}

function answerBudget(ctx: AgentContext, ent: Entities): AgentAnswer {
  const key = monthKey(ctx.today);
  const rows = budgetRows(ctx.data, key, ctx.opts);
  if (rows.length === 0) {
    return { intent: 'budget_left', text: 'You have **no budgets set** yet. Add monthly category budgets in the Planning tab.' };
  }
  if (ent.categories.length) {
    const picked = rows.filter((r) => ent.categories.includes(r.category));
    if (picked.length === 0) {
      return { intent: 'budget_left', text: `You have **no budget** for ${ent.categories.join(', ')}. Add one in the Planning tab.` };
    }
    const bullets = picked.map((r) => `${r.category}: ${ctx.fmt(r.spent)} of ${ctx.fmt(r.budget)} used (${r.pct}%)`);
    const r = picked[0];
    return {
      intent: 'budget_left',
      text: r.left >= 0 ? `**${ctx.fmt(r.left)} left** in your ${r.category} budget this month.` : `You are **${ctx.fmt(-r.left)} over** your ${r.category} budget this month.`,
      bullets,
      drill: { from: `${key}-01`, to: ctx.today, category: r.category, kind: 'spend', hideTransfers: !ctx.opts.includeTransfers },
    };
  }
  const totalBudget = sum(rows.map((r) => r.budget));
  const totalSpent = sum(rows.map((r) => r.spent));
  return {
    intent: 'budget_left',
    text: `Across all budgets you have **${ctx.fmt(totalBudget - totalSpent)} ${totalBudget - totalSpent >= 0 ? 'left' : 'over'}** this month (${ctx.fmt(totalSpent)} of ${ctx.fmt(totalBudget)} used).`,
    bullets: rows.slice(0, 8).map((r) => `${r.pct >= 100 ? '⚠ ' : ''}${r.category}: ${ctx.fmt(r.spent)} / ${ctx.fmt(r.budget)} (${r.pct}%)`),
  };
}

function answerSafeDaily(ctx: AgentContext): AgentAnswer {
  const s = safeDailySpend(ctx.data, ctx.today, ctx.opts);
  if (s.target <= 0) {
    return { intent: 'safe_daily', text: 'I need budgets or at least one month of history to work out a safe daily spend. Add budgets in the Planning tab.' };
  }
  if (s.left <= 0) {
    return {
      intent: 'safe_daily',
      text: `You have already used **${ctx.fmt(s.spent)}** of your ${ctx.fmt(s.target)} limit — **no safe spend left** this month.`,
      note: s.basis === 'average' ? 'No budgets set, so I used your average monthly spend as the limit.' : undefined,
    };
  }
  return {
    intent: 'safe_daily',
    text: `You can safely spend about **${ctx.fmt(s.perDay)} per day** for the remaining ${plural(s.daysLeft, 'day')}.`,
    bullets: [`${ctx.fmt(s.left)} left of ${ctx.fmt(s.target)} · ${ctx.fmt(s.spent)} spent so far`],
    note: s.basis === 'average' ? 'No budgets set, so I used your average monthly spend as the limit.' : undefined,
  };
}

function answerTopMerchants(ctx: AgentContext, ent: Entities): AgentAnswer {
  const { range, assumed } = defaultRange(ent, ctx.today);
  const n = ent.n ?? 5;
  const base = ent.categories.length ? ctx.data.transactions.filter((t) => ent.categories.includes(t.category)) : ctx.data.transactions;
  const top = topMerchants(base, range.from, range.to, ctx.opts, n);
  if (top.length === 0) return { intent: 'top_merchants', text: `No spending found for ${range.label}.` };
  const total = sum(top.map((t) => t.paise));
  return {
    intent: 'top_merchants',
    text: `Your top ${top.length} merchants in ${range.label} account for **${ctx.fmt(total)}**.`,
    bullets: top.map((t, i) => `${i + 1}. ${t.merchant} — ${ctx.fmt(t.paise)} (${plural(t.count, 'payment')})`),
    drill: { from: range.from, to: range.to, merchant: top[0].merchant, kind: 'spend', hideTransfers: !ctx.opts.includeTransfers },
    note: assumed ? 'I assumed this month because you did not mention a period.' : undefined,
  };
}

function answerTopCategories(ctx: AgentContext, ent: Entities): AgentAnswer {
  const { range, assumed } = defaultRange(ent, ctx.today);
  const t = periodTotals(ctx.data.transactions, range.from, range.to, ctx.opts);
  const rows = rankedCategories(t.byCategory).slice(0, ent.n ?? 6);
  if (rows.length === 0) return { intent: 'top_categories', text: `No spending found for ${range.label}.` };
  return {
    intent: 'top_categories',
    text: `You spent **${ctx.fmt(t.spend)}** in ${range.label}. **${rows[0].category}** was the biggest at ${ctx.fmt(rows[0].paise)}.`,
    bullets: rows.map((r) => `${r.category} — ${ctx.fmt(r.paise)} (${Math.round((r.paise / t.spend) * 100)}%)`),
    drill: { from: range.from, to: range.to, category: rows[0].category, kind: 'spend', hideTransfers: !ctx.opts.includeTransfers },
    note: assumed ? 'I assumed this month because you did not mention a period.' : undefined,
  };
}

function answerSubscriptions(ctx: AgentContext, ent: Entities): AgentAnswer {
  const subs = detectSubscriptions(ctx.data.transactions, ctx.today);
  const range = ent.ranges[0];
  const shown = range ? subs.filter((s) => s.lastDate >= range.from && s.lastDate <= range.to) : subs;
  if (shown.length === 0) {
    return { intent: 'subscriptions', text: range ? `No recurring charges renewed in ${range.label}.` : 'I could not spot any recurring subscription charges yet.' };
  }
  const monthly = sum(shown.map((s) => s.typicalPaise));
  const names = new Set(shown.map((s) => s.merchant.toLowerCase()));
  const txs = ctx.data.transactions.filter(
    (t) => !t.deleted && names.has(t.merchant.toLowerCase()) && t.amountPaise < 0 && (!range || (t.date >= range.from && t.date <= range.to))
  );
  return {
    intent: 'subscriptions',
    text: `Found **${plural(shown.length, 'recurring charge')}** costing about **${ctx.fmt(monthly)} a month**${range ? ` (renewed in ${range.label})` : ''}.`,
    bullets: shown.map((s) => `${s.merchant} — ${ctx.fmt(s.typicalPaise)} · last charged ${formatDate(s.lastDate)} · next ≈ ${formatDate(s.nextExpected)}`),
    txIds: ids(txs),
    drill: range ? { from: range.from, to: range.to, kind: 'spend', hideTransfers: true } : undefined,
  };
}

function answerAnomalies(ctx: AgentContext, ent: Entities): AgentAnswer {
  const range = ent.ranges[0] ?? { from: addDays(ctx.today, -89), to: ctx.today, label: 'the last 90 days' };
  const found = findAnomalies(ctx.data.transactions, range.from, range.to);
  if (found.length === 0) return { intent: 'anomalies', text: `No duplicate or unusually high charges found in ${range.label}. 👍` };
  const dup = found.filter((f) => f.kind === 'duplicate').length;
  const high = found.length - dup;
  return {
    intent: 'anomalies',
    text: `Found **${plural(found.length, 'charge')}** worth a look in ${range.label}: ${plural(dup, 'possible duplicate')} and ${plural(high, 'unusually high charge')}.`,
    bullets: found.slice(0, 8).map((f) => `${formatDate(f.tx.date)} · ${f.tx.merchant} · ${ctx.fmt(-f.tx.amountPaise)} — ${f.reason}`),
    txIds: found.slice(0, 8).map((f) => f.tx.id),
    drill: { from: range.from, to: range.to, kind: 'spend', hideTransfers: true },
  };
}

function answerCardDue(ctx: AgentContext): AgentAnswer {
  const bal = accountBalances(ctx.data);
  const cards = ctx.data.accounts.filter((a) => a.type === 'credit_card').map((a) => cardInfo(a, bal.get(a.id) ?? 0, ctx.today));
  if (cards.length === 0) return { intent: 'card_due', text: 'You have **no credit cards** set up. Add one in the Accounts tab.' };
  const withDue = cards.filter((c) => c.dueDate).sort((a, b) => (a.dueDate as string).localeCompare(b.dueDate as string));
  if (withDue.length === 0) return { intent: 'card_due', text: 'None of your cards has a **due day** set. Edit the card in Accounts to add its billing and due dates.' };
  const first = withDue[0];
  const when = first.daysToDue === 0 ? 'today' : first.daysToDue === 1 ? 'tomorrow' : `in ${first.daysToDue} days`;
  return {
    intent: 'card_due',
    text: `Your next card payment is **${first.account.name}** on **${formatDate(first.dueDate as string)}** (${when}) — **${ctx.fmt(first.owedPaise)}** outstanding.`,
    bullets: withDue.map(
      (c) => `${c.account.name}: ${ctx.fmt(c.owedPaise)} owed · due ${formatDate(c.dueDate as string)}${c.utilizationPct !== null ? ` · ${c.utilizationPct}% of limit used` : ''}`
    ),
  };
}

function answerRunway(ctx: AgentContext): AgentAnswer {
  const k = computeKpis(ctx.data, ctx.today, ctx.opts);
  if (k.runwayMonths === null) return { intent: 'runway', text: `Your liquid balance is **${ctx.fmt(k.liquid)}**, but I have no spending history yet to estimate your monthly essentials.` };
  return {
    intent: 'runway',
    text: `Your cash covers about **${k.runwayMonths} months** of core expenses.`,
    bullets: [`Cash & liquid: ${ctx.fmt(k.liquid)}`, `Average core expenses: ${ctx.fmt(k.avgCoreMonthly)} / month (rent, groceries, bills, EMIs, insurance, health, transport)`],
  };
}

function answerEpf(ctx: AgentContext, question: string): AgentAnswer {
  const fyText = parseFY(question);
  const fy = fyText ?? fyStartYear(ctx.today);
  const corpus = epfCorpus(ctx.data.epf);
  if (ctx.data.epf.filter((e) => !e.deleted).length === 0) return { intent: 'epf', text: 'No EPF/PF entries yet. Add monthly contributions in the Investments tab.' };
  const f = epfForFY(ctx.data.epf, fy);
  return {
    intent: 'epf',
    text: `Your total EPF/PF balance is **${ctx.fmt(corpus)}**. ${fyLabel(fy)} contribution so far: **${ctx.fmt(f.contribution)}**.`,
    bullets: [
      `Employee: ${ctx.fmt(f.employee)} · Employer (EPF share): ${ctx.fmt(f.employer)}`,
      `Interest credited in ${fyLabel(fy)}: ${ctx.fmt(f.interest)}`,
      `Employer pension (EPS, not part of the PF corpus): ${ctx.fmt(f.pension)}`,
    ],
  };
}

function answerNetWorth(ctx: AgentContext): AgentAnswer {
  const k = computeKpis(ctx.data, ctx.today, ctx.opts);
  return {
    intent: 'net_worth',
    text: `Your net worth is **${ctx.fmt(k.netWorth)}**.`,
    bullets: [
      `Cash & liquid: ${ctx.fmt(k.liquid)}`,
      `Investments: ${ctx.fmt(k.investments)}`,
      `EPF / PF: ${ctx.fmt(k.epf)}`,
      `Credit card & debt: -${ctx.fmt(k.debt)}`,
    ],
  };
}

function answerSavings(ctx: AgentContext, ent: Entities): AgentAnswer {
  const { range } = defaultRange(ent, ctx.today);
  const t = periodTotals(ctx.data.transactions, range.from, range.to, ctx.opts);
  if (t.income <= 0) return { intent: 'savings_rate', text: `No income recorded in ${range.label}, so I cannot work out a savings rate.` };
  const saved = t.income - t.spend;
  const rate = Math.round((saved / t.income) * 1000) / 10;
  return {
    intent: 'savings_rate',
    text: `In ${range.label} you saved **${ctx.fmt(saved)}** — a savings rate of **${rate}%**.`,
    bullets: [`Income ${ctx.fmt(t.income)} − spending ${ctx.fmt(t.spend)}`],
  };
}

function answerPortfolio(ctx: AgentContext): AgentAnswer {
  const rows = ctx.data.holdings.filter((h) => !h.deleted).map((h) => holdingStats(h, ctx.today));
  if (rows.length === 0) return { intent: 'portfolio', text: 'No holdings yet. Add ETFs, stocks or mutual funds in the Investments tab.' };
  const value = sum(rows.map((r) => r.value));
  const cost = sum(rows.map((r) => r.cost));
  const pnl = value - cost;
  return {
    intent: 'portfolio',
    text: `Your investments are worth **${ctx.fmt(value)}** — unrealised ${pnl >= 0 ? 'profit' : 'loss'} of **${ctx.fmt(Math.abs(pnl))}** (${cost > 0 ? Math.round((pnl / cost) * 1000) / 10 : 0}%).`,
    bullets: rows.map((r) => `${r.holding.name}: ${ctx.fmt(r.value)} · ${r.pnl >= 0 ? '+' : '-'}${ctx.fmt(Math.abs(r.pnl))} (${r.returnPct}%)${r.xirrPct !== null ? ` · XIRR ${r.xirrPct}%` : ''}`),
  };
}

function answerGoals(ctx: AgentContext): AgentAnswer {
  const goals = ctx.data.goals.filter((g) => !g.deleted);
  if (goals.length === 0) return { intent: 'goals', text: 'No savings goals yet. Add one in the Planning tab.' };
  return {
    intent: 'goals',
    text: `You have **${plural(goals.length, 'savings goal')}**, ${ctx.fmt(sum(goals.map((g) => g.savedPaise)))} saved of ${ctx.fmt(sum(goals.map((g) => g.targetPaise)))}.`,
    bullets: goals.map((g) => {
      const left = Math.max(0, g.targetPaise - g.savedPaise);
      const months = Math.max(1, Math.ceil(diffDays(ctx.today, g.targetDate) / 30));
      const pct = g.targetPaise > 0 ? Math.round((g.savedPaise / g.targetPaise) * 100) : 0;
      return `${g.name}: ${pct}% (${ctx.fmt(g.savedPaise)} of ${ctx.fmt(g.targetPaise)}) · needs ${ctx.fmt(Math.ceil(left / months))}/month to hit ${formatDate(g.targetDate)}`;
    }),
  };
}

function answerTax(ctx: AgentContext, question: string): AgentAnswer {
  const fy = parseFY(question) ?? fyStartYear(ctx.today);
  const rows = taxStatus(ctx.data, fy);
  if (rows.length === 0) return { intent: 'tax', text: 'No tax-saving buckets yet. Add 80C / 80D / NPS buckets in the Planning tab.' };
  return {
    intent: 'tax',
    text: `Tax-saving buckets for ${fyLabel(fy)}: **${ctx.fmt(sum(rows.map((r) => r.used)))}** used so far.`,
    bullets: rows.map((r) => `${r.bucket.name}: ${ctx.fmt(r.used)} of ${ctx.fmt(r.bucket.capPaise)} (${r.pct}%) · ${ctx.fmt(r.remaining)} room left`),
    note: `Financial year runs ${formatDate(fyRange(fy).from)} to ${formatDate(fyRange(fy).to)}.`,
  };
}

/* ---------------------------- quick natural-language entry ---------------------------- */

const ENTRY_STOP = new Set([
  'add', 'log', 'record', 'enter', 'new', 'save', 'spent', 'spend', 'paid', 'pay', 'bought', 'received', 'got', 'rs', 'inr', '₹', 'on', 'for', 'at', 'via',
  'using', 'by', 'with', 'in', 'from', 'today', 'yesterday', 'a', 'an', 'the', 'to', 'of', 'my', 'and', 'upi', 'cash', 'card', 'credit', 'debit',
  'netbanking', 'gpay', 'phonepe', 'paytm', 'k', 'lakh', 'lac', 'expense', 'income', 'payment',
]);

const MODE_WORDS: [RegExp, PayMode][] = [
  [/\bdebit card\b/, 'Debit Card'],
  [/\bcredit card\b|\bcc\b|\bcard\b/, 'Credit Card'],
  [/\bupi\b|\bgpay\b|\bphonepe\b|\bpaytm\b/, 'UPI'],
  [/\bcash\b/, 'Cash'],
  [/\bnet ?banking\b|\bneft\b|\bimps\b/, 'NetBanking'],
  [/\bauto[- ]?debit\b|\bnach\b/, 'Auto-Debit'],
];

export function parseQuickEntry(question: string, ctx: AgentContext, ent: Entities): DraftTx | null {
  const raw = question.trim().split(/\s+/);
  let rupees: number | null = null;
  const used = new Set<number>();
  for (let i = 0; i < raw.length; i++) {
    if (/^\d{1,2}[/-]\d{1,2}([/-]\d{2,4})?$/.test(raw[i])) continue; // a date, not an amount
    const r = parseRupeeWord(raw[i], raw[i + 1]);
    if (r) {
      rupees = r.rupees;
      used.add(i);
      if (r.consumedNext) used.add(i + 1);
      break;
    }
    if ((raw[i].toLowerCase() === 'rs' || raw[i].toLowerCase() === 'rs.' || raw[i] === '₹') && raw[i + 1]) {
      const r2 = parseRupeeWord(raw[i + 1], raw[i + 2]);
      if (r2) {
        rupees = r2.rupees;
        used.add(i);
        used.add(i + 1);
        if (r2.consumedNext) used.add(i + 2);
        break;
      }
    }
  }
  if (rupees === null || rupees <= 0) return null;

  const lower = normalizeText(question);
  let date = ctx.today;
  if (/\byesterday\b/.test(lower)) date = addDays(ctx.today, -1);
  else {
    const dTok = raw.find((tok) => /^\d{1,2}[/-]\d{1,2}([/-]\d{2,4})?$/.test(tok));
    if (dTok) {
      const withYear = /^\d{1,2}[/-]\d{1,2}$/.test(dTok) ? `${dTok}-${parseISO(ctx.today).y}` : dTok;
      const parsed = parseDate(withYear);
      if (parsed) date = parsed;
    }
  }

  const income = /\b(received|got|credited|earned|salary|refund|cashback)\b/.test(lower);
  let mode: PayMode = ent.modes[0] ?? 'UPI';
  for (const [re, m] of MODE_WORDS) {
    if (re.test(lower)) {
      mode = m;
      break;
    }
  }

  const descWords = raw.filter((w, i) => !used.has(i) && !ENTRY_STOP.has(w.toLowerCase()) && !/^\d{1,2}[/-]\d{1,2}([/-]\d{2,4})?$/.test(w));
  const description = descWords.join(' ').trim() || 'Quick entry';
  const merchant = normalizeMerchant(description);
  const cat =
    matchRules(`${merchant} ${description}`, ctx.data.rules) ??
    tokenize(description).map((t) => CATEGORY_SYNONYMS[t]).find(Boolean) ??
    (income ? 'Other Income' : 'Uncategorized');

  const accounts = ctx.data.accounts.filter((a) => !a.deleted);
  const pickType = (type: string) => accounts.find((a) => a.type === type)?.id;
  const accountId =
    ent.accountIds[0] ??
    (mode === 'Credit Card' ? pickType('credit_card') : mode === 'Cash' ? pickType('cash') : pickType('bank')) ??
    accounts[0]?.id ??
    '';

  const paise = Math.round(rupees * 100);
  return { date, amountPaise: income ? paise : -paise, description, merchant, category: cat, mode, accountId };
}

/* ---------------------------- entry point ---------------------------- */

export function ask(question: string, ctx: AgentContext): AgentAnswer {
  const ent = extractEntities(question, ctx.data, ctx.today);
  const intent = detectIntent(question, ent);
  switch (intent) {
    case 'add_entry': {
      const draft = parseQuickEntry(question, ctx, ent);
      if (!draft) return { intent, text: 'I could not find an amount. Try: **Add 240 UPI lunch today**.', suggestions: EXAMPLE_QUESTIONS.slice(-1) };
      return {
        intent,
        text: `Got it. Please confirm — I have **not** saved anything yet.`,
        draft,
      };
    }
    case 'card_due':
      return answerCardDue(ctx);
    case 'runway':
      return answerRunway(ctx);
    case 'epf':
      return answerEpf(ctx, question);
    case 'net_worth':
      return answerNetWorth(ctx);
    case 'savings_rate':
      return answerSavings(ctx, ent);
    case 'budget_left':
      return answerBudget(ctx, ent);
    case 'safe_daily':
      return answerSafeDaily(ctx);
    case 'subscriptions':
      return answerSubscriptions(ctx, ent);
    case 'anomalies':
      return answerAnomalies(ctx, ent);
    case 'top_merchants':
      return answerTopMerchants(ctx, ent);
    case 'top_categories':
      return answerTopCategories(ctx, ent);
    case 'compare':
      return answerCompare(ctx, ent, question);
    case 'portfolio':
      return answerPortfolio(ctx);
    case 'goals':
      return answerGoals(ctx);
    case 'tax':
      return answerTax(ctx, question);
    case 'total_income':
      return answerTotals(ctx, ent, 'income');
    case 'total_spend':
      return answerTotals(ctx, ent, 'spend');
    default:
      return {
        intent: 'help',
        text: 'I answer questions about your money straight from the data on this device — no internet needed. Try one of these:',
        suggestions: EXAMPLE_QUESTIONS,
      };
  }
}

export { todayISO };
