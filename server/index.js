// server/index.js
import express from "express";
import YahooFinance from "yahoo-finance2";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";
import { registerPlaid } from "./plaid.js";
import { registerConfig } from "./config.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
// Your data: ./data when run from the project, the app's own folder in the desktop app
const DATA_DIR = process.env.LEDGER_DATA_DIR || path.join(ROOT, "data");

// Minimal .env loader (KEY=value lines) so secrets stay out of the code
try {
  for (const line of readFileSync(path.join(ROOT, ".env"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
} catch { /* no .env file */ }

const yahooFinance = new YahooFinance();
const app = express();
const PORT = Number(process.env.PORT) || 3001;
// The desktop app starts this server with a random token and gives it to its own
// window as a cookie; requests without it (other programs, other sites) are refused.
app.use((req, res, next) => {
  const token = process.env.LEDGER_TOKEN;
  if (!token) return next();
  const sent = /(?:^|;\s*)ledger_token=([^;]+)/.exec(req.headers.cookie || "")?.[1];
  if (sent === token) return next();
  res.status(403).type("text").send("Open Ledger from the app.");
});
app.use(express.json({ limit: "1mb" }));

// ─── In-memory TTL cache ──────────────────────────────────────────────────────
const cache = new Map(); // key -> { data, expiresAt }
async function cached(key, ttlMs, fetcher) {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && hit.expiresAt > now) return hit.data;
  const data = await fetcher();
  cache.set(key, { data, expiresAt: now + ttlMs });
  return data;
}

// ─── Existing endpoints ───────────────────────────────────────────────────────
// Price outside regular hours (pre-market, after hours, and the overnight session that
// starts Dec 6, 2026), when it's newer than the official close. The close stays the main
// price everywhere; this is shown alongside it. Change is measured from the close.
const etHour = (d) => +new Date(d).toLocaleString("en-US", { timeZone: "America/New_York", hour: "numeric", hour12: false }) % 24;
function extendedQuote(q) {
  const reg = q.regularMarketPrice, regT = q.regularMarketTime ? new Date(q.regularMarketTime).getTime() : 0;
  if (!(reg > 0)) return {};
  const cands = [
    ["pre", q.preMarketPrice, q.preMarketTime],
    ["post", q.postMarketPrice, q.postMarketTime],
    ["overnight", q.overnightMarketPrice, q.overnightMarketTime], // in case Yahoo adds overnight fields
  ].filter(([, p, t]) => p > 0 && t && new Date(t).getTime() > regT)
    .sort((a, b) => new Date(b[2]) - new Date(a[2]));
  if (!cands.length) return {};
  let [session, price, time] = cands[0];
  const h = etHour(time);
  if (h >= 21 || h < 4) session = "overnight";
  return { extPrice: price, extChangePct: (price / reg - 1) * 100, extTime: new Date(time).toISOString(), extSession: session };
}

app.get("/api/quote", async (req, res) => {
  try {
    const symbols = (req.query.symbols || "").split(",").map((s) => s.trim()).filter(Boolean);
    if (symbols.length === 0) return res.json({});
    const results = await yahooFinance.quote(symbols);
    const arr = Array.isArray(results) ? results : [results];
    const out = {};
    for (const q of arr) {
      if (!q?.symbol) continue;
      out[q.symbol] = {
        price: q.regularMarketPrice,
        dayChange: q.regularMarketChange,
        dayChangePct: q.regularMarketChangePercent,
        name: q.longName || q.shortName || null,
        currency: q.currency || "USD",
        marketState: q.marketState,
        ...extendedQuote(q),
      };
    }
    res.json(out);
  } catch (e) {
    console.error("quote error:", e.message);
    res.status(500).json({ error: e.message });
  }
});

app.get("/api/history", async (req, res) => {
  try {
    const symbol = req.query.symbol;
    const range = req.query.range || "1M";
    if (!symbol) return res.status(400).json({ error: "symbol required" });
    const now = new Date();
    const day = 24 * 60 * 60 * 1000;
    const ranges = {
      "1D": { period1: new Date(now - 2 * day), interval: "5m" },
      "1W": { period1: new Date(now - 7 * day), interval: "30m" },
      "1M": { period1: new Date(now - 31 * day), interval: "1d" },
      "3M": { period1: new Date(now - 92 * day), interval: "1d" },
      "1Y": { period1: new Date(now - 366 * day), interval: "1d" },
      "5Y": { period1: new Date(now - 5 * 366 * day), interval: "1wk" },
    };
    const { period1, interval } = ranges[range] || ranges["1M"];
    const result = await yahooFinance.chart(symbol, { period1, interval });
    const data = (result.quotes || [])
      .filter((q) => q.close != null)
      .map((q) => ({ date: q.date, open: q.open, high: q.high, low: q.low, close: q.close, volume: q.volume }));
    res.json({ symbol, range, interval, data });
  } catch (e) {
    console.error("history error:", e.message);
    res.status(500).json({ error: e.message });
  }
});

// ─── Portfolio value trend ────────────────────────────────────────────────────
// Each position is split into lots: an initial lot (dated by the user's purchase
// date, or inferred from cost basis when none is set) plus any recorded add-on
// purchases. For every point on the time axis we sum shares * close for the lots
// held at that point, and separate the change into "new money" (a lot entering
// the portfolio) vs. market movement on lots already held.
const TREND_CONFIG = {
  "5D":  { days: 8,        interval: "15m", intraday: true, sessions: 5 },
  "1M":  { days: 31,       interval: "60m", intraday: true },
  "3M":  { days: 92,       interval: "1d" },
  "6M":  { days: 183,      interval: "1d" },
  "1Y":  { days: 366,      interval: "1d" },
  "2Y":  { days: 732,      interval: "1d" },
  "5Y":  { days: 5 * 366,  interval: "1d" },
  "MAX": { days: 12 * 366, interval: "1wk" },
};
const DAY_MS = 24 * 60 * 60 * 1000;
const INFER_DAYS = 5 * 366; // fixed window, so inferred dates don't change with the selected range
const r2 = (n) => Math.round(n * 100) / 100;
const nyDate = (t) => new Date(t).toLocaleDateString("en-CA", { timeZone: "America/New_York" });

async function chartCloses(ticker, period1, interval, ttlMs) {
  const key = `closes:${ticker}:${interval}:${nyDate(period1)}`;
  return cached(key, ttlMs, async () => {
    const result = await yahooFinance.chart(ticker, { period1, interval });
    return (result.quotes || [])
      .filter((q) => q.close != null && q.date)
      .map((q) => { const t = new Date(q.date).getTime(); return { t, d: nyDate(t), close: q.close }; })
      .sort((a, b) => a.t - b.t);
  });
}

// Session whose close is nearest the average cost basis — a rough guess used
// only when the user hasn't entered a purchase date.
function inferPurchaseDate(daily, costBasis, earliest, before) {
  if (!daily?.length || !(costBasis > 0)) return null;
  // Never guess a date before the user's earliest purchase date (from settings), or on/after
  // the start of the brokerage's trade history when these shares are older than it
  const window = daily.filter((p) => (!earliest || p.d >= earliest) && (!before || p.d < before));
  const pts = window.length ? window : daily;
  let best = pts[0], bestDiff = Infinity;
  for (const p of pts) {
    const diff = Math.abs(p.close - costBasis);
    if (diff < bestDiff) { bestDiff = diff; best = p; }
  }
  return best.d;
}

function buildLots(h, inferredDate) {
  const total = Number(h.shares) || 0;
  let adds = (Array.isArray(h.adds) ? h.adds : [])
    .filter((a) => a && a.date && Number(a.shares) > 0)
    .map((a) => ({ date: String(a.date).slice(0, 10), shares: Number(a.shares), cost: Number(a.cost) || 0 }));
  const addShares = adds.reduce((s, a) => s + a.shares, 0);
  if (addShares >= total) adds = []; // inconsistent with the position — ignore
  const baseShares = total - adds.reduce((s, a) => s + a.shares, 0);
  const addCost = adds.reduce((s, a) => s + a.shares * a.cost, 0);
  const baseCost = baseShares > 0 ? Math.max(0, (total * (Number(h.costBasis) || 0) - addCost) / baseShares) : 0;
  const baseDate = h.purchaseDate ? String(h.purchaseDate).slice(0, 10) : inferredDate;
  return [
    { ticker: h.ticker, date: baseDate, shares: baseShares, cost: baseCost, inferred: !h.purchaseDate, initial: true },
    ...adds.map((a) => ({ ticker: h.ticker, ...a, inferred: false, initial: false })),
  ].filter((l) => l.shares > 0);
}

app.post("/api/portfolio/trend", async (req, res) => {
  try {
    const holdings = (Array.isArray(req.body?.holdings) ? req.body.holdings : [])
      .filter((h) => h?.ticker && Number(h.shares) > 0);
    const range = TREND_CONFIG[req.body?.range] ? req.body.range : "1Y";
    if (holdings.length === 0) return res.json({ range, series: [], lots: [] });
    const cfg = TREND_CONFIG[range];

    const { earliestPurchaseDate: earliest = null } = await readSettings();
    const cacheKey = `trend4:${range}:${earliest}:` + JSON.stringify(
      holdings.map((h) => [h.ticker, h.shares, h.costBasis, h.purchaseDate || null, h.adds || [], h.datesBefore || null])
        .sort((a, b) => (a[0] < b[0] ? -1 : 1)));

    const data = await cached(cacheKey, cfg.intraday ? 5 * 60 * 1000 : 30 * 60 * 1000, async () => {
      const now = Date.now();
      const tickers = [...new Set(holdings.map((h) => h.ticker))];
      const daily = {}, ranged = {};
      await Promise.all(tickers.map(async (t) => {
        try { daily[t] = await chartCloses(t, new Date(now - INFER_DAYS * DAY_MS), "1d", 6 * 60 * 60 * 1000); }
        catch (e) { console.error(`trend daily ${t} failed:`, e.message); daily[t] = []; }
        if (cfg.interval === "1d") { ranged[t] = daily[t]; return; }
        try {
          ranged[t] = await chartCloses(t, new Date(now - (cfg.days + 4) * DAY_MS), cfg.interval,
            cfg.intraday ? 5 * 60 * 1000 : 6 * 60 * 60 * 1000);
        } catch (e) { console.error(`trend ${range} ${t} failed:`, e.message); ranged[t] = []; }
      }));

      const lots = holdings.flatMap((h) => {
        if (h.purchaseDate) return buildLots(h, null);
        // Guess from the price paid for the first lot (the shares not covered by recorded buys)
        const base = buildLots(h, null).find((l) => l.initial);
        return buildLots(h, inferPurchaseDate(daily[h.ticker], base?.cost || Number(h.costBasis), earliest, h.datesBefore || null));
      });

      // Time axis: every bar timestamp (intraday) or every NY trading date (daily/weekly) in the window,
      // starting a month before the first purchase so long ranges don't show years of nothing.
      // Positions with no price history (cash lines like DEPOSIT) never get a date and add
      // nothing to the chart, so they don't count; an undated priced position turns the trim off.
      const priced = lots.filter((l) => ranged[l.ticker]?.length);
      const dated = priced.map((l) => l.date).filter(Boolean).sort();
      const firstBuy = priced.some((l) => !l.date) ? null : dated[0];
      const leadIn = new Date(firstBuy + "T00:00:00-05:00");
      if (firstBuy) leadIn.setMonth(leadIn.getMonth() - 1);
      const firstBuyT = firstBuy ? leadIn.getTime() : 0;
      const windowStart = Math.max(now - cfg.days * DAY_MS, firstBuyT);
      const axisMap = new Map();
      for (const t of tickers) {
        for (const p of ranged[t]) {
          if (p.t < windowStart) continue;
          const k = cfg.intraday ? p.t : p.d;
          if (!axisMap.has(k)) axisMap.set(k, p.t);
        }
      }
      let axis = [...axisMap.values()].sort((a, b) => a - b).map((t) => ({ t, d: nyDate(t) }));
      if (cfg.sessions) {
        const keep = new Set([...new Set(axis.map((a) => a.d))].slice(-cfg.sessions));
        axis = axis.filter((a) => keep.has(a.d));
      }
      if (axis.length === 0) return { range, series: [], lots: [] };

      // Forward-filled closes per ticker on the shared axis.
      const closesAt = {};
      for (const t of tickers) {
        const pts = ranged[t];
        const out = new Array(axis.length).fill(null);
        let i = 0, last = null;
        for (let a = 0; a < axis.length; a++) {
          while (i < pts.length && (cfg.intraday ? pts[i].t <= axis[a].t : pts[i].d <= axis[a].d)) { last = pts[i].close; i++; }
          out[a] = last;
        }
        const first = out.findIndex((v) => v != null);
        for (let a = 0; a < first; a++) out[a] = out[first];
        closesAt[t] = out;
      }

      for (const l of lots) {
        if (!l.date) { l.start = 0; continue; }
        const idx = axis.findIndex((a) => a.d >= l.date);
        // Bought after the last bar (e.g. mid-week on the weekly Max view): show it on the latest point.
        l.start = idx !== -1 ? idx : (l.date <= nyDate(now) ? axis.length - 1 : Infinity);
      }

      const series = [];
      const refClose = new Map();
      let prevValue = null, value0 = 0, cumPurch = 0;
      for (let a = 0; a < axis.length; a++) {
        let value = 0, invested = 0, flow = 0;
        const purchases = [], perTicker = {};
        for (const l of lots) {
          if (a < l.start) continue;
          const c = closesAt[l.ticker]?.[a];
          if (c == null) continue;
          if (!refClose.has(l)) refClose.set(l, c);
          const v = l.shares * c;
          value += v;
          invested += l.shares * l.cost;
          if (a === l.start && a > 0) {
            // New money is what you paid, not the market price that day: shares bought at a
            // discount (an employee stock plan) start with a gain, and it counts as gain
            const paid = l.cost > 0 ? l.shares * l.cost : v;
            flow += paid;
            purchases.push({ ticker: l.ticker, date: l.date, shares: l.shares, amount: r2(paid), marketValue: r2(v), cost: r2(l.cost), inferred: l.inferred, initial: l.initial });
          }
          perTicker[l.ticker] = (perTicker[l.ticker] || 0) + l.shares * (c - refClose.get(l));
        }
        if (a === 0) value0 = value;
        cumPurch += flow;
        const chg = prevValue == null ? 0 : value - prevValue;
        const cumChg = value - value0;
        const cumMarket = cumChg - cumPurch;
        const base = value0 + cumPurch;
        const movers = Object.entries(perTicker)
          .filter(([, v]) => Math.abs(v) >= 0.01)
          .sort((x, y) => Math.abs(y[1]) - Math.abs(x[1]))
          .slice(0, 4)
          .map(([ticker, v]) => ({ ticker, chg: r2(v) }));
        series.push({
          t: axis[a].t, date: axis[a].d,
          value: r2(value), invested: r2(invested),
          chg: r2(chg), flow: r2(flow), marketChg: r2(chg - flow),
          marketChgPct: prevValue ? ((chg - flow) / prevValue) * 100 : 0,
          cumChg: r2(cumChg), cumChgPct: value0 ? (cumChg / value0) * 100 : null,
          cumPurch: r2(cumPurch), cumMarket: r2(cumMarket), cumMarketPct: base ? (cumMarket / base) * 100 : null,
          purchases, movers,
        });
        prevValue = value;
      }

      return {
        range, interval: cfg.interval, series,
        lots: lots.map((l) => ({ ticker: l.ticker, date: l.date, shares: l.shares, inferred: l.inferred, initial: l.initial })),
      };
    });

    res.json(data);
  } catch (e) {
    console.error("portfolio trend error:", e.message);
    res.status(500).json({ error: e.message });
  }
});

// ─── Ticker / company search (Research tab) ───────────────────────────────────
const SEARCH_TYPES = new Set(["EQUITY", "ETF", "MUTUALFUND", "INDEX"]);
// ─── Benchmark series for the portfolio trend ranges ──────────────────────────
// Closes for a benchmark (default SPY) over the same window and interval as
// /api/portfolio/trend, so the client can compare returns on a common % base.
app.get("/api/benchmark", async (req, res) => {
  try {
    const symbol = (req.query.symbol || "SPY").toUpperCase();
    const range = TREND_CONFIG[req.query.range] ? req.query.range : "1M";
    const cfg = TREND_CONFIG[range];
    const period1 = new Date(Date.now() - cfg.days * DAY_MS);
    const ttl = cfg.intraday ? 5 * 60 * 1000 : 60 * 60 * 1000;
    const data = await cached(`bench:${symbol}:${range}:${nyDate(period1)}`, ttl, async () => {
      const r = await yahooFinance.chart(symbol, { period1, interval: cfg.interval });
      return (r.quotes || []).filter((q) => q.close != null).map((q) => ({ t: new Date(q.date).getTime(), close: q.close }));
    });
    res.json({ symbol, range, data });
  } catch (e) {
    console.error("benchmark error:", e.message);
    res.status(500).json({ error: e.message });
  }
});

app.get("/api/search", async (req, res) => {
  try {
    const q = String(req.query.q || "").trim().slice(0, 60);
    if (!q) return res.json({ results: [] });
    const results = await cached(`search:${q.toLowerCase()}`, 10 * 60 * 1000, async () => {
      const r = await yahooFinance.search(q, { quotesCount: 12, newsCount: 0 }, { validateResult: false });
      return (r.quotes || [])
        .filter((x) => x.symbol && x.isYahooFinance !== false && SEARCH_TYPES.has(x.quoteType))
        .map((x) => ({
          symbol: x.symbol,
          name: x.longname || x.shortname || x.symbol,
          type: x.quoteType,
          exchange: x.exchDisp || x.exchange || "",
        }));
    });
    res.json({ results });
  } catch (e) {
    console.error("search error:", e.message);
    res.status(500).json({ error: e.message });
  }
});

app.get("/api/info", async (req, res) => {
  try {
    const symbol = req.query.symbol;
    if (!symbol) return res.status(400).json({ error: "symbol required" });
    const modules = ["assetProfile", "summaryDetail", "financialData", "defaultKeyStatistics", "price"];
    const result = await yahooFinance.quoteSummary(symbol, { modules });
    res.json(result);
  } catch (e) {
    console.error("info error:", e.message);
    res.status(500).json({ error: e.message });
  }
});

// ═══════════════════════════════════════════════════════════════════════════════
// MARKET RESEARCH ENDPOINTS
// ═══════════════════════════════════════════════════════════════════════════════

// ─── Indices: S&P, Nasdaq, Dow, Russell, VIX + intraday sparklines ────────────
app.get("/api/market/indices", async (req, res) => {
  try {
    const data = await cached("market:indices", 5 * 60 * 1000, async () => {
      const symbols = ["^GSPC", "^IXIC", "BTC-USD", "GC=F", "^VIX"];
      const quotes = await yahooFinance.quote(symbols);
      const qs = Array.isArray(quotes) ? quotes : [quotes];
      const day = 24 * 60 * 60 * 1000;
      // Preserve order from symbols[]
      const byOrder = symbols.map(sym => qs.find(q => q?.symbol === sym)).filter(Boolean);
      const results = await Promise.all(
        byOrder.map(async (q) => {
          let sparkline = [];
          try {
            const chart = await yahooFinance.chart(q.symbol, {
              period1: new Date(Date.now() - 2 * day),
              interval: "15m",
            });
            sparkline = (chart.quotes || [])
              .filter((p) => p.close != null)
              .slice(-60)
              .map((p) => ({ date: p.date, close: p.close }));
          } catch {}
          return {
            symbol: q.symbol,
            shortName: q.shortName || q.longName,
            price: q.regularMarketPrice,
            change: q.regularMarketChange,
            changePct: q.regularMarketChangePercent,
            previousClose: q.regularMarketPreviousClose,
            sparkline,
          };
        })
      );
      return results;
    });
    res.json(data);
  } catch (e) {
    console.error("indices error:", e.message);
    res.status(500).json({ error: e.message });
  }
});

// ─── Sector ETFs: 11 SPDR sectors ─────────────────────────────────────────────
app.get("/api/market/sectors", async (req, res) => {
  try {
    const data = await cached("market:sectors", 5 * 60 * 1000, async () => {
      const sectors = [
        { symbol: "XLK",  name: "Technology" },
        { symbol: "XLC",  name: "Communication" },
        { symbol: "XLY",  name: "Consumer Disc." },
        { symbol: "XLP",  name: "Consumer Staples" },
        { symbol: "XLF",  name: "Financials" },
        { symbol: "XLV",  name: "Health Care" },
        { symbol: "XLI",  name: "Industrials" },
        { symbol: "XLE",  name: "Energy" },
        { symbol: "XLU",  name: "Utilities" },
        { symbol: "XLB",  name: "Materials" },
        { symbol: "XLRE", name: "Real Estate" },
      ];
      const quotes = await yahooFinance.quote(sectors.map((s) => s.symbol));
      const qs = Array.isArray(quotes) ? quotes : [quotes];
      return sectors.map((s) => {
        const q = qs.find((x) => x.symbol === s.symbol) || {};
        return {
          symbol: s.symbol,
          name: s.name,
          price: q.regularMarketPrice,
          change: q.regularMarketChange,
          changePct: q.regularMarketChangePercent,
        };
      });
    });
    res.json(data);
  } catch (e) {
    console.error("sectors error:", e.message);
    res.status(500).json({ error: e.message });
  }
});

// ─── Movers: gainers / losers / most active ────────────────────────────────────
app.get("/api/market/movers", async (req, res) => {
  try {
    const data = await cached("market:movers", 15 * 60 * 1000, async () => {
      const ids = ["day_gainers", "day_losers", "most_actives"];
      const out = await Promise.all(
        ids.map(async (scrId) => {
          try {
            const r = await yahooFinance.screener({ scrIds: scrId, count: 10 });
            return (r.quotes || []).map((q) => ({
              symbol: q.symbol,
              shortName: q.shortName || q.longName,
              price: q.regularMarketPrice,
              change: q.regularMarketChange,
              changePct: q.regularMarketChangePercent,
              volume: q.regularMarketVolume,
              marketCap: q.marketCap,
            }));
          } catch (e) {
            console.error(`screener ${scrId} failed:`, e.message);
            return [];
          }
        })
      );
      return { gainers: out[0], losers: out[1], mostActive: out[2] };
    });
    res.json(data);
  } catch (e) {
    console.error("movers error:", e.message);
    res.status(500).json({ error: e.message });
  }
});

// ─── Trending: most-searched US tickers today ─────────────────────────────────
app.get("/api/market/trending", async (req, res) => {
  try {
    const data = await cached("market:trending", 30 * 60 * 1000, async () => {
      let symbols = [];
      try {
        const r = await yahooFinance.trendingSymbols("US");
        symbols = (r.quotes || []).map((q) => q.symbol).slice(0, 10);
      } catch (e) {
        console.error("trendingSymbols failed:", e.message);
        return [];
      }
      if (symbols.length === 0) return [];
      const quotes = await yahooFinance.quote(symbols);
      const qs = Array.isArray(quotes) ? quotes : [quotes];
      return qs.map((q) => ({
        symbol: q.symbol,
        shortName: q.shortName || q.longName,
        price: q.regularMarketPrice,
        changePct: q.regularMarketChangePercent,
        change: q.regularMarketChange,
      }));
    });
    res.json(data);
  } catch (e) {
    console.error("trending error:", e.message);
    res.status(500).json({ error: e.message });
  }
});

// ─── News: aggregated across supplied tickers ─────────────────────────────────
app.get("/api/market/news", async (req, res) => {
  try {
    const tickers = (req.query.tickers || "")
      .split(",").map((s) => s.trim()).filter(Boolean).slice(0, 12);
    const key = `market:news:${[...tickers].sort().join(",")}`;
    const data = await cached(key, 10 * 60 * 1000, async () => {
      if (tickers.length === 0) return [];
      const all = await Promise.all(
        tickers.map(async (t) => {
          try {
            const r = await yahooFinance.search(t, { newsCount: 3, quotesCount: 0 });
            return (r.news || []).map((n) => ({ ...n, ticker: t }));
          } catch {
            return [];
          }
        })
      );
      const flat = all.flat();
      // Dedupe by uuid
      const seen = new Set();
      const unique = flat.filter((n) => {
        if (!n.uuid || seen.has(n.uuid)) return false;
        seen.add(n.uuid);
        return true;
      });
      // Sort by publish time desc, take top 15
      unique.sort((a, b) => (b.providerPublishTime?.getTime?.() || b.providerPublishTime || 0) -
                            (a.providerPublishTime?.getTime?.() || a.providerPublishTime || 0));
      return unique.slice(0, 15).map((n) => {
        const ts = n.providerPublishTime;
        const ms = ts instanceof Date ? ts.getTime() : typeof ts === "number" ? ts * 1000 : null;
        return {
          uuid: n.uuid,
          title: n.title,
          publisher: n.publisher,
          link: n.link,
          publishedAt: ms,
          ticker: n.ticker,
          thumbnail: n.thumbnail?.resolutions?.[0]?.url || null,
        };
      });
    });
    res.json(data);
  } catch (e) {
    console.error("news error:", e.message);
    res.status(500).json({ error: e.message });
  }
});

// ─── Portfolio stats: batched 52w highs/lows + avg volume for insights ────────
app.get("/api/market/portfolio-stats", async (req, res) => {
  try {
    const tickers = (req.query.tickers || "")
      .split(",").map((s) => s.trim()).filter(Boolean).slice(0, 30);
    if (tickers.length === 0) return res.json({});
    const key = `market:pstats:${[...tickers].sort().join(",")}`;
    const data = await cached(key, 60 * 60 * 1000, async () => {
      const quotes = await yahooFinance.quote(tickers);
      const qs = Array.isArray(quotes) ? quotes : [quotes];
      const out = {};
      for (const q of qs) {
        if (!q?.symbol) continue;
        out[q.symbol] = {
          fiftyTwoWeekHigh: q.fiftyTwoWeekHigh,
          fiftyTwoWeekLow: q.fiftyTwoWeekLow,
          fiftyDayAverage: q.fiftyDayAverage,
          twoHundredDayAverage: q.twoHundredDayAverage,
          averageDailyVolume10Day: q.averageDailyVolume10Day,
          averageDailyVolume3Month: q.averageDailyVolume3Month,
          regularMarketVolume: q.regularMarketVolume,
          beta: q.beta,
        };
      }
      return out;
    });
    res.json(data);
  } catch (e) {
    console.error("portfolio-stats error:", e.message);
    res.status(500).json({ error: e.message });
  }
});

// ─── Sector constituents: top 5 by market cap ─────────────────────────────────
const SECTOR_TOP_CONSTITUENTS = {
  XLK:  ["AAPL", "MSFT", "NVDA", "AVGO", "ORCL"],
  XLC:  ["META", "GOOGL", "NFLX", "DIS",  "CMCSA"],
  XLY:  ["AMZN", "TSLA", "MCD",  "HD",    "LOW"],
  XLP:  ["WMT",  "COST", "PG",   "KO",    "PEP"],
  XLF:  ["BRK-B","JPM",  "V",    "MA",    "BAC"],
  XLV:  ["LLY",  "UNH",  "JNJ",  "ABBV",  "MRK"],
  XLI:  ["GE",   "CAT",  "RTX",  "UBER",  "HON"],
  XLE:  ["XOM",  "CVX",  "COP",  "WMB",   "EOG"],
  XLU:  ["NEE",  "SO",   "DUK",  "CEG",   "AEP"],
  XLB:  ["LIN",  "SHW",  "ECL",  "APD",   "FCX"],
  XLRE: ["PLD",  "AMT",  "WELL", "EQIX",  "SPG"],
};

app.get("/api/market/sector-constituents", async (req, res) => {
  try {
    const sector = req.query.sector;
    const tickers = SECTOR_TOP_CONSTITUENTS[sector];
    if (!tickers) return res.status(400).json({ error: "unknown sector" });

    const data = await cached(`market:constituents:${sector}`, 5 * 60 * 1000, async () => {
      const quotes = await yahooFinance.quote(tickers);
      const qs = Array.isArray(quotes) ? quotes : [quotes];
      return tickers.map((sym) => {
        const q = qs.find((x) => x.symbol === sym) || {};
        return {
          symbol: sym,
          shortName: q.longName || q.shortName || sym,
          price: q.regularMarketPrice,
          change: q.regularMarketChange,
          changePct: q.regularMarketChangePercent,
          marketCap: q.marketCap,
        };
      });
    });
    res.json(data);
  } catch (e) {
    console.error("constituents error:", e.message);
    res.status(500).json({ error: e.message });
  }
});

// ─── Cache inspection / invalidation ──────────────────────────────────────────
app.post("/api/market/cache/clear", (req, res) => {
  cache.clear();
  res.json({ ok: true, cleared: true });
});

// ─── Ticker profiles (name / sector) ──────────────────────────────────────────
// Used to fill in the sector for holdings added by hand or by CSV import.
app.get("/api/profile", async (req, res) => {
  const symbols = (req.query.symbols || "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 100);
  const out = {};
  await Promise.all(symbols.map(async (symbol) => {
    try {
      out[symbol] = await cached(`profile:${symbol}`, 7 * 24 * 60 * 60 * 1000, async () => {
        const r = await yahooFinance.quoteSummary(symbol, { modules: ["price", "assetProfile"] })
          .catch(() => yahooFinance.quoteSummary(symbol, { modules: ["price"] }));
        const type = r.price?.quoteType || null;
        return {
          name: r.price?.longName || r.price?.shortName || null,
          type,
          sector: r.assetProfile?.sector || (type === "ETF" ? "ETF" : type === "MUTUALFUND" ? "Fund" : null),
        };
      });
    } catch (e) {
      console.error(`profile error (${symbol}):`, e.message);
      out[symbol] = null;
    }
  }));
  res.json(out);
});

// ─── Settings (data/settings.json) ────────────────────────────────────────────
// earliestPurchaseDate: estimated purchase dates are never placed before this.
const SETTINGS_FILE = path.join(DATA_DIR, "settings.json");
const SETTINGS_DEFAULTS = { earliestPurchaseDate: null };
async function readSettings() {
  try { return { ...SETTINGS_DEFAULTS, ...JSON.parse(await fs.readFile(SETTINGS_FILE, "utf8")) }; }
  catch { return { ...SETTINGS_DEFAULTS }; }
}
app.get("/api/settings", async (_req, res) => res.json(await readSettings()));
app.put("/api/settings", async (req, res) => {
  try {
    const next = { ...(await readSettings()) };
    if ("earliestPurchaseDate" in (req.body || {})) {
      const d = req.body.earliestPurchaseDate;
      if (d !== null && !/^\d{4}-\d{2}-\d{2}$/.test(d)) return res.status(400).json({ error: "earliestPurchaseDate must be YYYY-MM-DD or null" });
      next.earliestPurchaseDate = d;
    }
    await fs.mkdir(path.dirname(SETTINGS_FILE), { recursive: true });
    await fs.writeFile(SETTINGS_FILE, JSON.stringify(next, null, 2) + "\n");
    res.json(next);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ─── Holdings file (source of truth) ──────────────────────────────────────────
// Holdings live in data/holdings.json so they can be edited by hand (or from chat)
// and every browser sees the same positions. Only durable fields are stored;
// prices are fetched live by the client.
const HOLDINGS_FILE = path.join(DATA_DIR, "holdings.json");
const HOLDING_FIELDS = ["id", "ticker", "shares", "costBasis", "name", "sector", "account", "purchaseDate", "adds", "dates", "dateManual"];

const cleanHolding = (h) =>
  Object.fromEntries(HOLDING_FIELDS.filter((k) => h[k] !== undefined && h[k] !== null).map((k) => [k, h[k]]));

app.get("/api/holdings", async (_req, res) => {
  try {
    const [raw, stat] = await Promise.all([fs.readFile(HOLDINGS_FILE, "utf8"), fs.stat(HOLDINGS_FILE)]);
    const holdings = JSON.parse(raw);
    if (!Array.isArray(holdings)) throw new Error("holdings.json must contain an array");
    res.json({ holdings, mtime: stat.mtimeMs });
  } catch (e) {
    if (e.code === "ENOENT") return res.status(404).json({ error: "no holdings file" });
    console.error("holdings read error:", e.message);
    res.status(500).json({ error: e.message });
  }
});

app.put("/api/holdings", async (req, res) => {
  try {
    const list = req.body?.holdings;
    if (!Array.isArray(list)) return res.status(400).json({ error: "holdings array required" });
    for (const h of list) {
      if (!h?.ticker || !Number.isFinite(Number(h.shares)) || !Number.isFinite(Number(h.costBasis)))
        return res.status(400).json({ error: `invalid holding: ${JSON.stringify(h)}` });
    }
    // Refuse to overwrite edits made to the file since this client loaded it
    // (e.g. holdings.json was updated by hand while a browser tab was open).
    const baseMtime = req.body?.baseMtime;
    if (baseMtime != null) {
      try {
        const cur = await fs.stat(HOLDINGS_FILE);
        if (cur.mtimeMs !== baseMtime)
          return res.status(409).json({ error: "holdings.json changed on disk — reload the page" });
      } catch (e) {
        if (e.code !== "ENOENT") throw e;
      }
    }
    const cleaned = list.map(cleanHolding);
    const out = "[\n" + cleaned.map((h) => "  " + JSON.stringify(h)).join(",\n") + "\n]\n";
    await fs.mkdir(path.dirname(HOLDINGS_FILE), { recursive: true });
    const tmp = HOLDINGS_FILE + ".tmp";
    await fs.writeFile(tmp, out);
    await fs.rename(tmp, HOLDINGS_FILE);
    const stat = await fs.stat(HOLDINGS_FILE);
    res.json({ ok: true, count: cleaned.length, mtime: stat.mtimeMs });
  } catch (e) {
    console.error("holdings write error:", e.message);
    res.status(500).json({ error: e.message });
  }
});

// ─── Data stores (expenses, accounts) ─────────────────────────────────────────
// Each store is one JSON file under data/. Writes carry the mtime the client last
// saw so a stale browser tab can't overwrite newer data (same as holdings).
const STORES = {
  transactions: "expenses/transactions.json",
  rules: "expenses/rules.json",
  merchants: "expenses/merchants.json",
  profile: "expenses/profile.json",
  accounts: "accounts.json",
};
const storePath = (name) => path.join(DATA_DIR, STORES[name]);
// One record per line for arrays so the files diff and read well
const serialize = (data) => Array.isArray(data)
  ? "[\n" + data.map((x) => "  " + JSON.stringify(x)).join(",\n") + "\n]\n"
  : JSON.stringify(data, null, 2) + "\n";

app.get("/api/store/:name", async (req, res) => {
  if (!STORES[req.params.name]) return res.status(404).json({ error: "unknown store" });
  try {
    const [raw, stat] = await Promise.all([fs.readFile(storePath(req.params.name), "utf8"), fs.stat(storePath(req.params.name))]);
    res.json({ data: JSON.parse(raw), mtime: stat.mtimeMs });
  } catch (e) {
    if (e.code === "ENOENT") return res.json({ data: null, mtime: null });
    res.status(500).json({ error: e.message });
  }
});

app.put("/api/store/:name", express.json({ limit: "20mb" }), async (req, res) => {
  const name = req.params.name;
  if (!STORES[name]) return res.status(404).json({ error: "unknown store" });
  try {
    const file = storePath(name);
    const { data, baseMtime } = req.body || {};
    if (data === undefined) return res.status(400).json({ error: "data required" });
    if (baseMtime !== undefined) {
      try {
        const cur = await fs.stat(file);
        if (cur.mtimeMs !== baseMtime) return res.status(409).json({ error: `${STORES[name]} changed on disk — reload the page` });
      } catch (e) { if (e.code !== "ENOENT") throw e; }
    }
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file + ".tmp", serialize(data));
    await fs.rename(file + ".tmp", file);
    res.json({ ok: true, mtime: (await fs.stat(file)).mtimeMs });
  } catch (e) {
    console.error(`store ${name} write error:`, e.message);
    res.status(500).json({ error: e.message });
  }
});

// Snapshot the expense stores before a bulk change (AI review import): data/backups/<stamp>/
app.post("/api/store-backup", async (req, res) => {
  try {
    const label = String(req.body?.label || "backup").replace(/[^a-z0-9-]/gi, "").slice(0, 30) || "backup";
    const dir = path.join(DATA_DIR, "backups", `${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}-${label}`);
    await fs.mkdir(dir, { recursive: true });
    const names = ["transactions", "rules", "merchants"];
    for (const n of names) await fs.copyFile(storePath(n), path.join(dir, path.basename(STORES[n]))).catch((e) => { if (e.code !== "ENOENT") throw e; });
    res.json({ ok: true, dir: path.relative(DATA_DIR, dir) });
  } catch (e) {
    console.error("backup error:", e.message);
    res.status(500).json({ error: e.message });
  }
});

// ─── Statement inbox (data/inbox) ─────────────────────────────────────────────
// Drop bank/card CSVs into data/inbox; the app imports them on load and the
// server then moves them to data/inbox/imported.
const INBOX = path.join(DATA_DIR, "inbox");
app.get("/api/inbox", async (_req, res) => {
  try {
    await fs.mkdir(INBOX, { recursive: true });
    const names = (await fs.readdir(INBOX)).filter((n) => /\.csv$/i.test(n));
    const files = await Promise.all(names.map(async (name) => ({ name, text: await fs.readFile(path.join(INBOX, name), "utf8") })));
    res.json({ files });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.post("/api/inbox/done", async (req, res) => {
  try {
    const done = path.join(INBOX, "imported");
    await fs.mkdir(done, { recursive: true });
    for (const name of req.body?.names || []) {
      if (name.includes("/") || name.includes("\\")) continue;
      const stamp = new Date().toISOString().slice(0, 10);
      await fs.rename(path.join(INBOX, name), path.join(done, `${stamp} ${name}`)).catch(() => {});
    }
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ─── AI (optional) ────────────────────────────────────────────────────────────
// Add an Anthropic key in Settings (or ANTHROPIC_API_KEY in .env). It never reaches the browser.
const AI_MODEL = () => process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5";
app.get("/api/ai/status", (_req, res) => res.json({ enabled: !!process.env.ANTHROPIC_API_KEY, model: AI_MODEL() }));
app.post("/api/ai", express.json({ limit: "5mb" }), async (req, res) => {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return res.status(400).json({ error: "Add an Anthropic key in Settings → Connections & keys to use AI features." });
  try {
    const { system, messages, maxTokens = 1500 } = req.body || {};
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: AI_MODEL(), max_tokens: maxTokens, system, messages }),
    });
    const body = await r.json();
    if (!r.ok) return res.status(r.status).json({ error: body?.error?.message || `Anthropic API error ${r.status}` });
    res.json({ text: (body.content || []).filter((c) => c.type === "text").map((c) => c.text).join("\n") });
  } catch (e) {
    console.error("ai error:", e.message);
    res.status(500).json({ error: e.message });
  }
});

// ─── Start ────────────────────────────────────────────────────────────────────
// `node server/index.js` starts on PORT (3001). The desktop app calls startServer
// itself with a free port, 127.0.0.1 only, and Keychain encryption for keys.
export function startServer({ port = PORT, host = process.env.HOST || "127.0.0.1", encrypt, decrypt, isApp = false, version = null } = {}) {
  registerConfig(app, DATA_DIR, { encrypt, decrypt, isApp, version });
  registerPlaid(app, DATA_DIR);

  app.get("/api/health", (_req, res) => res.json({ ok: true }));

  // After `vite build`, serve the dashboard from this server so the whole app runs
  // on one port. In development Vite serves the UI and proxies /api here instead.
  const DIST_DIR = path.join(ROOT, "dist");
  app.use(express.static(DIST_DIR));
  app.use((req, res, next) => {
    if (req.method !== "GET" || req.path.startsWith("/api")) return next();
    res.sendFile(path.join(DIST_DIR, "index.html"), (err) => err && next());
  });

  return new Promise((resolve, reject) => {
    const server = app.listen(port, host, () => {
      const actual = server.address().port;
      console.log(`✓ Ledger ready on http://${host === "127.0.0.1" ? "localhost" : host}:${actual} (data: ${DATA_DIR})`);
      resolve({ server, port: actual });
    });
    server.on("error", reject);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) startServer();
