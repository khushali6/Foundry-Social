import { Avatar } from '../xray/brand';
import { Suspense, useEffect, useMemo, useRef } from 'react';
import { Html, useGLTF } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { AgentDto, AgentPresence, AgentStatus } from '@foundry/shared';
import { nearSpot, resolveLocation } from '@foundry/shared';
import { useStore } from '../store';
import { findPath } from './path';
import { STATUS_META } from './status';
import { Icon, badgeFor } from './icons';
import { animsUrl, personFor } from './models';
import { arrived, rally, reachZ, swingFor, tableLive } from './play';

const DEBUG = typeof window !== 'undefined' && /[?&]debug/.test(window.location.search);

/**
 * Status → Rocketbox clip. Seated clips are the "sit at table" set (hands rest on a 0.75 m desk); standing ones are
 * the gesture set. Nothing here is random: no backend status change, no new clip.
 */
type Plan = { clip: string; ts: number; layer: 'none' | 'type' | 'read' | 'swing' | 'foos' };
function planFor(status: AgentStatus, moving: boolean, run: boolean, sit: boolean, paused: boolean): Plan {
  if (moving) return { clip: run ? 'walk_fast_01' : 'walk_neutral_01', ts: 1, layer: 'none' };
  if (sit) {
    if (paused || status === 'paused') return { clip: 'sit_chair_idle_relaxed_01', ts: 1, layer: 'none' };
    switch (status) {
      case 'working': return { clip: 'sit_table_idle_neutral_01', ts: 1, layer: 'type' };
      case 'reading': return { clip: 'sit_table_breathe_01', ts: 1, layer: 'read' };
      case 'thinking': return { clip: 'sit_table_gestic_thoughtful', ts: 1, layer: 'none' };
      case 'talking': case 'collaborating': return { clip: 'sit_table_gestic_shrug_01', ts: 0.55, layer: 'none' };
      case 'listening': return { clip: 'sit_table_idle_look_around', ts: 0.8, layer: 'none' };
      case 'waiting_approval': return { clip: 'sit_table_idle_waiting_01', ts: 1, layer: 'none' };
      case 'blocked': case 'error': return { clip: 'sit_table_idle_scratch_head', ts: status === 'error' ? 1.3 : 1, layer: 'none' };
      default: return { clip: 'sit_table_breathe_01', ts: 1, layer: 'none' };
    }
  }
  switch (status) {
    case 'talking': case 'collaborating': return { clip: 'gestic_talk_neutral_01', ts: 1, layer: 'none' };
    case 'listening': return { clip: 'gestic_listen_neutral_01', ts: 1, layer: 'none' };
    case 'presenting': return { clip: 'gestic_presentation_right_01', ts: 1, layer: 'none' };
    case 'waiting_approval': return { clip: 'wave_01', ts: 1, layer: 'none' };
    case 'celebrating': return { clip: 'cheer_01', ts: 1, layer: 'none' };
    case 'reading': case 'working': return { clip: 'documents_idle', ts: 1, layer: 'none' };
    case 'blocked': case 'error': return { clip: 'idle_nervous_01', ts: 1, layer: 'none' };
    case 'paused': return { clip: 'idle_neutral_01', ts: 0.5, layer: 'none' };
    default: return { clip: 'idle_neutral_01', ts: 1, layer: 'none' };
  }
}
/**
 * Mood only colours an *idle* agent (work states always win): a frustrated colleague fidgets, a pleased one relaxes.
 * At the ping-pong / foosball table, players stay on their feet and look around the game.
 */
function moodPlan(base: Plan, status: AgentStatus, mood: AgentPresence['mood'], moving: boolean, sit: boolean, location: string): Plan {
  if (moving || status !== 'idle') return base;
  if (mood === 'frustrated' || mood === 'disappointed') return sit ? { clip: 'sit_table_idle_scratch_head', ts: 0.9, layer: 'none' } : { clip: 'idle_nervous_01', ts: 1, layer: 'none' };
  if ((mood === 'happy' || mood === 'relieved' || mood === 'proud') && sit) return { clip: 'sit_chair_idle_relaxed_01', ts: 1, layer: 'none' };
  if (location.startsWith('play:')) return { clip: 'gestic_listen_neutral_01', ts: 1.2, layer: 'none' };
  return base;
}
/**
 * Idle office life on top of the status plan: at a live ping-pong table the player swings when the ball reaches them and
 * claps after winning the point; at foosball both hands work the rods; in the lounge, whoever is speaking (a real
 * `agent.banter` line) gestures and the person they are talking to listens.
 */
