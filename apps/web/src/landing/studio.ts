/**
 * The landing page's team, drawn live from the same Rocketbox bodies the app's office uses (see office/cast.ts).
 * Built by Vite as a fixed entry, `site/studio.js`, and loaded by public/site/index.html.
 *
 * The page tells it who to show through `#studioLayer[data-focus]` ("overview", "mira", "noah", "ava", "leo") and
 * whether it is on screen through the `.off` class. Nothing here pretends to be agent activity: a teammate who comes
 * into focus turns to you, waves, makes one gesture of their trade and goes back to standing. The page says so.
 * Everyone faces the visitor: bodies turn to the camera, heads and eyes find it (face.ts), and they smile and blink.
 */
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { PEOPLE } from '../office/cast';
import { rigFace, poseFace, type Face } from './face';

type Id = 'mira' | 'noah' | 'ava' | 'leo';
const ORDER: Id[] = ['mira', 'noah', 'ava', 'leo'];
/** Where each stands (metres), the way they first face, the colour of the line at their feet, and the gesture that follows their wave. */
const SPOT: Record<Id, { x: number; z: number; yaw: number; ring: string; trade: string }> = {
  mira: { x: -1.5, z: 0.36, yaw: 0.38, ring: '--apricot', trade: 'gestic_presentation_right_01' },
  noah: { x: -0.5, z: -0.24, yaw: 0.14, ring: '--sky', trade: 'gestic_listen_neutral_01' },
  ava: { x: 0.5, z: -0.24, yaw: -0.14, ring: '--mint', trade: 'gestic_listen_neutral_01' },
  leo: { x: 1.5, z: 0.36, yaw: -0.38, ring: '--sun', trade: 'gestic_presentation_right_01' },
};

const here = import.meta.url.replace(/[^/]*$/, '');
const bodyUrl = (file: string) => `${here}../assets/models/people/${file}.glb`;
const clipsUrl = (g: 'f' | 'm') => `${here}assets/studio/greet_${g}.glb`;

const layer = document.getElementById('studioLayer');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

function webgl() { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; } }

interface Person {
  id: Id; root: THREE.Group; yaw: THREE.Group; mixer: THREE.AnimationMixer; actions: Map<string, THREE.AnimationAction>;
  face: Face; current?: THREE.AnimationAction; turn: number; look: THREE.Vector2; queue: string[];
  /** 1 = present, 0 = stepped out of the shot while someone else has the stage */
  fade: number; mats: { m: THREE.Material; o: number; t: boolean }[]; meshes: THREE.Mesh[];
}

