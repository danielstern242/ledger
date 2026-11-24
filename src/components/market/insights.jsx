import { useMemo } from "react";
import { TrendingUp, TrendingDown, BarChart3, AlertCircle, Activity } from "lucide-react";
import { fmt } from "../../lib/format.js";

// ══════════════════════════════════════════════════════════════════════════════
// PORTFOLIO INSIGHTS ENGINE
// ══════════════════════════════════════════════════════════════════════════════

// Mapping: sector labels we use internally -> sector ETF symbol
export const SECTOR_TO_ETF = {
  "Technology": "XLK",
  "Software": "XLK",
  "Software / Cloud": "XLK",
  "Semiconductors": "XLK",
  "Communication Services": "XLC",
  "Auto / EV": "XLY",
  "Aerospace": "XLI",
  "Aerospace / Data": "XLI",
  "Nuclear / Energy": "XLE",
  "Solar / Energy": "XLE",
  "ETF / Nuclear": "XLE",
  "ETF / Broad Market": null,  // broad ETF, no single sector
  // Yahoo Finance sector names (filled in automatically for new holdings)
  "Consumer Cyclical": "XLY",
  "Consumer Defensive": "XLP",
  "Energy": "XLE",
  "Financial Services": "XLF",
  "Healthcare": "XLV",
  "Industrials": "XLI",
  "Basic Materials": "XLB",
  "Real Estate": "XLRE",
  "Utilities": "XLU",
  "ETF": null,
};

