// Expense data: transactions, rules, merchant names, profile and accounts,
// each stored as a JSON file under data/ via /api/store. Every change saves
// immediately; a write is refused if the file changed on disk since it was loaded.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { analyze, normalizeMerchant, recategorize, setCategoryRanking } from "../../lib/expenses/engine.js";
import { lastDataDate, monthsWithData, spendByCategory } from "../../lib/expenses/stats.js";
import { mergeStatement, parseStatement } from "../../lib/expenses/statements.js";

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
  stateRef.current = state;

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
    queues.current[name] = (queues.current[name] || Promise.resolve()).then(run).catch((e) => setError(`Couldn't save ${name}: ${e.message}`));
    return queues.current[name];
  }, []);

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

  const saveRules = useCallback((nextRules) => {
    save("rules", nextRules);
    save("transactions", recategorize(stateRef.current.transactions, nextRules, stateRef.current.profile));
  }, [save]);

  // "Always categorize <merchant> as <category>": an exact rule; hand-set charges for
  // that merchant that already agree are released so the rule governs them.
  const makeRule = useCallback((merchant, category) => {
    const nextRules = [{ p: merchant, cat: category, exact: true }, ...stateRef.current.rules.filter((r) => !(r.exact && r.p === merchant))];
    const released = stateRef.current.transactions.map((t) =>
      t.locked && t.category === category && normalizeMerchant(t.description) === merchant ? (({ locked, ...rest }) => rest)(t) : t);
    save("rules", nextRules);
    save("transactions", recategorize(released, nextRules, stateRef.current.profile));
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
    if (parsed.endBalance && parsed.source === "checking") {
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

  return {
    loaded, error, setError, inboxResult, setInboxResult,
    transactions, rules, merchants, profile, accounts, rows, months, lastDate,
    updateTxn, setCategory, makeRule, saveRules, setMerchantName, updateProfile, updateAccounts, importStatement,
  };
}
