import { Fragment, useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Eye, EyeOff, Loader2, Plus, Search } from "lucide-react";
import { Money, Pct, Seg, money, pct, usePrivacy } from "./ui.jsx";
import { EXT_LABEL, EXT_SHORT } from "../lib/format.js";

const RANGES = [
  { id: "1D", label: "Today", words: "today" },
  { id: "1W", label: "1W", words: "this week" },
  { id: "1M", label: "1M", words: "this month" },
  { id: "3M", label: "3M", words: "in 3 months" },
  { id: "1Y", label: "1Y", words: "this year" },
  { id: "total", label: "All time", words: "since purchase" },
];
const GROUPS = [{ id: "none", label: "No grouping" }, { id: "account", label: "Account" }, { id: "sector", label: "Sector" }];

// Start-of-period price per ticker for 1W–1Y
function usePeriodPrices(range, tickers) {
  const [prices, setPrices] = useState({});
  const [loading, setLoading] = useState(false);
  const key = tickers.join(",");
  useEffect(() => {
    if (range === "total" || range === "1D") { setPrices({}); return; }
    let cancelled = false;
    setLoading(true);
    Promise.all(tickers.map(async (t) => {
      try {
        const d = await fetch(`/api/history?symbol=${t}&range=${range}`).then((r) => r.json());
        return [t, d.data?.[0]?.close ?? null];
      } catch { return [t, null]; }
    })).then((entries) => { if (!cancelled) { setPrices(Object.fromEntries(entries)); setLoading(false); } });
    return () => { cancelled = true; };
  }, [range, key]); // eslint-disable-line react-hooks/exhaustive-deps
  return { prices, loading };
}

