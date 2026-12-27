import { TABLE_NAMES, type Base, type Snapshot, type TableMap, type TableName, type Transaction } from './types';

export interface MergeStats {
  added: number;
  updated: number;
  /** incoming transactions skipped because an identical one already exists (same hash) */
  duplicates: number;
  unchanged: number;
}

export type RowsByTable = { [K in TableName]: TableMap[K][] };

export interface MergeResult {
  /** rows that must be written to the local database */
  toWrite: RowsByTable;
  stats: MergeStats;
}

const blankRows = (): RowsByTable => ({
  accounts: [],
  transactions: [],
  rules: [],
  budgets: [],
  goals: [],
  holdings: [],
  epf: [],
  taxBuckets: [],
  taxEntries: [],
});

/**
 * Last-writer-wins merge by row id (using updatedAt), plus hash-based de-duplication of transactions:
 * if an incoming transaction has a different id but the SAME hash as one you already have, it is the same
 * real-world payment, so it is skipped. This is what makes laptop <-> phone syncing duplicate-free.
 */
export function mergeSnapshots(local: Snapshot, incoming: Snapshot): MergeResult {
  const toWrite = blankRows();
  const stats: MergeStats = { added: 0, updated: 0, duplicates: 0, unchanged: 0 };

  for (const name of TABLE_NAMES) {
    const localRows = local.tables[name] as Base[];
    const byId = new Map<string, Base>(localRows.map((r) => [r.id, r]));
    const liveHashes = new Set<string>();
    const knownHashes = new Set<string>();
    if (name === 'transactions') {
      for (const t of local.tables.transactions) {
        knownHashes.add(t.hash);
        if (!t.deleted) liveHashes.add(t.hash);
      }
    }

    for (const inc of (incoming.tables[name] ?? []) as Base[]) {
      const existing = byId.get(inc.id);
      if (existing) {
        if (inc.updatedAt > existing.updatedAt) {
          (toWrite[name] as Base[]).push(inc);
          stats.updated++;
        } else {
          stats.unchanged++;
        }
        continue;
      }
      if (name === 'transactions') {
        const tx = inc as Transaction;
        // same real payment already present (live or deliberately deleted here) -> do not resurrect/duplicate it
        if (knownHashes.has(tx.hash)) {
          stats.duplicates++;
          continue;
        }
        knownHashes.add(tx.hash);
        liveHashes.add(tx.hash);
      }
      (toWrite[name] as Base[]).push(inc);
      stats.added++;
    }
  }
  return { toWrite, stats };
}

export function isSnapshot(x: unknown): x is Snapshot {
  const s = x as Snapshot;
  return !!s && s.app === 'finance-dashboard' && s.version === 1 && typeof s.tables === 'object' && s.tables !== null;
}

/** Fill any missing tables so older/partial snapshots still merge safely. */
export function normalizeSnapshot(s: Snapshot): Snapshot {
  const tables = blankRows();
  for (const name of TABLE_NAMES) {
    const rows = (s.tables as Partial<RowsByTable>)[name];
    (tables[name] as unknown[]) = Array.isArray(rows) ? rows : [];
  }
  return { ...s, tables };
}
