import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend, Line, LineChart, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useApp } from '../lib/store';
import type { BurnRow } from '../lib/metrics';

/** Concrete colour values per theme (recharts needs real colours, not CSS variables). */
const PALETTES = {
  dark: { fg: '#e2e8f0', muted: '#94a3b8', grid: '#243252', tip: '#111a2e', good: '#4ade80', bad: '#f87171', warn: '#fbbf24', accent: '#2dd4bf', series: ['#2dd4bf', '#60a5fa', '#f472b6', '#fbbf24', '#a78bfa', '#fb923c', '#34d399', '#f87171', '#38bdf8', '#c084fc'] },
  light: { fg: '#0f172a', muted: '#64748b', grid: '#d8e0ec', tip: '#ffffff', good: '#16a34a', bad: '#dc2626', warn: '#b45309', accent: '#0d9488', series: ['#0d9488', '#2563eb', '#db2777', '#b45309', '#7c3aed', '#ea580c', '#059669', '#dc2626', '#0284c7', '#9333ea'] },
  contrast: { fg: '#ffffff', muted: '#e0e0e0', grid: '#6b6b6b', tip: '#000000', good: '#00ff8c', bad: '#ff6363', warn: '#ffc800', accent: '#ffdd00', series: ['#ffdd00', '#00e5ff', '#ff4fd8', '#00ff8c', '#ff9f1a', '#b388ff', '#ff6363', '#9cff57', '#ffffff', '#8ab4ff'] },
} as const;

export function useChartColors() {
  const { theme } = useApp();
  return PALETTES[theme];
}

function useTooltipStyle() {
  const c = useChartColors();
  return {
    contentStyle: { background: c.tip, border: `1px solid ${c.grid}`, borderRadius: 12, color: c.fg, fontSize: 12 },
    labelStyle: { color: c.muted },
    itemStyle: { color: c.fg },
  };
}

const H = 240;

