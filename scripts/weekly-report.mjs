#!/usr/bin/env node
// ─── Weekly report ────────────────────────────────────────────────────────────
// Builds a weekly summary of spending and holdings from Ledger's data folder:
//   <out>/email.html          email-safe summary (inline styles, table "charts")
//   <out>/report-<end>.html   full report with dropdowns and SVG charts (no JS)
//   <out>/summary.json        the numbers, plus movers' headlines for notes
//
// Reads the installed app's data (~/Library/Application Support/Ledger/data) when
// it exists, else this repo's data/ folder. LEDGER_DATA_DIR overrides both. The app
// syncs banks itself while it's open; the report says when that last happened.
//
// Usage: node scripts/weekly-report.mjs [--end YYYY-MM-DD] [--out DIR] [--history DIR] [--sync]
//   --end   last day of the week (default: yesterday). The week is the 7 days
//           ending then, so a Sunday-morning run covers Sunday to Saturday.
//   --out   output folder (default: data/reports in this repo)
//   --history  folder of holdings-<date>.json share counts, for buys and sells
//           (default: data/reports/history)
//   --sync  ask a dev server (http://127.0.0.1:3001) to sync first; skipped when
//           reading the installed app's data, which the app keeps synced
// Optional <out>/notes.json: { "TICKER": "Why it moved, one or two sentences." }
// is shown next to that mover.
//
// Data stays local; only ticker symbols are sent to Yahoo Finance for prices and news.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import YahooFinance from "yahoo-finance2";
import { analyze, investedOf } from "../src/lib/expenses/engine.js";
import { spendByCategory, spendOf, generalOf, recurringCharges, typical, addDays, parseDay, isoDate } from "../src/lib/expenses/stats.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const APP_DATA = path.join(os.homedir(), "Library", "Application Support", "Ledger", "data");
const DATA = process.env.LEDGER_DATA_DIR || (fs.existsSync(path.join(APP_DATA, "expenses", "transactions.json")) ? APP_DATA : path.join(ROOT, "data"));
const REPORTS = path.join(ROOT, "data", "reports"); // reports stay in the repo folder, never in the app's data
const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : null; };
const END = arg("end") || addDays(isoDate(new Date()), -1);
const OUT = arg("out") || REPORTS;
const WEEKS = 13; // this week plus 12 before it
const read = (f, fallback) => { try { return JSON.parse(fs.readFileSync(path.join(DATA, f), "utf8")); } catch { return fallback; } };

// ─── Formatting ───────────────────────────────────────────────────────────────
const usd = (n, d = 0) => (n < 0 ? "−" : "") + "$" + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const sUsd = (n, d = 0) => (n > 0 ? "+" : n < 0 ? "−" : "") + "$" + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = (n, d = 1) => (n == null || !isFinite(n) ? "—" : (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n).toFixed(d) + "%");
const day = (s, o = { month: "short", day: "numeric" }) => parseDay(s).toLocaleDateString("en-US", o);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
// Editorial palette: warm paper, ink, hairline rules, terracotta accent
const C = { text: "#24211c", muted: "#7d7360", line: "#d9ceb8", soft: "#efe7d6", paper: "#f7f2e8", up: "#2f6b3f", down: "#a3392b", bar: "#9c4a2f", bar2: "#d4c8af", spy: "#8a7f6c" };
const tone = (n) => (n > 0 ? C.up : n < 0 ? C.down : C.muted);

// ─── Optional: sync banks through a running Ledger ───────────────────────────
async function trySync() {
  if (DATA === APP_DATA) return null; // the app syncs itself, and its server only answers its own window
  try {
    const r = await fetch("http://127.0.0.1:3001/api/plaid/sync", { method: "POST", headers: { "content-type": "application/json" }, body: "{}", signal: AbortSignal.timeout(60000) });
    return r.ok ? "synced" : `sync refused (${r.status})`;
  } catch { return "Ledger not running"; }
}

