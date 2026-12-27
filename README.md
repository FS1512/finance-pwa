# Personal Finance Dashboard & Instant Q&A Agent (PWA)

A private, **offline-first** finance dashboard for one person across a laptop and a phone.
**₹0 forever:** no server, no database bill, no API keys, no subscriptions. Your data lives in your browser (IndexedDB) and only leaves the device if *you* export or sync it, always encrypted.

**Stack:** Vite · React · TypeScript · Tailwind CSS · Recharts · pdfjs-dist (client-side PDF parsing) · Dexie.js (IndexedDB) · Web Crypto API.

## Features

| Area | What you get |
|---|---|
| Dashboard | KPI strip (net worth, income, spend, savings rate, cash, investments, EPF/PF, card debt, emergency runway); income-vs-expense trend; category donut + ranked table; burn-rate projection vs budget; net-worth & asset-mix stacked area; subscription creep; top merchants |
| Accounts | Bank, UPI wallet, cash, credit cards (limit, utilisation %, statement day, due-date reminder) |
| Ledger | Fast add/edit/delete, mobile quick-add button, split transactions, payment modes, tags, merchant normalisation, **editable keyword/regex auto-categorisation rules**, bulk edit, CSV export |
| Transfers & refunds | Own-account transfers (bank → card bill, bank → wallet) are tagged `isTransfer` and **excluded from income/expense by default** (toggle in Settings). Refunds / cashbacks *reduce* category spend instead of counting as income |
| Investments | ETFs / stocks / mutual funds with purchase lots, manual current price, unrealised P&L, return %, **XIRR**; **EPFO / PF ledger** (employee + employer + pension + interest, running corpus, FY summary) |
| Planning | Category budgets with progress, tax-saving buckets (80C / 80D / NPS / custom caps, Indian FY), savings goals with "needs ₹X / month" |
| Import | CSV importer (column mapper, 10-row preview, per-bank presets, duplicate detection) and a **client-side PDF statement parser** with a review-and-fix table (password-protected PDFs supported). Nothing is uploaded |
| Assistant | `Ctrl+K` / `Cmd+K` (or the **Ask** button) opens an offline Q&A drawer, see below |
| Sync | Encrypted file backup + merge (default) and optional private GitHub Gist sync (ciphertext only) |
| PWA | Installable on Android, iOS and Windows/macOS/Linux; service worker precaches the whole app so it works offline |
| Themes | Dark, light, high-contrast, or follow the device; Indian (₹12,34,567.89) or international number format |

### Exact money maths
Every amount is stored as an **integer number of paise**. Amounts are parsed from text (never through floats), so totals can never drift. Dates are `DD/MM/YYYY` in the UI; `DD-MM-YY`, `DD-Mon-YYYY` and ISO are accepted on import. The financial year is Indian **April → March** (`FY 2025-26`), and `Q1 = Apr–Jun … Q4 = Jan–Mar`.

### The "Simple Answers" assistant (no API keys, no cost)
Deterministic: tokenizer → intent classifier → entity extractor (categories, merchants with typo tolerance, payment modes, accounts, relative date ranges) → exact figures from your IndexedDB data, with a date window and a clickable transaction drill-down.

Examples it understands:

* *How much did I spend on Zomato / food / UPI last month?*
* *Compare my groceries in November vs December*
* *How much dining budget is left?* · *Safe daily spend for rest of month?*
* *Top 5 merchants this year* · *Which subscriptions renewed in the last 60 days?* · *Any duplicate or unusually high charges?*
* *When is my next credit card due?* · *How many months does my cash cover?* · *Total EPFO balance and FY contribution?*
* *Add 240 UPI lunch today* → shows a confirmation card; **it never saves silently**.
* Also: net worth, savings rate, portfolio, goals, tax buckets. Periods: *today, yesterday, this/last week, this/last month, last 90 days, Q3, FY 2025-26, November, "November vs December"*, etc.

An **optional external-LLM hook** exists in *Settings* (collapsed, **off by default**, with a privacy warning). It is never used unless you enable it *and* press the button on an unanswered question; it sends only a monthly summary, never individual transactions.

## Quick start (Windows 11 + PowerShell)

