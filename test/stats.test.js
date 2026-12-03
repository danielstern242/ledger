import { test } from "node:test";
import assert from "node:assert/strict";
import { spendByCategory, summarize } from "../src/lib/expenses/stats.js";

const row = (type, category, amount, description = "X", extra = {}) =>
  ({ type, category, amount, merchant: description.toUpperCase(), t: { description, ...extra } });

test("an unassigned reimbursement (Venmo cash-out) is negative spending, spread across categories", () => {
  const rows = [row("expense", "Dining", 300), row("expense", "Shopping", 100), row("reimbursement", "Reimbursement", 100, "VENMO DES:CASHOUT")];
  const by = spendByCategory(rows);
  assert.equal(Math.round(by.Dining), 225);
  assert.equal(Math.round(by.Shopping), 75);
  assert.equal(Math.round(summarize(rows).spend), 300);
});

test("a reimbursement with offsets reduces that category; overflow spreads", () => {
  const rows = [row("expense", "Dining", 50), row("expense", "Travel", 200), row("reimbursement", "Reimbursement", 80, "Zelle from Sam", { offsets: "Dining" })];
  const by = spendByCategory(rows);
  assert.equal(by.Dining, undefined); // 50 fully offset
  assert.equal(Math.round(by.Travel), 170); // remaining 30 spread
});

test("a roommate's rent only ever reduces Rent, including later payments without the word", () => {
  const rows = [row("expense", "Rent", 3200), row("expense", "Dining", 100),
    row("reimbursement", "Reimbursement", 1600, "Zelle payment from PAT for RENT"),
    { ...row("reimbursement", "Reimbursement", 2000, "Zelle payment from PAT Conf# 1"), merchant: "ZELLE PAYMENT FROM PAT FOR RENT" }];
  const by = spendByCategory(rows);
  assert.equal(by.Rent, undefined); // 3600 back against 3200 rent: floored at 0
  assert.equal(by.Dining, 100); // rent overflow doesn't touch other categories
});
