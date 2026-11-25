import { useEffect, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";

// ⌘K / Ctrl+K: jump to a holding, a page or an account, or run an action.
export function CommandPalette({ open, onClose, holdings, commands }) {
  const [q, setQ] = useState("");
  const [idx, setIdx] = useState(0);
  const inputRef = useRef(null);

  useEffect(() => { if (open) { setQ(""); setIdx(0); setTimeout(() => inputRef.current?.focus(), 0); } }, [open]);

  const items = useMemo(() => {
    const s = q.trim().toLowerCase();
    const hs = holdings
      .filter((h) => !s || h.ticker.toLowerCase().startsWith(s) || (h.name || "").toLowerCase().includes(s))
      .sort((a, b) => (a.ticker.toLowerCase() === s ? -1 : b.ticker.toLowerCase() === s ? 1 : b.value - a.value))
      .slice(0, s ? 6 : 4)
      .map((h) => ({ id: "h-" + h.id, group: "Holdings", label: h.ticker, detail: h.name, run: h.open }));
    const cs = commands.filter((c) => !s || c.label.toLowerCase().includes(s) || (c.keywords || "").includes(s))
      .map((c) => ({ ...c, id: "c-" + c.label, group: c.group || "Actions" }));
    return [...hs, ...cs];
  }, [q, holdings, commands]);

  useEffect(() => { setIdx(0); }, [q]);
  if (!open) return null;

  const run = (it) => { onClose(); it?.run(); };
  const onKey = (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setIdx((i) => Math.min(items.length - 1, i + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setIdx((i) => Math.max(0, i - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); run(items[idx]); }
    else if (e.key === "Escape") onClose();
  };

  let lastGroup = null;
  return (
    <div role="dialog" aria-label="Command bar" style={{ position: "fixed", inset: 0, zIndex: 60, display: "flex", justifyContent: "center",
      alignItems: "flex-start", paddingTop: "12vh", background: "rgba(5,10,18,0.45)" }} onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "min(560px, 92vw)", background: "var(--panel)", border: "1px solid var(--rule-strong)",
        borderRadius: 12, boxShadow: "0 24px 60px var(--shadow)", overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 16px", borderBottom: "1px solid var(--rule)" }}>
          <Search size={16} style={{ color: "var(--text-3)" }} />
          <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey}
            placeholder="Search holdings or type a command" aria-label="Search holdings or commands"
            style={{ flex: 1, border: 0, background: "transparent", fontSize: 15, padding: "4px 0" }} />
          <kbd style={{ fontSize: 11, color: "var(--text-4)", border: "1px solid var(--rule-strong)", borderRadius: 4, padding: "1px 5px" }}>esc</kbd>
        </div>
        <div role="listbox" style={{ maxHeight: 380, overflowY: "auto", padding: 6 }}>
          {!items.length && <div style={{ padding: 16, color: "var(--text-3)", fontSize: 13 }}>Nothing matches "{q}".</div>}
          {items.map((it, i) => {
            const head = it.group !== lastGroup ? it.group : null; lastGroup = it.group;
            return (
              <div key={it.id}>
                {head && <div style={{ fontSize: 11.5, color: "var(--text-4)", padding: "8px 10px 4px" }}>{head}</div>}
                <div role="option" aria-selected={i === idx} onMouseEnter={() => setIdx(i)} onClick={() => run(it)}
                  style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", borderRadius: 6, cursor: "pointer",
                    background: i === idx ? "var(--panel-raised)" : "transparent" }}>
                  {it.icon && <it.icon size={15} style={{ color: "var(--text-3)" }} />}
                  <span style={{ fontWeight: it.group === "Holdings" ? 500 : 400, minWidth: it.group === "Holdings" ? 56 : 0 }}>{it.label}</span>
                  {it.detail && <span style={{ color: "var(--text-3)", fontSize: 12.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{it.detail}</span>}
                  {it.hint && <span style={{ marginLeft: "auto", fontSize: 11.5, color: "var(--text-4)" }}>{it.hint}</span>}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
