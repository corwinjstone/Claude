// "Play full screen": offers to install the website as an app on first visit.
// Chrome / Edge (computer, Android): one tap opens the browser's own install box.
// iPhone / iPad / Safari on Mac: sites can't install themselves there, so the banner shows the steps.
const $ = id => document.getElementById(id);
const KEY = 'mj.installSnooze';
const ua = navigator.userAgent;
const iOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
const iosChrome = iOS && /CriOS/.test(ua), iosOther = iOS && /FxiOS|EdgiOS/.test(ua);
const macSafari = !iOS && /Macintosh/.test(ua) && /Version\/(\d+).*Safari/.test(ua) && +RegExp.$1 >= 17;
const installed = () => navigator.standalone === true || matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;
let deferred = null;

export function setupInstall() {
  watchForUpdates();
  openedByLink();
  if (installed()) return;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; $('installBtn').hidden = false; maybeShow(); });
  window.addEventListener('appinstalled', () => { hide(); $('installBtn').hidden = true; deferred = null; });
  if (iOS || macSafari) $('installBtn').hidden = false;
  $('installBtn').addEventListener('click', () => { $('menu').hidden = true; $('menuBtn').setAttribute('aria-expanded', 'false'); show(); });
  $('insLater').addEventListener('click', () => { try { localStorage.setItem(KEY, String(Date.now() + 14 * 864e5)); } catch (e) {} hide(); });
  $('insGo').addEventListener('click', async () => {
    if (!deferred) return;
    deferred.prompt();
    const { outcome } = await deferred.userChoice.catch(() => ({}));
    deferred = null; hide();
    if (outcome !== 'accepted') $('installBtn').hidden = false;
  });
  setTimeout(() => { ready = true; maybeShow(); }, 3200);   // after the logo has settled
}
function snoozed() { try { return Date.now() < +(localStorage.getItem(KEY) || 0); } catch (e) { return false; } }
let ready = false;
function maybeShow() {
  if (!ready || snoozed() || installed() || !$('installCard').hidden) return;
  if (deferred || iOS || macSafari) show();
}
function show() {
  const card = $('installCard'), steps = $('insSteps'), go = $('insGo');
  card.className = 'ins';
  if (deferred) {
    $('insT').textContent = 'Install Mahjong';
    $('insP').textContent = 'Add the game to your ' + (/Android/.test(ua) ? 'home screen' : 'computer') + '. It opens in its own window, full screen, in one tap.';
    steps.hidden = true; go.hidden = false;
  } else if (iOS) {
    if (iosOther) { $('insT').textContent = 'Play full screen'; $('insP').textContent = 'Open this page in Safari, then add it to your Home Screen.'; steps.hidden = true; go.hidden = true; }
    else {
      $('insT').textContent = 'Play full screen';
      $('insP').textContent = 'Add it to your Home Screen to open it like an app.';
      steps.replaceChildren(...stepsFor(iosChrome
        ? [['share', 'Tap Share', 'at the top, next to the address'], ['add', 'Tap Add to Home Screen', 'scroll down if you don’t see it'], ['ok', 'Tap Add', 'then open Mahjong from its icon']]
        : [['share', 'Tap Share', 'in Safari’s bottom bar, or under ⋯'], ['add', 'Tap Add to Home Screen', 'scroll down if you don’t see it'], ['ok', 'Tap Add', 'then open Mahjong from its icon']]));
      steps.hidden = false; go.hidden = true;
      card.classList.add(iosChrome ? 'top' : 'bottom');
    }
  } else if (macSafari) {
    $('insT').textContent = 'Add Mahjong to your Dock';
    $('insP').textContent = 'It opens in its own window, like an app.';
    steps.replaceChildren(...stepsFor([['share', 'In the menu bar, choose File', ''], ['add', 'Choose Add to Dock', ''], ['ok', 'Click Add', 'then open Mahjong from the Dock']]));
    steps.hidden = false; go.hidden = true;
  } else return;
  card.hidden = false;
}
const ICON = {
  share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M8 7l4-4 4 4M6 11H5v10h14V11h-1"/></svg>',
  add: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8v8M8 12h8"/></svg>',
  ok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
};
function stepsFor(list) {
  return list.map(([ic, t, s], i) => {
    const li = document.createElement('li');
    li.innerHTML = '<span class="ic">' + ICON[ic] + '</span><span><b></b><small></small></span>';
    li.querySelector('b').textContent = (i + 1) + '. ' + t; li.querySelector('small').textContent = s; if (!s) li.querySelector('small').remove();
    return li;
  });
}
function hide() { $('installCard').hidden = true; }