// ─── Spending ─────────────────────────────────────────────────────────────────
function spending() {
  const txns = read("expenses/transactions.json", []);
  const profile = read("expenses/profile.json", {});
  const names = read("expenses/merchants.json", {});
  const rows = analyze(txns, profile, names);
  const lastData = rows.reduce((m, r) => (r.t.date > m ? r.t.date : m), "");

  const weeks = Array.from({ length: WEEKS }, (_, i) => {
    const end = addDays(END, -7 * (WEEKS - 1 - i)), start = addDays(end, -6);
    const rs = rows.filter((r) => r.t.date >= start && r.t.date <= end);
    const by = spendByCategory(rs), general = generalOf(rs);
    return { start, end, rows: rs, byCategory: by, total: Math.max(0, Object.values(by).reduce((a, b) => a + b, 0) - general) };
  });
  const week = weeks.at(-1), prev = weeks.at(-2), prior8 = weeks.slice(-9, -1);
  const avg8 = prior8.reduce((s, w) => s + w.total, 0) / prior8.length;
  const avgCat = {};
  for (const w of prior8) for (const [c, v] of Object.entries(w.byCategory)) avgCat[c] = (avgCat[c] || 0) + v / prior8.length;
  const cats = [...new Set([...Object.keys(week.byCategory), ...Object.keys(avgCat)])]
    .map((c) => ({ c, now: week.byCategory[c] || 0, prev: prev.byCategory[c] || 0, avg: avgCat[c] || 0 }))
    .filter((x) => Math.abs(x.now) > 0.5 || x.avg > 0.5)
    .sort((a, b) => b.now - a.now || b.avg - a.avg);
  const charges = (rs) => rs.filter((r) => spendOf(r) !== 0).sort((a, b) => spendOf(b) - spendOf(a));
  const firstSeen = new Map();
  for (const r of [...rows].sort((a, b) => a.t.date.localeCompare(b.t.date))) if (!firstSeen.has(r.merchant)) firstSeen.set(r.merchant, r.t.date);
  const newMerchants = charges(week.rows).filter((r) => firstSeen.get(r.merchant) >= week.start);
  const recurring = recurringCharges(rows);
  const recurringNames = new Set(recurring.map((x) => x.merchant));
  const recurringThisWeek = charges(week.rows).filter((r) => recurringNames.has(r.merchant));
  const sum = (rs, type) => rs.filter((r) => r.type === type).reduce((s, r) => s + r.amount, 0);

  // Month to date (the month of END), compared with past months (no budgets)
  const month = END.slice(0, 7), dayOfMonth = +END.slice(8, 10);
  const daysIn = new Date(+month.slice(0, 4), +month.slice(5, 7), 0).getDate();
  const mRows = rows.filter((r) => r.month === month && r.t.date <= END);
  const mBy = spendByCategory(mRows), mTotal = Object.values(mBy).reduce((a, b) => a + b, 0);
  const typ = typical(rows, month, 3);
  const toDay = (m) => spendByCategory(rows.filter((r) => r.month === m && +r.t.date.slice(8, 10) <= dayOfMonth));
  // Typical spend by this day of the month: average of the prior 3 months' spend to the same day
  const typToDate = typ ? typ.months.reduce((s, m) => s + Object.values(toDay(m)).reduce((a, b) => a + b, 0), 0) / typ.months.length : null;
  const shift = (m, n) => { const d = parseDay(m + "-15"); d.setMonth(d.getMonth() + n); return isoDate(d).slice(0, 7); };
  const lastMonth = shift(month, -1);
  const lmFull = spendByCategory(rows.filter((r) => r.month === lastMonth)), lmToDay = toDay(lastMonth);
  // Last 7 months (this one so far), overall and by category
  const months = [];
  for (let i = 6; i >= 0; i--) {
    const m = shift(month, -i);
    const by = spendByCategory(rows.filter((r) => r.month === m && (m !== month || r.t.date <= END)));
    months.push({ m, by, total: Object.values(by).reduce((a, b) => a + b, 0), partial: m === month });
  }
  const monthCats = [...new Set([...Object.keys(mBy), ...Object.keys(lmFull), ...Object.keys(typ?.byCategory || {})])]
    .map((c) => ({ c, now: mBy[c] || 0, lastToDay: lmToDay[c] || 0, lastFull: lmFull[c] || 0, avg3: typ?.byCategory[c] || 0 }))
    .filter((x) => x.now > 0.5 || x.lastFull > 0.5 || x.avg3 > 0.5)
    .sort((a, b) => b.now - a.now || b.avg3 - a.avg3);

  return {
    lastData, stale: lastData < END, weeks, week, prev, avg8, cats, charges, newMerchants, recurring, recurringThisWeek,
    income: sum(week.rows, "income"), invested: investedOf(week.rows),
    month: { key: month, lastMonth, dayOfMonth, daysIn, total: mTotal, typToDate, lastToDay: Object.values(lmToDay).reduce((a, b) => a + b, 0), cats: monthCats, rows: mRows, months },
  };
}

