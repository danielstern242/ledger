import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Check, ListFilter, MessageSquare, Search, Sparkles, Split } from "lucide-react";
import { CATEGORIES, categoryColor, monthOf, normalizeMerchant, plaidCategory, prettyMerchant, reimbursementStatus } from "../../lib/expenses/engine.js";
import { monthLabel } from "../../lib/expenses/stats.js";
import { Drawer, Money, Seg, SectionHead, money, usePrivacy } from "../ui.jsx";
import { TxnPanel } from "./TxnPanel.jsx";
import { RulesPanel } from "./RulesPanel.jsx";
import { AIReviewModal } from "./AIReviewModal.jsx";
import { ReimbursementMatcher } from "./ReimbursementMatcher.jsx";
import { askAI, useAIStatus } from "./AskBox.jsx";

const KINDS = [
  { id: "all", label: "All" }, { id: "spending", label: "Spending" }, { id: "income", label: "Income" },
  { id: "investment", label: "Investing" }, { id: "in", label: "Other money in" },
];
const kindOf = (type) => (type === "expense" || type === "refund" ? "spending" : type === "income" ? "income" : type === "investment" ? "investment" : "in");
const fmtDay = (d) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
const PAGE = 150;

// Merchant logo from Plaid (synced charges and others from the same merchant); hidden if it fails to load
export function MerchantLogo({ src, size = 18 }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) return null;
  return <img src={src} alt="" width={size} height={size} loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)}
    style={{ borderRadius: 4, flex: "none", objectFit: "contain", background: "#fff" }} />;
}
// Plaid's category as a suggestion, when it maps to one of yours
const plaidSuggestion = (t) => { const c = plaidCategory(t.pfc); return c && CATEGORIES.includes(c) && c !== "Other" ? c : null; };
// Plaid's guesses it wasn't sure enough of to apply on its own
const PLAID_UNSURE = new Set(["MEDIUM", "LOW"]);

