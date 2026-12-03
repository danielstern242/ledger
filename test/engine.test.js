import { test } from "node:test";
import assert from "node:assert/strict";
import { categorize, isTransfer, migrateBuiltIns, plaidCategory } from "../src/lib/expenses/engine.js";

test("a BofA card bill payment is a transfer, so it's left out", () => {
  assert.equal(categorize("BANK OF AMERICA CREDIT CARD Bill Payment", [], {}), "TRANSFER");
  assert.ok(isTransfer("BANK OF AMERICA CREDIT CARD Bill Payment", -480.81, "checking", [], {}));
});

test("salons, barbers and brows are Personal Care; Plaid's personal care too, gyms stay Fitness", () => {
  assert.equal(categorize("BLVD *EDO SALON 415-861-0131 CA", [], {}), "Personal Care");
  assert.equal(categorize("SPORT CLIPS - CA806 - DANDANVILLE CA", [], {}), "Personal Care");
  assert.equal(categorize("EYEBROW QUEEN SALON INC SAN FRANCISCOCA", [], {}), "Personal Care");
  assert.equal(plaidCategory("PERSONAL_CARE_HAIR_AND_BEAUTY"), "Personal Care");
  assert.equal(plaidCategory("PERSONAL_CARE_GYMS_AND_FITNESS_CENTERS"), "Fitness");
});

test("update cleanup: drops card payments, moves to Personal Care, keeps hand-set rows and your rules", () => {
  const txns = [
    { id: "1", description: "BANK OF AMERICA CREDIT CARD Bill Payment", amount: -200, category: "Other", needsReview: true },
    { id: "2", description: "SPORT CLIPS - CA806 - DANDANVILLE CA", amount: -45, category: "Fitness" },
    { id: "3", description: "BLVD *EDO SALON", amount: -186, category: "Health", locked: true },
    { id: "4", description: "GOLIA BEAUTY SALON", amount: -90, category: "Shopping" },
    { id: "5", description: "VENMO DES:CASHOUT ID:1", amount: 440, category: "Income" },
    { id: "6", description: "TRADER JOE S #226", amount: -20, category: "Groceries" },
  ];
  const rules = [{ p: "GOLIA BEAUTY SALON", cat: "Shopping", exact: true }];
  const m = migrateBuiltIns(txns, rules, {});
  assert.equal(m.removed, 1);
  assert.equal(m.moved, 2);
  const by = Object.fromEntries(m.txns.map((t) => [t.id, t.category]));
  assert.deepEqual(by, { 2: "Personal Care", 3: "Health", 4: "Shopping", 5: "Reimbursement", 6: "Groceries" });
});

test("transfers back from the brokerage are Investments, and they reduce the amount invested", async () => {
  const { analyze, investedOf } = await import("../src/lib/expenses/engine.js");
  assert.equal(categorize("Online Banking transfer from BRK 3662 Confirmation# XXXXX25893", [], {}), "Investments");
  assert.equal(categorize("Online Banking transfer to BRK 3662 Confirmation# 1", [], {}), "Investments");
  const rows = analyze([
    { id: "a", date: "2026-11-01", description: "Online Banking transfer to BRK 3662 Confirmation# 1", amount: -3000, source: "checking", category: "Investments" },
    { id: "b", date: "2026-11-21", description: "Online Banking transfer from BRK 3662 Confirmation# 2", amount: 1000, source: "checking", category: "Investments" },
  ], {});
  assert.equal(investedOf(rows), 2000);
  const m = migrateBuiltIns([{ id: "c", description: "Online Banking transfer from BRK 3662 Confirmation# 3", amount: 400, category: "Other", needsReview: true }], [], {});
  assert.equal(m.txns[0].category, "Investments");
  assert.equal(m.txns[0].needsReview, undefined);
});
