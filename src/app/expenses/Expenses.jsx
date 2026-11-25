import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Upload } from "lucide-react";
import { Seg } from "../ui.jsx";
import { Month } from "./Month.jsx";
import { Transactions } from "./Transactions.jsx";
import { Budgets } from "./Budgets.jsx";
import { Trends } from "./Trends.jsx";

export const EXPENSE_TABS = [
  { id: "month", label: "Month" },
  { id: "transactions", label: "Transactions" },
  { id: "budgets", label: "Budgets" },
  { id: "trends", label: "Trends" },
];

const fmtDate = (d) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

export function Expenses({ x, sub, setSub, onImport, onToast }) {
  const review = x.transactions.filter((t) => t.needsReview).length;
  const tabs = EXPENSE_TABS.map((t) => (t.id === "transactions" && review ? { ...t, label: `Transactions (${review})` } : t));
  // Month picked on one sub-tab carries to the others
  const [month, setMonth] = useState(null);
  useEffect(() => { if (!month && x.months.length) setMonth(x.months[x.months.length - 1]); }, [x.months, month]);

  if (!x.loaded) return null;
  if (!x.transactions.length) {
    return (
      <div className="panel" style={{ padding: "56px 24px", textAlign: "center", maxWidth: 560, margin: "40px auto" }}>
        <h2 style={{ fontSize: 22, fontWeight: 400, margin: "0 0 8px" }}>Track your spending</h2>
        <p style={{ color: "var(--text-3)", margin: "0 0 20px" }}>
          Import a CSV export from your bank or credit card. Ledger categorizes each charge and learns from your corrections.
        </p>
        <button className="btn btn-primary" onClick={onImport}><Upload size={14} /> Import statement</button>
      </div>
    );
  }

  const behind = x.lastDate && (Date.now() - new Date(x.lastDate + "T12:00:00")) / 86400000 > 10;
  return (
    <div style={{ display: "grid", gap: 20, gridTemplateColumns: "minmax(0, 1fr)" }}>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 400 }}>Expenses</h1>
          <div style={{ color: behind ? "var(--text-2)" : "var(--text-3)", fontSize: 13.5, marginTop: 4 }}>
            {x.transactions.length.toLocaleString()} transactions through {fmtDate(x.lastDate)}.
            {behind && " Import your latest statements to catch up."}
          </div>
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <Seg label="Expenses section" options={tabs} value={sub} onChange={setSub} />
          <button className="btn" onClick={onImport}><Upload size={14} /> Import statement</button>
        </div>
      </div>
      {x.error && (
        <div className="panel" style={{ padding: "10px 14px", borderColor: "var(--down-bd)", color: "var(--down)", fontSize: 13 }}>
          {x.error} <button className="btn btn-ghost" onClick={() => location.reload()}>Reload</button>
        </div>
      )}
      {sub === "month" && month && <Month x={x} month={month} setMonth={setMonth} goTo={setSub} />}
      {sub === "transactions" && <Transactions x={x} month={month} onToast={onToast} />}
      {sub === "budgets" && month && <Budgets x={x} month={month} setMonth={setMonth} />}
      {sub === "trends" && <Trends x={x} />}
    </div>
  );
}

// Month navigator used by Month and Budgets
export function MonthNav({ months, month, setMonth }) {
  const i = months.indexOf(month);
  const label = new Date(month + "-15T12:00:00").toLocaleDateString("en-US", { month: "long", year: "numeric" });
  return (
    <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
      <button className="btn btn-ghost icon-btn" disabled={i <= 0} onClick={() => setMonth(months[i - 1])} aria-label="Previous month"><ChevronLeft size={18} /></button>
      <select value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month"
        style={{ background: "transparent", border: 0, fontSize: 18, fontWeight: 400, padding: "2px 4px", cursor: "pointer" }}>
        {[...months].reverse().map((m) => (
          <option key={m} value={m}>{new Date(m + "-15T12:00:00").toLocaleDateString("en-US", { month: "long", year: "numeric" })}</option>
        ))}
      </select>
      <span className="sr-only">{label}</span>
      <button className="btn btn-ghost icon-btn" disabled={i < 0 || i >= months.length - 1} onClick={() => setMonth(months[i + 1])} aria-label="Next month"><ChevronRight size={18} /></button>
    </div>
  );
}
