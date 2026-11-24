import { useState, useEffect, useMemo, useRef } from "react";
import { RefreshCw, Download, Upload, Briefcase, BarChart3, Loader2, AlertCircle, Check, Sun, Moon, ArrowUp, ArrowDown, Activity } from "lucide-react";
import { AnalyticsView } from "./components/AnalyticsView.jsx";
import { HoldingModal } from "./components/HoldingModal.jsx";
import { ImportModal } from "./components/ImportModal.jsx";
import { HoldingsView } from "./components/HoldingsView.jsx";
import { MarketView } from "./components/market/MarketView.jsx";
import { StatCard } from "./components/ui.jsx";
import { fetchProfiles, fetchQuotes } from "./lib/api.js";
import { fmt, fmtPct, getStaleLabel, isMarketOpen } from "./lib/format.js";
import { durableHoldings, fetchHoldingsFile, loadState, saveHoldingsFile, saveState } from "./lib/storage.js";

// ══════════════════════════════════════════════════════════════════════════════
// APP
// ══════════════════════════════════════════════════════════════════════════════
export default function App() {
  const [theme, setTheme]     = useState(() => localStorage.getItem("ledger-theme")||"dark");
  const [holdings, setHoldings] = useState([]);
  const [loaded, setLoaded]   = useState(false);
  const [view, setView]       = useState("holdings");
  const [selected, setSelected] = useState(null);
  const [sortKey, setSortKey] = useState("value");
  const [sortDir, setSortDir] = useState("desc");
  const [filter, setFilter]   = useState("");
  const [modal, setModal]     = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [lastRefreshedAt, setLastRefreshedAt] = useState(null);
  const [tick, setTick]       = useState(0); // drives stale label re-render
  const [toast, setToast]     = useState(null);
  const [toastExiting, setToastExiting] = useState(false);
  const [excludedIds, setExcludedIds] = useState(new Set());
  // "all" or an account name; remembered per browser
  const [accountFilter, setAccountFilter] = useState(() => localStorage.getItem("ledger-account") || "all");
  // Compute fresh on every render (cheap) instead of memoizing once at mount, so the
  // indicator flips to "open"/"closed" in real time as the market session starts and
  // ends. The 30s `tick` interval below ensures a re-render even if nothing else changes.
  const marketOpen = isMarketOpen();

  useEffect(() => {
    localStorage.setItem("ledger-theme", theme);
  }, [theme]);

  // File sync: whether to write holdings back to data/holdings.json, the file's
  // mtime when we last read/wrote it, and the last durable state we synced.
  const [fileSync, setFileSync] = useState(false);
  const fileMtime = useRef(null);
  const syncedKey = useRef(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const saved = loadState();
      // Last-known prices in this browser, keyed by ticker
      const priceCache = Object.fromEntries((saved?.holdings||[]).map(h=>[h.ticker,{price:h.price,dayChangePct:h.dayChangePct??null,lastUpdated:h.lastUpdated}]));
      let file = null, fileError = null;
      try { file = await fetchHoldingsFile(); } catch(e) { fileError = e; console.warn("holdings file unavailable:", e.message); }
      if (cancelled) return;
      let list;
      if (file) {
        list = file.holdings.map(h=>({price:0,dayChangePct:null,...(priceCache[h.ticker]||{}),...h}));
        fileMtime.current = file.mtime;
        syncedKey.current = JSON.stringify(durableHoldings(list));
      } else {
        // No file yet (it will be created from this data) or server unreachable
        list = saved?.holdings || [];
      }
      setHoldings(list);
      setFileSync(!fileError);
      setLastRefreshedAt(saved?.lastRefreshedAt||null);
      setExcludedIds(new Set(saved?.excludedIds||[]));
      setLoaded(true);
      if (fileError) { setToastExiting(false); setToast({type:"err",msg:"Couldn't load holdings.json — is the server running?"}); }
      // Fetch prices for holdings this browser hasn't priced yet (e.g. added to the file)
      const unpriced = [...new Set(list.filter(h=>!h.price).map(h=>h.ticker))];
      if (unpriced.length) {
        try {
          const q = await fetchQuotes(unpriced);
          if (cancelled) return;
          const stamp = new Date().toISOString().slice(0,10);
          setHoldings(p=>p.map(h=>q[h.ticker]&&!h.price?{...h,price:q[h.ticker].price??0,dayChangePct:q[h.ticker].dayChangePct??null,name:h.name||q[h.ticker].name,lastUpdated:stamp}:h));
        } catch(e) { console.warn(e); }
      }
      if (!cancelled) fillProfiles(list.filter(h=>!h.sector).map(h=>h.ticker));
    })();
    return () => { cancelled = true; };
  }, []);

  // Write durable holding changes back to data/holdings.json
  useEffect(() => {
    if (!loaded || !fileSync) return;
    const durable = durableHoldings(holdings);
    const key = JSON.stringify(durable);
    if (key === syncedKey.current) return;
    const t = setTimeout(async () => {
      try {
        const r = await saveHoldingsFile(durable, fileMtime.current);
        fileMtime.current = r.mtime; syncedKey.current = key;
      } catch(e) {
        console.error("holdings save failed:", e.message);
        if (e.status === 409) setFileSync(false); // stop writing; file was changed elsewhere
        setToastExiting(false); setToast({type:"err",msg:e.status===409?"holdings.json changed on disk — reload to see it (this change wasn't saved)":`Couldn't save holdings.json: ${e.message}`});
      }
    }, 400);
    return () => clearTimeout(t);
  }, [holdings, loaded, fileSync]);

  // Keep stale label ticking every 30s
  useEffect(() => {
    const t = setInterval(() => setTick(n=>n+1), 30000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => { if(loaded) saveState({holdings,lastRefreshedAt,excludedIds:[...excludedIds]}); }, [holdings,lastRefreshedAt,excludedIds,loaded]);
  useEffect(() => {
    if(!toast || toastExiting) return;
    const exitAt = setTimeout(() => setToastExiting(true), 2600);
    const clearAt = setTimeout(() => { setToast(null); setToastExiting(false); }, 3000);
    return () => { clearTimeout(exitAt); clearTimeout(clearAt); };
  },[toast?.msg, toast?.type]);

  const enriched = useMemo(()=>holdings.map(h=>{
    const value=h.shares*h.price, costTotal=h.shares*h.costBasis;
    const gain=value-costTotal;
    return {...h,value,costTotal,gain,gainPct:costTotal>0?(gain/costTotal)*100:0};
  }),[holdings]);

  // Accounts present in the holdings, and the holdings in the selected account
  const accounts = useMemo(()=>[...new Set(holdings.map(h=>h.account).filter(Boolean))].sort(),[holdings]);
  const currentAccount = accountFilter!=="all" && accounts.includes(accountFilter) ? accountFilter : "all";
  useEffect(()=>{ localStorage.setItem("ledger-account", accountFilter); },[accountFilter]);
  const scoped = useMemo(()=>
    currentAccount==="all" ? enriched : enriched.filter(h=>h.account===currentAccount),
    [enriched,currentAccount]);

  // Active = scoped minus manually excluded holdings
  const activeEnriched = useMemo(()=>
    scoped.filter(h=>!excludedIds.has(h.id)),
    [scoped,excludedIds]);

  const handleToggleExclude = (id) => {
    setExcludedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const totals = useMemo(()=>{
    const value=activeEnriched.reduce((s,h)=>s+h.value,0);
    const cost=activeEnriched.reduce((s,h)=>s+h.costTotal,0);
    const gain=value-cost;
    const dayChange=activeEnriched.reduce((s,h)=>s+(h.dayChangePct!=null?(h.value*h.dayChangePct)/100:0),0);
    return {value,cost,gain,gainPct:cost>0?(gain/cost)*100:0,dayChange};
  },[activeEnriched]);

  // Text filter only — sorting is handled inside HoldingsView where period data lives
  const filtered = useMemo(()=>{
    const q=filter.toLowerCase();
    return q
      ? scoped.filter(h=>h.ticker.toLowerCase().includes(q)||(h.name&&h.name.toLowerCase().includes(q)))
      : scoped;
  },[scoped,filter]);

  const sectorData = useMemo(()=>{
    const map={};
    activeEnriched.forEach(h=>{map[h.sector||"Other"]=(map[h.sector||"Other"]||0)+h.value;});
    return Object.entries(map).map(([name,value])=>({name,value})).sort((a,b)=>b.value-a.value);
  },[activeEnriched]);

  const gainLossData = useMemo(()=>
    [...activeEnriched].sort((a,b)=>b.gainPct-a.gainPct)
      .map(h=>({name:h.ticker,gainPct:h.gainPct,gain:h.gain}))
  ,[activeEnriched]);

  const toggleSort = (k) => {
    if(sortKey===k) setSortDir(sortDir==="asc"?"desc":"asc");
    else { setSortKey(k); setSortDir("desc"); }
  };

  const handleSave = async (h) => {
    if(h.id){ setHoldings(p=>p.map(x=>x.id===h.id?h:x)); setToastExiting(false); setToast({type:"ok",msg:`Updated ${h.ticker}`}); setModal(null); return; }
    const newH={...h,id:`h-${Date.now()}`};
    fillProfiles([h.ticker]);
    setHoldings(p=>[...p,newH]); setToastExiting(false); setToast({type:"ok",msg:`Added ${h.ticker}…`}); setModal(null);
    try {
      const quotes=await fetchQuotes([h.ticker]); const q=quotes[h.ticker];
      if(q) setHoldings(p=>p.map(x=>x.id===newH.id?{...x,price:q.price||x.price,dayChangePct:q.dayChangePct??null,name:x.name||q.name,lastUpdated:new Date().toISOString().slice(0,10)}:x));
    } catch(e){console.warn(e);}
  };

  // Apply purchase-date edits made from the Analytics value chart.
  const handleUpdatePurchaseDates = (changes) => {
    if (!changes?.length) return;
    setHoldings(p => p.map(h => {
      const mine = changes.filter(c => c.ticker === h.ticker);
      if (!mine.length) return h;
      const next = { ...h, adds: [...(h.adds || [])] };
      for (const c of mine) {
        if (c.initial) { next.purchaseDate = c.newDate || null; continue; }
        const idx = next.adds.findIndex(a => String(a.date).slice(0,10) === c.oldDate && Number(a.shares) === c.shares);
        if (idx !== -1 && c.newDate) next.adds[idx] = { ...next.adds[idx], date: c.newDate };
      }
      return next;
    }));
    setToastExiting(false); setToast({type:"ok",msg:`Updated ${changes.length} purchase date${changes.length>1?"s":""}`});
  };

  const handleDelete = (id) => {
    const h=holdings.find(x=>x.id===id);
    setHoldings(p=>p.filter(x=>x.id!==id));
    if(selected?.id===id) setSelected(null);
    setToastExiting(false); setToast({type:"ok",msg:`Removed ${h?.ticker}`});
  };

  const handleRefresh = async () => {
    if(refreshing) return;
    setRefreshing(true);
    try {
      const all=[...new Set(holdings.map(h=>h.ticker))];
      if(!all.length){setRefreshing(false);return;}
      const prices=await fetchQuotes(all);
      const stamp=new Date().toISOString().slice(0,10);
      setHoldings(p=>p.map(h=>{const q=prices[h.ticker];return q?{...h,price:q.price??h.price,dayChangePct:q.dayChangePct??h.dayChangePct,name:h.name||q.name,lastUpdated:stamp}:h;}));
      const n=Object.keys(prices).length;
      setLastRefreshedAt(Date.now());
      setToastExiting(false); setToast({type:"ok",msg:`Prices updated (${n}/${all.length})`});
    } catch(e){ setToastExiting(false); setToast({type:"err",msg:`Refresh failed: ${e.message}`}); }
    finally { setRefreshing(false); }
  };

  const handleExport = () => {
    const hdr=["Ticker","Name","Sector","Shares","Cost Basis","Cost Total","Price","Value","Gain $","Gain %"];
    const rows=enriched.map(h=>[h.ticker,h.name||"",h.sector||"",h.shares,h.costBasis,h.costTotal.toFixed(2),h.price,h.value.toFixed(2),h.gain.toFixed(2),h.gainPct.toFixed(2)]);
    const csv=[hdr,...rows].map(r=>r.join(",")).join("\n");
    const url=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));
    const a=document.createElement("a"); a.href=url; a.download=`portfolio-${new Date().toISOString().slice(0,10)}.csv`; a.click(); URL.revokeObjectURL(url);
    setToastExiting(false); setToast({type:"ok",msg:"CSV exported"});
  };

  const handleExportForMoneyQuest = () => {
    const snapshot = {
      _format: "money-quest-portfolio-v1",
      exportedAt: new Date().toISOString(),
      account: {
        name: "ML Brokerage",
        type: "brokerage",
      },
      summary: {
        totalValue: parseFloat(totals.value.toFixed(2)),
        totalCost:  parseFloat(totals.cost.toFixed(2)),
        totalGain:  parseFloat(totals.gain.toFixed(2)),
        gainPct:    parseFloat(totals.gainPct.toFixed(2)),
        cash:       0,
        totalWithCash: parseFloat(totals.value.toFixed(2)),
      },
      holdings: enriched.map(h => ({
        ticker:    h.ticker,
        name:      h.name || "",
        sector:    h.sector || "",
        shares:    h.shares,
        costBasis: h.costBasis,
        costTotal: parseFloat(h.costTotal.toFixed(2)),
        price:     h.price,
        value:     parseFloat(h.value.toFixed(2)),
        gain:      parseFloat(h.gain.toFixed(2)),
        gainPct:   parseFloat(h.gainPct.toFixed(2)),
      })),
    };
    const json = JSON.stringify(snapshot, null, 2);
    const url = URL.createObjectURL(new Blob([json], {type:"application/json"}));
    const a = document.createElement("a");
    a.href = url;
    a.download = `money-quest-portfolio-${new Date().toISOString().slice(0,10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setToastExiting(false); setToast({type:"ok", msg:"Exported for CFO Dashboard ✓"});
  };

  // Fill in sector (and name, if missing) from Yahoo for the given tickers
  async function fillProfiles(tickers) {
    const want=[...new Set(tickers)];
    if(!want.length) return;
    try {
      const prof=await fetchProfiles(want);
      setHoldings(p=>p.map(h=>{
        const pr=prof[h.ticker];
        if(!pr||h.sector) return h;
        return {...h,sector:pr.sector||h.sector,name:h.name||pr.name||undefined};
      }));
    } catch(e){ console.warn("profile lookup failed:", e.message); }
  }

  const handleImport = async ({holdings:next,changes,accounts:imported}) => {
    setHoldings(next); setModal(null); setSelected(null);
    if(imported.length===1&&imported[0]) setAccountFilter(imported[0]);
    const parts=[changes.added.length&&`${changes.added.length} new`,changes.updated.length&&`${changes.updated.length} updated`,
      changes.removed.length&&`${changes.removed.length} removed`].filter(Boolean);
    setToastExiting(false); setToast({type:"ok",msg:`Imported ${imported.filter(Boolean).join(", ")||"positions"}${parts.length?` · ${parts.join(", ")}`:" · no changes"}`});
    // Live prices + names for new tickers, then sectors
    const added=[...new Set(changes.added)];
    if(added.length){
      try {
        const q=await fetchQuotes(added); const stamp=new Date().toISOString().slice(0,10);
        setHoldings(p=>p.map(h=>q[h.ticker]&&added.includes(h.ticker)?{...h,price:q[h.ticker].price??h.price,dayChangePct:q[h.ticker].dayChangePct??null,
          name:q[h.ticker].name||h.name,lastUpdated:stamp}:h));
      } catch(e){ console.warn(e); }
      fillProfiles(added);
    }
  };

  if(!loaded) return (
    <div style={{minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center",background:"#0d0c0a",color:"#8a8275"}}>
      <Loader2 className="animate-spin" size={24}/>
    </div>
  );

  const isDark = theme==="dark";

  return (
    <div data-theme={theme} style={{minHeight:"100vh",fontFamily:'"Inter Tight",-apple-system,sans-serif'}}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,300;9..144,400;9..144,500;9..144,600&family=Inter+Tight:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap');

        *, *::before, *::after { box-sizing: border-box; }

        [data-theme="dark"] {
          --bg-deep:        #0d0c0a;
          --bg-base:        #1a1816;
          --bg-card:        rgba(38,34,28,0.92);
          --bg-card-hover:  rgba(50,44,36,0.95);
          --bg-input:       rgba(15,13,11,0.8);
          --bd-card:        rgba(212,163,115,0.10);
          --bd-input:       rgba(212,163,115,0.18);
          --bd-focus:       rgba(212,163,115,0.45);
          --bd-row:         rgba(212,163,115,0.05);
          --text-1:         #ede7da;
          --text-2:         #c2baae;
          --text-3:         #8a8275;
          --text-4:         #6b6458;
          --accent:         #d4a373;
          --accent-dim:     rgba(212,163,115,0.12);
          --accent-bd:      rgba(212,163,115,0.28);
          --up:             #7fb069;
          --up-dim:         rgba(127,176,105,0.14);
          --up-bd:          rgba(127,176,105,0.32);
          --down:           #d16666;
          --down-dim:       rgba(209,102,102,0.14);
          --down-bd:        rgba(209,102,102,0.32);
          --chart-grid:     rgba(212,163,115,0.07);
          --chart-axis:     #6b6458;
          --shadow:         rgba(0,0,0,0.4);
          --grain-opacity:  0.04;
        }
        [data-theme="light"] {
          --bg-deep:        #ede7da;
          --bg-base:        #f7f2e9;
          --bg-card:        rgba(255,253,248,0.97);
          --bg-card-hover:  rgba(255,255,252,1);
          --bg-input:       rgba(255,252,247,0.95);
          --bd-card:        rgba(140,100,55,0.14);
          --bd-input:       rgba(140,100,55,0.22);
          --bd-focus:       rgba(140,100,55,0.50);
          --bd-row:         rgba(140,100,55,0.07);
          --text-1:         #1c1508;
          --text-2:         #3a2e1a;
          --text-3:         #7a6a52;
          --text-4:         #a08c72;
          --accent:         #8b5e2a;
          --accent-dim:     rgba(139,94,42,0.10);
          --accent-bd:      rgba(139,94,42,0.28);
          --up:             #2e7022;
          --up-dim:         rgba(46,112,34,0.10);
          --up-bd:          rgba(46,112,34,0.28);
          --down:           #b03030;
          --down-dim:       rgba(176,48,48,0.10);
          --down-bd:        rgba(176,48,48,0.28);
          --chart-grid:     rgba(140,100,55,0.12);
          --chart-axis:     #a08c72;
          --shadow:         rgba(0,0,0,0.10);
          --grain-opacity:  0.025;
        }

        [data-theme] {
          background: var(--bg-deep);
          color: var(--text-1);
          transition: background 0.25s ease, color 0.15s ease;
        }

        .card {
          background: var(--bg-card);
          border: 1px solid var(--bd-card);
          backdrop-filter: blur(10px);
          transition: background 0.25s ease, border-color 0.25s ease;
        }
        .card-hover:hover { background: var(--bg-card-hover); border-color: var(--accent-bd); }
        .serif { font-family:'Fraunces',Georgia,serif; }
        .mono  { font-family:'JetBrains Mono','SF Mono',Consolas,monospace; font-variant-numeric:tabular-nums; }
        .num   { font-variant-numeric:tabular-nums; }
        .text-1{ color:var(--text-1); } .text-2{ color:var(--text-2); }
        .text-3{ color:var(--text-3); } .text-4{ color:var(--text-4); }
        .accent{ color:var(--accent); } .up{ color:var(--up); } .down{ color:var(--down); }
        .up-bg { background:var(--up-dim); border:1px solid var(--up-bd); }
        .down-bg{background:var(--down-dim);border:1px solid var(--down-bd);}
        .accent-bg{background:var(--accent-dim);border:1px solid var(--accent-bd);}
        .divider{ border-color:var(--bd-card); }
        .row-divider{ border-top:1px solid var(--bd-row); }

        input,select,textarea {
          background:var(--bg-input); border:1px solid var(--bd-input);
          color:var(--text-1); border-radius:6px;
          transition: border-color 0.15s ease, background 0.2s ease;
        }
        input:focus,select:focus,textarea:focus { outline:none; border-color:var(--bd-focus); }
        input::placeholder { color:var(--text-4); }

        .btn {
          background:var(--accent-dim); border:1px solid var(--accent-bd);
          color:var(--accent); border-radius:6px; cursor:pointer;
          transition: background 0.15s ease, border-color 0.15s ease;
        }
        .btn:hover { background:rgba(212,163,115,0.2); }
        .btn-primary { background:var(--accent); color:var(--bg-base); border-color:var(--accent); }
        .btn-primary:hover { filter:brightness(0.9); }
        .btn-ghost { background:transparent; border-color:transparent; color:var(--text-3); }
        .btn-ghost:hover { background:var(--accent-dim); color:var(--accent); border-color:transparent; }
        .btn-danger { background:var(--down-dim); border-color:var(--down-bd); color:var(--down); }
        .btn-danger:hover { filter:brightness(0.9); }

        .tab-btn {
          border-bottom:2px solid transparent; color:var(--text-3);
          transition: color 0.15s ease, border-color 0.15s ease;
          cursor:pointer; background:transparent; border-left:0; border-right:0; border-top:0;
        }
        .tab-btn:hover { color:var(--text-2); }
        .tab-btn.active { color:var(--accent); border-bottom-color:var(--accent); font-weight:600; }

        .sort-th { cursor:pointer; user-select:none; }
        .sort-th:hover { color:var(--text-2); }

        tr.trow:hover td { background:var(--accent-dim); }
        tr.trow.selected td { background:rgba(212,163,115,0.07); }
        tr.trow.excluded td { opacity: 0.35; }
        tr.trow.excluded:hover td { background: transparent; opacity: 0.5; }

        .skeleton {
          background: linear-gradient(90deg, var(--bg-card) 25%, var(--bg-card-hover) 50%, var(--bg-card) 75%);
          background-size: 200% 100%;
          animation: shimmer 1.5s infinite;
          border-radius:4px;
        }
        @keyframes shimmer { 0%{background-position:200% 0} 100%{background-position:-200% 0} }

        .toast-enter {
          animation: toastIn 0.35s cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        .toast-exit {
          animation: toastOut 0.3s cubic-bezier(0.55, 0, 1, 0.45) forwards;
        }
        @keyframes toastIn {
          from { transform: translateX(calc(100% + 32px)); opacity: 0; }
          to   { transform: translateX(0);                 opacity: 1; }
        }
        @keyframes toastOut {
          from { transform: translateX(0);                 opacity: 1; }
          to   { transform: translateX(calc(100% + 32px)); opacity: 0; }
        }

        .grain {
          position:fixed; inset:0; pointer-events:none; z-index:0;
          background-image:url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.4'/%3E%3C/svg%3E");
          opacity: var(--grain-opacity);
        }
        .z1{ position:relative; z-index:1; }

        /* Recharts overrides */
        .recharts-tooltip-wrapper { z-index:10; }
        .recharts-cartesian-axis-tick-value { font-size:11px !important; }
      `}</style>

      <div className="grain"/>

      {/* ── HEADER ── */}
      <header className="z1 divider" style={{borderBottom:"1px solid var(--bd-card)"}}>
        <div style={{maxWidth:1400,margin:"0 auto",padding:"0 24px",height:64,display:"flex",alignItems:"center",justifyContent:"space-between"}}>
          <div style={{display:"flex",alignItems:"center",gap:12}}>
            <div className="accent-bg" style={{width:36,height:36,borderRadius:6,display:"flex",alignItems:"center",justifyContent:"center"}}>
              <Briefcase size={16} className="accent"/>
            </div>
            <div>
              <div className="serif" style={{fontSize:20,lineHeight:1,color:"var(--text-1)"}}>Ledger</div>
              <div style={{fontSize:11,textTransform:"uppercase",letterSpacing:"0.18em",color:"var(--text-4)",marginTop:2}}>
                {accounts.length>1 ? (
                  <select value={currentAccount} onChange={e=>setAccountFilter(e.target.value)}
                    style={{background:"transparent",border:"none",color:"inherit",font:"inherit",letterSpacing:"inherit",textTransform:"inherit",cursor:"pointer",padding:0}}>
                    <option value="all">All accounts</option>
                    {accounts.map(a=><option key={a} value={a}>{a}</option>)}
                  </select>
                ) : (accounts[0] || "Portfolio")}
              </div>
            </div>
          </div>

          <div style={{display:"flex",alignItems:"center",gap:8}}>
            {/* Market status */}
            <div style={{display:"flex",alignItems:"center",gap:6,padding:"4px 10px",borderRadius:20,
              background:marketOpen?"var(--up-dim)":"var(--accent-dim)",
              border:`1px solid ${marketOpen?"var(--up-bd)":"var(--accent-bd)"}`,
              fontSize:11,letterSpacing:"0.1em",textTransform:"uppercase",
              color:marketOpen?"var(--up)":"var(--text-3)"}}>
              <div style={{width:6,height:6,borderRadius:"50%",background:marketOpen?"var(--up)":"var(--text-4)",
                boxShadow:marketOpen?"0 0 0 3px var(--up-dim)":undefined,
                animation:marketOpen?"pulse 2s infinite":undefined}}/>
              {marketOpen?"Market open":"Market closed"}
            </div>
            <style>{`@keyframes pulse{0%,100%{opacity:1}50%{opacity:0.5}}`}</style>

            <div style={{display:"flex",flexDirection:"column",alignItems:"flex-end",gap:3}}>
              <button onClick={handleRefresh} disabled={refreshing}
                className="btn" style={{padding:"6px 12px",fontSize:12,display:"flex",alignItems:"center",gap:6,opacity:refreshing?0.6:1}}>
                <RefreshCw size={12} style={{animation:refreshing?"spin 1s linear infinite":undefined}}/>
                {refreshing?"Fetching…":"Refresh prices"}
              </button>
              <div style={{fontSize:10,color:"var(--text-4)",letterSpacing:"0.1em",paddingRight:2}}>
                {/* tick is referenced so this re-renders every 30s */}
                {tick>=0 && getStaleLabel(lastRefreshedAt)}
              </div>
            </div>
            <style>{`@keyframes spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}`}</style>

            <button onClick={handleExport} className="btn" style={{padding:"6px 12px",fontSize:12,display:"flex",alignItems:"center",gap:6}}>
              <Download size={12}/> Export CSV
            </button>

            <button onClick={handleExportForMoneyQuest} className="btn" style={{padding:"6px 12px",fontSize:12,display:"flex",alignItems:"center",gap:6,background:"linear-gradient(135deg,#6655ff,#aa44ff)",color:"#fff",border:"1px solid #aa44ff"}}>
              <Download size={12}/> Export for CFO Dashboard
            </button>

            <button onClick={()=>setTheme(isDark?"light":"dark")}
              className="btn" style={{padding:"6px 12px",fontSize:12,display:"flex",alignItems:"center",gap:6}}>
              {isDark?<Sun size={12}/>:<Moon size={12}/>}
              {isDark?"Light mode":"Dark mode"}
            </button>

            <button onClick={()=>setModal("import")} className="btn" style={{padding:"6px 12px",fontSize:12,display:"flex",alignItems:"center",gap:6}}>
              <Upload size={12}/> Import CSV
            </button>
          </div>
        </div>
      </header>


      {/* ── SUMMARY ── */}
      <section className="z1" style={{maxWidth:1400,margin:"0 auto",padding:"32px 24px 24px"}}>
        <div style={{display:"grid",gridTemplateColumns:"repeat(12,1fr)",gap:20}}>
          <div style={{gridColumn:"span 7"}}>
            <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:12}}>
              <div style={{fontSize:11,textTransform:"uppercase",letterSpacing:"0.22em",color:"var(--text-4)"}}>
                Total Account Value
              </div>
              {excludedIds.size>0&&(
                <span style={{fontSize:10,padding:"2px 8px",borderRadius:20,
                  background:"var(--down-dim)",border:"1px solid var(--down-bd)",
                  color:"var(--down)",fontFamily:"JetBrains Mono",letterSpacing:"0.05em"}}>
                  {excludedIds.size} holding{excludedIds.size>1?"s":""} excluded
                </span>
              )}
            </div>
            <div style={{display:"flex",alignItems:"baseline",gap:20,flexWrap:"wrap"}}>
              <div className="serif num" style={{fontSize:60,fontWeight:400,letterSpacing:"-0.025em",lineHeight:1,color:"var(--text-1)"}}>
                {fmt(totals.value)}
              </div>
              <div style={{display:"flex",flexDirection:"column",gap:6}}>
                <div style={{display:"flex",alignItems:"center",gap:8}}>
                  <span className={`mono ${totals.gain>=0?"up":"down"}`} style={{fontSize:15,fontWeight:500}}>
                    {totals.gain>=0?"+":""}{fmt(totals.gain)}
                  </span>
                  <span className={`mono ${totals.gain>=0?"up-bg":"down-bg"}`}
                    style={{fontSize:12,padding:"2px 8px",borderRadius:20}}>
                    {totals.gain>=0?<ArrowUp size={10} style={{display:"inline",marginRight:3}}/>:<ArrowDown size={10} style={{display:"inline",marginRight:3}}/>}
                    {fmtPct(totals.gainPct)}
                  </span>
                </div>
                <div style={{fontSize:11,textTransform:"uppercase",letterSpacing:"0.15em",color:"var(--text-4)"}}>
                  unrealized · all time
                </div>
                <div style={{height:22,display:"flex",alignItems:"center",gap:8,marginTop:2}}>
                  {totals.dayChange!==0?(
                    <>
                      <span className={`mono ${totals.dayChange>=0?"up":"down"}`} style={{fontSize:13}}>
                        {totals.dayChange>=0?"+":""}{fmt(totals.dayChange)}
                      </span>
                      <span style={{fontSize:11,textTransform:"uppercase",letterSpacing:"0.15em",color:"var(--text-4)"}}>today</span>
                    </>
                  ):(
                    <span style={{fontSize:11,color:"var(--text-4)"}}>— today</span>
                  )}
                </div>
              </div>
            </div>
          </div>
          <div style={{gridColumn:"span 5",display:"grid",gridTemplateColumns:"repeat(2,1fr)",gap:12}}>
            <StatCard label="Active Positions" value={fmt(totals.value)} sub={`${activeEnriched.length} of ${enriched.length} holdings`}/>
            <StatCard label="Cost Basis" value={fmt(totals.cost)} sub="at purchase"/>
          </div>
        </div>
      </section>

      {/* ── TABS ── */}
      <section className="z1" style={{maxWidth:1400,margin:"0 auto",padding:"0 24px",borderBottom:"1px solid var(--bd-card)"}}>
        <div style={{display:"flex",gap:4}}>
          {[
            {id:"holdings",label:"Holdings",icon:Briefcase},
            {id:"research",label:"Research",icon:Activity},
            {id:"analytics",label:"Analytics",icon:BarChart3},
          ].map((t)=>{
            const Icon=t.icon; const active=view===t.id;
            return (
              <button key={t.id} onClick={()=>{setView(t.id);setSelected(null);}}
                className={`tab-btn${active?" active":""}`}
                style={{padding:"12px 16px",fontSize:14,display:"flex",alignItems:"center",gap:8}}>
                <Icon size={14}/>{t.label}
                {t.count>0&&(
                  <span style={{fontSize:10,padding:"2px 7px",borderRadius:20,fontFamily:"JetBrains Mono",
                    background:"var(--accent-dim)",border:"1px solid var(--accent-bd)",color:"var(--accent)"}}>
                    {t.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* ── MAIN ── */}
      <main className="z1" style={{maxWidth:1400,margin:"0 auto",padding:"24px"}}>
        {holdings.length===0&&(
          <div className="card" style={{borderRadius:12,padding:"40px 24px",textAlign:"center",marginBottom:24}}>
            <div className="serif" style={{fontSize:22,color:"var(--text-1)",marginBottom:8}}>No holdings yet</div>
            <div style={{fontSize:13,color:"var(--text-3)",marginBottom:18}}>
              Import a positions CSV from your brokerage, or add holdings one at a time.
            </div>
            <button onClick={()=>setModal("import")} className="btn btn-primary" style={{padding:"8px 16px",fontSize:13,display:"inline-flex",alignItems:"center",gap:6}}>
              <Upload size={13}/> Import CSV
            </button>
          </div>
        )}
        {view==="holdings"&&(
          <HoldingsView filtered={filtered} totalValue={totals.value}
            sortKey={sortKey} sortDir={sortDir} toggleSort={toggleSort}
            filter={filter} setFilter={setFilter}
            selected={selected} setSelected={setSelected}
            excludedIds={excludedIds} onToggleExclude={handleToggleExclude}
            onAdd={()=>setModal("add")}
            onEdit={h=>{setSelected(h);setModal("edit");}}
            onDelete={handleDelete}/>
        )}
        {view==="analytics"&&(
          <AnalyticsView sectorData={sectorData} gainLossData={gainLossData} enriched={activeEnriched} totals={totals} onUpdatePurchaseDates={handleUpdatePurchaseDates}/>
        )}
        {view==="research"&&(
          <MarketView holdings={activeEnriched}/>
        )}
      </main>

      {modal==="add"&&<HoldingModal accounts={accounts} defaultAccount={currentAccount==="all"?"":currentAccount} onClose={()=>setModal(null)} onSave={handleSave}/>}
      {modal==="edit"&&selected&&<HoldingModal holding={selected} accounts={accounts} onClose={()=>setModal(null)} onSave={handleSave}/>}
      {modal==="import"&&<ImportModal holdings={holdings} accounts={accounts} onClose={()=>setModal(null)} onApply={handleImport}/>}

      {toast&&(
        <div className={toastExiting?"toast-exit":"toast-enter"}
          style={{position:"fixed",bottom:24,right:24,zIndex:50}}>
          <div style={{padding:"12px 18px",borderRadius:8,display:"flex",alignItems:"center",gap:8,fontSize:13,
            backdropFilter:"blur(12px)",boxShadow:`0 4px 24px var(--shadow)`,
            background:toast.type==="ok"?"var(--up-dim)":"var(--down-dim)",
            border:`1px solid ${toast.type==="ok"?"var(--up-bd)":"var(--down-bd)"}`,
            color:toast.type==="ok"?"var(--up)":"var(--down)"}}>
            {toast.type==="ok"?<Check size={14}/>:<AlertCircle size={14}/>}
            {toast.msg}
          </div>
        </div>
      )}

      <footer className="z1" style={{maxWidth:1400,margin:"0 auto",padding:"32px 24px",
        borderTop:"1px solid var(--bd-card)",marginTop:48,
        fontSize:11,textTransform:"uppercase",letterSpacing:"0.18em",color:"var(--text-4)"}}>
        Ledger · Personal portfolio dashboard · Data from Yahoo Finance
      </footer>
    </div>
  );
}
