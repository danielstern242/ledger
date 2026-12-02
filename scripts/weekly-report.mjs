#!/usr/bin/env node
// ─── Weekly report ────────────────────────────────────────────────────────────
// Builds a weekly summary of spending and holdings from Ledger's data folder:
//   <out>/email.html          email-safe summary (inline styles, table "charts")
//   <out>/report-<end>.html   full report with dropdowns and SVG charts (no JS)
//   <out>/summary.json        the numbers, plus movers' headlines for notes
//
// Usage: node scripts/weekly-report.mjs [--end YYYY-MM-DD] [--out DIR] [--sync]
//   --end   last day of the week (default: yesterday). The week is the 7 days
//           ending then, so a Sunday-morning run covers Sunday to Saturday.
//   --out   output folder (default: <data>/reports)
//   --sync  ask a running Ledger server (http://127.0.0.1:3001) to sync banks first
// Optional <out>/notes.json: { "TICKER": "Why it moved, one or two sentences." }
// is shown next to that mover.
//
// Data stays local; only ticker symbols are sent to Yahoo Finance for prices and news.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import YahooFinance from "yahoo-finance2";
import { analyze } from "../src/lib/expenses/engine.js";
import { spendByCategory, spendOf, recurringCharges, typical, addDays, parseDay, isoDate } from "../src/lib/expenses/stats.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA = process.env.LEDGER_DATA_DIR || path.join(ROOT, "data");
const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : null; };
const END = arg("end") || addDays(isoDate(new Date()), -1);
const OUT = arg("out") || path.join(DATA, "reports");
const WEEKS = 13; // this week plus 12 before it
const read = (f, fallback) => { try { return JSON.parse(fs.readFileSync(path.join(DATA, f), "utf8")); } catch { return fallback; } };

// ─── Formatting ───────────────────────────────────────────────────────────────
const usd = (n, d = 0) => (n < 0 ? "−" : "") + "$" + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const sUsd = (n, d = 0) => (n > 0 ? "+" : n < 0 ? "−" : "") + "$" + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = (n, d = 1) => (n == null || !isFinite(n) ? "—" : (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n).toFixed(d) + "%");
const day = (s, o = { month: "short", day: "numeric" }) => parseDay(s).toLocaleDateString("en-US", o);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const C = { text: "#1f1f1d", muted: "#6b6a65", line: "#e6e4dd", soft: "#f5f4ef", up: "#1d7a4f", down: "#b23a2e", bar: "#3d6fb6", bar2: "#c9c6bb", spy: "#9a978d" };
const tone = (n) => (n > 0 ? C.up : n < 0 ? C.down : C.muted);

