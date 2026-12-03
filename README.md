# Ledger

A personal finance dashboard for your investments and your spending. Ledger tracks what your portfolio is worth, how it's doing against the S&P 500, your net worth, and where your money goes each month, with live prices from Yahoo Finance. Connect your bank and brokerage through your own Plaid account, or import statement files. Everything runs on your own computer, and your data never leaves it.

- **Overview:** total value with a plain-language summary of the day, value over time (or versus the same purchases in the S&P 500), what's moving today, allocation, concentration, net worth grouped into investments, cash and cards, and this month's cash flow compared with any earlier month or average.
- **Holdings:** every position with weight, today's move and returns over any period; group by account or sector.
- **Expenses:** step through your spending week by week or month by month, optionally leaving out categories like rent. Hover any chart, category or merchant to preview it, and click to drill into the charges behind it. Plus every transaction with a review queue and learned rules, and trends including recurring charges.
- **Analysis:** value history with editable purchase dates, sector mix, best and worst performers.
- **Research:** market indices, sectors, movers, trending tickers and news.

Press ⌘K to jump to any holding or action. The eye icon hides dollar amounts when you're sharing your screen.

## Install (Mac)

Download the `.dmg` from the [latest release](../../releases/latest), drag Ledger into Applications and open it. Ledger isn't signed with a paid Apple certificate yet, so the first time you open it macOS asks you to confirm in **System Settings → Privacy & Security → Open Anyway**. [Step-by-step install guide](docs/install-mac.md).

The first time it opens, Ledger walks you through setup: connecting your bank (optional), AI (optional), and adding your first data.

## Your data and privacy

