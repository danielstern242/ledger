import { useState } from "react";
import { AlertCircle, Check, ExternalLink, Loader2 } from "lucide-react";

// Plaid and Anthropic keys, entered in the app (setup wizard, Settings and the
// Connected accounts dialog). Keys are checked with the provider before saving and
// are kept on this computer; the server never sends them back, only the last 4 characters.
const postJson = (url, body, method = "POST") =>
  fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());

const label = { display: "block", fontSize: 12.5, color: "var(--text-3)", marginBottom: 4 };
const input = { width: "100%", padding: "8px 10px", fontSize: 13.5, borderRadius: 7, boxSizing: "border-box" };

function Result({ state }) {
  if (!state) return null;
  if (state === "checking") return <div style={{ fontSize: 13, color: "var(--text-3)", display: "flex", gap: 6, alignItems: "center" }}><Loader2 size={14} className="spin" /> Checking…</div>;
  if (state.ok) return <div style={{ fontSize: 13, color: "var(--up)", display: "flex", gap: 6, alignItems: "center" }}><Check size={14} /> {state.msg}</div>;
  return <div style={{ fontSize: 13, color: "var(--down)", display: "flex", gap: 6, alignItems: "flex-start", lineHeight: 1.45 }}><AlertCircle size={14} style={{ flexShrink: 0, marginTop: 2 }} /> {state.error}</div>;
}

export const Ext = ({ href, children }) => (
  <a href={href} target="_blank" rel="noreferrer" style={{ color: "var(--text-1)", textDecorationColor: "var(--accent-bd)", textUnderlineOffset: 3, display: "inline-flex", alignItems: "center", gap: 3 }}>
    {children}<ExternalLink size={11} />
  </a>
);

export function PlaidKeys({ status, onSaved }) {
  const [env, setEnv] = useState(status?.plaidEnv || "production");
  const [id, setId] = useState("");
  const [secret, setSecret] = useState("");
  const [state, setState] = useState(null);
  const save = async () => {
    setState("checking");
    const body = { plaidClientId: id, plaidSecret: secret, plaidEnv: env };
    const t = await postJson("/api/config/test-plaid", body).catch(() => ({ ok: false, error: "Couldn't reach Ledger's server." }));
    if (!t.ok) return setState(t);
    await postJson("/api/config", body, "PUT");
    setId(""); setSecret("");
    setState({ ok: true, msg: "Plaid keys work and are saved." });
    onSaved?.();
  };
  const remove = async () => {
    await postJson("/api/config", { plaidClientId: "", plaidSecret: "", plaidEnv: "" }, "PUT");
    setState(null); onSaved?.();
  };
  return (
    <div style={{ display: "grid", gap: 10 }}>
      {status?.plaid && (
        <div style={{ fontSize: 13, color: "var(--text-2)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <span><Check size={13} style={{ color: "var(--up)", verticalAlign: -2 }} /> Plaid is set up ({status.plaidEnv === "sandbox" ? "Sandbox, test data" : "Production"}, client ID {status.plaidClientId}). Enter new keys below to replace them.</span>
          <button className="btn btn-ghost" onClick={remove}>Remove</button>
        </div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "140px 1fr", gap: 10 }}>
        <div>
          <label style={label} htmlFor="plaid-env">Environment</label>
          <select id="plaid-env" value={env} onChange={(e) => setEnv(e.target.value)} style={input}>
            <option value="production">Production</option>
            <option value="sandbox">Sandbox (test)</option>
          </select>
        </div>
        <div>
          <label style={label} htmlFor="plaid-id">Client ID</label>
          <input id="plaid-id" value={id} onChange={(e) => setId(e.target.value)} placeholder={status?.plaid ? status.plaidClientId : "e.g. 64f1c2…"} autoComplete="off" spellCheck={false} style={input} />
        </div>
      </div>
      <div>
        <label style={label} htmlFor="plaid-secret">Secret ({env === "sandbox" ? "Sandbox" : "Production"})</label>
        <input id="plaid-secret" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="off" spellCheck={false} style={input} />
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <button className="btn btn-primary" onClick={save} disabled={!id.trim() || !secret.trim() || state === "checking"}>Check and save</button>
        <Result state={state} />
      </div>
    </div>
  );
}

export function AiKey({ status, onSaved }) {
  const [key, setKey] = useState("");
  const [state, setState] = useState(null);
  const save = async () => {
    setState("checking");
    const t = await postJson("/api/config/test-ai", { anthropicKey: key }).catch(() => ({ ok: false, error: "Couldn't reach Ledger's server." }));
    if (!t.ok) return setState(t);
    await postJson("/api/config", { anthropicKey: key }, "PUT");
    setKey(""); setState({ ok: true, msg: "Key works and is saved." }); onSaved?.();
  };
  const remove = async () => { await postJson("/api/config", { anthropicKey: "" }, "PUT"); setState(null); onSaved?.(); };
  return (
    <div style={{ display: "grid", gap: 10 }}>
      {status?.ai && (
        <div style={{ fontSize: 13, color: "var(--text-2)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <span><Check size={13} style={{ color: "var(--up)", verticalAlign: -2 }} /> AI is on (key {status.aiKey}).</span>
          <button className="btn btn-ghost" onClick={remove}>Remove</button>
        </div>
      )}
      <div>
        <label style={label} htmlFor="ai-key">Anthropic API key</label>
        <input id="ai-key" type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk-ant-…" autoComplete="off" spellCheck={false} style={input} />
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <button className="btn btn-primary" onClick={save} disabled={!key.trim() || state === "checking"}>Check and save</button>
        <Result state={state} />
      </div>
    </div>
  );
}

// Step-by-step for someone who has never used Plaid
export function PlaidGuide() {
  const li = { marginBottom: 8 };
  return (
    <ol style={{ margin: 0, paddingLeft: 20, fontSize: 13.5, lineHeight: 1.55, color: "var(--text-2)" }}>
      <li style={li}>Create a free Plaid account at <Ext href="https://dashboard.plaid.com/signup">dashboard.plaid.com</Ext>. Plaid is the service many finance apps use to connect to banks.</li>
      <li style={li}>In Plaid's dashboard, ask for <strong>production access</strong> (the free plan covers up to 10 bank connections). Plaid asks about your "company" and use: your own name and "a personal dashboard for my own accounts" is fine. Ask for <strong>Transactions</strong>, and <strong>Investments</strong> if you want brokerage holdings.</li>
      <li style={li}>Some large banks (for example Chase, Bank of America and Wells Fargo) need one more approval in Plaid's dashboard before they work. Plaid shows this as a checklist; it can take a few days.</li>
      <li style={li}>Open <strong>Developers → Keys</strong> in Plaid's dashboard and copy your <strong>client ID</strong> and <strong>Production secret</strong> into the boxes below.</li>
    </ol>
  );
}
