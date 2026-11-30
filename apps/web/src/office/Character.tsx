import { Suspense, useEffect, useMemo, useRef } from 'react';
import { Html, useGLTF } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { AgentDto, AgentStatus } from '@foundry/shared';
import { resolveLocation } from '@foundry/shared';
import { useStore } from '../store';
import { findPath } from './path';
import { STATUS_META } from './status';
import { Icon, badgeFor } from './icons';
import { SC, characterUrl } from './models';

const CHAR_K = 1.4;
const DEBUG = typeof window !== 'undefined' && /[?&]debug/.test(window.location.search);
type Plan = { clip: string; ts: number; layer: Layer };
type Layer = 'none' | 'type' | 'read' | 'think' | 'talk' | 'listen' | 'wave' | 'celebrate' | 'present' | 'slump';
/** Backend status (+ whether the character is walking / seated) → base animation clip and procedural arm/head layer. Nothing is random: no status, no extra motion. */
function planFor(status: AgentStatus, moving: boolean, run: boolean, sit: boolean, paused: boolean): Plan {
  if (moving) return { clip: run ? 'sprint' : 'walk', ts: run ? 1.0 : 1.0, layer: 'none' };
  if (paused || status === 'paused') return { clip: sit ? 'sit' : 'idle', ts: 0.12, layer: 'slump' };
  const base = sit ? 'sit' : 'idle';
  switch (status) {
    case 'working': return { clip: base, ts: 1, layer: 'type' };
    case 'reading': return { clip: base, ts: 1, layer: 'read' };
    case 'thinking': return { clip: base, ts: 1, layer: 'think' };
    case 'talking': case 'collaborating': return { clip: sit ? 'sit' : 'interact-right', ts: 0.9, layer: 'talk' };
    case 'listening': return { clip: base, ts: 1, layer: 'listen' };
    case 'presenting': return { clip: 'interact-left', ts: 0.8, layer: 'present' };
    case 'waiting_approval': return { clip: base, ts: 1, layer: 'wave' };
    case 'blocked': return { clip: 'emote-no', ts: 0.8, layer: 'none' };
    case 'error': return { clip: 'emote-no', ts: 1.5, layer: 'slump' };
    case 'celebrating': return { clip: 'jump', ts: 1.0, layer: 'celebrate' };
    default: return { clip: base, ts: 1, layer: 'none' };
  }
}
type Pose = { alx: number; aly: number; alz: number; arx: number; ary: number; arz: number; hx: number; hy: number; hz: number; tx: number };
const ZERO: Pose = { alx: 0, aly: 0, alz: 0, arx: 0, ary: 0, arz: 0, hx: 0, hy: 0, hz: 0, tx: 0 };
/** Additive pose targets on top of the clip, in bone-local radians. */
function layerTarget(layer: Layer, t: number): Pose {
  const o = (f: number, a: number, ph = 0) => Math.sin(t * f + ph) * a;
  switch (layer) {
    case 'type': return { ...ZERO, alx: -1.0 + o(15, 0.1), alz: 0.15, arx: -1.0 + o(15, 0.1, 2.2), arz: -0.15, hx: 0.18, tx: 0.06 };
    case 'read': return { ...ZERO, alx: -0.8, alz: 0.15, arx: -0.8, arz: -0.15, hx: 0.28 + o(0.8, 0.05), hy: o(0.6, 0.18) };
    case 'think': return { ...ZERO, alx: -0.7, arx: -1.9, arz: 0.5, hx: -0.05, hz: o(0.9, 0.12), hy: o(0.5, 0.3) };
    case 'talk': return { ...ZERO, alx: -0.5 + o(2.2, 0.25), arx: -0.8 + o(2.7, 0.35, 1), hx: o(3, 0.06), hy: o(1.2, 0.22) };
    case 'listen': return { ...ZERO, alx: -0.5, arx: -0.5, hx: 0.08 + Math.max(0, o(1.6, 0.14)), hz: 0.12 };
    case 'wave': return { ...ZERO, alx: -0.6, arx: -2.7, arz: -0.25 + o(7, 0.35), hy: o(1.4, 0.16) };
    case 'present': return { ...ZERO, hy: o(0.9, 0.2) };
    case 'celebrate': return { ...ZERO, alx: -2.9 + o(11, 0.2), arx: -2.9 - o(11, 0.2), alz: 0.4, arz: -0.4, hx: -0.15 };
    case 'slump': return { ...ZERO, hx: 0.5, tx: 0.2, alx: -0.2, arx: -0.2 };
    default: return ZERO;
  }
}
const _q = new THREE.Quaternion(); const _e = new THREE.Euler();
const addRot = (b: THREE.Object3D | undefined, x: number, y: number, z: number) => { if (!b) return; _e.set(x, y, z); _q.setFromEuler(_e); b.quaternion.multiply(_q); };

