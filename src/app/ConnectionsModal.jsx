import { useCallback, useEffect, useState } from "react";
import { AlertCircle, Landmark, LineChart, Loader2, RefreshCw } from "lucide-react";
import { Modal } from "../components/ui.jsx";

// Plaid Link runs in Plaid's own window: your bank password goes to Plaid and your
// bank, never to Ledger. Loaded only when you open this dialog.
let linkScript = null;
function loadPlaidLink() {
  if (window.Plaid) return Promise.resolve(window.Plaid);
  linkScript ||= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://cdn.plaid.com/link/v2/stable/link-initialize.js";
    s.onload = () => resolve(window.Plaid);
    s.onerror = () => { linkScript = null; reject(new Error("Couldn't load Plaid. Check your internet connection.")); };
    document.head.appendChild(s);
  });
  return linkScript;
}

const post = async (url, body) => {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b.error || `HTTP ${r.status}`);
  return b;
};
const ago = (iso) => {
  if (!iso) return "not yet";
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};
const NEEDS_LOGIN = new Set(["ITEM_LOGIN_REQUIRED", "PENDING_EXPIRATION", "PENDING_DISCONNECT"]);

// Connected accounts: link Bank of America (cards and checking) and Merrill
// (holdings) through Plaid; Ledger then syncs them on its own.
export function ConnectionsModal({ onClose, onSync }) {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(null); // "bank" | "brokerage" | itemId | "sync"
  const [error, setError] = useState(null);

  const refresh = useCallback(() => fetch("/api/plaid/status").then((r) => r.json()).then(setStatus).catch(() => setError("Couldn't reach the server. Is the app running?")), []);
  useEffect(() => { refresh(); }, [refresh]);

  // kind: "bank" or "brokerage"; itemId: sign in again to an existing connection
  const connect = async (kind, itemId) => {
    setError(null); setBusy(itemId || kind);
    try {
      const [{ linkToken }, Plaid] = await Promise.all([post("/api/plaid/link-token", { kind, itemId }), loadPlaidLink()]);
      await new Promise((resolve, reject) => {
        const handler = Plaid.create({
          token: linkToken,
          onSuccess: async (publicToken, meta) => {
            try {
              if (itemId) await post("/api/plaid/reconnected", { itemId });
              else await post("/api/plaid/exchange", { publicToken, kind, institution: meta.institution });
              resolve();
            } catch (e) { reject(e); }
          },
          onExit: (err) => (err ? reject(new Error(err.display_message || err.error_message || "Plaid closed before finishing.")) : resolve()),
        });
        handler.open();
      });
      await refresh();
      await onSync();
    } catch (e) { setError(e.message); }
    setBusy(null);
  };

  const syncNow = async () => {
    setError(null); setBusy("sync");
    try { await onSync(true); await refresh(); } catch (e) { setError(e.message); }
    setBusy(null);
  };

  const remove = async (item) => {
    if (!confirm(`Disconnect ${item.institution}? Transactions and holdings already in Ledger stay; new ones stop syncing.`)) return;
    setBusy(item.itemId);
    await fetch(`/api/plaid/items/${encodeURIComponent(item.itemId)}`, { method: "DELETE" }).catch(() => {});
    await refresh(); setBusy(null);
  };

  const items = status?.items || [];
  return (
    <Modal title="Connected accounts" onClose={onClose} width={560}>
      {!status ? (
        <div style={{ display: "grid", placeItems: "center", padding: 24 }}><Loader2 size={18} style={{ animation: "spin 1s linear infinite", color: "var(--text-3)" }} /></div>
      ) : !status.configured ? (
        <div style={{ fontSize: 13.5, color: "var(--text-2)", lineHeight: 1.55 }}>
          <p style={{ marginTop: 0 }}>Ledger connects to your bank through Plaid. To turn it on, add your Plaid keys (Plaid dashboard → Developers → Keys) to a file named <code>.env</code> in the ledger folder:</p>
          <pre style={{ background: "var(--panel-raised)", padding: "10px 12px", borderRadius: 8, fontSize: 12.5 }}>PLAID_CLIENT_ID=your-client-id{"\n"}PLAID_SECRET=your-production-secret</pre>
          <p style={{ marginBottom: 0, color: "var(--text-3)" }}>Then restart the app. The keys stay on your computer; <code>.env</code> is never committed.</p>
        </div>
      ) : (
        <>
          <p style={{ fontSize: 13, color: "var(--text-3)", margin: "0 0 14px" }}>
            Ledger checks for new card and checking transactions and updates your holdings every 6 hours while it's running, and each time you open it.
            Pending charges appear once they post.
          </p>
          {items.length === 0 && <div style={{ fontSize: 13.5, color: "var(--text-3)", padding: "8px 0 14px" }}>Nothing connected yet.</div>}
          {items.map((item) => {
            const login = item.error && NEEDS_LOGIN.has(item.error.code);
            return (
              <div key={item.itemId} style={{ borderTop: "1px solid var(--rule)", padding: "10px 0", fontSize: 13 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <div style={{ fontWeight: 500, display: "flex", alignItems: "center", gap: 6 }}>
                    {item.kind === "brokerage" ? <LineChart size={14} /> : <Landmark size={14} />}{item.institution}
                  </div>
                  <div style={{ display: "flex", gap: 6 }}>
                    {item.error && <button className="btn" disabled={!!busy} onClick={() => connect(item.kind, item.itemId)}>{busy === item.itemId ? "Opening…" : "Sign in again"}</button>}
                    <button className="btn btn-ghost" disabled={!!busy} onClick={() => remove(item)}>Disconnect</button>
                  </div>
                </div>
                <div style={{ color: "var(--text-3)", marginTop: 3 }}>
                  {item.accounts.filter((a) => item.kind === "brokerage" ? a.type === "investment" : a.source).map((a) => a.name).join(" · ") || "No supported accounts"}
                </div>
                <div style={{ color: item.error ? "var(--down)" : "var(--text-4)", marginTop: 3, fontSize: 12.5, display: "flex", gap: 5 }}>
                  {item.error ? <><AlertCircle size={13} />{login ? `${item.institution} needs you to sign in again.` : item.error.message}</> : `Last synced ${ago(item.lastSync)}`}
                </div>
              </div>
            );
          })}
          {error && <div style={{ color: "var(--down)", fontSize: 13, display: "flex", gap: 6, margin: "8px 0" }}><AlertCircle size={14} />{error}</div>}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", borderTop: "1px solid var(--rule)", paddingTop: 14, marginTop: 4 }}>
            <button className="btn btn-primary" disabled={!!busy} onClick={() => connect("bank")}>
              <Landmark size={14} /> {busy === "bank" ? "Opening Plaid…" : "Connect bank or card"}
            </button>
            <button className="btn" disabled={!!busy} onClick={() => connect("brokerage")}>
              <LineChart size={14} /> {busy === "brokerage" ? "Opening Plaid…" : "Connect brokerage"}
            </button>
            {items.length > 0 && (
              <button className="btn btn-ghost" style={{ marginLeft: "auto" }} disabled={!!busy} onClick={syncNow}>
                <RefreshCw size={14} style={busy === "sync" ? { animation: "spin 1s linear infinite" } : undefined} /> Sync now
              </button>
            )}
          </div>
          <p style={{ fontSize: 12, color: "var(--text-4)", margin: "12px 0 0" }}>
            Bank of America: one sign-in brings in your checking and credit cards. Merrill: choose Merrill in Plaid and sign in with the same Bank of America / Merrill ID.
            Synced holdings update shares and cost in that account; positions you've sold are kept until you remove them.
          </p>
        </>
      )}
    </Modal>
  );
}
