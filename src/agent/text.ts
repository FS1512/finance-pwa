/** Text utilities for the offline Q&A agent: tokenizing, fuzzy matching and number words. */

export function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[?!,;]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenize(s: string): string[] {
  return normalizeText(s)
    .split(/[^a-z0-9&.₹/\-]+/)
    .map((t) => t.replace(/^[.\-/]+|[.\-/]+$/g, ''))
    .filter(Boolean);
}

function bigrams(s: string): string[] {
  const t = s.replace(/\s+/g, ' ');
  if (t.length < 2) return [t];
  const out: string[] = [];
  for (let i = 0; i < t.length - 1; i++) out.push(t.slice(i, i + 2));
  return out;
}

/** Sørensen–Dice similarity on character bigrams: 1 = identical, 0 = nothing in common. */
export function similarity(a: string, b: string): number {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  if (x === y) return 1;
  if (x.length < 2 || y.length < 2) return 0;
  const bx = bigrams(x);
  const counts = new Map<string, number>();
  for (const g of bigrams(y)) counts.set(g, (counts.get(g) ?? 0) + 1);
  let hit = 0;
  for (const g of bx) {
    const c = counts.get(g) ?? 0;
    if (c > 0) {
      hit++;
      counts.set(g, c - 1);
    }
  }
  return (2 * hit) / (bx.length + bigrams(y).length);
}

/** "240", "1,200", "2k", "1.5k", "2 lakh", "1.2 cr" -> rupees as a number, else null. */
export function parseRupeeWord(token: string, next?: string): { rupees: number; consumedNext: boolean } | null {
  const t = token.replace(/^₹|^rs\.?|^inr/i, '').replace(/,/g, '');
  const m = /^(\d+(?:\.\d+)?)(k|l|lac|lakh|lakhs|cr|crore|crores)?$/i.exec(t);
  if (!m) return null;
  let n = parseFloat(m[1]);
  let suffix = (m[2] ?? '').toLowerCase();
  let consumedNext = false;
  if (!suffix && next && /^(k|lac|lakh|lakhs|cr|crore|crores)$/i.test(next)) {
    suffix = next.toLowerCase();
    consumedNext = true;
  }
  if (suffix === 'k') n *= 1000;
  else if (['l', 'lac', 'lakh', 'lakhs'].includes(suffix)) n *= 100000;
  else if (['cr', 'crore', 'crores'].includes(suffix)) n *= 10000000;
  return { rupees: n, consumedNext };
}
