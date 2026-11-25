import { useEffect, useState } from "react";
import { Field, Modal, inputStyle } from "../components/ui.jsx";

// App settings stored in data/settings.json on the server.
export function SettingsModal({ onClose, onSaved }) {
  const [earliest, setEarliest] = useState("");
  const [status, setStatus] = useState("loading");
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
    <Modal title="Settings" onClose={onClose}>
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
    </Modal>
  );
}