/** Registry used to keep label cards from overlapping each other on screen. */
const labels = new Map<string, { el: HTMLElement | null; anchor: THREE.Vector3 }>();
export function LabelLayout() {
  const { camera, size } = useThree(); const v = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    const items: { id: string; el: HTMLElement; x: number; y: number; w: number; h: number }[] = [];
    labels.forEach((l, id) => { if (!l.el) return; v.copy(l.anchor).project(camera); const w = l.el.offsetWidth || 200; const h = l.el.offsetHeight || 60; items.push({ id, el: l.el, x: (v.x * 0.5 + 0.5) * size.width, y: (-v.y * 0.5 + 0.5) * size.height, w, h }); });
    // Nearest-first greedy placement: try in place, then beside, then above — keeps every label close to its own character.
    items.sort((a, b) => b.y - a.y); const placed: { l: number; r: number; t: number; b: number }[] = [];
    for (const it of items) {
      const cands = [[0, 0], [it.w * 0.62, 0], [-it.w * 0.62, 0], [0, -it.h - 4], [it.w * 0.62, -it.h - 4], [-it.w * 0.62, -it.h - 4], [0, -2 * it.h - 8]];
      let best = cands[0];
      for (const [dx, dy] of cands) { const l = it.x - it.w / 2 + dx; const r = l + it.w; const t = it.y - it.h + dy; const bt = it.y + dy; if (!placed.some((p) => l < p.r && r > p.l && t < p.b && bt > p.t)) { best = [dx, dy]; break; } }
      const l = it.x - it.w / 2 + best[0]; placed.push({ l, r: l + it.w, t: it.y - it.h + best[1], b: it.y + best[1] });
      it.el.style.setProperty('--dx', `${best[0]}px`); it.el.style.setProperty('--dy', `${best[1]}px`);
    }
  });
  return null;
}

