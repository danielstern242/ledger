import { useMemo, useState } from "react";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { categoryColor, SPEND_CATEGORIES } from "../../lib/expenses/engine.js";
import { makePeriod, monthLabel, recurringCharges, rowsInMonth, summarize } from "../../lib/expenses/stats.js";
import { Money, Seg, SectionHead, money, pct, usePrivacy } from "../ui.jsx";

const fmtDay = (d) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });

export function Trends({ x, inspect }) {
  const hidden = usePrivacy();
  const [span, setSpan] = useState("12");
  const months = span === "all" ? x.months : x.months.slice(-Number(span));
  const sums = useMemo(() => months.map((m) => ({ m, ...summarize(rowsInMonth(x.rows, m)) })), [x.rows, months]);
  const recurring = useMemo(() => recurringCharges(x.rows), [x.rows]);
  const active = recurring.filter((r) => r.active);
  const monthlyRecurring = active.reduce((s, r) => s + r.monthly, 0);
  const avg = (f) => sums.reduce((s, x) => s + f(x), 0) / (sums.length || 1);
  const cats = SPEND_CATEGORIES.filter((c) => sums.some((s) => s.byCategory[c]));
  const keepRate = avg((s) => s.income) > 0 ? (1 - avg((s) => s.spend) / avg((s) => s.income)) * 100 : null;
  const chartData = sums.map((s) => ({ m: s.m, Income: +s.income.toFixed(2), Spending: +s.spend.toFixed(2), Invested: +s.invested.toFixed(2) }));

  return (
    <div style={{ display: "grid", gap: 20, gridTemplateColumns: "minmax(0, 1fr)" }}>
      <section className="panel" style={{ padding: "18px 18px 10px" }}>
        <SectionHead title="Income, spending and investing" sub={`Averages ${money(avg((s) => s.income), { hidden, digits: 0 })} in, ${money(avg((s) => s.spend), { hidden, digits: 0 })} spent and ${money(avg((s) => s.invested), { hidden, digits: 0 })} invested a month${keepRate == null ? "" : keepRate >= 0 ? `, keeping ${pct(keepRate, { signed: false, digits: 0 })} of income` : `, spending ${pct(-keepRate, { signed: false, digits: 0 })} more than came in`}`}>
          <Seg label="Period" options={[{ id: "6", label: "6M" }, { id: "12", label: "12M" }, { id: "all", label: "All" }]} value={span} onChange={setSpan} />
        </SectionHead>
        <div style={{ height: 240 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} barGap={2} barCategoryGap="22%" margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
              <XAxis dataKey="m" tickFormatter={(m) => monthLabel(m, { month: "short" })} tick={{ fill: "var(--text-4)", fontSize: 11.5 }} axisLine={{ stroke: "var(--rule)" }} tickLine={false} />
              <YAxis orientation="right" width={52} tick={{ fill: "var(--text-4)", fontSize: 11.5 }} axisLine={false} tickLine={false}
                tickFormatter={(v) => (hidden ? "$•••" : `$${v >= 1000 ? (v / 1000).toFixed(0) + "K" : v}`)} />
              <Tooltip cursor={{ fill: "var(--panel-raised)" }} content={({ active, payload, label }) => active && payload?.length ? (
                <div style={{ background: "var(--panel)", border: "1px solid var(--rule-strong)", borderRadius: 8, padding: "8px 12px", fontSize: 12.5, boxShadow: "0 8px 24px var(--shadow)" }}>
                  <div style={{ color: "var(--text-3)", marginBottom: 4 }}>{monthLabel(label)}</div>
                  {payload.map((p) => <div key={p.dataKey} style={{ display: "flex", justifyContent: "space-between", gap: 16 }}><span>{p.dataKey}</span><span className="fig keep-visible">{money(p.value, { hidden, digits: 0 })}</span></div>)}
                </div>) : null} />
              <Bar dataKey="Income" fill="var(--up)" radius={[3, 3, 0, 0]} isAnimationActive={false} />
              <Bar dataKey="Spending" fill="var(--cat-2)" radius={[3, 3, 0, 0]} isAnimationActive={false} />
              <Bar dataKey="Invested" fill="var(--accent)" radius={[3, 3, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div style={{ display: "flex", gap: 18, fontSize: 12, color: "var(--text-3)", marginTop: 6 }}>
          {[["Income", "var(--up)"], ["Spending", "var(--cat-2)"], ["Invested", "var(--accent)"]].map(([l, c]) => (
            <span key={l} style={{ display: "inline-flex", alignItems: "center", gap: 7 }}><span style={{ width: 10, height: 10, borderRadius: 2, background: c }} />{l}</span>
          ))}
        </div>
      </section>

      <section className="panel" style={{ padding: "18px 18px 8px" }}>
        <SectionHead title="Categories by month" sub="Darker cells are bigger months for that category. Click a cell to see its charges." />
        <div style={{ overflowX: "auto" }}>
          <table className="v2-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, minWidth: 140 + months.length * 72 }}>
            <thead>
              <tr>
                <th style={{ textAlign: "left" }}>Category</th>
                {months.map((m) => <th key={m}>{monthLabel(m, { month: "short" })}</th>)}
                <th>Average</th>
              </tr>
            </thead>
            <tbody>
              {cats.map((c) => {
                const vals = sums.map((s) => s.byCategory[c] || 0);
                const rowMax = Math.max(1, ...vals);
                return (
                  <tr key={c} style={{ cursor: "default" }}>
                    <td style={{ textAlign: "left" }}><span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><span style={{ width: 9, height: 9, borderRadius: 2, background: categoryColor(c) }} />{c}</span></td>
                    {vals.map((v, i) => (
                      <td key={i} onClick={v ? () => inspect({ kind: "category", category: c, title: c, period: makePeriod("month", months[i] + "-01") }) : undefined}
                        style={{ cursor: v ? "pointer" : "default", background: v ? `color-mix(in srgb, var(--accent) ${Math.round(4 + (v / rowMax) * 36)}%, transparent)` : undefined }}>
                        {v ? <Money value={v} digits={0} /> : <span className="faint">—</span>}
                      </td>
                    ))}
                    <td style={{ fontWeight: 500 }}><Money value={vals.reduce((a, b) => a + b, 0) / vals.length} digits={0} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel" style={{ padding: "18px 18px 8px" }}>
        <SectionHead title="Recurring charges" sub={`Bills and subscriptions seen in at least three of the last six months: about ${money(monthlyRecurring, { hidden, digits: 0 })} a month. Click one for its history.`} />
        <div style={{ overflowX: "auto" }}>
        <table className="v2-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5, minWidth: 640 }}>
          <thead>
            <tr><th style={{ textAlign: "left" }}>Merchant</th><th style={{ textAlign: "left" }}>Category</th><th>Typical charge</th><th>Months seen</th><th>Last charged</th><th style={{ textAlign: "left" }}>Note</th></tr>
          </thead>
          <tbody>
            {recurring.map((r) => (
              <tr key={r.merchant} onClick={() => inspect({ kind: "merchant", merchant: r.merchant, title: r.name, category: r.category })} style={{ opacity: r.active ? 1 : 0.55 }}>
                <td style={{ textAlign: "left" }}>{r.name}</td>
                <td style={{ textAlign: "left", color: "var(--text-3)" }}>{r.category}</td>
                <td><Money value={r.median} /></td>
                <td className="fig">{r.months} of 6</td>
                <td style={{ color: "var(--text-3)" }}>{fmtDay(r.lastDate)}</td>
                <td style={{ textAlign: "left", fontSize: 12.5 }}>
                  {!r.active ? <span className="faint">Stopped?</span>
                    : r.change ? <span className={r.change > 0 ? "down" : "up"}>Price {r.change > 0 ? "up" : "down"} {Math.abs(r.change).toFixed(0)}%</span>
                    : r.isNew ? <span className="accent">Started recently</span> : null}
                </td>
              </tr>
            ))}
            {!recurring.length && <tr><td colSpan={6} style={{ textAlign: "center", padding: 24, color: "var(--text-3)" }}>Import a few months of statements to spot recurring charges.</td></tr>}
          </tbody>
        </table>
        </div>
      </section>
    </div>
  );
}
