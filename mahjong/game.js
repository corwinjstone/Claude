// game.js — classic Mahjong rules engine. Pure functions over one plain-JSON table state,
// so the same code runs a practice game in memory and an online game stored in the artifact database.
// Variants (Riichi, American, Taiwanese…) can be added later as sibling modules with the same exports.

export const CLAIM_MS = 15000;
export const WINDS = ['East', 'South', 'West', 'North'];
const SUITS = ['Dot', 'Bam', 'Crak'];
const HONORS = ['East', 'South', 'West', 'North', 'Red dragon', 'Green dragon', 'White dragon'];

// 144 tiles: ids 0-135 are four copies of 34 kinds, ids 136-143 are the 8 flowers/seasons.
// kinds: 0-8 dots, 9-17 bams, 18-26 craks, 27-30 winds E S W N, 31-33 dragons R G W, 34-41 bonus.
export const kindOf = id => (id < 136 ? id >> 2 : 34 + (id - 136));
export const kindName = k => (k < 27 ? `${(k % 9) + 1} ${SUITS[(k / 9) | 0]}` : k < 34 ? HONORS[k - 27] : `Flower ${k - 33}`);

export function newTable(code, host) {
  return {
    code, host, variant: 'classic', phase: 'lobby', n: 0, handNo: 0, dealer: 0,
    seats: { 0: null, 1: null, 2: null, 3: null },
    scores: { 0: 0, 1: 0, 2: 0, 3: 0 },
  };
}

export const nextSeat = (st, s) => st.active[(st.active.indexOf(s) + 1) % st.active.length];
export const windOf = (st, s) => {
  const a = st.active, len = a.length;
  return (a.indexOf(s) - a.indexOf(st.dealer) + len) % len;
};

function counts(ids) {
  const c = new Array(34).fill(0);
  for (const id of ids) c[kindOf(id)]++;
  return c;
}

function drawFor(st, s) {
  while (st.wall.length) {
    const id = st.wall.pop();
    if (kindOf(id) >= 34) { st.flowers[s].push(id); continue; }
    st.hands[s].push(id);
    st.drawn = id;
    return true;
  }
  st.drawn = null;
  return false;
}

function exhaust(st) {
  st.phase = 'over';
  st.winner = -1;
  st.result = { draw: true };
  st.call = { seat: -1, type: 'draw', n: st.n };
  st.history = [...(st.history || []), { h: st.handNo, w: -1, draw: true }].slice(-40);
}

export function startHand(st, rand = Math.random) {
  const active = [0, 1, 2, 3].filter(i => st.seats[i]);
  if (active.length < 2) return false;
  const ids = Array.from({ length: 144 }, (_, i) => i);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  st.active = active;
  if (!active.includes(st.dealer)) st.dealer = active[0];
  st.wall = ids;
  st.hands = {}; st.melds = {}; st.flowers = {}; st.discards = {};
  for (let i = 0; i < 4; i++) { st.hands[i] = []; st.melds[i] = []; st.flowers[i] = []; st.discards[i] = []; }
  for (const s of active) {
    while (st.hands[s].length < 13 && st.wall.length) {
      const id = st.wall.pop();
      (kindOf(id) >= 34 ? st.flowers[s] : st.hands[s]).push(id);
    }
  }
  st.turn = st.dealer; st.phase = 'play'; st.last = null; st.claims = {}; st.elig = {};
  st.winner = null; st.result = null; st.handNo++; st.n++;
  st.call = { seat: st.dealer, type: 'deal', n: st.n };
  drawFor(st, st.dealer);
  return true;
}

// ---- winning shapes -------------------------------------------------------
function sets(c, n, chow, pung) {
  let i = 0;
  while (i < 34 && c[i] === 0) i++;
  if (i === 34) return n === 0;
  if (n === 0) return false;
  if (pung && c[i] >= 3) {
    c[i] -= 3; const r = sets(c, n - 1, chow, pung); c[i] += 3;
    if (r) return true;
  }
  if (chow && i < 27 && i % 9 <= 6 && c[i + 1] > 0 && c[i + 2] > 0) {
    c[i]--; c[i + 1]--; c[i + 2]--;
    const r = sets(c, n - 1, chow, pung);
    c[i]++; c[i + 1]++; c[i + 2]++;
    if (r) return true;
  }
  return false;
}
function standard(c, need, chow = true, pung = true) {
  for (let p = 0; p < 34; p++) {
    if (c[p] < 2) continue;
    c[p] -= 2; const r = sets(c, need, chow, pung); c[p] += 2;
    if (r) return true;
  }
  return false;
}
const ORPHANS = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
const sevenPairs = c => c.every(x => x === 0 || x === 2 || x === 4);
const thirteen = c => ORPHANS.every(k => c[k] >= 1) && c.every((x, k) => x === 0 || ORPHANS.includes(k));

export function isWinning(ids, meldCount) {
  const need = 4 - meldCount;
  if (ids.length !== need * 3 + 2) return false;
  const c = counts(ids);
  if (standard(c, need)) return true;
  return meldCount === 0 && (sevenPairs(c) || thirteen(c));
}

