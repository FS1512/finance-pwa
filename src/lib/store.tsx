import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ensureDefaults, loadAll } from './db';
import { todayISO } from './dates';
import { formatCompact, formatMoney } from './money';
import type { Opts } from './metrics';
import { emptyData, type Data } from './types';

/* ------------------------------ settings ------------------------------ */

export type ThemeChoice = 'system' | 'dark' | 'light' | 'contrast';

export interface LlmSettings {
  enabled: boolean;
  endpoint: string;
  apiKey: string;
  model: string;
}

export interface Settings {
  indian: boolean;
  includeTransfers: boolean;
  theme: ThemeChoice;
  llm: LlmSettings;
}

const SETTINGS_KEY = 'fd.settings';
const DEFAULT_SETTINGS: Settings = {
  indian: true,
  includeTransfers: false,
  theme: 'system',
  llm: { enabled: false, endpoint: 'https://api.openai.com/v1/chat/completions', apiKey: '', model: 'gpt-4o-mini' },
};

function loadSettings(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
    return { ...DEFAULT_SETTINGS, ...raw, llm: { ...DEFAULT_SETTINGS.llm, ...(raw.llm ?? {}) } };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

interface AppCtx {
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
  data: Data;
  ready: boolean;
  today: string;
  opts: Opts;
  /** resolved visual theme (never 'system') */
  theme: 'dark' | 'light' | 'contrast';
  money: (paise: number, o?: { decimals?: boolean; showPlus?: boolean }) => string;
  compact: (paise: number) => string;
  toast: (message: string, tone?: 'ok' | 'error') => void;
  toastMsg: { message: string; tone: 'ok' | 'error' } | null;
}

const Ctx = createContext<AppCtx | null>(null);

export function useApp(): AppCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside provider');
  return v;
}

function systemTheme(): 'dark' | 'light' {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [sysTheme, setSysTheme] = useState<'dark' | 'light'>(systemTheme);
  const [today, setToday] = useState(todayISO());
  const [toastMsg, setToastMsg] = useState<AppCtx['toastMsg']>(null);

  useEffect(() => {
    void ensureDefaults();
  }, []);

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: light)');
    if (!mq) return;
    const fn = () => setSysTheme(mq.matches ? 'light' : 'dark');
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, []);

  // roll "today" over at midnight / when the app is reopened
  useEffect(() => {
    const tick = () => setToday(todayISO());
    const id = window.setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);

  const theme: AppCtx['theme'] = settings.theme === 'system' ? sysTheme : settings.theme;
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    meta?.setAttribute('content', theme === 'light' ? '#f4f7fb' : theme === 'contrast' ? '#000000' : '#0b1220');
  }, [theme]);

  const update = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  const live = useLiveQuery(() => loadAll(), [], undefined);
  const data = live ?? emptyData();

  const toast = useCallback((message: string, tone: 'ok' | 'error' = 'ok') => {
    setToastMsg({ message, tone });
    window.setTimeout(() => setToastMsg((cur) => (cur && cur.message === message ? null : cur)), 3800);
  }, []);

  const value = useMemo<AppCtx>(
    () => ({
      settings,
      update,
      data,
      ready: live !== undefined,
      today,
      opts: { includeTransfers: settings.includeTransfers },
      theme,
      money: (p, o) => formatMoney(p, { indian: settings.indian, ...o }),
      compact: (p) => formatCompact(p, settings.indian),
      toast,
      toastMsg,
    }),
    [settings, update, data, live, today, theme, toast, toastMsg]
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/* ------------------------------ hash router ------------------------------ */

export type Page = 'dashboard' | 'transactions' | 'accounts' | 'investments' | 'planning' | 'import' | 'settings' | 'more';
const PAGES: Page[] = ['dashboard', 'transactions', 'accounts', 'investments', 'planning', 'import', 'settings', 'more'];

export interface Route {
  page: Page;
  params: URLSearchParams;
}

function parseHash(): Route {
  const raw = window.location.hash.replace(/^#\/?/, '');
  const [path, query = ''] = raw.split('?');
  const page = (PAGES as string[]).includes(path) ? (path as Page) : 'dashboard';
  return { page, params: new URLSearchParams(query) };
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(parseHash);
  useEffect(() => {
    const fn = () => setRoute(parseHash());
    window.addEventListener('hashchange', fn);
    return () => window.removeEventListener('hashchange', fn);
  }, []);
  return route;
}

export function navigate(page: Page, params?: Record<string, string | undefined>): void {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params ?? {})) if (v) q.set(k, v);
  const qs = q.toString();
  window.location.hash = `#/${page}${qs ? `?${qs}` : ''}`;
}
