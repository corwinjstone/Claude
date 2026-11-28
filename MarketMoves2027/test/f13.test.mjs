import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { f13Windows, f13Urls, quarterLabel, read13F, compare13F, zipLines, mergeLate, prevQuarterEnd } from '../lib/f13.mjs';

function makeZip(files) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const [name, text] of files) {
    const data = Buffer.from(text), body = deflateRawSync(data), n = Buffer.from(name);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(offset, 42);
    locals.push(lh, n, body); centrals.push(ch, n); offset += 30 + n.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

const SUB = (p, rows) => ['ACCESSION_NUMBER\tFILING_DATE\tSUBMISSIONTYPE\tCIK\tPERIODOFREPORT', ...rows.map((r) => r.join('\t'))].join('\n');
const COV = (rows) => ['ACCESSION_NUMBER\tREPORTCALENDARORQUARTER\tISAMENDMENT\tFILINGMANAGER_NAME', ...rows.map((r) => r.join('\t'))].join('\n');
const INFO = (rows) => ['ACCESSION_NUMBER\tINFOTABLE_SK\tNAMEOFISSUER\tTITLEOFCLASS\tCUSIP\tFIGI\tVALUE\tSSHPRNAMT\tSSHPRNAMTTYPE\tPUTCALL', ...rows.map((r) => r.join('\t'))].join('\n');
const tickerOf = (n) => ({ 'NVIDIA CORPORATION': 'NVDA', 'APPLE INC': 'AAPL', 'WRONG CO': 'NVDA' })[n] ?? null;

test('filing windows and URLs', () => {
  const w = f13Windows(new Date('2026-11-28T12:00Z'), 3);
  assert.deepEqual(w.map((x) => x.name), ['01jun2026-31aug2026', '01mar2026-31may2026', '01dec2025-28feb2026']);
  assert.match(f13Urls('01jun2026-31aug2026')[0], /datastandardsinnovation\/data\/form-13f-data-sets\/01jun2026-31aug2026_form13f\.zip$/);
  assert.equal(quarterLabel('2026-06-30'), 'Q2 2026');
  assert.deepEqual(['2026-06-30', '2026-03-31', '2026-09-30', '2026-12-31'].map(prevQuarterEnd), ['2026-03-31', '2025-12-31', '2026-06-30', '2026-09-30']);
});

test('read two quarters and report the biggest fund moves', async () => {
  const q1 = makeZip([
    ['SUBMISSION.tsv', SUB('', [['A1', '14-MAY-2026', '13F-HR', '0000001', '31-MAR-2026'], ['B1', '13-MAY-2026', '13F-HR', '0000002', '31-MAR-2026'], ['C1', '15-MAY-2026', '13F-HR', '0000003', '31-MAR-2026']])],
    ['COVERPAGE.tsv', COV([['A1', '03-31-2026', 'N', 'BIG FUND'], ['B1', '03-31-2026', 'N', 'OTHER FUND'], ['C1', '03-31-2026', 'N', 'LEAVING FUND']])],
    ['INFOTABLE.tsv', INFO([
      ['A1', '1', 'NVIDIA CORPORATION', 'COM', '67066G104', '', '1000000000', '5000000', 'SH', ''],
      ['B1', '2', 'NVIDIA CORPORATION', 'COM', '67066G104', '', '400000000', '2000000', 'SH', ''],
      ['C1', '3', 'NVIDIA CORPORATION', 'COM', '67066G104', '', '200000000', '1000000', 'SH', ''],
    ])],
  ]);
  const q2 = makeZip([
    ['SUBMISSION.tsv', SUB('', [['A2', '14-AUG-2026', '13F-HR', '0000001', '30-JUN-2026'], ['B2', '13-AUG-2026', '13F-HR', '0000002', '30-JUN-2026'], ['D2', '12-AUG-2026', '13F-HR', '0000004', '30-JUN-2026'], ['C2', '12-AUG-2026', '13F-HR', '0000003', '30-JUN-2026'],
      ['L1', '20-JUN-2026', '13F-HR', '0000006', '31-MAR-2026'], ['L2', '13-AUG-2026', '13F-HR', '0000006', '30-JUN-2026'], ['G2', '13-AUG-2026', '13F-HR', '0000007', '30-JUN-2026'], ['M2', '13-AUG-2026', '13F-HR', '0000008', '30-JUN-2026'], ['N2', '14-AUG-2026', '13F-HR', '0000008', '30-JUN-2026'], ['U2', '14-AUG-2026', '13F-HR', '0000009', '30-JUN-2026'], ['E2', '15-AUG-2026', '13F-HR/A', '0000005', '30-JUN-2026']])],
    ['COVERPAGE.tsv', COV([['A2', '', 'N', 'BIG FUND'], ['B2', '', 'N', 'OTHER FUND'], ['D2', '', 'N', 'NEW FUND'], ['C2', '', 'N', 'LEAVING FUND'], ['L1', '', 'N', 'LATE FUND'], ['L2', '', 'N', 'LATE FUND'], ['G2', '', 'N', 'GHOST FUND'], ['M2', '', 'N', 'TWO PART FUND'], ['N2', '', 'N', 'TWO PART FUND'], ['U2', '', 'N', 'UNITS FUND'], ['E2', '', 'Y', 'AMENDER']])],
    ['INFOTABLE.tsv', INFO([
      ['A2', '1', 'NVIDIA CORPORATION', 'COM', '67066G104', '', '1400000000', '7000000', 'SH', ''],
      ['B2', '2', 'NVIDIA CORPORATION', 'COM', '67066G104', '', '300000000', '1500000', 'SH', ''],
      ['D2', '3', 'NVIDIA CORPORATION', 'COM', '67066G104', '', '600000000', '3000000', 'SH', ''],
      ['C2', '7', 'APPLE INC', 'COM', '037833100', '', '2000', '10', 'SH', ''],
      ['L1', '8', 'NVIDIA CORPORATION', 'COM', '67066G104', '', '800000000', '4000000', 'SH', ''],
      ['L2', '9', 'NVIDIA CORPORATION', 'COM', '67066G104', '', '800000000', '4000000', 'SH', ''],
      ['G2', '10', 'NVIDIA CORPORATION', 'COM', '67066G104', '', '1800000000', '9000000', 'SH', ''],
      ['M2', '11', 'NVIDIA CORPORATION', 'COM', '67066G104', '', '100000000', '500000', 'SH', ''],
      ['N2', '12', 'NVIDIA CORPORATION', 'COM', '67066G104', '', '100000000', '500000', 'SH', ''],
      ['U2', '13', 'NVIDIA CORPORATION', 'COM', '67066G104', '', '1000000000', '5000000000', 'SH', ''],
      ['A2', '4', 'NVIDIA CORPORATION', 'CALL', '67066G104', '', '999', '9', 'SH', 'Call'], // options are skipped
      ['A2', '5', 'WRONG CO', 'COM', '999999999', '', '1000', '1000', 'SH', ''], // implied $1 vs $200: rejected
      ['A2', '6', 'APPLE INC', 'COM', '037833100', '', '100', '1', 'PRN', ''], // bonds skipped
    ])],
  ]);
  const tracked = new Set(['NVDA', 'AAPL']);
  const prev = mergeLate(await read13F(q1, { tickerOf, tracked }), await read13F(q2, { tickerOf, tracked, period: '2026-03-31' }));
  const now = await read13F(q2, { tickerOf, tracked });
  assert.equal(now.period, '2026-06-30');
  assert.equal(now.filers.size, 8); // the late Q1 filing and the partial amendment are left out
  assert.deepEqual(now.holdings.get('67066G104').holders.get('0000008'), { sh: 500000, val: 100000000 }); // repeated filing counted once
  assert.ok(prev.filers.has('0000006')); // LATE FUND's Q1 filing came in the Q2 data set
  const { events, holders } = compare13F(now, prev, { priceOf: () => 200, minValue: 50_000_000 });
  const by = Object.fromEntries(events.map((e) => [e.actor, e]));
  // NEW FUND and GHOST FUND filed no Q1 report: missing filings are not trades. LATE FUND held steady.
  assert.deepEqual(Object.keys(by).sort(), ['BIG FUND', 'LEAVING FUND', 'OTHER FUND']);
  assert.equal(by['BIG FUND'].action, 'buy');
  assert.deepEqual(by['BIG FUND'].tags, ['Added', '+40% position']);
  assert.equal(by['BIG FUND'].value, 2_000_000 * 200);
  assert.equal(by['LEAVING FUND'].kind, 'Exited');
  assert.equal(by['OTHER FUND'].kind, 'Trimmed');
  assert.equal(by['BIG FUND'].owners[0].cik, '1');
  assert.equal(by['BIG FUND'].time, '2026-08-14T21:00:00Z');
  assert.equal(by['BIG FUND'].acc, 'A2');
  assert.equal(by['LEAVING FUND'].acc, 'C1'); // an exit links to the last filing that showed the stake
  assert.equal(by['LEAVING FUND'].value, 1_000_000 * 200); // valued at market price
  const h = holders.NVDA;
  assert.equal(h.funds, 6); // UNITS FUND (5 billion shares at $0.20 each) is left out
  assert.deepEqual([h.buyers, h.sellers, h.opened, h.closed, h.netShares], [1, 2, 0, 1, 500_000]); // +2M -0.5M -1M
  assert.deepEqual(h.top[0], ['GHOST FUND', '7', 9000000, 1800000000, null]); // no Q1 report: change unknown
  assert.ok(!h.top.some((r) => r[0] === 'UNITS FUND'));
  assert.deepEqual(h.top[1], ['BIG FUND', '1', 7000000, 1400000000, 2000000]);
  assert.equal(holders.AAPL.funds, 1); // LEAVING FUND's new small Apple holding

  const lines = [];
  for await (const l of zipLines(q2, 'COVERPAGE.TSV')) lines.push(l);
  assert.equal(lines.length, 12); // header + 11 cover pages
});

test('incomplete filings, lopsided stocks, holdings amendments and shared name matches', async () => {
  const rowsFor = (acc, n, cusip = '67066G104', name = 'NVIDIA CORPORATION', sh = 1000) =>
    Array.from({ length: n }, (_, i) => [acc, String(i), i ? 'FILLER CO' : name, 'COM', i ? `F${String(i).padStart(8, '0')}` : cusip, '', String(sh * 200), String(sh), 'SH', '']);
  const q = (period, filed, subs, info) => makeZip([
    ['SUBMISSION.tsv', SUB('', subs.map(([acc, cik, type = '13F-HR']) => [acc, filed, type, cik, period]))],
    ['COVERPAGE.tsv', COV(subs.map(([acc, cik, type, amend = '']) => [acc, '', type === '13F-HR/A' ? 'Y' : 'N', `FUND ${cik}`]).map((r, i) => [...r.slice(0, 3), r[3]]))],
    ['INFOTABLE.tsv', INFO(info)],
  ]);
  // FUND 1: Q1 report has 1 row (the rest is elsewhere), Q2 has 60. FUND 2: steady holder that adds.
  const q1 = q('31-MAR-2026', '14-MAY-2026', [['A1', '1'], ['B1', '2']], [...rowsFor('A1', 1, 'ZZZZZZZZZ', 'OTHER'), ...rowsFor('B1', 1, '67066G104', 'NVIDIA CORP', 1000)]);
  const q2 = q('30-JUN-2026', '14-AUG-2026', [['A2', '1'], ['B2', '2']], [...rowsFor('A2', 60, '67066G104', 'NVIDIA CORPORATION', 500000), ...rowsFor('B2', 1, '67066G104', 'NVIDIA CORPORATION', 400000)]);
  const tracked = new Set(['NVDA']);
  const cusipMap = new Map();
  const tickerOf = (n) => (n === 'NVIDIA CORPORATION' ? 'NVDA' : null); // the Q1 spelling "NVIDIA CORP" does not match on its own
  const now = await read13F(q2, { tickerOf, tracked, cusipMap });
  const prev = await read13F(q1, { tickerOf, tracked, cusipMap });
  assert.equal(prev.holdings.get('67066G104').holders.size, 1); // matched through the CUSIP learned from Q2
  const { events } = compare13F(now, prev, { priceOf: () => 200, minValue: 1 });
  assert.deepEqual(events.map((e) => e.actor), ['FUND 2']); // FUND 1's 1-row Q1 report can't be compared

  // A stock whose holders vanish on one side produces no moves at all.
  const q2b = q('30-JUN-2026', '14-AUG-2026', [['A2', '1'], ['B2', '2'], ['C2', '3'], ['D2', '4']],
    ['A2', 'B2', 'C2', 'D2'].flatMap((a) => rowsFor(a, 1, '67066G104', 'NVIDIA CORPORATION', 1000)));
  const q1b = q('31-MAR-2026', '14-MAY-2026', [['A1', '1'], ['B1', '2'], ['C1', '3'], ['D1', '4']],
    [...rowsFor('A1', 1, '67066G104', 'NVIDIA CORPORATION', 900), ...['B1', 'C1', 'D1'].flatMap((a) => rowsFor(a, 1, 'QQQQQQQQQ', 'OTHER'))]);
  const lop = compare13F(await read13F(q2b, { tickerOf, tracked }), await read13F(q1b, { tickerOf, tracked }), { priceOf: () => 200, minValue: 1 });
  assert.equal(lop.events.length, 0);
});

test('a "new holdings" amendment adds to the report; a restatement replaces it', async () => {
  const zip = makeZip([
    ['SUBMISSION.tsv', SUB('', [['O1', '10-AUG-2026', '13F-HR', '1', '30-JUN-2026'], ['N1', '20-AUG-2026', '13F-HR/A', '1', '30-JUN-2026'], ['O2', '10-AUG-2026', '13F-HR', '2', '30-JUN-2026'], ['R2', '25-AUG-2026', '13F-HR/A', '2', '30-JUN-2026']])],
    ['COVERPAGE.tsv', ['ACCESSION_NUMBER\tISAMENDMENT\tAMENDMENTTYPE\tFILINGMANAGER_NAME', 'O1\tN\t\tA', 'N1\tY\tNEW HOLDINGS\tA', 'O2\tN\t\tB', 'R2\tY\tRESTATEMENT\tB'].join('\n')],
    ['INFOTABLE.tsv', INFO([['O1', '1', 'NVIDIA CORPORATION', 'COM', '67066G104', '', '200', '1', 'SH', ''], ['N1', '2', 'NVIDIA CORPORATION', 'COM', '67066G104', '', '400', '2', 'SH', ''],
      ['O2', '3', 'NVIDIA CORPORATION', 'COM', '67066G104', '', '200', '1', 'SH', ''], ['R2', '4', 'NVIDIA CORPORATION', 'COM', '67066G104', '', '1000', '5', 'SH', '']])],
  ]);
  const r = await read13F(zip, { tickerOf, tracked: new Set(['NVDA']) });
  const h = r.holdings.get('67066G104').holders;
  assert.equal(h.get('1').sh, 3); // original 1 + new holdings 2
  assert.equal(h.get('2').sh, 5); // restatement only
});

test('a stock split between quarters is not read as every fund buying', async () => {
  const rows = (acc, sh, val) => [[acc, '1', 'NVIDIA CORPORATION', 'COM', '67066G104', '', String(val), String(sh), 'SH', '']];
  const mk = (period, filed, list) => makeZip([
    ['SUBMISSION.tsv', SUB('', list.map(([acc, cik]) => [acc, filed, '13F-HR', cik, period]))],
    ['COVERPAGE.tsv', COV(list.map(([acc, cik]) => [acc, '', 'N', `FUND ${cik}`]))],
    ['INFOTABLE.tsv', INFO(list.flatMap(([acc, , sh, val]) => rows(acc, sh, val)))],
  ]);
  // 10-for-1 split: $2,000 a share before, $200 after. FUND 1 kept its stake, FUND 2 added 10%.
  const q1 = mk('31-MAR-2026', '14-MAY-2026', [['A1', '1', 1000, 2_000_000], ['B1', '2', 1000, 2_000_000]]);
  const q2 = mk('30-JUN-2026', '14-AUG-2026', [['A2', '1', 10000, 2_000_000], ['B2', '2', 11000, 2_200_000]]);
  const tickerOf = () => 'NVDA', tracked = new Set(['NVDA']);
  // Split-adjusted closes are flat (the stock didn't really move), so the 10x drop in value per share is a split.
  const flat = () => 200;
  const { events, holders } = compare13F(await read13F(q2, { tickerOf, tracked }), await read13F(q1, { tickerOf, tracked }), { priceOf: () => 200, closeAt: flat, minValue: 1 });
  assert.deepEqual(events.map((e) => [e.actor, e.shares]), [['FUND 2', 1000]]);
  assert.deepEqual([holders.NVDA.buyers, holders.NVDA.sellers], [1, 0]);

  // A real tripling of the price is not a split: share counts stay as reported.
  const up1 = mk('31-MAR-2026', '14-MAY-2026', [['A1', '1', 1000, 200_000], ['B1', '2', 1000, 200_000]]);
  const up2 = mk('30-JUN-2026', '14-AUG-2026', [['A2', '1', 1000, 600_000], ['B2', '2', 1100, 660_000]]);
  const real = compare13F(await read13F(up2, { tickerOf, tracked }), await read13F(up1, { tickerOf, tracked }), {
    priceOf: () => 600, closeAt: (t, d) => (d === '2026-03-31' ? 200 : 600), minValue: 1,
  });
  assert.deepEqual(real.events.map((e) => [e.actor, e.shares]), [['FUND 2', 100]]);
});
