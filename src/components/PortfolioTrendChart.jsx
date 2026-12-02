import { useState, useEffect, useMemo } from "react";
import { ResponsiveContainer, XAxis, YAxis, Tooltip, CartesianGrid, Area, ReferenceLine, ComposedChart, Line } from "recharts";
import { Pencil } from "lucide-react";
import { Modal, inputStyle } from "./ui.jsx";
import { fetchPortfolioTrend } from "../lib/api.js";
import { fmt, fmtBig, fmtNum, fmtPct } from "../lib/format.js";

// ─── PortfolioTrendChart ────────────────────────────────────────────────────
export const TREND_RANGES = [
  { id:"5D", label:"5D" },
  { id:"1M", label:"1M" },
  { id:"3M", label:"3M" },
  { id:"6M", label:"6M" },
  { id:"1Y", label:"1Y" },
  { id:"2Y", label:"2Y" },
  { id:"5Y", label:"5Y" },
  { id:"MAX", label:"Max" },
];
// What one step on the chart represents, per range (for the tooltip).
export const TREND_STEP_LABEL = { "5D":"15-min change", "1M":"1-hour change", "MAX":"Week's change" };

export const fmtSigned = (n) => `${(n??0)>=0?"+":"−"}${fmt(Math.abs(n??0))}`;
export const signColor = (n) => (n??0)>=0 ? "var(--up)" : "var(--down)";