// ─── Optional: sync banks through a running Ledger ───────────────────────────
async function trySync() {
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
  const budgets = read("expenses/budgets.json", {});
  const rows = analyze(txns, profile, names);
  const lastData = rows.reduce((m, r) => (r.t.date > m ? r.t.date : m), "");

  const weeks = Array.from({ length: WEEKS }, (_, i) => {
    const end = addDays(END, -7 * (WEEKS - 1 - i)), start = addDays(end, -6);
    const rs = rows.filter((r) => r.t.date >= start && r.t.date <= end);
    const by = spendByCategory(rs);
    return { start, end, rows: rs, byCategory: by, total: Object.values(by).reduce((a, b) => a + b, 0) };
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

  // Month to date (the month of END), compared with budget and the typical month
  const month = END.slice(0, 7), dayOfMonth = +END.slice(8, 10);
  const daysIn = new Date(+month.slice(0, 4), +month.slice(5, 7), 0).getDate();
  const mRows = rows.filter((r) => r.month === month && r.t.date <= END);
  const mBy = spendByCategory(mRows), mTotal = Object.values(mBy).reduce((a, b) => a + b, 0);
  const typ = typical(rows, month, 3);
  // Typical spend by this day of the month: average of prior months' cumulative spend to the same day
  const typToDate = typ ? typ.months.reduce((s, m) => s + Object.values(spendByCategory(rows.filter((r) => r.month === m && +r.t.date.slice(8, 10) <= dayOfMonth))).reduce((a, b) => a + b, 0), 0) / typ.months.length : null;
  const budgetTotal = Object.values(budgets).reduce((a, b) => a + (+b || 0), 0);
  const monthCats = [...new Set([...Object.keys(mBy), ...Object.keys(budgets)])]
    .map((c) => ({ c, spent: mBy[c] || 0, budget: +budgets[c] || 0, typical: typ?.byCategory[c] || 0 }))
    .filter((x) => x.spent > 0.5 || x.budget > 0)
    .sort((a, b) => b.spent - a.spent);
  // Last 6 full months for the month trend
  const months = [];
  for (let i = 6; i >= 0; i--) {
    const d = parseDay(month + "-15"); d.setMonth(d.getMonth() - i);
    const m = isoDate(d).slice(0, 7);
    const by = spendByCategory(rows.filter((r) => r.month === m && (m !== month || r.t.date <= END)));
    months.push({ m, total: Object.values(by).reduce((a, b) => a + b, 0), partial: m === month });
  }

  return {
    lastData, stale: lastData < END, weeks, week, prev, avg8, cats, charges, newMerchants, recurring, recurringThisWeek,
    income: sum(week.rows, "income"), invested: sum(week.rows, "investment"),
    month: { key: month, dayOfMonth, daysIn, total: mTotal, budgetTotal, typToDate, typical: typ?.spend ?? null, cats: monthCats, rows: mRows, months },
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

  const group = (key) => Object.values(rows.reduce((g, r) => {
    const k = r[key] || "Unlabeled"; g[k] ||= { k, value: 0, change: 0, n: 0 };
    g[k].value += r.value; g[k].change += r.change; g[k].n++; return g;
  }, {})).map((g) => ({ ...g, weight: total ? (g.value / total) * 100 : 0, ret: g.value - g.change ? (g.change / (g.value - g.change)) * 100 : 0 }))
    .sort((a, b) => b.value - a.value);

  const priced = rows.filter((r) => r.priced);
  const byRet = [...priced].sort((a, b) => b.ret - a.ret);
  const movers = [...new Set([...byRet.slice(0, 3), ...byRet.slice(-3).reverse(), ...[...priced].sort((a, b) => Math.abs(b.change) - Math.abs(a.change)).slice(0, 2)])];
  await Promise.all(movers.map(async (m) => {
    try {
      const r = await yf.search(m.ticker, { newsCount: 8, quotesCount: 0 });
      const from = parseDay(addDays(start, -1)).getTime(), to = parseDay(addDays(END, 1)).getTime();
      m.news = (r.news || []).map((n) => ({ title: n.title, publisher: n.publisher, link: n.link,
        t: n.providerPublishTime instanceof Date ? n.providerPublishTime.getTime() : (n.providerPublishTime || 0) * 1000 }))
        .filter((n) => n.t >= from && n.t <= to).slice(0, 4);
    } catch { m.news = []; }
  }));

  return { rows: rows.sort((a, b) => b.value - a.value), total, change, ret: total - change ? (change / (total - change)) * 100 : 0,
    spyRet: spy0 && spy1 ? (spy1 / spy0 - 1) * 100 : null, weekly, daily, byAccount: group("account"), bySector: group("sector"),
    up: byRet.slice(0, 3), down: byRet.slice(-3).reverse(), movers, missing };
}

// ─── Net worth ────────────────────────────────────────────────────────────────
function netWorth(invest) {
  const a = read("accounts.json", { accounts: [], snapshots: [] });
  const accts = (a.accounts || []).map((x) => ({ ...x, signed: x.type === "debt" ? -Math.abs(x.balance || 0) : (x.balance || 0) }));
  const total = invest + accts.reduce((s, x) => s + x.signed, 0);
  return { accts, total, snapshots: a.snapshots || [] };
}

// ─── Charts ───────────────────────────────────────────────────────────────────
// Email: horizontal bars made of table cells (Gmail strips SVG and scripts).
function emailBars(items, { fmt = usd } = {}) {
  const m = Math.max(...items.map((x) => Math.abs(x.v)), 1);
  return `<table class="bars">` + items.map((x) =>
    `<tr${x.bold ? ' class="b"' : ""}><td class="l">${esc(x.label)}</td><td><div class="bar" style="width:${Math.max(1, Math.round((Math.abs(x.v) / m) * 100))}%;background:${x.color || C.bar2}"></div></td><td class="v">${fmt(x.v)}</td></tr>`).join("") + `</table>`;
}

// Report: inline SVG
function svgLine(points, { w = 640, h = 200, series, fmtY = (v) => v.toFixed(0), labels }) {
  const all = points.flatMap((p) => series.map((s) => p[s.key])).filter((v) => v != null);
  let lo = Math.min(...all), hi = Math.max(...all); const pad = (hi - lo) * 0.08 || 1; lo -= pad; hi += pad;
  const L = 48, R = 8, T = 10, B = 24, X = (i) => L + (i / Math.max(1, points.length - 1)) * (w - L - R), Y = (v) => T + (1 - (v - lo) / (hi - lo)) * (h - T - B);
  const grid = [0, 0.5, 1].map((f) => { const v = lo + f * (hi - lo); return `<line x1="${L}" x2="${w - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="${C.line}"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end" font-size="11" fill="${C.muted}">${fmtY(v)}</text>`; }).join("");
  const ticks = (labels || []).map(([i, t]) => `<text x="${X(i)}" y="${h - 6}" text-anchor="${i === 0 ? "start" : i === points.length - 1 ? "end" : "middle"}" font-size="11" fill="${C.muted}">${esc(t)}</text>`).join("");
  const lines = series.map((s) => `<polyline fill="none" stroke="${s.color}" stroke-width="${s.width || 2}" ${s.dash ? `stroke-dasharray="${s.dash}"` : ""} points="${points.map((p, i) => p[s.key] == null ? "" : `${X(i).toFixed(1)},${Y(p[s.key]).toFixed(1)}`).join(" ")}"/>`).join("");
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img">${grid}${ticks}${lines}</svg>`;
}
function svgBars(items, { w = 640, h = 180, fmtY = usd, avg }) {
  const max = Math.max(...items.map((x) => x.v), avg || 0, 1);
  const L = 52, R = 8, T = 10, B = 24, bw = (w - L - R) / items.length, Y = (v) => T + (1 - v / max) * (h - T - B);
  const bars = items.map((x, i) => `<rect x="${(L + i * bw + bw * 0.15).toFixed(1)}" y="${Y(Math.max(0, x.v)).toFixed(1)}" width="${(bw * 0.7).toFixed(1)}" height="${(h - B - Y(Math.max(0, x.v))).toFixed(1)}" rx="2" fill="${x.color || C.bar2}"><title>${esc(x.label)}: ${fmtY(x.v)}</title></rect>` +
    (x.tick ? `<text x="${(L + i * bw + bw / 2).toFixed(1)}" y="${h - 6}" text-anchor="middle" font-size="11" fill="${C.muted}">${esc(x.tick)}</text>` : "")).join("");
  const avgLine = avg ? `<line x1="${L}" x2="${w - R}" y1="${Y(avg)}" y2="${Y(avg)}" stroke="${C.text}" stroke-dasharray="4 4"/><text x="${w - R}" y="${Y(avg) - 4}" text-anchor="end" font-size="11" fill="${C.text}">8-week avg ${fmtY(avg)}</text>` : "";
  const grid = [0, 0.5, 1].map((f) => `<line x1="${L}" x2="${w - R}" y1="${Y(max * f)}" y2="${Y(max * f)}" stroke="${C.line}"/><text x="${L - 6}" y="${Y(max * f) + 4}" text-anchor="end" font-size="11" fill="${C.muted}">${fmtY(max * f)}</text>`).join("");
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img">${grid}${bars}${avgLine}</svg>`;
}

// ─── Build ────────────────────────────────────────────────────────────────────
const syncStatus = process.argv.includes("--sync") ? await trySync() : null;
const S = spending();
const H = await holdings();
const NW = netWorth(H.total);
fs.mkdirSync(OUT, { recursive: true });
const notes = (() => { try { return JSON.parse(fs.readFileSync(path.join(OUT, "notes.json"), "utf8")); } catch { return {}; } })();
const W = S.week, label = `${day(W.start)} – ${day(W.end)}`;
const vsAvg = S.avg8 ? ((W.total / S.avg8 - 1) * 100) : null;
// Rent is monthly, so a weekly "above/below usual" for it is noise
const weekly = S.cats.filter((c) => c.c !== "Rent");
const biggestUp = weekly.filter((c) => c.now - c.avg > 25).sort((a, b) => (b.now - b.avg) - (a.now - a.avg))[0];
const biggestDown = weekly.filter((c) => c.avg - c.now > 25).sort((a, b) => (b.avg - b.now) - (a.avg - a.now))[0];
const topCharge = S.charges(W.rows)[0];
const freshness = S.stale ? `Spending data runs through ${day(S.lastData)}; charges after that aren't included yet.` : null;
const monthPace = S.month.typToDate ? ((S.month.total / S.month.typToDate - 1) * 100) : null;

const highlights = [
  `Portfolio ${H.change >= 0 ? "gained" : "lost"} ${usd(Math.abs(H.change))} (${pct(H.ret)}) vs the S&amp;P 500's ${pct(H.spyRet)}.`,
  `You spent ${usd(W.total)} this week, ${vsAvg == null ? "" : `${Math.abs(vsAvg).toFixed(0)}% ${vsAvg >= 0 ? "above" : "below"} your 8-week average (${usd(S.avg8)})`}.`,
  biggestUp && `${esc(biggestUp.c)} ran ${usd(biggestUp.now - biggestUp.avg)} above usual (${usd(biggestUp.now)} vs ${usd(biggestUp.avg)} avg).`,
  biggestDown && `${esc(biggestDown.c)} came in ${usd(biggestDown.avg - biggestDown.now)} under usual.`,
  topCharge && `Biggest charge: ${esc(topCharge.name)}, ${usd(spendOf(topCharge), 2)} on ${day(topCharge.t.date)}.`,
  H.up[0] && `Best mover: ${esc(H.up[0].ticker)} ${pct(H.up[0].ret)}${notes[H.up[0].ticker] ? ` — ${esc(notes[H.up[0].ticker])}` : ""}`,
  H.down[0] && `${H.down[0].ret < 0 ? "Worst" : "Weakest"} mover: ${esc(H.down[0].ticker)} ${pct(H.down[0].ret)}${notes[H.down[0].ticker] ? ` — ${esc(notes[H.down[0].ticker])}` : ""}`,
  `${day(S.month.key + "-01", { month: "long" })} so far: ${usd(S.month.total)}${S.month.budgetTotal ? ` of ${usd(S.month.budgetTotal)} budget` : ""}${monthPace == null ? "" : `, ${Math.abs(monthPace).toFixed(0)}% ${monthPace >= 0 ? "ahead of" : "behind"} your usual pace`}.`,
].filter(Boolean);

// ── Email ──
// Kept compact (classes in one <style>, which Gmail supports) so it can be sent as the body.
const tile = (k, v, sub, col) => `<td class="tile"><div class="k">${k}</div><div class="big">${v}</div><div class="k"${col ? ` style="color:${col}"` : ""}>${sub}</div></td>`;
const email = `<html><head><style>
.w{font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:${C.text};max-width:640px;margin:0 auto;line-height:1.5;font-size:14px}
.k{font-size:12px;color:${C.muted}}.big{font-size:20px;font-weight:600;margin:2px 0}.tile{padding:12px;background:${C.soft};border-radius:8px;vertical-align:top;width:33%}
h2{font-size:16px;margin:26px 0 8px;padding-top:14px;border-top:1px solid ${C.line}}table{border-collapse:collapse;width:100%;font-size:13px}
.bars td{padding:3px 0}.bars .l{width:70px;color:${C.muted};white-space:nowrap;padding-right:8px}.bars .v{width:70px;text-align:right;white-space:nowrap;padding-left:8px}.bars .b td{font-weight:600;color:${C.text}}
.bar{height:12px;border-radius:2px}.t td{padding:5px 0;border-top:1px solid ${C.line}}.t .h td{color:${C.muted};border-top:0}.r{text-align:right;white-space:nowrap}.m{color:${C.muted}}
.warn{background:#fbf3df;color:#6b4b06;padding:8px 12px;border-radius:6px;font-size:13px}
</style></head><body><div class="w">
<div class="k">Ledger weekly · ${label}, ${W.end.slice(0, 4)}</div>
<h1 style="font-size:22px;margin:4px 0 14px">Your week in money</h1>
${freshness ? `<p class="warn">${freshness}</p>` : ""}
<table style="border-collapse:separate;border-spacing:6px"><tr>
${tile("Portfolio", usd(H.total), `${sUsd(H.change)} · ${pct(H.ret)} (S&amp;P ${pct(H.spyRet)})`, tone(H.change))}
${tile("Spent this week", usd(W.total), vsAvg == null ? "" : `${pct(vsAvg, 0)} vs 8-wk avg`, tone(-(vsAvg || 0)))}
${tile(day(S.month.key + "-01", { month: "long" }) + " to date", usd(S.month.total), S.month.budgetTotal ? `${Math.round((S.month.total / S.month.budgetTotal) * 100)}% of budget · day ${S.month.dayOfMonth}/${S.month.daysIn}` : `day ${S.month.dayOfMonth}/${S.month.daysIn}`)}
</tr></table>
<ul style="padding-left:18px">${highlights.map((x) => `<li>${x}</li>`).join("")}</ul>
<h2>Spending, last 13 weeks</h2>
${emailBars(S.weeks.map((w, i) => ({ label: day(w.start), v: w.total, bold: i === S.weeks.length - 1, color: i === S.weeks.length - 1 ? C.bar : C.bar2 })))}
<div class="k">8-week average ${usd(S.avg8)} · last week ${usd(S.prev.total)}</div>
<h2>This week by category</h2>
<table class="t"><tr class="h"><td>Category</td><td class="r">This week</td><td class="r">Last week</td><td class="r">8-wk avg</td></tr>
${S.cats.filter((c) => c.now > 0.5).slice(0, 10).map((c) => `<tr><td>${esc(c.c)}</td><td class="r"><b>${usd(c.now)}</b></td><td class="r m">${usd(c.prev)}</td><td class="r m">${usd(c.avg)}</td></tr>`).join("")}
</table>
<h2>Portfolio, weekly change</h2>
${emailBars(H.weekly.slice(1).map((w, i) => { const p = H.weekly[i], v = p.value ? (w.value / p.value - 1) * 100 : 0; return { label: day(w.d), v, color: v >= 0 ? C.up : C.down, bold: i === H.weekly.length - 2 }; }), { fmt: (v) => pct(v) })}
<div class="k">Week ending each date. Estimated with today's share counts.</div>
<h2>Top movers</h2>
<table class="t">${[...H.up, ...H.down].map((m) => `<tr><td style="width:60px"><b>${esc(m.ticker)}</b></td><td class="m">${esc(notes[m.ticker] || m.name || "")}</td><td class="r" style="color:${tone(m.ret)}">${pct(m.ret)}<br>${sUsd(m.change)}</td></tr>`).join("")}</table>
<p class="k" style="margin-top:24px;padding-top:12px;border-top:1px solid ${C.line}">Open the attached report for every charge, every holding, net worth, the month vs budget, and the news behind the movers.${syncStatus ? ` Bank sync: ${esc(syncStatus)}.` : ""}</p>
</div></body></html>`;
// ── Full report ──
const det = (title, sub, body, open = false) => `<details${open ? " open" : ""}><summary><span class="t">${title}</span>${sub ? `<span class="s">${sub}</span>` : ""}</summary><div class="b">${body}</div></details>`;
const chargeRows = (rs) => `<table class="tbl">${rs.map((r) => `<tr><td class="d">${day(r.t.date)}</td><td>${esc(r.name)}${r.shared ? ` <span class="m">(your share of ${usd(r.shared.gross, 2)})</span>` : ""}${r.type === "refund" ? ' <span class="m">refund</span>' : ""}</td><td class="m">${esc(r.category)}</td><td class="n">${usd(spendOf(r), 2)}</td></tr>`).join("")}</table>`;
const catDetails = S.cats.filter((c) => c.now !== 0).map((c) => det(esc(c.c), `${usd(c.now)} <span class="m">· avg ${usd(c.avg)} · last wk ${usd(c.prev)}</span>`, chargeRows(S.charges(W.rows.filter((r) => r.category === c.c))))).join("");
const weekTable = `<table class="tbl"><tr class="h"><td>Week</td>${S.cats.slice(0, 8).map((c) => `<td class="n">${esc(c.c)}</td>`).join("")}<td class="n">Total</td></tr>${[...S.weeks].reverse().map((w) => `<tr><td class="d">${day(w.start)}</td>${S.cats.slice(0, 8).map((c) => `<td class="n">${usd(w.byCategory[c.c] || 0)}</td>`).join("")}<td class="n"><b>${usd(w.total)}</b></td></tr>`).join("")}</table>`;
const idx = H.daily.length ? H.daily.map((p) => ({ d: p.d, you: (p.value / H.daily[0].value) * 100, spy: p.spy && H.daily[0].spy ? (p.spy / H.daily[0].spy) * 100 : null })) : [];
const ticks = idx.length ? [0, Math.floor(idx.length / 3), Math.floor((2 * idx.length) / 3), idx.length - 1].map((i) => [i, day(idx[i].d)]) : [];
const holdTable = (rs) => `<table class="tbl"><tr class="h"><td>Ticker</td><td>Name</td><td class="n">Value</td><td class="n">Weight</td><td class="n">Week</td><td class="n">Week $</td><td class="n">Total gain</td></tr>${rs.map((r) => `<tr><td><b>${esc(r.ticker)}</b></td><td class="m">${esc(r.name || "")}${r.cash ? " (cash)" : r.priced ? "" : " (no price)"}</td><td class="n">${usd(r.value)}</td><td class="n">${r.weight.toFixed(1)}%</td><td class="n" style="color:${tone(r.ret)}">${pct(r.ret)}</td><td class="n" style="color:${tone(r.change)}">${sUsd(r.change)}</td><td class="n" style="color:${tone(r.gain)}">${sUsd(r.gain)}${r.gainPct == null ? "" : ` <span class="m">${pct(r.gainPct, 0)}</span>`}</td></tr>`).join("")}</table>`;
const groupTable = (gs) => `<table class="tbl"><tr class="h"><td></td><td class="n">Value</td><td class="n">Weight</td><td class="n">Week</td><td class="n">Week $</td></tr>${gs.map((g) => `<tr><td>${esc(g.k)} <span class="m">(${g.n})</span></td><td class="n">${usd(g.value)}</td><td class="n">${g.weight.toFixed(1)}%</td><td class="n" style="color:${tone(g.ret)}">${pct(g.ret)}</td><td class="n" style="color:${tone(g.change)}">${sUsd(g.change)}</td></tr>`).join("")}</table>`;
const moverDetails = H.movers.map((m) => det(`${esc(m.ticker)} <span style="color:${tone(m.ret)}">${pct(m.ret)}</span>`, `${sUsd(m.change)} · ${esc(m.name || "")}`,
  `${notes[m.ticker] ? `<p>${esc(notes[m.ticker])}</p>` : ""}${m.news?.length ? `<ul>${m.news.map((n) => `<li><a href="${esc(n.link)}">${esc(n.title)}</a> <span class="m">${esc(n.publisher || "")} · ${new Date(n.t).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span></li>`).join("")}</ul>` : '<p class="m">No headlines found for this week.</p>'}`)).join("");
const budgetTable = `<table class="tbl"><tr class="h"><td>Category</td><td class="n">Spent</td><td class="n">Budget</td><td class="n">Typical month</td><td>Used</td></tr>${S.month.cats.map((c) => { const u = c.budget ? c.spent / c.budget : null; return `<tr><td>${esc(c.c)}</td><td class="n">${usd(c.spent)}</td><td class="n m">${c.budget ? usd(c.budget) : "—"}</td><td class="n m">${usd(c.typical)}</td><td style="width:30%">${u == null ? "" : `<div class="bar"><i style="width:${Math.min(100, u * 100).toFixed(0)}%;background:${u > 1 ? C.down : u > S.month.dayOfMonth / S.month.daysIn + 0.15 ? "#c98a1b" : C.up}"></i></div><span class="m">${Math.round(u * 100)}%</span>`}</td></tr>`; }).join("")}</table>`;
const nwTable = `<table class="tbl"><tr><td>Investments (holdings above)</td><td class="n">${usd(H.total)}</td></tr>${NW.accts.map((a) => `<tr><td>${esc(a.label)} <span class="m">${esc(a.type)}</span></td><td class="n" style="color:${a.signed < 0 ? C.down : C.text}">${usd(a.signed)}</td></tr>`).join("")}<tr class="h"><td><b>Net worth</b></td><td class="n"><b>${usd(NW.total)}</b></td></tr></table>${NW.snapshots.length ? `<p class="m">Monthly snapshots: ${NW.snapshots.map((s) => `${esc(s.month)} ${usd(s.netWorth)}`).join(" · ")}</p>` : ""}`;
const recurringTable = `<table class="tbl"><tr class="h"><td>Charge</td><td>Category</td><td class="n">Usual</td><td>Last</td><td></td></tr>${S.recurring.filter((r) => r.active).map((r) => `<tr><td>${esc(r.name)}</td><td class="m">${esc(r.category)}</td><td class="n">${usd(r.median, 2)}</td><td class="d">${day(r.lastDate)}</td><td class="m">${r.change ? `price ${pct(r.change, 0)}` : ""}${r.isNew ? " new" : ""}</td></tr>`).join("")}</table>`;

const report = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ledger weekly · ${label}</title>
<style>
body{font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:${C.text};max-width:760px;margin:0 auto;padding:16px;line-height:1.5;font-size:15px}
h1{font-size:24px;margin:4px 0 12px}h2{font-size:18px;margin:28px 0 8px}
.m{color:${C.muted}}.k{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin:12px 0}
.k div{background:${C.soft};border-radius:10px;padding:12px}.k b{display:block;font-size:20px}.k small{color:${C.muted}}
details{border:1px solid ${C.line};border-radius:10px;margin:8px 0;background:#fff}summary{cursor:pointer;padding:10px 14px;display:flex;justify-content:space-between;gap:12px;list-style:none}
summary::-webkit-details-marker{display:none}summary .t::before{content:"▸ ";color:${C.muted}}details[open]>summary .t::before{content:"▾ "}summary .s{text-align:right}
.b{padding:0 14px 12px}.tbl{width:100%;border-collapse:collapse;font-size:13px}.tbl td{padding:5px 6px;border-top:1px solid ${C.line}}.tbl .h td{color:${C.muted};border-top:0}
.n{text-align:right;white-space:nowrap}.d{white-space:nowrap;color:${C.muted}}.bar{display:inline-block;width:70%;height:8px;background:${C.soft};border-radius:4px;margin-right:6px;vertical-align:middle}.bar i{display:block;height:8px;border-radius:4px}
.note{background:#fbf3df;color:#6b4b06;padding:8px 12px;border-radius:8px;font-size:13px}a{color:${C.bar}}.leg span{display:inline-block;margin-right:14px;font-size:12px;color:${C.muted}}.leg i{display:inline-block;width:14px;height:3px;vertical-align:middle;margin-right:5px}
</style></head><body>
<div class="m">Ledger weekly · ${label}, ${W.end.slice(0, 4)}</div><h1>Your week in money</h1>
${freshness ? `<p class="note">${freshness}</p>` : ""}
<div class="k"><div><small>Portfolio</small><b>${usd(H.total)}</b><span style="color:${tone(H.change)}">${sUsd(H.change)} · ${pct(H.ret)}</span> <small>S&amp;P ${pct(H.spyRet)}</small></div>
<div><small>Spent this week</small><b>${usd(W.total)}</b><small>8-wk avg ${usd(S.avg8)} · last wk ${usd(S.prev.total)}</small></div>
<div><small>${day(S.month.key + "-01", { month: "long" })} to date</small><b>${usd(S.month.total)}</b><small>${S.month.budgetTotal ? `budget ${usd(S.month.budgetTotal)} · ` : ""}typical ${S.month.typToDate == null ? "—" : usd(S.month.typToDate)} by day ${S.month.dayOfMonth}</small></div>
<div><small>Net worth</small><b>${usd(NW.total)}</b><small>income ${usd(S.income)} · invested ${usd(S.invested)} this week</small></div></div>
<ul>${highlights.map((x) => `<li>${x}</li>`).join("")}</ul>

<h2>Spending this week</h2>
${svgBars(S.weeks.map((w, i) => ({ v: w.total, label: `Week of ${day(w.start)}`, tick: i % 3 === 0 || i === S.weeks.length - 1 ? day(w.start) : "", color: i === S.weeks.length - 1 ? C.bar : C.bar2 })), { avg: S.avg8 })}
${det("By category", `${S.cats.filter((c) => c.now !== 0).length} categories · tap one for its charges`, catDetails, true)}
${det("All charges this week", `${S.charges(W.rows).length} charges`, chargeRows(S.charges(W.rows)))}
${det("Biggest charges", "", chargeRows(S.charges(W.rows).slice(0, 8)))}
${det("New merchants", `${S.newMerchants.length}`, S.newMerchants.length ? chargeRows(S.newMerchants) : '<p class="m">None this week.</p>')}
${det("Subscriptions and bills", `${S.recurringThisWeek.length} hit this week`, (S.recurringThisWeek.length ? chargeRows(S.recurringThisWeek) : '<p class="m">None hit this week.</p>') + "<p><b>All active recurring charges</b></p>" + recurringTable)}
${det("Week by week (13 weeks)", "top categories", weekTable)}

<h2>${day(S.month.key + "-01", { month: "long", year: "numeric" })} so far</h2>
${svgBars(S.month.months.map((m) => ({ v: m.total, label: m.m, tick: day(m.m + "-15", { month: "short" }) + (m.partial ? " (so far)" : ""), color: m.partial ? C.bar : C.bar2 })), { avg: null, h: 160 })}
${det("Budget by category", `${usd(S.month.total)} of ${usd(S.month.budgetTotal)} · day ${S.month.dayOfMonth} of ${S.month.daysIn}`, budgetTable, true)}
${det("All charges this month", `${S.charges(S.month.rows).length} charges`, chargeRows(S.charges(S.month.rows)))}

<h2>Portfolio</h2>
<div class="leg"><span><i style="background:${C.bar}"></i>Your portfolio</span><span><i style="background:${C.spy}"></i>S&amp;P 500 (SPY)</span><span>13 weeks, start = 100</span></div>
${idx.length ? svgLine(idx, { series: [{ key: "spy", color: C.spy, dash: "4 3" }, { key: "you", color: C.bar, width: 2.5 }], labels: ticks, fmtY: (v) => v.toFixed(0) }) : '<p class="m">No price history available.</p>'}
${det("Movers and why", "news from the week", moverDetails, true)}
${det("All holdings", `${H.rows.length} positions`, holdTable(H.rows))}
${det("By account", "", groupTable(H.byAccount))}
${det("By sector", "", groupTable(H.bySector))}
${det("Weekly values", "13 weeks", `<table class="tbl"><tr class="h"><td>Week ending</td><td class="n">Value</td><td class="n">Change</td><td class="n">S&amp;P</td></tr>${H.weekly.slice(1).map((w, i) => { const p = H.weekly[i]; return `<tr><td class="d">${day(w.d)}</td><td class="n">${usd(w.value)}</td><td class="n" style="color:${tone(w.value - p.value)}">${pct((w.value / p.value - 1) * 100)}</td><td class="n m">${p.spy && w.spy ? pct((w.spy / p.spy - 1) * 100) : "—"}</td></tr>`; }).reverse().join("")}</table>`)}

<h2>Net worth</h2>
${det("Accounts", usd(NW.total), nwTable)}

<h2>About this report</h2>
<p class="m" style="font-size:13px">Week = ${day(W.start)} to ${day(W.end)}. Spending uses Ledger's own rules: refunds reduce a category, and transfers, income and investments aren't spending. Portfolio history uses today's share counts (Ledger doesn't record past trades), so earlier weeks are estimates. Prices from Yahoo Finance as of ${day(END)}.${H.missing.length ? ` No price for: ${H.missing.map(esc).join(", ")}.` : ""}${syncStatus ? ` Bank sync: ${esc(syncStatus)}.` : ""} Built ${new Date().toLocaleString("en-US")}.</p>
</body></html>`;

const reportName = `report-${END}.html`;
fs.writeFileSync(path.join(OUT, "email.html"), email);
fs.writeFileSync(path.join(OUT, reportName), report);
fs.writeFileSync(path.join(OUT, "summary.json"), JSON.stringify({
  end: END, start: W.start, label, reportFile: path.join(OUT, reportName), emailFile: path.join(OUT, "email.html"),
  subject: `Ledger weekly · ${label}: portfolio ${pct(H.ret)}, spent ${usd(W.total)}`,
  dataThrough: S.lastData, stale: S.stale, sync: syncStatus, missingPrices: H.missing,
  portfolio: { total: H.total, change: H.change, ret: H.ret, spyRet: H.spyRet },
  spending: { week: W.total, lastWeek: S.prev.total, avg8: S.avg8, monthToDate: S.month.total, budget: S.month.budgetTotal },
  movers: H.movers.map((m) => ({ ticker: m.ticker, name: m.name, ret: +m.ret.toFixed(2), change: Math.round(m.change), headlines: (m.news || []).map((n) => `${n.title} (${n.publisher})`) })),
}, null, 2));
console.log(`Wrote ${path.join(OUT, "email.html")}\nWrote ${path.join(OUT, reportName)}\nWrote ${path.join(OUT, "summary.json")}`);
