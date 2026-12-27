import { defaultRuleRows } from '../../lib/merchants';
import { generateSample } from '../../lib/sample';
import { emptyData, type Data, type Transaction } from '../../lib/types';

export const TODAY = '2026-12-15';

export function tx(p: Partial<Transaction> & Pick<Transaction, 'date' | 'amountPaise'>): Transaction {
  return {
    id: p.id ?? `t-${Math.random().toString(36).slice(2)}`,
    updatedAt: 1,
    accountId: 'acc',
    merchant: 'Shop',
    description: 'Shop',
    category: 'Shopping',
    mode: 'UPI',
    tags: [],
    isTransfer: false,
    isRefund: false,
    refNo: '',
    hash: p.hash ?? `h-${Math.random().toString(36).slice(2)}`,
    ...p,
  };
}

/** The realistic Indian sample dataset, frozen at TODAY. */
export function fixture(): Data {
  const snap = generateSample(TODAY, 1_700_000_000_000);
  return { ...emptyData(), ...snap.tables, rules: defaultRuleRows() } as Data;
}
