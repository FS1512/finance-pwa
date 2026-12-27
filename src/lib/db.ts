import Dexie, { type Table } from 'dexie';
import {
  TABLE_NAMES,
  type Account,
  type Budget,
  type Data,
  type EpfEntry,
  type Goal,
  type Holding,
  type Rule,
  type Snapshot,
  type TableName,
  type TableMap,
  type TaxBucket,
  type TaxEntry,
  type Transaction,
} from './types';
import { defaultRuleRows } from './merchants';

export class FinanceDB extends Dexie {
  accounts!: Table<Account, string>;
  transactions!: Table<Transaction, string>;
  rules!: Table<Rule, string>;
  budgets!: Table<Budget, string>;
  goals!: Table<Goal, string>;
  holdings!: Table<Holding, string>;
  epf!: Table<EpfEntry, string>;
  taxBuckets!: Table<TaxBucket, string>;
  taxEntries!: Table<TaxEntry, string>;

  constructor() {
    super('finance-dashboard');
    this.version(1).stores({
      accounts: 'id, type, updatedAt',
      transactions: 'id, date, accountId, category, hash, updatedAt',
      rules: 'id, priority',
      budgets: 'id, category',
      goals: 'id',
      holdings: 'id',
      epf: 'id, month',
      taxBuckets: 'id',
      taxEntries: 'id, bucketId',
    });
  }
}

export const db = new FinanceDB();

export const newId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

type AnyTable = Table<any, string>;
const tableOf = (name: TableName): AnyTable => (db as unknown as Record<TableName, AnyTable>)[name];

/** Insert or update a row, stamping updatedAt so merges know which copy is newest. */
export async function saveRow<K extends TableName>(name: K, row: Omit<TableMap[K], 'updatedAt'> & { updatedAt?: number }): Promise<TableMap[K]> {
  const full = { ...row, updatedAt: Date.now() } as TableMap[K];
  await tableOf(name).put(full);
  return full;
}

export async function saveRows<K extends TableName>(name: K, rows: (Omit<TableMap[K], 'updatedAt'> & { updatedAt?: number })[]): Promise<void> {
  const stamp = Date.now();
  await tableOf(name).bulkPut(rows.map((r) => ({ ...r, updatedAt: stamp }) as TableMap[K]));
}

/** Soft delete (tombstone) so the deletion also reaches your other devices when you sync. */
export async function removeRow(name: TableName, id: string): Promise<void> {
  const t = tableOf(name);
  const row = await t.get(id);
  if (row) await t.put({ ...row, deleted: true, updatedAt: Date.now() });
}

export async function removeRows(name: TableName, ids: string[]): Promise<void> {
  const t = tableOf(name);
  const stamp = Date.now();
  const rows = (await t.bulkGet(ids)).filter(Boolean);
  await t.bulkPut(rows.map((r) => ({ ...r, deleted: true, updatedAt: stamp })));
}

export async function loadAll(): Promise<Data> {
  const out = {} as Data;
  for (const name of TABLE_NAMES) {
    const rows = await tableOf(name).toArray();
    (out as unknown as Record<string, unknown[]>)[name] = rows.filter((r: { deleted?: boolean }) => !r.deleted);
  }
  return out;
}

/** Everything including tombstones, used for backups and sync. */
export async function exportSnapshot(): Promise<Snapshot> {
  const tables = {} as Snapshot['tables'];
  for (const name of TABLE_NAMES) {
    (tables as unknown as Record<string, unknown[]>)[name] = await tableOf(name).toArray();
  }
  return { app: 'finance-dashboard', version: 1, exportedAt: Date.now(), tables };
}

export async function writeRows(rowsByTable: Partial<{ [K in TableName]: TableMap[K][] }>): Promise<void> {
  const names = TABLE_NAMES.filter((n) => (rowsByTable[n]?.length ?? 0) > 0);
  if (names.length === 0) return;
  await db.transaction('rw', names.map((n) => tableOf(n)), async () => {
    for (const n of names) await tableOf(n).bulkPut(rowsByTable[n] as unknown[]);
  });
}

export async function wipeAll(): Promise<void> {
  await db.transaction('rw', TABLE_NAMES.map((n) => tableOf(n)), async () => {
    for (const n of TABLE_NAMES) await tableOf(n).clear();
  });
  try {
    localStorage.removeItem('fd.rulesSeeded');
    localStorage.removeItem('fd.csvPresets');
  } catch {
    /* ignore */
  }
  await ensureDefaults();
}

/** Seed the starter auto-categorisation rules once (stable ids, so devices never duplicate them). */
export async function ensureDefaults(): Promise<void> {
  let seeded = false;
  try {
    seeded = localStorage.getItem('fd.rulesSeeded') === '1';
  } catch {
    /* ignore */
  }
  if (seeded) return;
  const count = await db.rules.count();
  if (count === 0) await db.rules.bulkPut(defaultRuleRows());
  try {
    localStorage.setItem('fd.rulesSeeded', '1');
  } catch {
    /* ignore */
  }
}
