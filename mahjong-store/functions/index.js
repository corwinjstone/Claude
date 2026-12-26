// index.js — the shop's web addresses, on Firebase Cloud Functions. Reached at /api/... on the website.
//   POST /api/checkout  starts a Stripe payment page
//   POST /api/claim     unlocks this device, with a finished payment or a play key
//   POST /api/stripe    messages from Stripe (paid, refunded)
const { onRequest } = require('firebase-functions/v2/https');
const { defineSecret, defineString } = require('firebase-functions/params');
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { makeShop, readEvent, Problem } = require('./core');

initializeApp();
const KEY = defineSecret('STRIPE_SECRET_KEY'), HOOK = defineSecret('STRIPE_WEBHOOK_SECRET');
const SITE = defineString('SITE_URL', { default: 'https://cs-mahjong.web.app' });
const licenses = () => getFirestore().collection('licenses');

const store = {
  async createOnce(key, data) {
    await licenses().doc(key).create({ ...data, at: FieldValue.serverTimestamp() }).catch(e => { if (e.code !== 6) throw e; });   // 6 = already there
  },
  addDevice(key, uid, max) {
    const ref = licenses().doc(key);
    return getFirestore().runTransaction(async tx => {
      const s = await tx.get(ref); if (!s.exists) return 'none';
      const d = s.data(); if (!d.active) return 'off';
      if (d.uids.includes(uid)) return 'ok';
      if (d.uids.length >= max) return 'full';
      tx.update(ref, { uids: FieldValue.arrayUnion(uid) }); return 'ok';
    });
  },
  async switchOff(payment, key) {
    const uids = [], q = await licenses().where('payment', '==', payment).get();
    for (const d of q.docs) { uids.push(...d.data().uids); await d.ref.update({ active: false }); }
    if (q.empty && key) await licenses().doc(key).set({ active: false, payment, uids: [] });
    return uids;
  },
};
async function stripe(method, path, params) {
  const r = await fetch('https://api.stripe.com' + path, {
    method, headers: { Authorization: 'Bearer ' + KEY.value().trim(), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params ? new URLSearchParams(params).toString() : undefined,
  });
  const d = await r.json();
  if (!r.ok) { const e = new Error('Stripe: ' + (d.error && d.error.message)); e.status = r.status; throw e; }
  return d;
}

exports.shop = onRequest({ region: 'us-central1', secrets: [KEY, HOOK], maxInstances: 5 }, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    if (req.method !== 'POST') throw new Problem(405, 'post-only');
    const shop = makeShop({
      stripe, store, site: SITE.value(),
      grant: uid => getAuth().setCustomUserClaims(uid, { paid: true }),
      revoke: uid => getAuth().setCustomUserClaims(uid, null).catch(() => {}),
    });
    const b = req.body || {};
    if (req.path === '/api/checkout') return res.json(await shop.checkout({ table: b.table }));
    if (req.path === '/api/stripe') return res.json(await shop.webhook(readEvent(req.rawBody, req.get('stripe-signature'), HOOK.value().trim())));
    if (req.path === '/api/claim') {
      const token = (req.get('authorization') || '').replace(/^Bearer /, '');
      const who = await getAuth().verifyIdToken(token).catch(() => { throw new Problem(401, 'sign-in'); });
      return res.json(await shop.claim({ uid: who.uid, session: b.session, key: b.key }));
    }
    throw new Problem(404, 'no-such-page');
  } catch (e) {
    if (e instanceof Problem) return res.status(e.status).json({ error: e.code });
    console.error(e); return res.status(500).json({ error: 'server' });
  }
});
