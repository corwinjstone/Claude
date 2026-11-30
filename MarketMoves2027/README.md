# Market Moves 2027

A static dashboard of institutional buying and selling, built from the fastest
public disclosures. A scheduled GitHub Action runs `fetch.mjs`, which merges new
events into `data.json`, and publishes the page to GitHub Pages at `/marketmoves2027/`.

| Source | Delay | Names the fund? | Where it comes from | Status |
|---|---|---|---|---|
| Active ETF trades | Same day, after close | Yes | ARK daily holdings CSVs, diffed day over day | Works out of the box |
| Form 4 (insiders, 10% owners) | 2 business days | Yes | SEC EDGAR current-filings feed + each filing's XML | Needs `SEC_USER_AGENT` |
| Schedule 13D / 13G | 5 to 10 days | Yes | SEC EDGAR current-filings feed | Needs `SEC_USER_AGENT` |
| Off-exchange volume spikes | Next morning | No (totals only) | FINRA daily short-sale volume files | Works out of the box |
| 13F fund holdings | Quarterly, up to 45 days | Yes (funds with $100M+) | SEC Form 13F data sets | Needs `SEC_USER_AGENT` |
| Dark pool prints and options flow (optional) | Minutes | No | Unusual Whales API (paid) | Needs `UW_API_TOKEN` |

## Setup

In the GitHub repo, under Settings > Secrets and variables > Actions:

1. **Variable `SEC_USER_AGENT`** (required for both SEC sources): a name and
   contact email, e.g. `Jane Doe jane@example.com`. The SEC rejects automated
   requests that do not declare one.
2. **Secret `UW_API_TOKEN`** (optional): an Unusual Whales API key, to turn on
   dark-pool prints and options flow alerts of $1M+ premium.

The workflow (`.github/workflows/deploy-marketmoves2027.yml`) runs every 15 minutes
on weekdays once it is on `main`, and can be started by hand from the Actions tab.

## Run locally

```sh
SEC_USER_AGENT="Your Name you@example.com" npm run fetch   # writes site/data.json
npm run serve                                              # http://localhost:8080
npm test
```

## How to read it

- **ETF trades** are inferred by comparing today's holdings file with the last
  one. Investor creations and redemptions scale every position by the same
  ratio, so the median ratio is treated as fund flow and only moves that depart
  from it by more than 0.5% are reported as trades. Dollar values use the
  closing price implied by the holdings file.
- **Form 4** rows are open-market purchases (code P) and sales (code S) only.
  Grants, option exercises and tax withholding are dropped. Filings from 10%
  owners are always kept; others need $100k+ (`FORM4_MIN_VALUE`).
- **13D / 13G** rows show who filed on which company. Stake size is read from
  the filing's structured data when present and is blank otherwise.
- Until real events exist the page shows clearly labelled sample rows.

## Coverage, watchlist and sectors

Form 4 filings arrive three ways, deduplicated by accession number:

1. **Live feed**: the newest filings since the previous run.
2. **Watchlist**: the Magnificent 7 (AAPL, MSFT, GOOGL/GOOG, AMZN, META,
   NVDA, TSLA) and large chipmakers (AVGO, AMD, INTC, QCOM, MU, TXN, ADI,
   MRVL, AMAT, LRCX, KLAC, NXPI, MCHP, ON, MPWR, TER, SMCI). Their insider
   filings for the last 45 days are read from each company's SEC filing
   history, so they are never missed. They always have price files for the
   drawer, with or without events. Edit `WATCHLIST` in `lib/sec.mjs`.
3. **Daily-index backfill**: the SEC's nightly list of every filing, worked
   through newest day first (`FORM4_BACKFILL_DAYS`, default 14), 300 filings
   per run. This fills the first two weeks and any gap from missed runs. The
   Form 4 card on the dashboard shows progress.

Sectors come from each company's SEC industry code (SIC), grouped into broad
sectors with **Semiconductors** split out of technology. A few chip-equipment
makers with machinery codes are named explicitly. The page's **Group** filter
picks the Magnificent 7; **Sector** lists the sectors on the tape with counts.

Fetcher bookkeeping (filings already read, ETF snapshots, backfill progress,
industry codes) is kept in `state.json` on the data branch, not in the
published `data.json`.

## 13F fund holdings and pre-planned sales

**13F.** Every manager with $100M or more in US stocks reports its holdings
each quarter, within 45 days of quarter end. When the SEC publishes a new
quarterly data set (checked twice a day; about 100 MB, read as a stream), the
run compares it with the previous quarter for every tracked stock:

- **Tape:** the biggest fund buyers and sellers per stock, as 13F rows (new
  position, added, trimmed, exited), $25M or more, five each way per stock
  (`F13_MIN_VALUE`, `F13_PER_SIDE`). Fund names open filer profiles.
- **Stock drawer:** a "Funds (13F)" section with how many managers hold the
  stock, how many added or cut, and the 10 largest holders with their change.

