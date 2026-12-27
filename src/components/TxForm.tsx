import { useEffect, useMemo, useState } from 'react';
import { newId, removeRow, saveRow, saveRows } from '../lib/db';
import { hashForNew } from '../lib/hash';
import { ALL_CATEGORIES, categorize, normalizeMerchant } from '../lib/merchants';
import { paiseToInput, parseAmountToPaise } from '../lib/money';
import { useApp } from '../lib/store';
import { PAY_MODES, type PayMode, type Split, type Transaction } from '../lib/types';
import { formatDate } from '../lib/dates';
import { Field, Modal, confirmAction } from './ui';

export type TxDraft = Partial<Transaction> & { amountPaise?: number };
type Kind = 'expense' | 'income' | 'transfer';

interface Props {
  open: boolean;
  onClose: () => void;
  /** existing transaction (has id) to edit, or a pre-filled draft for a new one */
  initial?: TxDraft | null;
}

export function TxForm({ open, onClose, initial }: Props) {
  const { data, today, toast, money } = useApp();
  const editing = !!initial?.id;
  const accounts = data.accounts;

  const [kind, setKind] = useState<Kind>('expense');
  const [date, setDate] = useState(today);
  const [amount, setAmount] = useState('');
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [merchant, setMerchant] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Uncategorized');
  const [catTouched, setCatTouched] = useState(false);
  const [mode, setMode] = useState<PayMode>('UPI');
  const [tags, setTags] = useState('');
  const [refNo, setRefNo] = useState('');
  const [isRefund, setIsRefund] = useState(false);
  const [isTransfer, setIsTransfer] = useState(false);
  const [note, setNote] = useState('');
  const [splitOn, setSplitOn] = useState(false);
  const [splits, setSplits] = useState<{ category: string; amount: string }[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    const i = initial ?? {};
    const amt = i.amountPaise ?? 0;
    setKind(amt > 0 ? 'income' : 'expense');
    setDate(i.date ?? today);
    setAmount(amt ? paiseToInput(Math.abs(amt)) : '');
    setAccountId(i.accountId ?? accounts[0]?.id ?? '');
    setToAccountId(accounts[1]?.id ?? '');
    setMerchant(i.merchant ?? '');
    setDescription(i.description ?? '');
    setCategory(i.category ?? 'Uncategorized');
    setCatTouched(!!i.category && i.category !== 'Uncategorized');
    setMode(i.mode ?? 'UPI');
    setTags((i.tags ?? []).join(' '));
    setRefNo(i.refNo ?? '');
    setIsRefund(!!i.isRefund);
    setIsTransfer(!!i.isTransfer);
    setNote(i.note ?? '');
    setSplitOn(!!i.splits?.length);
    setSplits((i.splits ?? []).map((s) => ({ category: s.category, amount: paiseToInput(s.amountPaise) })));
    setError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initial]);

  // auto-suggest a category from the auto-categorisation rules until the user picks one
  useEffect(() => {
    if (catTouched || kind === 'transfer') return;
    const text = `${merchant} ${description}`.trim();
    if (!text) return;
    setCategory(categorize(description, merchant || normalizeMerchant(description), kind === 'income', data.rules));
  }, [merchant, description, kind, catTouched, data.rules]);

  const absPaise = useMemo(() => {
    const p = parseAmountToPaise(amount);
    return p === null ? null : Math.abs(p);
  }, [amount]);

  const splitTotal = useMemo(() => splits.reduce((s, r) => s + (parseAmountToPaise(r.amount) ?? 0), 0), [splits]);

  async function save() {
    setError('');
    if (!absPaise || absPaise <= 0) return setError('Enter an amount greater than zero.');
    if (!accountId) return setError('Add an account first (Accounts tab).');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setError('Pick a valid date.');

    const live = data.transactions.filter((t) => t.id !== initial?.id);
    const existing = new Set(live.map((t) => t.hash));
    const accName = (id: string) => accounts.find((a) => a.id === id)?.name ?? 'account';

    if (kind === 'transfer' && !editing) {
      if (!toAccountId || toAccountId === accountId) return setError('Choose two different accounts for a transfer.');
      const base = { date, mode: 'NetBanking' as PayMode, tags: [], isRefund: false, isTransfer: true, refNo: refNo.trim(), category: 'Uncategorized', note: note || undefined };
      const out = { ...base, id: newId(), amountPaise: -absPaise, accountId, merchant: `Transfer to ${accName(toAccountId)}`, description: description || `Transfer to ${accName(toAccountId)}` };
      const inn = { ...base, id: newId(), amountPaise: absPaise, accountId: toAccountId, merchant: `Transfer from ${accName(accountId)}`, description: description || `Transfer from ${accName(accountId)}` };
      const rows = [out, inn].map((r) => ({ ...r, hash: hashForNew(r, existing) }));
      await saveRows('transactions', rows);
      toast('Transfer saved (excluded from income/expense)');
      onClose();
      return;
    }

    const signed = kind === 'income' ? absPaise : -absPaise;
    let splitRows: Split[] | undefined;
    if (splitOn && kind === 'expense') {
      splitRows = splits.map((s) => ({ category: s.category, amountPaise: parseAmountToPaise(s.amount) ?? 0 })).filter((s) => s.amountPaise > 0);
      const t = splitRows.reduce((s, r) => s + r.amountPaise, 0);
      if (splitRows.length < 2) return setError('A split needs at least two categories.');
      if (t !== absPaise) return setError(`Split amounts add up to ${money(t)} but the total is ${money(absPaise)}.`);
    }

    const finalMerchant = merchant.trim() || normalizeMerchant(description);
    const row = {
      id: initial?.id ?? newId(),
      date,
      amountPaise: signed,
      accountId,
      merchant: finalMerchant,
      description: description.trim() || finalMerchant,
      category: splitRows ? splitRows[0].category : category,
      mode,
      tags: tags.split(/[\s,]+/).map((t) => t.replace(/^#/, '')).filter(Boolean),
      isTransfer: isTransfer,
      isRefund: kind === 'income' && isRefund,
      refNo: refNo.trim(),
      splits: splitRows,
      note: note.trim() || undefined,
    };
    const hash = hashForNew({ date, amountPaise: signed, merchant: finalMerchant, accountId, refNo: row.refNo }, existing);
    await saveRow('transactions', { ...row, hash });
    toast(editing ? 'Transaction updated' : 'Transaction added');
    onClose();
  }

  async function remove() {
    if (!initial?.id || !confirmAction('Delete this transaction?')) return;
    await removeRow('transactions', initial.id);
    toast('Transaction deleted');
    onClose();
  }

  const tabs: { id: Kind; label: string }[] = editing
    ? [
        { id: 'expense', label: 'Expense' },
        { id: 'income', label: 'Income / credit' },
      ]
    : [
        { id: 'expense', label: 'Expense' },
        { id: 'income', label: 'Income' },
        { id: 'transfer', label: 'Transfer' },
      ];

  return (
    <Modal open={open} onClose={onClose} title={editing ? 'Edit transaction' : 'Add transaction'}>
      <div className="space-y-3">
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-surface2 p-1" role="tablist">
          {tabs.map((t) => (
            <button key={t.id} role="tab" aria-selected={kind === t.id} onClick={() => setKind(t.id)} className={`rounded-lg px-2 py-2 text-sm font-medium ${kind === t.id ? 'bg-accent text-accent-fg' : 'text-muted'}`}>
              {t.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount (₹)">
            <input className="input num" inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
          </Field>
          <Field label={`Date (${formatDate(date)})`}>
            <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>

        <div className={kind === 'transfer' ? 'grid grid-cols-2 gap-3' : ''}>
          <Field label={kind === 'transfer' ? 'From account' : 'Account'}>
            <select className="input" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              {accounts.length === 0 && <option value="">No accounts yet</option>}
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>
          {kind === 'transfer' && (
            <Field label="To account">
              <select className="input" value={toAccountId} onChange={(e) => setToAccountId(e.target.value)}>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </div>

        {kind !== 'transfer' && (
          <>
            <Field label="Merchant / payee">
              <input className="input" placeholder="Zomato, Rent, Salary…" value={merchant} onChange={(e) => setMerchant(e.target.value)} />
            </Field>
            <Field label="Description">
              <input className="input" placeholder="What was it for?" value={description} onChange={(e) => setDescription(e.target.value)} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Category">
                <select
                  className="input"
                  value={category}
                  onChange={(e) => {
                    setCategory(e.target.value);
                    setCatTouched(true);
                  }}
                >
                  {ALL_CATEGORIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </Field>
              <Field label="Payment mode">
                <select className="input" value={mode} onChange={(e) => setMode(e.target.value as PayMode)}>
                  {PAY_MODES.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Tags" hint="space separated">
                <input className="input" placeholder="trip office" value={tags} onChange={(e) => setTags(e.target.value)} />
              </Field>
              <Field label="Reference no.">
                <input className="input" value={refNo} onChange={(e) => setRefNo(e.target.value)} />
              </Field>
            </div>
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={isTransfer} onChange={(e) => setIsTransfer(e.target.checked)} />
                Own-account transfer
              </label>
              {kind === 'income' && (
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={isRefund} onChange={(e) => setIsRefund(e.target.checked)} />
                  Refund / cashback
                </label>
              )}
              {kind === 'expense' && (
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={splitOn}
                    onChange={(e) => {
                      setSplitOn(e.target.checked);
                      if (e.target.checked && splits.length === 0) setSplits([{ category, amount: amount }, { category: 'Groceries', amount: '' }]);
                    }}
                  />
                  Split across categories
                </label>
              )}
            </div>
            {splitOn && kind === 'expense' && (
              <div className="space-y-2 rounded-xl border border-line p-3">
                {splits.map((s, i) => (
                  <div key={i} className="grid grid-cols-[1fr_110px_auto] gap-2">
                    <select className="input" value={s.category} onChange={(e) => setSplits(splits.map((r, j) => (j === i ? { ...r, category: e.target.value } : r)))}>
                      {ALL_CATEGORIES.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                    <input className="input num" inputMode="decimal" value={s.amount} onChange={(e) => setSplits(splits.map((r, j) => (j === i ? { ...r, amount: e.target.value } : r)))} />
                    <button className="btn btn-sm" onClick={() => setSplits(splits.filter((_, j) => j !== i))} aria-label="Remove split">
                      ✕
                    </button>
                  </div>
                ))}
                <div className="flex items-center justify-between text-xs text-muted">
                  <button className="btn btn-sm" onClick={() => setSplits([...splits, { category: 'Shopping', amount: '' }])}>
                    + Add split
                  </button>
                  <span className={absPaise !== null && splitTotal === absPaise ? 'text-good' : 'text-warn'}>
                    {money(splitTotal)} of {absPaise !== null ? money(absPaise) : '—'}
                  </span>
                </div>
              </div>
            )}
          </>
        )}

        {kind === 'transfer' && (
          <Field label="Note (optional)">
            <input className="input" placeholder="Credit card bill, wallet top-up…" value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>
        )}
        {kind !== 'transfer' && (
          <Field label="Note">
            <input className="input" value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        )}

        {error && <p className="rounded-xl border border-bad/50 bg-bad/10 p-2 text-sm text-bad" role="alert">{error}</p>}

        <div className="flex items-center justify-between gap-2 pt-1">
          {editing ? (
            <button className="btn btn-danger" onClick={remove}>
              Delete
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button className="btn" onClick={onClose}>
              Cancel
            </button>
            <button className="btn btn-primary" onClick={save}>
              {editing ? 'Save changes' : 'Save'}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
