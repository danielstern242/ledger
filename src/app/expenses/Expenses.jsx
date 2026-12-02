import { useCallback, useEffect, useState } from "react";
import { Landmark, Upload } from "lucide-react";
import { makePeriod } from "../../lib/expenses/stats.js";
import { Seg } from "../ui.jsx";
import { Spending } from "./Spending.jsx";
import { Transactions } from "./Transactions.jsx";
import { Trends } from "./Trends.jsx";
import { Inspector } from "./Inspector.jsx";

export const EXPENSE_TABS = [
  { id: "spending", label: "Spending" },
  { id: "transactions", label: "Transactions" },
  { id: "trends", label: "Trends" },
];

const fmtDate = (d) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

export function Expenses({ x, sub, setSub, onImport, onConnect, onToast }) {
  const review = x.transactions.filter((t) => t.needsReview).length;
  const tabs = EXPENSE_TABS.map((t) => (t.id === "transactions" && review ? { ...t, label: `Transactions (${review})` } : t));

  // Selected week or month, shared by the sub-tabs; starts at your latest data
  const [period, setPeriod] = useState(null);
  useEffect(() => {
    if (!period && x.lastDate) setPeriod(makePeriod(localStorage.getItem("ledger-expense-mode") === "week" ? "week" : "month", x.lastDate));
  }, [x.lastDate, period]);
  const choosePeriod = useCallback((p) => { setPeriod(p); localStorage.setItem("ledger-expense-mode", p.mode); }, []);

  // Drill-down pop-up stack
  const [stack, setStack] = useState([]);
  const inspect = useCallback((v) => setStack([v]), []);
  const push = useCallback((v) => setStack((s) => [...s, v]), []);
  const pop = useCallback(() => setStack((s) => s.slice(0, -1)), []);
  const close = useCallback(() => setStack([]), []);
  // From a category's history chart: open that period, keep looking at the category
  const onPeriod = useCallback((p, category) => { choosePeriod(p); setStack((s) => [...s.slice(0, -1), { kind: "category", category, title: category, period: p }]); }, [choosePeriod]);

  if (!x.loaded) return null;
  if (!x.transactions.length) {
    return (
      <div className="panel" style={{ padding: "56px 24px", textAlign: "center", maxWidth: 560, margin: "40px auto" }}>
        <h2 style={{ fontSize: 22, fontWeight: 400, margin: "0 0 8px" }}>Track your spending</h2>
        <p style={{ color: "var(--text-3)", margin: "0 0 20px" }}>
          Import a CSV export from your bank or credit card. Ledger categorizes each charge and learns from your corrections.
        </p>
        <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
          <button className="btn btn-primary" onClick={onConnect}><Landmark size={14} /> Connect your bank</button>
          <button className="btn" onClick={onImport}><Upload size={14} /> Import statement</button>
        </div>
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
            {behind && " Connect your bank or import your latest statements to catch up."}
          </div>
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <Seg label="Expenses section" options={tabs} value={sub} onChange={setSub} />
          <button className="btn" onClick={onConnect} title="Connected accounts"><Landmark size={14} /> Bank sync</button>
          <button className="btn" onClick={onImport}><Upload size={14} /> Import statement</button>
        </div>
      </div>
      {x.error && (
        <div className="panel" style={{ padding: "10px 14px", borderColor: "var(--down-bd)", color: "var(--down)", fontSize: 13 }}>
          {x.error} <button className="btn btn-ghost" onClick={() => location.reload()}>Reload</button>
        </div>
      )}
      {sub === "spending" && period && <Spending x={x} period={period} setPeriod={choosePeriod} inspect={inspect} />}
      {sub === "transactions" && <Transactions x={x} month={period?.mode === "month" ? period.key : null} onToast={onToast} />}
      {sub === "trends" && <Trends x={x} inspect={inspect} />}
      <Inspector x={x} stack={stack} push={push} pop={pop} close={close} onPeriod={onPeriod} />
    </div>
  );
}
