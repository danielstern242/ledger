// ─── Spending calculations shared by the Expenses views ──────────────────────
// All functions take the rows from analyze() (engine.js).
import { SPEND_CATEGORIES, investedOf } from "./engine.js";

export const monthLabel = (m, opts = { month: "long", year: "numeric" }) =>
  new Date(m + "-15T12:00:00").toLocaleDateString("en-US", opts);
export const shortMonth = (m) => monthLabel(m, { month: "short" });
export const addMonths = (m, n) => {
  const d = new Date(m + "-15T12:00:00"); d.setMonth(d.getMonth() + n);
  return d.toISOString().slice(0, 7);
};
export const daysInMonth = (m) => new Date(+m.slice(0, 4), +m.slice(5, 7), 0).getDate();
export const thisMonth = () => new Date().toLocaleDateString("en-CA").slice(0, 7);

export function monthsWithData(rows) {
  return [...new Set(rows.map((r) => r.month))].sort();
}
export function lastDataDate(rows) {
  return rows.reduce((mx, r) => (r.t.date > mx ? r.t.date : mx), "");
}

// Spending by category for a set of rows. Refunds reduce their category. Reimbursements
// are negative spending: one matched to a specific charge already shrank that charge
// (engine.js); "general" ones reduce only the period's total (see generalOf); the rest
// reduce, in order of preference, the category set on them ("offsets"), Rent when it's
// a roommate's rent, or else the whole period's spending in proportion to each category.
const RENT_WORD = /\bRENT\b/i;
export function spendByCategory(rows) {
  const by = {};
  for (const r of rows) {
    if (r.type === "expense") by[r.category] = (by[r.category] || 0) + r.amount;
    else if (r.type === "refund") by[r.category] = (by[r.category] || 0) - r.amount;
  }
  const reimb = rows.filter((r) => r.type === "reimbursement" && !r.t.general && !r.general);
  // Anyone who has sent you rent: their other payments are rent too
  const rentSenders = new Set(reimb.filter((r) => RENT_WORD.test(r.t.description)).map((r) => r.merchant));
  let pool = 0;
  for (const r of reimb) {
    const chosen = SPEND_CATEGORIES.includes(r.t.offsets) ? r.t.offsets : null;
    const rent = !chosen && (RENT_WORD.test(r.t.description) || rentSenders.has(r.merchant));
    const target = chosen || (rent ? "Rent" : null);
    const used = target ? Math.min(by[target] || 0, r.amount) : 0;
    if (used > 0) by[target] -= used;
    // Rent paid back beyond this period's rent stays with rent; anything else spreads out
    if (!rent) pool += r.amount - used;
  }
  const keys = Object.keys(by).filter((k) => SPEND_CATEGORIES.includes(k) && by[k] > 0);
  const total = keys.reduce((s, k) => s + by[k], 0);
  if (pool > 0 && total > 0) {
    const f = Math.max(0, 1 - pool / total);
    for (const k of keys) by[k] *= f;
  }
  for (const k of Object.keys(by)) if (by[k] <= 0.004 || !SPEND_CATEGORIES.includes(k)) delete by[k];
  return by;
}

// Reimbursements marked "general": they reduce the period's total spending, not a category
export const generalOf = (rows) => rows.filter((r) => r.type === "reimbursement" && (r.t.general || r.general)).reduce((s, r) => s + r.amount, 0);

export function summarize(rows) {
  const byCategory = spendByCategory(rows);
  const general = generalOf(rows);
  const spend = Math.max(0, Object.values(byCategory).reduce((s, v) => s + v, 0) - general);
  const income = rows.filter((r) => r.type === "income").reduce((s, r) => s + r.amount, 0);
  const invested = investedOf(rows);
  return { spend, income, invested, saved: income - spend, savingsRate: income > 0 ? ((income - spend) / income) * 100 : null, byCategory, general };
}

export const rowsInMonth = (rows, m) => rows.filter((r) => r.month === m);

// Months with data before `month`, most recent first (complete months only)
export function previousMonths(rows, month, n = 3) {
  return monthsWithData(rows).filter((m) => m < month).slice(-n).reverse();
}

// Average of previous months' summaries ("your typical month")
export function typical(rows, month, n = 3) {
  const ms = previousMonths(rows, month, n);
  if (!ms.length) return null;
  const sums = ms.map((m) => summarize(rowsInMonth(rows, m)));
  const avg = (f) => sums.reduce((s, x) => s + f(x), 0) / sums.length;
  const cats = new Set(sums.flatMap((x) => Object.keys(x.byCategory)));
  return {
    months: ms,
    spend: avg((x) => x.spend), income: avg((x) => x.income), invested: avg((x) => x.invested),
    byCategory: Object.fromEntries([...cats].map((c) => [c, avg((x) => x.byCategory[c] || 0)])),
  };
}

// Cumulative spending by day of month: [{ day, value }]
export function cumulativeByDay(rows, month) {
  const n = daysInMonth(month), daily = new Array(n + 1).fill(0);
  const by = rowsInMonth(rows, month);
  for (const r of by) {
    const d = r.t.month ? n : Math.min(n, +r.t.date.slice(8, 10)); // moved-in charges land at month end
    if (r.type === "expense") daily[d] += r.amount;
    if (r.type === "refund") daily[d] -= r.amount;
    if (r.type === "reimbursement") daily[d] -= r.amount;
  }
  let c = 0;
  return Array.from({ length: n }, (_, i) => ({ day: i + 1, value: (c += daily[i + 1]) }));
}

