import { useMemo, useState } from 'react';
import { Card, Empty, Field, PageHeader } from '../components/ui';
import { parseCSV } from '../lib/csv';
import { formatDate } from '../lib/dates';
import { saveRows } from '../lib/db';
import {
  autoMap,
  deletePreset,
  detectHeaderRow,
  draftsFromCsv,
  draftsFromParsed,
  draftsToTransactions,
  emptyMap,
  loadPresets,
  savePreset,
  type ColumnMap,
  type DraftRow,
} from '../lib/importer';
import { ALL_CATEGORIES } from '../lib/merchants';
import { extractPdfLines, PdfPasswordError } from '../lib/pdf';
import { parseStatementLines } from '../lib/statement';
import { navigate, useApp } from '../lib/store';

const FIELDS: { key: keyof ColumnMap; label: string; hint?: string }[] = [
  { key: 'date', label: 'Date' },
  { key: 'desc', label: 'Description / Narration' },
  { key: 'debit', label: 'Debit / Withdrawal' },
  { key: 'credit', label: 'Credit / Deposit' },
  { key: 'amount', label: 'Amount (single column)', hint: 'Use this when debit & credit are one column' },
  { key: 'drcr', label: 'Dr / Cr marker' },
  { key: 'balance', label: 'Balance' },
  { key: 'ref', label: 'Ref No / Cheque No' },
];

const REVIEW_PAGE = 250;

