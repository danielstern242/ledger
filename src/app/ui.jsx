import { createContext, useContext, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";

// ─── Privacy ─────────────────────────────────────────────────────────────────
// When on, dollar amounts render as dots. Percentages stay visible: they show
// how you're doing without revealing how much you have.
export const PrivacyContext = createContext(false);
export const usePrivacy = () => useContext(PrivacyContext);

const usd = (n, digits = 2) =>
  (n ?? 0).toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: digits, maximumFractionDigits: digits });

export function money(n, { digits = 2, signed = false, compact = false, hidden = false } = {}) {
  if (n == null || Number.isNaN(n)) return "—";
  if (hidden) return signed ? (n >= 0 ? "+$•••" : "−$•••") : "$•••••";
  const abs = Math.abs(n);
  let s;
  if (compact && abs >= 1e6) s = `$${(abs / 1e6).toFixed(2)}M`;
  else if (compact && abs >= 1e4) s = `$${(abs / 1e3).toFixed(1)}K`;
  else s = usd(abs, digits);
  if (signed) return (n >= 0 ? "+" : "−") + s;
  return n < 0 ? "−" + s : s;
}

export function Money({ value, signed, digits, compact, className = "", tone }) {
  const hidden = usePrivacy();
  const cls = tone ? (value >= 0 ? "up" : "down") : "";
  return <span className={`fig ${cls} ${className}`}>{money(value, { signed, digits, compact, hidden })}</span>;
}

export const pct = (n, { signed = true, digits = 2 } = {}) =>
  n == null || Number.isNaN(n) ? "—" : `${signed ? (n > 0 ? "+" : n < 0 ? "−" : "") : ""}${Math.abs(n).toFixed(digits)}%`;

// invert: for spending, where going up is bad
export function Pct({ value, signed = true, digits, tone = true, invert = false, className = "" }) {
  const good = invert ? value < 0 : value > 0, bad = invert ? value > 0 : value < 0;
  const cls = tone && value != null ? (good ? "up" : bad ? "down" : "muted") : "";
  return <span className={`fig ${cls} ${className}`}>{pct(value, { signed, digits })}</span>;
}

// ─── Segmented control ───────────────────────────────────────────────────────
export function Seg({ options, value, onChange, label }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={value === o.id} onClick={() => onChange(o.id)}>{o.label}</button>
      ))}
    </div>
  );
}

// ─── Section heading ─────────────────────────────────────────────────────────
export function SectionHead({ title, children, sub }) {
  return (
    <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12, marginBottom: 14, flexWrap: "wrap" }}>
      <div>
        <h2 style={{ margin: 0, fontSize: 15, fontWeight: 500, color: "var(--text-1)" }}>{title}</h2>
        {sub && <div style={{ fontSize: 12.5, color: "var(--text-3)", marginTop: 2 }}>{sub}</div>}
      </div>
      {children && <div style={{ display: "flex", alignItems: "center", gap: 8 }}>{children}</div>}
    </div>
  );
}

// ─── Side drawer ─────────────────────────────────────────────────────────────
export function Drawer({ open, onClose, children, width = 440, label }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div role="dialog" aria-label={label} style={{ position: "fixed", inset: 0, zIndex: 40 }}>
      <div onClick={onClose} style={{ position: "absolute", inset: 0, background: "rgba(5,10,18,0.35)" }} />
      <aside className="v2-drawer" style={{ position: "absolute", top: 0, right: 0, bottom: 0, width: `min(${width}px, 100vw)`,
        background: "var(--ground)", borderLeft: "1px solid var(--rule-strong)", boxShadow: "-12px 0 40px var(--shadow)",
        overflowY: "auto", animation: "v2-drawer-in .22s cubic-bezier(.22,1,.36,1)" }}>
        <button onClick={onClose} className="btn btn-ghost icon-btn" aria-label="Close"
          style={{ position: "absolute", top: 12, right: 12, zIndex: 2 }}><X size={16} /></button>
        {children}
      </aside>
      <style>{"@keyframes v2-drawer-in{from{transform:translateX(24px);opacity:0}to{transform:none;opacity:1}}"}</style>
    </div>
  );
}

// ─── Popover menu ────────────────────────────────────────────────────────────
export function Menu({ trigger, items, align = "right" }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close); window.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); window.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div ref={ref} style={{ position: "relative" }}>
      {trigger({ open, toggle: () => setOpen((o) => !o) })}
      {open && (
        <div role="menu" style={{ position: "absolute", top: "calc(100% + 6px)", [align]: 0, zIndex: 45, minWidth: 230,
          background: "var(--panel)", border: "1px solid var(--rule-strong)", borderRadius: 8, padding: 4,
          boxShadow: "0 12px 32px var(--shadow)" }}>
          {items.map((it, i) => it === "-" ? (
            <div key={i} style={{ height: 1, background: "var(--rule)", margin: "4px 6px" }} />
          ) : (
            <button key={it.label} role="menuitem" onClick={() => { setOpen(false); it.onClick(); }}
              style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", padding: "8px 10px", border: 0, borderRadius: 5,
                background: "transparent", color: "var(--text-2)", cursor: "pointer", fontSize: 13, textAlign: "left" }}
              onMouseEnter={(e) => (e.currentTarget.style.background = "var(--panel-raised)")}
              onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}>
              {it.icon && <it.icon size={14} style={{ color: "var(--text-3)" }} />}
              <span style={{ flex: 1 }}>{it.label}</span>
              {it.hint && <span style={{ fontSize: 11.5, color: "var(--text-4)" }}>{it.hint}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
