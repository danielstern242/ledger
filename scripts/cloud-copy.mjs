#!/usr/bin/env node
// ─── Cloud copy ───────────────────────────────────────────────────────────────
// Keeps a small copy of Ledger's data in a PRIVATE GitHub repo, so the weekly
// report can run in the cloud while this Mac is off.
//
// Usage: node scripts/cloud-copy.mjs --repo OWNER/NAME [--dry-run]
//
// - Only the fields the report uses are copied, from the lists below. Bank keys
//   (plaid.json, config.json), account ids and account numbers never are.
// - Nothing is sent unless GitHub says the repo is private.
// - The repo keeps a single commit: each update replaces the last one.
// Needs git and a signed-in GitHub CLI (gh).

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const LEDGER = path.join(os.homedir(), "Library", "Application Support", "Ledger");
const DATA = process.env.LEDGER_DATA_DIR || path.join(LEDGER, "data");
const COPY = path.join(LEDGER, "cloud-copy");
const i = process.argv.indexOf("--repo");
const REPO = i > 0 ? process.argv[i + 1] : null;
const DRY = process.argv.includes("--dry-run");
const KEEP_DAYS = 35; // daily share counts, used to spot buys and sells

const FIELDS = {
  transaction: ["id", "date", "description", "amount", "source", "category", "merchantName", "pfc", "pfcConf", "general", "offsets", "pairWith", "splits"],
  holding: ["ticker", "shares", "costBasis", "name", "sector", "account"],
  account: ["label", "type", "balance"],
  snapshot: ["month", "netWorth"],
};

const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 120_000, ...opts }).trim();
const git = (...args) => run("git", ["-C", COPY, ...args]);
const read = (f) => JSON.parse(fs.readFileSync(path.join(DATA, f), "utf8"));
const pick = (row, keys) => Object.fromEntries(keys.filter((k) => row[k] !== undefined).map((k) => [k, row[k]]));
const noNumbers = (s) => String(s ?? "").replace(/\s*[….·•*x]*\d{4,}\b/gi, "").trim(); // "Brokerage …1234" -> "Brokerage"
const write = (f, value) => {
  const file = path.join(COPY, f);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 1) + "\n");
};
const log = (s) => console.log(`${new Date().toISOString()} ${s}`);

if (!REPO || !/^[\w.-]+\/[\w.-]+$/.test(REPO)) { console.error("Missing --repo OWNER/NAME"); process.exit(2); }

// Read everything first, so a half-written file stops the run before anything changes
const transactions = read("expenses/transactions.json").map((t) => pick(t, FIELDS.transaction));
const holdings = read("holdings.json").map((h) => ({ ...pick(h, FIELDS.holding), account: noNumbers(h.account) }));
const accounts = read("accounts.json"), bank = read("plaid.json");
if (!transactions.length || !holdings.length) { console.error("Ledger's data looks empty; nothing copied"); process.exit(1); }

if (!DRY) {
  const { isPrivate } = JSON.parse(run("gh", ["repo", "view", REPO, "--json", "isPrivate"]));
  if (isPrivate !== true) { console.error(`${REPO} is not private; nothing sent`); process.exit(1); }
}

fs.mkdirSync(COPY, { recursive: true, mode: 0o700 });
if (!fs.existsSync(path.join(COPY, ".git"))) run("git", ["init", "-q", "-b", "main", COPY]);

write("expenses/transactions.json", transactions);
write("holdings.json", holdings);
write("accounts.json", {
  accounts: (accounts.accounts || []).map((a) => ({ ...pick(a, FIELDS.account), label: noNumbers(a.label) })),
  snapshots: (accounts.snapshots || []).map((s) => pick(s, FIELDS.snapshot)),
});
// What the report needs to say how fresh the data is, without the bank keys
write("bank-status.json", {
  items: (bank.items || []).map((x) => ({ lastSync: x.lastSync || null, error: Boolean(x.error) })),
  queue: (bank.queue || []).filter((q) => q.type === "transactions").map((q) => ({ type: q.type, added: (q.added || []).map(() => 1) })),
});

const local = (d) => new Date(d - new Date(d).getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
const HISTORY = path.join(COPY, "history");
write(`history/holdings-${local(Date.now())}.json`, holdings);
const oldest = `holdings-${local(Date.now() - KEEP_DAYS * 86_400_000)}.json`;
for (const f of fs.readdirSync(HISTORY)) if (/^holdings-[\d-]+\.json$/.test(f) && f < oldest) fs.rmSync(path.join(HISTORY, f));

if (DRY) { log(`Dry run: copy written to ${COPY}, nothing sent`); process.exit(0); }

const as = ["-c", "user.name=Ledger", "-c", "user.email=ledger@localhost"];
const SENT = path.join(COPY, ".git", "sent"); // the last commit that reached GitHub, so a failed push is retried
const head = () => { try { return git("rev-parse", "-q", "--verify", "HEAD"); } catch { return null; } };
git("add", "-A");
if (!head()) git(...as, "commit", "-q", "-m", "Ledger data copy");
else if (git("status", "--porcelain")) git(...as, "commit", "-q", "--amend", "--reset-author", "-m", "Ledger data copy");
const sent = fs.existsSync(SENT) ? fs.readFileSync(SENT, "utf8") : null;
if (sent === head()) { log("No changes"); process.exit(0); }
git("push", "-q", "--force", `https://github.com/${REPO}.git`, "HEAD:main");
fs.writeFileSync(SENT, head());
log(`Sent ${transactions.length} transactions and ${holdings.length} holdings to ${REPO}`);
