// scene.js — the 3D table: ivory-and-jade tiles, three rooms, first-person camera with head parallax.
// Uses the global THREE (r128) loaded in index.html. 1 scene unit = 10 cm.
import { kindOf } from './game.js';
import { faceImage, preloadFaces } from './tiles.js';

const T = window.THREE;
export const W = 0.327, H = 0.40, D = 0.19, P = 0.342;
const RELIEF = 0.05;   // how far the tallest artwork stands off the face (5 mm on a 40 mm tile)
const B = 0.018, ZS = -0.058, HZ = 4.05, FLOOR = -7.4;

// ---------- tile layout: where every tile sits for a given table state ----------
const qY = [0, 1, 2, 3].map(v => new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), (v * Math.PI) / 2));
const qx = a => new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), a);
const Q_UP = qx(-Math.PI / 2), Q_DOWN = qx(Math.PI / 2), Q_MINE = qx(-0.34), Q_THEIRS = qx(-0.1);
const Q_HIDE = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), Math.PI).premultiply(qx(-0.34));

export function layoutState(st, me, sel, hideOwn, order) {
  const out = new Map();
  const act = st.active || [], len = act.length;
  const meIdx = Math.max(0, act.indexOf(me));
  const vis = s => {
    const k = (act.indexOf(s) - meIdx + len) % len;
    return len === 2 ? [0, 2][k] : len === 3 ? [0, 1, 3][k] : k;
  };
  const put = (id, v, x, y, z, q, hidden = false) => {
    out.set(id, { p: new T.Vector3(x, y, z).applyQuaternion(qY[v]), q: qY[v].clone().multiply(q), hidden, owner: v });
  };
  const over = st.phase === 'over';
  const rowLen = len === 4 ? 6 : len === 3 ? 8 : 12;
  for (const s of act) {
    const v = vis(s), mine = v === 0;
    const custom = mine && order && order.length === st.hands[s].length;
    const hand = custom ? [...order] : [...st.hands[s]].sort((a, b) => kindOf(a) - kindOf(b) || a - b);
    let gap = st.phase === 'play' && st.turn === s && st.drawn != null && hand.includes(st.drawn);
    if (gap && custom) gap = hand[hand.length - 1] === st.drawn;
    else if (gap) { hand.splice(hand.indexOf(st.drawn), 1); hand.push(st.drawn); }
    const n = hand.length, total = n * P + (gap ? 0.14 : 0), x0 = -total / 2 + P / 2;
    hand.forEach((id, i) => {
      const x = x0 + i * P + (gap && i === n - 1 ? 0.14 : 0);
      if (over) put(id, v, x, D / 2, HZ, Q_UP);
      else if (mine) put(id, v, x, H / 2 + 0.02 + (id === sel ? 0.14 : 0), HZ, hideOwn ? Q_HIDE : Q_MINE, hideOwn);
      else put(id, v, x, H / 2 + 0.01, HZ, Q_THEIRS, true); // another player's concealed hand: no face, from any angle
    });
    let x = 4.3;
    for (const m of st.melds[s]) {
      const k = m.tiles.length;
      m.tiles.forEach((id, i) => {
        const down = m.type === 'ckong' && (i === 0 || i === 3) && !over;
        put(id, v, x - (k - 1 - i) * P - P / 2, D / 2, 3.1, down ? Q_DOWN : Q_UP, down);
      });
      x -= k * P + 0.1;
    }
    st.flowers[s].forEach((id, i) => put(id, v, -4.3 + P / 2 + i * P, D / 2, 3.1, Q_UP));
    st.discards[s].forEach((id, i) => {
      const row = Math.floor(i / rowLen), col = i % rowLen;
      put(id, v, (col - (rowLen - 1) / 2) * 0.35, D / 2, 1.38 + row * 0.42, Q_UP);
    });
  }
  // a small stack in the middle stands in for the wall
  const wall = st.wall || [], pile = Math.min(12, Math.ceil(wall.length / 10));
  for (let i = 0; i < pile; i++) {
    const layer = Math.floor(i / 6), j = i % 6;
    put(wall[i], 0, ((j % 3) - 1) * 0.34, D / 2 + layer * D, (Math.floor(j / 3) - 0.5) * 0.41, Q_DOWN, true);
    out.get(wall[i]).owner = -1; // the wall belongs to nobody
  }
  return out;
}

// ---------- small helpers ----------
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function tex(w, h, draw, rx = 1, ry = 1) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new T.CanvasTexture(c);
  t.encoding = T.sRGBEncoding; t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = 4;
  return t;
}
const wood = (base, dark, light, seed, rx = 1, ry = 1) => tex(512, 512, (g, w, h) => {
  const r = rng(seed);
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 520; i++) {
    g.strokeStyle = r() < 0.6 ? dark : light; g.globalAlpha = 0.04 + r() * 0.1; g.lineWidth = 0.6 + r() * 2.4;
    const x = r() * w, k = (r() - 0.5) * 10;
    g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + k, h * 0.3, x - k, h * 0.7, x + k * 0.4, h); g.stroke();
  }
  g.globalAlpha = 0.35; g.strokeStyle = dark; g.lineWidth = 2;
  for (let x = 0; x <= w; x += w / 4) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
  g.globalAlpha = 1;
}, rx, ry);
const speckle = (base, a, b, seed, n = 9000, rx = 1, ry = 1) => tex(256, 256, (g, w, h) => {
  const r = rng(seed);
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) { g.fillStyle = r() < 0.5 ? a : b; g.globalAlpha = 0.05 + r() * 0.18; g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 3); }
  g.globalAlpha = 1;
}, rx, ry);
const grid = (base, line, cells, lw, rx, ry) => tex(256, 256, (g, w, h) => {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  g.strokeStyle = line; g.lineWidth = lw;
  for (let i = 0; i <= cells; i++) {
    g.beginPath(); g.moveTo((i * w) / cells, 0); g.lineTo((i * w) / cells, h); g.stroke();
    g.beginPath(); g.moveTo(0, (i * h) / cells); g.lineTo(w, (i * h) / cells); g.stroke();
  }
}, rx, ry);

function roundedRect(w, h, r) {
  const s = new T.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

// a rounded-rectangle face divided into a fine grid, so a height map can push real geometry out of it
function reliefFace(w, h, r, sx, sy) {
  const g = new T.PlaneGeometry(w, h, sx, sy), p = g.attributes.position;
  const hx = w / 2 - r, hy = h / 2 - r;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    if (Math.abs(x) > hx && Math.abs(y) > hy) {        // pull grid points in the corners onto the rounded edge
      const cx = Math.sign(x) * hx, cy = Math.sign(y) * hy, dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy);
      if (d > r) p.setXY(i, cx + (dx * r) / d, cy + (dy * r) / d);
    }
  }
  return g;
}

