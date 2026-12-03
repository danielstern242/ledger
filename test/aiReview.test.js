import { test } from "node:test";
import assert from "node:assert/strict";
import { applyReview, buildReviewExport, planReview } from "../src/lib/expenses/aiReview.js";
import { parseCsv } from "../src/lib/importCsv.js";

const txns = [
  { id: "a", date: "2026-11-02", description: "SQ *BLUE BOTTLE 0423, OAKLAND", amount: -6.5, source: "credit", category: "Other", needsReview: true },
  { id: "b", date: "2026-11-05", description: "TST* LUCCA DELI", amount: -84, source: "credit", category: "Dining" },
  { id: "c", date: "2026-11-07", description: "Zelle payment from SAM LEE", amount: 42, source: "checking", category: "Peer Payments" },
  { id: "d", date: "2026-11-28", description: "GAETANI REAL ESTATE", amount: -3289.49, source: "checking", category: "Rent", locked: true },
];

test("export has instructions, a header and one row per transaction, with commas quoted", () => {
  const csv = buildReviewExport(txns, { today: "2026-12-03" });
  const lines = csv.trim().split("\n");
  assert.ok(lines[0].startsWith("# Ledger transactions for AI review"));
  const body = parseCsv(lines.filter((l) => !l.startsWith("#")).join("\n"));
  assert.equal(body[0][0], "id");
  assert.equal(body.length, txns.length + 1);
  assert.equal(body[1][4], "SQ *BLUE BOTTLE 0423, OAKLAND");
  assert.equal(body[1][6], "yes");
});

test("plan: category, rule, name, reimbursement pairing, month move, note; problems reported", () => {
  const reply = [
    "id,category,merchant_name,make_rule,pair_with,show_in_month,note,why",
    "a,dining,Blue Bottle Coffee,yes,,,,Coffee shop",
    "c,,,,b,,,Sam paid back half of dinner",
    "d,,,,,2026-12,December rent paid early,",
    "zzz,Dining,,,,,,",
    "b,Snacks,,,,,,",
    "# Could not identify: none",
  ].join("\n");
  const plan = planReview(reply, txns, []);
  const byId = Object.fromEntries(plan.changes.map((c) => [c.id, c.patch]));
  assert.equal(byId.a.category, "Dining");
  assert.equal(byId.a.locked, true);
  assert.equal(byId.c.category, "Reimbursement");
  assert.equal(byId.c.pairWith, "b");
  assert.equal(byId.d.month, "2026-12");
  assert.equal(byId.d.notes, "December rent paid early");
  assert.equal(plan.rules.length, 1);
  assert.equal(plan.rules[0].cat, "Dining");
  assert.equal(Object.values(plan.merchants)[0], "Blue Bottle Coffee");
  assert.equal(plan.problems.length, 2);
  assert.deepEqual(plan.comments, ["Could not identify: none"]);
  const next = applyReview(txns, plan);
  assert.equal(next.find((t) => t.id === "a").needsReview, undefined);
  assert.equal(next.find((t) => t.id === "b").category, "Dining");
});

test("plan: a charge can't pay back a charge, and a bad month is skipped", () => {
  const plan = planReview("id,pair_with,show_in_month\nb,d,\na,,Nov 2026", txns);
  assert.equal(plan.changes.length, 0);
  assert.equal(plan.problems.length, 2);
});