// Each rule takes a context object and returns { id, tone, icon, title, body } or null.
export function buildInsights({ holdings, indices, sectors, pstats }) {
  if (!holdings || holdings.length === 0) return [];
  const insights = [];

  // Precompute portfolio totals using current prices from holdings
  const enriched = holdings.map(h => {
    const value = h.shares * h.price;
    const costTotal = h.shares * h.costBasis;
    return { ...h, value, costTotal, gain: value - costTotal,
      gainPct: costTotal > 0 ? ((value - costTotal) / costTotal) * 100 : 0 };
  });
  const totalValue = enriched.reduce((s, h) => s + h.value, 0);
  if (totalValue === 0) return [];

  // ── 1. Best performer today ─────────────────────────────────────────────────
  const withDay = enriched.filter(h => h.dayChangePct != null);
  if (withDay.length > 0) {
    const top = [...withDay].sort((a, b) => (b.dayChangePct * b.value) - (a.dayChangePct * a.value))[0];
    const dollarGain = (top.dayChangePct * top.value) / 100;
    if (top.dayChangePct > 0.5) {
      insights.push({
        id: "best-today",
        tone: "bullish",
        icon: TrendingUp,
        title: `Biggest winner today: ${top.ticker}`,
        body: `+${top.dayChangePct.toFixed(2)}% · +${fmt(dollarGain)} from your position`,
      });
    }
  }

  // ── 2. Worst performer today ────────────────────────────────────────────────
  if (withDay.length > 0) {
    const bottom = [...withDay].sort((a, b) => (a.dayChangePct * a.value) - (b.dayChangePct * b.value))[0];
    const dollarLoss = (bottom.dayChangePct * bottom.value) / 100;
    if (bottom.dayChangePct < -0.5) {
      insights.push({
        id: "worst-today",
        tone: "bearish",
        icon: TrendingDown,
        title: `Biggest drag today: ${bottom.ticker}`,
        body: `${bottom.dayChangePct.toFixed(2)}% · ${fmt(dollarLoss)} from your position`,
      });
    }
  }

  // ── 3. Portfolio vs SPY ─────────────────────────────────────────────────────
  if (indices?.length && withDay.length > 0) {
    const sp = indices.find(i => i.symbol === "^GSPC");
    if (sp && sp.changePct != null) {
      const weightedDayPct = withDay.reduce((s, h) => s + (h.dayChangePct * h.value), 0)
        / withDay.reduce((s, h) => s + h.value, 0);
      const diff = weightedDayPct - sp.changePct;
      const outperform = diff > 0;
      if (Math.abs(diff) > 0.1) {
        insights.push({
          id: "vs-spy",
          tone: outperform ? "bullish" : "bearish",
          icon: Activity,
          title: `Portfolio ${outperform ? "outpacing" : "trailing"} the S&P today`,
          body: `Your positions: ${weightedDayPct >= 0 ? "+" : ""}${weightedDayPct.toFixed(2)}% · S&P 500: ${sp.changePct >= 0 ? "+" : ""}${sp.changePct.toFixed(2)}% · Δ ${diff >= 0 ? "+" : ""}${diff.toFixed(2)}pp`,
        });
      }
    }
  }

  // ── 4. Near 52-week highs ───────────────────────────────────────────────────
  if (pstats) {
    const nearHighs = enriched.filter(h => {
      const s = pstats[h.ticker];
      if (!s?.fiftyTwoWeekHigh || !h.price) return false;
      return h.price >= s.fiftyTwoWeekHigh * 0.98;  // within 2% of 52w high
    });
    if (nearHighs.length > 0) {
      const names = nearHighs.slice(0, 4).map(h => h.ticker).join(", ");
      const more = nearHighs.length > 4 ? ` +${nearHighs.length - 4} more` : "";
      insights.push({
        id: "near-highs",
        tone: "bullish",
        icon: TrendingUp,
        title: `${nearHighs.length} holding${nearHighs.length > 1 ? "s" : ""} near 52-week highs`,
        body: `${names}${more} · within 2% of yearly peak`,
      });
    }
  }

  // ── 5. Near 52-week lows (potential opportunity) ────────────────────────────
  if (pstats) {
    const nearLows = enriched.filter(h => {
      const s = pstats[h.ticker];
      if (!s?.fiftyTwoWeekLow || !h.price) return false;
      return h.price <= s.fiftyTwoWeekLow * 1.05;  // within 5% of 52w low
    });
    if (nearLows.length > 0) {
      const names = nearLows.slice(0, 4).map(h => h.ticker).join(", ");
      insights.push({
        id: "near-lows",
        tone: "bearish",
        icon: TrendingDown,
        title: `${nearLows.length} holding${nearLows.length > 1 ? "s" : ""} near 52-week lows`,
        body: `${names} · within 5% of yearly trough`,
      });
    }
  }

  // ── 6. Sector attribution ───────────────────────────────────────────────────
  if (sectors?.length && withDay.length > 0) {
    // Find the best and worst sectors today
    const sortedSectors = [...sectors].filter(s => s.changePct != null).sort((a, b) => b.changePct - a.changePct);
    if (sortedSectors.length > 0) {
      const bestSector = sortedSectors[0];
      const worstSector = sortedSectors[sortedSectors.length - 1];

      // Find holdings in the best sector
      const holdingsInBest = enriched.filter(h => SECTOR_TO_ETF[h.sector] === bestSector.symbol);
      if (holdingsInBest.length > 0 && bestSector.changePct > 1) {
        const names = holdingsInBest.slice(0, 3).map(h => h.ticker).join(", ");
        insights.push({
          id: "sector-winner",
          tone: "bullish",
          icon: Activity,
          title: `${bestSector.name} leads sectors today +${bestSector.changePct.toFixed(2)}%`,
          body: `Your positions benefiting: ${names}`,
        });
      }
      if (worstSector.changePct < -1) {
        const holdingsInWorst = enriched.filter(h => SECTOR_TO_ETF[h.sector] === worstSector.symbol);
        if (holdingsInWorst.length > 0) {
          const names = holdingsInWorst.slice(0, 3).map(h => h.ticker).join(", ");
          insights.push({
            id: "sector-loser",
            tone: "bearish",
            icon: Activity,
            title: `${worstSector.name} lagging sectors ${worstSector.changePct.toFixed(2)}%`,
            body: `Your positions affected: ${names}`,
          });
        }
      }
    }
  }

  // ── 7. Concentration risk ───────────────────────────────────────────────────
  const concentratedPositions = enriched.filter(h => (h.value / totalValue) > 0.25);
  if (concentratedPositions.length > 0) {
    const p = concentratedPositions[0];
    const pct = ((p.value / totalValue) * 100).toFixed(1);
    insights.push({
      id: "concentration",
      tone: "neutral",
      icon: AlertCircle,
      title: `${p.ticker} makes up ${pct}% of your portfolio`,
      body: `Concentration risk — a single-day move in ${p.ticker} meaningfully shifts your total value`,
    });
  }

  // ── 8. Volume anomaly ───────────────────────────────────────────────────────
  if (pstats) {
    const unusualVolume = enriched.filter(h => {
      const s = pstats[h.ticker];
      if (!s?.regularMarketVolume || !s?.averageDailyVolume3Month) return false;
      return s.regularMarketVolume > s.averageDailyVolume3Month * 2;
    }).slice(0, 3);
    if (unusualVolume.length > 0) {
      const lines = unusualVolume.map(h => {
        const s = pstats[h.ticker];
        const ratio = (s.regularMarketVolume / s.averageDailyVolume3Month).toFixed(1);
        return `${h.ticker} ${ratio}×`;
      }).join(" · ");
      insights.push({
        id: "volume",
        tone: "neutral",
        icon: Activity,
        title: "Unusual trading volume today",
        body: `${lines} — watch for news or price breakouts`,
      });
    }
  }

  // ── 9. Winners vs losers count ──────────────────────────────────────────────
  if (withDay.length >= 5) {
    const winCount = withDay.filter(h => h.dayChangePct > 0).length;
    const lossCount = withDay.filter(h => h.dayChangePct < 0).length;
    const flatCount = withDay.length - winCount - lossCount;
    const breadth = winCount / withDay.length;
    insights.push({
      id: "breadth",
      tone: breadth >= 0.6 ? "bullish" : breadth <= 0.4 ? "bearish" : "neutral",
      icon: BarChart3,
      title: `${winCount} of ${withDay.length} holdings green today`,
      body: `${winCount} up · ${lossCount} down${flatCount > 0 ? ` · ${flatCount} flat` : ""}`,
    });
  }

  // ── 10. Bounce candidates (holdings down big, rallying today) ───────────────
  const bounces = enriched.filter(h =>
    h.gainPct < -15 && h.dayChangePct != null && h.dayChangePct > 2
  );
  if (bounces.length > 0) {
    const names = bounces.slice(0, 3).map(h =>
      `${h.ticker} +${h.dayChangePct.toFixed(1)}%`
    ).join(" · ");
    insights.push({
      id: "bounce",
      tone: "neutral",
      icon: TrendingUp,
      title: `Deep losers rallying today`,
      body: `${names} — possible technical bounce off lows`,
    });
  }

  return insights;
}

