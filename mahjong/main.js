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
var NET = 'claude';   // 'claude' inside Claude; 'firebase' on the public website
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
  avSync(st, me); renderWho(st, view, me); renderActions(st, me); renderResult(st, me); renderChance(st, me);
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
let cardOpen = false, cardAuto = -1, cardSig = '', cardTimer = 0;
function openCard() {
  const st = table && table.state;
  if (!st || st.phase === 'lobby' || !st.last) { toast('Nothing has been discarded yet.'); return; }
  cardOpen = true; cardSig = ''; renderCard(st); syncPlayView();
}
function closeCard() { cardOpen = false; cardSig = ''; clearTimeout(cardTimer); $('lastCard').hidden = true; syncPlayView(); }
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
  if (o && !answered && cardAuto !== st.n) { cardAuto = st.n; cardOpen = true; }  // open by itself once per claimable discard
  if (!cardOpen) { card.hidden = true; return; }
  const sig = [st.n, st.phase, me, answered, !!o].join('|');
  if (sig === cardSig) return;
  cardSig = sig;
  const { tile, seat } = st.last, k = G.kindOf(tile);
  const still = st.discards[seat][st.discards[seat].length - 1] === tile;
  const taker = still ? null : st.active.find(s => st.melds[s].some(m => m.tiles.includes(tile)) || (st.phase === 'over' && st.winner === s));
  const kids = [faceCanvas(k),
    h('div', { className: 'nm', textContent: G.kindName(k) }),
    h('div', { className: 'by', textContent: 'Discarded by ' + nameOf(st, seat) + (taker != null ? ' · taken by ' + nameOf(st, taker) : '') })];
  clearTimeout(cardTimer);
  if (o && !answered) {
    const call = (type, tiles) => () => patch({ claims: { [me]: tiles ? { n: st.n, type, tiles } : { n: st.n, type } } });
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
  } else if (answered) {
    kids.push(h('div', { className: 'by', textContent: answered === 'pass' ? 'You passed. Waiting for the other players.' : 'You called ' + answered + '. Waiting for the other players to answer.' }));
  } else {
    if (me >= 0 && st.phase !== 'over') kids.push(h('div', { className: 'why', textContent: whyNot(st, me) }));
    cardTimer = setTimeout(closeCard, 5000);
  }
  card.replaceChildren(...kids);
  card.hidden = false;
}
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
  for (const s of act) {
    const k = (act.indexOf(s) - vi + len) % len, v = len === 2 ? [0, 2][k] : len === 3 ? [0, 1, 3][k] : k;
    const el = $('who' + v);
    el.hidden = false;
    el.className = 'who plq' + (st.phase === 'play' && st.turn === s ? ' turn' : '');
    el.replaceChildren(
      avatarFor(s, s === me),
      h('span', { className: 'w', title: G.WINDS[G.windOf(st, s)] + ' wind', textContent: G.WINDS[G.windOf(st, s)][0] }),
      h('b', {}, nameOf(st, s), ...(s === me ? [h('i', { textContent: 'YOU' })] : [])),
      h('span', { className: 's', textContent: String(st.scores[s] || 0).replace('-', '−') }),
      ...(s === me && avOnline() ? [avControls()] : []),
    );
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
  const sig = [st.phase, st.n, st.turn, sel, me, mine].join('|');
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
      const call = (type, tiles) => () => patch({ claims: { [me]: tiles ? { n: st.n, type, tiles } : { n: st.n, type } } });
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
  const show = st.phase === 'over';
  $('result').hidden = !show;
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
}

