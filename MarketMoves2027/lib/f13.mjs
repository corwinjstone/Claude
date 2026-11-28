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
export async function read13F(buf, { tickerOf, tracked, period: wanted = null }) {
  const files = unzip(buf, ['SUBMISSION.TSV', 'COVERPAGE.TSV']);
  const cover = new Map(table(files.get('COVERPAGE.TSV').toString()).map((r) => [r.ACCESSION_NUMBER, r]));
  const subs = table(files.get('SUBMISSION.TSV').toString())
    // Originals, plus amendments that restate the whole report (they replace the original).
    .filter((r) => {
      const c = cover.get(r.ACCESSION_NUMBER) ?? {};
      if (r.SUBMISSIONTYPE === '13F-HR') return !/^Y/i.test(c.ISAMENDMENT ?? '');
      return r.SUBMISSIONTYPE === '13F-HR/A' && /RESTATEMENT/i.test(c.AMENDMENTTYPE ?? '');
    });
  const periods = new Map();
  for (const r of subs) { const p = isoDate(r.PERIODOFREPORT); periods.set(p, (periods.get(p) ?? 0) + 1); }
  // The quarter most filings cover, unless a specific (earlier) quarter is asked for:
  // late filings for the previous quarter land in the next data set.
  const period = wanted ?? [...periods].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  // One filing per manager for the quarter: the latest filed.
  const byCik = new Map();
  for (const r of subs) {
    if (isoDate(r.PERIODOFREPORT) !== period) continue;
    const filed = isoDate(r.FILING_DATE);
    const was = byCik.get(r.CIK);
    if (!was || filed > was.filed) byCik.set(r.CIK, { acc: r.ACCESSION_NUMBER, filed, name: cover.get(r.ACCESSION_NUMBER)?.FILINGMANAGER_NAME ?? r.CIK });
  }
  const accToCik = new Map([...byCik].map(([cik, f]) => [f.acc, cik]));
  const cusipTicker = new Map();
  const holdings = new Map();
  let head = null;
  for await (const line of zipLines(buf, 'INFOTABLE.TSV')) {
    const c = line.split('\t');
    if (!head) { head = Object.fromEntries(c.map((h, i) => [h.trim().toUpperCase(), i])); continue; }
    const cik = accToCik.get(c[head.ACCESSION_NUMBER]);
    if (!cik || c[head.PUTCALL]?.trim() || c[head.SSHPRNAMTTYPE]?.trim() !== 'SH') continue;
    const cusip = c[head.CUSIP]?.trim().toUpperCase().padStart(9, '0');
    if (!cusip) continue;
    if (!cusipTicker.has(cusip)) cusipTicker.set(cusip, tickerOf(c[head.NAMEOFISSUER]) ?? null);
    const t = cusipTicker.get(cusip);
    if (!t || !tracked.has(t)) continue;
    const sh = Number(c[head.SSHPRNAMT]), val = Number(c[head.VALUE]);
    if (!(sh > 0)) continue;
    const h = holdings.get(cusip) ?? { ticker: t, name: c[head.NAMEOFISSUER], holders: new Map() };
    const x = h.holders.get(cik) ?? { sh: 0, val: 0 };
    x.sh += sh; x.val += Number.isFinite(val) ? val : 0;
    h.holders.set(cik, x);
    holdings.set(cusip, h);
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
 * A CUSIP is trusted only if its implied price (value / shares) is within 3x
 * of the stock's recent price, which catches name-matching mistakes.
 */
export function compare13F(now, prev, { priceOf, minValue = 25_000_000, perSide = 5, topHolders = 10 }) {
  const byTicker = new Map();
  const add = (side, q) => {
    for (const [cusip, h] of q.holdings) {
      let sh = 0, val = 0;
      for (const x of h.holders.values()) { sh += x.sh; val += x.val; }
      const implied = sh ? val / sh : null;
      const px = priceOf(h.ticker);
      if (!px || !implied || implied / px > 3 || px / implied > 3) continue;
      const t = byTicker.get(h.ticker) ?? { now: new Map(), prev: new Map(), price: px };
      for (const [cik, x] of h.holders) {
        const m = t[side];
        const y = m.get(cik) ?? { sh: 0, val: 0 };
        y.sh += x.sh; y.val += x.val;
        m.set(cik, y);
      }
      byTicker.set(h.ticker, t);
    }
  };
  add('now', now); add('prev', prev);
  const events = [], holders = {};
  const fmtSh = (n) => Math.round(n).toLocaleString('en-US');
  for (const [ticker, t] of byTicker) {
    const ciks = new Set([...t.now.keys(), ...t.prev.keys()]);
    const moves = [];
    let buyers = 0, sellers = 0, opened = 0, closed = 0, netSh = 0;
    for (const cik of ciks) {
      // Only managers that filed for both quarters: a missing or late filing is not a trade.
      if (!now.filers.has(cik) || !prev.filers.has(cik)) continue;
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
    const pick = (list) => list.filter((m) => m.value >= minValue).sort((x, y) => y.value - x.value).slice(0, perSide);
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
    const top = [...t.now].sort((x, y) => y[1].sh - x[1].sh).slice(0, topHolders)
      .map(([cik, x]) => [filerOf(cik)?.name ?? cik, String(Number(cik)), Math.round(x.sh), Math.round(x.sh * t.price),
        prev.filers.has(cik) ? Math.round(x.sh - (t.prev.get(cik)?.sh ?? 0)) : null]);
    holders[ticker] = { period: now.period, prev: prev.period, funds: t.now.size, buyers, sellers, opened, closed, netShares: Math.round(netSh), top };
  }
  return { events, holders };
}
