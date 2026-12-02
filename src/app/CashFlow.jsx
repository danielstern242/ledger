import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChevronLeft, ChevronRight, Maximize2 } from "lucide-react";
import { Modal } from "../components/ui.jsx";
import { categoryColor } from "../lib/expenses/engine.js";
import { addMonths, cumulativeByDay, daysInMonth, monthLabel, recurringCharges, rowsInMonth, shortMonth, spendOf, summarize, thisMonth } from "../lib/expenses/stats.js";
import { Money, money, pct, usePrivacy } from "./ui.jsx";

// Bills and other set costs; everything else is flexible. Charges from a merchant
// that bills you every month (see recurringCharges) also count as fixed.
const FIXED_CATEGORIES = new Set(["Rent", "Utilities", "Insurance", "Subscriptions"]);
const axisMoney = (hidden) => (v) => (hidden ? "$•••" : `$${Math.abs(v) >= 1000 ? (v / 1000).toFixed(Math.abs(v) >= 10000 ? 0 : 1) + "K" : Math.round(v)}`);
const fmtDate = (d) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
const ordinal = (n) => n + (n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th");

// ─── Data ────────────────────────────────────────────────────────────────────
function useCashFlow(x) {
  const recurring = useMemo(() => recurringCharges(x.rows), [x.rows]);
  const byMonth = useMemo(() => {
    const fixedMerchants = new Set(recurring.map((r) => r.merchant));
    return Object.fromEntries(x.months.map((m) => {
      const rows = rowsInMonth(x.rows, m);
      const s = summarize(rows);
      // Fixed: the fixed categories, plus recurring merchants in other categories
      const fixedItems = {};
      Object.entries(s.byCategory).filter(([c]) => FIXED_CATEGORIES.has(c)).forEach(([c, v]) => (fixedItems[c] = v));
      let fixed = Object.values(fixedItems).reduce((a, v) => a + v, 0);
      const merchants = {};
      for (const r of rows) {
        const v = spendOf(r);
        if (!v) continue;
        (merchants[r.merchant] ||= { name: r.name, v: 0 }).v += v;
        if (!FIXED_CATEGORIES.has(r.category) && fixedMerchants.has(r.merchant)) { fixed += v; fixedItems[r.name] = (fixedItems[r.name] || 0) + v; }
      }
      const charges = rows.filter((r) => r.type === "expense").length;
      return [m, { ...s, fixed, flexible: s.spend - fixed, fixedItems, merchants, charges, cum: cumulativeByDay(x.rows, m) }];
    }));
  }, [x.rows, x.months, recurring]);
  return { byMonth, recurring };
}

// What a month is compared with: another month, or an average of several
const COMPARE = [
  { id: "prev", label: "Last month" },
  { id: "yoy", label: "Same month last year" },
  { id: "avg3", label: "3-month average" },
  { id: "avg6", label: "6-month average" },
  { id: "avg12", label: "12-month average" },
];
function baselineMonths(compare, month, months) {
  const before = months.filter((m) => m < month);
  if (compare === "prev") return before.slice(-1);
  if (compare === "yoy") return months.includes(addMonths(month, -12)) ? [addMonths(month, -12)] : [];
  if (compare.startsWith("avg")) return before.slice(-Number(compare.slice(3)));
  if (compare.startsWith("m:")) { const m = compare.slice(2); return months.includes(m) && m !== month ? [m] : []; }
  return [];
}
function makeBaseline(compare, month, months, byMonth) {
  const ms = baselineMonths(compare, month, months);
  if (!ms.length) return null;
  const list = ms.map((m) => byMonth[m]);
  const avg = (f) => list.reduce((a, s) => a + f(s), 0) / list.length;
  const keys = (f) => [...new Set(list.flatMap((s) => Object.keys(f(s))))];
  const avgMap = (f) => Object.fromEntries(keys(f).map((k) => [k, avg((s) => f(s)[k] || 0)]));
  const income = avg((s) => s.income), spend = avg((s) => s.spend);
  const single = ms.length === 1;
  const otherYear = single && ms[0].slice(0, 4) !== month.slice(0, 4);
  const len = Math.max(...list.map((s) => s.cum.length));
  return {
    months: ms, single,
    label: single ? monthLabel(ms[0]) : `${ms.length}-month average`,
    short: single ? shortMonth(ms[0]) + (otherYear ? ` ’${ms[0].slice(2, 4)}` : "") : `${ms.length}-mo avg`,
    phrase: single ? `in ${monthLabel(ms[0], otherYear ? { month: "long", year: "numeric" } : { month: "long" })}` : `on average over the ${ms.length} months before`,
    income, spend, saved: income - spend, savingsRate: income > 0 ? ((income - spend) / income) * 100 : null,
    invested: avg((s) => s.invested), fixed: avg((s) => s.fixed), flexible: avg((s) => s.flexible), charges: avg((s) => s.charges),
    byCategory: avgMap((s) => s.byCategory),
    merchants: Object.fromEntries(keys((s) => s.merchants).map((k) => [k, { name: list.find((s) => s.merchants[k])?.merchants[k].name, v: avg((s) => s.merchants[k]?.v || 0) }])),
    cum: Array.from({ length: len }, (_, i) => avg((s) => s.cum[Math.min(i, s.cum.length - 1)]?.value || 0)),
  };
}

// The biggest moves vs the baseline: categories and merchants, largest first
function biggestChanges(s, b, n = 5) {
  if (!b) return [];
  const cats = [...new Set([...Object.keys(s.byCategory), ...Object.keys(b.byCategory)])]
    .map((c) => ({ kind: "category", name: c, now: s.byCategory[c] || 0, then: b.byCategory[c] || 0 }));
  const merch = [...new Set([...Object.keys(s.merchants), ...Object.keys(b.merchants)])]
    .map((k) => ({ kind: "merchant", name: s.merchants[k]?.name || b.merchants[k]?.name || k, now: s.merchants[k]?.v || 0, then: b.merchants[k]?.v || 0 }));
  const all = [...cats, ...merch].map((c) => ({ ...c, d: c.now - c.then })).filter((c) => Math.abs(c.d) >= 25).sort((a, c) => Math.abs(c.d) - Math.abs(a.d));
  // A merchant that explains exactly the same move as a listed category adds nothing (and vice versa)
  const out = [];
  for (const c of all) {
    if (out.some((o) => o.kind !== c.kind && Math.abs(o.d - c.d) < 1)) continue;
    out.push(c);
    if (out.length >= n) break;
  }
  return out;
}

// Recurring bills that haven't been charged yet this month, with when they usually land
function upcomingBills(recurring, rows) {
  const m = thisMonth(), n = daysInMonth(m);
  const today = new Date().toLocaleDateString("en-CA");
  const paid = new Set(rows.filter((r) => r.month === m && r.type === "expense").map((r) => r.merchant));
  const active = recurring.filter((r) => r.active);
  const due = active.filter((r) => !paid.has(r.merchant)).map((r) => {
    const date = `${m}-${String(Math.min(n, +r.lastDate.slice(8, 10))).padStart(2, "0")}`;
    return { ...r, date, late: date < today };
  }).sort((a, b) => a.date.localeCompare(b.date));
  return { month: m, due, dueTotal: due.reduce((a, r) => a + r.median, 0), paidCount: active.length - due.length };
}

const METRICS = [
  { id: "income", label: "Income", good: 1 },
  { id: "spend", label: "Spent", good: -1 },
  { id: "saved", label: "Left over", good: 1 },
  { id: "fixed", label: "Fixed", good: -1 },
  { id: "flexible", label: "Flexible", good: -1 },
  { id: "savingsRate", label: "Savings rate", good: 1, isPct: true },
];
const fmtVal = (v, isPct, hidden) => (v == null ? "—" : isPct ? `${v < 0 ? "−" : ""}${pct(Math.abs(v), { signed: false, digits: 0 })}` : money(v, { hidden, digits: 0 }));

function Delta({ v, base, good, hidden, isPct }) {
  if (base == null || v == null) return <span />;
  const d = v - base;
  if (Math.abs(d) < (isPct ? 0.5 : 1)) return <span className="fig muted">same</span>;
  const cls = Math.sign(d) === good ? "up" : "down";
  const label = isPct ? `${d > 0 ? "+" : "−"}${Math.abs(d).toFixed(0)} pts` : hidden ? (d > 0 ? "▲" : "▼") : `${d > 0 ? "+" : "−"}${money(Math.abs(d), { digits: 0 })}`;
  return <span className={`fig ${cls}`}>{label}</span>;
}

// Month + comparison, shared by the card and its details (comparison remembered per browser)
function useSelection(x) {
  const [compare, setCompare] = useState(() => localStorage.getItem("ledger-cf-compare") || "prev");
  useEffect(() => { if (!compare.startsWith("m:")) localStorage.setItem("ledger-cf-compare", compare); }, [compare]);
  // Default to the latest month, or the one before when the new month has barely started
  const defaultMonth = useMemo(() => {
    const last = x.months[x.months.length - 1];
    if (!last) return null;
    const day = x.lastDate?.startsWith(last) ? +x.lastDate.slice(8, 10) : daysInMonth(last);
    return day < 7 && x.months.length > 1 ? x.months[x.months.length - 2] : last;
  }, [x.months, x.lastDate]);
  const [picked, setPicked] = useState(null);
  const month = picked && x.months.includes(picked) ? picked : defaultMonth;
  return { month, setMonth: setPicked, compare, setCompare };
}

function CompareSelect({ compare, setCompare, month, months, compact }) {
  const others = months.filter((m) => m !== month).reverse();
  return (
    <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, color: "var(--text-3)" }}>
      {compact ? "Compared with" : "Compare with"}
      <select value={compare} onChange={(e) => setCompare(e.target.value)} aria-label="Compare with" style={{ padding: "4px 6px", fontSize: 12.5 }}>
        {COMPARE.map((c) => <option key={c.id} value={c.id} disabled={!baselineMonths(c.id, month, months).length}>{c.label}</option>)}
        <optgroup label="A specific month">
          {others.map((m) => <option key={m} value={`m:${m}`}>{monthLabel(m)}</option>)}
        </optgroup>
      </select>
    </label>
  );
}

