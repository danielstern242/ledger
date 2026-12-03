import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { CATEGORIES, SPEND_CATEGORIES, plaidCategory } from "../../lib/expenses/engine.js";
import { addMonths, monthLabel } from "../../lib/expenses/stats.js";
import { money, usePrivacy } from "../ui.jsx";
import { CategorySelect, MerchantLogo } from "./Transactions.jsx";

const fmt = (d) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "long", day: "numeric", year: "numeric" });

// What Plaid thought this was, e.g. "Bank's category: food and drink, groceries (high confidence)"
const pfcHint = (t) => {
  if (!t.pfc) return undefined;
  const words = t.pfc.toLowerCase().replace(/_/g, " ");
  const mapped = plaidCategory(t.pfc);
  const conf = t.pfcConf ? ` (${t.pfcConf.toLowerCase().replace("_", " ")} confidence)` : "";
  return `Bank's category: ${words}${conf}${mapped && mapped !== "TRANSFER" && mapped !== t.category ? `. Suggests ${mapped}` : ""}`;
};

// Detail and editing for one transaction
export function TxnPanel({ x, r, onCategory, onMatch }) {
  const hidden = usePrivacy();
  const t = r.t;
  const [name, setName] = useState(x.merchants[r.merchant] || "");
  const [notes, setNotes] = useState(t.notes || "");
  const [splits, setSplits] = useState(t.splits || []);
  const amount = Math.abs(t.amount);
  const splitTotal = splits.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const ownMonth = t.date.slice(0, 7);
  const monthOptions = [-2, -1, 1, 2].map((n) => addMonths(ownMonth, n));

  const paired = t.pairWith ? x.transactions.find((e) => e.id === t.pairWith) : null;

  const saveSplits = (next) => {
    const clean = next.filter((p) => p.category && Number(p.amount) > 0).map((p) => ({ category: p.category, amount: +Number(p.amount).toFixed(2) }));
    x.updateTxn(t.id, { splits: clean.length ? clean : undefined });
  };

  return (
    <div style={{ padding: "22px 22px 28px", display: "grid", gap: 18 }}>
      <div style={{ paddingRight: 36 }}>
        <h2 style={{ margin: 0, fontSize: 22, fontWeight: 500, display: "flex", alignItems: "center", gap: 10 }}><MerchantLogo src={r.logo} size={26} />{r.name}</h2>
        <div style={{ color: "var(--text-3)", fontSize: 12.5, marginTop: 4, wordBreak: "break-word" }}>{t.description}</div>
      </div>
      <div>
        <div className={`fig ${t.amount > 0 ? "up" : ""}`} style={{ fontSize: 30, fontWeight: 300 }}>{money(t.amount > 0 ? amount : amount, { hidden, signed: t.amount > 0 })}</div>
        <div style={{ color: "var(--text-3)", fontSize: 13 }}>{fmt(t.date)}, {t.account || (t.source === "credit" ? "credit card" : "checking")}</div>
        {r.shared && <div style={{ color: "var(--text-2)", fontSize: 13, marginTop: 4 }}>Your share after reimbursement: {money(r.shared.yours, { hidden })}</div>}
      </div>

      <Row label="Category" hint={pfcHint(t)}><CategorySelect value={t.category} onChange={onCategory} /></Row>

      <Row label="Merchant name" hint={`Shown for every "${r.merchant}" charge`}>
        <input value={name} placeholder={r.name} onChange={(e) => setName(e.target.value)} onBlur={() => name !== (x.merchants[r.merchant] || "") && x.setMerchantName(r.merchant, name)}
          style={{ width: "100%", padding: "7px 10px" }} />
      </Row>

      <Row label="Count it in" hint="For a charge that belongs to another month, like rent paid early">
        <select value={t.month || ""} onChange={(e) => x.updateTxn(t.id, { month: e.target.value || undefined })} style={{ padding: "7px 8px" }}>
          <option value="">{monthLabel(ownMonth)} (when it posted)</option>
          {monthOptions.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
        </select>
      </Row>

      {t.category === "Reimbursement" && (
        <Row label="Pays back" hint="Reimbursements are negative spending. Match one to the charge it covers (that charge drops to your share), or mark it general to reduce the month's total. A category works too, for paybacks that cover several things.">
          <div style={{ display: "grid", gap: 8 }}>
            <div style={{ fontSize: 13.5 }}>
              {t.pairWith ? <>Matched to <strong>{paired ? `${paired.description.slice(0, 40)} (${money(Math.abs(paired.amount))}, ${paired.date})` : "a charge"}</strong></>
                : t.general ? "General: reduces this month's total spending"
                : t.offsets ? <>Reduces {t.offsets}</>
                : r.matchedTo ? "Matched automatically to a rent payment"
                : "Not matched yet"}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {onMatch && <button className="btn" onClick={onMatch}>{t.pairWith ? "Change match…" : "Match to a charge…"}</button>}
              {!t.general && <button className="btn btn-ghost" onClick={() => x.updateTxn(t.id, { general: true, pairWith: undefined, offsets: undefined })}>Mark general</button>}
              <select value={t.offsets || ""} onChange={(e) => x.updateTxn(t.id, { offsets: e.target.value || undefined, general: undefined, pairWith: undefined })}
                aria-label="Reduce a category" style={{ padding: "6px 8px" }}>
                <option value="">{t.offsets ? "No category" : "Or reduce a category…"}</option>
                {SPEND_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              {(t.pairWith || t.general || t.offsets) && <button className="btn btn-ghost" onClick={() => x.updateTxn(t.id, { pairWith: undefined, general: undefined, offsets: undefined })}>Clear</button>}
            </div>
          </div>
        </Row>
      )}

      {t.amount < 0 && (
        <Row label="Split" hint="Spread one charge across categories, like groceries and household items. The rest stays in the main category.">
          <div style={{ display: "grid", gap: 6 }}>
            {splits.map((p, i) => (
              <div key={i} style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <select value={p.category} onChange={(e) => setSplits(splits.map((q, j) => (j === i ? { ...q, category: e.target.value } : q)))} style={{ padding: "6px", flex: 1 }}>
                  {SPEND_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <input type="number" step="0.01" min="0" value={p.amount} aria-label="Amount"
                  onChange={(e) => setSplits(splits.map((q, j) => (j === i ? { ...q, amount: e.target.value } : q)))} style={{ width: 100, padding: "6px 8px" }} />
                <button className="btn btn-ghost icon-btn" aria-label="Remove split" onClick={() => { const n = splits.filter((_, j) => j !== i); setSplits(n); saveSplits(n); }}><Trash2 size={14} /></button>
              </div>
            ))}
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <button className="btn" onClick={() => setSplits([...splits, { category: SPEND_CATEGORIES.find((c) => c !== t.category) || "Other", amount: "" }])}><Plus size={13} /> Add split</button>
              {splits.length > 0 && <button className="btn btn-primary" disabled={splitTotal > amount} onClick={() => saveSplits(splits)}>Save split</button>}
              {splits.length > 0 && <span style={{ fontSize: 12.5, color: splitTotal > amount ? "var(--down)" : "var(--text-3)" }}>
                {splitTotal > amount ? "Splits add up to more than the charge" : `${money(amount - splitTotal)} stays in ${t.category}`}</span>}
            </div>
          </div>
        </Row>
      )}

      <Row label="Note">
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== (t.notes || "") && x.updateTxn(t.id, { notes: notes.trim() || undefined })}
          rows={3} placeholder="Anything worth remembering about this charge" style={{ width: "100%", padding: "8px 10px", resize: "vertical" }} />
      </Row>
      {t.locked && <div style={{ fontSize: 12.5, color: "var(--text-3)" }}>You set this category by hand, so rules won't change it. <button className="btn btn-ghost" onClick={() => x.updateTxn(t.id, { locked: undefined })}>Let rules decide</button></div>}
    </div>
  );
}

function Row({ label, hint, children }) {
  return (
    <div>
      <div style={{ fontSize: 13, color: "var(--text-2)", marginBottom: 6 }}>{label}</div>
      {children}
      {hint && <div style={{ fontSize: 12, color: "var(--text-4)", marginTop: 5 }}>{hint}</div>}
    </div>
  );
}