// ---------- the stage ----------
export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    this.onPick = null;
    this.pickable = new Set();
    const r = (this.renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.outputEncoding = T.sRGBEncoding;
    r.toneMapping = T.ACESFilmicToneMapping; r.toneMappingExposure = 0.92;
    r.shadowMap.enabled = true; r.shadowMap.type = T.PCFSoftShadowMap;
    this.scene = new T.Scene();
    this.cam = new T.PerspectiveCamera(55, 1, 0.1, 1500);
    this.base = new T.Vector3(0, 4, 10); this.target = new T.Vector3(0, 0, 1); this.dist = 7;
    this.head = { x: 0, y: 0, tx: 0, ty: 0 };
    this.zoom = 0; this.zoomT = 0; this.onZoom = null;
    this.closePos = new T.Vector3(0, 2, 8); this.closeTarget = new T.Vector3(0, 0.2, HZ); this.closeDist = 3;
    this.camPos = new T.Vector3(); this.camTarget = new T.Vector3();
    this.dragId = null; this.dragPos = new T.Vector3(); this.onDrag = null; this.onDrop = null; this.onCenter = null; this.onFocus = null;
    this.focus = 0; this.focusT = 0; this.focusP = new T.Vector3(); this.focusV = 0; this.focusDist = 3.4;
    this.focusPos = new T.Vector3(); this.focusTarget = new T.Vector3(); this._lastTap = null; this._centerTimer = 0;
    this.feltPlane = new T.Plane(new T.Vector3(0, 1, 0), 0);
    this.handPlane = new T.Plane(new T.Vector3(0, 0, 1), -HZ);
    this.tiles = new Map();
    this.tileGroup = new T.Group(); this.scene.add(this.tileGroup);
    this.faceMats = new Map();
    this.env = null; this.water = null;

    // tile parts: ivory front, jade back, printed face
    const shape = roundedRect(W - 2 * B, H - 2 * B, 0.048);
    const ex = depth => new T.ExtrudeGeometry(shape, { depth, steps: 1, bevelEnabled: true, bevelThickness: B, bevelSize: B, bevelSegments: 5, curveSegments: 8 });
    this.ivoryGeo = ex(D / 2 - B - ZS); this.ivoryGeo.translate(0, 0, ZS);
    this.jadeGeo = ex(ZS + D / 2 - B); this.jadeGeo.translate(0, 0, -D / 2 + B);
    this.flatGeo = new T.ShapeGeometry(shape, 5);
    const pos = this.flatGeo.attributes.position, uv = this.flatGeo.attributes.uv;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + (W - 2 * B) / 2) / (W - 2 * B), (pos.getY(i) + (H - 2 * B) / 2) / (H - 2 * B));
    this.flatGeo.translate(0, 0, D / 2 + 0.0015);
    this.faceGeo = reliefFace(W - 2 * B, H - 2 * B, 0.048, 76, 96);
    this.faceGeo.translate(0, 0, D / 2 + 0.0015);
    const loader = (this.loader = new T.TextureLoader());
    const jadeTex = loader.load('rooms/jade.jpg'); jadeTex.encoding = T.sRGBEncoding; jadeTex.wrapS = jadeTex.wrapT = T.RepeatWrapping; jadeTex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.ivoryMat = new T.MeshStandardMaterial({ color: new T.Color(0xece0c4).convertSRGBToLinear(), roughness: 0.4, metalness: 0, envMapIntensity: 0 });
    this.jadeMat = new T.MeshStandardMaterial({ map: jadeTex, color: 0xffffff, vertexColors: true, roughness: 0.14, metalness: 0, envMapIntensity: 0 });

    preloadFaces();
    this.ray = new T.Raycaster(); this.v2 = new T.Vector2(); this.v3 = new T.Vector3();
    this._pointer(canvas);
    // re-measure whenever the canvas really changes size: rotation in an installed app can report
    // the new size after the resize event, which stretched the table
    const refit = () => { this.fit(); clearTimeout(this._fitT); this._fitT = setTimeout(() => this.fit(), 350); };
    window.addEventListener('resize', refit);
    window.addEventListener('orientationchange', () => { refit(); setTimeout(() => this.fit(), 800); });
    if (window.visualViewport) visualViewport.addEventListener('resize', refit);
    if (window.ResizeObserver) { let lw = 0, lh = 0; new ResizeObserver(() => { const w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (w !== lw || h !== lh) { lw = w; lh = h; this.fit(); } }).observe(this.canvas); }
    this.fit();
    this.last = performance.now();
    const loop = t => { this.frame(t); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  faceMat(kind) {
    let m = this.faceMats.get(kind);
    if (!m) {
      // the owner's design in real relief: the colour picture, a height map that pushes the face's
      // geometry out (raised enamel, gold wire, characters), and a normal map for the fine detail
      const n = String(kind).padStart(2, '0'), aniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      const t = new T.Texture(); t.encoding = T.sRGBEncoding; t.anisotropy = aniso;
      faceImage(kind).then(img => { t.image = img; t.needsUpdate = true; }).catch(() => {});
      const nm = this.loader.load(`faces/${n}_n.jpg`); nm.anisotropy = aniso;
      const hm = this.loader.load(`faces/${n}_h.png`);
      m = new T.MeshStandardMaterial({
        map: t, normalMap: nm, normalScale: new T.Vector2(1.1, 1.1),
        displacementMap: hm, displacementScale: RELIEF, displacementBias: -RELIEF * 0.3,
        roughness: 0.3, metalness: 0, envMapIntensity: 0,
      });
      this.faceMats.set(kind, m);
    }
    return m;
  }

  // every back is its own piece of the stone: a random cut, angle and size of the jade, and a slightly
  // different tone, so no two tiles match (fixed per tile, so a tile looks the same on every device)
  jadeBack(id) {
    let seed = 2166136261; for (const ch of String(id)) seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619) >>> 0;
    const rnd = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const g = this.jadeGeo.clone(), uv = g.attributes.uv, n = uv.count;
    const ang = rnd() * Math.PI * 2, sc = 0.9 + rnd() * 0.7, cx = rnd(), cy = rnd(), c = Math.cos(ang) * sc, si = Math.sin(ang) * sc;
    for (let i = 0; i < n; i++) { const u = uv.getX(i), v = uv.getY(i); uv.setXY(i, cx + c * u - si * v, cy + si * u + c * v); }
    const col = new T.Color().setHSL(0.40 + (rnd() - 0.5) * 0.05, 0.85 + rnd() * 0.3, 0.5).convertSRGBToLinear();
    const lum = 0.82 + rnd() * 0.36, rgb = new Float32Array(n * 3);
    // gently pull the hue without washing the stone: blend white with the jitter colour
    const r = (0.75 + 0.25 * col.r / Math.max(col.r, col.g, col.b)) * lum, gg = (0.75 + 0.25 * col.g / Math.max(col.r, col.g, col.b)) * lum, b = (0.75 + 0.25 * col.b / Math.max(col.r, col.g, col.b)) * lum;
    for (let i = 0; i < n; i++) { rgb[i * 3] = r; rgb[i * 3 + 1] = gg; rgb[i * 3 + 2] = b; }
    g.setAttribute('color', new T.BufferAttribute(rgb, 3));
    return g;
  }

  tile(id) {
    let g = this.tiles.get(id);
    if (!g) {
      g = new T.Group();
      const a = new T.Mesh(this.ivoryGeo, this.ivoryMat), b = new T.Mesh(this.jadeBack(id), this.jadeMat), f = new T.Mesh(this.flatGeo, this.ivoryMat);
      f.receiveShadow = true;
      a.castShadow = b.castShadow = true;
      g.add(a, b, f);
      g.userData = { id, tp: new T.Vector3(), tq: new T.Quaternion(), placed: false, face: f, hidden: null };
      g.visible = false;
      this.tileGroup.add(g); this.tiles.set(id, g);
    }
    return g;
  }

  // move every tile toward its place in the given layout; tiles not in it are hidden
  show(map, pickable) {
    this.pickable = new Set(pickable || []);
    for (const [id, to] of map) {
      const g = this.tile(id), u = g.userData;
      u.tp.copy(to.p); u.tq.copy(to.q); u.owner = to.owner;
      if (u.hidden !== to.hidden) {
        u.hidden = to.hidden;
        u.face.material = to.hidden ? this.ivoryMat : this.faceMat(kindOf(id));
        u.face.geometry = to.hidden ? this.flatGeo : this.faceGeo;
      }
      if (!u.placed) { g.position.set(0, 0.5, 0); g.quaternion.copy(to.q); u.placed = true; g.visible = true; }
    }
    for (const [id, g] of this.tiles) if (!map.has(id)) { g.visible = false; g.userData.placed = false; }
  }

  fit() {
    const c = this.canvas, w = c.clientWidth || 800, h = c.clientHeight || 600, cam = this.cam;
    this.renderer.setSize(w, h, false);
    cam.aspect = w / h;
    const portrait = w / h < 0.85;
    cam.fov = portrait ? 60 : 55; cam.updateProjectionMatrix();
    const elev = portrait ? 0.62 : 0.5;
    let d = 7, tz = 1.2;
    for (let i = 0; i < 24; i++) {
      this.base.set(0, Math.sin(elev) * d + 0.2, HZ + Math.cos(elev) * d); this.target.set(0, 0, tz);
      cam.position.copy(this.base); cam.lookAt(this.target); cam.updateMatrixWorld();
      this.v3.set(2.5, 0.2, HZ).project(cam);
      const ax = Math.abs(this.v3.x);
      if (isFinite(ax) && ax > 0) d = Math.min(40, Math.max(6.4, d * (ax / 0.93)));
      if (isFinite(this.v3.y)) tz = Math.min(3.6, Math.max(-2, tz + (-0.6 - this.v3.y) * 1.5));
    }
    this.dist = d;
    // close framing: the hand fills the width of the screen
    const ce = portrait ? 0.5 : 0.42, ct = this.closeTarget.set(0, 0.22, HZ - 0.15);
    let cd = 3;
    for (let i = 0; i < 24; i++) {
      this.closePos.set(0, ct.y + Math.sin(ce) * cd, ct.z + Math.cos(ce) * cd);
      cam.position.copy(this.closePos); cam.lookAt(ct); cam.updateMatrixWorld();
      this.v3.set(2.5, 0.2, HZ).project(cam);
      const ax = Math.abs(this.v3.x);
      if (isFinite(ax) && ax > 0) cd = Math.min(20, Math.max(1.2, cd * (ax / 0.97)));
    }
    this.closeDist = cd;
  }
  // play moments: slide the picture down so your hand sits low on screen, below the call card
  setPlay(on) { this.playT = on ? 1 : 0; }
  setZoom(z) { this.zoomT = Math.max(0, Math.min(1, z)); if (this.onZoom) this.onZoom(this.zoomT); }

  // lean over one part of the table, looking from the side of the seat that owns it so its tiles read upright
  // owner: which side of the table the tiles belong to (0 you, 1 right, 2 across, 3 left, -1 nobody).
  // The camera looks from that side, so the tiles read upright.
  focusOn(p, dist, owner = -1, opts = {}) {
    this.aerial = !!opts.aerial;
    if (!opts.tour) { clearTimeout(this._tourT); this._tour = null; }
    const ax = Math.abs(p.x), az = Math.abs(p.z);
    const bySpot = ax < 1.0 && az < 1.0 ? (this.focused ? this.focusV : 0) : az >= ax ? (p.z > 0 ? 0 : 2) : (p.x > 0 ? 1 : 3);
    if (this.focused && dist == null) dist = this.focusDist;
    this.focusP.copy(p);
    this.focusV = owner >= 0 ? owner : bySpot;
    this.focusDist = dist != null ? Math.max(1.4, Math.min(8, dist)) : (this.cam.aspect < 0.85 ? 4.4 : 3.4);
    const fresh = this.focus < 0.05;
    this._aimFocus();
    if (fresh) this._fc = null;   // first lean-in: the base-to-focus arc does the travelling
    this.focusT = 1;
    if (this.onFocus && !opts.tour) this.onFocus(true);
  }
  unfocus() { clearTimeout(this._tourT); this._tour = null; this.aerial = false; this.focusT = 0; if (this.onFocus) this.onFocus(false); }

  // fly up over some tiles (a player's new Pung, Kong or Chow, or a winning hand laid out), look down on them
  // from that player's side for `hold` ms, then go back to the view you had. Any tap or double-tap of your own
  // during the flight takes over, and the camera stays where you put it.
  // slide the whole picture up by px (the close-up rack covers the bottom of an upright phone)
  setLift(px) { this.liftT = px; }

  // ---------- seat winds printed into the felt ----------
  // EAST / SOUTH / WEST / NORTH woven faintly into the mat in front of every rack, facing that seat like a
  // real printed mat, in the same muted tone as the mat's border pattern. The seat whose turn it is warms
  // slightly. list: [{ v, wind: 'East', turn }]
  setWinds(list) {
    if (!this.winds) this.winds = [];
    const want = new Set(list.map(w => w.v));
    for (let v = 0; v < 4; v++) if (this.winds[v] && !want.has(v)) this.winds[v].mesh.visible = false;
    for (const w of list) {
      let m = this.winds[w.v];
      if (!m) {
        const c = document.createElement('canvas'); c.width = 1024; c.height = 220;
        const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.anisotropy = 8;
        const mat = new T.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.9, metalness: 0, depthWrite: false });
        const mesh = new T.Mesh(new T.PlaneGeometry(2.6, 2.6 * 220 / 1024), mat);
        // flat on the felt, reading upright for the player in that seat
        mesh.quaternion.copy(qY[w.v].clone().multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), Math.PI)).multiply(qx(-Math.PI / 2)));   // reads from across the table
        mesh.position.copy(new T.Vector3(0, 0.004, 3.0).applyQuaternion(qY[w.v]));
        mesh.renderOrder = 1;
        this.scene.add(mesh);
        m = this.winds[w.v] = { mesh, c, t, key: '' };
      }
      m.mesh.visible = true;
      const key = w.wind;
      if (key === m.key) continue;
      m.key = key;
      const g = m.c.getContext('2d'), W2 = m.c.width, H2 = m.c.height, word = w.wind.toUpperCase();
      g.clearRect(0, 0, W2, H2);
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = '500 150px "Cormorant Garamond", "Marcellus", Georgia, serif';
      if ('letterSpacing' in g) g.letterSpacing = '18px';
      // pressed into the felt: a darker shadow line under a soft light face, both low contrast
      g.fillStyle = 'rgba(0,25,18,.45)'; g.fillText(word, W2 / 2 + 2, H2 / 2 + 4);
      g.fillStyle = 'rgba(178,214,192,.36)'; g.fillText(word, W2 / 2, H2 / 2);   // the same for all four seats
      m.t.needsUpdate = true;
    }
  }

  // ---------- name plates: a jade-and-gold place card lying flat in front of each other player's rack ----------
  // list: [{ v, seat, name, wind, score, turn, av }] (av: the element holding that player's live camera picture).
  // The card reads from the middle of the table, so the player across from you reads upright.
  setPlates(list) {
    if (!this.plates) this.plates = [];
    const want = new Set(list.map(p => p.v));
    for (let v = 0; v < 4; v++) if (this.plates[v] && !want.has(v)) this.plates[v].mesh.visible = false;
    for (const p of list) {
      let pl = this.plates[p.v];
      if (!pl) {
        const c = document.createElement('canvas'); c.width = 1200; c.height = 330;
        const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.anisotropy = 8;
        const mat = new T.MeshStandardMaterial({ map: t, roughness: 0.45, metalness: 0.1, emissive: new T.Color(0xffffff), emissiveMap: t, emissiveIntensity: 0.32 });
        const mesh = new T.Mesh(new T.PlaneGeometry(1.95, 1.95 * 330 / 1200), mat);
        mesh.receiveShadow = true;
        // your own plate reads upright from your seat; the others face the middle of the table so you can read them
        const q = p.v === 0 ? qx(-Math.PI / 2) : qY[p.v].clone().multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), Math.PI)).multiply(qx(-Math.PI / 2));
        mesh.quaternion.copy(q);
        mesh.position.copy(new T.Vector3(0, 0.012, 3.62).applyQuaternion(qY[p.v]));
        mesh.userData.plateV = p.v;
        this.scene.add(mesh);
        pl = this.plates[p.v] = { mesh, c, t, key: '' };
      }
      pl.info = p; pl.mesh.visible = true;
      this._drawPlate(pl);
    }
  }
  _drawPlate(pl) {
    const p = pl.info, img = p.av && !p.av.hidden ? p.av.querySelector('img') : null, src = img && img.complete && img.naturalWidth ? img.src : '';
    const key = [p.name, p.score, p.turn, src.length, src.slice(-24)].join('|');
    if (key === pl.key) return;
    pl.key = key;
    // deep green lacquer, a gold Greek-key border with fretwork corners, a gold coin with the player's initial
    // between two jade clouds, the name in cream, and the points in a gold cartouche
    const g = pl.c.getContext('2d'), W2 = pl.c.width, H2 = pl.c.height, GOLD = '#d4b36a', GOLD2 = '#a9853e';
    const gold = (y0, y1) => { const gr = g.createLinearGradient(0, y0, 0, y1); gr.addColorStop(0, '#f3dc9a'); gr.addColorStop(0.5, GOLD); gr.addColorStop(1, GOLD2); return gr; };
    const rr = (x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
    g.clearRect(0, 0, W2, H2);
    const bg = g.createLinearGradient(0, 0, W2 * 0.3, H2); bg.addColorStop(0, '#1d5a40'); bg.addColorStop(1, '#0f3a29');
    rr(0, 0, W2, H2, 18); g.fillStyle = bg; g.fill();
    if (p.turn) { const gl = g.createRadialGradient(W2 / 2, H2 / 2, 20, W2 / 2, H2 / 2, W2 / 2); gl.addColorStop(0, 'rgba(247,221,146,.22)'); gl.addColorStop(1, 'rgba(247,221,146,0)'); g.fillStyle = gl; g.fillRect(0, 0, W2, H2); }
    g.lineJoin = 'miter'; g.lineCap = 'square';
    // border: outer line, Greek-key band, inner line
    const o = 14, band = 22, inn = o + band + 8;
    g.strokeStyle = p.turn ? '#ffe7a6' : GOLD; g.lineWidth = 3; g.strokeRect(o, o, W2 - 2 * o, H2 - 2 * o);
    g.lineWidth = 2; g.strokeRect(inn, inn, W2 - 2 * inn, H2 - 2 * inn);
    const key1 = (x, y, u) => {   // one meander unit, u wide and u tall, starting at its bottom-left
      g.moveTo(x, y + u); g.lineTo(x, y); g.lineTo(x + u * 0.8, y); g.lineTo(x + u * 0.8, y + u * 0.62); g.lineTo(x + u * 0.38, y + u * 0.62); g.lineTo(x + u * 0.38, y + u * 0.32);
      g.moveTo(x, y + u); g.lineTo(x + u, y + u);
    };
    const runKeys = (len) => { const n = Math.floor(len / band), u = len / n; g.beginPath(); for (let i = 0; i < n; i++) key1(i * u, 0, u * 0.86); g.stroke(); };
    g.strokeStyle = GOLD; g.lineWidth = 2.2;
    const y0 = o + 5, corner = 30;
    g.save(); g.translate(o + corner, y0); runKeys(W2 - 2 * (o + corner)); g.restore();
    g.save(); g.translate(W2 - o - corner, H2 - y0); g.rotate(Math.PI); runKeys(W2 - 2 * (o + corner)); g.restore();
    g.save(); g.translate(W2 - y0, o + corner); g.rotate(Math.PI / 2); runKeys(H2 - 2 * (o + corner)); g.restore();
    g.save(); g.translate(y0, H2 - o - corner); g.rotate(-Math.PI / 2); runKeys(H2 - 2 * (o + corner)); g.restore();
    // fretwork in each inner corner
    const fret = (sx, sy) => {
      g.save(); g.translate(sx, sy); g.scale(sx < W2 / 2 ? 1 : -1, sy < H2 / 2 ? 1 : -1); g.beginPath();
      const L = [[0, 70], [0, 0], [70, 0], [70, 14], [14, 14], [14, 44], [34, 44], [34, 30], [50, 30], [50, 50], [0, 50]];
      g.moveTo(L[0][0], L[0][1]); for (const [x, y] of L.slice(1)) g.lineTo(x, y);
      g.moveTo(28, 64); g.lineTo(28, 58); g.moveTo(64, 28); g.lineTo(58, 28);
      g.stroke(); g.restore();
    };
    g.lineWidth = 2.4; fret(inn + 10, inn + 10); fret(W2 - inn - 10, inn + 10); fret(inn + 10, H2 - inn - 10); fret(W2 - inn - 10, H2 - inn - 10);
    // jade clouds either side of the coin
    const cx = W2 / 2, cy = 92, r = 40;
    const cloud = (dir) => {
      g.save(); g.translate(cx + dir * (r + 8), cy + 6); g.scale(dir, 1);
      g.beginPath(); g.moveTo(0, 14);
      g.bezierCurveTo(10, -14, 40, -26, 60, -8); g.bezierCurveTo(70, -30, 110, -32, 122, -6); g.bezierCurveTo(140, -24, 176, -16, 178, 6);
      g.bezierCurveTo(200, 2, 222, 10, 236, 14); g.lineTo(0, 14); g.closePath();
      const jd = g.createLinearGradient(0, -30, 0, 14); jd.addColorStop(0, '#7fc0a4'); jd.addColorStop(1, '#2f7a5d');
      g.fillStyle = jd; g.fill(); g.strokeStyle = GOLD; g.lineWidth = 2.4; g.stroke();
      for (const [x, y, s2] of [[44, -2, 11], [100, -4, 13], [156, 0, 10]]) {   // curls
        g.beginPath(); for (let a = 0; a < Math.PI * 3.2; a += 0.15) { const rad = s2 * (1 - a / (Math.PI * 3.6)); const px = x + Math.cos(a) * rad, py = y + Math.sin(a) * rad; a ? g.lineTo(px, py) : g.moveTo(px, py); } g.stroke();
      }
      g.beginPath(); g.moveTo(180, 24); g.bezierCurveTo(210, 22, 240, 26, 262, 20); g.stroke();   // trailing wisp
      g.restore();
    };
    cloud(-1); cloud(1);
    // the coin: live camera picture, or the initial
    g.save(); g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 10; g.shadowOffsetY = 3; g.beginPath(); g.arc(cx, cy, r + 5, 0, Math.PI * 2); g.fillStyle = gold(cy - r, cy + r); g.fill(); g.restore();
    g.save(); g.beginPath(); g.arc(cx, cy, r - 3, 0, Math.PI * 2); g.clip();
    if (src) { const iw = img.naturalWidth, ih = img.naturalHeight, s2 = Math.max((2 * r) / iw, (2 * r) / ih); g.drawImage(img, cx - (iw * s2) / 2, cy - (ih * s2) / 2, iw * s2, ih * s2); }
    else {
      const mg = g.createRadialGradient(cx - 12, cy - 14, 4, cx, cy, r); mg.addColorStop(0, '#fbe7a8'); mg.addColorStop(0.6, '#d6b061'); mg.addColorStop(1, '#9a7230');
      g.fillStyle = mg; g.fillRect(cx - r, cy - r, 2 * r, 2 * r);
      g.strokeStyle = 'rgba(110,78,26,.7)'; g.lineWidth = 1.6; g.beginPath(); g.arc(cx, cy, r - 9, 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#5b3f12'; g.font = '600 46px "Cormorant Garamond", Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText((p.name.trim()[0] || '?').toUpperCase(), cx, cy + 2);
    }
    g.restore();
    // name
    let fs = 96; const face = s => `600 ${s}px "Cormorant Garamond", "Marcellus", Georgia, serif`;
    g.font = face(fs); while (g.measureText(p.name).width > W2 - 300 && fs > 50) { fs -= 2; g.font = face(fs); }
    g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 6; g.shadowOffsetY = 3; g.fillStyle = '#f4ead0'; g.fillText(p.name, cx, 214); g.shadowBlur = 0; g.shadowOffsetY = 0;
    // points in a gold cartouche
    const sc = String(p.score).replace('-', '−') + (Math.abs(p.score) === 1 ? ' POINT' : ' POINTS');
    g.font = '600 30px "Cormorant Garamond", Georgia, serif'; if (g.letterSpacing !== undefined) g.letterSpacing = '3px';
    const tw = g.measureText(sc).width, bw = tw + 70, bh = 46, bx = cx - bw / 2, by = 238;
    const cart = (i) => { const n = 14 - i; g.beginPath(); g.moveTo(bx + n + i, by + i); g.lineTo(bx + bw - n - i, by + i); g.quadraticCurveTo(bx + bw - i - 2, by + bh / 2, bx + bw - n - i, by + bh - i); g.lineTo(bx + n + i, by + bh - i); g.quadraticCurveTo(bx + i + 2, by + bh / 2, bx + n + i, by + i); g.closePath(); };
    cart(0); g.fillStyle = 'rgba(8,36,25,.55)'; g.fill(); g.strokeStyle = GOLD; g.lineWidth = 2.4; g.stroke();
    cart(6); g.lineWidth = 1.2; g.strokeStyle = 'rgba(212,179,106,.6)'; g.stroke();
    g.fillStyle = '#e8cf8e'; g.textBaseline = 'middle'; g.fillText(sc, cx, by + bh / 2 + 2);
    if (g.letterSpacing !== undefined) g.letterSpacing = '0px';
    pl.t.needsUpdate = true;
  }
  _hitPlate(e) {
    if (!this.plates) return null;
    this._ndc(e);
    const objs = this.plates.filter(pl => pl && pl.mesh.visible).map(pl => pl.mesh);
    const hit = this.ray.intersectObjects(objs, false)[0];
    return hit ? hit.object : null;
  }

  // a soft golden halo on the felt under a set that was just laid down, with a fine gold rim
  _glowAt(x0, x1, z0, z1, ids, hold) {
    if (!this.glow) {
      const c = document.createElement('canvas'); c.width = 512; c.height = 256;
      const g = c.getContext('2d'), rr = (x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
      for (let i = 0; i < 26; i++) { const k = i / 25, pad = 8 + k * 52; rr(pad, pad * 0.62, 512 - 2 * pad, 256 - 2 * pad * 0.62, 40); g.fillStyle = `rgba(247,214,138,${0.012 + k * k * 0.05})`; g.fill(); }
      rr(62, 40, 388, 176, 26); g.lineWidth = 3; g.strokeStyle = 'rgba(255,233,170,.9)'; g.stroke();
      const tex = new T.CanvasTexture(c); tex.encoding = T.sRGBEncoding;
      const mat = new T.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false });
      this.glow = new T.Mesh(new T.PlaneGeometry(1, 1), mat); this.glow.rotation.x = -Math.PI / 2; this.glow.renderOrder = 2; this.glow.visible = false;
      this.scene.add(this.glow); this.glowA = 0;
    }
    let y = 1e9;
    for (const id of ids) { const g = this.tiles.get(id); if (g && g.visible) y = Math.min(y, g.userData.tp.y); }
    const wide = x1 - x0 >= z1 - z0, foot = Math.max(W, H) + 0.42;
    // the canvas rim sits inside a 512x256 margin, so stretch the plane to put the rim just outside the tiles
    const sx = (x1 - x0 + foot) / (388 / 512), sz = (z1 - z0 + foot) / (176 / 256);
    this.glow.scale.set(wide ? sx : sz, wide ? sz : sx, 1);
    this.glow.rotation.z = wide ? 0 : Math.PI / 2;
    this.glow.position.set((x0 + x1) / 2, y - D / 2 + 0.006, (z0 + z1) / 2);
    this.glowUntil = performance.now() + hold + 600;
  }

  tourTiles(ids, hold = 3000, shift = null) {
    const c = new T.Vector3(), votes = [0, 0, 0, 0]; let n = 0, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const id of ids) {
      const g = this.tiles.get(id); if (!g || !g.visible) continue;
      const p = g.userData.tp; c.x += p.x; c.z += p.z; n++;
      x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z);
      if (g.userData.owner >= 0) votes[g.userData.owner]++;
    }
    if (!n) return false;
    c.multiplyScalar(1 / n);
    this._glowAt(x0, x1, z0, z1, ids, hold);
    const owner = votes.indexOf(Math.max(...votes)), span = Math.max(x1 - x0, z1 - z0);
    const narrow = this.cam.aspect < 0.85 ? 1.6 : 1;
    const dist = Math.max(1.85, Math.min(7, (1.15 + span * 0.85) * narrow));
    const back = this._tour ? this._tour.back : this.focused ? { p: this.focusP.clone(), dist: this.focusDist, v: this.focusV } : null;
    this.focusOn(c, dist, owner, { aerial: true, tour: true });
    this._tour = { back, at: c.clone(), shift };
    clearTimeout(this._tourT);
    this._tourT = setTimeout(() => {
      const t = this._tour; this._tour = null; this.aerial = false;
      if (!t) return;
      if (t.back) this.focusOn(t.back.p, t.back.dist, t.back.v, { tour: true });
      else { this.focusT = 0; }
    }, hold);
    return true;
  }
  _aimFocus() {
    const el = this.aerial ? 1.3 : 1.05, d = this.focusDist;   // aerial: nearly straight down
    this.focusTarget.copy(this.focusP).setY(0.1);
    this.focusPos.set(0, Math.sin(el) * d, Math.cos(el) * d).applyQuaternion(qY[this.focusV]).add(this.focusTarget);
  }
  get focused() { return this.focusT > 0.5; }

  // the group of tiles around a point on the table: the nearest tile within reach, plus its neighbours
  _cluster(p, reach) {
    let seed = null, best = reach;
    for (const g of this.tiles.values()) {
      if (!g.visible) continue;
      const d = Math.hypot(g.userData.tp.x - p.x, g.userData.tp.z - p.z);
      if (d < best) { best = d; seed = g; }
    }
    if (!seed) return null;
    const c = new T.Vector3(), votes = [0, 0, 0, 0]; let n = 0, mine = 0;
    for (const g of this.tiles.values()) {
      if (!g.visible) continue;
      if (Math.hypot(g.userData.tp.x - seed.userData.tp.x, g.userData.tp.z - seed.userData.tp.z) < 1.1) {
        c.x += g.userData.tp.x; c.z += g.userData.tp.z; n++;
        if (this.pickable.has(g.userData.id)) mine++;
        if (g.userData.owner >= 0) votes[g.userData.owner]++;
      }
    }
    c.multiplyScalar(1 / n);
    const top = votes.indexOf(Math.max(...votes));
    return { c, mine: mine > n / 2, owner: votes[top] > 0 ? top : -1 };
  }

  // slide the leaning-in view across the table (screen pixels)
  _pan(dx, dy) {
    const cam = this.cam, k = (2 * this.focusDist * Math.tan((cam.fov * Math.PI) / 360)) / (this.canvas.clientHeight || 600);
    const right = new T.Vector3().setFromMatrixColumn(cam.matrixWorld, 0); right.y = 0; right.normalize();
    const fwd = new T.Vector3(); cam.getWorldDirection(fwd); fwd.y = 0; fwd.normalize();
    this.focusP.addScaledVector(right, -dx * k).addScaledVector(fwd, dy * k * 1.4);
    this.focusP.x = Math.max(-5, Math.min(5, this.focusP.x)); this.focusP.z = Math.max(-5, Math.min(5, this.focusP.z));
    this._aimFocus();
    this._dragging = performance.now();   // follow the finger closely while dragging
  }

  frame(t) {
    const dt = Math.min(0.05, (t - this.last) / 1000); this.last = t;
    const hd = this.head, k = 1 - Math.exp(-dt * 6);
    hd.x += (hd.tx - hd.x) * k; hd.y += (hd.ty - hd.y) * k;
    this.zoom += (this.zoomT - this.zoom) * (1 - Math.exp(-dt * 8));
    const z = this.zoom * this.zoom * (3 - 2 * this.zoom);
    this.camPos.lerpVectors(this.base, this.closePos, z);
    this.camTarget.lerpVectors(this.target, this.closeTarget, z);
    this.focus += (this.focusT - this.focus) * (1 - Math.exp(-dt * 5));
    const f = this.focus * this.focus * (3 - 2 * this.focus);
    // the leaning-in view itself moves smoothly: when you double-tap another spot, the camera orbits around the
    // table to it on the shortest arc (angle, distance, height and aim all eased), rising a little while it flies
    {
      const gx = this.focusPos.x - this.focusTarget.x, gz = this.focusPos.z - this.focusTarget.z;
      const goal = { tx: this.focusTarget.x, tz: this.focusTarget.z, a: Math.atan2(gx, gz), r: Math.hypot(gx, gz), y: this.focusPos.y };
      let c = this._fc;
      if (!c) c = this._fc = { ...goal };
      const drag = performance.now() - (this._dragging || 0) < 120;
      const kk = 1 - Math.exp(-dt * (drag ? 22 : 2.6));
      let da = goal.a - c.a; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
      const travel = Math.hypot(goal.tx - c.tx, goal.tz - c.tz);
      c.a += da * kk; c.r += (goal.r - c.r) * kk; c.y += (goal.y - c.y) * kk;
      c.tx += (goal.tx - c.tx) * kk; c.tz += (goal.tz - c.tz) * kk;
      const lift = drag ? 0 : Math.min(1.6, Math.abs(da) * 0.9 + travel * 0.22);
      this._fcPos = this._fcPos || new T.Vector3(); this._fcTgt = this._fcTgt || new T.Vector3();
      this._fcTgt.set(c.tx, 0.1, c.tz);
      this._fcPos.set(c.tx + c.r * Math.sin(c.a), c.y + lift, c.tz + c.r * Math.cos(c.a));
    }
    if (f > 0.0005) {
      // swing between your seat and the leaning-in view on an arc (polar interpolation about the moving target), lifting a little mid-way
      const tgt = this.v3.lerpVectors(this.camTarget, this._fcTgt, f);
      const ax = this.camPos.x - this.camTarget.x, az = this.camPos.z - this.camTarget.z;
      const bx = this._fcPos.x - this._fcTgt.x, bz = this._fcPos.z - this._fcTgt.z;
      const a = Math.atan2(ax, az), b = Math.atan2(bx, bz);
      let da = b - a; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
      const ang = a + da * f, r = Math.hypot(ax, az) * (1 - f) + Math.hypot(bx, bz) * f;
      const y = this.camPos.y * (1 - f) + this._fcPos.y * f + Math.sin(f * Math.PI) * Math.abs(da) * 1.2;
      this.camPos.set(tgt.x + r * Math.sin(ang), y, tgt.z + r * Math.cos(ang));
      this.camTarget.copy(tgt);
    }
    const amp = (this.dist + (this.closeDist - this.dist) * z) * 0.16 * (1 - z * 0.6) * (1 - f * 0.7);
    this.cam.position.set(this.camPos.x + hd.x * amp, this.camPos.y + hd.y * amp * 0.5, this.camPos.z);
    this.cam.lookAt(this.camTarget);
    this.play = (this.play || 0) + ((this.playT || 0) - (this.play || 0)) * (1 - Math.exp(-dt * 6));
    // during a flight, slide the picture so the set sits clear of the call card
    // Where the picture's centre should land. Leaning in (double-tap or a call flight): the middle of the screen
    // space that's actually free (below the top bar, above the close-up rack, beside the call card), so the
    // thing you're looking at sits centred in what you can see. Otherwise: the table lifted above the rack.
    const W = this.canvas.clientWidth || 1, H = this.canvas.clientHeight || 1, portrait = H > W, ks = 1 - Math.exp(-dt * 5);
    let tx = 0, ty = this.liftT || 0;
    if ((this.focusT > 0.5 || this._tour) && this.freeRect) {
      const f = this.freeRect();
      if (f) { tx = W / 2 - (f.x0 + f.x1) / 2; ty = H / 2 - (f.y0 + f.y1) / 2; }
    }
    this.offX = (this.offX || 0) + (tx - (this.offX || 0)) * ks; this.offY = (this.offY || 0) + (ty - (this.offY || 0)) * ks;
    const shifting = Math.abs(this.offX) > 0.5 || Math.abs(this.offY) > 0.5;
    if (this.play > 0.002 || shifting) {
      this.cam.setViewOffset(W, H, this.offX, this.offY - this.play * (portrait ? 0.2 : 0.27) * H, W, H); this._offset = true;
    } else if (this._offset) { this.cam.clearViewOffset(); this._offset = false; }
    if (this.plates && t - (this._plT || 0) > 240) { this._plT = t; for (const pl of this.plates) if (pl && pl.mesh.visible && pl.info.av) this._drawPlate(pl); }
    if (this.glow) {
      const on = performance.now() < (this.glowUntil || 0) ? 1 : 0;
      this.glowA += (on - this.glowA) * (1 - Math.exp(-dt * (on ? 4 : 2.5)));
      this.glow.visible = this.glowA > 0.01;
      this.glow.material.opacity = this.glowA * (0.78 + 0.22 * Math.sin(t / 380));
    }
    const m = 1 - Math.exp(-dt * 13);
    for (const g of this.tiles.values()) {
      if (!g.visible) continue;
      const dragging = g.userData.id === this.dragId;
      g.position.lerp(dragging ? this.dragPos : g.userData.tp, dragging ? 1 - Math.exp(-dt * 30) : m); g.quaternion.slerp(g.userData.tq, m);
    }
    if (this.water) { this.water.offset.x = t * 0.000012; this.water.offset.y = t * 0.000008; }
    this.renderer.render(this.scene, this.cam);
  }

  // head position in -1..1: from the mouse, a drag, or device tilt
  setHead(x, y) { this.head.tx = Math.max(-1, Math.min(1, x)); this.head.ty = Math.max(-1, Math.min(1, y)); }

  _ndc(e) {
    const r = this.canvas.getBoundingClientRect();
    this.v2.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
    this.ray.setFromCamera(this.v2, this.cam);
  }
  _hitTile(e) {
    this._ndc(e);
    const objs = [];
    for (const id of this.pickable) { const g = this.tiles.get(id); if (g && g.visible) objs.push(g); }
    const hit = this.ray.intersectObjects(objs, true)[0];
    return hit ? hit.object.parent.userData.id : null;
  }

  // where on the table a tap landed: the centre of a tile it hit, or the spot on the felt
  _tablePoint(e) {
    this._ndc(e);
    const objs = [];
    for (const g of this.tiles.values()) if (g.visible) objs.push(g);
    const hit = this.ray.intersectObjects(objs, true)[0];
    this._tapId = hit ? hit.object.parent.userData.id : null;
    if (hit) { const g = hit.object.parent; return new T.Vector3(g.position.x, 0, g.position.z); }
    if (this.ray.ray.intersectPlane(this.feltPlane, this.v3) && Math.abs(this.v3.x) < 5.4 && Math.abs(this.v3.z) < 5.4) return this.v3.clone();
    return null;
  }

  // mouse moves the head; on touch, dragging empty space moves it. Drag a tile in your hand to reorder it,
  // tap it to choose it. Pinch or scroll to zoom.
  _pointer(c) {
    let down = null, pinch = null;
    const pts = new Map();
    const spread = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    const zoomBy = dz => { if (this.focused) { this.focusDist = Math.max(1.6, Math.min(8, this.focusDist * (1 - dz))); this._aimFocus(); } else this.setZoom(this.zoomT + dz); };
    c.addEventListener('wheel', e => { e.preventDefault(); zoomBy(-e.deltaY * 0.0015); }, { passive: false });
    // iPhone and iPad: Safari (and Chrome, which uses Safari's engine there) take a two-finger pinch for page zoom
    // and cancel the pointer stream, so read the pinch from touch events and keep the gesture for the table
    let tpin = null;
    const tdist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    c.addEventListener('touchstart', e => { if (e.touches.length === 2) { tpin = { d: tdist(e.touches) }; pinch = null; down = null; this.dragId = null; e.preventDefault(); } }, { passive: false });
    c.addEventListener('touchmove', e => { if (tpin && e.touches.length === 2) { e.preventDefault(); const d = tdist(e.touches); zoomBy((d - tpin.d) / 220); tpin.d = d; } }, { passive: false });
    const tend = e => { if (e.touches.length < 2) tpin = null; };
    c.addEventListener('touchend', tend); c.addEventListener('touchcancel', tend);
    for (const g of ['gesturestart', 'gesturechange', 'gestureend']) c.addEventListener(g, e => e.preventDefault(), { passive: false });
    c.addEventListener('pointerdown', e => {
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) { pinch = { d: spread() }; down = null; this.dragId = null; return; }
      if (this._tour) { clearTimeout(this._tourT); this._tour = null; }   // you took over the camera
      down = { x: e.clientX, y: e.clientY, hx: this.head.tx, hy: this.head.ty, moved: false, tile: this.focused ? null : this._hitTile(e) };
      if (down.tile != null) { try { c.setPointerCapture(e.pointerId); } catch (er) { /* fine */ } }
    });
    c.addEventListener('pointermove', e => {
      if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (tpin) return;
      if (pinch && pts.size === 2) { const s = spread(); zoomBy((s - pinch.d) / 220); pinch.d = s; return; }
      const w = c.clientWidth, h = c.clientHeight;
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 9) down.moved = true;
      // map view: while leaning in, dragging slides the board under your finger
      if (down && this.focused) {
        if (down.moved) { this._pan(e.clientX - (down.lx ?? down.x), e.clientY - (down.ly ?? down.y)); down.lx = e.clientX; down.ly = e.clientY; }
        return;
      }
      if (down && down.tile != null && down.moved) {
        this._ndc(e);
        if (this.ray.ray.intersectPlane(this.handPlane, this.v3)) {
          this.dragId = down.tile;
          this.dragPos.set(this.v3.x, H / 2 + 0.3, HZ + 0.12);
          if (this.onDrag) this.onDrag(down.tile, this.v3.x);
        }
        return;
      }
      if (this.tilt) return;
      if (e.pointerType === 'mouse') this.setHead((e.clientX / w) * 2 - 1, 1 - (e.clientY / h) * 2);
      else if (down) this.setHead(down.hx - ((e.clientX - down.x) / w) * 2.4, down.hy + ((e.clientY - down.y) / h) * 2.4);
    });
    const up = e => {
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (!down) return;
      if (this.dragId != null) { const id = this.dragId; this.dragId = null; if (this.onDrop) this.onDrop(id); }
      else if (!down.moved) {
        const now = performance.now(), lt = this._lastTap;
        // a tap that chose or discarded a tile never starts a double-tap, and for a moment after it no
        // double-tap counts: otherwise the tap after a discard lands where the tile was and swings the camera
        const dbl = !!lt && !lt.pick && now - lt.t < 350 && Math.hypot(e.clientX - lt.x, e.clientY - lt.y) < 45 && now - (this._pickAt || 0) > 600;
        const ownHit = this.focused ? null : this._hitTile(e);
        this._lastTap = dbl ? null : { t: now, x: e.clientX, y: e.clientY, pick: ownHit != null };
        if (ownHit != null) { this._pickAt = now; if (this.onPick) this.onPick(ownHit); }
        else if (now - (this._pickAt || 0) < 600) { /* stray tap right after choosing or discarding: ignore */ }
        else {
          const p = this._tablePoint(e);
          const plate = dbl ? this._hitPlate(e) : null;
          if (plate) {
            clearTimeout(this._centerTimer);
            const again = this.focused && plate.position.distanceTo(this.focusP) < 0.8;
            this.focusOn(plate.position.clone(), again ? this.focusDist * 0.72 : 2.1, plate.userData.plateV === 0 ? 0 : (plate.userData.plateV + 2) % 4);
          } else if (dbl) {
            // double tap on or near tiles: lean in (closer each time). On bare felt: back to your hand.
            clearTimeout(this._centerTimer);
            const near = p && this._cluster(p, 0.38);
            if (near && near.mine && !this.focused) this.setZoom(this.zoomT > 0.5 ? 0 : 1);
            else if (near) {
              const again = this.focused && near.c.distanceTo(this.focusP) < 1.2;
              this.focusOn(near.c, again ? this.focusDist * 0.72 : null, near.owner);
            } else if (this.focused) this.unfocus();
            else this.setZoom(1);
          } else if (!this.focused && p && this.onCenter) {
            const tid = this._tapId, centre = Math.abs(p.x) < 1.6 && Math.abs(p.z) < 1.6;
            clearTimeout(this._centerTimer); this._centerTimer = setTimeout(() => this.onCenter(tid, centre), 360);
          }
        }
      }
      if (e.pointerType !== 'mouse' && !this.tilt && down.tile == null) this.setHead(0, 0);
      down = null;
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', e => { pts.delete(e.pointerId); pinch = null; this.dragId = null; down = null; });
  }

  // ---------- rooms ----------
  setEnv(name) {
    if (this.env) {
      this.scene.remove(this.env);
      this.env.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
    }
    this.water = null;
    const g = (this.env = new T.Group());
    this.scene.add(g);
    photoRoom(g, this, ROOMS[name] || ROOMS.cafe);
    this.scene.environment = null;
  }
}

