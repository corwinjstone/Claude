// SEC Form 13F data sets: every institutional manager with $100M+ discloses its
// US stock holdings each quarter, within 45 days of quarter end. The SEC
// publishes one ZIP per filing window; the holdings table (INFOTABLE.tsv) is
// large, so it is streamed. Comparing a manager's shares in two consecutive
// quarters shows which funds bought and sold each stock.

import { createInflateRaw } from 'node:zlib';
import { Readable } from 'node:stream';
import { createInterface } from 'node:readline';
import { isoDate, unzip } from './datasets.mjs';

// Filing windows: Q1 holdings are filed Mar-May, Q2 Jun-Aug, Q3 Sep-Nov, Q4 Dec-Feb.
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const leap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** Filing windows that have closed, newest first: [{ name, end }]. */
export function f13Windows(now, count = 6) {
  const out = [];
  for (let y = now.getUTCFullYear(); y >= now.getUTCFullYear() - 3 && out.length < count; y--) {
    const w = [
      [`01dec${y}-${leap(y + 1) ? 29 : 28}feb${y + 1}`, `${y + 1}-02-${leap(y + 1) ? 29 : 28}`],
      [`01sep${y}-30nov${y}`, `${y}-11-30`],
      [`01jun${y}-31aug${y}`, `${y}-08-31`],
      [`01mar${y}-31may${y}`, `${y}-05-31`],
    ];
    for (const [name, end] of w) if (end < now.toISOString().slice(0, 10) && out.length < count) out.push({ name, end });
  }
  return out;
}
export const f13Urls = (name) => [
  `https://www.sec.gov/files/datastandardsinnovation/data/form-13f-data-sets/${name}_form13f.zip`,
  `https://www.sec.gov/files/structureddata/data/form-13f-data-sets/${name}_form13f.zip`,
];
/** The quarter end before `iso` (a quarter end): 2026-06-30 -> 2026-03-31. */
export function prevQuarterEnd(iso) {
  const y = Number(iso.slice(0, 4)), q = Math.ceil(Number(iso.slice(5, 7)) / 3);
  const [py, pm] = q === 1 ? [y - 1, 12] : [y, (q - 1) * 3]; // end month of the quarter before
  return new Date(Date.UTC(py, pm, 0)).toISOString().slice(0, 10); // day 0 of the next month = last day of pm
}
export const quarterLabel = (iso) => (iso ? `Q${Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1} ${iso.slice(0, 4)}` : '');

/** Stream the lines of one (deflated or stored) ZIP entry without inflating it all at once. */
export async function* zipLines(buf, entry) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('not a zip file');
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = buf.readUInt16LE(eocd + 10); n > 0; n--) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), extra = buf.readUInt16LE(p + 30), comment = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen).split('/').pop().toUpperCase();
    p += 46 + nameLen + extra + comment;
    if (name !== entry.toUpperCase()) continue;
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = Readable.from([buf.subarray(start, start + csize)]);
    const src = method === 8 ? raw.pipe(createInflateRaw()) : raw;
    yield* createInterface({ input: src, crlfDelay: Infinity });
    return;
  }
  throw new Error(`${entry} not in zip`);
}

const table = (text) => {
  const lines = text.split(/\r?\n/).filter(Boolean);
  const head = lines[0].split('\t').map((h) => h.trim().toUpperCase());
  return lines.slice(1).map((l) => { const c = l.split('\t'); const r = {}; head.forEach((h, i) => { r[h] = c[i] ?? ''; }); return r; });
};

/**
 * One 13F data set -> the quarter it mostly covers and, for the stocks we
 * track, each manager's holding: holdings[cusip] = { name, holders: Map(cik -> { sh, val }) }.
 * `tickerOf(issuerName)` maps 13F issuer names to tickers; `tracked` limits memory.
 */
