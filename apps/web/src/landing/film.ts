/**
 * The landing page's scroll film: one brief, as a red ball, rolls along one red thread through each step of Ovelle's team.
 * Built by Vite as a fixed entry, `site/film.js`, and loaded by public/site/index.html.
 *
 * One requestAnimationFrame loop does everything: read the scroll position, ease it, map it to the journey (u, 0 to 8: brief,
 * research, ideas, judged, script, approval, filmed, cut, overview), draw the 3D scene, slide the type, roll the rail's ball and
 * draw the thread in the team section. The journey slows into each line of type and speeds up after it.
 *
 * Nothing here pretends to be a live run: the cards show ideas and lines from real test runs, as an illustration.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

const C = { ink: '#100d0c', paper: '#ece0d8', stage: '#e0d4ce', ground: '#e4d8d0', red: '#c8101a', redDeep: '#7d070d', cobalt: '#0a2a9c', ochre: '#7a4a00', butter: '#e7b94c' };
const FONT = '"Hanken Grotesk", Arial, sans-serif';
const FILM_END = 14; // screens of scroll the film takes

/* ───────── small maths ───────── */
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const seg = (x: number, a: number, b: number) => clamp((x - a) / (b - a));
const easeOut = (k: number) => 1 - (1 - k) ** 3;
const easeInOut = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** Monotone cubic through points (harmonic-mean tangents), so it never overshoots: flat stretches stay flat. */
function monotone(pts: [number, number][]): (x: number) => number {
  const n = pts.length; const d: number[] = []; const m: number[] = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((pts[i + 1][1] - pts[i][1]) / (pts[i + 1][0] - pts[i][0]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]);
  return (x: number) => {
    if (x <= pts[0][0]) return pts[0][1]; if (x >= pts[n - 1][0]) return pts[n - 1][1];
    let i = 0; while (x > pts[i + 1][0]) i++;
    const h = pts[i + 1][0] - pts[i][0]; const t = (x - pts[i][0]) / h; const t2 = t * t; const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * pts[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * pts[i + 1][1] + (t3 - t2) * h * m[i + 1];
  };
}

/** Scroll (screens) → journey u. Flat where the type sits. */
const JOURNEY = monotone([[0, 0], [0.4, 0], [1.2, 1], [2.1, 1.08], [2.9, 2], [3.8, 2.08], [4.6, 3], [5.5, 3.08], [6.3, 4], [7.2, 4.08], [8.0, 5], [8.9, 5.08], [9.7, 6], [10.6, 6.08], [11.4, 7], [12.3, 7.08], [13.6, 8], [14, 8]]);
/** With reduced motion: the stations by scroll position, no travel. */
const STOPS = [0.8, 2.5, 4.2, 5.9, 7.6, 9.3, 11.0, 12.9];
const stopAt = (s: number) => { let u = 0; for (const x of STOPS) if (s >= x) u++; return u; };

/* ───────── DOM: type, rail, nav, thread ───────── */
const $ = <T extends Element>(q: string) => document.querySelector(q) as T | null;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const stage = $<HTMLElement>('#stage')!; const canvas = $<HTMLCanvasElement>('#film')!;
const nav = $<HTMLElement>('#nav'); const rail = $<HTMLElement>('#rail'); const railBall = $<SVGElement>('#railBall'); const hint = $<HTMLElement>('#hint');
const says = [...document.querySelectorAll<HTMLElement>('.say')].map((el) => {
  const t = (el.dataset.t ?? '0,0,0,0').split(',').map(Number) as [number, number, number, number];
  const lines = [...el.querySelectorAll<HTMLElement>('.ln > span')]; const fades = [...el.querySelectorAll<HTMLElement>('.fade')];
  return { el, t, lines, fades, shown: false };
});
function typeAt(s: number) {
  for (const o of says) {
    const [a0, a1, b0, b1] = o.t; const on = s >= a0 && s <= b1;
    if (on !== o.shown) { o.el.style.visibility = on ? 'visible' : 'hidden'; o.shown = on; }
    if (!on) continue;
    const b = seg(s, b0, b1);
    o.lines.forEach((ln, n) => {
      const gap = (a1 - a0) * 0.18 * n; const a = reduced ? (s >= a0 ? 1 : 0) : easeOut(seg(s, a0 + gap, a1 + gap));
      ln.style.transform = `translate3d(0,${(((1 - a) - (reduced ? (b > 0 ? 1 : 0) : b * b)) * 112).toFixed(2)}%,0)`;
    });
    const a = easeOut(seg(s, a0, a1)); for (const f of o.fades) f.style.opacity = String(a * (1 - b));
  }
}

const team = $<HTMLElement>('#team'); const yarn = $<SVGPathElement>('#yarnPath'); let yarnLen = 0; let teamTop = 0; let teamH = 1;
function layoutThread() {
  if (!team || !yarn) return;
  const r = team.getBoundingClientRect(); teamTop = r.top + scrollY; teamH = r.height; const W = r.width;
  const phone = innerWidth <= 760 || innerHeight > innerWidth;
  const shots = [...team.querySelectorAll<HTMLElement>('.shot')].map((el) => { const b = el.getBoundingClientRect(); return { x: b.left - r.left + b.width / 2, y: b.top - r.top + b.height / 2, w: b.width }; });
  let x0 = W - (phone ? 9 : 26); let y0 = 0; let d = `M ${x0} ${y0}`;
  for (const p of shots) {
    const x = phone ? Math.min(W - 9, p.x + p.w * 0.3) : p.x; const m = (p.y - y0) * 0.55;
    d += ` C ${x0} ${y0 + m}, ${x} ${p.y - m}, ${x} ${p.y}`; x0 = x; y0 = p.y;
    if (phone) { const back = W - 9; const yb = p.y + 160; const mb = 80; d += ` C ${x0} ${y0 + mb}, ${back} ${yb - mb}, ${back} ${yb}`; x0 = back; y0 = yb; }
  }
  const end = teamH - 40; d += ` C ${x0} ${y0 + (end - y0) * 0.55}, ${W * 0.5} ${end - (end - y0) * 0.3}, ${W * 0.5} ${end}`;
  yarn.setAttribute('d', d); yarn.style.strokeWidth = `${Math.max(5, W * 0.0065)}px`;
  yarnLen = yarn.getTotalLength(); yarn.style.strokeDasharray = `${yarnLen}`;
}
function threadAt() {
  if (!yarn || !yarnLen) return;
  const k = reduced ? 1 : clamp((scrollY + innerHeight * 0.72 - teamTop) / teamH);
  yarn.style.strokeDashoffset = `${yarnLen * (1 - k)}`;
}

function chromeAt(s: number) {
  const p = clamp(s / FILM_END);
  if (rail && railBall) { const h = rail.clientHeight; railBall.style.transform = `translateY(${(p * h).toFixed(1)}px) rotate(${(p * 900).toFixed(1)}deg)`; rail.classList.toggle('gone', s > FILM_END + 0.3); }
  nav?.classList.toggle('solid', s > FILM_END + 0.5);
  if (hint) hint.style.opacity = s > 0.15 ? '0' : '1';
}

// In-page links: smooth when short, instant when long; the address shows the target without a new history entry.
document.addEventListener('click', (e) => {
  const a = (e.target as HTMLElement).closest('a[href^="#"]') as HTMLAnchorElement | null; if (!a) return;
  const id = a.getAttribute('href')!.slice(1); const el = id ? document.getElementById(id) : null; if (!el) return;
  e.preventDefault(); const far = Math.abs(el.getBoundingClientRect().top) > innerHeight * 3;
  el.scrollIntoView({ behavior: far || reduced ? 'auto' : 'smooth', block: el.classList.contains('row') ? 'center' : 'start' });
  history.replaceState(null, '', `#${id}`);
});

/* ───────── 3D ───────── */
let renderer: THREE.WebGLRenderer | null = null;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); } catch { renderer = null; }
if (!renderer) stage.classList.add('nogl');

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.1, 500);
const view = { w: 1, h: 1 };
let frameAt: (u: number) => void = () => {};
const redraws: (() => void)[] = [];
let dirty = true; // something changed that scroll alone wouldn't show (a texture loaded, a resize)