13F has no tickers, so issuer names are matched to the SEC company list, and a
match is kept only if its value per share is within 3 times the stock's price.
Share classes with one company name (Alphabet A and C) are combined.

**Pre-planned sales.** Form 4 filings flag trades made under a Rule 10b5-1
trading plan, set up months ahead. These rows are tagged "Planned (10b5-1)",
the summary explains it, and the signal score counts their negative points
half. Insider quarters loaded before this change are read again so older rows
get the tag too.

## Buy/sell signal and AI analysis

Selecting a tape row shows two things at the top of the summary column.

**Signal score** (always on, free). `site/signal.js` scores every row from
-100 (sell) to +100 (buy) in the browser and lists the factors with their
points: purchase versus sale, the filer's role, size, change in their holding,
other insiders trading the same way within 30 days, a new 13D, where the price
sits now, and so on. The weights are heuristics, documented in the file.

**AI analysis** (optional, paid). With a `MONEYMOVES2027_API_KEY` repository
secret, each run asks Claude for a short structured analysis of the newest
significant rows that don't have one: insider trades of $1M or more and all
insider purchases, activist 13Ds, ETF trades of $1M or more, and volume spikes
of 5x or more. The model sees only this dashboard's facts for the event (the
filing, the signal score, other disclosures on the stock, price trend and
financials); it has no news access. Results are stored in `analysis.json` on
the data branch and shown with stance, confidence, points for and against, and
what to check.

| Setting | Where | Default |
|---|---|---|
| `ANTHROPIC_API_KEY` or `MONEYMOVES2027_API_KEY` | repository secret (an Anthropic API key) | none (AI off) |
| `AI_MODEL` | repository variable | `claude-opus-5-5` |
| `AI_PER_RUN` | repository variable | `15` analyses per run |

Each analysis is one API call (roughly 2,000 tokens in, under 1,500 out at low
effort). `AI_MODEL=claude-haiku-5-5` costs a small fraction of the default.
Neither the score nor the analysis is investment advice.

## Off-exchange volume spikes (FINRA)

FINRA publishes, every morning, each stock's volume from the previous trading
day that was reported to its off-exchange facilities (dark pools and brokers
filling orders internally), and how much of it was short. The files are free
and need no key: `cdn.finra.org/equity/regsho/daily/CNMSshvolYYYYMMDD.txt`.

Each run adds any new day to a 20-trading-day history per stock (kept in
`state.json`) and puts a **Spike** row on the tape when a stock's off-exchange
volume is at least 3 times its 20-day average and worth $10M or more at a
recent price (`OFFEX_SPIKE_RATIO`, `OFFEX_MIN_VALUE`); at most 30 per day
(`OFFEX_PER_DAY`). ETFs and other funds are left out. The summary column
explains the day, and the stock drawer charts the last 20 days with spike days
highlighted.

FINRA doesn't say who traded or whether they bought or sold. The short share
includes market makers' routine short sales, so around half is normal.

## Today's price and the trend since each trade

The tape's **Today** column shows the latest (delayed) price. **Since** shows
a small trendline from the trade date to today, with the % move from the
trade price; the dotted line marks the price paid. For 13D/13G stakes it
starts from the close on the filing date. Both columns sort, and the summary
column adds a sentence on the move.

Each run writes `prices.json` to the data branch: for every stock with a
price file, the latest price and a year of closes (daily for the last 60
trading days, every fifth day before that). The page loads it after drawing
the tape and fills the columns in; rows without a price file show a dash.

## Filer profiles

Click a name in the tape's **Who** column (or "profile" in the summary column)
to open that person's or fund's profile in the drawer:

- **Who they are:** their latest role at each company (Director, CEO, 10%
  owner...).
- **Five-year activity:** totals bought and sold, a by-year buy/sell chart,
  a table of companies, and every significant trade or 5%-stake filing, each
  linked to its SEC filing. Clicking a ticker opens that stock.

Filers are matched by their SEC ID (CIK), so the same person is recognised
across companies and spellings. Profiles hold Form 4 trades of $500K or more
($250K for 10% owners, `PEOPLE_MIN_VALUE`) from the SEC's quarterly data sets
back five years (`PEOPLE_YEARS`), plus this dashboard's own 13D/13G and live
filings. They are stored as 100 shard files under `people/` on the data
branch, so opening a profile loads one small file. The data sets load two
quarters per run (`DATASETS_PER_RUN`), so the full five years take about ten
runs.

## A year of history and stock look-up

- **Time windows** go from 24 hours to 1 year. `data.json` carries every
  event from the last 45 days (`KEEP_DAYS`). For 90 days, 6 months and 1 year
  the page also loads `history.json` (on the data branch): a year of insider
  trades of $1M or more ($250K or more for 10% owners), plus every 13D/13G
  and ETF trade collected.