// ---- what a seat may do ---------------------------------------------------
export function selfOptions(st, s) {
  if (st.phase !== 'play' || st.turn !== s) return null;
  const hand = st.hands[s], c = counts(hand), o = { win: false, kongs: [] };
  if (st.drawn == null) return o;
  o.win = isWinning(hand, st.melds[s].length);
  if (st.wall.length) {
    for (let k = 0; k < 34; k++) if (c[k] === 4) o.kongs.push(k);
    for (const m of st.melds[s]) if (m.type === 'pung' && c[kindOf(m.tiles[0])] >= 1) o.kongs.push(kindOf(m.tiles[0]));
  }
  return o;
}

export function claimOptions(st, s) {
  if (st.phase !== 'claim' || !st.last || s === st.last.seat || !st.active.includes(s)) return null;
  const k = kindOf(st.last.tile), hand = st.hands[s], c = counts(hand);
  const o = { win: isWinning([...hand, st.last.tile], st.melds[s].length), pung: c[k] >= 2, kong: c[k] >= 3 && st.wall.length > 0, chows: [] };
  if (s === nextSeat(st, st.last.seat) && k < 27) {
    const r = k % 9, find = kk => hand.find(id => kindOf(id) === kk);
    for (const [a, b] of [[-2, -1], [-1, 1], [1, 2]]) {
      if (r + a < 0 || r + b > 8) continue;
      const x = find(k + a), y = find(k + b);
      if (x != null && y != null) o.chows.push([x, y]);
    }
  }
  return o.win || o.pung || o.kong || o.chows.length ? o : null;
}

// ---- turn actions ---------------------------------------------------------
function advance(st, s) {
  st.turn = s; st.phase = 'play'; st.claims = {}; st.elig = {};
  if (!drawFor(st, s)) exhaust(st);
}

export function discard(st, s, id) {
  if (st.phase !== 'play' || st.turn !== s) return false;
  const i = st.hands[s].indexOf(id);
  if (i < 0) return false;
  st.hands[s].splice(i, 1);
  st.discards[s].push(id);
  st.last = { seat: s, tile: id };
  st.drawn = null;
  st.n++;
  st.call = { seat: s, type: 'discard', n: st.n };
  st.phase = 'claim'; st.claims = {}; st.elig = {};
  for (const o of st.active) if (o !== s && claimOptions(st, o)) st.elig[o] = true;
  if (!Object.keys(st.elig).length) advance(st, nextSeat(st, s));
  return true;
}

export function selfKong(st, s, k) {
  const o = selfOptions(st, s);
  if (!o || !o.kongs.includes(k)) return false;
  const hand = st.hands[s], mine = hand.filter(id => kindOf(id) === k);
  if (mine.length === 4) {
    st.hands[s] = hand.filter(id => kindOf(id) !== k);
    st.melds[s].push({ type: 'ckong', tiles: mine });
  } else {
    const m = st.melds[s].find(m => m.type === 'pung' && kindOf(m.tiles[0]) === k);
    hand.splice(hand.indexOf(mine[0]), 1);
    m.type = 'kong'; m.tiles.push(mine[0]);
  }
  st.n++;
  st.call = { seat: s, type: 'kong', n: st.n };
  if (!drawFor(st, s)) exhaust(st);
  return true;
}

export function selfWin(st, s) {
  const o = selfOptions(st, s);
  if (!o || !o.win) return false;
  finish(st, s, true, -1);
  return true;
}

// Settle a discard once every eligible human has answered or run out of time.
// decide(st, seat, options) answers for bots.
export function resolveClaims(st, decide) {
  if (st.phase !== 'claim') return false;
  const d = st.last.seat, tile = st.last.tile, k = kindOf(tile);
  let best = null, bestRank = 0;
  for (let s = nextSeat(st, d); s !== d; s = nextSeat(st, s)) {
    const o = claimOptions(st, s);
    if (!o) continue;
    const saved = st.claims && st.claims[s];
    const c = st.seats[s].bot ? decide(st, s, o) : saved && saved.n === st.n ? saved : null;
    if (!c || c.type === 'pass') continue;
    let ok = false, tiles = null;
    if (c.type === 'win') ok = o.win;
    else if (c.type === 'kong') ok = o.kong;
    else if (c.type === 'pung') ok = o.pung;
    else if (c.type === 'chow') {
      const m = o.chows.find(p => c.tiles && p[0] === c.tiles[0] && p[1] === c.tiles[1]);
      ok = !!m; tiles = m;
    }
    if (!ok) continue;
    const r = c.type === 'win' ? 3 : c.type === 'chow' ? 1 : 2;
    if (r > bestRank) { bestRank = r; best = { s, type: c.type, tiles }; }
  }
  st.n++;
  if (!best) { advance(st, nextSeat(st, d)); return true; }
  const s = best.s;
  st.call = { seat: s, type: best.type, n: st.n };
  st.claims = {}; st.elig = {};
  if (best.type === 'win') {
    st.discards[d].pop();
    st.hands[s].push(tile);
    finish(st, s, false, d);
    return true;
  }
  st.discards[d].pop();
  const take = n => {
    const got = st.hands[s].filter(id => kindOf(id) === k).slice(0, n);
    st.hands[s] = st.hands[s].filter(id => !got.includes(id));
    return got;
  };
  st.turn = s; st.phase = 'play'; st.drawn = null;
  if (best.type === 'pung') st.melds[s].push({ type: 'pung', tiles: [...take(2), tile], from: d });
  else if (best.type === 'kong') {
    st.melds[s].push({ type: 'kong', tiles: [...take(3), tile], from: d });
    if (!drawFor(st, s)) exhaust(st);
  } else {
    st.hands[s] = st.hands[s].filter(id => !best.tiles.includes(id));
    st.melds[s].push({ type: 'chow', tiles: [...best.tiles, tile].sort((a, b) => kindOf(a) - kindOf(b)), from: d });
  }
  return true;
}

