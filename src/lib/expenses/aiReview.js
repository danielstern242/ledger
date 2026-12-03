// ─── AI review: a CSV round trip for tagging and pattern-spotting ─────────────
// Export every transaction (untagged ones flagged) as a CSV whose "#" header
// lines tell an AI model what to do. The model returns a smaller CSV of changes;
// planReview() turns it into a preview, and the app applies it in one save.
//
// What the returned file can do, per transaction id (blank cells change nothing):
//   category       one of CATEGORIES (case doesn't matter); the row is locked
//   merchant_name  a clean display name for this merchant (all its charges)
//   make_rule      yes → always file this merchant under that category
//   pair_with      for a reimbursement: the id of the charge it pays back
//                  (the row becomes Reimbursement and that charge shrinks to your share)
//   show_in_month  YYYY-MM: count it in another month (e.g. rent paid early)
//   note           a short note kept on the transaction
//   why            the model's reason, shown in the preview only
import { parseCsv } from "../importCsv.js";
import { CATEGORIES, normalizeMerchant } from "./engine.js";

const EXPORT_COLUMNS = ["id", "date", "amount", "account", "description", "category", "needs_tag", "plaid_category", "plaid_merchant", "paired_with", "offsets", "note"];
export const RETURN_COLUMNS = ["id", "category", "merchant_name", "make_rule", "pair_with", "offsets", "show_in_month", "note", "why"];

