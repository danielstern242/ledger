// ─── Broker CSV import ────────────────────────────────────────────────────────
// Turns a brokerage "positions" export into holdings. Merrill exports are
// recognised exactly; other brokers work when the file has a header row with a
// symbol column, a quantity column and either a per-share or a total cost column.

// Minimal RFC 4180 CSV parser (quoted fields, escaped quotes, CRLF).
export function parseCsv(text) {
  const rows = [];
  let row = [], field = "", inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += c;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows.map((r) => r.map((f) => f.trim()));
}

// "$1,234.50" → 1234.5, "(12.00)" → -12, "--" / "" → NaN
export function parseNumber(s) {
  if (s == null) return NaN;
  let t = String(s).replace(/[$,%\s]/g, "");
  if (/^\(.*\)$/.test(t)) t = "-" + t.slice(1, -1);
  if (t === "" || /^-+$/.test(t) || t.toLowerCase() === "n/a") return NaN;
  return Number(t);
}

// Hide all but the last 4 digits of an account number: "CMA-Edge 12X-34567" → "CMA-Edge …4567"
export function maskAccount(label) {
  return label.replace(/[A-Za-z0-9-]*\d[A-Za-z0-9-]*$/, (m) => "…" + m.replace(/[^A-Za-z0-9]/g, "").slice(-4)).trim();
}

const COLS = {
  symbol:    /^(symbol|ticker|positions?|security symbol)$/i,
  quantity:  /^(quantity|qty|shares|units)$/i,
  unitCost:  /^(unit cost|average cost( basis)?|avg\.? cost|cost per share|cost basis per share|average price|avg\.? price|purchase price)$/i,
  totalCost: /^(cost basis( total)?|total cost( basis)?|cost)$/i,
  price:     /^(price|last price|current price|last|market price)$/i,
  name:      /^(description|name|security name|security description)$/i,
  account:   /^(account|account name|account number)$/i,
};
const SKIP_SYMBOL = /^(total|cash|pending|money market|account total)/i;

const titleCase = (s) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

export function parsePositionsCsv(text) {
  const rows = parseCsv(text.replace(/^\uFEFF/, ""));
  const warnings = [];

  // Account label from a preamble line, e.g. "Selected account(s): CMA-Edge 12X-34567"
  let fileAccount = null;
  for (const r of rows.slice(0, 15)) {
    const m = (r[0] || "").match(/^(?:selected account\(s\)|account)\s*:\s*(.+)$/i);
    if (m) { fileAccount = maskAccount(m[1].split(",")[0]); break; }
  }

  // Header row = first row that has both a symbol and a quantity column
  const hIdx = rows.findIndex((r) => r.some((c) => COLS.symbol.test(c)) && r.some((c) => COLS.quantity.test(c)));
  if (hIdx === -1) throw new Error("Couldn't find a header row with Symbol and Quantity columns.");
  const header = rows[hIdx];
  const col = Object.fromEntries(Object.entries(COLS).map(([k, re]) => [k, header.findIndex((c) => re.test(c))]));
  const nameCol = header.findIndex((c) => /^account name$/i.test(c));
  if (nameCol !== -1) col.account = nameCol; // prefer a readable account name over the number
  if (col.unitCost === -1 && col.totalCost === -1) throw new Error("Couldn't find a cost column (e.g. Unit cost, Average Cost, or Cost Basis).");
  const broker = header[col.symbol].toLowerCase() === "positions" && col.unitCost !== -1 ? "Merrill" : null;
  if (broker && fileAccount) fileAccount = `Merrill ${fileAccount}`;

  const merged = new Map(); // account|ticker → position
  let skipped = 0;
  for (const r of rows.slice(hIdx + 1)) {
    if (r.every((c) => c === "")) { if (merged.size) break; else continue; }
    const symCell = r[col.symbol] || "";
    if (!symCell || SKIP_SYMBOL.test(symCell)) { skipped++; continue; }
    const shares = parseNumber(r[col.quantity]);
    if (!Number.isFinite(shares) || shares === 0) { skipped++; continue; }

    // Merrill puts "TICKER DESCRIPTION" in one cell
    let ticker = symCell, name = col.name !== -1 ? r[col.name] : "";
    if (/\s/.test(symCell) && !name) { [ticker, ...name] = symCell.split(/\s+/); name = name.join(" "); }
    ticker = ticker.replace(/\*+$/, "").toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9.\-/]*$/.test(ticker)) { skipped++; continue; }

    const price = col.price !== -1 ? parseNumber(r[col.price]) : NaN;
    let cost = col.unitCost !== -1 ? parseNumber(r[col.unitCost]) : NaN;
    if (!Number.isFinite(cost) && col.totalCost !== -1) cost = parseNumber(r[col.totalCost]) / shares;
    if (!Number.isFinite(cost)) {
      warnings.push(`${ticker}: no cost basis in file — using current price${Number.isFinite(price) ? ` ($${price})` : " (unknown, set to 0)"}.`);
      cost = Number.isFinite(price) ? price : 0;
    }
    const account = (col.account !== -1 && r[col.account] ? maskAccount(r[col.account]) : null) || fileAccount;

    const key = `${account || ""}|${ticker}`;
    const prev = merged.get(key);
    if (prev) { // multiple lots of the same ticker → combine at weighted average cost
      const total = prev.shares + shares;
      prev.costBasis = (prev.costBasis * prev.shares + cost * shares) / total;
      prev.shares = total;
    } else {
      merged.set(key, { ticker, name: name ? titleCase(name) : "", shares, costBasis: cost,
        price: Number.isFinite(price) ? price : null, account });
    }
  }
  const positions = [...merged.values()].map((p) => ({ ...p, costBasis: Math.round(p.costBasis * 10000) / 10000 }));
  if (!positions.length) throw new Error("No positions found in this file.");
  return { broker, account: fileAccount, positions, warnings, skipped };
}