function CharacterBody({ agent }: { agent: AgentDto }) {
  const url = characterUrl(agent.id, agent.deskSlot);
  const gltf = useGLTF(url) as unknown as { scene: THREE.Group; animations: THREE.AnimationClip[] };
  const model = useMemo(() => { const m = cloneSkinned(gltf.scene) as THREE.Group; m.traverse((o) => { const s = o as THREE.Mesh; if (s.isMesh) { s.castShadow = true; s.receiveShadow = true; s.frustumCulled = false; const mat = s.material as THREE.MeshStandardMaterial; if (mat && 'envMapIntensity' in mat) mat.envMapIntensity = 0.8; } }); return m; }, [gltf.scene]);
  const mixer = useMemo(() => new THREE.AnimationMixer(model), [model]);
  const actions = useMemo(() => { const m = new Map<string, THREE.AnimationAction>(); for (const c of gltf.animations) m.set(c.name, mixer.clipAction(c, model)); return m; }, [gltf.animations, mixer, model]);
  const bones = useMemo(() => ({ armL: model.getObjectByName('arm-left'), armR: model.getObjectByName('arm-right'), head: model.getObjectByName('head'), torso: model.getObjectByName('torso') }), [model]);
  // Rest pose of the layered bones: clips that don't animate a bone leave it untouched, so we restore it each frame before adding the layer (otherwise the additive rotation accumulates).
  const rest = useMemo(() => Object.values(bones).filter(Boolean).map((b) => [b!, b!.quaternion.clone()] as const), [bones]);
  const refs = { root: useRef<THREE.Group>(null!), yaw: useRef<THREE.Group>(null!), ring: useRef<THREE.Mesh>(null!) };
  const labelEl = useRef<HTMLDivElement | null>(null); const anchor = useMemo(() => new THREE.Vector3(), []);
  const initial = useStore.getState().presence[agent.id]?.location ?? `desk:${agent.deskSlot}`;
  const s = useRef({ seat: 0, x: 0, z: 0, yaw: 0, path: [] as { x: number; z: number }[], target: '', spot: resolveLocation(initial), run: false, t0: Math.random() * 100, clip: '', pose: { ...ZERO } as Pose, fade: 0 });
  useEffect(() => { const sp = resolveLocation(initial); s.current.x = sp.x; s.current.z = sp.z; s.current.yaw = sp.facing; s.current.target = initial; s.current.spot = sp; }, [initial]);
  useEffect(() => { labels.set(agent.id, { el: null, anchor }); return () => { labels.delete(agent.id); mixer.stopAllAction(); }; }, [agent.id, anchor, mixer]);

  useFrame((state, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05); const c = s.current; const P = useStore.getState().presence[agent.id]; if (!P) return;
    if (P.location !== c.target) { c.target = P.location; c.spot = resolveLocation(P.location); c.path = findPath({ x: c.x, z: c.z }, { x: c.spot.x, z: c.spot.z }); c.run = P.pace === 'run'; }
    let moving = false;
    if (c.path.length) {
      const w = c.path[0]; const dx = w.x - c.x; const dz = w.z - c.z; const d = Math.hypot(dx, dz); const step = (c.run ? 4.6 : 2.2) * dt;
      if (d <= step) { c.x = w.x; c.z = w.z; c.path.shift(); } else { c.x += (dx / d) * step; c.z += (dz / d) * step; }
      if (d > 0.01) { let diff = Math.atan2(dx, dz) - c.yaw; diff = Math.atan2(Math.sin(diff), Math.cos(diff)); c.yaw += diff * Math.min(1, dt * 10); }
      moving = c.path.length > 0;
    } else { let diff = c.spot.facing - c.yaw; diff = Math.atan2(Math.sin(diff), Math.cos(diff)); c.yaw += diff * Math.min(1, dt * 6); }
    const sit = !moving && c.spot.sit && !P.location.startsWith('near:');
    const t = state.clock.elapsedTime + c.t0;
    // base clip with cross-fade blending
    const plan = planFor(P.status, moving, c.run, sit, P.paused); const next = actions.get(plan.clip) ?? actions.get('idle');
    if (next && c.clip !== plan.clip) { const prev = actions.get(c.clip); next.reset().setEffectiveTimeScale(plan.ts).setEffectiveWeight(1).fadeIn(0.28).play(); if (prev && prev !== next) prev.fadeOut(0.28); c.clip = plan.clip; }
    else if (next) next.setEffectiveTimeScale(plan.ts);
    for (const [b, q] of rest) b.quaternion.copy(q);
    mixer.update(dt);
    // procedural layer, smoothed, applied on top of the sampled clip
    const dbg = DEBUG ? (window as unknown as { __layer?: Pose }).__layer : undefined; const tgt = dbg ?? layerTarget(plan.layer, t); const k = 1 - Math.exp(-dt * 8); const p = c.pose as unknown as Record<string, number>; for (const key of Object.keys(ZERO)) p[key] += ((tgt as unknown as Record<string, number>)[key] - p[key]) * k;
    addRot(bones.armL, c.pose.alx, c.pose.aly, c.pose.alz); addRot(bones.armR, c.pose.arx, c.pose.ary, c.pose.arz); addRot(bones.head, c.pose.hx, c.pose.hy, c.pose.hz); addRot(bones.torso, c.pose.tx, 0, 0);
    if (DEBUG) { const w = ((window as unknown as { __pos?: Record<string, unknown> }).__pos ??= {}); w[agent.id] = [+c.x.toFixed(2), +c.z.toFixed(2), c.clip, +c.yaw.toFixed(2)]; }
    refs.root.current.position.set(c.x, 0, c.z); refs.yaw.current.rotation.y = c.yaw + (sit ? 0.3 : 0); c.seat += ((sit ? 0.26 : 0) - c.seat) * Math.min(1, dt * 10); refs.yaw.current.position.y = c.seat * SC * CHAR_K;
    anchor.set(c.x, 2.9, c.z);
    const sel = useStore.getState().selectedAgent === agent.id; refs.ring.current.visible = sel; if (sel) { (refs.ring.current.material as THREE.MeshBasicMaterial).color.set(STATUS_META[P.status].color); refs.ring.current.scale.setScalar(1 + Math.sin(t * 4) * 0.04); }
    const camDist = state.camera.position.distanceTo(refs.root.current.position); labelEl.current?.style.setProperty('--ls', String(Math.max(0.8, Math.min(1.15, 34 / camDist))));
    const reg = labels.get(agent.id); if (reg) { reg.el = labelEl.current; reg.anchor = anchor; }
  });
  const select = (e: { stopPropagation(): void }) => { e.stopPropagation(); useStore.getState().selectAgent(agent.id, false); };
  return (
    <group ref={refs.root}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]} scale={[1, 0.8, 1]}><circleGeometry args={[0.62, 24]} /><meshBasicMaterial color="#0b1424" transparent opacity={0.28} depthWrite={false} /></mesh>
      <mesh ref={refs.ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]} visible={false}><ringGeometry args={[0.72, 0.84, 32]} /><meshBasicMaterial color="#fff" transparent opacity={0.9} toneMapped={false} depthWrite={false} /></mesh>
      <group ref={refs.yaw} scale={SC * CHAR_K} position={[0, 0, 0]} onClick={select} onPointerOver={() => (document.body.style.cursor = 'pointer')} onPointerOut={() => (document.body.style.cursor = '')}><primitive object={model} /></group>
      <Label agent={agent} elRef={labelEl} />
    </group>
  );
}
export function Character({ agent }: { agent: AgentDto }) { return <Suspense fallback={null}><CharacterBody agent={agent} /></Suspense>; }

