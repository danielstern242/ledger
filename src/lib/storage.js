

// ─── Storage ──────────────────────────────────────────────────────────────────
export const loadState = () => {
  try { const r=localStorage.getItem("portfolio-v1"); return r?JSON.parse(r):null; }
  catch { return null; }
};
export const saveState = (s) => {
  try { localStorage.setItem("portfolio-v1",JSON.stringify(s)); }
  catch(e) { console.error(e); }
};

// ─── Holdings file (data/holdings.json via the API server) ────────────────────
// The file is the source of truth for positions; localStorage only caches the
// last-known prices, refresh time and excluded holdings for this browser.
export const HOLDING_FIELDS = ["id","ticker","shares","costBasis","name","sector","purchaseDate","adds","account","dates","dateManual"];
export const durableHoldings = (list) =>
  list.map(h=>Object.fromEntries(HOLDING_FIELDS.filter(k=>h[k]!==undefined&&h[k]!==null).map(k=>[k,h[k]])));
// Returns {holdings, mtime}, or null when no file exists yet. Throws if the server is unreachable.
export async function fetchHoldingsFile() {
  const r=await fetch("/api/holdings");
  if(r.status===404) return null;
  if(!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
export async function saveHoldingsFile(holdings, baseMtime) {
  const r=await fetch("/api/holdings",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({holdings,baseMtime})});
  const body=await r.json().catch(()=>({}));
  if(!r.ok) { const e=new Error(body.error||`HTTP ${r.status}`); e.status=r.status; throw e; }
  return body;
}
