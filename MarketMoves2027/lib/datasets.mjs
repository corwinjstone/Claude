// SEC "Insider Transactions Data Sets": one ZIP per quarter holding every
// Form 3/4/5 as tab-separated tables. Used to fill a year of history without
// downloading each filing.
//   https://www.sec.gov/dera/data/form-345

import { inflateRawSync } from 'node:zlib';
import { cleanSymbol } from './parse.mjs';
import { filingUrls } from './sec.mjs';
import { roleOf } from './people.mjs';

// The SEC publishes the newest quarters under one folder and moves older ones to the archive folder.
export const datasetUrls = (q) => [
  `https://www.sec.gov/files/datastandardsinnovation/data/insider-transactions-data-sets/${q}_form345.zip`,
  `https://www.sec.gov/files/structureddata/data/insider-transactions-data-sets/${q}_form345.zip`,
];

/** Quarters ("2026q3") that overlap the last `days` days and have ended. */
export function quartersBack(now, days) {
  const out = [];
  const start = new Date(now - days * 864e5);
  let y = now.getUTCFullYear(), q = Math.floor(now.getUTCMonth() / 3) + 1;
  for (;;) {
    q--; if (q === 0) { q = 4; y--; }
    const end = new Date(Date.UTC(y, q * 3, 0));
    if (end < start) break;
    out.push(`${y}q${q}`);
  }
  return out;
}
export const quarterEnd = (key) => {
  const [y, q] = key.split('q').map(Number);
  return new Date(Date.UTC(y, q * 3, 0)).toISOString().slice(0, 10);
};

/** Minimal ZIP reader (stored or deflated entries, no ZIP64): name -> Buffer. */
export function unzip(buf, wanted = null) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not a zip file');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = new Map();
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('bad zip directory');
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen).split('/').pop();
    p += 46 + nameLen + extraLen + commentLen;
    if (wanted && !wanted.includes(name.toUpperCase())) continue;
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + csize);
    out.set(name.toUpperCase(), method === 0 ? Buffer.from(raw) : method === 8 ? inflateRawSync(raw) : (() => { throw new Error(`zip method ${method}`); })());
  }
  return out;
}

/** Tab-separated table with a header row -> iterator of row objects (upper-case keys). */
export function* tsv(text) {
  let i = 0;
  const next = () => { const j = text.indexOf('\n', i); const line = text.slice(i, j < 0 ? undefined : j); i = j < 0 ? text.length : j + 1; return line.replace(/\r$/, ''); };
  const head = next().split('\t').map((h) => h.trim().toUpperCase());
  while (i < text.length) {
    const line = next();
    if (!line) continue;
    const cells = line.split('\t');
    const row = {};
    head.forEach((h, k) => { row[h] = cells[k] ?? ''; });
    yield row;
  }
}

const MONTHS = { JAN: '01', FEB: '02', MAR: '03', APR: '04', MAY: '05', JUN: '06', JUL: '07', AUG: '08', SEP: '09', OCT: '10', NOV: '11', DEC: '12' };
/** "31-MAR-2026" or "2026-03-31" -> "2026-03-31". */
export function isoDate(s) {
  const t = String(s ?? '').trim();
  const m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})/.exec(t);
  if (m) return `${m[3]}-${MONTHS[m[2].toUpperCase()]}-${m[1].padStart(2, '0')}`;
  return /^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 10) : null;
}

/**
 * The three tables -> tape events in the same shape and with the same ids as
 * the live Form 4 path (so the two deduplicate). Only open-market purchases
 * and sales, rolled up per filing and direction, at or above `minValue`
 * (`tenPctMin` for 10% owners).
 */
export function datasetEvents(files, { minValue = 1_000_000, tenPctMin = 250_000, since = '0000-00-00' } = {}) {
  const subs = new Map();
  for (const r of tsv(files.submission)) {
    if (!/^4(\/A)?$/.test(r.DOCUMENT_TYPE)) continue;
    const date = isoDate(r.FILING_DATE);
    if (!date || date < since) continue;
    subs.set(r.ACCESSION_NUMBER, { date, cik: r.ISSUERCIK, name: r.ISSUERNAME, ticker: cleanSymbol(r.ISSUERTRADINGSYMBOL), plan: /^(1|true|y)/i.test(r.AFF10B5ONE ?? '') });
  }
  const owners = new Map();
  for (const r of tsv(files.owner)) {
    if (!subs.has(r.ACCESSION_NUMBER)) continue;
    const list = owners.get(r.ACCESSION_NUMBER) ?? [];
    const rel = String(r.RPTOWNER_RELATIONSHIP ?? '');
    list.push({ cik: r.RPTOWNERCIK ? String(Number(r.RPTOWNERCIK)) : null, name: r.RPTOWNERNAME, tenPct: /TenPercent/i.test(rel), director: /Director/i.test(rel), officer: /Officer/i.test(rel), title: r.RPTOWNER_TITLE || null });
    owners.set(r.ACCESSION_NUMBER, list);
  }
  const groups = new Map();
  for (const r of tsv(files.trans)) {
    const action = r.TRANS_CODE === 'P' ? 'buy' : r.TRANS_CODE === 'S' ? 'sell' : null;
    if (!action || !subs.has(r.ACCESSION_NUMBER)) continue;
    const shares = Number(r.TRANS_SHARES), price = Number(r.TRANS_PRICEPERSHARE);
    if (!(shares > 0) || !(price > 0)) continue;
    const key = `${r.ACCESSION_NUMBER}:${action}`;
    const g = groups.get(key) ?? { acc: r.ACCESSION_NUMBER, action, shares: 0, value: 0, date: '', after: null };
    g.shares += shares; g.value += shares * price;
    const d = isoDate(r.TRANS_DATE) ?? '';
    if (d >= g.date) { g.date = d; const a = Number(r.SHRS_OWND_FOLWNG_TRANS); g.after = Number.isFinite(a) && r.SHRS_OWND_FOLWNG_TRANS !== '' ? a : g.after; }
    groups.set(key, g);
  }
  const events = [];
  for (const g of groups.values()) {
    const s = subs.get(g.acc);
    const os = owners.get(g.acc) ?? [];
    const tenPct = os.some((o) => o.tenPct);
    if (g.value < (tenPct ? tenPctMin : minValue) || g.value > 2e10) continue; // over $20B is a filing error
    const lead = os[0] ?? {};
    const tags = [tenPct && '10% owner', os.some((o) => o.director) && 'Director', os.some((o) => o.officer) && (lead.title || 'Officer'), s.plan && 'Planned (10b5-1)'].filter(Boolean);
    events.push({
      id: `f4:${g.acc}:${g.action}`,
      source: 'form4',
      time: `${s.date}T21:00:00Z`,
      tradeDate: g.date || null,
      ticker: s.ticker,
      cik: s.cik ? String(Number(s.cik)) : null,
      company: s.name,
      actor: os.map((o) => o.name).filter(Boolean).slice(0, 2).join(', ') + (os.length > 2 ? ` +${os.length - 2}` : ''),
      action: g.action,
      shares: g.shares,
      price: g.value / g.shares,
      value: g.value,
      tags,
      tenPct,
      plan: s.plan,
      owners: os.map((o) => ({ cik: o.cik, name: o.name, role: roleOf(o) })),
      detail: g.after != null ? `Holds ${Math.round(g.after).toLocaleString('en-US')} after` : '',
      url: filingUrls(s.cik || '0', g.acc).indexUrl,
    });
  }
  return events;
}
