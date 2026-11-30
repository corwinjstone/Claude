#!/usr/bin/env node
// Pulls every source, merges new events into site/data.json, and exits 0 even
// when a source fails (the failure is recorded in data.json and shown on the
// dashboard) so one bad source never blanks the others.
//
//   SEC_USER_AGENT  required for the SEC sources, e.g. "Jane Doe jane@example.com"
//   UW_API_TOKEN    optional, enables dark-pool and options flow (Unusual Whales)
//   QUOTES_DIR      where per-ticker price files go (default site/quotes)
//   QUOTES_BASE     URL the page loads those files from (default "quotes/")
//   HISTORY_FILE    a year of larger trades, loaded by the page for long time windows
//   HISTORY_URL     where the page loads it from (default "history.json")
//   PEOPLE_DIR      filer profiles: 5 years of significant trades, 100 shard files
//   PEOPLE_BASE     URL the page loads those shards from (default "people/")
//   ANTHROPIC_API_KEY  optional, turns on AI analysis of the newest significant events
//   AI_MODEL / AI_PER_RUN / AI_EFFORT / AI_MIN_VALUE  tune it (defaults: claude-opus-5-5, 15, low, $1M)
//   ANALYSIS_FILE / ANALYSIS_URL  where analyses are stored and loaded from
//   PRICES_FILE     today's price and a year of closes for every tracked stock (tape trendlines)
//   PRICES_URL      where the page loads it from (default "prices.json")
//   TICKERS_FILE    every SEC-listed ticker, for the page's stock look-up
//   TICKERS_URL     where the page loads it from (default "tickers.json")
//   STATE_FILE      fetcher bookkeeping (seen filings, ETF snapshots, backfill progress),
//                   kept out of the published data.json (default .state.json)

import { readFile, writeFile, mkdir, readdir, unlink } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEdgarFeed, parseForm4, form4Events, schedule13Event, parseArkHoldings, diffHoldings, tickerIndex, fillTickers } from './lib/parse.mjs';
import { parseChart, buildQuote, isMarketHours, buildFundamentals } from './lib/market.mjs';
import { WATCHLIST, parseDailyIndex, acceptanceTime, recentFilings, filingUrls, sectorOf, headerParties } from './lib/sec.mjs';
import { quartersBack, quarterEnd, datasetUrls, unzip, datasetEvents } from './lib/datasets.mjs';
import { shardOf, addToPeople, prunePeople } from './lib/people.mjs';
import { compactPrices } from './lib/prices.mjs';
import Anthropic from '@anthropic-ai/sdk';
import { buildFacts, analyze, pickForAnalysis } from './lib/ai.mjs';
import { f13Windows, f13Urls, read13F, compare13F, quarterLabel, mergeLate, prevQuarterEnd } from './lib/f13.mjs';
import { shoUrl, parseSho, ingestDay, pruneVol, weekdaysBetween, spikeEvent } from './lib/offex.mjs';
import { sparqlByCik, sparqlByTicker, parseSparql, articleTitle, wikiAbout, secAbout } from './lib/about.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA = resolve(process.env.DATA_FILE ?? `${HERE}/site/data.json`);
const STATE = resolve(process.env.STATE_FILE ?? `${HERE}/.state.json`);
const HISTORY = resolve(process.env.HISTORY_FILE ?? `${HERE}/site/history.json`);
const PEOPLE = resolve(process.env.PEOPLE_DIR ?? `${HERE}/site/people`);
const PRICES = resolve(process.env.PRICES_FILE ?? `${HERE}/site/prices.json`);
const ANALYSIS = resolve(process.env.ANALYSIS_FILE ?? `${HERE}/site/analysis.json`);
const HOLDERS = resolve(process.env.HOLDERS_FILE ?? `${HERE}/site/holders.json`);
const TICKERS = resolve(process.env.TICKERS_FILE ?? `${HERE}/site/tickers.json`);

const CFG = {
  secUserAgent: process.env.SEC_USER_AGENT?.trim(),
  uwToken: process.env.UW_API_TOKEN?.trim(),
  aiKey: process.env.ANTHROPIC_API_KEY?.trim(),
  aiModel: process.env.AI_MODEL?.trim() || 'claude-opus-5-5',
  aiEffort: process.env.AI_EFFORT?.trim() || 'low',
  aiPerRun: Number(process.env.AI_PER_RUN || 15), // analyses written per run (each is one API call)
  aiMinValue: Number(process.env.AI_MIN_VALUE || 1_000_000),
  analysisUrl: process.env.ANALYSIS_URL ?? 'analysis.json',
  holdersUrl: process.env.HOLDERS_URL ?? 'holders.json',
  f13MinValue: Number(process.env.F13_MIN_VALUE || 25_000_000), // smallest fund move shown on the tape
  f13PerSide: Number(process.env.F13_PER_SIDE || 5), // biggest buyers and sellers per stock per quarter
  form4Pages: Number(process.env.FORM4_PAGES ?? 6), // 100 feed entries per page
  form4MinValue: Number(process.env.FORM4_MIN_VALUE ?? 100_000), // 10% owners are always kept
  keepDays: Number(process.env.KEEP_DAYS ?? 45),
  flowMinPremium: Number(process.env.FLOW_MIN_PREMIUM ?? 1_000_000),
  quotesDir: resolve(process.env.QUOTES_DIR ?? `${HERE}/site/quotes`),
  quotesBase: process.env.QUOTES_BASE ?? 'quotes/',
  maxQuotes: Number(process.env.MAX_QUOTES ?? 450), // tape tickers that get price files (spike days add many)
  fundamentalsPerRun: Number(process.env.FUNDAMENTALS_PER_RUN ?? 60),
  // Calendar days of Form 4s to catch up on one by one. Older history comes from the quarterly
  // data sets, so this reaches back to the end of the newest data set loaded (at most 120 days).
  backfillDays: Number(process.env.FORM4_BACKFILL_DAYS ?? 14),
  backfillPerRun: Number(process.env.FORM4_BACKFILL_PER_RUN ?? 1000), // filings read per run while catching up
  sched13Days: Number(process.env.SCHED13_BACKFILL_DAYS ?? 365), // 13D/13G filings caught up from the daily index
  sched13PerRun: Number(process.env.SCHED13_BACKFILL_PER_RUN ?? 400),
  offexBackfillDays: Number(process.env.OFFEX_BACKFILL_DAYS ?? 365), // FINRA daily files caught up
  offexBackfillPerRun: Number(process.env.OFFEX_BACKFILL_PER_RUN ?? 60),
  historyDays: Number(process.env.HISTORY_DAYS ?? 365),
  historyMin: Number(process.env.HISTORY_MIN_VALUE ?? 1_000_000), // trades older than KEEP_DAYS are kept from this size
  historyTenPctMin: Number(process.env.HISTORY_TEN_PCT_MIN ?? 250_000), // ...or this size for 10% owners
  historyUrl: process.env.HISTORY_URL ?? 'history.json',
  tickersUrl: process.env.TICKERS_URL ?? 'tickers.json',
  peopleYears: Number(process.env.PEOPLE_YEARS ?? 5), // how far back filer profiles reach
  peopleMin: Number(process.env.PEOPLE_MIN_VALUE ?? 500_000), // smallest trade kept in a profile
  peopleBase: process.env.PEOPLE_BASE ?? 'people/',
  pricesUrl: process.env.PRICES_URL ?? 'prices.json',
  offexRatio: Number(process.env.OFFEX_SPIKE_RATIO ?? 3), // off-exchange volume vs its 20-day average
  offexMinValue: Number(process.env.OFFEX_MIN_VALUE ?? 10_000_000), // smallest spike shown, in dollars
  offexPerDay: Number(process.env.OFFEX_PER_DAY ?? 30), // largest spikes kept per day
  offexPricePerRun: Number(process.env.OFFEX_PRICE_LOOKUPS ?? 120), // Yahoo look-ups for unpriced spikes
  datasetsPerRun: Number(process.env.DATASETS_PER_RUN ?? 2), // quarterly ZIPs loaded per run
  historyQuotes: Number(process.env.HISTORY_QUOTES ?? 400), // most active history-only tickers that get price files
  historyQuotesPerRun: Number(process.env.HISTORY_QUOTES_PER_RUN ?? 150),
  watchPerRun: Number(process.env.WATCH_PER_RUN ?? 250), // watchlist filings read per run
  profilesPerRun: Number(process.env.PROFILES_PER_RUN ?? 120),
  aboutPerRun: Number(process.env.ABOUT_PER_RUN ?? 150), // company overviews looked up per run
};

