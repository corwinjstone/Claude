import test from 'node:test';
import assert from 'node:assert/strict';
import { compactPrices } from '../lib/prices.mjs';

test('a year of closes: sparse beyond the last 60 days, daily after', () => {
  const now = Math.floor(Date.now() / 1000);
  const daily = Array.from({ length: 400 }, (_, i) => [now - (399 - i) * 86400, 100 + i / 3]);
  const c = compactPrices({ daily, price: 233.456789, asOf: '2026-11-27T21:00:00Z' });
  assert.equal(c.p, 233.457);
  assert.equal(c.a, '2026-11-27T21:00:00Z');
  const inYear = daily.filter(([t]) => Math.floor(t / 86400) >= Math.floor(now / 86400) - 365).length;
  assert.equal(c.s.length, Math.ceil((inYear - 60) / 5) + 60);
  assert.equal(c.s.at(-1)[0], Math.floor(now / 86400));
  assert.ok(c.s.every((x, i, a) => i === 0 || x[0] > a[i - 1][0]), 'days ascend');
  assert.equal(compactPrices({ daily: [] }), null);
  assert.deepEqual(compactPrices({ daily: [], price: 5 }).s, []);
});