export const fmtTrendPoint = (t, range) => {
  const d = new Date(t);
  if (range==="5D"||range==="1M") return d.toLocaleString("en-US",{weekday:"short",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"});
  if (range==="MAX") return `Week of ${d.toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"})}`;
  return d.toLocaleDateString("en-US",{weekday:"short",month:"short",day:"numeric",year:"numeric"});
};

export function TrendRow({ label, value, pct, color, muted }) {
  return (
    <div style={{display:"flex",justifyContent:"space-between",gap:16,alignItems:"baseline",padding:"2px 0"}}>
      <span style={{color:muted?"var(--text-4)":"var(--text-3)",fontSize:11}}>{label}</span>
      <span className="mono" style={{fontSize:12,color:color||"var(--text-1)",whiteSpace:"nowrap"}}>
        {value}{pct!=null&&Number.isFinite(pct)&&<span style={{opacity:0.8,marginLeft:6}}>({fmtPct(pct)})</span>}
      </span>
    </div>
  );
}

export function TrendSection({ title, children }) {
  return (
    <div style={{borderTop:"1px solid var(--bd-card)",marginTop:8,paddingTop:6}}>
      <div style={{fontSize:9,textTransform:"uppercase",letterSpacing:"0.16em",color:"var(--text-4)",marginBottom:3}}>{title}</div>
      {children}
    </div>
  );
}

export function TrendTooltip({ active, payload, range, startT }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  const unrealized = d.value - d.invested;
  return (
    <div className="card" style={{padding:"10px 12px",borderRadius:8,boxShadow:"0 8px 28px var(--shadow)",minWidth:250,maxWidth:300,background:"var(--bg-card)"}}>
      <div style={{color:"var(--text-3)",fontSize:11}}>{fmtTrendPoint(d.t, range)}</div>
      <div className="mono" style={{color:"var(--text-1)",fontWeight:600,fontSize:16,marginTop:2}}>{fmt(d.value)}</div>

      {d.purchases?.length>0 && (
        <div style={{marginTop:8,padding:"6px 8px",borderRadius:6,background:"var(--accent-dim)",border:"1px solid var(--accent-bd)"}}>
          <div style={{fontSize:9,textTransform:"uppercase",letterSpacing:"0.16em",color:"var(--accent)",marginBottom:2}}>
            New purchase{d.purchases.length>1?"s":""}
          </div>
          {d.purchases.map((p,i)=>(
            <div key={i} className="mono" style={{fontSize:11,color:"var(--text-1)",display:"flex",justifyContent:"space-between",gap:12}}>
              <span>{p.ticker} +{fmtNum(p.shares, p.shares%1?4:0)} sh{p.inferred?" · estimated":""}</span>
              <span>+{fmt(p.amount)}</span>
            </div>
          ))}
          <div style={{fontSize:10,color:"var(--text-4)",marginTop:3}}>Click to edit date</div>
        </div>
      )}

      <TrendSection title={TREND_STEP_LABEL[range] || "Day's change"}>
        <TrendRow label="Market move" value={fmtSigned(d.marketChg)} pct={d.marketChgPct} color={signColor(d.marketChg)}/>
        {d.flow>0 && <TrendRow label="New money in" value={`+${fmt(d.flow)}`} color="var(--accent)"/>}
      </TrendSection>

      <TrendSection title={`Since ${fmtTrendPoint(startT, range)}`}>
        <TrendRow label="Total change" value={fmtSigned(d.cumChg)} pct={d.cumChgPct} color={signColor(d.cumChg)}/>
        <TrendRow label="From market" value={fmtSigned(d.cumMarket)} pct={d.cumMarketPct} color={signColor(d.cumMarket)}/>
        <TrendRow label="From new purchases" value={d.cumPurch>0?`+${fmt(d.cumPurch)}`:"—"} color={d.cumPurch>0?"var(--accent)":"var(--text-4)"}/>
        {d.movers?.length>0 && (
          <div style={{display:"flex",flexWrap:"wrap",gap:4,marginTop:5}}>
            {d.movers.map(m=>(
              <span key={m.ticker} className="mono" style={{fontSize:10,padding:"1px 6px",borderRadius:10,
                background:m.chg>=0?"var(--up-dim)":"var(--down-dim)",color:signColor(m.chg)}}>
                {m.ticker} {fmtSigned(m.chg)}
              </span>
            ))}
          </div>
        )}
      </TrendSection>

      <TrendSection title="Position totals">
        <TrendRow label="Invested (cost basis)" value={fmt(d.invested)} muted/>
        <TrendRow label="Unrealized gain" value={fmtSigned(unrealized)} pct={d.invested?unrealized/d.invested*100:null} color={signColor(unrealized)}/>
      </TrendSection>
    </div>
  );
}

export function TrendStat({ label, value, pct, color, sub }) {
  return (
    <div>
      <div style={{fontSize:10,textTransform:"uppercase",letterSpacing:"0.16em",color:"var(--text-4)",marginBottom:3}}>{label}</div>
      <div className="mono" style={{fontSize:16,fontWeight:500,color:color||"var(--text-1)"}}>
        {value}{pct!=null&&Number.isFinite(pct)&&<span style={{fontSize:12,marginLeft:6,opacity:0.85}}>{fmtPct(pct)}</span>}
      </div>
      {sub&&<div style={{fontSize:10,color:"var(--text-4)",marginTop:2}}>{sub}</div>}
    </div>
  );
}

// Edit purchase dates straight from the value chart. Estimated dates (inferred
// from cost basis) can be replaced with real ones; entered initial dates can be
// reset back to the estimate.
const fmtDay = (d) => new Date(d + "T12:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

// Where a lot's date came from: the brokerage's trade history (Plaid), or older shares
// the history doesn't reach (their date is yours to enter)
function withSource(lots, enriched) {
  return lots.map((l) => {
    const h = enriched.find((x) => x.ticker === l.ticker && x.dates?.source === "plaid");
    if (!h) return l;
    const older = h.dates.startShares > 0;
    if (l.initial) return older ? { ...l, olderThan: h.dates.since } : { ...l, fromBroker: !h.dateManual };
    return { ...l, fromBroker: String(l.date) >= h.dates.since };
  });
}

export function PurchaseDateEditor({ title, subtitle, lots, onClose, onSave }) {
  const today = new Date().toLocaleDateString("en-CA");
  const [draft, setDraft] = useState({}); // index -> "YYYY-MM-DD" or "" (back to estimate)

  const rows = lots.map((l, i) => {
    const d = draft[i];
    const value = d === undefined ? (l.date || "") : d;
    const changed = d !== undefined && d !== (l.inferred ? "" : (l.date || "")) && !(l.inferred && d === l.date);
    return { l, i, value, changed, resetting: d === "" && !l.inferred };
  });
  const changes = rows.filter(r => r.changed).map(r => ({
    ticker: r.l.ticker, initial: r.l.initial, oldDate: r.l.date, shares: r.l.shares, newDate: r.value || null,
  }));

  return (
    <Modal title={title} onClose={onClose}>
      {subtitle && <div style={{fontSize:12,color:"var(--text-3)",margin:"-6px 0 14px"}}>{subtitle}</div>}
      <div style={{maxHeight:"55vh",overflowY:"auto",margin:"0 -4px",padding:"0 4px"}}>
        {rows.map(({ l, i, value, changed, resetting }) => {
          const estimated = resetting || (l.inferred && !changed);
          return (
            <div key={`${l.ticker}-${l.initial}-${l.date}-${i}`} style={{display:"flex",alignItems:"center",gap:10,padding:"9px 0",borderTop:i?"1px solid var(--bd-row)":"none"}}>
              <div style={{minWidth:0,flex:1}}>
                <div style={{display:"flex",alignItems:"center",gap:8}}>
                  <span className="mono" style={{fontSize:13,fontWeight:600,color:"var(--text-1)"}}>{l.ticker}</span>
                  <span className="mono" style={{fontSize:11,color:"var(--text-3)"}}>{l.initial?"":"+"}{fmtNum(l.shares, l.shares%1?4:0)} sh</span>
                </div>
                <div style={{display:"flex",alignItems:"center",gap:6,marginTop:3}}>
                  <span style={{fontSize:10,padding:"1px 7px",borderRadius:10,
                    color:estimated?"var(--text-3)":"var(--accent)",
                    border:`1px ${estimated?"dashed":"solid"} ${estimated?"var(--text-4)":"var(--accent-bd)"}`,
                    background:estimated?"transparent":"var(--accent-dim)"}}>
                    {estimated ? "Estimated" : changed ? "Edited" : l.fromBroker ? "From brokerage" : "Entered"}
                  </span>
                  {!l.initial && <span style={{fontSize:10,color:"var(--text-4)"}}>add-on buy</span>}
                  {l.olderThan && <span style={{fontSize:10,color:"var(--text-4)"}}>bought before {fmtDay(l.olderThan)}</span>}
                  {l.initial && !l.inferred && !resetting && (
                    <button onClick={()=>setDraft(p=>({...p,[i]:""}))}
                      style={{fontSize:10,color:"var(--text-4)",background:"none",border:"none",padding:0,cursor:"pointer",textDecoration:"underline"}}>
                      use estimate
                    </button>
                  )}
                  {changed && (
                    <button onClick={()=>setDraft(p=>{const n={...p};delete n[i];return n;})}
                      style={{fontSize:10,color:"var(--text-4)",background:"none",border:"none",padding:0,cursor:"pointer",textDecoration:"underline"}}>
                      undo
                    </button>
                  )}
                </div>
              </div>
              {resetting ? (
                <span style={{fontSize:11,color:"var(--text-4)"}}>estimated on save</span>
              ) : (
                <input type="date" value={value} max={today}
                  onChange={e=>setDraft(p=>({...p,[i]:e.target.value}))}
                  style={{...inputStyle,width:150,padding:"6px 8px",fontSize:12,fontFamily:"JetBrains Mono",
                    borderStyle:estimated?"dashed":"solid"}}/>
              )}
            </div>
          );
        })}
      </div>
      <div style={{display:"flex",gap:8,justifyContent:"flex-end",marginTop:16}}>
        <button onClick={onClose} className="btn" style={{padding:"8px 16px",fontSize:13}}>Cancel</button>
        <button onClick={()=>onSave(changes)} disabled={!changes.length}
          className="btn btn-primary" style={{padding:"8px 16px",fontSize:13,opacity:changes.length?1:0.5}}>
          Save{changes.length?` ${changes.length} change${changes.length>1?"s":""}`:""}
        </button>
      </div>
    </Modal>
  );
}

export function PortfolioTrendChart({ enriched, onUpdatePurchaseDates }) {
  const [range, setRange] = useState("1M");
  const [data, setData] = useState({ series: [], lots: [] });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [showInvested, setShowInvested] = useState(true);
  const [editing, setEditing] = useState(null); // { title, subtitle, lots }

  // Only refetch when position sizes, costs or purchase dates actually change.
  const holdingsKey = useMemo(
    () => enriched.map(h=>`${h.ticker}:${h.shares}:${h.costBasis}:${h.purchaseDate||""}:${JSON.stringify(h.adds||[])}`).sort().join("|"),
    [enriched]
  );

  useEffect(() => {
    if (!enriched.length) { setData({ series: [], lots: [] }); return; }
    let cancelled = false;
    setLoading(true); setError(null);
    fetchPortfolioTrend(enriched, range)
      .then(d => {
        if (cancelled) return;
        setData({ series: d.series||[], lots: d.lots||[] });
        setLoading(false);
      })
      .catch(e => { if (!cancelled) { setError(e.message); setLoading(false); } });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [holdingsKey, range]);

  const series = data.series;
  const first = series[0];
  const last = series[series.length-1];
  const purchasePoints = useMemo(() => series.filter(p => p.purchases?.length), [series]);
  const purchaseCount = purchasePoints.reduce((n,p)=>n+p.purchases.length,0);
  const inferredCount = data.lots.filter(l => l.initial && l.inferred).length;
  const colorHex = !last ? "var(--chart-line, #d4a373)" : last.cumMarket >= 0 ? "var(--chart-up, #7fb069)" : "var(--chart-down, #d16666)";

  // 5D: one tick per trading day. Otherwise a handful of evenly-spaced ticks.
  const xTicks = useMemo(() => {
    if (series.length < 2) return undefined;
    if (range === "5D") {
      const seen = new Set(), out = [];
      for (const p of series) if (!seen.has(p.date)) { seen.add(p.date); out.push(p.t); }
      return out;
    }
    const count = Math.min(6, series.length);
    const step = (series.length - 1) / (count - 1);
    const picked = [];
    for (let i = 0; i < count; i++) picked.push(series[Math.round(i * step)].t);
    return [...new Set(picked)];
  }, [series, range]);

  const formatTick = (t) => {
    const d = new Date(t);
    if (range === "5D") return d.toLocaleDateString("en-US",{weekday:"short",day:"numeric"});
    if (range === "1M" || range === "3M" || range === "6M") return d.toLocaleDateString("en-US",{month:"short",day:"numeric"});
    if (range === "1Y" || range === "2Y") return d.toLocaleDateString("en-US",{month:"short",year:"2-digit"});
    return d.getFullYear().toString();
  };

  const renderPurchaseDot = (props) => {
    const { cx, cy, payload, index } = props;
    if (!payload?.purchases?.length || cx == null || cy == null) return <g key={`pd-${index}`}/>;
    const allEstimated = payload.purchases.every(p => p.inferred);
    return (
      <g key={`pd-${index}`} style={{cursor:"pointer"}} onClick={(e)=>{e.stopPropagation();openPointEditor(payload);}}>
        <circle cx={cx} cy={cy} r={11} fill="transparent"/>
        <circle cx={cx} cy={cy} r={7} fill="var(--accent)" fillOpacity={allEstimated?0.1:0.22}/>
        {allEstimated
          ? <circle cx={cx} cy={cy} r={3.5} fill="var(--bg-base)" stroke="var(--accent)" strokeWidth={1.5}/>
          : <circle cx={cx} cy={cy} r={3.5} fill="var(--accent)" stroke="var(--bg-base)" strokeWidth={1.5}/>}
      </g>
    );
  };

  const rangeLabel = TREND_RANGES.find(r=>r.id===range)?.label;

  const openPointEditor = (point) => {
    if (!point?.purchases?.length) return;
    setEditing({
      title: "Edit purchase dates",
      subtitle: `Marker at ${fmtTrendPoint(point.t, range)}`,
      lots: withSource(point.purchases.map(p => ({ ticker:p.ticker, shares:p.shares, inferred:p.inferred, initial:p.initial,
        date: p.date ?? data.lots.find(l => l.ticker===p.ticker && l.initial===p.initial && l.shares===p.shares)?.date })), enriched),
    });
  };
  const openAllEditor = () => setEditing({
    title: "Purchase dates",
    subtitle: "All positions · dates from your brokerage's trade history update with each sync; estimated dates are guessed from cost basis",
    lots: withSource([...data.lots], enriched).sort((a,b)=> (a.inferred===b.inferred ? (b.date||"").localeCompare(a.date||"") : a.inferred ? -1 : 1)),
  });
  const handleChartClick = (state) => {
    const idx = Number(state?.activeTooltipIndex ?? state?.activeIndex);
    if (Number.isInteger(idx)) openPointEditor(series[idx]);
  };

  return (
    <div className="card" style={{gridColumn:"span 12",borderRadius:10,padding:20}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14,flexWrap:"wrap",gap:8}}>
        <div style={{fontSize:11,textTransform:"uppercase",letterSpacing:"0.2em",color:"var(--text-4)"}}>Portfolio Value Over Time</div>
        <div style={{display:"flex",gap:4,flexWrap:"wrap"}}>
          {TREND_RANGES.map(r=>(
            <button key={r.id} onClick={()=>setRange(r.id)}
              style={{fontSize:11,fontFamily:"JetBrains Mono",padding:"3px 10px",borderRadius:20,cursor:"pointer",
                background:range===r.id?"var(--accent-dim)":"transparent",
                color:range===r.id?"var(--accent)":"var(--text-3)",
                border:`1px solid ${range===r.id?"var(--accent-bd)":"transparent"}`,
                fontWeight:range===r.id?600:400,transition:"all 0.15s ease"}}>
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {last && !loading && !error && (
        <div style={{display:"flex",gap:32,flexWrap:"wrap",marginBottom:16}}>
          <TrendStat label="Value" value={fmt(last.value)}/>
          <TrendStat label={`${rangeLabel} change`} value={fmtSigned(last.cumChg)} pct={last.cumChgPct} color={signColor(last.cumChg)}/>
          <TrendStat label="From market" value={fmtSigned(last.cumMarket)} pct={last.cumMarketPct} color={signColor(last.cumMarket)}
            sub="price moves on shares held"/>
          <TrendStat label="From new purchases" value={last.cumPurch>0?`+${fmt(last.cumPurch)}`:"—"}
            color={last.cumPurch>0?"var(--accent)":"var(--text-3)"}
            sub={purchaseCount?`${purchaseCount} purchase${purchaseCount>1?"s":""} in range`:"none in range"}/>
        </div>
      )}

      <div style={{height:320,position:"relative"}}>
        {loading?(
          <div style={{height:"100%",display:"flex",flexDirection:"column",gap:8,padding:"8px 0"}}>
            <div className="skeleton" style={{height:"70%",borderRadius:4}}/>
            <div className="skeleton" style={{height:"20%",borderRadius:4,width:"70%"}}/>
          </div>
        ):error?(
          <div style={{height:"100%",display:"flex",alignItems:"center",justifyContent:"center",fontSize:12,color:"var(--down)",textAlign:"center",padding:"0 8px"}}>{error}</div>
        ):series.length===0?(
          <div style={{height:"100%",display:"flex",alignItems:"center",justifyContent:"center",fontSize:12,color:"var(--text-4)"}}>No data</div>
        ):(
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={series} margin={{top:8,right:4,bottom:8,left:0}} onClick={handleChartClick}>
              <defs>
                <linearGradient id="cg-portfolio-trend" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={colorHex} stopOpacity={0.32}/>
                  <stop offset="100%" stopColor={colorHex} stopOpacity={0}/>
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 6" stroke="var(--chart-grid)" vertical={false}/>
              <XAxis dataKey="t" ticks={xTicks} interval={0}
                tickFormatter={formatTick}
                tick={{fontSize:11,fill:"var(--chart-axis)",fontFamily:"JetBrains Mono"}}
                tickLine={false} axisLine={false} dy={8}
                padding={{left:8,right:8}}/>
              <YAxis domain={["auto","auto"]} width={64}
                tickFormatter={v=>fmtBig(v)}
                tick={{fontSize:11,fill:"var(--chart-axis)",fontFamily:"JetBrains Mono"}}
                tickLine={false} axisLine={false}/>
              {purchasePoints.length<=40 && purchasePoints.map(p=>(
                <ReferenceLine key={`pl-${p.t}`} x={p.t} stroke="var(--accent)" strokeOpacity={0.35} strokeDasharray="2 4"/>
              ))}
              <Tooltip cursor={{stroke:"var(--text-4)",strokeDasharray:"3 3"}}
                content={<TrendTooltip range={range} startT={first?.t}/>}
                wrapperStyle={{zIndex:20,outline:"none"}}/>
              {showInvested && (
                <Line type="stepAfter" dataKey="invested" stroke="var(--text-3)" strokeWidth={1.25}
                  strokeDasharray="4 4" dot={false} activeDot={false} isAnimationActive={false}/>
              )}
              <Area type="linear" dataKey="value" stroke={colorHex} strokeWidth={2}
                fill="url(#cg-portfolio-trend)" dot={renderPurchaseDot}
                activeDot={{r:4,fill:colorHex,stroke:"var(--bg-card)",strokeWidth:2}}/>
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>

      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",fontSize:11,color:"var(--text-4)",marginTop:10,flexWrap:"wrap",gap:8}}>
        <div style={{display:"flex",alignItems:"center",gap:16,flexWrap:"wrap"}}>
          <span style={{display:"flex",alignItems:"center",gap:6}}>
            <span style={{width:16,height:2,background:colorHex,display:"inline-block"}}/> Market value
          </span>
          <button onClick={()=>setShowInvested(v=>!v)} title="Toggle invested line"
            style={{display:"flex",alignItems:"center",gap:6,background:"none",border:"none",cursor:"pointer",padding:0,
              color:"var(--text-4)",fontSize:11,opacity:showInvested?1:0.45}}>
            <span style={{width:16,borderTop:"2px dashed var(--text-3)",display:"inline-block"}}/> Invested (cost basis)
          </button>
          <span style={{display:"flex",alignItems:"center",gap:6}}>
            <span style={{width:8,height:8,borderRadius:"50%",background:"var(--accent)",display:"inline-block"}}/> Purchase
          </span>
          <span style={{display:"flex",alignItems:"center",gap:6}}>
            <span style={{width:8,height:8,borderRadius:"50%",border:"1.5px solid var(--accent)",display:"inline-block"}}/> Estimated purchase
          </span>
        </div>
        <div style={{display:"flex",alignItems:"center",gap:10}}>
          {inferredCount>0 && <span>{inferredCount} of {data.lots.filter(l=>l.initial).length} purchase dates estimated</span>}
          {data.lots.length>0 && onUpdatePurchaseDates && (
            <button onClick={openAllEditor} className="btn" style={{padding:"4px 10px",fontSize:11,display:"flex",alignItems:"center",gap:5}}>
              <Pencil size={11}/> Edit purchase dates
            </button>
          )}
        </div>
      </div>

      {editing && onUpdatePurchaseDates && (
        <PurchaseDateEditor title={editing.title} subtitle={editing.subtitle} lots={editing.lots}
          onClose={()=>setEditing(null)}
          onSave={(changes)=>{ onUpdatePurchaseDates(changes); setEditing(null); }}/>
      )}
    </div>
  );
}
