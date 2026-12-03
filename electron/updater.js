// ─── In-app updates ───────────────────────────────────────────────────────────
// Checks GitHub for a newer release. "Update now" downloads that release's .zip,
// unpacks it, checks it (same app, the promised version, a valid code signature),
// swaps it in for the running copy and restarts. The old copy is kept until the
// new one has started, and anything that goes wrong puts it back and falls back to
// the download page. Data in ~/Library/Application Support/Ledger isn't touched.
//
// Because Ledger downloads the file itself rather than through a browser, the new
// copy isn't marked "downloaded from the internet", so macOS doesn't ask to confirm
// it again the way it does for a .dmg you download.
//
// Testing: LEDGER_UPDATE_FEED=<url> points the check at a JSON file shaped like
// GitHub's "latest release" response instead of GitHub.
import { app, dialog, shell } from "electron";
import { execFile } from "node:child_process";
import { createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const run = (cmd, args) => new Promise((resolve, reject) =>
  execFile(cmd, args, { maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => (err ? reject(new Error(stderr || err.message)) : resolve(stdout))));

// Delete a folder. Electron's fs treats .asar files as folders and can't remove them,
// and an app bundle is full of them, so this goes through the system's rm.
const remove = (p) => run("/bin/rm", ["-rf", p]).catch(() => {});

const newer = (a, b) => {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};

// The running app bundle, e.g. /Applications/Ledger.app (null when run with `npm run app`)
function bundlePath() {
  const p = path.resolve(process.execPath, "..", "..", "..");
  return app.isPackaged && p.endsWith(".app") ? p : null;
}

async function latestRelease(repo) {
  const url = process.env.LEDGER_UPDATE_FEED || `https://api.github.com/repos/${repo}/releases/latest`;
  const r = await fetch(url, { headers: { Accept: "application/vnd.github+json" } });
  if (!r.ok) throw new Error(`Update check failed (${r.status})`);
  const rel = await r.json();
  const version = String(rel.tag_name || "").replace(/^v/, "");
  const zip = (rel.assets || []).find((a) => /\.zip$/i.test(a.name) && /universal|mac/i.test(a.name)) || (rel.assets || []).find((a) => /\.zip$/i.test(a.name));
  return { version, page: rel.html_url, zip: zip ? { url: zip.browser_download_url, size: zip.size || 0, name: zip.name } : null };
}

// Left over from the last update: the old copy (kept until the new one started) and the download
export async function cleanUpAfterUpdate() {
  const b = bundlePath();
  if (b) await remove(path.join(path.dirname(b), `.${path.basename(b, ".app")}-previous.app`));
  const tmp = await fs.readdir(os.tmpdir()).catch(() => []);
  for (const d of tmp.filter((n) => n.startsWith("ledger-update-"))) await remove(path.join(os.tmpdir(), d));
}

async function install(rel, win) {
  const bundle = bundlePath();
  if (!bundle) throw new Error("Updates install from the packaged app only");
  const parent = path.dirname(bundle);
  await fs.access(parent, fs.constants.W_OK); // a non-admin account can't replace apps in /Applications
  const work = await fs.mkdtemp(path.join(os.tmpdir(), "ledger-update-"));

  // Download, with progress on the Dock icon
  const res = await fetch(rel.zip.url);
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`);
  const total = Number(res.headers.get("content-length")) || rel.zip.size || 0;
  let got = 0;
  const body = Readable.fromWeb(res.body);
  body.on("data", (c) => { got += c.length; if (total) win?.setProgressBar(Math.min(1, got / total)); });
  const zipFile = path.join(work, "update.zip");
  await pipeline(body, createWriteStream(zipFile));
  win?.setProgressBar(2); // indeterminate while unpacking

  // Unpack (ditto keeps the app's symlinks and signature intact) and check it
  const out = path.join(work, "unpacked");
  await run("/usr/bin/ditto", ["-x", "-k", zipFile, out]);
  const name = (await fs.readdir(out)).find((n) => n.endsWith(".app"));
  if (!name) throw new Error("The download doesn't contain the app");
  const fresh = path.join(out, name);
  const plist = (k) => run("/usr/bin/plutil", ["-extract", k, "raw", path.join(fresh, "Contents", "Info.plist")]).then((s) => s.trim());
  if ((await plist("CFBundleIdentifier")) !== (await run("/usr/bin/plutil", ["-extract", "CFBundleIdentifier", "raw", path.join(bundle, "Contents", "Info.plist")])).trim())
    throw new Error("The download is a different app");
  const v = await plist("CFBundleShortVersionString");
  if (v !== rel.version) throw new Error(`The download is version ${v}, expected ${rel.version}`);
  await run("/usr/bin/codesign", ["--verify", "--deep", "--strict", fresh]);

  // Swap: keep the old copy next to it until the new one has started
  const previous = path.join(parent, `.${path.basename(bundle, ".app")}-previous.app`);
  await remove(previous);
  await fs.rename(bundle, previous);
  try {
    await fs.rename(fresh, bundle).catch(async (e) => {
      if (e.code !== "EXDEV") throw e;
      await run("/usr/bin/ditto", [fresh, bundle]); // different volume
    });
  } catch (e) {
    await remove(bundle);
    await fs.rename(previous, bundle);
    throw e;
  }
  win?.setProgressBar(-1);
}

// quiet: the automatic check at launch (says nothing unless there's an update)
export async function checkForUpdate({ repo, win, quiet = true }) {
  if (!repo && !process.env.LEDGER_UPDATE_FEED) return;
  let rel;
  try { rel = await latestRelease(repo); }
  catch (e) { if (!quiet) dialog.showMessageBox(win, { message: "Couldn't check for updates", detail: e.message }); return; }
  const current = app.getVersion();
  if (!rel.version || !newer(rel.version, current)) {
    if (!quiet) dialog.showMessageBox(win, { message: "Ledger is up to date", detail: `You have the latest version, ${current}.` });
    return;
  }
  const canInstall = !!(rel.zip && bundlePath());
  const { response } = await dialog.showMessageBox(win, {
    message: `Ledger ${rel.version} is available`,
    detail: canInstall
      ? `You have ${current}. Ledger can update itself and restart. Your data stays where it is.`
      : `You have ${current}. Download the new version, then drag it into Applications to replace this one. Your data stays where it is.`,
    buttons: canInstall ? ["Update now", "Later", "What's new"] : ["Download", "Later"], defaultId: 0, cancelId: 1,
  });
  if (!canInstall) { if (response === 0) shell.openExternal(rel.page); return; }
  if (response === 2) { shell.openExternal(rel.page); return; }
  if (response !== 0) return;
  try {
    await install(rel, win);
    app.relaunch(); // starts the new copy once this one has quit
    app.exit(0);
  } catch (e) {
    win?.setProgressBar(-1);
    const { response: r } = await dialog.showMessageBox(win, {
      type: "warning", message: "Ledger couldn't update itself", detail: `${e.message}\n\nYou can download the new version and drag it into Applications instead. Your data stays where it is.`,
      buttons: ["Download", "Cancel"], defaultId: 0, cancelId: 1,
    });
    if (r === 0) shell.openExternal(rel.page);
  }
}

