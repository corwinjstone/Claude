// main.js — screens, input, and the shared table. A table is one JSON document (see game.js):
// online it lives in the artifact database at tables/<CODE>; in practice mode it lives in memory.
import * as G from './game.js';
import { faceCanvas } from './tiles.js';

const $ = id => document.getElementById(id);
const clone = o => JSON.parse(JSON.stringify(o));
const store = {
  get(k) { try { return localStorage.getItem('mj.' + k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem('mj.' + k, v); } catch (e) { /* private mode */ } },
};
function h(tag, props, ...kids) {
  const el = Object.assign(document.createElement(tag), props || {});
  for (const k of kids) el.append(k);
  return el;
}
let toastTimer = 0;
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 4200);
}

// ---------- 3D stage ----------
const sc = await import('./scene.js').catch(() => null);
let stage = null;
if (sc) { try { stage = new sc.Stage($('stage')); } catch (e) { stage = null; } }
if (!stage) toast('The 3D table could not start in this browser.');

let myOrder = [];
var callLog = [], logSeen = 0, logKeys = new Set();
var NET = 'claude';
var whoOpen = new Set(), whoTimers = {};   // 'claude' inside Claude; 'firebase' on the public website
var AV = { room: null, roomName: '', joining: false, stream: null, cam: false, mic: false, seat: -1, st: null,
  frames: {}, lastFrame: {}, talkUntil: {}, avEls: {}, ctl: null, vTimer: 0, actx: null, pctx: null, proc: null, next: {}, hang: 0 };
let db = null, canWrite = true, table = null, sel = null, lastCall = -1, lastN = -1, nAt = 0, pendingCode = null;
let uid = store.get('uid') || 'p' + Math.random().toString(36).slice(2, 10);
store.set('uid', uid);

const demo = (() => {
  for (let tries = 0; tries < 6; tries++) {
    const st = G.newTable('DEMO', '');
    for (let i = 0; i < 4; i++) st.seats[i] = { uid: 'b' + i, name: '', bot: true };
    G.startHand(st);
    for (let i = 0; i < 80 && st.phase !== 'over'; i++) {
      if (st.phase === 'play') { if (st.turn === 0 && st.discards[0].length >= 5) break; G.act(st, st.turn, G.botTurn(st, st.turn)); }
      else G.resolveClaims(st, G.botClaim);
    }
    if (st.phase !== 'over') return st;
  }
  return null;
})();

// ---------- the table document ----------
function merge(d, o) {
  for (const k in o) {
    if (o[k] && typeof o[k] === 'object' && !Array.isArray(o[k]) && d[k] && typeof d[k] === 'object' && !Array.isArray(d[k])) merge(d[k], o[k]);
    else d[k] = o[k];
  }
}
const writeErr = () => toast('That did not save. Check your connection and that you may contribute to this page.');

function closeTable() {
  document.body.classList.remove('won');
  if (typeof closeCard === 'function') { cardOpen = false; $('lastCard').hidden = true; syncPlayView(); }
  if (table && table.unsub) table.unsub();
  table = null; sel = null;
}
function openTable(ref, initial) {
  closeTable();
  const t = (table = { ref, state: initial || null, local: !ref, q: Promise.resolve(), unsub: null });
  lastCall = initial && initial.call ? initial.call.n : -1; lastN = -1;
  if (ref) {
    const slow = setTimeout(() => { if (table === t && !t.state) toast('Still trying to reach that table…'); }, 10000);
    t.unsub = ref.onSnapshot(snap => {
      if (table !== t) return;
      if (!snap.exists) {
        if (!snap.metadata.fromCache && !t.state) { clearTimeout(slow); toast('There is no table with that code.'); closeTable(); render(); }
        return;
      }
      clearTimeout(slow);
      const d = snap.data();
      if (t.state && (d.n || 0) < (t.state.n || 0)) return; // an older copy than the move we just made
      if (!t.state && d.call) lastCall = d.call.n;
      t.state = d;
      store.set('code', d.code || '');
      render();
    }, () => { clearTimeout(slow); if (table === t) toast('Lost the connection to this table. Leave and join again.'); });
  }
  render();
}
// replace the whole table (a move by whoever's turn it is, or the host settling calls)
function commit(fn) {
  const t = table;
  if (!t || !t.state) return;
  const d = clone(t.state);
  if (fn(d) === false) return;
  t.state = d; render();
  if (t.ref) t.q = t.q.then(() => t.ref.set(d)).catch(writeErr);
}
// merge a few fields (taking a seat, answering a call) so players never overwrite each other
function patch(o) {
  const t = table;
  if (!t || !t.state) return;
  const d = clone(t.state); merge(d, o);
  t.state = d; render();
  if (t.ref) t.q = t.q.then(() => t.ref.update(o)).catch(writeErr);
}

const nick = () => $('nick').value.trim().slice(0, 16) || 'Player';
const mySeat = st => (table.local ? 0 : [0, 1, 2, 3].find(i => st.seats[i] && st.seats[i].uid === uid) ?? -1);
const isHost = st => table.local || st.host === uid;
const nameOf = (st, s) => { const p = st.seats[s]; return p ? p.name || (p.bot ? 'Bot' : 'Player') : 'Empty'; };

// ---------- rendering ----------
let actSig = '', resSig = '', lobbySig = '';
function render() {
  const st = table && table.state;
  const inGame = !!st && st.phase !== 'lobby';
  if (!!table !== $('intro').hidden) { $('home').hidden = !!table; $('intro').hidden = !!table; if (!table) playLogo(); }
  $('lobby').hidden = !(st && st.phase === 'lobby');
  $('leaveBtn').hidden = !table;
  $('wallChip').hidden = !inGame; if (inGame) { $('wallChip').replaceChildren(h('b', { textContent: String(st.wall.length) })); $('wallChip').setAttribute('aria-label', st.wall.length + ' tiles left in the wall'); }
  if (!inGame) {
    if (stage && demo) stage.show(sc.layoutState(demo, 0, null, false), []);
    for (let v = 0; v < 4; v++) $('who' + v).hidden = true;
    $('actions').replaceChildren(); actSig = ''; $('result').hidden = true; resSig = '';
    if (st) renderLobby(st);
    return;
  }
  const me = mySeat(st), view = me >= 0 ? me : st.active[0];
  if (sel != null && !(me >= 0 && st.hands[me].includes(sel))) sel = null;
  if (me >= 0) syncOrder(st.hands[me]); else myOrder = [];
  if (stage) stage.show(sc.layoutState(st, view, sel, me < 0, myOrder), me >= 0 ? st.hands[me] : []);
  if (st.call && st.call.type === 'win' && st.call.n !== lastCall && st.phase === 'over') { tourUntil = performance.now() + 3000; setTimeout(render, 3050); }
  syncRotate(st); maybeTut(st, me);
  if (!$('log').hidden && logTab === 'scores') renderScores();
  avSync(st, me); renderWho(st, view, me); renderDock(me); renderActions(st, me); renderRack(st, me); renderResult(st, me); renderChance(st, me);
  if (cardOpen && cardSig && !cardSig.startsWith(st.n + '|') && !(me >= 0 && G.claimOptions(st, me))) closeCard();
  renderCard(st);
  syncPlayView();
  if (st.call && st.call.n !== lastCall) { lastCall = st.call.n; announce(st); }
  seedLog(st);
  if (st.n !== lastN) { lastN = st.n; nAt = performance.now(); }
}

// your own arrangement of your hand: kept on this device only
function syncOrder(hand) {
  const have = new Set(hand);
  const kept = myOrder.filter(id => have.has(id));
  const fresh = hand.filter(id => !kept.includes(id)).sort((a, b) => G.kindOf(a) - G.kindOf(b) || a - b);
  myOrder = kept.length ? [...kept, ...fresh] : fresh;
}
function sortHand() { myOrder = []; render(); }

// The discard card: the last discarded tile shown large. While you may claim it, it opens by itself
// with the calls you can make; tap the tile on the table (or the middle of the table, or press L) to open it any time.
let cardOpen = false, cardAuto = -1, cardSig = '', cardTimer = 0, cardManual = false, cardShownAt = 0, cardClaimable = false;
function openCard() {
  const st = table && table.state;
  if (!st || st.phase === 'lobby' || !st.last) { toast('Nothing has been discarded yet.'); return; }
  cardOpen = true; cardManual = true; cardSig = ''; renderCard(st); syncPlayView();
}
function closeCard() { cardOpen = false; cardManual = false; cardSig = ''; clearTimeout(cardTimer); $('lastCard').hidden = true; syncPlayView(); }
function whyNot(st, me) {
  const k = G.kindOf(st.last.tile), have = st.hands[me].filter(id => G.kindOf(id) === k).length;
  if (st.last.seat === me) return 'This is your own discard.';
  if (st.phase !== 'claim') return 'Claims close as soon as the next player draws, so this tile can no longer be taken.';
  const bits = [];
  bits.push(have >= 2 ? '' : `A pung needs two ${G.kindName(k)} in your hand; you have ${have}.`);
  if (k < 27) bits.push(G.nextSeat(st, st.last.seat) === me ? 'No chow fits: you need the two neighbouring tiles of this suit.' : 'Chow is only allowed from the player before you.');
  bits.push('It doesn’t complete a winning hand.');
  return bits.filter(Boolean).join(' ');
}
function renderCard(st) {
  const card = $('lastCard');
  if (!st || !st.last || st.phase === 'lobby') { card.hidden = true; return; }
  const me = mySeat(st), o = me >= 0 ? G.claimOptions(st, me) : null;
  const answered = me >= 0 && st.claims && st.claims[me] && st.claims[me].n === st.n ? st.claims[me].type : null;
  // The card has two uses, kept strictly apart:
  //  1. your chance to claim: it opens by itself while the discard can be claimed and you haven't answered,
  //     and it closes the moment you answer or the chance passes; it never shows a "waiting" state
  //  2. a quick look you asked for (tap the last discard or the middle of the table): it closes by itself after 4 s
  const claimable = !!o && !answered && st.phase === 'claim';
  if (claimable && cardAuto !== st.n) { cardAuto = st.n; cardOpen = true; cardManual = false; }
  if (!claimable && cardOpen && !cardManual) { closeCard(); return; }
  if (!cardOpen) { card.hidden = true; return; }
  const sig = [st.n, st.phase, me, claimable, cardManual].join('|');
  if (sig === cardSig) return;
  cardSig = sig;
  const { tile, seat } = st.last, k = G.kindOf(tile);
  const still = st.discards[seat][st.discards[seat].length - 1] === tile;
  const taker = still ? null : st.active.find(s => st.melds[s].some(m => m.tiles.includes(tile)) || (st.phase === 'over' && st.winner === s));
  const kids = [faceCanvas(k),
    h('div', { className: 'nm', textContent: G.kindName(k) }),
    h('div', { className: 'by', textContent: 'Discarded by ' + nameOf(st, seat) + (taker != null ? ' · taken by ' + nameOf(st, taker) : '') })];
  clearTimeout(cardTimer);
  if (claimable) {
    const call = (type, tiles) => () => { closeCard(); patch({ claims: { [me]: tiles ? { n: st.n, type, tiles } : { n: st.n, type } } }); };
    const row = h('div', { className: 'calls' });
    if (o.win) row.append(btn('Mahjong', 'hot', call('win')));
    if (o.kong) row.append(btn('Kong', 'go', call('kong')));
    if (o.pung) row.append(btn('Pung', 'go', call('pung')));
    for (const p of o.chows) {
      const ranks = [...p.map(G.kindOf), k].sort((a, b) => a - b).map(x => (x % 9) + 1).join('-');
      row.append(btn('Chow ' + ranks, 'go', call('chow', p)));
    }
    row.append(btn('Pass', '', call('pass')));
    kids.push(row, h('div', { className: 'by' }, 'Time to call: ', h('span', { className: 't', id: 'count2', textContent: '' })));
  } else {
    if (me >= 0 && st.phase !== 'over' && !answered) kids.push(h('div', { className: 'why', textContent: whyNot(st, me) }));
    cardTimer = setTimeout(closeCard, 4000);
  }
  card.replaceChildren(...kids);
  card.hidden = false; cardShownAt = Date.now(); cardClaimable = claimable;
}
// watchdog: whatever happens, a card that isn't offering you a claim right now is gone within 5 seconds,
// and a claim card goes the moment the claim is no longer yours to make
setInterval(() => {
  const card = $('lastCard'); if (card.hidden) return;
  const st = table && table.state, me = st ? mySeat(st) : -1;
  const still = !!(st && st.phase === 'claim' && me >= 0 && G.claimOptions(st, me) && !(st.claims && st.claims[me] && st.claims[me].n === st.n));
  if ((cardClaimable && !still) || (!still && Date.now() - cardShownAt > 5000)) closeCard();
}, 500);
$('lastCard').addEventListener('click', e => { if (!e.target.closest('button')) { const st = table && table.state, me = st ? mySeat(st) : -1; if (!(st && me >= 0 && G.claimOptions(st, me))) closeCard(); } });

