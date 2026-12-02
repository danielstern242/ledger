import { useEffect, useState } from "react";
import { Field, Modal, inputStyle } from "../components/ui.jsx";
import { AiKey, PlaidKeys } from "./KeysForm.jsx";
import { useConfigStatus } from "./useConfigStatus.js";

// App settings stored in data/settings.json on the server.
export function SettingsModal({ onClose, onSaved }) {
  const [earliest, setEarliest] = useState("");
  const [status, setStatus] = useState("loading");
  const [config, refreshConfig] = useConfigStatus();
  useEffect(() => {
    fetch("/api/settings").then((r) => r.json())
      .then((s) => { setEarliest(s.earliestPurchaseDate || ""); setStatus("ready"); })
      .catch(() => setStatus("error"));
  }, []);
  const save = async () => {
    setStatus("saving");
    const r = await fetch("/api/settings", { method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ earliestPurchaseDate: earliest || null }) });
    if (r.ok) onSaved(); else setStatus("error");
  };
  return (
    <Modal title="Settings" onClose={onClose} width={560}>
      <div style={{ maxHeight: "74vh", overflowY: "auto", margin: -20, padding: 20 }}>
      <Field label="Earliest purchase date"
        hint="When a holding has no purchase date, Ledger estimates one from its cost basis. Estimates never go before this date. Leave blank for no limit.">
        <input type="date" value={earliest} max={new Date().toLocaleDateString("en-CA")} onChange={(e) => setEarliest(e.target.value)}
          style={inputStyle} disabled={status === "loading"} />
      </Field>
      <p style={{ fontSize: 12.5, color: "var(--text-3)", margin: "0 0 16px" }}>
        For exact dates, use Edit purchase dates on the Analysis page.
      </p>
      {status === "error" && <div style={{ fontSize: 12.5, color: "var(--down)", marginBottom: 12 }}>Couldn't reach the server. Is the app running?</div>}
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" onClick={save} disabled={status !== "ready"}>Save settings</button>
      </div>

      <h3 style={{ fontSize: 14, fontWeight: 500, margin: "26px 0 4px", paddingTop: 18, borderTop: "1px solid var(--rule)" }}>Connections & keys</h3>
      <p style={{ fontSize: 12.5, color: "var(--text-3)", margin: "0 0 14px" }}>Kept on this computer, in a file only your user account can read. Each saves on its own once it checks out.</p>
      <div style={{ fontSize: 12.5, fontWeight: 500, color: "var(--text-2)", marginBottom: 8 }}>Plaid (bank sync)</div>
      <PlaidKeys status={config} onSaved={refreshConfig} />
      <div style={{ fontSize: 12.5, fontWeight: 500, color: "var(--text-2)", margin: "20px 0 8px" }}>Anthropic (AI questions and suggestions)</div>
      <AiKey status={config} onSaved={refreshConfig} />
      {config?.dataDir && (
        <p style={{ fontSize: 12.5, color: "var(--text-3)", margin: "20px 0 0" }}>Your data is saved in <code style={{ fontSize: 11.5 }}>{config.dataDir}</code>. Use File → Show data folder or Export backup in the menu bar.</p>
      )}
      </div>
    </Modal>
  );
}
