# Installing Ledger on a Mac

Ledger works on any Mac with an Apple chip or an Intel chip, running macOS 12 or newer.

## 1. Download

Open the [latest release](../../../releases/latest) and download the `Ledger-…-universal.dmg` file.

## 2. Install

Double-click the downloaded `.dmg`, then drag **Ledger** into the **Applications** folder. You can eject the disk image afterwards.

## 3. Open it the first time

Ledger isn't signed with a paid Apple developer certificate yet, so macOS asks you to confirm the first time you open it. This only happens once.

1. Open **Ledger** from Applications. macOS says it can't verify the developer. Click **Done** (or **Cancel**).
2. Open **System Settings → Privacy & Security** and scroll down to **Security**. You'll see *"Ledger" was blocked to protect your Mac*. Click **Open Anyway**.
3. Confirm with **Open Anyway** again and enter your Mac password if asked.

On older versions of macOS (before macOS 15) you can also right-click **Ledger** in Applications, choose **Open**, and then click **Open**.

## 4. Set up

Ledger walks you through setup the first time it opens. You can skip any step and come back to it under **Ledger → Settings…**:

- **Connect your bank (optional).** You make your own free Plaid account so Ledger can sync transactions and balances. The setup screen explains each step. Plaid's approval can take a few days for some banks. Until then, choose **Sandbox** to try Ledger with Plaid's test bank, or import statement files instead.
- **AI (optional).** Paste an Anthropic API key to ask questions about your spending.
- **Add data.** Connect a bank, import a statement CSV from your bank's website, or import a positions CSV from your brokerage.

## Where your data lives

Everything stays on your Mac, in `~/Library/Application Support/Ledger/data`. **File → Show Data Folder** opens it, and **File → Export Backup…** saves a zip you can keep somewhere safe. Your Plaid and Anthropic keys and your bank connections are kept in that folder, readable only by your Mac user account. Anyone who can sign in as you on this Mac could read them, the same as your other files, so use a Mac login password and FileVault.

## Updating

When a new version is out, Ledger tells you when you open it (or choose **Ledger → Check for Updates…**). Click **Update now**: Ledger downloads the new version, swaps it in and restarts, usually within a minute. You don't need to approve it in Privacy & Security again. Your data isn't touched.

If Ledger can't update itself (for example on a Mac account without admin rights, which can't change apps in Applications), it offers the download page instead: download the new `.dmg` and drag Ledger into Applications, replacing the old one.

Versions before 0.7 can't update themselves yet: update to 0.7 once by downloading it, and Ledger takes care of updates after that.

## Removing Ledger

Drag Ledger from Applications to the Trash. To also delete your data, delete `~/Library/Application Support/Ledger`. To stop Ledger's access to your banks, open **Connected accounts** and click **Disconnect** on each bank first, or remove the connections in your Plaid dashboard.
