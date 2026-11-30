import { useEffect, useMemo, useRef } from 'react';
import { Html } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { AgentDto, AgentStatus } from '@foundry/shared';
import { resolveLocation } from '@foundry/shared';
import { useStore } from '../store';
import { findPath } from './path';
import { STATUS_META } from './status';
import { Icon, statusIcon } from './icons';
import { Portrait } from '../art';

const geo = {
  torso: new THREE.CapsuleGeometry(0.21, 0.34, 6, 14), head: new THREE.SphereGeometry(0.29, 28, 22), arm: new THREE.CapsuleGeometry(0.065, 0.2, 4, 10), fore: new THREE.CapsuleGeometry(0.055, 0.2, 4, 10),
  hand: new THREE.SphereGeometry(0.07, 12, 10), thigh: new THREE.CapsuleGeometry(0.095, 0.3, 4, 10), shin: new THREE.CapsuleGeometry(0.08, 0.3, 4, 10), shoe: new THREE.BoxGeometry(0.17, 0.09, 0.3),
  eye: new THREE.SphereGeometry(0.035, 10, 8), mouth: new THREE.BoxGeometry(0.1, 0.04, 0.02), hairCap: new THREE.SphereGeometry(0.31, 28, 20, 0, Math.PI * 2, 0, Math.PI * 0.58),
  bun: new THREE.SphereGeometry(0.12, 14, 12), tail: new THREE.CapsuleGeometry(0.07, 0.34, 4, 10), longHair: new THREE.CapsuleGeometry(0.2, 0.35, 4, 12), cone: new THREE.ConeGeometry(0.06, 0.2, 6),
  ring: new THREE.TorusGeometry(0.075, 0.012, 8, 20), band: new THREE.TorusGeometry(0.31, 0.025, 8, 28, Math.PI), cup: new THREE.CylinderGeometry(0.09, 0.09, 0.07, 16), brim: new THREE.BoxGeometry(0.3, 0.025, 0.24),
  statusRing: new THREE.RingGeometry(0.5, 0.62, 40), shadow: new THREE.CircleGeometry(0.5, 24),
};
const std = (color: string, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.05, ...extra });

interface Pose { hipsY: number; torsoX: number; headX: number; headY: number; headZ: number; lUp: number; lEl: number; rUp: number; rEl: number; lUpZ: number; rUpZ: number; lTh: number; lSh: number; rTh: number; rSh: number; mouth: number; bodyY: number }
const ZERO: Pose = { hipsY: 0.98, torsoX: 0, headX: 0, headY: 0, headZ: 0, lUp: 0, lEl: -0.15, rUp: 0, rEl: -0.15, lUpZ: 0.1, rUpZ: -0.1, lTh: 0, lSh: 0, rTh: 0, rSh: 0, mouth: 0, bodyY: 0 };
const SIT_Y = 0.47;

