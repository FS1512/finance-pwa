import { exportSnapshot, writeRows } from './db';
import { decryptText, encryptText } from './crypto';
import { isSnapshot, mergeSnapshots, normalizeSnapshot, type MergeStats } from './merge';
import type { Account, Snapshot, Transaction } from './types';
import { formatDate } from './dates';
import { paiseToInput } from './money';

/* ---------- file helpers ---------- */

export function downloadText(filename: string, text: string, mime = 'application/octet-stream'): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const stamp = (d = new Date()) =>
  `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;

/* ---------- encrypted file backup ---------- */

export async function buildEncryptedBackup(passphrase: string): Promise<string> {
  const snap = await exportSnapshot();
  return encryptText(JSON.stringify(snap), passphrase);
}

/** Merge a parsed snapshot into the local database. Never overwrites newer local edits, never duplicates payments. */
export async function mergeIntoLocal(incoming: Snapshot): Promise<MergeStats> {
  const local = await exportSnapshot();
  const { toWrite, stats } = mergeSnapshots(local, normalizeSnapshot(incoming));
  await writeRows(toWrite);
  return stats;
}

export async function importEncryptedBackup(fileText: string, passphrase: string): Promise<MergeStats> {
  const plain = await decryptText(fileText, passphrase);
  let parsed: unknown;
  try {
    parsed = JSON.parse(plain);
  } catch {
    throw new Error('Decrypted data is not valid JSON.');
  }
  if (!isSnapshot(parsed)) throw new Error('This backup is not from the Finance Dashboard app.');
  return mergeIntoLocal(parsed);
}

export async function importPlainJson(fileText: string): Promise<MergeStats> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(fileText);
  } catch {
    throw new Error('Could not read this JSON file.');
  }
  if (!isSnapshot(parsed)) throw new Error('This JSON file is not a Finance Dashboard export.');
  return mergeIntoLocal(parsed);
}

/* ---------- plain exports ---------- */

const csvCell = (v: string | number) => {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function transactionsToCSV(txs: Transaction[], accounts: Account[]): string {
  const name = new Map(accounts.map((a) => [a.id, a.name]));
  const header = ['Date', 'Account', 'Merchant', 'Description', 'Category', 'Mode', 'Debit', 'Credit', 'Transfer', 'Refund', 'Ref No', 'Tags', 'Note'];
  const rows = txs
    .filter((t) => !t.deleted)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((t) =>
      [
        formatDate(t.date),
        name.get(t.accountId) ?? '',
        t.merchant,
        t.description,
        t.category,
        t.mode,
        t.amountPaise < 0 ? paiseToInput(-t.amountPaise) : '',
        t.amountPaise > 0 ? paiseToInput(t.amountPaise) : '',
        t.isTransfer ? 'yes' : '',
        t.isRefund ? 'yes' : '',
        t.refNo,
        t.tags.join(' '),
        t.note ?? '',
      ]
        .map(csvCell)
        .join(',')
    );
  return [header.join(','), ...rows].join('\r\n');
}

/* ---------- private GitHub Gist sync (ciphertext only) ---------- */

const GIST_KEY = 'fd.gist';
const GIST_FILE = 'finance-dashboard.enc.json';
const API = 'https://api.github.com';

export interface GistConfig {
  token: string;
  gistId: string;
  lastSynced?: number;
}

export function loadGistConfig(): GistConfig {
  try {
    const raw = localStorage.getItem(GIST_KEY);
    if (raw) return { token: '', gistId: '', ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
  return { token: '', gistId: '' };
}

export function saveGistConfig(cfg: GistConfig): void {
  try {
    localStorage.setItem(GIST_KEY, JSON.stringify(cfg));
  } catch {
    /* ignore */
  }
}

const headers = (token: string): HeadersInit => ({
  Authorization: `Bearer ${token.trim()}`,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'Content-Type': 'application/json',
});

async function githubError(res: Response): Promise<Error> {
  if (res.status === 401) return new Error('GitHub rejected the token (401). Check that it is valid and has the "gist" scope.');
  if (res.status === 403) return new Error('GitHub refused the request (403). The token may lack the "gist" scope or you are rate-limited.');
  if (res.status === 404) return new Error('Gist not found (404). Check the Gist ID, and that the token belongs to the gist owner.');
  return new Error(`GitHub error ${res.status}: ${res.statusText}`);
}

/** Create a new SECRET gist that contains only the encrypted snapshot. Returns its id. */
export async function gistCreate(token: string, passphrase: string): Promise<string> {
  const content = await buildEncryptedBackup(passphrase);
  const res = await fetch(`${API}/gists`, {
    method: 'POST',
    headers: headers(token),
    body: JSON.stringify({
      description: 'Finance dashboard encrypted snapshot (ciphertext only)',
      public: false,
      files: { [GIST_FILE]: { content } },
    }),
  });
  if (!res.ok) throw await githubError(res);
  const json = (await res.json()) as { id: string };
  return json.id;
}

async function gistRead(cfg: GistConfig): Promise<string | null> {
  const res = await fetch(`${API}/gists/${cfg.gistId.trim()}`, { headers: headers(cfg.token) });
  if (!res.ok) throw await githubError(res);
  const json = (await res.json()) as { files: Record<string, { content?: string; truncated?: boolean; raw_url?: string }> };
  const file = json.files[GIST_FILE] ?? Object.values(json.files)[0];
  if (!file) return null;
  let content = file.content ?? '';
  if (file.truncated && file.raw_url) {
    const raw = await fetch(file.raw_url);
    if (!raw.ok) throw new Error('Could not download the full snapshot from the gist.');
    content = await raw.text();
  }
  return content.trim() ? content : null;
}

/** Download the encrypted snapshot, decrypt it locally and merge it in. */
export async function gistPull(cfg: GistConfig, passphrase: string): Promise<MergeStats> {
  if (!cfg.token || !cfg.gistId) throw new Error('Enter your GitHub token and Gist ID first.');
  const content = await gistRead(cfg);
  if (!content) return { added: 0, updated: 0, duplicates: 0, unchanged: 0 };
  return importEncryptedBackup(content, passphrase);
}

/**
 * Push = pull-and-merge first (so another device's changes are never overwritten), then upload the
 * merged, freshly encrypted snapshot. GitHub only ever sees ciphertext.
 */
export async function gistPush(cfg: GistConfig, passphrase: string): Promise<MergeStats> {
  if (!cfg.token || !cfg.gistId) throw new Error('Enter your GitHub token and Gist ID first.');
  const stats = await gistPull(cfg, passphrase);
  const content = await buildEncryptedBackup(passphrase);
  const res = await fetch(`${API}/gists/${cfg.gistId.trim()}`, {
    method: 'PATCH',
    headers: headers(cfg.token),
    body: JSON.stringify({ files: { [GIST_FILE]: { content } } }),
  });
  if (!res.ok) throw await githubError(res);
  return stats;
}
