import { ResponsiveContainer, Area, AreaChart } from "recharts";
import { TrendingUp, TrendingDown, AlertCircle, Activity, Flame, Newspaper } from "lucide-react";
import { fmt, fmtBigNum, fmtNum, fmtRelativeTime } from "../../lib/format.js";

// ─── Market Pulse (indices hero strip) ────────────────────────────────────────
export function MarketPulse({ indices, error, onTileClick }) {
  if (error && !indices?.length) return <SectionError label="Market Snapshot" message={error}/>;
  if (!indices) return <IndicesSkeleton/>;
  return (
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit, minmax(200px, 1fr))",gap:12}}>
      {indices.map(idx => <IndexTile key={idx.symbol} idx={idx} onClick={onTileClick}/>)}
    </div>
  );
}

export function IndexTile({ idx, onClick }) {
  const isVix = idx.symbol === "^VIX";
  const positive = isVix ? (idx.changePct||0) < 0 : (idx.changePct||0) >= 0;
  const hex = positive ? "var(--chart-up, #7fb069)" : "var(--chart-down, #d16666)";
  const META = {
    "^GSPC":   { name: "S&P 500",      label: "Index",      clickable: false },
    "BTC-USD": { name: "Bitcoin",      label: "Crypto",     clickable: true  },
    "^IXIC":   { name: "Nasdaq",       label: "Index",      clickable: false },
    "GC=F":    { name: "Gold Futures", label: "Commodity",  clickable: false },
    "^VIX":    { name: "Volatility",   label: "VIX",        clickable: false },
  };
  const meta = META[idx.symbol] || { name: idx.shortName, label: "Asset", clickable: false };
  const priceDigits = idx.price >= 1000 ? 2 : idx.price >= 10 ? 2 : 2;

  return (
    <div className="card"
      onClick={meta.clickable && onClick ? () => onClick(idx.symbol, meta.name) : undefined}
      style={{
        padding:14,borderRadius:10,
        cursor: meta.clickable && onClick ? "pointer" : "default",
        transition: "border-color 0.15s ease, transform 0.15s ease",
      }}
      onMouseEnter={meta.clickable ? (e)=>{e.currentTarget.style.borderColor="var(--accent-bd)";} : undefined}
      onMouseLeave={meta.clickable ? (e)=>{e.currentTarget.style.borderColor="var(--bd-card)";} : undefined}>
      <div style={{display:"flex",alignItems:"flex-start",justifyContent:"space-between",gap:8}}>
        <div style={{minWidth:0}}>
          <div style={{display:"flex",alignItems:"center",gap:6,marginBottom:2}}>
            <span style={{fontSize:9,padding:"2px 6px",borderRadius:4,letterSpacing:"0.1em",textTransform:"uppercase",
              background:"var(--accent-dim)",border:"1px solid var(--accent-bd)",color:"var(--accent)",fontWeight:600}}>
              {meta.label}
            </span>
          </div>
          <div style={{fontSize:11,color:"var(--text-3)",textTransform:"uppercase",letterSpacing:"0.12em"}}>{meta.name}</div>
          <div className="serif num" style={{fontSize:22,fontWeight:500,color:"var(--text-1)",marginTop:4,lineHeight:1}}>
            {idx.price != null ? (idx.symbol === "BTC-USD" ? fmt(idx.price, {maximumFractionDigits:0}) : fmtNum(idx.price, priceDigits)) : "—"}
          </div>
        </div>
        <div className={positive ? "up-bg" : "down-bg"}
          style={{padding:"3px 8px",borderRadius:20,fontSize:11,fontFamily:"JetBrains Mono",
            color:positive ? "var(--up)" : "var(--down)",whiteSpace:"nowrap"}}>
          {(idx.changePct||0) >= 0 ? "+" : ""}{(idx.changePct||0).toFixed(2)}%
        </div>
      </div>
      {idx.sparkline?.length > 1 && (
        <div style={{height:36,marginTop:10,marginLeft:-4,marginRight:-4}}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={idx.sparkline}>
              <defs>
                <linearGradient id={`idx-${idx.symbol.replace(/[^\w]/g,"")}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={hex} stopOpacity={0.45}/>
                  <stop offset="100%" stopColor={hex} stopOpacity={0}/>
                </linearGradient>
              </defs>
              <Area type="monotone" dataKey="close" stroke={hex} strokeWidth={1.5}
                fill={`url(#idx-${idx.symbol.replace(/[^\w]/g,"")})`} dot={false}/>
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
      <div className="mono" style={{fontSize:11,color:"var(--text-3)",marginTop:6}}>
        {(idx.change||0) >= 0 ? "+" : ""}{fmtNum(idx.change||0, 2)}
      </div>
    </div>
  );
}

// ─── Sector Heatmap ───────────────────────────────────────────────────────────
export function SectorHeatmap({ sectors, error, onSectorClick }) {
  if (error && !sectors?.length) return <SectionError label="Sector Performance" message={error}/>;
  if (!sectors) return (
    <div className="card" style={{padding:20,borderRadius:10}}>
      <div style={{fontSize:11,textTransform:"uppercase",letterSpacing:"0.2em",color:"var(--text-4)",marginBottom:12}}>
        Sector Performance · Today
      </div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit, minmax(100px, 1fr))",gap:4}}>
        {Array.from({length:11}).map((_,i) => <div key={i} className="skeleton" style={{height:70,borderRadius:6}}/>)}
      </div>
    </div>
  );

  const bg = (pct) => {
    if (pct == null) return "var(--bg-input)";
    const intensity = Math.min(Math.abs(pct) / 3, 1);
    const alpha = 0.08 + intensity * 0.35;
    return pct >= 0 ? `rgba(127, 176, 105, ${alpha})` : `rgba(209, 102, 102, ${alpha})`;
  };

  return (
    <div className="card" style={{padding:20,borderRadius:10}}>
      <div style={{fontSize:11,textTransform:"uppercase",letterSpacing:"0.2em",color:"var(--text-4)",marginBottom:12,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
        <span>Sector Performance · Today</span>
        <span style={{fontSize:10,color:"var(--text-4)",textTransform:"none",letterSpacing:"0.05em",fontStyle:"italic"}}>
          Click any sector for top companies
        </span>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit, minmax(100px, 1fr))",gap:4}}>
        {sectors.map(s => (
          <div key={s.symbol}
            onClick={onSectorClick ? () => onSectorClick(s) : undefined}
            style={{
              padding:"12px 10px",borderRadius:6,textAlign:"center",
              background:bg(s.changePct),
              border:"1px solid var(--bd-card)",
              cursor:onSectorClick ? "pointer" : "default",
              transition:"transform 0.15s ease, border-color 0.15s ease",
            }}
            onMouseEnter={onSectorClick ? (e) => {
              e.currentTarget.style.transform = "translateY(-1px)";
              e.currentTarget.style.borderColor = "var(--accent-bd)";
            } : undefined}
            onMouseLeave={onSectorClick ? (e) => {
              e.currentTarget.style.transform = "translateY(0)";
              e.currentTarget.style.borderColor = "var(--bd-card)";
            } : undefined}>
            <div className="mono" style={{fontSize:12,fontWeight:600,color:"var(--text-1)"}}>{s.symbol}</div>
            <div style={{fontSize:10,color:"var(--text-3)",marginTop:3,textTransform:"uppercase",letterSpacing:"0.08em",lineHeight:1.2}}>
              {s.name}
            </div>
            <div className="mono" style={{fontSize:12,marginTop:8,fontWeight:600,
              color:(s.changePct||0) >= 0 ? "var(--up)" : "var(--down)"}}>
              {(s.changePct||0) >= 0 ? "+" : ""}{(s.changePct||0).toFixed(2)}%
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Movers (Gainers / Losers / Most Active) ──────────────────────────────────
export function Movers({ movers, activeTab, setActiveTab, error, onTickerClick }) {
  if (error && !movers) return <SectionError label="Today's Movers" message={error}/>;

  const tabs = [
    { id:"gainers",    label:"Gainers",     color:"var(--up)",    icon:TrendingUp },
    { id:"losers",     label:"Losers",      color:"var(--down)",  icon:TrendingDown },
    { id:"mostActive", label:"Most Active", color:"var(--accent)",icon:Activity },
  ];

  return (
    <div className="card" style={{padding:20,borderRadius:10}}>
      <div style={{fontSize:11,textTransform:"uppercase",letterSpacing:"0.2em",color:"var(--text-4)",marginBottom:12}}>
        Today's Movers
      </div>
      <div style={{display:"flex",gap:2,marginBottom:12,borderBottom:"1px solid var(--bd-card)"}}>
        {tabs.map(t => {
          const active = activeTab === t.id;
          const Icon = t.icon;
          return (
            <button key={t.id} onClick={() => setActiveTab(t.id)}
              className={`tab-btn ${active ? "active" : ""}`}
              style={{padding:"8px 12px",fontSize:12,display:"flex",alignItems:"center",gap:6}}>
              <Icon size={12}/>{t.label}
            </button>
          );
        })}
      </div>
      {!movers ? (
        <div style={{display:"flex",flexDirection:"column",gap:4}}>
          {Array.from({length:6}).map((_,i) => <div key={i} className="skeleton" style={{height:44,borderRadius:4}}/>)}
        </div>
      ) : (movers[activeTab]||[]).length === 0 ? (
        <div style={{padding:"32px 0",textAlign:"center",color:"var(--text-4)",fontSize:12}}>No data available</div>
      ) : (
        <div style={{display:"flex",flexDirection:"column"}}>
          {(movers[activeTab]||[]).map(m => (
            <MoverRow key={m.symbol} m={m} showVolume={activeTab === "mostActive"}
              onTickerClick={onTickerClick}/>
          ))}
        </div>
      )}
    </div>
  );
}

export function MoverRow({ m, showVolume, onTickerClick }) {
  const clickable = !!onTickerClick;
  return (
    <div
      onClick={clickable ? () => onTickerClick(m.symbol, m.shortName) : undefined}
      style={{
        display:"flex",alignItems:"center",justifyContent:"space-between",
        padding:"10px 8px",borderTop:"1px solid var(--bd-row)",gap:8,
        cursor:clickable ? "pointer" : "default",borderRadius:4,
        transition:"background 0.12s ease",
      }}
      onMouseEnter={clickable ? (e) => { e.currentTarget.style.background = "var(--accent-dim)"; } : undefined}
      onMouseLeave={clickable ? (e) => { e.currentTarget.style.background = "transparent"; } : undefined}>
      <div style={{minWidth:0,flex:1}}>
        <div className="mono" style={{fontSize:13,fontWeight:600,color:"var(--text-1)"}}>{m.symbol}</div>
        <div style={{fontSize:11,color:"var(--text-3)",maxWidth:160,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",marginTop:1}}>
          {m.shortName}
        </div>
      </div>
      <div style={{display:"flex",alignItems:"center",gap:10,flexShrink:0}}>
        <div style={{textAlign:"right"}}>
          <div className="mono" style={{fontSize:12,color:"var(--text-1)"}}>{m.price ? fmt(m.price) : "—"}</div>
          <div className="mono" style={{fontSize:11,color:(m.changePct||0) >= 0 ? "var(--up)" : "var(--down)"}}>
            {(m.changePct||0) >= 0 ? "↑" : "↓"} {Math.abs(m.changePct||0).toFixed(2)}%
          </div>
        </div>
        {showVolume && (
          <div style={{textAlign:"right",minWidth:50}}>
            <div style={{fontSize:9,color:"var(--text-4)",textTransform:"uppercase",letterSpacing:"0.1em"}}>Vol</div>
            <div className="mono" style={{fontSize:11,color:"var(--text-3)"}}>{fmtBigNum(m.volume)}</div>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Trending ─────────────────────────────────────────────────────────────────
export function Trending({ trending, error, onTickerClick }) {
  if (error && !trending?.length) return <SectionError label="Trending" message={error}/>;
  return (
    <div className="card" style={{padding:20,borderRadius:10}}>
      <div style={{fontSize:11,textTransform:"uppercase",letterSpacing:"0.2em",color:"var(--text-4)",marginBottom:12,display:"flex",alignItems:"center",gap:6}}>
        <Flame size={13}/> Trending on Yahoo · Today
      </div>
      {!trending ? (
        <div style={{display:"flex",flexDirection:"column",gap:4}}>
          {Array.from({length:6}).map((_,i) => <div key={i} className="skeleton" style={{height:44,borderRadius:4}}/>)}
        </div>
      ) : trending.length === 0 ? (
        <div style={{padding:"32px 0",textAlign:"center",color:"var(--text-4)",fontSize:12}}>No data available</div>
      ) : (
        <div style={{display:"flex",flexDirection:"column"}}>
          {trending.map(t => (
            <MoverRow key={t.symbol} m={t} onTickerClick={onTickerClick}/>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── News Feed ────────────────────────────────────────────────────────────────
export function NewsFeed({ news, error }) {
  if (error && !news?.length) return <SectionError label="News" message={error}/>;
  return (
    <div className="card" style={{padding:20,borderRadius:10}}>
      <div style={{fontSize:11,textTransform:"uppercase",letterSpacing:"0.2em",color:"var(--text-4)",marginBottom:16,display:"flex",alignItems:"center",gap:6}}>
        <Newspaper size={13}/> News · Your Holdings
      </div>
      {!news ? (
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill, minmax(320px, 1fr))",gap:12}}>
          {Array.from({length:6}).map((_,i) => <div key={i} className="skeleton" style={{height:96,borderRadius:8}}/>)}
        </div>
      ) : news.length === 0 ? (
        <div style={{padding:"32px 0",textAlign:"center",color:"var(--text-4)",fontSize:12}}>
          No news yet. Add holdings to see relevant headlines here.
        </div>
      ) : (
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill, minmax(320px, 1fr))",gap:12}}>
          {news.map(n => (
            <a key={n.uuid} href={n.link} target="_blank" rel="noopener noreferrer"
              style={{textDecoration:"none",padding:12,borderRadius:8,
                border:"1px solid var(--bd-card)",background:"var(--bg-input)",
                display:"flex",gap:12,transition:"border-color 0.15s ease, background 0.15s ease",
                cursor:"pointer"}}
              onMouseEnter={e => {e.currentTarget.style.borderColor = "var(--accent-bd)";}}
              onMouseLeave={e => {e.currentTarget.style.borderColor = "var(--bd-card)";}}>
              {n.thumbnail ? (
                <img src={n.thumbnail} alt="" loading="lazy"
                  style={{width:64,height:64,borderRadius:6,objectFit:"cover",flexShrink:0,background:"var(--bg-card)"}}/>
              ) : (
                <div style={{width:64,height:64,borderRadius:6,flexShrink:0,background:"var(--accent-dim)",display:"flex",alignItems:"center",justifyContent:"center"}}>
                  <Newspaper size={20} style={{color:"var(--accent)"}}/>
                </div>
              )}
              <div style={{flex:1,minWidth:0,display:"flex",flexDirection:"column",justifyContent:"space-between"}}>
                <div style={{fontSize:12,lineHeight:1.4,color:"var(--text-1)",fontWeight:500,
                  display:"-webkit-box",WebkitLineClamp:3,WebkitBoxOrient:"vertical",overflow:"hidden"}}>
                  {n.title}
                </div>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginTop:6,gap:8}}>
                  <span style={{fontSize:10,color:"var(--text-4)",textTransform:"uppercase",letterSpacing:"0.1em",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",flex:1}}>
                    {n.publisher}
                  </span>
                  <span className="mono" style={{fontSize:10,color:"var(--accent)",flexShrink:0}}>
                    {n.ticker} · {fmtRelativeTime(n.publishedAt)}
                  </span>
                </div>
              </div>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Shared loaders / errors ──────────────────────────────────────────────────
export function IndicesSkeleton() {
  return (
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit, minmax(200px, 1fr))",gap:12}}>
      {Array.from({length:5}).map((_,i) => (
        <div key={i} className="card" style={{padding:14,borderRadius:10}}>
          <div className="skeleton" style={{height:12,width:"50%",borderRadius:4}}/>
          <div className="skeleton" style={{height:22,width:"70%",marginTop:8,borderRadius:4}}/>
          <div className="skeleton" style={{height:36,marginTop:10,borderRadius:4}}/>
        </div>
      ))}
    </div>
  );
}

export function SectionError({ label, message }) {
  return (
    <div className="card" style={{padding:20,borderRadius:10}}>
      <div style={{fontSize:11,textTransform:"uppercase",letterSpacing:"0.2em",color:"var(--text-4)",marginBottom:8}}>{label}</div>
      <div style={{fontSize:12,color:"var(--down)",display:"flex",alignItems:"center",gap:6}}>
        <AlertCircle size={13}/> {message || "Failed to load"}
      </div>
    </div>
  );
}