// ─── Holdings ─────────────────────────────────────────────────────────────────
async function holdings() {
  const yf = new YahooFinance({ suppressNotices: ["yahooSurvey"] });
  const list = read("holdings.json", []).filter((h) => h.ticker && h.shares > 0);
  const start = addDays(END, -7);
  const period1 = parseDay(addDays(END, -7 * WEEKS - 7));
  // Cash sweeps (Merrill's "DEPOSIT") have no market price: counted at their balance
  const isCash = (h) => /^(DEPOSIT|CASH|SWEEP|MMDA)$/i.test(h.ticker);
  const symbols = [...new Set([...list.filter((h) => !isCash(h)).map((h) => h.ticker), "SPY"])];
  const series = {}, missing = [];
  await Promise.all(symbols.map(async (s) => {
    try {
      const r = await yf.chart(s, { period1, period2: parseDay(addDays(END, 1)), interval: "1d" });
      series[s] = (r.quotes || []).filter((q) => q.close != null).map((q) => ({ d: isoDate(new Date(q.date)), c: q.close }));
      if (!series[s].length) missing.push(s);
    } catch { missing.push(s); }
  }));
  const closeOn = (s, d) => { const q = series[s]; if (!q?.length) return null; let v = null; for (const x of q) { if (x.d <= d) v = x.c; else break; } return v; };

  const rows = list.map((h) => {
    const p1 = closeOn(h.ticker, END), p0 = closeOn(h.ticker, start);
    const price = p1 ?? h.costBasis, prior = p0 ?? price;
    const value = price * h.shares, cost = (h.costBasis || 0) * h.shares;
    return { ...h, price, value, change: (price - prior) * h.shares, ret: prior ? (price / prior - 1) * 100 : 0,
      gain: value - cost, gainPct: cost ? (value / cost - 1) * 100 : null, priced: p1 != null, cash: isCash(h) };
  });
  const total = rows.reduce((s, r) => s + r.value, 0), change = rows.reduce((s, r) => s + r.change, 0);
  rows.forEach((r) => { r.weight = total ? (r.value / total) * 100 : 0; });
  const spy0 = closeOn("SPY", start), spy1 = closeOn("SPY", END);

  // Weekly values with today's shares (an estimate: past trades aren't recorded)
  const weekEnds = Array.from({ length: WEEKS + 1 }, (_, i) => addDays(END, -7 * (WEEKS - i)));
  const weekly = weekEnds.map((d) => ({ d, value: rows.reduce((s, r) => s + (closeOn(r.ticker, d) ?? r.price) * r.shares, 0), spy: closeOn("SPY", d) }));
  // Daily values for the chart, indexed to 100 at the start
  const days = (series.SPY || []).map((x) => x.d).filter((d) => d >= weekEnds[0] && d <= END);
  const daily = days.map((d) => ({ d, value: rows.reduce((s, r) => s + (closeOn(r.ticker, d) ?? r.price) * r.shares, 0), spy: closeOn("SPY", d) }));

  const priced = rows.filter((r) => r.priced);
  const byRet = [...priced].sort((a, b) => b.ret - a.ret);
  const up = byRet.slice(0, 3), down = byRet.slice(-3).reverse();
  const top10 = [...rows].filter((r) => !r.cash).sort((a, b) => b.value - a.value).slice(0, 10);
  // Headlines for the top 10 and the biggest movers
  const withNews = [...new Set([...top10, ...up, ...down])];
  await Promise.all(withNews.map(async (m) => {
    try {
      const r = await yf.search(m.ticker, { newsCount: 8, quotesCount: 0 });
      const from = parseDay(addDays(start, -1)).getTime(), to = parseDay(addDays(END, 1)).getTime();
      m.news = (r.news || []).map((n) => ({ title: n.title, publisher: n.publisher, link: n.link,
        t: n.providerPublishTime instanceof Date ? n.providerPublishTime.getTime() : (n.providerPublishTime || 0) * 1000 }))
        .filter((n) => n.t >= from && n.t <= to).slice(0, 4);
    } catch { m.news = []; }
  }));

  // Market summary for the week
  const MARKETS = [["^GSPC", "S&P 500"], ["^IXIC", "Nasdaq"], ["BTC-USD", "Bitcoin"], ["CL=F", "Oil (WTI)"], ["^TNX", "10-year Treasury yield"]];
  const market = await Promise.all(MARKETS.map(async ([sym, name]) => {
    try {
      const r = await yf.chart(sym, { period1: parseDay(addDays(END, -14)), period2: parseDay(addDays(END, 1)), interval: "1d" });
      const q = (r.quotes || []).filter((x) => x.close != null).map((x) => ({ d: isoDate(new Date(x.date)), c: x.close }));
      const at = (d) => { let v = null; for (const x of q) { if (x.d <= d) v = x.c; else break; } return v; };
      const now = at(END), then = at(start);
      return { sym, name, now, change: now != null && then != null ? (sym === "^TNX" ? (now - then) * 100 : (now / then - 1) * 100) : null, bps: sym === "^TNX" };
    } catch { return { sym, name, now: null, change: null }; }
  }));

  // Buys and sells: compare share counts with the last weekly snapshot
  const histDir = arg("history") || path.join(REPORTS, "history");
  fs.mkdirSync(histDir, { recursive: true });
  const saved = fs.readdirSync(histDir).filter((f) => /^holdings-\d{4}-\d{2}-\d{2}\.json$/.test(f) && f.slice(9, 19) < END).sort();
  const prevFile = saved.filter((f) => f.slice(9, 19) <= start).at(-1) || saved[0]; // from before the week began, if there is one
  // By ticker across accounts, so renaming an account or moving shares isn't a trade
  const byTicker = (hs) => {
    const m = new Map();
    for (const h of hs) m.set(h.ticker, { ...h, shares: (m.get(h.ticker)?.shares || 0) + h.shares });
    return m;
  };
  let trades = null, since = null;
  if (prevFile) {
    since = prevFile.slice(9, 19);
    const before = byTicker(JSON.parse(fs.readFileSync(path.join(histDir, prevFile), "utf8")));
    const after = byTicker(list);
    trades = [];
    for (const k of new Set([...before.keys(), ...after.keys()])) {
      const b = before.get(k)?.shares || 0, a = after.get(k)?.shares || 0, h = after.get(k) || before.get(k);
      if (Math.abs(a - b) < 1e-6 || isCash(h)) continue;
      const price = rows.find((r) => r.ticker === k)?.price ?? h.costBasis ?? 0;
      trades.push({ ticker: h.ticker, name: h.name, account: h.account, from: b, to: a, delta: a - b, value: (a - b) * price, kind: b === 0 ? "New position" : a === 0 ? "Sold out" : a > b ? "Bought more" : "Sold some" });
    }
    trades.sort((x, y) => Math.abs(y.value) - Math.abs(x.value));
  }
  fs.writeFileSync(path.join(histDir, `holdings-${END}.json`), JSON.stringify(list.map(({ ticker, shares, account, name, costBasis }) => ({ ticker, shares, account, name, costBasis }))));

  return { rows: rows.sort((a, b) => b.value - a.value), total, change, ret: total - change ? (change / (total - change)) * 100 : 0,
    spyRet: spy0 && spy1 ? (spy1 / spy0 - 1) * 100 : null, weekly, daily, top10, up, down, movers: withNews, market, trades, since, missing };
}

// ─── Net worth ────────────────────────────────────────────────────────────────
function netWorth(invest) {
  const a = read("accounts.json", { accounts: [], snapshots: [] });
  const accts = (a.accounts || []).map((x) => ({ ...x, signed: x.type === "debt" ? -Math.abs(x.balance || 0) : (x.balance || 0) }));
  const total = invest + accts.reduce((s, x) => s + x.signed, 0);
  const snaps = (a.snapshots || []).filter((x) => x.month && x.netWorth != null).sort((x, y) => x.month.localeCompare(y.month)).slice(-12);
  return { accts, total, snapshots: snaps };
}

