/* Ovelle 3D mark: three paper ribbons swirling around a play-shaped opening, drawn with plain WebGL (no library).
   mountLogo3D(el, { intro, idle, interactive }) fills `el` with a canvas and returns { destroy }.
   Each ribbon is the unit disk minus an offset disk (a crescent); it rises along its length so its head rests on the
   next ribbon's tail. The tails shade to navy where they tuck under; one tail glows apricot. */

const D = 0.62; // offset of the cut-out disk (radius 1) from the centre
const TIP = Math.acos(D / 2); // angle of each crescent tip from its cut direction
const RISE = 0.34; // height gained from tail to head
const THICK = 0.075; // paper thickness
const ACCENT = 2; // the ribbon whose tail glows (the band at the upper right, as in the artwork)
const N = 200, K = 28; // segments along each ribbon, around its cross-section

const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function ribbon(i) {
  const th = (i * 2 * Math.PI) / 3;
  const a0 = th + TIP, a1 = th + 2 * Math.PI - TIP;
  const tp = th + (4 * Math.PI) / 3, cpx = D * Math.cos(tp), cpy = D * Math.sin(tp); // the cut circle of the ribbon lying over this one's tail
  const pos = new Float32Array((N + 1) * (K + 1) * 3), col = new Float32Array((N + 1) * (K + 1) * 4), mid = [];
  for (let n = 0; n <= N; n++) {
    const u = n / N, phi = a0 + u * (a1 - a0), c = Math.cos(phi - th), s = Math.sin(phi - th);
    const rin = D * c + Math.sqrt(Math.max(0, 1 - D * D * s * s));
    const w = Math.max(0, 1 - rin), rm = (1 + rin) / 2;
    const t = THICK * Math.min(1, Math.sqrt(w / 0.16)) + 0.004;
    const h = RISE * (u - 0.5) + 0.05 * Math.sin(Math.PI * u);
    const bank = 0.55 * (1 - sstep(0.02, 0.55, u)); // the tail banks as it dives under
    const dx = Math.cos(phi), dy = Math.sin(phi);
    mid.push([rm * dx, rm * dy, h]);
    const tail = 1 - sstep(0.4, 0.62, u); // the part of the ribbon that slides under the previous one
    for (let m = 0; m <= K; m++) {
      const g = (m / K) * 2 * Math.PI - Math.PI / 2, cg = Math.cos(g), sg = Math.sin(g);
      let px = Math.sign(cg) * Math.pow(Math.abs(cg), 0.62) * (w / 2), pz = Math.sign(sg) * Math.pow(Math.abs(sg), 0.62) * (t / 2);
      const qx = px * Math.cos(bank) - pz * Math.sin(bank), qz = px * Math.sin(bank) + pz * Math.cos(bank);
      const r = rm + qx, o = (n * (K + 1) + m);
      pos[o * 3] = r * dx; pos[o * 3 + 1] = r * dy; pos[o * 3 + 2] = h + qz;
      const sx = r * dx, sy = r * dy, near = 1 - Math.hypot(sx - cpx, sy - cpy); // > 0: outside the ribbon above, by this much
      const k = tail * (1 - sstep(-0.02, i === ACCENT ? 0.5 : 0.4, near)); // shade that runs along the upper ribbon's edge
      const edge = Math.min(1, Math.max(0, (qx + w / 2) / Math.max(w, 1e-4))); // 0 at the inner edge, 1 at the rim
      let R = 0.975, G = 0.958, B = 0.93, E = 0;
      if (i === ACCENT) { const a = Math.min(1, k * 1.15) * (0.8 + 0.2 * edge); R += (0.97 - R) * a; G += (0.45 - G) * a; B += (0.22 - B) * a; E = 0.8 * a; }
      else { const a = Math.min(1, k * 1.1) * (0.85 + 0.15 * (1 - edge)); R += (0.12 - R) * a; G += (0.18 - G) * a; B += (0.33 - B) * a; }
      col.set([R, G, B, E], o * 4);
    }
  }
  // normals from the grid, pointed away from the ribbon's centre line
  const nor = new Float32Array(pos.length), P = (n, m) => { const o = (Math.min(N, Math.max(0, n)) * (K + 1) + ((m + K) % K)) * 3; return [pos[o], pos[o + 1], pos[o + 2]]; };
  for (let n = 0; n <= N; n++) for (let m = 0; m <= K; m++) {
    const a = P(n + 1, m), b = P(n - 1, m), c = P(n, m + 1), d = P(n, m - 1);
    const du = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dv = [c[0] - d[0], c[1] - d[1], c[2] - d[2]];
    let x = du[1] * dv[2] - du[2] * dv[1], y = du[2] * dv[0] - du[0] * dv[2], z = du[0] * dv[1] - du[1] * dv[0];
    const o = (n * (K + 1) + m) * 3, mc = mid[n], away = (pos[o] - mc[0]) * x + (pos[o + 1] - mc[1]) * y + (pos[o + 2] - mc[2]) * z;
    if (away < 0) { x = -x; y = -y; z = -z; }
    const l = Math.hypot(x, y, z) || 1; nor[o] = x / l; nor[o + 1] = y / l; nor[o + 2] = z / l;
  }
  const idx = new Uint16Array(N * K * 6); let q = 0;
  for (let n = 0; n < N; n++) for (let m = 0; m < K; m++) {
    const a = n * (K + 1) + m, b = a + K + 1;
    idx.set([a, b, a + 1, b, b + 1, a + 1], q); q += 6;
  }
  const dir = th + Math.PI; // where the ribbon's body sits, for opening the swirl
  return { pos, nor, col, idx, open: [Math.cos(dir), Math.sin(dir)] };
}

