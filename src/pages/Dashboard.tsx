import { useMemo, useState } from 'react';
import { BurnChart, CategoryDonut, IncomeExpenseChart, MerchantBars, NetWorthChart, SubscriptionCreepChart, useChartColors } from '../components/charts';
import { Card, Empty, Kpi, PageHeader, Progress } from '../components/ui';
import { addMonthsKey, formatDate, fyRange, fyStartYear, monthKey, monthLabel, monthRange } from '../lib/dates';
import {
  accountBalances,
  budgetRows,
  burnProjection,
  cardInfo,
  computeKpis,
  detectSubscriptions,
  monthlySeries,
  netWorthSeries,
  periodTotals,
  rankedCategories,
  sortByDateDesc,
  subscriptionCreep,
  topMerchants,
} from '../lib/metrics';
import { loadSampleData } from '../lib/sampleActions';
import { navigate, useApp } from '../lib/store';

type Period = 'this' | 'last' | '3m' | 'fy';

export function Dashboard({ onAdd }: { onAdd: () => void }) {
  const { data, today, opts, money, toast } = useApp();
  const colors = useChartColors();
  const [period, setPeriod] = useState<Period>('this');

  const kpis = useMemo(() => computeKpis(data, today, opts), [data, today, opts]);
  const series = useMemo(() => monthlySeries(data.transactions, today, 6, opts), [data.transactions, today, opts]);
  const burn = useMemo(() => burnProjection(data, today, opts), [data, today, opts]);
  const nw = useMemo(() => netWorthSeries(data, today, 12), [data, today]);
  const creep = useMemo(() => subscriptionCreep(data.transactions, today, 6), [data.transactions, today]);
  const subs = useMemo(() => detectSubscriptions(data.transactions, today), [data.transactions, today]);
  const budgets = useMemo(() => budgetRows(data, monthKey(today), opts).slice(0, 5), [data, today, opts]);
  const cards = useMemo(() => {
    const bal = accountBalances(data);
    return data.accounts.filter((a) => a.type === 'credit_card').map((a) => cardInfo(a, bal.get(a.id) ?? 0, today));
  }, [data, today]);

  const range = useMemo(() => {
    const cur = monthKey(today);
    if (period === 'last') return { ...monthRange(addMonthsKey(cur, -1)), label: monthLabel(addMonthsKey(cur, -1)) };
    if (period === '3m') return { from: monthRange(addMonthsKey(cur, -2)).from, to: today, label: 'Last 3 months' };
    if (period === 'fy') return { from: fyRange(fyStartYear(today)).from, to: today, label: 'This financial year' };
    return { from: monthRange(cur).from, to: today, label: 'This month' };
  }, [period, today]);

  const cat = useMemo(() => periodTotals(data.transactions, range.from, range.to, opts), [data.transactions, range, opts]);
  const ranked = useMemo(() => rankedCategories(cat.byCategory), [cat]);
  const merchants = useMemo(() => topMerchants(data.transactions, range.from, range.to, opts, 6), [data.transactions, range, opts]);
  const recent = useMemo(() => sortByDateDesc(data.transactions.filter((t) => !t.isTransfer || opts.includeTransfers)).slice(0, 7), [data.transactions, opts]);

  const empty = data.accounts.length === 0 && data.transactions.length === 0;
  if (empty) {
    return (
      <div className="space-y-4">
        <PageHeader title="Welcome" subtitle="Everything stays on this device. No account, no server, no cost." />
        <Empty title="Your dashboard is empty">
          <p className="mb-4">Start by loading realistic sample data to explore, or set up your own accounts and import a bank statement.</p>
          <div className="flex flex-wrap justify-center gap-2">
            <button
              className="btn btn-primary"
              onClick={async () => {
                await loadSampleData();
                toast('Sample data loaded');
              }}
            >
              Load Indian sample dataset
            </button>
            <button className="btn" onClick={() => navigate('accounts')}>
              Add my accounts
            </button>
            <button className="btn" onClick={() => navigate('import')}>
              Import a statement
            </button>
          </div>
        </Empty>
      </div>
    );
  }

  const saveTone = kpis.savingsRatePct >= 20 ? 'good' : kpis.savingsRatePct >= 0 ? 'warn' : 'bad';
  const runTone = kpis.runwayMonths === null ? undefined : kpis.runwayMonths < 3 ? 'bad' : kpis.runwayMonths < 6 ? 'warn' : 'good';
  const [, mm] = monthKey(today).split('-');
  const monthShort = monthLabel(`${monthKey(today).slice(0, 4)}-${mm}`, false);

  return (
    <div className="space-y-4">
      <PageHeader title="Dashboard" subtitle={`${formatDate(today)} · ${opts.includeTransfers ? 'transfers included' : 'own-account transfers excluded'}`}>
        <button className="btn btn-primary hidden md:inline-flex" onClick={onAdd}>
          + Add transaction
        </button>
      </PageHeader>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Kpi label="Net worth" value={money(kpis.netWorth, { decimals: false })} />
        <Kpi label="Income (month)" value={money(kpis.monthIncome, { decimals: false })} tone="good" />
        <Kpi label="Spend (month)" value={money(kpis.monthSpend, { decimals: false })} />
        <Kpi label="Savings rate" value={`${kpis.savingsRatePct}%`} tone={saveTone} sub="of this month's income" />
        <Kpi label="Cash & liquid" value={money(kpis.liquid, { decimals: false })} />
        <Kpi label="Investments" value={money(kpis.investments, { decimals: false })} />
        <Kpi label="EPF / PF" value={money(kpis.epf, { decimals: false })} />
        <Kpi label="Card & debt" value={money(kpis.debt, { decimals: false })} tone={kpis.debt > 0 ? 'warn' : undefined} />
        <Kpi label="Emergency runway" value={kpis.runwayMonths === null ? '—' : `${kpis.runwayMonths} mo`} tone={runTone} sub="months of core expenses" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Income vs expense (6 months)">
          <IncomeExpenseChart rows={series} />
        </Card>

        <Card
          title="Where the money went"
          action={
            <select className="input !min-h-[32px] !w-auto !py-1 text-xs" value={period} onChange={(e) => setPeriod(e.target.value as Period)} aria-label="Period">
              <option value="this">This month</option>
              <option value="last">Last month</option>
              <option value="3m">Last 3 months</option>
              <option value="fy">This FY</option>
            </select>
          }
        >
          {ranked.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted">No spending in this period.</p>
          ) : (
            <div className="grid items-center gap-2 sm:grid-cols-2">
              <CategoryDonut rows={ranked} />
              <div className="max-h-60 overflow-y-auto">
                <table className="w-full text-sm">
                  <tbody>
                    {ranked.slice(0, 10).map((r, i) => (
                      <tr key={r.category} className="cursor-pointer border-b border-line/60 last:border-0 hover:bg-surface2" onClick={() => navigate('transactions', { category: r.category, from: range.from, to: range.to, kind: 'spend', hideTransfers: '1' })}>
                        <td className="py-1.5 pr-2">
                          <span className="mr-2 inline-block h-2.5 w-2.5 rounded-full" style={{ background: colors.series[i % colors.series.length] }} />
                          {r.category}
                        </td>
                        <td className="num py-1.5 text-right">{money(r.paise, { decimals: false })}</td>
                        <td className="num w-12 py-1.5 text-right text-xs text-muted">{Math.round((r.paise / cat.spend) * 100)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </Card>

        <Card title={`Burn rate · ${monthShort}`}>
          <BurnChart rows={burn.rows} month={monthShort} />
          <p className="mt-2 text-xs text-muted">
            Spent {money(burn.spentSoFar, { decimals: false })} in {burn.dom} days · on track for <strong className="text-fg">{money(burn.projectedEnd, { decimals: false })}</strong>
            {burn.totalBudget > 0 && (
              <>
                {' '}
                vs budget {money(burn.totalBudget, { decimals: false })} ({burn.projectedEnd > burn.totalBudget ? <span className="text-bad">over by {money(burn.projectedEnd - burn.totalBudget, { decimals: false })}</span> : <span className="text-good">within budget</span>})
              </>
            )}
          </p>
        </Card>

        <Card title="Net worth & asset mix (12 months)">
          <NetWorthChart rows={nw} />
        </Card>

        <Card title="Subscription creep">
          {subs.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted">No recurring charges detected yet.</p>
          ) : (
            <>
              <SubscriptionCreepChart rows={creep} />
              <p className="mt-2 text-xs text-muted">
                {subs.length} recurring charges ≈ <strong className="text-fg">{money(subs.reduce((s, x) => s + x.typicalPaise, 0), { decimals: false })}</strong> / month: {subs.slice(0, 4).map((s) => s.merchant).join(', ')}
                {subs.length > 4 ? '…' : ''}
              </p>
            </>
          )}
        </Card>

        <Card title={`Top merchants · ${range.label}`}>
          {merchants.length === 0 ? <p className="py-6 text-center text-sm text-muted">No spending in this period.</p> : <MerchantBars rows={merchants} />}
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Budgets this month" action={<button className="btn btn-sm" onClick={() => navigate('planning')}>Manage</button>}>
          {budgets.length === 0 ? (
            <p className="text-sm text-muted">No budgets yet.</p>
          ) : (
            <div className="space-y-3">
              {budgets.map((b) => (
                <div key={b.id}>
                  <div className="mb-1 flex justify-between text-xs">
                    <span>{b.category}</span>
                    <span className={`num ${b.left < 0 ? 'text-bad' : 'text-muted'}`}>
                      {money(b.spent, { decimals: false })} / {money(b.budget, { decimals: false })}
                    </span>
                  </div>
                  <Progress pct={b.pct} />
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title="Upcoming">
          <ul className="space-y-2 text-sm">
            {cards
              .filter((c) => c.dueDate)
              .sort((a, b) => (a.dueDate as string).localeCompare(b.dueDate as string))
              .map((c) => (
                <li key={c.account.id} className="flex items-center justify-between gap-2">
                  <span>
                    {c.account.name} due
                    <span className="block text-[11px] text-muted">
                      {formatDate(c.dueDate as string)} · in {c.daysToDue} days
                    </span>
                  </span>
                  <span className={`num ${(c.daysToDue ?? 99) <= 5 && c.owedPaise > 0 ? 'text-warn' : ''}`}>{money(c.owedPaise)}</span>
                </li>
              ))}
            {subs
              .filter((s) => s.nextExpected >= today)
              .sort((a, b) => a.nextExpected.localeCompare(b.nextExpected))
              .slice(0, 4)
              .map((s) => (
                <li key={s.merchant} className="flex items-center justify-between gap-2">
                  <span>
                    {s.merchant} renews
                    <span className="block text-[11px] text-muted">≈ {formatDate(s.nextExpected)}</span>
                  </span>
                  <span className="num text-muted">{money(s.typicalPaise)}</span>
                </li>
              ))}
            {cards.every((c) => !c.dueDate) && subs.length === 0 && <li className="text-muted">Nothing due. Set a due day on your credit card in Accounts.</li>}
          </ul>
        </Card>

        <Card title="Recent transactions" action={<button className="btn btn-sm" onClick={() => navigate('transactions')}>All</button>}>
          <ul className="divide-y divide-line">
            {recent.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <span className="min-w-0">
                  <span className="block truncate">{t.merchant}</span>
                  <span className="block text-[11px] text-muted">
                    {formatDate(t.date)} · {t.category}
                  </span>
                </span>
                <span className={`num shrink-0 ${t.amountPaise < 0 ? '' : 'text-good'}`}>{money(t.amountPaise)}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
