import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle, BarChart3, Check, Download, Eye, EyeOff, Globe, LayoutDashboard, List, Loader2, Moon,
  MoreHorizontal, Plus, RefreshCw, Search, Settings, Sun, Upload,
} from "lucide-react";
import { AnalyticsView } from "../components/AnalyticsView.jsx";
import { HoldingModal } from "../components/HoldingModal.jsx";
import { ImportModal } from "../components/ImportModal.jsx";
import { MarketView } from "../components/market/MarketView.jsx";
import { CommandPalette } from "./CommandPalette.jsx";
import { HoldingPanel } from "./HoldingPanel.jsx";
import { SettingsModal } from "./SettingsModal.jsx";
import { Holdings } from "./Holdings.jsx";
import { Overview } from "./Overview.jsx";
import { usePortfolio } from "./usePortfolio.js";
import { Drawer, Menu, PrivacyContext } from "./ui.jsx";
import "./theme.css";

const VIEWS = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "holdings", label: "Holdings", icon: List },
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
  const [view, setViewState] = useState(() => (VIEWS.some((v) => "#" + v.id === location.hash) ? location.hash.slice(1) : "overview"));
  const [privacy, setPrivacy] = useState(() => localStorage.getItem("ledger-privacy") === "1");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsVersion, setSettingsVersion] = useState(0); // remounts charts after a settings change
  const { loaded, holdings, handleRefresh, marketOpen, lastRefreshedAt, refreshing, theme, setTheme } = p;

  const setView = useCallback((v) => { if (location.hash !== "#" + v) history.pushState(null, "", "#" + v); setViewState(v); window.scrollTo({ top: 0 }); }, []);
  useEffect(() => {
    const onHash = () => { const v = location.hash.slice(1); if (VIEWS.some((x) => x.id === v)) setViewState(v); };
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
  useEffect(() => {
    if (!loaded || !marketOpen) return;
    const t = setInterval(() => { if (!document.hidden) handleRefresh({ quiet: true }); }, AUTO_REFRESH_MS);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, marketOpen, holdings.length]);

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

  const actions = useMemo(() => [
    { label: "Add holding", icon: Plus, run: () => p.setModal("add"), onClick: () => p.setModal("add") },
    { label: "Import CSV", icon: Upload, run: () => p.setModal("import"), onClick: () => p.setModal("import"), keywords: "upload broker merrill" },
    { label: "Export CSV", icon: Download, run: p.handleExport, onClick: p.handleExport, keywords: "download" },
    { label: "Export for CFO Dashboard", icon: Download, run: p.handleExportForMoneyQuest, onClick: p.handleExportForMoneyQuest, keywords: "money quest json" },
    { label: "Refresh prices now", icon: RefreshCw, run: () => handleRefresh(), onClick: () => handleRefresh(), keywords: "update quotes" },
    { label: isDark ? "Switch to light mode" : "Switch to dark mode", icon: isDark ? Sun : Moon, run: () => setTheme(isDark ? "light" : "dark"), onClick: () => setTheme(isDark ? "light" : "dark"), keywords: "theme" },
    { label: privacy ? "Show amounts" : "Hide amounts", icon: privacy ? Eye : EyeOff, run: () => setPrivacy((x) => !x), onClick: () => setPrivacy((x) => !x), keywords: "privacy" },
    { label: "Settings", icon: Settings, run: () => setSettingsOpen(true), onClick: () => setSettingsOpen(true), keywords: "earliest purchase date preferences" },
  ], [p, handleRefresh, isDark, privacy, setTheme]);

  const commands = useMemo(() => [
    ...VIEWS.map((v) => ({ label: `Go to ${v.label}`, icon: v.icon, group: "Pages", run: () => setView(v.id) })),
    ...(p.accounts.length > 1 ? [
      { label: "Show all accounts", group: "Accounts", run: () => p.setAccountFilter("all") },
      ...p.accounts.map((a) => ({ label: `Show ${a}`, group: "Accounts", run: () => p.setAccountFilter(a) })),
    ] : []),
    ...actions,
  ], [actions, p, setView]);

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
                <span className="v2-dot" data-open={marketOpen} aria-hidden />
                <span>{marketOpen ? "Market open" : "Market closed"}</span>
                <span className="v2-status-sub">{refreshing ? "Updating" : ago(lastRefreshedAt)}</span>
              </button>
              <button className="btn btn-ghost v2-search" onClick={() => setPaletteOpen(true)} aria-label="Search and commands">
                <Search size={14} /><span className="v2-search-label">Search</span><kbd>⌘K</kbd>
              </button>
              <button className="btn btn-ghost icon-btn" onClick={() => setPrivacy((x) => !x)} aria-pressed={privacy}
                aria-label={privacy ? "Show amounts" : "Hide amounts"} title={privacy ? "Show amounts" : "Hide amounts"}>
                {privacy ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
              <Menu
                trigger={({ toggle, open }) => (
                  <button className="btn btn-ghost icon-btn" onClick={toggle} aria-expanded={open} aria-label="More actions"><MoreHorizontal size={16} /></button>
                )}
                items={[actions[0], actions[1], "-", actions[2], actions[3], "-", actions[4], actions[5], actions[7]]}
              />
            </div>
          </div>
        </header>

        <main className="v2-main" key={settingsVersion}>
          {view === "overview" && <Overview p={p} onOpenHolding={openHolding} onGoHoldings={() => setView("holdings")} onImport={() => p.setModal("import")} />}
          {view === "holdings" && <Holdings p={p} onOpenHolding={openHolding} onAdd={() => p.setModal("add")} />}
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

        {p.modal === "add" && <HoldingModal accounts={p.accounts} defaultAccount={p.currentAccount === "all" ? "" : p.currentAccount} onClose={() => p.setModal(null)} onSave={p.handleSave} />}
        {p.modal === "edit" && selected && <HoldingModal holding={selected} accounts={p.accounts} onClose={() => p.setModal(null)} onSave={p.handleSave} />}
        {p.modal === "import" && <ImportModal holdings={p.holdings} accounts={p.accounts} onClose={() => p.setModal(null)} onApply={p.handleImport} />}

        {settingsOpen && <SettingsModal onClose={() => setSettingsOpen(false)}
          onSaved={() => { setSettingsOpen(false); setSettingsVersion((v) => v + 1); p.setToastExiting(false); p.setToast({ type: "ok", msg: "Settings saved" }); }} />}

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
