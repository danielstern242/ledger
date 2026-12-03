// Expense data: transactions, rules, merchant names, profile and accounts,
// each stored as a JSON file under data/ via /api/store. Every change saves
// immediately; a write is refused if the file changed on disk since it was loaded.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { analyze, migrateBuiltIns, normalizeMerchant, recategorize, setCategoryRanking } from "../../lib/expenses/engine.js";
import { lastDataDate, monthsWithData, spendByCategory } from "../../lib/expenses/stats.js";
import { mergeStatement, mergeSynced, parseStatement } from "../../lib/expenses/statements.js";
import { applyReview } from "../../lib/expenses/aiReview.js";

const DEFAULTS = {
  transactions: [], rules: [], merchants: {},
  profile: { incomeKeywords: "", rentKeyword: "", reimbursementKeyword: "", notes: "" },
  accounts: { accounts: [], snapshots: [] },
};
const NAMES = Object.keys(DEFAULTS);

export function useExpenses() {
  const [state, setState] = useState(DEFAULTS);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(null);
  const mtimes = useRef({});
  const queues = useRef({});
  const saved = useRef(new Set());
  const stateRef = useRef(DEFAULTS);
  // Latest state for callbacks; save() also moves it forward between renders
  stateRef.current = state; // eslint-disable-line react-hooks/refs

  useEffect(() => {
    let cancelled = false;
    Promise.all(NAMES.map((n) => fetch(`/api/store/${n}`).then((r) => r.json()).then((b) => [n, b])))
      .then((entries) => {
        if (cancelled) return;
        const next = { ...DEFAULTS };
        for (const [n, b] of entries) {
          // Keep the timestamp from a save made while this load was in flight
          if (!saved.current.has(n)) mtimes.current[n] = b.mtime ?? undefined;
          if (b.data != null) next[n] = b.data;
        }
        setState(next); setLoaded(true);
      })
      .catch((e) => { if (!cancelled) { setError(`Couldn't load expense data: ${e.message}`); setLoaded(true); } });
    return () => { cancelled = true; };
  }, []);

  // Save one store; writes to the same file run one after another
  const save = useCallback((name, data) => {
    stateRef.current = { ...stateRef.current, [name]: data }; // later calls in the same tick build on this
    setState((s) => ({ ...s, [name]: data }));
    const run = async () => {
      const r = await fetch(`/api/store/${name}`, { method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data, baseMtime: mtimes.current[name] ?? undefined }) });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(b.error || `HTTP ${r.status}`);
      mtimes.current[name] = b.mtime;
      saved.current.add(name);
    };
    // Resolves to true once saved, false if the save failed
    queues.current[name] = (queues.current[name] || Promise.resolve()).then(run)
      .then(() => true, (e) => { setError(`Couldn't save ${name}: ${e.message}`); return false; });
    return queues.current[name];
  }, []);

  // After an update to Ledger's built-in rules: drop card payments that slipped through and
  // move rows to newly recognized categories (backup first; see migrateBuiltIns)
  useEffect(() => {
    if (!loaded) return;
    const s = stateRef.current;
    const m = migrateBuiltIns(s.transactions, s.rules, s.profile);
    if (!m.removed && !m.moved) return;
    fetch("/api/store-backup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ label: "update" }) })
      .then((r) => { if (r.ok) save("transactions", m.txns); });
  }, [loaded, save]);

  const { transactions, rules, merchants, profile, accounts } = state;
  const rows = useMemo(() => analyze(transactions, profile, merchants), [transactions, profile, merchants]);
  const months = useMemo(() => monthsWithData(rows), [rows]);
  useMemo(() => setCategoryRanking(Object.entries(spendByCategory(rows)).sort((a, b) => b[1] - a[1]).map(([c]) => c)), [rows]);
  const lastDate = useMemo(() => lastDataDate(rows), [rows]);

  // ── Transactions ──
  const updateTxn = useCallback((id, patch) => {
    const next = stateRef.current.transactions.map((t) => {
      if (t.id !== id) return t;
      const u = { ...t, ...patch };
      for (const k of Object.keys(patch)) if (patch[k] === undefined || patch[k] === "" || patch[k] === null) delete u[k];
      return u;
    });
    save("transactions", next);
  }, [save]);

  // Set a category by hand. Returns what a matching rule would cover, so the UI can offer one.
  const setCategory = useCallback((id, category) => {
    const t = stateRef.current.transactions.find((x) => x.id === id);
    if (!t) return null;
    updateTxn(id, { category, locked: true, needsReview: undefined });
    const merchant = normalizeMerchant(t.description);
    const existing = stateRef.current.rules.find((r) => r.exact && r.p === merchant);
    if (existing?.cat === category) return null;
    const count = stateRef.current.transactions.filter((x) => normalizeMerchant(x.description) === merchant).length;
    return { merchant, category, count, replaces: existing?.cat || null };
  }, [updateTxn]);

  // Set many categories by hand in one save: { id: category }
  const setCategories = useCallback((byId) => {
    const next = stateRef.current.transactions.map((t) => {
      if (!byId[t.id]) return t;
      const { needsReview, ...rest } = t; // eslint-disable-line no-unused-vars
      return { ...rest, category: byId[t.id], locked: true };
    });
    return save("transactions", next);
  }, [save]);

  const saveRules = useCallback((nextRules) => {
    save("rules", nextRules);
    save("transactions", recategorize(stateRef.current.transactions, nextRules, stateRef.current.profile));
  }, [save]);

  // "Always categorize <merchant> as <category>": an exact rule; hand-set charges for
  // that merchant that already agree are released so the rule governs them.
  const makeRule = useCallback((merchant, category) => {
    const nextRules = [{ p: merchant, cat: category, exact: true }, ...stateRef.current.rules.filter((r) => !(r.exact && r.p === merchant))];
    const released = stateRef.current.transactions.map((t) =>
      t.locked && t.category === category && normalizeMerchant(t.description) === merchant ? (({ locked, ...rest }) => rest)(t) : t); // eslint-disable-line no-unused-vars
    save("rules", nextRules);
    save("transactions", recategorize(released, nextRules, stateRef.current.profile));
  }, [save]);

  // AI review import: back up, then apply categories, notes, pairings, months, names and rules in one go
  const applyAIReview = useCallback(async (plan) => {
    const b = await fetch("/api/store-backup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ label: "ai-review" }) });
    if (!b.ok) throw new Error("Couldn't back up your data first, so nothing was changed");
    const s = stateRef.current;
    const nextRules = [...plan.rules, ...s.rules.filter((r) => !(r.exact && plan.rules.some((x) => x.p === r.p)))];
    const nextMerchants = { ...s.merchants, ...plan.merchants };
    const nextTxns = recategorize(applyReview(s.transactions, plan), nextRules, s.profile);
    const saves = [save("transactions", nextTxns)];
    if (plan.rules.length) saves.push(save("rules", nextRules));
    if (Object.keys(plan.merchants).length) saves.push(save("merchants", nextMerchants));
    if ((await Promise.all(saves)).includes(false)) throw new Error("Couldn't save everything; your backup is in the data folder");
    return (await b.json()).dir;
  }, [save]);

  const setMerchantName = useCallback((merchant, name) => {
    const next = { ...stateRef.current.merchants };
    if (name?.trim()) next[merchant] = name.trim(); else delete next[merchant];
    save("merchants", next);
  }, [save]);

  const updateProfile = useCallback((patch) => {
    const next = { ...stateRef.current.profile, ...patch };
    save("profile", next);
    save("transactions", recategorize(stateRef.current.transactions, stateRef.current.rules, next));
  }, [save]);
  const updateAccounts = useCallback((next) => save("accounts", next), [save]);

  // ── Import ──
  const importStatement = useCallback((text, fileName, account) => {
    const parsed = parseStatement(text, fileName);
    const s = stateRef.current;
    const result = mergeStatement(s.transactions, parsed, { rules: s.rules, profile: s.profile, account });
    if (result.added.length) save("transactions", result.transactions.sort((a, b) => a.date.localeCompare(b.date)));
    // A checking export's running balance keeps your cash balance current
    // (unless checking syncs automatically, which keeps it more current)
    const syncedCash = (s.accounts.accounts || []).some((a) => a.fromSync && a.type === "checking");
    if (parsed.endBalance && parsed.source === "checking" && !syncedCash) {
      const acc = s.accounts.accounts || [];
      const cash = acc.find((a) => a.type === "checking") || { id: "checking", label: "Checking", type: "checking" };
      if (!cash.updated || parsed.endBalance.date >= cash.updated) {
        const nextAcc = [...acc.filter((a) => a.id !== cash.id), { ...cash, balance: parsed.endBalance.balance, updated: parsed.endBalance.date, fromStatement: true }];
        save("accounts", { ...s.accounts, accounts: nextAcc });
      }
    }
    return { ...result, format: parsed.format, source: parsed.source, endBalance: parsed.endBalance };
  }, [save]);

  // Statements dropped into data/inbox import automatically
  const [inboxResult, setInboxResult] = useState(null);
  useEffect(() => {
    if (!loaded) return;
    fetch("/api/inbox").then((r) => r.json()).then(({ files }) => {
      if (!files?.length) return;
      let added = 0; const done = [], failed = [];
      for (const f of files) {
        try { added += importStatement(f.text, f.name).added.length; done.push(f.name); }
        catch (e) { failed.push(`${f.name}: ${e.message}`); }
      }
      if (done.length) fetch("/api/inbox/done", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ names: done }) });
      setInboxResult({ files: done.length, added, failed });
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  // Automatic sync (Plaid): the server queues new transactions, balances and
  // holdings; apply them, then tell the server they're saved so it clears them.
  // Holdings are handed to the app (they belong to the portfolio, not expenses).
  const [syncResult, setSyncResult] = useState(null);
  const [holdingsSync, setHoldingsSync] = useState([]);
  const pullSync = useCallback(async () => {
    const { entries = [] } = await fetch("/api/plaid/queue").then((r) => r.json());
    const s = stateRef.current;
    let txns = s.transactions, accts = s.accounts.accounts || [];
    let added = 0, review = 0, changed = 0, balances = 0;
    const done = [];
    for (const e of entries) {
      if (e.type === "transactions") {
        const r = mergeSynced(txns, e, { rules: s.rules, profile: s.profile });
        txns = r.transactions; added += r.added.length; changed += r.changed;
        review += r.added.filter((t) => t.needsReview).length;
        done.push(e.seq);
      } else if (e.type === "balances") {
        // Accounts the server says not to count (a brokerage account seen through the bank login)
        if (e.drop?.length) accts = accts.filter((a) => !e.drop.includes(a.id));
        for (const b of e.balances) {
          const prev = accts.find((a) => a.id === b.id);
          // Keep a name or type you changed by hand
          accts = [...accts.filter((a) => a.id !== b.id), { ...b, ...(prev ? { label: prev.label, type: prev.type } : {}), fromSync: true }];
        }
        balances += e.balances.length + (e.drop?.length || 0);
        done.push(e.seq);
      }
    }
    const holdings = entries.filter((e) => e.type === "holdings");
    if (!done.length) { if (holdings.length) setHoldingsSync(holdings); return { added: 0, review: 0, changed: 0, holdings: holdings.length }; }
    const saves = [];
    if (txns !== s.transactions) saves.push(save("transactions", [...txns].sort((a, b) => a.date.localeCompare(b.date))));
    if (balances) {
      // Drop the statement-based cash balance once checking syncs, so cash isn't counted twice
      const syncedCash = accts.some((a) => a.fromSync && a.type === "checking");
      if (syncedCash) accts = accts.filter((a) => !(a.fromStatement && a.type === "checking"));
      saves.push(save("accounts", { ...s.accounts, accounts: accts }));
    }
    // Only clear the server's queue once everything is saved, so nothing is lost
    if ((await Promise.all(saves)).includes(false)) throw new Error("Couldn't save synced data");
    await fetch("/api/plaid/queue/done", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ seqs: done }) });
    if (holdings.length) setHoldingsSync(holdings);
    return { added, review, changed, holdings: holdings.length };
  }, [save]);

  useEffect(() => {
    if (!loaded) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the state is set when the fetch resolves
    pullSync().then((r) => { if (r.added || r.changed) setSyncResult(r); }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  // While the app is open, pick up what the server has synced since (balances refresh hourly)
  useEffect(() => {
    if (!loaded) return;
    const id = setInterval(() => { pullSync().catch(() => {}); }, 10 * 60 * 1000);
    return () => clearInterval(id);
  }, [loaded, pullSync]);

  // Refresh just the balances (Plaid's latest copy, which can lag the bank a little)
  const refreshBalances = useCallback(async () => {
    const r = await fetch("/api/plaid/balances", { method: "POST" });
    const b = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(b.error || `HTTP ${r.status}`);
    return pullSync();
  }, [pullSync]);

  // "Sync now": ask the server to fetch from Plaid, then apply what came back
  const syncNow = useCallback(async () => {
    const r = await fetch("/api/plaid/sync", { method: "POST" });
    const b = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(b.error || `HTTP ${r.status}`);
    const applied = await pullSync();
    return { ...applied, errors: (b.results || []).filter((x) => x.error) };
  }, [pullSync]);

  return {
    loaded, error, setError, inboxResult, setInboxResult, syncResult, setSyncResult, holdingsSync, setHoldingsSync, pullSync, syncNow, refreshBalances,
    transactions, rules, merchants, profile, accounts, rows, months, lastDate,
    updateTxn, setCategory, setCategories, makeRule, saveRules, setMerchantName, updateProfile, updateAccounts, importStatement, applyAIReview,
  };
}
