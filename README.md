# Ledger

A personal finance dashboard for your investments and your spending. Import positions from your brokerage and statements from your bank and cards; Ledger tracks value, performance against the S&P 500, net worth, spending and recurring bills, with live prices from Yahoo Finance. Everything runs on your own computer, and your data never leaves it.

- **Overview:** total value with a plain-language summary of the day, value over time (or versus the same purchases in the S&P 500), what's moving today, allocation and concentration.
- **Holdings:** every position with weight, today's move and returns over any period; group by account or sector.
- **Expenses:** step through your spending week by week or month by month, optionally leaving out categories like rent. Hover any chart, category or merchant to preview it, and click to drill into the charges behind it. Plus every transaction with a review queue and learned rules, and trends including recurring charges.
- **Analysis:** value history with editable purchase dates, sector mix, best and worst performers.
- **Research:** market indices, sectors, movers, trending tickers and news.

Press ⌘K (Ctrl+K on Windows) to jump to any holding or action. The eye icon hides dollar amounts when you're sharing your screen.

## Getting started

You need [Node.js](https://nodejs.org) 20.19 or newer.

```bash
git clone <this repo> ledger
cd ledger
npm install
npm start
```

Open http://localhost:3001 and click **Import CSV**.

## Importing holdings

Export your positions from your brokerage as a CSV and drop it into **Import CSV**.

- **Merrill:** export from the Positions page. The file works as-is.
- **Other brokers:** any positions CSV with a header row containing a symbol column (`Symbol`/`Ticker`), a quantity column (`Quantity`/`Shares`) and a cost column works. The cost column can be per share (`Average Cost`, `Unit cost`) or a total (`Cost Basis`). If a ticker appears more than once, the rows are combined at a weighted average cost.

Each import **adds new positions and updates shares and cost for existing ones** in that account, with a preview before anything changes. It never removes holdings: positions missing from the file are kept, and removing them is done by hand in the dashboard. Holdings in other accounts aren't touched. Account numbers are shortened to their last 4 digits.

You can also add, edit and remove holdings by hand in the dashboard.

## Importing bank and card statements

Use **Import statements** on the Expenses tab (or the ⋯ menu). Bank of America checking and credit card CSV exports work as-is; for other banks, any CSV with Date, Description and Amount columns (or separate Debit and Credit columns) works. Card payments and transfers between your own accounts are left out, and importing the same file twice adds nothing. You can also save CSVs into `data/inbox/`: they import the next time you open Ledger and move to `data/inbox/imported/`.

Each charge is categorized by your own rules first, then built-in patterns. Anything unmatched waits in **Needs a category** at the top of Transactions. When you change a category, Ledger offers to make it a rule for that merchant. A checking statement's running balance also updates your cash balance in Net worth.

### Moving over from Money Quest

`node scripts/import-money-quest.mjs path/to/money-quest-backup.json` brings over your transactions, corrections, rules, merchant names, accounts and net worth history.

## Optional: AI

To ask questions about your spending and get category suggestions, create a file named `.env` in the project folder with:

```
ANTHROPIC_API_KEY=your-key
```

Restart the app. The key stays on the server and is never sent to the browser or committed (`.env` is git-ignored). Set `ANTHROPIC_MODEL` to use a different model.

## Purchase dates

The performance charts need to know when you bought each position. You can enter exact dates on the Analysis page (Edit purchase dates). Where there isn't one, Ledger estimates it as the day the price was closest to your average cost. Set **Settings → Earliest purchase date** to when you started investing so estimates never land before then.

## Where your data lives

Holdings are saved in `data/holdings.json`, one line per holding:

```json
{"id":"…","ticker":"VOO","shares":10,"costBasis":450,"name":"Vanguard S&P 500 ETF","sector":"ETF","account":"Example Brokerage"}
```

Settings live in `data/settings.json`, expense data in `data/expenses/` and net worth accounts in `data/accounts.json`. `data/` is git-ignored, so personal holdings are never committed (see `data/holdings.example.json` for the format). You can edit the file directly and reload the page; changes made in the dashboard are written back to it. If the file changes on disk while a browser tab is open, that tab stops saving and asks you to reload, so it can't overwrite the newer file. Prices aren't stored in the file; they're fetched live.

## Development

```bash
npm run dev
```

This runs the Vite dev server at http://localhost:5174 with hot reload, and the API server on port 3001, which restarts automatically when its code changes.

| Path | What's there |
| --- | --- |
| `server/index.js` | Express API: quotes, history, market data, holdings file |
| `src/app/` | App shell and theme (`App.jsx`, `theme.css`), Overview (with net worth), Holdings, the holding panel, ⌘K bar and portfolio state (`usePortfolio.js`) |
| `src/app/expenses/` | Expenses tab: Spending (week/month explorer), Transactions, Trends, the drill-down pop-up (`Inspector.jsx`), import and AI question box; data hook `useExpenses.js` |
| `src/lib/expenses/` | Categorization engine, statement parsers, spending calculations, Money Quest import |
| `src/components/` | Shared pieces: Analysis view, value and price charts, add/edit and import dialogs |
| `src/components/market/` | Research tab |
| `src/lib/` | API calls, formatting, storage, CSV import |

`npm run lint` runs ESLint.
