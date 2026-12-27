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
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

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
const camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 400);
const world = { update: (_u: number, _t: number) => {}, cam: (_u: number) => {} };
const redraws: (() => void)[] = [];

if (renderer) build(renderer);

function build(r: THREE.WebGLRenderer) {
  r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
  r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.setClearColor(C.stage, 1);
  const pmrem = new THREE.PMREMGenerator(r); scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.background = new THREE.Color(C.stage); scene.fog = new THREE.Fog(C.stage, 18, 52);

  scene.add(new THREE.HemisphereLight('#fff6ef', '#cdb9ad', 0.9));
  const sun = new THREE.DirectionalLight('#fff3e8', 2.0); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 1, far: 60 }); sun.shadow.bias = -0.0004; sun.shadow.radius = 6;
  scene.add(sun, sun.target);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshStandardMaterial({ color: C.ground, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

  /* materials and helpers */
  const glassCache = new Map<string, THREE.MeshPhysicalMaterial>();
  const glass = (tint = '#ffffff', rough = 0.32) => {
    const k = `${tint}|${rough}`; let m = glassCache.get(k);
    if (!m) { m = new THREE.MeshPhysicalMaterial({ color: tint, transmission: 1, roughness: rough, thickness: 0.6, ior: 1.32, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.2, envMapIntensity: 1.1, attenuationColor: new THREE.Color(tint), attenuationDistance: 2.5 }); glassCache.set(k, m); }
    return m;
  };
  const solid = (c: string, rough = 0.38) => new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: 0.05 });
  const PX = 220; // texture pixels per world unit
  function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D, W: number, H: number) => void) {
    const cv = document.createElement('canvas'); cv.width = Math.round(w * PX); cv.height = Math.round(h * PX);
    const g = cv.getContext('2d')!; const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const redraw = () => { g.clearRect(0, 0, cv.width, cv.height); draw(g, cv.width, cv.height); tex.needsUpdate = true; };
    redraw(); redraws.push(redraw); return { tex, redraw, cv, g };
  }
  const faceMat = (tex: THREE.Texture) => new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false });
  function card(w: number, h: number, draw: (g: CanvasRenderingContext2D, W: number, H: number) => void, tint = '#ffffff') {
    const grp = new THREE.Group();
    const slab = new THREE.Mesh(new RoundedBoxGeometry(w, h, 0.07, 4, Math.min(w, h) * 0.09), glass(tint)); slab.castShadow = true; grp.add(slab);
    const t = canvasTex(w, h, draw); const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), faceMat(t.tex)); face.position.z = 0.04; grp.add(face);
    return Object.assign(grp, { face, slab, tex: t });
  }
  const font = (wgt: number, px: number) => `${wgt} ${px}px ${FONT}`;
  function wrap(g: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, lh: number, maxLines = 9) {
    const words = text.split(' '); let line = ''; let n = 0;
    for (const w of words) { const t = line ? `${line} ${w}` : w; if (g.measureText(t).width > maxW && line) { g.fillText(line, x, y + n * lh); line = w; n++; if (n >= maxLines) return n; } else line = t; }
    if (line) { g.fillText(line, x, y + n * lh); n++; } return n;
  }
  function pill(g: CanvasRenderingContext2D, x: number, y: number, text: string, bg: string, fg: string, px: number) {
    g.font = font(600, px); const w = g.measureText(text).width + px * 1.3; const h = px * 1.7; const r = h / 2;
    g.fillStyle = bg; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); g.fillStyle = fg; g.textBaseline = 'middle'; g.fillText(text, x + px * 0.65, y + h / 2 + 1); g.textBaseline = 'alphabetic'; return w;
  }
  function halo(color: string, size: number) {
    const t = canvasTex(size / 4, size / 4, (g, W, H) => { const gr = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W / 2); gr.addColorStop(0, color); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, W, H); });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map: t.tex, transparent: true, depthWrite: false, toneMapped: false, fog: false })); m.renderOrder = -1; return m;
  }
  function label(name: string, role: string, color: string) {
    const t = canvasTex(1.6, 0.45, (g, W, H) => {
      g.fillStyle = 'rgba(250,244,240,.86)'; g.beginPath(); g.roundRect(4, 4, W - 8, H - 8, (H - 8) / 2); g.fill();
      g.fillStyle = color; g.beginPath(); g.arc(H / 2, H / 2, H * 0.2, 0, Math.PI * 2); g.fill();
      g.fillStyle = C.ink; g.font = font(900, H * 0.42); g.fillText(name, H * 0.86, H * 0.64); const nw = g.measureText(name).width;
      g.fillStyle = 'rgba(16,13,12,.6)'; g.font = font(600, H * 0.32); g.fillText(role, H * 0.86 + nw + H * 0.22, H * 0.63);
    });
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t.tex, transparent: true, depthWrite: false, toneMapped: false })); sp.scale.set(1.6, 0.45, 1); return sp;
  }
  /** A teammate: a glass body around a coloured core, a solid head with a dark visor (which way they look), a ring at the feet. */
  function agent(color: string, name: string, role: string) {
    const g = new THREE.Group(); const body = new THREE.Group(); g.add(body);
    const shell = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 0.62, 8, 20), glass(color, 0.22)); shell.position.y = 0.72; shell.castShadow = true; body.add(shell);
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.17, 24, 16), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.35, roughness: 0.3 })); core.position.y = 0.72; body.add(core);
    const head = new THREE.Group(); head.position.y = 1.5; body.add(head);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.27, 32, 20), solid(color, 0.28)); skull.castShadow = true; head.add(skull);
    const visor = new THREE.Mesh(new RoundedBoxGeometry(0.34, 0.12, 0.08, 3, 0.04), solid(C.ink, 0.15)); visor.position.set(0, 0.03, 0.24); head.add(visor);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.025, 8, 64), new THREE.MeshBasicMaterial({ color, toneMapped: false })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02; g.add(ring);
    const tag = label(name, role, color); tag.position.y = 2.15; g.add(tag);
    return Object.assign(g, { body, head });
  }

  /* layout: stations along a gentle S, each with its camera */
  const N = 8;
  const P = Array.from({ length: N }, (_, i) => new THREE.Vector3(i * 13, 0, [0, -3, 1, -2, 2, -2, 1, -1][i]));
  const YAW = [-0.12, 0.22, -0.18, 0.18, -0.14, 0.1, -0.18, 0.12];
  const phoneView = () => camera.aspect < 0.9;
  const camOf = (i: number) => { const d = phoneView() ? 11.5 : 8.2; return new THREE.Vector3(P[i].x + Math.sin(YAW[i]) * d, phoneView() ? 3.0 : 2.5, P[i].z + Math.cos(YAW[i]) * d); };
  const tgtOf = (i: number) => new THREE.Vector3(P[i].x, phoneView() ? 1.35 : 1.5, P[i].z);
  const toCam = (i: number) => new THREE.Vector3(Math.sin(YAW[i]), 0, Math.cos(YAW[i]));
  const side = (i: number) => new THREE.Vector3(Math.cos(YAW[i]), 0, -Math.sin(YAW[i]));
  const at = (i: number, x: number, y: number, z: number) => P[i].clone().addScaledVector(side(i), x).setY(y).addScaledVector(toCam(i), z);
  const faceCam = (o: THREE.Object3D, i: number) => { o.rotation.y = YAW[i]; };

  /* the thread: through a point in front of each station, swinging out between them */
  const Q = P.map((_, i) => at(i, 0.9, 0.34, 1.7));
  const threadPts: THREE.Vector3[] = []; const qIndex: number[] = [];
  threadPts.push(at(0, -3.2, 0.34, 2.6));
  Q.forEach((q, i) => {
    qIndex.push(threadPts.length); threadPts.push(q);
    if (i < N - 1) { const mid = q.clone().lerp(Q[i + 1], 0.5); mid.z += i % 2 ? 2.6 : -2.2; mid.y = 0.34; threadPts.push(mid); }
  });
  threadPts.push(at(N - 1, 2.4, 0.34, 0.6));
  const curve = new THREE.CatmullRomCurve3(threadPts, false, 'centripetal');
  const qT = qIndex.map((k) => k / (threadPts.length - 1));
  const SEGS = 1400; const RAD = 8;
  const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, SEGS, 0.055, RAD, false), new THREE.MeshStandardMaterial({ color: C.red, roughness: 0.55 }));
  tube.castShadow = true; scene.add(tube);
  const ball = new THREE.Group(); const R = 0.34;
  const bm = new THREE.Mesh(new THREE.SphereGeometry(R, 40, 28), new THREE.MeshStandardMaterial({ color: C.red, roughness: 0.62 })); bm.castShadow = true; ball.add(bm);
  for (let k = 0; k < 7; k++) {
    const s = new THREE.Mesh(new THREE.TorusGeometry(R * 1.005, 0.012, 6, 48, Math.PI * (1 + (k % 3) * 0.2)), new THREE.MeshStandardMaterial({ color: C.redDeep, roughness: 0.7 }));
    s.rotation.set(k * 0.9, k * 1.7, k * 0.45); ball.add(s);
  }
  scene.add(ball);
  const ballT = (u: number) => { if (u >= N - 1) return qT[N - 1] + (1 - qT[N - 1]) * seg(u, N - 1, N - 0.3); const i = Math.floor(u); return lerp(qT[i], qT[i + 1], easeInOut(clamp(u - i))); };

  /* backdrop halos: each station's colour, so the glass has something to bend */
  const HALO = ['rgba(200,16,26,.30)', 'rgba(10,42,156,.32)', 'rgba(200,16,26,.34)', 'rgba(231,185,76,.55)', 'rgba(16,13,12,.16)', 'rgba(200,16,26,.32)', 'rgba(16,13,12,.2)', 'rgba(10,42,156,.3)'];
  const halos: THREE.Mesh[] = [];
  P.forEach((_, i) => { const h = halo(HALO[i], 13); halos.push(h); const p = at(i, 0, 3.2, -4.2); h.position.copy(p); faceCam(h, i); scene.add(h); const f = halo(HALO[i].replace(/,\.\d+\)/, ',.22)'), 9); f.rotation.x = -Math.PI / 2; f.position.copy(at(i, 0, 0.01, 0)); scene.add(f); halos.push(f); });

  const updaters: ((u: number, t: number) => void)[] = [];
  const IDEAS: [string, string][] = [['The Soda Myth Buster', 'twist ending'], ['Chef’s Sparkling Brew', 'misdirection'], ['Boba Courtroom', 'ad parody'], ['The Midnight Decoy', 'role reversal'], ['Yuzu vs. The Clock', 'expectation vs reality'], ['The Sparkle Check', 'sensory'], ['The Coffee Autopsy', 'mini mystery'], ['Smoked Oolong’s Cold Open', 'personification'], ['The Pet Decoy', 'deadpan'], ['The Fridge Negotiation', 'pattern break'], ['The 3 PM Wall', 'relatable pain'], ['Jasmine Whispers', 'personification']];

  /* 0. the brief */
  {
    const c = card(3.6, 2.1, (g, W, H) => {
      g.fillStyle = 'rgba(16,13,12,.55)'; g.font = font(600, H * 0.075); g.fillText('THE BRIEF', W * 0.07, H * 0.17);
      g.fillStyle = C.ink; g.font = font(900, H * 0.115); wrap(g, 'Sparkling cold-brew tea in cans. Zero sugar. One 15-second TikTok.', W * 0.07, H * 0.36, W * 0.86, H * 0.125, 4);
      let x = W * 0.07; for (const [t, bg, fg] of [['TikTok', C.red, '#fff'], ['15 s', 'rgba(16,13,12,.08)', C.ink], ['voice-over', 'rgba(16,13,12,.08)', C.ink]] as const) x += pill(g, x, H * 0.78, t, bg, fg, H * 0.06) + H * 0.04;
    });
    c.position.copy(at(0, 2.3, 1.75, -0.6)); c.rotation.y = YAW[0] - 0.18; scene.add(c);
    updaters.push((u, t) => { c.position.y = 1.75 + Math.sin(t * 1.1) * 0.05; c.rotation.y = YAW[0] - 0.18 + Math.sin(t * 0.5) * 0.03; c.rotation.x = Math.sin(t * 0.7) * 0.02; c.visible = u < 2.2; });
  }

  /* 1. research: Noah reads pages; each gives up one fact, and the facts stack up with their sources */
  {
    const SRC: [string, string][] = [['lumenandleaf.com', 'Zero sugar, a light sparkle'], ['Products', 'Cold brewed for fourteen hours'], ['Nutrition', '10–12 calories a can'], ['Trends', 'The 3 PM slump, every office'], ['Reviews', '“Tastes like real tea”']];
    const panes = SRC.map(([src, fact], k) => {
      const c = card(2.1, 1.4, (g, W, H) => {
        g.fillStyle = 'rgba(16,13,12,.08)'; g.fillRect(0, 0, W, H * 0.16);
        ['#e5674f', '#e7b94c', '#5fc9b8'].forEach((col, j) => { g.fillStyle = col; g.beginPath(); g.arc(W * 0.06 + j * W * 0.05, H * 0.08, H * 0.025, 0, 7); g.fill(); });
        g.fillStyle = 'rgba(16,13,12,.6)'; g.font = font(600, H * 0.08); g.fillText(src, W * 0.24, H * 0.11);
        for (let l = 0; l < 6; l++) { const y = H * (0.28 + l * 0.115); if (l === 2) { g.fillStyle = C.cobalt; g.beginPath(); g.roundRect(W * 0.06, y - H * 0.02, W * 0.88, H * 0.1, H * 0.03); g.fill(); g.fillStyle = '#fff'; g.font = font(600, H * 0.068); g.fillText(fact, W * 0.09, y + H * 0.055); } else { g.fillStyle = 'rgba(16,13,12,.16)'; g.beginPath(); g.roundRect(W * 0.06, y, W * (0.5 + ((l * 37) % 40) / 100), H * 0.045, H * 0.02); g.fill(); } }
      });
      const a = -0.95 + k * 0.475; const home = at(1, Math.sin(a) * 3.0 - 1.7, 1.25 + (k % 2) * 0.95, -Math.cos(a) * 1.7 - 0.6);
      c.position.copy(home); c.rotation.y = YAW[1] - a * 0.55; scene.add(c); return { c, home, a };
    });
    const chips = SRC.map(([src, fact]) => {
      const c = card(2.5, 0.34, (g, W, H) => { g.fillStyle = C.cobalt; g.beginPath(); g.roundRect(0, 0, W, H, H / 2); g.fill(); g.fillStyle = '#fff'; g.font = font(600, H * 0.4); g.fillText(fact, H * 0.45, H * 0.63); const fw = g.measureText(fact).width; g.fillStyle = 'rgba(255,255,255,.62)'; g.font = font(600, H * 0.28); g.textAlign = 'right'; if (fw + H * 1.2 + g.measureText(src).width < W) g.fillText(src, W - H * 0.4, H * 0.61); g.textAlign = 'left'; }, '#b9c6ff');
      faceCam(c, 1); c.scale.setScalar(0.001); scene.add(c); return c;
    });
    const noah = agent(C.cobalt, 'Noah', 'research'); noah.position.copy(at(1, -3.6, 0, 1.0)); scene.add(noah);
    updaters.push((u, t) => {
      const arrive = seg(u, 0.3, 0.95); const take = seg(u, 0.92, 1.07);
      panes.forEach(({ c, home }, k) => { const a = easeOut(seg(arrive, k * 0.12, k * 0.12 + 0.5)); c.position.set(home.x, home.y + (1 - a) * 2.5 + Math.sin(t + k) * 0.03, home.z); c.scale.setScalar(Math.max(0.001, a)); c.visible = u > 0.2 && u < 3; });
      chips.forEach((c, k) => {
        const k2 = easeInOut(seg(take, k * 0.14, k * 0.14 + 0.44)); const from = panes[k].home; const to = at(1, -1.4, 0.4 + k * 0.38, 1.2);
        c.position.set(lerp(from.x, to.x, k2), lerp(from.y, to.y, k2) + Math.sin(k2 * Math.PI) * 0.8, lerp(from.z, to.z, k2)); c.scale.setScalar(Math.max(0.001, seg(take, k * 0.14, k * 0.14 + 0.08))); c.visible = u > 0.85 && u < 3;
      });
      noah.body.position.y = Math.sin(t * 1.6) * 0.05; noah.rotation.y = Math.atan2(P[1].x - noah.position.x, P[1].z - 0.5 - noah.position.z) * 0.6 + YAW[1] * 0.4;
    });
  }

  /* 2. ideas: Mira pitches twelve; they burst into a ring that turns with the scroll */
  const ideaCard = (title: string, device: string, tint = '#ffffff') => card(1.62, 0.98, (g, W, H) => {
    pill(g, W * 0.07, H * 0.1, device, 'rgba(200,16,26,.12)', C.red, H * 0.085);
    g.fillStyle = C.ink; g.font = font(900, H * 0.17); wrap(g, title, W * 0.07, H * 0.56, W * 0.86, H * 0.18, 2);
  }, tint);
  {
    const center = at(2, 0, 1.75, -0.3);
    const cards = IDEAS.map(([t, d]) => { const c = ideaCard(t, d); c.scale.setScalar(0.001); scene.add(c); return c; });
    const mira = agent(C.red, 'Mira', 'ideas'); mira.position.copy(at(2, -2.4, 0, 2.2)); scene.add(mira);
    updaters.push((u, t) => {
      const b = easeOut(seg(u, 1.45, 1.95)); const spin = u * 1.3 + t * 0.04;
      cards.forEach((c, k) => {
        const a = (k / cards.length) * Math.PI * 2 + spin; const r = 3.0 * b;
        const p = center.clone().addScaledVector(side(2), Math.sin(a) * r).addScaledVector(toCam(2), Math.cos(a) * r * 0.55); p.y = center.y + Math.cos(a * 2 + 0.6) * 0.5 * b + Math.sin(t * 1.3 + k) * 0.03;
        c.position.copy(p); c.rotation.y = YAW[2] + Math.sin(a) * 0.35; c.scale.setScalar(Math.max(0.001, b * (0.82 + 0.18 * Math.cos(a)))); c.visible = u > 1.3 && u < 3.6;
      });
      mira.body.position.y = Math.sin(t * 1.6 + 1) * 0.05; mira.rotation.y = YAW[2] + 0.7;
      mira.head.rotation.y = Math.sin(t * 0.8) * 0.3;
    });
  }

  /* 3. judged: Ava scores nine; bars rise, most sink away, three step forward and one gets the star */
  {
    const keep = [0, 1, 3]; const scores = [0.92, 0.86, 0.52, 0.8, 0.45, 0.6, 0.66, 0.4, 0.55];
    const items = IDEAS.slice(0, 9).map(([t, d], k) => {
      const c = ideaCard(t, d); const bar = new THREE.Mesh(new RoundedBoxGeometry(0.9, 1, 0.1, 3, 0.04), keep.includes(k) ? solid(k === 0 ? C.red : C.butter, 0.35) : solid('#cbb9ad', 0.6));
      bar.castShadow = true; const g = new THREE.Group(); g.add(c, bar); const x = (k - 4) * 1.05; const z = -Math.abs(k - 4) * 0.28;
      g.position.copy(at(3, x, 0, z)); faceCam(g, 3); scene.add(g); return { g, c, bar, k, x, z };
    });
    const star = canvasTex(0.9, 0.9, (g, W, H) => { g.fillStyle = C.red; g.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 ? W * 0.2 : W * 0.46; const a = -Math.PI / 2 + (i * Math.PI) / 5; g.lineTo(W / 2 + Math.cos(a) * r, H / 2 + Math.sin(a) * r); } g.closePath(); g.fill(); });
    const starS = new THREE.Sprite(new THREE.SpriteMaterial({ map: star.tex, transparent: true, depthWrite: false, toneMapped: false })); scene.add(starS);
    const ava = agent(C.butter, 'Ava', 'critic'); ava.position.copy(at(3, -3.6, 0, 1.8)); scene.add(ava);
    updaters.push((u, t) => {
      const rise = easeOut(seg(u, 2.35, 2.85)); const judge = easeInOut(seg(u, 2.8, 3.06));
      for (const it of items) {
        const win = keep.includes(it.k); const h = 0.1 + scores[it.k] * 1.6 * rise;
        it.bar.scale.y = Math.max(0.02, h); it.bar.position.y = (it.bar.scale.y) / 2;
        it.c.position.y = it.bar.scale.y + 0.65; it.c.scale.setScalar(0.62);
        const lift = win ? judge : -judge; const wx = [-1.25, 0, 1.25][keep.indexOf(it.k)] ?? 0; const p = at(3, win ? lerp(it.x, wx - 0.6, judge) : it.x, 0, it.z + (win ? judge * 1.4 : -judge * 0.6));
        it.g.position.set(p.x, win ? lift * 0.35 : lift * 2.2, p.z); it.g.scale.setScalar(Math.max(0.001, win ? 1 + judge * 0.18 : 1 - judge * 0.7));
        it.g.visible = u > 2.1 && u < 4.6 && (win || judge < 0.99);
      }
      const w = items[0]; starS.position.set(w.g.position.x, w.g.position.y + (w.bar.scale.y + 1.25) * w.g.scale.y, w.g.position.z); starS.scale.setScalar(0.55 * easeOut(seg(u, 2.98, 3.06)) + 0.001); starS.material.rotation = t * 0.6; starS.visible = u > 2.9 && u < 4.6;
      ava.body.position.y = Math.sin(t * 1.6 + 2) * 0.05; ava.rotation.y = YAW[3] + 0.9;
    });
  }

  /* 4. script: Mira writes, Ava marks it up, the rewrite passes */
  {
    const V1 = ['0–3 s  Is it just another soda?', '3–8 s  Cold brewed for fourteen hours.', '8–13 s  Low sugar, crisp, floral.', '13–15 s  Subscribe and save 10%!'];
    const V3 = ['0–3 s  Is it really just another soda?', '3–8 s  Cold brewed for fourteen hours.', '8–13 s  Zero sugar. And it’s Jasmine Dusk.', '13–15 s  Slow down. Find yours.'];
    let ver = 1;
    const page = card(2.7, 3.3, (g, W, H) => {
      g.fillStyle = 'rgba(16,13,12,.55)'; g.font = font(600, H * 0.04); g.fillText('THE SODA MYTH BUSTER', W * 0.08, H * 0.09);
      g.fillStyle = C.ink; g.font = font(900, H * 0.075); g.fillText(`Script v${ver}`, W * 0.08, H * 0.18);
      if (ver === 3) pill(g, W * 0.6, H * 0.125, 'passed', C.ochre, '#fff', H * 0.032);
      (ver === 1 ? V1 : V3).forEach((ln, k) => { const y = H * (0.31 + k * 0.165); const [tm, ...rest] = ln.split('  '); g.fillStyle = 'rgba(16,13,12,.5)'; g.font = font(600, H * 0.034); g.fillText(tm, W * 0.08, y); g.fillStyle = C.ink; g.font = font(900, H * 0.047); wrap(g, rest.join(' '), W * 0.08, y + H * 0.055, W * 0.84, H * 0.05, 2); });
    });
    page.position.copy(at(4, 1.5, 1.85, -0.2)); page.rotation.y = YAW[4] - 0.12; scene.add(page);
    const marks = canvasTex(2.7, 3.3, (g, W, H) => {
      g.strokeStyle = C.red; g.lineWidth = H * 0.008; g.lineCap = 'round';
      for (const k of [2, 3]) { const y = H * (0.31 + k * 0.165) + H * 0.04; g.beginPath(); g.moveTo(W * 0.07, y); g.lineTo(W * 0.85, y - H * 0.006); g.stroke(); }
      g.fillStyle = C.red; g.font = font(900, H * 0.034); g.fillText('“zero sugar”, not low', W * 0.4, H * 0.66); g.fillText('invented offer: remove', W * 0.4, H * 0.83);
    });
    const markMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 3.3), new THREE.MeshBasicMaterial({ map: marks.tex, transparent: true, depthWrite: false, toneMapped: false, opacity: 0 }));
    markMesh.position.z = 0.06; page.add(markMesh);
    const beats = [0, 1, 2, 3].map((k) => { const b = new THREE.Mesh(new RoundedBoxGeometry([0.6, 1.0, 1.0, 0.4][k] * 1.3, 0.22, 0.4, 3, 0.06), glass(k === 3 ? '#ffd0d3' : '#ffffff', 0.25)); b.castShadow = true; scene.add(b); return b; });
    const pens = [agent(C.red, 'Mira', 'writes'), agent(C.butter, 'Ava', 'critiques')]; pens[0].position.copy(at(4, -1.0, 0, 1.4)); pens[1].position.copy(at(4, 3.9, 0, 1.0)); pens.forEach((p) => { p.scale.setScalar(0.85); scene.add(p); });
    updaters.push((u, t) => {
      const want = u > 4.03 ? 3 : 1; if (want !== ver) { ver = want; page.tex.redraw(); }
      (markMesh.material as THREE.MeshBasicMaterial).opacity = seg(u, 3.55, 3.9) * (1 - seg(u, 3.98, 4.03));
      page.position.y = 1.85 + Math.sin(t * 1.1) * 0.04; page.visible = u > 3.1 && u < 5.4;
      let x = -0.9; beats.forEach((b, k) => { const w = [0.6, 1.0, 1.0, 0.4][k] * 1.3; const a = easeOut(seg(u, 3.45 + k * 0.08, 3.75 + k * 0.08)); b.position.copy(at(4, x + w / 2, 0.11, 1.2)); b.rotation.y = YAW[4]; b.scale.set(1, 1, Math.max(0.01, a)); x += w + 0.06; b.visible = u > 3.2 && u < 5.4; });
      pens[0].rotation.y = YAW[4] + 0.6; pens[1].rotation.y = YAW[4] - 0.6; pens.forEach((p, k) => { p.body.position.y = Math.sin(t * 1.6 + k) * 0.05; p.visible = u > 3.1 && u < 5.4; });
    });
  }

  /* 5. your call: a red button and a glass gate; nothing goes through until it is pressed */
  {
    const ask = card(2.6, 1.0, (g, W, H) => {
      g.fillStyle = C.ink; g.font = font(900, H * 0.2); g.fillText('Approve production?', W * 0.07, H * 0.36);
      g.fillStyle = 'rgba(16,13,12,.62)'; g.font = font(600, H * 0.14); g.fillText('≈ 16 credits · $0.04 voice-over', W * 0.07, H * 0.6);
      let x = W * 0.07; x += pill(g, x, H * 0.7, 'Yes, make it', C.red, '#fff', H * 0.11) + H * 0.08; pill(g, x, H * 0.7, 'Not yet', 'rgba(16,13,12,.08)', C.ink, H * 0.11);
    });
    ask.position.copy(at(5, -2.0, 2.15, 1.5)); ask.rotation.y = YAW[5] + 0.12; scene.add(ask);
    const doors = [-1, 1].map((sgn) => { const d = new THREE.Mesh(new RoundedBoxGeometry(1.5, 3.3, 0.12, 4, 0.08), glass('#ffffff', 0.4)); d.castShadow = true; scene.add(d); return { d, sgn }; });
    const frame = new THREE.Mesh(new RoundedBoxGeometry(3.5, 0.16, 0.3, 3, 0.06), solid(C.ink, 0.4)); frame.position.copy(at(5, -0.2, 3.5, -0.8)); faceCam(frame, 5); frame.castShadow = true; scene.add(frame);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.85, 0.5, 48), solid(C.ink, 0.35)); base.position.copy(at(5, -2.0, 0.25, 1.9)); base.castShadow = true; scene.add(base);
    const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 0.26, 48), new THREE.MeshStandardMaterial({ color: C.red, roughness: 0.25, emissive: C.red, emissiveIntensity: 0.15 })); btn.castShadow = true; scene.add(btn);
    updaters.push((u, t) => {
      const press = seg(u, 4.6, 4.78) * (1 - seg(u, 4.84, 4.98)); const open = easeInOut(seg(u, 4.8, 5.06));
      btn.position.copy(base.position); btn.position.y = 0.6 - press * 0.12; (btn.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.15 + open * 0.5;
      doors.forEach(({ d, sgn }) => { d.position.copy(at(5, -0.2 + sgn * (0.77 + open * 1.2), 1.67, -0.8)); faceCam(d, 5); });
      ask.position.y = 2.15 + Math.sin(t * 1.1) * 0.04; ask.visible = u > 4 && u < 6.4;
    });
  }

  /* 6. filmed: Leo renders four clips, one after another, and records the voice */
  const loader = new THREE.TextureLoader(); const base = new URL('./assets/demo/', document.baseURI).href;
  const shotTex = [1, 2, 3, 4].map((k) => { const tx = loader.load(`${base}shot-${k}.webp`); tx.colorSpace = THREE.SRGBColorSpace; return tx; });
  {
    const clips = shotTex.map((tx, k) => {
      const g = new THREE.Group(); const fw = 1.06; const fh = 1.88;
      const frame = new THREE.Mesh(new RoundedBoxGeometry(fw + 0.14, fh + 0.14, 0.08, 4, 0.08), glass('#ffffff', 0.3)); frame.castShadow = true; g.add(frame);
      const pic = new THREE.Mesh(new THREE.PlaneGeometry(fw, fh), new THREE.MeshBasicMaterial({ map: tx, toneMapped: false })); pic.position.z = 0.045; g.add(pic);
      const veil = new THREE.Mesh(new THREE.PlaneGeometry(fw, fh), new THREE.MeshBasicMaterial({ color: '#efe4dd', toneMapped: false })); veil.position.z = 0.05; g.add(veil);
      const scan = new THREE.Mesh(new THREE.PlaneGeometry(fw, 0.05), new THREE.MeshBasicMaterial({ color: C.red, toneMapped: false })); scan.position.z = 0.055; g.add(scan);
      const tag = canvasTex(1.06, 0.26, (c, W, H) => { c.fillStyle = C.ink; c.font = font(900, H * 0.55); c.fillText(`clip-${k + 1}`, 4, H * 0.7); c.fillStyle = 'rgba(16,13,12,.55)'; c.font = font(600, H * 0.45); c.textAlign = 'right'; c.fillText('4 s', W - 4, H * 0.7); });
      const tg = new THREE.Mesh(new THREE.PlaneGeometry(1.06, 0.26), faceMat(tag.tex)); tg.position.set(0, -fh / 2 - 0.28, 0.02); g.add(tg);
      const x = 0.9 + (k - 1.5) * 1.42; g.position.copy(at(6, x, 1.35, -Math.abs(k - 1.5) * 0.35)); g.rotation.y = YAW[6] - (k - 1.5) * 0.12; scene.add(g);
      return { g, veil, scan, fh };
    });
    const wave = Array.from({ length: 44 }, (_, k) => { const b = new THREE.Mesh(new THREE.BoxGeometry(0.07, 1, 0.07), solid(k % 9 === 0 ? C.red : C.ink, 0.4)); scene.add(b); return { b, h: 0.12 + Math.abs(Math.sin(k * 1.7) * Math.cos(k * 0.43)) * 0.55 }; });
    const leo = agent(C.ink, 'Leo', 'production'); leo.position.copy(at(6, 3.7, 0, 1.9)); scene.add(leo);
    updaters.push((u, t) => {
      clips.forEach(({ g, veil, scan, fh }, k) => {
        const p = seg(u, 5.3 + k * 0.17, 5.55 + k * 0.17); veil.scale.y = Math.max(0.0001, 1 - p); veil.position.y = (fh * p) / 2; scan.visible = p > 0 && p < 1; scan.position.y = fh / 2 - fh * p;
        g.position.y = 1.35 + Math.sin(t * 1.2 + k) * 0.03; g.visible = u > 4.9 && u < 7.4;
      });
      const v = easeOut(seg(u, 5.65, 6.05));
      wave.forEach(({ b, h }, k) => { const hh = Math.max(0.01, h * v * (0.75 + 0.25 * Math.sin(t * 6 + k))); b.scale.y = hh; b.position.copy(at(6, -1.5 + k * 0.11, hh / 2, 1.9)); b.visible = u > 5 && u < 7.4; });
      leo.body.position.y = Math.sin(t * 1.6 + 3) * 0.05; leo.rotation.y = YAW[6] - 0.8;
    });
  }

  /* 7. cut: the clips fly into a phone; captions on, sound measured */
  {
    const phone = new THREE.Group(); const pw = 1.6; const ph = 3.2;
    const shell = new THREE.Mesh(new RoundedBoxGeometry(pw, ph, 0.16, 6, 0.2), solid(C.ink, 0.25)); shell.castShadow = true; phone.add(shell);
    const poster = loader.load(`${base}reel-poster.webp`); poster.colorSpace = THREE.SRGBColorSpace;
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(pw - 0.14, ph - 0.16), new THREE.MeshBasicMaterial({ map: poster, toneMapped: false })); screen.position.z = 0.085; phone.add(screen);
    const cap = canvasTex(pw - 0.14, ph - 0.16, (g, W, H) => {
      g.font = font(900, H * 0.04); const txt = 'Is it really just another soda?'; const tw = Math.min(W * 0.84, g.measureText(txt).width + W * 0.1);
      g.fillStyle = 'rgba(16,13,12,.72)'; g.beginPath(); g.roundRect((W - tw) / 2, H * 0.68, tw, H * 0.075, H * 0.02); g.fill(); g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText(txt, W / 2, H * 0.73); g.textAlign = 'left';
      g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(W * 0.06, H * 0.95, W * 0.88, H * 0.008); g.fillStyle = C.red; g.fillRect(W * 0.06, H * 0.95, W * 0.5, H * 0.008);
    });
    const capM = new THREE.Mesh(new THREE.PlaneGeometry(pw - 0.14, ph - 0.16), new THREE.MeshBasicMaterial({ map: cap.tex, transparent: true, depthWrite: false, toneMapped: false, opacity: 0 })); capM.position.z = 0.09; phone.add(capM);
    phone.position.copy(at(7, -0.5, 1.75, 0)); faceCam(phone, 7); scene.add(phone);
    const meter = card(2.0, 1.1, (g, W, H) => {
      g.fillStyle = 'rgba(16,13,12,.55)'; g.font = font(600, H * 0.11); g.fillText('SOUND', W * 0.08, H * 0.2);
      g.fillStyle = C.ink; g.font = font(900, H * 0.26); g.fillText('−14 LUFS', W * 0.08, H * 0.5);
      for (let k = 0; k < 18; k++) { g.fillStyle = k < 14 ? C.cobalt : k < 16 ? C.butter : 'rgba(16,13,12,.12)'; g.beginPath(); g.roundRect(W * 0.08 + k * W * 0.047, H * 0.64, W * 0.034, H * 0.12, 3); g.fill(); }
      g.fillStyle = 'rgba(16,13,12,.6)'; g.font = font(600, H * 0.1); g.fillText('captions on · cut to the words', W * 0.08, H * 0.92);
    });
    meter.position.copy(at(7, -2.9, 1.25, 0.6)); meter.rotation.y = YAW[7] + 0.35; scene.add(meter);
    const thumbs = shotTex.map((tx) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 1.1), new THREE.MeshBasicMaterial({ map: tx, toneMapped: false, transparent: true })); scene.add(m); return m; });
    updaters.push((u, t) => {
      const fly = seg(u, 6.25, 6.92); const into = phone.position.clone().addScaledVector(toCam(7), 0.12);
      thumbs.forEach((m, k) => {
        const kk = easeInOut(seg(fly, k * 0.14, k * 0.14 + 0.5)); const from = at(7, 3.2, 1.0 + k * 0.62, 0.4 - k * 0.2);
        m.position.lerpVectors(from, into, kk); m.position.y += Math.sin(kk * Math.PI) * 0.7; faceCam(m, 7); m.scale.setScalar(Math.max(0.001, 1 - kk * 0.85));
        (m.material as THREE.MeshBasicMaterial).opacity = 1 - seg(kk, 0.85, 1); m.visible = u > 6.0 && kk < 1;
      });
      (capM.material as THREE.MeshBasicMaterial).opacity = seg(u, 6.85, 7.0);
      const wob = 1 - seg(u, 7, 7.9);
      phone.position.y = 1.75 + Math.sin(t * 1.1) * 0.05 * wob; phone.rotation.y = YAW[7] + Math.sin(t * 0.6) * 0.06 * wob; phone.rotation.x = -0.05 * (1 - wob);
      meter.scale.setScalar(Math.max(0.001, easeOut(seg(u, 6.8, 7.02)))); meter.position.y = 1.4 + Math.sin(t * 1.3) * 0.04;
    });
  }

  /* camera: from station to station along a swooping curve, then up and back to show the whole thread */
  const camCurve = new THREE.CatmullRomCurve3(P.map((_, i) => camOf(i)), false, 'centripetal');
  const tgtCurve = new THREE.CatmullRomCurve3(P.map((_, i) => tgtOf(i)), false, 'centripetal');
  const centre = P.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / N);
  const tmpP = new THREE.Vector3(); const tmpT = new THREE.Vector3();
  world.cam = (u: number) => {
    if (camOf(0).y !== camCurve.points[0].y || Math.abs(camOf(0).z - camCurve.points[0].z) > 1e-6) { camCurve.points = P.map((_, i) => camOf(i)); tgtCurve.points = P.map((_, i) => tgtOf(i)); }
    const k = clamp(u, 0, N - 1) / (N - 1); camCurve.getPoint(k, tmpP); tgtCurve.getPoint(k, tmpT);
    const f = u - Math.floor(u); const swoop = u < N - 1 ? Math.sin(clamp(f / 0.92) * Math.PI) : 0; tmpP.y += swoop * 1.1; tmpP.addScaledVector(new THREE.Vector3(0, 0, 1), swoop * 1.4);
    const o = easeInOut(seg(u, N - 1.05, N)); // the overview
    if (o > 0) {
      const far = phoneView() ? 1.6 : 1;
      const top = new THREE.Vector3(P[0].x - 12 * far, 10 * far, P[0].z + 15 * far); const look = new THREE.Vector3(centre.x + 6, 0.5, centre.z - 3);
      tmpP.lerp(top, o); tmpT.lerp(look, o);
      (scene.fog as THREE.Fog).near = lerp(18, 30, o); (scene.fog as THREE.Fog).far = lerp(52, 130, o); for (const h of halos) (h.material as THREE.MeshBasicMaterial).opacity = 1 - o * 0.8;
    } else { (scene.fog as THREE.Fog).near = 18; (scene.fog as THREE.Fog).far = 52; for (const h of halos) (h.material as THREE.MeshBasicMaterial).opacity = 1; }
    camera.position.copy(tmpP); camera.lookAt(tmpT);
    sun.position.set(tmpT.x + 8, 16, tmpT.z + 10); sun.target.position.copy(tmpT); const sc = lerp(12, 40, o);
    if (sun.shadow.camera.right !== sc) Object.assign(sun.shadow.camera, { left: -sc, right: sc, top: sc, bottom: -sc }), sun.shadow.camera.updateProjectionMatrix();
  };

  const prevBall = new THREE.Vector3(); const pos = new THREE.Vector3(); const axis = new THREE.Vector3(); const q = new THREE.Quaternion(); const up = new THREE.Vector3(0, 1, 0);
  world.update = (u: number, t: number) => {
    const bt = ballT(u); curve.getPoint(bt, pos); pos.y = R;
    const dp = pos.clone().sub(prevBall); const dist = dp.length();
    if (dist > 1e-5 && dist < 5) { axis.crossVectors(up, dp).normalize(); q.setFromAxisAngle(axis, dist / R); ball.quaternion.premultiply(q); }
    prevBall.copy(pos); ball.position.copy(pos);
    tube.geometry.setDrawRange(0, Math.floor(bt * SEGS) * RAD * 6);
    for (const f of updaters) f(u, t);
  };
}