if (renderer) build(renderer);

function build(r: THREE.WebGLRenderer) {
  r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 1;
  r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.setClearColor(C.stage, 1);
  const pmrem = new THREE.PMREMGenerator(r); scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.5;
  scene.background = new THREE.Color(C.stage); const fog = new THREE.Fog(C.stage, 22, 60); scene.fog = fog;
  scene.add(new THREE.HemisphereLight('#fff8f3', '#d3c0b5', 1.2));
  const sun = new THREE.DirectionalLight('#fff1e6', 1.8); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 60 }); sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshStandardMaterial({ color: '#e3d7d0', roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

  /* ── drawing helpers ── */
  const PX = 260; // texture pixels per world unit
  const font = (wgt: number, px: number) => `${wgt} ${px}px ${FONT}`;
  const meas = document.createElement('canvas').getContext('2d')!;
  function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D, W: number, H: number) => void) {
    const cv = document.createElement('canvas'); cv.width = Math.round(w * PX); cv.height = Math.round(h * PX);
    const g = cv.getContext('2d')!; const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const redraw = () => { g.clearRect(0, 0, cv.width, cv.height); draw(g, cv.width, cv.height); tex.needsUpdate = true; dirty = true; };
    redraw(); redraws.push(redraw); return { tex, redraw };
  }
  function wrap(g: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, lh: number, maxLines = 9) {
    const words = text.split(' '); let line = ''; let n = 0;
    for (const w of words) { const t = line ? `${line} ${w}` : w; if (g.measureText(t).width > maxW && line) { g.fillText(line, x, y + n * lh); line = w; n++; if (n >= maxLines) return n; } else line = t; }
    if (line) { g.fillText(line, x, y + n * lh); n++; } return n;
  }
  function pill(g: CanvasRenderingContext2D, x: number, y: number, text: string, bg: string, fg: string, px: number) {
    g.font = font(700, px); const w = g.measureText(text).width + px * 1.4; const h = px * 1.8;
    g.fillStyle = bg; g.beginPath(); g.roundRect(x, y, w, h, h / 2); g.fill(); g.fillStyle = fg; g.textBaseline = 'middle'; g.fillText(text, x + px * 0.7, y + h / 2 + px * 0.05); g.textBaseline = 'alphabetic'; return w;
  }
  /** A slab with truly rounded corners (a rounded box only rounds up to half its depth). */
  function slabGeo(w: number, h: number, rad: number, depth: number) {
    const s = new THREE.Shape(); const x = -w / 2; const y = -h / 2; const rr = Math.min(rad, w / 2, h / 2);
    s.moveTo(x + rr, y); s.lineTo(x + w - rr, y); s.quadraticCurveTo(x + w, y, x + w, y + rr); s.lineTo(x + w, y + h - rr); s.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    s.lineTo(x + rr, y + h); s.quadraticCurveTo(x, y + h, x, y + h - rr); s.lineTo(x, y + rr); s.quadraticCurveTo(x, y, x + rr, y);
    const b = Math.min(0.014, depth / 3);
    const geo = new THREE.ExtrudeGeometry(s, { depth: depth - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b * 0.8, bevelSegments: 3, curveSegments: 12 });
    geo.translate(0, 0, -(depth - 2 * b) / 2); return geo;
  }
  type Card = THREE.Group & { setO: (o: number) => void; redraw: () => void; extra: THREE.Material[] };
  /** A frosted card: a soft white slab and a drawn face. setO fades both (and anything added to `extra`). */
  function card(w: number, h: number, draw: (g: CanvasRenderingContext2D, W: number, H: number) => void, o: { tint?: string; rad?: number; depth?: number } = {}): Card {
    const g = new THREE.Group() as Card; const depth = o.depth ?? 0.07; const rad = o.rad ?? Math.min(w, h) * 0.09;
    const m = new THREE.MeshPhysicalMaterial({ color: o.tint ?? '#fbf7f3', roughness: 0.45, clearcoat: 0.5, clearcoatRoughness: 0.35, transparent: true });
    const slab = new THREE.Mesh(slabGeo(w, h, rad, depth), m); slab.castShadow = true;
    const t = canvasTex(w, h, draw); const fm = new THREE.MeshBasicMaterial({ map: t.tex, transparent: true, depthWrite: false, toneMapped: false });
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), fm); face.position.z = depth / 2 + 0.004;
    g.add(slab, face); g.extra = [];
    g.setO = (k) => { m.opacity = k; fm.opacity = k; for (const e of g.extra) e.opacity = k * ((e.userData.base as number) ?? 1); g.visible = k > 0.004; slab.castShadow = k > 0.6; };
    g.redraw = t.redraw; return g;
  }
  /** A pill-shaped fact, sized to its words. */
  function chip(text: string, sub: string, bg: string): Card {
    const h = 0.36; const fpx = h * PX * 0.4; meas.font = font(700, fpx); const tw = meas.measureText(text).width; meas.font = font(600, fpx * 0.78); const sw = sub ? meas.measureText(sub).width + fpx * 0.7 : 0;
    const w = (tw + sw + fpx * 2.2) / PX;
    return card(w, h, (g, W, H) => {
      const f = H * 0.4; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.font = font(700, f); g.fillText(text, f * 1.1, H / 2 + f * 0.05);
      if (sub) { g.fillStyle = 'rgba(255,255,255,.7)'; g.font = font(600, f * 0.78); g.fillText(sub, f * 1.1 + tw + f * 0.7, H / 2 + f * 0.05); }
      g.textBaseline = 'alphabetic';
    }, { tint: bg, rad: h / 2, depth: 0.06 });
  }
  function halo(color: string, size: number) {
    const t = canvasTex(size / 6, size / 6, (g, W, H) => { const gr = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W / 2); gr.addColorStop(0, color); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, W, H); });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map: t.tex, transparent: true, depthWrite: false, toneMapped: false, fog: false })); m.renderOrder = -1; return m;
  }
  const fadeMat = (m: THREE.Material, base = 1) => { m.transparent = true; m.userData.base = base; return m; };

  /* ── places: six spots along the thread; ideas and judging share one, so do filming and the cut ── */
  const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
  const PLACES = [{ o: V(0, 0, 0), yaw: 0 }, { o: V(22, 0, -7), yaw: 0.3 }, { o: V(45, 0, 0), yaw: -0.22 }, { o: V(68, 0, -6), yaw: 0.22 }, { o: V(90, 0, 1), yaw: -0.18 }, { o: V(113, 0, -5), yaw: 0.16 }];
  const PLACE_OF = [0, 1, 2, 2, 3, 4, 5, 5];
  const side = (p: number) => V(Math.cos(PLACES[p].yaw), 0, -Math.sin(PLACES[p].yaw));
  const toCam = (p: number) => V(Math.sin(PLACES[p].yaw), 0, Math.cos(PLACES[p].yaw));
  const L = (p: number, x: number, y: number, z: number) => PLACES[p].o.clone().addScaledVector(side(p), x).addScaledVector(toCam(p), z).setY(y);
  const turn = (o: THREE.Object3D, p: number, extra = 0) => { o.rotation.y = PLACES[p].yaw + extra; };
  /** Each step's camera, in its place's frame: [camera], [target]. */
  const SHOTS: [number[], number[]][] = [
    [[0.3, 1.9, 8.2], [0, 1.5, 0]], [[0.9, 2.2, 9.6], [0.1, 1.85, 0]], [[0, 2.4, 10.6], [0, 1.85, 0]], [[-0.2, 2.8, 9.8], [0, 1.75, 0.5]],
    [[0.5, 2.0, 7.8], [0, 1.8, 0]], [[0.3, 2.5, 9.0], [0, 1.3, 0.4]], [[0, 2.0, 9.6], [0, 1.45, 0]], [[-0.8, 2.1, 8.4], [0, 1.6, 0.9]],
  ];
  const phoneView = () => camera.aspect < 0.9;
  const shotPos = (i: number) => { const c = SHOTS[i][0]; const k = phoneView() ? 1.5 : 1; return L(PLACE_OF[i], c[0], c[1] + (k - 1) * 1.4, c[2] * k); };
  const shotTgt = (i: number) => { const t = SHOTS[i][1]; return L(PLACE_OF[i], t[0], t[1], t[2]); };

  const HALO = ['rgba(200,16,26,.2)', 'rgba(10,42,156,.22)', 'rgba(231,185,76,.34)', 'rgba(16,13,12,.1)', 'rgba(200,16,26,.22)', 'rgba(10,42,156,.2)'];
  const halos: THREE.Mesh[] = [];
  PLACES.forEach((_, p) => { const h = halo(HALO[p], 14); halos.push(h); h.position.copy(L(p, 0, 3.4, -4)); turn(h, p); scene.add(h); const f = halo(HALO[p], 10); f.rotation.x = -Math.PI / 2; f.position.copy(L(p, 0, 0.01, 0.5)); scene.add(f); halos.push(f); });

  /* ── the thread and the ball (the brief) ── */
  const R = 0.3;
  const spot = (p: number) => L(p, -2.3, R, 1.5); // front left of each step, under the type
  const pts: THREE.Vector3[] = [L(0, -6.5, R, 2.6)]; const qIdx: number[] = [];
  PLACES.forEach((_, p) => { qIdx.push(pts.length); pts.push(spot(p)); if (p < PLACES.length - 1) { const m = spot(p).lerp(spot(p + 1), 0.5); m.addScaledVector(V(0, 0, 1), p % 2 ? 3.2 : -2.6); pts.push(m); } });
  pts.push(L(5, 5.5, R, 1.4));
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const lens = curve.getLengths(4000); const total = lens[4000];
  const qU = qIdx.map((k) => lens[Math.round((k / (pts.length - 1)) * 4000)] / total); // arc-length position of each place's spot
  const SEGS = 1600; const RAD = 8;
  const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, SEGS, 0.05, RAD, false), new THREE.MeshStandardMaterial({ color: C.red, roughness: 0.55 }));
  tube.castShadow = true; scene.add(tube);
  const ball = new THREE.Group();
  const bm = new THREE.Mesh(new THREE.SphereGeometry(R, 48, 32), new THREE.MeshStandardMaterial({ color: C.red, roughness: 0.65 })); bm.castShadow = true; ball.add(bm);
  for (let k = 0; k < 8; k++) {
    const s = new THREE.Mesh(new THREE.TorusGeometry(R * 1.004, 0.011, 6, 56, Math.PI * (1.1 + (k % 3) * 0.25)), new THREE.MeshStandardMaterial({ color: C.redDeep, roughness: 0.7 }));
    s.rotation.set(k * 0.85, k * 1.6, k * 0.4); ball.add(s);
  }
  scene.add(ball);
  const ballU = (u: number) => {
    if (u >= 7) return lerp(qU[5], 1, easeInOut(seg(u, 7.1, 7.95)));
    const i = Math.floor(u); const a = PLACE_OF[i]; const b = PLACE_OF[i + 1];
    return a === b ? qU[a] : lerp(qU[a], qU[b], easeInOut(seg(u - i, 0.08, 1)));
  };

  const updaters: ((u: number) => void)[] = [];
  const IDEAS: [string, string][] = [['The Soda Myth Buster', 'twist ending'], ['Chef’s Sparkling Brew', 'misdirection'], ['Boba Courtroom', 'ad parody'], ['The Midnight Decoy', 'role reversal'], ['Yuzu vs. The Clock', 'expectation vs reality'], ['The Sparkle Check', 'sensory'], ['The Coffee Autopsy', 'mini mystery'], ['Smoked Oolong’s Cold Open', 'personification'], ['The Pet Decoy', 'deadpan'], ['The Fridge Negotiation', 'pattern break'], ['The 3 PM Wall', 'relatable pain'], ['Jasmine Whispers', 'personification']];

  /* 0 · the brief */
  {
    const c = card(3.5, 2.05, (g, W, H) => {
      g.fillStyle = 'rgba(16,13,12,.5)'; g.font = font(700, H * 0.07); g.fillText('THE BRIEF', W * 0.07, H * 0.17);
      g.fillStyle = C.ink; g.font = font(900, H * 0.12); wrap(g, 'Sparkling cold-brew tea in cans. Zero sugar. One 15-second TikTok.', W * 0.07, H * 0.37, W * 0.86, H * 0.13, 3);
      let x = W * 0.07; for (const [t, bg, fg] of [['TikTok', C.red, '#fff'], ['15 seconds', 'rgba(16,13,12,.07)', C.ink], ['voice-over', 'rgba(16,13,12,.07)', C.ink]] as const) x += pill(g, x, H * 0.76, t, bg, fg, H * 0.062) + H * 0.04;
    });
    c.position.copy(L(0, 0, 1.55, 0)); turn(c, 0, -0.1); scene.add(c);
  }

  /* 1 · research: three pages arrive, a scan runs down each, and the fact it finds lifts off with its source */
  {
    const SITES: [string, string, number, string, string][] = [['lumenandleaf.com', 'Zero sugar, a light sparkle', 2, 'Zero sugar', 'home page'], ['lumenandleaf.com/products', 'Cold brewed for 14 hours', 4, 'Cold brewed 14 hours', 'products'], ['lumenandleaf.com/nutrition', '10–12 calories a can', 1, '10–12 calories', 'nutrition']];
    const PW = 1.7; const PH = 2.25; const lineY = (n: number) => 0.47 + n * 0.072; // fraction of page height, from the top
    const items = SITES.map(([dom, fact, line, short, src], k) => {
      const c = card(PW, PH, (g, W, H) => {
        g.save(); g.beginPath(); g.roundRect(0, 0, W, H, W * 0.09); g.clip();
        g.fillStyle = 'rgba(16,13,12,.05)'; g.fillRect(0, 0, W, H * 0.1); g.restore();
        ['#d9cbc2', '#d9cbc2', '#d9cbc2'].forEach((col, j) => { g.fillStyle = col; g.beginPath(); g.arc(W * 0.08 + j * W * 0.055, H * 0.05, H * 0.013, 0, 7); g.fill(); });
        g.fillStyle = 'rgba(16,13,12,.55)'; g.font = font(600, H * 0.03); g.fillText(dom, W * 0.27, H * 0.06);
        g.fillStyle = 'rgba(10,42,156,.08)'; g.beginPath(); g.roundRect(W * 0.07, H * 0.15, W * 0.86, H * 0.23, W * 0.04); g.fill();
        g.fillStyle = 'rgba(16,13,12,.75)'; g.beginPath(); g.roundRect(W * 0.13, H * 0.21, W * 0.5, H * 0.035, H * 0.017); g.fill(); g.fillStyle = 'rgba(16,13,12,.3)'; g.beginPath(); g.roundRect(W * 0.13, H * 0.27, W * 0.35, H * 0.025, H * 0.012); g.fill();
        for (let n = 0; n < 7; n++) {
          const y = H * lineY(n);
          if (n === line) { g.fillStyle = C.cobalt; g.beginPath(); g.roundRect(W * 0.06, y - H * 0.03, W * 0.88, H * 0.06, H * 0.02); g.fill(); g.fillStyle = '#fff'; g.font = font(700, H * 0.032); g.textBaseline = 'middle'; g.fillText(fact, W * 0.1, y + H * 0.002); g.textBaseline = 'alphabetic'; }
          else { g.fillStyle = 'rgba(16,13,12,.13)'; g.beginPath(); g.roundRect(W * 0.08, y - H * 0.012, W * (0.5 + ((n * 37 + k * 13) % 36) / 100), H * 0.024, H * 0.012); g.fill(); }
        }
      });
      const home = L(1, (k - 1) * 1.95, 1.62, -Math.abs(k - 1) * 0.6); c.position.copy(home); turn(c, 1, -(k - 1) * 0.3); scene.add(c);
      const scanM = fadeMat(new THREE.MeshBasicMaterial({ color: C.cobalt, toneMapped: false }), 0.22);
      const scan = new THREE.Mesh(new THREE.PlaneGeometry(PW * 0.94, 0.09), scanM); scan.position.z = 0.05; c.add(scan); c.extra.push(scanM);
      const f = chip(short, src, C.cobalt); f.setO(0); scene.add(f);
      const dock = L(1, [-0.75, 1.45, 0.35][k], [3.15, 3.2, 3.6][k], 0.7);
      return { c, home, k, line, scan, f, dock };
    });
    const tmp = V();
    updaters.push((u) => {
      for (const it of items) {
        const a = easeOut(seg(u, 0.5 + it.k * 0.08, 0.9 + it.k * 0.04));
        it.c.position.copy(it.home).setY(it.home.y - (1 - a) * 0.8); it.c.rotation.x = (1 - a) * 0.4; it.c.setO(a);
        const p = seg(u, 1.0 + it.k * 0.017, 1.03 + it.k * 0.017);
        it.scan.visible = p > 0 && p < 1 && a > 0.5; it.scan.position.y = PH / 2 - 0.12 - p * (PH - 0.24);
        const c = easeInOut(seg(u, 1.018 + it.k * 0.017, 1.046 + it.k * 0.017));
        it.c.localToWorld(tmp.set(0, PH / 2 - PH * lineY(it.line), 0.1));
        it.f.position.lerpVectors(tmp, it.dock, c); it.f.position.y += Math.sin(Math.PI * c) * 0.35; turn(it.f, 1, -0.05);
        it.f.setO(seg(c, 0, 0.12)); it.f.scale.setScalar(lerp(0.75, 1, c));
      }
    });
  }

  /* 2 + 3 · ideas, then judged: twelve cards are dealt onto a curved wall; scores fill; nine step back, three come forward */
  {
    const CW = 1.3; const CH = 0.84; const scores = [0.93, 0.84, 0.55, 0.62, 0.48, 0.58, 0.7, 0.44, 0.52, 0.88, 0.66, 0.5]; const WIN = [9, 0, 1]; // left, centre, right
    const items = IDEAS.map(([title, device], k) => {
      const c = card(CW, CH, (g, W, H) => {
        pill(g, W * 0.07, H * 0.1, device, 'rgba(200,16,26,.1)', C.red, H * 0.075);
        g.fillStyle = C.ink; g.font = font(900, H * 0.15); wrap(g, title, W * 0.07, H * 0.52, W * 0.86, H * 0.16, 2);
      });
      const bgM = fadeMat(new THREE.MeshBasicMaterial({ color: C.ink, toneMapped: false }), 0.1); const fillM = fadeMat(new THREE.MeshBasicMaterial({ color: WIN.includes(k) ? C.red : C.ochre, toneMapped: false }));
      const bar = new THREE.Mesh(new THREE.PlaneGeometry(CW * 0.86, 0.035), bgM); bar.position.set(0, -CH / 2 + 0.09, 0.045);
      const fg = new THREE.PlaneGeometry(CW * 0.86, 0.035); fg.translate(CW * 0.43, 0, 0); const fill = new THREE.Mesh(fg, fillM); fill.position.set(-CW * 0.43, -CH / 2 + 0.09, 0.046);
      c.add(bar, fill); c.extra.push(bgM, fillM); scene.add(c);
      const col = k % 4; const row = Math.floor(k / 4); const ang = (col - 1.5) * 0.2; const Rr = 7;
      const slot = L(2, Math.sin(ang) * Rr, 2.95 - row * 1.02, (Math.cos(ang) - 1) * Rr);
      const w = WIN.indexOf(k); const front = w >= 0 ? L(2, (w - 1) * 1.5, 1.6, 1.5) : null;
      return { c, k, slot, ang, fill, front };
    });
    const ring = card(CW + 0.12, CH + 0.12, (g, W, H) => { g.strokeStyle = C.red; g.lineWidth = W * 0.02; g.beginPath(); g.roundRect(g.lineWidth, g.lineWidth, W - g.lineWidth * 2, H - g.lineWidth * 2, W * 0.08); g.stroke(); }, { tint: C.red, depth: 0.02 });
    scene.add(ring);
    const star = canvasTex(0.6, 0.6, (g, W, H) => { g.fillStyle = C.red; g.beginPath(); for (let i = 0; i < 10; i++) { const rr = i % 2 ? W * 0.2 : W * 0.47; const a = -Math.PI / 2 + (i * Math.PI) / 5; g.lineTo(W / 2 + Math.cos(a) * rr, H / 2 + Math.sin(a) * rr); } g.closePath(); g.fill(); });
    const starS = new THREE.Sprite(new THREE.SpriteMaterial({ map: star.tex, transparent: true, depthWrite: false, toneMapped: false })); scene.add(starS);
    updaters.push((u) => {
      const j = easeInOut(seg(u, 2.97, 3.06));
      for (const it of items) {
        const d = easeOut(seg(u, 1.8 + it.k * 0.013, 1.92 + it.k * 0.013));
        const f = easeOut(seg(u, 2.42 + it.k * 0.02, 2.72 + it.k * 0.02));
        it.fill.scale.x = Math.max(0.001, scores[it.k] * f);
        const base = it.slot.clone(); base.y -= (1 - d) * 0.7; base.addScaledVector(toCam(2), (1 - d) * 0.8);
        let o = d; let sc = 1;
        if (it.front) { base.lerp(it.front, j); sc = lerp(1, 1.22, j); } else { base.addScaledVector(toCam(2), -1.1 * j); base.y -= 0.25 * j; o = d * (1 - 0.82 * j); }
        it.c.position.copy(base); turn(it.c, 2, it.front ? lerp(-it.ang, 0, j) : -it.ang); it.c.rotation.x = (1 - d) * -0.5; it.c.scale.setScalar(sc); it.c.setO(o);
      }
      const best = items[0];
      ring.position.copy(best.c.position).addScaledVector(toCam(2), -0.03); ring.rotation.copy(best.c.rotation); ring.scale.setScalar(best.c.scale.x); ring.setO(seg(u, 3.04, 3.07));
      starS.position.copy(best.c.position).setY(best.c.position.y + 0.78); const st = easeOut(seg(u, 3.045, 3.075)); starS.scale.setScalar(0.42 * st + 0.001); starS.material.opacity = st; starS.material.rotation = (1 - st) * -1.2; starS.visible = st > 0;
    });
  }

  /* 4 · the script: written line by line, marked up in red, rewritten until it passes */
  {
    const V1: [string, string][] = [['0–3 s', 'Is it just another soda?'], ['3–8 s', 'Cold brewed for fourteen hours.'], ['8–13 s', 'Low sugar, crisp and floral.'], ['13–15 s', 'Subscribe and save 10%!']];
    const V3: [string, string][] = [['0–3 s', 'Is it really just another soda?'], ['3–8 s', 'Cold brewed for fourteen hours.'], ['8–13 s', 'Zero sugar. It’s Jasmine Dusk.'], ['13–15 s', 'Slow down. Find yours.']];
    const S = { w: 0, m: 0, v: 0 };
    const page = card(2.5, 3.3, (g, W, H) => {
      const v3 = S.v > 0.5; const lines = v3 ? V3 : V1; const show = v3 ? (S.v - 0.5) * 2 : S.w;
      g.fillStyle = 'rgba(16,13,12,.5)'; g.font = font(700, H * 0.032); g.fillText('THE SODA MYTH BUSTER', W * 0.09, H * 0.09);
      g.fillStyle = C.ink; g.font = font(900, H * 0.07); g.fillText(v3 ? 'Script v3' : 'Script v1', W * 0.09, H * 0.18);
      if (S.v >= 1) pill(g, W * 0.62, H * 0.125, 'passed', C.ochre, '#fff', H * 0.03);
      g.globalAlpha = !v3 && S.v > 0 ? 1 - S.v * 2 : 1;
      const totalChars = lines.reduce((n, [, t]) => n + t.length, 0); let left = Math.round(show * totalChars);
      lines.forEach(([tm, txt], k) => {
        if (left <= 0 && k > 0 && show < 1) return; const y = H * (0.3 + k * 0.165); const part = txt.slice(0, Math.max(0, left)); left -= txt.length;
        g.fillStyle = 'rgba(16,13,12,.45)'; g.font = font(700, H * 0.03); g.fillText(tm, W * 0.09, y);
        g.fillStyle = C.ink; g.font = font(900, H * 0.047); wrap(g, part, W * 0.09, y + H * 0.055, W * 0.82, H * 0.052, 2);
      });
      if (!v3 && S.m > 0) {
        g.strokeStyle = C.red; g.lineWidth = H * 0.007; g.lineCap = 'round'; g.fillStyle = C.red; g.font = font(800, H * 0.03);
        [[2, '“zero sugar” — not “low”'], [3, 'invented offer: cut it']].forEach(([k, note], n) => {
          const y = H * (0.3 + (k as number) * 0.165) + H * 0.042; const p = seg(S.m, n * 0.3, 0.6 + n * 0.3);
          g.beginPath(); g.moveTo(W * 0.08, y); g.lineTo(W * (0.08 + 0.8 * p), y - H * 0.004); g.stroke();
          if (p > 0.6) { g.globalAlpha = (p - 0.6) / 0.4; g.fillText(note as string, W * 0.09, y + H * 0.07); g.globalAlpha = 1; }
        });
      }
      g.globalAlpha = 1;
    });
    page.position.copy(L(3, 0.1, 1.85, 0)); turn(page, 3, -0.12); scene.add(page);
    let key = '';
    updaters.push((u) => {
      const a = easeOut(seg(u, 3.55, 3.96)); page.setO(a); page.position.y = 1.85 - (1 - a) * 0.6; page.rotation.x = (1 - a) * 0.3;
      S.w = seg(u, 3.97, 4.02); S.m = seg(u, 4.02, 4.045); S.v = seg(u, 4.045, 4.075);
      const k = `${Math.round(S.w * 80)}|${Math.round(S.m * 40)}|${Math.round(S.v * 60)}`; if (k !== key) { key = k; page.redraw(); }
    });
  }

  /* 5 · your call: the ball waits at a barrier; the red button is pressed, a pulse runs out and the barrier lifts */
  {
    const P = 4; const solid = (c: string, rough = 0.35) => new THREE.MeshStandardMaterial({ color: c, roughness: rough });
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.82, 0.5, 64), solid(C.ink, 0.3)); ped.position.copy(L(P, 0.4, 0.25, 0.2)); ped.castShadow = true; scene.add(ped);
    const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.22, 64), new THREE.MeshStandardMaterial({ color: C.red, roughness: 0.22, emissive: C.red, emissiveIntensity: 0.1 })); btn.castShadow = true; scene.add(btn);
    let approved = false;
    const ask = card(2.75, 1.08, (g, W, H) => {
      if (!approved) {
        g.fillStyle = C.ink; g.font = font(900, H * 0.19); g.fillText('Approve production?', W * 0.07, H * 0.33);
        g.fillStyle = 'rgba(16,13,12,.6)'; g.font = font(600, H * 0.12); g.fillText('4 shots · ≈ 16 credits · $0.04 voice-over', W * 0.07, H * 0.55);
        let x = W * 0.07; x += pill(g, x, H * 0.67, 'Yes, make it', C.red, '#fff', H * 0.1) + H * 0.07; pill(g, x, H * 0.67, 'Not yet', 'rgba(16,13,12,.07)', C.ink, H * 0.1);
      } else {
        g.fillStyle = C.red; g.beginPath(); g.arc(W * 0.07 + H * 0.12, H * 0.3, H * 0.12, 0, 7); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = H * 0.03; g.lineCap = 'round'; g.beginPath(); g.moveTo(W * 0.07 + H * 0.07, H * 0.3); g.lineTo(W * 0.07 + H * 0.11, H * 0.35); g.lineTo(W * 0.07 + H * 0.18, H * 0.25); g.stroke();
        g.fillStyle = C.ink; g.font = font(900, H * 0.19); g.fillText('Approved', W * 0.07 + H * 0.32, H * 0.36);
        g.fillStyle = 'rgba(16,13,12,.6)'; g.font = font(600, H * 0.12); g.fillText('Leo starts filming. Nothing is posted.', W * 0.07, H * 0.6);
      }
    });
    ask.position.copy(L(P, 0.4, 2.2, 0.1)); turn(ask, P, 0.06); scene.add(ask);
    const pulseM = fadeMat(new THREE.MeshBasicMaterial({ color: C.red, toneMapped: false, side: THREE.DoubleSide }));
    const pulse = new THREE.Mesh(new THREE.RingGeometry(0.86, 0.95, 96), pulseM); pulse.rotation.x = -Math.PI / 2; pulse.position.copy(ped.position).setY(0.02); scene.add(pulse);
    // the barrier stands across the thread, a little past the ball
    const uB = qU[P] + 1.9 / total; const bp = curve.getPointAt(uB); const tg = curve.getTangentAt(uB).setY(0).normalize(); const armDir = V(-tg.z, 0, tg.x);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 1.1, 24), solid(C.ink, 0.3)); post.position.copy(bp).addScaledVector(armDir, -1.1).setY(0.55); post.castShadow = true; scene.add(post);
    const pivot = new THREE.Group(); pivot.position.copy(post.position).setY(1.0); pivot.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(armDir, V(0, 1, 0), armDir.clone().cross(V(0, 1, 0)))); scene.add(pivot);
    const hinge = new THREE.Group(); pivot.add(hinge);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.1, 0.1), solid(C.red, 0.4)); arm.position.x = 1.18; arm.castShadow = true; hinge.add(arm);
    for (let k = 0; k < 3; k++) { const band = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.104, 0.104), solid('#fbf7f3', 0.4)); band.position.x = 0.45 + k * 0.7; hinge.add(band); }
    updaters.push((u) => {
      const a = easeOut(seg(u, 4.5, 4.95)); ask.setO(a); ask.position.y = 2.2 - (1 - a) * 0.5; // rises into place
      const press = seg(u, 5.0, 5.02) * (1 - seg(u, 5.024, 5.04)); btn.position.copy(ped.position).setY(0.58 - press * 0.1);
      (btn.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.1 + seg(u, 5.02, 5.04) * 0.35;
      const now = u >= 5.022; if (now !== approved) { approved = now; ask.redraw(); }
      const pl = seg(u, 5.02, 5.07); pulse.visible = pl > 0 && pl < 1; pulse.scale.setScalar(1 + pl * 6); pulseM.opacity = (1 - pl) * 0.7;
      hinge.rotation.z = easeInOut(seg(u, 5.03, 5.075)) * (Math.PI / 2 - 0.15);
    });
  }

  /* 6 + 7 · filmed, then cut: four clips develop; the voice comes in; the clips fly into a phone with captions and sound */
  const loader = new THREE.TextureLoader(); const base = new URL('./assets/demo/', document.baseURI).href;
  const tex = (f: string) => { const t = loader.load(base + f, () => { dirty = true; }); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  {
    const P = 5; const FW = 1.06; const FH = 1.88;
    const clips = [1, 2, 3, 4].map((n, k) => {
      const g = new THREE.Group();
      const frameM = new THREE.MeshPhysicalMaterial({ color: '#fbf7f3', roughness: 0.45, clearcoat: 0.5, transparent: true });
      const frame = new THREE.Mesh(slabGeo(FW + 0.12, FH + 0.12, 0.09, 0.06), frameM); frame.castShadow = true; g.add(frame);
      const picM = new THREE.MeshBasicMaterial({ map: tex(`shot-${n}.webp`), toneMapped: false, transparent: true }); const pic = new THREE.Mesh(new THREE.PlaneGeometry(FW, FH), picM); pic.position.z = 0.035; g.add(pic);
      const veilM = new THREE.MeshBasicMaterial({ color: '#ece0d8', toneMapped: false, transparent: true }); const veil = new THREE.Mesh(new THREE.PlaneGeometry(FW, FH), veilM); veil.position.z = 0.037; g.add(veil);
      const scan = new THREE.Mesh(new THREE.PlaneGeometry(FW, 0.04), new THREE.MeshBasicMaterial({ color: C.red, toneMapped: false })); scan.position.z = 0.039; g.add(scan);
      const home = L(P, (k - 1.5) * 1.26, 1.45, -Math.abs(k - 1.5) * 0.3); g.position.copy(home); turn(g, P, -(k - 1.5) * 0.1); scene.add(g);
      const setO = (o: number) => { frameM.opacity = o; picM.opacity = o; veilM.opacity = o; g.visible = o > 0.004; frame.castShadow = o > 0.6; };
      return { g, k, home, veil, scan, setO };
    });
    const wave = Array.from({ length: 40 }, (_, k) => { const m = fadeMat(new THREE.MeshStandardMaterial({ color: k % 8 === 3 ? C.red : C.ink, roughness: 0.4 })); const b = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1, 0.06), m); scene.add(b); return { b, m, h: 0.1 + Math.abs(Math.sin(k * 1.7) * Math.cos(k * 0.43)) * 0.5 }; });
    const phone = new THREE.Group(); const pw = 1.55; const ph = 3.1;
    const shellM = new THREE.MeshStandardMaterial({ color: C.ink, roughness: 0.25, transparent: true }); const shell = new THREE.Mesh(slabGeo(pw, ph, 0.2, 0.14), shellM); shell.castShadow = true; phone.add(shell);
    const scrM = new THREE.MeshBasicMaterial({ map: tex('reel-poster.webp'), toneMapped: false, transparent: true }); const scr = new THREE.Mesh(new THREE.PlaneGeometry(pw - 0.12, ph - 0.14), scrM); scr.position.z = 0.075; phone.add(scr);
    const cap = canvasTex(pw - 0.12, ph - 0.14, (g, W, H) => {
      g.font = font(900, H * 0.04); const txt = 'Is it really just another soda?'; const tw = Math.min(W * 0.86, g.measureText(txt).width + W * 0.1);
      g.fillStyle = 'rgba(16,13,12,.72)'; g.beginPath(); g.roundRect((W - tw) / 2, H * 0.68, tw, H * 0.075, H * 0.02); g.fill(); g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText(txt, W / 2, H * 0.73); g.textAlign = 'left';
      g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(W * 0.06, H * 0.95, W * 0.88, H * 0.008); g.fillStyle = C.red; g.fillRect(W * 0.06, H * 0.95, W * 0.45, H * 0.008);
    });
    const capM = new THREE.MeshBasicMaterial({ map: cap.tex, transparent: true, depthWrite: false, toneMapped: false }); const capMesh = new THREE.Mesh(new THREE.PlaneGeometry(pw - 0.12, ph - 0.14), capM); capMesh.position.z = 0.08; phone.add(capMesh);
    const phoneHome = L(P, 0, 1.75, 1.8); phone.position.copy(phoneHome); turn(phone, P, 0.05); scene.add(phone);
    const meter = card(1.95, 1.05, (g, W, H) => {
      g.fillStyle = 'rgba(16,13,12,.5)'; g.font = font(700, H * 0.1); g.fillText('SOUND', W * 0.08, H * 0.2);
      g.fillStyle = C.ink; g.font = font(900, H * 0.25); g.fillText('−14 LUFS', W * 0.08, H * 0.5);
      for (let k = 0; k < 18; k++) { g.fillStyle = k < 14 ? C.cobalt : k < 16 ? C.butter : 'rgba(16,13,12,.1)'; g.beginPath(); g.roundRect(W * 0.08 + k * W * 0.047, H * 0.63, W * 0.034, H * 0.12, 3); g.fill(); }
      g.fillStyle = 'rgba(16,13,12,.6)'; g.font = font(600, H * 0.095); g.fillText('captions on · cut to the words', W * 0.08, H * 0.9);
    });
    meter.position.copy(L(P, 1.25, 0.9, 2.6)); turn(meter, P, -0.2); meter.scale.setScalar(0.82); scene.add(meter);
    const into = V();
    updaters.push((u) => {
      const ph0 = easeOut(seg(u, 6.25, 6.6)); phone.visible = ph0 > 0.004; shellM.opacity = ph0; scrM.opacity = ph0; phone.position.copy(phoneHome).setY(phoneHome.y - (1 - ph0) * 0.6);
      into.copy(phone.position).addScaledVector(toCam(P), 0.12);
      for (const c of clips) {
        const a = easeOut(seg(u, 5.55 + c.k * 0.06, 5.92 + c.k * 0.03));
        const p = seg(u, 5.99 + c.k * 0.017, 6.015 + c.k * 0.017); c.veil.scale.y = Math.max(0.0001, 1 - p); c.veil.position.y = (FH * p) / 2; c.scan.visible = p > 0 && p < 1; c.scan.position.y = FH / 2 - FH * p;
        const f = easeInOut(seg(u, 6.45 + c.k * 0.08, 6.76 + c.k * 0.06));
        c.g.position.lerpVectors(c.home, into, f).setY(lerp(c.home.y - (1 - a) * 0.6, into.y, f) + Math.sin(Math.PI * f) * 0.5);
        c.g.scale.setScalar(lerp(1, 0.4, f)); c.setO(a * (1 - seg(f, 0.82, 1)));
      }
      const v = easeOut(seg(u, 6.0, 6.07)) * (1 - seg(u, 6.25, 6.5));
      wave.forEach(({ b, m, h }, k) => { const hh = Math.max(0.005, h * v); b.scale.y = hh; b.position.copy(L(P, -1.0 + k * 0.05, hh / 2, 1.1)); turn(b, P); m.opacity = v; b.visible = v > 0.01; });
      capM.opacity = seg(u, 6.93, 6.99);
      const m = easeOut(seg(u, 6.97, 7.05)); meter.setO(m); meter.position.y = 0.9 - (1 - m) * 0.4;
    });
  }

  /* camera: hold on each step; between places, follow the ball along the thread; at the end, pull back over the whole thread */
  const tmpP = V(); const tmpT = V(); const pos = V(); const tan = V(); const prev = V(); const axis = V(); const q = new THREE.Quaternion(); const up = V(0, 1, 0);
    frameAt = (u: number) => {
    const bu = ballU(u); curve.getPointAt(bu, pos); pos.y = R; curve.getTangentAt(Math.min(0.999, bu), tan); tan.y = 0; tan.normalize();
    const d = pos.distanceTo(prev);
    if (d > 1e-5 && d < 6) { axis.crossVectors(up, V().subVectors(pos, prev)).normalize(); q.setFromAxisAngle(axis, d / R); ball.quaternion.premultiply(q); }
    prev.copy(pos); ball.position.copy(pos);
    tube.geometry.setDrawRange(0, Math.floor(bu * SEGS) * RAD * 6);
    for (const f of updaters) f(u);

    let o = 0;
    if (u >= 7) {
      o = easeInOut(seg(u, 7.08, 8)); const far = phoneView() ? 1.6 : 1;
      const end = PLACES[5].o; tmpP.copy(shotPos(7)).lerp(V(end.x + 9 * far, 9.5 * far, end.z + 15 * far), o); tmpT.copy(shotTgt(7)).lerp(V(end.x - 26, 0.5, end.z - 3), o);
    } else {
      const i = Math.floor(u); const e = easeInOut(seg(u - i, 0.08, 1));
      tmpP.copy(shotPos(i)).lerp(shotPos(i + 1), e); tmpT.copy(shotTgt(i)).lerp(shotTgt(i + 1), e);
      if (PLACE_OF[i] !== PLACE_OF[i + 1]) {
        const bell = Math.sin(Math.PI * e) ** 2 * 0.92; const sv = V(-tan.z, 0, tan.x);
        tmpP.lerp(pos.clone().addScaledVector(tan, -5.2).addScaledVector(sv, 2.4).setY(1.75), bell);
        tmpT.lerp(pos.clone().addScaledVector(tan, 4.5).setY(0.75), bell);
      }
    }
    camera.position.copy(tmpP); camera.lookAt(tmpT);
    // the film sits right of the type on wide screens, below it on phones
    const { w, h } = view; const phn = phoneView();
    camera.setViewOffset(w, h, phn ? 0 : -0.19 * w * (1 - o), phn ? -0.16 * h * (1 - o) : 0, w, h);
    fog.near = lerp(22, 30, o); fog.far = lerp(60, 120, o); for (const h of halos) (h.material as THREE.MeshBasicMaterial).opacity = 1 - o;
    sun.position.set(tmpT.x + 7, 15, tmpT.z + 9); sun.target.position.copy(tmpT);
    const sc = lerp(9, 48, o); if (sun.shadow.camera.right !== sc) { Object.assign(sun.shadow.camera, { left: -sc, right: sc, top: sc, bottom: -sc }); sun.shadow.camera.updateProjectionMatrix(); }
  };
}

