import { useEffect, useMemo, useState } from 'react';
import { Empty, PageHeader, confirmAction } from '../components/ui';
import { formatDate } from '../lib/dates';
import { removeRows, saveRows } from '../lib/db';
import { ALL_CATEGORIES, categorize } from '../lib/merchants';
import { filterTransactions, sortByDateDesc, type TxFilter } from '../lib/metrics';
import { useApp } from '../lib/store';
import { downloadText, stamp, transactionsToCSV } from '../lib/sync';
import { PAY_MODES, type Transaction } from '../lib/types';

const PAGE = 150;

function filterFromParams(p: URLSearchParams): TxFilter & { hideTransfers: boolean } {
  return {
    from: p.get('from') ?? '',
    to: p.get('to') ?? '',
    category: p.get('category') ?? '',
    merchant: p.get('merchant') ?? '',
    mode: p.get('mode') ?? '',
    accountId: p.get('accountId') ?? '',
    q: p.get('q') ?? '',
    kind: (p.get('kind') as 'spend' | 'income' | null) ?? undefined,
    hideTransfers: p.get('hideTransfers') === '1',
  };
}

export function Transactions({ params, onEdit, onAdd }: { params: URLSearchParams; onEdit: (t: Transaction) => void; onAdd: () => void }) {
  const { data, money, toast } = useApp();
  const [f, setF] = useState(() => filterFromParams(params));
  const [limit, setLimit] = useState(PAGE);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkCat, setBulkCat] = useState('');

  // links from the dashboard / agent change the URL -> reset filters
  const paramString = params.toString();
  useEffect(() => {
    setF(filterFromParams(new URLSearchParams(paramString)));
    setLimit(PAGE);
    setSelected(new Set());
  }, [paramString]);

  const accName = useMemo(() => new Map(data.accounts.map((a) => [a.id, a.name])), [data.accounts]);
  const rows = useMemo(() => sortByDateDesc(filterTransactions(data.transactions, f)), [data.transactions, f]);
  const shown = rows.slice(0, limit);

  const totals = useMemo(() => {
    let inn = 0;
    let out = 0;
    for (const t of rows) {
      if (t.isTransfer) continue;
      if (t.amountPaise > 0) inn += t.amountPaise;
      else out += -t.amountPaise;
    }
    return { inn, out };
  }, [rows]);

  const set = (patch: Partial<typeof f>) => {
    setF((prev) => ({ ...prev, ...patch }));
    setLimit(PAGE);
  };
  const activeFilters = Object.entries(f).filter(([k, v]) => v && k !== 'hideTransfers').length + (f.hideTransfers ? 1 : 0);

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  async function applyBulkCategory() {
    if (!bulkCat || selected.size === 0) return;
    const chosen = data.transactions.filter((t) => selected.has(t.id));
    await saveRows('transactions', chosen.map((t) => ({ ...t, category: bulkCat, splits: undefined })));
    toast(`Updated ${chosen.length} transactions`);
    setSelected(new Set());
  }

  async function bulkDelete() {
    if (selected.size === 0 || !confirmAction(`Delete ${selected.size} selected transactions?`)) return;
    await removeRows('transactions', [...selected]);
    toast(`Deleted ${selected.size} transactions`);
    setSelected(new Set());
  }

  async function recategorize() {
    const targets = rows.filter((t) => t.category === 'Uncategorized' || t.category === 'Other Income');
    if (targets.length === 0) return toast('Nothing to re-categorise in this view.');
    const changed = targets
      .map((t) => ({ t, c: categorize(t.description, t.merchant, t.amountPaise > 0, data.rules) }))
      .filter(({ t, c }) => c !== t.category && c !== 'Uncategorized');
    if (changed.length === 0) return toast('No rule matches the uncategorised transactions.');
    await saveRows('transactions', changed.map(({ t, c }) => ({ ...t, category: c })));
    toast(`Applied your rules to ${changed.length} transactions`);
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Transactions" subtitle={`${rows.length} matching · in ${money(totals.inn, { decimals: false })} · out ${money(totals.out, { decimals: false })}`}>
        <button className="btn" onClick={recategorize}>
          Apply rules
        </button>
        <button className="btn" onClick={() => downloadText(`transactions-${stamp()}.csv`, transactionsToCSV(rows, data.accounts), 'text/csv')}>
          Export CSV
        </button>
        <button className="btn btn-primary" onClick={onAdd}>
          + Add
        </button>
      </PageHeader>

      <div className="card grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <input className="input sm:col-span-2" placeholder="Search merchant, note, tag…" value={f.q ?? ''} onChange={(e) => set({ q: e.target.value })} aria-label="Search" />
        <select className="input" value={f.category ?? ''} onChange={(e) => set({ category: e.target.value })} aria-label="Category">
          <option value="">All categories</option>
          {ALL_CATEGORIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <select className="input" value={f.accountId ?? ''} onChange={(e) => set({ accountId: e.target.value })} aria-label="Account">
          <option value="">All accounts</option>
          {data.accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <select className="input" value={f.mode ?? ''} onChange={(e) => set({ mode: e.target.value })} aria-label="Payment mode">
          <option value="">All payment modes</option>
          {PAY_MODES.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        <select className="input" value={f.kind ?? ''} onChange={(e) => set({ kind: (e.target.value || undefined) as 'spend' | 'income' | undefined })} aria-label="Type">
          <option value="">Money in &amp; out</option>
          <option value="spend">Money out only</option>
          <option value="income">Money in only</option>
        </select>
        <input className="input" type="date" value={f.from ?? ''} onChange={(e) => set({ from: e.target.value })} aria-label="From date" />
        <input className="input" type="date" value={f.to ?? ''} onChange={(e) => set({ to: e.target.value })} aria-label="To date" />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={f.hideTransfers} onChange={(e) => set({ hideTransfers: e.target.checked })} />
          Hide own-account transfers
        </label>
        {f.merchant && (
          <span className="chip self-center">
            Merchant: {f.merchant}
            <button className="ml-2" onClick={() => set({ merchant: '' })} aria-label="Clear merchant filter">
              ✕
            </button>
          </span>
        )}
        {activeFilters > 0 && (
          <button className="btn btn-sm self-center" onClick={() => setF({ from: '', to: '', category: '', merchant: '', mode: '', accountId: '', q: '', kind: undefined, hideTransfers: false })}>
            Clear filters
          </button>
        )}
      </div>

      {selected.size > 0 && (
        <div className="card flex flex-wrap items-center gap-2 !p-3">
          <span className="text-sm">{selected.size} selected</span>
          <select className="input !w-auto" value={bulkCat} onChange={(e) => setBulkCat(e.target.value)} aria-label="Set category">
            <option value="">Set category…</option>
            {ALL_CATEGORIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <button className="btn btn-primary btn-sm" onClick={applyBulkCategory} disabled={!bulkCat}>
            Apply
          </button>
          <button className="btn btn-danger btn-sm" onClick={bulkDelete}>
            Delete
          </button>
          <button className="btn btn-sm" onClick={() => setSelected(new Set())}>
            Clear
          </button>
        </div>
      )}

      {rows.length === 0 ? (
        <Empty title="No transactions match">Change the filters, add a transaction, or import a statement.</Empty>
      ) : (
        <div className="card overflow-hidden !p-0">
          <ul className="divide-y divide-line">
            {shown.map((t) => (
              <li key={t.id} className="flex items-center gap-3 px-3 py-2.5 hover:bg-surface2">
                <input type="checkbox" checked={selected.has(t.id)} onChange={() => toggle(t.id)} aria-label={`Select ${t.merchant}`} />
                <button className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left" onClick={() => onEdit(t)}>
                  <span className="min-w-0">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium">{t.merchant}</span>
                      {t.isTransfer && <span className="chip">Transfer</span>}
                      {t.isRefund && <span className="chip text-good">Refund</span>}
                      {t.splits && t.splits.length > 0 && <span className="chip">Split</span>}
                    </span>
                    <span className="block truncate text-[11px] text-muted">
                      {formatDate(t.date)} · {t.category} · {t.mode} · {accName.get(t.accountId) ?? '—'}
                      {t.tags.length > 0 ? ` · #${t.tags.join(' #')}` : ''}
                    </span>
                  </span>
                  <span className={`num shrink-0 text-sm font-medium ${t.amountPaise < 0 ? '' : 'text-good'}`}>{money(t.amountPaise)}</span>
                </button>
              </li>
            ))}
          </ul>
          {rows.length > shown.length && (
            <div className="border-t border-line p-3 text-center">
              <button className="btn" onClick={() => setLimit((l) => l + PAGE)}>
                Show {Math.min(PAGE, rows.length - shown.length)} more ({rows.length - shown.length} left)
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
