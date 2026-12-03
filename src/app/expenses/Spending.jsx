import { useEffect, useMemo, useRef, useState } from "react";
import { Bar, BarChart, Cell, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChevronLeft, ChevronRight, EyeOff, SlidersHorizontal, X as XIcon } from "lucide-react";
import { categoryColor, SPEND_CATEGORIES } from "../../lib/expenses/engine.js";
import { addDays, dayIndex, makePeriod, parseDay, periodSeries, rowsInPeriod, shiftPeriod, spendOf, summarize } from "../../lib/expenses/stats.js";
import { Money, Pct, Seg, SectionHead, money, pct, usePrivacy } from "../ui.jsx";
import { AskBox } from "./AskBox.jsx";

const MODES = [{ id: "week", label: "Week" }, { id: "month", label: "Month" }];
const TREND_COUNT = 12;
const REST = "__rest"; // the trend chart's "everything else" stack
const catName = (c) => (c === REST ? "Everything else" : c);
const catFill = (c) => (c === REST ? "var(--cat-other)" : categoryColor(c));
const fmtDay = (d) => parseDay(d).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
// The clicked point of a chart (Recharts reports its index; older versions the payload)
const pick = (e, data) => e?.activePayload?.[0]?.payload ?? data[Number(e?.activeIndex ?? e?.activeTooltipIndex)];
const axisMoney = (hidden) => (v) => (hidden ? "$•••" : `$${v >= 1000 ? (v / 1000).toFixed(v >= 10000 ? 0 : 1) + "K" : Math.round(v)}`);