const ARK_BASE = 'https://assets.ark-funds.com/fund-documents/funds-etf-csv/';
const ARK_FUNDS = {
  ARKK: 'ARK_INNOVATION_ETF_ARKK_HOLDINGS.csv',
  ARKW: 'ARK_NEXT_GENERATION_INTERNET_ETF_ARKW_HOLDINGS.csv',
  ARKG: 'ARK_GENOMIC_REVOLUTION_ETF_ARKG_HOLDINGS.csv',
  ARKQ: 'ARK_AUTONOMOUS_TECH._&_ROBOTICS_ETF_ARKQ_HOLDINGS.csv',
  ARKF: 'ARK_BLOCKCHAIN_&_FINTECH_INNOVATION_ETF_ARKF_HOLDINGS.csv',
  ARKX: 'ARK_SPACE_&_DEFENSE_INNOVATION_ETF_ARKX_HOLDINGS.csv',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, { headers = {}, as = 'text' } = {}) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(30_000) });
    if (res.ok) return as === 'json' ? res.json() : as === 'buffer' ? Buffer.from(await res.arrayBuffer()) : res.text();
    if ((res.status === 429 || res.status >= 500) && attempt < 2) { await sleep(2000 * (attempt + 1)); continue; }
    throw new Error(`${res.status} ${res.statusText} for ${new URL(url).host}${new URL(url).pathname}`);
  }
}

// SEC fair-access policy: declared User-Agent, at most 10 requests/second.
let lastSec = 0;
async function sec(url, as = 'text') {
  const wait = lastSec + 150 - Date.now();
  if (wait > 0) await sleep(wait);
  lastSec = Date.now();
  return get(url, { headers: { 'User-Agent': CFG.secUserAgent, 'Accept-Encoding': 'gzip, deflate' }, as });
}
const feedUrl = (type, start = 0) =>
  `https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=${encodeURIComponent(type)}&owner=include&start=${start}&count=100&output=atom`;

// ------------------------------------------------------------------ sources

// One Form 4 submission -> tape events. The SEC header carries the exact
// acceptance time, which is used whichever path found the filing.
async function readForm4(filing) {
  const text = await sec(filing.textUrl);
  const parsed = parseForm4(text);
  const tenPct = parsed?.owners.some((o) => o.tenPct);
  return form4Events({ ...filing, updated: acceptanceTime(text) ?? filing.updated }, parsed, { minValue: tenPct ? 0 : CFG.form4MinValue });
}

const submissionsCache = new Map();
const submissions = (cik) => {
  if (!submissionsCache.has(cik)) submissionsCache.set(cik, sec(`https://data.sec.gov/submissions/CIK${String(cik).padStart(10, '0')}.json`).then(JSON.parse));
  return submissionsCache.get(cik);
};
// The SEC's daily list of every filing; shared by the Form 4 and 13D/13G catch-ups in a run.
const idxCache = new Map();
function dailyIndex(d) {
  if (!idxCache.has(d)) {
    const [y, m, dd] = d.split('-');
    idxCache.set(d, sec(`https://www.sec.gov/Archives/edgar/daily-index/${y}/QTR${Math.ceil(Number(m) / 3)}/form.${y}${m}${dd}.idx`).then(parseDailyIndex));
  }
  return idxCache.get(d);
}
const weekdaysBack = (n) => {
  const out = [];
  for (let k = 1; k <= n; k++) {
    const d = nyDate(new Date(now - k * 864e5));
    const wd = new Date(d + 'T12:00Z').getUTCDay();
    if (wd !== 0 && wd !== 6) out.push(d);
  }
  return out;
};
const nyDate = (d) => d.toLocaleDateString('en-CA', { timeZone: 'America/New_York' }); // YYYY-MM-DD

/**
 * Three ways in, all deduplicated by accession number:
 *  1. the live feed of the newest filings (catches up with the previous run),
 *  2. the watchlist (Magnificent 7 and big chipmakers), read from each company's
 *     own filing history so they are never missed,
 *  3. the SEC's nightly daily index, worked through newest day first, a few
 *     hundred filings per run, to fill the last two weeks and any gaps.
 */
async function form4(state, ctx) {
  const seen = new Set(state.seen ?? []);
  const events = [];
  const counts = { feed: 0, watch: 0, backfill: 0 };
  const read = async (filing, kind) => {
    seen.add(filing.accession);
    counts[kind]++;
    try { events.push(...(await readForm4(filing))); } catch (e) { console.warn(`  form4 ${filing.accession}: ${e.message}`); }
  };

  for (let page = 0; page < CFG.form4Pages; page++) {
    const filings = parseEdgarFeed(await sec(feedUrl('4', page * 100))).filter((f) => /^4(\/A)?$/.test(f.form));
    const fresh = filings.filter((f) => !seen.has(f.accession));
    for (const f of fresh) await read(f, 'feed');
    if (!filings.length || fresh.length === 0) break; // caught up with the last run
  }

  const watchAt = { ...(state.watchAt ?? {}) };
  const since = nyDate(new Date(now - CFG.keepDays * 864e5));
  let watchBudget = CFG.watchPerRun;
  for (const t of WATCHLIST) {
    const cik = ctx.index?.cikOf(t);
    if (!cik || watchBudget <= 0 || now - Date.parse(watchAt[t] ?? 0) < 6 * 36e5) continue;
    try {
      const json = await submissions(cik);
      ctx.profile(t, json);
      const todo = recentFilings(json, ['4', '4/A'], since).filter((f) => !seen.has(f.accession));
      const batch = todo.slice(0, watchBudget);
      for (const f of batch) await read({ accession: f.accession, form: f.form, updated: f.accepted, ...filingUrls(cik, f.accession) }, 'watch');
      watchBudget -= batch.length;
      if (batch.length === todo.length) watchAt[t] = now.toISOString(); // otherwise finish next run
    } catch (e) { console.warn(`  watchlist ${t}: ${e.message}`); }
  }

  const done = new Set(state.backfillDone ?? []);
  const days = [];
  for (let k = 1; k <= (ctx.backfillDays ?? CFG.backfillDays); k++) {
    const d = nyDate(new Date(now - k * 864e5));
    const wd = new Date(d + 'T12:00Z').getUTCDay();
    if (wd !== 0 && wd !== 6) days.push(d);
  }
  let budget = CFG.backfillPerRun;
  for (const d of days) {
    if (done.has(d) || budget <= 0) continue;
    let rows;
    try { rows = await dailyIndex(d); } catch (e) {
      if (/^40[34]/.test(e.message)) { done.add(d); continue; } // market holiday, or not published yet
      console.warn(`  backfill ${d}: ${e.message}`); break;
    }
    const todo = new Map();
    for (const r of rows) if ((r.form === '4' || r.form === '4/A') && !seen.has(r.accession) && !todo.has(r.accession)) todo.set(r.accession, r);
    const batch = [...todo.values()].slice(0, budget);
    for (const r of batch) {
      // Fallback time if the header lacks one: 4pm New York on the filing date.
      await read({ accession: r.accession, form: r.form, updated: `${d}T21:00:00Z`, ...filingUrls(r.cik, r.accession) }, 'backfill');
    }
    budget -= batch.length;
    if (batch.length === todo.size) done.add(d);
  }
  const covered = days.filter((d) => done.has(d));
  const pending = days.length - covered.length;
  const fmt = (d) => new Date(d + 'T12:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  return {
    events,
    state: { seen: [...seen].slice(-40000), watchAt, backfillDone: [...done].filter((d) => days.includes(d)) },
    note: `${counts.feed + counts.watch + counts.backfill} filings read this run. ` +
      (pending ? `Catching up filing by filing since ${fmt(days.at(-1))}: ${covered.length} of ${days.length} trading days done.` : `Complete back to ${fmt(days.at(-1))}.`),
  };
}

