import { useEffect, useState, type ReactNode } from 'react';
import { AgentPanel } from './components/AgentPanel';
import { TxForm, type TxDraft } from './components/TxForm';
import { navigate, useApp, useRoute, type Page } from './lib/store';
import { Accounts } from './pages/Accounts';
import { Dashboard } from './pages/Dashboard';
import { Import } from './pages/Import';
import { Investments } from './pages/Investments';
import { Planning } from './pages/Planning';
import { Settings } from './pages/Settings';
import { Transactions } from './pages/Transactions';
import type { Transaction } from './lib/types';

const ICONS: Record<string, string> = {
  dashboard: 'M3 12l9-8 9 8M5 10v10h5v-6h4v6h5V10',
  transactions: 'M4 6h16M4 12h16M4 18h10',
  accounts: 'M3 7h18v12H3zM3 11h18M7 15h3',
  investments: 'M4 19V9m6 10V5m6 14v-7m4 7H2',
  planning: 'M12 3v9l6 3M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
  import: 'M12 3v12m0 0l-4-4m4 4l4-4M4 19h16',
  settings: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19 12a7 7 0 00-.1-1.2l2-1.5-2-3.4-2.3 1a7 7 0 00-2-1.2L14.2 3h-4l-.4 2.7a7 7 0 00-2 1.2l-2.3-1-2 3.4 2 1.5A7 7 0 005 12c0 .4 0 .8.1 1.2l-2 1.5 2 3.4 2.3-1c.6.5 1.3.9 2 1.2l.4 2.7h4l.4-2.7c.7-.3 1.4-.7 2-1.2l2.3 1 2-3.4-2-1.5c.1-.4.1-.8.1-1.2z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  ask: 'M8 10h8M8 14h5M21 12a9 9 0 01-13.5 7.8L3 21l1.3-4.4A9 9 0 1121 12z',
  plus: 'M12 5v14M5 12h14',
};

export function Icon({ name, className = 'h-5 w-5' }: { name: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d={ICONS[name] ?? ''} />
    </svg>
  );
}

const NAV: { page: Page; label: string }[] = [
  { page: 'dashboard', label: 'Dashboard' },
  { page: 'transactions', label: 'Transactions' },
  { page: 'accounts', label: 'Accounts' },
  { page: 'investments', label: 'Investments' },
  { page: 'planning', label: 'Budgets & goals' },
  { page: 'import', label: 'Import' },
  { page: 'settings', label: 'Settings & sync' },
];

const BOTTOM: { page: Page; label: string; icon: string }[] = [
  { page: 'dashboard', label: 'Home', icon: 'dashboard' },
  { page: 'transactions', label: 'Ledger', icon: 'transactions' },
  { page: 'planning', label: 'Plan', icon: 'planning' },
  { page: 'investments', label: 'Invest', icon: 'investments' },
  { page: 'more', label: 'More', icon: 'more' },
];