const VS = `attribute vec3 p; attribute vec3 n; attribute vec4 c; uniform mat4 M, P; varying vec3 vn, vp; varying vec4 vc;
void main(){ vec4 w = M * vec4(p, 1.0); vp = w.xyz; vn = mat3(M) * n; vc = c; gl_Position = P * w; }`;
const FS = `precision mediump float; varying vec3 vn, vp; varying vec4 vc; uniform float glow; uniform vec3 eye;
void main(){
  vec3 N = normalize(vn); vec3 V = normalize(eye - vp); if (dot(N, V) < 0.0) N = -N;
  vec3 L = normalize(vec3(-0.5, 0.62, 0.72));
  float wrap = clamp((dot(N, L) + 0.4) / 1.4, 0.0, 1.0);
  vec3 hemi = mix(vec3(0.07, 0.11, 0.22), vec3(0.93, 0.95, 1.0), N.y * 0.5 + 0.5);
  vec3 col = vc.rgb * (0.42 + 0.22 * hemi + 0.5 * wrap * vec3(1.0, 0.97, 0.93));
  col += pow(max(dot(N, normalize(L + V)), 0.0), 36.0) * 0.1;
  float rim = pow(1.0 - max(dot(N, V), 0.0), 2.6) * max(dot(normalize(N.xy + vec2(0.0001)), normalize(vec2(0.75, 0.66))), 0.0);
  col += vec3(1.0, 0.52, 0.28) * rim * 0.55 * glow;
  col += vc.rgb * vc.a * (0.55 + 0.45 * glow);
  gl_FragColor = vec4(min(col, 1.0), 1.0);
}`;

const mul = (a, b) => { const o = new Float32Array(16); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; };
const T = (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
const S = (s) => new Float32Array([s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1]);
const RX = (a) => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]); };
const RY = (a) => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]); };
const RZ = (a) => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); };
const persp = (fov, asp, n, f) => { const t = 1 / Math.tan(fov / 2); return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0]); };
const outExpo = (x) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * x));
const inOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

const CSS = `.ov3d{position:relative;aspect-ratio:1;cursor:pointer;-webkit-tap-highlight-color:transparent}
.ov3d::before{content:"";position:absolute;inset:9%;border-radius:23%;background:radial-gradient(circle at 30% 22%,#13264b,#040f27 72%);box-shadow:0 26px 50px -24px rgba(4,15,39,.75),inset 0 1px 0 rgba(255,255,255,.12);transform:perspective(1400px) rotateX(calc(var(--rx,0deg) * .6)) rotateY(calc(var(--ry,0deg) * .6));transition:opacity .6s}
.ov3d::after{content:"";position:absolute;left:50%;top:15%;width:38%;height:38%;border-radius:50%;background:radial-gradient(closest-side,rgba(240,128,78,.6),transparent);filter:blur(10px);opacity:calc(var(--glow,.5) * .9);pointer-events:none}
.ov3d .ov3d-gl{position:absolute;inset:0;width:100%;height:100%;z-index:1}
.ov3d.ov3d-static::before,.ov3d.ov3d-static::after{display:none}
.ov3d.ov3d-static{background:url(/brand/ovelle-256.png) center/82% no-repeat;cursor:default}`;