/** Name card (portrait · name · role), live caption from backend presence, speech bubble for agent-to-agent messages, and a status glyph. */
function Label({ agent, elRef }: { agent: AgentDto; elRef: React.MutableRefObject<HTMLDivElement | null> }) {
  const p = useStore((st) => st.presence[agent.id]); const bubble = useStore((st) => st.bubbles[agent.id]); const selected = useStore((st) => st.selectedAgent === agent.id);
  const approvals = useStore((st) => st.approvals.filter((a) => a.agentId === agent.id).length);
  const show = useStore((st) => st.showLabels && st.tab === 'office'); const agentsById = useStore((st) => st.agents);
  const chipRef = useRef<HTMLButtonElement>(null);
  // drei's <Html> lives inside the r3f root, so a native click would bubble to Canvas.onPointerMissed and deselect. Handle it natively and stop it there.
  useEffect(() => { const el = chipRef.current; if (!el) return; const stop = (e: Event) => e.stopPropagation(); const click = (e: Event) => { e.stopPropagation(); useStore.getState().selectAgent(agent.id, false); }; el.addEventListener('click', click); el.addEventListener('pointerdown', stop); el.addEventListener('pointerup', stop); return () => { el.removeEventListener('click', click); el.removeEventListener('pointerdown', stop); el.removeEventListener('pointerup', stop); }; });
  const now = useNow(bubble ? 400 : 0); const meta = STATUS_META[p?.status ?? 'idle'];
  if (!show || !p) return null;
  const fresh = bubble && now - bubble.ts < 7000 ? bubble : null;
  const toName = fresh ? (fresh.to === 'user' ? 'Owner' : agentsById[fresh.to]?.name ?? fresh.to) : '';
  const b = badgeFor(agent); const B = Icon[b.icon];
  return (
    <Html position={[0, 2.75, 0]} center zIndexRange={[20, 0]} style={{ pointerEvents: 'none' }}>
      <div ref={elRef} className={`agent-label${selected ? ' selected' : ''}`} style={{ ['--accent' as string]: b.color, ['--status' as string]: meta.color }}>
        {fresh && <div className="bubble" key={fresh.ts}><span className="bubble-to">→ {toName}</span>{fresh.text.length > 90 ? `${fresh.text.slice(0, 88)}…` : fresh.text}</div>}
        <button ref={chipRef} className="label-card" style={{ pointerEvents: 'auto' }} aria-label={`Open ${agent.name}'s profile`} title={`${meta.label} — ${p.caption}`}>
          <span className="lbadge" style={{ ['--c' as string]: b.color }}><B /></span>
          <span className="chip-text"><span className="chip-name">{agent.name}</span><span className="chip-role">{p.status === 'idle' ? (agent.title || 'Idle') : p.caption}</span></span>
          {approvals > 0 && <span className="chip-badge">!</span>}
        </button>
      </div>
    </Html>
  );
}
function useNow(interval: number) {
  const ref = useRef(Date.now()); const [, force] = useReducerTick();
  useEffect(() => { if (!interval) return; const id = setInterval(() => { ref.current = Date.now(); force(); }, interval); return () => clearInterval(id); }, [interval, force]);
  return interval ? ref.current : Date.now();
}
import { useReducer } from 'react';
function useReducerTick(): [number, () => void] { return useReducer((n: number) => n + 1, 0) as unknown as [number, () => void]; }