export function Import() {
  const { data, money, toast } = useApp();
  const accounts = data.accounts;
  const [accountId, setAccountId] = useState('');
  const [source, setSource] = useState<'csv' | 'pdf'>('csv');
  const [invert, setInvert] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // CSV state
  const [rows, setRows] = useState<string[][]>([]);
  const [headerRow, setHeaderRow] = useState(0);
  const [map, setMap] = useState<ColumnMap>(emptyMap());
  const [presets, setPresets] = useState(loadPresets());
  const [presetName, setPresetName] = useState('');

  // PDF state
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfPassword, setPdfPassword] = useState('');
  const [needsPassword, setNeedsPassword] = useState(false);
  const [pdfLines, setPdfLines] = useState<string[]>([]);

  // review state
  const [drafts, setDrafts] = useState<DraftRow[] | null>(null);
  const [showDup, setShowDup] = useState(false);
  const [limit, setLimit] = useState(REVIEW_PAGE);

  const activeAccountId = accountId || accounts[0]?.id || '';
  const account = accounts.find((a) => a.id === activeAccountId);
  const isCard = account?.type === 'credit_card';
  const header = rows[headerRow] ?? [];
  const body = rows.slice(headerRow + 1);

  const existing = useMemo(() => new Set(data.transactions.map((t) => t.hash)), [data.transactions]);
  const draftOpts = () => ({ accountId: activeAccountId, accountIsCard: !!isCard, rules: data.rules, existing, invertSign: invert });

  function reset() {
    setRows([]);
    setDrafts(null);
    setPdfFile(null);
    setPdfLines([]);
    setNeedsPassword(false);
    setPdfPassword('');
    setError('');
    setLimit(REVIEW_PAGE);
  }

  async function onCsvFile(file: File) {
    reset();
    try {
      const text = await file.text();
      const parsed = parseCSV(text);
      if (parsed.length < 2) throw new Error('This file looks empty.');
      const h = detectHeaderRow(parsed);
      setRows(parsed);
      setHeaderRow(h);
      setMap(autoMap(parsed[h]));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read the CSV file.');
    }
  }

  function buildFromCsv() {
    if (!activeAccountId) return setError('Choose the account these transactions belong to.');
    if (map.date < 0) return setError('Map the Date column.');
    if (map.debit < 0 && map.credit < 0 && map.amount < 0) return setError('Map either Debit/Credit columns or a single Amount column.');
    setError('');
    setDrafts(draftsFromCsv(body, map, draftOpts()));
    setLimit(REVIEW_PAGE);
  }

  async function readPdf() {
    if (!pdfFile) return;
    if (!activeAccountId) return setError('Choose the account these transactions belong to.');
    setBusy(true);
    setError('');
    try {
      const lines = await extractPdfLines(await pdfFile.arrayBuffer(), pdfPassword);
      setNeedsPassword(false);
      setPdfLines(lines);
      const parsed = parseStatementLines(lines, { isCreditCard: !!isCard });
      if (parsed.length === 0) setError('I could not recognise any transaction rows in this PDF. Try the bank’s CSV/Excel export instead, or check the raw text below.');
      setDrafts(draftsFromParsed(parsed, draftOpts()));
      setLimit(REVIEW_PAGE);
    } catch (e) {
      if (e instanceof PdfPasswordError) {
        setNeedsPassword(true);
        setError(e.message + ' Enter the password below (banks often use your date of birth or customer ID).');
      } else setError(e instanceof Error ? e.message : 'Could not read the PDF.');
    } finally {
      setBusy(false);
    }
  }

  const update = (key: string, patch: Partial<DraftRow>) => setDrafts((d) => d && d.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const visible = (drafts ?? []).filter((d) => showDup || !d.duplicate);
  const included = (drafts ?? []).filter((d) => d.include && !d.error);
  const dupCount = (drafts ?? []).filter((d) => d.duplicate).length;
  const errCount = (drafts ?? []).filter((d) => d.error).length;

  async function commit() {
    if (!drafts) return;
    const txs = draftsToTransactions(drafts, activeAccountId);
    if (txs.length === 0) return toast('Nothing to import', 'error');
    await saveRows('transactions', txs);
    toast(`Imported ${txs.length} transactions`);
    reset();
    navigate('transactions');
  }

  function applyPreset(name: string) {
    const p = presets.find((x) => x.name === name);
    if (p) {
      setMap(p.map);
      setInvert(p.invertSign);
    }
  }

  if (accounts.length === 0) {
    return (
      <div className="space-y-4">
        <PageHeader title="Import statements" />
        <Empty title="Add an account first">
          Imported transactions are recorded against an account.{' '}
          <button className="underline" onClick={() => navigate('accounts')}>
            Add one now
          </button>
          .
        </Empty>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Import statements" subtitle="Bank CSV or PDF. Files are read on this device only; nothing is uploaded." />

      <Card>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Import into account">
            <select className="input" value={activeAccountId} onChange={(e) => setAccountId(e.target.value)}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="File type">
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface2 p-1">
              {(['csv', 'pdf'] as const).map((s) => (
                <button
                  key={s}
                  className={`rounded-lg px-2 py-2 text-sm font-medium ${source === s ? 'bg-accent text-accent-fg' : 'text-muted'}`}
                  onClick={() => {
                    setSource(s);
                    reset();
                  }}
                >
                  {s.toUpperCase()}
                </button>
              ))}
            </div>
          </Field>
          <label className="flex items-end gap-2 pb-2 text-sm">
            <input type="checkbox" checked={invert} onChange={(e) => setInvert(e.target.checked)} />
            Flip signs (card CSVs that list purchases as +)
          </label>
        </div>
      </Card>

      {!drafts && source === 'csv' && (
        <Card title="1 · Choose your bank's CSV statement">
          <input className="input" type="file" accept=".csv,text/csv,text/plain" onChange={(e) => e.target.files?.[0] && onCsvFile(e.target.files[0])} aria-label="CSV file" />
          {rows.length > 0 && (
            <div className="mt-4 space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Header row">
                  <select
                    className="input"
                    value={headerRow}
                    onChange={(e) => {
                      const h = Number(e.target.value);
                      setHeaderRow(h);
                      setMap(autoMap(rows[h]));
                    }}
                  >
                    {rows.slice(0, 20).map((r, i) => (
                      <option key={i} value={i}>
                        Row {i + 1}: {r.slice(0, 3).join(' | ').slice(0, 40)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Saved bank preset">
                  <select className="input" value="" onChange={(e) => applyPreset(e.target.value)}>
                    <option value="">{presets.length ? 'Load a preset…' : 'No presets yet'}</option>
                    {presets.map((p) => (
                      <option key={p.name}>{p.name}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Save mapping as preset">
                  <div className="flex gap-2">
                    <input className="input" placeholder="HDFC savings" value={presetName} onChange={(e) => setPresetName(e.target.value)} />
                    <button
                      className="btn"
                      disabled={!presetName.trim()}
                      onClick={() => {
                        savePreset({ name: presetName.trim(), map, invertSign: invert });
                        setPresets(loadPresets());
                        toast('Preset saved');
                      }}
                    >
                      Save
                    </button>
                  </div>
                </Field>
              </div>
              {presets.length > 0 && (
                <div className="flex flex-wrap gap-2 text-xs">
                  {presets.map((p) => (
                    <span key={p.name} className="chip">
                      {p.name}
                      <button
                        className="ml-2"
                        aria-label={`Delete preset ${p.name}`}
                        onClick={() => {
                          deletePreset(p.name);
                          setPresets(loadPresets());
                        }}
                      >
                        ✕
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {FIELDS.map((f) => (
                  <Field key={f.key} label={f.label} hint={f.hint}>
                    <select className="input" value={map[f.key]} onChange={(e) => setMap({ ...map, [f.key]: Number(e.target.value) })}>
                      <option value={-1}>— not in file —</option>
                      {header.map((h, i) => (
                        <option key={i} value={i}>
                          {h || `Column ${i + 1}`}
                        </option>
                      ))}
                    </select>
                  </Field>
                ))}
              </div>

              <div>
                <div className="label">Preview (first 10 rows)</div>
                <div className="overflow-x-auto rounded-xl border border-line">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-line">
                        {header.map((h, i) => (
                          <th key={i} className="th whitespace-nowrap">
                            {h || `Col ${i + 1}`}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {body.slice(0, 10).map((r, i) => (
                        <tr key={i} className="border-b border-line/60 last:border-0">
                          {header.map((_, c) => (
                            <td key={c} className="px-3 py-1.5 whitespace-nowrap">
                              {r[c] ?? ''}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-1 text-[11px] text-muted">{body.length} data rows found.</p>
              </div>
              <button className="btn btn-primary" onClick={buildFromCsv}>
                2 · Review transactions →
              </button>
            </div>
          )}
        </Card>
      )}

      {!drafts && source === 'pdf' && (
        <Card title="1 · Choose a PDF statement (bank, credit card or UPI)">
          <input
            className="input"
            type="file"
            accept="application/pdf,.pdf"
            onChange={(e) => {
              reset();
              setPdfFile(e.target.files?.[0] ?? null);
            }}
            aria-label="PDF file"
          />
          {needsPassword && (
            <div className="mt-3 max-w-xs">
              <Field label="PDF password">
                <input className="input" type="password" value={pdfPassword} onChange={(e) => setPdfPassword(e.target.value)} autoComplete="off" />
              </Field>
            </div>
          )}
          <div className="mt-3 flex items-center gap-3">
            <button className="btn btn-primary" disabled={!pdfFile || busy} onClick={readPdf}>
              {busy ? 'Reading PDF…' : 'Read statement →'}
            </button>
            <p className="text-[11px] text-muted">
              Parsing is heuristic, so you always get a review table to fix rows before anything is saved.
              {isCard ? ' Credit-card mode: amounts marked “Cr” are payments/refunds; everything else is a purchase.' : ''}
            </p>
          </div>
        </Card>
      )}

      {error && (
        <p className="rounded-xl border border-bad/50 bg-bad/10 p-3 text-sm text-bad" role="alert">
          {error}
        </p>
      )}

      {drafts && (
        <Card
          title="Review & fix before importing"
          action={
            <button className="btn btn-sm" onClick={reset}>
              ← Start over
            </button>
          }
        >
          <div className="mb-3 flex flex-wrap items-center gap-3 text-sm">
            <span>
              <strong>{included.length}</strong> will be imported
            </span>
            {dupCount > 0 && (
              <span className="chip">
                {dupCount} duplicate{dupCount === 1 ? '' : 's'} skipped
              </span>
            )}
            {errCount > 0 && <span className="chip text-warn">{errCount} unreadable</span>}
            <label className="flex items-center gap-2 text-xs text-muted">
              <input type="checkbox" checked={showDup} onChange={(e) => setShowDup(e.target.checked)} />
              show duplicates
            </label>
            <button className="btn btn-sm" onClick={() => setDrafts(drafts.map((d) => ({ ...d, include: !d.error && !d.duplicate })))}>
              Select all
            </button>
            <button className="btn btn-sm" onClick={() => setDrafts(drafts.map((d) => ({ ...d, include: false })))}>
              Select none
            </button>
          </div>

          {visible.length === 0 ? (
            <Empty title="Nothing to review">Every row was a duplicate or unreadable.</Empty>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-line">
              <table className="w-full min-w-[760px] text-sm">
                <thead>
                  <tr className="border-b border-line">
                    <th className="th w-8" />
                    <th className="th">Date</th>
                    <th className="th">Description</th>
                    <th className="th">Category</th>
                    <th className="th text-right">Amount</th>
                    <th className="th text-center">Transfer</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.slice(0, limit).map((d) => (
                    <tr key={d.key} className={`border-b border-line/60 last:border-0 ${d.include ? '' : 'opacity-50'}`}>
                      <td className="td">
                        <input type="checkbox" checked={d.include} disabled={!!d.error} onChange={(e) => update(d.key, { include: e.target.checked })} aria-label="Include row" />
                      </td>
                      <td className="td whitespace-nowrap">{d.date ? formatDate(d.date) : '—'}</td>
                      <td className="td max-w-[280px]">
                        <div className="truncate" title={d.description}>
                          {d.merchant}
                        </div>
                        <div className="truncate text-[11px] text-muted" title={d.description}>
                          {d.description}
                          {d.duplicate && <span className="ml-1 text-warn">· duplicate</span>}
                          {d.error && <span className="ml-1 text-bad">· {d.error}</span>}
                        </div>
                      </td>
                      <td className="td">
                        <select className="input !min-h-[32px] !py-1 text-xs" value={d.category} onChange={(e) => update(d.key, { category: e.target.value })} aria-label="Category">
                          {ALL_CATEGORIES.map((c) => (
                            <option key={c}>{c}</option>
                          ))}
                        </select>
                      </td>
                      <td className={`td num whitespace-nowrap text-right ${d.amountPaise < 0 ? '' : 'text-good'}`}>{d.error ? '—' : money(d.amountPaise)}</td>
                      <td className="td text-center">
                        <input type="checkbox" checked={d.isTransfer} onChange={(e) => update(d.key, { isTransfer: e.target.checked })} aria-label="Own-account transfer" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {visible.length > limit && (
            <div className="mt-3 text-center">
              <button className="btn" onClick={() => setLimit((l) => l + REVIEW_PAGE)}>
                Show more ({visible.length - limit} left)
              </button>
            </div>
          )}
          <div className="mt-4 flex justify-end gap-2">
            <button className="btn" onClick={reset}>
              Cancel
            </button>
            <button className="btn btn-primary" disabled={included.length === 0} onClick={commit}>
              Import {included.length} transactions
            </button>
          </div>
        </Card>
      )}

      {pdfLines.length > 0 && drafts && (
        <details className="card text-xs">
          <summary className="cursor-pointer text-sm font-medium">Show the raw text extracted from the PDF ({pdfLines.length} lines)</summary>
          <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap text-muted">{pdfLines.join('\n')}</pre>
        </details>
      )}
    </div>
  );
}