function renderLobby(st) {
  const sig = JSON.stringify([st.seats, st.host, uid, canWrite, st.invites || null]);
  if (sig === lobbySig) return;
  lobbySig = sig;
  $('lobbyCode').textContent = st.code;
  const host = isHost(st), rows = [];
  const seated = [0, 1, 2, 3].some(j => st.seats[j] && st.seats[j].uid === uid);
  for (let i = 0; i < 4; i++) {
    const p = st.seats[i], meHere = p && p.uid === uid;
    const inv = !p && st.invites && st.invites[i] && st.invites[i].name;
    const open = !p && seated;
    const r = h('div', { className: 'cell' + (meHere ? ' me' : '') + (open ? ' open' : '') + (seatInv === i ? ' active' : '') });
    r.dataset.seat = i;
    const who = h('span', { className: 'who2' });
    if (p) who.append(h('span', { className: 'nm' }, nameOf(st, i), ...(meHere ? [h('i', { textContent: 'YOU' })] : [])));
    else if (inv) who.append(h('span', { className: 'nm', textContent: inv }), h('span', { className: 'hint', textContent: open ? 'Tap to invite again' : 'Seat saved' }));
    else who.append(h('span', { className: 'nm', textContent: 'Open seat' }), ...(open ? [h('span', { className: 'hint', textContent: 'Tap to invite a friend' })] : []));
    r.append(h('span', { className: 'no', textContent: String(i + 1) }), who);
    const acts = h('span', { className: 'acts' });
    if (!p && inv) {
      const x = h('button', { textContent: '✕', title: 'Cancel invite' }); x.setAttribute('aria-label', 'Cancel invite for ' + inv);
      x.addEventListener('click', e => { e.stopPropagation(); patch({ invites: { [i]: null } }); });
      r.append(h('span', { className: 'wait' }, h('span', { className: 'dots' }, h('i'), h('i'), h('i')), h('span', {}, 'Invited, waiting for ', h('b', { textContent: inv.split(/\s+/)[0] })), ...(host || seated ? [x] : [])));
    }
    if (!p && canWrite && !seated) acts.append(btn('Sit here', 'go', () => sit(i)));
    if (!p && !inv && host) acts.append(btn('Add bot', '', () => patch({ seats: { [i]: { uid: 'bot' + i, name: 'Bot ' + (i + 1), bot: true } } })));
    if (p && p.bot && host) acts.append(btn('Remove', '', () => patch({ seats: { [i]: null } })));
    if (meHere) acts.append(btn('Stand up', '', () => patch({ seats: { [i]: null } })));
    acts.querySelectorAll('button').forEach(b2 => b2.addEventListener('click', e => e.stopPropagation()));
    if (acts.children.length) r.append(acts);
    if (open) {
      r.tabIndex = 0; r.setAttribute('role', 'button'); r.setAttribute('aria-label', 'Invite a friend to seat ' + (i + 1));
      r.addEventListener('click', () => openSeatInvite(i, r));
      r.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openSeatInvite(i, r); } });
    }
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
var pipTimer = 0;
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
  $('pip').classList.add('on');
  clearTimeout(pipTimer); pipTimer = setTimeout(() => $('pip').classList.remove('on'), 3200);
  return true;
}