/** Target pose (smoothed) + oscillation (applied raw). Every state in the spec maps to a distinct, readable motion. */
function poseFor(status: AgentStatus, moving: boolean, run: boolean, sit: boolean, t: number, paused: boolean): { target: Pose; osc: Partial<Pose> } {
  const p: Pose = { ...ZERO }; const o: Partial<Pose> = {};
  if (sit) { p.hipsY = SIT_Y; p.lTh = -1.5; p.rTh = -1.5; p.lSh = 1.5; p.rSh = 1.5; p.lUp = -0.55; p.rUp = -0.55; p.lEl = -0.9; p.rEl = -0.9; }
  if (moving) {
    const f = run ? 11 : 7; const amp = run ? 1.0 : 0.62; const ph = t * f;
    p.torsoX = run ? 0.22 : 0.04; p.lUp = 0; p.rUp = 0; p.lEl = run ? -1.2 : -0.3; p.rEl = run ? -1.2 : -0.3;
    o.lTh = Math.sin(ph) * amp; o.rTh = -Math.sin(ph) * amp; o.lSh = Math.max(0, -Math.sin(ph + 0.6)) * amp * 1.2; o.rSh = Math.max(0, Math.sin(ph + 0.6)) * amp * 1.2;
    o.lUp = -Math.sin(ph) * amp * 0.9; o.rUp = Math.sin(ph) * amp * 0.9; o.bodyY = Math.abs(Math.sin(ph)) * (run ? 0.09 : 0.05); o.headY = 0;
    return { target: p, osc: o };
  }
  if (paused || status === 'paused') { o.torsoX = Math.sin(t * 0.8) * 0.01; return { target: { ...p, headX: 0.2 }, osc: o }; }
  switch (status) {
    case 'working': p.lUp = -1.0; p.rUp = -1.0; p.lEl = -1.15; p.rEl = -1.15; p.headX = 0.14; p.torsoX = 0.1; o.lEl = -1.15 + Math.sin(t * 19) * 0.13; o.rEl = -1.15 + Math.sin(t * 19 + 2) * 0.13; o.headY = Math.sin(t * 0.7) * 0.08; break;
    case 'reading': p.lUp = -0.95; p.rUp = -0.9; p.lEl = -0.95; p.rEl = -1.0; p.headX = 0.3; p.torsoX = 0.08; o.headX = Math.sin(t * 0.9) * 0.05; o.headY = Math.sin(t * 0.5) * 0.12; break;
    case 'thinking': p.rUp = -1.25; p.rEl = -2.35; p.lUp = -0.7; p.lEl = -1.1; p.headX = -0.06; o.headZ = Math.sin(t * 1.1) * 0.08; o.headY = Math.sin(t * 0.6) * 0.3; o.torsoX = Math.sin(t * 1.4) * 0.02; break;
    case 'talking': p.torsoX = 0.03; o.mouth = Math.abs(Math.sin(t * 12)) * 0.9; o.rUp = -0.7 + Math.sin(t * 3) * 0.4; o.rEl = -1.0 + Math.sin(t * 3.3) * 0.5; o.lUp = -0.35 + Math.sin(t * 2.4) * 0.2; o.headX = Math.sin(t * 4) * 0.06; o.headY = Math.sin(t * 1.3) * 0.15; break;
    case 'collaborating': o.mouth = Math.abs(Math.sin(t * 9)) * 0.6; o.rUp = -0.8 + Math.sin(t * 2.5) * 0.35; o.rEl = -1.1 + Math.sin(t * 2.7) * 0.4; o.headY = Math.sin(t * 1.1) * 0.25; o.headX = Math.sin(t * 3) * 0.05; break;
    case 'listening': p.headZ = 0.12; p.torsoX = 0.04; o.headX = Math.sin(t * 2) * 0.06; o.torsoX = 0.04 + Math.sin(t * 1.1) * 0.015; break;
    case 'presenting': p.rUp = -1.55; p.rEl = -0.25; p.lUp = 0.25; p.lEl = -1.8; p.lUpZ = 0.55; o.mouth = Math.abs(Math.sin(t * 7)) * 0.55; o.headY = Math.sin(t * 0.9) * 0.2; o.rUp = -1.55 + Math.sin(t * 2) * 0.15; break;
    case 'waiting_approval': p.rUp = -2.9; p.rEl = -0.2; p.rUpZ = -0.25; p.headX = -0.05; o.rEl = -0.2 + Math.sin(t * 6) * 0.45; o.headY = Math.sin(t * 1.5) * 0.18; o.bodyY = Math.abs(Math.sin(t * 3)) * 0.02; break;
    case 'blocked': p.headX = 0.2; p.torsoX = 0.1; p.lUp = sit ? -0.55 : 0.1; o.headY = Math.sin(t * 7) * 0.22; break;
    case 'error': p.headX = 0.3; p.torsoX = 0.14; p.rUp = -1.25; p.rEl = -2.0; p.lUp = -0.4; o.headY = Math.sin(t * 9) * 0.3; o.torsoX = 0.14 + Math.sin(t * 9) * 0.02; break;
    case 'celebrating': p.lUp = -2.9; p.rUp = -2.9; p.lEl = -0.15; p.rEl = -0.15; p.lUpZ = 0.5; p.rUpZ = -0.5; p.headX = -0.15; o.bodyY = Math.abs(Math.sin(t * 6)) * 0.3; o.mouth = 0.8; o.lUp = -2.9 + Math.sin(t * 12) * 0.2; o.rUp = -2.9 - Math.sin(t * 12) * 0.2; break;
    default: /* idle */ o.torsoX = Math.sin(t * 1.3) * 0.012; o.headY = Math.sin(t * 0.45) * 0.35 * (Math.sin(t * 0.15) > 0.3 ? 1 : 0.2); if (!sit) { o.lUp = Math.sin(t * 1.3) * 0.03; o.rUp = -Math.sin(t * 1.3) * 0.03; }
  }
  return { target: p, osc: o };
}
const KEYS = Object.keys(ZERO) as (keyof Pose)[];

