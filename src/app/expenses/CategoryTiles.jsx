import { useEffect, useRef, useState } from "react";
import { categoryColor } from "../../lib/expenses/engine.js";
import { money, pct } from "../ui.jsx";
import { CategoryIcon } from "./CategoryIcon.jsx";

// ─── Spending by category as tiles sized by spend (a treemap) ─────────────────
// Squarified layout: tiles stay close to square so labels fit. Categories under
// ~3% of the total are grouped into "Everything else". Hover a tile for its top
// merchants; click it to open the charges (same as the old list).

const SMALL_SHARE = 0.03;

// items: [{ key, value }] sorted high → low. Returns [{ key, x, y, w, h }] in a W×H box.
function squarify(items, W, H) {
  const out = [];
  let x = 0, y = 0, w = W, h = H;
  let rest = items.filter((i) => i.value > 0);
  const total = rest.reduce((s, i) => s + i.value, 0);
  if (!total) return out;
  const scale = (W * H) / total;
  const worst = (row, side) => {
    const s = row.reduce((a, i) => a + i.value * scale, 0);
    let mx = 0;
    for (const i of row) { const a = i.value * scale; mx = Math.max(mx, (side * side * a) / (s * s), (s * s) / (side * side * a)); }
    return mx;
  };
  while (rest.length) {
    const side = Math.min(w, h);
    let row = [rest[0]], i = 1;
    while (i < rest.length && worst([...row, rest[i]], side) <= worst(row, side)) { row.push(rest[i]); i++; }
    rest = rest.slice(i);
    const sum = row.reduce((a, r) => a + r.value * scale, 0);
    if (w >= h) { // lay the row down the left side
      const rw = sum / h; let yy = y;
      for (const r of row) { const rh = (r.value * scale) / rw; out.push({ key: r.key, x, y: yy, w: rw, h: rh }); yy += rh; }
      x += rw; w -= rw;
    } else { // across the top
      const rh = sum / w; let xx = x;
      for (const r of row) { const rw = (r.value * scale) / rh; out.push({ key: r.key, x: xx, y, w: rw, h: rh }); xx += rw; }
      y += rh; h -= rh;
    }
  }
  return out;
}

