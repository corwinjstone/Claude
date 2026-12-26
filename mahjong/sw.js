// Mahjong at the Jade Table: keeps the game's files on the device so it opens fast and solo play works offline.
// Online tables, camera and voice still go straight to the network.
const CACHE = 'mahjong-v6';
const CORE = ['./', './index.html', './main.js', './game.js', './scene.js', './tiles.js', './pay.js', './pay-config.js', './manifest.webmanifest', './brand/cafe.jpg', './brand/logo_cut.png', './brand/icon192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).catch(() => {}).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET') return;
  if (u.origin === location.origin && u.pathname.startsWith('/api/')) return;   // the shop
  const mine = u.origin === location.origin, lib = u.hostname === 'cdnjs.cloudflare.com';
  if (!mine && !lib) return;              // Firebase, fonts and anything else: straight to the network
  if (mine && /firebase-config\.js$|version\.json$/.test(u.pathname)) return;   // always straight from the network
  // pages and code: fresh from the network when online, saved copy when offline (so updates show at once)
  // pictures and the 3D library: saved copy first, since they rarely change
  const fresh = r.mode === 'navigate' || /\.(html|js|webmanifest)$/.test(u.pathname) && mine;
  e.respondWith(caches.open(CACHE).then(async c => {
    const save = res => { if (res && (res.ok || res.type === 'opaque')) c.put(r, res.clone()); return res; };
    // no-cache: check with the server every time (a quick "not changed" when nothing changed), so a new
    // version reaches players straight away instead of after the browser's own 10-minute cache
    if (fresh) return fetch(r, { cache: 'no-cache' }).then(save).catch(async () => (await c.match(r, { ignoreSearch: true })) || c.match('./index.html'));
    const hit = await c.match(r);
    const net = fetch(r, mine ? { cache: 'no-cache' } : undefined).then(save).catch(() => hit);
    return hit || net;          // pictures: show the saved copy now, refresh it for next time
  }));
});

// the page asks for this when it installs a new version: start clean
self.addEventListener('message', e => { if (e.data === 'clear') e.waitUntil(caches.keys().then(ks => Promise.all(ks.map(k => caches.delete(k))))); });