async function sched13(state) {
  const seen = new Set(state.seen ?? []);
  const events = [];
  let caught = 0;
  // "SCHEDULE 13D/13G" are the form names since Dec 2024; "SC 13" covers stragglers.
  for (const type of ['SCHEDULE 13', 'SC 13']) {
    const filings = parseEdgarFeed(await sec(feedUrl(type))).filter((f) => /13[DG]/i.test(f.form));
    for (const f of filings) {
      if (seen.has(f.accession)) continue;
      seen.add(f.accession);
      let text = '';
      try { text = await sec(f.textUrl); } catch (e) { console.warn(`  13D/G ${f.accession}: ${e.message}`); }
      const ev = schedule13Event(f, text);
      if (ev) events.push(ev);
    }
  }
  // Catch up on the past year from the daily index, newest day first. The index has no
  // roles, so the subject company and the filer come from each filing's SEC header.
  const done = new Set(state.backfillDone ?? []);
  const days = weekdaysBack(CFG.sched13Days);
  let budget = CFG.sched13PerRun;
  for (const d of days) {
    if (done.has(d) || budget <= 0) continue;
    let rows;
    try { rows = await dailyIndex(d); } catch (e) {
      if (/^40[34]/.test(e.message)) { done.add(d); continue; }
      console.warn(`  13D/G backfill ${d}: ${e.message}`); break;
    }
    const todo = new Map();
    for (const r of rows) if (/^(SC 13[DG]|SCHEDULE 13[DG])(\/A)?$/.test(r.form) && !seen.has(r.accession) && !todo.has(r.accession)) todo.set(r.accession, r);
    const batch = [...todo.values()].slice(0, budget);
    for (const r of batch) {
      seen.add(r.accession);
      try {
        const urls = filingUrls(r.cik, r.accession);
        const text = await sec(urls.textUrl);
        const filing = { accession: r.accession, form: r.form.replace(/^SC /, 'SCHEDULE '), updated: acceptanceTime(text) ?? `${d}T21:00:00Z`, indexUrl: urls.indexUrl, parties: headerParties(text) };
        const ev = schedule13Event(filing, text);
        if (ev) { events.push(ev); caught++; }
      } catch (e) { console.warn(`  13D/G ${r.accession}: ${e.message}`); }
    }
    budget -= batch.length;
    if (batch.length === todo.size) done.add(d);
  }
  const covered = days.filter((d) => done.has(d)).length;
  const fmt = (d) => new Date(d + 'T12:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  return {
    events,
    state: { seen: [...seen].slice(-90000), backfillDone: [...done].filter((d) => days.includes(d)) },
    note: `${events.length - caught} new filings. ` + (covered < days.length ? `Catching up on the past year: ${covered} of ${days.length} trading days done (${caught} older filings this run).` : `Complete back to ${fmt(days.at(-1))}.`),
  };
}

async function etf(state) {
  const snapshots = { ...(state.snapshots ?? {}) };
  const events = [];
  const failed = [];
  let asOf = null;
  for (const [fund, file] of Object.entries(ARK_FUNDS)) {
    try {
      const next = parseArkHoldings(await get(ARK_BASE + encodeURIComponent(file)));
      if (!next.date || !next.positions.length) throw new Error('empty holdings file');
      // ARK leaves old files in place when it renames a fund, so a stale date means a dead URL.
      if (Date.now() - Date.parse(next.date) > 10 * 864e5) throw new Error(`file stopped updating on ${next.date}`);
      events.push(...diffHoldings(snapshots[fund], next));
      snapshots[fund] = next;
      asOf = next.date > (asOf ?? '') ? next.date : asOf;
    } catch (e) {
      failed.push(`${fund} (${e.message})`);
    }
  }
  if (failed.length === Object.keys(ARK_FUNDS).length) throw new Error(failed.join('; '));
  const firstRun = !state.snapshots;
  return {
    events,
    state: { snapshots },
    note: (firstRun ? `Baseline holdings saved for ${asOf}; trades appear once the next daily file is published` : `Holdings as of ${asOf}. ARK publishes only the current day's holdings, so trades start from when this dashboard began`) +
      (failed.length ? `. Unavailable: ${failed.join('; ')}` : ''),
  };
}

// Optional paid source. Field names follow Unusual Whales' public API docs;
// this adapter has not been run against a live key, so mapping is defensive.
async function flow() {
  const headers = { Authorization: `Bearer ${CFG.uwToken}`, Accept: 'application/json' };
  const base = 'https://api.unusualwhales.com/api';
  const events = [];
  const dp = await get(`${base}/darkpool/recent?limit=200`, { headers, as: 'json' });
  for (const t of dp.data ?? []) {
    const value = Number(t.premium ?? t.size * t.price);
    if (!(value >= CFG.flowMinPremium)) continue;
    events.push({
      id: `dp:${t.tracking_id ?? `${t.ticker}:${t.executed_at}:${t.size}`}`,
      source: 'darkpool', time: t.executed_at, ticker: t.ticker, company: '', actor: 'Off-exchange print',
      action: 'block', shares: Number(t.size), price: Number(t.price), value,
      tags: [t.market_center ? `Venue ${t.market_center}` : 'Dark pool'], detail: '', url: `https://unusualwhales.com/stock/${t.ticker}`,
    });
  }
  const opt = await get(`${base}/option-trades/flow-alerts?limit=200&min_premium=${CFG.flowMinPremium}`, { headers, as: 'json' });
  for (const a of opt.data ?? []) {
    const call = /^c/i.test(a.type ?? '');
    events.push({
      id: `opt:${a.id ?? `${a.option_chain}:${a.created_at}`}`,
      source: 'options', time: a.created_at, ticker: a.ticker, company: '', actor: 'Options flow',
      action: call ? 'call' : 'put', shares: Number(a.volume ?? a.total_size) || null, price: null, value: Number(a.total_premium),
      tags: [`${a.strike}${call ? 'C' : 'P'} ${a.expiry}`, a.has_sweep ? 'Sweep' : 'Block'].filter(Boolean),
      detail: a.open_interest ? `Open interest ${Number(a.open_interest).toLocaleString('en-US')}` : '',
      url: `https://unusualwhales.com/stock/${a.ticker}`,
    });
  }
  return { events, state: {}, note: `${events.length} prints of $${(CFG.flowMinPremium / 1e6).toFixed(1)}M or more` };
}