function MonthStepper({ month, setMonth, months }) {
  const i = months.indexOf(month);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
      <button className="btn btn-ghost icon-btn" onClick={() => setMonth(months[i - 1])} disabled={i <= 0} aria-label="Previous month"><ChevronLeft size={15} /></button>
      <span style={{ minWidth: 112, textAlign: "center", fontSize: 13.5, fontWeight: 500 }}>{monthLabel(month)}</span>
      <button className="btn btn-ghost icon-btn" onClick={() => setMonth(months[i + 1])} disabled={i >= months.length - 1} aria-label="Next month"><ChevronRight size={15} /></button>
    </div>
  );
}

function ChangeText({ c, b, hidden }) {
  const up = c.d > 0;
  return (
    <>
      {c.name}{c.kind === "merchant" && <span style={{ color: "var(--text-4)" }}> (merchant)</span>}{" "}
      <span className={`fig ${up ? "down" : "up"}`}>{up ? "up" : "down"} {money(Math.abs(c.d), { hidden, digits: 0 })}</span>
      <span style={{ color: "var(--text-3)" }}>: {money(c.now, { hidden, digits: 0 })} vs {money(c.then, { hidden, digits: 0 })} {b.phrase}</span>
    </>
  );
}

// ─── Compact card (Overview, next to Net worth) ──────────────────────────────
export function CashFlow({ x, onOpen }) {
  const hidden = usePrivacy();
  const { byMonth, recurring } = useCashFlow(x);
  const sel = useSelection(x);
  const [open, setOpen] = useState(false);
  const bills = useMemo(() => upcomingBills(recurring, x.rows), [recurring, x.rows]);
  if (!sel.month || !byMonth[sel.month]) return null;
  const s = byMonth[sel.month];
  const b = makeBaseline(sel.compare, sel.month, x.months, byMonth);
  const top = biggestChanges(s, b, 3);
  const partial = sel.month === thisMonth();

  return (
    <section className="panel" style={{ padding: 18, display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 15, fontWeight: 500 }}>Cash flow</h2>
          <div style={{ marginTop: 6 }}><CompareSelect {...sel} months={x.months} compact /></div>
        </div>
        <MonthStepper month={sel.month} setMonth={sel.setMonth} months={x.months} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", rowGap: 14, columnGap: 12 }}>
        {METRICS.map((mt) => (
          <div key={mt.id} style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12.5, color: "var(--text-3)" }}>{mt.label}</div>
            <div className={`fig ${mt.isPct ? "keep-visible" : ""} ${(mt.id === "saved" || mt.id === "savingsRate") && s[mt.id] < 0 ? "down" : ""}`} style={{ fontSize: 20, fontWeight: 300, margin: "1px 0" }}>
              {fmtVal(s[mt.id], mt.isPct, hidden)}
            </div>
            {b && (
              <div style={{ fontSize: 12, color: "var(--text-4)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                <Delta v={s[mt.id]} base={b[mt.id]} good={mt.good} hidden={hidden} isPct={mt.isPct} /> vs {fmtVal(b[mt.id], mt.isPct, hidden)}
              </div>
            )}
          </div>
        ))}
      </div>

      <div style={{ display: "grid", gap: 6, fontSize: 13, color: "var(--text-2)", borderTop: "1px solid var(--rule)", marginTop: 16, paddingTop: 12 }}>
        {partial && <div style={{ color: "var(--text-3)" }}>{monthLabel(sel.month, { month: "long" })} so far{x.lastDate?.startsWith(sel.month) ? `, through ${fmtDate(x.lastDate)}` : ""}.</div>}
        {top.length > 0 && (
          <div>
            <div style={{ color: "var(--text-3)", marginBottom: 4 }}>Biggest changes</div>
            <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: 4 }}>
              {top.map((c) => <li key={c.kind + c.name}><ChangeText c={c} b={b} hidden={hidden} /></li>)}
            </ul>
          </div>
        )}
        {bills.due.length > 0 && (
          <div><span style={{ color: "var(--text-3)" }}>Still to come in {monthLabel(bills.month, { month: "long" })}: </span>
            {bills.due.length} bill{bills.due.length === 1 ? "" : "s"}, about <Money value={bills.dueTotal} digits={0} /></div>
        )}
      </div>
      <div style={{ marginTop: "auto", paddingTop: 14 }}>
        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn" onClick={() => setOpen(true)}><Maximize2 size={13} /> Details</button>
          {onOpen && <button className="btn btn-ghost" onClick={onOpen}>Expenses <ChevronRight size={14} /></button>}
        </div>
      </div>
      {open && <CashFlowDetails x={x} byMonth={byMonth} bills={bills} sel={sel} onClose={() => setOpen(false)} />}
    </section>
  );
}

