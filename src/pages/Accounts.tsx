import { useMemo, useState } from 'react';
import { Card, Empty, Field, Modal, PageHeader, Progress, confirmAction } from '../components/ui';
import { formatDate } from '../lib/dates';
import { newId, removeRow, saveRow } from '../lib/db';
import { accountBalances, cardInfo } from '../lib/metrics';
import { paiseToInput, parseAmountToPaise } from '../lib/money';
import { useApp } from '../lib/store';
import { ACCOUNT_TYPES, type Account, type AccountType } from '../lib/types';

interface Form {
  id?: string;
  name: string;
  type: AccountType;
  opening: string;
  limit: string;
  billingDay: string;
  dueDay: string;
}

const blank: Form = { name: '', type: 'bank', opening: '0', limit: '', billingDay: '', dueDay: '' };

export function Accounts() {
  const { data, today, money, toast } = useApp();
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState('');
  const bal = useMemo(() => accountBalances(data), [data]);

  function open(a?: Account) {
    setError('');
    setForm(
      a
        ? {
            id: a.id,
            name: a.name,
            type: a.type,
            opening: paiseToInput(a.openingPaise),
            limit: a.creditLimitPaise ? paiseToInput(a.creditLimitPaise) : '',
            billingDay: a.billingDay ? String(a.billingDay) : '',
            dueDay: a.dueDay ? String(a.dueDay) : '',
          }
        : blank
    );
  }

  async function save() {
    if (!form) return;
    const name = form.name.trim();
    if (!name) return setError('Give the account a name.');
    const opening = parseAmountToPaise(form.opening || '0');
    if (opening === null) return setError('Opening balance is not a valid amount.');
    const limit = form.limit ? parseAmountToPaise(form.limit) : null;
    const day = (s: string) => {
      const n = parseInt(s, 10);
      return Number.isFinite(n) && n >= 1 && n <= 31 ? n : undefined;
    };
    const isCard = form.type === 'credit_card';
    await saveRow('accounts', {
      id: form.id ?? newId(),
      name,
      type: form.type,
      openingPaise: opening,
      creditLimitPaise: isCard && limit ? Math.abs(limit) : undefined,
      billingDay: isCard ? day(form.billingDay) : undefined,
      dueDay: isCard ? day(form.dueDay) : undefined,
    });
    toast(form.id ? 'Account updated' : 'Account added');
    setForm(null);
  }

  async function remove(a: Account) {
    const used = data.transactions.filter((t) => t.accountId === a.id).length;
    const msg = used > 0 ? `"${a.name}" has ${used} transactions. Deleting the account hides it, but its transactions remain in your history. Continue?` : `Delete "${a.name}"?`;
    if (!confirmAction(msg)) return;
    await removeRow('accounts', a.id);
    toast('Account deleted');
  }

  const groups: { title: string; types: AccountType[] }[] = [
    { title: 'Bank accounts', types: ['bank'] },
    { title: 'UPI wallets', types: ['wallet'] },
    { title: 'Credit cards', types: ['credit_card'] },
    { title: 'Cash', types: ['cash'] },
  ];

  return (
    <div className="space-y-4">
      <PageHeader title="Accounts & wallets" subtitle="Banks, UPI wallets, credit cards and cash. Balances are computed exactly in paise.">
        <button className="btn btn-primary" onClick={() => open()}>
          + Add account
        </button>
      </PageHeader>

      {data.accounts.length === 0 && <Empty title="No accounts yet">Add your bank account, credit card and wallet. Transactions are always recorded against an account.</Empty>}

      {groups.map((g) => {
        const list = data.accounts.filter((a) => g.types.includes(a.type));
        if (list.length === 0) return null;
        return (
          <section key={g.title} className="space-y-2">
            <h2 className="text-sm font-semibold text-muted">{g.title}</h2>
            <div className="grid gap-3 md:grid-cols-2">
              {list.map((a) => {
                const b = bal.get(a.id) ?? 0;
                const ci = a.type === 'credit_card' ? cardInfo(a, b, today) : null;
                return (
                  <Card key={a.id}>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-medium">{a.name}</div>
                        <div className={`num mt-1 text-xl font-semibold ${b < 0 && !ci ? 'text-bad' : ''}`}>{ci ? money(ci.owedPaise) : money(b)}</div>
                        <div className="text-[11px] text-muted">{ci ? 'outstanding' : 'balance'}</div>
                      </div>
                      <div className="flex gap-2">
                        <button className="btn btn-sm" onClick={() => open(a)}>
                          Edit
                        </button>
                        <button className="btn btn-sm btn-danger" onClick={() => remove(a)} aria-label={`Delete ${a.name}`}>
                          ✕
                        </button>
                      </div>
                    </div>
                    {ci && (
                      <div className="mt-3 space-y-2 text-xs text-muted">
                        {ci.limitPaise ? (
                          <>
                            <div className="flex justify-between">
                              <span>
                                Utilization <strong className={(ci.utilizationPct ?? 0) > 30 ? 'text-warn' : 'text-good'}>{ci.utilizationPct}%</strong>
                              </span>
                              <span>Limit {money(ci.limitPaise, { decimals: false })}</span>
                            </div>
                            <Progress pct={ci.utilizationPct ?? 0} tone={(ci.utilizationPct ?? 0) > 60 ? 'bad' : (ci.utilizationPct ?? 0) > 30 ? 'warn' : 'good'} />
                          </>
                        ) : (
                          <div>No limit set</div>
                        )}
                        {ci.dueDate && (
                          <div className={(ci.daysToDue ?? 99) <= 5 && ci.owedPaise > 0 ? 'text-warn' : ''}>
                            Payment due {formatDate(ci.dueDate)} ({ci.daysToDue === 0 ? 'today' : `in ${ci.daysToDue} days`})
                            {ci.statementDate ? ` · statement ${formatDate(ci.statementDate)}` : ''}
                          </div>
                        )}
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>
          </section>
        );
      })}

      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? 'Edit account' : 'Add account'}>
        {form && (
          <div className="space-y-3">
            <Field label="Name">
              <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="HDFC Savings" autoFocus />
            </Field>
            <Field label="Type">
              <select className="input" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as AccountType })}>
                {ACCOUNT_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={form.type === 'credit_card' ? 'Opening balance (negative = amount you owe)' : 'Opening balance (₹)'} hint="The balance before your first recorded transaction.">
              <input className="input num" inputMode="decimal" value={form.opening} onChange={(e) => setForm({ ...form, opening: e.target.value })} />
            </Field>
            {form.type === 'credit_card' && (
              <>
                <Field label="Credit limit (₹)">
                  <input className="input num" inputMode="decimal" value={form.limit} onChange={(e) => setForm({ ...form, limit: e.target.value })} />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Statement day of month">
                    <input className="input" inputMode="numeric" placeholder="20" value={form.billingDay} onChange={(e) => setForm({ ...form, billingDay: e.target.value })} />
                  </Field>
                  <Field label="Payment due day of month">
                    <input className="input" inputMode="numeric" placeholder="8" value={form.dueDay} onChange={(e) => setForm({ ...form, dueDay: e.target.value })} />
                  </Field>
                </div>
              </>
            )}
            {error && <p className="text-sm text-bad" role="alert">{error}</p>}
            <div className="flex justify-end gap-2">
              <button className="btn" onClick={() => setForm(null)}>
                Cancel
              </button>
              <button className="btn btn-primary" onClick={save}>
                Save
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
