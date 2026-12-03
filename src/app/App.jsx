import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle, BarChart3, Landmark, Check, Download, Eye, EyeOff, Globe, LayoutDashboard, List, Loader2, Moon,
  MoreHorizontal, Plus, Receipt, RefreshCw, Search, Settings, Sparkles, Sun, Upload, Wallet,
} from "lucide-react";
import { AnalyticsView } from "../components/AnalyticsView.jsx";
import { HoldingModal } from "../components/HoldingModal.jsx";
import { ImportModal } from "../components/ImportModal.jsx";
import { MarketView } from "../components/market/MarketView.jsx";
import { CommandPalette } from "./CommandPalette.jsx";
import { HoldingPanel } from "./HoldingPanel.jsx";
import { SettingsModal } from "./SettingsModal.jsx";
import { ConnectionsModal } from "./ConnectionsModal.jsx";
import { SetupWizard } from "./SetupWizard.jsx";
import { useConfigStatus } from "./useConfigStatus.js";
import { Holdings } from "./Holdings.jsx";
import { Overview } from "./Overview.jsx";
import { EXPENSE_TABS, Expenses } from "./expenses/Expenses.jsx";
import { ImportStatementModal } from "./expenses/ImportStatementModal.jsx";
import { useExpenses } from "./expenses/useExpenses.js";
import { netWorthOf } from "./NetWorth.jsx";
import { usePortfolio } from "./usePortfolio.js";
import { Drawer, Menu, PrivacyContext } from "./ui.jsx";
import { SESSION_LABEL } from "../lib/format.js";
import "./theme.css";
import "./yassify.css";
import { Yassify } from "./Yassify.jsx";
import { yass } from "./yass.js";

const VIEWS = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "holdings", label: "Holdings", icon: List },
  { id: "expenses", label: "Expenses", icon: Wallet },
  { id: "analysis", label: "Analysis", icon: BarChart3 },
  { id: "research", label: "Research", icon: Globe },
];
const AUTO_REFRESH_MS = 60_000;
const STALE_MS = 5 * 60_000;

