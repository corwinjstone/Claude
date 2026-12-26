// core.js — everything about selling the game, with nothing Firebase-specific in it so it can be tested on its own.
// A purchase makes one "play key". Stripe says whether it was paid; the key is what unlocks devices.
const crypto = require('crypto');

const PRICE_CENTS = 99;
const MAX_DEVICES = 10;          // one buyer's phone, tablet, computer, installed copies and cleared browsers
const APP = 'jade-mahjong';      // marks our sessions, in case the same Stripe account sells other things
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // no look-alikes (I, L, O, 0, 1)

const newKey = () => Array.from({ length: 12 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join('').replace(/(.{4})(?=.)/g, '$1-');
const tidyKey = s => {
  const k = String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return k.length === 12 && [...k].every(c => LETTERS.includes(c)) ? k.replace(/(.{4})(?=.)/g, '$1-') : null;
};

class Problem extends Error { constructor(status, code) { super(code); this.status = status; this.code = code; } }

// Stripe signs every message it sends us: "t=<time>,v1=<hmac>". Anything unsigned, altered or old is refused.
function readEvent(raw, header, secret, now = Date.now()) {
  const parts = String(header || '').split(',').map(p => p.split('='));
  const t = (parts.find(p => p[0] === 't') || [])[1], sigs = parts.filter(p => p[0] === 'v1').map(p => p[1] || '');
  if (!secret || !t || Math.abs(now / 1000 - Number(t)) > 300 || Number.isNaN(Number(t))) throw new Problem(400, 'bad-signature');
  const want = Buffer.from(crypto.createHmac('sha256', secret).update(t + '.').update(raw).digest('hex'));
  if (!sigs.some(s => { const b = Buffer.from(s); return b.length === want.length && crypto.timingSafeEqual(b, want); })) throw new Problem(400, 'bad-signature');
  return JSON.parse(raw.toString('utf8'));
}

// stripe(method, path, params) · store: see index.js · grant/revoke(uid) switch a device's access on and off
function makeShop({ stripe, store, grant, revoke, site }) {
  async function checkout({ table }) {
    const key = newKey();
    const t = /^[A-Z]{4}$/.test(table || '') ? table : '';
    const s = await stripe('POST', '/v1/checkout/sessions', {
      mode: 'payment',
      'line_items[0][quantity]': 1,
      'line_items[0][price_data][currency]': 'usd',
      'line_items[0][price_data][unit_amount]': PRICE_CENTS,
      // the key is part of the item's name so that it is printed on the emailed receipt; it does nothing until paid
      'line_items[0][price_data][product_data][name]': 'Mahjong at the Jade Table (play key ' + key + ')',
      allow_promotion_codes: 'true',
      'metadata[app]': APP, 'metadata[key]': key,
      'payment_intent_data[metadata][app]': APP, 'payment_intent_data[metadata][key]': key,
      success_url: site + '/play/?paid={CHECKOUT_SESSION_ID}' + (t ? '&table=' + t : ''),
      cancel_url: t ? site + '/play/?table=' + t : site + '/#buy',
    });
    return { url: s.url };
  }

  const settled = s => s && s.metadata && s.metadata.app === APP && tidyKey(s.metadata.key) && s.status === 'complete' && s.payment_status !== 'unpaid';
  // safe to run any number of times; never switches a refunded key back on
  async function fulfill(session) {
    if (!settled(session)) return null;
    await store.createOnce(session.metadata.key, { active: true, session: session.id, payment: session.payment_intent || null, uids: [] });
    return session.metadata.key;
  }

  async function claim({ uid, session, key }) {
    let k = tidyKey(key);
    if (session) {
      if (!/^cs_[A-Za-z0-9_]{10,200}$/.test(session)) throw new Problem(400, 'not-found');
      const s = await stripe('GET', '/v1/checkout/sessions/' + session).catch(e => { if (e.status === 404) throw new Problem(404, 'not-found'); throw e; });
      k = await fulfill(s);
      if (!k) throw new Problem(402, 'not-paid');
    }
    if (!k) throw new Problem(400, 'bad-key');
    const r = await store.addDevice(k, uid, MAX_DEVICES);     // 'ok' | 'none' | 'off' | 'full'
    if (r === 'none') throw new Problem(404, 'bad-key');
    if (r === 'off') throw new Problem(403, 'refunded');
    if (r === 'full') throw new Problem(409, 'too-many-devices');
    await grant(uid);
    return { key: k };
  }

  async function webhook(event) {
    const o = event.data && event.data.object || {};
    if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') await fulfill(o);
    // a full refund, whoever makes it in Stripe, switches that key and its devices off
    if (event.type === 'charge.refunded' && o.refunded === true && o.payment_intent) {
      // refunds can arrive before the purchase message, so the key is read from the charge as well
      const m = o.metadata && o.metadata.app === APP ? tidyKey(o.metadata.key) : null;
      for (const uid of await store.switchOff(o.payment_intent, m)) await revoke(uid);
    }
    return { received: true };
  }
  return { checkout, claim, webhook };
}
module.exports = { makeShop, readEvent, newKey, tidyKey, Problem, PRICE_CENTS, MAX_DEVICES };
