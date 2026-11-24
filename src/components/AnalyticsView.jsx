import { PieChart, Pie, Cell, ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, ReferenceLine } from "recharts";
import { TrendingUp, TrendingDown } from "lucide-react";
import { PortfolioTrendChart } from "./PortfolioTrendChart.jsx";
import { SECTOR_COLORS, fmt, fmtPct } from "../lib/format.js";

// ─── AnalyticsView ────────────────────────────────────────────────────────────
export function AnalyticsView({sectorData,gainLossData,enriched,totals,onUpdatePurchaseDates}) {
  const winners=[...enriched].filter(h=>h.gain>0).sort((a,b)=>b.gain-a.gain).slice(0,5);
  const losers=[...enriched].filter(h=>h.gain<0).sort((a,b)=>a.gain-b.gain).slice(0,5);
  const top5=[...enriched].sort((a,b)=>b.value-a.value).slice(0,5);

  return (
    <div style={{display:"grid",gridTemplateColumns:"repeat(12,1fr)",gap:20}}>
      {/* Portfolio value trend */}
      <PortfolioTrendChart enriched={enriched} onUpdatePurchaseDates={onUpdatePurchaseDates}/>

      {/* Sector donut */}
      <div className="card" style={{gridColumn:"span 6",borderRadius:10,padding:20}}>
        <div style={{fontSize:11,textTransform:"uppercase",letterSpacing:"0.2em",color:"var(--text-4)",marginBottom:16}}>Allocation by Sector</div>
        <div style={{display:"flex",alignItems:"center",gap:20}}>
          <div style={{width:190,height:190,position:"relative",flexShrink:0}}>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={sectorData} dataKey="value" innerRadius={58} outerRadius={88} paddingAngle={2} stroke="none">
                  {sectorData.map((_,i)=>(<Cell key={i} fill={SECTOR_COLORS[i%SECTOR_COLORS.length]}/>))}
                </Pie>
                <Tooltip content={({active,payload})=>{
                  if(!active||!payload?.length) return null;
                  const d=payload[0].payload;
                  return (
                    <div className="card" style={{padding:"8px 12px",fontSize:12,borderRadius:8}}>
                      <div style={{color:"var(--text-1)",fontWeight:600}}>{d.name}</div>
                      <div className="mono" style={{color:"var(--text-3)",fontSize:11}}>{fmt(d.value)} · {((d.value/totals.value)*100).toFixed(1)}%</div>
                    </div>
                  );
                }}/>
              </PieChart>
            </ResponsiveContainer>
            <div style={{position:"absolute",inset:0,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",pointerEvents:"none"}}>
              <div style={{fontSize:10,textTransform:"uppercase",letterSpacing:"0.15em",color:"var(--text-4)"}}>Total</div>
              <div className="serif num" style={{fontSize:16,marginTop:2,color:"var(--text-1)"}}>{fmt(totals.value,{maximumFractionDigits:0})}</div>
            </div>
          </div>
          <div style={{flex:1,display:"flex",flexDirection:"column",gap:8}}>
            {sectorData.map((s,i)=>(
              <div key={s.name} style={{display:"flex",alignItems:"center",gap:8,fontSize:12}}>
                <div style={{width:8,height:8,borderRadius:2,flexShrink:0,background:SECTOR_COLORS[i%SECTOR_COLORS.length]}}/>
                <div style={{flex:1,color:"var(--text-2)",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{s.name}</div>
                <div className="mono" style={{fontSize:11,color:"var(--text-3)"}}>{((s.value/totals.value)*100).toFixed(1)}%</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Top 5 concentration */}
      <div className="card" style={{gridColumn:"span 6",borderRadius:10,padding:20}}>
        <div style={{fontSize:11,textTransform:"uppercase",letterSpacing:"0.2em",color:"var(--text-4)",marginBottom:16}}>Concentration · Top 5</div>
        <div style={{display:"flex",flexDirection:"column",gap:14}}>
          {top5.map(h=>{
            const pct=(h.value/totals.value)*100;
            return (
              <div key={h.id}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:5}}>
                  <div style={{display:"flex",alignItems:"center",gap:8}}>
                    <span className="mono" style={{fontSize:13,fontWeight:600,color:"var(--text-1)"}}>{h.ticker}</span>
                    <span style={{fontSize:11,color:"var(--text-4)"}}>{h.sector}</span>
                  </div>
                  <div style={{display:"flex",alignItems:"center",gap:12}}>
                    <span className="mono" style={{fontSize:12,color:"var(--text-2)"}}>{fmt(h.value)}</span>
                    <span className="mono accent" style={{fontSize:12,minWidth:44,textAlign:"right"}}>{pct.toFixed(1)}%</span>
                  </div>
                </div>
                <div style={{height:4,borderRadius:2,background:"var(--accent-dim)",overflow:"hidden"}}>
                  <div style={{height:"100%",width:`${pct}%`,background:"var(--accent)",borderRadius:2,transition:"width 0.5s ease"}}/>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Winners */}
      <div className="card" style={{gridColumn:"span 6",borderRadius:10,padding:20}}>
        <div style={{fontSize:11,textTransform:"uppercase",letterSpacing:"0.2em",color:"var(--up)",marginBottom:16,display:"flex",alignItems:"center",gap:6}}>
          <TrendingUp size={13}/> Top Winners
        </div>
        <div style={{display:"flex",flexDirection:"column",gap:12}}>
          {winners.length===0&&<div style={{fontSize:12,color:"var(--text-3)"}}>No winners yet.</div>}
          {winners.map(h=>(
            <div key={h.id} style={{display:"flex",alignItems:"center",justifyContent:"space-between"}}>
              <div style={{display:"flex",alignItems:"center",gap:10}}>
                <span className="mono" style={{fontSize:13,fontWeight:600,color:"var(--text-1)",minWidth:52}}>{h.ticker}</span>
                <span style={{fontSize:11,color:"var(--text-4)",maxWidth:110,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{h.name}</span>
              </div>
              <div style={{display:"flex",alignItems:"center",gap:10}}>
                <span className="mono up" style={{fontSize:12}}>+{fmt(h.gain)}</span>
                <span className="mono up-bg" style={{fontSize:11,padding:"2px 8px",borderRadius:20}}>{fmtPct(h.gainPct)}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Losers */}
      <div className="card" style={{gridColumn:"span 6",borderRadius:10,padding:20}}>
        <div style={{fontSize:11,textTransform:"uppercase",letterSpacing:"0.2em",color:"var(--down)",marginBottom:16,display:"flex",alignItems:"center",gap:6}}>
          <TrendingDown size={13}/> Top Losers
        </div>
        <div style={{display:"flex",flexDirection:"column",gap:12}}>
          {losers.length===0&&<div style={{fontSize:12,color:"var(--text-3)"}}>No losers — nice.</div>}
          {losers.map(h=>(
            <div key={h.id} style={{display:"flex",alignItems:"center",justifyContent:"space-between"}}>
              <div style={{display:"flex",alignItems:"center",gap:10}}>
                <span className="mono" style={{fontSize:13,fontWeight:600,color:"var(--text-1)",minWidth:52}}>{h.ticker}</span>
                <span style={{fontSize:11,color:"var(--text-4)",maxWidth:110,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{h.name}</span>
              </div>
              <div style={{display:"flex",alignItems:"center",gap:10}}>
                <span className="mono down" style={{fontSize:12}}>{fmt(h.gain)}</span>
                <span className="mono down-bg" style={{fontSize:11,padding:"2px 8px",borderRadius:20}}>{fmtPct(h.gainPct)}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Return bar chart */}
      <div className="card" style={{gridColumn:"span 12",borderRadius:10,padding:20}}>
        <div style={{fontSize:11,textTransform:"uppercase",letterSpacing:"0.2em",color:"var(--text-4)",marginBottom:16}}>Unrealized Return by Position (%)</div>
        <div style={{height:280}}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={gainLossData} margin={{top:8,right:8,left:-8,bottom:0}}>
              <CartesianGrid strokeDasharray="3 6" stroke="var(--chart-grid)" vertical={false}/>
              <XAxis dataKey="name"
                tick={{fontSize:11,fill:"var(--chart-axis)",fontFamily:"JetBrains Mono"}}
                tickLine={false} axisLine={false}/>
              <YAxis tick={{fontSize:11,fill:"var(--chart-axis)",fontFamily:"JetBrains Mono"}}
                tickLine={false} axisLine={false} tickFormatter={v=>`${v}%`}/>
              <ReferenceLine y={0} stroke="var(--bd-card)" strokeWidth={1.5}/>
              <Tooltip content={({active,payload})=>{
                if(!active||!payload?.length) return null;
                const d=payload[0].payload;
                return (
                  <div className="card" style={{padding:"8px 12px",fontSize:12,borderRadius:8}}>
                    <div className="mono" style={{fontWeight:600,color:"var(--text-1)"}}>{d.name}</div>
                    <div className={`mono`} style={{color:d.gainPct>=0?"var(--up)":"var(--down)"}}>{fmtPct(d.gainPct)} · {d.gain>=0?"+":""}{fmt(d.gain)}</div>
                  </div>
                );
              }}/>
              <Bar dataKey="gainPct" radius={[3,3,0,0]}>
                {gainLossData.map((d,i)=>(<Cell key={i} fill={d.gainPct>=0?"var(--up)":"var(--down)"} fillOpacity={0.85}/>))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
