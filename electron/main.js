// ─── Ledger desktop app ───────────────────────────────────────────────────────
// Runs Ledger's own server inside the app (127.0.0.1 only, locked with a random
// token that only this app's window has), keeps data in
// ~/Library/Application Support/Ledger/data, and shows the dashboard in a window.
import { app, BrowserWindow, Menu, dialog, safeStorage, session, shell } from "electron";
import { randomBytes } from "node:crypto";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import net from "node:net";
import path from "node:path";

app.setName("Ledger");
// Testing: LEDGER_USER_DIR points the app at a throwaway folder instead of Application Support
if (process.env.LEDGER_USER_DIR) app.setPath("userData", process.env.LEDGER_USER_DIR);
else app.setPath("userData", path.join(app.getPath("appData"), "Ledger"));
if (!app.requestSingleInstanceLock()) app.quit();

const USER_DIR = app.getPath("userData");
const DATA_DIR = path.join(USER_DIR, "data");
const STATE_FILE = path.join(USER_DIR, "window.json");
const PREFERRED_PORT = 47821; // a fixed port keeps the window's saved preferences (theme, privacy) between launches
// owner/name of the GitHub repo, from package.json "repository" (for update checks and Help)
let REPO = null;
async function readRepo() {
  try {
    const pkg = JSON.parse(await fs.readFile(path.join(app.getAppPath(), "package.json"), "utf8"));
    const url = typeof pkg.repository === "string" ? pkg.repository : pkg.repository?.url;
    REPO = /github\.com[/:]([\w.-]+\/[\w.-]+?)(\.git)?$/.exec(url || "")?.[1] || null;
  } catch { REPO = null; }
}

let win = null, origin = null;

const freePort = (port) => new Promise((resolve) => {
  const s = net.createServer();
  s.once("error", () => resolve(freePort(0)));
  s.listen(port, "127.0.0.1", () => { const p = s.address().port; s.close(() => resolve(p)); });
});

async function startBackend() {
  const token = randomBytes(32).toString("hex");
  process.env.LEDGER_DATA_DIR = DATA_DIR;
  process.env.LEDGER_TOKEN = token;
  await fs.mkdir(DATA_DIR, { recursive: true });
  const { startServer } = await import("../server/index.js");
  // Keys are kept like Plaid's tokens: a file only your Mac user can read. The
  // Keychain (safeStorage) is used only when LEDGER_KEYCHAIN=1: an unsigned app gets a
  // new identity with every build, so macOS would stall on a Keychain prompt after updates.
  // Turn it on once releases are signed with an Apple Developer ID.
  const keychain = process.env.LEDGER_KEYCHAIN === "1" && safeStorage.isEncryptionAvailable();
  const { port } = await startServer({
    port: await freePort(PREFERRED_PORT), host: "127.0.0.1", isApp: true, version: app.getVersion(),
    encrypt: keychain ? (s) => safeStorage.encryptString(s).toString("base64") : undefined,
    decrypt: keychain ? (b) => safeStorage.decryptString(Buffer.from(b, "base64")) : undefined,
  });
  origin = `http://127.0.0.1:${port}`;
  await session.defaultSession.cookies.set({ url: origin, name: "ledger_token", value: token, httpOnly: true, sameSite: "strict" });
}

async function readState() { try { return JSON.parse(await fs.readFile(STATE_FILE, "utf8")); } catch { return {}; } }

async function createWindow() {
  const st = await readState();
  win = new BrowserWindow({
    width: st.width || 1360, height: st.height || 900, x: st.x, y: st.y, minWidth: 820, minHeight: 600,
    backgroundColor: "#0e1a2b", show: false, title: "Ledger",
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  if (st.maximized) win.maximize();
  win.once("ready-to-show", () => win.show());
  const save = () => {
    if (!win || win.isDestroyed()) return;
    fs.writeFile(STATE_FILE, JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() })).catch(() => {});
  };
  win.on("resize", save); win.on("move", save); win.on("close", save);
  win.on("closed", () => { win = null; });

  // Plaid's bank sign-in opens as a pop-up window and stays in the app; ordinary
  // links (Plaid's dashboard, docs) open in your normal browser.
  win.webContents.setWindowOpenHandler(({ url, disposition }) => {
    if (!/^https:\/\//.test(url)) return { action: "deny" };
    if (disposition === "new-window") {
      return { action: "allow", overrideBrowserWindowOptions: { width: 520, height: 720, parent: win, autoHideMenuBar: true,
        webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } } };
    }
    shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith(origin)) { e.preventDefault(); if (/^https?:\/\//.test(url)) shell.openExternal(url); }
  });
  await win.loadURL(origin);
}

const send = (event) => win?.webContents.executeJavaScript(`window.dispatchEvent(new CustomEvent(${JSON.stringify(event)}))`).catch(() => {});

// ─── Data folder: show, back up, bring in ─────────────────────────────────────
async function exportBackup() {
  const stamp = new Date().toLocaleDateString("en-CA");
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: "Export backup", defaultPath: path.join(app.getPath("documents"), `Ledger backup ${stamp}.zip`), filters: [{ name: "Zip", extensions: ["zip"] }],
  });
  if (canceled || !filePath) return;
  execFile("/usr/bin/ditto", ["-c", "-k", "--sequesterRsrc", "--keepParent", DATA_DIR, filePath], (err) => {
    if (err) dialog.showErrorBox("Backup failed", err.message);
    else dialog.showMessageBox(win, { message: "Backup saved", detail: `${filePath}\n\nIt includes your bank connections. Keep it somewhere private.` });
  });
}

