import { useMemo, useState } from 'react';
import { Card, Empty, Field, Modal, PageHeader, Progress, confirmAction } from '../components/ui';
import { diffDays, formatDate, fyLabel, fyRange, fyStartYear, monthKey } from '../lib/dates';
import { newId, removeRow, saveRow } from '../lib/db';
import { EXPENSE_CATEGORIES } from '../lib/merchants';
import { budgetRows, taxStatus } from '../lib/metrics';
import { paiseToInput, parseAmountToPaise, sum } from '../lib/money';
import { useApp } from '../lib/store';
import type { Goal } from '../lib/types';

export function Planning() {
  const { data, today, opts, money, toast } = useApp();
  const [budgetForm, setBudgetForm] = useState<{ id?: string; category: string; amount: string } | null>(null);
  const [goalForm, setGoalForm] = useState<{ id?: string; name: string; target: string; saved: string; date: string } | null>(null);
  const [addMoney, setAddMoney] = useState<{ goal: Goal; amount: string } | null>(null);
  const [bucketForm, setBucketForm] = useState<{ id?: string; name: string; cap: string } | null>(null);
  const [entryForm, setEntryForm] = useState<{ bucketId: string; date: string; amount: string; note: string } | null>(null);
  const [error, setError] = useState('');

  const fy = fyStartYear(today);
  const rows = useMemo(() => budgetRows(data, monthKey(today), opts), [data, today, opts]);
  const tax = useMemo(() => taxStatus(data, fy), [data, fy]);
  const totalBudget = sum(rows.map((r) => r.budget));
  const totalSpent = sum(rows.map((r) => r.spent));
  const range = fyRange(fy);
  const entries = data.taxEntries.filter((e) => e.date >= range.from && e.date <= range.to).sort((a, b) => b.date.localeCompare(a.date));
  const bucketName = (id: string) => data.taxBuckets.find((b) => b.id === id)?.name ?? '—';
  const goals = data.goals;

  async function saveBudget() {
    if (!budgetForm) return;
    const p = parseAmountToPaise(budgetForm.amount);
    if (p === null || p <= 0) return setError('Enter a monthly amount greater than zero.');
    const existing = data.budgets.find((b) => b.category === budgetForm.category && b.id !== budgetForm.id);
    await saveRow('budgets', { id: budgetForm.id ?? existing?.id ?? newId(), category: budgetForm.category, monthlyPaise: p });
    toast('Budget saved');
    setBudgetForm(null);
  }

  async function saveGoal() {
    if (!goalForm) return;
    const target = parseAmountToPaise(goalForm.target);
    const saved = parseAmountToPaise(goalForm.saved || '0');
    if (!goalForm.name.trim()) return setError('Name your goal.');
    if (target === null || target <= 0) return setError('Enter a target amount.');
    if (saved === null || saved < 0) return setError('Saved amount must be zero or more.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(goalForm.date)) return setError('Pick a target date.');
    await saveRow('goals', { id: goalForm.id ?? newId(), name: goalForm.name.trim(), targetPaise: target, savedPaise: saved, targetDate: goalForm.date });
    toast('Goal saved');
    setGoalForm(null);
  }

  async function saveAddMoney() {
    if (!addMoney) return;
    const p = parseAmountToPaise(addMoney.amount);
    if (p === null || p === 0) return setError('Enter an amount.');
    await saveRow('goals', { ...addMoney.goal, savedPaise: Math.max(0, addMoney.goal.savedPaise + p) });
    toast('Goal updated');
    setAddMoney(null);
  }

  async function saveBucket() {
    if (!bucketForm) return;
    const cap = parseAmountToPaise(bucketForm.cap);
    if (!bucketForm.name.trim()) return setError('Name the bucket, e.g. Section 80C.');
    if (cap === null || cap <= 0) return setError('Enter the annual cap.');
    await saveRow('taxBuckets', { id: bucketForm.id ?? newId(), name: bucketForm.name.trim(), capPaise: cap });
    toast('Tax bucket saved');
    setBucketForm(null);
  }

  async function saveEntry() {
    if (!entryForm) return;
    const p = parseAmountToPaise(entryForm.amount);
    if (!entryForm.bucketId) return setError('Choose a bucket.');
    if (p === null || p <= 0) return setError('Enter the amount invested / paid.');
    await saveRow('taxEntries', { id: newId(), bucketId: entryForm.bucketId, date: entryForm.date, amountPaise: p, note: entryForm.note.trim() });
    toast('Tax entry added');
    setEntryForm(null);
  }

  return (
    <div className="space-y-8">
      {/* ---------------- budgets ---------------- */}
      <section className="space-y-3">
        <PageHeader title="Budgets" subtitle={`Monthly category budgets · ${money(totalSpent, { decimals: false })} of ${money(totalBudget, { decimals: false })} used this month`}>
          <button
            className="btn btn-primary"
            onClick={() => {
              setError('');
              setBudgetForm({ category: 'Groceries', amount: '' });
            }}
          >
            + Add budget
          </button>
        </PageHeader>
        {rows.length === 0 ? (
          <Empty title="No budgets yet">Set a monthly limit per category. You will see progress here and on the dashboard, and the assistant can tell you how much is left.</Empty>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {rows.map((r) => (
              <Card key={r.id}>
                <div className="flex items-center justify-between gap-2">
                  <div className="font-medium">{r.category}</div>
                  <div className="flex gap-2">
                    <button
                      className="btn btn-sm"
                      onClick={() => {
                        setError('');
                        setBudgetForm({ id: r.id, category: r.category, amount: paiseToInput(r.budget) });
                      }}
                    >
                      Edit
                    </button>
                    <button
                      className="btn btn-sm btn-danger"
                      aria-label={`Delete ${r.category} budget`}
                      onClick={async () => {
                        if (confirmAction(`Delete the ${r.category} budget?`)) await removeRow('budgets', r.id);
                      }}
                    >
                      ✕
                    </button>
                  </div>
                </div>
                <div className="mt-2 flex justify-between text-sm">
                  <span className="num">{money(r.spent, { decimals: false })} spent</span>
                  <span className={`num ${r.left < 0 ? 'text-bad' : 'text-muted'}`}>{r.left < 0 ? `${money(-r.left, { decimals: false })} over` : `${money(r.left, { decimals: false })} left`}</span>
                </div>
                <div className="mt-1.5">
                  <Progress pct={r.pct} />
                </div>
                <div className="mt-1 text-[11px] text-muted">
                  {r.pct}% of {money(r.budget, { decimals: false })}
                  {r.pct >= 100 ? ' · ⚠ overspent' : r.pct >= 80 ? ' · nearing the limit' : ''}
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      {/* ---------------- goals ---------------- */}
      <section className="space-y-3">
        <PageHeader title="Savings goals" subtitle="Sinking funds with target dates and the monthly amount needed.">
          <button
            className="btn btn-primary"
            onClick={() => {
              setError('');
              setGoalForm({ name: '', target: '', saved: '0', date: today });
            }}
          >
            + Add goal
          </button>
        </PageHeader>
        {goals.length === 0 ? (
          <Empty title="No goals yet">Emergency fund, a trip, a laptop… set a target and a date.</Empty>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {goals.map((g) => {
              const pct = g.targetPaise > 0 ? Math.round((g.savedPaise / g.targetPaise) * 1000) / 10 : 0;
              const left = Math.max(0, g.targetPaise - g.savedPaise);
              const days = diffDays(today, g.targetDate);
              const months = Math.max(1, Math.ceil(days / 30));
              return (
                <Card key={g.id}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-medium">{g.name}</div>
                      <div className="text-[11px] text-muted">
                        by {formatDate(g.targetDate)} {days < 0 ? '(date passed)' : `· ${days} days left`}
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button
                        className="btn btn-sm"
                        onClick={() => {
                          setError('');
                          setGoalForm({ id: g.id, name: g.name, target: paiseToInput(g.targetPaise), saved: paiseToInput(g.savedPaise), date: g.targetDate });
                        }}
                      >
                        Edit
                      </button>
                      <button
                        className="btn btn-sm btn-danger"
                        aria-label={`Delete ${g.name}`}
                        onClick={async () => {
                          if (confirmAction(`Delete the goal "${g.name}"?`)) await removeRow('goals', g.id);
                        }}
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                  <div className="mt-3 flex justify-between text-sm">
                    <span className="num font-semibold">{money(g.savedPaise, { decimals: false })}</span>
                    <span className="num text-muted">of {money(g.targetPaise, { decimals: false })}</span>
                  </div>
                  <div className="mt-1.5">
                    <Progress pct={pct} tone="good" />
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-muted">
                    <span>{pct}% · needs {money(Math.ceil(left / months), { decimals: false })} / month</span>
                    <button
                      className="btn btn-sm"
                      onClick={() => {
                        setError('');
                        setAddMoney({ goal: g, amount: '' });
                      }}
                    >
                      + Add money
                    </button>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* ---------------- tax buckets ---------------- */}
      <section className="space-y-3">
        <PageHeader title={`Tax-saving buckets · ${fyLabel(fy)}`} subtitle={`${formatDate(range.from)} to ${formatDate(range.to)} · set your own annual caps (80C, 80D, NPS…)`}>
          <button
            className="btn"
            onClick={() => {
              setError('');
              setBucketForm({ name: '', cap: '' });
            }}
          >
            + Add bucket
          </button>
          <button
            className="btn btn-primary"
            disabled={data.taxBuckets.length === 0}
            onClick={() => {
              setError('');
              setEntryForm({ bucketId: data.taxBuckets[0]?.id ?? '', date: today, amount: '', note: '' });
            }}
          >
            + Add investment
          </button>
        </PageHeader>
        {tax.length === 0 ? (
          <Empty title="No tax buckets yet">Create a bucket such as “Section 80C” with its annual cap, then log what you invest or pay towards it.</Empty>
        ) : (
          <div className="grid gap-3 md:grid-cols-3">
            {tax.map((t) => (
              <Card key={t.bucket.id}>
                <div className="flex items-start justify-between gap-2">
                  <div className="font-medium">{t.bucket.name}</div>
                  <div className="flex gap-1">
                    <button
                      className="btn btn-sm"
                      onClick={() => {
                        setError('');
                        setBucketForm({ id: t.bucket.id, name: t.bucket.name, cap: paiseToInput(t.bucket.capPaise) });
                      }}
                    >
                      Edit
                    </button>
                    <button
                      className="btn btn-sm btn-danger"
                      aria-label={`Delete ${t.bucket.name}`}
                      onClick={async () => {
                        if (confirmAction(`Delete the bucket "${t.bucket.name}"?`)) await removeRow('taxBuckets', t.bucket.id);
                      }}
                    >
                      ✕
                    </button>
                  </div>
                </div>
                <div className="num mt-2 text-lg font-semibold">{money(t.used, { decimals: false })}</div>
                <div className="mt-1">
                  <Progress pct={t.pct} tone={t.pct >= 100 ? 'good' : 'warn'} />
                </div>
                <div className="mt-1 text-[11px] text-muted">
                  {t.pct}% of {money(t.bucket.capPaise, { decimals: false })} cap · {money(t.remaining, { decimals: false })} room left
                </div>
              </Card>
            ))}
          </div>
        )}
        {entries.length > 0 && (
          <div className="card overflow-hidden !p-0">
            <ul className="divide-y divide-line">
              {entries.map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                  <span>
                    {e.note || 'Investment'}
                    <span className="block text-[11px] text-muted">
                      {formatDate(e.date)} · {bucketName(e.bucketId)}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="num">{money(e.amountPaise)}</span>
                    <button className="btn btn-sm btn-danger" aria-label="Delete entry" onClick={() => removeRow('taxEntries', e.id)}>
                      ✕
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* ---------------- modals ---------------- */}
      <Modal open={!!budgetForm} onClose={() => setBudgetForm(null)} title={budgetForm?.id ? 'Edit budget' : 'Add budget'}>
        {budgetForm && (
          <div className="space-y-3">
            <Field label="Category">
              <select className="input" value={budgetForm.category} onChange={(e) => setBudgetForm({ ...budgetForm, category: e.target.value })}>
                {EXPENSE_CATEGORIES.filter((c) => c !== 'Uncategorized' && c !== 'Investments').map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
            <Field label="Monthly limit (₹)">
              <input className="input num" inputMode="decimal" value={budgetForm.amount} onChange={(e) => setBudgetForm({ ...budgetForm, amount: e.target.value })} autoFocus />
            </Field>
            {error && <p className="text-sm text-bad" role="alert">{error}</p>}
            <div className="flex justify-end gap-2">
              <button className="btn" onClick={() => setBudgetForm(null)}>Cancel</button>
              <button className="btn btn-primary" onClick={saveBudget}>Save</button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!goalForm} onClose={() => setGoalForm(null)} title={goalForm?.id ? 'Edit goal' : 'Add goal'}>
        {goalForm && (
          <div className="space-y-3">
            <Field label="Goal name">
              <input className="input" value={goalForm.name} onChange={(e) => setGoalForm({ ...goalForm, name: e.target.value })} autoFocus />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Target (₹)">
                <input className="input num" inputMode="decimal" value={goalForm.target} onChange={(e) => setGoalForm({ ...goalForm, target: e.target.value })} />
              </Field>
              <Field label="Saved so far (₹)">
                <input className="input num" inputMode="decimal" value={goalForm.saved} onChange={(e) => setGoalForm({ ...goalForm, saved: e.target.value })} />
              </Field>
            </div>
            <Field label="Target date">
              <input className="input" type="date" value={goalForm.date} onChange={(e) => setGoalForm({ ...goalForm, date: e.target.value })} />
            </Field>
            {error && <p className="text-sm text-bad" role="alert">{error}</p>}
            <div className="flex justify-end gap-2">
              <button className="btn" onClick={() => setGoalForm(null)}>Cancel</button>
              <button className="btn btn-primary" onClick={saveGoal}>Save</button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!addMoney} onClose={() => setAddMoney(null)} title={`Add money to ${addMoney?.goal.name ?? ''}`}>
        {addMoney && (
          <div className="space-y-3">
            <Field label="Amount (₹)" hint="Use a negative number to withdraw.">
              <input className="input num" inputMode="decimal" value={addMoney.amount} onChange={(e) => setAddMoney({ ...addMoney, amount: e.target.value })} autoFocus />
            </Field>
            {error && <p className="text-sm text-bad" role="alert">{error}</p>}
            <div className="flex justify-end gap-2">
              <button className="btn" onClick={() => setAddMoney(null)}>Cancel</button>
              <button className="btn btn-primary" onClick={saveAddMoney}>Add</button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!bucketForm} onClose={() => setBucketForm(null)} title={bucketForm?.id ? 'Edit tax bucket' : 'Add tax bucket'}>
        {bucketForm && (
          <div className="space-y-3">
            <Field label="Name">
              <input className="input" placeholder="Section 80C" value={bucketForm.name} onChange={(e) => setBucketForm({ ...bucketForm, name: e.target.value })} autoFocus />
            </Field>
            <Field label="Annual cap (₹)" hint="Check the current limit for your tax regime; caps are fully editable.">
              <input className="input num" inputMode="decimal" value={bucketForm.cap} onChange={(e) => setBucketForm({ ...bucketForm, cap: e.target.value })} />
            </Field>
            {error && <p className="text-sm text-bad" role="alert">{error}</p>}
            <div className="flex justify-end gap-2">
              <button className="btn" onClick={() => setBucketForm(null)}>Cancel</button>
              <button className="btn btn-primary" onClick={saveBucket}>Save</button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!entryForm} onClose={() => setEntryForm(null)} title="Add tax-saving investment">
        {entryForm && (
          <div className="space-y-3">
            <Field label="Bucket">
              <select className="input" value={entryForm.bucketId} onChange={(e) => setEntryForm({ ...entryForm, bucketId: e.target.value })}>
                {data.taxBuckets.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Amount (₹)">
                <input className="input num" inputMode="decimal" value={entryForm.amount} onChange={(e) => setEntryForm({ ...entryForm, amount: e.target.value })} autoFocus />
              </Field>
              <Field label="Date">
                <input className="input" type="date" value={entryForm.date} onChange={(e) => setEntryForm({ ...entryForm, date: e.target.value })} />
              </Field>
            </div>
            <Field label="Note">
              <input className="input" placeholder="ELSS SIP, LIC premium…" value={entryForm.note} onChange={(e) => setEntryForm({ ...entryForm, note: e.target.value })} />
            </Field>
            {error && <p className="text-sm text-bad" role="alert">{error}</p>}
            <div className="flex justify-end gap-2">
              <button className="btn" onClick={() => setEntryForm(null)}>Cancel</button>
              <button className="btn btn-primary" onClick={saveEntry}>Save</button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