export function Character({ agent }: { agent: AgentDto }) {
  const A = agent.appearance;
  const refs = { root: useRef<THREE.Group>(null!), body: useRef<THREE.Group>(null!), hips: useRef<THREE.Group>(null!), torso: useRef<THREE.Group>(null!), head: useRef<THREE.Group>(null!), lArm: useRef<THREE.Group>(null!), lEl: useRef<THREE.Group>(null!), rArm: useRef<THREE.Group>(null!), rEl: useRef<THREE.Group>(null!), lLeg: useRef<THREE.Group>(null!), lKnee: useRef<THREE.Group>(null!), rLeg: useRef<THREE.Group>(null!), rKnee: useRef<THREE.Group>(null!), mouth: useRef<THREE.Mesh>(null!), ring: useRef<THREE.Mesh>(null!), eyes: useRef<THREE.Group>(null!) };
  const mats = useMemo(() => ({ skin: std(A.skin), hair: std(A.hair, { roughness: 0.55 }), outfit: std(A.outfit, { emissive: new THREE.Color(A.accent), emissiveIntensity: 0.06, roughness: 0.62 }), accent: std(A.accent, { emissive: new THREE.Color(A.accent), emissiveIntensity: 0.25 }), pants: std('#1f2937'), shoe: std('#111827'), dark: std('#0b0b14'), ring: new THREE.MeshBasicMaterial({ color: '#7dd3fc', transparent: true, opacity: 0.85, side: THREE.DoubleSide, toneMapped: false }) }), [A.skin, A.hair, A.outfit, A.accent]);
  const labelEl = useRef<HTMLDivElement | null>(null);
  const initial = useStore.getState().presence[agent.id]?.location ?? `desk:${agent.deskSlot}`;
  const s = useRef({ x: 0, z: 0, yaw: 0, path: [] as { x: number; z: number }[], target: '', spot: resolveLocation(initial), run: false, sit: true, pose: { ...ZERO }, t0: Math.random() * 100, blink: 2 + Math.random() * 3, moving: false });
  const quality = useStore((st) => st.quality);
  useEffect(() => { const sp = resolveLocation(initial); s.current.x = sp.x; s.current.z = sp.z; s.current.yaw = sp.facing; s.current.target = initial; s.current.spot = sp; }, [initial]);

  useFrame((state, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05); const c = s.current; const P = useStore.getState().presence[agent.id]; if (!P) return;
    if (P.location !== c.target) { c.target = P.location; c.spot = resolveLocation(P.location); c.path = findPath({ x: c.x, z: c.z }, { x: c.spot.x, z: c.spot.z }); c.run = P.pace === 'run'; }
    let moving = false;
    if (c.path.length) {
      const w = c.path[0]; const dx = w.x - c.x; const dz = w.z - c.z; const d = Math.hypot(dx, dz);
      const speed = c.run ? 4.4 : 2.1; const step = speed * dt;
      if (d <= step) { c.x = w.x; c.z = w.z; c.path.shift(); } else { c.x += (dx / d) * step; c.z += (dz / d) * step; }
      const want = Math.atan2(dx, dz); let diff = want - c.yaw; diff = Math.atan2(Math.sin(diff), Math.cos(diff)); c.yaw += diff * Math.min(1, dt * 10); moving = c.path.length > 0;
    } else { let diff = c.spot.facing - c.yaw; diff = Math.atan2(Math.sin(diff), Math.cos(diff)); c.yaw += diff * Math.min(1, dt * 6); }
    c.moving = moving;
    const sit = !moving && c.spot.sit && !P.location.startsWith('near:');
    const t = state.clock.elapsedTime + c.t0;
    const { target, osc } = poseFor(P.status, moving, c.run, sit, t, P.paused);
    const k = 1 - Math.exp(-dt * (moving ? 16 : 9));
    for (const key of KEYS) c.pose[key] += (target[key] - c.pose[key]) * k;
    const v = (key: keyof Pose) => c.pose[key] + (osc[key] ?? 0);
    const R = refs;
    R.root.current.position.set(c.x, 0, c.z); R.root.current.rotation.y = c.yaw;
    R.hips.current.position.y = v('hipsY') + v('bodyY');
    R.torso.current.rotation.x = v('torsoX'); R.head.current.rotation.set(v('headX'), v('headY'), v('headZ'));
    R.lArm.current.rotation.set(v('lUp'), 0, v('lUpZ')); R.rArm.current.rotation.set(v('rUp'), 0, v('rUpZ')); R.lEl.current.rotation.x = v('lEl'); R.rEl.current.rotation.x = v('rEl');
    R.lLeg.current.rotation.x = v('lTh'); R.rLeg.current.rotation.x = v('rTh'); R.lKnee.current.rotation.x = v('lSh'); R.rKnee.current.rotation.x = v('rSh');
    R.mouth.current.scale.y = 0.4 + v('mouth') * 3;
    c.blink -= dt; R.eyes.current.scale.y = c.blink < 0.12 && c.blink > 0 ? 0.1 : 1; if (c.blink < 0) c.blink = 2 + Math.random() * 4;
    const meta = STATUS_META[P.status]; (R.ring.current.material as THREE.MeshBasicMaterial).color.set(meta.color);
    R.ring.current.scale.setScalar(1 + Math.sin(t * 3) * 0.05 * (P.status === 'idle' ? 0.3 : 1)); (R.ring.current.material as THREE.MeshBasicMaterial).opacity = P.status === 'idle' ? 0.35 : 0.85;
  });

  const shadows = quality === 'high';
  const select = (e: { stopPropagation(): void }) => { e.stopPropagation(); useStore.getState().selectAgent(agent.id, false); };
  return (
    <group ref={refs.root}>
      <group scale={1.25}>
      <mesh ref={refs.ring} geometry={geo.statusRing} material={mats.ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]} />
      <mesh geometry={geo.shadow} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}><meshBasicMaterial color="#000" transparent opacity={0.3} /></mesh>
      <group ref={refs.body} scale={1.0} onClick={select} onPointerOver={() => (document.body.style.cursor = 'pointer')} onPointerOut={() => (document.body.style.cursor = '')}>
        <group ref={refs.hips} position={[0, 0.98, 0]}>
          <group ref={refs.torso}>
            <mesh geometry={geo.torso} material={mats.outfit} position={[0, 0.3, 0]} castShadow={shadows} />
            <mesh position={[0, 0.47, 0.13]} scale={[1, 0.6, 0.4]}><boxGeometry args={[0.22, 0.12, 0.05]} /><meshStandardMaterial color={A.accent} emissive={A.accent} emissiveIntensity={0.4} /></mesh>
            <group ref={refs.head} position={[0, 0.74, 0]} scale={1.2}>
              <mesh geometry={geo.head} material={mats.skin} position={[0, 0.27, 0]} castShadow={shadows} />
              <group ref={refs.eyes} position={[0, 0.3, 0.255]}>
                <mesh geometry={geo.eye} material={mats.dark} position={[-0.1, 0, 0]} /><mesh geometry={geo.eye} material={mats.dark} position={[0.1, 0, 0]} />
              </group>
              <mesh ref={refs.mouth} geometry={geo.mouth} material={mats.dark} position={[0, 0.17, 0.268]} />
              <mesh position={[-0.17, 0.2, 0.2]}><sphereGeometry args={[0.035, 8, 8]} /><meshBasicMaterial color="#f9a8a8" transparent opacity={0.45} /></mesh>
              <mesh position={[0.17, 0.2, 0.2]}><sphereGeometry args={[0.035, 8, 8]} /><meshBasicMaterial color="#f9a8a8" transparent opacity={0.45} /></mesh>
              <Hair style={A.hairStyle} hair={mats.hair} accent={mats.accent} />
              {A.glasses && <group position={[0, 0.31, 0.27]}><mesh geometry={geo.ring} material={mats.accent} position={[-0.1, 0, 0]} /><mesh geometry={geo.ring} material={mats.accent} position={[0.1, 0, 0]} /><mesh material={mats.accent} position={[0, 0.01, 0]}><boxGeometry args={[0.07, 0.012, 0.012]} /></mesh></group>}
              {A.headphones && <group position={[0, 0.27, 0]}><mesh geometry={geo.band} material={mats.accent} rotation={[0, 0, 0]} position={[0, 0.02, 0]} /><mesh geometry={geo.cup} material={mats.accent} position={[-0.3, 0, 0]} rotation={[0, 0, Math.PI / 2]} /><mesh geometry={geo.cup} material={mats.accent} position={[0.3, 0, 0]} rotation={[0, 0, Math.PI / 2]} /></group>}
            </group>
            <group ref={refs.lArm} position={[-0.27, 0.58, 0]}>
              <mesh geometry={geo.arm} material={mats.outfit} position={[0, -0.15, 0]} castShadow={shadows} />
              <group ref={refs.lEl} position={[0, -0.3, 0]}><mesh geometry={geo.fore} material={mats.skin} position={[0, -0.14, 0]} /><mesh geometry={geo.hand} material={mats.skin} position={[0, -0.3, 0]} /></group>
            </group>
            <group ref={refs.rArm} position={[0.27, 0.58, 0]}>
              <mesh geometry={geo.arm} material={mats.outfit} position={[0, -0.15, 0]} castShadow={shadows} />
              <group ref={refs.rEl} position={[0, -0.3, 0]}><mesh geometry={geo.fore} material={mats.skin} position={[0, -0.14, 0]} /><mesh geometry={geo.hand} material={mats.skin} position={[0, -0.3, 0]} /></group>
            </group>
          </group>
          <group ref={refs.lLeg} position={[-0.12, 0, 0]}>
            <mesh geometry={geo.thigh} material={mats.pants} position={[0, -0.22, 0]} castShadow={shadows} />
            <group ref={refs.lKnee} position={[0, -0.45, 0]}><mesh geometry={geo.shin} material={mats.pants} position={[0, -0.22, 0]} /><mesh geometry={geo.shoe} material={mats.shoe} position={[0, -0.47, 0.06]} /></group>
          </group>
          <group ref={refs.rLeg} position={[0.12, 0, 0]}>
            <mesh geometry={geo.thigh} material={mats.pants} position={[0, -0.22, 0]} castShadow={shadows} />
            <group ref={refs.rKnee} position={[0, -0.45, 0]}><mesh geometry={geo.shin} material={mats.pants} position={[0, -0.22, 0]} /><mesh geometry={geo.shoe} material={mats.shoe} position={[0, -0.47, 0.06]} /></group>
          </group>
        </group>
      </group>
      </group>
      <Label agent={agent} elRef={labelEl} />
    </group>
  );
}