// your own big moment: the tile you drew wins, or completes a kong. Shown large in the centre.
let chanceSig = '', chanceDismissed = -1;
function renderChance(st, me) {
  const el = $('chance');
  const o = me >= 0 ? G.selfOptions(st, me) : null;
  const show = o && (o.win || o.kongs.length) && chanceDismissed !== st.n;
  if (!show) { el.hidden = true; chanceSig = ''; return; }
  const sig = st.n + '|' + o.win + '|' + o.kongs.join(',');
  if (sig === chanceSig) return;
  chanceSig = sig;
  const tile = st.drawn != null ? st.drawn : st.hands[me][st.hands[me].length - 1];
  const kids = [faceCanvas(G.kindOf(tile)),
    h('div', { className: 'nm', textContent: o.win ? 'This tile completes your hand' : 'You can declare a Kong' }),
    h('div', { className: 'by', textContent: 'You drew ' + G.kindName(G.kindOf(tile)) + '.' })];
  const row = h('div', { className: 'calls' });
  if (o.win) row.append(btn('Mahjong!', 'hot', () => { chanceDismissed = st.n; commit(d => G.selfWin(d, me)); }));
  for (const k of o.kongs) row.append(btn('Kong ' + G.kindName(k), 'go', () => { chanceDismissed = st.n; commit(d => G.selfKong(d, me, k)); }));
  row.append(btn('Keep playing', '', () => { chanceDismissed = st.n; el.hidden = true; chanceSig = ''; syncPlayView(); }));
  kids.push(row);
  el.replaceChildren(...kids);
  el.hidden = false;
}

function renderWho(st, view, me) {
  const act = st.active, len = act.length, vi = Math.max(0, act.indexOf(view));
  for (let v = 0; v < 4; v++) $('who' + v).hidden = true;
  const plates = [];
  for (const s of act) {
    const k = (act.indexOf(s) - vi + len) % len, v = len === 2 ? [0, 2][k] : len === 3 ? [0, 1, 3][k] : k;
    const el = $('who' + v);
    el.hidden = s === me;   // your own name isn't shown to you at the table
    el.dataset.seat = s;
    el.className = 'who plq' + (st.phase === 'play' && st.turn === s ? ' turn' : '') + (whoOpen.has(s) ? '' : ' mini');
    el.title = whoOpen.has(s) ? '' : nameOf(st, s) + ' · tap for details';
    plates.push({ v, seat: s, name: nameOf(st, s), wind: G.WINDS[G.windOf(st, s)], score: st.scores[s] || 0,
      turn: st.phase === 'play' && st.turn === s, av: avatarFor(s, false) });
    el.replaceChildren(
      avatarFor(s, s === me),
      h('span', { className: 'ini', 'aria-hidden': 'true', textContent: (nameOf(st, s).trim()[0] || '?').toUpperCase() }),
      h('span', { className: 'w', title: G.WINDS[G.windOf(st, s)] + ' wind', textContent: G.WINDS[G.windOf(st, s)][0] }),
      h('b', {}, nameOf(st, s), ...(s === me ? [h('i', { textContent: 'YOU' })] : [])),
      h('span', { className: 's', textContent: String(st.scores[s] || 0).replace('-', '−') }),
    );
  }
  // the floating name tags are gone: names now sit on the table as flat plates (double-tap one to read it)
  if (stage) stage.setPlates(st.phase === 'lobby' ? [] : plates);
  // the seat winds on the mat, one in front of every rack
  if (stage && st.phase === 'lobby') stage.setWinds([]);
  else if (stage) {
    // all four winds are part of the board whatever the number of players: seated players show their own
    // wind, and any empty sides take the winds left over, in turn order
    const sideOf = s => { const k = (act.indexOf(s) - vi + len) % len; return len === 2 ? [0, 2][k] : len === 3 ? [0, 1, 3][k] : k; };
    const winds = {}; for (const s of act) winds[sideOf(s)] = G.WINDS[G.windOf(st, s)];
    const left = G.WINDS.filter(w => !Object.values(winds).includes(w));
    for (let v = 0; v < 4; v++) if (!winds[v]) winds[v] = left.shift();
    stage.setWinds([0, 1, 2, 3].map(v => ({ v, wind: winds[v] })));
  }
}

function btn(label, cls, fn, disabled) {
  // play calls (Mahjong, Kong, Pung, Chow, Pass) wear the logo's jade-and-gold plaque
  const deco = /^(Mahjong|Kong|Pung|Chow|Pass|Keep playing)/.test(label);
  const b = h('button', { textContent: label, className: (cls || '') + (deco ? ' deco' + (/^(Pass|Keep playing)/.test(label) ? ' pass' : '') : ''), disabled: !!disabled });
  b.addEventListener('click', fn);
  return b;
}
function renderActions(st, me) {
  const mine = me >= 0 && st.claims && st.claims[me] && st.claims[me].n === st.n;
  const sig = [st.phase, st.n, st.turn, sel, me, mine, nameOf(st, st.turn)].join('|');
  if (sig === actSig) return;
  actSig = sig;
  const out = [], msg = t => out.push(h('span', { className: 'msg', textContent: t }));
  if (st.phase === 'over') { /* the result card speaks */ }
  else if (me < 0) msg('You are watching this table.');
  else if (st.phase === 'play' && st.turn === me) {
    const o = G.selfOptions(st, me);
    if (o.win) out.push(btn('Mahjong', 'hot', () => commit(d => G.selfWin(d, me))));
    for (const k of o.kongs) out.push(btn('Kong ' + G.kindName(k), '', () => commit(d => G.selfKong(d, me, k))));
    if (sel == null) msg('Your turn. Tap a tile, then tap it again to discard.');
    else out.push(btn('Discard ' + G.kindName(G.kindOf(sel)), 'go', () => doDiscard(sel)));
  } else if (st.phase === 'play') msg('Waiting for ' + nameOf(st, st.turn));
  else {
    const o = G.claimOptions(st, me);
    if (o && !mine) {
      // answering closes the card straight away; the result shows on the table (and in the call card if you won the tile)
    const call = (type, tiles) => () => { patch({ claims: { [me]: tiles ? { n: st.n, type, tiles } : { n: st.n, type } } }); closeCard(); };
      const last = G.kindOf(st.last.tile);
      msg(G.kindName(last) + ' discarded.');
      if (o.win) out.push(btn('Mahjong', 'hot', call('win')));
      if (o.kong) out.push(btn('Kong', 'go', call('kong')));
      if (o.pung) out.push(btn('Pung', 'go', call('pung')));
      for (const p of o.chows) {
        const ranks = [...p.map(G.kindOf), last].sort((a, b) => a - b).map(k => (k % 9) + 1).join('-');
        out.push(btn('Chow ' + ranks, 'go', call('chow', p)));
      }
      out.push(btn('Pass', '', call('pass')));
      out.push(h('span', { className: 't', id: 'count', textContent: '' }));
    } else msg('Waiting for calls…');
  }
  $('actions').replaceChildren(...out);
}
function doDiscard(id) {
  const st = table.state, me = mySeat(st);
  if (me < 0 || st.phase !== 'play' || st.turn !== me) return;
  commit(d => G.discard(d, me, id));
}

function renderResult(st, me) {
  const show = st.phase === 'over' && performance.now() >= tourUntil - 50;
  $('result').hidden = !show; document.body.classList.toggle('won', show);
  if (!show) { resSig = ''; return; }
  $('pip').classList.remove('on');
  const sig = st.n + '|' + me;
  if (sig === resSig) return;
  resSig = sig;
  const r = st.result, row = (a, b, cls) => h('tr', { className: cls || '' }, h('td', { textContent: a }), h('td', { textContent: b }));
  $('resPts').hidden = !!r.draw;
  if (r.draw) {
    $('resKick').textContent = 'Wall exhausted';
    $('resTitle').textContent = 'No winner';
    $('resSub').textContent = 'The wall ran out before anyone went Mahjong.';
    $('resItems').replaceChildren();
  } else {
    $('resKick').textContent = r.self ? 'Self-drawn Mahjong' : 'Mahjong';
    $('resTitle').textContent = nameOf(st, st.winner) + (st.winner === me ? ' (you)' : '');
    $('resSub').textContent = r.self ? 'wins by self-draw' : 'wins on ' + nameOf(st, r.from) + '’s discard';
    $('resItems').replaceChildren(...(r.items.length ? r.items.map(i => row(i.label, '+' + i.fan + ' fan')) : [row('No scoring patterns', '0 fan')]));
    $('resPtsN').textContent = String(r.pts);
    $('resPtsL').textContent = (r.pts === 1 ? 'point' : 'points') + ' · ' + r.fan + ' fan';
  }
  const w = st.winner, hand = $('resHand');
  hand.hidden = !!r.draw || w == null || w < 0;
  if (!hand.hidden) {
    const own = [...st.hands[w]].sort((a, b) => G.kindOf(a) - G.kindOf(b));
    const hi = !r.self && st.last && own.includes(st.last.tile) ? st.last.tile : null;
    // stacked: the declared sets on top, the tiles still in hand below, flowers at the end of that row
    const sets = (st.melds[w] || []).map(x => ({ tiles: x.tiles, tag: MELD_TAG[x.type] }));
    const rest = [{ tiles: own, tag: hi != null ? 'In hand · winning tile lit' : 'In hand' }];
    if ((st.flowers[w] || []).length) rest.push({ tiles: st.flowers[w], tag: 'Flowers' });
    hand.replaceChildren(...(sets.length ? [tileRow(sets, hi)] : []), tileRow(rest, hi));
  }
  const cell = (t, cls) => h('td', { textContent: t, className: cls || '' });
  const sign = n => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n);
  $('resScores').replaceChildren(
    h('tr', { className: 'hd' }, cell('Player'), cell('This hand'), cell('Total')),
    ...st.active.map(s => {
      const d = r.pay ? (r.pay[s] || 0) : 0;
      const name = h('td', {}, nameOf(st, s), ...(s === me ? [h('i', { textContent: 'YOU' })] : []));
      return h('tr', { className: (!r.draw && s === st.winner ? 'win ' : '') + (s === me ? 'me' : '') }, name, cell(sign(d), d > 0 ? 'pos' : d < 0 ? 'neg' : ''), cell(String(st.scores[s] || 0).replace('-', '−')));
    }));
  $('nextBtn').hidden = !isHost(st);
  $('resNote').textContent = isHost(st) ? '' : 'Waiting for the host to deal the next hand.';
  requestAnimationFrame(fitResult);
}
// sideways phone: size the tiles (and, if needed, the score text) so the whole card, Deal button
// included, fits on screen without scrolling
const SHORT = matchMedia('(max-height:500px) and (orientation:landscape)');
function fitResult() {
  const box = $('result'), inn = box.querySelector('.in'), hand = $('resHand');
  if (box.hidden) return;
  inn.classList.remove('tight');
  if (!SHORT.matches) { hand.style.removeProperty('--tw'); return; }
  const colL = box.querySelector('.colL');
  const over = () => inn.scrollHeight > inn.clientHeight + 1 || hand.scrollWidth > hand.clientWidth + 1 || colL.scrollWidth > colL.clientWidth + 1 || colL.scrollHeight > colL.clientHeight + 1;
  const top = Math.max(16, Math.min(64, Math.floor((inn.clientWidth * 0.7 - 30) / 12)));
  const set = tw => hand.style.setProperty('--tw', tw + 'px', 'important');
  // largest tile size that fits, with normal or compact score text; take whichever gives bigger tiles
  const best = tight => { inn.classList.toggle('tight', tight); for (let tw = top; tw >= 14; tw--) { set(tw); if (!over()) return tw; } return 0; };
  const a = best(false), b = a >= top ? 0 : best(true);
  if (a >= b && a) { inn.classList.remove('tight'); set(a); } else { inn.classList.add('tight'); set(b || 14); }
}
addEventListener('resize', () => requestAnimationFrame(fitResult));

