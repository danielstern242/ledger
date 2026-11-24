import React, { useState, useEffect, useMemo, useRef } from "react";
import { Search, X, Loader2, ArrowUp, ArrowDown } from "lucide-react";
import { fetchJson } from "../../lib/api.js";

// ─── Ticker search (top of Research) ──────────────────────────────────────────
export const SEARCH_TYPE_LABEL = { EQUITY:"Stock", ETF:"ETF", MUTUALFUND:"Fund", INDEX:"Index" };

export function TickerSearch({ holdings, onSelect }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const boxRef = React.useRef(null);
  const held = useMemo(() => new Set(holdings.map(h => h.ticker)), [holdings]);

  useEffect(() => {
    const term = q.trim();
    if (!term) { setResults([]); setLoading(false); setError(null); return; }
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(() => {
      fetchJson(`/api/search?q=${encodeURIComponent(term)}`)
        .then(d => { if (!cancelled) { setResults(d.results||[]); setHi(0); setError(null); setLoading(false); } })
        .catch(e => { if (!cancelled) { setError(e.message); setResults([]); setLoading(false); } });
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [q]);

  useEffect(() => {
    const onDown = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const choose = (r) => { onSelect(r.symbol, r.name); setOpen(false); setQ(""); setResults([]); };

  const onKeyDown = (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setHi(i => Math.min(i + 1, Math.max(results.length - 1, 0))); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setHi(i => Math.max(i - 1, 0)); }
    else if (e.key === "Enter") {
      if (results[hi]) choose(results[hi]);
      else if (/^[A-Za-z0-9.\-^=]{1,10}$/.test(q.trim())) choose({ symbol: q.trim().toUpperCase(), name: null });
    }
    else if (e.key === "Escape") { setOpen(false); e.currentTarget.blur(); }
  };

  const term = q.trim();
  return (
    <div ref={boxRef} style={{position:"relative",zIndex:30}}>
      <div className="card" style={{display:"flex",alignItems:"center",gap:10,padding:"11px 14px",borderRadius:10}}>
        <Search size={16} style={{color:"var(--text-4)",flexShrink:0}}/>
        <input value={q} onChange={e=>{setQ(e.target.value);setOpen(true);}} onFocus={()=>setOpen(true)} onKeyDown={onKeyDown}
          placeholder="Search any stock or ETF by ticker or company name…" aria-label="Search stocks"
          style={{flex:1,minWidth:0,background:"transparent",border:"none",outline:"none",boxShadow:"none",fontSize:14,color:"var(--text-1)",padding:0}}/>
        {loading && <Loader2 size={14} style={{color:"var(--text-4)",animation:"spin 1s linear infinite",flexShrink:0}}/>}
        {q && !loading && (
          <button onClick={()=>{setQ("");setResults([]);}} className="btn-ghost btn" style={{padding:4,borderRadius:6}} aria-label="Clear search">
            <X size={14}/>
          </button>
        )}
      </div>
      {open && term && (
        <div className="card" style={{position:"absolute",top:"calc(100% + 6px)",left:0,right:0,borderRadius:10,padding:6,
          maxHeight:380,overflowY:"auto",boxShadow:"0 12px 40px var(--shadow)",background:"var(--bg-card)"}}>
          {error ? (
            <div style={{padding:"12px 10px",fontSize:12,color:"var(--down)"}}>Search failed: {error}</div>
          ) : results.length === 0 ? (
            <div style={{padding:"12px 10px",fontSize:12,color:"var(--text-4)"}}>
              {loading ? "Searching…" : `No matches for “${term}”`}
            </div>
          ) : results.map((r, i) => (
            <div key={r.symbol}
              onMouseDown={(e)=>{e.preventDefault();choose(r);}}
              onMouseEnter={()=>setHi(i)}
              style={{display:"flex",alignItems:"center",gap:12,padding:"9px 10px",borderRadius:6,cursor:"pointer",
                background:i===hi?"var(--accent-dim)":"transparent"}}>
              <span className="mono" style={{fontSize:13,fontWeight:600,color:"var(--text-1)",minWidth:72}}>{r.symbol}</span>
              <span style={{flex:1,minWidth:0,fontSize:12,color:"var(--text-2)",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{r.name}</span>
              {held.has(r.symbol) && (
                <span style={{fontSize:10,padding:"1px 7px",borderRadius:10,flexShrink:0,
                  background:"var(--accent-dim)",border:"1px solid var(--accent-bd)",color:"var(--accent)"}}>In holdings</span>
              )}
              <span style={{fontSize:10,color:"var(--text-4)",textTransform:"uppercase",letterSpacing:"0.08em",flexShrink:0}}>
                {[SEARCH_TYPE_LABEL[r.type]||r.type, r.exchange].filter(Boolean).join(" · ")}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
