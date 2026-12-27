/** Deterministic, synchronous, non-cryptographic 53-bit hash (cyrb53). Used only for de-duplication. */
export function cyrb53(str: string, seed = 0): string {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const n = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return n.toString(16).padStart(14, '0');
}

/** Lowercase, strip punctuation and collapse spaces so "ZOMATO*Order #12" and "zomato order 12" match. */
export function normalizeForHash(s: string): string {
  return (s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export interface HashInput {
  date: string;
  amountPaise: number;
  merchant: string;
  accountId: string;
  refNo: string;
}

/**
 * Base key = date + amount_paise + normalized_merchant + account_id + ref_no.
 * Two genuinely identical rows on the same day (e.g. two Rs 40 chai) are told apart by an
 * occurrence counter appended by assignHashes(), so re-importing the same file never duplicates anything.
 */
export function baseKey(t: HashInput): string {
  return [t.date, t.amountPaise, normalizeForHash(t.merchant), t.accountId, (t.refNo || '').trim().toLowerCase()].join('|');
}

export const makeHash = (base: string, occurrence: number) => `${cyrb53(base)}.${occurrence}`;

export interface HashResult {
  hash: string;
  /** true when this hash already exists (in the database or earlier in the same batch) */
  duplicate: boolean;
}

/**
 * Assign hashes to a batch of rows. `existing` is the set of hashes already stored.
 * The nth identical row in the batch gets occurrence n, so duplicates are detected per occurrence.
 */
export function assignHashes(items: HashInput[], existing: Set<string>): HashResult[] {
  const seen = new Map<string, number>();
  return items.map((it) => {
    const base = baseKey(it);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    const hash = makeHash(base, n);
    return { hash, duplicate: existing.has(hash) };
  });
}

/** Hash for a single manually-added transaction: first free occurrence slot. */
export function hashForNew(it: HashInput, existing: Set<string>): string {
  const base = baseKey(it);
  let n = 0;
  while (existing.has(makeHash(base, n))) n++;
  return makeHash(base, n);
}