- **Where the year comes from:** the SEC's quarterly Insider Transactions Data
  Sets (one ZIP per quarter, every Form 3/4/5 as tables). One quarter is
  loaded per run until the last four are in. The days after the newest data
  set are caught up filing by filing from the daily index (1,000 filings per
  run). The Form 4 card shows both. 13D/13G and ETF history only goes back
  to when this dashboard started collecting them.
- **Look up any stock:** the box at the top searches every SEC-listed company
  (`tickers.json`, about 10,000) by ticker or name. Picking one opens its
  drawer.
  - **Full drawer** (price chart, statistics, financials): the tape, the
    watchlist and the 400 most active names of the year (`HISTORY_QUOTES`).
    The year's names refresh about once a day.
  - **Other stocks:** the company's name, any big-money activity, and links
    to Yahoo Finance and SEC filings. Browsers can't load Yahoo prices
    directly, so prices are only collected by the workflow.

## How far back each source goes

| Source | History | How it fills in |
|---|---|---|
| Form 4 insiders | 1 year on the tape (trades of $1M+ beyond 45 days), 5 years in profiles | SEC quarterly data sets, plus the daily index for recent months |
| 13D / 13G stakes | 1 year | SEC daily index, newest day first, 400 filings per run (`SCHED13_BACKFILL_*`) |
| Off-exchange spikes | 1 year | FINRA daily files, read forward 60 a run (`OFFEX_BACKFILL_*`) |
| 13F fund holdings | Latest quarter vs the one before | SEC 13F data sets |
| ARK ETF trades | From when this dashboard started | ARK publishes only the current day's holdings |

## Watchlist, recently viewed and company overviews

- **Watchlist:** the heart next to a ticker (in the tape, the summary column
  or the stock drawer) saves it to the Watchlist in the left column. The
  **Group** filter's "My watchlist" option filters the tape to it.
- **Recently viewed:** the last 10 stocks opened in the drawer.
- Both are stored in the browser (`localStorage`). There is no server, so
  each browser and device keeps its own lists.
- **Company overview:** "About" in the summary column and the drawer. The
  company is found on Wikidata by its SEC CIK number, or by its NASDAQ/NYSE
  ticker, and the first sentences of its English Wikipedia article are shown
  with headquarters, founding year, CEO and headcount. Companies without an
  article get a sentence built from their SEC registration (industry code,
  business address, state of incorporation). Overviews refresh every 30 days,
  up to 150 lookups per run (`ABOUT_PER_RUN`).

## Stock drawer

Click any ticker (in the chart or the tape) to open a 600px panel from the
right. The page behind it stays usable, `Esc` or × closes it, and the URL
(`#stock-AAPL`) links straight to it.

- **Price chart** with 1H, 1D, 5D, 1M, 6M, YTD, 1Y and 5Y views and a hover
  readout. Prices come from Yahoo Finance's chart data, fetched by the workflow
  (1-minute bars for the day, 15-minute for five days, daily for five years).
- **Key statistics**: previous close, open, day and 52-week range, volume,
  market cap, P/E (TTM), EPS (TTM), revenue (TTM), net margin and shares out.
- **Earnings**: the last eight quarters of revenue, year-over-year growth, net
  income and diluted EPS from the company's SEC XBRL filings. Q4 is the annual
  figure minus Q1 to Q3 when the company doesn't report it separately. P/E is
  price over the sum of the last four quarters' diluted EPS.
- **Big money in this stock**: every tape event for the ticker.

Price files are one JSON per ticker on the `marketmoves2027-data` branch. The
workflow replaces that branch on every run, so it carries no history. The page
loads them from `raw.githubusercontent.com`. During market hours intraday data
refreshes every run; daily history refreshes twice a day and SEC financials
every three days (up to 60 tickers per run).

## Known gaps

- The Unusual Whales fetcher was written against the documented format and
  has not been run against the live service.
- The SEC financials fetcher (`data.sec.gov`) is unit-tested on fixtures but
  has not run against live filings yet. Check the workflow log for
  `fundamentals` warnings after the first run.
- ARKW's holdings file URL stopped updating in Oct 2026 (ARK renames files when
  funds are renamed). Update `ARK_FUNDS` in `fetch.mjs` with the new file name.
- Only ARK is wired up for active ETFs. Other issuers (JPMorgan, Avantis,
  Dimensional) publish in their own formats and each needs a small parser.
- The page is a 15-minute snapshot, not a streaming feed, so the flow panel and
  the drawer's 1H chart are up to 15 minutes behind.
- Yahoo's chart data is an unofficial, undocumented endpoint. It is free and
  needs no key, but Yahoo can change or rate-limit it without notice. Forward
  P/E, analyst targets and the next earnings date need Yahoo's logged-in API,
  so they are not shown.
- Financials only exist for US companies that file XBRL with the SEC. Funds,
  foreign listings and private companies show prices only, or nothing.