// ─── Charts ───────────────────────────────────────────────────────────────────
// Email: horizontal bars made of table cells (Gmail strips SVG and scripts).
// Report: inline SVG
function svgLine(points, { w = 640, h = 180, series, fmtY = (v) => v.toFixed(0), labels }) {
  const all = points.flatMap((p) => series.map((s) => p[s.key])).filter((v) => v != null);
  let lo = Math.min(...all), hi = Math.max(...all); const pad = (hi - lo) * 0.08 || 1; lo -= pad; hi += pad;
  const L = 44, R = 10, T = 12, B = 26, X = (i) => L + (i / Math.max(1, points.length - 1)) * (w - L - R), Y = (v) => T + (1 - (v - lo) / (hi - lo)) * (h - T - B);
  const grid = [0, 0.5, 1].map((f) => { const v = lo + f * (hi - lo); return `<line x1="${L}" x2="${w - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="${C.line}"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end" font-size="14" fill="${C.muted}">${fmtY(v)}</text>`; }).join("");
  const ticks = (labels || []).map(([i, t]) => `<text x="${X(i)}" y="${h - 6}" text-anchor="${i === 0 ? "start" : i === points.length - 1 ? "end" : "middle"}" font-size="14" fill="${C.muted}">${esc(t)}</text>`).join("");
  const lines = series.map((s) => `<polyline fill="none" stroke="${s.color}" stroke-width="${s.width || 2}" ${s.dash ? `stroke-dasharray="${s.dash}"` : ""} points="${points.map((p, i) => p[s.key] == null ? "" : `${X(i).toFixed(1)},${Y(p[s.key]).toFixed(1)}`).join(" ")}"/>`).join("");
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img">${grid}${ticks}${lines}</svg>`;
}
function svgBars(items, { w = 640, h = 160, fmtY = usd, avg }) {
  const max = Math.max(...items.map((x) => x.v), avg || 0, 1);
  const L = 64, R = 8, T = 12, B = 26, bw = (w - L - R) / items.length, Y = (v) => T + (1 - v / max) * (h - T - B);
  const bars = items.map((x, i) => `<rect x="${(L + i * bw + bw * 0.15).toFixed(1)}" y="${Y(Math.max(0, x.v)).toFixed(1)}" width="${(bw * 0.7).toFixed(1)}" height="${(h - B - Y(Math.max(0, x.v))).toFixed(1)}" rx="2" fill="${x.color || C.bar2}"><title>${esc(x.label)}: ${fmtY(x.v)}</title></rect>` +
    (x.tick ? `<text x="${(L + i * bw + bw / 2).toFixed(1)}" y="${h - 6}" text-anchor="middle" font-size="14" fill="${C.muted}">${esc(x.tick)}</text>` : "")).join("");
  const avgLine = avg ? `<line x1="${L}" x2="${w - R}" y1="${Y(avg)}" y2="${Y(avg)}" stroke="${C.text}" stroke-dasharray="4 4"/><text x="${w - R}" y="${Y(avg) - 4}" text-anchor="end" font-size="14" fill="${C.text}">8-week avg ${fmtY(avg)}</text>` : "";
  const grid = [0, 0.5, 1].map((f) => `<line x1="${L}" x2="${w - R}" y1="${Y(max * f)}" y2="${Y(max * f)}" stroke="${C.line}"/><text x="${L - 6}" y="${Y(max * f) + 4}" text-anchor="end" font-size="14" fill="${C.muted}">${fmtY(max * f)}</text>`).join("");
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img">${grid}${bars}${avgLine}</svg>`;
}

// ─── Report style ─────────────────────────────────────────────────────────────
const REPORT_CSS = `
:root{--text:${C.text};--muted:${C.muted};--line:${C.line};--soft:${C.soft};--accent:${C.bar};--paper:${C.paper}}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--text);font:17px/1.5 "Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;-webkit-text-size-adjust:100%}
main{max-width:720px;margin:0 auto;padding:20px 16px 40px}
.sans,.eyebrow,.tile .k,.tile .s,.fresh,summary .s,.tbl,.leg,.small,.pill,h3{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif}
.eyebrow{font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--muted)}
h1{font-size:38px;line-height:1.1;font-weight:400;font-style:italic;margin:4px 0 6px;letter-spacing:-.01em}
h2{font-size:25px;font-weight:400;margin:26px 0 2px;padding-top:10px;border-top:1.5px solid var(--text)}
h3{font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);margin:18px 0 6px;font-weight:600}
.fresh{font-size:14px;color:var(--muted);margin:0 0 10px}.fresh.stale{background:#f3e2c2;color:#6b4b06;padding:8px 12px}
.tiles{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));border-top:1.5px solid var(--text);border-bottom:.5px solid var(--line);margin:8px 0 0}
.tile{padding:10px 12px 10px 0;border-bottom:.5px solid var(--line)}.tile:nth-child(2n){padding-left:12px;border-left:.5px solid var(--line)}.tile:nth-last-child(-n+2){border-bottom:0}
.tile .k{font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}.tile .v{font-size:34px;line-height:1.15;margin:1px 0;font-variant-numeric:tabular-nums}.tile .s{font-size:14px;color:var(--muted);font-weight:500}
.card{padding:4px 0;margin:2px 0}
.hl{list-style:none;margin:10px 0 0;padding:0;font-size:17px}.hl li{padding:7px 0;border-bottom:.5px solid var(--line)}.hl li:first-child{border-top:.5px solid var(--line)}
details{border-bottom:.5px solid var(--line)}details:first-of-type{border-top:.5px solid var(--line)}details details{border:0;border-top:.5px dotted var(--line)}
summary{cursor:pointer;padding:8px 0;display:flex;justify-content:space-between;align-items:baseline;gap:10px;list-style:none;font-size:18px}summary::-webkit-details-marker{display:none}
details details summary{font-size:17px;padding:7px 0 7px 12px}
summary .t::before{content:"+";display:inline-block;width:18px;color:var(--accent);font-family:-apple-system,Helvetica,sans-serif}details[open]>summary .t::before{content:"\\2212"}
summary .s{text-align:right;font-size:15px;color:#5f5747;white-space:nowrap;font-variant-numeric:tabular-nums}summary .s b{font-size:18px;font-weight:600;color:var(--text);margin-right:6px}summary .s .hi{color:${C.down}}summary .s .lo{color:${C.up}}
.b{padding:0 0 10px}details details .b{padding-left:12px}
.tbl{width:100%;border-collapse:collapse;font-size:15px}.tbl td{padding:6px 6px 6px 0;border-top:.5px solid var(--line)}.tbl .h td{color:var(--muted);border-top:0;font-size:11px;letter-spacing:.1em;text-transform:uppercase}.tbl .tot td{font-weight:600;border-top:1px solid var(--text)}
.n{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}.d{white-space:nowrap;color:var(--muted)}.m{color:var(--muted)}.small{font-size:13px;margin:4px 0 0}
.scroll{overflow-x:auto}.news{margin:6px 0 0;padding-left:16px;font-size:15px}.news li{margin:5px 0}.news .m{font-family:-apple-system,Helvetica,sans-serif;font-size:11px}
a{color:var(--accent);text-decoration:underline;text-decoration-thickness:.5px;text-underline-offset:2px}
.pill{display:inline-block;font-size:10px;letter-spacing:.06em;text-transform:uppercase;padding:1px 7px;border:.5px solid var(--line);color:var(--muted)}.pill.pos{color:${C.up};border-color:${C.up}}.pill.neg{color:${C.down};border-color:${C.down}}
.leg{margin:6px 0}.leg span{display:inline-block;margin-right:14px;font-size:13px;color:var(--muted)}.leg i{display:inline-block;width:14px;height:2px;vertical-align:middle;margin-right:5px}
.nr{display:none}.rt[open]~.wr,.rt[open]~* .wr,.rt[open]~.rent,.rt[open]~* .rent{display:none}.rt[open]~.nr,.rt[open]~* .nr{display:revert}
details.rt{border:0;margin:4px 0 0}details.rt summary{justify-content:flex-start;align-items:center;gap:10px;padding:6px 0;font:600 15px -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif}
.sw{flex:none;position:relative;width:40px;height:24px;border-radius:12px;background:var(--line);transition:background .15s}.sw::after{content:"";position:absolute;top:3px;left:3px;width:18px;height:18px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.25);transition:left .15s}
details.rt[open] .sw{background:var(--accent)}details.rt[open] .sw::after{left:19px}.swh{font-weight:400;font-size:13px;color:var(--muted)}
svg text{font-family:-apple-system,Helvetica,Arial,sans-serif}
`;

