import { useMemo } from "react";
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { categoryColor } from "../../lib/expenses/engine.js";
import { cumulativeByDay, daysInMonth, monthLabel, previousMonths, rowsInMonth, summarize, thisMonth, typical } from "../../lib/expenses/stats.js";
import { Money, Pct, SectionHead, money, pct, usePrivacy } from "../ui.jsx";
import { MonthNav } from "./Expenses.jsx";
import { AskBox } from "./AskBox.jsx";

export function Month({ x, month, setMonth, goTo }) {
  const hidden = usePrivacy();
  const rows = useMemo(() => rowsInMonth(x.rows, month), [x.rows, month]);
  const s = useMemo(() => summarize(rows), [rows]);
  const ty = useMemo(() => typical(x.rows, month), [x.rows, month]);
  const name = monthLabel(month, { month: "long" });

  // Is the month still in progress (data stops partway through)?
  const lastDay = x.lastDate.startsWith(month) ? +x.lastDate.slice(8, 10) : null;
  const partial = month === thisMonth() || (lastDay && lastDay < daysInMonth(month) - 2);

  const curve = useMemo(() => {
    const mine = cumulativeByDay(x.rows, month);
    const prev = previousMonths(x.rows, month, 3).map((m) => cumulativeByDay(x.rows, m));
    return mine.map((d, i) => ({
      day: d.day,
      value: partial && lastDay && d.day > lastDay ? null : d.value,
      typical: prev.length ? prev.reduce((a, c) => a + (c[Math.min(i, c.length - 1)]?.value || 0), 0) / prev.length : null,
    }));
  }, [x.rows, month, partial, lastDay]);
  const projected = partial && lastDay && ty ? s.spend + Math.max(0, ty.spend - (curve[lastDay - 1]?.typical || 0)) : null;

  // Categories furthest above their usual amount, for the summary
  const hot = ty ? Object.entries(s.byCategory)
    .map(([c, v]) => ({ c, v, usual: ty.byCategory[c] || 0 }))
    .filter((d) => d.usual >= 50 && d.v - d.usual >= 75 && d.v / d.usual >= 1.25)
    .sort((a, b) => (b.v - b.usual) - (a.v - a.usual)) : [];

  const diff = ty ? s.spend - ty.spend : null;
  const cats = Object.entries(s.byCategory).sort((a, b) => b[1] - a[1]);
  const merchants = useMemo(() => {
    const m = new Map();
    rows.filter((r) => r.type === "expense").forEach((r) => {
      const e = m.get(r.merchant) || { name: r.name, amount: 0, count: 0, category: r.category };
      e.amount += r.amount; e.count++; m.set(r.merchant, e);
    });
    return [...m.values()].sort((a, b) => b.amount - a.amount).slice(0, 8);
  }, [rows]);
  const budgetTotal = Object.values(x.budgets).reduce((a, b) => a + b, 0);

  return (
    <div style={{ display: "grid", gap: 20, gridTemplateColumns: "minmax(0, 1fr)" }}>
      <section style={{ display: "grid", gap: 10 }}>
        <MonthNav months={x.months} month={month} setMonth={setMonth} />
        <p style={{ fontSize: 17, color: "var(--text-1)", margin: 0, maxWidth: 820, lineHeight: 1.5 }}>
          You spent <span className="fig" style={{ fontWeight: 500 }}>{money(s.spend, { hidden, digits: 0 })}</span> in {name}{partial ? " so far" : ""}
          {diff != null && Math.abs(diff) >= 25 && !partial && (
            <>, <span className={`fig ${diff > 0 ? "down" : "up"}`}>{money(Math.abs(diff), { hidden, digits: 0 })} {diff > 0 ? "more" : "less"}</span> than your typical month</>
          )}
          {projected != null && <>, on pace for about <span className="fig">{money(projected, { hidden, digits: 0 })}</span></>}.
          {hot.length > 0 && <> {hot.slice(0, 2).map((h) => h.c).join(" and ")} ran {hot.length > 1 ? "well" : `${Math.round((hot[0].v / hot[0].usual - 1) * 100)}%`} above usual.</>}
          {s.income > 0 && <> You kept <span className={`fig ${s.saved >= 0 ? "up" : "down"}`}>{pct(s.savingsRate, { signed: false, digits: 0 })}</span> of your income{s.invested > 0 && <> and invested <span className="fig">{money(s.invested, { hidden, digits: 0 })}</span></>}.</>}
        </p>
      </section>

      <dl className="v2-keyrow" style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 1, margin: 0,
        background: "var(--rule)", border: "1px solid var(--rule)", borderRadius: 10, overflow: "hidden" }}>
        <Key label="Spent" value={<Money value={s.spend} />} sub={ty && <>Typical <Money value={ty.spend} digits={0} /></>} />
        <Key label="Income" value={<Money value={s.income} />} sub={ty && <>Typical <Money value={ty.income} digits={0} /></>} />
        <Key label="Saved" value={<Money value={s.saved} tone signed />} sub={s.savingsRate != null && <>{pct(s.savingsRate, { signed: false, digits: 0 })} of income</>} />
        <Key label="Invested" value={<Money value={s.invested} />} sub="Transfers to brokerage and retirement" />
      </dl>

      <section className="panel" style={{ padding: "18px 18px 10px" }}>
        <SectionHead title="Spending pace" sub={ty ? `Running total through ${name}, against your average for ${ty.months.length} prior month${ty.months.length > 1 ? "s" : ""}` : "Running total through the month"} />
        <div style={{ height: 220 }}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={curve} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
              <XAxis dataKey="day" tick={{ fill: "var(--text-4)", fontSize: 11.5 }} axisLine={{ stroke: "var(--rule)" }} tickLine={false}
                ticks={[1, 8, 15, 22, daysInMonth(month)]} tickFormatter={(d) => `${monthLabel(month, { month: "short" })} ${d}`} />
              <YAxis orientation="right" width={56} tick={{ fill: "var(--text-4)", fontSize: 11.5 }} axisLine={false} tickLine={false}
                tickFormatter={(v) => (hidden ? "$•••" : `$${v >= 1000 ? (v / 1000).toFixed(v >= 10000 ? 0 : 1) + "K" : Math.round(v)}`)} />
              <Tooltip cursor={{ stroke: "var(--text-3)", strokeDasharray: "2 3" }} content={({ active, payload }) => active && payload?.length ? (
                <div style={{ background: "var(--panel)", border: "1px solid var(--rule-strong)", borderRadius: 8, padding: "8px 12px", fontSize: 12.5, boxShadow: "0 8px 24px var(--shadow)" }}>
                  <div style={{ color: "var(--text-3)", marginBottom: 4 }}>{monthLabel(month, { month: "short" })} {payload[0].payload.day}</div>
                  {payload[0].payload.value != null && <div>{name}: <span className="fig keep-visible">{money(payload[0].payload.value, { hidden, digits: 0 })}</span></div>}
                  {payload[0].payload.typical != null && <div style={{ color: "var(--text-3)" }}>Typical: <span className="fig keep-visible">{money(payload[0].payload.typical, { hidden, digits: 0 })}</span></div>}
                </div>) : null} />
              {ty && <Line dataKey="typical" stroke="var(--text-3)" strokeWidth={1.5} strokeDasharray="5 4" dot={false} isAnimationActive={false} />}
              <Line dataKey="value" stroke="var(--accent)" strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false}
                activeDot={{ r: 4, fill: "var(--accent)", stroke: "var(--panel)", strokeWidth: 2 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <div style={{ display: "flex", gap: 18, fontSize: 12, color: "var(--text-3)", marginTop: 6 }}>
          <Legend color="var(--accent)">{name}</Legend>
          {ty && <Legend color="var(--text-3)" dashed>Typical month</Legend>}
        </div>
      </section>

      <div className="v2-duo" style={{ display: "grid", gridTemplateColumns: "minmax(0, 3fr) minmax(0, 2fr)", gap: 20 }}>
        <section className="panel" style={{ padding: 18 }}>
          <SectionHead title="By category" sub={budgetTotal ? "Bars show progress against your budget" : "Set budgets on the Budgets tab to track limits"}>
            <button className="btn btn-ghost" onClick={() => goTo("budgets")}>Edit budgets</button>
          </SectionHead>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
            <tbody>
              {cats.map(([c, v]) => {
                const b = x.budgets[c], usual = ty?.byCategory[c];
                const ratio = b ? v / b : null;
                return (
                  <tr key={c} style={{ borderTop: "1px solid var(--rule)" }}>
                    <td style={{ padding: "9px 0", width: "32%" }}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                        <span style={{ width: 9, height: 9, borderRadius: 2, background: categoryColor(c) }} />{c}
                      </span>
                    </td>
                    <td style={{ padding: "9px 12px" }}>
                      {b ? (
                        <div title={`${pct(ratio * 100, { signed: false, digits: 0 })} of ${money(b, { digits: 0 })} budget`}
                          style={{ height: 6, background: "var(--panel-raised)", borderRadius: 3, position: "relative" }}>
                          <div style={{ width: `${Math.min(100, ratio * 100)}%`, height: "100%", borderRadius: 3,
                            background: ratio > 1 ? "var(--down)" : ratio > 0.9 ? "var(--cat-4)" : "var(--accent)" }} />
                        </div>
                      ) : null}
                    </td>
                    <td style={{ textAlign: "right", whiteSpace: "nowrap" }}><Money value={v} /></td>
                    <td style={{ textAlign: "right", width: 120, color: "var(--text-3)", fontSize: 12.5, whiteSpace: "nowrap" }}>
                      {b ? <>of <Money value={b} digits={0} /></> : usual ? <>usually <Money value={usual} digits={0} /></> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
        <section className="panel" style={{ padding: 18 }}>
          <SectionHead title="Top merchants">
            <button className="btn btn-ghost" onClick={() => goTo("transactions")}>All transactions</button>
          </SectionHead>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
            <tbody>
              {merchants.map((m) => (
                <tr key={m.name} style={{ borderTop: "1px solid var(--rule)" }}>
                  <td style={{ padding: "9px 0" }}>
                    <div>{m.name}</div>
                    <div style={{ fontSize: 12, color: "var(--text-3)" }}>{m.category}{m.count > 1 ? `, ${m.count} charges` : ""}</div>
                  </td>
                  <td style={{ textAlign: "right" }}><Money value={m.amount} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      <AskBox x={x} month={month} />
    </div>
  );
}

function Key({ label, value, sub }) {
  return (
    <div style={{ background: "var(--panel)", padding: "14px 16px" }}>
      <dt style={{ fontSize: 12.5, color: "var(--text-3)" }}>{label}</dt>
      <dd style={{ margin: "4px 0 0", fontSize: 22, fontWeight: 300, letterSpacing: "-0.01em" }}>{value}</dd>
      {sub && <div style={{ fontSize: 12, color: "var(--text-4)", marginTop: 2 }}>{sub}</div>}
    </div>
  );
}
function Legend({ color, dashed, children }) {
  return <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}><span style={{ width: 16, borderTop: `2px ${dashed ? "dashed" : "solid"} ${color}` }} />{children}</span>;
}