function renderLobby(st) {
  const sig = JSON.stringify([st.seats, st.host, uid, canWrite]);
  if (sig === lobbySig) return;
  lobbySig = sig;
  $('lobbyCode').textContent = st.code;
  const host = isHost(st), rows = [];
  const seated = [0, 1, 2, 3].some(j => st.seats[j] && st.seats[j].uid === uid);
  for (let i = 0; i < 4; i++) {
    const p = st.seats[i], meHere = p && p.uid === uid;
    const r = h('div', { className: 'cell' + (meHere ? ' me' : '') });
    const who = h('span', { className: 'who2' });
    if (p) who.append(h('span', { className: 'nml' }, h('span', { className: 'nm', textContent: nameOf(st, i) }), ...(meHere ? [h('i', { className: 'you', textContent: 'YOU' })] : [])));
    else who.append(h('span', { className: 'nm open', textContent: 'Open seat' }));
    r.append(h('span', { className: 'no', textContent: String(i + 1) }), who);
    const acts = h('span', { className: 'acts' });
    if (!p && canWrite && !seated) acts.append(btn('Sit here', 'go', () => sit(i)));
    if (!p && seated) acts.append(btn('Invite a player', 'go', () => shareInvite(null)));
    if (!p && host) acts.append(btn('Add bot', '', () => patch({ seats: { [i]: { uid: 'bot' + i, name: botName(st), bot: true } } })));
    if (p && p.bot && host) acts.append(btn('Remove', '', () => patch({ seats: { [i]: null } })));
    if (meHere) acts.append(btn('Stand up', '', () => patch({ seats: { [i]: null } })));
    if (acts.children.length) r.append(acts);
    if (!p && acts.children.length > 1) r.classList.add('two');
    rows.push(r);
  }
  $('seats').replaceChildren(...rows);
  const filled = [0, 1, 2, 3].filter(i => st.seats[i]).length;
  $('startBtn').hidden = !host; $('startBtn').disabled = filled < 2;
  $('lobbyNote').textContent = host ? '' : 'Waiting for the host to deal.'; $('lobbyNote').hidden = host;
}

async function sit(i) {
  const t = table, ref = t.ref;
  const mineElsewhere = st => { const o = {}; for (let j = 0; j < 4; j++) if (j !== i && st.seats[j] && st.seats[j].uid === uid) o[j] = null; return o; };
  if (!ref) return;
  if (ref.claimSeat) {
    try { const ok = await ref.claimSeat(i, { uid, name: nick(), bot: false }); if (!ok) toast('That seat was just taken.'); }
    catch (e) { writeErr(); }
    return;
  }
  try {
    // short lease so two people cannot take the same seat at the same moment
    const lease = await ref.acquire({ holder: uid, ttlMs: 4000 });
    if (!lease.acquired) { toast('Someone else is choosing a seat. Try again in a moment.'); return; }
    const snap = await ref.get(), st = snap.data();
    if (!st || st.seats[i]) { toast('That seat was just taken.'); return; }
    if (table === t) patch({ seats: { ...mineElsewhere(st), [i]: { uid, name: nick(), bot: false } } });
  } catch (e) { writeErr(); }
}

// ---------- callouts and sound ----------
let audio = null, muted = store.get('muted') === '1';
window.addEventListener('pointerdown', () => { if (!audio) { try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { audio = null; } } }, { passive: true });
function clack() {
  if (!audio || muted) return;
  const n = audio.sampleRate * 0.05, buf = audio.createBuffer(1, n, audio.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
  const src = audio.createBufferSource(), f = audio.createBiquadFilter(), g = audio.createGain();
  src.buffer = buf; f.type = 'bandpass'; f.frequency.value = 2600; f.Q.value = 1.2; g.gain.value = 0.5;
  src.connect(f); f.connect(g); g.connect(audio.destination); src.start();
}
function chime(win) {
  if (!audio || muted) return;
  (win ? [523, 659, 784, 1047] : [660, 880]).forEach((fq, i) => {
    const o = audio.createOscillator(), g = audio.createGain(), t0 = audio.currentTime + i * 0.11;
    o.type = 'sine'; o.frequency.value = fq;
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.16, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.5);
    o.connect(g); g.connect(audio.destination); o.start(t0); o.stop(t0 + 0.55);
  });
}
let callTimer = 0;

// a row of tiles grouped into sets, for the scoreboard and the picture in picture
function tileRow(groups, hi) {
  const row = h('div', { className: 'mts' });
  for (const g of groups) {
    const box = h('div', {}), grp = h('div', { className: 'grp' });
    for (const id of g.tiles) { const c = faceCanvas(G.kindOf(id)); if (id === hi) c.className = 'hi'; grp.append(c); }
    box.append(grp);
    if (g.tag) box.append(h('div', { className: 'tag', textContent: g.tag }));
    row.append(box);
  }
  return row;
}
var MELD_TAG = { pung: 'Pung', kong: 'Kong', ckong: 'Concealed kong', chow: 'Chow' };
var pipTimer = 0, tourUntil = 0;
// bots get a playful single name; the * marks them as bots
const BOT_NAMES = ['Mochi', 'Pip', 'Ziggy', 'Biscuit', 'Juniper', 'Noodle', 'Pepper', 'Dumpling', 'Clover', 'Bao', 'Marmalade', 'Waffles', 'Sunny', 'Tofu', 'Pickles', 'Ginger', 'Lychee', 'Nutmeg', 'Boba', 'Kiwi'];
function botName(st, taken = []) {
  const used = new Set([...taken, ...[0, 1, 2, 3].map(i => st.seats[i] && st.seats[i].name)].filter(Boolean).map(n => String(n).replace(/\*$/, '')));
  const free = BOT_NAMES.filter(n => !used.has(n));
  return (free.length ? free[Math.floor(Math.random() * free.length)] : 'Bot ' + (used.size + 1)) + '*';
}
// the camera flies over to whoever just completed a set (or won), you included, and looks down on it,
// with the picture slid aside so the set isn't hidden under the call card
function tourTo(st, s, ids, hold) {
  if (!stage) return;
  if (document.body.classList.contains('playing-call')) return;   // you have a play to make
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const W = innerWidth, H = innerHeight, pip = $('pip').getBoundingClientRect();
    let shift = null;
    if ($('pip').classList.contains('on') && pip.width) {
      // card on the right: move the set left into the free space; card at the bottom: move it up
      if (pip.left > W * 0.35) shift = { x: Math.round((W - pip.left + 12) / 2), y: 0 };
      else shift = { x: 0, y: Math.round((H - pip.top + 12) / 2) };
    }
    if (stage.tourTiles(ids, hold, shift)) tourUntil = Math.max(tourUntil, performance.now() + hold);
  }));
}
function showPip(st, c) {
  const melds = st.melds[c.seat] || [];
  let m = melds[melds.length - 1];
  if (c.type === 'kong' && !(m && /kong/.test(m.type))) m = [...melds].reverse().find(x => /kong/.test(x.type));
  if (!m) return false;
  const word = { pung: 'Pung', chow: 'Chow', kong: 'Kong' }[c.type];
  const from = m.type === 'ckong' ? 'Concealed, from their own hand' : m.from != null ? 'Called from ' + nameOf(st, m.from) + '’s discard' : 'Added to their Pung';
  $('pipIn').replaceChildren(
    h('span', { className: 'rec', textContent: 'LIVE' }),
    h('div', { className: 'word', textContent: word }),
    h('div', { className: 'who2' }, h('span', { className: 'w', textContent: G.WINDS[G.windOf(st, c.seat)][0] }), nameOf(st, c.seat)),
    h('div', { className: 'from', textContent: from }),
    tileRow([{ tiles: m.tiles }]));
  logCall(st, word, c.seat, m.tiles, from, false);
  const cam = AV.avEls[c.seat];
  if (cam && !cam.hidden) $('pipIn').querySelector('.who2').prepend(h('img', { className: 'face', alt: '', src: cam.querySelector('img').src }));
  tourTo(st, c.seat, m.tiles, c.seat === mySeat(st) ? 2400 : 3200);
  $('pip').classList.add('on');
  clearTimeout(pipTimer); pipTimer = setTimeout(() => $('pip').classList.remove('on'), 3200);
  return true;
}

function announce(st) {
  const c = st.call, word = { pung: 'Pung', chow: 'Chow', kong: 'Kong', win: 'Mahjong', draw: 'Draw' }[c.type];
  if (!word) { clack(); return; }
  chime(c.type === 'win');
  if (c.type === 'win' && c.seat >= 0) tourTo(st, c.seat, [...(st.hands[c.seat] || []), ...(st.melds[c.seat] || []).flatMap(x => x.tiles)], 3000);
  if (c.type === 'win' && c.seat >= 0) logCall(st, 'Mahjong', c.seat, null, st.result && st.result.self ? 'Won by self-draw' : st.result && st.result.from != null ? 'Won on ' + nameOf(st, st.result.from) + '’s discard' : 'Won the hand', true);
  if (c.type !== 'win' && c.type !== 'draw' && showPip(st, c)) return;
  const el = $('callout');
  el.replaceChildren(word, h('small', { textContent: c.seat >= 0 ? nameOf(st, c.seat) : 'the wall is empty' }));
  el.classList.add('on');
  clearTimeout(callTimer); callTimer = setTimeout(() => el.classList.remove('on'), 1500);
}

// ---------- the driver: bots and settling calls run on the host's device ----------
function drive() {
  const t = table, st = t && t.state;
  if (!st || st.phase === 'lobby' || st.phase === 'over') return;
  const el = performance.now() - nAt, me = mySeat(st), host = isHost(st);
  if (st.phase === 'play') {
    const p = st.seats[st.turn];
    // if the host has gone quiet for 9 s, any seated player moves the bot instead
    if (p && p.bot && !document.body.classList.contains('upright') && !document.body.classList.contains('touring') && ((host && el > 900 && performance.now() > tourUntil) || (me >= 0 && el > 9000))) {
      const n = st.n;
      commit(d => (d.n !== n || d.phase !== 'play' ? false : G.act(d, d.turn, G.botTurn(d, d.turn))));
    }
  } else {
    const humans = Object.keys(st.elig || {}).filter(s => st.seats[s] && !st.seats[s].bot);
    const allIn = humans.every(s => st.claims && st.claims[s] && st.claims[s].n === st.n);
    const wait = humans.length ? G.CLAIM_MS : 900;
    if ((host && ((allIn && el > (humans.length ? 350 : 900)) || el > wait + 500)) || (!host && me >= 0 && el > wait + 7000)) {
      commit(d => G.resolveClaims(d, G.botClaim));
    }
    const left = Math.max(0, Math.ceil((G.CLAIM_MS - el) / 1000)) + ' s';
    for (const id of ['count', 'count2']) { const c = $(id); if (c) c.textContent = left; }
  }
}
setInterval(drive, 300);