// ---------- new versions ----------
// Each deploy writes version.json. The game notes the version it started with, and checks again whenever it
// comes back to the screen (an installed iPhone app is usually resumed, not restarted) and every few minutes.
// On the start screen a new version installs itself at once; during a game a small banner offers it, and it
// installs by itself the next time you're back on the start screen, so nobody is pulled out of a hand.
let swReg = null, startV = null, pending = false;
async function latest() {
  try { const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) return null; const d = await r.json(); return d && d.v ? { v: d.v, at: d.at || '' } : null; }
  catch (e) { return null; }
}
const atStart = () => !$('intro').hidden;
let lastTouch = 0, startAt = '';
for (const ev of ['pointerdown', 'keydown', 'input']) addEventListener(ev, () => { lastTouch = Date.now(); }, true);
const busy = () => Date.now() - lastTouch < 12000 || /INPUT|TEXTAREA/.test((document.activeElement || {}).tagName || '');
async function applyUpdate() {
  if (atStart() && busy()) { $('updBar').hidden = false; return; }   // never reload under someone's fingers
  try { if (swReg) { await swReg.update().catch(() => {}); (swReg.active || swReg.waiting || swReg.installing)?.postMessage('clear'); } } catch (e) {}
  try { const ks = await caches.keys(); await Promise.all(ks.map(k => caches.delete(k))); } catch (e) {}
  location.reload();
}
let checking = false;
async function check() {
  if (checking || pending) return; checking = true;
  try {
    const a = await latest(); if (!a) return;
    if (!startV) { startV = a.v; startAt = a.at; return; }
    // only a genuinely newer deploy counts (right after a deploy, GitHub's servers can briefly disagree),
    // and it has to show up twice in a row
    if (a.v === startV || (startAt && a.at && a.at <= startAt)) return;
    await new Promise(r => setTimeout(r, 2000));
    const b = await latest(); if (!b || b.v !== a.v) return;
    pending = true;
    if (atStart() && !busy()) applyUpdate(); else $('updBar').hidden = false;
  } finally { checking = false; }
}
function watchForUpdates() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => { swReg = r; }).catch(() => {});
  check();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  window.addEventListener('pageshow', check); window.addEventListener('focus', check);
  setInterval(check, 5 * 60 * 1000);
  // an update waiting while you were busy installs once the start screen has been left alone for a moment
  setInterval(() => { if (pending && atStart() && !busy()) applyUpdate(); }, 4000);
  // back on the start screen with an update waiting: install it
  new MutationObserver(() => { if (pending && atStart() && !busy()) applyUpdate(); }).observe($('intro'), { attributes: true, attributeFilter: ['hidden'] });
  $('updGo').addEventListener('click', () => { lastTouch = 0; document.activeElement && document.activeElement.blur && document.activeElement.blur(); applyUpdate(); });
  $('updLater').addEventListener('click', () => { $('updBar').hidden = true; });
}

// ---------- links that open the installed game ----------
// The browser hands links to the installed game (see launch_handler in the manifest). If its window is already open it
// just comes forward, so a hand in progress is never reloaded, and a table invitation is followed from the start screen.
function openedByLink() {
  if (!('launchQueue' in window)) return;
  const loaded = (performance.getEntriesByType('navigation')[0] || {}).name;
  let first = true;
  launchQueue.setConsumer(({ targetURL }) => {
    const own = first && targetURL === loaded; first = false;        // the link this window was opened with: already handled
    const code = (/[?&]table=([A-Za-z]{4})(?![A-Za-z])/.exec(targetURL || '') || [])[1];
    if (!own && code) dispatchEvent(new CustomEvent('mj:invite', { detail: code.toUpperCase() }));   // main.js offers the table
  });
}