function lifePlan(base: Plan, agentId: string, status: AgentStatus, moving: boolean, sit: boolean, location: string, t: number): Plan {
  if (moving || status !== 'idle') return base;
  if ((location === 'play:0' || location === 'play:1') && tableLive(0)) {
    const r = rally(t); const end = location === 'play:0' ? 0 : 1;
    if (!r.live) return r.winner === end ? { clip: 'claphands_01', ts: 1, layer: 'none' } : { clip: 'idle_neutral_01', ts: 1, layer: 'none' };
    return { clip: 'idle_neutral_01', ts: 1.2, layer: 'swing' };
  }
  if ((location === 'play:2' || location === 'play:3') && tableLive(2)) return { clip: 'documents_idle', ts: 1.4, layer: 'foos' };
  const b = useStore.getState().bubbles; const now = Date.now();
  const mine = b[agentId]; if (mine?.type === 'banter' && now - mine.ts < 4000) return sit ? { clip: 'sit_table_gestic_shrug_01', ts: 0.7, layer: 'none' } : { clip: 'gestic_talk_neutral_01', ts: 1, layer: 'none' };
  for (const x of Object.values(b)) if (x.type === 'banter' && x.to === agentId && now - x.ts < 4000) return sit ? { clip: 'sit_table_idle_look_around', ts: 0.8, layer: 'none' } : { clip: 'gestic_listen_neutral_01', ts: 1, layer: 'none' };
  return base;
}
/** Presenting and celebrating are done standing, even at a desk. */
const STANDS_UP = new Set<AgentStatus>(['presenting', 'celebrating']);

/** Ping-pong swing: extra rotation of the right upper arm / forearm (radians, local axes), scaled by swing intensity. */
const SWING = (typeof window !== 'undefined' && (window as unknown as { __swing?: { u: number[]; f: number[] } }).__swing) || { u: [0, 0.3, -1.0], f: [0, 0, -0.9] };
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
    // Fixed HUD panels count as occupied, so labels never slide underneath them.
    const host = document.querySelector('.scene')?.getBoundingClientRect();
    if (host) for (const el of document.querySelectorAll('.hud')) { const r = el.getBoundingClientRect(); if (r.width) placed.push({ l: r.left - host.left, r: r.right - host.left, t: r.top - host.top, b: r.bottom - host.top }); }
    for (const it of items) {
      const cands = [[0, 0], [it.w * 0.62, 0], [-it.w * 0.62, 0], [0, -it.h - 4], [it.w * 0.62, -it.h - 4], [-it.w * 0.62, -it.h - 4], [0, -2 * it.h - 8], [it.w * 1.1, it.h * 0.4], [-it.w * 1.1, it.h * 0.4], [0, it.h * 1.6]];
      let best = cands[0];
      for (const [dx, dy] of cands) { const l = it.x - it.w / 2 + dx; const r = l + it.w; const t = it.y - it.h + dy; const bt = it.y + dy; if (!placed.some((p) => l < p.r && r > p.l && t < p.b && bt > p.t)) { best = [dx, dy]; break; } }
      const l = it.x - it.w / 2 + best[0]; placed.push({ l, r: l + it.w, t: it.y - it.h + best[1], b: it.y + best[1] });
      it.el.style.setProperty('--dx', `${best[0]}px`); it.el.style.setProperty('--dy', `${best[1]}px`);
    }
  });
  return null;
}