// Merge the file's positions into each imported account: matching tickers are
// updated (keeping their id, sector, purchase dates and name), new tickers are
// added. Nothing is ever removed — holdings missing from the file are kept and
// reported as "notInFile"; removals happen manually. Other accounts are untouched.
export function applyImport(holdings, positions, accountOverride) {
  const pos = positions.map((p) => ({ ...p, account: accountOverride ?? p.account ?? "" }));
  const accounts = [...new Set(pos.map((p) => p.account))];
  const changes = { added: [], updated: [], unchanged: [], notInFile: [] };
  const stamp = Date.now();
  const updates = new Map(); // id → updated holding
  const additions = [];

  for (const acct of accounts) {
    const existing = holdings.filter((h) => (h.account || "") === acct);
    const used = new Set();
    for (const [i, p] of pos.filter((x) => x.account === acct).entries()) {
      const match = existing.find((h) => h.ticker === p.ticker && !used.has(h.id));
      if (match) {
        used.add(match.id);
        const same = match.shares === p.shares && Math.abs(match.costBasis - p.costBasis) < 0.005;
        (same ? changes.unchanged : changes.updated).push(p.ticker);
        updates.set(match.id, { ...match, shares: p.shares, costBasis: p.costBasis });
      } else {
        changes.added.push(p.ticker);
        additions.push({ id: `h-${stamp}-${acct.length}-${i}`, ticker: p.ticker, shares: p.shares, costBasis: p.costBasis,
          name: p.name || undefined, account: acct || undefined, price: p.price || 0, dayChangePct: null });
      }
    }
    for (const h of existing) if (!used.has(h.id)) changes.notInFile.push(h.ticker);
  }
  const next = [...holdings.map((h) => updates.get(h.id) || h), ...additions];
  return { holdings: next, changes, accounts };
}

// ─── Exact purchase dates from the brokerage's trade history (Plaid) ──────────
// history: { since, startShares, lots: [{date, shares, cost}] } for the shares held today.
// startShares are shares held before the history begins: their date stays yours to enter.
// A first purchase date you typed in yourself (dateManual) is never replaced.
export function applyHistory(h, history) {
  if (!history) return h;
  const lots = history.lots || [];
  const full = !(history.startShares > 0) && lots.length > 0;
  // Buys you recorded before the history starts still describe the older shares
  const older = full ? [] : (h.adds || []).filter((a) => String(a.date).slice(0, 10) < history.since);
  const next = { ...h, dates: { source: "plaid", since: history.since, startShares: history.startShares || 0 } };
  if (full) {
    if (!h.dateManual) next.purchaseDate = lots[0].date;
    next.adds = lots.slice(1).map((l) => ({ date: l.date, shares: l.shares, cost: l.cost }));
  } else {
    next.adds = [...older, ...lots.map((l) => ({ date: l.date, shares: l.shares, cost: l.cost }))];
  }
  return next;
}
