import { useState, useEffect, useMemo } from "react";
import { Search, Plus, ChevronRight, Loader2, ArrowUp, ArrowDown, Eye, EyeOff } from "lucide-react";
import { HoldingDetail } from "./HoldingDetail.jsx";
import { SortTh } from "./ui.jsx";
import { fmt, fmtNum } from "../lib/format.js";

// ─── HoldingsView ─────────────────────────────────────────────────────────────
export const HOLDING_RANGES = [
  { id: "1D",    label: "Today"   },
  { id: "1W",    label: "1 Week"  },
  { id: "1M",    label: "1 Month" },
  { id: "3M",    label: "3 Months"},
  { id: "1Y",    label: "1 Year"  },
  { id: "total", label: "Total"   },
];

export function HoldingsView({filtered,totalValue,sortKey,sortDir,toggleSort,filter,setFilter,selected,setSelected,onAdd,onEdit,onDelete,excludedIds,onToggleExclude}) {
  const [range, setRange] = useState("total");
  const [periodPrices, setPeriodPrices] = useState({}); // ticker -> periodOpenPrice
  const [periodLoading, setPeriodLoading] = useState(false);

  // Fetch period start prices for 1W/1M/3M/1Y
  useEffect(() => {
    if (range === "total" || range === "1D") { setPeriodPrices({}); return; }
    let cancelled = false;
    setPeriodLoading(true);
    const tickers = [...new Set(filtered.map(h => h.ticker))];
    Promise.all(
      tickers.map(async (ticker) => {
        try {
          const res = await fetch(`/api/history?symbol=${ticker}&range=${range}`);
          const data = await res.json();
          const pts = data.data || [];
          const open = pts[0]?.close ?? null;
          return [ticker, open];
        } catch { return [ticker, null]; }
      })
    ).then(entries => {
      if (!cancelled) {
        setPeriodPrices(Object.fromEntries(entries));
        setPeriodLoading(false);
      }
    });
    return () => { cancelled = true; };
  }, [range]); // only re-fetch when range changes, not on every filter/sort

  // Compute what to show in the gain columns based on active range
  const computePeriodReturn = (h) => {
    if (range === "total") {
      return { gain: h.gain, gainPct: h.gainPct };
    }
    if (range === "1D") {
      if (h.dayChangePct == null) return { gain: null, gainPct: null };
      const dayGain = (h.dayChangePct / 100) * h.value;
      return { gain: dayGain, gainPct: h.dayChangePct };
    }
    // Period ranges
    const openPrice = periodPrices[h.ticker];
    if (openPrice == null || openPrice === 0) return { gain: null, gainPct: null };
    const gainPct = ((h.price - openPrice) / openPrice) * 100;
    const gain = (h.price - openPrice) * h.shares;
    return { gain, gainPct };
  };

  // Label for the column headers
  const gainLabel = range === "total" ? "Total Gain" : range === "1D" ? "Today" : `${HOLDING_RANGES.find(r=>r.id===range)?.label || range} Return`;

  // Period total — active holdings only
  const periodTotal = useMemo(() => {
    if (range === "total") return null;
    const activeFiltered = filtered.filter(h => !excludedIds.has(h.id));
    const rows = activeFiltered.map(h => computePeriodReturn(h));
    const gains = rows.filter(r => r.gain != null);
    if (!gains.length) return null;
    const totalGain = gains.reduce((s, r) => s + r.gain, 0);
    const totalInvested = activeFiltered.reduce((s, h) => s + h.value, 0);
    const totalGainPct = totalInvested > 0 ? (totalGain / totalInvested) * 100 : 0;
    return { gain: totalGain, gainPct: totalGainPct, count: activeFiltered.length };
  }, [range, filtered, periodPrices, excludedIds]);

  // Sort — active holdings first (sorted by key), excluded holdings after
  const sorted = useMemo(() => {
    const sortFn = (a, b) => {
      let av, bv;
      if ((sortKey === "gain" || sortKey === "gainPct") && range !== "total") {
        const ra = computePeriodReturn(a);
        const rb = computePeriodReturn(b);
        const field = sortKey === "gain" ? "gain" : "gainPct";
        av = ra[field] ?? (sortDir === "asc" ? Infinity : -Infinity);
        bv = rb[field] ?? (sortDir === "asc" ? Infinity : -Infinity);
      } else {
        av = a[sortKey] ?? 0;
        bv = b[sortKey] ?? 0;
      }
      if (typeof av === "string") return sortDir === "asc" ? av.localeCompare(bv) : bv.localeCompare(av);
      return sortDir === "asc" ? av - bv : bv - av;
    };
    const active = filtered.filter(h => !excludedIds.has(h.id));
    const excluded = filtered.filter(h => excludedIds.has(h.id));
    return [...active.sort(sortFn), ...excluded.sort(sortFn)];
  }, [filtered, sortKey, sortDir, range, periodPrices, excludedIds]);

  return (
    <div style={{display:"grid",gridTemplateColumns:selected?"1fr 380px":"1fr",gap:20,alignItems:"start"}}>
      <div className="card" style={{borderRadius:10,overflow:"hidden"}}>

        {/* Toolbar: filter + range selector + add button */}
        <div style={{padding:"10px 16px",borderBottom:"1px solid var(--bd-card)",display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}>
          {/* Filter */}
          <div style={{display:"flex",alignItems:"center",gap:8,flex:1,minWidth:160,maxWidth:300}}>
            <Search size={14} style={{color:"var(--text-4)",flexShrink:0}}/>
            <input value={filter} onChange={e=>setFilter(e.target.value)}
              placeholder="Filter by ticker or name…"
              style={{background:"transparent",border:"none",flex:1,fontSize:13,color:"var(--text-1)",padding:"2px 0"}}/>
          </div>

          {/* Divider */}
          <div style={{width:1,height:24,background:"var(--bd-card)",flexShrink:0}}/>

          {/* Range selector */}
          <div style={{display:"flex",alignItems:"center",gap:2,flexShrink:0}}>
            {HOLDING_RANGES.map(r => {
              const active = range === r.id;
              return (
                <button key={r.id} onClick={() => setRange(r.id)}
                  style={{
                    padding:"4px 10px",borderRadius:20,fontSize:11,fontFamily:"JetBrains Mono",
                    cursor:"pointer",whiteSpace:"nowrap",fontWeight:active?600:400,
                    background:active?"var(--accent)":"transparent",
                    color:active?"var(--bg-base)":"var(--text-3)",
                    border:`1px solid ${active?"var(--accent)":"transparent"}`,
                    transition:"all 0.15s ease",
                  }}>
                  {r.label}
                </button>
              );
            })}
          </div>

          <div style={{flex:1}}/>

          {excludedIds.size>0&&(
            <span style={{fontSize:11,padding:"3px 10px",borderRadius:20,
              background:"var(--down-dim)",border:"1px solid var(--down-bd)",color:"var(--down)",
              fontFamily:"JetBrains Mono",flexShrink:0}}>
              {excludedIds.size} excluded
            </span>
          )}

          <button onClick={onAdd} className="btn btn-primary" style={{padding:"7px 14px",fontSize:12,display:"flex",alignItems:"center",gap:6,flexShrink:0}}>
            <Plus size={12}/> Add holding
          </button>
        </div>

        {/* Period summary banner (only when non-total range active) */}
        {range !== "total" && (
          <div style={{
            padding:"10px 16px",borderBottom:"1px solid var(--bd-card)",
            display:"flex",alignItems:"center",gap:12,
            background:"var(--bg-input)",
          }}>
            <span style={{fontSize:11,textTransform:"uppercase",letterSpacing:"0.15em",color:"var(--text-4)"}}>
              {HOLDING_RANGES.find(r=>r.id===range)?.label} performance
            </span>
            {periodLoading ? (
              <span style={{fontSize:11,color:"var(--text-4)",display:"flex",alignItems:"center",gap:6}}>
                <Loader2 size={11} style={{animation:"spin 1s linear infinite"}}/> Loading…
              </span>
            ) : periodTotal ? (
              <>
                <span className={`mono ${periodTotal.gain>=0?"up":"down"}`} style={{fontSize:13,fontWeight:600}}>
                  {periodTotal.gain>=0?"+":""}{fmt(periodTotal.gain)}
                </span>
                <span className={`mono ${periodTotal.gain>=0?"up-bg":"down-bg"}`}
                  style={{fontSize:11,padding:"2px 8px",borderRadius:20}}>
                  {periodTotal.gain>=0?<ArrowUp size={9} style={{display:"inline",marginRight:2}}/>:<ArrowDown size={9} style={{display:"inline",marginRight:2}}/>}
                  {Math.abs(periodTotal.gainPct).toFixed(2)}%
                </span>
                <span style={{fontSize:11,color:"var(--text-4)"}}>
                  across {periodTotal.count} active position{periodTotal.count!==1?"s":""}
                </span>
              </>
            ) : (
              <span style={{fontSize:11,color:"var(--text-4)"}}>Refresh prices to see day change</span>
            )}
          </div>
        )}

        <div style={{overflowX:"auto"}}>
          <table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
            <thead>
              <tr>
                <SortTh k="ticker" label="Symbol" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort}/>
                <SortTh k="shares" label="Shares" align="right" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort}/>
                <SortTh k="costBasis" label="Cost" align="right" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort}/>
                <SortTh k="price" label="Price" align="right" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort}/>
                <SortTh k="value" label="Value" align="right" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort}/>
                <SortTh k="gain" label={gainLabel + " $"} align="right" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort}/>
                <SortTh k="gainPct" label={gainLabel + " %"} align="right" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort}/>
                <th style={{textAlign:"right",paddingRight:8,fontSize:11,textTransform:"uppercase",letterSpacing:"0.15em",color:"var(--text-4)",fontWeight:500}}>Weight</th>
                <th style={{width:36,textAlign:"center",paddingRight:8}}>
                  <Eye size={12} style={{color:"var(--text-4)",opacity:0.5}}/>
                </th>
                <th style={{width:20}}/>
              </tr>
            </thead>
            <tbody>
              {sorted.length===0&&(
                <tr><td colSpan={10} style={{textAlign:"center",padding:"48px 0",color:"var(--text-3)",fontSize:13}}>No holdings match "{filter}"</td></tr>
              )}
              {sorted.map(h=>{
                const isExcluded = excludedIds.has(h.id);
                const weight=totalValue>0?(h.value/totalValue)*100:0;
                const isSel=selected?.id===h.id;
                const { gain: dispGain, gainPct: dispGainPct } = computePeriodReturn(h);
                const hasData = dispGain != null;
                const barPositive = hasData ? dispGain >= 0 : h.gain >= 0;
                return (
                  <tr key={h.id} className={`trow${isSel?" selected":""}${isExcluded?" excluded":""}`}
                    onClick={()=>setSelected(h)}
                    style={{cursor:"pointer",borderTop:"1px solid var(--bd-row)"}}>
                    <td style={{paddingLeft:0,paddingTop:12,paddingBottom:12}}>
                      <div style={{display:"flex",alignItems:"center"}}>
                        <div style={{width:3,height:36,borderRadius:"0 2px 2px 0",flexShrink:0,marginRight:12,
                          background:isExcluded?"var(--text-4)":barPositive?"var(--up)":"var(--down)",
                          opacity:isExcluded?0.4:0.7}}/>
                        <div>
                          <div className="mono" style={{fontSize:13,fontWeight:600,color:"var(--text-1)"}}>{h.ticker}</div>
                          <div style={{fontSize:11,color:"var(--text-4)",marginTop:2,maxWidth:140,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>
                            {h.name||h.sector||""}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="mono" style={{textAlign:"right",fontSize:12,color:"var(--text-2)"}}>{fmtNum(h.shares,h.shares%1===0?0:4)}</td>
                    <td className="mono" style={{textAlign:"right",fontSize:12,color:"var(--text-3)"}}>{fmt(h.costBasis)}</td>
                    <td className="mono" style={{textAlign:"right",fontSize:12,color:"var(--text-1)"}}>{fmt(h.price)}</td>
                    <td className="mono" style={{textAlign:"right",fontSize:13,fontWeight:600,color:"var(--text-1)"}}>{fmt(h.value)}</td>
                    <td className="mono" style={{textAlign:"right",fontSize:12,
                      color:!hasData?"var(--text-4)":dispGain>=0?"var(--up)":"var(--down)"}}>
                      {!hasData ? (periodLoading ? "…" : "—") : `${dispGain>=0?"+":""}${fmt(dispGain)}`}
                    </td>
                    <td style={{textAlign:"right",paddingRight:4}}>
                      {!hasData ? (
                        <span className="mono" style={{fontSize:11,color:"var(--text-4)",padding:"2px 7px",display:"inline-block"}}>
                          {periodLoading ? "…" : "—"}
                        </span>
                      ) : (
                        <span className={`mono ${dispGainPct>=0?"up-bg":"down-bg"}`}
                          style={{fontSize:11,padding:"2px 7px",borderRadius:20,display:"inline-block"}}>
                          {dispGainPct>=0
                            ? <ArrowUp size={9} style={{display:"inline",marginRight:2}}/>
                            : <ArrowDown size={9} style={{display:"inline",marginRight:2}}/>}
                          {Math.abs(dispGainPct).toFixed(2)}%
                        </span>
                      )}
                    </td>
                    <td style={{textAlign:"right",paddingRight:8}}>
                      <div style={{display:"flex",alignItems:"center",gap:6,justifyContent:"flex-end"}}>
                        <span className="mono" style={{fontSize:11,color:"var(--text-4)"}}>{weight.toFixed(1)}%</span>
                        <div style={{width:40,height:3,borderRadius:2,background:"var(--accent-dim)",overflow:"hidden"}}>
                          <div style={{width:`${Math.min(weight,100)}%`,height:"100%",
                            background:isExcluded?"var(--text-4)":"var(--accent)",
                            borderRadius:2,opacity:isExcluded?0.4:1}}/>
                        </div>
                      </div>
                    </td>
                    {/* Include/Exclude eye toggle */}
                    <td style={{textAlign:"center",paddingRight:4}} onClick={e=>e.stopPropagation()}>
                      <button
                        onClick={e=>{ e.stopPropagation(); onToggleExclude(h.id); }}
                        title={isExcluded?"Include in calculations":"Exclude from calculations"}
                        style={{background:"transparent",border:"none",cursor:"pointer",padding:"4px",
                          borderRadius:4,display:"inline-flex",alignItems:"center",justifyContent:"center",
                          color:isExcluded?"var(--text-4)":"var(--text-3)",transition:"color 0.15s ease, background 0.15s ease"}}
                        onMouseEnter={e=>{e.currentTarget.style.background="var(--accent-dim)";e.currentTarget.style.color="var(--accent)";}}
                        onMouseLeave={e=>{e.currentTarget.style.background="transparent";e.currentTarget.style.color=isExcluded?"var(--text-4)":"var(--text-3)";}}>
                        {isExcluded?<EyeOff size={14}/>:<Eye size={14}/>}
                      </button>
                    </td>
                    <td style={{paddingRight:8}}><ChevronRight size={14} style={{color:"var(--text-4)"}}/></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {selected&&(
        <div style={{position:"sticky",top:16}}>
          <HoldingDetail holding={selected} totalValue={totalValue}
            isExcluded={excludedIds.has(selected.id)}
            onToggleExclude={onToggleExclude}
            onClose={()=>setSelected(null)} onEdit={onEdit} onDelete={onDelete}/>
        </div>
      )}
    </div>
  );
}
