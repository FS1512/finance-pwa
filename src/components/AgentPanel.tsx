import { useEffect, useRef, useState } from 'react';
import { ask, EXAMPLE_QUESTIONS, type AgentAnswer, type DraftTx } from '../agent/answer';
import { formatDate, monthKey, addMonthsKey, monthRange } from '../lib/dates';
import { saveRow } from '../lib/db';
import { hashForNew } from '../lib/hash';
import { newId } from '../lib/db';
import { periodTotals, rankedCategories } from '../lib/metrics';
import { navigate, useApp } from '../lib/store';
import type { Transaction } from '../lib/types';
import { Rich } from './ui';

interface Message {
  id: number;
  question: string;
  answer: AgentAnswer;
  dismissed?: boolean;
  saved?: boolean;
}

interface Props {
  open: boolean;
  onClose: () => void;
  onEditDraft: (d: DraftTx) => void;
  onOpenTx: (t: Transaction) => void;
}

export function AgentPanel({ open, onClose, onEditDraft, onOpenTx }: Props) {
  const { data, today, opts, money, settings, toast } = useApp();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const seq = useRef(0);

  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 50);
  }, [open]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, open]);

  useEffect(() => {
    if (!open) return;
    const fn = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, [open, onClose]);

  const ctx = { data, today, opts, fmt: (p: number) => money(p) };

  function submit(q: string) {
    const question = q.trim();
    if (!question) return;
    const answer = ask(question, ctx);
    setMessages((m) => [...m, { id: ++seq.current, question, answer }]);
    setInput('');
  }

  async function saveDraft(msg: Message) {
    const d = msg.answer.draft;
    if (!d) return;
    if (!d.accountId) return toast('Add an account first (Accounts tab).', 'error');
    const existing = new Set(data.transactions.map((t) => t.hash));
    const hash = hashForNew({ date: d.date, amountPaise: d.amountPaise, merchant: d.merchant, accountId: d.accountId, refNo: '' }, existing);
    await saveRow('transactions', {
      id: newId(),
      date: d.date,
      amountPaise: d.amountPaise,
      accountId: d.accountId,
      merchant: d.merchant,
      description: d.description,
      category: d.category,
      mode: d.mode,
      tags: [],
      isTransfer: false,
      isRefund: false,
      refNo: '',
      hash,
    });
    setMessages((m) => m.map((x) => (x.id === msg.id ? { ...x, saved: true } : x)));
    toast('Saved to your ledger');
  }

  /** Optional, opt-in: sends only the question + compact monthly/category totals (no merchants or transactions). */
  async function askLlm(question: string) {
    const llm = settings.llm;
    if (!llm.enabled || !llm.apiKey) return toast('Enable the external LLM and add a key in Settings first.', 'error');
    setBusy(true);
    try {
      const cur = monthKey(today);
      const months = [5, 4, 3, 2, 1, 0].map((k) => {
        const key = addMonthsKey(cur, -k);
        const r = monthRange(key);
        const t = periodTotals(data.transactions, r.from, r.to, opts);
        return { month: key, income_inr: t.income / 100, spend_inr: t.spend / 100, top_categories: rankedCategories(t.byCategory).slice(0, 5).map((c) => ({ c: c.category, inr: c.paise / 100 })) };
      });
      const res = await fetch(llm.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${llm.apiKey}` },
        body: JSON.stringify({
          model: llm.model,
          messages: [
            { role: 'system', content: 'You are a concise personal-finance assistant for an Indian user. Answer only from the JSON summary. Amounts are in INR.' },
            { role: 'user', content: `${question}\n\nSummary:\n${JSON.stringify(months)}` },
          ],
        }),
      });
      if (!res.ok) throw new Error(`LLM request failed (${res.status})`);
      const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      const text = json.choices?.[0]?.message?.content?.trim() || 'The model returned an empty answer.';
      setMessages((m) => [...m, { id: ++seq.current, question: `🌐 ${question}`, answer: { intent: 'help', text, note: 'Answered by your external LLM using a monthly summary only.' } }]);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'LLM request failed', 'error');
    } finally {
      setBusy(false);
    }
  }

  if (!open) return null;
  const txById = new Map(data.transactions.map((t) => [t.id, t]));
  const accName = (id: string) => data.accounts.find((a) => a.id === id)?.name ?? '—';

  return (
    <div className="fixed inset-0 z-40 flex justify-end" role="dialog" aria-modal="true" aria-label="Ask your finances">
      <button className="absolute inset-0 bg-black/50" aria-label="Close assistant" onClick={onClose} />
      <aside className="safe-bottom relative flex h-full w-full flex-col border-l border-line bg-bg sm:max-w-md">
        <header className="safe-top flex items-center justify-between border-b border-line px-4 py-3">
          <div>
            <h2 className="text-base font-semibold">Ask your money</h2>
            <p className="text-[11px] text-muted">Offline · private · answers come from data on this device</p>
          </div>
          <button className="btn btn-sm" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {messages.length === 0 && (
            <div>
              <p className="mb-2 text-sm text-muted">Try asking:</p>
              <div className="flex flex-wrap gap-2">
                {EXAMPLE_QUESTIONS.map((q) => (
                  <button key={q} className="chip hover:border-accent" onClick={() => submit(q)}>
                    {q}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m) => (
            <div key={m.id} className="space-y-2">
              <div className="ml-8 rounded-2xl rounded-tr-sm bg-accent px-3 py-2 text-sm text-accent-fg">{m.question}</div>
              <div className="mr-4 space-y-2 rounded-2xl rounded-tl-sm border border-line bg-surface p-3 text-sm">
                <p>
                  <Rich text={m.answer.text} />
                </p>
                {m.answer.bullets && (
                  <ul className="space-y-1 text-[13px] text-muted">
                    {m.answer.bullets.map((b, i) => (
                      <li key={i}>• {b}</li>
                    ))}
                  </ul>
                )}

                {m.answer.draft && !m.dismissed && !m.saved && (
                  <div className="space-y-2 rounded-xl border border-accent/50 bg-surface2 p-3">
                    <div className="num text-lg font-semibold">{money(m.answer.draft.amountPaise)}</div>
                    <div className="text-xs text-muted">
                      {m.answer.draft.merchant} · {m.answer.draft.category} · {m.answer.draft.mode}
                      <br />
                      {formatDate(m.answer.draft.date)} · {accName(m.answer.draft.accountId)}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button className="btn btn-primary btn-sm" onClick={() => saveDraft(m)}>
                        Confirm &amp; save
                      </button>
                      <button
                        className="btn btn-sm"
                        onClick={() => {
                          onEditDraft(m.answer.draft as DraftTx);
                          onClose();
                        }}
                      >
                        Edit
                      </button>
                      <button className="btn btn-sm" onClick={() => setMessages((all) => all.map((x) => (x.id === m.id ? { ...x, dismissed: true } : x)))}>
                        Discard
                      </button>
                    </div>
                  </div>
                )}
                {m.saved && <p className="text-xs text-good">✓ Saved to your ledger.</p>}
                {m.dismissed && <p className="text-xs text-muted">Discarded — nothing was saved.</p>}

                {m.answer.txIds && m.answer.txIds.length > 0 && (
                  <div className="divide-y divide-line overflow-hidden rounded-xl border border-line">
                    {m.answer.txIds.map((id) => {
                      const t = txById.get(id);
                      if (!t) return null;
                      return (
                        <button key={id} className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-surface2" onClick={() => onOpenTx(t)}>
                          <span className="min-w-0">
                            <span className="block truncate text-[13px]">{t.merchant}</span>
                            <span className="block text-[11px] text-muted">
                              {formatDate(t.date)} · {t.category}
                            </span>
                          </span>
                          <span className={`num shrink-0 text-[13px] ${t.amountPaise < 0 ? 'text-fg' : 'text-good'}`}>{money(t.amountPaise)}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
                {m.answer.drill && (
                  <button
                    className="btn btn-sm"
                    onClick={() => {
                      const d = m.answer.drill!;
                      navigate('transactions', {
                        from: d.from,
                        to: d.to,
                        category: d.category,
                        merchant: d.merchant,
                        mode: d.mode,
                        accountId: d.accountId,
                        q: d.q,
                        kind: d.kind,
                        hideTransfers: d.hideTransfers ? '1' : undefined,
                      });
                      onClose();
                    }}
                  >
                    See all matching transactions →
                  </button>
                )}
                {m.answer.suggestions && (
                  <div className="flex flex-wrap gap-2">
                    {m.answer.suggestions.map((q) => (
                      <button key={q} className="chip hover:border-accent" onClick={() => submit(q)}>
                        {q}
                      </button>
                    ))}
                  </div>
                )}
                {m.answer.note && <p className="text-[11px] text-muted">{m.answer.note}</p>}
                {m.answer.intent === 'help' && settings.llm.enabled && !m.answer.note && (
                  <button className="btn btn-sm" disabled={busy} onClick={() => askLlm(m.question)}>
                    {busy ? 'Asking…' : 'Ask my external LLM instead'}
                  </button>
                )}
              </div>
            </div>
          ))}
          <div ref={endRef} />
        </div>

        <form
          className="flex gap-2 border-t border-line p-3"
          onSubmit={(e) => {
            e.preventDefault();
            submit(input);
          }}
        >
          <input ref={inputRef} className="input" placeholder="Ask about spending, budgets, dues…" value={input} onChange={(e) => setInput(e.target.value)} aria-label="Your question" />
          <button className="btn btn-primary" type="submit">
            Ask
          </button>
        </form>
      </aside>
    </div>
  );
}
