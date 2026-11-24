import { useState, useEffect } from "react";
import { RefreshCw } from "lucide-react";
import { SectorDrilldownModal } from "./SectorDrilldownModal.jsx";
import { TickerDetailModal } from "./TickerDetailModal.jsx";
import { TickerSearch } from "./TickerSearch.jsx";
import { PortfolioInsights } from "./insights.jsx";
import { MarketPulse, Movers, NewsFeed, SectorHeatmap, Trending } from "./widgets.jsx";
import { fetchJson } from "../../lib/api.js";

export function MarketView({ holdings }) {
  const [indices, setIndices] = useState(null);
  const [sectors, setSectors] = useState(null);
  const [movers, setMovers] = useState(null);
  const [trending, setTrending] = useState(null);
  const [news, setNews] = useState(null);
  const [pstats, setPstats] = useState(null);
  const [errors, setErrors] = useState({});
  const [refreshKey, setRefreshKey] = useState(0);
  const [moverTab, setMoverTab] = useState("gainers");
  const [lastLoadedAt, setLastLoadedAt] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const errs = {};
    setIndices(null); setSectors(null); setMovers(null); setTrending(null); setNews(null); setPstats(null);

    const uniqueTickers = [...new Set(holdings.map(h => h.ticker))].slice(0, 8);
    const holdingTickers = [...new Set(holdings.map(h => h.ticker))];

    const runners = [
      ["indices",  () => fetchJson("/api/market/indices")],
      ["sectors",  () => fetchJson("/api/market/sectors")],
      ["movers",   () => fetchJson("/api/market/movers")],
      ["trending", () => fetchJson("/api/market/trending")],
      ["news",     () => fetchJson(`/api/market/news?tickers=${uniqueTickers.join(",")}`)],
      ["pstats",   () => holdingTickers.length
        ? fetchJson(`/api/market/portfolio-stats?tickers=${holdingTickers.join(",")}`)
        : Promise.resolve({})],
    ];

    const setters = { indices: setIndices, sectors: setSectors, movers: setMovers,
      trending: setTrending, news: setNews, pstats: setPstats };

    Promise.allSettled(runners.map(([_, fn]) => fn())).then(results => {
      if (cancelled) return;
      results.forEach((r, i) => {
        const [name] = runners[i];
        if (r.status === "fulfilled") setters[name](r.value);
        else { errs[name] = r.reason?.message || "Failed"; setters[name]([]); }
      });
      setErrors(errs);
      setLastLoadedAt(Date.now());
    });
    return () => { cancelled = true; };
  }, [refreshKey]);

  const handleRefetch = async () => {
    try { await fetch("/api/market/cache/clear", { method: "POST" }); } catch {}
    setRefreshKey(k => k + 1);
  };

  // Modal state: ticker detail + sector drill-down
  const [detailTicker, setDetailTicker] = useState(null); // { ticker, name }
  const [sectorDrill, setSectorDrill] = useState(null);   // sector object
  const openDetail = (ticker, name) => setDetailTicker({ ticker, name });
  const openSector = (sector) => setSectorDrill(sector);
  const closeAll = () => { setDetailTicker(null); setSectorDrill(null); };
  // When clicking a ticker inside the sector modal, swap to the ticker detail modal
  const openDetailFromSector = (ticker, name) => {
    setSectorDrill(null);
    setDetailTicker({ ticker, name });
  };

  return (
    <div style={{display:"flex",flexDirection:"column",gap:20}}>
      <TickerSearch holdings={holdings} onSelect={openDetail}/>

      {/* Header row */}
      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",gap:12}}>
        <div>
          <div className="serif" style={{fontSize:20,color:"var(--text-1)",lineHeight:1}}>Market Research</div>
          <div style={{fontSize:11,color:"var(--text-4)",marginTop:4,textTransform:"uppercase",letterSpacing:"0.14em"}}>
            Snapshot · Sectors · Movers · News · Cached 15m
          </div>
        </div>
        <button onClick={handleRefetch} className="btn" style={{padding:"6px 12px",fontSize:12,display:"flex",alignItems:"center",gap:6}}>
          <RefreshCw size={12}/> Refresh data
        </button>
      </div>

      <PortfolioInsights holdings={holdings} indices={indices} sectors={sectors} pstats={pstats}/>

      <MarketPulse indices={indices} error={errors.indices} onTileClick={openDetail}/>
      <SectorHeatmap sectors={sectors} error={errors.sectors} onSectorClick={openSector}/>

      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit, minmax(400px, 1fr))",gap:20}}>
        <Movers movers={movers} activeTab={moverTab} setActiveTab={setMoverTab}
          error={errors.movers}
          onTickerClick={openDetail}/>
        <Trending trending={trending} error={errors.trending}
          onTickerClick={openDetail}/>
      </div>

      <NewsFeed news={news} error={errors.news}/>

      {sectorDrill && (
        <SectorDrilldownModal sector={sectorDrill}
          onClose={closeAll}
          onTickerClick={openDetailFromSector}/>
      )}
      {detailTicker && (
        <TickerDetailModal ticker={detailTicker.ticker} presetName={detailTicker.name}
          onClose={closeAll}/>
      )}
    </div>
  );
}
