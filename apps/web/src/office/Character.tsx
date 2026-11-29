import { useEffect, useMemo, useRef } from 'react';
import { Html } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { AgentDto, AgentStatus } from '@foundry/shared';
import { resolveLocation } from '@foundry/shared';
import { useStore } from '../store';
import { findPath } from './path';
import { STATUS_META } from './status';
import { Icon, badgeFor, statusIcon } from './icons';
import { BASE_POSE, SPRITE_H, SPRITE_W, frameTexture, type ArmPose, type Look, type Pose } from './pixelChar';

const PX = 0.05; // world units per sprite pixel (vertical)
const W = SPRITE_W * PX * 0.8183; const H = SPRITE_H * PX; // width is foreshortened by the 45° yaw so sprite pixels stay square on screen
const Y0 = H / 2 - 0.2;
const geo = { plane: new THREE.PlaneGeometry(W, H), shadow: new THREE.CircleGeometry(0.62, 20), ring: new THREE.RingGeometry(0.72, 0.84, 32) };

/** Pick the sprite frame for what the backend says the agent is doing. Every status has its own readable motion. */
function animFor(status: AgentStatus, moving: boolean, run: boolean, sit: boolean, t: number, paused: boolean, blinkOn: boolean): { pose: Partial<Pose>; bob: number } {
  const a = (n: number, f: number) => Math.floor(t * f) % n; // frame index
  const eyes = blinkOn ? 'blink' as const : 'open' as const;
  if (moving) { const f = run ? 10 : 6; const k = a(2, f); const sw: [ArmPose, ArmPose] = k ? ['swing0', 'swing1'] : ['swing1', 'swing0']; return { pose: { sit: false, legs: (k ? 1 : 2) as 1 | 2, l: sw[0], r: sw[1], eyes, mouth: 0 }, bob: k * (run ? 0.05 : 0.03) }; }
  if (paused || status === 'paused') return { pose: { eyes: 'blink', l: sit ? 'type0' : 'down', r: sit ? 'type0' : 'down', dip: 1 }, bob: 0 };
  const rest: ArmPose = sit ? 'type0' : 'down';
  switch (status) {
    case 'working': return { pose: { l: a(2, 7) ? 'type0' : 'type1', r: a(2, 7) ? 'type1' : 'type0', eyes, dip: 1, head: 0 }, bob: 0 };
    case 'reading': { const k = a(4, 1.1); return { pose: { l: 'type0', r: 'type0', eyes: k === 1 ? 'left' : k === 3 ? 'right' : eyes, head: k === 1 ? -1 : k === 3 ? 1 : 0, dip: 1 }, bob: 0 }; }
    case 'thinking': return { pose: { l: 'type0', r: 'chin', eyes: a(2, 0.9) ? 'up' : 'left', head: a(2, 0.9) ? 0 : -1 }, bob: 0 };
    case 'talking': case 'collaborating': return { pose: { l: rest, r: a(2, 3) ? 'gesture0' : 'gesture1', mouth: a(2, 7) as 0 | 1, eyes, head: a(4, 1.4) === 1 ? 1 : 0 }, bob: 0 };
    case 'listening': return { pose: { l: rest, r: rest, eyes, dip: a(2, 1.6) as 0 | 1 }, bob: 0 };
    case 'presenting': return { pose: { sit: false, l: 'down', r: 'point', mouth: a(2, 5) as 0 | 1, eyes }, bob: 0 };
    case 'waiting_approval': return { pose: { l: rest, r: a(2, 3) ? 'wave0' : 'wave1', eyes, mouth: 0, head: a(2, 1) ? 0 : 1 }, bob: 0 };
    case 'blocked': return { pose: { l: rest, r: rest, eyes: 'sad', head: a(2, 5) ? -1 : 1, dip: 1 }, bob: 0 };
    case 'error': return { pose: { l: 'up', r: 'chin', eyes: 'x', mouth: 1, head: a(2, 9) ? -1 : 1 }, bob: 0 };
    case 'celebrating': { const k = a(2, 5); return { pose: { sit: false, l: 'up', r: 'up', eyes: 'happy', mouth: 1, legs: (k ? 1 : 2) as 1 | 2 }, bob: Math.abs(Math.sin(t * 9)) * 0.32 }; }
    default: { const look = a(12, 0.45); return { pose: { l: rest, r: rest, eyes, head: look === 5 ? -1 : look === 9 ? 1 : 0 }, bob: a(2, 0.6) * 0.02 }; }
  }
}