// ------------------------------------------------- stock drawer price files

const YAHOO = 'https://query1.finance.yahoo.com/v8/finance/chart/';
const yahooChart = async (ticker, range, interval) =>
  parseChart(await get(`${YAHOO}${encodeURIComponent(ticker.replace('.', '-'))}?range=${range}&interval=${interval}&includePrePost=false`,
    { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' }, as: 'json' }));

const SEC_CONCEPT = (cik, tax, tag) => `https://data.sec.gov/api/xbrl/companyconcept/CIK${cik.padStart(10, '0')}/${tax}/${tag}.json`;
async function secConcept(cik, tax, tag) {
  try { return JSON.parse(await sec(SEC_CONCEPT(cik, tax, tag))); } catch (e) {
    if (/^404/.test(e.message)) return null; // company never used this tag
    throw e;
  }
}
async function fundamentals(cik) {
  const revenue = [];
  for (const tag of ['RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues', 'SalesRevenueNet']) {
    const c = await secConcept(cik, 'us-gaap', tag);
    if (c) revenue.push(c);
  }
  const netIncome = await secConcept(cik, 'us-gaap', 'NetIncomeLoss');
  const eps = (await secConcept(cik, 'us-gaap', 'EarningsPerShareDiluted')) ?? (await secConcept(cik, 'us-gaap', 'EarningsPerShareBasic'));
  const shares = await secConcept(cik, 'dei', 'EntityCommonStockSharesOutstanding');
  const dilutedShares = shares ? null : await secConcept(cik, 'us-gaap', 'WeightedAverageNumberOfDilutedSharesOutstanding');
  return buildFundamentals({ revenue, netIncome, eps, shares, dilutedShares }, cik);
}

const WIKI_HEADERS = { 'User-Agent': 'market-moves-dashboard/1.0 (open-source finance dashboard)' };
async function sparql(query) {
  return get(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(query)}`,
    { headers: { ...WIKI_HEADERS, Accept: 'application/sparql-results+json' }, as: 'json' });
}
async function companyAbout(tickers, index, out) {
  const facts = new Map();
  const byCik = tickers.filter((t) => index?.cikOf(t));
  for (let i = 0; i < byCik.length; i += 60) {
    const batch = byCik.slice(i, i + 60);
    const m = parseSparql(await sparql(sparqlByCik(batch.map((t) => index.cikOf(t)))));
    for (const t of batch) { const f = m.get(String(index.cikOf(t)).padStart(10, '0')); if (f) facts.set(t, f); }
  }
  const rest = tickers.filter((t) => !facts.has(t));
  for (let i = 0; i < rest.length; i += 60) {
    const m = parseSparql(await sparql(sparqlByTicker(rest.slice(i, i + 60))));
    for (const t of rest.slice(i, i + 60)) if (m.has(t)) facts.set(t, m.get(t));
  }
  // Wikipedia rate-limits bursts, so one request at a time with a short pause.
  // A failed fetch is not recorded, so it is retried on the next run.
  let wiki = 0, failed = 0;
  for (const t of tickers) {
    const f = facts.get(t) ?? {};
    let w = null;
    const title = articleTitle(f.article);
    if (title) {
      await sleep(250);
      try { w = wikiAbout(await get(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`, { headers: WIKI_HEADERS, as: 'json' })); } catch (e) {
        failed++;
        if (failed <= 3) console.warn(`  about ${t}: ${e.message}`);
        continue;
      }
    }
    if (w) wiki++;
    const { article, ...rest2 } = f;
    out[t] = { ...rest2, ...(w ?? {}), at: now.toISOString() };
  }
  return `${facts.size} of ${tickers.length} matched on Wikidata, ${wiki} with a Wikipedia summary${failed ? `, ${failed} to retry` : ''}`;
}

async function pool(items, size, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => { while (i < items.length) await fn(items[i++]); }));
}

/**
 * One JSON file per ticker on the tape: intraday (1m), five-day (15m) and
 * five-year daily closes from Yahoo, plus quarterly results from SEC XBRL.
 * Outside market hours intraday data is only refreshed every few hours, the
 * daily series twice a day, and fundamentals every few days.
 */
const okTicker = (t) => t && /^[A-Z][A-Z0-9.\-]{0,9}$/.test(t);
/** History-only tickers ranked by total disclosed dollars over the year. */
function historyTickers(history, exclude) {
  const tot = new Map();
  for (const e of history) if (okTicker(e.ticker) && !exclude.has(e.ticker)) tot.set(e.ticker, (tot.get(e.ticker) ?? 0) + (e.value ?? 0));
  return [...tot].sort((a, b) => b[1] - a[1]).slice(0, CFG.historyQuotes).map(([t]) => t);
}

async function quotes(events, index, history = []) {
  await mkdir(CFG.quotesDir, { recursive: true });
  // The watchlist is always charted, even with no events; then the tape's tickers, newest first;
  // then the most active names from the year of history, refreshed about once a day.
  const onTape = [...new Set(events.map((e) => e.ticker).filter((t) => okTicker(t) && !WATCHLIST.includes(t)))].slice(0, CFG.maxQuotes);
  const live = new Set([...WATCHLIST, ...onTape]);
  const older = historyTickers(history, live);
  const tickers = [...live, ...older];
  let olderBudget = CFG.historyQuotesPerRun;
  const open = isMarketHours(now);
  const age = (iso) => (iso ? now - Date.parse(iso) : Infinity);
  let ok = 0, failed = 0, fundBudget = CFG.fundamentalsPerRun;
  const failures = [];
  await pool(tickers, 3, async (t) => {
    const file = `${CFG.quotesDir}/${t}.json`;
    const prev = await readFile(file, 'utf8').then(JSON.parse).catch(() => null);
    if (!live.has(t)) {
      if (prev && age(prev.fetchedAt) < 20 * 36e5) { ok++; return; }
      if (olderBudget-- <= 0) { if (prev) ok++; return; }
    }
    try {
      const fresh = (open && live.has(t)) || age(prev?.fetchedAt) > 3 * 36e5;
      const intraday = fresh ? await yahooChart(t, '1d', '1m') : null;
      const fiveDay = fresh ? await yahooChart(t, '5d', '15m') : null;
      const daily = !prev?.daily?.length || age(prev.dailyAt) > 12 * 36e5 ? await yahooChart(t, '5y', '1d') : null;
      const q = buildQuote({ intraday, fiveDay, daily }, prev, now);
      const cik = index?.cikOf(t);
      if (cik && fundBudget > 0 && age(q.fundamentals?.fetchedAt) > 3 * 864e5) {
        fundBudget--;
        try {
          const f = await fundamentals(cik);
          q.fundamentals = f ? { ...f, fetchedAt: now.toISOString() } : { cik, quarters: [], fetchedAt: now.toISOString() };
        } catch (e) { console.warn(`  fundamentals ${t}: ${e.message}`); }
      }
      await writeFile(file, JSON.stringify(q));
      ok++;
    } catch (e) {
      failed++;
      if (failures.length < 5) failures.push(`${t} (${e.message})`);
    }
  });
  // Drop files for tickers that are no longer tracked.
  const keep = new Set(tickers.map((t) => `${t}.json`));
  for (const f of await readdir(CFG.quotesDir)) if (f.endsWith('.json') && !keep.has(f)) await unlink(`${CFG.quotesDir}/${f}`);
  if (tickers.length && !ok) throw new Error(`every ticker failed, e.g. ${failures.join('; ')}`);
  return `${ok} of ${tickers.length} tickers current (${live.size} on the tape or watchlist, ${older.length} from the year's history)${failed ? `; failed: ${failures.join('; ')}` : ''}`;
}

