import { useMemo, useState } from "react";
import { ChevronRight, FileSpreadsheet, Landmark, LineChart } from "lucide-react";
import { HeroChart } from "./HeroChart.jsx";
import { NetWorth } from "./NetWorth.jsx";
import { CashFlow } from "./CashFlow.jsx";
import { Money, Pct, Seg, SectionHead, money, pct, usePrivacy } from "./ui.jsx";
import { EXT_LABEL, extendedMove } from "../lib/format.js";

// Dollar change today for one holding. Value already includes today's move, so
// back out the prior close rather than multiplying today's value by the %.
export const dayContribution = (h) =>
  h.dayChangePct == null ? null : h.value - h.value / (1 + h.dayChangePct / 100);

const listNames = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

// Stable color per category name (color follows the entity, not its rank)
export function useCategoryColors(names) {
  const key = names.join("|");
  return useMemo(() => {
    const sorted = [...new Set(key.split("|"))].filter((n) => n && n !== "Other").sort();
    const map = Object.fromEntries(sorted.map((n, i) => [n, i < 8 ? `var(--cat-${i + 1})` : "var(--cat-other)"]));
    map.Other = "var(--cat-other)";
    return map;
  }, [key]);
}

export function Overview({ p, ex, holdingsValue, onOpenHolding, onGoHoldings, onGoExpenses, onImport, onImportStatement, onConnect }) {
  const hidden = usePrivacy();
  const { activeEnriched: active, enriched, totals, excludedIds, marketOpen } = p;

  // Net worth next to this month's cash flow
  const moneyRow = ex?.loaded && (
    <div className="v2-duo" style={{ display: "grid", gridTemplateColumns: ex.transactions.length ? "repeat(2, minmax(0,1fr))" : "minmax(0,1fr)", gap: 20 }}>
      <NetWorth holdingsValue={holdingsValue} x={ex} />
      {ex.transactions.length > 0 && <CashFlow x={ex} onOpen={onGoExpenses} />}
    </div>
  );

  // No holdings: ways to get started, plus spending and net worth if there's any
  if (!enriched.length) {
    const hasMoney = ex?.loaded && (ex.transactions.length > 0 || (ex.accounts.accounts || []).length > 0);
    return (
      <div style={{ display: "grid", gap: 28, gridTemplateColumns: "minmax(0, 1fr)" }}>
        <GetStarted compact={hasMoney} onConnect={onConnect} onImportStatement={onImportStatement} onImport={onImport} />
        {hasMoney && moneyRow}
      </div>
    );
  }

  const contribs = active.map((h) => ({ h, c: dayContribution(h) })).filter((x) => x.c != null && Math.abs(x.c) >= 0.01)
    .sort((a, b) => Math.abs(b.c) - Math.abs(a.c));
  const dayPct = totals.value - totals.dayChange > 0 ? (totals.dayChange / (totals.value - totals.dayChange)) * 100 : 0;
  const drivers = contribs.filter((x) => Math.sign(x.c) === Math.sign(totals.dayChange)).slice(0, 2).map((x) => x.h.ticker);
  const when = marketOpen ? "today" : "on the latest session";
  // Pre-market / after hours / overnight: the move since the close, shown beside it
  const ext = marketOpen ? null : extendedMove(active);

  const [dollars, cents] = money(totals.value, { hidden }).split(".");

  return (
    <div style={{ display: "grid", gap: 28, gridTemplateColumns: "minmax(0, 1fr)" }}>
      {/* Headline */}
      <section className="v2-hero" style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", gap: 32, alignItems: "end" }}>
        <div>
          <div style={{ fontSize: 13, color: "var(--text-3)", marginBottom: 6 }}>
            Total value{p.currentAccount !== "all" ? ` in ${p.currentAccount}` : ""}
          </div>
          <div className="fig yas-hero-value" style={{ fontSize: "clamp(44px, 7vw, 76px)", fontWeight: 300, letterSpacing: "-0.035em", lineHeight: 1 }}>
            {dollars}{cents && <span style={{ color: "var(--text-3)", fontSize: "0.45em", letterSpacing: "-0.01em", marginLeft: 2 }}>.{cents}</span>}
          </div>
          <p style={{ fontSize: 16, color: "var(--text-2)", margin: "14px 0 0", maxWidth: 640 }}>
            {totals.dayChange === 0 ? (
              <>No change {when}.</>
            ) : (
              <>
                {totals.dayChange > 0 ? "Up " : "Down "}
                <span className={`fig ${totals.dayChange > 0 ? "up" : "down"}`} style={{ fontWeight: 500 }}>
                  {money(Math.abs(totals.dayChange), { hidden })} ({pct(Math.abs(dayPct), { signed: false })})
                </span>{" "}
                {when}.{drivers.length > 0 && <> {listNames(drivers)} {totals.dayChange > 0 ? "led the gains" : "did most of the damage"}.</>}
              </>
            )}
          </p>
          {ext && Math.abs(ext.change) >= 0.5 && (
            <p style={{ fontSize: 14, color: "var(--text-3)", margin: "6px 0 0" }} title={ext.latest ? `As of ${new Date(ext.latest).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZoneName: "short" })}` : undefined}>
              {EXT_LABEL[ext.session]}{" "}
              <span className={`fig ${ext.change > 0 ? "up" : "down"}`} style={{ fontWeight: 500 }}>
                {money(ext.change, { hidden, signed: true })} ({pct(totals.value > 0 ? (ext.change / totals.value) * 100 : 0)})
              </span>
              {" "}since the close
            </p>
          )}
        </div>
        <dl className="v2-keyfigs" style={{ display: "grid", gridTemplateColumns: "repeat(2, auto)", columnGap: 32, rowGap: 12, margin: 0, fontSize: 13 }}>
          <KeyFig label="Unrealized gain">
            <Money value={totals.gain} signed tone /> <Pct value={totals.gainPct} />
          </KeyFig>
          <KeyFig label="Cost basis"><Money value={totals.cost} /></KeyFig>
          <KeyFig label="Positions">
            <span className="fig">{active.length}</span>
            {excludedIds.size > 0 && <span style={{ color: "var(--text-3)" }}> ({excludedIds.size} hidden from totals)</span>}
          </KeyFig>
          <KeyFig label="Accounts"><span>{p.accounts.length || 1}</span></KeyFig>
        </dl>
      </section>

      <HeroChart holdings={active} />

      <div className="v2-trio" style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: 20 }}>
        <MovingToday contribs={contribs} onOpen={onOpenHolding} />
        <Allocation active={active} total={totals.value} accounts={p.accounts} />
        <Concentration active={active} total={totals.value} />
      </div>

      {moneyRow}

      <LargestPositions active={active} total={totals.value} onOpen={onOpenHolding} onAll={onGoHoldings} count={enriched.length} />
    </div>
  );
}