- **Stays on your computer.** The app keeps everything in `~/Library/Application Support/Ledger/data`. There's no Ledger account or Ledger server. **File → Show Data Folder** opens it, and **File → Export Backup…** zips it.
- **Bank sign-in goes to Plaid, not Ledger.** You use your own Plaid account; your bank password goes only to Plaid and your bank. Plaid's access tokens are kept in your data folder.
- **Keys stay in the app.** Plaid and Anthropic keys, and Plaid's access tokens, are kept in your data folder, readable only by your Mac user account. They're never sent to the page or anywhere but Plaid and Anthropic.
- **What leaves your computer:** ticker symbols to Yahoo Finance for prices; requests to Plaid for your own accounts; and, only if you turn on AI, the questions you ask (with the spending they're about) to Anthropic using your key.
- **Locked to this Mac.** Ledger's built-in server only listens on your own computer and only answers the Ledger window.

## Using Ledger

### Importing holdings

Download your positions from your brokerage as a CSV and drop it into **Import CSV**. Any positions CSV with a symbol column (`Symbol`/`Ticker`), a quantity column (`Quantity`/`Shares`) and a cost column works; the cost can be per share (`Average Cost`, `Unit cost`) or a total (`Cost Basis`). Merrill exports are recognized exactly. If a ticker appears more than once, the rows are combined at a weighted average cost.

Each import **adds new positions and updates shares and cost for existing ones** in that account, with a preview before anything changes. It never removes holdings: positions missing from the file are kept, and removing them is done by hand. Holdings in other accounts aren't touched. Account numbers are shortened to their last 4 digits. You can also add, edit and remove holdings by hand.

### Importing bank and card statements

Use **Import statements** on the Expenses tab (or the ⋯ menu). Any CSV with Date, Description and Amount columns (or separate Debit and Credit columns) works; Bank of America checking and credit card exports are recognized exactly. Card payments and transfers between your own accounts are left out, and importing the same file twice adds nothing. CSVs saved into the `inbox` folder inside your data folder import the next time you open Ledger.

Each charge is categorized by your own rules first, then built-in patterns. Anything unmatched waits in **Needs a category** at the top of Transactions. When you change a category, Ledger offers to make it a rule for that merchant. A checking statement's running balance also updates your cash balance in Net worth.

### Automatic bank and brokerage sync (Plaid)

Ledger can pull your card and checking transactions, balances and brokerage holdings through [Plaid](https://plaid.com), using your own Plaid account (the free plan covers up to 10 bank connections). Setup, or **Settings → Connections & keys**, walks you through creating the account and pasting in your keys. Plaid has to approve production access first, and a few large banks need an extra approval that can take some days. In the meantime, choose **Sandbox** to try it with Plaid's test bank.

Then open **Connected accounts** (⋯ menu, ⌘K, or **Bank sync** on the Expenses tab):

- **Connect bank or card:** one sign-in usually brings in all your checking accounts and cards at that bank. New transactions go through the same categorizing, transfer and card-payment rules as a CSV import, and days you already imported from a CSV aren't imported again. Pending charges appear once they post. Balances show up in Net worth (cards count as debt), refresh every hour, and the **Balances** button on Net worth fetches the latest. Plaid's copy can trail your bank by a few hours.
- **Tagging help from Plaid:** synced charges carry Plaid's category, merchant name and logo. Plaid's category is used only when nothing else matches, and applies automatically only when Plaid rates its confidence high; otherwise it shows up as a suggestion in **Needs a category**.
- **Connect brokerage:** holdings update shares and cost in the account with the same last 4 digits, like a positions import. Positions you've sold are kept until you remove them. If your bank also lists the brokerage account as cash, Ledger leaves that balance out so it isn't counted twice.

Ledger syncs every 6 hours while it's open, and when you click **Sync now**. If your bank asks you to sign in again, the dialog shows **Sign in again**. **Disconnect** revokes a connection.

### AI (optional)

Paste an Anthropic API key in setup or **Settings → Connections & keys** to ask questions about your spending and get category suggestions for new merchants.

### Purchase dates

The performance charts need to know when you bought each position. You can enter exact dates on the Analysis page (Edit purchase dates). Where there isn't one, Ledger estimates it as the day the price was closest to your average cost. Set **Settings → Earliest purchase date** to when you started investing so estimates never land before then.

### Weekly report

`node scripts/weekly-report.mjs` builds a summary of the last 7 days (ending yesterday) into `data/reports/`: an email-safe `email.html`, a full `report-<date>.html` with dropdowns and charts (no scripts, so it opens anywhere), and `summary.json`. It covers spending against prior weeks, your 8-week average and your budgets, the month so far, every holding's week against the S&P 500, net worth, and news for the biggest movers. Options: `--end YYYY-MM-DD` for another week, `--out DIR`, and `--sync` to have a running Ledger sync your banks first. An optional `data/reports/notes.json` (`{"TICKER": "why it moved"}`) adds notes to the movers. Portfolio history uses today's share counts, so earlier weeks are estimates. Only ticker symbols leave your computer (for prices and news).

## Developing Ledger

You need [Node.js](https://nodejs.org) 20.19 or newer.

```bash
git clone <this repo> ledger
cd ledger
npm install
npm run dev
```

`npm run dev` runs the Vite dev server at http://localhost:5174 with hot reload, and the API server on port 3001, which restarts when its code changes. `npm start` builds the UI and serves everything from http://localhost:3001.

When run from the project, data lives in `./data` (git-ignored; see `data/holdings.example.json` for the holdings format). Set `LEDGER_DATA_DIR` to use another folder. Keys can be entered in the app, or put in a `.env` file in the project folder (`PLAID_CLIENT_ID`, `PLAID_SECRET`, `PLAID_ENV`, `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`); keys saved in the app take precedence. The server listens on 127.0.0.1 only; set `HOST=0.0.0.0` to reach it from other devices.

### The desktop app

| Command | What it does |
| --- | --- |
| `npm run app` | Builds the UI and opens it in the desktop app (data in `~/Library/Application Support/Ledger`; set `LEDGER_USER_DIR` to use a throwaway folder) |
| `npm run app:build` | Builds `release/Ledger-<version>-universal.dmg` (to install) and `.zip` (what the in-app updater downloads) |

The app (`electron/main.js`) starts the same server inside the app on 127.0.0.1, protected by a random per-launch token the window holds as a cookie. Keys can be encrypted with the macOS keychain (`LEDGER_KEYCHAIN=1`); that's off by default because unsigned builds would trigger a Keychain prompt after every update. **File → Import Data Folder…** copies a `data` folder from a project checkout into the app.

### Releasing

Bump the version and push the tag; GitHub Actions builds the `.dmg` and `.zip` and attaches them to a release:

```bash
npm version 0.2.0
git push --follow-tags
```

The app checks GitHub for newer releases when it opens (and from **Ledger → Check for Updates…**). **Update now** downloads the release's `.zip`, checks it (same app, the right version, a valid signature), swaps it in for the running copy and restarts (`electron/updater.js`). Because the app downloads the file itself, macOS doesn't ask to approve it again. A release therefore needs both the `.dmg` and the `.zip`. Set `LEDGER_UPDATE_FEED` to a JSON file shaped like GitHub's latest-release response to test updates locally. Signing with an Apple Developer ID (so macOS doesn't ask to confirm) only needs `CSC_LINK` and `CSC_KEY_PASSWORD` secrets and the `identity` line removed from `electron-builder.yml`.

### Code map

| Path | What's there |
| --- | --- |
| `electron/` | Desktop app: window, menus, backups, update check |
| `server/index.js` | Express API: quotes, history, market data, holdings and data stores |
| `server/config.js`, `server/plaid.js` | Keys and setup state; Plaid sync |
| `src/app/` | App shell and theme, setup wizard, Overview (net worth, cash flow), Holdings, the holding panel, ⌘K bar and portfolio state (`usePortfolio.js`) |
| `src/app/expenses/` | Expenses tab: Spending, Transactions, Trends, the drill-down pop-up, import and AI question box; data hook `useExpenses.js` |
| `src/lib/expenses/` | Categorization engine, statement parsers, spending calculations, Money Quest import |
| `src/components/` | Shared pieces: Analysis view, value and price charts, add/edit and import dialogs |
| `src/components/market/` | Research tab |

`npm run lint` runs ESLint. `node scripts/import-money-quest.mjs backup.json` brings data over from Money Quest.

## License

MIT
