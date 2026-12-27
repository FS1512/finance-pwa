import { describe, expect, it } from 'vitest';
import { assignHashes, hashForNew } from '../../lib/hash';
import { mergeSnapshots } from '../../lib/merge';
import { emptyData, type Snapshot } from '../../lib/types';
import { tx } from './helpers';

const row = { date: '2026-11-05', amountPaise: -24000, merchant: 'Zomato', accountId: 'a1', refNo: '' };

const snap = (over: Partial<Snapshot['tables']>): Snapshot => ({
  app: 'finance-dashboard',
  version: 1,
  exportedAt: 0,
  tables: { ...emptyData(), ...over } as Snapshot['tables'],
});

describe('duplicate detection by deterministic hash', () => {
  it('gives the same hash to the same payment and flags re-imports as duplicates', () => {
    const first = assignHashes([row], new Set());
    expect(first[0].duplicate).toBe(false);
    const again = assignHashes([{ ...row, merchant: 'ZOMATO' }], new Set([first[0].hash]));
    expect(again[0].hash).toBe(first[0].hash); // merchant case/punctuation does not matter
    expect(again[0].duplicate).toBe(true);
  });

  it('keeps two genuinely identical rows in one file, but dedupes both on re-import', () => {
    const batch = assignHashes([row, row], new Set());
    expect(batch[0].hash).not.toBe(batch[1].hash);
    const existing = new Set(batch.map((b) => b.hash));
    const reimport = assignHashes([row, row], existing);
    expect(reimport.every((r) => r.duplicate)).toBe(true);
    // a third identical row in a later file is genuinely new
    const bigger = assignHashes([row, row, row], existing);
    expect(bigger.map((b) => b.duplicate)).toEqual([true, true, false]);
    expect(hashForNew(row, existing)).toBe(bigger[2].hash);
  });

  it('treats a different amount, account or ref number as a different payment', () => {
    const a = assignHashes([row], new Set())[0].hash;
    expect(assignHashes([{ ...row, amountPaise: -24100 }], new Set())[0].hash).not.toBe(a);
    expect(assignHashes([{ ...row, accountId: 'a2' }], new Set())[0].hash).not.toBe(a);
    expect(assignHashes([{ ...row, refNo: '123' }], new Set())[0].hash).not.toBe(a);
  });
});

describe('laptop <-> phone merge', () => {
  it('never creates duplicates when both devices imported the same statement', () => {
    const laptop = tx({ id: 'laptop-1', date: '2026-11-05', amountPaise: -24000, hash: 'H1' });
    const phone = tx({ id: 'phone-9', date: '2026-11-05', amountPaise: -24000, hash: 'H1' });
    const extra = tx({ id: 'phone-10', date: '2026-11-06', amountPaise: -500, hash: 'H2' });
    const { toWrite, stats } = mergeSnapshots(snap({ transactions: [laptop] }), snap({ transactions: [phone, extra] }));
    expect(stats.duplicates).toBe(1);
    expect(toWrite.transactions.map((t) => t.id)).toEqual(['phone-10']);
  });

  it('last writer wins by updatedAt and propagates deletions', () => {
    const old = tx({ id: 'x', date: '2026-11-05', amountPaise: -100, hash: 'Hx', category: 'Food & Dining' });
    old.updatedAt = 100;
    const edited = { ...old, category: 'Groceries', updatedAt: 200 };
    const tombstone = { ...old, deleted: true, updatedAt: 300 };

    const a = mergeSnapshots(snap({ transactions: [old] }), snap({ transactions: [edited] }));
    expect(a.toWrite.transactions[0].category).toBe('Groceries');

    const stale = mergeSnapshots(snap({ transactions: [edited] }), snap({ transactions: [old] }));
    expect(stale.toWrite.transactions).toHaveLength(0); // older copy never overwrites newer

    const del = mergeSnapshots(snap({ transactions: [edited] }), snap({ transactions: [tombstone] }));
    expect(del.toWrite.transactions[0].deleted).toBe(true);
  });
});