/* ───────── sizing and the loop ───────── */
function size() {
  const w = stage.clientWidth; const h = stage.clientHeight; view.w = w; view.h = h;
  if (renderer) { renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75)); renderer.setSize(w, h, false); }
  camera.aspect = w / h; camera.fov = camera.aspect < 0.9 ? 46 : 34; camera.updateProjectionMatrix(); dirty = true;
  layoutThread();
}
addEventListener('resize', size); addEventListener('load', layoutThread);
document.fonts?.ready.then(() => { layoutThread(); for (const r of redraws) r(); });
document.fonts?.load(`900 40px ${FONT}`).then(() => { for (const r of redraws) r(); }).catch(() => undefined);
size();

let s = Math.max(0, scrollY / innerHeight); let last = performance.now(); let lastU = -1; let visible = true;
document.addEventListener('visibilitychange', () => { visible = !document.hidden; });
function frame(now: number) {
  requestAnimationFrame(frame);
  if (!visible) return;
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  const goal = scrollY / innerHeight;
  if (reduced) s = goal; else { s += (goal - s) * (1 - Math.exp(-dt / 0.1)); if (Math.abs(goal - s) < 0.0003) s = goal; }
  typeAt(s); chromeAt(s); threadAt();
  if (!renderer || s > FILM_END + 1.1) return; // past the film: nothing to draw
  const u = reduced ? Math.min(8, stopAt(s) + 0.08) : JOURNEY(s);
  if (u === lastU && !dirty) return; // still: nothing to redraw
  lastU = u; dirty = false; frameAt(u); renderer.render(scene, camera);
}
requestAnimationFrame(frame);
