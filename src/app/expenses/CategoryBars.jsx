import { useRef, useState } from "react";
import { categoryColor } from "../../lib/expenses/engine.js";
import { money, pct } from "../ui.jsx";
import { CategoryIcon } from "./CategoryIcon.jsx";

// Spending by category as big ranked bars: icon, name, a thick bar against the largest
// category, the amount, its share of the total and the change from the last period.
// Hover a row for its top merchants; click to open the charges.
export function CategoryBars({ byCategory, prevByCategory, merchantsFor, hidden, onOpen, prevLabel }) {
  const [hover, setHover] = useState(null);
  const timer = useRef(null);
  const entries = Object.entries(byCategory).sort((a, b) => b[1] - a[1]);
  if (!entries.length) return <div style={{ color: "var(--text-3)", fontSize: 13, padding: "24px 0" }}>No spending in this period.</div>;
  const sum = entries.reduce((s, [, v]) => s + v, 0) || 1;
  const max = entries[0][1] || 1;
  const enter = (k) => { clearTimeout(timer.current); timer.current = setTimeout(() => setHover(k), 220); };
  const leave = () => { clearTimeout(timer.current); setHover(null); };

  return (
    <div style={{ display: "grid", gap: 4 }} onMouseLeave={leave}>
      {entries.map(([c, v], i) => {
        const before = prevByCategory[c] || 0;
        const change = before > 0 ? ((v - before) / before) * 100 : null;
        const color = categoryColor(c);
        return (
          <div key={c} style={{ position: "relative" }}>
            <button className="v2-catbar" onClick={() => onOpen(c)} onMouseEnter={() => enter(c)} onFocus={() => setHover(c)} onBlur={leave}
              aria-label={`${c}: ${money(v, { hidden })}, ${((v / sum) * 100).toFixed(0)}% of spending`}>
              <span className="v2-catbar-icon" style={{ color, background: `color-mix(in srgb, ${color} 16%, transparent)` }}><CategoryIcon category={c} size={16} /></span>
              <span className="v2-catbar-main">
                <span className="v2-catbar-top">
                  <span className="v2-catbar-name">{c}</span>
                  <span className="v2-catbar-amt fig">{money(v, { hidden, digits: 0 })}</span>
                </span>
                <span className="v2-catbar-track"><span style={{ width: `${Math.max(2, (v / max) * 100)}%`, background: color, opacity: i === 0 ? 1 : 0.92 }} /></span>
              </span>
              <span className="v2-catbar-meta">
                <span className="fig">{((v / sum) * 100).toFixed(0)}%</span>
                {change != null && Math.abs(change) >= 1
                  ? <span className={`fig ${change > 0 ? "down" : "up"}`}>{change > 0 ? "▲" : "▼"} {pct(Math.abs(change), { signed: false, digits: 0 })}</span>
                  : change == null ? <span className="faint">new</span> : <span className="faint">same</span>}
              </span>
            </button>
            {hover === c && (
              <div className="v2-peek" role="tooltip" style={{ left: 52, top: "calc(100% - 4px)" }}>
                <div style={{ fontSize: 12, color: "var(--text-3)", marginBottom: 6 }}>Top in {c}{before ? ` · ${money(before, { hidden, digits: 0 })} in ${prevLabel}` : ""}</div>
                {merchantsFor(c).map((m) => (
                  <div key={m.label} style={{ display: "flex", justifyContent: "space-between", gap: 16, fontSize: 13, lineHeight: 1.7 }}>
                    <span>{m.label}{m.count > 1 && <span style={{ color: "var(--text-4)" }}> ×{m.count}</span>}</span>
                    <span className="fig keep-visible">{money(m.amount, { hidden })}</span>
                  </div>
                ))}
                <div style={{ fontSize: 11.5, color: "var(--text-4)", marginTop: 6 }}>Click to see every charge</div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