export function Character({ agent }: { agent: AgentDto }) {
  const look = useMemo<Look>(() => ({ skin: agent.appearance.skin, hair: agent.appearance.hair, outfit: agent.appearance.outfit, accent: agent.appearance.accent, hairStyle: agent.appearance.hairStyle, glasses: !!agent.appearance.glasses, headphones: !!agent.appearance.headphones }), [agent.appearance]);
  const refs = { root: useRef<THREE.Group>(null!), sprite: useRef<THREE.Mesh>(null!), flip: useRef<THREE.Group>(null!), ring: useRef<THREE.Mesh>(null!), conf: useRef<THREE.Points>(null!) };
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ map: frameTexture(agent.id, look, BASE_POSE), transparent: true, alphaTest: 0.5, toneMapped: false, side: THREE.DoubleSide, color: '#f0e6ff' }), [agent.id, look]);
  const initial = useStore.getState().presence[agent.id]?.location ?? `desk:${agent.deskSlot}`;
  const s = useRef({ x: 0, z: 0, yaw: 0, path: [] as { x: number; z: number }[], target: '', spot: resolveLocation(initial), run: false, t0: Math.random() * 100, blink: 2 + Math.random() * 3, blinkOn: false, mir: false, view: 'f' as 'f' | 'b', last: '', conf: 0 });
  const confGeo = useMemo(() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(30 * 3), 3)); const c = new Float32Array(30 * 3); const cols = ['#fbbf24', '#f472b6', '#34d399', '#60a5fa', '#a78bfa']; for (let i = 0; i < 30; i++) new THREE.Color(cols[i % 5]).toArray(c, i * 3); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g; }, []);
  useEffect(() => { const sp = resolveLocation(initial); s.current.x = sp.x; s.current.z = sp.z; s.current.yaw = sp.facing; s.current.target = initial; s.current.spot = sp; }, [initial]);

  useFrame((state, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05); const c = s.current; const P = useStore.getState().presence[agent.id]; if (!P) return;
    if (P.location !== c.target) { c.target = P.location; c.spot = resolveLocation(P.location); c.path = findPath({ x: c.x, z: c.z }, { x: c.spot.x, z: c.spot.z }); c.run = P.pace === 'run'; }
    let moving = false;
    if (c.path.length) {
      const w = c.path[0]; const dx = w.x - c.x; const dz = w.z - c.z; const d = Math.hypot(dx, dz);
      const speed = c.run ? 4.4 : 2.1; const step = speed * dt;
      if (d <= step) { c.x = w.x; c.z = w.z; c.path.shift(); } else { c.x += (dx / d) * step; c.z += (dz / d) * step; }
      if (d > 0.01) c.yaw = Math.atan2(dx, dz);
      moving = c.path.length > 0;
    } else c.yaw = c.spot.facing;
    const sit = !moving && c.spot.sit && !P.location.startsWith('near:');
    const t = state.clock.elapsedTime + c.t0;
    c.blink -= dt; if (c.blink < 0) { c.blinkOn = !c.blinkOn; c.blink = c.blinkOn ? 0.13 : 2 + Math.random() * 4; }
    const { pose, bob } = animFor(P.status, moving, c.run, sit, t, P.paused, c.blinkOn);
    // screen-space facing: toward the camera (down-screen) → front view; away → back view. Mirror when looking screen-right.
    const fx = Math.sin(c.yaw); const fz = Math.cos(c.yaw); const toward = fx + fz; const right = fx - fz;
    if (Math.abs(toward) > 0.25) c.view = toward > 0 ? 'f' : 'b'; if (Math.abs(right) > 0.25) c.mir = right > 0;
    const full: Pose = { ...BASE_POSE, sit, view: c.view, ...pose };
    if (sit) { full.sit = true; if (P.status === 'presenting' || P.status === 'celebrating') full.sit = false; }
    const key = `${full.view}${full.sit}${full.l}${full.r}${full.eyes}${full.mouth}${full.legs}${full.head}${full.dip}`;
    if (key !== c.last) { c.last = key; mat.map = frameTexture(agent.id, look, full); mat.needsUpdate = true; }
    refs.root.current.position.set(c.x, 0, c.z);
    refs.flip.current.scale.x = c.mir ? -1 : 1;
    refs.sprite.current.position.y = Y0 + bob;
    const sel = useStore.getState().selectedAgent === agent.id; refs.ring.current.visible = sel; if (sel) { const m = refs.ring.current.material as THREE.MeshBasicMaterial; m.color.set(STATUS_META[P.status].color); refs.ring.current.scale.setScalar(1 + Math.sin(t * 4) * 0.04); }
    // confetti — only while the backend says this agent is celebrating
    const pts = refs.conf.current; pts.visible = P.status === 'celebrating';
    if (pts.visible) { const pos = confGeo.attributes.position as THREE.BufferAttribute; for (let i = 0; i < 30; i++) { const ph = (t * 0.9 + i / 30) % 1; pos.setXYZ(i, Math.sin(i * 7.3) * (0.4 + ph * 0.8), 1.2 + ph * 1.6 - ph * ph * 1.1, Math.cos(i * 5.1) * (0.4 + ph * 0.8)); } pos.needsUpdate = true; }
  });

  const select = (e: { stopPropagation(): void }) => { e.stopPropagation(); useStore.getState().selectAgent(agent.id, false); };
  return (
    <group ref={refs.root}>
      <mesh geometry={geo.shadow} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]} scale={[1, 0.8, 1]}><meshBasicMaterial color="#0b0620" transparent opacity={0.35} depthWrite={false} /></mesh>
      <mesh ref={refs.ring} geometry={geo.ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]} visible={false}><meshBasicMaterial color="#fff" transparent opacity={0.9} toneMapped={false} depthWrite={false} /></mesh>
      <group rotation={[0, Math.PI / 4, 0]}>
        <group ref={refs.flip}>
          <mesh ref={refs.sprite} geometry={geo.plane} material={mat} position={[0, Y0, 0]} onClick={select} onPointerOver={() => (document.body.style.cursor = 'pointer')} onPointerOut={() => (document.body.style.cursor = '')} />
        </group>
      </group>
      <points ref={refs.conf} geometry={confGeo} visible={false}><pointsMaterial size={5} vertexColors sizeAttenuation={false} toneMapped={false} /></points>
      <Label agent={agent} />
    </group>
  );
}

