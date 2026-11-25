import { useState, useEffect, useMemo } from "react";
import { ResponsiveContainer, XAxis, YAxis, Tooltip, CartesianGrid, Area, AreaChart } from "recharts";
import { fetchHistory } from "../lib/api.js";
import { fmt, fmtAxisDate, fmtBigNum, fmtPct } from "../lib/format.js";

// ══════════════════════════════════════════════════════════════════════════════
// SHARED: PriceChart
// ══════════════════════════════════════════════════════════════════════════════
export function PriceChart({ ticker, height=140, onRangeChange }) {
  const [range, setRange] = useState("1M");
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(()=>{
    let c=false; setLoading(true); setError(null);
    fetchHistory(ticker,range)
      .then(d=>{if(!c){setHistory(d);setLoading(false);}})
      .catch(e=>{if(!c){setError(e.message);setLoading(false);}});
    return()=>{c=true;};
  },[ticker,range]);

  const rangeReturn = useMemo(()=>{
    if(!history.length) return null;
    const f=history[0]?.close, l=history[history.length-1]?.close;
    if(!f||!l) return null;
    return ((l-f)/f)*100;
  },[history]);

  // Notify parent when range or computed return changes
  useEffect(() => {
    if (onRangeChange) onRangeChange(range, rangeReturn);
  }, [range, rangeReturn, onRangeChange]);

  const chartColor = rangeReturn==null?"var(--accent)":rangeReturn>=0?"var(--up)":"var(--down)";
  const chartColorHex = rangeReturn==null?"var(--chart-line, #d4a373)":rangeReturn>=0?"var(--chart-up, #7fb069)":"var(--chart-down, #d16666)";

  // Thin the x-axis ticks so they don't crowd
  const tickCount = { "1D":6,"1W":7,"1M":6,"3M":6,"1Y":6,"5Y":5 }[range]||6;

  return (
    <div>
      <div style={{display:"flex",gap:4,flexWrap:"wrap",marginBottom:12}}>
        {["1D","1W","1M","3M","1Y","5Y"].map(r=>(
          <button key={r} onClick={()=>setRange(r)}
            style={{fontSize:11,fontFamily:"JetBrains Mono",padding:"3px 10px",borderRadius:20,cursor:"pointer",
              background:range===r?"var(--accent-dim)":"transparent",
              color:range===r?"var(--accent)":"var(--text-3)",
              border:`1px solid ${range===r?"var(--accent-bd)":"transparent"}`,
              fontWeight:range===r?600:400,transition:"all 0.15s ease"}}>
            {r}
          </button>
        ))}
      </div>

      <div style={{height,position:"relative"}}>
        {loading?(
          <div style={{height:"100%",display:"flex",flexDirection:"column",gap:8,padding:"8px 0"}}>
            <div className="skeleton" style={{height:"60%",borderRadius:4}}/>
            <div className="skeleton" style={{height:"30%",borderRadius:4,width:"80%"}}/>
          </div>
        ):error?(
          <div style={{height:"100%",display:"flex",alignItems:"center",justifyContent:"center",fontSize:12,color:"var(--down)",textAlign:"center",padding:"0 8px"}}>{error}</div>
        ):history.length===0?(
          <div style={{height:"100%",display:"flex",alignItems:"center",justifyContent:"center",fontSize:12,color:"var(--text-4)"}}>No data</div>
        ):(
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={history} margin={{top:4,right:4,bottom:0,left:0}}>
              <defs>
                <linearGradient id={`cg-${ticker}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={chartColorHex} stopOpacity={0.35}/>
                  <stop offset="100%" stopColor={chartColorHex} stopOpacity={0}/>
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 6" stroke="var(--chart-grid)" vertical={false}/>
              <XAxis dataKey="date" tickCount={tickCount}
                tickFormatter={d=>fmtAxisDate(d,range)}
                tick={{fontSize:11,fill:"var(--chart-axis)",fontFamily:"JetBrains Mono"}}
                tickLine={false} axisLine={false} dy={4}/>
              <YAxis domain={["dataMin","dataMax"]} hide/>
              <Tooltip content={({active,payload})=>{
                if(!active||!payload?.length) return null;
                const d=payload[0].payload;
                return (
                  <div className="card" style={{padding:"8px 12px",fontSize:12,borderRadius:8,boxShadow:"0 4px 16px var(--shadow)"}}>
                    <div style={{color:"var(--text-3)",fontSize:11,marginBottom:2}}>{new Date(d.date).toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"})}</div>
                    <div className="mono" style={{color:"var(--text-1)",fontWeight:600,fontSize:14}}>{fmt(d.close)}</div>
                    {d.volume&&<div style={{color:"var(--text-4)",fontSize:10,marginTop:2}}>Vol {fmtBigNum(d.volume)}</div>}
                  </div>
                );
              }}/>
              <Area type="monotone" dataKey="close" stroke={chartColorHex} strokeWidth={2}
                fill={`url(#cg-${ticker})`} dot={false} activeDot={{r:4,fill:chartColorHex,stroke:"var(--bg-card)",strokeWidth:2}}/>
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>

      <div style={{display:"flex",justifyContent:"space-between",fontSize:11,color:"var(--text-4)",textTransform:"uppercase",letterSpacing:"0.12em",marginTop:6}}>
        <span>{range} trend</span>
        {rangeReturn!=null&&<span style={{color:rangeReturn>=0?"var(--up)":"var(--down)",fontFamily:"JetBrains Mono",fontWeight:500}}>{fmtPct(rangeReturn)}</span>}
      </div>
    </div>
  );
}