const SOURCES = [
  { key: 'etf', run: etf },
  { key: 'form4', run: form4, needs: () => (CFG.secUserAgent ? null : 'Set the SEC_USER_AGENT repository variable (a name and contact email) to turn this on.') },
  { key: 'sched13', run: (st) => sched13(st), needs: () => (CFG.secUserAgent ? null : 'Set the SEC_USER_AGENT repository variable (a name and contact email) to turn this on.') },
  { key: 'flow', run: flow, needs: () => (CFG.uwToken ? null : 'Needs a paid data feed. Add an Unusual Whales API key as the UW_API_TOKEN repository secret to turn this on.') },
];

// --------------------------------------------------------------------- main

const prev = await readFile(DATA, 'utf8').then(JSON.parse).catch(() => ({}));
// Older data.json files carried the bookkeeping inline; use it once if there is no state file yet.
const state = await readFile(STATE, 'utf8').then(JSON.parse).catch(() => prev.state ?? {});
const now = new Date();
const data = { updatedAt: now.toISOString(), sources: {}, events: prev.events ?? [] };
const ids = new Set(data.events.map((e) => e.id));

// The SEC's CIK-to-ticker list: fills missing tickers, finds the watchlist's
// filings and each company's industry code.
let index = null;
let tickerList = null;
if (CFG.secUserAgent) {
  try { tickerList = JSON.parse(await sec('https://www.sec.gov/files/company_tickers.json')); index = tickerIndex(tickerList); } catch (e) {
    console.warn(`tickers: lookup unavailable (${e.message})`);
  }
}
// A year of history: quarterly data sets for the past, newest filings on top.
// The one-by-one Form 4 catch-up only has to cover the days after the newest data set.
const datasets = { ...(state.datasets ?? {}) };
const loadedQuarters = Object.keys(datasets).filter((q) => datasets[q].done).sort();
const newestLoaded = loadedQuarters.at(-1);
const backfillDays = newestLoaded ? Math.min(120, Math.ceil((now - Date.parse(quarterEnd(newestLoaded))) / 864e5)) : CFG.backfillDays;
const profilesState = { ...(state.profiles ?? {}) };
const ctx = {
  index,
  backfillDays,
  profile(t, json) {
    const biz = json.addresses?.business ?? {};
    profilesState[t] = {
      v: 2, sic: json.sic ?? null, industry: json.sicDescription ?? null, name: json.name ?? null,
      city: biz.city ?? null, region: biz.stateOrCountryDescription ?? biz.stateOrCountry ?? null,
      incorporated: json.stateOfIncorporationDescription || null, website: json.website || null, at: now.toISOString(),
    };
  },
};

for (const { key, run, needs } of SOURCES) {
  const was = prev.sources?.[key] ?? {};
  const missing = needs?.();
  if (missing) {
    data.sources[key] = { status: 'off', note: missing };
    console.log(`${key}: off`);
    continue;
  }
  try {
    const r = await run(state[key] ?? {}, ctx);
    state[key] = r.state;
    let added = 0;
    for (const e of r.events) if (!ids.has(e.id)) { ids.add(e.id); data.events.push(e); added++; }
    data.sources[key] = { status: 'ok', note: r.note, lastSuccess: now.toISOString() };
    console.log(`${key}: ok, ${added} new events (${r.note})`);
  } catch (e) {
    data.sources[key] = { status: 'error', note: e.message, lastSuccess: was.lastSuccess ?? null };
    console.error(`${key}: FAILED ${e.message}`);
  }
}

// 13D/13G filings name the company but not its ticker, and some Form 4s carry
// "NONE". Fill both from the SEC's CIK-to-ticker list (also backfills old rows).
if (index) console.log(`tickers: filled ${fillTickers(data.events, index)} from ${index.size} companies`);

// Common exchange-traded funds, in case the SEC name list is unavailable.
const FUND_TICKERS = new Set(['SPY', 'QQQ', 'IWM', 'DIA', 'VOO', 'VTI', 'IVV', 'TQQQ', 'SQQQ', 'SOXL', 'SOXS', 'SPXL', 'SPXS', 'UVXY', 'VXX', 'TLT', 'HYG', 'LQD', 'GLD', 'SLV', 'XLF', 'XLE', 'XLK', 'SMH', 'ARKK', 'TSLL', 'NVDL', 'SH', 'PSQ', 'EEM', 'EFA', 'FXI', 'KWEB', 'XBI', 'IBIT', 'GDX', 'USO']);

