// ─── Keys and setup state (data/config.json) ──────────────────────────────────
// Plaid and Anthropic keys entered in the app's setup screens. They're applied to
// process.env so the rest of the server reads them the same way as keys from .env,
// and a saved key takes effect immediately. In the desktop app the keys are
// encrypted with the macOS Keychain (Electron safeStorage); otherwise the file is
// plain JSON readable only by your user, like .env.
import fs from "node:fs/promises";
import path from "node:path";

const KEYS = {
  plaidClientId: "PLAID_CLIENT_ID",
  plaidSecret: "PLAID_SECRET",
  plaidEnv: "PLAID_ENV",
  anthropicKey: "ANTHROPIC_API_KEY",
};
const SECRET = new Set(["plaidSecret", "anthropicKey", "plaidClientId"]);
const mask = (v) => (v ? `••••${String(v).slice(-4)}` : null);

// Turn Plaid's error codes into something a non-developer can act on
function plaidMessage(code, fallback) {
  switch (code) {
    case "INVALID_API_KEYS": case "INVALID_FIELD": return "Plaid didn't accept those keys. Copy the client ID and the secret for the environment you picked (Production or Sandbox) from Plaid's dashboard → Developers → Keys.";
    case "INVALID_PRODUCT": case "PRODUCTS_NOT_SUPPORTED": case "PRODUCT_NOT_ENABLED":
      return "Your Plaid account doesn't have Transactions turned on yet. In Plaid's dashboard, request production access for Transactions (and Investments if you want brokerage sync).";
    case "UNAUTHORIZED_ENVIRONMENT": return "These keys aren't approved for Production yet. In Plaid's dashboard, finish requesting production access, or pick Sandbox to try Ledger with Plaid's test bank.";
    default: return fallback || "Plaid didn't accept those keys.";
  }
}

export function registerConfig(app, DATA_DIR, { encrypt, decrypt, isApp = false, version = null } = {}) {
  const FILE = path.join(DATA_DIR, "config.json");
  const envFromDotenv = Object.fromEntries(Object.values(KEYS).map((k) => [k, process.env[k]]));

  async function read() {
    try {
      const raw = JSON.parse(await fs.readFile(FILE, "utf8"));
      const out = { ...raw };
      for (const k of Object.keys(KEYS)) {
        if (raw[k]?.enc != null) {
          try { out[k] = decrypt ? decrypt(raw[k].enc) : null; } catch { out[k] = null; } // e.g. data copied to another Mac
        }
      }
      return out;
    } catch { return {}; }
  }
  async function write(cfg) {
    const stored = { ...cfg };
    for (const k of Object.keys(KEYS)) {
      if (SECRET.has(k) && cfg[k] && encrypt) stored[k] = { enc: encrypt(cfg[k]) };
    }
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(FILE + ".tmp", JSON.stringify(stored, null, 2) + "\n", { mode: 0o600 });
    await fs.rename(FILE + ".tmp", FILE);
  }
  // Saved keys win; a key that isn't saved falls back to .env (development)
  function apply(cfg) {
    for (const [k, env] of Object.entries(KEYS)) {
      const v = cfg[k] || envFromDotenv[env];
      if (v) process.env[env] = v; else delete process.env[env];
    }
  }
  const ready = read().then(apply);

  async function hasData() {
    const exists = (p) => fs.stat(path.join(DATA_DIR, p)).then((s) => s.size > 4).catch(() => false);
    return (await exists("holdings.json")) || (await exists("expenses/transactions.json"));
  }

  app.get("/api/config/status", async (_req, res) => {
    await ready;
    const cfg = await read();
    res.json({
      plaid: !!(process.env.PLAID_CLIENT_ID && process.env.PLAID_SECRET),
      plaidEnv: (process.env.PLAID_ENV || "production").toLowerCase(),
      plaidClientId: mask(process.env.PLAID_CLIENT_ID),
      ai: !!process.env.ANTHROPIC_API_KEY,
      aiKey: mask(process.env.ANTHROPIC_API_KEY),
      setupDone: !!cfg.setupDone || (await hasData()),
      isApp, version, dataDir: isApp ? DATA_DIR : null,
    });
  });

  // Only the fields sent change; an empty string removes a key
  app.put("/api/config", async (req, res) => {
    try {
      await ready;
      const cfg = await read();
      const body = req.body || {};
      for (const k of Object.keys(KEYS)) {
        if (!(k in body)) continue;
        const v = typeof body[k] === "string" ? body[k].trim() : "";
        if (k === "plaidEnv" && v && !["production", "sandbox"].includes(v)) return res.status(400).json({ error: "plaidEnv must be production or sandbox" });
        if (v) cfg[k] = v; else delete cfg[k];
      }
      if ("setupDone" in body) cfg.setupDone = !!body.setupDone;
      await write(cfg);
      apply(cfg);
      res.json({ ok: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  // Check Plaid keys before saving them: create a link token, which costs nothing
  app.post("/api/config/test-plaid", async (req, res) => {
    await ready;
    const { plaidClientId, plaidSecret, plaidEnv } = req.body || {};
    const id = plaidClientId?.trim() || process.env.PLAID_CLIENT_ID, secret = plaidSecret?.trim() || process.env.PLAID_SECRET;
    const env = (plaidEnv || process.env.PLAID_ENV || "production").toLowerCase();
    if (!id || !secret) return res.json({ ok: false, error: "Enter both the client ID and the secret." });
    try {
      const r = await fetch(`https://${env === "sandbox" ? "sandbox" : "production"}.plaid.com/link/token/create`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client_id: id, secret, client_name: "Ledger", language: "en", country_codes: ["US"], user: { client_user_id: "ledger-setup-check" }, products: ["transactions"] }),
      });
      const b = await r.json().catch(() => ({}));
      if (r.ok) return res.json({ ok: true });
      res.json({ ok: false, error: plaidMessage(b.error_code, b.display_message || b.error_message), code: b.error_code || null });
    } catch { res.json({ ok: false, error: "Couldn't reach Plaid. Check your internet connection." }); }
  });

  // Check an Anthropic key by listing models (free)
  app.post("/api/config/test-ai", async (req, res) => {
    await ready;
    const key = req.body?.anthropicKey?.trim() || process.env.ANTHROPIC_API_KEY;
    if (!key) return res.json({ ok: false, error: "Paste a key first." });
    try {
      const r = await fetch("https://api.anthropic.com/v1/models?limit=1", { headers: { "x-api-key": key, "anthropic-version": "2023-06-01" } });
      if (r.ok) return res.json({ ok: true });
      res.json({ ok: false, error: r.status === 401 ? "Anthropic didn't accept that key. Copy it again from console.anthropic.com → API keys." : `Anthropic returned an error (${r.status}).` });
    } catch { res.json({ ok: false, error: "Couldn't reach Anthropic. Check your internet connection." }); }
  });

  return { ready };
}
