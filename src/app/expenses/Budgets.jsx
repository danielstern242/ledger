import { useMemo, useState } from "react";
import { categoryColor, SPEND_CATEGORIES } from "../../lib/expenses/engine.js";
import { previousMonths, rowsInMonth, spendByCategory, suggestedBudget, monthLabel } from "../../lib/expenses/stats.js";
import { Money, SectionHead, money, pct, usePrivacy } from "../ui.jsx";
import { MonthNav } from "./Expenses.jsx";

// Monthly targets per category, this month's progress and six months of history.
// Suggestions are the median of your last three months, so no AI is needed.
export function Budgets({ x, month, setMonth }) {
  const hidden = usePrivacy();
  const [draft, setDraft] = useState({});
  const spent = useMemo(() => spendByCategory(rowsInMonth(x.rows, month)), [x.rows, month]);
  const history = useMemo(() => {
    const ms = [...previousMonths(x.rows, month, 5)].reverse();
    return { months: ms, by: ms.map((m) => spendByCategory(rowsInMonth(x.rows, m))) };
  }, [x.rows, month]);
  const suggestions = useMemo(() => Object.fromEntries(SPEND_CATEGORIES.map((c) => [c, suggestedBudget(x.rows, month, c)])), [x.rows, month]);

  const cats = SPEND_CATEGORIES.filter((c) => x.budgets[c] || spent[c] || history.by.some((h) => h[c]));
  const totalBudget = cats.reduce((s, c) => s + (x.budgets[c] || 0), 0);
  const totalSpent = cats.reduce((s, c) => s + (spent[c] || 0), 0);
  const unbudgeted = cats.filter((c) => !x.budgets[c] && spent[c]).reduce((s, c) => s + spent[c], 0);
  const over = cats.filter((c) => x.budgets[c] && (spent[c] || 0) > x.budgets[c]);

  const commit = (c) => {
    if (!(c in draft)) return;
    const v = Number(draft[c]);
    const next = { ...x.budgets };
    if (v > 0) next[c] = Math.round(v); else delete next[c];
    x.setBudgets(next);
    setDraft((d) => { const n = { ...d }; delete n[c]; return n; });
  };
  const fillEmpty = () => {
    const next = { ...x.budgets };
    cats.forEach((c) => { if (!next[c] && suggestions[c]) next[c] = suggestions[c]; });
    x.setBudgets(next);
  };
  const emptyWithSuggestion = cats.filter((c) => !x.budgets[c] && suggestions[c]).length;

  return (
    <div style={{ display: "grid", gap: 20, gridTemplateColumns: "minmax(0, 1fr)" }}>
      <section style={{ display: "grid", gap: 10 }}>
        <MonthNav months={x.months} month={month} setMonth={setMonth} />
        <p style={{ fontSize: 17, margin: 0, maxWidth: 820, lineHeight: 1.5 }}>
          {totalBudget > 0 ? (
            <>You spent <span className="fig" style={{ fontWeight: 500 }}>{money(totalSpent - unbudgeted, { hidden, digits: 0 })}</span> of a{" "}
              <span className="fig">{money(totalBudget, { hidden, digits: 0 })}</span> budget in {monthLabel(month, { month: "long" })}
              {over.length ? <>, going over in {over.length === 1 ? over[0] : `${over.length} categories`}</> : ", staying within every category"}.
              {unbudgeted > 0 && <> Another <span className="fig">{money(unbudgeted, { hidden, digits: 0 })}</span> went to categories without a budget.</>}</>
          ) : "Set a monthly budget for the categories you want to keep an eye on."}
        </p>
      </section>

      <section className="panel" style={{ padding: "18px 18px 8px" }}>
        <SectionHead title="Monthly budgets" sub="Suggested amounts are your median over the last three months">
          {emptyWithSuggestion > 0 && <button className="btn" onClick={fillEmpty}>Use suggestions for {emptyWithSuggestion} empty</button>}
        </SectionHead>
        <div style={{ overflowX: "auto" }}>
          <table className="v2-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5, minWidth: 760 }}>
            <thead>
              <tr>
                <th style={{ textAlign: "left" }}>Category</th>
                <th style={{ width: 120 }}>Budget</th>
                <th style={{ textAlign: "left", width: "24%" }}>{monthLabel(month, { month: "long" })}</th>
                <th>Spent</th>
                {history.months.map((m) => <th key={m} style={{ width: 64 }}>{monthLabel(m, { month: "short" })}</th>)}
                <th style={{ width: 110 }}>Suggested</th>
              </tr>
            </thead>
            <tbody>
              {cats.map((c) => {
                const b = x.budgets[c] || 0, s = spent[c] || 0, ratio = b ? s / b : null;
                return (
                  <tr key={c} style={{ cursor: "default" }}>
                    <td style={{ textAlign: "left" }}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><span style={{ width: 9, height: 9, borderRadius: 2, background: categoryColor(c) }} />{c}</span>
                    </td>
                    <td>
                      <input type="number" min="0" step="5" aria-label={`${c} budget`} value={draft[c] ?? (b || "")} placeholder="—"
                        onChange={(e) => setDraft({ ...draft, [c]: e.target.value })} onBlur={() => commit(c)} onKeyDown={(e) => e.key === "Enter" && e.target.blur()}
                        style={{ width: 90, padding: "5px 8px", textAlign: "right" }} />
                    </td>
                    <td style={{ textAlign: "left" }}>
                      {b > 0 && (
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <div style={{ flex: 1, height: 6, background: "var(--panel-raised)", borderRadius: 3 }}>
                            <div style={{ width: `${Math.min(100, ratio * 100)}%`, height: "100%", borderRadius: 3, background: ratio > 1 ? "var(--down)" : ratio > 0.9 ? "var(--cat-4)" : "var(--accent)" }} />
                          </div>
                          <span className={`fig keep-visible ${ratio > 1 ? "down" : ""}`} style={{ width: 44, fontSize: 12.5, color: ratio > 1 ? undefined : "var(--text-3)" }}>{pct(ratio * 100, { signed: false, digits: 0 })}</span>
                        </div>
                      )}
                    </td>
                    <td><Money value={s} digits={0} className={b && s > b ? "down" : ""} /></td>
                    {history.by.map((h, i) => (
                      <td key={i} style={{ color: b && (h[c] || 0) > b ? "var(--down)" : "var(--text-3)" }}><Money value={h[c] || 0} digits={0} /></td>
                    ))}
                    <td>
                      {suggestions[c] != null && suggestions[c] !== b ? (
                        <button className="btn btn-ghost" style={{ padding: "3px 8px" }} title="Use this amount" onClick={() => x.setBudgets({ ...x.budgets, [c]: suggestions[c] })}>
                          <Money value={suggestions[c]} digits={0} />
                        </button>
                      ) : <span className="faint">—</span>}
                    </td>
                  </tr>
                );
              })}
              <tr className="v2-group" style={{ cursor: "default" }}>
                <td style={{ textAlign: "left" }}>Total</td>
                <td><Money value={totalBudget} digits={0} /></td>
                <td />
                <td><Money value={totalSpent} digits={0} /></td>
                {history.by.map((h, i) => <td key={i}><Money value={cats.reduce((s, c) => s + (h[c] || 0), 0)} digits={0} /></td>)}
                <td />
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