// ─── Details pop-up ──────────────────────────────────────────────────────────
const TH = { fontSize: 11.5, fontWeight: 500, color: "var(--text-4)", textAlign: "right", padding: "0 0 6px" };
const TD = { padding: "5px 0", textAlign: "right" };
function Heading({ children, sub }) {
  return (
    <div style={{ marginBottom: 10 }}>
      <h3 style={{ margin: 0, fontSize: 14, fontWeight: 500, color: "var(--text-1)" }}>{children}</h3>
      {sub && <div style={{ fontSize: 12, color: "var(--text-3)", marginTop: 2 }}>{sub}</div>}
    </div>
  );
}
const Swatch = ({ color, dashed }) => dashed
  ? <span style={{ width: 12, borderTop: `2px dashed ${color}` }} />
  : <span style={{ width: 9, height: 9, borderRadius: 2, background: color }} />;

function CashFlowDetails({ x, byMonth, bills, sel, onClose }) {
  const hidden = usePrivacy();
  const s = byMonth[sel.month];
  const b = makeBaseline(sel.compare, sel.month, x.months, byMonth);
  const changes = biggestChanges(s, b, 6);
  const lastDay = sel.month === thisMonth() ? Math.max(1, new Date().getDate()) : daysInMonth(sel.month);

  // Side by side: summary lines, then every category either side had
  const lines = [...METRICS.slice(0, 3), { id: "invested", label: "Invested", good: 1 }, ...METRICS.slice(3), { id: "charges", label: "Charges", count: true }];
  const cats = [...new Set([...Object.keys(s.byCategory), ...Object.keys(b?.byCategory || {})])]
    .sort((c1, c2) => (s.byCategory[c2] || 0) - (s.byCategory[c1] || 0) || (b?.byCategory[c2] || 0) - (b?.byCategory[c1] || 0));

  // Spending through the month, day by day
  const daily = s.cum.map((d, i) => ({ day: d.day, now: d.day <= lastDay ? d.value : null, then: b ? b.cum[Math.min(i, b.cum.length - 1)] : null }));
  const dayNow = daily[lastDay - 1];

  // Fixed vs flexible, the 12 months up to this one
  const trend = x.months.filter((m) => m <= sel.month).slice(-12).map((m) => ({ m, label: shortMonth(m), fixed: byMonth[m].fixed, flexible: byMonth[m].flexible, cur: m === sel.month }));
  const fixedItems = Object.entries(s.fixedItems).sort((a, c) => c[1] - a[1]);
  const fixedShare = s.spend > 0 ? (s.fixed / s.spend) * 100 : null;

  return (
    <Modal title="Cash flow" onClose={onClose} width={1040}>
      <div style={{ maxHeight: "76vh", overflowY: "auto", margin: -20, padding: 20 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 20 }}>
          <MonthStepper month={sel.month} setMonth={sel.setMonth} months={x.months} />
          <CompareSelect {...sel} months={x.months} />
        </div>

        <div className="v2-duo" style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: 32 }}>
          {/* Side by side */}
          <div>
            <Heading sub={b ? null : "Nothing to compare with for this choice"}>{monthLabel(sel.month)} next to {b ? b.label : "—"}</Heading>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead><tr>
                <th style={{ ...TH, textAlign: "left" }} />
                <th style={TH}>{shortMonth(sel.month)}</th><th style={TH}>{b?.short || ""}</th><th style={TH}>Difference</th>
              </tr></thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.id} style={{ borderTop: "1px solid var(--rule)" }}>
                    <td style={{ ...TD, textAlign: "left", fontWeight: l.id === "spend" || l.id === "saved" ? 500 : 400 }}>{l.label}</td>
                    <td style={TD} className={`fig ${l.isPct || l.count ? "keep-visible" : ""}`}>{l.count ? s[l.id] : fmtVal(s[l.id], l.isPct, hidden)}</td>
                    <td style={{ ...TD, color: "var(--text-3)" }} className={`fig ${l.isPct || l.count ? "keep-visible" : ""}`}>{b ? (l.count ? Math.round(b[l.id]) : fmtVal(b[l.id], l.isPct, hidden)) : ""}</td>
                    <td style={TD}>{l.count ? null : <Delta v={s[l.id]} base={b?.[l.id]} good={l.good} hidden={hidden} isPct={l.isPct} />}</td>
                  </tr>
                ))}
                <tr><td colSpan={4} style={{ padding: "16px 0 4px", fontSize: 11.5, color: "var(--text-4)" }}>By category</td></tr>
                {cats.map((c) => (
                  <tr key={c} style={{ borderTop: "1px solid var(--rule)" }}>
                    <td style={{ ...TD, textAlign: "left" }}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                        <Swatch color={categoryColor(c)} />{c}
                        {FIXED_CATEGORIES.has(c) && <span style={{ fontSize: 11, color: "var(--text-4)" }}>fixed</span>}
                      </span>
                    </td>
                    <td style={TD}><Money value={s.byCategory[c] || 0} digits={0} /></td>
                    <td style={{ ...TD, color: "var(--text-3)" }}>{b ? <Money value={b.byCategory[c] || 0} digits={0} /> : ""}</td>
                    <td style={TD}><Delta v={s.byCategory[c] || 0} base={b ? b.byCategory[c] || 0 : null} good={-1} hidden={hidden} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div style={{ display: "grid", gap: 30, alignContent: "start" }}>
            {/* Biggest changes */}
            <div>
              <Heading sub={b ? `Categories and merchants that moved most vs ${b.single ? b.label : "the " + b.label}` : null}>Biggest changes</Heading>
              {!changes.length && <div style={{ fontSize: 13, color: "var(--text-3)" }}>{b ? "Nothing moved by more than $25." : "Pick something to compare with."}</div>}
              <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: 8, fontSize: 13 }}>
                {changes.map((c) => <li key={c.kind + c.name}><ChangeText c={c} b={b} hidden={hidden} /></li>)}
              </ul>
            </div>

            {/* Upcoming bills */}
            <div>
              <Heading sub={`Recurring charges that haven't come through yet${bills.paidCount ? `; ${bills.paidCount} already have` : ""}. Dates are when they usually land.`}>
                Still to come in {monthLabel(bills.month, { month: "long" })}
              </Heading>
              {!bills.due.length && <div style={{ fontSize: 13, color: "var(--text-3)" }}>All your usual bills have been charged.</div>}
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <tbody>
                  {bills.due.map((r) => (
                    <tr key={r.merchant} style={{ borderTop: "1px solid var(--rule)" }}>
                      <td style={{ ...TD, textAlign: "left", width: 64, color: r.late ? "var(--down)" : "var(--text-3)" }} title={r.late ? "Usually charged by now" : undefined}>{fmtDate(r.date)}</td>
                      <td style={{ ...TD, textAlign: "left" }}>{r.name}<span style={{ color: "var(--text-4)", fontSize: 12 }}> · {r.category}</span></td>
                      <td style={TD}>~<Money value={r.median} digits={0} /></td>
                    </tr>
                  ))}
                  {bills.due.length > 1 && (
                    <tr style={{ borderTop: "1px solid var(--rule-strong)" }}>
                      <td /><td style={{ ...TD, textAlign: "left", color: "var(--text-3)" }}>Total</td>
                      <td style={{ ...TD, fontWeight: 500 }}><Money value={bills.dueTotal} digits={0} /></td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="v2-duo" style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: 32, marginTop: 30 }}>
          {/* Spending through the month */}
          <div>
            <Heading sub={dayNow && b ? `${money(dayNow.now, { hidden, digits: 0 })} by the ${ordinal(lastDay)}, vs ${money(dayNow.then, { hidden, digits: 0 })} ${b.phrase}` : "Running total by day of the month"}>
              Spending through the month
            </Heading>
            <div style={{ display: "flex", gap: 14, fontSize: 12, color: "var(--text-3)", marginBottom: 4 }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Swatch color="var(--accent)" />{shortMonth(sel.month)}</span>
              {b && <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Swatch color="var(--text-3)" dashed />{b.short}</span>}
            </div>
            <div style={{ height: 210 }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={daily} margin={{ top: 6, right: 6, bottom: 0, left: 0 }}>
                  <XAxis dataKey="day" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "var(--text-4)" }} ticks={[1, 8, 15, 22, 29].filter((d) => d <= daily.length)} />
                  <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "var(--text-4)" }} width={44} tickFormatter={axisMoney(hidden)} />
                  <Tooltip cursor={{ stroke: "var(--text-3)", strokeDasharray: "2 3" }} content={({ active, payload }) => active && payload?.length ? (
                    <div className="v2-tip">
                      <div style={{ fontWeight: 500, marginBottom: 4 }}>By the {ordinal(payload[0].payload.day)}</div>
                      {payload[0].payload.now != null && <div>{shortMonth(sel.month)}: <span className="fig">{money(payload[0].payload.now, { hidden, digits: 0 })}</span></div>}
                      {b && <div style={{ color: "var(--text-3)" }}>{b.short}: <span className="fig">{money(payload[0].payload.then, { hidden, digits: 0 })}</span></div>}
                    </div>) : null} />
                  {b && <Line dataKey="then" stroke="var(--text-3)" strokeDasharray="4 4" strokeWidth={1.5} dot={false} isAnimationActive={false} />}
                  <Line dataKey="now" stroke="var(--accent)" strokeWidth={2.25} dot={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Fixed vs flexible */}
          <div>
            <Heading sub={`Fixed is rent, utilities, insurance, subscriptions and anything billed every month${fixedShare != null ? `. ${pct(fixedShare, { signed: false, digits: 0 })} of ${shortMonth(sel.month)}'s spending was fixed.` : ""}`}>
              Fixed vs flexible
            </Heading>
            <div style={{ display: "flex", gap: 14, fontSize: 12, color: "var(--text-3)", marginBottom: 4 }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Swatch color="var(--cat-1)" />Fixed</span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Swatch color="var(--cat-2)" />Flexible</span>
            </div>
            <div style={{ height: 210 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={trend} margin={{ top: 6, right: 6, bottom: 0, left: 0 }} barCategoryGap="25%">
                  <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "var(--text-4)" }} interval={0} />
                  <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "var(--text-4)" }} width={44} tickFormatter={axisMoney(hidden)} />
                  <Tooltip cursor={{ fill: "var(--panel-raised)" }} content={({ active, payload }) => active && payload?.length ? (
                    <div className="v2-tip">
                      <div style={{ fontWeight: 500, marginBottom: 4 }}>{monthLabel(payload[0].payload.m)}</div>
                      <div>Fixed: <span className="fig">{money(payload[0].payload.fixed, { hidden, digits: 0 })}</span></div>
                      <div>Flexible: <span className="fig">{money(payload[0].payload.flexible, { hidden, digits: 0 })}</span></div>
                    </div>) : null} />
                  <Bar dataKey="fixed" stackId="a" fill="var(--cat-1)" isAnimationActive={false} />
                  <Bar dataKey="flexible" stackId="a" fill="var(--cat-2)" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            {fixedItems.length > 0 && (
              <div style={{ fontSize: 12.5, color: "var(--text-3)", marginTop: 8 }}>
                Fixed in {shortMonth(sel.month)}: {fixedItems.slice(0, 6).map(([k, v], i) => <span key={k}>{i ? ", " : ""}{k} {money(v, { hidden, digits: 0 })}</span>)}
                {fixedItems.length > 6 && <> and {fixedItems.length - 6} more</>}
              </div>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