// ---- scoring (simplified Hong Kong style: fan doubles the points) ---------
function finish(st, s, self, from) {
  const melds = st.melds[s], hand = st.hands[s], c = counts(hand), need = 4 - melds.length;
  const all = [...hand, ...melds.flatMap(m => m.tiles)].map(kindOf);
  const items = [];
  const add = (label, fan) => items.push({ label, fan });
  const std = standard(c, need);
  if (!std && melds.length === 0 && thirteen(c)) add('Thirteen orphans', 13);
  else if (!std && melds.length === 0 && sevenPairs(c)) add('Seven pairs', 4);
  if (self) add('Self-drawn', 1);
  if (!self && melds.every(m => m.type === 'ckong')) add('Concealed hand', 1);
  const suits = new Set(all.filter(k => k < 27).map(k => (k / 9) | 0)), honors = all.some(k => k >= 27);
  if (suits.size === 0) add('All honors', 10);
  else if (suits.size === 1) add(honors ? 'Half flush' : 'Full flush', honors ? 3 : 7);
  if (std) {
    if (melds.every(m => m.type !== 'chow') && standard(c, need, false, true)) add('All pungs', 3);
    else if (!honors && melds.every(m => m.type === 'chow') && standard(c, need, true, false)) add('All chows', 1);
  }
  const triple = k => c[k] >= 3 || melds.some(m => m.type !== 'chow' && kindOf(m.tiles[0]) === k);
  ['Red', 'Green', 'White'].forEach((nm, i) => { if (triple(31 + i)) add(`${nm} dragon pung`, 1); });
  const w = windOf(st, s);
  if (triple(27 + w)) add(`Seat wind (${WINDS[w]})`, 1);
  if (st.flowers[s].length === 0) add('No flowers', 1);
  const fan = items.reduce((a, b) => a + b.fan, 0);
  const pts = Math.pow(2, Math.min(fan, 8));
  const pay = {};
  for (const o of st.active) pay[o] = 0;
  if (self) for (const o of st.active) { if (o !== s) { pay[o] -= pts; pay[s] += pts; } }
  else { pay[from] -= pts * 2; pay[s] += pts * 2; }
  for (const o of st.active) st.scores[o] = (st.scores[o] || 0) + pay[o];
  st.phase = 'over'; st.winner = s; st.n++;
  st.result = { self, from, fan, pts, items, pay, dealer: st.dealer };
  // the hand-by-hand scorecard everyone at the table sees
  st.history = [...(st.history || []), { h: st.handNo, w: s, self, from: self ? -1 : from, fan, pts, pay: { ...pay }, items: items.map(i => i.label) }].slice(-40);
  st.call = { seat: s, type: 'win', n: st.n };
  if (s !== st.dealer) st.dealer = nextSeat(st, st.dealer);
}

// ---- bots -----------------------------------------------------------------
export function botTurn(st, s) {
  const o = selfOptions(st, s);
  if (o && o.win) return { type: 'win' };
  if (o && o.kongs.length) return { type: 'kong', kind: o.kongs[0] };
  const hand = st.hands[s], c = counts(hand);
  let best = hand[0], bv = Infinity;
  for (const id of hand) {
    const k = kindOf(id);
    let v = (c[k] - 1) * 4 + (id % 7) * 0.01;
    if (k < 27) {
      const r = k % 9, g = d => (r + d >= 0 && r + d <= 8 && c[k + d] ? 1 : 0);
      v += (g(-1) + g(1)) * 3 + (g(-2) + g(2)) * 1.5 - (r === 0 || r === 8 ? 0.3 : 0);
    } else v -= 0.5;
    if (v < bv) { bv = v; best = id; }
  }
  return { type: 'discard', id: best };
}
export function botClaim(st, s, o) {
  if (o.win) return { type: 'win' };
  if (o.kong) return { type: 'kong' };
  if (o.pung) return { type: 'pung' };
  if (o.chows.length && (st.n + s) % 2 === 0) return { type: 'chow', tiles: o.chows[0] };
  return { type: 'pass' };
}
export function act(st, s, a) {
  if (a.type === 'win') return selfWin(st, s);
  if (a.type === 'kong') return selfKong(st, s, a.kind);
  return discard(st, s, a.id);
}