// ─── Build ────────────────────────────────────────────────────────────────────
const syncStatus = process.argv.includes("--sync") ? await trySync() : null;
const S = spending();
const H = await holdings();
const NW = netWorth(H.total);
fs.mkdirSync(OUT, { recursive: true });
const notes = (() => { try { return JSON.parse(fs.readFileSync(path.join(OUT, "notes.json"), "utf8")); } catch { return {}; } })();
const W = S.week, label = `${day(W.start)} – ${day(W.end)}`;
const vsAvg = S.avg8 ? (W.total / S.avg8 - 1) * 100 : null;
const monthName = day(S.month.key + "-01", { month: "long" });
const monthPace = S.month.typToDate ? (S.month.total / S.month.typToDate - 1) * 100 : null;
const topCharge = S.charges(W.rows).find((r) => r.category !== "Rent"); // rent would always win
// Always say how fresh the bank data is; flag it when it may be missing charges.
// The app syncs in the background, but only saves new charges once its window loads them.
const bank = read("bank-status.json", null) || read("plaid.json", {}); // the cloud copy has only the status, not the bank keys
const lastSync = (bank.items || []).map((i) => i.lastSync).filter(Boolean).sort()[0]; // the bank furthest behind
const waiting = (bank.queue || []).filter((q) => q.type === "transactions").reduce((n, q) => n + (q.added?.length || 0), 0);
const syncError = (bank.items || []).some((i) => i.error);
const behind = lastSync ? isoDate(new Date(lastSync)) <= END : S.stale; // synced after the week ended = complete, even if the last day had no charges
const stale = behind || waiting > 0 || syncError;
const freshness = [
  behind ? `Bank data only runs through ${day(S.lastData)}, so charges after that are missing.` : `Bank data through ${day(S.lastData)}.`,
  waiting > 0 && `${waiting} new charge${waiting === 1 ? " is" : "s are"} waiting to load: open Ledger to add them.`,
  syncError && "A bank connection needs attention in Ledger.",
  behind && syncStatus && syncStatus !== "synced" && `(Bank sync: ${syncStatus}.)`,
].filter(Boolean).join(" ");
// Write every non-ASCII character as an HTML entity so any viewer shows it right
const ascii = (h) => h.replace(/[^\x00-\x7F]/gu, (c) => `&#${c.codePointAt(0)};`);
const why = (m) => notes[m.ticker] || (m.news?.[0] ? `In the news: ${m.news[0].title}` : "No company news found this week.");

const highlights = [
  topCharge && `<b>Biggest charge:</b> ${esc(topCharge.name)}, ${usd(spendOf(topCharge), 2)} on ${day(topCharge.t.date)}.`,
  H.up[0] && `<b>Best mover:</b> ${esc(H.up[0].ticker)} ${pct(H.up[0].ret)} (${sUsd(H.up[0].change)}). ${esc(why(H.up[0]))}`,
  H.down[0] && `<b>${H.down[0].ret < 0 ? "Worst" : "Weakest"} mover:</b> ${esc(H.down[0].ticker)} ${pct(H.down[0].ret)} (${sUsd(H.down[0].change)}). ${esc(why(H.down[0]))}`,
].filter(Boolean);

const tiles = [
  { k: "Portfolio", v: usd(H.total), sub: `${sUsd(H.change)} · ${pct(H.ret)} this week`, col: tone(H.change) },
  { k: "Spent this week", v: usd(W.total), sub: vsAvg == null ? "" : `${pct(vsAvg, 0)} vs 8-week avg (${usd(S.avg8)})`, col: tone(-(vsAvg || 0)), sub2: `Last week ${usd(S.prev.total)}` },
  { k: `${monthName} to date`, v: usd(S.month.total), sub: monthPace == null ? `Day ${S.month.dayOfMonth} of ${S.month.daysIn}` : `${pct(monthPace, 0)} vs usual by day ${S.month.dayOfMonth}`, col: monthPace == null ? null : tone(-monthPace), sub2: `Last month by now ${usd(S.month.lastToDay)}` },
  { k: "Net worth", v: usd(NW.total), sub: `Income ${usd(S.income)} · invested ${usd(S.invested)} this week` },
];

// ── Email: header items only, every style inline (Gmail drops <style> blocks)
const F = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const SERIF = "font-family:'Iowan Old Style',Palatino,Georgia,serif";
const eTile = (t) => `<td width="50%" valign="top" style="padding:6px"><div style="background:${C.paper};border-top:1.5px solid ${C.text};padding:10px 4px 10px 0">
<div style="${F};font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:${C.muted}">${t.k}</div>
<div style="${SERIF};font-size:30px;color:${C.text};margin:2px 0">${t.v}</div>
<div style="${F};font-size:14px;color:${t.col || C.muted}">${t.sub}</div>${t.sub2 ? `<div style="${F};font-size:14px;color:${C.muted}">${t.sub2}</div>` : ""}</div></td>`;
const email = ascii(`<div style="${F};color:${C.text};background:${C.paper};max-width:600px;margin:0 auto;padding:20px 14px">
<div style="${F};font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:${C.muted}">The weekly ledger · ${label}</div>
<div style="${SERIF};font-size:30px;font-style:italic;line-height:1.15;margin:4px 0 8px">This week's recap</div>
<div style="${F};font-size:13px;${stale ? "background:#fbf3df;color:#6b4b06;padding:8px 12px;border-radius:8px" : `color:${C.muted}`};margin-bottom:8px">${freshness}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>${eTile(tiles[0])}${eTile(tiles[1])}</tr><tr>${eTile(tiles[2])}${eTile(tiles[3])}</tr></table>
</div>`);

