import { useState, useEffect } from "react";
import { X, ChevronRight, AlertCircle } from "lucide-react";
import { fetchJson } from "../../lib/api.js";
import { fmt, fmtBig } from "../../lib/format.js";

// ══════════════════════════════════════════════════════════════════════════════
// SECTOR DRILL-DOWN MODAL
// Shows top 5 holdings by market cap when you click a sector tile
// ══════════════════════════════════════════════════════════════════════════════

export function SectorDrilldownModal({ sector, onClose, onTickerClick }) {
  const [constituents, setConstituents] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let c = false;
    setConstituents(null); setError(null);
    fetchJson(`/api/market/sector-constituents?sector=${sector.symbol}`)
      .then(d => { if (!c) setConstituents(d); })
      .catch(e => { if (!c) setError(e.message); });
    return () => { c = true; };
  }, [sector.symbol]);

  useEffect(() => {
    const handler = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose]);

  return (
    <div style={{
      position:"fixed",inset:0,zIndex:55,display:"flex",alignItems:"center",justifyContent:"center",
      padding:16,background:"rgba(0,0,0,0.6)",backdropFilter:"blur(6px)"}}
      onClick={onClose}>
      <div className="card toast-enter" style={{
        borderRadius:12,width:"100%",maxWidth:520,
        boxShadow:"0 20px 60px rgba(0,0,0,0.5)",
      }} onClick={e => e.stopPropagation()}>
        <div style={{padding:"16px 20px",borderBottom:"1px solid var(--bd-card)",display:"flex",alignItems:"center",justifyContent:"space-between"}}>
          <div>
            <div style={{fontSize:11,textTransform:"uppercase",letterSpacing:"0.2em",color:"var(--text-4)",marginBottom:2}}>
              Sector · {sector.symbol}
            </div>
            <div style={{display:"flex",alignItems:"baseline",gap:10,flexWrap:"wrap"}}>
              <span className="serif" style={{fontSize:20,color:"var(--text-1)"}}>{sector.name}</span>
              <span className={`mono ${(sector.changePct||0) >= 0 ? "up" : "down"}`} style={{fontSize:13,fontWeight:500}}>
                {(sector.changePct||0) >= 0 ? "+" : ""}{(sector.changePct||0).toFixed(2)}% today
              </span>
            </div>
          </div>
          <button onClick={onClose} className="btn-ghost btn" style={{padding:6,borderRadius:6}}><X size={16}/></button>
        </div>
        <div style={{padding:20}}>
          <div style={{fontSize:11,textTransform:"uppercase",letterSpacing:"0.18em",color:"var(--text-4)",marginBottom:12}}>
            Top 5 by Market Cap
          </div>

          {error ? (
            <div style={{padding:"32px 0",textAlign:"center",fontSize:12,color:"var(--down)"}}>
              <AlertCircle size={16} style={{display:"inline",marginRight:6,verticalAlign:"middle"}}/>
              Couldn't load constituents: {error}
            </div>
          ) : !constituents ? (
            <div style={{display:"flex",flexDirection:"column",gap:4}}>
              {Array.from({length:5}).map((_,i) => <div key={i} className="skeleton" style={{height:52,borderRadius:6}}/>)}
            </div>
          ) : (
            <div style={{display:"flex",flexDirection:"column"}}>
              {constituents.map(c => (
                <div key={c.symbol}
                  onClick={() => onTickerClick(c.symbol, c.shortName)}
                  style={{
                    display:"flex",alignItems:"center",justifyContent:"space-between",
                    padding:"12px 12px",borderTop:"1px solid var(--bd-row)",
                    cursor:"pointer",borderRadius:6,
                    transition:"background 0.15s ease",
                  }}
                  onMouseEnter={e => {e.currentTarget.style.background = "var(--accent-dim)";}}
                  onMouseLeave={e => {e.currentTarget.style.background = "transparent";}}>
                  <div style={{minWidth:0,flex:1}}>
                    <div className="mono" style={{fontSize:14,fontWeight:600,color:"var(--text-1)"}}>{c.symbol}</div>
                    <div style={{fontSize:11,color:"var(--text-3)",marginTop:2,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",maxWidth:240}}>
                      {c.shortName}
                    </div>
                  </div>
                  <div style={{display:"flex",alignItems:"center",gap:12,flexShrink:0}}>
                    <div style={{textAlign:"right"}}>
                      <div className="mono" style={{fontSize:13,color:"var(--text-1)"}}>
                        {c.price != null ? fmt(c.price) : "—"}
                      </div>
                      <div className="mono" style={{fontSize:11,color:(c.changePct||0) >= 0 ? "var(--up)" : "var(--down)"}}>
                        {(c.changePct||0) >= 0 ? "↑" : "↓"} {Math.abs(c.changePct||0).toFixed(2)}%
                      </div>
                    </div>
                    <div style={{textAlign:"right",minWidth:60}}>
                      <div style={{fontSize:9,color:"var(--text-4)",textTransform:"uppercase",letterSpacing:"0.1em"}}>Mkt Cap</div>
                      <div className="mono" style={{fontSize:11,color:"var(--text-3)"}}>{fmtBig(c.marketCap)}</div>
                    </div>
                    <ChevronRight size={14} style={{color:"var(--text-4)"}}/>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