// FINRA daily off-exchange volume: add each new trading day to a 20-day rolling
// history per stock and turn unusual days (3x normal, $10M+) into tape events.
{
  const ox = state.offex ?? { vol: {}, last: null, px: {} };
  ox.px ??= {};
  const today = nyDate(now);
  const days = weekdaysBetween(ox.last ?? nyDate(new Date(now - 42 * 864e5)), today);
  const found = [];
  let read = 0, newest = null;
  for (const d of days) {
    try {
      const { date, rows } = parseSho(await get(shoUrl(d)));
      found.push(...ingestDay(ox.vol, date ?? d, rows, { ratio: CFG.offexRatio }));
      ox.last = d; newest = d; read++;
    } catch (e) {
      // A market holiday has no file; a recent day may simply not be published yet.
      if (/^40[34]/.test(e.message) && d < nyDate(new Date(now - 3 * 864e5))) { ox.last = d; continue; }
      if (!/^40[34]/.test(e.message)) console.warn(`  offex ${d}: ${e.message}`);
      break;
    }
  }
  pruneVol(ox.vol, nyDate(new Date(now - 45 * 864e5)));
  // Catch up on the past year: a separate pass reads FINRA's older files forward (the 20-day
  // averages need the days in order) until it reaches where the live pass began.
  ox.bf ??= { vol: {}, cursor: nyDate(new Date(now - (CFG.offexBackfillDays + 30) * 864e5)), until: nyDate(new Date(now - 43 * 864e5)) };
  let bfRead = 0;
  if (ox.bf.cursor < ox.bf.until) {
    for (const d of weekdaysBetween(ox.bf.cursor, ox.bf.until).slice(0, CFG.offexBackfillPerRun)) {
      try {
        const { date, rows } = parseSho(await get(shoUrl(d)));
        found.push(...ingestDay(ox.bf.vol, date ?? d, rows, { ratio: CFG.offexRatio }));
        bfRead++;
      } catch (e) {
        if (!/^40[34]/.test(e.message)) { console.warn(`  offex backfill ${d}: ${e.message}`); break; }
      }
      ox.bf.cursor = d;
    }
    if (ox.bf.cursor >= ox.bf.until) ox.bf.vol = {}; // finished: the live pass carries on
  }
  // Price each candidate: this dashboard's own price file if there is one, else a quick Yahoo look-up.
  const names = new Map(Object.values(tickerList ?? {}).map((r) => [r.ticker, r.title]));
  let lookups = CFG.offexPricePerRun;
  const priceOf = async (t) => {
    const q = await readFile(`${CFG.quotesDir}/${t}.json`, 'utf8').then(JSON.parse).catch(() => null);
    if (q?.price) return q.price;
    const c = ox.px[t];
    if (c && now - Date.parse(c[1]) < 3 * 864e5) return c[0];
    if (lookups-- <= 0) return null;
    try { const p = (await yahooChart(t, '5d', '1d')).meta.regularMarketPrice ?? null; ox.px[t] = [p, now.toISOString()]; return p; } catch { ox.px[t] = [null, now.toISOString()]; return null; }
  };
  const byDay = new Map();
  for (const s of found.sort((a, b) => b.total - a.total)) {
    if (!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(s.sym) || FUND_TICKERS.has(s.sym)) continue;
    const nm = names.get(s.sym);
    if (tickerList && !nm) continue; // not an SEC-registered operating company (mostly ETFs)
    if (nm && /\b(ETF|ETN|ETP|Fund|Trust|Portfolio)\b|ProShares|Direxion|iShares|SPDR|Invesco QQQ|Vanguard|GraniteShares|Leverage Shares|Tradr|Defiance/i.test(nm)) continue;
    const list = byDay.get(s.date) ?? [];
    if (list.length >= CFG.offexPerDay * 3) continue; // only price the biggest few per day
    const price = await priceOf(s.sym);
    if (!price || s.total * price < CFG.offexMinValue) continue;
    list.push(spikeEvent(s, { name: names.get(s.sym) ?? null, price }));
    byDay.set(s.date, list);
  }
  for (const px of Object.keys(ox.px)) if (now - Date.parse(ox.px[px][1]) > 7 * 864e5) delete ox.px[px];
  let added = 0;
  for (const list of byDay.values()) {
    for (const e of list.sort((a, b) => b.value - a.value).slice(0, CFG.offexPerDay)) if (!ids.has(e.id)) { ids.add(e.id); data.events.push(e); added++; }
  }
  state.offex = ox;
  const fmtD = (d) => new Date(d + 'T12:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  data.sources.offex = ox.last
    ? { status: 'ok', note: `Latest FINRA file: ${fmtD(ox.last)}.${ox.bf.cursor < ox.bf.until ? ` Catching up on the past year: through ${fmtD(ox.bf.cursor)}.` : ''} Flags days at ${CFG.offexRatio}× a stock's 20-day average and $${CFG.offexMinValue / 1e6}M or more.`, lastSuccess: now.toISOString() }
    : { status: 'error', note: 'No FINRA file could be read yet.', lastSuccess: null };
  console.log(`offex: backfill read ${bfRead} older file(s) through ${ox.bf.cursor}`);
  console.log(`offex: read ${read} daily file(s)${newest ? ` through ${newest}` : ''}, ${found.length} raw spikes, ${added} added to the tape`);
}

// 13F: when the SEC publishes a new quarterly data set, compare it with the one
// before for every tracked stock. The two ZIPs are about 100 MB each, so this
// only runs when a newer quarter appears (checked twice a day).
// When a quarter is recomputed, its earlier 13F rows are replaced everywhere they were stored.
let f13Replace = null;
const F13_VERSION = 8;
if (CFG.secUserAgent && index) {
  const f13 = state.f13 ?? {};
  const windows = f13Windows(now, 6);
  // Twice a day, or straight away when the comparison method has changed.
  if (f13.v !== F13_VERSION || now - Date.parse(f13.checked ?? 0) > 12 * 36e5) {
    f13.checked = now.toISOString();
    const getZip = async (name) => {
      let last = null;
      for (const url of f13Urls(name)) { try { return await sec(url, 'buffer'); } catch (e) { last = e; } }
      throw last;
    };
    // The newest window that exists, and the one before it.
    let newest = null, newestZip = null;
    for (const w of windows.slice(0, 3)) {
      if (w.name === f13.done && f13.v === F13_VERSION) break; // nothing newer than what we have
      try { newestZip = await getZip(w.name); newest = w; break; } catch (e) { if (!/^40[34]/.test(e.message)) console.warn(`  13F ${w.name}: ${e.message}`); }
    }
    if (newest) {
      try {
        const prevWin = windows[windows.indexOf(windows.find((w) => w.name === newest.name)) + 1];
        const priceFile = await readFile(PRICES, 'utf8').then(JSON.parse).catch(() => ({}));
        const histPrev = await readFile(HISTORY, 'utf8').then(JSON.parse).catch(() => []);
        const tracked = new Set([...data.events.map((e) => e.ticker), ...WATCHLIST, ...historyTickers(histPrev, new Set())].filter(Boolean));
        const tickerOf = (name) => index.lookup({ company: name });
        const cusipMap = new Map();
        const nowQ = await read13F(newestZip, { tickerOf, tracked, cusipMap });
        const lateQ = await read13F(newestZip, { tickerOf, tracked, cusipMap, period: prevQuarterEnd(nowQ.period) }).catch(() => null);
        newestZip = null;
        const prevRaw = await read13F(await getZip(prevWin.name), { tickerOf, tracked, cusipMap });
        const prevQ = lateQ?.period === prevRaw.period ? mergeLate(prevRaw, lateQ) : prevRaw;
        const { events, holders, diag } = compare13F(nowQ, prevQ, {
          priceOf: (t) => priceFile[t]?.p ?? null, minValue: CFG.f13MinValue, perSide: CFG.f13PerSide,
          // Split-adjusted close on or just before a date, from the year of closes in prices.json.
          closeAt: (t, iso) => {
            const day = Math.floor(Date.parse(iso + 'T12:00Z') / 864e5);
            let c = null;
            for (const [d, v] of priceFile[t]?.s ?? []) { if (d <= day) c = v; else break; }
            return c;
          },
        });
        const names = new Map(Object.values(tickerList ?? {}).map((r) => [r.ticker, r.title]));
        const fresh = new Set(events.map((e) => e.id));
        const prefix = `13f:${nowQ.period}:`;
        data.events = data.events.filter((e) => !e.id.startsWith(prefix));
        for (const e of events) { e.company = names.get(e.ticker) ?? null; ids.add(e.id); data.events.push(e); }
        f13Replace = { prefix, fresh, period: nowQ.period, accs: new Set([...nowQ.filers.values(), ...prevQ.filers.values()].map((f) => f.acc)) };
        await mkdir(dirname(HOLDERS), { recursive: true });
        await writeFile(HOLDERS, JSON.stringify(holders));
        Object.assign(f13, { v: F13_VERSION, done: newest.name, period: nowQ.period, prevPeriod: prevQ.period, filers: nowQ.filers.size, stocks: Object.keys(holders).length, events: events.length });
        f13.diag = [`late filings merged into ${quarterLabel(prevQ.period)}: ${lateQ?.period === prevRaw.period ? lateQ.filers.size : 0}`, ...diag.slice(0, 12)];
        for (const line of f13.diag) console.log(`  13F check: ${line}`);
        console.log(`13F: ${quarterLabel(nowQ.period)} vs ${quarterLabel(prevQ.period)}: ${nowQ.filers.size} managers, ${Object.keys(holders).length} tracked stocks, ${events.length} fund moves`);
      } catch (e) {
        console.warn(`  13F: ${e.message}`);
        f13.error = e.message;
      }
    }
  }
  state.f13 = f13;
  data.holdersUrl = CFG.holdersUrl;
  data.sources.f13 = f13.period
    ? { status: 'ok', note: `${quarterLabel(f13.period)} holdings vs ${quarterLabel(f13.prevPeriod)}, from ${f13.filers?.toLocaleString('en-US')} managers. Shows fund moves of $${CFG.f13MinValue / 1e6}M or more. The next quarter appears after the SEC publishes it.`, lastSuccess: f13.checked }
    : { status: f13.error ? 'error' : 'off', note: f13.error ? `13F data set could not be read: ${f13.error}` : 'Waiting for the first SEC 13F data set (checked twice a day).' };
} else {
  data.sources.f13 = { status: 'off', note: 'Set the SEC_USER_AGENT repository variable to turn this on.' };
}

// Quarterly data sets feed both the year of history (trades of $1M+) and five
// years of filer profiles (trades of $500K+). A couple of quarters per run,
// newest first, until all are in; one not published yet is retried later.
const historyPrev = await readFile(HISTORY, 'utf8').then(JSON.parse).catch(() => []);
const hist = new Map(historyPrev.filter((e) => !(f13Replace && e.id.startsWith(f13Replace.prefix) && !f13Replace.fresh.has(e.id))).map((e) => [e.id, e]));
const sinceHist = new Date(now - CFG.historyDays * 864e5).toISOString().slice(0, 10);
const sincePeople = new Date(now - CFG.peopleYears * 365.25 * 864e5).toISOString().slice(0, 10);
const keepInHistory = (e) => e.source !== 'form4' || (e.value ?? 0) >= (e.tenPct ? CFG.historyTenPctMin : CFG.historyMin);
const shards = {};
for (let i = 0; i < 100; i++) shards[i] = await readFile(`${PEOPLE}/${i}.json`, 'utf8').then(JSON.parse).catch(() => ({}));
if (f13Replace) {
  // Drop profile rows from the replaced 13F comparison; this run's rows are added back below.
  for (const shard of Object.values(shards)) for (const p of Object.values(shard)) p.t = p.t.filter((r) => !(r[0] === f13Replace.period && f13Replace.accs.has(r[7])));
}
const peopleOpts = { minValue: CFG.peopleMin, tenPctMin: CFG.historyTenPctMin, since: sincePeople };
if (CFG.secUserAgent) {
  const due = quartersBack(now, CFG.peopleYears * 365.25)
    // v2: also reads the 10b5-1 (pre-planned trade) flag, so quarters loaded before it are read again.
    .filter((q) => (!datasets[q]?.done || datasets[q].v !== 2) && now - Date.parse(datasets[q]?.tried ?? 0) > 6 * 36e5)
    .slice(0, CFG.datasetsPerRun);
  for (const q of due) {
    try {
      let zip = null, lastErr = null;
      for (const url of datasetUrls(q)) {
        try { zip = await sec(url, 'buffer'); break; } catch (e) { lastErr = e; }
      }
      if (!zip) throw lastErr;
      const files = unzip(zip, ['SUBMISSION.TSV', 'REPORTINGOWNER.TSV', 'NONDERIV_TRANS.TSV']);
      const ev = datasetEvents({ submission: files.get('SUBMISSION.TSV').toString(), owner: files.get('REPORTINGOWNER.TSV').toString(), trans: files.get('NONDERIV_TRANS.TSV').toString() },
        { minValue: Math.min(CFG.peopleMin, CFG.historyMin), tenPctMin: CFG.historyTenPctMin, since: sincePeople });
      let toHistory = 0;
      for (const e of ev) {
        const old = hist.get(e.id);
        if (old) { old.plan = e.plan; old.tags = e.tags; continue; } // earlier copy: add the 10b5-1 flag
        if (keepInHistory(e) && e.time.slice(0, 10) >= sinceHist) { hist.set(e.id, e); toHistory++; }
      }
      const toPeople = addToPeople(shards, ev, peopleOpts);
      datasets[q] = { done: true, v: 2, events: ev.length, at: now.toISOString() };
      console.log(`datasets: loaded ${q}: ${toHistory} trades into the year of history, ${toPeople} into filer profiles`);
    } catch (e) {
      datasets[q] = { tried: now.toISOString(), error: e.message };
      console.warn(`datasets: ${q} unavailable (${e.message})`);
    }
  }
}
state.datasets = datasets;
for (const e of data.events) if (keepInHistory(e)) hist.set(e.id, e);
if (index) fillTickers([...hist.values()], index);
const history = [...hist.values()].filter((e) => (e.time ?? '').slice(0, 10) >= sinceHist).sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
const doneQ = Object.keys(datasets).filter((q) => datasets[q].done).sort();
const qStart = (q) => q.replace(/q(\d)/, (m, n) => `-${String(n * 3 - 2).padStart(2, '0')}-01`);
const histFrom = doneQ.length ? [qStart(doneQ[0]), sinceHist].sort().at(-1) : null;
const histFmt = (d) => new Date(d + 'T12:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
data.history = {
  url: CFG.historyUrl, count: history.length, minValue: CFG.historyMin, keepDays: CFG.keepDays,
  from: history.at(-1)?.time?.slice(0, 10) ?? null,
  note: histFrom ? `Trades of $${CFG.historyMin / 1e6}M or more back to ${histFmt(histFrom)}.` : 'Year of history is still loading.',
};

// Filer profiles: add this run's live events, drop anything older than five years, write the shards.
const livePeople = addToPeople(shards, data.events, peopleOpts);
prunePeople(shards, sincePeople);
await mkdir(PEOPLE, { recursive: true });
let filers = 0;
for (let i = 0; i < 100; i++) { filers += Object.keys(shards[i]).length; await writeFile(`${PEOPLE}/${i}.json`, JSON.stringify(shards[i])); }
const quartersWanted = quartersBack(now, CFG.peopleYears * 365.25);
const quartersIn = quartersWanted.filter((q) => datasets[q]?.done);
const oldestIn = quartersIn.at(-1);
data.people = {
  base: CFG.peopleBase, minValue: CFG.peopleMin, tenPctMin: CFG.historyTenPctMin, years: CFG.peopleYears,
  from: oldestIn ? qStart(oldestIn) : null, quartersLoaded: quartersIn.length, quartersWanted: quartersWanted.length,
};
console.log(`people: ${filers} filers; ${livePeople} live trades added; ${quartersIn.length} of ${quartersWanted.length} quarterly data sets loaded`);
await mkdir(dirname(HISTORY), { recursive: true });
await writeFile(HISTORY, JSON.stringify(history));
console.log(`history: ${history.length} events over ${CFG.historyDays} days (quarters loaded: ${doneQ.join(', ') || 'none'})`);
if (data.sources.form4?.status === 'ok') data.sources.form4.note += ` ${data.history.note}`;

// Every SEC-listed company, for the page's look-up box.
if (tickerList) {
  data.tickersUrl = CFG.tickersUrl;
  await mkdir(dirname(TICKERS), { recursive: true });
  await writeFile(TICKERS, JSON.stringify(Object.values(tickerList).map((r) => [r.ticker, r.title, r.cik_str])));
}

const cutoff = now.getTime() - CFG.keepDays * 864e5;
data.events = data.events
  .filter((e) => !(Date.parse(e.time) < cutoff))
  .sort((a, b) => Date.parse(b.time) - Date.parse(a.time));

data.quotesBase = CFG.quotesBase;
try {
  const note = await quotes(data.events, index, history);
  // Compact price file for the tape's Today and Since columns.
  const prices = {};
  for (const f of await readdir(CFG.quotesDir)) {
    if (!f.endsWith('.json')) continue;
    const c = compactPrices(await readFile(`${CFG.quotesDir}/${f}`, 'utf8').then(JSON.parse).catch(() => null));
    const t = f.slice(0, -5);
    if (c) {
      // Last 20 trading days of off-exchange volume, for the drawer's chart.
      const v = state.offex?.vol?.[t];
      if (v) c.o = { d: v.d, t: v.t, s: v.s };
      prices[t] = c;
    }
  }
  await mkdir(dirname(PRICES), { recursive: true });
  await writeFile(PRICES, JSON.stringify(prices));
  data.pricesUrl = CFG.pricesUrl;
  data.sources.quotes = { status: 'ok', note, lastSuccess: now.toISOString() };
  console.log(`quotes: ${note}`);
} catch (e) {
  data.sources.quotes = { status: 'error', note: e.message, lastSuccess: prev.sources?.quotes?.lastSuccess ?? null };
  console.error(`quotes: FAILED ${e.message}`);
}

// Sector for every ticker on the tape plus the watchlist, from its SEC industry code.
const tracked = [...new Set([...data.events.map((e) => e.ticker).filter(Boolean), ...WATCHLIST, ...historyTickers(history, new Set())])];
if (index) {
  let budget = CFG.profilesPerRun;
  for (const t of tracked) {
    const cik = index.cikOf(t);
    const had = profilesState[t];
    if (!cik || budget <= 0 || (had?.v === 2 && now - Date.parse(had.at) < 30 * 864e5)) continue;
    budget--;
    try { ctx.profile(t, await submissions(cik)); } catch (e) { console.warn(`  profile ${t}: ${e.message}`); }
  }
}
state.profiles = Object.fromEntries(Object.entries(profilesState).filter(([t]) => tracked.includes(t)));

// What each company does: Wikidata (by CIK, else US ticker) -> Wikipedia summary.
const aboutState = { ...(state.about ?? {}) };
const needAbout = tracked.filter((t) => !aboutState[t] || now - Date.parse(aboutState[t].at) > 30 * 864e5).slice(0, CFG.aboutPerRun);
if (needAbout.length) {
  try { console.log(`about: ${await companyAbout(needAbout, index, aboutState)}`); } catch (e) { console.warn(`about: lookup failed (${e.message})`); }
}
state.about = Object.fromEntries(Object.entries(aboutState).filter(([t]) => tracked.includes(t)));

const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && v !== ''));
data.profiles = Object.fromEntries(tracked.map((t) => {
  const p = state.profiles[t];
  const a = state.about[t];
  const sector = sectorOf(p?.sic, t);
  const company = data.events.find((e) => e.ticker === t)?.company ?? p?.name ?? t;
  const about = a?.about ?? secAbout(p, company);
  if (!sector && !about) return null;
  const hqSec = p?.city ? `${p.city.toLowerCase().replace(/(^|\s)([a-z])/g, (m, s1, c) => s1 + c.toUpperCase())}${p.region ? `, ${p.region}` : ''}` : null;
  return [t, clean({
    sector, industry: p?.industry, about, aboutSource: a?.about ? 'Wikipedia' : about ? 'SEC' : null, aboutUrl: a?.aboutUrl, tagline: a?.tagline,
    hq: a?.hq ?? hqSec, founded: a?.founded, employees: a?.employees, ceo: a?.ceo, website: p?.website,
  })];
}).filter(Boolean));
console.log(`profiles: ${Object.values(data.profiles).filter((p) => p.sector).length} of ${tracked.length} tickers have a sector, ${Object.values(data.profiles).filter((p) => p.aboutSource === 'Wikipedia').length} a Wikipedia overview`);