export function Transactions({ x, month, onToast }) {
  const hidden = usePrivacy();
  const [q, setQ] = useState("");
  const [m, setM] = useState(month || "all");
  const [cat, setCat] = useState("all");
  const [kind, setKind] = useState("all");
  const [sort, setSort] = useState({ key: "date", dir: "desc" });
  const [limit, setLimit] = useState(PAGE);
  const [openId, setOpenId] = useState(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [offer, setOffer] = useState(null); // pending "make it a rule?"
  const [aiReview, setAiReview] = useState(false);
  const [matching, setMatching] = useState(null); // queue of reimbursement ids

  // One row per transaction (split parts rolled back together). Reimbursements matched to
  // a charge aren't in the spending rows (they live inside that charge), so add them back.
  const byId = useMemo(() => {
    const map = new Map();
    for (const r of x.rows) if (!map.has(r.t.id)) map.set(r.t.id, r);
    for (const t of x.transactions) {
      if (map.has(t.id)) continue;
      const merchant = normalizeMerchant(t.description);
      map.set(t.id, { t, type: "reimbursement", month: monthOf(t), merchant, name: x.merchants[merchant] || t.merchantName || prettyMerchant(merchant), logo: t.logo || null, matchedTo: t.pairWith || true });
    }
    return map;
  }, [x.rows, x.transactions, x.merchants]);
  const status = useMemo(() => reimbursementStatus(x.transactions, x.profile), [x.transactions, x.profile]);
  const reimb = useMemo(() => {
    const open = [], general = [];
    for (const [id, s] of status) { if (s === "open") open.push(id); else if (s === "general") general.push(id); }
    const newest = (a, b) => (byId.get(b)?.t.date || "").localeCompare(byId.get(a)?.t.date || "");
    const amount = (ids) => ids.reduce((s, id) => s + Math.abs(byId.get(id)?.t.amount || 0), 0);
    return { open: open.sort(newest), general: general.sort(newest), openAmt: amount(open), generalAmt: amount(general) };
  }, [status, byId]);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    let out = [...byId.values()].filter((r) =>
      (m === "all" || r.month === m) && (cat === "all" || r.t.category === cat || r.t.splits?.some((p) => p.category === cat)) &&
      (kind === "all" || kindOf(r.type) === kind) &&
      (!s || r.name.toLowerCase().includes(s) || r.t.description.toLowerCase().includes(s) || (r.t.notes || "").toLowerCase().includes(s) || String(Math.abs(r.t.amount)).includes(s)));
    const dir = sort.dir === "asc" ? 1 : -1;
    out.sort((a, b) => (sort.key === "amount" ? (Math.abs(a.t.amount) - Math.abs(b.t.amount)) : a.t.date.localeCompare(b.t.date)) * dir);
    return out;
  }, [byId, q, m, cat, kind, sort]);
  const review = useMemo(() => [...byId.values()].filter((r) => r.t.needsReview).sort((a, b) => b.t.date.localeCompare(a.t.date)), [byId]);
  const total = list.reduce((s, r) => s + (kindOf(r.type) === "spending" ? (r.type === "refund" ? -1 : 1) * Math.abs(r.t.amount) : 0), 0);

  const changeCategory = (id, c) => {
    const suggestion = x.setCategory(id, c);
    setOffer(suggestion && suggestion.count > 1 ? suggestion : suggestion ? { ...suggestion, quiet: true } : null);
  };
  const open = openId ? byId.get(openId) : null;
  const toggleSort = (key) => setSort((s) => ({ key, dir: s.key === key && s.dir === "desc" ? "asc" : "desc" }));
  const arrow = (k) => (sort.key === k ? (sort.dir === "asc" ? <ArrowUp size={11} /> : <ArrowDown size={11} />) : null);

  return (
    <div style={{ display: "grid", gap: 16, gridTemplateColumns: "minmax(0, 1fr)" }}>
      {review.length > 0 && <ReviewQueue x={x} review={review} onChange={changeCategory} onToast={onToast} />}
      {aiReview && <AIReviewModal x={x} onClose={() => setAiReview(false)} onToast={onToast} />}
      {(reimb.open.length > 0 || reimb.general.length > 0) && (
        <section className="panel" style={{ padding: "14px 18px", display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap",
          borderColor: reimb.open.length ? "var(--accent-bd)" : "var(--rule)" }}>
          <div style={{ flex: "1 1 300px" }}>
            <div style={{ fontWeight: 500 }}>
              {reimb.open.length ? <>Reimbursements to match <span className="v2-chip" style={{ cursor: "default", padding: "0 8px", marginLeft: 4 }}>{reimb.open.length}</span></> : "Reimbursements"}
            </div>
            <div style={{ fontSize: 12.5, color: "var(--text-3)", marginTop: 3 }}>
              {reimb.open.length > 0 && <>{money(reimb.openAmt, { hidden })} people paid you back, not yet matched to what it covers. </>}
              {reimb.general.length > 0 && <>{reimb.general.length} marked general ({money(reimb.generalAmt, { hidden })}), reducing their month's total.</>}
            </div>
          </div>
          {reimb.general.length > 0 && <button className="btn btn-ghost" onClick={() => setMatching(reimb.general)}>Review general</button>}
          {reimb.open.length > 0 && <button className="btn btn-primary" onClick={() => setMatching(reimb.open)}>Match {reimb.open.length}</button>}
        </section>
      )}
      {matching && <ReimbursementMatcher x={x} ids={matching} byId={byId} status={status} onClose={() => setMatching(null)} onToast={onToast} />}

      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <label style={{ display: "flex", alignItems: "center", gap: 8, background: "var(--panel)", border: "1px solid var(--rule-strong)",
          borderRadius: 7, padding: "0 10px", flex: "1 1 220px", maxWidth: 300 }}>
          <Search size={14} style={{ color: "var(--text-4)" }} />
          <input value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} placeholder="Search merchant, note or amount"
            aria-label="Search transactions" style={{ border: 0, background: "transparent", padding: "7px 0", flex: 1 }} />
        </label>
        <select value={m} onChange={(e) => { setM(e.target.value); setLimit(PAGE); }} aria-label="Month" style={{ padding: "7px 8px" }}>
          <option value="all">All months</option>
          {[...x.months].reverse().map((mo) => <option key={mo} value={mo}>{monthLabel(mo)}</option>)}
        </select>
        <select value={cat} onChange={(e) => { setCat(e.target.value); setLimit(PAGE); }} aria-label="Category" style={{ padding: "7px 8px" }}>
          <option value="all">All categories</option>
          {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <Seg label="Kind" options={KINDS} value={kind} onChange={(k) => { setKind(k); setLimit(PAGE); }} />
        <button className="btn btn-ghost" style={{ marginLeft: "auto" }} onClick={() => setAiReview(true)} title="Export for an AI model to tag and check, then load its reply">
          <Sparkles size={14} /> AI review
        </button>
        <button className="btn btn-ghost" onClick={() => setRulesOpen(true)}><ListFilter size={14} /> Rules ({x.rules.length})</button>
      </div>

      <div style={{ fontSize: 13, color: "var(--text-3)" }}>
        {list.length.toLocaleString()} transaction{list.length === 1 ? "" : "s"}
        {(kind === "all" || kind === "spending") && total > 0 && <>, <Money value={total} /> spent</>}
      </div>

      <div className="panel" style={{ overflowX: "auto" }}>
        <table className="v2-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5, minWidth: 720 }}>
          <thead>
            <tr>
              <th style={{ textAlign: "left", width: 90 }}><button className="v2-th" onClick={() => toggleSort("date")}>Date {arrow("date")}</button></th>
              <th style={{ textAlign: "left" }}>Merchant</th>
              <th style={{ textAlign: "left", width: 170 }}>Category</th>
              <th style={{ textAlign: "left", width: 90 }}>Account</th>
              <th style={{ width: 120 }}><button className="v2-th" onClick={() => toggleSort("amount")}>Amount {arrow("amount")}</button></th>
            </tr>
          </thead>
          <tbody>
            {list.slice(0, limit).map((r) => {
              const out = r.t.amount < 0;
              return (
                <tr key={r.t.id} onClick={() => setOpenId(r.t.id)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && setOpenId(r.t.id)}>
                  <td style={{ textAlign: "left", color: "var(--text-3)" }}>
                    {fmtDay(r.t.date)}
                    {r.t.month && <div style={{ fontSize: 11.5, color: "var(--text-4)" }}>in {monthLabel(r.t.month, { month: "short" })}</div>}
                  </td>
                  <td style={{ textAlign: "left", whiteSpace: "normal" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <MerchantLogo src={r.logo} />
                      {r.name}
                      {r.t.notes && <MessageSquare size={12} style={{ color: "var(--text-4)" }} aria-label="Has a note" />}
                      {r.t.splits?.length > 0 && <Split size={12} style={{ color: "var(--text-4)" }} aria-label="Split" />}
                    </div>
                    <div style={{ fontSize: 11.5, color: "var(--text-4)", maxWidth: 360, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.t.description}</div>
                  </td>
                  <td style={{ textAlign: "left" }} onClick={(e) => e.stopPropagation()}>
                    <CategorySelect value={r.t.category} onChange={(c) => changeCategory(r.t.id, c)} />
                  </td>
                  <td style={{ textAlign: "left", color: "var(--text-3)", fontSize: 12.5 }}>{r.t.account || (r.t.source === "credit" ? "Card" : "Checking")}</td>
                  <td>
                    <span className={`fig ${out ? "" : "up"}`}>{money(Math.abs(r.t.amount) * (out ? 1 : 1), { hidden, signed: !out })}</span>
                    {r.shared && <div style={{ fontSize: 11.5, color: "var(--text-3)" }}>your share {money(r.shared.yours, { hidden })}</div>}
                    {(r.matchedTo || r.t.pairWith) && <div style={{ fontSize: 11.5, color: "var(--text-3)" }}>pays back {byId.get(r.t.pairWith || r.matchedTo)?.name || "a charge"}{r.general ? <>; {money(r.amount, { hidden })} extra is general</> : ""}</div>}
                    {status.get(r.t.id) === "general" && <div style={{ fontSize: 11.5, color: "var(--text-3)" }}>general</div>}
                    {status.get(r.t.id) === "open" && <button className="v2-link" style={{ fontSize: 11.5 }} onClick={(e) => { e.stopPropagation(); setMatching([r.t.id]); }}>match</button>}
                  </td>
                </tr>
              );
            })}
            {!list.length && <tr><td colSpan={5} style={{ textAlign: "center", padding: 32, color: "var(--text-3)" }}>No transactions match these filters.</td></tr>}
          </tbody>
        </table>
        {list.length > limit && (
          <div style={{ padding: 12, textAlign: "center", borderTop: "1px solid var(--rule)" }}>
            <button className="btn" onClick={() => setLimit((l) => l + PAGE)}>Show {Math.min(PAGE, list.length - limit)} more</button>
          </div>
        )}
      </div>

      {offer && !offer.quiet && (
        <div role="status" style={{ position: "fixed", bottom: 24, left: "50%", transform: "translateX(-50%)", zIndex: 65,
          background: "var(--panel)", border: "1px solid var(--rule-strong)", borderRadius: 10, padding: "12px 14px",
          boxShadow: "0 12px 32px var(--shadow)", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", maxWidth: "92vw" }}>
          <span style={{ fontSize: 13.5 }}>
            Always categorize <strong>{x.merchants[offer.merchant] || offer.merchant}</strong> as {offer.category}?
            <span style={{ color: "var(--text-3)" }}> Covers {offer.count} transactions and future imports{offer.replaces ? `, replacing the ${offer.replaces} rule` : ""}.</span>
          </span>
          <button className="btn btn-primary" onClick={() => { x.makeRule(offer.merchant, offer.category); setOffer(null); onToast?.(`Rule saved: ${offer.merchant} → ${offer.category}`); }}>Make it a rule</button>
          <button className="btn btn-ghost" onClick={() => setOffer(null)}>Just this one</button>
        </div>
      )}

      <Drawer open={!!open} onClose={() => setOpenId(null)} label="Transaction details">
        {open && <TxnPanel x={x} r={open} onCategory={(c) => changeCategory(open.t.id, c)} onMatch={() => { setOpenId(null); setMatching([open.t.id]); }} />}
      </Drawer>
      <Drawer open={rulesOpen} onClose={() => setRulesOpen(false)} width={560} label="Categorization rules">
        {rulesOpen && <RulesPanel x={x} />}
      </Drawer>
    </div>
  );
}

export function CategorySelect({ value, onChange, ...rest }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
      <span aria-hidden style={{ width: 8, height: 8, borderRadius: 2, background: categoryColor(value), flexShrink: 0 }} />
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Category" {...rest}
        style={{ border: 0, background: "transparent", padding: "3px 2px", fontSize: 13.5, cursor: "pointer", maxWidth: 150 }}>
        {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
      </select>
    </span>
  );
}

function ReviewQueue({ x, review, onChange, onToast }) {
  const ai = useAIStatus();
  const [busy, setBusy] = useState(false);
  const [aiSuggest, setSuggest] = useState({}); // id → category
  // Plaid's less-confident guesses start as suggestions; AI suggestions replace them
  const suggest = useMemo(() => {
    const out = {};
    for (const r of review) { const c = plaidSuggestion(r.t); if (c) out[r.t.id] = c; }
    return { ...out, ...aiSuggest };
  }, [review, aiSuggest]);
  const runAI = async () => {
    setBusy(true);
    try {
      const items = review.slice(0, 60).map((r) => ({ id: r.t.id, merchant: r.name, description: r.t.description, amount: r.t.amount,
        ...(r.t.merchantName ? { bankMerchant: r.t.merchantName } : {}), ...(r.t.pfc ? { bankCategory: r.t.pfc } : {}) }));
      const text = await askAI({
        system: `You categorize personal bank and card transactions. Categories: ${CATEGORIES.join(", ")}. Some items include bankMerchant and bankCategory: the merchant and category the bank's data provider guessed. Use them as hints, not answers. Reply with only a JSON object mapping each id to one category. Use Other only when nothing fits.`,
        messages: [{ role: "user", content: JSON.stringify(items) }], maxTokens: 3000,
      });
      const json = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
      setSuggest(Object.fromEntries(Object.entries(json).filter(([, c]) => CATEGORIES.includes(c) && c !== "Other")));
    } catch (e) { onToast?.(`Couldn't get suggestions: ${e.message}`, "err"); }
    setBusy(false);
  };
  // "Accept Plaid's suggestions": every queued row with a medium/low-confidence Plaid category
  const [confirmPlaid, setConfirmPlaid] = useState(false);
  const plaidPicks = useMemo(() => {
    const byId = {};
    for (const r of review) { const c = PLAID_UNSURE.has(r.t.pfcConf) && plaidSuggestion(r.t); if (c) byId[r.t.id] = c; }
    const counts = {};
    for (const c of Object.values(byId)) counts[c] = (counts[c] || 0) + 1;
    return { byId, n: Object.keys(byId).length, counts: Object.entries(counts).sort((a, b) => b[1] - a[1]) };
  }, [review]);
  const acceptPlaid = () => {
    x.setCategories(plaidPicks.byId);
    onToast?.(`Categorized ${plaidPicks.n} transactions with Plaid's suggestions`);
    setConfirmPlaid(false);
  };
  const acceptAll = () => {
    Object.entries(suggest).forEach(([id, c]) => x.setCategory(id, c));
    onToast?.(`Categorized ${Object.keys(suggest).length} transactions`);
    setSuggest({});
  };
  return (
    <section className="panel" style={{ padding: 18, borderColor: "var(--accent-bd)" }}>
      <SectionHead title={`Needs a category (${review.length})`} sub="These didn't match any rule. Pick a category; you'll be offered a rule for the merchant.">
        {ai.enabled && <button className="btn" onClick={runAI} disabled={busy}><Sparkles size={14} /> {busy ? "Thinking" : "Suggest categories"}</button>}
        {plaidPicks.n > 0 && <button className="btn" onClick={() => setConfirmPlaid(true)} disabled={confirmPlaid}>Accept Plaid's suggestions ({plaidPicks.n})</button>}
        {Object.keys(suggest).length > 0 && <button className="btn btn-primary" onClick={acceptAll}><Check size={14} /> Accept {Object.keys(suggest).length} suggestions</button>}
      </SectionHead>
      {confirmPlaid && plaidPicks.n > 0 && (
        <div role="alertdialog" aria-label="Accept Plaid's suggestions" style={{ margin: "4px 0 12px", padding: 12, borderRadius: 8,
          border: "1px solid var(--rule-strong)", background: "var(--panel-raised)", display: "grid", gap: 10 }}>
          <div style={{ fontSize: 13.5 }}>
            Categorize {plaidPicks.n} transaction{plaidPicks.n === 1 ? "" : "s"} the way Plaid guessed?
            <span style={{ color: "var(--text-3)" }}> Plaid was less than sure about these. You can change any of them later.</span>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 14px", fontSize: 13 }}>
            {plaidPicks.counts.map(([c, n]) => (
              <span key={c} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <span aria-hidden style={{ width: 8, height: 8, borderRadius: 2, background: categoryColor(c) }} />{c} <span className="fig" style={{ color: "var(--text-3)" }}>{n}</span>
              </span>
            ))}
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn btn-primary" onClick={acceptPlaid}><Check size={14} /> Categorize {plaidPicks.n}</button>
            <button className="btn btn-ghost" onClick={() => setConfirmPlaid(false)}>Cancel</button>
          </div>
        </div>
      )}
      <div style={{ display: "grid", gap: 2, maxHeight: 320, overflowY: "auto" }}>
        {review.slice(0, 50).map((r) => (
          <div key={r.t.id} style={{ display: "grid", gridTemplateColumns: "70px minmax(0,1fr) 90px auto auto", gap: 12, alignItems: "center", padding: "6px 4px", borderTop: "1px solid var(--rule)" }}>
            <span style={{ color: "var(--text-3)", fontSize: 12.5 }}>{fmtDay(r.t.date)}</span>
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", display: "flex", alignItems: "center", gap: 6 }}><MerchantLogo src={r.logo} />{r.name} <span style={{ color: "var(--text-4)", fontSize: 12 }}>{r.t.description}</span></span>
            <span style={{ textAlign: "right" }}><Money value={Math.abs(r.t.amount)} /></span>
            <CategorySelect value={suggest[r.t.id] || r.t.category} onChange={(c) => onChange(r.t.id, c)} />
            <button className="btn btn-ghost" onClick={() => x.updateTxn(r.t.id, { needsReview: undefined })}>Skip</button>
          </div>
        ))}
      </div>
    </section>
  );
}
