import { useMemo, useState } from "react";
import { Check, Download, FileUp } from "lucide-react";
import { Modal } from "../../components/ui.jsx";
import { buildReviewExport, planReview } from "../../lib/expenses/aiReview.js";
import { categoryColor } from "../../lib/expenses/engine.js";

const fmtDay = (d) => new Date(d + "T12:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "2-digit" });

// One-time cleanup with an AI model you chat with: download every transaction as a
// CSV with instructions at the top, have the model tag it (and spot reimbursements,
// misfiled charges and the like), then load its reply here and check it before saving.
export function AIReviewModal({ x, onClose, onToast }) {
  const untagged = x.transactions.filter((t) => t.needsReview).length;
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const plan = useMemo(() => (text.trim() ? planReview(text, x.transactions, x.rules) : null), [text, x.transactions, x.rules]);

  const download = () => {
    const csv = buildReviewExport(x.transactions);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url; a.download = `ledger-for-ai-review-${new Date().toLocaleDateString("en-CA")}.csv`; a.click();
    URL.revokeObjectURL(url);
  };
  const pickFile = async (e) => {
    const f = e.target.files?.[0];
    if (f) setText(await f.text());
    e.target.value = "";
  };
  const apply = async () => {
    setBusy(true);
    try {
      const dir = await x.applyAIReview(plan);
      onToast?.(`Applied ${plan.changes.length} changes${plan.rules.length ? ` and ${plan.rules.length} rules` : ""}. Backup in ${dir}`);
      onClose();
    } catch (e) { onToast?.(e.message, "err"); setBusy(false); }
  };

  const s = plan?.summary || {};
  const chips = plan ? [
    [s.categories, "categorized"], [s.pairs, "reimbursements paired"], [s.offsets, "reimbursements assigned"], [s.months, "moved to another month"],
    [s.notes, "notes"], [s.names, "merchant names"], [s.rules, "new rules"],
  ].filter(([n]) => n > 0) : [];

  return (
    <Modal title="AI review" onClose={onClose} width={720}>
      <ol style={{ margin: "0 0 14px", paddingLeft: 18, fontSize: 13.5, color: "var(--text-2)", display: "grid", gap: 6 }}>
        <li>Download your transactions ({x.transactions.length.toLocaleString()}, {untagged} need a category). Instructions for the AI are at the top of the file.</li>
        <li>Give the file to an AI model (for example Claude) and ask it to follow the instructions. It returns a smaller CSV of changes.</li>
        <li>Load that CSV here, check the preview, and apply. Ledger backs up your data first.</li>
      </ol>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
        <button className="btn" onClick={download}><Download size={14} /> Download file for AI</button>
        <label className="btn" style={{ cursor: "pointer" }}>
          <FileUp size={14} /> Load AI's reply
          <input type="file" accept=".csv,.txt,text/csv,text/plain" onChange={pickFile} style={{ display: "none" }} />
        </label>
      </div>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={plan ? 3 : 5} spellCheck={false}
        placeholder="…or paste the AI's CSV here (header: id,category,merchant_name,make_rule,pair_with,offsets,show_in_month,note,why)"
        style={{ width: "100%", fontFamily: "ui-monospace, monospace", fontSize: 12, padding: 8, resize: "vertical" }} />

      {plan && (
        <div style={{ marginTop: 14, display: "grid", gap: 12 }}>
          {chips.length > 0 ? (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, fontSize: 13 }}>
              {chips.map(([n, label]) => <span key={label} className="v2-chip" style={{ cursor: "default" }}><b className="fig">{n}</b> {label}</span>)}
            </div>
          ) : <div style={{ fontSize: 13, color: "var(--text-3)" }}>Nothing to change in this file.</div>}

          {Object.keys(plan.counts).length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 14px", fontSize: 12.5, color: "var(--text-2)" }}>
              {Object.entries(plan.counts).sort((a, b) => b[1] - a[1]).map(([c, n]) => (
                <span key={c} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <span aria-hidden style={{ width: 8, height: 8, borderRadius: 2, background: categoryColor(c) }} />{c} <span className="fig" style={{ color: "var(--text-3)" }}>{n}</span>
                </span>
              ))}
            </div>
          )}

          {plan.changes.length > 0 && (
            <div style={{ maxHeight: 260, overflowY: "auto", border: "1px solid var(--rule)", borderRadius: 8 }}>
              <table className="v2-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                <tbody>
                  {plan.changes.slice(0, 300).map(({ id, before: t, patch, why }) => (
                    <tr key={id} style={{ cursor: "default" }}>
                      <td style={{ textAlign: "left", color: "var(--text-3)", width: 70 }}>{fmtDay(t.date)}</td>
                      <td style={{ textAlign: "left", maxWidth: 230, overflow: "hidden", textOverflow: "ellipsis" }} title={t.description}>{t.description}</td>
                      <td className="fig" style={{ width: 80 }}>{t.amount.toFixed(2)}</td>
                      <td style={{ textAlign: "left", whiteSpace: "normal" }}>
                        {patch.category && <span>{t.category} → <b>{patch.category}</b></span>}
                        {patch.pairWith && <span style={{ color: "var(--text-3)" }}> · pays back a charge</span>}
                        {patch.offsets && <span style={{ color: "var(--text-3)" }}> · offsets {patch.offsets}</span>}
                        {patch.month && <span style={{ color: "var(--text-3)" }}> · counts in {patch.month}</span>}
                        {patch.notes && <span style={{ color: "var(--text-3)" }}> · note</span>}
                        {why && <div style={{ color: "var(--text-4)", fontSize: 11.5 }}>{why}</div>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {plan.rules.length > 0 && (
            <div style={{ fontSize: 12.5, color: "var(--text-2)" }}>
              <b>New rules:</b> {plan.rules.slice(0, 12).map((r) => `${r.p} → ${r.cat}`).join(" · ")}{plan.rules.length > 12 ? ` · and ${plan.rules.length - 12} more` : ""}
            </div>
          )}
          {plan.problems.length > 0 && (
            <div style={{ fontSize: 12.5, color: "var(--down)" }}>
              <b>Skipped ({plan.problems.length}):</b> {plan.problems.slice(0, 6).join("; ")}{plan.problems.length > 6 ? "; …" : ""}
            </div>
          )}
          {plan.comments.length > 0 && (
            <div style={{ fontSize: 12.5, color: "var(--text-3)" }}><b>Notes from the AI:</b> {plan.comments.slice(0, 8).join(" · ")}</div>
          )}

          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary" onClick={apply} disabled={busy || !plan.changes.length && !plan.rules.length && !Object.keys(plan.merchants).length}>
              <Check size={14} /> {busy ? "Applying" : `Apply ${plan.changes.length} change${plan.changes.length === 1 ? "" : "s"}`}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
