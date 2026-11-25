import { useEffect, useMemo } from "react";
import { ArrowLeft, X } from "lucide-react";
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { categoryColor } from "../../lib/expenses/engine.js";
import { parseDay, periodSeries, rowsInPeriod, spendOf } from "../../lib/expenses/stats.js";
import { Money, money, pct, usePrivacy } from "../ui.jsx";
import { TxnPanel } from "./TxnPanel.jsx";

// Drill-down pop-up. `stack` is a list of views; clicking into something pushes a
// view, Back pops it. Views: { kind: "day" | "category" | "merchant" | "txn" | "list", ... }
export function Inspector({ x, stack, push, pop, close, onPeriod }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);
  if (!stack.length) return null;
  const v = stack[stack.length - 1];
  return (
    <div role="dialog" aria-label="Details" onClick={close}
      style={{ position: "fixed", inset: 0, zIndex: 55, background: "rgba(5,10,18,0.5)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "6vh 16px", overflowY: "auto" }}>
      <div onClick={(e) => e.stopPropagation()} className="panel"
        style={{ width: "min(680px, 100%)", background: "var(--ground)", boxShadow: "0 24px 64px var(--shadow)", animation: "v2-pop .16s ease-out" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 12px", borderBottom: "1px solid var(--rule)" }}>
          {stack.length > 1 ? <button className="btn btn-ghost" onClick={pop}><ArrowLeft size={14} /> Back</button> : <span />}
          <span style={{ fontSize: 12.5, color: "var(--text-4)", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {stack.slice(0, -1).map((s) => s.title).join("  ›  ")}
          </span>
          <button className="btn btn-ghost icon-btn" onClick={close} aria-label="Close"><X size={16} /></button>
        </div>
        {v.kind === "txn" ? <TxnView x={x} id={v.id} /> : <ListView x={x} v={v} push={push} onPeriod={onPeriod} />}
      </div>
      <style>{"@keyframes v2-pop{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}"}</style>
    </div>
  );
}

function TxnView({ x, id }) {
  const r = x.rows.find((row) => row.t.id === id);
  if (!r) return <div style={{ padding: 24, color: "var(--text-3)" }}>This transaction no longer exists.</div>;
  return <TxnPanel x={x} r={r} onCategory={(c) => x.setCategory(id, c)} />;
}

const fmtDay = (d) => parseDay(d).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

// Day, category, merchant or free-form list of transactions
function ListView({ x, v, push, onPeriod }) {
  const hidden = usePrivacy();
  const P = v.period;
  const rows = useMemo(() => {
    let list;
    if (v.kind === "day") list = x.rows.filter((r) => r.t.date === v.date && !(v.exclude || []).includes(r.category));
    else if (v.kind === "category") list = rowsInPeriod(x.rows, P).filter((r) => r.category === v.category && (r.type === "expense" || r.type === "refund"));
    else if (v.kind === "merchant") list = x.rows.filter((r) => r.merchant === v.merchant);
    else list = v.rows(x.rows);
    return list.sort((a, b) => b.t.date.localeCompare(a.t.date) || Math.abs(b.amount) - Math.abs(a.amount));
  }, [x.rows, v, P]);

  const spent = rows.reduce((s, r) => s + spendOf(r), 0);
  const moneyIn = rows.filter((r) => r.t.amount > 0 && r.type !== "refund").reduce((s, r) => s + r.amount, 0);

  // History chart: category across periods, or merchant across months
  const history = useMemo(() => {
    if (v.kind === "category") {
      return periodSeries(x.rows, P, P.mode === "week" ? 12 : 12).map((s) => ({ key: s.period.key, label: s.period.short, value: s.byCategory[v.category] || 0, period: s.period, current: s.period.key === P.key }));
    }
    if (v.kind === "merchant") {
      const months = [...new Set(x.rows.map((r) => r.month))].sort().slice(-12);
      return months.map((m) => ({ key: m, label: parseDay(m + "-15").toLocaleDateString("en-US", { month: "short" }),
        value: x.rows.filter((r) => r.merchant === v.merchant && r.month === m).reduce((s, r) => s + spendOf(r), 0) }));
    }
    return null;
  }, [x.rows, v, P]);
  const prev = history && v.kind === "category" ? history[history.length - 2]?.value : null;

  // Breakdown: merchants inside a category, categories on a day
  const groups = useMemo(() => {
    if (v.kind !== "category" && v.kind !== "day" && v.kind !== "list") return null;
    const key = v.kind === "category" ? "merchant" : "category";
    const m = new Map();
    rows.forEach((r) => {
      const amt = spendOf(r); if (!amt) return;
      const k = r[key];
      const e = m.get(k) || { key: k, label: key === "merchant" ? r.name : k, amount: 0, count: 0 };
      e.amount += amt; e.count++; m.set(k, e);
    });
    const list = [...m.values()].sort((a, b) => b.amount - a.amount);
    return list.length > 1 ? { by: key, list } : null;
  }, [rows, v]);

  const count = rows.length;
  const avg = count ? spent / rows.filter((r) => spendOf(r)).length : 0;

  return (
    <div style={{ padding: "18px 20px 22px", display: "grid", gap: 18 }}>
      <div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          {v.kind === "category" && <span style={{ width: 12, height: 12, borderRadius: 3, background: categoryColor(v.category) }} />}
          <h2 style={{ margin: 0, fontSize: 21, fontWeight: 500 }}>{v.title}</h2>
        </div>
        <div style={{ color: "var(--text-3)", fontSize: 13, marginTop: 4 }}>
          {v.kind === "category" && <>{P.label}. </>}
          {v.kind === "merchant" && <>{v.category}, all imported history. </>}
          {count} transaction{count === 1 ? "" : "s"}
          {spent > 0 && <>, <Money value={spent} /> spent</>}
          {moneyIn > 0 && <>, <span className="up"><Money value={moneyIn} /></span> in</>}
          {v.kind === "merchant" && spent > 0 && <>, about <Money value={avg} /> each</>}.
          {v.kind === "category" && prev != null && (prev > 0 || spent > 0) && (
            <> {prev > 0 ? <><span className={spent > prev ? "down" : "up"}>{pct(((spent - prev) / prev) * 100, { digits: 0 })}</span> vs the previous {P.noun} (<Money value={prev} digits={0} />).</> : `Nothing the previous ${P.noun}.`}</>
          )}
        </div>
      </div>

      {history && history.some((h) => h.value) && (
        <div>
          <div style={{ height: 120 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={history} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
                <XAxis dataKey="label" tick={{ fill: "var(--text-4)", fontSize: 11 }} axisLine={{ stroke: "var(--rule)" }} tickLine={false} interval={0} />
                <Tooltip cursor={{ fill: "var(--panel-raised)" }} content={({ active, payload }) => active && payload?.length ? (
                  <div style={{ background: "var(--panel)", border: "1px solid var(--rule-strong)", borderRadius: 8, padding: "6px 10px", fontSize: 12.5 }}>
                    {payload[0].payload.period?.label || payload[0].payload.label}: <span className="fig keep-visible">{money(payload[0].value, { hidden, digits: 0 })}</span>
                    {onPeriod && payload[0].payload.period && <div style={{ color: "var(--text-4)", fontSize: 11.5 }}>Click to view this {P.noun}</div>}
                  </div>) : null} />
                <Bar dataKey="value" radius={[3, 3, 0, 0]} isAnimationActive={false} cursor={v.kind === "category" ? "pointer" : undefined}
                  onClick={(d, i) => { const h = d?.period ? d : d?.payload?.period ? d.payload : history[i]; if (v.kind === "category" && h?.period) onPeriod(h.period, v.category); }}>
                  {history.map((h) => <Cell key={h.key} fill={v.kind === "category" ? categoryColor(v.category) : "var(--accent)"} fillOpacity={h.current === false ? 0.45 : 1} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          {v.kind === "category" && <div style={{ fontSize: 11.5, color: "var(--text-4)", marginTop: 2 }}>Last 12 {P.noun}s. Click a bar to open that {P.noun}.</div>}
        </div>
      )}

      {groups && (
        <div>
          <div style={{ fontSize: 13, color: "var(--text-2)", marginBottom: 6 }}>{groups.by === "merchant" ? "Where it went" : "By category"}</div>
          <div style={{ display: "grid", gap: 2 }}>
            {groups.list.slice(0, 8).map((g) => (
              <button key={g.key} className="v2-rowbtn" onClick={() => push(groups.by === "merchant"
                ? { kind: "merchant", merchant: g.key, title: g.label, category: v.category }
                : { kind: "category", category: g.key, title: g.key, period: v.period || P })}
                disabled={groups.by === "category" && !(v.period || P)}
                style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 120px 84px", gap: 10, alignItems: "center", padding: "7px 6px", border: 0, background: "transparent", color: "inherit", cursor: "pointer", borderRadius: 6, textAlign: "left", fontSize: 13.5 }}>
                <span style={{ display: "flex", alignItems: "center", gap: 8, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {groups.by === "category" && <span style={{ width: 8, height: 8, borderRadius: 2, background: categoryColor(g.key), flexShrink: 0 }} />}
                  {g.label}{g.count > 1 && <span style={{ color: "var(--text-4)", fontSize: 12 }}>×{g.count}</span>}
                </span>
                <span style={{ height: 6, background: "var(--panel-raised)", borderRadius: 3 }}>
                  <span style={{ display: "block", width: `${(g.amount / groups.list[0].amount) * 100}%`, height: "100%", borderRadius: 3, background: groups.by === "category" ? categoryColor(g.key) : categoryColor(v.category) }} />
                </span>
                <span style={{ textAlign: "right" }}><Money value={g.amount} /></span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div>
        <div style={{ fontSize: 13, color: "var(--text-2)", marginBottom: 6 }}>Transactions</div>
        <TxnList rows={rows} onOpen={(r) => push({ kind: "txn", id: r.t.id, title: r.name })} showCategory={v.kind !== "category"} />
      </div>
    </div>
  );
}

export function TxnList({ rows, onOpen, showCategory = true, limit = 200 }) {
  const hidden = usePrivacy();
  return (
    <div style={{ display: "grid", maxHeight: 360, overflowY: "auto", border: "1px solid var(--rule)", borderRadius: 8 }}>
      {rows.slice(0, limit).map((r) => (
        <button key={r.key} onClick={() => onOpen(r)} className="v2-rowbtn"
          style={{ display: "grid", gridTemplateColumns: "84px minmax(0,1fr) auto", gap: 10, alignItems: "center", padding: "8px 10px", border: 0, borderBottom: "1px solid var(--rule)", background: "transparent", color: "inherit", cursor: "pointer", textAlign: "left", fontSize: 13.5 }}>
          <span style={{ color: "var(--text-3)", fontSize: 12.5 }}>{fmtDay(r.t.date)}</span>
          <span style={{ overflow: "hidden" }}>
            <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.name}{r.t.notes ? " ✎" : ""}</span>
            {showCategory && <span style={{ fontSize: 12, color: "var(--text-4)", display: "inline-flex", alignItems: "center", gap: 5 }}>
              <span style={{ width: 7, height: 7, borderRadius: 2, background: categoryColor(r.category) }} />{r.category}{r.shared ? ", your share" : ""}</span>}
          </span>
          <span className={`fig ${r.t.amount > 0 ? "up" : ""}`} style={{ textAlign: "right" }}>{money(r.amount, { hidden, signed: r.t.amount > 0 })}</span>
        </button>
      ))}
      {!rows.length && <div style={{ padding: 16, color: "var(--text-3)", fontSize: 13 }}>No transactions.</div>}
    </div>
  );
}