export async function read13F(buf, { tickerOf, tracked, period: wanted = null, cusipMap = new Map() }) {
  const files = unzip(buf, ['SUBMISSION.TSV', 'COVERPAGE.TSV']);
  const cover = new Map(table(files.get('COVERPAGE.TSV').toString()).map((r) => [r.ACCESSION_NUMBER, r]));
  const subs = table(files.get('SUBMISSION.TSV').toString())
    .sort((a, b) => (isoDate(a.FILING_DATE) ?? '').localeCompare(isoDate(b.FILING_DATE) ?? '')) // oldest first, so amendments apply in order
    // Originals, plus amendments that restate the whole report (they replace the original).
    .filter((r) => {
      const c = cover.get(r.ACCESSION_NUMBER) ?? {};
      if (r.SUBMISSIONTYPE === '13F-HR') return !/^Y/i.test(c.ISAMENDMENT ?? '');
      // Restatements replace the report; "new holdings" amendments add positions left out of it.
      return r.SUBMISSIONTYPE === '13F-HR/A' && /RESTATEMENT|NEW HOLDINGS/i.test(c.AMENDMENTTYPE ?? '');
    });
  const periods = new Map();
  for (const r of subs) { const p = isoDate(r.PERIODOFREPORT); periods.set(p, (periods.get(p) ?? 0) + 1); }
  // The quarter most filings cover, unless a specific (earlier) quarter is asked for:
  // late filings for the previous quarter land in the next data set.
  const period = wanted ?? [...periods].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  // A manager's report for the quarter: all of its original filings (large firms can file
  // more than one), or, if it filed a full restatement, the latest restatement alone.
  const byCik = new Map();
  for (const r of subs) {
    if (isoDate(r.PERIODOFREPORT) !== period) continue;
    const filed = isoDate(r.FILING_DATE), acc = r.ACCESSION_NUMBER;
    const f = byCik.get(r.CIK) ?? { accs: new Set(), acc: null, filed: '', restated: false, name: cover.get(acc)?.FILINGMANAGER_NAME ?? r.CIK };
    const restates = r.SUBMISSIONTYPE === '13F-HR/A' && /RESTATEMENT/i.test(cover.get(acc)?.AMENDMENTTYPE ?? '');
    if (restates) Object.assign(f, { accs: new Set([acc]), acc, filed, restated: true });
    else if (!f.restated || r.SUBMISSIONTYPE === '13F-HR/A') {
      f.accs.add(acc);
      if (filed >= f.filed) Object.assign(f, { acc, filed });
    }
    byCik.set(r.CIK, f);
  }
  const accToCik = new Map();
  for (const [cik, f] of byCik) for (const acc of f.accs) accToCik.set(acc, cik);
  // CUSIP -> ticker, shared across the quarters read in one run so a security matched in
  // one quarter is matched in the other. A name that doesn't match isn't cached; the next
  // spelling of the same security gets a try (up to a few).
  const cusipTicker = cusipMap;
  const tried = new Map();
  const holdings = new Map();
  let head = null;
  for await (const line of zipLines(buf, 'INFOTABLE.TSV')) {
    const c = line.split('\t');
    if (!head) { head = Object.fromEntries(c.map((h, i) => [h.trim().toUpperCase(), i])); continue; }
    const cik = accToCik.get(c[head.ACCESSION_NUMBER]);
    if (cik) byCik.get(cik).rows = (byCik.get(cik).rows ?? 0) + 1; // for diagnostics
    if (!cik || c[head.PUTCALL]?.trim() || c[head.SSHPRNAMTTYPE]?.trim() !== 'SH') continue;
    const cusip = c[head.CUSIP]?.trim().toUpperCase().padStart(9, '0');
    if (!cusip) continue;
    if (!cusipTicker.has(cusip)) {
      const names = tried.get(cusip) ?? new Set();
      const nm = c[head.NAMEOFISSUER];
      if (names.size < 5 && !names.has(nm)) {
        names.add(nm); tried.set(cusip, names);
        const t = tickerOf(nm);
        if (t) cusipTicker.set(cusip, t);
      }
    }
    const t = cusipTicker.get(cusip);
    if (!t || !tracked.has(t)) continue;
    const sh = Number(c[head.SSHPRNAMT]), val = Number(c[head.VALUE]);
    if (!(sh > 0)) continue;
    const h = holdings.get(cusip) ?? { ticker: t, name: c[head.NAMEOFISSUER], holders: new Map() };
    const x = h.holders.get(cik) ?? { sh: 0, val: 0, byAcc: new Map() };
    const acc = c[head.ACCESSION_NUMBER];
    const y = x.byAcc.get(acc) ?? { sh: 0, val: 0 };
    y.sh += sh; y.val += Number.isFinite(val) ? val : 0;
    x.byAcc.set(acc, y);
    h.holders.set(cik, x);
    holdings.set(cusip, h);
  }
  // Add up a manager's filings, but count a filing that repeats another's numbers only once.
  for (const h of holdings.values()) {
    for (const x of h.holders.values()) {
      const seen = new Set();
      for (const y of x.byAcc.values()) { const k = `${y.sh}:${y.val}`; if (seen.has(k)) continue; seen.add(k); x.sh += y.sh; x.val += y.val; }
      delete x.byAcc;
    }
  }
  return { period, filers: byCik, holdings };
}

