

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

// US stock sessions (Eastern time, weekdays): pre-market 4:00–9:30, regular 9:30–4:00,
// after hours 4:00–8:00 pm, and from Dec 6, 2026 an overnight session 9:00 pm–4:00 am
// (Sunday night through Friday morning). Holidays aren't modeled.
export const OVERNIGHT_FROM = "2026-12-06";
export const SESSION_LABEL = { pre: "Pre-market", open: "Market open", post: "After hours", overnight: "Overnight", closed: "Market closed" };
export const EXT_LABEL = { pre: "Pre-market", post: "After hours", overnight: "Overnight" };
export const EXT_SHORT = { pre: "Pre", post: "After hrs", overnight: "Night" };
// Move since the official close for holdings with a newer extended-hours price
export function extendedMove(holdings) {
  const withExt = holdings.filter((h) => h.extPrice > 0 && h.price > 0);
  if (!withExt.length) return null;
  const change = withExt.reduce((s, h) => s + h.shares * (h.extPrice - h.price), 0);
  const counts = {};
  for (const h of withExt) counts[h.extSession] = (counts[h.extSession] || 0) + 1;
  const session = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
  const latest = withExt.map((h) => h.extTime).filter(Boolean).sort().at(-1) || null;
  return { change, session, latest, count: withExt.length };
}
export function marketSession(now = new Date()) {
  const et = new Date(now.toLocaleString("en-US", { timeZone: "America/New_York" }));
  const day = et.getDay(), mins = et.getHours() * 60 + et.getMinutes();
  const date = et.toLocaleDateString("en-CA");
  const overnight = date >= OVERNIGHT_FROM && ((mins >= 1260 && day >= 0 && day <= 4) || (mins < 240 && day >= 1 && day <= 5));
  if (overnight) return "overnight";
  if (day === 0 || day === 6) return "closed";
  if (mins >= 240 && mins < 570) return "pre";
  if (mins >= 570 && mins < 960) return "open";
  if (mins >= 960 && mins < 1200) return "post";
  return "closed";
}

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