function Hair({ style, hair, accent }: { style: AgentDto['appearance']['hairStyle']; hair: THREE.Material; accent: THREE.Material }) {
  const cap = <mesh geometry={geo.hairCap} material={hair} position={[0, 0.3, -0.025]} rotation={[-0.28, 0, 0]} />;
  switch (style) {
    case 'bun': return <>{cap}<mesh geometry={geo.bun} material={hair} position={[0, 0.62, -0.08]} /></>;
    case 'ponytail': return <>{cap}<mesh geometry={geo.tail} material={hair} position={[0, 0.3, -0.3]} rotation={[0.5, 0, 0]} /></>;
    case 'long': return <>{cap}<mesh geometry={geo.longHair} material={hair} position={[0, 0.12, -0.14]} scale={[1.05, 1, 0.8]} /></>;
    case 'spiky': return <>{cap}{[[-0.14, 0.58, 0.02, 0.25], [0, 0.62, 0, 0], [0.14, 0.58, 0.02, -0.25], [-0.07, 0.6, -0.12, 0.1], [0.08, 0.6, -0.12, -0.1]].map(([x, y, z, r], i) => <mesh key={i} geometry={geo.cone} material={hair} position={[x, y, z]} rotation={[0, 0, r]} />)}</>;
    case 'cap': return <><mesh geometry={geo.hairCap} material={accent} position={[0, 0.31, -0.02]} rotation={[-0.1, 0, 0]} scale={[1.02, 1.02, 1.02]} /><mesh geometry={geo.brim} material={accent} position={[0, 0.4, 0.27]} rotation={[0.18, 0, 0]} /><mesh geometry={geo.longHair} material={hair} position={[0, 0.2, -0.2]} scale={[0.9, 0.5, 0.6]} /></>;
    default: return cap;
  }
}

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
  const glyph = statusIcon(agent, p.status); const G = Icon[glyph ?? 'dots']; const live = ['working', 'thinking', 'reading', 'talking', 'collaborating', 'waiting_approval'].includes(p.status);
  return (
    <Html position={[0, 3.35, 0]} center zIndexRange={[20, 0]} style={{ pointerEvents: 'none' }}>
      <div ref={elRef} className={`agent-label${selected ? ' selected' : ''}`} style={{ ['--accent' as string]: agent.appearance.accent, ['--status' as string]: meta.color }}>
        {fresh && <div className="bubble" key={fresh.ts}><span className="bubble-to">→ {toName}</span>{fresh.text.length > 110 ? `${fresh.text.slice(0, 108)}…` : fresh.text}</div>}
        <button ref={chipRef} className="label-card" style={{ pointerEvents: 'auto' }} aria-label={`Open ${agent.name}'s profile`} title={`${meta.label} — ${p.caption}`}>
          <Portrait look={agent.appearance} size={34} />
          <span className="chip-text"><span className="chip-name">{agent.name}</span><span className="chip-role">{agent.title || agent.role.split('/')[0]}</span></span>
          {approvals > 0 && <span className="chip-badge">!</span>}
          {glyph && <span className={`ico-bubble ${p.status}`} aria-hidden><G /></span>}
        </button>
        {p.status !== 'idle' && <div className={`caption${live ? ' live' : ''}`}><i /><span>{p.caption}</span></div>}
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
