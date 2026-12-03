// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { matchStatementRows, mergeSynced } from "../src/lib/expenses/statements.js";

const opts = { rules: [], profile: {} };
// A statement-imported row (no plaid| id); category Other = sitting in "Needs a category"
const csv = (id, date, amount, extra = {}) => ({ id, date, description: `MYSTERY SHOP ${id}`, amount, source: "credit", category: "Other", needsReview: true, ...extra });
// A synced row from Plaid
const plaid = (id, date, amount, extra = {}) => ({ id: `plaid|${id}`, date, description: `Mystery Shop ${id}`, amount, source: "credit",
  pfc: "FOOD_AND_DRINK_RESTAURANT", pfcConf: "HIGH", merchantName: "Mystery Shop", logo: "https://logo/x.png", ...extra });
// Keeps csvEnd after every sample date, so all synced rows below overlap statement history
const lastCsv = csv("last", "2026-03-31", -1, { category: "Shopping", needsReview: undefined });
const byId = (txns) => Object.fromEntries(txns.map((t) => [t.id, t]));

test("matches on source, amount to the cent and date within ±2 days", () => {
  const existing = [csv("a", "2026-03-10", -12.5), csv("b", "2026-03-10", -12.51), { ...csv("c", "2026-03-10", -12.5), source: "checking" }];
  const m = matchStatementRows(existing, [plaid("p1", "2026-03-12", -12.5)]);
  assert.deepEqual([...m], [["plaid|p1", 0]]);
  assert.equal(matchStatementRows(existing, [plaid("p2", "2026-03-13", -12.5)]).size, 0, "3 days apart is too far");
  assert.equal(matchStatementRows(existing, [plaid("p3", "2026-03-08", -12.5)]).get("plaid|p3"), 0, "2 days earlier still matches");
});

test("duplicate same-day, same-amount charges pair one to one", () => {
  const existing = [csv("a", "2026-03-10", -4.75), csv("b", "2026-03-10", -4.75), csv("c", "2026-03-10", -4.75)];
  const m = matchStatementRows(existing, [plaid("p1", "2026-03-10", -4.75), plaid("p2", "2026-03-10", -4.75)]);
  assert.equal(m.size, 2);
  assert.notEqual(m.get("plaid|p1"), m.get("plaid|p2"), "two synced charges never share one statement row");
});

test("same-amount charges on nearby days pair by merchant, then closest date", () => {
  // Two merchants, same amount, and Plaid dates each a day later than the bank.
  // Closest-date-first alone would pair Plaid's Monday charge with Tuesday's statement row.
  const existing = [
    { ...csv("mon", "2026-03-09", -20), description: "BLUE BOTTLE COFFEE SAN FRANCISCO CA" },
    { ...csv("tue", "2026-03-10", -20), description: "SQ *PHILZ COFFEE #12 SAN FRANCISCO CA" },
  ];
  const m = matchStatementRows(existing, [
    plaid("tue", "2026-03-11", -20, { description: "SQ *PHILZ COFFEE #12 San Francisco CA" }),
    plaid("mon", "2026-03-10", -20, { description: "BLUE BOTTLE COFFEE", merchantName: "Blue Bottle Coffee" }),
  ]);
  assert.equal(existing[m.get("plaid|mon")].id, "mon");
  assert.equal(existing[m.get("plaid|tue")].id, "tue");
  // Same merchant both days: exact-day pairs are taken before 1-day pairs
  const exact = [csv("x", "2026-03-10", -20), { ...csv("y", "2026-03-11", -20), description: "MYSTERY SHOP x" }];
  const m2 = matchStatementRows(exact, [plaid("x", "2026-03-10", -20), plaid("y", "2026-03-11", -20, { description: "Mystery Shop x" })]);
  assert.equal(exact[m2.get("plaid|x")].id, "x");
  assert.equal(exact[m2.get("plaid|y")].id, "y");
});

test("a statement row keeps its pairing on later syncs and isn't taken by another", () => {
  const existing = [csv("a", "2026-03-10", -9, { plaidId: "plaid|p2" }), csv("b", "2026-03-10", -9)];
  const m = matchStatementRows(existing, [plaid("p1", "2026-03-10", -9), plaid("p2", "2026-03-10", -9)]);
  assert.equal(m.get("plaid|p2"), 0);
  assert.equal(m.get("plaid|p1"), 1);
  // p1 alone can't take a row already paired with p2
  assert.equal(matchStatementRows([existing[0]], [plaid("p1", "2026-03-10", -9)]).size, 0);
});

test("mergeSynced copies hints onto the matching statement row and categorizes it", () => {
  const existing = [csv("a", "2026-03-10", -30), lastCsv];
  const r = mergeSynced(existing, { added: [plaid("p1", "2026-03-11", -30)] }, opts);
  assert.equal(r.added.length, 0, "overlapping history isn't added twice");
  assert.equal(r.hinted, 1);
  const a = byId(r.transactions).a;
  assert.equal(a.pfc, "FOOD_AND_DRINK_RESTAURANT");
  assert.equal(a.merchantName, "Mystery Shop");
  assert.equal(a.plaidId, "plaid|p1");
  assert.equal(a.category, "Dining", "confident Plaid category applied");
  assert.equal(a.needsReview, undefined);
  assert.equal(a.description, "MYSTERY SHOP a", "statement description kept");

  // The same batch again (a full re-sync) changes nothing
  const again = mergeSynced(r.transactions, { added: [plaid("p1", "2026-03-11", -30)] }, opts);
  assert.equal(again.changed, 0);
});

test("less-confident hints are stored but leave the row in the queue", () => {
  const r = mergeSynced([csv("a", "2026-03-10", -30), lastCsv], { added: [plaid("p1", "2026-03-10", -30, { pfcConf: "MEDIUM" })] }, opts);
  const a = byId(r.transactions).a;
  assert.equal(a.pfcConf, "MEDIUM");
  assert.equal(a.category, "Other");
  assert.equal(a.needsReview, true);
});

test("locked and already-categorized rows get hints but keep their category", () => {
  const existing = [
    csv("locked", "2026-03-10", -5, { category: "Other", locked: true }),
    csv("set", "2026-03-10", -6, { category: "Groceries", needsReview: undefined }),
    lastCsv,
  ];
  const r = mergeSynced(existing, { added: [plaid("p1", "2026-03-10", -5), plaid("p2", "2026-03-10", -6)] }, opts);
  const t = byId(r.transactions);
  assert.equal(t.locked.category, "Other");
  assert.equal(t.locked.pfc, "FOOD_AND_DRINK_RESTAURANT");
  assert.equal(t.set.category, "Groceries");
  assert.equal(t.set.logo, "https://logo/x.png");
});

test("transfers don't pair, and rows after statement history are still added", () => {
  const existing = [csv("a", "2026-03-10", -100), lastCsv];
  const r = mergeSynced(existing, { added: [
    plaid("pay", "2026-03-10", -100, { description: "CREDIT CARD PAYMENT", pfc: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" }),
    plaid("new", "2026-04-02", -15),
  ] }, opts);
  assert.equal(byId(r.transactions).a.pfc, undefined, "a card payment's hints aren't copied onto a purchase");
  assert.deepEqual(r.added.map((t) => t.id), ["plaid|new"]);
});
