import { useMemo, useState } from "react";
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChevronRight, Pencil, Plus, Trash2 } from "lucide-react";
import { Modal } from "../components/ui.jsx";
import { monthLabel, rowsInMonth, summarize } from "../lib/expenses/stats.js";
import { Money, SectionHead, money, pct, usePrivacy } from "./ui.jsx";

const TYPES = [
  { id: "checking", label: "Cash" }, { id: "savings", label: "Savings" }, { id: "retirement", label: "Retirement" },
  { id: "brokerage", label: "Other investments" }, { id: "other", label: "Other" }, { id: "debt", label: "Debt" },
];
const fmt = (d) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

export const netWorthOf = (holdingsValue, accounts) =>
  holdingsValue + (accounts || []).reduce((s, a) => s + (a.type === "debt" ? -1 : 1) * (Number(a.balance) || 0), 0);

// Holdings (live) plus the accounts you keep here, with a month-end history
export function NetWorth({ holdingsValue, x }) {
  const hidden = usePrivacy();
  const [editing, setEditing] = useState(false);
  const accounts = x.accounts.accounts || [];
  const total = netWorthOf(holdingsValue, accounts);
  const parts = [{ label: "Brokerage holdings", value: holdingsValue, note: "Live prices" },
    ...accounts.filter((a) => Number(a.balance)).map((a) => ({
      label: a.label, value: (a.type === "debt" ? -1 : 1) * Number(a.balance),
      note: a.updated ? `${a.fromStatement ? "From statement" : "Updated"} ${fmt(a.updated)}` : a.note || "Balance entered by hand",
      stale: a.updated && (Date.now() - new Date(a.updated + "T12:00:00")) / 86400000 > 60,
    }))].sort((a, b) => b.value - a.value);
  const history = useMemo(() => {
    const snaps = (x.accounts.snapshots || []).filter((s) => s.month !== new Date().toLocaleDateString("en-CA").slice(0, 7));
    return [...snaps.map((s) => ({ m: s.month, v: s.netWorth })), { m: new Date().toLocaleDateString("en-CA").slice(0, 7), v: total }];
  }, [x.accounts.snapshots, total]);
  const first = history[0];
  const change = history.length > 1 ? total - first.v : null;

  return (
    <section className="panel" style={{ padding: 18 }}>
      <SectionHead title="Net worth" sub={change != null ? `${change >= 0 ? "Up" : "Down"} ${money(Math.abs(change), { hidden, digits: 0 })} since ${monthLabel(first.m)}` : "Holdings plus the accounts you add here"}>
        <button className="btn btn-ghost" onClick={() => setEditing(true)}><Pencil size={13} /> Accounts</button>
      </SectionHead>
      <div className="fig" style={{ fontSize: 30, fontWeight: 300, letterSpacing: "-0.02em", marginBottom: 10 }}>{money(total, { hidden })}</div>
      {history.length > 1 && (
        <div style={{ height: 90, margin: "0 0 12px" }}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={history} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
              <XAxis dataKey="m" hide />
              <YAxis hide domain={["dataMin - 2000", "dataMax + 2000"]} />
              <Tooltip cursor={{ stroke: "var(--text-3)", strokeDasharray: "2 3" }} content={({ active, payload }) => active && payload?.length ? (
                <div style={{ background: "var(--panel)", border: "1px solid var(--rule-strong)", borderRadius: 8, padding: "6px 10px", fontSize: 12.5 }}>
                  {monthLabel(payload[0].payload.m)}: <span className="fig keep-visible">{money(payload[0].value, { hidden, digits: 0 })}</span>
                </div>) : null} />
              <Line dataKey="v" stroke="var(--accent)" strokeWidth={2} dot={{ r: 2.5, fill: "var(--accent)" }} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
        <tbody>
          {parts.map((p) => (
            <tr key={p.label} style={{ borderTop: "1px solid var(--rule)" }}>
              <td style={{ padding: "8px 0" }}>
                {p.label}
                {p.note && <div style={{ fontSize: 12, color: p.stale ? "var(--down)" : "var(--text-4)" }}>{p.note}{p.stale ? ", may be out of date" : ""}</div>}
              </td>
              <td style={{ textAlign: "right" }}><Money value={p.value} /></td>
              <td className="fig keep-visible" style={{ textAlign: "right", width: 56, color: "var(--text-3)" }}>{total > 0 ? pct((p.value / total) * 100, { signed: false, digits: 0 }) : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {editing && <AccountsModal x={x} onClose={() => setEditing(false)} />}
    </section>
  );
}

function AccountsModal({ x, onClose }) {
  const [rows, setRows] = useState((x.accounts.accounts || []).map((a) => ({ ...a, balance: a.balance ?? "" })));
  const today = new Date().toLocaleDateString("en-CA");
  const set = (i, patch) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const save = () => {
    const prev = Object.fromEntries((x.accounts.accounts || []).map((a) => [a.id, a]));
    const clean = rows.filter((r) => r.label.trim()).map((r) => {
      const balance = r.balance === "" ? null : Number(r.balance);
      const changed = !prev[r.id] || prev[r.id].balance !== balance || prev[r.id].label !== r.label || prev[r.id].type !== r.type;
      // eslint-disable-next-line no-unused-vars
      const { fromStatement, note, ...rest } = r;
      return { ...(changed ? rest : r), label: r.label.trim(), balance, updated: changed ? today : r.updated };
    });
    x.updateAccounts({ ...x.accounts, accounts: clean });
    onClose();
  };
  return (
    <Modal title="Accounts" onClose={onClose} width={560}>
      <p style={{ fontSize: 13, color: "var(--text-3)", margin: "0 0 14px" }}>
        Balances for accounts Ledger doesn't track live, like a 401(k) or savings. Brokerage holdings are counted automatically, and importing a checking statement updates your cash balance.
      </p>
      <div style={{ display: "grid", gap: 8 }}>
        {rows.map((r, i) => (
          <div key={r.id} style={{ display: "grid", gridTemplateColumns: "1fr 130px 120px auto", gap: 6, alignItems: "center" }}>
            <input value={r.label} onChange={(e) => set(i, { label: e.target.value })} aria-label="Account name" style={{ padding: "7px 9px" }} />
            <select value={r.type} onChange={(e) => set(i, { type: e.target.value })} aria-label="Type" style={{ padding: "7px 6px" }}>
              {TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
            <input type="number" step="0.01" value={r.balance} onChange={(e) => set(i, { balance: e.target.value })} aria-label="Balance" placeholder="Balance" style={{ padding: "7px 9px", textAlign: "right" }} />
            <button className="btn btn-ghost icon-btn" aria-label={`Remove ${r.label}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}><Trash2 size={14} /></button>
          </div>
        ))}
        <div><button className="btn" onClick={() => setRows([...rows, { id: `acct-${Date.now()}`, label: "", type: "savings", balance: "" }])}><Plus size={13} /> Add account</button></div>
      </div>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 18 }}>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" onClick={save}>Save accounts</button>
      </div>
    </Modal>
  );
}

// Latest month of spending, linking to the Expenses tab
export function CashFlow({ x, onOpen }) {
  const hidden = usePrivacy();
  const month = x.months[x.months.length - 1];
  const s = useMemo(() => (month ? summarize(rowsInMonth(x.rows, month)) : null), [x.rows, month]);
  if (!s) return null;
  const top = Object.entries(s.byCategory).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const max = top[0]?.[1] || 1;
  return (
    <section className="panel" style={{ padding: 18 }}>
      <SectionHead title={`Cash flow in ${monthLabel(month, { month: "long" })}`} sub="Your latest imported month">
        <button className="btn btn-ghost" onClick={onOpen}>Expenses <ChevronRight size={14} /></button>
      </SectionHead>
      <dl style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12, margin: "0 0 16px" }}>
        {[["Income", s.income], ["Spent", s.spend], ["Invested", s.invested]].map(([l, v]) => (
          <div key={l}><dt style={{ fontSize: 12.5, color: "var(--text-3)" }}>{l}</dt><dd style={{ margin: "2px 0 0", fontSize: 18, fontWeight: 300 }}><Money value={v} digits={0} /></dd></div>
        ))}
      </dl>
      <div style={{ fontSize: 13, color: "var(--text-2)", marginBottom: 10 }}>
        {s.savingsRate != null ? (s.saved >= 0
          ? <>Kept <span className="fig up">{pct(s.savingsRate, { signed: false, digits: 0 })}</span> of income. </>
          : <>Spent <span className="fig down">{money(-s.saved, { hidden, digits: 0 })}</span> more than came in. </>) : null}
        Biggest categories:
      </div>
      <div style={{ display: "grid", gap: 7 }}>
        {top.map(([c, v]) => (
          <div key={c} style={{ display: "grid", gridTemplateColumns: "110px 1fr 70px", gap: 10, alignItems: "center", fontSize: 13 }}>
            <span>{c}</span>
            <div style={{ height: 6, background: "var(--panel-raised)", borderRadius: 3 }}><div style={{ width: `${(v / max) * 100}%`, height: "100%", background: "var(--cat-2)", borderRadius: 3 }} /></div>
            <span style={{ textAlign: "right" }}><Money value={v} digits={0} /></span>
          </div>
        ))}
      </div>
    </section>
  );
}