// ---------- photographic rooms ----------
// Each room is the owner's photograph wrapped around the table as a panorama (with a mirrored copy behind,
// so every seat has a view), the peacock mat on the table, table wood from the same photograph, and light to match.
const ROOMS = {
  cafe: { img: 'rooms/cafe.jpg', ratio: 2048 / 427, wood: 'rooms/wood_light.jpg', bg: 0x3a2e24,
    hemi: [0xfff0dc, 0x4a3626, 0.75], sun: [0xffe0bc, 1.05, [-10, 15, 4]] },
  kitchen: { img: 'rooms/kitchen.jpg', ratio: 2048 / 603, wood: 'rooms/wood_walnut.jpg', bg: 0x3b2618,
    hemi: [0xfff2e2, 0x4a2c1c, 0.7], sun: [0xffe4c2, 1.15, [-12, 13, 3]] },
  backyard: { img: 'rooms/backyard.jpg', ratio: 2048 / 426, wood: 'rooms/wood_light.jpg', bg: 0x4f5e3a,
    hemi: [0xe6f2ff, 0x5e7a45, 0.8], sun: [0xfff3da, 1.35, [9, 18, 6]] },
};
function photoRoom(g, stage, cfg) {
  const L = stage.loader;
  stage.scene.background = new T.Color(cfg.bg);
  g.add(new T.HemisphereLight(cfg.hemi[0], cfg.hemi[1], cfg.hemi[2]));
  g.add(new T.AmbientLight(0xffffff, 0.18));
  const d = new T.DirectionalLight(cfg.sun[0], cfg.sun[1]);
  d.position.set(...cfg.sun[2]); d.castShadow = true; d.shadow.mapSize.set(2048, 2048);
  const sc = d.shadow.camera; sc.left = -7; sc.right = 7; sc.top = 7; sc.bottom = -7; sc.near = 1; sc.far = 80;
  d.shadow.bias = -0.0004; d.shadow.normalBias = 0.02;
  g.add(d, d.target);
  // a soft fill from the viewer's side so raised enamel shows its form
  const fill = new T.DirectionalLight(0xffffff, 0.35); fill.position.set(2, 8, 14); g.add(fill);
  // the panorama
  const R = 70, Hh = (Math.PI * R) / cfg.ratio, bottom = -16;
  const pano = L.load(cfg.img); pano.encoding = T.sRGBEncoding; pano.anisotropy = 8;
  const front = pano, back = pano.clone(); back.needsUpdate = true;
  front.wrapS = T.RepeatWrapping; front.repeat.x = -1; front.offset.x = 1;      // seen from inside: un-mirror the front half
  for (const [tex, start] of [[front, Math.PI / 2], [back, -Math.PI / 2]]) {
    const m = new T.Mesh(new T.CylinderGeometry(R, R, Hh, 96, 1, true, start, Math.PI),
      new T.MeshBasicMaterial({ map: tex, side: T.BackSide, toneMapped: false, fog: false }));
    m.position.y = bottom + Hh / 2; g.add(m);
  }
  // the table: wood from the photograph, the peacock mat on top
  const wood = L.load(cfg.wood); wood.encoding = T.sRGBEncoding; wood.wrapS = wood.wrapT = T.RepeatWrapping; wood.repeat.set(1, 6);
  const woodMat = new T.MeshStandardMaterial({ map: wood, roughness: 0.5, metalness: 0 });
  const top = new T.Mesh(new T.BoxGeometry(10.8, 0.4, 10.8), woodMat); top.position.y = -0.26; top.receiveShadow = true; g.add(top);
  for (const [x, z] of [[-4.7, -4.7], [4.7, -4.7], [-4.7, 4.7], [4.7, 4.7]]) { const leg = new T.Mesh(new T.BoxGeometry(0.6, 7, 0.6), woodMat); leg.position.set(x, FLOOR + 3.5, z); g.add(leg); }
  const matTex = L.load('mat.jpg'); matTex.encoding = T.sRGBEncoding; matTex.anisotropy = 8;
  const mat = new T.Mesh(new T.PlaneGeometry(9.9, 9.9), new T.MeshStandardMaterial({ map: matTex, roughness: 0.95, metalness: 0 }));
  mat.rotation.x = -Math.PI / 2; mat.position.y = 0.0; mat.receiveShadow = true; g.add(mat);
  const edge = new T.Mesh(new T.BoxGeometry(9.9, 0.05, 9.9), new T.MeshStandardMaterial({ color: new T.Color(0x0e3c40).convertSRGBToLinear(), roughness: 1 }));
  edge.position.y = -0.03; g.add(edge);
}

