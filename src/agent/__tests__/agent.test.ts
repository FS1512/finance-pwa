import { describe, expect, it } from 'vitest';
import { ask, type AgentContext } from '../answer';
import { parseRanges } from '../dateRange';
import { formatDate } from '../../lib/dates';
import { budgetRows, epfCorpus, periodTotals, safeDailySpend } from '../../lib/metrics';
import { formatMoney } from '../../lib/money';
import { fixture, TODAY } from './helpers';

const data = fixture();
const opts = { includeTransfers: false };
const ctx: AgentContext = { data, today: TODAY, opts, fmt: (p) => formatMoney(p) };
const fmt = (p: number) => formatMoney(p);

describe('date range understanding', () => {
  it('understands relative, named, FY and quarter ranges', () => {
    expect(parseRanges('last month', TODAY)[0]).toMatchObject({ from: '2026-11-01', to: '2026-11-30' });
    expect(parseRanges('last 90 days', TODAY)[0]).toMatchObject({ from: '2026-09-17', to: TODAY });
    expect(parseRanges('FY 2025-26', TODAY)[0]).toMatchObject({ from: '2025-04-01', to: '2026-03-31' });
    expect(parseRanges('Q3', TODAY)[0]).toMatchObject({ from: '2026-10-01', to: '2026-12-31' });
    const two = parseRanges('november vs december', TODAY);
    expect(two.map((r) => r.from)).toEqual(['2026-11-01', '2026-12-01']);
  });
});

describe('Simple Answers agent (offline, deterministic)', () => {
  it('totals spend for a category and a period with an exact figure and drill-down', () => {
    const a = ask('How much did I spend on food last month?', ctx);
    const expected = periodTotals(data.transactions, '2026-11-01', '2026-11-30', opts).byCategory['Food & Dining'];
    expect(expected).toBeGreaterThan(0);
    expect(a.intent).toBe('total_spend');
    expect(a.text).toContain(fmt(expected));
    expect(a.drill).toMatchObject({ category: 'Food & Dining', from: '2026-11-01', to: '2026-11-30' });
    expect(a.txIds!.length).toBeGreaterThan(0);
  });

  it('totals by merchant and by payment mode', () => {
    const z = ask('How much did I spend on Zomato last month?', ctx);
    expect(z.drill?.merchant).toBe('Zomato');
    expect(z.text).toMatch(/Zomato/);
    const upi = ask('How much did I spend through UPI last month?', ctx);
    expect(upi.drill?.mode).toBe('UPI');
    expect(upi.text).toMatch(/UPI payments/);
  });

  it('compares two periods for a category', () => {
    const a = ask('Compare my groceries in November vs December', ctx);
    const nov = periodTotals(data.transactions, '2026-11-01', '2026-11-30', opts).byCategory['Groceries'];
    const dec = periodTotals(data.transactions, '2026-12-01', '2026-12-31', opts).byCategory['Groceries'] ?? 0;
    expect(a.intent).toBe('compare');
    expect(a.text).toContain(fmt(nov));
    expect(a.text).toContain(fmt(dec));
    expect(a.text).toMatch(/November 2026/);
    expect(a.text).toMatch(/December 2026/);
  });

  it('answers budget-left and safe-daily-spend questions', () => {
    const b = ask('How much dining budget is left?', ctx);
    const row = budgetRows(data, '2026-12', opts).find((r) => r.category === 'Food & Dining')!;
    expect(b.intent).toBe('budget_left');
    expect(b.text).toContain(fmt(Math.abs(row.left)));
    const s = ask('Safe daily spend for rest of month?', ctx);
    const safe = safeDailySpend(data, TODAY, opts);
    expect(s.intent).toBe('safe_daily');
    if (safe.left > 0) expect(s.text).toContain(fmt(safe.perDay));
  });

  it('lists top merchants, subscriptions and suspicious charges', () => {
    const top = ask('Top 5 merchants this year', ctx);
    expect(top.intent).toBe('top_merchants');
    expect(top.bullets).toHaveLength(5);
    const subs = ask('Which subscriptions renewed in the last 60 days?', ctx);
    expect(subs.intent).toBe('subscriptions');
    expect(subs.bullets!.join(' ')).toMatch(/Netflix/);
    const odd = ask('Any duplicate or unusually high charges?', ctx);
    expect(odd.intent).toBe('anomalies');
  });

  it('answers credit-card due date, cash runway and EPFO questions', () => {
    const due = ask('When is my next credit card due?', ctx);
    expect(due.intent).toBe('card_due');
    expect(due.text).toContain(formatDate('2027-01-08'));
    const run = ask('How many months does my cash cover?', ctx);
    expect(run.intent).toBe('runway');
    expect(run.text).toMatch(/\d+(\.\d)? months/);
    const epf = ask('Total EPFO balance and FY contribution?', ctx);
    expect(epf.intent).toBe('epf');
    expect(epf.text).toContain(fmt(epfCorpus(data.epf)));
  });

  it('turns "Add 240 UPI lunch today" into a confirmation card and never saves silently', () => {
    const a = ask('Add 240 UPI lunch today', ctx);
    expect(a.intent).toBe('add_entry');
    expect(a.draft).toMatchObject({ amountPaise: -24000, mode: 'UPI', date: TODAY, description: 'lunch', category: 'Food & Dining' });
    expect(a.text).toMatch(/not.*saved/i);
    // the agent is a pure function: the ledger must be untouched
    expect(data.transactions.some((t) => t.description === 'lunch')).toBe(false);
    expect(ask('add 2k cash groceries yesterday', ctx).draft).toMatchObject({ amountPaise: -200000, mode: 'Cash', date: '2026-12-14' });
  });

  it('tolerates typos in merchant and category names', () => {
    const a = ask('how much did i spend on zomatto last month', ctx);
    expect(a.drill?.merchant).toBe('Zomato');
    const g = ask('total grocerys in november', ctx);
    expect(g.drill?.category).toBe('Groceries');
  });

  it('falls back to helpful examples for questions it does not understand', () => {
    const a = ask('qwerty zzz', ctx);
    expect(a.intent).toBe('help');
    expect(a.suggestions!.length).toBeGreaterThan(5);
  });
});