function MorePage() {
  const items: { page: Page; label: string; icon: string; desc: string }[] = [
    { page: 'accounts', label: 'Accounts & cards', icon: 'accounts', desc: 'Banks, wallets, credit cards, cash' },
    { page: 'import', label: 'Import statements', icon: 'import', desc: 'CSV or PDF, parsed on this device' },
    { page: 'settings', label: 'Settings & sync', icon: 'settings', desc: 'Backup, sync, theme, rules, data' },
  ];
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-semibold">More</h1>
      {items.map((i) => (
        <button key={i.page} onClick={() => navigate(i.page)} className="card flex w-full items-center gap-3 text-left">
          <Icon name={i.icon} className="h-6 w-6 text-accent" />
          <span>
            <span className="block font-medium">{i.label}</span>
            <span className="block text-xs text-muted">{i.desc}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

export default function App() {
  const route = useRoute();
  const { ready, toastMsg } = useApp();
  const [askOpen, setAskOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [formInitial, setFormInitial] = useState<TxDraft | null>(null);

  const openForm = (initial: TxDraft | null = null) => {
    setFormInitial(initial);
    setFormOpen(true);
  };

  // Ctrl+K / Cmd+K command bar
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setAskOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, []);

  const page: ReactNode = (() => {
    switch (route.page) {
      case 'transactions':
        return <Transactions params={route.params} onEdit={(t) => openForm(t)} onAdd={() => openForm(null)} />;
      case 'accounts':
        return <Accounts />;
      case 'investments':
        return <Investments />;
      case 'planning':
        return <Planning />;
      case 'import':
        return <Import />;
      case 'settings':
        return <Settings />;
      case 'more':
        return <MorePage />;
      default:
        return <Dashboard onAdd={() => openForm(null)} />;
    }
  })();

  const active = route.page === 'more' ? 'more' : route.page;

  return (
    <div className="flex h-full">
      {/* desktop sidebar */}
      <aside className="safe-top hidden w-60 shrink-0 flex-col border-r border-line bg-surface p-3 md:flex">
        <div className="mb-4 flex items-center gap-2 px-2 pt-2">
          <img src="./favicon.svg" alt="" className="h-8 w-8" />
          <div>
            <div className="text-sm font-semibold leading-tight">Finance</div>
            <div className="text-[11px] text-muted">private · offline</div>
          </div>
        </div>
        <nav className="flex-1 space-y-1" aria-label="Main">
          {NAV.map((n) => (
            <button
              key={n.page}
              onClick={() => navigate(n.page)}
              aria-current={active === n.page ? 'page' : undefined}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm ${active === n.page ? 'bg-accent text-accent-fg' : 'text-muted hover:bg-surface2 hover:text-fg'}`}
            >
              <Icon name={n.page === 'planning' ? 'planning' : n.page} />
              {n.label}
            </button>
          ))}
        </nav>
        <button className="btn mt-2 justify-between" onClick={() => setAskOpen(true)}>
          <span className="flex items-center gap-2">
            <Icon name="ask" /> Ask
          </span>
          <kbd className="rounded border border-line px-1.5 text-[11px] text-muted">Ctrl K</kbd>
        </button>
        <button className="btn btn-primary mt-2" onClick={() => openForm(null)}>
          <Icon name="plus" /> Add transaction
        </button>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* mobile top bar */}
        <header className="safe-top flex items-center justify-between border-b border-line bg-surface px-4 py-2 md:hidden">
          <div className="flex items-center gap-2">
            <img src="./favicon.svg" alt="" className="h-7 w-7" />
            <span className="text-sm font-semibold">Finance</span>
          </div>
          <button className="btn btn-sm" onClick={() => setAskOpen(true)} aria-label="Ask your money">
            <Icon name="ask" className="h-4 w-4" /> Ask
          </button>
        </header>

        <main className="flex-1 overflow-y-auto px-4 pb-28 pt-4 md:px-8 md:pb-10 md:pt-6">
          <div className="mx-auto max-w-6xl">{ready ? page : <p className="text-sm text-muted">Loading your data…</p>}</div>
        </main>

        {/* mobile bottom nav + FAB */}
        <button className="btn btn-primary fixed bottom-24 right-4 z-30 h-14 w-14 rounded-full !p-0 shadow-xl md:hidden" aria-label="Add transaction" onClick={() => openForm(null)}>
          <Icon name="plus" className="h-6 w-6" />
        </button>
        <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-surface md:hidden" aria-label="Main">
          {BOTTOM.map((b) => {
            const isActive = active === b.page || (b.page === 'more' && ['accounts', 'import', 'settings', 'more'].includes(active));
            return (
              <button key={b.page} onClick={() => navigate(b.page)} aria-current={isActive ? 'page' : undefined} className={`flex flex-col items-center gap-0.5 py-2 text-[11px] ${isActive ? 'text-accent' : 'text-muted'}`}>
                <Icon name={b.icon} />
                {b.label}
              </button>
            );
          })}
        </nav>
      </div>

      <AgentPanel
        open={askOpen}
        onClose={() => setAskOpen(false)}
        onEditDraft={(d) => openForm({ ...d, tags: [] })}
        onOpenTx={(t: Transaction) => {
          setAskOpen(false);
          openForm(t);
        }}
      />
      <TxForm open={formOpen} onClose={() => setFormOpen(false)} initial={formInitial} />

      {toastMsg && (
        <div
          role="status"
          className={`fixed inset-x-4 bottom-24 z-[60] mx-auto max-w-sm rounded-xl border px-4 py-2.5 text-center text-sm shadow-xl md:bottom-6 ${toastMsg.tone === 'error' ? 'border-bad bg-surface text-bad' : 'border-accent bg-surface text-fg'}`}
        >
          {toastMsg.message}
        </div>
      )}
    </div>
  );
}