const ago = (ts) => {
  if (!ts) return "Prices not updated yet";
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return "Updated just now";
  if (s < 3600) return `Updated ${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `Updated ${Math.floor(s / 3600)} h ago`;
  return `Updated ${Math.floor(s / 86400)} d ago`;
};

export default function App() {
  const p = usePortfolio();
  const ex = useExpenses();
  const fromHash = () => {
    const [v, sub] = location.hash.slice(1).split("/");
    return { v: VIEWS.some((x) => x.id === v) ? v : null, sub: EXPENSE_TABS.some((t) => t.id === sub) ? sub : null };
  };
  const [view, setViewState] = useState(() => fromHash().v || "overview");
  const [expSub, setExpSubState] = useState(() => fromHash().sub || "spending");
  const [stmtOpen, setStmtOpen] = useState(false);
  const [privacy, setPrivacy] = useState(() => localStorage.getItem("ledger-privacy") === "1");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [connOpen, setConnOpen] = useState(false);
  // First launch: the setup wizard, until it's finished or there's already data
  const [config, refreshConfig] = useConfigStatus();
  const [wizardDone, setWizardDone] = useState(false);
  const [wizardAgain, setWizardAgain] = useState(false);
  const showWizard = wizardAgain || (!!config && !config.error && !config.setupDone && !wizardDone);
  // The desktop app's menu (Ledger → Settings…, Run setup again…)
  useEffect(() => {
    const settings = () => setSettingsOpen(true), setup = () => setWizardAgain(true);
    window.addEventListener("ledger:open-settings", settings); window.addEventListener("ledger:open-setup", setup);
    return () => { window.removeEventListener("ledger:open-settings", settings); window.removeEventListener("ledger:open-setup", setup); };
  }, []);
  const finishWizard = (then) => {
    setWizardDone(true); setWizardAgain(false); refreshConfig();
    if (then === "connect") setConnOpen(true);
    if (then === "statement") setStmtOpen(true);
    if (then === "holdings") p.setModal("import");
  };
  const [settingsVersion, setSettingsVersion] = useState(0); // remounts charts after a settings change
  const { loaded, holdings, handleRefresh, marketOpen, lastRefreshedAt, refreshing, theme, setTheme } = p;

  const go = useCallback((v, sub) => {
    const hash = "#" + v + (v === "expenses" && sub ? "/" + sub : "");
    if (location.hash !== hash) history.pushState(null, "", hash);
    setViewState(v); if (sub) setExpSubState(sub);
    window.scrollTo({ top: 0 });
  }, []);
  const setView = useCallback((v) => go(v, v === "expenses" ? expSub : null), [go, expSub]);
  const setExpSub = useCallback((sub) => go("expenses", sub), [go]);
  useEffect(() => {
    const onHash = () => { const { v, sub } = fromHash(); if (v) setViewState(v); if (sub) setExpSubState(sub); };
    window.addEventListener("popstate", onHash); window.addEventListener("hashchange", onHash);
    return () => { window.removeEventListener("popstate", onHash); window.removeEventListener("hashchange", onHash); };
  }, []);
  useEffect(() => { localStorage.setItem("ledger-privacy", privacy ? "1" : "0"); }, [privacy]);

  // Live prices: refresh on open if stale, then every minute while the market is open
  useEffect(() => {
    if (!loaded || !holdings.length) return;
    if (!lastRefreshedAt || Date.now() - lastRefreshedAt > STALE_MS) handleRefresh({ quiet: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);
  // Refresh every minute whenever any session is trading: pre-market, regular, after hours, overnight
  const trading = p.session !== "closed";
  useEffect(() => {
    if (!loaded || !trading) return;
    const t = setInterval(() => { if (!document.hidden) handleRefresh({ quiet: true }); }, AUTO_REFRESH_MS);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, trading, holdings.length]);

  // ⌘K / Ctrl+K
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPaletteOpen((o) => !o); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const openHolding = useCallback((h) => p.setSelected(h), [p]);
  const selected = p.selected ? p.enriched.find((h) => h.id === p.selected.id) || null : null;
  const isDark = theme === "dark";
  const toast = useCallback((msg, type = "ok") => { p.setToastExiting(false); p.setToast({ type, msg }); }, [p]);
  // Yassify: celebrate every good-news toast (refresh, sync, import, save)
  const yassOn = theme === "yassify";
  useEffect(() => {
    if (!yassOn || !p.toast || p.toast.type !== "ok") return;
    const m = p.toast.msg || "";
    const quip = /price/i.test(m) ? "Fresh prices, fresh face 💅" : /sync/i.test(m) ? "Bank synced. She's organized." : /import/i.test(m) ? "Data imported. Ate." :
      /added|updated|removed/i.test(m) ? "Portfolio edit? Serve." : null;
    yass("toast", { text: quip });
  }, [p.toast, yassOn]);
  // The switch: remembers light or dark so turning it off goes back
  const toggleYassify = useCallback(() => {
    if (theme === "yassify") { setTheme(localStorage.getItem("ledger-theme-before-yass") || "dark"); return; }
    localStorage.setItem("ledger-theme-before-yass", theme);
    setTheme("yassify");
    setTimeout(() => yass("enter"), 60);
  }, [theme, setTheme]);

  // Net worth: every holding (whatever account is selected), plus accounts kept on the Overview
  const holdingsValue = useMemo(() => p.enriched.filter((h) => !p.excludedIds.has(h.id)).reduce((s, h) => s + (h.value || 0), 0), [p.enriched, p.excludedIds]);
  // Record this month's net worth once prices are fresh (one write per session)
  const [snapped, setSnapped] = useState(false);
  useEffect(() => {
    if (snapped || !ex.loaded || !lastRefreshedAt || Date.now() - lastRefreshedAt > STALE_MS || !holdingsValue) return;
    setSnapped(true);
    const month = new Date().toLocaleDateString("en-CA").slice(0, 7);
    const nw = Math.round(netWorthOf(holdingsValue, ex.accounts.accounts) * 100) / 100;
    const snaps = (ex.accounts.snapshots || []).filter((s) => s.month !== month);
    ex.updateAccounts({ ...ex.accounts, snapshots: [...snaps, { month, netWorth: nw }].sort((a, b) => a.month.localeCompare(b.month)) });
  }, [snapped, ex, lastRefreshedAt, holdingsValue]);
  // Statements picked up from data/inbox
  useEffect(() => {
    if (!ex.inboxResult) return;
    const r = ex.inboxResult;
    toast(r.failed.length ? `Couldn't import ${r.failed.join("; ")}` : `Imported ${r.added} transactions from ${r.files} statement${r.files === 1 ? "" : "s"} in data/inbox`, r.failed.length ? "err" : "ok");
    ex.setInboxResult(null);
  }, [ex, toast]);

  // Automatic sync (Plaid): new transactions found when the app opens
  const txnMsg = (r) => `${r.added} new transaction${r.added === 1 ? "" : "s"} from your bank${r.review ? `, ${r.review} need a category` : ""}`;
  useEffect(() => {
    if (!ex.syncResult) return;
    if (ex.syncResult.added) toast(`Synced ${txnMsg(ex.syncResult)}`);
    ex.setSyncResult(null);
  }, [ex, toast]);
  // Brokerage holdings from the sync, applied once the portfolio has loaded
  useEffect(() => {
    if (!p.loaded || !ex.holdingsSync.length) return;
    const entries = ex.holdingsSync;
    ex.setHoldingsSync([]);
    p.applyBrokerSync(entries).then((r) => {
      fetch("/api/plaid/queue/done", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ seqs: entries.map((e) => e.seq) }) });
      if (r.added) toast(`Synced holdings: ${r.added} new position${r.added === 1 ? "" : "s"}`);
    });
  }, [p, ex, toast]);
  // From the Connected accounts dialog: after connecting (apply what's queued) or Sync now
  const onSync = useCallback(async (manual) => {
    const r = manual ? await ex.syncNow() : await ex.pullSync();
    if (r.errors?.length) throw new Error(r.errors.map((e) => `${e.institution}: ${e.error.message}`).join("; "));
    if (manual || r.added) toast(r.added ? `Synced ${txnMsg(r)}` : "Up to date: no new transactions");
  }, [ex, toast]);

  const actions = useMemo(() => [
    { label: "Add holding", icon: Plus, run: () => p.setModal("add"), onClick: () => p.setModal("add") },
    { label: "Import positions", icon: Upload, run: () => p.setModal("import"), onClick: () => p.setModal("import"), keywords: "upload broker merrill" },
    { label: "Export CSV", icon: Download, run: p.handleExport, onClick: p.handleExport, keywords: "download" },
    { label: "Import statements", icon: Receipt, run: () => setStmtOpen(true), onClick: () => setStmtOpen(true), keywords: "bank card expenses transactions csv" },
    { label: "Refresh prices now", icon: RefreshCw, run: () => handleRefresh(), onClick: () => handleRefresh(), keywords: "update quotes" },
    { label: isDark ? "Switch to light mode" : "Switch to dark mode", icon: isDark ? Sun : Moon, run: () => setTheme(isDark ? "light" : "dark"), onClick: () => setTheme(isDark ? "light" : "dark"), keywords: "theme" },
    { label: privacy ? "Show amounts" : "Hide amounts", icon: privacy ? Eye : EyeOff, run: () => setPrivacy((x) => !x), onClick: () => setPrivacy((x) => !x), keywords: "privacy" },
    { label: theme === "yassify" ? "Un-yassify (back to normal)" : "Yassify ✨", icon: Sparkles, run: toggleYassify, onClick: toggleYassify, keywords: "theme pink fun glam slay" },
    { label: "Connected accounts", icon: Landmark, run: () => setConnOpen(true), onClick: () => setConnOpen(true), keywords: "plaid bank sync connect bank of america merrill automatic" },
    { label: "Settings", icon: Settings, run: () => setSettingsOpen(true), onClick: () => setSettingsOpen(true), keywords: "earliest purchase date preferences plaid anthropic api keys connections" },
  ], [p, handleRefresh, isDark, privacy, setTheme, theme, toggleYassify]);

  const commands = useMemo(() => [
    ...VIEWS.map((v) => ({ label: `Go to ${v.label}`, icon: v.icon, group: "Pages", run: () => setView(v.id) })),
    ...EXPENSE_TABS.map((t) => ({ label: `Expenses: ${t.label}`, icon: Wallet, group: "Pages", keywords: "spending", run: () => go("expenses", t.id) })),
    ...(p.accounts.length > 1 ? [
      { label: "Show all accounts", group: "Accounts", run: () => p.setAccountFilter("all") },
      ...p.accounts.map((a) => ({ label: `Show ${a}`, group: "Accounts", run: () => p.setAccountFilter(a) })),
    ] : []),
    ...actions,
  ], [actions, p, setView, go]);

  const paletteHoldings = useMemo(() => p.enriched.map((h) => ({ ...h, open: () => openHolding(h) })), [p.enriched, openHolding]);

  if (!loaded) {
    return (
      <div className="v2" data-theme={theme} style={{ display: "grid", placeItems: "center" }}>
        <Loader2 size={22} style={{ color: "var(--text-3)", animation: "spin 1s linear infinite" }} />
      </div>
    );
  }

  return (
    <PrivacyContext.Provider value={privacy}>
      <div className={`v2${privacy ? " privacy" : ""}`} data-theme={theme}>
        <header className="v2-top">
          <div className="v2-top-inner">
            <div style={{ display: "flex", alignItems: "center", gap: 14, minWidth: 0 }}>
              <a href="#overview" onClick={(e) => { e.preventDefault(); setView("overview"); }} className="v2-wordmark">Ledger</a>
              {p.accounts.length > 1 ? (
                <select value={p.currentAccount} onChange={(e) => p.setAccountFilter(e.target.value)} aria-label="Account"
                  className="v2-account">
                  <option value="all">All accounts</option>
                  {p.accounts.map((a) => <option key={a} value={a}>{a}</option>)}
                </select>
              ) : p.accounts[0] ? <span className="v2-account-static">{p.accounts[0]}</span> : null}
            </div>

            <nav className="v2-nav" aria-label="Sections">
              {VIEWS.map((v) => (
                <button key={v.id} aria-current={view === v.id ? "page" : undefined} onClick={() => setView(v.id)}>{v.label}</button>
              ))}
            </nav>

            <div style={{ display: "flex", alignItems: "center", gap: 6, justifyContent: "flex-end" }}>
              <button className="v2-status" onClick={() => handleRefresh()} title="Refresh prices now" disabled={refreshing}>
                <span className="v2-dot" data-open={marketOpen} data-session={p.session} aria-hidden />
                <span>{SESSION_LABEL[p.session]}</span>
                <span className="v2-status-sub">{refreshing ? "Updating" : ago(lastRefreshedAt)}</span>
              </button>
              <button className="btn btn-ghost v2-search" onClick={() => setPaletteOpen(true)} aria-label="Search and commands">
                <Search size={14} /><span className="v2-search-label">Search</span><kbd>⌘K</kbd>
              </button>
              <button className="btn btn-ghost icon-btn yas-btn" onClick={toggleYassify} aria-pressed={theme === "yassify"}
                aria-label={theme === "yassify" ? "Turn off Yassify" : "Yassify"} title={theme === "yassify" ? "Un-yassify" : "Yassify ✨"}>
                <Sparkles size={16} />
              </button>
              <button className="btn btn-ghost icon-btn" onClick={() => setPrivacy((x) => !x)} aria-pressed={privacy}
                aria-label={privacy ? "Show amounts" : "Hide amounts"} title={privacy ? "Show amounts" : "Hide amounts"}>
                {privacy ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
              <Menu
                trigger={({ toggle, open }) => (
                  <button className="btn btn-ghost icon-btn" onClick={toggle} aria-expanded={open} aria-label="More actions"><MoreHorizontal size={16} /></button>
                )}
                items={[actions[0], actions[1], actions[3], actions[8], "-", actions[2], "-", actions[4], actions[5], actions[7], actions[9]]}
              />
            </div>
          </div>
        </header>

        <main className="v2-main" key={settingsVersion}>
          {view === "overview" && <Overview p={p} ex={ex} holdingsValue={holdingsValue} onOpenHolding={openHolding} onGoHoldings={() => setView("holdings")}
            onGoExpenses={() => go("expenses", "spending")} onImport={() => p.setModal("import")}
            onImportStatement={() => setStmtOpen(true)} onConnect={() => setConnOpen(true)} />}
          {view === "holdings" && <Holdings p={p} onOpenHolding={openHolding} onAdd={() => p.setModal("add")} />}
          {view === "expenses" && <Expenses x={ex} sub={expSub} setSub={setExpSub} onImport={() => setStmtOpen(true)} onConnect={() => setConnOpen(true)} onToast={toast} />}
          {view === "analysis" && (
            <div style={{ display: "grid", gap: 16, gridTemplateColumns: "minmax(0, 1fr)" }}>
              <div>
                <h1 style={{ margin: 0, fontSize: 22, fontWeight: 400 }}>Analysis</h1>
                <p style={{ color: "var(--text-3)", margin: "4px 0 0", fontSize: 13.5 }}>
                  Value history with purchase dates, sector mix, and your best and worst performers.
                </p>
              </div>
              <AnalyticsView sectorData={p.sectorData} gainLossData={p.gainLossData} enriched={p.activeEnriched} totals={p.totals}
                onUpdatePurchaseDates={p.handleUpdatePurchaseDates} />
            </div>
          )}
          {view === "research" && (
            <div style={{ display: "grid", gap: 16, gridTemplateColumns: "minmax(0, 1fr)" }}>
              <h1 style={{ margin: 0, fontSize: 22, fontWeight: 400 }}>Research</h1>
              <MarketView holdings={p.activeEnriched} />
            </div>
          )}
        </main>

        {theme === "yassify" && <Yassify holdings={p.activeEnriched} totals={p.totals} hidden={privacy} view={view} loaded={p.loaded && !!lastRefreshedAt} />}

        <footer className="v2-foot">
          <span>Prices from Yahoo Finance and may be delayed.</span>
          <span>Press ⌘K to search</span>
        </footer>

        <Drawer open={!!selected} onClose={() => p.setSelected(null)} label={selected ? `${selected.ticker} details` : ""}>
          {selected && (
            <HoldingPanel h={selected} totalValue={p.totals.value} excluded={p.excludedIds.has(selected.id)}
              onEdit={() => p.setModal("edit")} onRemove={(id) => p.handleDelete(id)} onToggleExclude={p.handleToggleExclude} />
          )}
        </Drawer>

        {p.modal === "add" && <HoldingModal holdings={p.holdings} accounts={p.accounts} defaultAccount={p.currentAccount === "all" ? "" : p.currentAccount} onClose={() => p.setModal(null)} onSave={p.handleSave} />}
        {p.modal === "edit" && selected && <HoldingModal holding={selected} accounts={p.accounts} onClose={() => p.setModal(null)} onSave={p.handleSave} />}
        {p.modal === "import" && <ImportModal holdings={p.holdings} accounts={p.accounts} onClose={() => p.setModal(null)} onApply={p.handleImport} />}

        {settingsOpen && <SettingsModal onClose={() => setSettingsOpen(false)}
          onSaved={() => { setSettingsOpen(false); setSettingsVersion((v) => v + 1); p.setToastExiting(false); p.setToast({ type: "ok", msg: "Settings saved" }); }} />}

        {connOpen && <ConnectionsModal onClose={() => setConnOpen(false)} onSync={onSync} />}

        {showWizard && <SetupWizard onFinish={finishWizard} />}

        {stmtOpen && <ImportStatementModal x={ex} onClose={() => setStmtOpen(false)}
          onDone={(added, review) => { setStmtOpen(false); toast(`Imported ${added} transaction${added === 1 ? "" : "s"}${review ? `, ${review} need a category` : ""}`); go("expenses", review ? "transactions" : "spending"); }} />}

        <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} holdings={paletteHoldings} commands={commands} />

        {p.toast && (
          <div className={p.toastExiting ? "toast-exit" : "toast-enter"} role="status"
            style={{ position: "fixed", bottom: 24, left: "50%", transform: "translateX(-50%)", zIndex: 70 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 16px", borderRadius: 8, fontSize: 13.5,
              background: "var(--text-1)", color: "var(--ground)", boxShadow: "0 8px 24px var(--shadow)" }}>
              {p.toast.type === "ok" ? <Check size={14} /> : <AlertCircle size={14} />}{p.toast.msg}
            </div>
          </div>
        )}
      </div>
    </PrivacyContext.Provider>
  );
}
