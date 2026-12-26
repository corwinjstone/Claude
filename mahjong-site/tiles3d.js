// tiles3d.js: real 3D tiles for "Meet the tiles", in plain WebGL. Each is a rounded ivory-and-jade block whose face
// uses the game's own art plus its relief map, so the light catches the raised gold and enamel as it turns.
// makeStage(canvas, { onStep }) -> { show(kinds, index, quick), start(), stop() }, or null if the browser has no WebGL.
export function makeStage(canvas, { onStep, still }) {
  const gl = canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: true });
  if (!gl) return null;
  const HX = 0.4, HY = 0.5, HZ = 0.23, R = 0.055;

  // ---- a rounded box: points on a cube, pulled in to an inner box and pushed back out by the corner radius
  const verts = [], idx = [];
  const steps = h => { const a = []; for (let i = 0; i <= 5; i++) a.push(-h + (R * i) / 5); return [...a, ...a.map(v => -v).reverse()]; };
  const H = [HX, HY, HZ];
  for (let ax = 0; ax < 3; ax++) for (const s of [-1, 1]) {
    const u = (ax + 1) % 3, v = (ax + 2) % 3, U = steps(H[u]), V = steps(H[v]), base = verts.length / 6;
    for (const b of V) for (const a of U) {
      const p = []; p[ax] = s * H[ax]; p[u] = a; p[v] = b;
      const q = p.map((c, i) => Math.max(-H[i] + R, Math.min(H[i] - R, c))), n = p.map((c, i) => c - q[i]), l = Math.hypot(...n);
      verts.push(...q.map((c, i) => c + (n[i] / l) * R), ...n.map(c => c / l));
    }
    const w = U.length;
    for (let j = 0; j < V.length - 1; j++) for (let i = 0; i < w - 1; i++) { const k = base + j * w + i; s > 0 ? idx.push(k, k + 1, k + w, k + 1, k + w + 1, k + w) : idx.push(k, k + w, k + 1, k + 1, k + w, k + w + 1); }
  }
  const quad = verts.length / 6;
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) verts.push(x, 0, z, 0, 1, 0);
  const boxN = idx.length; idx.push(quad, quad + 2, quad + 1, quad + 1, quad + 2, quad + 3);

  const VS = `attribute vec3 p,n;uniform mat4 vp,m;varying vec3 P,N,W;void main(){P=p;N=n;vec4 w=m*vec4(p,1.);W=w.xyz;gl_Position=vp*w;}`;
  const FS = `precision highp float;varying vec3 P,N,W;uniform mat4 m;uniform vec3 eye;uniform sampler2D face,rel,jade;uniform float shade,lit;
  vec3 lin(vec3 c){return pow(c,vec3(2.2));}
  void main(){
    if(shade>0.){float d=length(P.xz);gl_FragColor=vec4(0.,0.,0.,shade*smoothstep(1.,.15,d));return;}
    vec2 uv=vec2(P.x/${(HX * 2).toFixed(3)}+.5,.5-P.y/${(HY * 2).toFixed(3)});
    float front=smoothstep(.6,.93,N.z),split=-.035;
    vec3 ivory=vec3(.80,.70,.52),jd=lin(texture2D(jade,vec2(P.x+P.z*.7,P.y*.8+P.z*.4)+.5).rgb)*1.25+vec3(.0,.012,.006);
    float j=smoothstep(split+.006,split-.006,P.z);
    vec3 c=mix(ivory,jd,j); c*=1.-.45*exp(-pow((P.z-split)/.008,2.));
    c=mix(c,lin(texture2D(face,uv).rgb),front);
    vec3 r=texture2D(rel,uv).xyz*2.-1.; vec3 nl=mix(N,normalize(vec3(r.xy*1.25,r.z)),front);
    vec3 n=normalize(mat3(m)*nl),v=normalize(eye-W);
    vec3 l1=normalize(vec3(-.55,.75,.8)),l2=normalize(vec3(.9,.15,.55));
    float d1=max(dot(n,l1),0.),d2=max(dot(n,l2),0.);
    vec3 col=c*(vec3(.30,.33,.32)+vec3(1.02,.96,.84)*d1+vec3(.20,.26,.24)*d2);
    float gloss=mix(46.,120.,j);
    col+=vec3(1.,.93,.78)*pow(max(dot(n,normalize(l1+v)),0.),gloss)*mix(.42,.8,j);
    vec3 q=reflect(-v,n); float soft=smoothstep(.12,.0,abs(q.x*.8+q.y*.35-.32))*smoothstep(-.1,.5,q.z+.3);
    float fr=pow(1.-max(dot(n,v),0.),4.);
    col+=vec3(1.,.95,.85)*(soft*mix(.07,.16,j)+fr*.22);
    col+=vec3(.95,.70,.30)*fr*.35*lit;
    gl_FragColor=vec4(pow(col*mix(.72,1.,lit),vec3(1./2.2)),1.);
  }`;
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
  const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr); gl.useProgram(pr);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
  for (const [n, o] of [['p', 0], ['n', 12]]) { const a = gl.getAttribLocation(pr, n); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 3, gl.FLOAT, false, 24, o); }
  const un = {}; for (const n of ['vp', 'm', 'eye', 'face', 'rel', 'jade', 'shade', 'lit']) un[n] = gl.getUniformLocation(pr, n);
  gl.uniform1i(un.face, 0); gl.uniform1i(un.rel, 1); gl.uniform1i(un.jade, 2);
  gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  // ---- pictures, loaded only when a tile is first shown
  const cache = {};
  const tex = (url, dot, repeat) => cache[url] || (cache[url] = (() => {
    const t = gl.createTexture(), o = { t, ready: false }; gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(dot));
    const im = new Image(); im.onerror = () => { o.ready = true; };
    im.onload = () => {
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      // power-of-two copy, so it can have mipmaps and stay smooth at small sizes
      const c = document.createElement('canvas'); c.width = 512; c.height = 512; c.getContext('2d').drawImage(im, 0, 0, 512, 512);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      const w = repeat ? gl.MIRRORED_REPEAT : gl.CLAMP_TO_EDGE; gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, w); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, w);
      o.ready = true; if (!raf) draw(performance.now());
    };
    im.src = url; return o;
  })());
  const pad = n => String(n).padStart(2, '0');
  const face = k => tex(`img/3d/${pad(k)}.webp`, [236, 224, 196, 255]), rel = k => tex(`img/3d/${pad(k)}_n.webp`, [128, 128, 255, 255]);
  const jade = tex('img/jade.webp', [20, 96, 66, 255], true);

  // ---- five places: the chosen tile in front, its neighbours on either side
  const slots = [-2, -1, 0, 1, 2].map(i => ({ i, kind: null, next: null, t0: 0, born: 0, on: false }));
  let list = [], sel = 0, raf = 0, spin = 0, vel = 0, drag = null, last = 0, wide = 5;
  const ease = x => 1 - Math.pow(1 - x, 3);
  function show(kinds, index, quick) {
    list = kinds; sel = index; const now = performance.now(), n = list.length;
    slots.forEach(s => {
      const on = Math.abs(s.i) * 2 < n, k = on ? list[(((sel + s.i) % n) + n) % n] : null;
      if (on) { face(k); rel(k); }
      if (still || quick || s.kind === null || !on) { if (on && !s.on) s.born = now + Math.abs(s.i) * 120; s.kind = k; s.next = null; }
      else if (k !== s.kind) { s.next = k; s.t0 = now + Math.abs(s.i) * 90; }
      s.on = on;
    });
    vel = 0; if (!raf) draw(now);
  }
  const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
  function model(x, y, z, rx, ry, rz, s) {
    const a = Math.cos(rx), b = Math.sin(rx), c = Math.cos(ry), d = Math.sin(ry), e = Math.cos(rz), f = Math.sin(rz);
    return new Float32Array([s * (c * e), s * (a * f + b * d * e), s * (b * f - a * d * e), 0, s * (-c * f), s * (a * e - b * d * f), s * (b * e + a * d * f), 0, s * d, s * (-b * c), s * (a * c), 0, x, y, z, 1]);
  }
  function draw(now) {
    const dpr = Math.min(devicePixelRatio || 1, 2), w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr); if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const asp = w / h, f = 1 / Math.tan(0.26), D = 3.35; wide = asp > 1.7 ? 5 : 3;
    const proj = new Float32Array([f / asp, 0, 0, 0, 0, f, 0, 0, 0, 0, -1.04, -1, 0, 0, -0.41, 0]);
    const view = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -0.03, -D, 1]);
    gl.uniformMatrix4fv(un.vp, false, mul(proj, view)); gl.uniform3f(un.eye, 0, 0.03, D);
    const t = still ? 0 : now / 1000, dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!drag) { spin += vel * dt; vel *= Math.exp(-dt * 2.2); if (Math.abs(vel) < 0.4) { const home = Math.round(spin / (2 * Math.PI)) * 2 * Math.PI; spin += (home - spin) * Math.min(1, dt * 2.6); } }
    const poses = slots.filter(s => s.on && s.kind !== null && Math.abs(s.i) * 2 < wide).map(s => {
      const a = Math.abs(s.i), side = Math.sign(s.i); let turn = 0;
      if (s.next !== null) {
        const p = (now - s.t0) / 900;
        if (p > 0) { turn = ease(Math.min(1, p)) * 2 * Math.PI; if (turn > Math.PI && s.kind !== s.next) s.kind = s.next; if (p >= 1) { s.next = null; turn = 0; } }
      }
      const b = still ? 1 : Math.max(0, Math.min(1, (now - s.born) / 1100)), e = ease(b);
      const gap = Math.min(1.02, asp * 0.62), bob = Math.sin(t * 1.1 + s.i * 1.3) * 0.022;
      const x = side * (a === 0 ? 0 : a === 1 ? gap : gap * 1.82), z = a === 0 ? 0.35 : -0.35 * a, sc = a === 0 ? 1.12 : 0.92;
      const ry = (a === 0 ? Math.sin(t * 0.7) * 0.5 + (still ? -0.45 : 0) + spin : -side * 0.42 + Math.sin(t * 0.7 + s.i) * 0.16) + turn + (1 - e) * 5;
      return { s, x, y: 0.05 + bob - (1 - e) * 1.6, z, m: model(x, 0.05 + bob - (1 - e) * 1.6, z, 0.12 + Math.sin(t * 0.9 + s.i) * 0.07 + (1 - e) * 1.5, ry, Math.sin(t * 0.6 + s.i * 2) * 0.03, sc), a, e };
    });
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, jade.t);
    gl.depthMask(false); gl.disable(gl.CULL_FACE);
    for (const p of poses) { gl.uniform1f(un.shade, 0.5 * p.e); gl.uniformMatrix4fv(un.m, false, new Float32Array([0.52, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0.34, 0, p.x, -0.66, p.z, 1])); gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, boxN * 2); }
    gl.depthMask(true); gl.enable(gl.CULL_FACE); gl.uniform1f(un.shade, 0);
    for (const p of poses) {
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, face(p.s.kind).t); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, rel(p.s.kind).t);
      gl.uniform1f(un.lit, p.a === 0 ? 1 : 0.35); gl.uniformMatrix4fv(un.m, false, p.m); gl.drawElements(gl.TRIANGLES, boxN, gl.UNSIGNED_SHORT, 0);
    }
  }
  const loop = now => { draw(now); raf = requestAnimationFrame(loop); };
  canvas.addEventListener('pointerdown', e => { drag = { x: e.clientX, x0: e.clientX, at: performance.now() }; canvas.setPointerCapture(e.pointerId); vel = 0; });
  canvas.addEventListener('pointermove', e => { if (!drag) return; const d = e.clientX - drag.x, n = performance.now(); spin += d * 0.011; vel = (d * 0.011) / Math.max(0.008, (n - drag.at) / 1000); vel = Math.max(-14, Math.min(14, vel)); drag.x = e.clientX; drag.at = n; if (!raf) draw(n); });
  const up = e => {
    if (!drag) return; const moved = Math.abs(e.clientX - drag.x0); drag = null;
    if (moved < 6 && e.type === 'pointerup') { const r = canvas.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, edge = wide === 5 ? 0.11 : 0.2; vel = 0; if (Math.abs(x) > edge && list.length > 1) onStep(Math.sign(x)); else if (!still) vel = 11; }
  };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  new ResizeObserver(() => { if (!raf) draw(performance.now()); }).observe(canvas);
  return {
    show, stop() { cancelAnimationFrame(raf); raf = 0; },
    start() { if (!raf && !still) { last = performance.now(); raf = requestAnimationFrame(loop); } },
    rise() { const n = performance.now(); slots.forEach(s => { s.born = n + Math.abs(s.i) * 140; }); },
  };
}
