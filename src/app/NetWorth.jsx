import { useMemo, useState } from "react";
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { Modal } from "../components/ui.jsx";
import { monthLabel } from "../lib/expenses/stats.js";
import { Money, SectionHead, money, pct, usePrivacy } from "./ui.jsx";

const TYPES = [
  { id: "checking", label: "Cash" }, { id: "savings", label: "Savings" }, { id: "retirement", label: "Retirement" },
  { id: "brokerage", label: "Other investments" }, { id: "other", label: "Other" }, { id: "debt", label: "Debt" },
];
const fmt = (d) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

export const netWorthOf = (holdingsValue, accounts) =>
  holdingsValue + (accounts || []).reduce((s, a) => s + (a.type === "debt" ? -1 : 1) * (Number(a.balance) || 0), 0);

// When a synced balance was fetched: "today at 3:01 PM", "Nov 30 at 9:12 AM"
const syncedWhen = (iso) => {
  if (!iso) return null;
  const d = new Date(iso.length === 10 ? iso + "T12:00:00" : iso);
  const day = new Date().toDateString() === d.toDateString() ? "today" : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return iso.length === 10 ? day : `${day} at ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;
};
const GROUPS = [
  { id: "invest", label: "Investments", types: ["retirement", "brokerage"] },
  { id: "cash", label: "Cash", types: ["checking", "savings"] },
  { id: "other", label: "Other", types: ["other"] },
  { id: "debt", label: "Cards & debt", types: ["debt"] },
];

// Holdings (live) plus the accounts you keep here, grouped into investments, cash
// and cards, with a month-end history. Synced balances say when they were fetched.
export function NetWorth({ holdingsValue, x }) {
  const hidden = usePrivacy();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [now] = useState(() => Date.now());
  const accounts = x.accounts.accounts || [];
  const total = netWorthOf(holdingsValue, accounts);
  const noteOf = (a) => {
    if (a.fromSync) {
      const bits = [`Synced ${syncedWhen(a.syncedAt || a.updated)}`];
      if (a.type === "debt" && a.limit) bits.push(`${pct((a.balance / a.limit) * 100, { signed: false, digits: 0 })} of ${money(a.limit, { hidden, digits: 0 })} limit`);
      if (a.type !== "debt" && a.available != null && Math.abs(a.available - a.balance) >= 0.01) bits.push(`${money(a.available, { hidden })} available`);
      return bits.join(" · ");
    }
    if (a.updated) return `${a.fromStatement ? "From statement" : "Updated"} ${fmt(a.updated)}`;
    return a.note || "Balance entered by hand";
  };
  const rowOf = (a) => ({
    id: a.id, label: a.label, value: (a.type === "debt" ? -1 : 1) * Number(a.balance), note: noteOf(a),
    stale: !a.fromSync && a.updated && (now - new Date(a.updated + "T12:00:00")) / 86400000 > 60,
  });
  const groups = GROUPS.map((g) => {
    const rows = accounts.filter((a) => g.types.includes(a.type) && Number(a.balance)).map(rowOf);
    if (g.id === "invest") rows.unshift({ id: "holdings", label: "Brokerage holdings", value: holdingsValue, note: "Live prices" });
    rows.sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
    return { ...g, rows, sum: rows.reduce((t, r) => t + r.value, 0) };
  }).filter((g) => g.rows.length);
  const history = useMemo(() => {
    const snaps = (x.accounts.snapshots || []).filter((s) => s.month !== new Date().toLocaleDateString("en-CA").slice(0, 7));
    return [...snaps.map((s) => ({ m: s.month, v: s.netWorth })), { m: new Date().toLocaleDateString("en-CA").slice(0, 7), v: total }];
  }, [x.accounts.snapshots, total]);
  const first = history[0];
  const change = history.length > 1 ? total - first.v : null;
  const anySynced = accounts.some((a) => a.fromSync);
  const refresh = async () => {
    setBusy(true); setErr(null);
    try { await x.refreshBalances(); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };

  return (
    <section className="panel" style={{ padding: 18 }}>
      <SectionHead title="Net worth" sub={change != null ? `${change >= 0 ? "Up" : "Down"} ${money(Math.abs(change), { hidden, digits: 0 })} since ${monthLabel(first.m)}` : "Holdings plus the accounts you add here"}>
        {anySynced && (
          <button className="btn btn-ghost" onClick={refresh} disabled={busy} title="Get the latest bank and card balances from Plaid (they can trail the bank by a few hours)">
            <RefreshCw size={13} className={busy ? "spin" : ""} /> {busy ? "Refreshing" : "Balances"}
          </button>
        )}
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
        {groups.map((g) => (
          <tbody key={g.id}>
            <tr style={{ borderTop: "1px solid var(--rule-strong)" }}>
              <td style={{ padding: "10px 0 4px", fontSize: 12, fontWeight: 500, color: "var(--text-3)", textTransform: "uppercase", letterSpacing: "0.06em" }}>{g.label}</td>
              <td style={{ textAlign: "right", padding: "10px 0 4px", fontWeight: 500 }}><Money value={g.sum} /></td>
              <td className="fig keep-visible" style={{ textAlign: "right", width: 56, padding: "10px 0 4px", color: "var(--text-3)" }}>{total > 0 && g.sum > 0 ? pct((g.sum / total) * 100, { signed: false, digits: 0 }) : ""}</td>
            </tr>
            {g.rows.map((r) => (
              <tr key={r.id} style={{ borderTop: "1px solid var(--rule)" }}>
                <td style={{ padding: "7px 0 7px 10px" }}>
                  {r.label}
                  {r.note && <div style={{ fontSize: 12, color: r.stale ? "var(--down)" : "var(--text-4)" }}>{r.note}{r.stale ? ", may be out of date" : ""}</div>}
                </td>
                <td style={{ textAlign: "right", color: "var(--text-2)" }}><Money value={r.value} /></td>
                <td />
              </tr>
            ))}
          </tbody>
        ))}
      </table>
      {err && <div style={{ fontSize: 12.5, color: "var(--down)", marginTop: 8 }}>Couldn't refresh balances: {err}</div>}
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