// ---------- room building blocks ----------
function kit(g) {
  const std = (color, o = {}) => new T.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0, ...o });
  const lit = color => new T.MeshBasicMaterial({ color });
  const add = (geo, m, x, y, z) => { const me = new T.Mesh(geo, m); me.position.set(x, y, z); me.receiveShadow = true; g.add(me); return me; };
  const box = (w, h, d, m, x, y, z) => add(new T.BoxGeometry(w, h, d), m, x, y, z);
  const cyl = (rt, rb, h, m, x, y, z, seg = 24) => add(new T.CylinderGeometry(rt, rb, h, seg), m, x, y, z);
  const sph = (r, m, x, y, z) => add(new T.SphereGeometry(r, 20, 14), m, x, y, z);
  const floor = (size, m, y = FLOOR) => { const me = add(new T.PlaneGeometry(size, size), m, 0, y, 0); me.rotation.x = -Math.PI / 2; return me; };
  const lights = (sky, ground, hi, sun, si, from) => {
    g.add(new T.HemisphereLight(sky, ground, hi * 1.5));
    g.add(new T.AmbientLight(0xffffff, 0.25));
    const d = new T.DirectionalLight(sun, si);
    d.position.set(from[0], from[1], from[2]); d.castShadow = true;
    d.shadow.mapSize.set(2048, 2048);
    const sc = d.shadow.camera; sc.left = -7; sc.right = 7; sc.top = 7; sc.bottom = -7; sc.near = 1; sc.far = 140;
    d.shadow.bias = -0.0004; d.shadow.normalBias = 0.02;
    g.add(d); g.add(d.target);
  };
  // the table we sit at: wooden top, deep teal felt mat, four legs
  const table = (woodMat, legMat) => {
    box(10.8, 0.4, 10.8, woodMat, 0, -0.26, 0);
    const felt = std(0x7f8f91, { map: speckle('#0f4750', '#0a343b', '#175a64', 7, 9000, 4, 4), roughness: 1 });
    box(9.9, 0.06, 9.9, felt, 0, -0.03, 0);
    for (const [x, z] of [[-4.7, -4.7], [4.7, -4.7], [-4.7, 4.7], [4.7, 4.7]]) box(0.6, 7, 0.6, legMat || woodMat, x, FLOOR + 3.5, z);
  };
  const pendant = (x, y, z, shade, bulb, r = 1.6) => {
    cyl(0.05, 0.05, 30, std(0x222222), x, y + 15 + r, z, 6);
    const s = add(new T.SphereGeometry(r, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), std(shade, { roughness: 0.4, metalness: 0.5, side: T.DoubleSide }), x, y, z);
    s.receiveShadow = false;
    sph(r * 0.38, lit(bulb), x, y + 0.1, z);
  };
  const plant = (x, z, s = 1) => {
    cyl(2.6 * s, 2 * s, 5 * s, std(0xb6694a), x, FLOOR + 2.5 * s, z);
    const leaf = std(0x3f7a4c, { roughness: 0.9 });
    for (const [dx, dy, dz, r] of [[0, 9, 0, 4], [-2.4, 7, 1, 3], [2.4, 7.4, -1, 3.2], [0.6, 12, 0.6, 2.8], [-1, 10.4, -1.6, 2.6]]) sph(r * s, leaf, x + dx * s, FLOOR + dy * s, z + dz * s);
  };
  return { std, lit, add, box, cyl, sph, floor, lights, table, pendant, plant };
}