export function IncomeExpenseChart({ rows }: { rows: { label: string; income: number; spend: number; net: number }[] }) {
  const c = useChartColors();
  const { compact, money } = useApp();
  const tip = useTooltipStyle();
  return (
    <ResponsiveContainer width="100%" height={H}>
      <ComposedChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid stroke={c.grid} strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="label" stroke={c.muted} fontSize={11} tickLine={false} />
        <YAxis stroke={c.muted} fontSize={11} tickLine={false} axisLine={false} width={52} tickFormatter={(v: number) => compact(v)} />
        <Tooltip {...tip} formatter={(v: number, name: string) => [money(v, { decimals: false }), name]} />
        <Legend wrapperStyle={{ fontSize: 12, color: c.muted }} />
        <Bar dataKey="income" name="Income" fill={c.good} radius={[4, 4, 0, 0]} />
        <Bar dataKey="spend" name="Spend" fill={c.bad} radius={[4, 4, 0, 0]} />
        <Line dataKey="net" name="Saved" stroke={c.accent} strokeWidth={2} dot={{ r: 3 }} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export function CategoryDonut({ rows }: { rows: { category: string; paise: number }[] }) {
  const c = useChartColors();
  const { money } = useApp();
  const tip = useTooltipStyle();
  const top = rows.slice(0, 8);
  const rest = rows.slice(8).reduce((s, r) => s + r.paise, 0);
  const data = rest > 0 ? [...top, { category: 'Other', paise: rest }] : top;
  return (
    <ResponsiveContainer width="100%" height={H}>
      <PieChart>
        <Pie data={data} dataKey="paise" nameKey="category" innerRadius={58} outerRadius={92} paddingAngle={2} stroke="none">
          {data.map((d, i) => (
            <Cell key={d.category} fill={c.series[i % c.series.length]} />
          ))}
        </Pie>
        <Tooltip {...tip} formatter={(v: number, name: string) => [money(v), name]} />
      </PieChart>
    </ResponsiveContainer>
  );
}

export function BurnChart({ rows, month }: { rows: BurnRow[]; month: string }) {
  const c = useChartColors();
  const { compact, money } = useApp();
  const tip = useTooltipStyle();
  const hasBudget = rows.some((r) => r.budget !== null);
  return (
    <ResponsiveContainer width="100%" height={H}>
      <LineChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid stroke={c.grid} strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="day" stroke={c.muted} fontSize={11} tickLine={false} />
        <YAxis stroke={c.muted} fontSize={11} tickLine={false} axisLine={false} width={52} tickFormatter={(v: number) => compact(v)} />
        <Tooltip {...tip} labelFormatter={(d) => `${d} ${month}`} formatter={(v: number, name: string) => [money(v, { decimals: false }), name]} />
        <Legend wrapperStyle={{ fontSize: 12, color: c.muted }} />
        <Line dataKey="actual" name="Spent so far" stroke={c.accent} strokeWidth={2.5} dot={false} connectNulls={false} />
        <Line dataKey="projected" name="Projected" stroke={c.warn} strokeWidth={2} strokeDasharray="5 4" dot={false} connectNulls={false} />
        {hasBudget && <Line dataKey="budget" name="Budget pace" stroke={c.muted} strokeWidth={1.5} dot={false} />}
      </LineChart>
    </ResponsiveContainer>
  );
}

export function NetWorthChart({ rows }: { rows: { label: string; Cash: number; Investments: number; 'EPF / PF': number; netWorth: number }[] }) {
  const c = useChartColors();
  const { compact, money } = useApp();
  const tip = useTooltipStyle();
  return (
    <ResponsiveContainer width="100%" height={H}>
      <ComposedChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid stroke={c.grid} strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="label" stroke={c.muted} fontSize={11} tickLine={false} />
        <YAxis stroke={c.muted} fontSize={11} tickLine={false} axisLine={false} width={56} tickFormatter={(v: number) => compact(v)} />
        <Tooltip {...tip} formatter={(v: number, name: string) => [money(v, { decimals: false }), name]} />
        <Legend wrapperStyle={{ fontSize: 12, color: c.muted }} />
        <Area type="monotone" dataKey="Cash" stackId="a" stroke={c.series[0]} fill={c.series[0]} fillOpacity={0.55} />
        <Area type="monotone" dataKey="Investments" stackId="a" stroke={c.series[1]} fill={c.series[1]} fillOpacity={0.55} />
        <Area type="monotone" dataKey="EPF / PF" stackId="a" stroke={c.series[4]} fill={c.series[4]} fillOpacity={0.55} />
        <Line type="monotone" dataKey="netWorth" name="Net worth" stroke={c.fg} strokeWidth={2} dot={false} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export function SubscriptionCreepChart({ rows }: { rows: { label: string; paise: number }[] }) {
  const c = useChartColors();
  const { compact, money } = useApp();
  const tip = useTooltipStyle();
  return (
    <ResponsiveContainer width="100%" height={180}>
      <AreaChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid stroke={c.grid} strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="label" stroke={c.muted} fontSize={11} tickLine={false} />
        <YAxis stroke={c.muted} fontSize={11} tickLine={false} axisLine={false} width={48} tickFormatter={(v: number) => compact(v)} />
        <Tooltip {...tip} formatter={(v: number) => [money(v), 'Subscriptions']} />
        <Area type="stepAfter" dataKey="paise" stroke={c.series[3]} fill={c.series[3]} fillOpacity={0.35} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function MerchantBars({ rows }: { rows: { merchant: string; paise: number }[] }) {
  const c = useChartColors();
  const { compact, money } = useApp();
  const tip = useTooltipStyle();
  return (
    <ResponsiveContainer width="100%" height={Math.max(160, rows.length * 34)}>
      <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 12, left: 8, bottom: 0 }}>
        <CartesianGrid stroke={c.grid} strokeDasharray="3 3" horizontal={false} />
        <XAxis type="number" stroke={c.muted} fontSize={11} tickLine={false} axisLine={false} tickFormatter={(v: number) => compact(v)} />
        <YAxis type="category" dataKey="merchant" stroke={c.muted} fontSize={11} tickLine={false} axisLine={false} width={86} />
        <Tooltip {...tip} formatter={(v: number) => [money(v), 'Spent']} cursor={{ fill: 'rgba(148,163,184,0.12)' }} />
        <Bar dataKey="paise" fill={c.series[1]} radius={[0, 4, 4, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export { ReferenceLine };
