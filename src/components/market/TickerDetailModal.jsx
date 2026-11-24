import React, { useState, useEffect } from "react";
import { X, Loader2, AlertCircle, ExternalLink } from "lucide-react";
import { PriceChart } from "../PriceChart.jsx";
import { DetailStat } from "../ui.jsx";
import { fetchInfo } from "../../lib/api.js";
import { fmt, fmtBig, fmtBigNum, fmtNum } from "../../lib/format.js";

// ══════════════════════════════════════════════════════════════════════════════
// UNIFIED TICKER DETAIL MODAL
// Used from Movers, Trending, and Sector drill-downs. Reuses detail UI pattern
// but presented as a modal. Also fixes the dynamic range-return percentage.
// ══════════════════════════════════════════════════════════════════════════════

export function TickerDetailModal({ ticker, presetName, onClose }) {
  const [info, setInfo] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [showFull, setShowFull] = useState(false);
  const [chartRange, setChartRange] = useState("1M");
  const [chartReturn, setChartReturn] = useState(null);
  const handleRangeChange = React.useCallback((range, returnPct) => {
    setChartRange(range);
    setChartReturn(returnPct);
  }, []);

  useEffect(() => {
    let c = false;
    setLoading(true); setError(null); setInfo(null); setShowFull(false);
    fetchInfo(ticker)
      .then(d => { if (!c) { setInfo(d); setLoading(false); } })
      .catch(e => { if (!c) { setError(e.message); setLoading(false); } });
    return () => { c = true; };
  }, [ticker]);

  // Close on Escape key
  useEffect(() => {
    const handler = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose]);

  const price = info?.price?.regularMarketPrice;
  const dayChangePct = info?.price?.regularMarketChangePercent;
  const name = info?.price?.longName || info?.price?.shortName || presetName || ticker;

  const profile = info?.assetProfile || {};
  const summary = info?.summaryDetail || {};
  const stats = info?.defaultKeyStatistics || {};
  const financial = info?.financialData || {};

  const desc = profile.longBusinessSummary || "";
  const shortDesc = desc.length > 300 ? desc.slice(0, 300) + "…" : desc;

  const divYieldRaw = summary.dividendYield;
  const divYield = divYieldRaw != null ? (divYieldRaw > 1 ? divYieldRaw : divYieldRaw * 100) : null;

  const metrics = [
    { label: "Market Cap",  value: fmtBig(summary.marketCap) },
    { label: "P/E (TTM)",   value: fmtNum(summary.trailingPE, 2) || "—" },
    { label: "Forward P/E", value: fmtNum(summary.forwardPE, 2) || "—" },
    { label: "Div Yield",   value: divYield != null ? `${divYield.toFixed(2)}%` : "—" },
    { label: "52W High",    value: summary.fiftyTwoWeekHigh ? fmt(summary.fiftyTwoWeekHigh) : "—" },
    { label: "52W Low",     value: summary.fiftyTwoWeekLow ? fmt(summary.fiftyTwoWeekLow) : "—" },
    { label: "Beta",        value: fmtNum(stats.beta, 2) || "—" },
    { label: "Avg Volume",  value: fmtBigNum(summary.averageVolume) },
  ];

  const targetPrice = financial.targetMeanPrice;
  const targetUpside = targetPrice && price ? ((targetPrice - price) / price) * 100 : null;
  const w52Pos = summary.fiftyTwoWeekLow && summary.fiftyTwoWeekHigh && price
    ? ((price - summary.fiftyTwoWeekLow) / (summary.fiftyTwoWeekHigh - summary.fiftyTwoWeekLow)) * 100 : null;

  return (
    <div style={{
      position:"fixed",inset:0,zIndex:60,display:"flex",alignItems:"flex-start",justifyContent:"center",
      padding:"40px 16px",overflowY:"auto",
      background:"rgba(0,0,0,0.65)",backdropFilter:"blur(8px)"}}
      onClick={onClose}>
      <div className="card toast-enter" style={{
        borderRadius:12,width:"100%",maxWidth:680,
        boxShadow:"0 24px 80px rgba(0,0,0,0.55)",
        margin:"auto",
      }} onClick={e => e.stopPropagation()}>

        <div style={{padding:"16px 20px",borderBottom:"1px solid var(--bd-card)",display:"flex",alignItems:"flex-start",justifyContent:"space-between",position:"sticky",top:0,background:"var(--bg-card)",zIndex:1}}>
          <div style={{minWidth:0,flex:1}}>
            <div style={{display:"flex",alignItems:"baseline",gap:12,flexWrap:"wrap"}}>
              <span className="mono" style={{fontSize:22,fontWeight:700,color:"var(--text-1)"}}>{ticker}</span>
              <span style={{fontSize:13,color:"var(--text-3)",overflow:"hidden",textOverflow:"ellipsis"}}>{name}</span>
            </div>
            {profile.sector && (
              <div style={{fontSize:11,textTransform:"uppercase",letterSpacing:"0.18em",color:"var(--accent)",marginTop:4}}>
                {profile.sector}{profile.industry && ` · ${profile.industry}`}
              </div>
            )}
          </div>
          <div style={{display:"flex",gap:6,marginLeft:12,flexShrink:0}}>
            <button onClick={onClose} className="btn-ghost btn" style={{padding:6,borderRadius:6}}><X size={16}/></button>
          </div>
        </div>

        <div style={{padding:20}}>
          {loading && !info ? (
            <div style={{padding:"48px 0",display:"flex",justifyContent:"center"}}>
              <Loader2 size={20} style={{color:"var(--text-4)",animation:"spin 1s linear infinite"}}/>
            </div>
          ) : error ? (
            <div style={{padding:"24px 0",textAlign:"center",fontSize:13,color:"var(--down)"}}>
              <AlertCircle size={16} style={{display:"inline",marginRight:6,verticalAlign:"middle"}}/>
              Couldn't load data: {error}
            </div>
          ) : (
            <>
              <div style={{display:"flex",alignItems:"baseline",gap:12,marginBottom:4,flexWrap:"wrap"}}>
                <div className="serif num" style={{fontSize:32,fontWeight:400,color:"var(--text-1)"}}>
                  {price != null ? fmt(price) : "—"}
                </div>
                {(() => {
                  // 1D range: prefer the live dayChangePct (more accurate intraday)
                  // Other ranges: use computed chart return
                  const displayPct = chartRange === "1D"
                    ? (chartReturn != null ? chartReturn : dayChangePct)
                    : chartReturn;
                  if (displayPct == null) return null;
                  const up = displayPct >= 0;
                  return (
                    <span className={`mono ${up ? "up-bg" : "down-bg"}`}
                      style={{fontSize:12,padding:"3px 10px",borderRadius:20}}>
                      {up ? "↑" : "↓"} {Math.abs(displayPct).toFixed(2)}%
                      <span style={{fontSize:10,opacity:0.7,marginLeft:6,textTransform:"uppercase",letterSpacing:"0.08em"}}>
                        {chartRange}
                      </span>
                    </span>
                  );
                })()}
              </div>

              <div style={{marginTop:20}}>
                <PriceChart ticker={ticker} height={220} onRangeChange={handleRangeChange}/>
              </div>

              {w52Pos != null && (
                <div style={{marginTop:20}}>
                  <div style={{fontSize:11,textTransform:"uppercase",letterSpacing:"0.18em",color:"var(--text-4)",marginBottom:8}}>
                    52-Week Range
                  </div>
                  <div style={{position:"relative",height:6,borderRadius:3,background:"var(--accent-dim)"}}>
                    <div style={{
                      position:"absolute",top:"50%",width:10,height:10,borderRadius:"50%",
                      left:`${Math.min(Math.max(w52Pos,2),98)}%`,transform:"translate(-50%,-50%)",
                      background:"var(--accent)",boxShadow:"0 0 0 3px var(--accent-dim)"}}/>
                  </div>
                  <div style={{display:"flex",justifyContent:"space-between",fontSize:11,fontFamily:"JetBrains Mono",color:"var(--text-4)",marginTop:6}}>
                    <span>{fmt(summary.fiftyTwoWeekLow)}</span>
                    <span>{fmt(summary.fiftyTwoWeekHigh)}</span>
                  </div>
                </div>
              )}

              <div style={{marginTop:24}}>
                <div style={{fontSize:11,textTransform:"uppercase",letterSpacing:"0.18em",color:"var(--text-4)",marginBottom:14}}>
                  Key Metrics
                </div>
                <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:16}}>
                  {metrics.map(m => <DetailStat key={m.label} label={m.label} value={m.value}/>)}
                </div>
              </div>

              {targetPrice && (
                <div style={{marginTop:20,padding:16,borderRadius:8,background:"var(--accent-dim)",border:"1px solid var(--accent-bd)"}}>
                  <div style={{fontSize:11,textTransform:"uppercase",letterSpacing:"0.18em",color:"var(--text-4)",marginBottom:12}}>
                    Analyst Consensus
                  </div>
                  <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",gap:12}}>
                    <div>
                      <div style={{fontSize:10,textTransform:"uppercase",letterSpacing:"0.15em",color:"var(--text-4)"}}>Target</div>
                      <div className="mono" style={{fontSize:16,fontWeight:600,color:"var(--text-1)",marginTop:2}}>{fmt(targetPrice)}</div>
                    </div>
                    {targetUpside != null && (
                      <div>
                        <div style={{fontSize:10,textTransform:"uppercase",letterSpacing:"0.15em",color:"var(--text-4)"}}>Upside</div>
                        <div className="mono" style={{fontSize:16,fontWeight:600,marginTop:2,color:targetUpside >= 0 ? "var(--up)" : "var(--down)"}}>
                          {targetUpside >= 0 ? "+" : ""}{targetUpside.toFixed(1)}%
                        </div>
                      </div>
                    )}
                    {financial.recommendationKey && (
                      <div>
                        <div style={{fontSize:10,textTransform:"uppercase",letterSpacing:"0.15em",color:"var(--text-4)"}}>Rating</div>
                        <div style={{fontSize:14,fontWeight:600,textTransform:"uppercase",letterSpacing:"0.1em",marginTop:2,color:"var(--accent)"}}>
                          {financial.recommendationKey}
                        </div>
                      </div>
                    )}
                    {financial.numberOfAnalystOpinions && (
                      <div>
                        <div style={{fontSize:10,textTransform:"uppercase",letterSpacing:"0.15em",color:"var(--text-4)"}}>Analysts</div>
                        <div className="mono" style={{fontSize:14,fontWeight:600,marginTop:2,color:"var(--text-1)"}}>
                          {financial.numberOfAnalystOpinions}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {desc && (
                <div style={{marginTop:20}}>
                  <div style={{fontSize:11,textTransform:"uppercase",letterSpacing:"0.18em",color:"var(--text-4)",marginBottom:10}}>
                    About {ticker}
                  </div>
                  <div style={{fontSize:12,lineHeight:1.7,color:"var(--text-2)"}}>{showFull ? desc : shortDesc}</div>
                  {desc.length > 300 && (
                    <button onClick={() => setShowFull(!showFull)} className="btn-ghost btn"
                      style={{fontSize:11,padding:"4px 0",marginTop:6,border:"none",background:"transparent",color:"var(--accent)"}}>
                      {showFull ? "Show less ↑" : "Read more ↓"}
                    </button>
                  )}
                  <div style={{display:"flex",flexWrap:"wrap",gap:16,marginTop:10,fontSize:11,color:"var(--text-4)"}}>
                    {profile.fullTimeEmployees && <span>{fmtBigNum(profile.fullTimeEmployees)} employees</span>}
                    {profile.city && profile.country && <span>{profile.city}, {profile.country}</span>}
                    {profile.website && (
                      <a href={profile.website} target="_blank" rel="noopener noreferrer"
                        style={{color:"var(--accent)",textDecoration:"none",display:"inline-flex",alignItems:"center",gap:3}}>
                        {profile.website.replace(/^https?:\/\//, "").replace(/\/$/, "")}
                        <ExternalLink size={9}/>
                      </a>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
