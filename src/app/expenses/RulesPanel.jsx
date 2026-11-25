import { useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { CATEGORIES, RULES, normalizeMerchant, normDesc } from "../../lib/expenses/engine.js";

// Your categorization rules, plus the profile keywords that drive income and rent.
export function RulesPanel({ x }) {
  const [pattern, setPattern] = useState("");
  const [cat, setCat] = useState("Dining");
  const [exact, setExact] = useState(false);
  const [kw, setKw] = useState({ incomeKeywords: x.profile.incomeKeywords || "", rentKeyword: x.profile.rentKeyword || "", reimbursementKeyword: x.profile.reimbursementKeyword || "" });

  const hits = useMemo(() => {
    const merchants = x.transactions.map((t) => [normalizeMerchant(t.description), normDesc(t.description)]);
    return x.rules.map((r) => merchants.filter(([m, d]) => (r.exact ? m === r.p : d.includes(r.p))).length);
  }, [x.rules, x.transactions]);

  const update = (i, patch) => x.saveRules(x.rules.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const add = () => {
    const p = normDesc(pattern);
    if (!p) return;
    x.saveRules([{ p, cat, ...(exact ? { exact: true } : {}) }, ...x.rules.filter((r) => r.p !== p)]);
    setPattern("");
  };

  return (
    <div style={{ padding: "22px 22px 28px", display: "grid", gap: 22 }}>
      <div style={{ paddingRight: 36 }}>
        <h2 style={{ margin: 0, fontSize: 22, fontWeight: 500 }}>Rules</h2>
        <p style={{ color: "var(--text-3)", fontSize: 13, margin: "6px 0 0" }}>
          Your rules run before the {RULES.reduce((s, r) => s + r.p.length, 0)} built-in patterns, top to bottom. Changing one recategorizes
          everything you haven't set by hand.
        </p>
      </div>

      <div style={{ display: "grid", gap: 8 }}>
        <div style={{ fontSize: 13, color: "var(--text-2)" }}>Add a rule</div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input value={pattern} onChange={(e) => setPattern(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()}
            placeholder="Text in the description, e.g. BLUE BOTTLE" aria-label="Pattern" style={{ flex: "1 1 200px", padding: "7px 10px" }} />
          <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category" style={{ padding: "7px 8px" }}>
            {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select>
          <button className="btn btn-primary" onClick={add}><Plus size={13} /> Add</button>
        </div>
        <label style={{ fontSize: 12.5, color: "var(--text-3)", display: "flex", gap: 6, alignItems: "center" }}>
          <input type="checkbox" checked={exact} onChange={(e) => setExact(e.target.checked)} /> Match the whole merchant name only (so "UBER" won't catch "UBER EATS")
        </label>
      </div>

      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
        <thead>
          <tr style={{ color: "var(--text-3)", fontSize: 12 }}>
            <th style={{ textAlign: "left", fontWeight: 500, padding: "0 0 6px" }}>Matches</th>
            <th style={{ textAlign: "left", fontWeight: 500 }}>Category</th>
            <th style={{ fontWeight: 500, textAlign: "right" }}>Hits</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {x.rules.map((r, i) => (
            <tr key={r.p + i} style={{ borderTop: "1px solid var(--rule)", opacity: r.enabled === false ? 0.5 : 1 }}>
              <td style={{ padding: "7px 8px 7px 0", wordBreak: "break-word" }}>
                {x.merchants[r.p] || r.p}
                <div style={{ fontSize: 11.5, color: "var(--text-4)" }}>{r.exact ? "Merchant is" : "Description contains"} {r.p}</div>
              </td>
              <td>
                <select value={r.cat} onChange={(e) => update(i, { cat: e.target.value })} aria-label="Category" style={{ padding: "4px 6px" }}>
                  {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                </select>
              </td>
              <td className="fig" style={{ textAlign: "right", color: "var(--text-3)" }}>{hits[i]}</td>
              <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                <input type="checkbox" checked={r.enabled !== false} onChange={(e) => update(i, { enabled: e.target.checked ? undefined : false })} aria-label="Rule on" title="On" />
                <button className="btn btn-ghost icon-btn" aria-label="Delete rule" onClick={() => x.saveRules(x.rules.filter((_, j) => j !== i))}><Trash2 size={13} /></button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div style={{ display: "grid", gap: 10, borderTop: "1px solid var(--rule)", paddingTop: 18 }}>
        <div style={{ fontSize: 14, fontWeight: 500 }}>Income and rent</div>
        <Field label="Deposits that count as income" hint="Comma-separated text from your paycheck deposits. Payroll deposits are recognized automatically."
          value={kw.incomeKeywords} onChange={(v) => setKw({ ...kw, incomeKeywords: v })} placeholder="e.g. ACME CORP" />
        <Field label="Rent payments" hint="Text that identifies rent, such as your landlord's name" value={kw.rentKeyword} onChange={(v) => setKw({ ...kw, rentKeyword: v })} />
        <Field label="Rent paid back to you" hint="Text that identifies a roommate's share, such as their name in Zelle payments" value={kw.reimbursementKeyword} onChange={(v) => setKw({ ...kw, reimbursementKeyword: v })} />
        <div><button className="btn btn-primary" onClick={() => x.updateProfile(kw)}>Save and recategorize</button></div>
      </div>
    </div>
  );
}

function Field({ label, hint, value, onChange, placeholder }) {
  return (
    <label style={{ display: "grid", gap: 4 }}>
      <span style={{ fontSize: 13, color: "var(--text-2)" }}>{label}</span>
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} style={{ padding: "7px 10px" }} />
      <span style={{ fontSize: 12, color: "var(--text-4)" }}>{hint}</span>
    </label>
  );
}