function CharacterBody({ agent }: { agent: AgentDto }) {
  const cast = personFor(agent.id, agent.deskSlot);
  const gltf = useGLTF(cast.url) as unknown as { scene: THREE.Group };
  const lib = useGLTF(animsUrl(cast.gender)) as unknown as { animations: THREE.AnimationClip[] };
  const model = useMemo(() => { const m = cloneSkinned(gltf.scene) as THREE.Group; m.traverse((o) => { const s = o as THREE.Mesh; if (s.isMesh) { s.castShadow = true; s.receiveShadow = true; s.frustumCulled = false; const mat = s.material as THREE.MeshStandardMaterial; if (mat && 'envMapIntensity' in mat) mat.envMapIntensity = 0.75; if (mat?.map) mat.map.anisotropy = 8; } }); return m; }, [gltf.scene]);
  const mixer = useMemo(() => new THREE.AnimationMixer(model), [model]);
  const actions = useMemo(() => { const m = new Map<string, THREE.AnimationAction>(); for (const c of lib.animations) m.set(c.name, mixer.clipAction(c, model)); return m; }, [lib.animations, mixer, model]);
  const bones = useMemo(() => ({ head: model.getObjectByName('Bip01_Head'), neck: model.getObjectByName('Bip01_Neck'), lHand: model.getObjectByName('Bip01_L_Hand'), rHand: model.getObjectByName('Bip01_R_Hand'), lFore: model.getObjectByName('Bip01_L_Forearm'), rFore: model.getObjectByName('Bip01_R_Forearm'), rUpper: model.getObjectByName('Bip01_R_UpperArm'), lUpper: model.getObjectByName('Bip01_L_UpperArm'), spine: model.getObjectByName('Bip01_Spine1') }), [model]);
  /** A paddle that lives in the right hand while playing ping pong. Sized in world units whatever the bone scale is. */
  const paddle = useMemo(() => {
    const g = new THREE.Group(); const red = new THREE.MeshStandardMaterial({ color: agent.deskSlot % 2 ? '#222831' : '#c8423a', roughness: 0.6 }); const wood = new THREE.MeshStandardMaterial({ color: '#a37a52', roughness: 0.7 });
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.012, 20), red); head.rotation.x = Math.PI / 2; head.position.set(0, 0.13, 0);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.1, 0.022), wood); handle.position.set(0, 0.04, 0);
    g.add(head, handle); g.visible = false; return g;
  }, [agent.deskSlot]);
  useEffect(() => {
    const hand = bones.rHand; if (!hand) return; hand.add(paddle);
    model.updateMatrixWorld(true); const ws = new THREE.Vector3(); hand.getWorldScale(ws); const k = 1 / (ws.x || 1); paddle.scale.setScalar(k);
    paddle.position.set(0.08 * k, 0, 0); paddle.rotation.set(0, 0, -Math.PI / 2);
    return () => { hand.remove(paddle); };
  }, [bones.rHand, paddle, model]);
  const refs = { root: useRef<THREE.Group>(null!), yaw: useRef<THREE.Group>(null!), ring: useRef<THREE.Mesh>(null!) };
  const labelEl = useRef<HTMLDivElement | null>(null); const anchor = useMemo(() => new THREE.Vector3(), []); const headPos = useMemo(() => new THREE.Vector3(), []);
  const initial = useStore.getState().presence[agent.id]?.location ?? `desk:${agent.deskSlot}`;
  const s = useRef({ x: 0, z: 0, yaw: 0, path: [] as { x: number; z: number }[], target: '', spot: resolveLocation(initial), run: false, t0: (agent.deskSlot * 7.31) % 10, clip: '' });
  useEffect(() => { const sp = resolveLocation(initial); s.current.x = sp.x; s.current.z = sp.z; s.current.yaw = sp.facing; s.current.target = initial; s.current.spot = sp; }, [initial]);
  useEffect(() => { labels.set(agent.id, { el: null, anchor }); return () => { labels.delete(agent.id); arrived.delete(agent.id); mixer.stopAllAction(); }; }, [agent.id, anchor, mixer]);

  useFrame((state, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05); const dtMove = Math.min(dtRaw, 0.25); const c = s.current; const P = useStore.getState().presence[agent.id]; if (!P) return;
    if (P.location !== c.target) { c.target = P.location; c.spot = P.location.startsWith('near:') ? nearSpot(Number(P.location.slice(5)) || 0, (agent.deskSlot % 2) as 0 | 1) : resolveLocation(P.location); c.path = findPath({ x: c.x, z: c.z }, { x: c.spot.x, z: c.spot.z }); c.run = P.pace === 'run'; }
    let moving = false;
    if (c.path.length) {
      const w = c.path[0]; const dx = w.x - c.x; const dz = w.z - c.z; const d = Math.hypot(dx, dz); const step = (c.run ? 2.6 : 1.25) * dtMove;
      if (d <= step) { c.x = w.x; c.z = w.z; c.path.shift(); } else { c.x += (dx / d) * step; c.z += (dz / d) * step; }
      if (d > 0.01) { let diff = Math.atan2(dx, dz) - c.yaw; diff = Math.atan2(Math.sin(diff), Math.cos(diff)); c.yaw += diff * Math.min(1, dtMove * 8); }
      moving = c.path.length > 0;
    } else { let diff = c.spot.facing - c.yaw; diff = Math.atan2(Math.sin(diff), Math.cos(diff)); c.yaw += diff * Math.min(1, dtMove * 5); }
    const sit = !moving && c.spot.sit && !P.location.startsWith('near:') && !STANDS_UP.has(P.status);
    const t = state.clock.elapsedTime + c.t0; const tg = state.clock.elapsedTime; // tg: the shared game clock
    if (moving) arrived.delete(agent.id); else arrived.set(agent.id, P.location);
    const plan = lifePlan(moodPlan(planFor(P.status, moving, c.run, sit, P.paused), P.status, P.mood, moving, sit, P.location), agent.id, P.status, moving, sit, P.location, tg);
    paddle.visible = !moving && P.status === 'idle' && (P.location === 'play:0' || P.location === 'play:1') && tableLive(0);
    const want = actions.has(plan.clip) ? plan.clip : sit ? 'sit_table_idle_neutral_01' : 'idle_neutral_01'; const next = actions.get(want);
    if (next && c.clip !== want) { const prev = actions.get(c.clip); next.reset().setEffectiveTimeScale(plan.ts).setEffectiveWeight(1).fadeIn(prev ? 0.4 : 0).play(); if (prev && prev !== next) prev.fadeOut(0.4); c.clip = want; }
    else if (next) next.setEffectiveTimeScale(plan.ts);
    mixer.update(dt);
    // small procedural layers on top of the sampled clip (hands on keys / eyes on the screen)
    if (plan.layer === 'type') { addRot(bones.lHand, 0, 0, Math.sin(t * 13) * 0.12); addRot(bones.rHand, 0, 0, Math.sin(t * 13 + 2.1) * 0.12); addRot(bones.head, 0, 0, 0.12); }
    if (plan.layer === 'read') { addRot(bones.head, 0, Math.sin(t * 0.7) * 0.12, 0.18); }
    let reach = 0;
    if (plan.layer === 'swing') {
      const end = P.location === 'play:0' ? 0 : 1; const r = rally(tg); const k = swingFor(end, r); reach = reachZ(end, r) * (end === 0 ? 1 : -1);
      const A = SWING; addRot(bones.rUpper, A.u[0] * (0.5 + k), A.u[1] * (0.5 + k), A.u[2] * (0.5 + k)); addRot(bones.rFore, A.f[0] * (0.4 + k), A.f[1] * (0.4 + k), A.f[2] * (0.4 + k));
      addRot(bones.spine, 0, k * 0.25, 0); addRot(bones.head, 0, 0, 0.1);
    }
    if (plan.layer === 'foos') { const w = Math.sin(t * 7) * 0.35; addRot(bones.rFore, w, 0, 0); addRot(bones.lFore, -w * 0.8, 0, 0); addRot(bones.spine, 0, Math.sin(t * 2.3) * 0.08, 0.08); }
    if (DEBUG) { const w = ((window as unknown as { __pos?: Record<string, unknown> }).__pos ??= {}); w[agent.id] = [+c.x.toFixed(2), +c.z.toFixed(2), c.clip, +c.yaw.toFixed(2), c.target, c.path.length, c.path[0] ? [+c.path[0].x.toFixed(2), +c.path[0].z.toFixed(2)] : null, +c.spot.x.toFixed(2), +c.spot.z.toFixed(2)]; }
    refs.root.current.position.set(c.x, 0, c.z + reach); refs.yaw.current.rotation.y = c.yaw;
    if (bones.head) { bones.head.getWorldPosition(headPos); anchor.set(headPos.x, headPos.y + 0.42, headPos.z); } else anchor.set(c.x, 2.1, c.z);
    const sel = useStore.getState().selectedAgent === agent.id; refs.ring.current.visible = sel; if (sel) { (refs.ring.current.material as THREE.MeshBasicMaterial).color.set(STATUS_META[P.status].color); refs.ring.current.scale.setScalar(1 + Math.sin(t * 4) * 0.04); }
    const camDist = state.camera.position.distanceTo(refs.root.current.position); labelEl.current?.style.setProperty('--ls', String(Math.max(0.78, Math.min(1.15, 22 / camDist))));
    const reg = labels.get(agent.id); if (reg) { reg.el = labelEl.current; reg.anchor = anchor; }
  });
  const select = (e: { stopPropagation(): void }) => { e.stopPropagation(); useStore.getState().selectAgent(agent.id, false); };
  return (
    <group ref={refs.root}>
      <mesh ref={refs.ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]} visible={false}><ringGeometry args={[0.42, 0.5, 40]} /><meshBasicMaterial color="#fff" transparent opacity={0.9} toneMapped={false} depthWrite={false} /></mesh>
      <group ref={refs.yaw} onClick={select} onPointerOver={() => (document.body.style.cursor = 'pointer')} onPointerOut={() => (document.body.style.cursor = '')}><primitive object={model} /></group>
      <Label agent={agent} elRef={labelEl} anchor={anchor} />
    </group>
  );
}
export function Character({ agent }: { agent: AgentDto }) { return <Suspense fallback={null}><CharacterBody agent={agent} /></Suspense>; }