/* ───────── sizing and the loop ───────── */
function size() {
  const w = stage.clientWidth; const h = stage.clientHeight;
  if (renderer) { renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5)); renderer.setSize(w, h, false); }
  camera.aspect = w / h; camera.fov = camera.aspect < 0.9 ? 52 : 38; camera.updateProjectionMatrix();
  layoutThread();
}
addEventListener('resize', size); addEventListener('load', layoutThread); document.fonts?.ready.then(() => { layoutThread(); for (const r of redraws) r(); });
document.fonts?.load(`900 40px ${FONT}`).then(() => { for (const r of redraws) r(); }).catch(() => undefined);
size();

let s = Math.max(0, scrollY / innerHeight); let last = performance.now(); let lastDrawn = -1; let visible = true;
document.addEventListener('visibilitychange', () => { visible = !document.hidden; });
function frame(now: number) {
  requestAnimationFrame(frame);
  if (!visible) return;
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  const goal = scrollY / innerHeight;
  if (reduced) s = goal; else { s += (goal - s) * (1 - Math.exp(-dt / 0.1)); if (Math.abs(goal - s) < 0.0003) s = goal; }
  typeAt(s); chromeAt(s); threadAt();
  if (!renderer || s > FILM_END + 1.1) return; // past the film: nothing to draw
  const u = reduced ? Math.min(8, stopAt(s) + 0.08) : JOURNEY(s); const t = reduced ? 0 : now / 1000;
  if (reduced && u === lastDrawn) return; lastDrawn = u;
  world.cam(u); world.update(u, t); renderer.render(scene, camera);
}
requestAnimationFrame(frame);
