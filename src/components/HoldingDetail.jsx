import { Pencil, Trash2, X, ArrowUp, ArrowDown, Eye, EyeOff } from "lucide-react";
import { PriceChart } from "./PriceChart.jsx";
import { DetailStat } from "./ui.jsx";
import { fmt, fmtNum, fmtPct } from "../lib/format.js";

// ─── HoldingDetail ────────────────────────────────────────────────────────────
export function HoldingDetail({holding,totalValue,isExcluded,onToggleExclude,onClose,onEdit,onDelete}) {
  const h=holding;
  const value=h.shares*h.price, cost=h.shares*h.costBasis;
  const gain=value-cost, gainPct=cost>0?(gain/cost)*100:0;
  const weight=totalValue>0?(value/totalValue)*100:0;

  return (
    <div className="card" style={{borderRadius:10,overflow:"hidden",opacity:isExcluded?0.75:1,transition:"opacity 0.2s ease"}}>
      <div style={{padding:"14px 16px",borderBottom:"1px solid var(--bd-card)",display:"flex",alignItems:"flex-start",justifyContent:"space-between"}}>
        <div>
          <div style={{display:"flex",alignItems:"center",gap:8}}>
            <div className="mono" style={{fontSize:18,fontWeight:600,color:"var(--text-1)"}}>{h.ticker}</div>
            {isExcluded&&(
              <span style={{fontSize:10,padding:"2px 7px",borderRadius:20,
                background:"var(--down-dim)",border:"1px solid var(--down-bd)",color:"var(--down)",
                fontFamily:"JetBrains Mono",letterSpacing:"0.05em"}}>Excluded</span>
            )}
          </div>
          <div style={{fontSize:12,color:"var(--text-3)",marginTop:2}}>{h.name||"—"}</div>
          <div style={{fontSize:10,textTransform:"uppercase",letterSpacing:"0.18em",color:"var(--accent)",marginTop:4}}>{h.sector||"Uncategorized"}</div>
        </div>
        <button onClick={onClose} className="btn-ghost btn" style={{padding:6,borderRadius:6}}><X size={15}/></button>
      </div>

      <div style={{padding:16}}>
        <div style={{display:"flex",alignItems:"baseline",gap:12,marginBottom:4}}>
          <div className="serif num" style={{fontSize:28,fontWeight:400,color:"var(--text-1)"}}>{fmt(h.price)}</div>
          {h.dayChangePct!=null&&(
            <span className={`mono ${h.dayChangePct>=0?"up-bg":"down-bg"}`}
              style={{fontSize:12,padding:"3px 8px",borderRadius:20}}>
              {h.dayChangePct>=0?<ArrowUp size={9} style={{display:"inline",marginRight:2}}/>:<ArrowDown size={9} style={{display:"inline",marginRight:2}}/>}
              {fmtPct(Math.abs(h.dayChangePct),"none")}
            </span>
          )}
        </div>
        <div style={{fontSize:11,color:"var(--text-4)",textTransform:"uppercase",letterSpacing:"0.12em"}}>last updated {h.lastUpdated||"—"}</div>

        <div style={{marginTop:16}}><PriceChart ticker={h.ticker} height={160}/></div>

        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:14,marginTop:20}}>
          <DetailStat label="Position Value" value={fmt(value)}/>
          <DetailStat label="Weight" value={isExcluded?"—":`${weight.toFixed(1)}%`}/>
          <DetailStat label="Shares" value={fmtNum(h.shares,h.shares%1===0?0:4)}/>
          <DetailStat label="Avg Cost" value={fmt(h.costBasis)}/>
          <DetailStat label="Cost Total" value={fmt(cost)}/>
          <DetailStat label="Unrealized"
            value={`${gain>=0?"+":""}${fmt(gain)}`}
            valueClass={gain>=0?"up":"down"} sub={fmtPct(gainPct)}/>
        </div>

        <div style={{marginTop:20,paddingTop:16,borderTop:"1px solid var(--bd-card)"}}>
          <button onClick={()=>onToggleExclude(h.id)}
            style={{width:"100%",padding:"9px 0",fontSize:12,borderRadius:6,cursor:"pointer",
              display:"flex",alignItems:"center",justifyContent:"center",gap:6,marginBottom:8,
              background:isExcluded?"var(--up-dim)":"var(--down-dim)",
              border:`1px solid ${isExcluded?"var(--up-bd)":"var(--down-bd)"}`,
              color:isExcluded?"var(--up)":"var(--down)"}}>
            {isExcluded?<Eye size={12}/>:<EyeOff size={12}/>}
            {isExcluded?"Include in portfolio":"Exclude from portfolio"}
          </button>
          <div style={{display:"flex",gap:8}}>
            <button onClick={()=>onEdit(h)} className="btn" style={{padding:"8px 0",fontSize:12,flex:1,display:"flex",alignItems:"center",justifyContent:"center",gap:6}}>
              <Pencil size={12}/> Edit
            </button>
            <button onClick={()=>onDelete(h.id)} className="btn btn-danger" style={{padding:"8px 0",fontSize:12,flex:1,display:"flex",alignItems:"center",justifyContent:"center",gap:6}}>
              <Trash2 size={12}/> Remove
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
