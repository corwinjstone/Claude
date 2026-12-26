// node --test mahjong-store/test/   (stand-ins for Stripe and the database; no network, no money)
const test = require('node:test'), assert = require('node:assert'), crypto = require('crypto');
const { makeShop, readEvent, tidyKey } = require('../functions/core');
function world() {
  const sessions = {}, lic = {}, paid = new Set(); let n = 0, last;
  const stripe = async (m, p, q) => {
    if (m === 'POST') { last = q; const id = 'cs_test_' + String(++n).padStart(12, '0'); sessions[id] = { id, status: 'open', payment_status: 'unpaid', payment_intent: 'pi_' + n, metadata: { app: q['metadata[app]'], key: q['metadata[key]'] } }; return { id, url: 'https://checkout/' + id }; }
    const s = sessions[p.split('/').pop()]; if (!s) throw Object.assign(new Error('x'), { status: 404 }); return s;
  };
  const store = {
    async createOnce(k, d) { if (!lic[k]) lic[k] = { ...d, uids: [] }; },
    async addDevice(k, u, max) { const l = lic[k]; if (!l) return 'none'; if (!l.active) return 'off'; if (l.uids.includes(u)) return 'ok'; if (l.uids.length >= max) return 'full'; l.uids.push(u); return 'ok'; },
    async switchOff(pi, k) { const hit = Object.values(lic).filter(l => l.payment === pi); hit.forEach(l => { l.active = false; }); if (!hit.length && k) lic[k] = { active: false, payment: pi, uids: [] }; return hit.flatMap(l => l.uids); },
  };
  const shop = makeShop({ stripe, store, site: 'https://s', grant: async u => paid.add(u), revoke: async u => paid.delete(u) });
  const buy = async (how = 'paid') => { const { url } = await shop.checkout({}); const id = url.split('/').pop(); Object.assign(sessions[id], { status: 'complete', payment_status: how }); return sessions[id]; };
  return { shop, sessions, lic, paid, buy, last: () => last };
}
const code = c => e => e.code === c;
test('charges 99 cents and brings an invited friend back to their table', async () => {
  const w = world(); await w.shop.checkout({ table: 'ABCD' });
  assert.equal(w.last()['line_items[0][price_data][unit_amount]'], 99); assert.match(w.last().success_url, /&table=ABCD$/);
  await w.shop.checkout({ table: '&evil=1' }); assert.doesNotMatch(w.last().success_url, /evil/);
});
test('an unpaid checkout unlocks nothing', async () => {
  const w = world(), { url } = await w.shop.checkout({}), id = url.split('/').pop();
  await assert.rejects(w.shop.claim({ uid: 'a', session: id }), code('not-paid'));
  await assert.rejects(w.shop.claim({ uid: 'a', key: w.sessions[id].metadata.key }), code('bad-key'));
  assert.equal(w.paid.size, 0);
});
test('paid: unlocks the buyer, then a second device by key, typed loosely', async () => {
  const w = world(), s = await w.buy(); const { key } = await w.shop.claim({ uid: 'phone', session: s.id });
  await w.shop.claim({ uid: 'laptop', key: ' ' + key.toLowerCase().replace(/-/g, ' ') });
  assert.deepEqual([...w.paid], ['phone', 'laptop']);
});
test('a free code (100% off) counts as settled', async () => { const w = world(), s = await w.buy('no_payment_required'); await w.shop.claim({ uid: 'a', session: s.id }); assert.ok(w.paid.has('a')); });
test('the webhook alone makes the key work if the buyer closes the tab, and repeats are harmless', async () => {
  const w = world(), s = await w.buy(), e = { type: 'checkout.session.completed', data: { object: s } };
  await w.shop.webhook(e); await w.shop.claim({ uid: 'a', key: s.metadata.key }); await w.shop.webhook(e);
  assert.deepEqual(w.lic[s.metadata.key].uids, ['a']);
});
test('a refund locks every device and the key stays dead', async () => {
  const w = world(), s = await w.buy(); await w.shop.claim({ uid: 'a', session: s.id });
  await w.shop.webhook({ type: 'charge.refunded', data: { object: { refunded: true, payment_intent: s.payment_intent } } });
  assert.equal(w.paid.size, 0); await assert.rejects(w.shop.claim({ uid: 'a', session: s.id }), code('refunded'));
});
test('a refund that arrives first still wins', async () => {
  const w = world(), s = await w.buy();
  await w.shop.webhook({ type: 'charge.refunded', data: { object: { refunded: true, payment_intent: s.payment_intent, metadata: s.metadata } } });
  await w.shop.webhook({ type: 'checkout.session.completed', data: { object: s } });
  await assert.rejects(w.shop.claim({ uid: 'a', key: s.metadata.key }), code('refunded'));
});
test('one key cannot unlock the whole internet', async () => {
  const w = world(), s = await w.buy(); for (let i = 0; i < 10; i++) await w.shop.claim({ uid: 'u' + i, key: (await w.shop.claim({ uid: 'u0', session: s.id })).key });
  await assert.rejects(w.shop.claim({ uid: 'u10', session: s.id }), code('too-many-devices'));
});
test('purchases of other products on the same Stripe account are ignored', async () => { const w = world(), s = await w.buy(); s.metadata = {}; await w.shop.webhook({ type: 'checkout.session.completed', data: { object: s } }); assert.deepEqual(w.lic, {}); });
test('only messages signed by Stripe are believed', () => {
  const raw = Buffer.from('{"type":"x"}'), t = Math.floor(Date.now() / 1000), sig = crypto.createHmac('sha256', 'whsec').update(t + '.' + raw).digest('hex');
  assert.equal(readEvent(raw, `t=${t},v1=${sig}`, 'whsec').type, 'x');
  assert.throws(() => readEvent(Buffer.from('{"type":"y"}'), `t=${t},v1=${sig}`, 'whsec'), code('bad-signature'));
  assert.throws(() => readEvent(raw, `t=${t},v1=${sig}`, 'whsec', Date.now() + 9e5), code('bad-signature'));
  assert.throws(() => readEvent(raw, '', 'whsec'), code('bad-signature')); assert.equal(tidyKey('nope'), null);
});