function cafe(g, stage) {
  const k = kit(g);
  stage.scene.background = new T.Color(0x14110e);
  k.lights(0xffe9d2, 0x2a1d14, 0.6, 0xffe0b8, 0.95, [-9, 16, 5]);
  const p = new T.PointLight(0xffd3a0, 0.55, 70); p.position.set(0, 14, 0); g.add(p);
  k.floor(150, k.std(0xffffff, { map: wood('#6a4830', '#3a2415', '#8a6344', 11, 9, 9), roughness: 0.55 }));
  const ceil = k.floor(150, k.std(0x1d1a17), FLOOR + 44); ceil.rotation.x = Math.PI / 2;
  const plaster = k.std(0xffffff, { map: speckle('#31493f', '#28403a', '#3a554a', 3, 5000, 6, 3) });
  k.box(150, 44, 1, plaster, 0, FLOOR + 22, -50);
  k.box(1, 44, 150, plaster, -58, FLOOR + 22, 0);
  k.box(150, 44, 1, plaster, 0, FLOOR + 22, 62);
  const brick = tex(256, 256, (c, w, h) => {
    const r = rng(5); c.fillStyle = '#6d4a3c'; c.fillRect(0, 0, w, h);
    for (let y = 0; y < 8; y++) for (let x = -1; x < 4; x++) {
      c.fillStyle = ['#a35c43', '#96533e', '#b06a4c', '#8c4d3a'][Math.floor(r() * 4)];
      c.fillRect(x * 64 + (y % 2) * 32 + 2, y * 32 + 2, 60, 28);
    }
  }, 10, 6);
  k.box(1, 44, 150, k.std(0xffffff, { map: brick, roughness: 0.95 }), 58, FLOOR + 22, 0);
  // tall street windows on the left wall
  const frame = k.std(0x161412, { roughness: 0.5 });
  for (const z of [-32, -8, 16]) {
    k.box(0.3, 26, 17, k.lit(0xfff1d6), -57.3, FLOOR + 19, z);
    k.box(0.6, 26.8, 0.6, frame, -57.1, FLOOR + 19, z); k.box(0.6, 0.6, 17.6, frame, -57.1, FLOOR + 19, z);
    k.box(0.6, 0.8, 18, frame, -57.1, FLOOR + 5.8, z); k.box(0.6, 0.8, 18, frame, -57.1, FLOOR + 32.2, z);
  }
  // the bar: walnut counter, marble top, espresso machine, pastry case, shelves, menu boards
  const walnut = k.std(0xffffff, { map: wood('#5b3a26', '#2f1c10', '#7a5236', 21, 6, 1), roughness: 0.5 });
  k.box(50, 10.5, 7, walnut, 4, FLOOR + 5.25, -42);
  k.box(51.5, 0.7, 8.4, k.std(0xe9e4dc, { roughness: 0.25 }), 4, FLOOR + 10.85, -42);
  const steel = k.std(0xc9cdd0, { roughness: 0.25, metalness: 0.85 });
  k.box(8, 5.2, 4.6, steel, -6, FLOOR + 13.8, -42); k.box(8.4, 0.5, 5, k.std(0x23201d), -6, FLOOR + 16.6, -42);
  for (const dx of [-2.2, 0, 2.2]) k.cyl(0.35, 0.35, 1.6, k.std(0x23201d), -6 + dx, FLOOR + 12.4, -39.4, 10);
  k.cyl(1, 0.8, 4.2, k.std(0x23201d, { roughness: 0.4 }), 1.6, FLOOR + 13.3, -42);
  for (let i = 0; i < 4; i++) k.cyl(0.75, 0.6, 1.1, k.std(0xf4f1ea, { roughness: 0.3 }), -12 + (i % 2) * 1.8, FLOOR + 11.75 + Math.floor(i / 2) * 1.15, -41);
  k.box(13, 5.4, 5, new T.MeshStandardMaterial({ color: 0xdfeee9, transparent: true, opacity: 0.28, roughness: 0.05 }), 16, FLOOR + 13.9, -42);
  for (let i = 0; i < 5; i++) k.cyl(0.9, 0.9, 0.7, k.std([0xc98b4e, 0xe2b673, 0x8a5a36][i % 3]), 11.5 + i * 2.2, FLOOR + 12.2, -42, 12);
  k.box(46, 0.5, 3.4, walnut, 4, FLOOR + 19.5, -48);
  const r = rng(9);
  for (let i = 0; i < 17; i++) k.cyl(0.55, 0.65, 2.8 + r() * 1.6, k.std([0x2f5d50, 0x7a3b2a, 0xd8c9a3, 0x24323a, 0xb7873f][i % 5], { roughness: 0.3 }), -17 + i * 2.6, FLOOR + 21.4, -48, 10);
  const chalk = tex(256, 160, (c, w, h) => {
    const q = rng(4); c.fillStyle = '#1b2422'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#e9e4d6'; c.lineWidth = 3; c.globalAlpha = 0.85;
    c.beginPath(); c.moveTo(40, 26); c.lineTo(216, 26); c.stroke();
    c.lineWidth = 2; c.globalAlpha = 0.6;
    for (let y = 50; y < 150; y += 17) { c.beginPath(); c.moveTo(22, y); c.lineTo(110 + q() * 50, y); c.stroke(); c.beginPath(); c.moveTo(200, y); c.lineTo(232, y); c.stroke(); }
  });
  for (const x of [-12, 4, 20]) k.box(13, 8.2, 0.3, k.std(0xffffff, { map: chalk, roughness: 0.9 }), x, FLOOR + 29.5, -49.3);
  for (const x of [-10, 4, 18]) k.pendant(x, FLOOR + 25, -41, 0xb08a4a, 0xffe2b0, 1.5);
  k.pendant(0, 15.5, 0, 0xb08a4a, 0xffe2b0, 2.1);
  // other café tables and chairs
  const dark = k.std(0x2b2420, { roughness: 0.6 }), top = k.std(0xd9c9ad, { roughness: 0.45 });
  for (const [x, z] of [[-30, -24], [31, -22], [-34, 4], [35, 6], [-12, -27], [15, -26]]) {
    k.cyl(4.2, 4.2, 0.4, top, x, FLOOR + 7.3, z); k.cyl(0.4, 0.4, 7, dark, x, FLOOR + 3.6, z, 10); k.cyl(2.4, 2.6, 0.3, dark, x, FLOOR + 0.15, z);
    k.cyl(0.6, 0.48, 0.9, k.std(0xf4f1ea, { roughness: 0.3 }), x + 1.2, FLOOR + 7.95, z - 0.8, 12);
    for (const s of [-1, 1]) {
      k.box(3.6, 0.4, 3.6, walnut, x + s * 6.4, FLOOR + 4.5, z);
      k.box(0.4, 4.6, 3.6, walnut, x + s * 8, FLOOR + 6.8, z);
      for (const [a, b] of [[-1.5, -1.5], [1.5, -1.5], [-1.5, 1.5], [1.5, 1.5]]) k.box(0.3, 4.4, 0.3, dark, x + s * 6.4 + a, FLOOR + 2.2, z + b);
    }
  }
  k.plant(-50, -44, 1.2); k.plant(51, -43, 1.1);
  k.table(k.std(0xffffff, { map: wood('#7b5233', '#40281a', '#9a6c46', 31, 2, 2), roughness: 0.45 }), dark);
}

