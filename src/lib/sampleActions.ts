import { db, writeRows } from './db';
import { todayISO } from './dates';
import { generateSample, SAMPLE_PREFIX } from './sample';
import { TABLE_NAMES, type TableName } from './types';

type AnyTable = { toArray(): Promise<{ id: string }[]>; bulkPut(rows: unknown[]): Promise<unknown> };
const tableOf = (name: TableName) => (db as unknown as Record<TableName, AnyTable>)[name];

export async function loadSampleData(): Promise<void> {
  const snap = generateSample(todayISO());
  await writeRows(snap.tables);
}

/** Soft-delete every row whose id starts with "sample-", leaving your own data untouched. */
export async function removeSampleData(): Promise<number> {
  let removed = 0;
  const now = Date.now();
  for (const name of TABLE_NAMES) {
    const t = tableOf(name);
    const rows = (await t.toArray()).filter((r) => r.id.startsWith(SAMPLE_PREFIX));
    if (rows.length) {
      await t.bulkPut(rows.map((r) => ({ ...r, deleted: true, updatedAt: now })));
      removed += rows.length;
    }
  }
  return removed;
}
