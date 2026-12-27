import { describe, expect, it } from 'vitest';
import { epfCorpus, periodTotals, xirr, computeKpis, spendParts, accountBalances } from '../../lib/metrics';
import { emptyData, type Account, type Data } from '../../lib/types';
import { tx } from './helpers';

const acct = (id: string, type: Account['type'], openingPaise = 0): Account => ({ id, updatedAt: 1, name: id, type, openingPaise });
const NO = { includeTransfers: false };
const YES = { includeTransfers: true };

describe('income / expense totals', () => {
  const txs = [
    tx({ date: '2026-11-01', amountPaise: 5000000, category: 'Salary' }),
    tx({ date: '2026-11-05', amountPaise: -120000, category: 'Groceries' }),
    // bank -> credit card bill payment: BOTH legs are own-account transfers
    tx({ date: '2026-11-06', amountPaise: -300000, isTransfer: true, category: 'Uncategorized', accountId: 'bank' }),
    tx({ date: '2026-11-06', amountPaise: 300000, isTransfer: true, category: 'Uncategorized', accountId: 'card' }),
  ];

  it('excludes own-account transfers from income and spend by default', () => {
    const t = periodTotals(txs, '2026-11-01', '2026-11-30', NO);
    expect(t.income).toBe(5000000);
    expect(t.spend).toBe(120000);
    expect(t.net).toBe(4880000);
  });

  it('includes transfers when the toggle is on', () => {
    const t = periodTotals(txs, '2026-11-01', '2026-11-30', YES);
    expect(t.income).toBe(5300000);
    expect(t.spend).toBe(420000);
  });

  it('treats a refund as a reduction of category spend, not as income', () => {
    const withRefund = [
      ...txs,
      tx({ date: '2026-11-10', amountPaise: -250000, category: 'Shopping' }),
      tx({ date: '2026-11-12', amountPaise: 100000, category: 'Shopping', isRefund: true }),
    ];
    const t = periodTotals(withRefund, '2026-11-01', '2026-11-30', NO);
    expect(t.byCategory.Shopping).toBe(150000);
    expect(t.income).toBe(5000000); // refund is not income
    expect(t.spend).toBe(120000 + 150000);
  });

  it('honours split transactions across categories', () => {
    const split = tx({ date: '2026-11-15', amountPaise: -100000, splits: [{ category: 'Groceries', amountPaise: 60000 }, { category: 'Shopping', amountPaise: 40000 }] });
    expect(spendParts(split, NO)).toEqual([{ category: 'Groceries', paise: 60000 }, { category: 'Shopping', paise: 40000 }]);
  });

  it('does not count money moved into investments as spending', () => {
    const t = periodTotals([tx({ date: '2026-11-05', amountPaise: -1500000, category: 'Investments' })], '2026-11-01', '2026-11-30', NO);
    expect(t.spend).toBe(0);
  });
});

describe('balances, net worth, XIRR and EPF', () => {
  it('computes exact balances and treats credit-card balance as debt', () => {
    const data: Data = {
      ...emptyData(),
      accounts: [acct('bank', 'bank', 1000000), acct('card', 'credit_card', 0)],
      transactions: [tx({ date: '2026-12-02', amountPaise: -250000, accountId: 'card' }), tx({ date: '2026-12-03', amountPaise: 700000, accountId: 'bank' })],
    };
    const bal = accountBalances(data);
    expect(bal.get('bank')).toBe(1700000);
    expect(bal.get('card')).toBe(-250000);
    const k = computeKpis(data, '2026-12-15', NO);
    expect(k.liquid).toBe(1700000);
    expect(k.debt).toBe(250000);
    expect(k.netWorth).toBe(1450000);
  });

  it('computes XIRR for a one-year 10% investment', () => {
    const r = xirr([
      { date: '2025-01-01', paise: -10000000 },
      { date: '2026-01-01', paise: 11000000 },
    ]);
    expect(r).not.toBeNull();
    expect(r as number).toBeCloseTo(0.1, 2);
    expect(xirr([{ date: '2025-01-01', paise: -100 }])).toBeNull();
  });

  it('sums the EPF corpus from employee + employer + interest (pension is separate)', () => {
    const e = (month: string, interest = 0) => ({ id: month, updatedAt: 1, month, employeePaise: 720000, employerPaise: 595000, pensionPaise: 125000, interestPaise: interest });
    expect(epfCorpus([e('2026-01'), e('2026-02', 4125000)])).toBe(720000 + 595000 + 720000 + 595000 + 4125000);
  });
});
