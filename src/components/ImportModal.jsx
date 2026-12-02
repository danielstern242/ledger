import { useMemo, useRef, useState } from "react";
import { Upload, AlertCircle } from "lucide-react";
import { Field, Modal, inputStyle } from "./ui.jsx";
import { applyImport, parsePositionsCsv } from "../lib/importCsv.js";

// Import a brokerage positions CSV into an account: adds new positions and updates
// shares/cost for existing ones. Never removes holdings — that's done manually.
export function ImportModal({ holdings, accounts, onClose, onApply }) {
  const [fileName, setFileName] = useState(null);
  const [parsed, setParsed] = useState(null);
  const [error, setError] = useState(null);
  const [account, setAccount] = useState("");
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef(null);

  const multiAccount = parsed && new Set(parsed.positions.map((p) => p.account || "")).size > 1;

  const readFile = async (file) => {
    if (!file) return;
    setFileName(file.name); setError(null); setParsed(null);
    try {
      const result = parsePositionsCsv(await file.text());
      setParsed(result);
      setAccount(result.account || (accounts.length === 1 ? accounts[0] : ""));
    } catch (e) { setError(e.message); }
  };

  const preview = useMemo(() => {
    if (!parsed) return null;
    if (!multiAccount && !account.trim()) return null;
    return applyImport(holdings, parsed.positions, multiAccount ? undefined : account.trim());
  }, [parsed, account, multiAccount, holdings]);

  const chip = (label, list, color) => list.length > 0 && (
    <div style={{ marginBottom: 10 }}>
      <div style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: "0.15em", color, marginBottom: 4 }}>
        {label} · {list.length}
      </div>
      <div style={{ fontFamily: "JetBrains Mono", fontSize: 12, color: "var(--text-2)", lineHeight: 1.6 }}>{list.join("  ")}</div>
    </div>
  );

  return (
    <Modal title="Import positions" onClose={onClose} width={520}>
      <div
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); readFile(e.dataTransfer.files?.[0]); }}
        style={{ border: `1px dashed ${dragging ? "var(--accent)" : "var(--bd-card)"}`, borderRadius: 10, padding: "18px 16px",
          textAlign: "center", cursor: "pointer", marginBottom: 16, background: dragging ? "var(--accent-dim)" : "var(--bg-input)" }}>
        <Upload size={18} style={{ color: "var(--text-3)", marginBottom: 6 }} />
        <div style={{ fontSize: 13, color: "var(--text-2)" }}>{fileName || "Choose or drop a positions CSV"}</div>
        <div style={{ fontSize: 11, color: "var(--text-4)", marginTop: 4 }}>
          Download your positions from your brokerage's website. Any CSV with Symbol, Quantity and a cost column works; Merrill files are recognized exactly.
        </div>
        <input ref={inputRef} type="file" accept=".csv,text/csv" style={{ display: "none" }}
          onChange={(e) => { readFile(e.target.files?.[0]); e.target.value = ""; }} />
      </div>

      {error && (
        <div style={{ display: "flex", gap: 8, fontSize: 12, color: "var(--down)", marginBottom: 12 }}>
          <AlertCircle size={14} style={{ flexShrink: 0, marginTop: 1 }} />{error}
        </div>
      )}

      {parsed && (
        <>
          <div style={{ fontSize: 12, color: "var(--text-3)", marginBottom: 14 }}>
            Found {parsed.positions.length} position{parsed.positions.length === 1 ? "" : "s"}
            {parsed.broker ? ` in a ${parsed.broker} export` : ""}.
          </div>
          {multiAccount ? (
            <div style={{ fontSize: 12, color: "var(--text-3)", marginBottom: 14 }}>
              This file has several accounts ({[...new Set(parsed.positions.map((p) => p.account))].join(", ")}); each is updated separately.
            </div>
          ) : (
            <Field label="Account" hint="New positions are added and existing ones updated. Nothing is removed.">
              <input value={account} onChange={(e) => setAccount(e.target.value)} list="ledger-accounts"
                placeholder="e.g. Fidelity Roth IRA" style={inputStyle} />
              <datalist id="ledger-accounts">{accounts.map((a) => <option key={a} value={a} />)}</datalist>
            </Field>
          )}
          {preview && (
            <div style={{ padding: "12px 14px", borderRadius: 8, background: "var(--bg-input)", marginBottom: 14 }}>
              {chip("New", preview.changes.added, "var(--up)")}
              {chip("Updated", preview.changes.updated, "var(--accent)")}
              {chip("Unchanged", preview.changes.unchanged, "var(--text-4)")}
              {chip("Not in file · kept", preview.changes.notInFile, "var(--text-4)")}
            </div>
          )}
          {parsed.warnings.map((w) => (
            <div key={w} style={{ fontSize: 11, color: "var(--down)", marginBottom: 6 }}>{w}</div>
          ))}
        </>
      )}

      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 4 }}>
        <button onClick={onClose} className="btn" style={{ padding: "8px 16px", fontSize: 13 }}>Cancel</button>
        <button onClick={() => preview && onApply(preview)} disabled={!preview} className="btn btn-primary"
          style={{ padding: "8px 16px", fontSize: 13, opacity: preview ? 1 : 0.5 }}>
          Import
        </button>
      </div>
    </Modal>
  );
}
