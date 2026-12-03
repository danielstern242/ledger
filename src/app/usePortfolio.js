// Portfolio state and actions: holdings (synced to data/holdings.json), prices,
// accounts, exclusions, sorting, import/export and toasts.
import { useState, useEffect, useMemo, useRef } from "react";
import { fetchProfiles, fetchQuotes } from "../lib/api.js";
import { isMarketOpen, marketSession } from "../lib/format.js";
import { applyHistory, applyImport } from "../lib/importCsv.js";
import { durableHoldings, fetchHoldingsFile, loadState, saveHoldingsFile, saveState } from "../lib/storage.js";

export function usePortfolio() {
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
  const session = marketSession();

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
    // A new purchase of a stock you already hold: more shares, a new average cost,
    // and the purchase recorded on its date (the value chart shows it as new money)
    if(h.addPurchase){
      const {id,shares:s,cost:c,date}=h.addPurchase;
      const cur=holdings.find(x=>x.id===id);
      if(!cur) return;
      const total=cur.shares+s;
      setHoldings(p=>p.map(x=>x.id===id?{...x,shares:+total.toFixed(6),costBasis:+((x.shares*x.costBasis+s*c)/total).toFixed(4),
        adds:[...(x.adds||[]),{date,shares:s,cost:c}].sort((a,b)=>String(a.date).localeCompare(String(b.date)))}:x));
      setToastExiting(false); setToast({type:"ok",msg:`Added ${s} ${cur.ticker} to your holding`}); setModal(null);
      return;
    }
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
        if (c.initial) { next.purchaseDate = c.newDate || null; next.dateManual = !!c.newDate; continue; }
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

  const handleRefresh = async ({ quiet = false } = {}) => {
    if(refreshing) return;
    setRefreshing(true);
    try {
      const all=[...new Set(holdings.map(h=>h.ticker))];
      if(!all.length){setRefreshing(false);return;}
      const prices=await fetchQuotes(all);
      const stamp=new Date().toISOString().slice(0,10);
      // Extended-hours price rides alongside the close; cleared when Yahoo has none newer
      setHoldings(p=>p.map(h=>{const q=prices[h.ticker];return q?{...h,price:q.price??h.price,dayChangePct:q.dayChangePct??h.dayChangePct,name:h.name||q.name,lastUpdated:stamp,
        extPrice:q.extPrice??null,extChangePct:q.extChangePct??null,extSession:q.extSession??null,extTime:q.extTime??null}:h;}));
      const n=Object.keys(prices).length;
      setLastRefreshedAt(Date.now());
      if(!quiet){ setToastExiting(false); setToast({type:"ok",msg:`Prices updated (${n}/${all.length})`}); }
    } catch(e){ if(!quiet){ setToastExiting(false); setToast({type:"err",msg:`Refresh failed: ${e.message}`}); } }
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
    ].filter(Boolean);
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

  // Holdings synced from a brokerage (Plaid). Same rules as a CSV import: positions
  // are added or updated, never removed. A synced account is matched to an existing
  // one by its last 4 digits, so "Merrill CMA-Edge …1234" keeps its name.
  const applyBrokerSync = async (entries) => {
    let next = holdings, added = [], updated = 0;
    const names = [...new Set(holdings.map((h) => h.account).filter(Boolean))];
    for (const e of entries) for (const a of e.accounts) {
      const account = (a.mask && names.find((n) => n.endsWith(`…${a.mask}`))) || a.account;
      const r = applyImport(next, a.positions, account);
      next = r.holdings; added.push(...r.changes.added); updated += r.changes.updated.length;
      // Exact buy dates from the brokerage's trade history
      for (const p of a.positions.filter((x) => x.history)) {
        next = next.map((h) => h.ticker === p.ticker && (h.account || "") === account ? applyHistory(h, p.history) : h);
      }
    }
    setHoldings(next);
    added = [...new Set(added)];
    if (added.length) {
      try {
        const q = await fetchQuotes(added); const stamp = new Date().toISOString().slice(0, 10);
        setHoldings((p) => p.map((h) => q[h.ticker] && added.includes(h.ticker) ? { ...h, price: q[h.ticker].price ?? h.price,
          dayChangePct: q[h.ticker].dayChangePct ?? null, name: q[h.ticker].name || h.name, lastUpdated: stamp } : h));
      } catch (e) { console.warn(e); }
      fillProfiles(added);
    }
    return { added: added.length, updated };
  };

  return {
    applyBrokerSync, session, accountFilter, accounts, activeEnriched, currentAccount, enriched, excludedIds, fileMtime, fileSync, fillProfiles, filter, filtered, gainLossData, handleDelete, handleExport, handleImport, handleRefresh, handleSave, handleToggleExclude, handleUpdatePurchaseDates, holdings, lastRefreshedAt, loaded, marketOpen, modal, refreshing, scoped, sectorData, selected, setAccountFilter, setExcludedIds, setFileSync, setFilter, setHoldings, setLastRefreshedAt, setLoaded, setModal, setRefreshing, setSelected, setSortDir, setSortKey, setTheme, setTick, setToast, setToastExiting, setView, sortDir, sortKey, syncedKey, theme, tick, toast, toastExiting, toggleSort, totals, view,
  };
}
