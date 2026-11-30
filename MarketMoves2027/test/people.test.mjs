import test from 'node:test';
import assert from 'node:assert/strict';
import { shardOf, roleOf, addToPeople, prunePeople } from '../lib/people.mjs';

const ev = (over) => ({ id: 'f4:0001-26-1:sell', source: 'form4', time: '2026-09-02T21:00:00Z', tradeDate: '2026-08-30', ticker: 'NVDA', company: 'NVIDIA CORP', action: 'sell', shares: 150000, price: 180.6667, value: 27_100_000, tenPct: false, owners: [{ cik: '0001197649', name: 'HUANG JEN HSUN', role: 'Director, President and CEO' }], ...over });

test('roles read like a person would say them', () => {
  assert.equal(roleOf({ director: true, officer: true, title: 'CFO' }), 'Director, CFO');
  assert.equal(roleOf({ tenPct: true }), '10% owner');
  assert.equal(roleOf({ officer: true }), 'Officer');
  assert.equal(shardOf('0001197649'), 49);
});

test('trades are filed under each owner, deduplicated, with roles per ticker', () => {
  const shards = {};
  const n = addToPeople(shards, [
    ev(),
    ev(), // same filing again (live path and data set)
    ev({ id: 'f4:0002-26-9:buy', action: 'buy', value: 200_000 }), // too small
    ev({ id: 'f4:0003-26-1:buy', action: 'buy', value: 300_000, tenPct: true, ticker: 'TINY', owners: [{ cik: '42', name: 'Big Fund LP', role: '10% owner' }] }),
    { id: '13:0004-26-7', source: 'sched13', activist: true, time: '2026-11-25T21:00:00-05:00', ticker: 'CRCW', company: 'Crypto Co', pct: 6, shares: 399872356, owners: [{ cik: '42', name: 'Big Fund LP', role: null }] },
    ev({ owners: [] }),
  ], { minValue: 500_000, tenPctMin: 250_000 });
  assert.equal(n, 3);
  const huang = shards[49]['1197649'];
  assert.equal(huang.n, 'HUANG JEN HSUN');
  assert.deepEqual(huang.r, { NVDA: 'Director, President and CEO' });
  assert.deepEqual(huang.t[0], ['2026-08-30', 'NVDA', 'NVIDIA CORP', 'sell', 150000, 180.6667, 27100000, '0001-26-1', null]);
  const fund = shards[42]['42'];
  assert.deepEqual(fund.t.map((r) => r[3]), ['buy', '13D']);
  assert.equal(fund.t[1][8], 6);
  prunePeople(shards, '2026-09-01');
  assert.equal(shards[49]['1197649'], undefined); // its only trade was before the cutoff
  assert.deepEqual(shards[42]['42'].t.map((r) => r[0]), ['2026-11-25']); // the fund's August buy is pruned
});

test('one 13F filing yields a profile row per stock', () => {
  const shards = {};
  const mk = (ticker) => ({ id: `13f:2026-06-30:${ticker}:1`, source: '13f', acc: '0000001-26-9', tradeDate: '2026-06-30', time: '2026-08-14T21:00:00Z', ticker, action: 'buy', value: 9e8, owners: [{ cik: '1', name: 'BIG FUND', role: '13F filer' }] });
  assert.equal(addToPeople(shards, [mk('NVDA'), mk('AAPL'), mk('NVDA')]), 2);
  assert.deepEqual(shards[1]['1'].t.map((r) => r[1]).sort(), ['AAPL', 'NVDA']);
});