// ---------- controls ----------
if (stage) stage.freeRect = () => {
  const W = innerWidth, H = innerHeight, bar = $('bar').getBoundingClientRect();
  let x0 = 0, x1 = W, y0 = Math.max(0, bar.bottom + 4), y1 = H;
  if (document.body.classList.contains('rackon') && !$('rack').hidden) y1 = Math.min(y1, $('rack').getBoundingClientRect().top);
  else { const a = $('actions').getBoundingClientRect(); if (a.height) y1 = Math.min(y1, a.top + a.height * 0.4); }
  const pip = $('pip');
  if (pip.classList.contains('on')) {
    const r = pip.getBoundingClientRect();
    if (r.width && r.left > W * 0.35) x1 = Math.min(x1, r.left); else if (r.height && r.top > H * 0.3) y1 = Math.min(y1, r.top);
  }
  return y1 - y0 > 80 && x1 - x0 > 80 ? { x0, x1, y0, y1 } : null;
};
// tap a tile in your hand to choose it; tap it again on your turn to discard it (3D table and the close-up rack)
function pickTile(id) {
  const st = table && table.state;
  if (!st || st.phase === 'lobby') return;
  const me = mySeat(st);
  if (me < 0 || !st.hands[me].includes(id)) return;
  if (sel === id && st.phase === 'play' && st.turn === me) { doDiscard(id); return; }
  sel = sel === id ? null : id;
  render();
}
if (stage) {
  stage.onPick = pickTile;
  stage.onDrag = (id, x) => {
    const n = myOrder.length, from = myOrder.indexOf(id);
    if (from < 0) return;
    const to = Math.max(0, Math.min(n - 1, Math.round((x + (n * sc.P) / 2 - sc.P / 2) / sc.P)));
    if (to === from) return;
    myOrder.splice(from, 1); myOrder.splice(to, 0, id);
    render();
  };
  stage.onDrop = () => render();
  stage.onCenter = (id, centre) => {
    const st = table && table.state;
    if (st && st.last && (centre || id === st.last.tile)) { if (cardOpen) closeCard(); else openCard(); }
  };
  let focusHinted = false;
  stage.onFocus = on => { if (on && !focusHinted) { focusHinted = true; toast('Drag to look around. Double-tap bare felt to return to your hand.'); } };
  stage.onZoom = z => $('zoomBtn').setAttribute('aria-pressed', String(z > 0.5));
  $('zoomBtn').addEventListener('click', () => stage.setZoom(stage.zoomT > 0.5 ? 0 : 1));
  $('sortBtn').addEventListener('click', sortHand);
  const env = store.get('env') || 'cafe';
  $('envSel').value = env;
  stage.setEnv($('envSel').value);
  $('envSel').addEventListener('change', e => { stage.setEnv(e.target.value); store.set('env', e.target.value); });
}
// keyboard: left and right arrows walk the hand, Enter discards the chosen tile
window.addEventListener('keydown', e => {
  const st = table && table.state;
  if (!st || st.phase === 'lobby' || st.phase === 'over' || /INPUT|SELECT|BUTTON/.test(e.target.tagName)) return;
  const me = mySeat(st);
  if (me < 0) return;
  if (e.key === 'Escape' && stage && stage.focused) { stage.unfocus(); return; }
  if (e.key === 'l' || e.key === 'L') { if (cardOpen) closeCard(); else openCard(); return; }
  if ((e.key === 'z' || e.key === 'Z') && stage) { stage.setZoom(stage.zoomT > 0.5 ? 0 : 1); return; }
  const hand = myOrder.length === st.hands[me].length ? myOrder : [...st.hands[me]].sort((a, b) => G.kindOf(a) - G.kindOf(b) || a - b);
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    const i = hand.indexOf(sel), n = hand.length;
    sel = hand[i < 0 ? (e.key === 'ArrowLeft' ? n - 1 : 0) : (i + (e.key === 'ArrowLeft' ? n - 1 : 1)) % n];
    render(); e.preventDefault();
  } else if (e.key === 'Enter' && sel != null) { doDiscard(sel); e.preventDefault(); }
});
$('nick').value = store.get('nick') || '';
$('nick').addEventListener('input', () => store.set('nick', $('nick').value));
$('code').value = store.get('code') || '';

$('practiceBtn').addEventListener('click', () => {
  const st = G.newTable('SOLO', uid), bots = Number($('botsN').value) || 3;
  st.seats[0] = { uid, name: nick(), bot: false };
  const spots = bots === 1 ? [2] : bots === 2 ? [1, 3] : [1, 2, 3];
  for (const i of spots) st.seats[i] = { uid: 'bot' + i, name: botName(st), bot: true };
  G.startHand(st);
  openTable(null, st);
});
// an invite link fills in its table once: Let's play joins it, and after that the start screen goes back
// to making a brand-new table (a fresh code) every time
var invite = '';
function setInvite(code) {
  invite = code; $('code').value = code;
  $('createBtn').textContent = 'Join table ' + code; $('newBtn').hidden = false;
  $('netNote').textContent = 'You’re invited to table ' + code + '. Type your name, then join.';
}
// an invitation that arrives while the installed game is already open (install.js)
addEventListener('mj:invite', e => {
  if (table && !table.local && table.state && table.state.code === e.detail) return;
  setInvite(e.detail);
  if (!$('intro').hidden) return;
  toast('You’re invited to table ' + e.detail + '. Leave this table to join it.');
});
function clearInvite() {
  invite = ''; $('code').value = '';
  $('createBtn').textContent = 'Let’s play'; $('newBtn').hidden = true;
  if (/[?&]table=/.test(location.search) || /^#table-/i.test(location.hash)) {
    const u = new URL(location.href); u.searchParams.delete('table'); if (/^#table-/i.test(u.hash)) u.hash = '';
    try { history.replaceState(null, '', u.pathname + u.search + u.hash); } catch (e) {}
  }
  if (/invited to table/.test($('netNote').textContent)) $('netNote').textContent = '';
}
async function newGame() {
  if (!db) { $('practiceBtn').click(); return; }
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const code = Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join('');
  const st = G.newTable(code, uid);
  st.seats[0] = { uid, name: nick(), bot: false };
  try { const ref = db.doc('tables/' + code); await ref.set(st); openTable(ref, st); }
  catch (e) { toast('Could not create a table. You need permission to contribute to this page.'); }
}
$('createBtn').addEventListener('click', () => {
  if (db && invite) { const c = invite; clearInvite(); openTable(db.doc('tables/' + c)); return; }
  newGame();
});
$('newBtn').addEventListener('click', () => { clearInvite(); newGame(); });
$('joinBtn').addEventListener('click', () => {
  const code = $('code').value.trim().toUpperCase();
  if (!db) return;
  if (!/^[A-Z]{4}$/.test(code)) { toast('Enter the four-letter table code.'); return; }
  clearInvite(); openTable(db.doc('tables/' + code));
});
$('leaveBtn').addEventListener('click', () => {
  const st = table && table.state;
  if (st && !table.local && st.phase === 'lobby') { const me = mySeat(st); if (me >= 0) patch({ seats: { [me]: null } }); }
  closeTable(); render();
});
$('startBtn').addEventListener('click', () => commit(d => (d.phase === 'lobby' ? G.startHand(d) : false)));
// back from the lobby to the start screen (gives up your seat, same as Leave table)
$('lobBack').addEventListener('click', () => $('leaveBtn').click());
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('lobby').hidden && $('menu').hidden && $('invite').hidden && !document.querySelector('#tut:not([hidden]), #namePanel:not([hidden])')) $('leaveBtn').click(); });
$('nextBtn').addEventListener('click', () => commit(d => (d.phase === 'over' ? G.startHand(d) : false)));
$('rulesBtn').addEventListener('click', () => { $('rules').hidden = !$('rules').hidden; });
{
  const root = document.documentElement, fsBtn = $('fsBtn');
  const req = root.requestFullscreen || root.webkitRequestFullscreen, exit = document.exitFullscreen || document.webkitExitFullscreen;
  // iPhones don't allow pages to go full screen: there the button switches to a focus mode that tucks away the top bar
  const native = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  const isFs = () => native() || document.body.classList.contains('focusmode');
  const sync = () => { const on = isFs(); fsBtn.setAttribute('aria-pressed', String(on)); fsBtn.setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen'); fsBtn.title = on ? 'Exit full screen' : 'Full screen';
    $('fsIcon').setAttribute('d', on ? 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5' : 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'); };
  const iPhone = /iPhone|iPod/.test(navigator.userAgent);
  // opened from the Home Screen: already full screen, so the button isn't needed
  const installed = navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches);
  if (installed) fsBtn.hidden = true;
  const mac = /Mac/.test(navigator.platform || navigator.userAgent) && !iPhone;
  let tipShown = false;
  const focusMode = (on, why) => {
    document.body.classList.toggle('focusmode', on);
    if (on && !tipShown) {
      tipShown = true;
      toast(iPhone ? (NET === 'firebase'
          ? 'iPhone browsers don’t allow full screen. For full screen, tap Share, then Add to Home Screen, and open Mahjong from there. For now the extras are tucked away.'
          : 'iPhone browsers don’t allow full screen, so the extras are tucked away. For true full screen, open the website version and add it to your Home Screen.')
        : 'This window didn’t allow full screen, so the extras are tucked away. For true full screen use your browser’s own: ' + (mac ? 'Control-Command-F' : 'F11') + '.');
    }
  };
  fsBtn.addEventListener('click', async () => {
    if (document.body.classList.contains('focusmode')) { focusMode(false); sync(); return; }
    if (native()) { try { await exit.call(document); } catch (e) {} sync(); return; }
    const allowed = document.fullscreenEnabled !== false || document.webkitFullscreenEnabled === true;
    if (!req || !allowed || iPhone) { focusMode(true); sync(); return; }
    try { const p = req.call(root, { navigationUI: 'hide' }); if (p && p.then) await p; } catch (e) { /* checked below */ }
    // some browsers refuse silently: if nothing changed shortly after, fall back
    setTimeout(() => { if (!native()) focusMode(true); sync(); }, 450);
    sync();
  });
  document.addEventListener('fullscreenchange', sync); document.addEventListener('webkitfullscreenchange', sync);
}
$('rulesClose').addEventListener('click', () => { $('rules').hidden = true; });
$('soundBtn').setAttribute('aria-pressed', String(!muted));
$('soundBtn').addEventListener('click', () => { muted = !muted; store.set('muted', muted ? '1' : '0'); $('soundBtn').setAttribute('aria-pressed', String(!muted)); });

