import { useState } from "react";
import { Check, Search } from "lucide-react";
import { Modal } from "../../components/ui.jsx";
import { SPEND_CATEGORIES, categoryColor } from "../../lib/expenses/engine.js";
import { money } from "../ui.jsx";

const fmtDay = (d) => new Date(d + "T12:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const day = (d) => new Date(d + "T12:00:00").getTime() / 86400000;
const SORTS = [
  { id: "closest", label: "Closest amount" },
  { id: "amount", label: "Amount, high to low" },
  { id: "near", label: "Nearest date" },
  { id: "date", label: "Newest first" },
];
const RANGES = [{ id: 30, label: "Within 30 days" }, { id: 90, label: "Within 90 days" }, { id: 0, label: "Any date" }];

// Step through reimbursements one at a time: match each to the charge it pays back
// (that charge drops to your share) or mark it general (it reduces the month's total).
//   ids: the queue, in order. byId: one analyzed row per transaction id (charges show
//   their current share). status: reimbursementStatus().
export function ReimbursementMatcher({ x, ids, byId, status, onClose, onToast }) {
  const [i, setI] = useState(0);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const [sort, setSort] = useState("closest");
  const [range, setRange] = useState(30);
  const [pick, setPick] = useState(null);
  const [done, setDone] = useState(0);

  const rid = ids[i];
  const r = rid ? x.transactions.find((t) => t.id === rid) : null;
  const amt = r ? Math.abs(r.amount) : 0;
  const current = r?.pairWith ? byId.get(r.pairWith) : null;

  const candidates = (() => {
    if (!r) return [];
    const s = q.trim().toLowerCase().replace(/[$,]/g, "");
    const out = [];
    for (const row of byId.values()) {
      if (row.type !== "expense") continue;
      const left = row.shared ? row.shared.yours : Math.abs(row.t.amount);
      const mine = row.t.id === r.pairWith;
      if (left <= 0.004 && !mine) continue;
      if (cat !== "all" && row.t.category !== cat) continue;
      if (range && Math.abs(day(row.t.date) - day(r.date)) > range) continue;
      if (s && !(row.name.toLowerCase().includes(s) || row.t.description.toLowerCase().includes(s) || String(Math.abs(row.t.amount)).includes(s))) continue;
      out.push({ row, left: mine ? left + amt : left });
    }
    const by = {
      closest: (a, b) => Math.abs(a.left - amt) - Math.abs(b.left - amt),
      amount: (a, b) => Math.abs(b.row.t.amount) - Math.abs(a.row.t.amount),
      near: (a, b) => Math.abs(day(a.row.t.date) - day(r.date)) - Math.abs(day(b.row.t.date) - day(r.date)),
      date: (a, b) => b.row.t.date.localeCompare(a.row.t.date),
    }[sort];
    return out.sort(by).slice(0, 150);
  })();

  const next = () => { setPick(null); setI((n) => n + 1); };
  const match = () => {
    x.updateTxn(r.id, { pairWith: pick, general: undefined, offsets: undefined, needsReview: undefined });
    setDone((n) => n + 1); next();
  };
  const general = () => {
    x.updateTxn(r.id, { general: true, pairWith: undefined, offsets: undefined, needsReview: undefined });
    setDone((n) => n + 1); next();
  };
  const unmatch = () => x.updateTxn(r.id, { pairWith: undefined });

  if (!r) {
    return (
      <Modal title="Reimbursements" onClose={onClose} width={560}>
        <div style={{ padding: "18px 0", textAlign: "center" }}>
          <div style={{ fontSize: 15 }}>{done ? `Done: ${done} reimbursement${done === 1 ? "" : "s"} sorted.` : "Nothing left in this list."}</div>
          <div style={{ color: "var(--text-3)", fontSize: 13, marginTop: 4 }}>You can change any of them later from the transaction's details.</div>
          <button className="btn btn-primary" style={{ marginTop: 14 }} onClick={() => { if (done) onToast?.(`Sorted ${done} reimbursement${done === 1 ? "" : "s"}`); onClose(); }}>Close</button>
        </div>
      </Modal>
    );
  }

  const chosen = pick ? candidates.find((c) => c.row.t.id === pick) : null;
  const st = status.get(r.id);
  return (
    <Modal title="Match a reimbursement" onClose={onClose} width={760}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, marginTop: -4 }}>
        <div>
          <div style={{ fontSize: 17 }}><span className="fig up" style={{ fontWeight: 500 }}>+{money(amt)}</span> {byId.get(r.id)?.name || ""}</div>
          <div style={{ color: "var(--text-3)", fontSize: 12.5, marginTop: 2 }}>{fmtDay(r.date)} · {r.description}</div>
          <div style={{ color: "var(--text-3)", fontSize: 12.5, marginTop: 2 }}>
            {st === "general" ? "Marked general: it reduces this month's total. Match it to a charge instead?"
              : current ? <>Matched to {current.name} ({fmtDay(current.t.date)}). <button className="v2-link" onClick={unmatch}>Unmatch</button></>
              : "Which charge does this pay back?"}
          </div>
        </div>
        <span style={{ color: "var(--text-3)", fontSize: 12.5, whiteSpace: "nowrap" }}>{i + 1} of {ids.length}</span>
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "14px 0 8px" }}>
        <label style={{ display: "flex", alignItems: "center", gap: 6, border: "1px solid var(--rule-strong)", borderRadius: 7, padding: "0 8px", flex: "1 1 180px" }}>
          <Search size={13} style={{ color: "var(--text-4)" }} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search merchant or amount" aria-label="Search charges" autoFocus
            style={{ border: 0, background: "transparent", padding: "6px 0", flex: 1 }} />
        </label>
        <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category" style={{ padding: "6px 8px" }}>
          <option value="all">All categories</option>
          {SPEND_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort" style={{ padding: "6px 8px" }}>
          {SORTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
        <select value={range} onChange={(e) => setRange(+e.target.value)} aria-label="Date range" style={{ padding: "6px 8px" }}>
          {RANGES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      </div>

      <div role="listbox" aria-label="Charges" style={{ maxHeight: 340, overflowY: "auto", border: "1px solid var(--rule)", borderRadius: 8 }}>
        {candidates.map(({ row, left }) => {
          const sel = pick === row.t.id;
          const after = Math.max(0, left - amt);
          return (
            <div key={row.t.id} role="option" aria-selected={sel} tabIndex={0} onClick={() => setPick(row.t.id)}
              onKeyDown={(e) => (e.key === "Enter" ? (sel ? match() : setPick(row.t.id)) : null)} onDoubleClick={() => { setPick(row.t.id); }}
              style={{ display: "grid", gridTemplateColumns: "96px minmax(0,1fr) auto", gap: 10, alignItems: "center", padding: "8px 10px", cursor: "pointer",
                borderTop: "1px solid var(--rule)", background: sel ? "var(--accent-dim)" : "transparent", boxShadow: sel ? "inset 3px 0 0 var(--accent)" : "none" }}>
              <span style={{ color: "var(--text-3)", fontSize: 12.5 }}>{fmtDay(row.t.date)}</span>
              <span style={{ minWidth: 0 }}>
                <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{row.name}</span>
                <span style={{ fontSize: 11.5, color: "var(--text-3)", display: "inline-flex", alignItems: "center", gap: 5 }}>
                  <span aria-hidden style={{ width: 7, height: 7, borderRadius: 2, background: categoryColor(row.t.category) }} />{row.t.category}
                  {row.shared && <> · already paid back to {money(row.shared.yours)}</>}
                </span>
              </span>
              <span style={{ textAlign: "right" }}>
                <span className="fig">{money(Math.abs(row.t.amount))}</span>
                <span style={{ display: "block", fontSize: 11.5, color: sel ? "var(--accent)" : "var(--text-3)" }}>you'd pay {money(after)}</span>
              </span>
            </div>
          );
        })}
        {!candidates.length && <div style={{ padding: 24, textAlign: "center", color: "var(--text-3)", fontSize: 13 }}>No charges match. Try another category or "Any date".</div>}
      </div>

      <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 14, flexWrap: "wrap" }}>
        <button className="btn" onClick={general} title="Doesn't pay back one charge: reduce this month's total spending instead">Mark general</button>
        <button className="btn btn-ghost" onClick={next}>Skip</button>
        <span style={{ flex: 1, fontSize: 12.5, color: "var(--text-3)", textAlign: "right" }}>
          {chosen ? <>{chosen.row.name} becomes <span className="fig" style={{ color: "var(--text-1)" }}>{money(Math.max(0, chosen.left - amt))}</span> for you</> : "Pick the charge it pays back"}
        </span>
        <button className="btn btn-primary" onClick={match} disabled={!pick}><Check size={14} /> {i + 1 < ids.length ? "Match & next" : "Match"}</button>
      </div>
    </Modal>
  );
}