function kitchen(g, stage) {
  const k = kit(g);
  stage.scene.background = new T.Color(0xe8e4dc);
  k.lights(0xffffff, 0xcbbfae, 0.7, 0xfff6e6, 0.9, [-9, 17, 6]);
  k.floor(150, k.std(0xffffff, { map: wood('#d9c6a8', '#b79f7c', '#eadbc2', 41, 8, 8), roughness: 0.5 }));
  const ceil = k.floor(150, k.std(0xf6f4ef), FLOOR + 40); ceil.rotation.x = Math.PI / 2;
  const wall = k.std(0xf0ede6);
  k.box(150, 40, 1, wall, 0, FLOOR + 20, -47);
  k.box(1, 40, 150, wall, -54, FLOOR + 20, 0);
  k.box(1, 40, 150, wall, 54, FLOOR + 20, 0);
  k.box(150, 40, 1, wall, 0, FLOOR + 20, 62);
  // glass doors to the garden on the left
  const frame = k.std(0x1c1c1c, { roughness: 0.4 });
  for (const z of [-22, 2]) {
    k.box(0.3, 29, 21, k.lit(0xeef8ff), -53.3, FLOOR + 14.6, z);
    k.box(0.6, 29.6, 0.7, frame, -53.1, FLOOR + 14.6, z - 10.6); k.box(0.6, 29.6, 0.7, frame, -53.1, FLOOR + 14.6, z + 10.6);
    k.box(0.6, 0.7, 21.6, frame, -53.1, FLOOR + 29.3, z);
  }
  // cabinet run on the back wall: sage lowers, quartz top, tile splash, oak uppers, window, range and hood
  const sage = k.std(0x8ea08f, { roughness: 0.55 }), quartz = k.std(0xf7f5f0, { roughness: 0.2 });
  const oak = k.std(0xffffff, { map: wood('#cdb38c', '#a88a62', '#e2ceac', 51, 3, 1), roughness: 0.5 });
  const steel = k.std(0xc4c8cb, { roughness: 0.28, metalness: 0.85 });
  k.box(70, 10, 7, sage, -6, FLOOR + 5, -43);
  for (let i = 0; i < 10; i++) k.box(0.12, 9.2, 0.1, k.std(0x748674), -41 + i * 7, FLOOR + 5, -39.45);
  for (let i = 0; i < 10; i++) k.box(1.6, 0.18, 0.3, steel, -37.5 + i * 7, FLOOR + 8.6, -39.3);
  k.box(71, 0.7, 7.8, quartz, -6, FLOOR + 10.35, -43);
  k.box(70, 9, 0.2, k.std(0xffffff, { map: grid('#f4f2ec', '#d5d0c6', 8, 2, 14, 2), roughness: 0.2 }), -6, FLOOR + 15.2, -46.4);
  k.box(24, 10, 4.6, oak, -29, FLOOR + 25.5, -44.6); k.box(20, 10, 4.6, oak, 19, FLOOR + 25.5, -44.6);
  k.box(16, 10, 0.3, k.lit(0xf2fbff), -6, FLOOR + 24.5, -46.3);
  k.box(16.8, 0.6, 0.6, frame, -6, FLOOR + 29.7, -46.1); k.box(16.8, 0.6, 0.6, frame, -6, FLOOR + 19.3, -46.1); k.box(0.5, 10, 0.6, frame, -6, FLOOR + 24.5, -46.1);
  k.cyl(0.18, 0.18, 3.4, steel, -6, FLOOR + 12.4, -44.6, 8); k.box(0.3, 0.3, 2.2, steel, -6, FLOOR + 14, -43.6);
  k.box(9.4, 10.2, 7.2, steel, 19, FLOOR + 5.1, -42.9); k.box(8, 5, 0.2, k.std(0x1a1a1a, { roughness: 0.15 }), 19, FLOOR + 4.6, -39.2);
  k.box(9.4, 3.2, 5.6, steel, 19, FLOOR + 18.8, -44);
  k.box(13, 25, 9, steel, 44, FLOOR + 12.5, -42); k.box(0.3, 14, 0.5, k.std(0x8d9296, { metalness: 0.8, roughness: 0.3 }), 39.4, FLOOR + 14, -37.3);
  // island with marble top, stools, pendants, fruit bowl
  k.box(36, 10, 11, oak, 0, FLOOR + 5, -24);
  k.box(38.5, 0.8, 13, quartz, 0, FLOOR + 10.4, -24);
  for (const x of [-11, 0, 11]) {
    k.cyl(1.9, 1.9, 0.6, k.std(0x2a2623, { roughness: 0.6 }), x, FLOOR + 7.4, -15.4);
    k.cyl(0.22, 0.22, 7.2, steel, x, FLOOR + 3.6, -15.4, 8); k.cyl(1.6, 1.7, 0.2, steel, x, FLOOR + 0.1, -15.4);
    k.cyl(0.05, 0.05, 15, frame, x, FLOOR + 32.5, -24, 6); k.sph(1.7, k.lit(0xfff3da), x, FLOOR + 24, -24);
  }
  k.cyl(2.6, 1.6, 1.2, k.std(0xe9e2d2, { roughness: 0.35 }), -9, FLOOR + 11.4, -24);
  [[-9.8, 0xe2852c], [-8.4, 0xd9b92e], [-9, 0x7fa64a], [-9.6, 0xc8402f]].forEach(([x, c], i) => k.sph(0.85, k.std(c, { roughness: 0.5 }), x + (i === 3 ? 1.6 : 0), FLOOR + 12.3 + (i === 2 ? 0.7 : 0), -24 + (i % 2 ? 0.7 : -0.5)));
  k.cyl(0.9, 0.6, 3.4, k.std(0xdfe9e4, { roughness: 0.1, transparent: true, opacity: 0.6 }), 9, FLOOR + 12.5, -24);
  for (const [dx, dz] of [[0, 0], [0.9, 0.3], [-0.8, 0.4], [0.2, -0.9]]) k.sph(1.3, k.std(0x4e8a58, { roughness: 0.9 }), 9 + dx, FLOOR + 16.2 + dz, -24 + dz);
  k.plant(-47, -41, 1.25); k.plant(47, -8, 1);
  k.cyl(0.05, 0.05, 20, frame, 0, 28, 0, 6); k.sph(2, k.lit(0xfff3da), 0, 17, 0);
  k.table(k.std(0xffffff, { map: wood('#d8c09a', '#b59a70', '#ead8b8', 61, 2, 2), roughness: 0.4 }));
}