Prerequisites: [Node.js 20+](https://nodejs.org) and [Git](https://git-scm.com).

```powershell
# 1. Unzip finance-pwa.zip, then open the folder in VS Code (or: cd into it)
cd finance-pwa
code .

# 2. Install, test, build
npm install
npm test          # 37 unit tests
npm run build     # type-checks, then builds to dist/

# 3. (optional) run it locally
npm run dev       # development server, hot reload
# or
npm run preview   # serves the production build (service worker active) on http://localhost:4173
```

### Push to your own GitHub repo and deploy free on GitHub Pages

```powershell
# create an empty repo on github.com first (e.g. "finance"), then:
git init -b main
git add .
git commit -m "Initial commit"
git remote add origin https://github.com/<your-username>/finance.git
git push -u origin main
```

Then on GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
The included workflow `.github/workflows/deploy.yml` builds and deploys on every push to `main` (or run it by hand from the **Actions** tab). Your app will be at `https://<your-username>.github.io/finance/`.

> **Public vs private repo.** GitHub Pages on a *private* repo needs a paid plan. That is fine here: the repository contains **only code, no personal data**; your finances live in each device's browser. If you prefer a private repo at ₹0, use Cloudflare Pages instead (below).

### Alternative: Cloudflare Pages (free, works with private repos)
Cloudflare dashboard → **Workers & Pages → Create → Pages → Connect to Git** → pick the repo →
Build command `npm run build` · Build output directory `dist`.
`vite.config.ts` uses a relative base (`./`), so assets resolve correctly on both hosts.

### Install on your phone
* **Android (Chrome):** open the site → ⋮ → *Install app*.
* **iPhone / iPad (Safari):** open the site → Share → *Add to Home Screen*.
* **Laptop (Chrome / Edge):** install icon in the address bar → *Install*.

After the first load the app works with no internet.

## Using it on two devices (sync)

Each device has its own local database until you sync. Both methods encrypt on-device with **AES-256-GCM**, key derived from your passphrase with **PBKDF2-SHA256 (250,000 iterations)**.

1. **Encrypted file backup & merge (default, offline).** *Settings → Export encrypted backup* → move the `.json.enc` file to the other device → *Import & merge backup*. Merging is last-writer-wins by `updatedAt`, and transactions are de-duplicated by a deterministic hash of `date + amount_paise + normalized_merchant + account_id + ref_no`, so syncing never creates duplicates. Deletions sync too.
2. **Optional private GitHub Gist sync.** Create a GitHub *personal access token (classic)* with **only the `gist` scope**, paste it in *Settings*, press **Create private gist** (or paste an existing Gist ID). **Push sync** first pulls and merges, then uploads the merged encrypted snapshot; **Pull & merge** downloads, decrypts and merges. GitHub only ever sees ciphertext. The token is kept in this browser's local storage only.

Use the **same passphrase on every device**. It is never stored; if you forget it, the backup cannot be recovered.

## Importing statements

* **CSV:** *Import → CSV* → choose the account → pick the file → check the auto-detected columns → *Review* → fix categories / transfers → *Import*. Save the mapping as a per-bank preset for next time. Re-importing the same file is safe (duplicates are skipped).
* **PDF:** *Import → PDF*. Text is extracted in your browser. Parsing is heuristic (bank layouts differ), so you always get a **review table** before anything is saved. If a PDF has an unusual layout, download the bank's CSV/Excel export instead.

## Project layout

```
src/lib/        money, dates (Indian FY), hash, merchants & rules, db (Dexie), crypto, merge, sync,
                csv, statement (PDF text parser), pdf, importer, metrics, sample data
src/agent/      offline Q&A agent (text, dateRange, entities, answer) + __tests__/ (37 tests)
src/pages/      Dashboard, Transactions, Accounts, Investments, Planning, Import, Settings
src/components/ UI kit, charts, transaction form, assistant drawer
public/         manifest.webmanifest, sw.js (offline-first), icons
scripts/        make-icons.mjs  (npm run icons)
.github/workflows/deploy.yml
```

## Known limits (honest notes)

* Prices for stocks/ETFs/funds are **typed in by you**, so nothing is fetched online.
* PDF/CSV parsing handles common Indian layouts; unusual formats may need column mapping or fixes in the review table.
* "Safe daily spend" and "emergency runway" use your own budgets and the last three full months of essentials (rent, groceries, bills, EMIs, insurance, health, transport, fuel, education).
* Tax caps are fully editable; check the current limits for your tax regime. This app is a tracker, not tax advice.
* Browser storage can be cleared by the browser/OS if you wipe site data, so **export an encrypted backup regularly**.
