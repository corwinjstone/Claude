// Mahjong at the Jade Table: keeps the game's files on the device so it opens fast and solo play works offline.
// Online tables, camera and voice still go straight to the network.
const CACHE = 'mahjong-v4';
const CORE = ['./', './index.html', './main.js', './game.js', './scene.js', './tiles.js', './manifest.webmanifest', './brand/cafe.jpg', './brand/logo_cut.png', './brand/icon192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).catch(() => {}).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET') return;
  const mine = u.origin === location.origin, lib = u.hostname === 'cdnjs.cloudflare.com';
  if (!mine && !lib) return;              // Firebase, fonts and anything else: straight to the network
  if (mine && u.pathname.endsWith('firebase-config.js')) return;
  // pages and code: fresh from the network when online, saved copy when offline (so updates show at once)
  // pictures and the 3D library: saved copy first, since they rarely change
  const fresh = r.mode === 'navigate' || /\.(html|js|webmanifest)$/.test(u.pathname) && mine;
  e.respondWith(caches.open(CACHE).then(async c => {
    const save = res => { if (res && (res.ok || res.type === 'opaque')) c.put(r, res.clone()); return res; };
    if (fresh) return fetch(r).then(save).catch(async () => (await c.match(r, { ignoreSearch: true })) || c.match('./index.html'));
    const hit = await c.match(r);
    return hit || fetch(r).then(save);
  }));
});
