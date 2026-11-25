// ─── Money Quest backup → Ledger ──────────────────────────────────────────────
// One-time import of a "money-quest-backup-v1" file: the active transactions,
// your corrections, learned rules, merchant names, budgets, profile, manual
// accounts and net worth snapshots. Saved profiles inside the backup (including
// anyone else's data) are ignored.
import { CATEGORIES, LEGACY_CATEGORY, normalizeMerchant } from "./engine.js";

const mapCat = (c) => (c in LEGACY_CATEGORY ? LEGACY_CATEGORY[c] : c);
const parse = (s, fallback) => { try { return s == null ? fallback : JSON.parse(s); } catch { return fallback; } };

// Money Quest ids look like "<epoch ms>|<description>|<amount>[#n]" or "ref|<reference>"
function convertId(key, date, amount) {
  if (key.startsWith("ref|")) return `${key}|${amount}`;
  const first = key.indexOf("|"), last = key.lastIndexOf("|");
  const desc = key.slice(first + 1, last);
  const [amt, seq] = key.slice(last + 1).split("#");
  return `${date}|${desc}|${amt}${seq ? "#" + seq : ""}`;
}

export function isMoneyQuestBackup(obj) { return obj?._format === "money-quest-backup-v1" && obj.keys; }

export function migrateMoneyQuest(backup) {
  const k = backup.keys;
  const dash = parse(k["finance-dashboard-v2"], { txns: [] });
  const overrides = dash.overrides || {}, dateOverrides = dash.dateOverrides || {};
  const transactions = [];
  const unknownCats = new Set();
  for (const t of dash.txns || []) {
    if (t.type === "transfer" || t.category === "Transfer") continue;
    const date = (t._origDate || t.date).slice(0, 10);
    const key = t._origKey;
    let category = mapCat(t.category);
    if (!CATEGORIES.includes(category)) { unknownCats.add(category); category = "Other"; }
    const tx = { id: convertId(key, date, t.amount), date, description: t.description, amount: t.amount, source: t.source || "checking", category };
    if (t.refId) tx.refId = t.refId;
    if (overrides[key]) tx.locked = true;
    if (dateOverrides[key]) tx.month = dateOverrides[key];
    if (t.needsReview && category === "Other") tx.needsReview = true;
    transactions.push(tx);
  }

  const rules = parse(k["finance-user-rules-v1"], []).map((r) => ({ p: r.p, cat: mapCat(r.cat) || "Other", ...(r.exact ? { exact: true } : {}), ...(r.enabled === false ? { enabled: false } : {}) }));

  // Merchant display names: Money Quest keyed them by raw description; key by cleaned merchant
  const merchants = {};
  for (const [raw, name] of Object.entries(parse(k["finance-merchant-names-v1"], {}))) {
    const key = raw.startsWith("m|") ? raw.slice(2) : normalizeMerchant(raw);
    if (name && !merchants[key]) merchants[key] = name;
  }

  const budgets = {};
  for (const [c, v] of Object.entries(parse(k["finance-budget-v1"], {}))) if (v > 0) budgets[mapCat(c) || c] = v;

  const p = parse(k["finance-profile-v1"], {});
  const profile = {
    incomeKeywords: p.incomeKeywords || "", rentKeyword: p.rentKeyword || "", reimbursementKeyword: p.reimbursementKeyword || "",
    grossPaycheck: p.grossPaycheck ?? null, payPeriods: p.payPeriods ?? 26, bonusPct: p.bonusPct ?? null, esppPerPaycheck: p.esppPerPaycheck ?? null,
    notes: k["finance-user-context"] || "",
  };

  const pf = parse(k["finance-portfolio-v1"], {});
  const defs = p.manualAccountDefs || [];
  const accounts = defs.map((d) => ({ id: d.id, label: d.label, type: d.type, balance: pf.manualAccounts?.[d.id] ?? null, note: "Carried over from Money Quest" }));
  const snapshots = (parse(k["finance-nw-history-v1"], {}).snapshots || []).map((s) => ({ month: s.date, netWorth: s.nw, note: "Money Quest" }));

  return { transactions, rules, merchants, budgets, profile, accounts: { accounts, snapshots }, unknownCats: [...unknownCats] };
}
