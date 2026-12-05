import { useEffect, useMemo, useState } from "react";
import { Area, ComposedChart, Line, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Loader2, X } from "lucide-react";
import { fetchPortfolioTrend } from "../lib/api.js";
import { Seg, money, pct, usePrivacy } from "./ui.jsx";

const RANGES = [
  { id: "5D", label: "5D", words: "the past 5 days" },
  { id: "1M", label: "1M", words: "the past month" },
  { id: "3M", label: "3M", words: "the past 3 months" },
  { id: "6M", label: "6M", words: "the past 6 months" },
  { id: "1Y", label: "1Y", words: "the past year" },
  { id: "5Y", label: "5Y", words: "the past 5 years" },
  { id: "MAX", label: "All", words: "all time" },
];
const MODES = [
  { id: "value", label: "Value" },
  { id: "bench", label: "vs S&P 500" },
];

const fmtTick = (t, range) => {
  const d = new Date(t);
  if (range === "5D") return d.toLocaleDateString("en-US", { weekday: "short" });
  if (["5Y", "MAX"].includes(range)) return d.toLocaleDateString("en-US", { month: "short", year: "2-digit" });
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
};
const fmtWhen = (t, range) => {
  const d = new Date(t);
  const intraday = range === "5D" || range === "1M";
  return d.toLocaleString("en-US", intraday
    ? { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }
    : { month: "short", day: "numeric", year: "numeric" });
};

// "What if every purchase had bought the S&P 500 instead?" Each dollar that
// entered the portfolio (the first holdings, then each new purchase) buys SPY at
// that point's close. The result is measured the same way as your own line:
// market gain divided by money put in, so new money never counts as return.
function simulateBenchmark(series, bench) {
  if (!series.length || !bench.length) return series.map(() => null);
  let j = 0, units = 0;
  return series.map((p, i) => {
    while (j + 1 < bench.length && bench[j + 1].t <= p.t + 60_000) j++;
    const b = bench[j];
    if (!b || b.t > p.t + 60_000) return null;
    const inflow = i === 0 ? p.value : p.flow;
    if (inflow > 0) units += inflow / b.close;
    const base = series[0].value + p.cumPurch;
    return base > 0 ? ((units * b.close - base) / base) * 100 : null;
  });
}

// Change between two points on the chart (click and drag). Market gain leaves out new
// purchases, as in the headline; its % is measured against the value at the start plus
// money added along the way. The S&P 500 figure is SPY's price change over the same dates.
function spanStats(data, bench, i, j) {
  const a = data[Math.min(i, j)], b = data[Math.max(i, j)];
  if (!a || !b || a === b) return null;
  const added = b.cumPurch - a.cumPurch;
  const market = b.cumMarket - a.cumMarket;
  const base = a.value + added;
  const near = (t) => { let best = null; for (const p of bench) { if (p.t <= t + 60_000) best = p; else break; } return best; };
  const ba = near(a.t), bb = near(b.t);
  return {
    a, b, market, added, marketPct: base > 0 ? (market / base) * 100 : null,
    valueChg: b.value - a.value, valuePct: a.value > 0 ? ((b.value - a.value) / a.value) * 100 : null,
    spy: ba && bb && ba !== bb ? (bb.close / ba.close - 1) * 100 : null,
  };
}

