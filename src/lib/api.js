

// ─── API ──────────────────────────────────────────────────────────────────────
export async function fetchQuotes(tickers) {
  const r=await fetch(`/api/quote?symbols=${tickers.join(",")}`);
  if(!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
export async function fetchHistory(symbol,range) {
  const r=await fetch(`/api/history?symbol=${symbol}&range=${range}`);
  if(!r.ok) throw new Error(`HTTP ${r.status}`);
  return (await r.json()).data||[];
}
export async function fetchInfo(symbol) {
  const r=await fetch(`/api/info?symbol=${symbol}`);
  if(!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
export async function fetchPortfolioTrend(holdings, range) {
  const r=await fetch(`/api/portfolio/trend`, {
    method:"POST",
    headers:{"Content-Type":"application/json"},
    body:JSON.stringify({
      holdings:holdings.map(h=>({ticker:h.ticker,shares:h.shares,costBasis:h.costBasis,purchaseDate:h.purchaseDate||null,adds:h.adds||[],
        datesBefore:h.dates?.startShares>0?h.dates.since:null})),
      range,
    }),
  });
  if(!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}


export async function fetchJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

// Name / sector / type for tickers, used to fill in holdings that lack a sector.
export async function fetchProfiles(tickers) {
  const r=await fetch(`/api/profile?symbols=${tickers.join(",")}`);
  if(!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
