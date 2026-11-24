# Ledger

A personal stock portfolio dashboard. Import your positions from your brokerage, and Ledger tracks value, gains, sector mix and performance with live prices from Yahoo Finance. Everything runs on your own computer, and your holdings never leave it.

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

## Where your data lives

Holdings are saved in `data/holdings.json`, one line per holding:

```json
{"id":"…","ticker":"VOO","shares":10,"costBasis":450,"name":"Vanguard S&P 500 ETF","sector":"ETF","account":"Example Brokerage"}
```

`data/` is git-ignored, so personal holdings are never committed (see `data/holdings.example.json` for the format). You can edit the file directly and reload the page; changes made in the dashboard are written back to it. If the file changes on disk while a browser tab is open, that tab stops saving and asks you to reload, so it can't overwrite the newer file. Prices aren't stored in the file; they're fetched live.

## Development

```bash
npm run dev
```

This runs the Vite dev server at http://localhost:5174 with hot reload, and the API server on port 3001, which restarts automatically when its code changes.

| Path | What's there |
| --- | --- |
| `server/index.js` | Express API: quotes, history, market data, holdings file |
| `src/App.jsx` | App shell, state, header and summary |
| `src/components/` | Holdings table, detail panel, analytics, modals |
| `src/components/market/` | Research tab |
| `src/lib/` | API calls, formatting, storage, CSV import |

`npm run lint` runs ESLint.