/** Name card (portrait · name · role), live caption from backend presence, speech bubble for agent-to-agent messages, and a status glyph. */
function Label({ agent, elRef, anchor }: { agent: AgentDto; elRef: React.MutableRefObject<HTMLDivElement | null>; anchor: THREE.Vector3 }) {
  const htmlRef = useRef<THREE.Group>(null!);
  useFrame(() => { const g = htmlRef.current; if (g?.parent) { g.position.copy(anchor); g.parent.worldToLocal(g.position); } });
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
  const b = badgeFor(agent);
  return (
    <group ref={htmlRef}><Html center zIndexRange={[20, 0]} style={{ pointerEvents: 'none' }}>
      <div ref={elRef} className={`agent-label${selected ? ' selected' : ''}`} style={{ ['--accent' as string]: b.color, ['--status' as string]: meta.color }}>
        {fresh && <div className={`bubble${fresh.type === 'banter' ? ' banter' : ''}`} key={fresh.ts} title={fresh.type === 'banter' ? 'Small talk (template, not work)' : undefined}><span className="bubble-to">{fresh.type === 'banter' ? `Small talk · ${toName}` : `→ ${toName}`}</span>{fresh.text.length > 64 ? `${fresh.text.slice(0, 62)}…` : fresh.text}</div>}
        <button ref={chipRef} className="label-card" style={{ pointerEvents: 'auto' }} aria-label={`Open ${agent.name}'s profile`} title={`${meta.label} — ${p.caption}${p.mood ? `\nFeeling ${p.mood}: ${p.moodReason ?? ''}` : ''}`}>
          <span className="lbadge-av"><Avatar id={agent.id} name={agent.name} size={30} /><i aria-hidden /></span>
          <span className="chip-text"><span className="chip-name">{agent.name}{p.mood && <span className="mood" title={p.moodReason ?? p.mood} aria-label={`Feeling ${p.mood}${p.moodReason ? `: ${p.moodReason}` : ''}`}>· {MOOD_WORD[p.mood]}</span>}</span><span className="chip-role">{p.status === 'idle' ? (agent.title || 'Idle') : p.caption}</span></span>
          {approvals > 0 && <span className="chip-badge" aria-label={`${approvals} waiting for you`}>{approvals}</span>}
        </button>
      </div>
    </Html></group>
  );
}
/** Moods are shown as a quiet word next to the name (no emoji), so they read as information, not decoration. */
const MOOD_WORD: Record<NonNullable<AgentPresence['mood']>, string> = { happy: 'happy', proud: 'proud', relieved: 'relieved', focused: 'focused', frustrated: 'frustrated', disappointed: 'disappointed' };
function useNow(interval: number) {
  const ref = useRef(Date.now()); const [, force] = useReducerTick();
  useEffect(() => { if (!interval) return; const id = setInterval(() => { ref.current = Date.now(); force(); }, interval); return () => clearInterval(id); }, [interval, force]);
  return interval ? ref.current : Date.now();
}
import { useReducer } from 'react';
function useReducerTick(): [number, () => void] { return useReducer((n: number) => n + 1, 0) as unknown as [number, () => void]; }