// tilt-to-look: the phone's orientation moves the viewpoint, like looking through a window
const permsP = window.claude && window.claude.use ? window.claude.use('permissions').catch(() => null) : Promise.resolve(null);
let tiltOff = null;
$('tiltBtn').addEventListener('click', async () => {
  if (!stage) return;
  const b = $('tiltBtn');
  const stop = () => { stage.tilt = false; stage.setHead(0, 0); b.setAttribute('aria-pressed', 'false'); if (tiltOff) tiltOff(); tiltOff = null; };
  if (stage.tilt) { stop(); return; }
  const no = () => { stop(); toast('Tilt is not available on this device or in this app. Drag or move the mouse to look around.'); };
  try {
    const perms = await Promise.race([permsP, new Promise(r => setTimeout(() => r(null), 1200))]);
    if (perms && perms.request) await perms.request(['motion']);
  } catch (e) { /* fall through to the browser's own prompt */ }
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      if ((await DeviceOrientationEvent.requestPermission()) !== 'granted') { no(); return; }
    }
  } catch (e) { no(); return; }
  let got = false, base = null;
  const onTilt = e => {
    if (e.gamma == null || e.beta == null) return;
    got = true;
    if (!base) base = { g: e.gamma, b: e.beta };
    stage.setHead((e.gamma - base.g) / 22, -(e.beta - base.b) / 22);
  };
  window.addEventListener('deviceorientation', onTilt);
  tiltOff = () => window.removeEventListener('deviceorientation', onTilt);
  stage.tilt = true; b.setAttribute('aria-pressed', 'true');
  setTimeout(() => { if (!got && stage.tilt) no(); }, 1500);
});

// ---------- start: keep a game across a republish, then connect to online tables ----------
const hot = window.claude && window.claude.hot;
if (hot && hot.snapshot) hot.snapshot(() => ({ code: table && !table.local && table.state ? table.state.code : null, local: table && table.local ? table.state : null }));
function start(data) {
  if (data && data.local && data.local.phase) openTable(null, data.local);
  else if (data && data.code) pendingCode = data.code;
  render();
}
if (hot && hot.ready) hot.ready(start); else start((hot && hot.data) || {});

(async () => {
  const c = window.claude;
  const offline = () => { $('netNote').textContent = 'Let’s play starts a game against bots.'; };
  if (!c || !c.use) {
    import('./install.js').then(x => x.setupInstall()).catch(() => {});
    // the public website: Firebase, if this copy of the site has been given its setup keys
    const cfg = await import('./firebase-config.js').then(x => x.default).catch(() => null);
    if (!cfg || !cfg.apiKey) { $('netNote').textContent = 'Let’s play starts a game against bots.'; return; }
    try {
      const { startFirebase } = await import('./net-firebase.js');
      const fb = await startFirebase(cfg);
      db = fb.db; uid = fb.uid; canWrite = true; NET = 'firebase';
    } catch (e) { $('netNote').textContent = 'Couldn’t reach online tables just now. Practice works, and you can reload to try again.'; return; }
    $('joinBtn').disabled = false;
    const invited = (new URLSearchParams(location.search).get('table') || '').toUpperCase();
    if (/^[A-Z]{4}$/.test(invited)) setInvite(invited); else $('netNote').textContent = '';
    if (pendingCode && !table) openTable(db.doc('tables/' + pendingCode)); else render();
    return;
  }
  let d = null, u = null;
  try { [d, u] = await Promise.all([c.use('db'), c.use('user')]); } catch (e) { /* treated as offline */ }
  if (u) {
    try {
      const id = await u.id(); if (id) uid = id;
      if ((await u.can('data.write')) === false) canWrite = false;
    } catch (e) { /* keep the local id */ }
  }
  db = d;
  if (!db) { offline(); return; }
  $('joinBtn').disabled = false;
  const hashCode = (location.hash.match(/^#table-([a-z]{4})$/i) || [])[1];
  if (hashCode) setInvite(hashCode.toUpperCase());
  else $('netNote').textContent = canWrite ? '' : 'You can watch tables. To play, ask the owner for permission to contribute.';
  if (pendingCode && !table) openTable(db.doc('tables/' + pendingCode));
  else render();
})();

// ---------- the menu: every control lives behind the button by the logo ----------
{
  const menu = $('menu'), mb = $('menuBtn');
  const setOpen = open => { menu.hidden = !open; mb.setAttribute('aria-expanded', String(open)); };
  mb.addEventListener('click', e => { e.stopPropagation(); setOpen(menu.hidden); });
  menu.addEventListener('click', e => { if (e.target.closest('button')) setTimeout(() => setOpen(false), 120); });
  document.addEventListener('pointerdown', e => { if (!menu.hidden && !menu.contains(e.target) && !mb.contains(e.target)) setOpen(false); }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !menu.hidden) { setOpen(false); mb.focus(); } });
}

// ---------- Claude's Share and Comments, offered from the menu (and the invite panel) instead of the top bar ----------
var shareCtl = null, shareState = null;
function openShare() { if (shareCtl && shareState) shareCtl.set({ open: !shareState.open }); }
(async () => {
  try {
    const ui = window.claude && window.claude.use ? await window.claude.use('ui') : null;
    if (!ui) return;
    shareCtl = await ui.share({ at: $('menuBtn'), change(x) { shareState = x; for (const id of ['shareBtn', 'invShare', 'lobShare']) $(id).hidden = !x; } });
    $('shareBtn').addEventListener('click', openShare);
    const b = $('commentBtn'); let cs = null;
    const cc = await ui.comment({ at: $('menuBtn'), change(x) { cs = x; b.hidden = !x; } });
    b.addEventListener('click', () => { if (cs && cc) cc.set({ open: !cs.open }); });
  } catch (e) { /* not offered here */ }
})();

// ---------- call history: every Pung, Chow, Kong and Mahjong this game, opened from the bell in the corner ----------
function logCall(st, word, seat, tiles, from, win) {
  const key = st.handNo + '|' + seat + '|' + word + '|' + (tiles ? tiles.join(',') : 'w');
  if (logKeys.has(key)) return;
  logKeys.add(key);
  callLog.push({ hand: st.handNo, word, name: nameOf(st, seat), wind: G.WINDS[G.windOf(st, seat)][0], tiles: tiles ? [...tiles] : null, from, win });
  renderLog();
}
// anyone joining mid-hand still sees the sets already on the table
function seedLog(st) {
  if (!st || !st.melds || st.phase === 'lobby') return;
  for (const s of st.active || []) for (const x of st.melds[s] || []) {
    const word = { pung: 'Pung', chow: 'Chow', kong: 'Kong', ckong: 'Kong' }[x.type];
    const key = st.handNo + '|' + s + '|' + word + '|' + x.tiles.join(',');
    if (!logKeys.has(key)) logCall(st, word, s, x.tiles, x.type === 'ckong' ? 'Concealed, from their own hand' : x.from != null ? 'Called from ' + nameOf(st, x.from) + '’s discard' : 'Added to their Pung', false);
  }
}
// which side of the panel is showing: the calls, or the scorecard
let logTab = store.get('logTab') === 'scores' ? 'scores' : 'calls';
function setLogTab(t) {
  logTab = t; store.set('logTab', t);
  $('tabCalls').setAttribute('aria-selected', String(t === 'calls')); $('tabScores').setAttribute('aria-selected', String(t === 'scores'));
  $('logList').hidden = t !== 'calls'; $('scoreList').hidden = t !== 'scores';
  renderLog();
}
function renderScores() {
  const st = table && table.state, box = $('scoreList');
  if (!st || st.phase === 'lobby') { box.replaceChildren(h('div', { className: 'empty', textContent: 'Scores appear here once the first hand is dealt.' })); return; }
  const me = mySeat(st), seats = st.active.slice().sort((a, b) => (st.scores[b] || 0) - (st.scores[a] || 0));
  const top = st.scores[seats[0]] || 0, anyPts = seats.some(s => st.scores[s]);
  const stand = h('table', { className: 'stand' }, h('tbody', {}, ...seats.map((s, i) => h('tr', { className: anyPts && (st.scores[s] || 0) === top ? 'lead' : '' },
    h('td', { textContent: String(i + 1) }),
    h('td', {}, h('span', { className: 'w', textContent: G.WINDS[G.windOf(st, s)][0] }), nameOf(st, s), ...(s === me ? [h('span', { className: 'you', textContent: 'YOU' })] : [])),
    h('td', { textContent: String(st.scores[s] || 0).replace('-', '−') })))));
  const hist = (st.history || []).slice().reverse();
  const out = [h('div', { className: 'hn', textContent: 'Standings · hand ' + (st.handNo || 1) }), stand, h('div', { className: 'hn', textContent: 'Hand by hand' })];
  if (!hist.length) out.push(h('div', { className: 'empty', textContent: 'No hands finished yet. Each win (or a hand nobody wins) is added here.' }));
  for (const e of hist) {
    if (e.draw) { out.push(h('div', { className: 'hand draw' }, h('span', { className: 'no', textContent: 'Hand ' + e.h }), h('span', { className: 'wn', textContent: 'Nobody won · the wall ran out' }), h('span', { className: 'pts', textContent: '' }))); continue; }
    const gain = e.pay && e.pay[e.w] != null ? e.pay[e.w] : 0;
    out.push(h('div', { className: 'hand' },
      h('span', { className: 'no', textContent: 'Hand ' + e.h }),
      h('span', { className: 'wn', textContent: nameOf(st, e.w) + ' won' }),
      h('span', { className: 'pts', textContent: '+' + gain }),
      h('span', { className: 'how', textContent: (e.self ? 'Drew the winning tile' : 'On ' + nameOf(st, e.from) + '’s discard') + ' · ' + e.fan + ' fan' + (e.items && e.items.length ? ' · ' + e.items.join(', ') : '') })));
  }
  box.replaceChildren(...out);
}
function renderLog() {
  const open = !$('log').hidden;
  if (open && logTab === 'scores') renderScores();
  if (open) logSeen = callLog.length;
  const unseen = callLog.length - logSeen;
  $('logBadge').hidden = unseen <= 0; $('logBadge').textContent = unseen > 9 ? '9+' : String(unseen);
  if (!open) return;
  const list = $('logList');
  if (!callLog.length) { list.replaceChildren(h('div', { className: 'empty', textContent: 'No calls yet. Pungs, Chows, Kongs and wins will appear here.' })); return; }
  const out = []; let hand = null;
  for (let i = callLog.length - 1; i >= 0; i--) {
    const e = callLog[i];
    if (e.hand !== hand) { hand = e.hand; out.push(h('div', { className: 'hn', textContent: 'Hand ' + e.hand })); }
    out.push(h('div', { className: 'ent' + (e.win ? ' win' : '') },
      h('span', { className: 'word', textContent: e.word }),
      h('span', { className: 'nm' }, h('span', { className: 'w', textContent: e.wind }), e.name),
      h('div', { className: 'fr', textContent: e.from }),
      ...(e.tiles ? [tileRow([{ tiles: e.tiles }])] : [])));
  }
  list.replaceChildren(...out);
}
{
  const lg = $('log'), lb = $('logBtn');
  const setOpen = open => { lg.hidden = !open; lb.setAttribute('aria-expanded', String(open)); if (open) { $('menu').hidden = true; $('menuBtn').setAttribute('aria-expanded', 'false'); } renderLog(); };
  lb.addEventListener('click', e => { e.stopPropagation(); setOpen(lg.hidden); });
  $('logClose').addEventListener('click', () => setOpen(false));
  $('tabCalls').addEventListener('click', () => setLogTab('calls')); $('tabScores').addEventListener('click', () => setLogTab('scores'));
  setLogTab(logTab);
  document.addEventListener('pointerdown', e => { if (!lg.hidden && !lg.contains(e.target) && !lb.contains(e.target)) setOpen(false); }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !lg.hidden) { setOpen(false); lb.focus(); } });
  renderLog();
}

