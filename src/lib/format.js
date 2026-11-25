

// ─── Helpers ──────────────────────────────────────────────────────────────────
export const fmt = (n, opts={}) =>
  (n??0).toLocaleString("en-US",{style:"currency",currency:"USD",...opts});
export const fmtNum = (n, d=2) => {
  if (n==null||isNaN(n)) return null;
  return n.toLocaleString("en-US",{minimumFractionDigits:d,maximumFractionDigits:d});
};
export const fmtPct = (n, sign=true) => {
  if (n==null||isNaN(n)) return "—";
  return `${sign&&n>0?"+":""}${n.toFixed(2)}%`;
};
export const fmtBig = (n) => {
  if (n==null||isNaN(n)) return "—";
  const a=Math.abs(n);
  if (a>=1e12) return `$${(n/1e12).toFixed(2)}T`;
  if (a>=1e9)  return `$${(n/1e9).toFixed(2)}B`;
  if (a>=1e6)  return `$${(n/1e6).toFixed(2)}M`;
  if (a>=1e3)  return `$${(n/1e3).toFixed(2)}K`;
  return fmt(n);
};
export const fmtBigNum = (n) => {
  if (n==null||isNaN(n)) return "—";
  const a=Math.abs(n);
  if (a>=1e9) return `${(n/1e9).toFixed(2)}B`;
  if (a>=1e6) return `${(n/1e6).toFixed(2)}M`;
  if (a>=1e3) return `${(n/1e3).toFixed(1)}K`;
  return n.toLocaleString();
};
export const fmtAxisDate = (dateStr, range) => {
  if (!dateStr) return "";
  const d = new Date(dateStr);
  if (range==="1D") return d.toLocaleTimeString("en-US",{hour:"numeric"});
  if (range==="1W") return d.toLocaleDateString("en-US",{month:"short",day:"numeric"});
  if (range==="1M"||range==="3M") return d.toLocaleDateString("en-US",{month:"short",day:"numeric"});
  return d.toLocaleDateString("en-US",{month:"short",year:"2-digit"});
};

export const isMarketOpen = () => {
  const now = new Date();
  const et = new Date(now.toLocaleString("en-US",{timeZone:"America/New_York"}));
  const day = et.getDay();
  if (day===0||day===6) return false;
  const h = et.getHours(), m = et.getMinutes();
  const mins = h*60+m;
  return mins>=570 && mins<960; // 9:30–16:00 ET
};

export const getStaleLabel = (ts) => {
  if (!ts) return "not yet refreshed";
  const secs = Math.floor((Date.now() - ts) / 1000);
  if (secs < 60)   return "updated just now";
  if (secs < 3600) return `updated ${Math.floor(secs/60)}m ago`;
  if (secs < 86400) return `updated ${Math.floor(secs/3600)}h ago`;
  return `updated ${Math.floor(secs/86400)}d ago`;
};

export const fmtRelativeTime = (ts) => {
  if (!ts) return "";
  const secs = Math.floor((Date.now() - ts) / 1000);
  if (secs < 60)   return "just now";
  if (secs < 3600) return `${Math.floor(secs/60)}m ago`;
  if (secs < 86400) return `${Math.floor(secs/3600)}h ago`;
  return `${Math.floor(secs/86400)}d ago`;
};

// Category colors; a theme can override them with --cat-1 … --cat-N
export const SECTOR_COLORS = [
  "var(--cat-1, #d4a373)","var(--cat-2, #8b9d77)","var(--cat-3, #b08968)","var(--cat-4, #6b8e7f)","var(--cat-5, #a67b5b)","var(--cat-6, #97a97c)","var(--cat-7, #c08552)","var(--cat-8, #7d9b76)","var(--cat-9, #b5838d)","var(--cat-10, #8a9a5b)",
];