function announce(st) {
  const c = st.call, word = { pung: 'Pung', chow: 'Chow', kong: 'Kong', win: 'Mahjong', draw: 'Draw' }[c.type];
  if (!word) { clack(); return; }
  chime(c.type === 'win');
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
    if (p && p.bot && ((host && el > 900) || (me >= 0 && el > 9000))) {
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
if (stage) {
  stage.onPick = id => {
    const st = table && table.state;
    if (!st || st.phase === 'lobby') return;
    const me = mySeat(st);
    if (me < 0 || !st.hands[me].includes(id)) return;
    if (sel === id && st.phase === 'play' && st.turn === me) { doDiscard(id); return; }
    sel = sel === id ? null : id;
    render();
  };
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
  for (const i of spots) st.seats[i] = { uid: 'bot' + i, name: 'Bot ' + G.WINDS[i], bot: true };
  G.startHand(st);
  openTable(null, st);
});
$('createBtn').addEventListener('click', async () => {
  if (!db) return;
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const code = Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join('');
  const st = G.newTable(code, uid);
  st.seats[0] = { uid, name: nick(), bot: false };
  $('createBtn').disabled = true;
  try { const ref = db.doc('tables/' + code); await ref.set(st); openTable(ref, st); }
  catch (e) { toast('Could not create a table. You need permission to contribute to this page.'); }
  $('createBtn').disabled = !canWrite;
});
$('joinBtn').addEventListener('click', () => {
  const code = $('code').value.trim().toUpperCase();
  if (!db) return;
  if (!/^[A-Z]{4}$/.test(code)) { toast('Enter the four-letter table code.'); return; }
  openTable(db.doc('tables/' + code));
});
$('leaveBtn').addEventListener('click', () => {
  const st = table && table.state;
  if (st && !table.local && st.phase === 'lobby') { const me = mySeat(st); if (me >= 0) patch({ seats: { [me]: null } }); }
  closeTable(); render();
});
$('startBtn').addEventListener('click', () => commit(d => (d.phase === 'lobby' ? G.startHand(d) : false)));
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
  const mac = /Mac/.test(navigator.platform || navigator.userAgent) && !iPhone;
  let tipShown = false;
  const focusMode = (on, why) => {
    document.body.classList.toggle('focusmode', on);
    if (on && !tipShown) {
      tipShown = true;
      toast(iPhone ? 'iPhone browsers don’t allow true full screen, so the extras are tucked away. Turn your phone sideways for the biggest table.'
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
  const offline = () => { $('netNote').textContent = 'Online tables work on the published page when you are signed in to Claude. Practice works anywhere.'; };
  if (!c || !c.use) {
    // the public website: Firebase, if this copy of the site has been given its setup keys
    const cfg = await import('./firebase-config.js').then(x => x.default).catch(() => null);
    if (!cfg || !cfg.apiKey) { $('netNote').textContent = 'Practice against bots below. Online tables aren’t set up on this copy of the game.'; return; }
    try {
      const { startFirebase } = await import('./net-firebase.js');
      const fb = await startFirebase(cfg);
      db = fb.db; uid = fb.uid; canWrite = true; NET = 'firebase';
    } catch (e) { $('netNote').textContent = 'Couldn’t reach online tables just now. Practice works, and you can reload to try again.'; return; }
    $('createBtn').disabled = false; $('joinBtn').disabled = false;
    const invited = (new URLSearchParams(location.search).get('table') || '').toUpperCase();
    if (/^[A-Z]{4}$/.test(invited)) {
      $('code').value = invited;
      $('netNote').textContent = 'You’re invited to table ' + invited + '. Type your name above, then tap Join with code.';
    } else $('netNote').textContent = 'Online tables are ready. Create one and invite your family.';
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
  $('createBtn').disabled = !canWrite; $('joinBtn').disabled = false;
  $('netNote').textContent = canWrite
    ? 'Online tables are ready. Each player needs access to this page with permission to contribute.'
    : 'You can watch tables. To play, ask the owner for permission to contribute.';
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
    shareCtl = await ui.share({ at: $('menuBtn'), change(x) { shareState = x; for (const id of ['shareBtn', 'invShare']) $(id).hidden = !x; } });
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
function renderLog() {
  const open = !$('log').hidden;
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
$('copyCode').addEventListener('click', async () => {
  const code = $('lobbyCode').textContent.trim();
  try { await navigator.clipboard.writeText(code); toast('Invite code ' + code + ' copied.'); }
  catch (e) { toast('Copy isn’t available here. The code is ' + code + '.'); }
});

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

// the opening sequence: replayed each time the start screen appears; tap anywhere to skip to the end
var introTimer = 0;
function playLogo() {
  const lg = $('lgo'), it = $('intro'); if (!lg || !it) return;
  lg.querySelectorAll('.strip i').forEach(i => { i.style.backgroundImage = 'url(faces/' + String(Math.floor(Math.random() * 42)).padStart(2, '0') + '.jpg)'; });
  lg.classList.remove('go'); it.classList.remove('play'); void it.offsetWidth;
  it.classList.add('play');
  clearTimeout(introTimer); introTimer = setTimeout(() => lg.classList.add('go'), 420);
}
function skipIntro() {
  const it = $('intro'), lg = $('lgo'); if (!it || !it.classList.contains('play')) return;
  clearTimeout(introTimer); lg.classList.add('go');
  requestAnimationFrame(() => { for (const a of it.getAnimations({ subtree: true })) { const t = a.effect && a.effect.getComputedTiming(); if (t && t.iterations !== Infinity) a.finish(); } });
}
$('intro').addEventListener('pointerdown', skipIntro);
document.addEventListener('keydown', e => { if (!$('intro').hidden && e.key !== 'Tab') skipIntro(); });
playLogo();

// ---------- live camera and voice at the table ----------
// The platform has no video calling, so each player's camera is sent as small JPEG frames (about 4 a second)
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
  AV.ctl.children[0].setAttribute('aria-pressed', String(AV.cam)); AV.ctl.children[1].setAttribute('aria-pressed', String(AV.mic));
  AV.ctl.children[0].title = AV.cam ? 'Turn camera off' : 'Turn camera on'; AV.ctl.children[1].title = AV.mic ? 'Mute' : 'Unmute';
  return AV.ctl;
}
// join the table's own live room while seated at an online table; leave it otherwise
async function avSync(st, me) {
  AV.st = st; AV.seat = me;
  const want = table && !table.local && st && st.code ? 'mj-' + String(st.code).toLowerCase() : '';
  if (want === AV.roomName || AV.joining) return;
  if (AV.room) { try { AV.room.leave(); } catch (e) {} AV.room = null; avStop(); }
  AV.roomName = want; if (!want) return;
  AV.joining = true;
  try {
    const lobby = window.claude && window.claude.use ? await window.claude.use('room') : null;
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
const gameLink = () => NET === 'firebase' ? location.origin + location.pathname + '?table=' + curCode() : GAME_URL;
const curCode = () => (table && !table.local && table.state && table.state.code) || '';
function invitationText() { const c = curCode(); return NET === 'firebase' ? 'Come play Mahjong with me at the Jade Table! Tap ' + gameLink() + ', type your name and tap Join with code.' : 'Come play Mahjong with me at the Jade Table! Open ' + GAME_URL + ', tap Join with code, and enter ' + c + '.'; }
async function copyInvite(noteEl) {
  const t = invitationText();
  try { await navigator.clipboard.writeText(t); toast('Invitation copied. Paste it into a text or email.'); if (noteEl) noteEl.textContent = 'Copied. Paste it into a text or email.'; }
  catch (e) { if (noteEl) noteEl.textContent = t; toast('Copy isn’t available here. The invitation is shown below.'); }
}
function openInvite() {
  const c = curCode(); if (!c) { toast('Create a table first, then invite players to it.'); return; }
  $('invCode').textContent = c; $('invNote').textContent = ''; $('invite').hidden = false;
  $('menu').hidden = true; $('menuBtn').setAttribute('aria-expanded', 'false');
}
$('inviteBtn').addEventListener('click', openInvite);
$('invClose').addEventListener('click', () => { $('invite').hidden = true; });
$('invShare').addEventListener('click', openShare);
$('invCopy').addEventListener('click', () => copyInvite($('invNote')));
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('invite').hidden) $('invite').hidden = true; });
setInterval(() => { $('inviteBtn').hidden = !curCode(); }, 800);

// ---------- invite a friend to a seat: a tab slides out beside that seat with their name and email ----------
var seatInv = -1;
function placeTab(cell) {
  const tab = $('seatInv');
  if (innerWidth <= 1040 || !cell) { tab.style.left = ''; tab.style.top = ''; return; }
  const L = $('lobby').getBoundingClientRect(), r = cell.getBoundingClientRect(), gap = 26;
  const left = L.right + gap, th = tab.offsetHeight || 260, cy = r.top + r.height / 2;
  const top = Math.max(70, Math.min(innerHeight - th - 12, cy - th / 2));
  tab.style.left = left + 'px'; tab.style.top = top + 'px';
  tab.style.setProperty('--bw', (left - r.right + 2) + 'px');
  tab.style.setProperty('--by', Math.max(22, Math.min(th - 22, cy - top)) + 'px');
}
function openSeatInvite(i, cell) {
  seatInv = i; const tab = $('seatInv');
  document.querySelectorAll('#seats .cell').forEach(c => c.classList.toggle('active', +c.dataset.seat === i));
  $('siSeat').textContent = 'Seat ' + (i + 1);
  const st = table && table.state, prev = st && st.invites && st.invites[i] && st.invites[i].name;
  $('siName').value = prev || ''; $('siEmail').value = '';
  $('siDone').hidden = true; $('siForm').hidden = false; $('siErr').textContent = '';
  tab.hidden = true; void tab.offsetWidth; tab.hidden = false;
  placeTab(cell); requestAnimationFrame(() => placeTab(cell));
  $('siName').focus({ preventScroll: true });
}
function closeSeatInvite() {
  $('seatInv').hidden = true; seatInv = -1;
  document.querySelectorAll('#seats .cell.active').forEach(c => c.classList.remove('active'));
}
function inviteEmail(name, seat) {
  const me = nick(), code = curCode(), first = name.split(/\s+/)[0];
  const subject = me + ' saved you a seat at the Jade Table';
  const body = [
    'Hi ' + first + ',', '',
    'The tiles are shuffled, the tea is (virtually) hot, and I’ve saved you Seat ' + (seat + 1) + ' at my Mahjong table.', '',
    'Here’s how to pull up a chair:',
    ...(NET === 'firebase'
      ? ['1. Tap your invitation: ' + gameLink(), '2. Type your name and tap “Join with code” (your code, ' + code + ', is already filled in)']
      : ['1. Open the game: ' + GAME_URL, '2. Tap “Join with code” and enter ' + code]),
    '3. Take Seat ' + (seat + 1) + ', then turn on your camera and mic so we can see and hear each other.', '',
    'Bring your best poker face. The dragons are watching.', '', me,
  ].join('\n');
  return { subject, body };
}
var lastInvite = null;
$('siWrite').addEventListener('click', e => {
  e.preventDefault();
  const name = $('siName').value.trim(), email = $('siEmail').value.trim();
  if (!name) { $('siErr').textContent = 'Add their name first.'; $('siName').focus(); return; }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { $('siErr').textContent = 'That email address doesn’t look right.'; $('siEmail').focus(); return; }
  const { subject, body } = inviteEmail(name, seatInv);
  const href = 'mailto:' + encodeURIComponent(email) + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
  lastInvite = { email, subject, body };
  $('siMail').href = href;
  // hand the invitation to their email app right away (from this tap)
  const a = document.createElement('a'); a.href = href; a.target = '_blank'; a.rel = 'noopener'; document.body.append(a); a.click(); a.remove();
  // mark the seat at the table: their name only, the email address is never saved
  if (canWrite && seatInv >= 0 && table && !table.local) patch({ invites: { [seatInv]: { name: name.slice(0, 24) } } });
  $('siDoneMsg').textContent = 'Invitation ready for ' + name.split(/\s+/)[0];
  $('siTo').textContent = 'Your email app opened with it, addressed to ' + email + '. Hit send there.';
  $('siAccess').hidden = !(shareCtl && shareState);
  $('siForm').hidden = true; $('siDone').hidden = false; $('siNote').textContent = '';
  requestAnimationFrame(() => placeTab(document.querySelector('#seats .cell.active')));
});
['siName', 'siEmail'].forEach(id => $(id).addEventListener('input', () => { $('siErr').textContent = ''; }));
$('siCopy').addEventListener('click', async () => {
  if (!lastInvite) return;
  const t = 'To: ' + lastInvite.email + '\nSubject: ' + lastInvite.subject + '\n\n' + lastInvite.body;
  try { await navigator.clipboard.writeText(t); $('siNote').textContent = 'Copied. Paste it into a new email or text.'; } catch (e) { $('siNote').textContent = 'Copy isn’t available here.'; }
});
$('siAccess').addEventListener('click', () => { openShare(); $('siNote').textContent = 'Add them in the sharing panel, with permission to contribute.'; });
$('siClose').addEventListener('click', closeSeatInvite);
addEventListener('resize', () => { if (!$('seatInv').hidden) placeTab(document.querySelector('#seats .cell.active')); });
// the invite form belongs to the lobby: close it when the lobby goes away
setInterval(() => { if ($('lobby').hidden && !$('seatInv').hidden) closeSeatInvite(); }, 500);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('seatInv').hidden) closeSeatInvite(); });