// ---------- whenever you have a play to make, bring your whole hand into view under the card ----------
var playView = null;   // the view you had before, restored when the moment passes
function syncPlayView() {
  if (!stage) return;
  const lc = $('lastCard'), ch = $('chance');
  const moment = (!lc.hidden && !!lc.querySelector('.calls')) || !ch.hidden;
  document.body.classList.toggle('playing-call', moment);
  if (moment && !playView) {
    playView = { zoom: stage.zoomT };
    if (stage.focused) stage.unfocus();
    stage.setZoom(1); stage.setPlay(true);
  } else if (!moment && playView) {
    const z = playView.zoom; playView = null;
    stage.setPlay(false);
    if (!stage.focused) stage.setZoom(z);
  }
}

// copy the invite code (clipboard writes are allowed from a click)
$('copyCode').addEventListener('click', () => shareInvite($('lobbyNote')));

// keep the name and its pencil centred in the plaque: the field is sized to the name it holds
{
  const nk = $('nick'), meas = document.createElement('span');
  meas.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;left:-9999px;top:0';
  document.body.append(meas);
  const fit = () => {
    nk.classList.toggle('empty', !nk.value);
    const cs = getComputedStyle(nk); meas.style.font = cs.font; meas.style.letterSpacing = cs.letterSpacing;
    meas.textContent = nk.value || nk.placeholder;
    nk.style.width = Math.ceil(meas.getBoundingClientRect().width + 4) + 'px';
  };
  nk.addEventListener('input', fit); window.addEventListener('resize', fit);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
  fit();
}

// the opening: the room fades up and the crest fades in large, then settles; replayed each time; tap to skip
function playLogo() {
  const it = $('intro'); if (!it) return;
  it.classList.remove('play'); void it.offsetWidth; it.classList.add('play');
}
function skipIntro() {
  const it = $('intro'); if (!it || !it.classList.contains('play')) return;
  for (const a of it.getAnimations({ subtree: true })) { const t = a.effect && a.effect.getComputedTiming(); if (t && t.iterations !== Infinity) a.finish(); }
}
$('intro').addEventListener('pointerdown', skipIntro);
document.addEventListener('keydown', e => { if (!$('intro').hidden && e.key !== 'Tab') skipIntro(); });
$('haveCode').addEventListener('click', () => { const r = $('codeRow'), open = r.hidden; r.hidden = !open; $('haveCode').setAttribute('aria-expanded', String(open)); if (open) { $('code').focus(); keepAboveKeyboard(); } });
// The start screen doesn't scroll, so when the phone's keyboard opens we slide its content up just enough
// that the box you're typing in (and its Join button) sits clear above the keyboard, then slide back after.
function keepAboveKeyboard() {
  const col = document.querySelector('#intro .scol'), el = document.activeElement;
  if (!col) return;
  if (!el || !el.matches || !el.matches('#intro input')) { col.style.transform = ''; return; }
  const vv = window.visualViewport, visBottom = vv ? vv.offsetTop + vv.height : innerHeight;
  const cur = parseFloat((col.style.transform.match(/-?[\d.]+/) || [0])[0]) || 0;
  const target = el.id === 'code' ? $('codeRow') : el.closest('.plaque') || el;
  const bottom = target.getBoundingClientRect().bottom - cur;      // where it sits with no slide
  const need = Math.max(0, bottom + 16 - visBottom);
  col.style.transform = need ? `translateY(${-Math.round(need)}px)` : '';
}
for (const id of ['code', 'nick']) {
  $(id).addEventListener('focus', () => { keepAboveKeyboard(); setTimeout(keepAboveKeyboard, 350); setTimeout(keepAboveKeyboard, 800); });
  $(id).addEventListener('blur', () => setTimeout(keepAboveKeyboard, 50));
}
if (window.visualViewport) { visualViewport.addEventListener('resize', keepAboveKeyboard); visualViewport.addEventListener('scroll', keepAboveKeyboard); }
playLogo();

// ---------- live camera and voice at the table ----------
// Switched off for now (not ready): no camera or mic buttons, no permission prompts, no live pictures.
// Set to true to bring it back.
const AV_ON = false;
// Inside Claude the table's live channel is the platform's room; on the website it's direct WebRTC links between players (net-rtc.js).
// Either way each player's camera is sent as small JPEG frames (about 4 a second)
// and their voice as 8 kHz telephone-quality audio in third-of-a-second packets, over the table's live channel.
// Everything is matched to a seat by the sender's account id stamped by the platform, never by what a message claims.
const avOnline = () => !!(table && !table.local && AV.room);
function avatarFor(s, mine) {
  let el = AV.avEls[s];
  if (!el) { el = AV.avEls[s] = h('span', { className: 'av', hidden: true }, h('img', { alt: '' }), h('i', { className: 'live', textContent: 'LIVE' })); }
  const fresh = AV.lastFrame[s] && performance.now() - AV.lastFrame[s] < 3500;
  el.hidden = !fresh; el.classList.toggle('me', !!mine);
  el.querySelector('.live').hidden = !mine;
  el.classList.toggle('talk', (AV.talkUntil[s] || 0) > performance.now());
  return el;
}
function avControls() {
  if (!AV.ctl) {
    const cam = h('button', { className: 'avb cam', title: 'Camera' }), mic = h('button', { className: 'avb mic', title: 'Microphone' });
    cam.setAttribute('aria-label', 'Camera'); mic.setAttribute('aria-label', 'Microphone');
    cam.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 10l5-3v10l-5-3M3 7h12v10H3z"/></svg>';
    mic.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
    cam.addEventListener('click', e => { e.stopPropagation(); avToggle('cam'); });
    mic.addEventListener('click', e => { e.stopPropagation(); avToggle('mic'); });
    AV.ctl = h('span', { className: 'avc' }, cam, mic);
  }
  AV.camB = AV.camB || AV.ctl.children[0]; AV.micB = AV.micB || AV.ctl.children[1];
  AV.camB.setAttribute('aria-pressed', String(AV.cam)); AV.micB.setAttribute('aria-pressed', String(AV.mic));
  AV.camB.title = AV.cam ? 'Turn camera off' : 'Turn camera on'; AV.micB.title = AV.mic ? 'Mute' : 'Unmute';
  return { children: [AV.camB, AV.micB] };
}
// join the table's own live room while seated at an online table; leave it otherwise
async function avSync(st, me) {
  if (!AV_ON) return;
  AV.st = st; AV.seat = me;
  const want = table && !table.local && st && st.code ? 'mj-' + String(st.code).toLowerCase() : '';
  // on the website, keep a direct connection to each other seated person at the table
  const people = () => [0, 1, 2, 3].map(i => st.seats[i]).filter(p => p && !p.bot).map(p => p.uid);
  if (want === AV.roomName && AV.room && AV.room.setPeers) AV.room.setPeers(me >= 0 ? people() : []);
  if (want === AV.roomName || AV.joining) return;
  if (AV.room) { try { AV.room.leave(); } catch (e) {} AV.room = null; avStop(); }
  AV.roomName = want; if (!want) return;
  AV.joining = true;
  try {
    let lobby = window.claude && window.claude.use ? await window.claude.use('room') : null;
    if (!lobby && NET === 'firebase' && window.RTCPeerConnection) {
      const { rtcRoom } = await import('./net-rtc.js');
      lobby = { join: async () => { const r = rtcRoom(db, String(st.code), uid); r.setPeers(me >= 0 ? people() : []); return r; } };
    }
    if (lobby && AV.roomName === want) {
      const r = await lobby.join(want);
      if (AV.roomName !== want) { r.leave(); return; }
      AV.room = r;
      r.on('av', avHear, () => { AV.room = null; render(); });
      r.onPeers(c => { for (const p of c.left) for (const s in AV.frames) if (AV.frames[s] === p.peer) { delete AV.lastFrame[s]; } render(); });
      render();
      if (store.get('avWanted') === '1') avStart(true).catch(() => {});
    }
  } catch (e) { /* live room unavailable: the game plays without camera and voice */ }
  finally { AV.joining = false; }
}
function seatOfSender(msg) {
  const st = AV.st; if (!st || !st.seats) return -1;
  if (msg.by) { const s = [0, 1, 2, 3].find(i => st.seats[i] && st.seats[i].uid === msg.by); return s ?? -1; }
  return -1;
}
// ---- receiving ----
function avHear(msg) {
  if (msg.sameTab) return;
  const s = seatOfSender(msg), d = msg.data; if (s < 0 || !d || typeof d !== 'object') return;
  if (d.k === 'v' && typeof d.d === 'string' && d.d.startsWith('data:image/jpeg;base64,')) {
    const el = avatarFor(s, false); el.querySelector('img').src = d.d; AV.lastFrame[s] = performance.now(); AV.frames[s] = msg.peer;
    if (el.hidden) render();
  } else if (d.k === 'a' && typeof d.d === 'string') playChunk(s, d.d);
  else if (d.k === 'off') { delete AV.lastFrame[s]; render(); }
}
const ULAW = (() => { const t = new Float32Array(256); for (let i = 0; i < 256; i++) { const u = ~i & 255, sign = u & 128, e = (u >> 4) & 7, m = u & 15; let x = ((m << 3) + 132) << e; x -= 132; t[i] = (sign ? -x : x) / 32768; } return t; })();
function playChunk(s, b64) {
  if (!AV.pctx) { try { AV.pctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; } }
  const ctx = AV.pctx; if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  let bin; try { bin = atob(b64); } catch (e) { return; }
  const n = bin.length, buf = ctx.createBuffer(1, n, 8000), ch = buf.getChannelData(0); let e2 = 0;
  for (let i = 0; i < n; i++) { const v = ULAW[bin.charCodeAt(i)]; ch[i] = v; e2 += v * v; }
  const now = ctx.currentTime; let t = AV.next[s] || 0;
  if (t < now + 0.12 || t > now + 1.2) t = now + 0.18;   // keep the delay short: drop any backlog
  const src = ctx.createBufferSource(); src.buffer = buf; src.connect(ctx.destination); src.start(t);
  AV.next[s] = t + buf.duration;
  if (Math.sqrt(e2 / n) > 0.02) { AV.talkUntil[s] = performance.now() + 450; const el = AV.avEls[s]; if (el) { el.classList.add('talk'); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('talk'), 460); } }
}
// browsers only play sound after a tap: wake the speaker on the first one
document.addEventListener('pointerdown', () => { if (AV.pctx && AV.pctx.state === 'suspended') AV.pctx.resume().catch(() => {}); }, true);
// ---- sending ----
async function avToggle(kind) {
  if (!AV.stream) { store.set('avWanted', '1'); try { await avStart(false); } catch (e) {} return; }
  if (kind === 'cam') AV.cam = !AV.cam; else AV.mic = !AV.mic;
  AV.stream.getVideoTracks().forEach(t => (t.enabled = AV.cam)); AV.stream.getAudioTracks().forEach(t => (t.enabled = AV.mic));
  if (!AV.cam && AV.room) { AV.room.emit('av', { k: 'off' }).catch(() => {}); delete AV.lastFrame[AV.seat]; }
  if (!AV.cam && !AV.mic) { avStop(); store.set('avWanted', '0'); }
  render();
}
async function avStart(quiet) {
  if (!AV_ON) return;
  if (AV.stream || !avOnline()) return;
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 320 }, height: { ideal: 240 }, facingMode: 'user' }, audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (e) {
    if (!quiet) toast(e && e.name === 'NotFoundError' ? 'No camera or microphone was found on this device.' : 'Camera and microphone aren’t available here. Allow them when asked, or open the game in a web browser rather than the Claude app.');
    return;
  }
  AV.stream = stream; AV.cam = stream.getVideoTracks().length > 0; AV.mic = stream.getAudioTracks().length > 0;
  // video: a hidden element feeds a square canvas, sent as small JPEG frames
  const vid = document.createElement('video'); vid.muted = true; vid.playsInline = true; vid.srcObject = stream; vid.play().catch(() => {});
  const cv = document.createElement('canvas'); cv.width = cv.height = 112; const cx = cv.getContext('2d');
  clearInterval(AV.vTimer);
  AV.vTimer = setInterval(() => {
    if (!AV.cam || !AV.room || !vid.videoWidth) return;
    const w = vid.videoWidth, hh = vid.videoHeight, side = Math.min(w, hh);
    cx.save(); cx.translate(112, 0); cx.scale(-1, 1); cx.drawImage(vid, (w - side) / 2, (hh - side) / 2, side, side, 0, 0, 112, 112); cx.restore();
    let q = 0.62, url = cv.toDataURL('image/jpeg', q);
    while (url.length > 3700 && q > 0.25) { q -= 0.08; url = cv.toDataURL('image/jpeg', q); }
    if (url.length > 3900) return;
    AV.room.emit('av', { k: 'v', d: url }).catch(() => {});
    if (AV.seat >= 0) { const el = avatarFor(AV.seat, true); el.querySelector('img').src = url; const was = el.hidden; AV.lastFrame[AV.seat] = performance.now(); if (was) render(); }
  }, 250);
  // voice: 8 kHz mu-law, about a third of a second per packet, only while you're talking
  try {
    const ctx = AV.actx = new (window.AudioContext || window.webkitAudioContext)();
    const src = ctx.createMediaStreamSource(stream), proc = AV.proc = ctx.createScriptProcessor(4096, 1, 1), mute = ctx.createGain();
    mute.gain.value = 0; src.connect(proc); proc.connect(mute); mute.connect(ctx.destination);
    const ratio = ctx.sampleRate / 8000; let acc = [], pos = 0;
    proc.onaudioprocess = ev => {
      const inp = ev.inputBuffer.getChannelData(0);
      for (; pos < inp.length; pos += ratio) { const a = Math.floor(pos), b = Math.min(inp.length - 1, Math.floor(pos + ratio)); let sum = 0; for (let i = a; i <= b; i++) sum += inp[i]; acc.push(sum / (b - a + 1)); }
      pos -= inp.length;
      while (acc.length >= 2600) {
        const chunk = acc.splice(0, 2600); let e2 = 0; for (const v of chunk) e2 += v * v; const rms = Math.sqrt(e2 / chunk.length);
        if (rms > 0.012) AV.hang = 3; else AV.hang = Math.max(0, AV.hang - 1);
        if (!AV.mic || !AV.room || AV.hang === 0) continue;
        let str = ''; for (const v of chunk) str += String.fromCharCode(linToUlaw(v));
        AV.room.emit('av', { k: 'a', d: btoa(str) }).catch(() => {});
        if (AV.seat >= 0 && rms > 0.02) { const el = AV.avEls[AV.seat]; if (el) { el.classList.add('talk'); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('talk'), 460); } }
      }
    };
  } catch (e) { /* no voice on this browser; camera still works */ }
  store.set('avWanted', '1');
  render();
}
function linToUlaw(x) {
  let s = Math.max(-1, Math.min(1, x)) * 32767 | 0; const sign = s < 0 ? 0x80 : 0; if (sign) s = -s;
  s = Math.min(s + 132, 32635); let e = 7; for (let m = 0x4000; (s & m) === 0 && e > 0; m >>= 1) e--;
  return ~(sign | (e << 4) | ((s >> (e + 3)) & 15)) & 255;
}
function avStop() {
  clearInterval(AV.vTimer);
  if (AV.stream) AV.stream.getTracks().forEach(t => t.stop());
  if (AV.proc) { AV.proc.onaudioprocess = null; try { AV.proc.disconnect(); } catch (e) {} }
  if (AV.actx) AV.actx.close().catch(() => {});
  if (AV.room) AV.room.emit('av', { k: 'off' }).catch(() => {});
  AV.stream = null; AV.actx = null; AV.proc = null; AV.cam = AV.mic = false;
  if (AV.seat >= 0) delete AV.lastFrame[AV.seat];
}
// hide a player's picture a few seconds after their frames stop arriving
setInterval(() => { const now = performance.now(); for (const s in AV.avEls) { const el = AV.avEls[s]; if (!el.hidden && !(AV.lastFrame[s] && now - AV.lastFrame[s] < 3500)) { el.hidden = true; } } }, 1000);