async function start(host: HTMLElement) {
  const css = getComputedStyle(document.documentElement);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const canvas = renderer.domElement; canvas.className = 'stage'; canvas.setAttribute('aria-hidden', 'true');

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer); scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture; pmrem.dispose();
  scene.add(new THREE.HemisphereLight('#fffaf0', '#d9cdb8', 0.55));
  const key = new THREE.DirectionalLight('#fff1dc', 2.1); key.position.set(-2.2, 8.5, 5.2); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 6; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02;
  Object.assign(key.shadow.camera, { left: -3.2, right: 3.2, top: 3.2, bottom: -1.2, near: 1, far: 16 }); key.shadow.camera.updateProjectionMatrix();
  scene.add(key);
  const rim = new THREE.DirectionalLight('#dff1f8', 0.9); rim.position.set(3.5, 3.2, -4); scene.add(rim);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(24, 24), new THREE.ShadowMaterial({ opacity: 0.14 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);

  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 60);

  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
  const load = (u: string) => new Promise<GLTF>((ok, no) => loader.load(u, ok, undefined, no));
  const clipLib: Record<'f' | 'm', Promise<GLTF>> = { f: load(clipsUrl('f')), m: load(clipsUrl('m')) };

  const people: Person[] = await Promise.all(ORDER.map(async (id) => {
    const cast = PEOPLE[id]; const [body, lib] = await Promise.all([load(bodyUrl(cast.file)), clipLib[cast.gender]]);
    const model = cloneSkinned(body.scene) as THREE.Group;
    const mats: Person['mats'] = []; const meshes: THREE.Mesh[] = [];
    model.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; meshes.push(m); for (const x of ([] as THREE.Material[]).concat(m.material)) mats.push({ m: x, o: x.opacity, t: x.transparent }); m.castShadow = true; m.frustumCulled = false; const mat = m.material as THREE.MeshStandardMaterial; if (mat && 'envMapIntensity' in mat) mat.envMapIntensity = 0.75; if (mat?.map) mat.map.anisotropy = 8; });
    const face = rigFace(model);
    const s = SPOT[id]; const root = new THREE.Group(); const yaw = new THREE.Group(); root.position.set(s.x, 0, s.z); yaw.rotation.y = s.yaw; yaw.add(model); root.add(yaw);
    // a hairline at their feet in their colour: the same mark the page uses beside their name
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.415, 72), new THREE.MeshBasicMaterial({ color: css.getPropertyValue(s.ring).trim() || '#74c7e6', transparent: true, opacity: 0.95, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.004; root.add(ring); mats.push({ m: ring.material, o: 0.95, t: true });
    scene.add(root);
    const mixer = new THREE.AnimationMixer(model); const actions = new Map<string, THREE.AnimationAction>();
    // the root-motion helper track has no bone in these bodies; drop it rather than let three warn about it
    for (const c of lib.animations) { c.tracks = c.tracks.filter((t) => !t.name.startsWith('MotionExtractionHelper')); actions.set(c.name, mixer.clipAction(c, model)); }
    const p: Person = { id, root, yaw, mixer, actions, face, turn: s.yaw, look: new THREE.Vector2(), queue: [], fade: 1, mats, meshes };
    const idle = actions.get('idle_neutral_01')!; idle.play(); idle.time = (ORDER.indexOf(id) * 1.37) % idle.getClip().duration; p.current = idle;
    mixer.addEventListener('finished', () => next(p));
    return p;
  }));

  /** Cross-fade to a clip; one-shots end in `finished` and the queue decides what comes after. */
  function to(p: Person, name: string, once: boolean) {
    const a = p.actions.get(name); if (!a || a === p.current) return;
    a.reset(); a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity); a.clampWhenFinished = once; a.setEffectiveWeight(1).fadeIn(0.45).play();
    p.current?.fadeOut(0.45); p.current = a;
  }
  function next(p: Person) { const n = p.queue.shift(); to(p, n ?? 'idle_neutral_01', !!n); }

  // ── framing ──
  const view = { pos: new THREE.Vector3(), target: new THREE.Vector3() }; const want = { pos: new THREE.Vector3(), target: new THREE.Vector3() };
  let focus: Id | 'overview' = 'overview';
  function frame(id: Id | 'overview') {
    const narrow = host.clientWidth / Math.max(1, host.clientHeight) < 1.15;
    if (id === 'overview') { want.target.set(0, 0.92, 0); want.pos.set(0.3, 1.95, narrow ? 10.6 : 7.0); return; }
    // waist up, a little from their open side, close enough that the neighbours fall out of frame
    const s = SPOT[id]; want.target.set(s.x, 1.36, s.z); want.pos.set(s.x * 1.08 + 0.12, 1.58, s.z + (narrow ? 2.75 : 2.45));
  }
  function setFocus(id: Id | 'overview', jump = false) {
    if (id === focus && !jump) return; focus = id; frame(id);
    if (jump || reduced) { view.pos.copy(want.pos); view.target.copy(want.target); }
    for (const p of people) {
      // whoever steps forward smiles properly while they say hello, then settles into a softer smile
      p.face.smileGoal = p.id === id ? 1 : 0.6;
      if (p.id === id) setTimeout(() => { if (focus === p.id) p.face.smileGoal = 0.78; }, 3200);
      if (p.id === id && !reduced) { p.queue = [SPOT[p.id].trade]; to(p, 'wave_01', true); }
      else if (p.id !== id && p.current !== p.actions.get('idle_neutral_01')) { p.queue = []; to(p, 'idle_neutral_01', false); }
    }
    kick();
  }

  // ── pointer: the person in focus follows it with their head, a little ──
  const pointer = new THREE.Vector2();
  addEventListener('pointermove', (e) => { pointer.set((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1); kick(); }, { passive: true });

  function resize() {
    const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); frame(focus); if (reduced) { view.pos.copy(want.pos); view.target.copy(want.target); } kick();
  }
  new ResizeObserver(resize).observe(host);

  // ── loop: runs only while the layer is on screen and the tab is visible; reduced motion renders single frames ──
  const clock = new THREE.Clock(); let raf = 0;
  const live = () => !document.hidden && !host.classList.contains('off');
  const tmp = new THREE.Vector3(); const gaze = new THREE.Vector3(); const right = new THREE.Vector3(); const camUp = new THREE.Vector3();
  function tick() {
    raf = 0; const dt = Math.min(clock.getDelta(), 0.05);
    const k = reduced ? 1 : 1 - Math.exp(-dt * 2.6);
    view.pos.lerp(want.pos, k); view.target.lerp(want.target, k); camera.position.copy(view.pos); camera.lookAt(view.target); camera.updateMatrixWorld();
    let fading = false;
    for (const p of people) {
      const show = focus === 'overview' || p.id === focus ? 1 : 0;
      if (p.fade !== show) { p.fade = reduced ? show : THREE.MathUtils.clamp(p.fade + Math.sign(show - p.fade) * dt * 2.4, 0, 1); fadeTo(p); fading = true; }
      if (!p.root.visible) continue;
      p.mixer.update(reduced ? 0 : dt);
      // everyone faces the visitor: the body turns to the camera, the head and eyes find it
      tmp.copy(camera.position).sub(p.root.position);
      const goal = Math.atan2(tmp.x, tmp.z); let d = goal - p.turn; d = Math.atan2(Math.sin(d), Math.cos(d));
      p.turn += d * (reduced ? 1 : Math.min(1, dt * 3)); p.yaw.rotation.y = p.turn;
      // the one in focus glances a little toward the pointer, never far from your eyes
      const lx = p.id === focus ? pointer.x * 0.22 : 0, ly = p.id === focus ? -pointer.y * 0.12 : 0;
      p.look.x += (lx - p.look.x) * (reduced ? 1 : Math.min(1, dt * 4)); p.look.y += (ly - p.look.y) * (reduced ? 1 : Math.min(1, dt * 4));
      right.setFromMatrixColumn(camera.matrixWorld, 0); camUp.setFromMatrixColumn(camera.matrixWorld, 1);
      gaze.copy(camera.position).addScaledVector(right, p.look.x).addScaledVector(camUp, p.look.y);
      p.root.updateMatrixWorld(true);
      poseFace(p.face, gaze, p.id === focus ? 1 : 0.85, reduced ? 0 : dt);
    }
    renderer.render(scene, camera);
    const settling = fading || view.pos.distanceToSquared(want.pos) > 1e-5;
    if (live() && !reduced) raf = requestAnimationFrame(tick); else if (live() && settling) raf = requestAnimationFrame(tick);
  }
  /** Opacity follows `fade`; fully faded people stop drawing (and stop casting shadows) altogether. */
  function fadeTo(p: Person) {
    const f = p.fade * p.fade * (3 - 2 * p.fade); p.root.visible = f > 0.001;
    for (const { m, o, t } of p.mats) { const tr = t || f < 1; if (m.transparent !== tr) { m.transparent = tr; m.needsUpdate = true; } m.opacity = o * f; }
    for (const m of p.meshes) m.castShadow = f > 0.5;
  }
  function kick() { if (!raf && live()) { clock.getDelta(); raf = requestAnimationFrame(tick); } }
  document.addEventListener('visibilitychange', kick);

  const read = () => (host.dataset.focus as Id | 'overview' | undefined) ?? 'overview';
  new MutationObserver(() => { setFocus(read()); kick(); }).observe(host, { attributes: true, attributeFilter: ['class', 'data-focus'] });

  host.prepend(canvas); resize(); focus = read(); setFocus(focus, true); renderer.compile(scene, camera); tick();
  requestAnimationFrame(() => host.classList.add('ready'));
}

if (layer && webgl()) start(layer).catch((e) => { console.warn('Studio: staying with the portraits', e); });