// Gain in the tooltip: on "All" it's simply value − invested. On a shorter range it's the
// gain since the range began (purchases count at what you paid), shown with the total.
const fmtStart = (t) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
function ChartTip({ active, payload, mode, range, hidden, start }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="chart-tip" style={{ background: "var(--panel)", border: "1px solid var(--rule-strong)", borderRadius: 8, padding: "10px 12px",
      boxShadow: "0 8px 24px var(--shadow)", fontSize: 12.5, minWidth: 180 }}>
      <div style={{ color: "var(--text-3)", marginBottom: 6 }}>{fmtWhen(p.t, range)}</div>
      {mode === "value" ? (
        <>
          <Row label="Value" value={money(p.value, { hidden })} />
          <Row label="Invested" value={money(p.invested, { hidden })} muted />
          {range === "MAX" || !start ? (
            <Row label="Gain" value={money(p.cumMarket, { signed: true, hidden })} tone={p.cumMarket} />
          ) : (
            <>
              <Row label={`Gain since ${fmtStart(start)}`} value={money(p.cumMarket, { signed: true, hidden })} tone={p.cumMarket} />
              <Row label="Total gain" value={money(p.value - p.invested, { signed: true, hidden })} tone={p.value - p.invested} muted />
            </>
          )}
        </>
      ) : (
        <>
          <Row label="Your holdings" value={pct(p.port)} tone={p.port} swatch="var(--accent)" />
          <Row label="In the S&P 500" value={pct(p.bench)} tone={p.bench} swatch="var(--text-3)" dashed />
        </>
      )}
    </div>
  );
}
function Row({ label, value, tone, muted, swatch, dashed }) {
  const color = tone == null ? (muted ? "var(--text-3)" : "var(--text-1)") : tone >= 0 ? "var(--up)" : "var(--down)";
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 16, lineHeight: 1.7 }}>
      <span style={{ color: "var(--text-3)", display: "flex", alignItems: "center", gap: 6 }}>
        {swatch && <span style={{ width: 12, height: 0, borderTop: `2px ${dashed ? "dashed" : "solid"} ${swatch}` }} />}{label}
      </span>
      <span className="fig keep-visible" style={{ color }}>{value}</span>
    </div>
  );
}