/** Add late filings for `extra`'s quarter to `q`, for managers `q` doesn't have yet. */
export function mergeLate(q, extra) {
  if (!extra || extra.period !== q.period) return q;
  for (const [cik, f] of extra.filers) if (!q.filers.has(cik)) q.filers.set(cik, f);
  const added = new Set([...extra.filers.keys()].filter((cik) => q.filers.get(cik) === extra.filers.get(cik)));
  for (const [cusip, h] of extra.holdings) {
    const into = q.holdings.get(cusip) ?? { ticker: h.ticker, name: h.name, holders: new Map() };
    for (const [cik, x] of h.holders) if (added.has(cik)) into.holders.set(cik, x);
    q.holdings.set(cusip, into);
  }
  return q;
}

/**
 * Two quarters -> per-ticker summaries and the biggest fund moves.
 * A manager's holding counts only if its value per share is within 3x of the
 * stock's recent price, which catches units errors and name-matching mistakes.
 */
export function compare13F(now, prev, { priceOf, closeAt = null, minValue = 25_000_000, perSide = 5, topHolders = 10 }) {
  const byTicker = new Map();
  const add = (side, q) => {
    for (const [cusip, h] of q.holdings) {
      const px = priceOf(h.ticker);
      if (!px) continue;
      // The typical value per share reported for this security this quarter. Far from today's
      // price means the name matched the wrong company; somewhat off can be a stock split.
      const ips = [...h.holders.values()].filter((x) => x.sh && x.val).map((x) => x.val / x.sh).sort((a, b) => a - b);
      const med = ips[Math.floor(ips.length / 2)];
      if (!med || med / px > 20 || px / med > 20) continue;
      const off = (x) => { const ip = x.sh && x.val ? x.val / x.sh : null; return ip && (ip / med > 3 || med / ip > 3); };
      const t = byTicker.get(h.ticker) ?? { now: new Map(), prev: new Map(), price: px, bad: new Set(), med: {} };
      t.med[side] ??= med;
      for (const [cik, x] of h.holders) {
        // A filing whose value per share is far from the price has a units error (for
        // example shares reported 1,000x too high): leave that manager out for this stock.
        if (off(x)) { t.bad.add(cik); continue; }
        const m = t[side];
        const y = m.get(cik) ?? { sh: 0, val: 0 };
        y.sh += x.sh; y.val += x.val;
        m.set(cik, y);
      }
      byTicker.set(h.ticker, t);
    }
  };
  add('now', now); add('prev', prev);
  // Stock splits. The real price move between the quarter ends comes from split-adjusted
  // closes; the reported value per share moves by that much divided by any split. Prices can
  // double in a quarter, so only a gap between the two, of about a whole factor, is a split:
  // then the earlier quarter's share counts go on the new basis (a 10-for-1 split: x10).
  for (const [ticker, t] of byTicker) {
    const cp = closeAt?.(ticker, prev.period), cn = closeAt?.(ticker, now.period);
    if (!cp || !cn || !t.med.prev || !t.med.now) continue;
    const k = (cn / cp) / (t.med.now / t.med.prev);
    const f = k >= 1.8 ? Math.round(k) : k <= 1 / 1.8 ? 1 / Math.round(1 / k) : 1;
    if (f !== 1) { t.split = f; for (const y of t.prev.values()) y.sh *= f; }
  }
  const events = [], holders = {}, diag = [];
  const fmtSh = (n) => Math.round(n).toLocaleString('en-US');
  for (const [ticker, t] of byTicker) {
    // A stock whose holders mostly vanish on one side is a data problem (a name that didn't
    // match, a quarter's file missing it), not a mass exit or mass purchase: no moves for it.
    const lopsided = t.prev.size < 0.5 * t.now.size || t.now.size < 0.5 * t.prev.size;
    const ciks = new Set([...t.now.keys(), ...t.prev.keys()]);
    const moves = [];
    let buyers = 0, sellers = 0, opened = 0, closed = 0, netSh = 0;
    for (const cik of ciks) {
      // Only managers that filed for both quarters: a missing or late filing is not a trade.
      if (!now.filers.has(cik) || !prev.filers.has(cik) || t.bad.has(cik)) continue;
      // A filing with a small fraction of the other quarter's rows is incomplete (the holdings
      // are elsewhere), so this manager's changes can't be measured.
      const ra = prev.filers.get(cik).rows ?? 0, rb = now.filers.get(cik).rows ?? 0;
      if (Math.max(ra, rb) >= 50 && Math.min(ra, rb) < 0.1 * Math.max(ra, rb)) continue;
      const a = t.prev.get(cik)?.sh ?? 0, b = t.now.get(cik)?.sh ?? 0;
      const d = b - a;
      if (!d) continue;
      netSh += d;
      if (d > 0) buyers++; else sellers++;
      if (!a) opened++;
      if (!b) closed++;
      // Valued at the stock's market price: some filings report values in the wrong units.
      moves.push({ cik, a, b, d, value: Math.abs(d) * t.price });
    }
    const filerOf = (cik) => now.filers.get(cik) ?? prev.filers.get(cik);
    const pick = (list) => (lopsided ? [] : list).filter((m) => m.value >= minValue).sort((x, y) => y.value - x.value).slice(0, perSide);
    for (const m of [...pick(moves.filter((x) => x.d > 0)), ...pick(moves.filter((x) => x.d < 0))]) {
      const f = filerOf(m.cik);
      const kind = !m.a ? 'New position' : !m.b ? 'Exited' : m.d > 0 ? 'Added' : 'Trimmed';
      const chg = m.a ? m.d / m.a : null;
      const acc = (m.b ? now : prev).filers.get(m.cik)?.acc ?? f?.acc;
      events.push({
        id: `13f:${now.period}:${ticker}:${Number(m.cik)}`,
        source: '13f',
        time: `${(now.filers.get(m.cik)?.filed ?? now.period)}T21:00:00Z`,
        tradeDate: now.period,
        ticker,
        company: null,
        actor: f?.name ?? m.cik,
        owners: [{ cik: String(Number(m.cik)), name: f?.name ?? m.cik, role: '13F filer' }],
        action: m.d > 0 ? 'buy' : 'sell',
        shares: Math.abs(m.d),
        price: null,
        value: m.value,
        tags: [kind, ...(chg != null && kind !== 'Exited' ? [`${chg > 0 ? '+' : ''}${Math.round(chg * 100)}% position`] : [])],
        kind,
        acc: acc ?? null,
        detail: m.b ? `Holds ${fmtSh(m.b)} shares at ${quarterLabel(now.period)} end` : `Held ${fmtSh(m.a)} shares at ${quarterLabel(prev.period)} end`,
        url: acc ? `https://www.sec.gov/Archives/edgar/data/${Number(m.cik)}/${acc.replace(/-/g, '')}/${acc}-index.htm` : null,
      });
    }
    const top = [...t.now].filter(([cik]) => !t.bad.has(cik)).sort((x, y) => y[1].sh - x[1].sh).slice(0, topHolders)
      .map(([cik, x]) => [filerOf(cik)?.name ?? cik, String(Number(cik)), Math.round(x.sh), Math.round(x.sh * t.price),
        prev.filers.has(cik) ? Math.round(x.sh - (t.prev.get(cik)?.sh ?? 0)) : null]);
    for (const m of moves.filter((x) => !x.a).sort((x, y) => y.value - x.value).slice(0, 2)) {
      if (m.value >= 5e9) diag.push(`${ticker} new position $${(m.value / 1e9).toFixed(1)}B by ${filerOf(m.cik)?.name} (cik ${m.cik}): ${prev.filers.get(m.cik)?.accs?.size ?? 0} prior-quarter filing(s) [${[...(prev.filers.get(m.cik)?.accs ?? [])].join(' ')}] with ${prev.filers.get(m.cik)?.rows ?? 0} holdings rows, filed ${prev.filers.get(m.cik)?.filed}; ${now.filers.get(m.cik)?.accs?.size ?? 0} this quarter with ${now.filers.get(m.cik)?.rows ?? 0} rows`);
    }
    holders[ticker] = { period: now.period, prev: prev.period, funds: t.now.size - [...t.bad].filter((c) => t.now.has(c)).length, buyers, sellers, opened, closed, netShares: Math.round(netSh), top };
  }
  return { events, holders, diag };
}
