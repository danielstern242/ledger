// ─── Plaid: automatic bank, card and brokerage sync ───────────────────────────
// Set PLAID_CLIENT_ID and PLAID_SECRET in .env (PLAID_ENV defaults to production,
// which is what Plaid's free Trial plan uses). Access tokens are kept in
// data/plaid.json (git-ignored, readable only by you) and never reach the browser.
//
// The server pulls new data from Plaid on a schedule and queues it; the app picks
// the queue up when it opens (like data/inbox), merges it with the same rules as a
// CSV import, then acknowledges it so the queue is cleared.
import fs from "node:fs/promises";
import path from "node:path";

const SYNC_EVERY_MS = 6 * 60 * 60 * 1000; // Bank of America data is about a day behind anyway
const BALANCES_EVERY_MS = 60 * 60 * 1000; // balances refresh hourly in between
const HOSTS = { production: "https://production.plaid.com", sandbox: "https://sandbox.plaid.com" };

export function registerPlaid(app, DATA_DIR) {
  const FILE = path.join(DATA_DIR, "plaid.json");
  const env = () => (process.env.PLAID_ENV || "production").toLowerCase();
  const configured = () => !!(process.env.PLAID_CLIENT_ID && process.env.PLAID_SECRET);

  async function plaid(endpoint, body) {
    const r = await fetch(`${process.env.PLAID_BASE_URL || HOSTS[env()] || HOSTS.production}${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: process.env.PLAID_CLIENT_ID, secret: process.env.PLAID_SECRET, ...body }),
    });
    const b = await r.json().catch(() => ({}));
    if (!r.ok) {
      const err = new Error(b.display_message || b.error_message || `Plaid error ${r.status}`);
      err.code = b.error_code; err.status = r.status;
      throw err;
    }
    return b;
  }

  // ── State file ──
  // { items: [{ itemId, accessToken, institution, kind, accounts, cursor, lastSync, error }],
  //   queue: [{ seq, type: "transactions"|"balances"|"holdings", ... }], seq }
  let state = null;
  let writing = Promise.resolve();
  async function load() {
    if (state) return state;
    try { state = JSON.parse(await fs.readFile(FILE, "utf8")); }
    catch { state = {}; }
    state.items ||= []; state.queue ||= []; state.seq ||= 0;
    return state;
  }
  function persist() {
    writing = writing.then(async () => {
      await fs.mkdir(DATA_DIR, { recursive: true });
      await fs.writeFile(FILE + ".tmp", JSON.stringify(state, null, 2) + "\n", { mode: 0o600 });
      await fs.rename(FILE + ".tmp", FILE);
    }).catch((e) => console.error("plaid.json write error:", e.message));
    return writing;
  }
  const enqueue = (entry) => state.queue.push({ seq: ++state.seq, at: new Date().toISOString(), ...entry });

  // ── Accounts ──
  const sourceOf = (a) => a.type === "credit" ? "credit" : a.type === "depository" ? (a.subtype === "savings" ? "savings" : "checking") : null;
  const label = (inst, a) => {
    const name = (a.official_name || a.name || "").replace(/\s+/g, " ").trim();
    // Short names for a few institutions with long ones; otherwise Plaid's institution name
    const brand = /merrill/i.test(inst) ? "Merrill" : /bank of america/i.test(inst) ? "BofA" : /^(.+?)( Bank| Financial| Investments)?$/i.exec(inst)?.[1] || inst;
    return `${brand} ${name}${a.mask ? ` …${a.mask}` : ""}`.trim();
  };
  const shortAccount = (inst, a) => ({ id: a.account_id, name: label(inst, a), mask: a.mask || null, type: a.type, subtype: a.subtype, source: sourceOf(a) });

  // ── Sync one item ──
  // Bump to re-read history once (the app fills in fields older syncs didn't keep)
  const HINTS_VERSION = 2; // 2: copy hints onto matching statement-imported rows
  async function syncTransactions(item) {
    if ((item.hintsVersion || 0) < HINTS_VERSION) { item.cursor = null; item.hintsVersion = HINTS_VERSION; }
    const accounts = Object.fromEntries(item.accounts.map((a) => [a.id, a]));
    const added = [], modified = [], removed = [];
    let cursor = item.cursor || undefined, more = true, pages = 0;
    const start = cursor;
    while (more && pages++ < 50) {
      let b;
      try {
        b = await plaid("/transactions/sync", { access_token: item.accessToken, cursor, count: 500, options: { include_original_description: true } });
      } catch (e) {
        // Data changed while paging: restart from where this sync began
        if (e.code === "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION") { cursor = start; added.length = modified.length = removed.length = 0; continue; }
        throw e;
      }
      added.push(...b.added); modified.push(...b.modified); removed.push(...b.removed);
      cursor = b.next_cursor; more = b.has_more;
    }
    // Pending charges are skipped: they come back as new transactions once posted.
    const toRow = (t) => {
      const a = accounts[t.account_id];
      if (!a?.source || t.pending) return null;
      const pfc = t.personal_finance_category;
      const logo = t.logo_url || t.counterparties?.find((c) => c.logo_url)?.logo_url;
      return { id: `plaid|${t.transaction_id}`, date: t.date, description: (t.original_description || t.merchant_name || t.name || "").trim(),
        amount: Math.round(-t.amount * 100) / 100, source: a.source, account: a.name,
        // Plaid's own tagging, used as hints: category (with its confidence), clean merchant name, logo
        ...(pfc?.detailed ? { pfc: pfc.detailed, pfcConf: pfc.confidence_level || null } : {}),
        ...(t.merchant_name ? { merchantName: t.merchant_name } : {}),
        ...(logo ? { logo } : {}) };
    };
    const rows = added.map(toRow).filter(Boolean);
    const changed = modified.map(toRow).filter(Boolean);
    const gone = removed.map((r) => `plaid|${r.transaction_id}`);
    if (rows.length || changed.length || gone.length) enqueue({ type: "transactions", itemId: item.itemId, added: rows, modified: changed, removed: gone });
    item.cursor = cursor;
    return rows.length;
  }

  async function syncBalances(item) {
    const b = await plaid("/accounts/get", { access_token: item.accessToken });
    const today = new Date().toLocaleDateString("en-CA");
    const syncedAt = new Date().toISOString();
    // A brokerage account can also show up under the bank login (BofA lists the Merrill
    // CMA-Edge as "cash management"); its value is the holdings, which are counted live,
    // so leave it out here or it's counted twice.
    const brokerageMasks = new Set(state.items.filter((i) => i.kind === "brokerage").flatMap((i) => i.accounts.map((a) => a.mask)).filter(Boolean));
    const isBrokerage = (a) => a.mask && brokerageMasks.has(a.mask);
    const drop = b.accounts.filter(isBrokerage).map((a) => `plaid-${a.account_id}`);
    // Plaid's cached balances (free with /accounts/get): usually a few hours behind the bank
    const balances = b.accounts.filter((a) => sourceOf(a) && !isBrokerage(a)).map((a) => ({
      id: `plaid-${a.account_id}`, label: label(item.institution, a),
      type: a.type === "credit" ? "debt" : a.subtype === "savings" ? "savings" : "checking",
      subtype: a.subtype || null, mask: a.mask || null, institution: item.institution,
      balance: a.balances.current ?? a.balances.available ?? 0,
      available: a.balances.available ?? null, limit: a.balances.limit ?? null,
      asOf: a.balances.last_updated_datetime || syncedAt, syncedAt, updated: today,
    }));
    if (balances.length || drop.length) {
      state.queue = state.queue.filter((q) => !(q.type === "balances" && q.itemId === item.itemId)); // only the latest matters
      enqueue({ type: "balances", itemId: item.itemId, balances, drop });
    }
  }

  // ── Purchase history (exact buy dates) ──
  // Plaid's investment transactions go back as far as the brokerage shares (Merrill: about
  // 18 months). For each position we replay buys, sells (oldest shares first) and share
  // adjustments (splits show up as share deliveries with no cash) to work out which buys
  // the shares you hold today came from. Shares held before the history starts are
  // "startShares": their date has to come from you.
  async function fetchInvestmentTransactions(item) {
    const end = new Date().toLocaleDateString("en-CA");
    const start = new Date(Date.now() - 2 * 366 * 24 * 3600 * 1000).toLocaleDateString("en-CA");
    const txns = []; let securities = [], offset = 0, total = Infinity;
    while (offset < total) {
      const b = await plaid("/investments/transactions/get", { access_token: item.accessToken, start_date: start, end_date: end, options: { count: 500, offset } });
      total = b.total_investment_transactions; securities = securities.concat(b.securities);
      txns.push(...b.investment_transactions); offset += b.investment_transactions.length;
      if (!b.investment_transactions.length) break;
    }
    return { txns, securities };
  }

  function purchaseHistory({ txns }, accountId, securityIds, heldShares) {
    const ids = new Set(securityIds);
    const mine = txns.filter((t) => t.account_id === accountId && ids.has(t.security_id) && !t.cancel_transaction_id)
      .sort((a, b) => a.date.localeCompare(b.date));
    if (!txns.length) return null;
    const since = txns.map((t) => t.date).sort()[0];
    const events = [];
    for (const t of mine) {
      const q = Math.abs(t.quantity || 0);
      if (!q) continue;
      if (t.type === "buy") events.push({ date: t.date, kind: "buy", shares: q, cost: t.amount > 0 ? t.amount / q : t.price });
      else if (t.type === "sell") events.push({ date: t.date, kind: "sell", shares: q });
      else if (t.type === "transfer" && t.amount) events.push({ date: t.date, kind: t.quantity > 0 ? "buy" : "sell", shares: q, cost: Math.abs(t.amount) / q });
      // No cash changed hands: a split or stock dividend (Plaid's signs vary, so net them per day)
      else if (!t.amount && !t.price) events.push({ date: t.date, kind: "adjust", shares: t.quantity });
    }
    const adjustByDay = {};
    for (const e of events.filter((e) => e.kind === "adjust")) adjustByDay[e.date] = (adjustByDay[e.date] || 0) + e.shares;
    const flow = events.filter((e) => e.kind !== "adjust").concat(Object.entries(adjustByDay).filter(([, s]) => s).map(([date, shares]) => ({ date, kind: "adjust", shares })))
      .sort((a, b) => a.date.localeCompare(b.date) || (a.kind === "adjust") - (b.kind === "adjust"));
    // Adjustments can carry either sign; if the replay doesn't land on today's share count,
    // try them flipped before giving up.
    const replay = (sign) => {
      const net = flow.reduce((s, e) => s + (e.kind === "buy" ? e.shares : e.kind === "sell" ? -e.shares : sign * e.shares), 0);
      const startShares = Math.round((heldShares - net) * 10000) / 10000;
      if (startShares < -1e-6) return null;
      let lots = startShares > 0 ? [{ date: null, shares: startShares, cost: null }] : [];
      for (const e of flow) {
        if (e.kind === "buy") lots.push({ date: e.date, shares: e.shares, cost: e.cost });
        else if (e.kind === "sell") {
          let left = e.shares;
          for (const l of lots) { const take = Math.min(l.shares, left); l.shares -= take; left -= take; if (left <= 1e-9) break; }
          lots = lots.filter((l) => l.shares > 1e-9);
        } else {
          // Split: scale every lot held so far (prices from Yahoo are split-adjusted)
          const before = lots.reduce((s, l) => s + l.shares, 0);
          const f = before > 0 ? (before + sign * e.shares) / before : 1;
          if (f <= 0) return null;
          lots = lots.map((l) => ({ ...l, shares: l.shares * f, cost: l.cost != null ? l.cost / f : null }));
        }
      }
      return { startShares, lots };
    };
    const r = replay(1) || replay(-1);
    if (!r) return null;
    const round = (n, d) => Math.round(n * 10 ** d) / 10 ** d;
    const lots = r.lots.filter((l) => l.date).map((l) => ({ date: l.date, shares: round(l.shares, 6), cost: round(l.cost, 4) }));
    const start = r.lots.find((l) => !l.date);
    return { since, startShares: start ? round(start.shares, 6) : 0, lots };
  }

  async function syncHoldings(item) {
    const b = await plaid("/investments/holdings/get", { access_token: item.accessToken });
    const secs = Object.fromEntries(b.securities.map((s) => [s.security_id, s]));
    // Buy history is a nice-to-have: holdings still sync if it isn't available
    let inv = null;
    try { inv = await fetchInvestmentTransactions(item); }
    catch (e) { console.warn(`plaid investment transactions (${item.institution}):`, e.code || "", e.message); }
    // A ticker can have more than one security id over time (e.g. after a corporate action)
    const idsFor = (ticker) => [...b.securities, ...(inv?.securities || [])].filter((s) => (s.ticker_symbol || "").toUpperCase() === ticker).map((s) => s.security_id);
    const byAccount = {};
    for (const h of b.holdings) {
      const s = secs[h.security_id] || {};
      const ticker = (s.ticker_symbol || "").toUpperCase();
      if (!ticker || s.is_cash_equivalent || s.type === "cash" || !/^[A-Z0-9][A-Z0-9.\-/]*$/.test(ticker) || !h.quantity) continue;
      const price = h.institution_price ?? s.close_price ?? 0;
      const costBasis = h.cost_basis != null && h.quantity ? h.cost_basis / h.quantity : price;
      const acct = b.accounts.find((a) => a.account_id === h.account_id);
      const name = acct ? label(item.institution, acct) : item.institution;
      (byAccount[name] ||= { account: name, mask: acct?.mask || null, positions: [] }).positions.push({
        ticker, name: s.name || "", shares: h.quantity, costBasis: Math.round(costBasis * 10000) / 10000, price,
        ...(inv ? { history: purchaseHistory(inv, h.account_id, idsFor(ticker), h.quantity) } : {}),
      });
    }
    const accounts = Object.values(byAccount);
    if (accounts.length) {
      state.queue = state.queue.filter((q) => !(q.type === "holdings" && q.itemId === item.itemId));
      enqueue({ type: "holdings", itemId: item.itemId, accounts });
    }
    return accounts.reduce((s, a) => s + a.positions.length, 0);
  }

  async function syncItem(item) {
    const result = { institution: item.institution, transactions: 0, positions: 0 };
    try {
      if (item.kind === "brokerage") result.positions = await syncHoldings(item);
      else { result.transactions = await syncTransactions(item); await syncBalances(item); }
      item.error = null;
    } catch (e) {
      item.error = { code: e.code || null, message: e.message };
      result.error = item.error;
      console.error(`plaid sync (${item.institution}):`, e.code || "", e.message);
    }
    item.lastSync = new Date().toISOString();
    return result;
  }

  let running = null;
  async function syncAll() {
    if (running) return running;
    running = (async () => {
      await load();
      const results = [];
      for (const item of state.items) results.push(await syncItem(item));
      await persist();
      return results;
    })().finally(() => { running = null; });
    return running;
  }

  // ── Routes ──
  const fail = (res, e) => res.status(e.status && e.status < 500 ? 400 : 500).json({ error: e.message, code: e.code || null });

  app.get("/api/plaid/status", async (_req, res) => {
    await load();
    res.json({
      configured: configured(), env: env(),
      items: state.items.map(({ itemId, institution, kind, accounts, lastSync, error }) => ({ itemId, institution, kind, accounts, lastSync, error })),
      queued: state.queue.length,
    });
  });

  // kind: "bank" (transactions) or "brokerage" (holdings). itemId: reconnect an existing login.
  app.post("/api/plaid/link-token", async (req, res) => {
    if (!configured()) return res.status(400).json({ error: "Add your Plaid keys in Settings → Connections & keys first." });
    try {
      await load();
      const { kind = "bank", itemId } = req.body || {};
      const body = { client_name: "Ledger", language: "en", country_codes: ["US"], user: { client_user_id: "ledger-local-user" } };
      if (process.env.PLAID_REDIRECT_URI) body.redirect_uri = process.env.PLAID_REDIRECT_URI;
      const existing = itemId && state.items.find((i) => i.itemId === itemId);
      if (existing) body.access_token = existing.accessToken; // update mode: sign in again
      else if (kind === "brokerage") body.products = ["investments"];
      else { body.products = ["transactions"]; body.transactions = { days_requested: 730 }; }
      const b = await plaid("/link/token/create", body);
      res.json({ linkToken: b.link_token });
    } catch (e) { fail(res, e); }
  });

  app.post("/api/plaid/exchange", async (req, res) => {
    try {
      await load();
      const { publicToken, kind = "bank", institution } = req.body || {};
      if (!publicToken) return res.status(400).json({ error: "publicToken required" });
      const ex = await plaid("/item/public_token/exchange", { public_token: publicToken });
      const acc = await plaid("/accounts/get", { access_token: ex.access_token });
      const inst = institution?.name || "Bank";
      const item = { itemId: ex.item_id, accessToken: ex.access_token, institution: inst, kind: kind === "brokerage" ? "brokerage" : "bank",
        accounts: acc.accounts.map((a) => shortAccount(inst, a)), cursor: null, lastSync: null, error: null, linkedAt: new Date().toISOString() };
      state.items = [...state.items.filter((i) => i.itemId !== item.itemId), item];
      await persist();
      const result = await syncItem(item);
      await persist();
      res.json({ ok: true, item: { itemId: item.itemId, institution: inst, kind: item.kind, accounts: item.accounts }, result });
    } catch (e) { fail(res, e); }
  });

  // After reconnecting (update mode) clear the error and sync again
  app.post("/api/plaid/reconnected", async (req, res) => {
    await load();
    const item = state.items.find((i) => i.itemId === req.body?.itemId);
    if (!item) return res.status(404).json({ error: "unknown connection" });
    item.error = null;
    res.json({ result: await syncItem(item) });
    persist();
  });

  app.post("/api/plaid/sync", async (_req, res) => {
    try { res.json({ results: await syncAll() }); } catch (e) { fail(res, e); }
  });

  app.get("/api/plaid/queue", async (_req, res) => {
    await load();
    res.json({ entries: state.queue });
  });
  app.post("/api/plaid/queue/done", async (req, res) => {
    await load();
    const seqs = new Set(req.body?.seqs || []);
    state.queue = state.queue.filter((q) => !seqs.has(q.seq));
    await persist();
    res.json({ ok: true, remaining: state.queue.length });
  });

  app.delete("/api/plaid/items/:itemId", async (req, res) => {
    await load();
    const item = state.items.find((i) => i.itemId === req.params.itemId);
    if (!item) return res.status(404).json({ error: "unknown connection" });
    try { await plaid("/item/remove", { access_token: item.accessToken }); }
    catch (e) { console.warn("plaid item/remove:", e.message); } // drop it locally either way
    state.items = state.items.filter((i) => i !== item);
    state.queue = state.queue.filter((q) => q.itemId !== item.itemId);
    await persist();
    res.json({ ok: true });
  });

  // Balances only (cheap): between full syncs, so checking and card balances stay close to the bank's
  async function syncAllBalances() {
    if (running) return;
    await load();
    for (const item of state.items.filter((i) => i.kind === "bank" && !i.error)) {
      try { await syncBalances(item); }
      catch (e) { console.error(`plaid balances (${item.institution}):`, e.code || "", e.message); }
    }
    await persist();
  }

  app.post("/api/plaid/balances", async (_req, res) => {
    try { await syncAllBalances(); res.json({ ok: true }); } catch (e) { fail(res, e); }
  });

  // Background sync while the server runs
  const tick = () => load().then(() => state.items.length && configured() && syncAll()).catch((e) => console.error("plaid sync:", e.message));
  const balanceTick = () => load().then(() => state.items.length && configured() && syncAllBalances()).catch((e) => console.error("plaid balances:", e.message));
  setTimeout(tick, 15_000);
  setInterval(tick, SYNC_EVERY_MS).unref();
  setInterval(balanceTick, BALANCES_EVERY_MS).unref();
}
