import { useMemo, useState } from 'react';
import { Card, Empty, Field, Kpi, Modal, PageHeader, confirmAction } from '../components/ui';
import { formatDate, fyLabel, fyStartYear, monthLabel } from '../lib/dates';
import { newId, removeRow, saveRow } from '../lib/db';
import { epfCorpus, epfForFY, holdingStats } from '../lib/metrics';
import { paiseToInput, parseAmountToPaise, sum } from '../lib/money';
import { useApp } from '../lib/store';
import type { EpfEntry, Holding, HoldingKind, Lot } from '../lib/types';

interface HoldingForm {
  id?: string;
  kind: HoldingKind;
  symbol: string;
  name: string;
  current: string;
  lots: { date: string; units: string; price: string }[];
}

interface EpfForm {
  id?: string;
  month: string;
  employee: string;
  employer: string;
  pension: string;
  interest: string;
}

export function Investments() {
  const { data, today, money, toast } = useApp();
  const [hForm, setHForm] = useState<HoldingForm | null>(null);
  const [eForm, setEForm] = useState<EpfForm | null>(null);
  const [error, setError] = useState('');

  const stats = useMemo(() => data.holdings.map((h) => holdingStats(h, today)), [data.holdings, today]);
  const totalValue = sum(stats.map((s) => s.value));
  const totalCost = sum(stats.map((s) => s.cost));
  const pnl = totalValue - totalCost;
  const fy = fyStartYear(today);
  const epfFy = useMemo(() => epfForFY(data.epf, fy), [data.epf, fy]);
  const corpus = epfCorpus(data.epf);
  const epfRows = useMemo(() => {
    const sorted = [...data.epf].sort((a, b) => a.month.localeCompare(b.month));
    let run = 0;
    return sorted.map((e) => ({ e, corpus: (run += e.employeePaise + e.employerPaise + e.interestPaise) })).reverse();
  }, [data.epf]);

  function openHolding(h?: Holding) {
    setError('');
    setHForm(
      h
        ? {
            id: h.id,
            kind: h.kind,
            symbol: h.symbol,
            name: h.name,
            current: paiseToInput(h.currentPaise),
            lots: h.lots.map((l) => ({ date: l.date, units: String(l.units), price: paiseToInput(l.pricePaise) })),
          }
        : { kind: 'ETF', symbol: '', name: '', current: '', lots: [{ date: today, units: '', price: '' }] }
    );
  }

  async function saveHolding() {
    if (!hForm) return;
    if (!hForm.name.trim()) return setError('Give the holding a name.');
    const current = parseAmountToPaise(hForm.current);
    if (current === null || current < 0) return setError('Enter the current price per unit.');
    const lots: Lot[] = [];
    for (const l of hForm.lots) {
      if (!l.units && !l.price) continue;
      const units = parseFloat(l.units);
      const price = parseAmountToPaise(l.price);
      if (!Number.isFinite(units) || units <= 0 || price === null || price < 0 || !/^\d{4}-\d{2}-\d{2}$/.test(l.date)) return setError('Each purchase needs a date, units and a price per unit.');
      lots.push({ date: l.date, units, pricePaise: price });
    }
    if (lots.length === 0) return setError('Add at least one purchase.');
    await saveRow('holdings', {
      id: hForm.id ?? newId(),
      kind: hForm.kind,
      symbol: hForm.symbol.trim().toUpperCase(),
      name: hForm.name.trim(),
      currentPaise: current,
      lots,
      priceUpdated: today,
    });
    toast('Holding saved');
    setHForm(null);
  }

  async function updatePrice(h: Holding, text: string) {
    const p = parseAmountToPaise(text);
    if (p === null || p < 0 || p === h.currentPaise) return;
    await saveRow('holdings', { ...h, currentPaise: p, priceUpdated: today });
    toast(`${h.symbol || h.name} price updated`);
  }

  function openEpf(e?: EpfEntry) {
    setError('');
    setEForm(
      e
        ? { id: e.id, month: e.month, employee: paiseToInput(e.employeePaise), employer: paiseToInput(e.employerPaise), pension: paiseToInput(e.pensionPaise), interest: paiseToInput(e.interestPaise) }
        : { month: today.slice(0, 7), employee: '', employer: '', pension: '', interest: '' }
    );
  }

  async function saveEpf() {
    if (!eForm) return;
    if (!/^\d{4}-\d{2}$/.test(eForm.month)) return setError('Pick a valid month.');
    const v = (s: string) => parseAmountToPaise(s || '0');
    const [a, b, c, d] = [v(eForm.employee), v(eForm.employer), v(eForm.pension), v(eForm.interest)];
    if ([a, b, c, d].some((x) => x === null || (x as number) < 0)) return setError('Amounts must be valid, non-negative numbers.');
    await saveRow('epf', { id: eForm.id ?? newId(), month: eForm.month, employeePaise: a as number, employerPaise: b as number, pensionPaise: c as number, interestPaise: d as number });
    toast('EPF entry saved');
    setEForm(null);
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Investments & retirement" subtitle="ETFs, stocks, mutual funds (you type the current price) and your EPF / PF ledger.">
        <button className="btn btn-primary" onClick={() => openHolding()}>
          + Add holding
        </button>
      </PageHeader>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Current value" value={money(totalValue, { decimals: false })} />
        <Kpi label="Invested" value={money(totalCost, { decimals: false })} />
        <Kpi label="Unrealised P&L" value={money(pnl, { decimals: false, showPlus: true })} tone={pnl >= 0 ? 'good' : 'bad'} />
        <Kpi label="Return" value={`${totalCost > 0 ? Math.round((pnl / totalCost) * 1000) / 10 : 0}%`} tone={pnl >= 0 ? 'good' : 'bad'} />
      </div>

      {stats.length === 0 ? (
        <Empty title="No holdings yet">Add each purchase (date, units, price). Current value and XIRR are calculated for you. Prices are typed in manually, so nothing is fetched from the internet.</Empty>
      ) : (
        <div className="space-y-3">
          {stats.map((s) => (
            <Card key={s.holding.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{s.holding.name}</span>
                    <span className="chip">{s.holding.kind}</span>
                  </div>
                  <div className="text-[11px] text-muted">
                    {s.holding.symbol} · {s.units.toLocaleString('en-IN', { maximumFractionDigits: 4 })} units · avg {money(s.units > 0 ? Math.round(s.cost / s.units) : 0)} · {s.holding.lots.length} purchase{s.holding.lots.length === 1 ? '' : 's'}
                  </div>
                </div>
                <div className="flex gap-2">
                  <button className="btn btn-sm" onClick={() => openHolding(s.holding)}>
                    Edit
                  </button>
                  <button
                    className="btn btn-sm btn-danger"
                    aria-label={`Delete ${s.holding.name}`}
                    onClick={async () => {
                      if (confirmAction(`Delete ${s.holding.name}?`)) {
                        await removeRow('holdings', s.holding.id);
                        toast('Holding deleted');
                      }
                    }}
                  >
                    ✕
                  </button>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
                <div>
                  <div className="label">Current price</div>
                  <input key={s.holding.currentPaise} className="input num !min-h-[34px]" defaultValue={paiseToInput(s.holding.currentPaise)} inputMode="decimal" onBlur={(e) => updatePrice(s.holding, e.target.value)} aria-label={`Current price of ${s.holding.name}`} />
                </div>
                <div>
                  <div className="label">Value</div>
                  <div className="num font-semibold">{money(s.value)}</div>
                </div>
                <div>
                  <div className="label">Invested</div>
                  <div className="num">{money(s.cost)}</div>
                </div>
                <div>
                  <div className="label">P&amp;L</div>
                  <div className={`num font-semibold ${s.pnl >= 0 ? 'text-good' : 'text-bad'}`}>
                    {money(s.pnl, { showPlus: true })} <span className="text-xs">({s.returnPct}%)</span>
                  </div>
                </div>
                <div>
                  <div className="label">XIRR</div>
                  <div className={`num ${s.xirrPct === null ? 'text-muted' : s.xirrPct >= 0 ? 'text-good' : 'text-bad'}`}>{s.xirrPct === null ? 'n/a (under 30 days)' : `${s.xirrPct}% p.a.`}</div>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <section className="space-y-3">
        <PageHeader title="EPFO / PF ledger" subtitle="Monthly employee + employer + pension contributions and interest credits.">
          <button className="btn btn-primary" onClick={() => openEpf()}>
            + Add month
          </button>
        </PageHeader>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label="PF corpus" value={money(corpus, { decimals: false })} sub="employee + employer + interest" />
          <Kpi label={`${fyLabel(fy)} contribution`} value={money(epfFy.contribution, { decimals: false })} sub={`employee ${money(epfFy.employee, { decimals: false })}`} />
          <Kpi label={`${fyLabel(fy)} interest`} value={money(epfFy.interest, { decimals: false })} tone="good" />
          <Kpi label={`${fyLabel(fy)} pension (EPS)`} value={money(epfFy.pension, { decimals: false })} sub="not part of the PF corpus" />
        </div>
        {epfRows.length === 0 ? (
          <Empty title="No EPF entries yet">Add a first row with your opening balance (put it in the employee column) and then one row per month.</Empty>
        ) : (
          <div className="card overflow-x-auto !p-0">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-line">
                  <th className="th">Month</th>
                  <th className="th text-right">Employee</th>
                  <th className="th text-right">Employer</th>
                  <th className="th text-right">Pension</th>
                  <th className="th text-right">Interest</th>
                  <th className="th text-right">Corpus</th>
                  <th className="th" />
                </tr>
              </thead>
              <tbody>
                {epfRows.map(({ e, corpus: c }) => (
                  <tr key={e.id} className="border-b border-line/60 last:border-0 hover:bg-surface2">
                    <td className="td">{monthLabel(e.month)}</td>
                    <td className="td num text-right">{money(e.employeePaise, { decimals: false })}</td>
                    <td className="td num text-right">{money(e.employerPaise, { decimals: false })}</td>
                    <td className="td num text-right text-muted">{money(e.pensionPaise, { decimals: false })}</td>
                    <td className="td num text-right text-good">{e.interestPaise ? money(e.interestPaise, { decimals: false }) : '—'}</td>
                    <td className="td num text-right font-medium">{money(c, { decimals: false })}</td>
                    <td className="td whitespace-nowrap text-right">
                      <button className="btn btn-sm" onClick={() => openEpf(e)}>
                        Edit
                      </button>{' '}
                      <button
                        className="btn btn-sm btn-danger"
                        aria-label="Delete EPF entry"
                        onClick={async () => {
                          if (confirmAction(`Delete the ${monthLabel(e.month)} entry?`)) await removeRow('epf', e.id);
                        }}
                      >
                        ✕
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Modal open={!!hForm} onClose={() => setHForm(null)} title={hForm?.id ? 'Edit holding' : 'Add holding'} wide>
        {hForm && (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Type">
                <select className="input" value={hForm.kind} onChange={(e) => setHForm({ ...hForm, kind: e.target.value as HoldingKind })}>
                  <option>ETF</option>
                  <option>Stock</option>
                  <option>Mutual Fund</option>
                </select>
              </Field>
              <Field label="Symbol / code">
                <input className="input" value={hForm.symbol} onChange={(e) => setHForm({ ...hForm, symbol: e.target.value })} placeholder="NIFTYBEES" />
              </Field>
              <Field label="Current price per unit (₹)">
                <input className="input num" inputMode="decimal" value={hForm.current} onChange={(e) => setHForm({ ...hForm, current: e.target.value })} />
              </Field>
            </div>
            <Field label="Name">
              <input className="input" value={hForm.name} onChange={(e) => setHForm({ ...hForm, name: e.target.value })} placeholder="Nippon India Nifty 50 BeES" />
            </Field>
            <div>
              <div className="label">Purchases (each lot: date, units, price per unit)</div>
              <div className="space-y-2">
                {hForm.lots.map((l, i) => (
                  <div key={i} className="grid grid-cols-[1fr_90px_100px_auto] gap-2">
                    <input className="input" type="date" value={l.date} onChange={(e) => setHForm({ ...hForm, lots: hForm.lots.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)) })} aria-label="Purchase date" />
                    <input className="input num" inputMode="decimal" placeholder="Units" value={l.units} onChange={(e) => setHForm({ ...hForm, lots: hForm.lots.map((x, j) => (j === i ? { ...x, units: e.target.value } : x)) })} aria-label="Units" />
                    <input className="input num" inputMode="decimal" placeholder="Price ₹" value={l.price} onChange={(e) => setHForm({ ...hForm, lots: hForm.lots.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)) })} aria-label="Price per unit" />
                    <button className="btn btn-sm" onClick={() => setHForm({ ...hForm, lots: hForm.lots.filter((_, j) => j !== i) })} aria-label="Remove purchase">
                      ✕
                    </button>
                  </div>
                ))}
                <button className="btn btn-sm" onClick={() => setHForm({ ...hForm, lots: [...hForm.lots, { date: today, units: '', price: '' }] })}>
                  + Add purchase
                </button>
              </div>
            </div>
            {error && <p className="text-sm text-bad" role="alert">{error}</p>}
            <div className="flex justify-end gap-2">
              <button className="btn" onClick={() => setHForm(null)}>
                Cancel
              </button>
              <button className="btn btn-primary" onClick={saveHolding}>
                Save
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!eForm} onClose={() => setEForm(null)} title={eForm?.id ? 'Edit EPF month' : 'Add EPF month'}>
        {eForm && (
          <div className="space-y-3">
            <Field label="Month">
              <input className="input" type="month" value={eForm.month} onChange={(e) => setEForm({ ...eForm, month: e.target.value })} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Employee contribution (₹)">
                <input className="input num" inputMode="decimal" value={eForm.employee} onChange={(e) => setEForm({ ...eForm, employee: e.target.value })} />
              </Field>
              <Field label="Employer (EPF share) (₹)">
                <input className="input num" inputMode="decimal" value={eForm.employer} onChange={(e) => setEForm({ ...eForm, employer: e.target.value })} />
              </Field>
              <Field label="Pension / EPS (₹)">
                <input className="input num" inputMode="decimal" value={eForm.pension} onChange={(e) => setEForm({ ...eForm, pension: e.target.value })} />
              </Field>
              <Field label="Interest credited (₹)">
                <input className="input num" inputMode="decimal" value={eForm.interest} onChange={(e) => setEForm({ ...eForm, interest: e.target.value })} />
              </Field>
            </div>
            {error && <p className="text-sm text-bad" role="alert">{error}</p>}
            <p className="text-[11px] text-muted">Entry dated {eForm.month ? formatDate(`${eForm.month}-01`).slice(3) : ''}. Tip: record your opening balance as a first row.</p>
            <div className="flex justify-end gap-2">
              <button className="btn" onClick={() => setEForm(null)}>
                Cancel
              </button>
              <button className="btn btn-primary" onClick={saveEpf}>
                Save
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