export function mountLogo3D(el, opts = {}) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const o = { intro: !reduce, idle: !reduce, interactive: !reduce, scale: 0.5, ...opts };
  if (!document.getElementById('ov3d-css')) { const st = document.createElement('style'); st.id = 'ov3d-css'; st.textContent = CSS; document.head.appendChild(st); }
  el.classList.add('ov3d');
  const cv = document.createElement('canvas'); cv.className = 'ov3d-gl'; cv.setAttribute('aria-hidden', 'true');
  const gl = cv.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true });
  if (!gl) { el.classList.add('ov3d-static'); return { destroy() {} }; }
  el.appendChild(cv);
  const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) console.warn('Ovelle mark:', gl.getShaderInfoLog(x)); return x; };
  const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { console.warn('Ovelle mark: WebGL program failed', gl.getProgramInfoLog(pr)); cv.remove(); el.classList.add('ov3d-static'); return { destroy() {} }; }
  gl.useProgram(pr);
  const loc = { p: gl.getAttribLocation(pr, 'p'), n: gl.getAttribLocation(pr, 'n'), c: gl.getAttribLocation(pr, 'c'), M: gl.getUniformLocation(pr, 'M'), P: gl.getUniformLocation(pr, 'P'), glow: gl.getUniformLocation(pr, 'glow'), eye: gl.getUniformLocation(pr, 'eye') };
  const buf = (data, kind = gl.ARRAY_BUFFER) => { const b = gl.createBuffer(); gl.bindBuffer(kind, b); gl.bufferData(kind, data, gl.STATIC_DRAW); return b; };
  const blades = [0, 1, 2].map((i) => { const g = ribbon(i); return { ...g, bp: buf(g.pos), bn: buf(g.nor), bc: buf(g.col), bi: buf(g.idx, gl.ELEMENT_ARRAY_BUFFER), count: g.idx.length }; });
  gl.enable(gl.DEPTH_TEST); gl.clearColor(0, 0, 0, 0);

  const EYE = 7.4; let W = 0, H = 0, P = null;
  const size = () => { const r = el.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1); W = Math.max(1, Math.round(r.width * dpr)); H = Math.max(1, Math.round(r.height * dpr)); cv.width = W; cv.height = H; gl.viewport(0, 0, W, H); const half = 1 / o.scale; P = persp(2 * Math.atan(half / EYE), W / H, 1, 20); };
  size();
  const ro = new ResizeObserver(() => { size(); draw(); }); ro.observe(el);

  // state
  const t0 = performance.now(); let tilt = [0, 0], aim = [0, 0], open = 0, openAim = 0, spin = 0, spinFrom = 0, spinTo = 0, spinAt = -1, spinDur = 1.1, glowKick = 0, nextIdle = 5.2, scrollSpin = 0, visible = true, raf = 0, last = t0;
  const kick = (turns, dur) => { spinFrom = spin; spinTo = Math.round(spin / (2 * Math.PI / 3)) * (2 * Math.PI / 3) + turns * (2 * Math.PI / 3); spinAt = (performance.now() - t0) / 1000; spinDur = dur; glowKick = 1; };

  function draw(now = performance.now()) {
    const t = (now - t0) / 1000, dt = Math.min(0.05, (now - last) / 1000); last = now;
    tilt[0] += (aim[0] - tilt[0]) * Math.min(1, dt * 5); tilt[1] += (aim[1] - tilt[1]) * Math.min(1, dt * 5);
    open += (openAim - open) * Math.min(1, dt * 6); glowKick = Math.max(0, glowKick - dt * 0.9);
    if (spinAt >= 0) { const p = Math.min(1, (t - spinAt) / spinDur); spin = spinFrom + (spinTo - spinFrom) * inOut(p); if (p >= 1) spinAt = -1; }
    if (o.idle && spinAt < 0 && t > nextIdle) { kick(1, 1.25); nextIdle = t + 6.5; }
    const fl = o.idle ? t : 0;
    const base = mul(T(0, 0.025 * Math.sin(fl * 1.3), 0), mul(RX(-tilt[1] + 0.05 * Math.sin(fl * 0.7)), mul(RY(tilt[0] + 0.07 * Math.sin(fl * 0.5)), RZ(spin + scrollSpin))));
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(loc.P, false, P); gl.uniform3f(loc.eye, 0, 0, EYE);
    gl.uniform1f(loc.glow, 0.55 + 0.35 * open + 0.6 * glowKick + 0.08 * Math.sin(fl * 2.1));
    const view = T(0, 0, -EYE);
    blades.forEach((b, i) => {
      const p = o.intro ? outExpo(Math.max(0, Math.min(1, (t - 0.15 - i * 0.14) / 1.5))) : 1;
      const lift = 0.07 * open;
      const local = mul(RZ((1 - p) * (-2.4 - i * 0.5)), mul(T(b.open[0] * ((1 - p) * 1.1 + 0.09 * open), b.open[1] * ((1 - p) * 1.1 + 0.09 * open), (1 - p) * -3 + lift * (i - 1)), S(0.35 + 0.65 * p)));
      gl.uniformMatrix4fv(loc.M, false, mul(view, mul(base, local)));
      gl.bindBuffer(gl.ARRAY_BUFFER, b.bp); gl.enableVertexAttribArray(loc.p); gl.vertexAttribPointer(loc.p, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, b.bn); gl.enableVertexAttribArray(loc.n); gl.vertexAttribPointer(loc.n, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, b.bc); gl.enableVertexAttribArray(loc.c); gl.vertexAttribPointer(loc.c, 4, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b.bi); gl.drawElements(gl.TRIANGLES, b.count, gl.UNSIGNED_SHORT, 0);
    });
    el.style.setProperty('--rx', (-tilt[1] * 57.3).toFixed(2) + 'deg'); el.style.setProperty('--ry', (tilt[0] * 57.3).toFixed(2) + 'deg');
    el.style.setProperty('--glow', (0.55 + 0.3 * open + 0.5 * glowKick).toFixed(3));
  }
  const animated = o.intro || o.idle || o.interactive;
  const loop = (now) => { draw(now); raf = visible && animated ? requestAnimationFrame(loop) : 0; };
  const wake = () => { if (!raf && visible) { last = performance.now(); raf = requestAnimationFrame(loop); } };
  const io = new IntersectionObserver((e) => { visible = e[0].isIntersecting && !document.hidden; wake(); }); io.observe(el);
  const vis = () => { visible = !document.hidden; wake(); }; document.addEventListener('visibilitychange', vis);
  const move = (e) => { const r = el.getBoundingClientRect(), x = (e.clientX - (r.left + r.width / 2)) / Math.max(innerWidth / 2, 1), y = (e.clientY - (r.top + r.height / 2)) / Math.max(innerHeight / 2, 1); aim = [Math.max(-1, Math.min(1, x)) * 0.34, Math.max(-1, Math.min(1, y)) * 0.28]; };
  const enter = () => { openAim = 1; }, leave = () => { openAim = 0; }, click = () => kick(3, 1.4);
  const scroll = () => { scrollSpin = -Math.min(scrollY, 1600) * 0.0016; };
  if (o.interactive) { addEventListener('pointermove', move, { passive: true }); el.addEventListener('pointerenter', enter); el.addEventListener('pointerleave', leave); el.addEventListener('click', click); }
  if (o.scrollSpin) addEventListener('scroll', scroll, { passive: true });
  el.classList.add('ov3d-live');
  wake();
  return {
    destroy() { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); document.removeEventListener('visibilitychange', vis); removeEventListener('pointermove', move); removeEventListener('scroll', scroll); el.removeEventListener('pointerenter', enter); el.removeEventListener('pointerleave', leave); el.removeEventListener('click', click); cv.remove(); },
  };
}