function backyard(g, stage) {
  const k = kit(g);
  stage.scene.background = new T.Color(0xbfe0f5);
  k.lights(0xcfe8ff, 0x7fa862, 0.7, 0xfff2d2, 1.25, [10, 20, 7]);
  const sky = new T.Mesh(new T.SphereGeometry(700, 32, 16), new T.MeshBasicMaterial({
    side: T.BackSide, fog: false,
    map: tex(64, 512, (c, w, h) => {
      const gr = c.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, '#2f7fd0'); gr.addColorStop(0.38, '#7dbcf0'); gr.addColorStop(0.5, '#d9eefb'); gr.addColorStop(0.52, '#a9cf8e'); gr.addColorStop(1, '#6f9a55');
      c.fillStyle = gr; c.fillRect(0, 0, w, h);
    }),
  }));
  g.add(sky);
  const cloud = new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, fog: false });
  for (const [x, y, z, s] of [[-220, 190, -480, 1], [140, 230, -520, 1.4], [330, 170, -380, 0.9], [-420, 210, -260, 1.2]]) {
    for (const [dx, dy, r] of [[0, 0, 34], [36, -4, 26], [-34, -6, 24], [14, 14, 22]]) { const m = k.sph(r * s, cloud, x + dx * s, y + dy * s, z); m.scale.y = 0.5; m.receiveShadow = false; }
  }
  const grass = tex(256, 256, (c, w, h) => {
    const r = rng(13); c.fillStyle = '#5c9a45'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) {
      c.strokeStyle = ['#4c8a3a', '#6fb052', '#7dbb5e', '#3f7a33'][Math.floor(r() * 4)]; c.globalAlpha = 0.5; c.lineWidth = 1;
      const x = r() * w, y = r() * h; c.beginPath(); c.moveTo(x, y); c.lineTo(x + (r() - 0.5) * 3, y - 2 - r() * 5); c.stroke();
    }
  }, 60, 60);
  k.floor(900, k.std(0xffffff, { map: grass, roughness: 1 }));
  // travertine patio under the table
  const stone = k.std(0xffffff, { map: grid('#e6dccb', '#c9bca6', 2, 3, 5, 5), roughness: 0.7 });
  k.box(48, 0.4, 44, stone, 0, FLOOR - 0.05, 2);
  // the pool
  k.box(78, 0.5, 42, k.std(0xefe8da, { roughness: 0.6 }), 0, FLOOR, -50);
  const wt = tex(256, 256, (c, w, h) => {
    const r = rng(17); c.fillStyle = '#39c2cf'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#d6fbff'; c.lineWidth = 2.2;
    for (let i = 0; i < 46; i++) {
      c.globalAlpha = 0.18 + r() * 0.3;
      const x = r() * w, y = r() * h, a = 14 + r() * 26;
      c.beginPath(); c.moveTo(x, y); c.bezierCurveTo(x + a, y - a * 0.6, x + a * 1.6, y + a * 0.6, x + a * 2.4, y); c.stroke();
    }
  }, 5, 3);
  stage.water = wt;
  const water = k.add(new T.PlaneGeometry(70, 34), new T.MeshStandardMaterial({ map: wt, color: 0xdffcff, roughness: 0.06, metalness: 0.1, emissive: 0x0f7f8f, emissiveIntensity: 0.3 }), 0, FLOOR + 0.27, -50);
  water.rotation.x = -Math.PI / 2;
  const chrome = k.std(0xd9dde0, { roughness: 0.2, metalness: 0.9 });
  for (const x of [30, 32.6]) k.cyl(0.14, 0.14, 4, chrome, x, FLOOR + 2, -33.5, 8);
  // loungers and an umbrella on the pool deck
  const white = k.std(0xf7f5f0, { roughness: 0.6 }), teak = k.std(0xffffff, { map: wood('#b98a5a', '#8a6038', '#d2a877', 71, 2, 2), roughness: 0.55 });
  for (const x of [-24, -13]) {
    k.box(5.4, 0.7, 12, white, x, FLOOR + 2.4, -25.5);
    const back = k.box(5.4, 0.7, 6, white, x, FLOOR + 4.3, -20.4); back.rotation.x = -0.75;
    for (const [a, b] of [[-2.2, -30.5], [2.2, -30.5], [-2.2, -22], [2.2, -22]]) k.box(0.4, 2.2, 0.4, teak, x + a, FLOOR + 1.1, b);
  }
  k.cyl(0.2, 0.2, 22, chrome, -18.5, FLOOR + 11, -19, 8);
  k.add(new T.ConeGeometry(10, 3.6, 10), k.std(0xd9623b, { roughness: 0.8 }), -18.5, FLOOR + 22.6, -19);
  // cedar fence, hedge, trees and palms
  const cedar = k.std(0xffffff, { map: wood('#a9764a', '#6f4a2a', '#c7935f', 81, 24, 1), roughness: 0.8 });
  k.box(300, 17, 0.8, cedar, 0, FLOOR + 8.5, -98);
  k.box(0.8, 17, 220, cedar, -128, FLOOR + 8.5, 0); k.box(0.8, 17, 220, cedar, 128, FLOOR + 8.5, 0);
  const hedge = k.std(0xffffff, { map: speckle('#3f7a3d', '#2f6230', '#5a9a4e', 23, 12000, 20, 2), roughness: 1 });
  k.box(250, 9, 7, hedge, 0, FLOOR + 4.5, -92);
  const rr = rng(29), leafA = k.std(0x3c7a3f, { roughness: 1 }), leafB = k.std(0x5a9a4e, { roughness: 1 }), bark = k.std(0x6a4a32, { roughness: 1 });
  for (let i = 0; i < 9; i++) {
    const x = -150 + i * 38 + rr() * 12, z = -116 - rr() * 30, s = 0.9 + rr() * 0.6;
    k.cyl(1.4 * s, 2 * s, 26 * s, bark, x, FLOOR + 13 * s, z, 8);
    k.sph(14 * s, i % 2 ? leafA : leafB, x, FLOOR + 32 * s, z); k.sph(10 * s, i % 2 ? leafB : leafA, x + 9 * s, FLOOR + 26 * s, z + 3); k.sph(9 * s, leafA, x - 9 * s, FLOOR + 27 * s, z - 2);
  }
  const frond = k.std(0x4c8f4a, { roughness: 0.9, side: T.DoubleSide });
  for (const [x, z, hh] of [[-56, -74, 40], [60, -70, 46], [-84, -28, 36], [88, -34, 42]]) {
    const tr = k.cyl(0.9, 1.5, hh, bark, x, FLOOR + hh / 2, z, 8); tr.rotation.z = x > 0 ? 0.05 : -0.05;
    for (let i = 0; i < 9; i++) {
      const f = k.add(new T.ConeGeometry(2.4, 20, 4), frond, x, FLOOR + hh, z);
      f.scale.z = 0.12; f.geometry.translate(0, 10, 0);
      f.rotation.order = 'YXZ'; f.rotation.y = (i / 9) * Math.PI * 2; f.rotation.x = 1.15 + (i % 3) * 0.22;
    }
  }
  // planters at the patio corners
  for (const x of [-21, 21]) { k.box(5, 5, 5, k.std(0x4b5357, { roughness: 0.7 }), x, FLOOR + 2.6, -17); k.sph(3.6, leafB, x, FLOOR + 7.6, -17); }
  k.table(teak);
}