// Recurring charges: a merchant charged in at least 3 of the last 6 months with
// similar amounts. Flags price changes and charges that started recently.
const RECURRING_CATEGORIES = new Set(["Subscriptions", "Utilities", "Insurance", "Entertainment", "Fitness", "Health", "Personal Care", "Other"]);
export function recurringCharges(rows) {
  const months = monthsWithData(rows);
  const window = months.slice(-6);
  const latest = months[months.length - 1];
  const byMerchant = new Map();
  for (const r of rows) {
    // Bills and subscriptions, not everyday spending that happens to repeat
    if (r.type !== "expense" || !window.includes(r.month) || !RECURRING_CATEGORIES.has(r.category)) continue;
    if (!byMerchant.has(r.merchant)) byMerchant.set(r.merchant, []);
    byMerchant.get(r.merchant).push(r);
  }
  const out = [];
  for (const [merchant, list] of byMerchant) {
    const perMonth = {};
    list.forEach((r) => { (perMonth[r.month] ||= []).push(r.amount); });
    const ms = Object.keys(perMonth).sort();
    if (ms.length < 3) continue;
    const amounts = list.map((r) => r.amount).sort((a, b) => a - b);
    const median = amounts[Math.floor(amounts.length / 2)];
    // Similar amounts: most charges within 25% of the median, about one charge a month
    const similar = amounts.filter((a) => Math.abs(a - median) <= median * 0.25).length / amounts.length;
    const perMonthCount = list.length / ms.length;
    if (similar < 0.8 || perMonthCount > 2.5) continue;
    const sorted = [...list].sort((a, b) => a.t.date.localeCompare(b.t.date));
    const last = sorted[sorted.length - 1], prev = sorted[sorted.length - 2];
    const typicalCharge = (a) => Math.abs(a - median) <= median * 0.5;
    const change = prev && typicalCharge(last.amount) && typicalCharge(prev.amount) && Math.abs(last.amount - prev.amount) >= 0.5
      && Math.abs(last.amount - prev.amount) / prev.amount >= 0.05 ? (last.amount - prev.amount) / prev.amount * 100 : null;
    out.push({
      merchant, name: last.name, category: last.category, amount: last.amount, median,
      monthly: median * Math.min(perMonthCount, 2.5), months: ms.length, lastDate: last.t.date,
      active: ms.includes(latest) || ms.includes(addMonths(latest, -1)),
      isNew: ms[0] >= addMonths(latest, -3) && window.length >= 5, change,
    });
  }
  return out.sort((a, b) => b.monthly - a.monthly);
}

// ─── Periods (weeks and months) ──────────────────────────────────────────────
const pad = (n) => String(n).padStart(2, "0");
export const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseDay = (s) => new Date(s + "T12:00:00");
export const addDays = (s, n) => { const d = parseDay(s); d.setDate(d.getDate() + n); return isoDate(d); };
export const mondayOf = (s) => { const d = parseDay(s); return addDays(s, -((d.getDay() + 6) % 7)); };
const fmtShort = (s) => parseDay(s).toLocaleDateString("en-US", { month: "short", day: "numeric" });

// A week runs Monday to Sunday. Months use each charge's display month, so a
// charge moved to another month counts there.
export function makePeriod(mode, anchor) {
  if (mode === "week") {
    const start = mondayOf(anchor), end = addDays(start, 6);
    const sameMonth = start.slice(0, 7) === end.slice(0, 7);
    return { mode, key: start, start, end, days: 7,
      label: `${fmtShort(start)} – ${sameMonth ? parseDay(end).getDate() : fmtShort(end)}, ${end.slice(0, 4)}`,
      short: fmtShort(start), noun: "week" };
  }
  const key = anchor.slice(0, 7), n = daysInMonth(key);
  return { mode, key, start: `${key}-01`, end: `${key}-${pad(n)}`, days: n,
    label: monthLabel(key), short: monthLabel(key, { month: "short" }), noun: "month" };
}
export const shiftPeriod = (P, n) => (P.mode === "week" ? makePeriod("week", addDays(P.start, 7 * n)) : makePeriod("month", addMonths(P.key, n) + "-01"));
export const inPeriod = (r, P) => (P.mode === "month" ? r.month === P.key : r.t.date >= P.start && r.t.date <= P.end);
export const rowsInPeriod = (rows, P) => rows.filter((r) => inPeriod(r, P));

// Spending contribution of one row: charges count, refunds reduce, nothing else
export const spendOf = (r) => (r.type === "expense" ? r.amount : r.type === "refund" ? -r.amount : 0);

// Day index (0-based) of a row within its period
export function dayIndex(r, P) {
  if (P.mode === "month" && !r.t.date.startsWith(P.key)) return P.days - 1; // moved in from another month
  return Math.round((parseDay(r.t.date) - parseDay(P.start)) / 86400000);
}

// The last n periods ending at P, oldest first, with spending by category
export function periodSeries(rows, P, n) {
  const periods = Array.from({ length: n }, (_, i) => shiftPeriod(P, i - n + 1));
  return periods.map((p) => {
    const rs = rowsInPeriod(rows, p), by = spendByCategory(rs), general = generalOf(rs);
    return { period: p, byCategory: by, general, total: Math.max(0, Object.values(by).reduce((a, b) => a + b, 0) - general) };
  });
}
