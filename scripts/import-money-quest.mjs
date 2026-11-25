// One-time import of a Money Quest backup into Ledger's data folder.
//   node scripts/import-money-quest.mjs path/to/money-quest-backup.json
// Writes data/expenses/*.json and data/accounts.json. Refuses to overwrite
// existing expense data unless you pass --force.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isMoneyQuestBackup, migrateMoneyQuest } from "../src/lib/expenses/moneyQuest.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const [file, flag] = process.argv.slice(2);
if (!file) { console.error("Usage: node scripts/import-money-quest.mjs <backup.json> [--force]"); process.exit(1); }
const backup = JSON.parse(await fs.readFile(file, "utf8"));
if (!isMoneyQuestBackup(backup)) { console.error("Not a Money Quest backup file."); process.exit(1); }
const txFile = path.join(root, "data/expenses/transactions.json");
if (flag !== "--force" && (await fs.stat(txFile).catch(() => null))) {
  console.error("data/expenses/transactions.json already exists. Re-run with --force to replace it."); process.exit(1);
}
const m = migrateMoneyQuest(backup);
const line = (data) => Array.isArray(data) ? "[\n" + data.map((x) => "  " + JSON.stringify(x)).join(",\n") + "\n]\n" : JSON.stringify(data, null, 2) + "\n";
const out = {
  "data/expenses/transactions.json": m.transactions.sort((a, b) => a.date.localeCompare(b.date)),
  "data/expenses/rules.json": m.rules,
  "data/expenses/merchants.json": m.merchants,
  "data/expenses/budgets.json": m.budgets,
  "data/expenses/profile.json": m.profile,
  "data/accounts.json": m.accounts,
};
for (const [rel, data] of Object.entries(out)) {
  await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
  await fs.writeFile(path.join(root, rel), line(data));
  console.log("wrote", rel);
}
console.log(`${m.transactions.length} transactions, ${m.rules.length} rules, ${Object.keys(m.merchants).length} merchant names, ${Object.keys(m.budgets).length} budgets`);
if (m.unknownCats.length) console.log("Categories mapped to Other:", m.unknownCats.join(", "));