// Fills the height it's given (the panel stretches to match the column beside it);
// on its own (narrow screens) it's at least minHeight tall.
export function CategoryTiles({ byCategory, prevByCategory, merchantsFor, hidden, onOpen, onOpenRest, prevLabel, minHeight = 380 }) {
  const [hover, setHover] = useState(null);
  const timer = useRef(null);
  // Lay out for the box's real shape (a phone is narrow, a desktop wide)
  const box = useRef(null);
  const [size, setSize] = useState({ w: 800, h: minHeight });
  useEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width || 800, h: e.contentRect.height || minHeight }));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, [minHeight]);
  const W = size.w, H = size.h;
  const floor = W < 560 ? Math.max(340, W * 1.05) : minHeight;
  const AR = W / H;
  const entries = Object.entries(byCategory).sort((a, b) => b[1] - a[1]);
  const sum = entries.reduce((s, [, v]) => s + v, 0) || 1;
  const big = entries.filter(([, v], i) => i < 9 && v / sum >= SMALL_SHARE);
  const small = entries.filter((e) => !big.includes(e));
  const items = [...big.map(([k, v]) => ({ key: k, value: v })), ...(small.length ? [{ key: "__rest", value: small.reduce((s, [, v]) => s + v, 0) }] : [])];
  const tiles = squarify(items, 100 * AR, 100);
  if (!tiles.length) return <div ref={box} style={{ color: "var(--text-3)", fontSize: 13, padding: "24px 0" }}>No spending in this period.</div>;

  const enter = (k) => { clearTimeout(timer.current); timer.current = setTimeout(() => setHover(k), 220); };
  const leave = () => { clearTimeout(timer.current); setHover(null); };

  return (
    <div ref={box} style={{ position: "relative", flex: 1, minHeight: floor, borderRadius: 12, overflow: "visible" }} onMouseLeave={leave}>
      {tiles.map((t) => {
        const rest = t.key === "__rest";
        const v = rest ? items.at(-1).value : byCategory[t.key];
        const share = (v / sum) * 100;
        const before = rest ? small.reduce((s, [k]) => s + (prevByCategory[k] || 0), 0) : prevByCategory[t.key] || 0;
        const change = before > 0 ? ((v - before) / before) * 100 : null;
        // How much fits: big tiles get everything, thin ones just the name and amount
        const wPx = (t.w / (100 * AR)) * 100, hPct = t.h;
        const pw = (wPx / 100) * W, ph = (hPct / 100) * H; // tile size in pixels
        const roomy = pw > 120 && ph > 96, tiny = pw < 50 || ph < 38;
        const bg = rest ? "var(--cat-other)" : categoryColor(t.key);
        const name = rest ? `Everything else (${small.length})` : t.key;
        return (
          <button key={t.key} className="v2-tile" onClick={() => (rest ? onOpenRest(small.map(([k]) => k)) : onOpen(t.key))}
            onMouseEnter={() => enter(t.key)} onFocus={() => setHover(t.key)} onBlur={leave}
            aria-label={`${name}: ${money(v, { hidden })}, ${share.toFixed(0)}% of spending`}
            data-muted={bg === "var(--cat-other)" ? "" : undefined}
            style={{ position: "absolute", left: `${(t.x / (100 * AR)) * 100}%`, top: `${t.y}%`, width: `${wPx}%`, height: `${hPct}%`,
              background: bg, ["--tile"]: bg }}>
            {!tiny && (
              <span className="v2-tile-in" style={{ padding: roomy ? "12px 14px" : "6px 8px" }}>
                <span className="v2-tile-name" style={{ fontSize: roomy ? 14 : 12 }}>
                  {pw > 76 && <CategoryIcon category={rest ? "Other" : t.key} size={roomy ? 15 : 12} style={{ marginRight: 6, verticalAlign: "-2px", opacity: 0.9 }} />}{name}
                </span>
                <span className="v2-tile-amt fig" style={{ fontSize: roomy ? Math.min(30, 16 + share * 0.45) : 13.5 }}>{money(v, { hidden, digits: 0 })}</span>
                {roomy && (
                  <span className="v2-tile-sub">
                    {share.toFixed(0)}% of total
                    {change != null && Math.abs(change) >= 1 && <span className="v2-tile-chip">{change > 0 ? "▲" : "▼"} {pct(Math.abs(change), { signed: false, digits: 0 })}</span>}
                    {change == null && !rest && <span className="v2-tile-chip">new</span>}
                  </span>
                )}
              </span>
            )}
          </button>
        );
      })}
      {hover && (() => {
        const t = tiles.find((x) => x.key === hover);
        if (!t) return null;
        const rest = hover === "__rest";
        const list = rest ? small.map(([k, v]) => ({ label: k, amount: v })) : merchantsFor(hover);
        const below = t.y + t.h < 62;
        return (
          <div className="v2-peek" role="tooltip" style={{ left: `${Math.min(70, (t.x / (100 * AR)) * 100 + 2)}%`, top: below ? `calc(${t.y + t.h}% + 6px)` : "auto",
            bottom: below ? "auto" : `calc(${100 - t.y}% + 6px)`, transform: "none" }}>
            <div style={{ fontSize: 12, color: "var(--text-3)", marginBottom: 6 }}>
              {rest ? "Smaller categories" : `Top in ${hover}`}{!rest && prevByCategory[hover] ? ` · ${money(prevByCategory[hover], { hidden, digits: 0 })} in ${prevLabel}` : ""}
            </div>
            {list.map((m) => (
              <div key={m.label} style={{ display: "flex", justifyContent: "space-between", gap: 16, fontSize: 13, lineHeight: 1.7 }}>
                <span>{m.label}{m.count > 1 && <span style={{ color: "var(--text-4)" }}> ×{m.count}</span>}</span>
                <span className="fig keep-visible">{money(m.amount, { hidden })}</span>
              </div>
            ))}
            <div style={{ fontSize: 11.5, color: "var(--text-4)", marginTop: 6 }}>Click to see every charge</div>
          </div>
        );
      })()}
    </div>
  );
}