// Week / month spending explorer. Everything is hoverable and clicks open the
// drill-down pop-up (see Inspector.jsx) through `inspect`.
export function Spending({ x, period: P, setPeriod, inspect }) {
  const hidden = usePrivacy();
  // Categories left out of this view (e.g. rent), remembered per browser
  const [excluded, setExcluded] = useState(() => { try { return JSON.parse(localStorage.getItem("ledger-expense-excluded") || "[]"); } catch { return []; } });
  useEffect(() => { localStorage.setItem("ledger-expense-excluded", JSON.stringify(excluded)); }, [excluded]);
  const toggleExcluded = (c) => setExcluded((e) => (e.includes(c) ? e.filter((x) => x !== c) : [...e, c]));
  const all = useMemo(() => (excluded.length ? x.rows.filter((r) => !excluded.includes(r.category)) : x.rows), [x.rows, excluded]);
  const latest = useMemo(() => makePeriod(P.mode, x.lastDate), [P.mode, x.lastDate]);
  const prevP = useMemo(() => shiftPeriod(P, -1), [P]);
  const rows = useMemo(() => rowsInPeriod(all, P), [all, P]);
  const prevRows = useMemo(() => rowsInPeriod(all, prevP), [all, prevP]);
  const s = useMemo(() => summarize(rows), [rows]);
  const ps = useMemo(() => summarize(prevRows), [prevRows]);
  const firstDate = useMemo(() => x.rows.reduce((mn, r) => (r.t.date < mn ? r.t.date : mn), "9999"), [x.rows]);

  // ── Trend: last 12 periods stacked by the biggest categories ──
  const trend = useMemo(() => {
    const series = periodSeries(all, P, TREND_COUNT).filter((d) => d.period.end >= firstDate);
    const totals = {};
    series.forEach((d) => Object.entries(d.byCategory).forEach(([c, v]) => (totals[c] = (totals[c] || 0) + v)));
    // Only categories with their own color get a stack; the rest go to "Everything else"
    const top = Object.entries(totals).filter(([c]) => categoryColor(c) !== "var(--cat-other)").sort((a, b) => b[1] - a[1]).slice(0, 6).map(([c]) => c);
    const data = series.map((d) => {
      const o = { key: d.period.key, label: d.period.short, period: d.period, total: d.total, current: d.period.key === P.key };
      top.forEach((c) => (o[c] = d.byCategory[c] || 0));
      o[REST] = Math.max(0, d.total - top.reduce((a, c) => a + (d.byCategory[c] || 0), 0));
      return o;
    });
    return { data, cats: [...top, REST] };
  }, [all, P, firstDate]);

  // ── Daily: this period vs the previous one, aligned by day ──
  const [dailyMode, setDailyMode] = useState("daily");
  const daily = useMemo(() => {
    const cur = Array.from({ length: P.days }, (_, i) => ({ i, date: addDays(P.start, i), value: 0, rows: [] }));
    rows.forEach((r) => { const v = spendOf(r); if (!v) return; const d = cur[Math.min(P.days - 1, Math.max(0, dayIndex(r, P)))]; d.value += v; d.rows.push(r); });
    const prev = new Array(P.days).fill(0);
    prevRows.forEach((r) => { const v = spendOf(r); const i = dayIndex(r, prevP); if (v && i < P.days) prev[Math.max(0, i)] += v; });
    let a = 0, b = 0;
    const end = x.lastDate;
    return cur.map((d, i) => ({ ...d, prev: prev[i], cum: d.date <= end ? (a += d.value) : null, prevCum: (b += prev[i]),
      label: P.mode === "week" ? parseDay(d.date).toLocaleDateString("en-US", { weekday: "short" }) : String(i + 1), future: d.date > end }));
  }, [rows, prevRows, P, prevP, x.lastDate]);

  // ── Lists ──
  const cats = Object.entries(s.byCategory).sort((a, b) => b[1] - a[1]);
  const catMax = cats[0]?.[1] || 1;
  const merchants = useMemo(() => {
    const m = new Map();
    rows.forEach((r) => { const v = spendOf(r); if (!v) return; const e = m.get(r.merchant) || { merchant: r.merchant, name: r.name, amount: 0, count: 0, category: r.category }; e.amount += v; e.count++; m.set(r.merchant, e); });
    return [...m.values()].sort((a, b) => b.amount - a.amount).slice(0, 8);
  }, [rows]);
  const largest = useMemo(() => [...rows].filter((r) => r.type === "expense").sort((a, b) => b.amount - a.amount).slice(0, 6), [rows]);
  const activeDays = new Set(rows.filter((r) => r.type === "expense").map((r) => r.t.date)).size;
  const deposits = rows.filter((r) => r.type === "income");

  const diff = s.spend - ps.spend;
  const lead = cats[0];
  const partial = x.lastDate < P.end;
  const when = P.mode === "week" ? `the week of ${P.short}` : `${P.label.split(" ")[0]}`;

  return (
    <div style={{ display: "grid", gap: 20, gridTemplateColumns: "minmax(0, 1fr)" }}>
      {/* Period controls */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <Seg label="Period" options={MODES} value={P.mode} onChange={(m) => setPeriod(makePeriod(m, m === "week" ? (P.mode === "month" ? (P.end < x.lastDate ? P.end : x.lastDate) : P.start) : P.start))} />
        <div style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>
          <button className="btn btn-ghost icon-btn" onClick={() => setPeriod(shiftPeriod(P, -1))} disabled={P.start <= firstDate} aria-label={`Previous ${P.noun}`}><ChevronLeft size={18} /></button>
          <span style={{ fontSize: 18, minWidth: P.mode === "week" ? 190 : 150, textAlign: "center" }}>{P.label}</span>
          <button className="btn btn-ghost icon-btn" onClick={() => setPeriod(shiftPeriod(P, 1))} disabled={P.key >= latest.key} aria-label={`Next ${P.noun}`}><ChevronRight size={18} /></button>
        </div>
        {P.key !== latest.key && <button className="btn btn-ghost" onClick={() => setPeriod(latest)}>Latest</button>}
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          {excluded.map((c) => (
            <button key={c} className="v2-chip" onClick={() => toggleExcluded(c)} aria-label={`Show ${c} again`} title={`Show ${c} again`}>
              <EyeOff size={12} /> Without {c} <XIcon size={12} />
            </button>
          ))}
          {!excluded.includes("Rent") && <button className="btn btn-ghost" onClick={() => toggleExcluded("Rent")}><EyeOff size={14} /> Hide rent</button>}
          <CategoryFilter excluded={excluded} toggle={toggleExcluded} clear={() => setExcluded([])} />
        </div>
      </div>

      <p style={{ fontSize: 17, margin: 0, maxWidth: 860, lineHeight: 1.5 }}>
        You spent <span className="fig" style={{ fontWeight: 500 }}>{money(s.spend, { hidden, digits: 0 })}</span> {P.mode === "week" ? "in " : "in "}{when}{partial ? " so far" : ""}
        {ps.spend > 0 && Math.abs(diff) >= 10 && <>, <span className={`fig ${diff > 0 ? "down" : "up"}`}>{money(Math.abs(diff), { hidden, digits: 0 })} {diff > 0 ? "more" : "less"}</span> than the {P.noun} before</>}.
        {lead && <> <button className="v2-link" onClick={() => inspect({ kind: "category", category: lead[0], title: lead[0], period: P })}>{lead[0]}</button> led with {money(lead[1], { hidden, digits: 0 })}
          {largest[0] && largest[0].category !== lead[0] && <>, and the biggest single charge was <button className="v2-link" onClick={() => inspect({ kind: "txn", id: largest[0].t.id, title: largest[0].name })}>{largest[0].name}</button> at {money(largest[0].amount, { hidden, digits: 0 })}</>}.</>}
        {excluded.length > 0 && <span style={{ color: "var(--text-3)" }}> Leaving out {excluded.join(" and ")}.</span>}
        {P.mode === "month" && s.income > 0 && !excluded.length && (s.saved >= 0
          ? <> You kept <span className="fig up">{pct(s.savingsRate, { signed: false, digits: 0 })}</span> of your income.</>
          : <> That's <span className="fig down">{money(-s.saved, { hidden, digits: 0 })}</span> more than came in.</>)}
      </p>

      <dl className="v2-keyrow" style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 1, margin: 0, background: "var(--rule)", border: "1px solid var(--rule)", borderRadius: 10, overflow: "hidden" }}>
        <Key label="Spent" value={<Money value={s.spend} />}
          sub={ps.spend > 0 ? <><Pct value={((s.spend - ps.spend) / ps.spend) * 100} digits={0} invert /> vs last {P.noun}</> : `Nothing the ${P.noun} before`} />
        <Key label="Income" value={<Money value={s.income} />} onClick={deposits.length ? () => inspect({ kind: "list", title: `Income, ${P.label}`, rows: (all) => rowsInPeriod(all, P).filter((r) => r.type === "income") }) : null}
          sub={`${deposits.length} deposit${deposits.length === 1 ? "" : "s"}${s.invested ? `, ${money(s.invested, { hidden, digits: 0 })} invested` : ""}`} />
        <Key label="Biggest charge" value={largest[0] ? <Money value={largest[0].amount} /> : "—"} sub={largest[0]?.name || "No charges"}
          onClick={largest[0] ? () => inspect({ kind: "txn", id: largest[0].t.id, title: largest[0].name }) : null} />
        <Key label="Days with spending" value={<span className="fig">{activeDays} <span style={{ fontSize: 15, color: "var(--text-3)" }}>of {P.days}</span></span>}
          sub={activeDays ? <>About <Money value={s.spend / activeDays} digits={0} /> on those days</> : null} />
      </dl>

      {/* Trend */}
      <section className="panel" style={{ padding: "18px 18px 10px" }}>
        <SectionHead title={`Spending by ${P.noun}`} sub={`Last ${trend.data.length} ${P.noun}s. Hover for the breakdown, click a bar to open that ${P.noun}.`} />
        <div style={{ height: 230 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={trend.data} margin={{ top: 4, right: 0, bottom: 0, left: 0 }} barCategoryGap="18%"
              onClick={(e) => { const d = pick(e, trend.data); if (d?.period) setPeriod(d.period); }} style={{ cursor: "pointer" }}>
              <XAxis dataKey="label" tick={{ fill: "var(--text-4)", fontSize: 11.5 }} axisLine={{ stroke: "var(--rule)" }} tickLine={false} interval="preserveStartEnd" minTickGap={8} />
              <YAxis orientation="right" width={50} tick={{ fill: "var(--text-4)", fontSize: 11.5 }} axisLine={false} tickLine={false} tickFormatter={axisMoney(hidden)} />
              <Tooltip cursor={{ fill: "var(--panel-raised)" }} content={<TrendTip cats={trend.cats} hidden={hidden} noun={P.noun} />} />
              {trend.cats.map((c, i) => (
                <Bar key={c} dataKey={c} stackId="s" fill={catFill(c)} isAnimationActive={false}
                  radius={i === trend.cats.length - 1 ? [3, 3, 0, 0] : 0} stroke="var(--panel)" strokeWidth={1}>
                  {trend.data.map((d) => <Cell key={d.key} fillOpacity={d.current ? 1 : 0.42} />)}
                </Bar>
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: 12, color: "var(--text-3)", marginTop: 8 }}>
          {trend.cats.map((c) => (
            <button key={c} className="v2-legend" disabled={c === REST} onClick={() => inspect({ kind: "category", category: c, title: c, period: P })}>
              <span style={{ width: 10, height: 10, borderRadius: 2, background: catFill(c) }} />{catName(c)}
            </button>
          ))}
        </div>
      </section>

      {/* Daily */}
      <section className="panel" style={{ padding: "18px 18px 10px" }}>
        <SectionHead title={P.mode === "week" ? "Day by day" : "Through the month"} sub={`Hover a day to see its charges, click to open them. Faint bars are the previous ${P.noun}.`}>
          <Seg label="Daily view" options={[{ id: "daily", label: "Each day" }, { id: "cum", label: "Running total" }]} value={dailyMode} onChange={setDailyMode} />
        </SectionHead>
        <div style={{ height: 230 }}>
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={daily} margin={{ top: 4, right: 0, bottom: 0, left: 0 }} barGap={-14} barCategoryGap={P.mode === "week" ? "28%" : "14%"}
              onClick={(e) => { const d = pick(e, daily); if (d && !d.future) inspect({ kind: "day", date: d.date, title: fmtDay(d.date), exclude: excluded }); }} style={{ cursor: "pointer" }}>
              <XAxis dataKey="label" tick={{ fill: "var(--text-4)", fontSize: 11.5 }} axisLine={{ stroke: "var(--rule)" }} tickLine={false} interval={P.mode === "week" ? 0 : "preserveStartEnd"} minTickGap={6} />
              <YAxis orientation="right" width={50} tick={{ fill: "var(--text-4)", fontSize: 11.5 }} axisLine={false} tickLine={false} tickFormatter={axisMoney(hidden)} />
              <Tooltip cursor={{ fill: "var(--panel-raised)" }} content={<DayTip hidden={hidden} mode={dailyMode} noun={P.noun} />} />
              {dailyMode === "daily" ? (
                <>
                  <Bar dataKey="prev" fill="var(--text-4)" fillOpacity={0.25} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="value" radius={[3, 3, 0, 0]} isAnimationActive={false} maxBarSize={P.mode === "week" ? 44 : 18}>
                    {daily.map((d) => <Cell key={d.i} fill="var(--accent)" />)}
                  </Bar>
                </>
              ) : (
                <>
                  <Line dataKey="prevCum" stroke="var(--text-3)" strokeDasharray="5 4" strokeWidth={1.5} dot={false} isAnimationActive={false} />
                  <Line dataKey="cum" stroke="var(--accent)" strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false} activeDot={{ r: 4, fill: "var(--accent)", stroke: "var(--panel)", strokeWidth: 2 }} />
                </>
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <div style={{ display: "flex", gap: 18, fontSize: 12, color: "var(--text-3)", marginTop: 6 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}><span style={{ width: 10, height: 10, borderRadius: 2, background: "var(--accent)" }} />{P.label}</span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}><span style={{ width: 10, height: 10, borderRadius: 2, background: "var(--text-4)", opacity: 0.5 }} />{prevP.label}</span>
        </div>
      </section>

      <div className="v2-duo" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 20 }}>
        <section className="panel" style={{ padding: 18 }}>
          <SectionHead title="By category" sub={`Hover for the top merchants, click to dig in. Change is vs ${prevP.label}.`} />
          {!cats.length && <div style={{ color: "var(--text-3)", fontSize: 13 }}>No spending this {P.noun}.</div>}
          <div style={{ display: "grid", gap: 2 }}>
            {cats.map(([c, v]) => {
              const before = ps.byCategory[c] || 0;
              const top = merchantsIn(rows, c);
              return (
                <Peek key={c} card={<PeekList title={c} items={top} hidden={hidden} />}>
                  <button className="v2-rowbtn" onClick={() => inspect({ kind: "category", category: c, title: c, period: P })}
                    style={{ display: "grid", gridTemplateColumns: "minmax(0,1.1fr) minmax(0,1fr) 84px 58px", gap: 10, alignItems: "center", width: "100%", padding: "8px 6px", border: 0, background: "transparent", color: "inherit", cursor: "pointer", borderRadius: 6, textAlign: "left", fontSize: 13.5 }}>
                    <span style={{ display: "flex", alignItems: "center", gap: 8 }}><span style={{ width: 9, height: 9, borderRadius: 2, background: categoryColor(c) }} />{c}</span>
                    <span style={{ height: 6, background: "var(--panel-raised)", borderRadius: 3 }}><span style={{ display: "block", width: `${(v / catMax) * 100}%`, height: "100%", background: categoryColor(c), borderRadius: 3 }} /></span>
                    <span style={{ textAlign: "right" }}><Money value={v} /></span>
                    <span style={{ textAlign: "right", fontSize: 12 }}>{before > 0 ? <Pct value={((v - before) / before) * 100} digits={0} invert /> : <span className="faint">new</span>}</span>
                  </button>
                </Peek>
              );
            })}
            {s.general > 0 && (
              <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1.1fr) minmax(0,1fr) 84px 58px", gap: 10, alignItems: "center", padding: "8px 6px", fontSize: 13.5, borderTop: "1px solid var(--rule)", marginTop: 4 }}
                title="Reimbursements marked general: they reduce this period's total, not a category">
                <span style={{ color: "var(--text-2)" }}>General reimbursements</span><span />
                <span className="up" style={{ textAlign: "right" }}><Money value={-s.general} signed /></span><span />
              </div>
            )}
          </div>
        </section>

        <div style={{ display: "grid", gap: 20, alignContent: "start" }}>
          <section className="panel" style={{ padding: 18 }}>
            <SectionHead title="Top merchants" sub="Click for the merchant's full history" />
            <div style={{ display: "grid", gap: 2 }}>
              {merchants.map((m) => (
                <button key={m.merchant} className="v2-rowbtn" onClick={() => inspect({ kind: "merchant", merchant: m.merchant, title: m.name, category: m.category })}
                  style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", gap: 10, alignItems: "center", padding: "7px 6px", border: 0, background: "transparent", color: "inherit", cursor: "pointer", borderRadius: 6, textAlign: "left", fontSize: 13.5 }}>
                  <span style={{ overflow: "hidden" }}>
                    <span style={{ display: "block", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{m.name}</span>
                    <span style={{ fontSize: 12, color: "var(--text-4)" }}>{m.category}{m.count > 1 ? `, ${m.count} charges` : ""}</span>
                  </span>
                  <Money value={m.amount} />
                </button>
              ))}
            </div>
          </section>
          <section className="panel" style={{ padding: 18 }}>
            <SectionHead title="Largest charges" />
            <div style={{ display: "grid", gap: 2 }}>
              {largest.map((r) => (
                <button key={r.key} className="v2-rowbtn" onClick={() => inspect({ kind: "txn", id: r.t.id, title: r.name })}
                  style={{ display: "grid", gridTemplateColumns: "76px minmax(0,1fr) auto", gap: 10, alignItems: "center", padding: "7px 6px", border: 0, background: "transparent", color: "inherit", cursor: "pointer", borderRadius: 6, textAlign: "left", fontSize: 13.5 }}>
                  <span style={{ fontSize: 12.5, color: "var(--text-3)" }}>{parseDay(r.t.date).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>
                  <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.name} <span style={{ color: "var(--text-4)", fontSize: 12 }}>{r.category}</span></span>
                  <Money value={r.amount} />
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>

      <AskBox x={x} period={P} />
    </div>
  );
}

// Pick categories to leave out of every chart and list on this page
function CategoryFilter({ excluded, toggle, clear }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button className="btn btn-ghost" onClick={() => setOpen((o) => !o)} aria-expanded={open}><SlidersHorizontal size={14} /> Categories</button>
      {open && (
        <div role="dialog" aria-label="Categories to include" style={{ position: "absolute", right: 0, top: "calc(100% + 6px)", zIndex: 30, width: 230,
          background: "var(--panel)", border: "1px solid var(--rule-strong)", borderRadius: 8, padding: 8, boxShadow: "0 12px 32px var(--shadow)" }}>
          <div style={{ fontSize: 12, color: "var(--text-3)", padding: "2px 6px 6px" }}>Include in this view</div>
          {SPEND_CATEGORIES.map((c) => (
            <label key={c} style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 6px", borderRadius: 5, cursor: "pointer", fontSize: 13 }}>
              <input type="checkbox" checked={!excluded.includes(c)} onChange={() => toggle(c)} />
              <span style={{ width: 8, height: 8, borderRadius: 2, background: categoryColor(c) }} />{c}
            </label>
          ))}
          {excluded.length > 0 && <button className="btn btn-ghost" style={{ width: "100%", marginTop: 4 }} onClick={clear}>Show all categories</button>}
        </div>
      )}
    </div>
  );
}

function merchantsIn(rows, category) {
  const m = new Map();
  rows.forEach((r) => { if (r.category !== category) return; const v = spendOf(r); if (!v) return; const e = m.get(r.merchant) || { label: r.name, amount: 0, count: 0 }; e.amount += v; e.count++; m.set(r.merchant, e); });
  return [...m.values()].sort((a, b) => b.amount - a.amount).slice(0, 4);
}

// Hover preview: shows a small card under the row after a short pause
function Peek({ card, children }) {
  const [open, setOpen] = useState(false);
  const t = useRef(null);
  return (
    <div style={{ position: "relative" }}
      onMouseEnter={() => { t.current = setTimeout(() => setOpen(true), 280); }}
      onMouseLeave={() => { clearTimeout(t.current); setOpen(false); }}>
      {children}
      {open && <div className="v2-peek" role="tooltip">{card}</div>}
    </div>
  );
}
function PeekList({ title, items, hidden }) {
  return (
    <div>
      <div style={{ fontSize: 12, color: "var(--text-3)", marginBottom: 6 }}>Top in {title}</div>
      {items.map((m) => (
        <div key={m.label} style={{ display: "flex", justifyContent: "space-between", gap: 16, fontSize: 13, lineHeight: 1.7 }}>
          <span>{m.label}{m.count > 1 && <span style={{ color: "var(--text-4)" }}> ×{m.count}</span>}</span>
          <span className="fig keep-visible">{money(m.amount, { hidden })}</span>
        </div>
      ))}
    </div>
  );
}

function TrendTip({ active, payload, cats, hidden, noun }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  const items = cats.map((c) => [c, d[c]]).filter(([, v]) => v > 0.5).sort((a, b) => b[1] - a[1]);
  return (
    <div className="v2-tip">
      <div style={{ color: "var(--text-3)", marginBottom: 4 }}>{d.period.label}</div>
      <div style={{ fontSize: 15, marginBottom: 6 }}><span className="fig keep-visible">{money(d.total, { hidden, digits: 0 })}</span> spent</div>
      {items.map(([c, v]) => (
        <div key={c} style={{ display: "flex", justifyContent: "space-between", gap: 18, lineHeight: 1.6 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span style={{ width: 8, height: 8, borderRadius: 2, background: catFill(c) }} />{catName(c)}</span>
          <span className="fig keep-visible">{money(v, { hidden, digits: 0 })}</span>
        </div>
      ))}
      {!d.current && <div style={{ color: "var(--text-4)", fontSize: 11.5, marginTop: 6 }}>Click to open this {noun}</div>}
    </div>
  );
}

function DayTip({ active, payload, hidden, mode, noun }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  if (d.future) return <div className="v2-tip">{fmtDay(d.date)}: no data yet</div>;
  const list = [...d.rows].sort((a, b) => spendOf(b) - spendOf(a));
  return (
    <div className="v2-tip" style={{ minWidth: 220 }}>
      <div style={{ color: "var(--text-3)", marginBottom: 4 }}>{fmtDay(d.date)}</div>
      {mode === "cum" ? (
        <>
          <div>So far: <span className="fig keep-visible">{money(d.cum, { hidden, digits: 0 })}</span></div>
          <div style={{ color: "var(--text-3)" }}>Last {noun} by now: <span className="fig keep-visible">{money(d.prevCum, { hidden, digits: 0 })}</span></div>
        </>
      ) : (
        <>
          <div style={{ fontSize: 15, marginBottom: 4 }}><span className="fig keep-visible">{money(d.value, { hidden })}</span>
            <span style={{ color: "var(--text-3)", fontSize: 12.5 }}> ({money(d.prev, { hidden, digits: 0 })} same day last {noun})</span></div>
          {list.slice(0, 5).map((r) => (
            <div key={r.key} style={{ display: "flex", justifyContent: "space-between", gap: 16, lineHeight: 1.6 }}>
              <span style={{ maxWidth: 170, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.name}</span>
              <span className="fig keep-visible">{money(spendOf(r), { hidden })}</span>
            </div>
          ))}
          {list.length > 5 && <div style={{ color: "var(--text-3)" }}>+{list.length - 5} more</div>}
          {list.length > 0 && <div style={{ color: "var(--text-4)", fontSize: 11.5, marginTop: 4 }}>Click to open this day</div>}
        </>
      )}
    </div>
  );
}

function Key({ label, value, sub, onClick }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag onClick={onClick || undefined} className={onClick ? "v2-keybtn" : undefined}
      style={{ background: "var(--panel)", padding: "14px 16px", textAlign: "left", border: 0, color: "inherit", font: "inherit", cursor: onClick ? "pointer" : "default" }}>
      <dt style={{ fontSize: 12.5, color: "var(--text-3)" }}>{label}</dt>
      <dd style={{ margin: "4px 0 0", fontSize: 22, fontWeight: 300, letterSpacing: "-0.01em" }}>{value}</dd>
      {sub && <div style={{ fontSize: 12, color: "var(--text-4)", marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sub}</div>}
    </Tag>
  );
}