// ---------- inviting players: the table code, Claude's Share for access, and a ready-to-send invitation ----------
const GAME_URL = 'https://claude.ai/artifact/7GnL5oD3MgYifSUMsWGyYK';
const gameLink = () => NET === 'firebase' ? location.origin + location.pathname + '?table=' + curCode() : GAME_URL + '#table-' + curCode().toLowerCase();
const curCode = () => (table && !table.local && table.state && table.state.code) || '';
async function copyLink(noteEl, quick = false) {
  const link = gameLink();
  try { await navigator.clipboard.writeText(link); toast(quick ? 'Link copied. Text it to a friend.' : 'Invite link copied. Paste it into a text or email.'); if (noteEl) noteEl.textContent = ''; }
  catch (e) {
    if (quick) { openInvite(); return; }    // copying isn't allowed here: show the link so it can be copied by hand
    if (noteEl) noteEl.textContent = link; toast('Copy isn’t available here. The link is shown so you can copy it.');
  }
}
var invSeat = -1;
function openInvite(seat) {
  const c = curCode(); if (!c) { toast('Create a table first, then invite players to it.'); return; }
  invSeat = typeof seat === 'number' ? seat : -1;
  const st = table && table.state;
  $('invBot').hidden = !(invSeat >= 0 && st && isHost(st) && st.phase === 'lobby' && !st.seats[invSeat]);
  $('invCode').textContent = c; $('invNote').textContent = ''; $('invite').hidden = false;
  $('menu').hidden = true; $('menuBtn').setAttribute('aria-expanded', 'false');
}
$('inviteBtn').addEventListener('click', () => openInvite());
$('invBot').addEventListener('click', () => { if (invSeat >= 0) patch({ seats: { [invSeat]: { uid: 'bot' + invSeat, name: botName(table.state), bot: true } } }); $('invite').hidden = true; });
$('invClose').addEventListener('click', () => { $('invite').hidden = true; });
$('invShare').addEventListener('click', openShare); $('lobShare').addEventListener('click', openShare);
$('invCopy').addEventListener('click', () => shareInvite($('invNote')));
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('invite').hidden) $('invite').hidden = true; });
setInterval(() => { $('inviteBtn').hidden = !curCode(); }, 800);


// tap a player's avatar to open their name and score; it folds away again after a few seconds
for (let v = 0; v < 4; v++) $('who' + v).addEventListener('click', () => {
  const s = +$('who' + v).dataset.seat; if (Number.isNaN(s)) return;
  if (whoOpen.has(s)) whoOpen.delete(s); else { whoOpen.add(s); clearTimeout(whoTimers[s]); whoTimers[s] = setTimeout(() => { whoOpen.delete(s); render(); }, 5000); }
  render();
});
// your own camera picture and the camera / mic buttons, tucked into a small dock at the lower left
function renderDock(me) {
  if (!AV_ON) { $('avDock').hidden = true; return; }
  const d = $('avDock'), show = avOnline() && me >= 0 && !!(table && table.state && table.state.phase !== 'lobby');
  d.hidden = !show; if (!show) return;
  const mine = avatarFor(me, true), live = !mine.hidden;
  let pic = d.querySelector('.me'); if (!pic) { pic = h('span', { className: 'me' }, h('img', { alt: 'Your camera' })); }
  pic.hidden = !live; if (live) pic.querySelector('img').src = mine.querySelector('img').src;
  pic.classList.toggle('talk', mine.classList.contains('talk'));
  const [cam, mic] = avControls().children;
  if (d.children[0] !== pic || d.children[1] !== cam || d.children[2] !== mic) d.replaceChildren(pic, cam, mic);
}

// change your name at any time: it updates the start screen, and your seat if you're at a table
function openName() {
  $('nmIn').value = $('nick').value.trim(); $('nmErr').textContent = ''; $('namePanel').hidden = false;
  $('menu').hidden = true; $('menuBtn').setAttribute('aria-expanded', 'false'); $('nmIn').focus(); $('nmIn').select();
}
$('nameBtn').addEventListener('click', openName);
$('nmClose').addEventListener('click', () => { $('namePanel').hidden = true; });
$('nmIn').addEventListener('input', () => { $('nmErr').textContent = ''; });
$('nameForm').addEventListener('submit', e => {
  e.preventDefault();
  const n = $('nmIn').value.trim().slice(0, 16);
  if (!n) { $('nmErr').textContent = 'Type a name first.'; $('nmIn').focus(); return; }
  $('nick').value = n; store.set('nick', n); $('nick').dispatchEvent(new Event('input'));
  const st = table && table.state, me = st ? mySeat(st) : -1;
  if (st && me >= 0 && st.seats[me]) {
    if (table.local) commit(d => { d.seats[me].name = n; });
    else patch({ seats: { [me]: { ...st.seats[me], name: n } } });
  }
  $('namePanel').hidden = true; toast('You’re now ' + n + ' at the table.');
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('namePanel').hidden) $('namePanel').hidden = true; });

// ---------- close-up rack (upright phones) ----------
// The empty lower part of an upright phone shows your hand again, large: tap to choose, tap again to discard,
// drag a tile sideways to move it in your hand, exactly as on the table.
var rackSig = '', rackDrag = null;
const UPRIGHT = matchMedia('(orientation:portrait) and (max-width:600px)');
function renderRack(st, me) {
  const rack = $('rack'), on = !!stage && UPRIGHT.matches && me >= 0 && st && ['play', 'claim'].includes(st.phase) && myOrder.length > 0;
  document.body.classList.toggle('rackon', on);
  if (!on) { rack.hidden = true; rackSig = ''; if (stage) stage.setLift(0); return; }
  rack.hidden = false;
  const rb = (document.body.classList.contains('playing-call') ? 0 : $('actions').offsetHeight);
  rack.style.bottom = rb + 'px'; document.documentElement.style.setProperty('--rackB', rb + 'px');
  document.documentElement.style.setProperty('--rackTop', rack.offsetHeight + 'px');
  const myTurn = st.phase === 'play' && st.turn === me;
  const sig = [myOrder.join(','), sel, myTurn].join('|');
  if (sig === rackSig) return;
  rackSig = sig;
  rack.classList.toggle('turn', myTurn);
  const row = $('rackTiles');
  row.replaceChildren(...myOrder.map(id => {
    const c = faceCanvas(G.kindOf(id)); c.dataset.id = id; c.className = id === sel ? 'sel' : '';
    c.setAttribute('role', 'button'); c.setAttribute('aria-label', G.kindName(G.kindOf(id)) + (id === sel ? ', chosen' : ''));
    return c;
  }));
  requestAnimationFrame(() => {
    document.documentElement.style.setProperty('--rackTop', rack.offsetHeight + 'px');
    // move the table up so it sits in the space above the rack
    if (stage) stage.setLift(Math.round((rack.offsetHeight + rb) * 0.5));
  });
  if (rackDrag && rackDrag.moved) liftDragged();
}
// the tile you're dragging lifts off the rack and follows your finger
function liftDragged() {
  const c = document.querySelector('#rackTiles canvas[data-id="' + rackDrag.id + '"]'); if (!c) return;
  c.classList.add('drag'); c.style.transform = '';
  const r = c.getBoundingClientRect();
  c.style.transform = `translate(${rackDrag.cx - (r.left + r.width / 2)}px, ${rackDrag.cy - (r.top + r.height / 2) - 14}px) scale(1.12)`;
}
UPRIGHT.addEventListener('change', () => render());
(() => {
  const row = $('rackTiles');
  row.addEventListener('pointerdown', e => {
    const c = e.target.closest('canvas'); if (!c) return;
    rackDrag = { id: +c.dataset.id, x: e.clientX, y: e.clientY, moved: false };
    row.setPointerCapture(e.pointerId);
  });
  row.addEventListener('pointermove', e => {
    if (!rackDrag) return;
    if (!rackDrag.moved && Math.hypot(e.clientX - rackDrag.x, e.clientY - rackDrag.y) < 10) return;
    rackDrag.moved = true; rackDrag.cx = e.clientX; rackDrag.cy = e.clientY;
    const me = document.querySelector('#rackTiles canvas.drag');
    if (me) me.style.visibility = 'hidden';           // look past the lifted tile to the one underneath
    const over = document.elementFromPoint(e.clientX, e.clientY), c = over && over.closest && over.closest('#rackTiles canvas');
    if (me) me.style.visibility = '';
    liftDragged();
    if (!c) return;
    const to = myOrder.indexOf(+c.dataset.id), from = myOrder.indexOf(rackDrag.id);
    if (to < 0 || from < 0 || to === from) return;
    myOrder.splice(from, 1); myOrder.splice(to, 0, rackDrag.id);
    render();
  });
  const end = () => {
    const d = rackDrag; rackDrag = null;
    if (d && !d.moved) pickTile(d.id);
    else if (d) { const c = document.querySelector('#rackTiles canvas.drag'); if (c) { c.classList.remove('drag'); c.style.transform = ''; } }
  };
  row.addEventListener('pointerup', end);
  row.addEventListener('pointercancel', () => { rackDrag = null; const c = document.querySelector('#rackTiles canvas.drag'); if (c) { c.classList.remove('drag'); c.style.transform = ''; } });
})();