export function HeroChart({ holdings }) {
  const hidden = usePrivacy();
  const [range, setRange] = useState(() => localStorage.getItem("ledger-v2-range") || "3M");
  const [mode, setMode] = useState("value");
  const [trend, setTrend] = useState(null);
  const [bench, setBench] = useState([]);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  // Click and drag on the chart to measure a period: indexes into data
  const [sel, setSel] = useState(null); // { a, b, dragging }
  const [wrapW, setWrapW] = useState(900); // chart width, to know if the label fits beside the window

  useEffect(() => { localStorage.setItem("ledger-v2-range", range); }, [range]);
  const changeRange = (r) => { setSel(null); setRange(r); };
  useEffect(() => {
    if (!sel) return;
    const onKey = (e) => { if (e.key === "Escape") setSel(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sel]);

  const key = useMemo(() => holdings.map((h) => `${h.ticker}:${h.shares}:${h.costBasis}:${h.purchaseDate || ""}:${JSON.stringify(h.adds || [])}`).sort().join("|"), [holdings]);

  useEffect(() => {
    if (!holdings.length) { setTrend({ series: [] }); return; }
    let cancelled = false;
    setLoading(true); setError(null);
    Promise.all([
      fetchPortfolioTrend(holdings, range),
      fetch(`/api/benchmark?symbol=SPY&range=${range}`).then((r) => (r.ok ? r.json() : { data: [] })).catch(() => ({ data: [] })),
    ]).then(([t, b]) => {
      if (cancelled) return;
      setTrend(t); setBench(b.data || []); setLoading(false);
    }).catch((e) => { if (!cancelled) { setError(e.message); setLoading(false); } });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, range]);

  const data = useMemo(() => {
    const series = trend?.series || [];
    const b = simulateBenchmark(series, bench);
    return series.map((p, i) => ({ ...p, port: p.cumMarketPct ?? 0, bench: b[i] }));
  }, [trend, bench]);

  const last = data[data.length - 1];
  // Point under the mouse, from its x position (the plot spans the chart's width minus the y axis on the right)
  const yAxisW = mode === "value" ? 58 : 44;
  const idxOf = (st, e) => {
    const wrap = e?.target?.closest?.(".recharts-wrapper");
    if (wrap && data.length > 1 && e.clientX != null) {
      const r = wrap.getBoundingClientRect();
      const frac = Math.min(1, Math.max(0, (e.clientX - r.left) / (r.width - yAxisW)));
      const t = data[0].t + frac * (data[data.length - 1].t - data[0].t);
      let best = 0;
      for (let i = 1; i < data.length; i++) if (Math.abs(data[i].t - t) < Math.abs(data[best].t - t)) best = i;
      return best;
    }
    const n = Number(st?.activeTooltipIndex ?? st?.activeIndex);
    return Number.isInteger(n) && n >= 0 && n < data.length ? n : null;
  };
  const span = sel && sel.a !== sel.b ? spanStats(data, bench, sel.a, sel.b) : null;
  // "Jun 7 – Sep 13, 2026": year on the start only when it differs; times on the short ranges
  const fmtSpan = (ta, tb) => {
    const intraday = range === "5D" || range === "1M";
    const a = new Date(ta), b = new Date(tb);
    const f = (d, withYear) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(withYear ? { year: "numeric" } : {}),
      ...(intraday ? { hour: "numeric", minute: "2-digit" } : {}) });
    return `${f(a, a.getFullYear() !== b.getFullYear())} – ${f(b, true)}`;
  };
  const words = RANGES.find((r) => r.id === range)?.words;
  const benchLast = [...data].reverse().find((d) => d.bench != null)?.bench ?? null;
  const diff = last && benchLast != null ? last.port - benchLast : null;

  // Evenly spaced % ticks that always include 0
  const pctTicks = useMemo(() => {
    const vals = data.flatMap((d) => [d.port, d.bench]).filter((v) => v != null);
    if (!vals.length) return undefined;
    const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals);
    const step = [1, 2, 5, 10, 20, 25, 50, 100, 200].find((s) => (hi - lo) / s <= 5) || 500;
    const ticks = [];
    for (let v = Math.floor(lo / step) * step; v <= Math.ceil(hi / step) * step + 1e-9; v += step) ticks.push(v);
    return ticks;
  }, [data]);
  const yDomain = mode === "value"
    ? [(min) => Math.floor(min * 0.97 / 1000) * 1000, (max) => Math.ceil(max * 1.01 / 1000) * 1000]
    : pctTicks ? [pctTicks[0], pctTicks[pctTicks.length - 1]] : ["auto", "auto"];

  return (
    <section className="panel" style={{ padding: "20px 20px 12px" }} aria-label="Portfolio value over time">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, flexWrap: "wrap", marginBottom: 12 }}>
        <div style={{ flex: "1 1 320px", minWidth: 0, minHeight: 44 }}>
          {last && mode === "value" && (
            <>
              <div style={{ fontSize: 15, color: "var(--text-1)" }}>
                Markets moved your holdings{" "}
                <span className={`fig ${last.cumMarket >= 0 ? "up" : "down"}`} style={{ fontWeight: 500 }}>
                  {money(last.cumMarket, { signed: true, digits: 0, hidden })} ({pct(last.cumMarketPct, { digits: 1 })})
                </span>{" "}over {words}.
              </div>
              <div style={{ fontSize: 12.5, color: "var(--text-3)", marginTop: 3 }}>
                {last.cumPurch > 0
                  ? <>You also added {money(last.cumPurch, { digits: 0, hidden })} in new purchases, which isn't counted as gain.</>
                  : "No new purchases in this period."}
              </div>
            </>
          )}
          {last && mode === "bench" && (
            <>
              <div style={{ fontSize: 15, color: "var(--text-1)" }}>
                Your holdings returned <span className={`fig ${last.port >= 0 ? "up" : "down"}`} style={{ fontWeight: 500 }}>{pct(last.port, { digits: 1 })}</span>
                {benchLast != null && <> against <span className="fig" style={{ fontWeight: 500 }}>{pct(benchLast, { digits: 1 })}</span> if the same purchases had gone into the S&P 500</>} over {words}.
              </div>
              <div style={{ fontSize: 12.5, color: "var(--text-3)", marginTop: 3 }}>
                {diff == null ? "S&P 500 data unavailable for this range." :
                  `${Math.abs(diff) < 0.05 ? "Even with" : diff > 0 ? `Ahead by ${diff.toFixed(1)}` : `Behind by ${Math.abs(diff).toFixed(1)}`}${Math.abs(diff) < 0.05 ? " the index" : " percentage points"}. Same dates and amounts as your purchases.`}
              </div>
            </>
          )}
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", flexShrink: 0 }}>
          <Seg label="Chart mode" options={MODES} value={mode} onChange={setMode} />
          <Seg label="Time range" options={RANGES} value={range} onChange={changeRange} />
        </div>
      </div>

      <div className="v2-hero-chart" style={{ height: 300, position: "relative" }}
        ref={(el) => { if (el && Math.abs(el.clientWidth - wrapW) > 4) setWrapW(el.clientWidth); }}>
        {loading && (
          <div style={{ position: "absolute", top: 8, left: 8, display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--text-3)", zIndex: 1 }}>
            <Loader2 size={13} style={{ animation: "spin 1s linear infinite" }} /> Loading
          </div>
        )}
        {error && !data.length && <div style={{ padding: 40, textAlign: "center", color: "var(--text-3)" }}>Couldn't load history: {error}</div>}
        {span && (() => {
          // Just outside the highlighted window so it never covers the selected lines: to its left
          // when there's room, otherwise to its right (the plot is the chart's width minus the y axis)
          const t0 = data[0].t, t1 = data[data.length - 1].t;
          const fa = (span.a.t - t0) / (t1 - t0 || 1), fb = (span.b.t - t0) / (t1 - t0 || 1);
          const LABEL_W = 190; // px, a little wider than the label
          const plotW = wrapW - yAxisW;
          const side = fa * plotW >= LABEL_W ? "left" : (1 - fb) * plotW >= LABEL_W ? "right" : "inside";
          const pos = side === "left" ? { left: `calc(${fa} * (100% - ${yAxisW}px) - 8px)`, transform: "translateX(-100%)" }
            : side === "right" ? { left: `calc(${fb} * (100% - ${yAxisW}px) + 8px)` }
            : { left: `calc(${fa} * (100% - ${yAxisW}px) + 8px)` };
          const up = span.market >= 0;
          return (
            <div role="status" style={{ position: "absolute", top: 10, ...pos,
              zIndex: 2, pointerEvents: sel.dragging ? "none" : "auto", background: "var(--panel)", border: "1px solid var(--rule-strong)",
              borderRadius: 8, padding: "7px 10px", boxShadow: "0 6px 18px var(--shadow)", whiteSpace: "nowrap", fontSize: 12 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, color: "var(--text-3)" }}>
                <span>{fmtSpan(span.a.t, span.b.t)}</span>
                <button type="button" onClick={() => setSel(null)} aria-label="Clear selected period"
                  style={{ background: "none", border: "none", padding: 0, color: "var(--text-3)", cursor: "pointer", display: "flex",
                    visibility: sel.dragging ? "hidden" : "visible" }}>
                  <X size={13} />
                </button>
              </div>
              <div style={{ display: "flex", alignItems: "baseline", gap: 8, margin: "3px 0 2px" }}>
                <span className={`fig ${up ? "up" : "down"}`} style={{ fontSize: 15, fontWeight: 500 }}>{money(span.market, { signed: true, digits: 0, hidden })}</span>
                {span.marketPct != null && <span className={`fig ${up ? "up" : "down"}`} style={{ fontSize: 13 }}>{pct(span.marketPct, { digits: 1 })}</span>}
              </div>
              <div className="fig" style={{ color: "var(--text-2)" }}>
                {money(span.a.value, { digits: 0, hidden })} → {money(span.b.value, { digits: 0, hidden })}
              </div>
            </div>
          );
        })()}
        {!!data.length && (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: 8, right: 0, bottom: 0, left: 0 }} style={{ cursor: "crosshair", userSelect: "none" }}
              onMouseDown={(st, e) => { const i = idxOf(st, e); if (i != null) setSel({ a: i, b: i, dragging: true }); }}
              onMouseMove={(st, e) => { if (!sel?.dragging) return; const i = idxOf(st, e); if (i != null && i !== sel.b) setSel({ ...sel, b: i }); }}
              onMouseUp={() => { if (sel?.dragging) setSel(sel.a === sel.b ? null : { ...sel, dragging: false }); }}
              onMouseLeave={() => { if (sel?.dragging) setSel(sel.a === sel.b ? null : { ...sel, dragging: false }); }}>
              <defs>
                <pattern id="v2-engrave" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
                  <line x1="0" y1="0" x2="0" y2="4" stroke="var(--engrave)" strokeWidth="1" />
                </pattern>
                <linearGradient id="v2-engrave-fade" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#fff" stopOpacity="1" />
                  <stop offset="100%" stopColor="#fff" stopOpacity="0.05" />
                </linearGradient>
                <mask id="v2-engrave-mask" maskContentUnits="objectBoundingBox">
                  <rect width="1" height="1" fill="url(#v2-engrave-fade)" />
                </mask>
              </defs>
              <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} tickFormatter={(t) => fmtTick(t, range)}
                tick={{ fill: "var(--text-4)", fontSize: 11.5 }} axisLine={{ stroke: "var(--rule)" }} tickLine={false} minTickGap={48} />
              <YAxis orientation="right" width={yAxisW} domain={yDomain}
                tickFormatter={(v) => (mode === "value" ? hidden ? "$•••" : (Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${Math.round(v / 1000)}K`) : `${v > 0 ? "+" : ""}${v}%`)}
                tick={{ fill: "var(--text-4)", fontSize: 11.5 }} axisLine={false} tickLine={false} tickCount={5}
                ticks={mode === "bench" ? pctTicks : undefined} />
              {sel && sel.a !== sel.b && data[Math.max(sel.a, sel.b)] && (
                <ReferenceArea x1={data[Math.min(sel.a, sel.b)].t} x2={data[Math.max(sel.a, sel.b)].t}
                  fill="var(--accent)" fillOpacity={0.12} stroke="var(--accent)" strokeOpacity={0.5} ifOverflow="hidden" />
              )}
              <Tooltip content={sel?.dragging ? () => null : <ChartTip mode={mode} range={range} hidden={hidden} start={data[0]?.t} />}
                cursor={{ stroke: "var(--text-3)", strokeWidth: 1, strokeDasharray: "2 3" }} />
              {mode === "value" ? (
                <>
                  <Area type="linear" dataKey="value" stroke="var(--accent)" strokeWidth={2} fill="url(#v2-engrave)"
                    mask="url(#v2-engrave-mask)" isAnimationActive={false} dot={false}
                    activeDot={{ r: 4, fill: "var(--accent)", stroke: "var(--panel)", strokeWidth: 2 }} />
                  <Line type="stepAfter" dataKey="invested" stroke="var(--text-3)" strokeWidth={1.5} strokeDasharray="4 4"
                    dot={false} activeDot={false} isAnimationActive={false} />
                </>
              ) : (
                <>
                  <ReferenceLine y={0} stroke="var(--rule-strong)" />
                  <Line type="linear" dataKey="bench" stroke="var(--text-3)" strokeWidth={1.5} strokeDasharray="5 4" dot={false}
                    connectNulls isAnimationActive={false} activeDot={{ r: 3, fill: "var(--text-3)", stroke: "var(--panel)", strokeWidth: 2 }} />
                  <Line type="linear" dataKey="port" stroke="var(--accent)" strokeWidth={2} dot={false} isAnimationActive={false}
                    activeDot={{ r: 4, fill: "var(--accent)", stroke: "var(--panel)", strokeWidth: 2 }} />
                </>
              )}
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>

      <div style={{ display: "flex", gap: 18, fontSize: 12, color: "var(--text-3)", marginTop: 8, flexWrap: "wrap" }}>
        {mode === "value" ? (
          <>
            <Legend swatch="var(--accent)">Market value</Legend>
            <Legend swatch="var(--text-3)" dashed>Amount invested</Legend>
          </>
        ) : (
          <>
            <Legend swatch="var(--accent)">Your holdings (market return)</Legend>
            <Legend swatch="var(--text-3)" dashed>Same purchases in the S&P 500 (SPY)</Legend>
          </>
        )}
      </div>
    </section>
  );
}

function Legend({ swatch, dashed, children }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
      <span style={{ width: 16, borderTop: `2px ${dashed ? "dashed" : "solid"} ${swatch}` }} />{children}
    </span>
  );
}
