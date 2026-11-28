import test from 'node:test';
import assert from 'node:assert/strict';
import { shoUrl, parseSho, ingestDay, pruneVol, weekdaysBetween, spikeEvent } from '../lib/offex.mjs';

const FILE = `Date|Symbol|ShortVolume|ShortExemptVolume|TotalVolume|Market
20261125|AAPL|9758284.194435|27391.310000|16888251.033617|B,Q,N
20261125|NVDA|62739216.368559|432715|164628520.890395|B,Q,N
20261125|ZERO|0|0|0|Q
12376`;

test('FINRA file parses; zero-volume and footer rows are skipped', () => {
  assert.equal(shoUrl('2026-11-25'), 'https://cdn.finra.org/equity/regsho/daily/CNMSshvol20261125.txt');
  const { date, rows } = parseSho(FILE);
  assert.equal(date, '2026-11-25');
  assert.deepEqual(rows.get('NVDA'), [164628521, 62739216]); // fractional shares round
  assert.equal(rows.size, 2);
  assert.throws(() => parseSho('nonsense'), /header/);
});

test('spikes need enough history and 3x the average', () => {
  const vol = {};
  const days = weekdaysBetween('2026-10-30', '2026-11-13'); // 10 weekdays
  assert.equal(days.length, 10);
  for (const d of days) ingestDay(vol, d, new Map([['AAA', [1_000_000, 400_000]], ['BBB', [1_000_000, 0]]]));
  const spikes = ingestDay(vol, '2026-11-16', new Map([['AAA', [3_500_000, 1_750_000]], ['BBB', [2_500_000, 0]], ['NEW', [9_000_000, 0]]]));
  assert.deepEqual(spikes.map((s) => s.sym), ['AAA']); // BBB only 2.5x; NEW has no history
  assert.equal(spikes[0].ratio, 3.5);
  assert.equal(ingestDay(vol, '2026-11-16', new Map([['AAA', [9e9, 0]]])).length, 0); // same day twice is ignored
  assert.equal(vol.AAA.t.length, 11);
  for (const d of weekdaysBetween('2026-11-16', '2026-12-14')) ingestDay(vol, d, new Map([['AAA', [1, 0]]]));
  assert.equal(vol.AAA.t.length, 20); // rolling window
  pruneVol(vol, '2026-12-01');
  assert.deepEqual(Object.keys(vol), ['AAA']);

  const e = spikeEvent(spikes[0], { name: 'Aaa Corp', price: 10 });
  assert.equal(e.id, 'ox:2026-11-16:AAA');
  assert.equal(e.value, 35_000_000);
  assert.deepEqual(e.tags, ['3.5× normal', '50% short']);
  assert.equal(e.action, 'spike');
  assert.equal(e.price, null); // a volume total, not a trade at a price
  assert.equal(spikeEvent(spikes[0]).company, null);
});