export function PortfolioInsights({ holdings, indices, sectors, pstats }) {
  const insights = useMemo(
    () => buildInsights({ holdings, indices, sectors, pstats }),
    [holdings, indices, sectors, pstats]
  );

  // Still loading any of the core data sources
  const loading = indices === null || sectors === null || pstats === null;

  if (loading && insights.length === 0) {
    return (
      <div className="card" style={{padding:20,borderRadius:10}}>
        <div style={{fontSize:11,textTransform:"uppercase",letterSpacing:"0.2em",color:"var(--text-4)",marginBottom:14}}>
          Your Portfolio Today
        </div>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill, minmax(260px, 1fr))",gap:10}}>
          {Array.from({length:4}).map((_,i) => <div key={i} className="skeleton" style={{height:72,borderRadius:8}}/>)}
        </div>
      </div>
    );
  }

  if (insights.length === 0) {
    return (
      <div className="card" style={{padding:20,borderRadius:10}}>
        <div style={{fontSize:11,textTransform:"uppercase",letterSpacing:"0.2em",color:"var(--text-4)",marginBottom:10}}>
          Your Portfolio Today
        </div>
        <div style={{fontSize:13,color:"var(--text-3)"}}>
          Nothing notable in your portfolio today — markets moving in line with your positions.
        </div>
      </div>
    );
  }

  return (
    <div className="card" style={{padding:20,borderRadius:10}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14}}>
        <div style={{fontSize:11,textTransform:"uppercase",letterSpacing:"0.2em",color:"var(--text-4)"}}>
          Your Portfolio Today
        </div>
        <div style={{fontSize:11,color:"var(--text-4)"}}>
          {insights.length} insight{insights.length !== 1 ? "s" : ""}
        </div>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill, minmax(280px, 1fr))",gap:10}}>
        {insights.map(ins => <InsightCard key={ins.id} insight={ins}/>)}
      </div>
    </div>
  );
}

export function InsightCard({ insight }) {
  const Icon = insight.icon || Activity;
  const color = insight.tone === "bullish" ? "var(--up)"
             : insight.tone === "bearish" ? "var(--down)"
             : "var(--accent)";
  const bg = insight.tone === "bullish" ? "var(--up-dim)"
           : insight.tone === "bearish" ? "var(--down-dim)"
           : "var(--accent-dim)";
  return (
    <div style={{
      padding:"12px 14px",borderRadius:8,
      background:bg,
      borderLeft:`3px solid ${color}`,
      border:`1px solid var(--bd-card)`,
      borderLeftWidth:3,
      display:"flex",gap:10,alignItems:"flex-start",
    }}>
      <Icon size={14} style={{color,flexShrink:0,marginTop:2}}/>
      <div style={{flex:1,minWidth:0}}>
        <div style={{fontSize:13,fontWeight:600,color:"var(--text-1)",lineHeight:1.3}}>
          {insight.title}
        </div>
        <div style={{fontSize:12,color:"var(--text-3)",marginTop:4,lineHeight:1.4}}>
          {insight.body}
        </div>
      </div>
    </div>
  );
}