/** DOM label in the reference style: dark pill with a role badge, name and title; a white speech bubble with the glyph of what the agent is really doing; and the latest A2A message. */
function Label({ agent }: { agent: AgentDto }) {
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
  const b = badgeFor(agent); const glyph = statusIcon(agent, p.status); const G = Icon[glyph ?? 'dots']; const B = Icon[b.icon];
  return (
    <Html position={[0, 2.25, 0]} zIndexRange={[20, 0]} style={{ pointerEvents: 'none' }}>
      <div className={`agent-label${selected ? ' selected' : ''}`} style={{ ['--accent' as string]: b.color, ['--status' as string]: meta.color }}>
        {fresh && <div className="bubble" key={fresh.ts}><span className="bubble-to">→ {toName}</span>{fresh.text.length > 110 ? `${fresh.text.slice(0, 108)}…` : fresh.text}</div>}
        <div className="label-row">
          <button ref={chipRef} className="chip" style={{ pointerEvents: 'auto' }} aria-label={`Open ${agent.name}'s profile`} title={`${meta.label} — ${p.caption}`}>
            <span className="chip-badge-ico"><B /></span>
            <span className="chip-text"><span className="chip-name">{agent.name}</span><span className="chip-role">{agent.title || agent.role.split('/')[0]}</span></span>
            {approvals > 0 && <span className="chip-badge">!</span>}
          </button>
          {glyph && <span className={`ico-bubble ${p.status}`} aria-label={meta.label} title={p.caption}><G /></span>}
        </div>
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