// AI analysis: the newest significant events without one, a capped number per run.
{
  const analyses = await readFile(ANALYSIS, 'utf8').then(JSON.parse).catch(() => ({}));
  const live = new Set([...data.events.map((e) => e.id), ...history.map((e) => e.id)]);
  for (const id of Object.keys(analyses)) if (!live.has(id)) delete analyses[id];
  if (!CFG.aiKey) {
    data.sources.ai = { status: 'off', note: 'Add an Anthropic API key as the ANTHROPIC_API_KEY (or MONEYMOVES2027_API_KEY) repository secret to turn on AI analysis.' };
  } else {
    const client = new Anthropic({ apiKey: CFG.aiKey });
    const prices = await readFile(PRICES, 'utf8').then(JSON.parse).catch(() => ({}));
    const todo = pickForAnalysis(data.events, analyses, { limit: CFG.aiPerRun, minValue: CFG.aiMinValue });
    let wrote = 0, skipped = 0, tin = 0, tout = 0, stop = null;
    for (const e of todo) {
      const full = await readFile(`${CFG.quotesDir}/${e.ticker}.json`, 'utf8').then(JSON.parse).catch(() => null);
      const facts = buildFacts(e, { events: data.events, quote: prices[e.ticker] ?? null, full, profile: data.profiles?.[e.ticker] ?? null });
      try {
        const a = await analyze(client, facts, { model: CFG.aiModel, effort: CFG.aiEffort });
        if (!a) { skipped++; analyses[e.id] = { skipped: true, at: now.toISOString() }; continue; }
        const { usage, ...rest } = a;
        tin += usage.in; tout += usage.out;
        analyses[e.id] = { ...rest, at: now.toISOString() };
        wrote++;
      } catch (err) {
        if (err instanceof Anthropic.AuthenticationError) stop = 'the API key was rejected';
        else if (err instanceof Anthropic.PermissionDeniedError) stop = 'the API key is not allowed to use this model';
        else if (err instanceof Anthropic.RateLimitError) stop = 'rate limited; continuing next run';
        else if (err instanceof Anthropic.BadRequestError) stop = `the request was rejected (${err.message})`;
        else if (err instanceof Anthropic.APIError) stop = `API error ${err.status}`;
        else stop = err.message;
        break;
      }
    }
    const total = Object.values(analyses).filter((a) => !a.skipped).length;
    data.sources.ai = stop && !wrote
      ? { status: 'error', note: `AI analysis stopped: ${stop}.`, lastSuccess: prev.sources?.ai?.lastSuccess ?? null }
      : { status: 'ok', note: `${total} analyses on file (${CFG.aiModel}).`, lastSuccess: now.toISOString() };
    console.log(`ai: wrote ${wrote}, skipped ${skipped}, ${total} on file; tokens in ${tin} out ${tout}${stop ? `; stopped: ${stop}` : ''}`);
  }
  data.analysisUrl = CFG.analysisUrl;
  data.ai = { on: !!CFG.aiKey, model: CFG.aiModel };
  await mkdir(dirname(ANALYSIS), { recursive: true });
  await writeFile(ANALYSIS, JSON.stringify(analyses));
}

await mkdir(dirname(DATA), { recursive: true });
await mkdir(dirname(STATE), { recursive: true });
await writeFile(STATE, JSON.stringify(state));
await writeFile(DATA, JSON.stringify(data));
console.log(`Wrote ${data.events.length} events to ${DATA}`);