// ---------- phones play sideways ----------
// Once the hand is dealt, an upright phone shows a "turn your phone" screen over the table; play continues
// as soon as it's turned. Where the browser allows it, the screen is also locked to landscape.
const PHONE_UPRIGHT = matchMedia('(orientation:portrait) and (max-width:600px)');
function syncRotate(st) {
  const s = st || (table && table.state);
  const show = !!s && matchMedia('(orientation:portrait) and (max-width:600px)').matches && ['play', 'claim', 'over'].includes(s.phase);
  $('rotate').hidden = !show;
  document.body.classList.toggle('upright', show);
}
PHONE_UPRIGHT.addEventListener('change', () => { syncRotate(); render(); });
function tryLandscape() { try { const p = screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape'); if (p && p.catch) p.catch(() => {}); } catch (e) {} }
for (const id of ['createBtn', 'newBtn', 'joinBtn', 'startBtn', 'nextBtn']) { const b = $(id); if (b) b.addEventListener('click', tryLandscape); }

// ---------- quick tour ----------
// Shown once on each device when the first hand is dealt (bots wait until it's closed), and any time from the menu.
const G1 = '#e2c27a', G2 = '#9fe1cb', IV = '#f6efd9';
const tileSvg = (x, y, w, lift = 0, glow = false, label = '') => `<g transform="translate(${x},${y - lift})">${glow ? `<rect x="-4" y="-4" width="${w + 8}" height="${w * 1.3 + 8}" rx="9" fill="none" stroke="${G1}" stroke-width="2.5"/>` : ''}<rect width="${w}" height="${w * 1.3}" rx="6" fill="${IV}"/><rect y="${w * 1.3 - 6}" width="${w}" height="8" rx="3" fill="#2a8a62"/>${label ? `<text x="${w / 2}" y="${w * 0.82}" text-anchor="middle" font-size="${w * 0.55}" font-family="Georgia,serif" fill="#8b1d1d">${label}</text>` : ''}</g>`;
const finger = (x, y) => `<g transform="translate(${x},${y})"><circle r="15" fill="rgba(159,225,203,.18)" stroke="${G2}" stroke-width="2"><animate attributeName="r" values="12;18;12" dur="1.4s" repeatCount="indefinite"/></circle><circle r="5" fill="${G2}"/></g>`;
const TUT = [
  { t: 'Choose, then discard', p: 'Tap a tile to lift it. Tap it again to discard it. Drag a tile sideways to move it around your hand.',
    a: `<svg viewBox="0 0 260 130">${[0, 1, 2, 3, 4].map(i => tileSvg(20 + i * 46, 46, 40, i === 2 ? 16 : 0, i === 2, ['一', '二', '三', '四', '五'][i])).join('')}${finger(132, 92)}</svg>` },
  { t: '15 seconds to call', p: 'When someone throws a tile you can use, a card offers Pung, Chow, Kong or Mahjong. You have 15 seconds to tap one, or tap Pass.',
    a: `<svg viewBox="0 0 260 130"><circle cx="60" cy="65" r="44" fill="none" stroke="rgba(226,194,122,.25)" stroke-width="8"/><circle cx="60" cy="65" r="44" fill="none" stroke="${G1}" stroke-width="8" stroke-linecap="round" stroke-dasharray="276" stroke-dashoffset="70" transform="rotate(-90 60 65)"/><text x="60" y="76" text-anchor="middle" font-size="32" font-family="Georgia,serif" fill="${G1}">15</text><rect x="128" y="30" width="112" height="34" rx="17" fill="#1f7a56" stroke="${G1}"/><text x="184" y="53" text-anchor="middle" font-size="15" font-weight="700" font-family="sans-serif" fill="${IV}">PUNG</text><rect x="128" y="74" width="112" height="34" rx="17" fill="none" stroke="rgba(226,194,122,.6)"/><text x="184" y="97" text-anchor="middle" font-size="15" font-family="sans-serif" fill="${G1}">PASS</text></svg>` },
  { t: 'Look around the table', p: 'Double-tap any tiles to lean in, and again to go closer. Double-tap the bare felt to come back to your hand. Pinch to zoom.',
    a: `<svg viewBox="0 0 260 130"><path d="M30 110 L70 30 L190 30 L230 110 Z" fill="#0f5a41" stroke="${G1}" stroke-width="2"/>${[0, 1, 2].map(i => tileSvg(104 + i * 18, 60, 16)).join('')}<circle cx="130" cy="70" r="34" fill="none" stroke="${G2}" stroke-width="2.5" stroke-dasharray="5 5"><animate attributeName="r" values="26;38;26" dur="2s" repeatCount="indefinite"/></circle>${finger(200, 98)}${finger(60, 98)}</svg>` },
  { t: 'Who’s at the table', p: 'Each player’s name sits on the table in front of their rack, and glows on their turn. Double-tap a name to read it.',
    a: `<svg viewBox="0 0 260 130"><g transform="translate(40,38)"><path d="M14 0 H166 L180 14 V40 L166 54 H14 L0 40 V14 Z" fill="#0f5a41" stroke="${G1}" stroke-width="2.5"><animate attributeName="stroke-opacity" values="1;.4;1" dur="1.6s" repeatCount="indefinite"/></path><circle cx="30" cy="27" r="16" fill="${G1}"/><text x="30" y="34" text-anchor="middle" font-size="18" font-family="Georgia,serif" fill="#1a1205">E</text><text x="56" y="26" font-size="20" font-family="Georgia,serif" fill="${IV}">Mochi*</text><text x="57" y="44" font-size="10" letter-spacing="2" font-family="sans-serif" fill="${G1}">EAST · 12 PTS</text></g></svg>` },
];
let tutI = 0, tutOpen = false;
function showTut(i) {
  tutI = Math.max(0, Math.min(TUT.length - 1, i));
  const s = TUT[tutI];
  $('tutN').textContent = tutI + 1; $('tutT').textContent = s.t; $('tutP').textContent = s.p; $('tutArt').innerHTML = s.a;
  $('tutDots').replaceChildren(...TUT.map((_, j) => h('i', { className: j === tutI ? 'on' : '' })));
  $('tutBack').hidden = tutI === 0; $('tutNext').textContent = tutI === TUT.length - 1 ? 'Let’s play' : 'Next';
}
function openTut() {
  tutOpen = true; document.body.classList.add('touring'); $('tut').hidden = false; showTut(0);
  $('menu').hidden = true; $('menuBtn').setAttribute('aria-expanded', 'false'); $('tutNext').focus();
}
function closeTut() { tutOpen = false; document.body.classList.remove('touring'); $('tut').hidden = true; store.set('tourSeen', '1'); }
$('tutNext').addEventListener('click', () => { if (tutI === TUT.length - 1) closeTut(); else { showTut(tutI + 1); $('tutNext').focus(); } });
$('tutBack').addEventListener('click', () => { showTut(tutI - 1); $('tutNext').focus(); });
$('tutSkip').addEventListener('click', closeTut);
$('tutBtn').addEventListener('click', openTut);
document.addEventListener('keydown', e => { if (!tutOpen) return; if (e.key === 'Escape') closeTut(); else if (e.key === 'ArrowRight') showTut(tutI + 1); else if (e.key === 'ArrowLeft') showTut(tutI - 1); });
function maybeTut(st, me) {
  if (tutOpen || me < 0 || !st || st.phase !== 'play' || store.get('tourSeen')) return;
  openTut();
}

// ---------- inviting: the phone's own share sheet ----------
// Where the browser offers it (phones, tablets, Safari and Edge on computers), Invite a player and the invite
// button open the device's own share sheet: Messages, Mail, AirDrop, WhatsApp and so on. Elsewhere, or if the
// share sheet isn't allowed (for example inside another app's frame), the link is copied instead.
const canNativeShare = () => !!(navigator.share && (!navigator.canShare || navigator.canShare({ url: gameLink() })));
async function shareInvite(noteEl) {
  const url = gameLink(), code = curCode();
  if (canNativeShare()) {
    try {
      await navigator.share({ title: 'Mahjong at the Jade Table', text: 'Come play Mahjong with me' + (code ? ' (table ' + code + ')' : '') + '.', url });
      return;
    } catch (e) { if (e && e.name === 'AbortError') return; }   // closed the share sheet: nothing more to do
  }
  copyLink(noteEl, true);
}
if (canNativeShare()) { $('copyCode').textContent = 'Share invite link'; $('invCopy').textContent = 'Share invite link'; }

// ---------- players' names in bold ----------
// Wherever a message names a player (waiting line, claim card, call card, calls list, scorecard, win card,
// toasts), the name is set in bold so you can see who did what at a glance.
function playerNames() {
  const st = table && table.state, out = new Set();
  if (st && st.seats) for (const i of [0, 1, 2, 3]) { const p = st.seats[i]; if (p && p.name) out.add(String(p.name)); }
  return [...out].filter(n => n.length > 1).sort((a, b) => b.length - a.length);
}
function boldNames(root) {
  if (!root) return;
  const names = playerNames(); if (!names.length) return;
  const re = new RegExp('(' + names.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')');
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), todo = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const p = n.parentElement;
    if (!p || p.closest('b.pn, button, input, .tabs, canvas, svg, #scoreList .stand, .nm, .who2')) continue;
    if (re.test(n.nodeValue)) todo.push(n);
  }
  for (const n of todo) {
    const parts = n.nodeValue.split(re), frag = document.createDocumentFragment();
    parts.forEach((t, i) => { if (!t) return; if (i % 2) { const b = document.createElement('b'); b.className = 'pn'; b.textContent = t; frag.append(b); } else frag.append(t); });
    n.replaceWith(frag);
  }
}
const boldObs = new MutationObserver(muts => {
  for (const mu of muts) { const el = mu.target.nodeType === 1 ? mu.target : mu.target.parentElement; if (el) boldNames(el); }
});
// only the panels that carry messages are watched
for (const id of ['actions', 'lastCard', 'pip', 'log', 'result', 'toast', 'chance']) { const el = $(id); if (el) boldObs.observe(el, { childList: true, subtree: true, characterData: true }); }
