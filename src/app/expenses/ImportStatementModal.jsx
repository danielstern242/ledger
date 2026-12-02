import { useRef, useState } from "react";
import { AlertCircle, Upload } from "lucide-react";
import { Modal } from "../../components/ui.jsx";
import { mergeStatement, parseStatement } from "../../lib/expenses/statements.js";

const fmt = (d) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

// Import one or more bank / card CSVs with a preview of what's new.
export function ImportStatementModal({ x, onClose, onDone }) {
  const [files, setFiles] = useState([]); // [{ name, text, parsed?, preview?, error? }]
  const [dragging, setDragging] = useState(false);
  const ref = useRef(null);

  const read = async (list) => {
    const out = [];
    let base = x.transactions;
    for (const f of [...list]) {
      const text = await f.text();
      try {
        const parsed = parseStatement(text, f.name);
        const preview = mergeStatement(base, parsed, { rules: x.rules, profile: x.profile });
        base = preview.transactions;
        const dates = parsed.rows.map((r) => r.date).sort();
        out.push({ name: f.name, text, parsed, preview, from: dates[0], to: dates[dates.length - 1] });
      } catch (e) { out.push({ name: f.name, error: e.message }); }
    }
    setFiles(out);
  };
  const ok = files.filter((f) => !f.error);
  const newCount = ok.reduce((s, f) => s + f.preview.added.length, 0);
  const review = ok.reduce((s, f) => s + f.preview.added.filter((t) => t.needsReview).length, 0);

  const run = () => {
    let added = 0;
    for (const f of ok) added += x.importStatement(f.text, f.name).added.length;
    onDone(added, review);
  };

  return (
    <Modal title="Import statements" onClose={onClose} width={560}>
      <div onClick={() => ref.current?.click()} onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); read(e.dataTransfer.files); }}
        style={{ border: `1px dashed ${dragging ? "var(--accent)" : "var(--rule-strong)"}`, borderRadius: 10, padding: "18px 16px", textAlign: "center",
          cursor: "pointer", marginBottom: 16, background: dragging ? "var(--accent-dim)" : "var(--panel-raised)" }}>
        <Upload size={18} style={{ color: "var(--text-3)", marginBottom: 6 }} />
        <div style={{ fontSize: 13.5, color: "var(--text-2)" }}>{files.length ? files.map((f) => f.name).join(", ") : "Choose or drop bank and card CSVs"}</div>
        <div style={{ fontSize: 12, color: "var(--text-4)", marginTop: 4 }}>
          Download a CSV from your bank or card's website. Any file with Date, Description and Amount columns (or separate Debit and Credit columns) works; Bank of America files are recognized exactly.
        </div>
        <input ref={ref} type="file" accept=".csv,text/csv" multiple style={{ display: "none" }} onChange={(e) => { read(e.target.files); e.target.value = ""; }} />
      </div>

      {files.map((f) => (
        <div key={f.name} style={{ fontSize: 13, padding: "8px 0", borderTop: "1px solid var(--rule)" }}>
          <div style={{ fontWeight: 500 }}>{f.name}</div>
          {f.error ? (
            <div style={{ color: "var(--down)", display: "flex", gap: 6, marginTop: 2 }}><AlertCircle size={14} />{f.error}</div>
          ) : (
            <div style={{ color: "var(--text-3)", marginTop: 2 }}>
              {f.parsed.format}, {fmt(f.from)} to {fmt(f.to)}: {f.preview.added.length} new
              {f.preview.duplicates > 0 && `, ${f.preview.duplicates} already imported`}
              {f.preview.skippedTransfers > 0 && `, ${f.preview.skippedTransfers} transfers and card payments left out`}
              {f.parsed.endBalance && `. Updates your checking balance to $${f.parsed.endBalance.balance.toLocaleString("en-US", { minimumFractionDigits: 2 })}`}.
            </div>
          )}
        </div>
      ))}

      <p style={{ fontSize: 12, color: "var(--text-4)", margin: "12px 0 16px" }}>
        Tip: CSVs saved into the <code>inbox</code> folder inside your Ledger data folder import automatically the next time you open Ledger.
      </p>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", alignItems: "center" }}>
        {newCount > 0 && review > 0 && <span style={{ fontSize: 12.5, color: "var(--text-3)", marginRight: "auto" }}>{review} will need a category</span>}
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" onClick={run} disabled={!newCount}>Import {newCount || ""} transaction{newCount === 1 ? "" : "s"}</button>
      </div>
    </Modal>
  );
}
