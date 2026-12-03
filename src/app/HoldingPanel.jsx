import { useState } from "react";
import { Eye, EyeOff, Pencil, Trash2 } from "lucide-react";
import { PriceChart } from "../components/PriceChart.jsx";
import { dayContribution } from "./Overview.jsx";
import { Money, Pct, money, pct, usePrivacy } from "./ui.jsx";
import { EXT_LABEL } from "../lib/format.js";

// Slide-out detail for one holding: price history, the position, and actions.
export function HoldingPanel({ h, totalValue, excluded, onEdit, onRemove, onToggleExclude }) {
  const hidden = usePrivacy();
  const [confirming, setConfirming] = useState(false);
  const weight = totalValue > 0 && !excluded ? (h.value / totalValue) * 100 : null;
  const today = dayContribution(h);
  // Every purchase with its shares and price. The first one's shares and price are what's
  // left of the total once the later purchases are taken out (its date may be estimated).
  const adds = (h.adds || []).map((a) => ({ date: String(a.date).slice(0, 10), shares: Number(a.shares), cost: Number(a.cost) }));
  const addShares = adds.reduce((s, a) => s + a.shares, 0);
  const firstShares = h.shares - addShares;
  const firstCost = firstShares > 0 ? (h.shares * h.costBasis - adds.reduce((s, a) => s + a.shares * a.cost, 0)) / firstShares : null;
  const lots = [
    ...(firstShares > 1e-9 ? [{ date: h.purchaseDate || null, shares: +firstShares.toFixed(6), cost: firstCost, first: true }] : []),
    ...adds,
  ];

  return (
    <div style={{ padding: "22px 22px 28px" }}>
      <div style={{ paddingRight: 36 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
          <h2 style={{ margin: 0, fontSize: 24, fontWeight: 500 }}>{h.ticker}</h2>
          {excluded && <span style={{ fontSize: 12, color: "var(--text-3)" }}>Hidden from totals</span>}
        </div>
        <div style={{ color: "var(--text-2)", marginTop: 2 }}>{h.name || "—"}</div>
        <div style={{ color: "var(--text-3)", fontSize: 12.5, marginTop: 2 }}>
          {[h.sector, h.account].filter(Boolean).join(", ") || "Unclassified"}
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "baseline", gap: 10, margin: "18px 0 6px" }}>
        <span className="fig keep-visible" style={{ fontSize: 30, fontWeight: 300, letterSpacing: "-0.02em" }}>{money(h.price)}</span>
        <Pct value={h.dayChangePct} />
        <span style={{ color: "var(--text-3)", fontSize: 12.5 }}>today</span>
      </div>
      {h.extPrice > 0 && (
        <div style={{ display: "flex", alignItems: "baseline", gap: 8, margin: "-2px 0 8px", fontSize: 13.5 }}>
          <span style={{ color: "var(--text-3)" }}>{EXT_LABEL[h.extSession] || "Extended hours"}</span>
          <span className="fig keep-visible">{money(h.extPrice)}</span>
          <Pct value={h.extChangePct} />
          {h.extTime && <span style={{ color: "var(--text-4)", fontSize: 12 }}>{new Date(h.extTime).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZoneName: "short" })}</span>}
        </div>
      )}

      <div style={{ margin: "0 -6px 18px" }}>
        <PriceChart ticker={h.ticker} height={170} />
      </div>

      <h3 style={{ fontSize: 14, fontWeight: 500, margin: "0 0 10px" }}>Your position</h3>
      <dl style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px 20px", margin: 0, fontSize: 13 }}>
        <Stat label="Market value"><Money value={h.value} /></Stat>
        <Stat label="Weight">{weight == null ? "—" : <span className="fig keep-visible">{pct(weight, { signed: false, digits: 1 })}</span>}</Stat>
        <Stat label="Shares"><span className="fig">{hidden ? "•••" : h.shares.toLocaleString("en-US", { maximumFractionDigits: 4 })}</span></Stat>
        <Stat label="Average cost"><span className="fig keep-visible">{money(h.costBasis)}</span></Stat>
        <Stat label="Cost basis"><Money value={h.costTotal} /></Stat>
        <Stat label="Today">{today == null ? "—" : <Money value={today} signed tone />}</Stat>
        <Stat label="Unrealized gain"><Money value={h.gain} signed tone /></Stat>
        <Stat label="Return"><Pct value={h.gainPct} /></Stat>
      </dl>

      {lots.length > 0 && (
        <>
          <h3 style={{ fontSize: 14, fontWeight: 500, margin: "22px 0 8px" }}>Purchases{lots.length > 1 ? ` (${lots.length})` : ""}</h3>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <tbody>
              {lots.map((l, i) => (
                <tr key={i} style={{ borderTop: "1px solid var(--rule)" }}>
                  <td style={{ padding: "7px 0", color: "var(--text-2)" }}>
                    {l.date ? new Date(l.date + "T12:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : <span style={{ color: "var(--text-4)" }}>Date not set</span>}
                  </td>
                  <td className="fig" style={{ textAlign: "right", color: "var(--text-2)" }}>
                    {hidden ? "•••" : l.shares.toLocaleString("en-US", { maximumFractionDigits: 4 })} sh
                  </td>
                  <td className="fig keep-visible" style={{ textAlign: "right", color: "var(--text-3)" }}>{l.cost != null ? `at ${money(l.cost)}` : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <div style={{ display: "flex", gap: 8, marginTop: 24, flexWrap: "wrap" }}>
        <button className="btn" onClick={() => onEdit(h)}><Pencil size={13} /> Edit</button>
        <button className="btn" onClick={() => onToggleExclude(h.id)}>
          {excluded ? <><Eye size={13} /> Include in totals</> : <><EyeOff size={13} /> Hide from totals</>}
        </button>
        {!confirming ? (
          <button className="btn btn-danger" style={{ marginLeft: "auto" }} onClick={() => setConfirming(true)}><Trash2 size={13} /> Remove</button>
        ) : (
          <span style={{ marginLeft: "auto", display: "inline-flex", gap: 6, alignItems: "center", fontSize: 13 }}>
            Remove {h.ticker}?
            <button className="btn btn-danger" onClick={() => onRemove(h.id)}>Remove</button>
            <button className="btn btn-ghost" onClick={() => setConfirming(false)}>Cancel</button>
          </span>
        )}
      </div>
    </div>
  );
}

function Stat({ label, children }) {
  return (
    <div>
      <dt style={{ color: "var(--text-3)", marginBottom: 2 }}>{label}</dt>
      <dd style={{ margin: 0, fontSize: 15 }}>{children}</dd>
    </div>
  );
}
