import { useEffect, useState } from "react";
import { Send, Sparkles } from "lucide-react";
import { monthLabel, previousMonths, recurringCharges, rowsInMonth, summarize } from "../../lib/expenses/stats.js";
import { SectionHead } from "../ui.jsx";

// ─── AI helpers ──────────────────────────────────────────────────────────────
// Requests go through the local server, which holds the API key (.env).
let statusPromise = null;
export function useAIStatus() {
  const [s, setS] = useState({ enabled: false, checked: false });
  useEffect(() => {
    statusPromise ||= fetch("/api/ai/status").then((r) => r.json()).catch(() => ({ enabled: false }));
    statusPromise.then((v) => setS({ ...v, checked: true }));
  }, []);
  return s;
}
export async function askAI({ system, messages, maxTokens }) {
  const r = await fetch("/api/ai", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ system, messages, maxTokens }) });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b.error || `HTTP ${r.status}`);
  return b.text;
}

// Compact summary of the data for the model: six months of totals, this month's
// biggest charges, budgets and recurring bills. Individual descriptions stay local
// except the month's largest charges.
function buildContext(x, month) {
  const months = [...previousMonths(x.rows, month, 5)].reverse().concat(month);
  const r2 = (n) => Math.round(n);
  const monthly = months.map((m) => {
    const s = summarize(rowsInMonth(x.rows, m));
    return { month: m, income: r2(s.income), spent: r2(s.spend), invested: r2(s.invested), byCategory: Object.fromEntries(Object.entries(s.byCategory).map(([k, v]) => [k, r2(v)])) };
  });
  const biggest = rowsInMonth(x.rows, month).filter((r) => r.type === "expense").sort((a, b) => b.amount - a.amount).slice(0, 15)
    .map((r) => ({ date: r.t.date, merchant: r.name, category: r.category, amount: +r.amount.toFixed(2) }));
  const recurring = recurringCharges(x.rows).filter((r) => r.active).map((r) => ({ merchant: r.name, amount: +r.median.toFixed(2), category: r.category }));
  const p = x.profile;
  const pay = p.grossPaycheck ? { grossPaycheck: p.grossPaycheck, payPeriodsPerYear: p.payPeriods, bonusPct: p.bonusPct, esppPerPaycheck: p.esppPerPaycheck } : undefined;
  return JSON.stringify({ today: new Date().toISOString().slice(0, 10), viewingMonth: month, dataThrough: x.lastDate, monthly, biggestChargesThisMonth: biggest, budgets: x.budgets, recurring, pay, notes: p.notes || undefined });
}

const SUGGESTIONS = [
  "Where could I cut back next month?",
  "How does this month compare with my usual?",
  "Which subscriptions should I reconsider?",
  "What savings rate am I on track for this year?",
];

// Minimal formatting for model answers: paragraphs, bullets and **bold**
function Answer({ text }) {
  const bold = (s) => s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith("**") ? <strong key={i}>{p.slice(2, -2)}</strong> : p));
  const blocks = text.trim().split(/\n{2,}/);
  return (
    <div style={{ display: "grid", gap: 8, fontSize: 14, lineHeight: 1.55, color: "var(--text-2)", maxWidth: 760 }}>
      {blocks.map((b, i) => {
        const lines = b.split("\n");
        if (lines.every((l) => /^\s*([-*•]|\d+\.)\s/.test(l))) {
          return <ul key={i} style={{ margin: 0, paddingLeft: 20 }}>{lines.map((l, j) => <li key={j}>{bold(l.replace(/^\s*([-*•]|\d+\.)\s/, ""))}</li>)}</ul>;
        }
        return <p key={i} style={{ margin: 0 }}>{lines.map((l, j) => <span key={j}>{bold(l.replace(/^#+\s*/, ""))}{j < lines.length - 1 && <br />}</span>)}</p>;
      })}
    </div>
  );
}

export function AskBox({ x, month }) {
  const ai = useAIStatus();
  const [q, setQ] = useState("");
  const [thread, setThread] = useState([]); // [{ role, content }]
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  const ask = async (question) => {
    const text = (question ?? q).trim();
    if (!text || busy) return;
    const next = [...thread, { role: "user", content: text }];
    setThread(next); setQ(""); setBusy(true); setErr(null);
    try {
      const answer = await askAI({
        system: "You are a thoughtful personal finance assistant inside the user's own budgeting app. Answer from the data provided, cite specific numbers, keep it under 200 words unless asked for more, and be direct. Amounts are US dollars; spending excludes transfers between the user's accounts. Data: " + buildContext(x, month),
        messages: next, maxTokens: 1200,
      });
      setThread([...next, { role: "assistant", content: answer }]);
    } catch (e) { setErr(e.message); setThread(thread); setQ(text); }
    setBusy(false);
  };

  if (!ai.checked) return null;
  return (
    <section className="panel" style={{ padding: 18 }}>
      <SectionHead title="Ask about your spending" sub={ai.enabled ? `Uses ${monthLabel(month, { month: "long" })} and the five months before it` : null} />
      {!ai.enabled ? (
        <p style={{ margin: 0, fontSize: 13.5, color: "var(--text-3)" }}>
          To turn this on, add a line <code>ANTHROPIC_API_KEY=your-key</code> to a file named <code>.env</code> in the ledger folder. The key stays on your computer and is never committed.
        </p>
      ) : (
        <div style={{ display: "grid", gap: 14 }}>
          {thread.map((m, i) => m.role === "user"
            ? <div key={i} style={{ fontSize: 14, fontWeight: 500 }}>{m.content}</div>
            : <Answer key={i} text={m.content} />)}
          {busy && <div style={{ fontSize: 13, color: "var(--text-3)", display: "flex", gap: 6, alignItems: "center" }}><Sparkles size={14} /> Thinking</div>}
          {err && <div style={{ fontSize: 13, color: "var(--down)" }}>{err}</div>}
          {!thread.length && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {SUGGESTIONS.map((s) => <button key={s} className="btn" onClick={() => ask(s)}>{s}</button>)}
            </div>
          )}
          <div style={{ display: "flex", gap: 8 }}>
            <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && ask()}
              placeholder={thread.length ? "Ask a follow-up" : "Ask anything about your spending"} aria-label="Question" style={{ flex: 1, padding: "8px 12px" }} />
            <button className="btn btn-primary" onClick={() => ask()} disabled={busy || !q.trim()} aria-label="Ask"><Send size={14} /></button>
            {thread.length > 0 && <button className="btn btn-ghost" onClick={() => setThread([])}>Clear</button>}
          </div>
        </div>
      )}
    </section>
  );
}
