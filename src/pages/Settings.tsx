import { useMemo, useState } from 'react';
import { Card, Field, PageHeader, confirmAction } from '../components/ui';
import { newId, removeRow, saveRow, wipeAll, exportSnapshot } from '../lib/db';
import { ALL_CATEGORIES } from '../lib/merchants';
import type { MergeStats } from '../lib/merge';
import { loadSampleData, removeSampleData } from '../lib/sampleActions';
import { useApp, type ThemeChoice } from '../lib/store';
import {
  buildEncryptedBackup,
  downloadText,
  gistCreate,
  gistPull,
  gistPush,
  importEncryptedBackup,
  importPlainJson,
  loadGistConfig,
  saveGistConfig,
  stamp,
  transactionsToCSV,
  type GistConfig,
} from '../lib/sync';

const describe = (s: MergeStats) => `${s.added} added · ${s.updated} updated · ${s.duplicates} duplicates skipped · ${s.unchanged} unchanged`;

export function Settings() {
  const { settings, update, data, toast } = useApp();
  const [pass, setPass] = useState('');
  const [busy, setBusy] = useState('');
  const [gist, setGist] = useState<GistConfig>(loadGistConfig);
  const [ruleSearch, setRuleSearch] = useState('');
  const [newRule, setNewRule] = useState({ pattern: '', isRegex: false, category: 'Groceries' });
  const [ruleLimit, setRuleLimit] = useState(40);

  const updateGist = (patch: Partial<GistConfig>) => {
    const next = { ...gist, ...patch };
    setGist(next);
    saveGistConfig(next);
  };

  async function run<T>(label: string, fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(label);
    try {
      return await fn();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Something went wrong', 'error');
      return undefined;
    } finally {
      setBusy('');
    }
  }

  const needPass = () => {
    if (!pass) {
      toast('Enter your backup passphrase first.', 'error');
      return false;
    }
    return true;
  };

  async function exportEncrypted() {
    if (!needPass()) return;
    await run('export', async () => {
      const text = await buildEncryptedBackup(pass);
      downloadText(`finance-backup-${stamp()}.json.enc`, text, 'application/json');
      toast('Encrypted backup downloaded');
    });
  }

  async function importFile(file: File) {
    const text = await file.text();
    const encrypted = /"kdf"\s*:/.test(text.slice(0, 400)) || file.name.endsWith('.enc');
    if (encrypted && !needPass()) return;
    await run('import', async () => {
      const stats = encrypted ? await importEncryptedBackup(text, pass) : await importPlainJson(text);
      toast(`Merged: ${describe(stats)}`);
    });
  }

  async function gistAction(kind: 'create' | 'push' | 'pull') {
    if (!gist.token) return toast('Paste your GitHub token first.', 'error');
    if (!needPass()) return;
    await run(kind, async () => {
      if (kind === 'create') {
        const id = await gistCreate(gist.token, pass);
        updateGist({ gistId: id, lastSynced: Date.now() });
        toast('Private gist created and filled with an encrypted snapshot');
        return;
      }
      const stats = kind === 'push' ? await gistPush(gist, pass) : await gistPull(gist, pass);
      updateGist({ lastSynced: Date.now() });
      toast(kind === 'push' ? `Synced (pulled ${stats.added + stats.updated} changes, then pushed)` : `Pulled & merged: ${describe(stats)}`);
    });
  }

  async function wipe() {
    if (!confirmAction('Wipe ALL data on this device? This cannot be undone (your encrypted backups and other devices are unaffected).')) return;
    const typed = window.prompt('Type DELETE to confirm wiping everything on this device:');
    if (typed !== 'DELETE') return toast('Wipe cancelled', 'error');
    await wipeAll();
    toast('All data wiped');
  }

  const rules = useMemo(() => {
    const q = ruleSearch.trim().toLowerCase();
    return [...data.rules].sort((a, b) => a.priority - b.priority).filter((r) => !q || r.pattern.toLowerCase().includes(q) || r.category.toLowerCase().includes(q));
  }, [data.rules, ruleSearch]);

  async function addRule() {
    if (!newRule.pattern.trim()) return toast('Type the text or regex to match.', 'error');
    if (newRule.isRegex) {
      try {
        new RegExp(newRule.pattern);
      } catch {
        return toast('That regular expression is not valid.', 'error');
      }
    }
    const top = data.rules.reduce((m, r) => Math.min(m, r.priority), 100);
    await saveRow('rules', { id: newId(), pattern: newRule.pattern.trim(), isRegex: newRule.isRegex, category: newRule.category, priority: top - 1 });
    setNewRule({ ...newRule, pattern: '' });
    toast('Rule added (your rules run before the built-in ones)');
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Settings & sync" subtitle="Everything is stored on this device. Sync is optional, encrypted, and free." />

      <Card title="Display">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Number format">
            <select className="input" value={settings.indian ? 'in' : 'intl'} onChange={(e) => update({ indian: e.target.value === 'in' })}>
              <option value="in">Indian — 12,34,567.89 (lakhs / crores)</option>
              <option value="intl">International — 1,234,567.89</option>
            </select>
          </Field>
          <Field label="Theme">
            <select className="input" value={settings.theme} onChange={(e) => update({ theme: e.target.value as ThemeChoice })}>
              <option value="system">Follow device</option>
              <option value="dark">Dark</option>
              <option value="light">Light</option>
              <option value="contrast">High contrast</option>
            </select>
          </Field>
          <label className="flex items-end gap-2 pb-2 text-sm">
            <input type="checkbox" checked={settings.includeTransfers} onChange={(e) => update({ includeTransfers: e.target.checked })} />
            Include own-account transfers in income / expense totals
          </label>
        </div>
      </Card>

      <Card title="Backup & sync — passphrase">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Passphrase" hint="Used to encrypt backups and Gist snapshots (AES-256-GCM + PBKDF2). It is kept only in memory and never stored — if you forget it, the backup cannot be opened.">
            <input className="input" type="password" autoComplete="off" value={pass} onChange={(e) => setPass(e.target.value)} placeholder="a long phrase you will remember" />
          </Field>
        </div>
      </Card>

      <Card title="1 · Encrypted file backup & merge (works fully offline)">
        <p className="mb-3 text-sm text-muted">
          Export an encrypted <code>.json.enc</code> file, move it to your other device (AirDrop, WhatsApp to self, USB, email…) and import it there. Merging uses transaction hashes, so syncing laptop ↔ phone never creates duplicates, and the newest edit wins.
        </p>
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-primary" disabled={!!busy} onClick={exportEncrypted}>
            {busy === 'export' ? 'Encrypting…' : 'Export encrypted backup'}
          </button>
          <label className="btn cursor-pointer">
            {busy === 'import' ? 'Merging…' : 'Import & merge backup'}
            <input
              type="file"
              className="hidden"
              accept=".enc,.json,application/json"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void importFile(f);
                e.target.value = '';
              }}
            />
          </label>
          <button
            className="btn"
            onClick={async () => {
              downloadText(`finance-export-${stamp()}.json`, JSON.stringify(await exportSnapshot(), null, 2), 'application/json');
              toast('Plain JSON exported (NOT encrypted)');
            }}
          >
            Plain JSON export
          </button>
          <button className="btn" onClick={() => downloadText(`transactions-${stamp()}.csv`, transactionsToCSV(data.transactions, data.accounts), 'text/csv')}>
            CSV export
          </button>
        </div>
        <p className="mt-2 text-[11px] text-muted">Plain JSON / CSV exports are readable by anyone who gets the file — keep them private.</p>
      </Card>

      <Card title="2 · Optional: private GitHub Gist sync (ciphertext only)">
        <p className="mb-3 text-sm text-muted">
          Create a GitHub <strong>personal access token (classic) with ONLY the “gist” scope</strong>. The database snapshot is encrypted with your passphrase <em>before</em> it is sent, so GitHub only ever stores ciphertext. The token stays in this browser’s local storage.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="GitHub token (gist scope)">
            <input className="input" type="password" autoComplete="off" value={gist.token} onChange={(e) => updateGist({ token: e.target.value.trim() })} placeholder="ghp_…" />
          </Field>
          <Field label="Private Gist ID" hint="Leave empty and press “Create private gist” to make one.">
            <input className="input" value={gist.gistId} onChange={(e) => updateGist({ gistId: e.target.value.trim() })} placeholder="32-character id" />
          </Field>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button className="btn" disabled={!!busy || !gist.token} onClick={() => gistAction('create')}>
            {busy === 'create' ? 'Creating…' : 'Create private gist'}
          </button>
          <button className="btn btn-primary" disabled={!!busy || !gist.gistId} onClick={() => gistAction('push')}>
            {busy === 'push' ? 'Syncing…' : 'Push sync'}
          </button>
          <button className="btn" disabled={!!busy || !gist.gistId} onClick={() => gistAction('pull')}>
            {busy === 'pull' ? 'Pulling…' : 'Pull & merge'}
          </button>
          <span className="text-xs text-muted">{gist.lastSynced ? `Last synced ${new Date(gist.lastSynced).toLocaleString('en-IN')}` : 'Never synced'}</span>
        </div>
        <p className="mt-2 text-[11px] text-muted">“Push sync” first pulls &amp; merges what is already in the gist (so another device’s changes are never overwritten) and then uploads the merged snapshot.</p>
      </Card>

      <Card title="Auto-categorisation rules">
        <p className="mb-3 text-sm text-muted">The first matching rule wins. Your own rules run before the built-in ones. Tick “regex” for patterns like <code>^UPI.*swiggy</code>.</p>
        <div className="grid gap-2 sm:grid-cols-[1fr_auto_200px_auto]">
          <input className="input" placeholder="text or regex to match" value={newRule.pattern} onChange={(e) => setNewRule({ ...newRule, pattern: e.target.value })} aria-label="Rule pattern" />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={newRule.isRegex} onChange={(e) => setNewRule({ ...newRule, isRegex: e.target.checked })} /> regex
          </label>
          <select className="input" value={newRule.category} onChange={(e) => setNewRule({ ...newRule, category: e.target.value })} aria-label="Rule category">
            {ALL_CATEGORIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <button className="btn btn-primary" onClick={addRule}>
            Add rule
          </button>
        </div>
        <input className="input mt-3" placeholder="Search rules…" value={ruleSearch} onChange={(e) => setRuleSearch(e.target.value)} aria-label="Search rules" />
        <div className="mt-3 max-h-80 divide-y divide-line overflow-y-auto rounded-xl border border-line">
          {rules.slice(0, ruleLimit).map((r) => (
            <div key={r.id} className="flex items-center gap-2 px-3 py-1.5 text-sm">
              <code className="min-w-0 flex-1 truncate">
                {r.isRegex ? '/' : ''}
                {r.pattern}
                {r.isRegex ? '/i' : ''}
              </code>
              <select className="input !min-h-[30px] !w-44 !py-0.5 text-xs" value={r.category} onChange={(e) => saveRow('rules', { ...r, category: e.target.value })} aria-label="Rule category">
                {ALL_CATEGORIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
              <button className="btn btn-sm btn-danger" aria-label={`Delete rule ${r.pattern}`} onClick={() => removeRow('rules', r.id)}>
                ✕
              </button>
            </div>
          ))}
          {rules.length === 0 && <p className="p-3 text-sm text-muted">No rules match.</p>}
        </div>
        {rules.length > ruleLimit && (
          <button className="btn btn-sm mt-2" onClick={() => setRuleLimit((l) => l + 40)}>
            Show more ({rules.length - ruleLimit})
          </button>
        )}
      </Card>

      <Card title="Data">
        <div className="flex flex-wrap gap-2">
          <button
            className="btn"
            onClick={async () => {
              await loadSampleData();
              toast('Realistic Indian sample dataset loaded');
            }}
          >
            Load realistic Indian sample dataset
          </button>
          <button
            className="btn"
            onClick={async () => {
              const n = await removeSampleData();
              toast(n ? `Removed ${n} sample rows` : 'No sample data found');
            }}
          >
            Remove sample data only
          </button>
          <button className="btn btn-danger" onClick={wipe}>
            Wipe all data…
          </button>
        </div>
        <p className="mt-2 text-[11px] text-muted">
          {data.transactions.length} transactions · {data.accounts.length} accounts · {data.holdings.length} holdings stored in this browser’s IndexedDB.
        </p>
      </Card>

      <details className="card">
        <summary className="cursor-pointer text-sm font-semibold">Optional: external LLM for questions the built-in assistant cannot answer (off by default)</summary>
        <div className="mt-3 space-y-3">
          <p className="rounded-xl border border-warn/50 bg-warn/10 p-3 text-sm text-warn">
            <strong>Privacy warning:</strong> when enabled and you press “Ask my external LLM”, your question plus a <em>monthly summary</em> (income, spend and top-5 category totals for 6 months — no merchants, no individual transactions) is sent to the endpoint below, and your API key is stored in this browser. Most providers charge for usage. Leave this off to stay 100% offline and free.
          </p>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={settings.llm.enabled} onChange={(e) => update({ llm: { ...settings.llm, enabled: e.target.checked } })} />
            Enable external LLM hook
          </label>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Chat-completions endpoint (OpenAI-compatible)">
              <input className="input" value={settings.llm.endpoint} onChange={(e) => update({ llm: { ...settings.llm, endpoint: e.target.value } })} />
            </Field>
            <Field label="Model">
              <input className="input" value={settings.llm.model} onChange={(e) => update({ llm: { ...settings.llm, model: e.target.value } })} />
            </Field>
            <Field label="API key">
              <input className="input" type="password" autoComplete="off" value={settings.llm.apiKey} onChange={(e) => update({ llm: { ...settings.llm, apiKey: e.target.value } })} />
            </Field>
          </div>
        </div>
      </details>

      <Card title="Install on your phone or laptop">
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
          <li>
            <strong className="text-fg">Android (Chrome):</strong> menu ⋮ → “Install app” / “Add to Home screen”.
          </li>
          <li>
            <strong className="text-fg">iPhone / iPad (Safari):</strong> Share → “Add to Home Screen”.
          </li>
          <li>
            <strong className="text-fg">Windows / Mac (Chrome or Edge):</strong> install icon in the address bar → Install.
          </li>
          <li>After the first load the app works fully offline. Each device keeps its own data until you sync.</li>
        </ul>
      </Card>
    </div>
  );
}
