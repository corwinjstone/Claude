// net-rtc.js — live camera and voice for the public website version of the game.
// Claude gives the game a live channel ("room"); on the website we build the same thing from WebRTC:
// every pair of seated players opens a direct connection, introduced to each other through a small
// Firestore document (tables/<CODE>-av-<idA>-<idB>), so no extra server or account is needed.
// The room offers the same interface the game's camera and voice code already uses:
//   on(topic, handler) · onPeers(handler) · emit(topic, data) · leave() · setPeers(uids)
// Each message reaches the handler as { by, peer, data }, where `by` is the sender's player id,
// known from the connection it arrived on (never from anything inside the message).

const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
const GATHER_MS = 2500;      // wait at most this long for network routes before sending an offer or answer
const RETRY_MS = 6000;       // try again if a connection drops or never opens

export function rtcRoom(db, code, me) {
  const peers = new Map();   // other player id -> { pc, ch, unsub, role, stamp, timer }
  const handlers = {}, peerHandlers = [];
  let closed = false;

  const docFor = other => db.doc('tables/' + code + '-av-' + [me, other].sort().join('-'));
  const gathered = pc => new Promise(res => {
    if (pc.iceGatheringState === 'complete') return res();
    const t = setTimeout(res, GATHER_MS);
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); res(); } });
  });
  const tellLeft = other => { for (const h of peerHandlers) try { h({ joined: [], left: [{ peer: other }] }); } catch (e) {} };

  function wire(other, p, ch) {
    p.ch = ch;
    ch.onmessage = ev => {
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (!m || typeof m.t !== 'string') return;
      const h = handlers[m.t]; if (h) try { h({ by: other, peer: other, data: m.d }); } catch (e) {}
    };
    ch.onclose = () => { if (p.ch === ch) { p.ch = null; tellLeft(other); schedule(other); } };
  }
  function freshPc(other, p) {
    if (p.pc) try { p.pc.close(); } catch (e) {}
    const pc = p.pc = new RTCPeerConnection({ iceServers: ICE });
    pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState) && p.pc === pc) schedule(other); };
    return pc;
  }
  // the player with the smaller id makes the offer; the other answers
  async function offer(other) {
    const p = peers.get(other); if (!p || closed) return;
    const pc = freshPc(other, p);
    wire(other, p, pc.createDataChannel('av'));
    await pc.setLocalDescription(await pc.createOffer());
    await gathered(pc);
    if (p.pc !== pc || closed) return;
    p.stamp = Date.now() + ':' + Math.random().toString(36).slice(2, 6);
    await docFor(other).set({ offer: pc.localDescription.sdp, stamp: p.stamp, answer: '', astamp: '' }).catch(() => {});
    schedule(other);
  }
  async function answer(other, sdp, stamp) {
    const p = peers.get(other); if (!p || closed) return;
    p.stamp = stamp;
    const pc = freshPc(other, p);
    pc.ondatachannel = ev => wire(other, p, ev.channel);
    await pc.setRemoteDescription({ type: 'offer', sdp });
    await pc.setLocalDescription(await pc.createAnswer());
    await gathered(pc);
    if (p.pc !== pc || closed) return;
    await docFor(other).update({ answer: pc.localDescription.sdp, astamp: stamp }).catch(() => {});
  }
  // if the connection hasn't opened after a while, the offering side starts again
  function schedule(other) {
    const p = peers.get(other); if (!p || closed) return;
    clearTimeout(p.timer);
    p.timer = setTimeout(() => {
      const q = peers.get(other); if (!q || closed) return;
      if (q.ch && q.ch.readyState === 'open') return;
      if (q.role === 'offer') offer(other).catch(() => schedule(other));
    }, RETRY_MS);
  }
  function add(other) {
    const p = { pc: null, ch: null, role: me < other ? 'offer' : 'answer', stamp: '', timer: 0, unsub: null };
    peers.set(other, p);
    p.unsub = docFor(other).onSnapshot(s => {
      const d = s && s.exists ? s.data() : null; if (!d || closed) return;
      if (p.role === 'answer' && d.offer && d.stamp && d.stamp !== p.stamp) answer(other, d.offer, d.stamp).catch(() => {});
      if (p.role === 'offer' && d.answer && d.astamp === p.stamp && p.pc && p.pc.signalingState === 'have-local-offer')
        p.pc.setRemoteDescription({ type: 'answer', sdp: d.answer }).catch(() => schedule(other));
    }, () => {});
    if (p.role === 'offer') offer(other).catch(() => schedule(other));
  }
  function drop(other) {
    const p = peers.get(other); if (!p) return;
    clearTimeout(p.timer); if (p.unsub) p.unsub();
    if (p.ch) try { p.ch.close(); } catch (e) {}
    if (p.pc) try { p.pc.close(); } catch (e) {}
    peers.delete(other); tellLeft(other);
  }

  return {
    // keep a connection to exactly the other seated people at the table
    setPeers(uids) {
      if (closed) return;
      const want = new Set(uids.filter(u => u && u !== me));
      for (const u of [...peers.keys()]) if (!want.has(u)) drop(u);
      for (const u of want) if (!peers.has(u)) add(u);
    },
    on(topic, handler, onEnd) { handlers[topic] = handler; this._end = onEnd; },
    onPeers(handler) { peerHandlers.push(handler); },
    async emit(topic, data) {
      const msg = JSON.stringify({ t: topic, d: data });
      for (const p of peers.values()) if (p.ch && p.ch.readyState === 'open' && p.ch.bufferedAmount < 256 * 1024) try { p.ch.send(msg); } catch (e) {}
    },
    connected() { let n = 0; for (const p of peers.values()) if (p.ch && p.ch.readyState === 'open') n++; return n; },
    leave() { closed = true; for (const u of [...peers.keys()]) drop(u); },
  };
}