function Th({ k, children, align = "right", w, sortKey, sortDir, onSort }) {
  return (
    <th style={{ textAlign: align, width: w }} aria-sort={sortKey === k ? (sortDir === "asc" ? "ascending" : "descending") : undefined}>
      <button className="v2-th" onClick={() => onSort(k)}>
        {children}{sortKey === k && (sortDir === "asc" ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
      </button>
    </th>
  );
}

export function Holdings({ p, onOpenHolding, onAdd }) {
  const hidden = usePrivacy();
  const { filtered, filter, setFilter, excludedIds, handleToggleExclude, totals, sortKey, sortDir, toggleSort, accounts } = p;
  const [range, setRange] = useState("total");
  const [group, setGroup] = useState(() => localStorage.getItem("ledger-v2-group") || "none");
  useEffect(() => { localStorage.setItem("ledger-v2-group", group); }, [group]);

  const tickers = useMemo(() => [...new Set(filtered.map((h) => h.ticker))].sort(), [filtered]);
  const { prices, loading } = usePeriodPrices(range, tickers);

  const ret = (h) => {
    if (range === "total") return { gain: h.gain, gainPct: h.gainPct, start: h.costTotal };
    if (range === "1D") {
      if (h.dayChangePct == null) return { gain: null, gainPct: null, start: null };
      const start = h.value / (1 + h.dayChangePct / 100);
      return { gain: h.value - start, gainPct: h.dayChangePct, start };
    }
    const open = prices[h.ticker];
    if (!open) return { gain: null, gainPct: null, start: null };
    return { gain: (h.price - open) * h.shares, gainPct: ((h.price - open) / open) * 100, start: open * h.shares };
  };

  const rows = useMemo(() => {
    const val = (h) => {
      if (sortKey === "gain" || sortKey === "gainPct") return ret(h)[sortKey] ?? -Infinity;
      return h[sortKey] ?? 0;
    };
    const cmp = (a, b) => {
      const av = val(a), bv = val(b);
      if (typeof av === "string") return sortDir === "asc" ? av.localeCompare(bv) : bv.localeCompare(av);
      return sortDir === "asc" ? av - bv : bv - av;
    };
    const active = filtered.filter((h) => !excludedIds.has(h.id)).sort(cmp);
    const excl = filtered.filter((h) => excludedIds.has(h.id)).sort(cmp);
    return [...active, ...excl];
  }, [filtered, sortKey, sortDir, excludedIds, range, prices]); // eslint-disable-line react-hooks/exhaustive-deps

  const groups = useMemo(() => {
    if (group === "none") return [{ name: null, rows }];
    const keyOf = (h) => (group === "account" ? h.account || "No account" : h.sector || "Unclassified");
    const m = new Map();
    rows.forEach((h) => { const k = keyOf(h); if (!m.has(k)) m.set(k, []); m.get(k).push(h); });
    const sum = (rs) => rs.filter((h) => !excludedIds.has(h.id)).reduce((s, h) => s + h.value, 0);
    return [...m.entries()].map(([name, rs]) => ({ name, rows: rs })).sort((a, b) => sum(b.rows) - sum(a.rows));
  }, [rows, group, excludedIds]);

  const summarize = (rs) => {
    const act = rs.filter((h) => !excludedIds.has(h.id));
    const value = act.reduce((s, h) => s + h.value, 0);
    const rr = act.map(ret).filter((r) => r.gain != null);
    const gain = rr.reduce((s, r) => s + r.gain, 0);
    const start = rr.reduce((s, r) => s + r.start, 0);
    return { value, gain: rr.length ? gain : null, gainPct: start > 0 ? (gain / start) * 100 : null, count: act.length };
  };
  const all = summarize(rows);
  const words = RANGES.find((r) => r.id === range)?.words;


  return (
    <div style={{ display: "grid", gap: 16, gridTemplateColumns: "minmax(0, 1fr)" }}>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 400 }}>Holdings</h1>
          <div style={{ color: "var(--text-3)", fontSize: 13.5, marginTop: 4, display: "flex", gap: 6, alignItems: "center" }}>
            {all.count} positions worth <Money value={all.value} />
            {all.gain != null && <>, <span className={`fig ${all.gain >= 0 ? "up" : "down"}`}>{money(all.gain, { signed: true, hidden })} ({pct(all.gainPct)})</span> {words}</>}
            {loading && <Loader2 size={13} style={{ animation: "spin 1s linear infinite" }} />}
          </div>
        </div>
        <button className="btn btn-primary" onClick={onAdd}><Plus size={14} /> Add holding</button>
      </div>

      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <label style={{ display: "flex", alignItems: "center", gap: 8, background: "var(--panel)", border: "1px solid var(--rule-strong)",
          borderRadius: 7, padding: "0 10px", flex: "1 1 220px", maxWidth: 320 }}>
          <Search size={14} style={{ color: "var(--text-4)" }} />
          <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by ticker or name"
            aria-label="Filter holdings" style={{ border: 0, background: "transparent", padding: "7px 0", flex: 1 }} />
        </label>
        <Seg label="Return period" options={RANGES} value={range} onChange={setRange} />
        <Seg label="Group by" options={GROUPS.filter((g) => g.id !== "account" || accounts.length > 1)} value={group} onChange={setGroup} />
      </div>

      <div className="panel" style={{ overflowX: "auto" }}>
        <table className="v2-table v2-holdings" style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5, minWidth: 900 }}>
          <thead>
            <tr>
              <Th sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} k="ticker" align="left">Holding</Th>
              <Th sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} k="value" align="left" w="15%">Weight</Th>
              <Th sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} k="shares">Shares</Th>
              <Th sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} k="price">Price</Th>
              <Th sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} k="dayChangePct">Today</Th>
              <Th sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} k="value">Value</Th>
              <Th sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} k="costTotal">Cost basis</Th>
              <Th sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} k="gain">Return</Th>
              <Th sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} k="gainPct">Return %</Th>
              <th style={{ width: 40 }}><span className="sr-only">Include in totals</span></th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => {
              const s = g.name ? summarize(g.rows) : null;
              return (
                <Fragment key={g.name || "all"}>
                  {g.name && (
                    <tr className="v2-group">
                      <td style={{ textAlign: "left" }} colSpan={2}>{g.name} <span style={{ color: "var(--text-3)", fontWeight: 400 }}>({s.count})</span></td>
                      <td colSpan={3} />
                      <td><Money value={s.value} /></td>
                      <td />
                      <td>{s.gain != null && <Money value={s.gain} signed tone />}</td>
                      <td><Pct value={s.gainPct} /></td>
                      <td />
                    </tr>
                  )}
                  {g.rows.map((h) => {
                    const ex = excludedIds.has(h.id);
                    const r = ret(h);
                    const w = totals.value > 0 && !ex ? h.value / totals.value : 0;
                    return (
                      <tr key={h.id} className={ex ? "excluded" : ""} tabIndex={0} onClick={() => onOpenHolding(h)}
                        onKeyDown={(e) => e.key === "Enter" && onOpenHolding(h)}>
                        <td style={{ textAlign: "left" }}>
                          <div style={{ fontWeight: 500 }}>{h.ticker}</div>
                          <div style={{ fontSize: 12, color: "var(--text-3)", maxWidth: 240, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {h.name}{group !== "account" && accounts.length > 1 && h.account ? ` (${h.account})` : ""}
                          </div>
                        </td>
                        <td style={{ textAlign: "left" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <div style={{ flex: 1, height: 5, background: "var(--panel-raised)", borderRadius: 3, maxWidth: 90 }}>
                              <div style={{ width: `${Math.min(100, w * 100 * 2.5)}%`, height: "100%", background: "var(--accent)", borderRadius: 3 }} />
                            </div>
                            <span className="fig keep-visible" style={{ width: 42, textAlign: "right", color: "var(--text-2)" }}>{ex ? "—" : pct(w * 100, { signed: false, digits: 1 })}</span>
                          </div>
                        </td>
                        <td className="fig">{hidden ? "•••" : h.shares.toLocaleString("en-US", { maximumFractionDigits: 4 })}</td>
                        <td className="fig keep-visible">
                          {money(h.price)}
                          {h.extPrice > 0 && (
                            <div style={{ fontSize: 11.5, color: "var(--text-3)", whiteSpace: "nowrap" }} title={`${EXT_LABEL[h.extSession] || "Extended hours"} price`}>
                              {EXT_SHORT[h.extSession] || "Ext"} {money(h.extPrice)} <span className={h.extChangePct >= 0 ? "up" : "down"}>{pct(h.extChangePct, { digits: 1 })}</span>
                            </div>
                          )}
                        </td>
                        <td><Pct value={h.dayChangePct} /></td>
                        <td><Money value={h.value} /></td>
                        <td style={{ color: "var(--text-3)" }}><Money value={h.costTotal} /></td>
                        <td>{r.gain == null ? <span className="faint">—</span> : <Money value={r.gain} signed tone />}</td>
                        <td><Pct value={r.gainPct} /></td>
                        <td>
                          <button className="btn btn-ghost icon-btn" onClick={(e) => { e.stopPropagation(); handleToggleExclude(h.id); }}
                            aria-label={ex ? `Include ${h.ticker} in totals` : `Hide ${h.ticker} from totals`}
                            title={ex ? "Include in totals" : "Hide from totals"}>
                            {ex ? <EyeOff size={14} /> : <Eye size={14} />}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </Fragment>
              );
            })}
            {!rows.length && (
              <tr><td colSpan={10} style={{ textAlign: "center", padding: 32, color: "var(--text-3)" }}>No holdings match "{filter}".</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
