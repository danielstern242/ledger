import { useState } from "react";
import { ArrowLeft, ArrowRight, FileSpreadsheet, Landmark, LineChart, Lock, Sparkles } from "lucide-react";
import { AiKey, Ext, PlaidGuide, PlaidKeys } from "./KeysForm.jsx";
import { useConfigStatus } from "./useConfigStatus.js";

// First launch: what Ledger is, how your data is kept, optional Plaid and AI keys,
// then a first way to add data. Every step after the first can be skipped and
// changed later in Settings.
const STEPS = ["welcome", "privacy", "plaid", "ai", "data"];

function Choice(props) {
  const { icon: Icon, title, text, onClick, disabled } = props;
  return (
    <button className="v2-rowbtn" onClick={onClick} disabled={disabled}
      style={{ display: "grid", gridTemplateColumns: "28px 1fr", gap: 10, textAlign: "left", padding: "12px 14px", border: "1px solid var(--rule-strong)",
        borderRadius: 10, background: "transparent", color: "inherit", cursor: disabled ? "default" : "pointer", font: "inherit" }}>
      <Icon size={18} style={{ marginTop: 2, color: "var(--accent)" }} />
      <span><span style={{ display: "block", fontWeight: 500, fontSize: 14 }}>{title}</span><span style={{ fontSize: 12.5, color: "var(--text-3)" }}>{text}</span></span>
    </button>
  );
}

export function SetupWizard({ onFinish }) {
  const [status, refresh] = useConfigStatus();
  const [step, setStep] = useState(0);
  const id = STEPS[step];
  const next = () => setStep((s) => Math.min(STEPS.length - 1, s + 1));
  const back = () => setStep((s) => Math.max(0, s - 1));
  const finish = async (then) => {
    await fetch("/api/config", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ setupDone: true }) }).catch(() => {});
    onFinish(then);
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="Set up Ledger"
      style={{ position: "fixed", inset: 0, zIndex: 80, background: "var(--ground)", overflowY: "auto", display: "grid", placeItems: "start center", padding: "6vh 20px" }}>
      <div style={{ width: "100%", maxWidth: 620 }}>
        <div style={{ display: "flex", gap: 6, marginBottom: 28 }} aria-hidden>
          {STEPS.map((s, i) => <span key={s} style={{ flex: 1, height: 3, borderRadius: 2, background: i <= step ? "var(--accent)" : "var(--rule-strong)" }} />)}
        </div>

        {id === "welcome" && (
          <>
            <div className="v2-wordmark" style={{ fontSize: 22, marginBottom: 18 }}>Ledger</div>
            <h1 style={{ fontSize: 28, fontWeight: 400, margin: "0 0 12px", letterSpacing: "-0.02em" }}>Your investments and spending, in one place</h1>
            <p style={{ fontSize: 15, color: "var(--text-2)", lineHeight: 1.6, margin: "0 0 10px" }}>
              Ledger tracks what your portfolio is worth, how it's doing against the S&P 500, your net worth, and where your money goes each month.
            </p>
            <p style={{ fontSize: 15, color: "var(--text-2)", lineHeight: 1.6, margin: 0 }}>
              Setting up takes a few minutes. You can skip any step and come back to it in Settings.
            </p>
          </>
        )}

        {id === "privacy" && (
          <>
            <h1 style={{ fontSize: 24, fontWeight: 400, margin: "0 0 14px", display: "flex", gap: 10, alignItems: "center" }}><Lock size={20} /> Your data stays on this computer</h1>
            <ul style={{ fontSize: 14.5, color: "var(--text-2)", lineHeight: 1.6, paddingLeft: 20, margin: 0 }}>
              <li>Everything Ledger knows about your money is saved in a folder on this computer{status?.dataDir ? <> (<code style={{ fontSize: 12 }}>{status.dataDir}</code>)</> : null}. There's no Ledger account and no Ledger server.</li>
              <li>To connect a bank, you use your own free Plaid account. Your bank password goes to Plaid and your bank, never to Ledger.</li>
              <li>Stock prices come from Yahoo Finance. Ledger only sends ticker symbols, never amounts.</li>
              <li>If you turn on AI, the questions you ask (with the spending they're about) go to Anthropic using your own key.</li>
            </ul>
          </>
        )}

        {id === "plaid" && (
          <>
            <h1 style={{ fontSize: 24, fontWeight: 400, margin: "0 0 6px", display: "flex", gap: 10, alignItems: "center" }}><Landmark size={20} /> Connect your bank (optional)</h1>
            <p style={{ fontSize: 14, color: "var(--text-3)", margin: "0 0 16px", lineHeight: 1.55 }}>
              With Plaid, Ledger pulls in card and checking transactions, balances and brokerage holdings on its own. Without it, you can import statement files from your bank instead.
            </p>
            <PlaidGuide />
            <div className="panel" style={{ padding: 16, marginTop: 16 }}><PlaidKeys status={status} onSaved={refresh} /></div>
            <p style={{ fontSize: 12.5, color: "var(--text-4)", margin: "10px 0 0" }}>
              Waiting on Plaid's approval? Choose Sandbox to try Ledger with Plaid's test bank (sign in with <code>user_good</code> / <code>pass_good</code>), and switch to Production later in Settings.
            </p>
          </>
        )}

        {id === "ai" && (
          <>
            <h1 style={{ fontSize: 24, fontWeight: 400, margin: "0 0 6px", display: "flex", gap: 10, alignItems: "center" }}><Sparkles size={20} /> Ask questions about your spending (optional)</h1>
            <p style={{ fontSize: 14, color: "var(--text-3)", margin: "0 0 16px", lineHeight: 1.55 }}>
              With an Anthropic API key, you can ask things like "what did I spend on travel this year?" and get category suggestions for new merchants.
              Get a key at <Ext href="https://console.anthropic.com/settings/keys">console.anthropic.com</Ext>; it's pay-as-you-go, usually cents a month.
            </p>
            <div className="panel" style={{ padding: 16 }}><AiKey status={status} onSaved={refresh} /></div>
          </>
        )}

        {id === "data" && (
          <>
            <h1 style={{ fontSize: 24, fontWeight: 400, margin: "0 0 6px" }}>Add your first data</h1>
            <p style={{ fontSize: 14, color: "var(--text-3)", margin: "0 0 16px" }}>Pick one to start. You can add the rest any time.</p>
            <div style={{ display: "grid", gap: 10 }}>
              <Choice icon={Landmark} title="Connect a bank or card" disabled={!status?.plaid}
                text={status?.plaid ? "Sign in through Plaid; transactions and balances come in automatically." : "Add Plaid keys in the previous step first."} onClick={() => finish("connect")} />
              <Choice icon={FileSpreadsheet} title="Import a bank or card statement"
                text="A CSV file downloaded from your bank's website (Date, Description and Amount columns)." onClick={() => finish("statement")} />
              <Choice icon={LineChart} title="Import brokerage holdings"
                text="A positions CSV from your brokerage, or add holdings one at a time." onClick={() => finish("holdings")} />
            </div>
          </>
        )}

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 28 }}>
          {step > 0 ? <button className="btn btn-ghost" onClick={back}><ArrowLeft size={14} /> Back</button> : <span />}
          {id === "data"
            ? <button className="btn btn-ghost" onClick={() => finish(null)}>Skip for now</button>
            : <button className="btn btn-primary" onClick={next}>
                {id === "welcome" ? "Get started" : (id === "plaid" && !status?.plaid) || (id === "ai" && !status?.ai) ? "Skip" : "Continue"} <ArrowRight size={14} />
              </button>}
        </div>
      </div>
    </div>
  );
}
