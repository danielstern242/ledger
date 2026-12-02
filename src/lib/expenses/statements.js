// ─── Bank and card statement import ───────────────────────────────────────────
// Bank of America checking and credit card exports are recognised exactly (the
// formats Money Quest used); other banks work when the CSV has a date, a
// description and either one signed amount column or separate debit/credit columns.
import { parseCsv, parseNumber } from "../importCsv.js";
import { categorize, isTransfer, normDesc } from "./engine.js";

const pad = (n) => String(n).padStart(2, "0");
// "04/17/2026", "4/17/26", "2026-04-17" → "2026-04-17"
export function toISODate(s) {
  const t = String(s || "").trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (m) { const y = m[3].length === 2 ? 2000 + +m[3] : +m[3]; return `${y}-${pad(m[1])}-${pad(m[2])}`; }
  const d = new Date(t);
  return isNaN(d) ? null : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const find = (header, re) => header.findIndex((h) => re.test(h.trim()));

// Returns { format, account, rows: [{ date, description, amount, source, refId?, balance? }], endBalance? }
export function parseStatement(text, fileName = "") {
  const rows = parseCsv(text.replace(/^﻿/, ""));
  const hIdx = rows.findIndex((r) => find(r, /^(date|posted date|transaction date|trans\. date)$/i) !== -1 && find(r, /^(description|payee|merchant|name)$/i) !== -1);
  if (hIdx === -1) throw new Error("Couldn't find a header row with Date and Description columns.");
  const h = rows[hIdx];
  const col = {
    date: find(h, /^(date|posted date|transaction date|trans\. date)$/i),
    desc: find(h, /^(description|payee|merchant|name)$/i),
    amount: find(h, /^amount$/i),
    debit: find(h, /^(debit|withdrawals?|charges?)$/i),
    credit: find(h, /^(credit|deposits?|payments?)$/i),
    ref: find(h, /^reference number$/i),
    balance: find(h, /^running bal\.?(ance)?$|^balance$/i),
  };
  if (col.amount === -1 && col.debit === -1) throw new Error("Couldn't find an Amount column (or Debit/Credit columns).");
  const isBofaCredit = h.some((x) => /^posted date$/i.test(x)) && col.ref !== -1;
  const isBofaChecking = col.balance !== -1 && /^date$/i.test(h[col.date]);
  const source = isBofaCredit ? "credit" : isBofaChecking ? "checking"
    : /card|credit|visa|amex|mastercard/i.test(fileName) ? "credit" : "checking";
  // Card exports from some banks list purchases as positive numbers
  const out = [];
  let endBalance = null;
  for (const r of rows.slice(hIdx + 1)) {
    const date = toISODate(r[col.date]);
    const description = (r[col.desc] || "").trim();
    if (!date || !description || /beginning balance/i.test(description)) continue;
    let amount = col.amount !== -1 ? parseNumber(r[col.amount])
      : (parseNumber(r[col.credit]) || 0) - (parseNumber(r[col.debit]) || 0);
    if (!Number.isFinite(amount) || amount === 0) continue;
    const row = { date, description, amount, source };
    if (col.ref !== -1 && r[col.ref]) row.refId = r[col.ref].trim();
    if (col.balance !== -1) { const b = parseNumber(r[col.balance]); if (Number.isFinite(b)) { row.balance = b; endBalance = { date, balance: b }; } }
    out.push(row);
  }
  if (!out.length) throw new Error("No transactions found in this file.");
  // Generic card files where charges are positive: flip so money out is negative
  if (!isBofaCredit && source === "credit" && out.filter((x) => x.amount > 0).length > out.length / 2) out.forEach((x) => (x.amount = -x.amount));
  return { format: isBofaCredit ? "Bank of America credit card" : isBofaChecking ? "Bank of America checking" : "bank statement", source, rows: out, endBalance };
}

// Stable id: the bank's reference number (plus amount) when there is one, else date|description|amount
// plus a counter for genuinely identical same-day charges (matches Money Quest's keys).
export function withIds(rows) {
  const seen = {};
  return rows.map((r) => {
    // Amount is part of the id: Bank of America gives a foreign transaction fee the
    // same reference number as the purchase it belongs to.
    if (r.refId) return { ...r, id: `ref|${r.refId}|${r.amount}` };
    const base = `${r.date}|${r.description}|${r.amount}`;
    const n = (seen[base] = (seen[base] || 0) + 1);
    return { ...r, id: n === 1 ? base : `${base}#${n - 1}` };
  });
}

// Merge parsed rows into existing transactions. Skips transfers and anything already there.
export function mergeStatement(existing, parsed, { rules, profile, account }) {
  const have = new Set(existing.map((t) => t.id));
  const haveLoose = new Set(existing.map((t) => `${t.date}|${normDesc(t.description)}|${t.amount}`));
  const added = [];
  let skippedTransfers = 0, duplicates = 0;
  // Once an account syncs automatically, CSV rows from the first synced day on are already there
  const synced = syncStart(existing);
  for (const r of withIds(parsed.rows)) {
    if (isTransfer(r.description, r.amount, r.source, rules, profile)) { skippedTransfers++; continue; }
    if (synced[r.source] && r.date >= synced[r.source]) { duplicates++; continue; }
    if (have.has(r.id) || (!r.refId && haveLoose.has(`${r.date}|${normDesc(r.description)}|${r.amount}`) && !r.id.includes("#"))) { duplicates++; continue; }
    const category = categorize(r.description, rules, profile);
    added.push({ id: r.id, date: r.date, description: r.description, amount: r.amount, source: r.source,
      ...(account ? { account } : {}), category, ...(category === "Other" ? { needsReview: true } : {}) });
  }
  return { transactions: [...existing, ...added], added, skippedTransfers, duplicates };
}

// ─── Automatic sync (Plaid) ───────────────────────────────────────────────────
// Plaid's hints kept on a synced transaction: category + confidence, merchant name, logo
const plaidFields = (r) => Object.fromEntries(["pfc", "pfcConf", "merchantName", "logo"].filter((k) => r[k]).map((k) => [k, r[k]]));
const isSynced = (t) => t.id.startsWith("plaid|");
// Earliest synced date per source ("checking", "credit", …)
export function syncStart(existing) {
  const out = {};
  for (const t of existing) if (isSynced(t) && (!out[t.source] || t.date < out[t.source])) out[t.source] = t.date;
  return out;
}

// Merge one sync batch: { added, modified, removed } with rows shaped like
// { id: "plaid|…", date, description, amount, source, account }. Rows on or before the
// last CSV-imported day for that source are skipped, so history you imported by hand
// isn't counted twice; after that, the synced account takes over.
export function mergeSynced(existing, batch, { rules, profile }) {
  const csvEnd = {};
  for (const t of existing) if (!isSynced(t) && (!csvEnd[t.source] || t.date > csvEnd[t.source])) csvEnd[t.source] = t.date;
  const removed = new Set(batch.removed || []);
  const modified = new Map((batch.modified || []).map((r) => [r.id, r]));
  let changed = 0;
  let next = existing.filter((t) => { if (removed.has(t.id)) { changed++; return false; } return true; }).map((t) => {
    const m = modified.get(t.id);
    if (!m) return t;
    changed++;
    const u = { ...t, date: m.date, description: m.description, amount: m.amount, ...plaidFields(m) };
    if (!t.locked) {
      u.category = categorize(m.description, rules, profile, m);
      if (u.category === "TRANSFER") return null; // now known to be a card payment or transfer
      if (u.category === "Other") u.needsReview = true; else delete u.needsReview;
    }
    return u;
  }).filter(Boolean);
  const have = new Set(next.map((t) => t.id));
  const index = new Map(next.map((t, i) => [t.id, i]));
  const added = [];
  let skippedTransfers = 0, duplicates = 0;
  for (const r of batch.added || []) {
    if (have.has(r.id)) {
      // Already here (a re-sync): fill in Plaid's hints it was saved without
      const i = index.get(r.id), t = next[i], hints = plaidFields(r);
      if (i !== undefined && Object.keys(hints).some((k) => t[k] !== hints[k])) {
        const u = { ...t, ...hints };
        if (!t.locked && t.category === "Other") {
          const c = categorize(u.description, rules, profile, u);
          if (c !== "TRANSFER" && c !== "Other") { u.category = c; delete u.needsReview; }
        }
        next[i] = u; changed++;
      }
      duplicates++; continue;
    }
    if (csvEnd[r.source] && r.date <= csvEnd[r.source]) { duplicates++; continue; }
    if (isTransfer(r.description, r.amount, r.source, rules, profile, r)) { skippedTransfers++; continue; }
    const category = categorize(r.description, rules, profile, r);
    added.push({ id: r.id, date: r.date, description: r.description, amount: r.amount, source: r.source,
      ...(r.account ? { account: r.account } : {}), ...plaidFields(r), category, ...(category === "Other" ? { needsReview: true } : {}) });
    have.add(r.id);
  }
  next = [...next, ...added];
  return { transactions: next, added, changed, skippedTransfers, duplicates };
}