async function importFolder() {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: "Import a Ledger data folder", buttonLabel: "Import", properties: ["openDirectory"],
    message: "Choose a Ledger \"data\" folder, for example ledger/data from a copy you ran yourself.",
  });
  if (canceled || !filePaths[0]) return;
  const src = filePaths[0];
  const has = async (p) => fs.stat(path.join(src, p)).then(() => true).catch(() => false);
  if (!(await has("holdings.json")) && !(await has("expenses")) && !(await has("accounts.json"))) {
    return dialog.showMessageBox(win, { type: "warning", message: "That doesn't look like a Ledger data folder", detail: "It should contain holdings.json, accounts.json or an expenses folder." });
  }
  const { response } = await dialog.showMessageBox(win, {
    type: "question", buttons: ["Replace my data", "Cancel"], defaultId: 1, cancelId: 1,
    message: "Replace the data in this app with that folder?",
    detail: "Ledger keeps a copy of your current data next to it and then restarts.",
  });
  if (response !== 0) return;
  const keep = `${DATA_DIR} before import ${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}`;
  await fs.rename(DATA_DIR, keep).catch(() => {});
  await fs.cp(src, DATA_DIR, { recursive: true });
  app.relaunch(); app.exit(0);
}

// ─── Updates: tell you when a newer version is on GitHub ──────────────────────
async function checkForUpdate() {
  if (!REPO) return;
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: "application/vnd.github+json" } });
    if (!r.ok) return;
    const rel = await r.json();
    const latest = String(rel.tag_name || "").replace(/^v/, "");
    const newer = (a, b) => { const x = a.split(".").map(Number), y = b.split(".").map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
    if (!latest || !newer(latest, app.getVersion())) return;
    const { response } = await dialog.showMessageBox(win, {
      message: `Ledger ${latest} is available`, detail: `You have ${app.getVersion()}. Download the new version, then drag it into Applications to replace this one. Your data stays where it is.`,
      buttons: ["Download", "Later"], defaultId: 0, cancelId: 1,
    });
    if (response === 0) shell.openExternal(rel.html_url);
  } catch { /* offline */ }
}

function buildMenu() {
  const repoUrl = REPO ? `https://github.com/${REPO}` : null;
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: "appMenu", submenu: [
      { role: "about" }, { type: "separator" },
      { label: "Settings…", accelerator: "Cmd+,", click: () => send("ledger:open-settings") },
      { label: "Run setup again…", click: () => send("ledger:open-setup") },
      { type: "separator" }, { role: "services" }, { type: "separator" },
      { role: "hide" }, { role: "hideOthers" }, { role: "unhide" }, { type: "separator" }, { role: "quit" },
    ] },
    { label: "File", submenu: [
      { label: "Show Data Folder", click: () => shell.openPath(DATA_DIR) },
      { label: "Export Backup…", click: exportBackup },
      { label: "Import Data Folder…", click: importFolder },
      { type: "separator" }, { role: "close" },
    ] },
    { role: "editMenu" },
    { label: "View", submenu: [
      { role: "reload" }, { role: "toggleDevTools" }, { type: "separator" },
      { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { type: "separator" }, { role: "togglefullscreen" },
    ] },
    { role: "windowMenu" },
    { role: "help", submenu: [
      ...(repoUrl ? [{ label: "Ledger on GitHub", click: () => shell.openExternal(repoUrl) }] : []),
      { label: "Plaid Dashboard", click: () => shell.openExternal("https://dashboard.plaid.com") },
    ] },
  ]));
}

app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on("activate", () => { if (!win && origin) createWindow(); });
// On a Mac the app keeps running (and syncing) with no window open, like Mail
app.on("window-all-closed", () => {});

app.whenReady().then(async () => {
  try {
    await startBackend();
  } catch (e) {
    dialog.showErrorBox("Ledger couldn't start", e.stack || e.message);
    app.exit(1);
    return;
  }
  await readRepo();
  buildMenu();
  await createWindow();
  setTimeout(checkForUpdate, 8000);
});