function GetStarted({ compact, onConnect, onImportStatement, onImport }) {
  const options = [
    { icon: Landmark, title: "Connect a bank or card", text: "Transactions and balances sync on their own through Plaid.", onClick: onConnect },
    { icon: FileSpreadsheet, title: "Import a statement", text: "A CSV from your bank or card's website.", onClick: onImportStatement },
    { icon: LineChart, title: "Add investments", text: "Import a positions CSV from your brokerage, or add holdings by hand.", onClick: onImport },
  ].filter((o) => o.onClick);
  return (
    <section className="panel" style={{ padding: compact ? 18 : "40px 28px", textAlign: compact ? "left" : "center" }}>
      <h2 style={{ fontSize: compact ? 15 : 22, fontWeight: compact ? 500 : 400, margin: "0 0 6px" }}>{compact ? "Add your investments" : "Welcome to Ledger"}</h2>
      <p style={{ color: "var(--text-3)", margin: "0 0 18px", fontSize: 13.5 }}>
        {compact ? "Add brokerage holdings to see portfolio value, performance and allocation here." : "Add some data to get started. You can use any mix of these."}
      </p>
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${compact ? 1 : options.length}, minmax(0, 1fr))`, gap: 12, maxWidth: compact ? 420 : 760, margin: compact ? 0 : "0 auto" }}>
        {(compact ? options.slice(-1) : options).map(({ icon, title, text, onClick }) => { const Icon = icon; return (
          <button key={title} className="v2-rowbtn" onClick={onClick}
            style={{ display: "grid", gap: 6, justifyItems: compact ? "start" : "center", textAlign: compact ? "left" : "center", padding: 16, border: "1px solid var(--rule-strong)",
              borderRadius: 10, background: "transparent", color: "inherit", cursor: "pointer", font: "inherit" }}>
            <Icon size={20} style={{ color: "var(--accent)" }} />
            <span style={{ fontWeight: 500, fontSize: 14 }}>{title}</span>
            <span style={{ fontSize: 12.5, color: "var(--text-3)" }}>{text}</span>
          </button>
        ); })}
      </div>
    </section>
  );
}

function KeyFig({ label, children }) {
  return (
    <div>
      <dt style={{ color: "var(--text-3)", marginBottom: 2 }}>{label}</dt>
      <dd style={{ margin: 0, fontSize: 15, display: "flex", gap: 8, alignItems: "baseline" }}>{children}</dd>
    </div>
  );
}

function MovingToday({ contribs, onOpen }) {
  const top = contribs.slice(0, 7);
  const max = Math.max(...top.map((x) => Math.abs(x.c)), 1);
  return (
    <section className="panel" style={{ padding: 18 }}>
      <SectionHead title="Moving today" sub="Biggest dollar impact on your total" />
      {!top.length && <div style={{ color: "var(--text-3)", fontSize: 13 }}>No price changes yet today.</div>}
      <div style={{ display: "grid", gap: 2 }}>
        {top.map(({ h, c }) => (
          <button key={h.id} onClick={() => onOpen(h)} className="v2-rowbtn"
            style={{ display: "grid", gridTemplateColumns: "52px 1fr 64px 76px", alignItems: "center", gap: 10, padding: "7px 6px",
              background: "transparent", border: 0, borderRadius: 6, cursor: "pointer", color: "inherit", textAlign: "left" }}>
            <span style={{ fontWeight: 500 }}>{h.ticker}</span>
            <span style={{ position: "relative", height: 8 }} aria-hidden>
              <span style={{ position: "absolute", left: "50%", top: -3, bottom: -3, width: 1, background: "var(--rule-strong)" }} />
              <span style={{ position: "absolute", top: 0, height: 8, borderRadius: 4, background: c >= 0 ? "var(--up)" : "var(--down)",
                width: `${(Math.abs(c) / max) * 50}%`, [c >= 0 ? "left" : "right"]: "50%" }} />
            </span>
            <Pct value={h.dayChangePct} className="v2-right" />
            <span style={{ textAlign: "right" }}><Money value={c} signed tone digits={0} /></span>
          </button>
        ))}
      </div>
    </section>
  );
}

function Allocation({ active, total, accounts }) {
  const [by, setBy] = useState("sector");
  const options = [{ id: "sector", label: "Sector" }, ...(accounts.length > 1 ? [{ id: "account", label: "Account" }] : []), { id: "type", label: "Type" }];
  const keyOf = (h) => (by === "sector" ? h.sector || "Unclassified" : by === "account" ? h.account || "No account" : /ETF|Fund/i.test(h.sector || "") ? "Funds" : "Individual stocks");
  const groups = useMemo(() => {
    const m = {};
    active.forEach((h) => { m[keyOf(h)] = (m[keyOf(h)] || 0) + h.value; });
    const rows = Object.entries(m).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
    if (rows.length <= 7) return rows;
    const rest = rows.slice(6).reduce((s, r) => s + r.value, 0);
    return [...rows.slice(0, 6), { name: "Other", value: rest }];
  }, [active, by]); // eslint-disable-line react-hooks/exhaustive-deps
  const colors = useCategoryColors(groups.map((g) => g.name));
  return (
    <section className="panel" style={{ padding: 18 }}>
      <SectionHead title="Allocation"><Seg label="Group allocation by" options={options} value={by} onChange={setBy} /></SectionHead>
      <div style={{ display: "flex", height: 12, gap: 2, marginBottom: 14 }} aria-hidden>
        {groups.map((g) => (
          <span key={g.name} title={`${g.name}: ${pct((g.value / total) * 100, { signed: false, digits: 1 })}`}
            style={{ flex: g.value, background: colors[g.name], borderRadius: 3, minWidth: 3 }} />
        ))}
      </div>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
        <tbody>
          {groups.map((g) => (
            <tr key={g.name}>
              <td style={{ padding: "5px 0", display: "flex", alignItems: "center", gap: 8, color: "var(--text-2)" }}>
                <span style={{ width: 9, height: 9, borderRadius: 2, background: colors[g.name], flexShrink: 0 }} />{g.name}
              </td>
              <td style={{ textAlign: "right", color: "var(--text-3)" }}><Money value={g.value} digits={0} /></td>
              <td className="fig" style={{ textAlign: "right", width: 58 }}>{pct((g.value / total) * 100, { signed: false, digits: 1 })}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Concentration({ active, total }) {
  const w = active.map((h) => ({ h, w: total > 0 ? h.value / total : 0 })).sort((a, b) => b.w - a.w);
  const top = w[0];
  const top5 = w.slice(0, 5).reduce((s, x) => s + x.w, 0);
  const hhi = w.reduce((s, x) => s + x.w * x.w, 0);
  const effective = hhi > 0 ? 1 / hhi : 0;
  const sectors = {};
  active.forEach((h) => { const k = h.sector || "Unclassified"; sectors[k] = (sectors[k] || 0) + h.value; });
  const [topSector, topSectorVal] = Object.entries(sectors).sort((a, b) => b[1] - a[1])[0] || ["—", 0];
  const heavy = top && top.w >= 0.2;
  return (
    <section className="panel" style={{ padding: 18 }}>
      <SectionHead title="Concentration" sub="How much rides on a few positions" />
      <div style={{ display: "grid", gap: 14 }}>
        <Metric label="Largest position" value={top ? pct(top.w * 100, { signed: false, digits: 1 }) : "—"} note={top?.h.ticker} bar={top?.w} />
        <Metric label="Top 5 positions" value={pct(top5 * 100, { signed: false, digits: 1 })} bar={top5} />
        <Metric label="Largest sector" value={pct((topSectorVal / (total || 1)) * 100, { signed: false, digits: 1 })} note={topSector} bar={topSectorVal / (total || 1)} />
        <div style={{ fontSize: 13, color: "var(--text-2)", borderTop: "1px solid var(--rule)", paddingTop: 12 }}>
          Your {active.length} positions behave like <span className="fig" style={{ fontWeight: 500, color: "var(--text-1)" }}>{effective.toFixed(1)}</span> equal-sized ones.
          {heavy && <> {top.h.ticker} alone drives {pct(top.w * 100, { signed: false, digits: 0 })} of your results.</>}
        </div>
      </div>
    </section>
  );
}

function Metric({ label, value, note, bar }) {
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 5 }}>
        <span style={{ color: "var(--text-3)" }}>{label}{note && <span style={{ color: "var(--text-2)" }}> ({note})</span>}</span>
        <span className="fig keep-visible" style={{ fontWeight: 500 }}>{value}</span>
      </div>
      <div style={{ height: 4, background: "var(--panel-raised)", borderRadius: 2 }}>
        <div style={{ width: `${Math.min(100, (bar || 0) * 100)}%`, height: "100%", background: "var(--accent)", borderRadius: 2 }} />
      </div>
    </div>
  );
}

function LargestPositions({ active, total, onOpen, onAll, count }) {
  const rows = [...active].sort((a, b) => b.value - a.value).slice(0, 8);
  const maxW = rows[0] ? rows[0].value / total : 1;
  return (
    <section className="panel" style={{ padding: "18px 18px 8px" }}>
      <SectionHead title="Largest positions">
        <button className="btn btn-ghost" onClick={onAll}>All {count} holdings <ChevronRight size={14} /></button>
      </SectionHead>
      <div style={{ overflowX: "auto" }}>
        <table className="v2-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
          <thead>
            <tr>
              <th style={{ textAlign: "left" }}>Holding</th>
              <th style={{ textAlign: "left", width: "26%" }}>Weight</th>
              <th>Value</th><th>Today</th><th>Total return</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((h) => (
              <tr key={h.id} onClick={() => onOpen(h)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && onOpen(h)}>
                <td style={{ textAlign: "left" }}>
                  <div style={{ fontWeight: 500 }}>{h.ticker}</div>
                  <div style={{ fontSize: 12, color: "var(--text-3)", maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{h.name}</div>
                </td>
                <td style={{ textAlign: "left" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <div style={{ flex: 1, height: 6, background: "var(--panel-raised)", borderRadius: 3, maxWidth: 160 }}>
                      <div style={{ width: `${(h.value / total / maxW) * 100}%`, height: "100%", background: "var(--accent)", borderRadius: 3 }} />
                    </div>
                    <span className="fig keep-visible" style={{ width: 48, textAlign: "right" }}>{pct((h.value / total) * 100, { signed: false, digits: 1 })}</span>
                  </div>
                </td>
                <td><Money value={h.value} /></td>
                <td><Pct value={h.dayChangePct} /></td>
                <td><Pct value={h.gainPct} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
