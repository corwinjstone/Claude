import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { quartersBack, quarterEnd, datasetUrls, unzip, tsv, isoDate, datasetEvents } from '../lib/datasets.mjs';

// Build a real ZIP (one deflated, one stored entry) to exercise the reader.
function makeZip(files) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const [name, text, method] of files) {
    const data = Buffer.from(text);
    const body = method === 8 ? deflateRawSync(data) : data;
    const n = Buffer.from(name);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(method, 8); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(method, 10); ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(offset, 42);
    locals.push(lh, n, body); centrals.push(ch, n);
    offset += 30 + n.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

test('quarters covering the last year, newest first', () => {
  assert.deepEqual(quartersBack(new Date('2026-11-28T12:00Z'), 365), ['2026q3', '2026q2', '2026q1', '2025q4']);
  assert.equal(quarterEnd('2026q3'), '2026-09-30');
  assert.equal(quarterEnd('2025q4'), '2025-12-31');
  assert.deepEqual(datasetUrls('2026q3').map((u) => u.split('/files/')[1].split('/')[0]), ['datastandardsinnovation', 'structureddata']);
});

test('zip reader handles deflated and stored entries', () => {
  const z = unzip(makeZip([['2026q3/SUBMISSION.tsv', 'A\tB\n1\t2\n', 8], ['NOTES.txt', 'hello', 0]]));
  assert.equal(z.get('SUBMISSION.TSV').toString(), 'A\tB\n1\t2\n');
  assert.equal(z.get('NOTES.TXT').toString(), 'hello');
  assert.equal(unzip(makeZip([['X.tsv', 'x', 8], ['Y.tsv', 'y', 8]]), ['Y.TSV']).size, 1);
});

test('dates and tables', () => {
  assert.equal(isoDate('31-MAR-2026'), '2026-03-31');
  assert.equal(isoDate('5-Nov-2026'), '2026-11-05');
  assert.equal(isoDate('2026-11-05'), '2026-11-05');
  assert.deepEqual([...tsv('a\tb\r\n1\t\n\n3\t4')], [{ A: '1', B: '' }, { A: '3', B: '4' }]);
});

const SUB = ['ACCESSION_NUMBER\tFILING_DATE\tDOCUMENT_TYPE\tISSUERCIK\tISSUERNAME\tISSUERTRADINGSYMBOL\tAFF10B5ONE',
  '0001-26-1\t02-SEP-2026\t4\t1045810\tNVIDIA CORP\tNVDA\t1',
  '0001-26-2\t03-SEP-2026\t4\t320193\tApple Inc.\tAAPL',
  '0001-26-3\t04-SEP-2026\t3\t320193\tApple Inc.\tAAPL',
  '0001-26-4\t05-SEP-2026\t4\t999\tTiny Co\tTINY'].join('\n');
const OWN = ['ACCESSION_NUMBER\tRPTOWNERCIK\tRPTOWNERNAME\tRPTOWNER_RELATIONSHIP\tRPTOWNER_TITLE',
  '0001-26-1\t1\tHuang Jen Hsun\tDirector,Officer\tPresident and CEO',
  '0001-26-2\t2\tCook Timothy D\tOfficer\tChief Executive Officer',
  '0001-26-4\t4\tBig Fund LP\tTenPercentOwner\t'].join('\n');
const TRANS = ['ACCESSION_NUMBER\tTRANS_DATE\tTRANS_CODE\tTRANS_SHARES\tTRANS_PRICEPERSHARE\tTRANS_ACQUIRED_DISP_CD\tSHRS_OWND_FOLWNG_TRANS',
  '0001-26-1\t29-AUG-2026\tS\t100000\t180\tD\t70000000',
  '0001-26-1\t30-AUG-2026\tS\t50000\t182\tD\t69950000',
  '0001-26-1\t30-AUG-2026\tM\t50000\t10\tA\t70000000',
  '0001-26-2\t01-SEP-2026\tS\t1000\t230\tD\t3000000',
  '0001-26-3\t01-SEP-2026\tP\t9000000\t200\tA\t1',
  '0001-26-4\t02-SEP-2026\tP\t30000\t10\tA\t5000000'].join('\n');

test('data set rows become tape events with live-path ids', () => {
  const ev = datasetEvents({ submission: SUB, owner: OWN, trans: TRANS }, { minValue: 1_000_000, tenPctMin: 250_000 });
  const by = Object.fromEntries(ev.map((e) => [e.ticker, e]));
  assert.deepEqual(Object.keys(by).sort(), ['NVDA', 'TINY']); // AAPL $230K too small; the Form 3 is ignored
  assert.equal(by.NVDA.id, 'f4:0001-26-1:sell');
  assert.equal(by.NVDA.shares, 150000);
  assert.equal(by.NVDA.value, 100000 * 180 + 50000 * 182);
  assert.equal(by.NVDA.tradeDate, '2026-08-30');
  assert.equal(by.NVDA.time, '2026-09-02T21:00:00Z');
  assert.deepEqual(by.NVDA.tags, ['Director', 'President and CEO', 'Planned (10b5-1)']);
  assert.equal(by.NVDA.plan, true);
  assert.equal(by.TINY.plan, false);
  assert.equal(by.NVDA.detail, 'Holds 69,950,000 after');
  assert.match(by.NVDA.url, /edgar\/data\/1045810\/0001261\/0001-26-1-index\.htm$/);
  assert.deepEqual(by.NVDA.owners, [{ cik: '1', name: 'Huang Jen Hsun', role: 'Director, President and CEO' }]);
  assert.equal(by.TINY.tenPct, true); // $300K buy kept because the buyer owns 10%+
  assert.equal(datasetEvents({ submission: SUB, owner: OWN, trans: TRANS }, { since: '2026-09-06' }).length, 0); // every filing predates the cutoff
});