const cell = (v) => {
  const s = v == null ? "" : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const line = (vals) => vals.map(cell).join(",");

export function buildReviewExport(txns, { today = new Date().toLocaleDateString("en-CA") } = {}) {
  const untagged = txns.filter((t) => t.needsReview).length;
  const header = [
    `# Ledger transactions for AI review, exported ${today}. ${txns.length} transactions, ${untagged} marked needs_tag=yes.`,
    "# Amounts: negative = money out (spending), positive = money in. Card payments and transfers between own accounts are already left out.",
    "# TASK 1: For every row with needs_tag=yes, choose a category. Look merchants up on the web when the description is unclear.",
    "# TASK 2: Across ALL rows, find patterns worth recording: reimbursements (money in that pays back a specific charge, e.g. Venmo/Zelle from a friend",
    "#   after a dinner or rent), charges in the wrong category, refunds, rent paid early that belongs to the next month, and recurring merchants that deserve a rule.",
    `# Allowed categories: ${CATEGORIES.join(", ")}.`,
    "#   Reimbursement = money in that pays you back (friends' Venmo/Zelle for shared costs, Venmo cash-outs, a roommate's rent). It counts as NEGATIVE spending.",
    "#   Peer Payments = money you send to people. Income = pay, interest, bonuses, rebates. Don't label reimbursements as Income.",
    `# RETURN a CSV with this header: ${RETURN_COLUMNS.join(",")}`,
    "#   One row per transaction you want to change, using the id from this file. Leave a cell blank to leave that field alone.",
    "#   make_rule = yes to file all future charges from this merchant under the category. pair_with = id of the one charge a reimbursement pays back.",
    "#   offsets = for a reimbursement without one specific charge, the spending category it pays back (e.g. Dining for friends paying for dinners).",
    "#   show_in_month = YYYY-MM to count the row in another month. why = one short reason (shown to the user, not saved).",
    "#   Also list any merchants you could not identify at the end, in lines starting with #.",
  ];
  const rows = txns.map((t) => line([t.id, t.date, t.amount, t.account || t.source || "", t.description, t.category, t.needsReview ? "yes" : "no",
    t.pfc || "", t.merchantName || "", t.pairWith || "", t.offsets || "", t.notes || ""]));
  return [...header, line(EXPORT_COLUMNS), ...rows].join("\n") + "\n";
}

const YES = /^(y|yes|true|1|x)$/i;
const findCategory = (s) => CATEGORIES.find((c) => c.toLowerCase() === String(s || "").trim().toLowerCase()) || null;

// → { changes: [{ id, before, patch, why }], rules: [{p, cat, exact}], merchants: {merchant: name},
//     counts: {category: n}, summary: {...}, problems: [string], comments: [string] }
export function planReview(text, txns, existingRules = []) {
  const lines = String(text || "").split(/\r?\n/);
  const comments = lines.filter((l) => l.trim().startsWith("#")).map((l) => l.replace(/^\s*#\s?/, "").trim()).filter(Boolean);
  const table = parseCsv(lines.filter((l) => !l.trim().startsWith("#") && l.trim()).join("\n"));
  const problems = [];
  if (!table.length) return { changes: [], rules: [], merchants: {}, counts: {}, summary: {}, problems: ["The file is empty."], comments };
  const head = table[0].map((h) => h.toLowerCase().replace(/\s+/g, "_"));
  const col = (name) => head.indexOf(name);
  if (col("id") === -1) return { changes: [], rules: [], merchants: {}, counts: {}, summary: {}, problems: ["The file needs an id column (use the ids from the export)."], comments };

  const byId = new Map(txns.map((t) => [t.id, t]));
  const changes = new Map(), rules = new Map(), merchants = {};
  const summary = { categories: 0, rules: 0, names: 0, pairs: 0, months: 0, notes: 0 };
  const get = (r, name) => (col(name) === -1 ? "" : (r[col(name)] || "").trim());

  for (const r of table.slice(1)) {
    const id = get(r, "id");
    if (!id) continue;
    const t = byId.get(id);
    if (!t) { problems.push(`No transaction with id ${id.length > 40 ? id.slice(0, 40) + "…" : id}`); continue; }
    const ch = changes.get(id) || { id, before: t, patch: {}, why: "" };
    const label = `${t.date} ${t.description.slice(0, 40)}`;

    const rawCat = get(r, "category");
    let cat = null;
    if (rawCat) {
      cat = findCategory(rawCat);
      if (!cat) problems.push(`${label}: "${rawCat}" isn't a category`);
      else if (cat !== t.category || t.needsReview) { ch.patch.category = cat; ch.patch.locked = true; ch.patch.needsReview = undefined; summary.categories++; }
    }
    const pair = get(r, "pair_with");
    if (pair) {
      const target = byId.get(pair);
      if (!target) problems.push(`${label}: pair_with ${pair.slice(0, 30)} isn't a transaction`);
      else if (!(t.amount > 0 && target.amount < 0)) problems.push(`${label}: only money in can pay back a charge`);
      else {
        ch.patch.pairWith = pair; summary.pairs++;
        if (t.category !== "Reimbursement") { ch.patch.category = "Reimbursement"; ch.patch.locked = true; ch.patch.needsReview = undefined; }
      }
    }
    const off = get(r, "offsets");
    if (off) {
      const oc = findCategory(off);
      if (!oc || ["Investments", "Income", "Reimbursement"].includes(oc)) problems.push(`${label}: offsets "${off}" isn't a spending category`);
      else if (!(t.amount > 0)) problems.push(`${label}: only money in can offset spending`);
      else if (oc !== t.offsets) {
        ch.patch.offsets = oc; summary.offsets = (summary.offsets || 0) + 1;
        if (t.category !== "Reimbursement") { ch.patch.category = "Reimbursement"; ch.patch.locked = true; ch.patch.needsReview = undefined; }
      }
    }
    const month = get(r, "show_in_month");
    if (month) {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) problems.push(`${label}: show_in_month "${month}" should look like 2026-11`);
      else if (month !== (t.month || t.date.slice(0, 7))) { ch.patch.month = month; summary.months++; }
    }
    const note = get(r, "note");
    if (note && note !== t.notes) { ch.patch.notes = note.slice(0, 300); summary.notes++; }
    const merchant = normalizeMerchant(t.description);
    const name = get(r, "merchant_name");
    if (name && merchant && !merchants[merchant]) { merchants[merchant] = name.slice(0, 60); summary.names++; }
    const finalCat = ch.patch.category || cat;
    if (YES.test(get(r, "make_rule")) && finalCat && merchant && !rules.has(merchant)) {
      const existing = existingRules.find((x) => x.exact && x.p === merchant);
      if (existing?.cat !== finalCat) { rules.set(merchant, { p: merchant, cat: finalCat, exact: true }); summary.rules++; }
    }
    ch.why = get(r, "why") || ch.why;
    if (Object.keys(ch.patch).length) changes.set(id, ch);
  }
  const counts = {};
  for (const c of changes.values()) if (c.patch.category) counts[c.patch.category] = (counts[c.patch.category] || 0) + 1;
  return { changes: [...changes.values()], rules: [...rules.values()], merchants, counts, summary, problems, comments };
}

// Apply a plan to the transaction list (pure). Keys set to undefined are removed.
export function applyReview(txns, plan) {
  const byId = new Map(plan.changes.map((c) => [c.id, c.patch]));
  return txns.map((t) => {
    const p = byId.get(t.id);
    if (!p) return t;
    const u = { ...t, ...p };
    for (const k of Object.keys(p)) if (p[k] === undefined) delete u[k];
    return u;
  });
}