// ── Report
function svgPosNeg(items, { w = 640, h = 150, fmt = (v) => pct(v) }) {
  const m = Math.max(...items.map((x) => Math.abs(x.v)), 0.1);
  const L = 58, R = 8, T = 12, B = 26, bw = (w - L - R) / items.length, mid = T + (h - T - B) / 2, sc = (h - T - B) / 2 / m;
  const bars = items.map((x, i) => { const y = x.v >= 0 ? mid - x.v * sc : mid, hh = Math.max(1, Math.abs(x.v) * sc);
    return `<rect x="${(L + i * bw + bw * 0.18).toFixed(1)}" y="${y.toFixed(1)}" width="${(bw * 0.64).toFixed(1)}" height="${hh.toFixed(1)}" rx="2" fill="${x.v >= 0 ? C.up : C.down}" opacity="${x.last ? 1 : 0.55}"><title>${esc(x.label)}: ${fmt(x.v)}</title></rect>` +
      (x.tick ? `<text x="${(L + i * bw + bw / 2).toFixed(1)}" y="${h - 6}" text-anchor="middle" font-size="14" fill="${C.muted}">${esc(x.tick)}</text>` : ""); }).join("");
  const axis = [m, 0, -m].map((v) => `<line x1="${L}" x2="${w - R}" y1="${mid - v * sc}" y2="${mid - v * sc}" stroke="${C.line}"/><text x="${L - 6}" y="${mid - v * sc + 4}" text-anchor="end" font-size="14" fill="${C.muted}">${fmt(v)}</text>`).join("");
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img">${axis}${bars}</svg>`;
}
const det = (title, sub, body, open = false, cls = "") => `<details${cls ? ` class="${cls}"` : ""}${open ? " open" : ""}><summary><span class="t">${title}</span>${sub ? `<span class="s">${sub}</span>` : ""}</summary><div class="b">${body}</div></details>`;
const chargeRows = (rs) => `<table class="tbl">${rs.map((r) => `<tr${r.category === "Rent" ? ' class="rent"' : ""}><td class="d">${day(r.t.date)}</td><td>${esc(r.name)}${r.shared ? ` <span class="m">(your share of ${usd(r.shared.gross, 2)})</span>` : ""}${r.type === "refund" ? ' <span class="m">refund</span>' : ""}</td><td class="m">${esc(r.category)}</td><td class="n">${usd(spendOf(r), 2)}</td></tr>`).join("")}</table>`;
const newsList = (m) => m.news?.length ? `<ul class="news">${m.news.map((n) => `<li><a href="${esc(n.link)}">${esc(n.title)}</a> <span class="m">${esc(n.publisher || "")} · ${new Date(n.t).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span></li>`).join("")}</ul>` : '<p class="m">No headlines this week.</p>';

// Rent toggle (no scripts): .wr shows with rent, .nr without; .rent hides when rent is left out
const both = (withRent, noRentV, tag = "span") => `<${tag} class="wr">${withRent}</${tag}><${tag} class="nr">${noRentV}</${tag}>`;
const noRent = (by) => Object.entries(by).reduce((a, [c, v]) => (c === "Rent" ? a : a + v), 0);
const weeksNR = S.weeks.map((w) => noRent(w.byCategory));
const avg8NR = weeksNR.slice(-9, -1).reduce((a, b) => a + b, 0) / 8;
const monthNR = { total: S.month.cats.reduce((a, c) => (c.c === "Rent" ? a : a + c.now), 0), lastToDay: S.month.cats.reduce((a, c) => (c.c === "Rent" ? a : a + c.lastToDay), 0) };
const nonRent = (rs) => rs.filter((r) => r.category !== "Rent");
const vsCls = (now, ref) => (now > ref * 1.25 + 10 ? "hi" : now < ref * 0.75 - 10 ? "lo" : "");
const catDetails = S.cats.filter((c) => c.now !== 0).map((c) => det(esc(c.c), `<b class="${vsCls(c.now, c.avg)}">${usd(c.now)}</b>avg ${usd(c.avg)} · last wk ${usd(c.prev)}`, chargeRows(S.charges(W.rows.filter((r) => r.category === c.c))), false, c.c === "Rent" ? "rent" : "")).join("");
const weekTable = `<div class="scroll"><table class="tbl"><tr class="h"><td>Week of</td>${S.cats.slice(0, 8).map((c) => `<td class="n${c.c === "Rent" ? " rent" : ""}">${esc(c.c)}</td>`).join("")}<td class="n">Total</td></tr>${[...S.weeks].reverse().map((w) => `<tr><td class="d">${day(w.start)}</td>${S.cats.slice(0, 8).map((c) => `<td class="n${c.c === "Rent" ? " rent" : ""}">${usd(w.byCategory[c.c] || 0)}</td>`).join("")}<td class="n"><b>${both(usd(w.total), usd(noRent(w.byCategory)))}</b></td></tr>`).join("")}</table></div>`;
const recurringTable = `<table class="tbl"><tr class="h"><td>Charge</td><td>Category</td><td class="n">Usual</td><td>Last</td><td></td></tr>${S.recurring.filter((r) => r.active).map((r) => `<tr><td>${esc(r.name)}</td><td class="m">${esc(r.category)}</td><td class="n">${usd(r.median, 2)}</td><td class="d">${day(r.lastDate)}</td><td>${r.change ? `<span class="pill ${r.change > 0 ? "neg" : "pos"}">price ${pct(r.change, 0)}</span>` : ""}${r.isNew ? ' <span class="pill">new</span>' : ""}</td></tr>`).join("")}</table>`;
const lm = day(S.month.lastMonth + "-15", { month: "short" });
const momTable = `<table class="tbl"><tr class="h"><td>Category</td><td class="n">${day(S.month.key + "-15", { month: "short" })} so far</td><td class="n">${lm} by day ${S.month.dayOfMonth}</td><td class="n">${lm} total</td><td class="n">3-mo avg</td></tr>${S.month.cats.map((c) => `<tr${c.c === "Rent" ? ' class="rent"' : ""}><td>${esc(c.c)}</td><td class="n" style="color:${vsCls(c.now, c.lastToDay) === "hi" ? C.down : vsCls(c.now, c.lastToDay) === "lo" ? C.up : C.text}"><b>${usd(c.now)}</b></td><td class="n m">${usd(c.lastToDay)}</td><td class="n m">${usd(c.lastFull)}</td><td class="n m">${usd(c.avg3)}</td></tr>`).join("")}<tr class="tot"><td>Total</td><td class="n">${both(usd(S.month.total), usd(monthNR.total))}</td><td class="n">${both(usd(S.month.lastToDay), usd(monthNR.lastToDay))}</td><td class="n">${both(usd(S.month.months.at(-2)?.total || 0), usd(noRent(S.month.months.at(-2)?.by || {})))}</td><td></td></tr></table>`;
const idx = H.daily.length ? H.daily.map((p) => ({ d: p.d, you: (p.value / H.daily[0].value) * 100, spy: p.spy && H.daily[0].spy ? (p.spy / H.daily[0].spy) * 100 : null })) : [];
const ticks = idx.length ? [0, Math.floor(idx.length / 3), Math.floor((2 * idx.length) / 3), idx.length - 1].map((i) => [i, day(idx[i].d)]) : [];
const top10 = H.top10.map((r, i) => det(`<b>${i + 1}. ${esc(r.ticker)}</b> <span class="m">${esc(r.name || "")}</span>`, `<b>${usd(r.value)}</b><span style="color:${tone(r.ret)}">${pct(r.ret)} · ${sUsd(r.change)}</span>`,
  `<p class="m">${r.weight.toFixed(1)}% of portfolio · total gain <span style="color:${tone(r.gain)}">${sUsd(r.gain)}${r.gainPct == null ? "" : ` (${pct(r.gainPct, 0)})`}</span></p>${notes[r.ticker] ? `<p>${esc(notes[r.ticker])}</p>` : ""}${newsList(r)}`)).join("");
const holdTable = `<div class="scroll"><table class="tbl"><tr class="h"><td>Ticker</td><td>Name</td><td class="n">Value</td><td class="n">Weight</td><td class="n">Week</td><td class="n">Week $</td><td class="n">Total gain</td></tr>${H.rows.map((r) => `<tr><td><b>${esc(r.ticker)}</b></td><td class="m">${esc(r.name || "")}${r.cash ? " (cash)" : r.priced ? "" : " (no price)"}</td><td class="n">${usd(r.value)}</td><td class="n">${r.weight.toFixed(1)}%</td><td class="n" style="color:${tone(r.ret)}">${pct(r.ret)}</td><td class="n" style="color:${tone(r.change)}">${sUsd(r.change)}</td><td class="n" style="color:${tone(r.gain)}">${sUsd(r.gain)}</td></tr>`).join("")}</table></div>`;
const tradesBody = H.trades == null ? '<p class="m">Tracking starts this week: next Sunday\'s report will list any buys and sells since today.</p>'
  : !H.trades.length ? `<p class="m">No buys or sells since ${day(H.since)}.</p>`
  : `<table class="tbl"><tr class="h"><td>Ticker</td><td></td><td class="n">Shares</td><td class="n">About</td></tr>${H.trades.map((t) => `<tr><td><b>${esc(t.ticker)}</b> <span class="m">${esc(t.name || "")}</span></td><td><span class="pill ${t.delta > 0 ? "pos" : "neg"}">${t.kind}</span></td><td class="n">${+t.from.toFixed(4)} → ${+t.to.toFixed(4)}</td><td class="n">${sUsd(t.value)}</td></tr>`).join("")}</table>`;
const marketRows = H.market.map((m) => `<tr><td>${esc(m.name)}</td><td class="n">${m.now == null ? "—" : m.bps ? m.now.toFixed(2) + "%" : m.sym === "BTC-USD" || m.sym === "CL=F" ? usd(m.now, m.sym === "CL=F" ? 2 : 0) : m.now.toLocaleString("en-US", { maximumFractionDigits: 0 })}</td><td class="n" style="color:${m.change == null ? C.muted : tone(m.change)}">${m.change == null ? "—" : m.bps ? `${m.change > 0 ? "+" : m.change < 0 ? "−" : ""}${Math.abs(m.change).toFixed(0)} bps` : pct(m.change)}</td></tr>`).join("");
const nwPoints = [...NW.snapshots.map((s) => ({ label: day(s.month + "-15", { month: "short" }), v: s.netWorth }))];
const nwChart = nwPoints.length >= 2 ? svgBars(nwPoints.map((p, i) => ({ v: p.v, label: p.label, tick: p.label, color: i === nwPoints.length - 1 ? C.bar : C.bar2 })), { h: 170 }) : "";

const report = ascii(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>This week's recap · ${label}</title>
<style>${REPORT_CSS}</style></head><body><main>
<header><div class="eyebrow">The weekly ledger · ${label}, ${W.end.slice(0, 4)}</div><h1>This week's recap</h1><p class="fresh${stale ? " stale" : ""}">${freshness}</p></header>
<section class="tiles">${tiles.map((t) => `<div class="tile"><div class="k">${t.k}</div><div class="v">${t.v}</div><div class="s" style="color:${t.col || C.muted}">${t.sub}</div>${t.sub2 ? `<div class="s">${t.sub2}</div>` : ""}</div>`).join("")}</section>
<section class="card"><ul class="hl">${highlights.map((x) => `<li>${x}</li>`).join("")}</ul></section>

<h2>Markets this week</h2>
<section class="card"><table class="tbl"><tr class="h"><td></td><td class="n">Level</td><td class="n">Week</td></tr>${marketRows}</table></section>

<h2>Spending this week</h2>
<details class="rt"><summary><span class="sw"></span><span class="swl">Leave out rent</span><span class="swh">spending and month sections</span></summary></details>
<section class="card">${both(...[S.weeks.map((w) => w.total), weeksNR].map((vals, k) => svgBars(vals.map((v, i) => ({ v, label: `Week of ${day(S.weeks[i].start)}`, tick: i % 3 === 0 || i === S.weeks.length - 1 ? day(S.weeks[i].start) : "", color: i === S.weeks.length - 1 ? C.bar : C.bar2 })), { avg: k ? avg8NR : S.avg8 })), "div")}</section>
${det("By category", `${S.cats.filter((c) => c.now !== 0).length} categories`, catDetails, true)}
${det("All charges this week", both(S.charges(W.rows).length, S.charges(nonRent(W.rows)).length), chargeRows(S.charges(W.rows)))}
${det("Biggest charges", "top 8", both(chargeRows(S.charges(W.rows).slice(0, 8)), chargeRows(S.charges(nonRent(W.rows)).slice(0, 8)), "div"))}
${det("Subscriptions and bills", `${S.recurringThisWeek.length} this week`, (S.recurringThisWeek.length ? chargeRows(S.recurringThisWeek) : '<p class="m">None hit this week.</p>') + '<h3>All active recurring charges</h3>' + recurringTable)}
${det("Week by week", "13 weeks", weekTable)}

<h2>${day(S.month.key + "-01", { month: "long", year: "numeric" })} so far</h2>
<section class="card">${both(...[(m) => m.total, (m) => noRent(m.by)].map((val) => svgBars(S.month.months.map((m) => ({ v: val(m), label: m.m, tick: day(m.m + "-15", { month: "short" }) + (m.partial ? " so far" : ""), color: m.partial ? C.bar : C.bar2 })), { h: 160 })), "div")}</section>
${det("Categories, month over month", both(`<b>${usd(S.month.total)}</b>vs ${usd(S.month.lastToDay)} last month`, `<b>${usd(monthNR.total)}</b>vs ${usd(monthNR.lastToDay)} last month`), momTable, true)}
${det("All charges this month", both(S.charges(S.month.rows).length, S.charges(nonRent(S.month.rows)).length), chargeRows(S.charges(S.month.rows)))}

<h2>Portfolio</h2>
<section class="card"><div class="leg"><span><i style="background:${C.bar}"></i>Your portfolio</span><span><i style="background:${C.spy}"></i>S&amp;P 500</span><span>13 weeks, start = 100</span></div>
${idx.length ? svgLine(idx, { series: [{ key: "spy", color: C.spy, dash: "4 3" }, { key: "you", color: C.bar, width: 2.5 }], labels: ticks }) : '<p class="m">No price history available.</p>'}
<div class="leg" style="margin-top:12px"><span>Weekly change</span></div>
${svgPosNeg(H.weekly.slice(1).map((w, i) => { const p = H.weekly[i]; return { v: p.value ? (w.value / p.value - 1) * 100 : 0, label: `Week ending ${day(w.d)}`, tick: i % 3 === 0 || i === H.weekly.length - 2 ? day(w.d) : "", last: i === H.weekly.length - 2 }; }), {})}
<p class="m small">Past weeks use today's share counts.</p></section>
${det("Top 10 holdings", "by value · tap for news", top10, true)}
${det("Buys and sells", H.trades == null ? "starts next week" : `${H.trades.length} since ${day(H.since)}`, tradesBody)}
${det("All holdings", `${H.rows.length} positions`, holdTable)}
${det("Weekly values", "13 weeks", `<table class="tbl"><tr class="h"><td>Week ending</td><td class="n">Value</td><td class="n">Change</td><td class="n">S&amp;P</td></tr>${H.weekly.slice(1).map((w, i) => { const p = H.weekly[i]; return `<tr><td class="d">${day(w.d)}</td><td class="n">${usd(w.value)}</td><td class="n" style="color:${tone(w.value - p.value)}">${pct((w.value / p.value - 1) * 100)}</td><td class="n m">${p.spy && w.spy ? pct((w.spy / p.spy - 1) * 100) : "—"}</td></tr>`; }).reverse().join("")}</table>`)}

<h2>Net worth</h2>
<section class="card">${nwChart}<p class="m small">${NW.snapshots.length < 12 ? `Monthly snapshots from Ledger (${NW.snapshots.length} so far; the chart grows to 12 months).` : "Last 12 months, from Ledger's monthly snapshots."}</p></section>
${det("Accounts", `<b>${usd(NW.total)}</b>`, `<table class="tbl"><tr><td>Investments (holdings)</td><td class="n">${usd(H.total)}</td></tr>${NW.accts.map((a) => `<tr><td>${esc(a.label)} <span class="m">${esc(a.type)}</span></td><td class="n" style="color:${a.signed < 0 ? C.down : C.text}">${usd(a.signed)}</td></tr>`).join("")}<tr class="tot"><td>Net worth</td><td class="n">${usd(NW.total)}</td></tr></table>`)}
</main></body></html>`);

const reportName = `report-${END}.html`;
fs.writeFileSync(path.join(OUT, "email.html"), email);
fs.writeFileSync(path.join(OUT, reportName), report);
fs.writeFileSync(path.join(OUT, "summary.json"), JSON.stringify({
  end: END, start: W.start, label, reportFile: path.join(OUT, reportName), emailFile: path.join(OUT, "email.html"),
  subject: `This week's recap · ${label}: portfolio ${pct(H.ret)}, spent ${usd(W.total)}`,
  dataThrough: S.lastData, stale, lastSync: lastSync || null, chargesWaiting: waiting, sync: syncStatus, missingPrices: H.missing,
  portfolio: { total: H.total, change: H.change, ret: H.ret },
  spending: { week: W.total, lastWeek: S.prev.total, avg8: S.avg8, monthToDate: S.month.total },
  movers: H.movers.map((m) => ({ ticker: m.ticker, name: m.name, ret: +m.ret.toFixed(2), change: Math.round(m.change), headlines: (m.news || []).map((n) => `${n.title} (${n.publisher})`) })),
}, null, 2));
console.log(`Wrote ${path.join(OUT, "email.html")}\nWrote ${path.join(OUT, reportName)}\nWrote ${path.join(OUT, "summary.json")}`);
