// pay.js — "Get the game": the start screen's purchase panel, unlocking after payment, and the play key.
// The real check is on the server: Firebase only opens online tables to sign-ins the shop has marked as paid.
// What is remembered here just lets an owner straight in, including solo games with no connection.
import cfg from './pay-config.js';
const $ = id => document.getElementById(id);
const get = k => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
const put = (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch (e) {} };
const q = new URLSearchParams(location.search);
const session = q.get('paid') || '';
const testing = q.get('pay') === 'test';           // try the whole purchase before launch: /play/?pay=test
const active = cfg.on || testing || !!session;
let resolveUser; const signedIn = new Promise(r => { resolveUser = r; });

const WHY = {
  'not-paid': 'That payment didn’t go through, so you haven’t been charged. You can try again.',
  'bad-key': 'That play key isn’t right. It’s 12 letters and numbers, printed on your receipt.',
  'not-found': 'We couldn’t find that payment. Enter the play key from your receipt.',
  'refunded': 'That purchase was refunded, so its play key no longer works.',
  'too-many-devices': 'That play key is already on 10 devices. Use the contact details on your receipt to get help.',
};
const say = (t, bad) => { $('payNote').textContent = t; $('payNote').classList.toggle('bad', !!bad); };
async function api(path, body, token) {
  const r = await fetch('/api/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error('api'), { code: d.error });
  return d;
}
const lock = on => { document.body.classList.toggle('locked', on); $('pay').hidden = !on; };
function busy(on) { for (const id of ['payBtn', 'keyGo']) $(id).disabled = on; }

async function claim(body, quiet) {
  busy(true);
  try {
    const u = await Promise.race([signedIn, new Promise((_, no) => setTimeout(() => no(new Error('slow')), 20000))]);
    const { key } = await api('claim', body, await u.getIdToken());
    await u.getIdToken(true);                       // pick up the new "paid" mark
    put('mj.key', key); $('keyBtn').hidden = false; lock(false);
    if (session) { const l = new URL(location.href); l.searchParams.delete('paid'); history.replaceState(null, '', l.pathname + l.search + l.hash); }
    if (!quiet) showKey(true);
    dispatchEvent(new Event('mj:unlocked'));
    return true;
  } catch (e) {
    if (e.code === 'refunded') put('mj.key', '');
    if (!quiet || e.code === 'refunded') { lock(true); say(WHY[e.code] || (body.session ? 'We couldn’t confirm your payment just now. Reload this page to try again; you won’t be charged twice.' : 'We couldn’t reach the shop. Check your connection and try again.'), true); }
    return false;
  } finally { busy(false); }
}
function showKey(fresh) {
  $('kpT').textContent = fresh ? 'The game is yours' : 'Your play key';
  $('kpKey').textContent = get('mj.key'); $('kpNote').textContent = '';
  $('keyPanel').hidden = false; $('kpClose').focus();
}

// call first, before anything is loaded: shows the panel straight away if this device doesn't own the game
export function openShop() {
  if (!active) return true;
  // the old free address hands everyone over to the shop's copy, keeping any table invitation
  if (cfg.on && /\.github\.io$/.test(location.hostname)) { location.replace(cfg.site + '/play/' + location.search); return false; }
  $('payPrice').textContent = cfg.price;
  const table = (q.get('table') || '').toUpperCase(), invited = /^[A-Z]{4}$/.test(table);
  if (invited) $('payLead').textContent = 'You’re invited to table ' + table + '. Get the game to take your seat.';
  $('payBtn').addEventListener('click', async () => {
    busy(true); say('Opening secure checkout…');
    try { location.href = (await api('checkout', invited ? { table } : {})).url; setTimeout(() => { busy(false); say(''); }, 6000); }
    catch (e) { busy(false); say('Checkout isn’t available right now. Please try again in a few minutes.', true); }
  });
  $('haveKey').addEventListener('click', () => { const o = $('keyRow').hidden; $('keyRow').hidden = !o; $('haveKey').setAttribute('aria-expanded', String(o)); if (o) $('keyIn').focus(); });
  $('keyRow').addEventListener('submit', e => { e.preventDefault(); if ($('keyIn').value.trim()) { say('Checking your key…'); claim({ key: $('keyIn').value }); } else say(WHY['bad-key'], true); });
  $('keyBtn').addEventListener('click', () => { $('menu').hidden = true; $('menuBtn').setAttribute('aria-expanded', 'false'); showKey(false); });
  $('kpClose').addEventListener('click', () => { $('keyPanel').hidden = true; });
  $('kpCopy').addEventListener('click', () => navigator.clipboard.writeText(get('mj.key')).then(() => { $('kpNote').textContent = 'Copied.'; }, () => { $('kpNote').textContent = 'Press and hold the key to copy it.'; }));
  addEventListener('pageshow', e => { if (e.persisted) { busy(false); say(''); } });     // came back from checkout
  const owned = !!get('mj.key') && !session;
  $('keyBtn').hidden = !owned; lock(!owned);
  if (session) { say('Payment received. Unlocking your game…'); claim({ session }); }
  return true;
}
// call once Firebase has signed this device in
export async function signedInAs(u) {
  resolveUser(u);
  if (!active || session || !get('mj.key')) return;
  const { claims } = await u.getIdTokenResult(true).catch(() => ({ claims: { paid: true } }));   // offline: trust the saved key
  if (!claims.paid) await claim({ key: get('mj.key') }, true);     // refunded, or this browser's sign-in was reset
}
