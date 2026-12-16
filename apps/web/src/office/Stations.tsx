import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { DESK_SLOTS, type AgentStatus } from '@foundry/shared';
import { useStore } from '../store';
import { canvasTexture, redraw } from './materials';
import { STATUS_META } from './status';

/**
 * Role workstations, one per teammate, built procedurally (no downloads). Each prop reads only that teammate's real
 * presence (status + caption from the event stream): it animates while the agent is working on something and rests
 * otherwise. Nothing here simulates activity the backend has not reported.
 *   Mira  · moodboard easel (colour swatches, pinned concept cards)
 *   Noah  · research wall (source cards joined by threads; nodes light up while he reads)
 *   Ava   · review stand (checklist ticks while she reviews; the lamp shows her status colour)
 *   Leo   · production rig (camera on a tripod with a tally light, softbox, edit monitor with a timeline)
 */
type V3 = [number, number, number];
const M = (color: string, o: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...o });
const NAVY = '#0a1623', SKY = '#74c7e6', MINT = '#5fc9b8', APRICOT = '#f1b28f', SUN = '#f2cf6b';
/** Under reduced motion the stations hold still: status still shows through colour, but nothing loops. */
const REDUCED = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const now = (clock: THREE.Clock) => (REDUCED ? 0 : clock.elapsedTime);
const BUSY = new Set<AgentStatus>(['thinking', 'working', 'reading', 'talking', 'listening', 'collaborating', 'presenting']);

/** The status for one agent id, read each frame (cheap: a store read, no React render). */
const statusOf = (id: string): AgentStatus => { const p = useStore.getState().presence[id]; return p?.paused ? 'paused' : p?.status ?? 'idle'; };
/** Re-runs `fn` when this agent's presence changes. */
function usePresence(id: string, fn: () => void) {
  useEffect(() => { fn(); return useStore.subscribe((s, prev) => { if (s.presence[id] !== prev.presence[id]) fn(); }); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
}
function deskOf(id: string): { x: number; z: number } | null {
  const a = useStore.getState().agents[id]; if (!a) return null; const d = DESK_SLOTS[a.deskSlot % DESK_SLOTS.length]; return { x: d.x, z: d.z };
}
const frameM = M(NAVY, { roughness: 0.5, metalness: 0.2 }); const wood = M('#b98d62', { roughness: 0.65 }); const steel = M('#c9ccd0', { metalness: 0.6, roughness: 0.35 });
function Leg({ p, h, r = 0.018, rot = [0, 0, 0] as V3 }: { p: V3; h: number; r?: number; rot?: V3 }) { return <mesh position={p} rotation={rot} material={frameM} castShadow><cylinderGeometry args={[r, r, h, 8]} /></mesh>; }

/* ───────── Mira: moodboard easel ───────── */
function drawMood(c: CanvasRenderingContext2D, w: number, h: number, busy: boolean, caption: string) {
  c.fillStyle = '#efe9dc'; c.fillRect(0, 0, w, h);
  const sw = [APRICOT, SKY, MINT, SUN, NAVY, '#e5674f'];
  sw.forEach((col, i) => { c.fillStyle = col; c.fillRect(24 + i * 78, 24, 64, 64); });
  const cards: [number, number, number, string][] = [[24, 112, -0.05, '#fffdf8'], [210, 104, 0.04, '#fffdf8'], [396, 118, -0.03, '#fffdf8'], [60, 300, 0.05, '#fffdf8'], [290, 292, -0.04, '#fffdf8']];
  cards.forEach(([x, y, r, col], i) => {
    c.save(); c.translate(x + 85, y + 80); c.rotate(r); c.fillStyle = 'rgba(10,22,35,.08)'; c.fillRect(-82, -74, 170, 156); c.fillStyle = col; c.fillRect(-85, -80, 170, 156);
    c.fillStyle = sw[i % sw.length]; c.globalAlpha = 0.85; c.beginPath();
    if (i % 3 === 0) c.arc(-20, -20, 34, 0, Math.PI * 2); else if (i % 3 === 1) c.fillRect(-60, -50, 90, 60); else { c.moveTo(-60, 20); c.lineTo(0, -60); c.lineTo(60, 20); }
    c.fill(); c.globalAlpha = 1; c.fillStyle = NAVY; c.fillRect(-60, 40, 110, 8); c.fillRect(-60, 56, 70, 8);
    c.fillStyle = '#e5674f'; c.beginPath(); c.arc(0, -74, 7, 0, Math.PI * 2); c.fill(); c.restore();
  });
  c.fillStyle = busy ? NAVY : 'rgba(10,22,35,.5)'; c.font = '600 26px "Plus Jakarta Sans Variable", system-ui';
  c.fillText(busy ? (caption || 'Mira is working on the concepts').slice(0, 34) : 'Mira · moodboard', 24, h - 26);
}
function MiraStation() {
  const tex = useMemo(() => canvasTexture(512, 512, (c, w, h) => drawMood(c, w, h, false, '')), []);
  const glow = useRef<THREE.MeshBasicMaterial>(null!);
  usePresence('mira', () => { const st = statusOf('mira'); redraw(tex, (c, w, h) => drawMood(c, w, h, BUSY.has(st), useStore.getState().presence.mira?.caption ?? '')); });
  useFrame(({ clock }) => { const busy = BUSY.has(statusOf('mira')); if (glow.current) { glow.current.color.set(STATUS_META[statusOf('mira')].color); glow.current.opacity = busy ? 0.55 + Math.sin(now(clock) * 3) * 0.25 : 0.18; } });
  const d = deskOf('mira'); if (!d) return null;
  return (
    <group position={[d.x - 1.35, 0, d.z + 0.15]} rotation={[0, 0.35, 0]}>
      <Leg p={[-0.42, 0.8, -0.12]} h={1.66} rot={[0.12, 0, 0.06]} /><Leg p={[0.42, 0.8, -0.12]} h={1.66} rot={[0.12, 0, -0.06]} /><Leg p={[0, 0.78, -0.36]} h={1.6} rot={[-0.3, 0, 0]} />
      <mesh position={[0, 1.18, -0.06]} rotation={[-0.12, 0, 0]} material={wood} castShadow><boxGeometry args={[1.06, 1.06, 0.03]} /></mesh>
      <mesh position={[0, 1.18, -0.04]} rotation={[-0.12, 0, 0]}><planeGeometry args={[0.98, 0.98]} /><meshStandardMaterial map={tex} roughness={0.9} /></mesh>
      <mesh position={[0, 0.63, 0.0]} rotation={[-0.12, 0, 0]} material={wood}><boxGeometry args={[1.0, 0.04, 0.08]} /></mesh>
      <mesh position={[0, 1.74, -0.12]} rotation={[-0.12, 0, 0]}><boxGeometry args={[0.5, 0.025, 0.025]} /><meshBasicMaterial ref={glow} color={SKY} transparent opacity={0.2} toneMapped={false} /></mesh>
    </group>
  );
}

/* ───────── Noah: research wall with source nodes ───────── */
const NODES: [number, number][] = [[-0.62, 0.28], [-0.22, 0.42], [0.28, 0.3], [0.64, 0.36], [-0.5, -0.12], [0.02, 0.0], [0.46, -0.08], [-0.2, -0.36], [0.3, -0.4]];
const LINKS: [number, number][] = [[0, 1], [1, 2], [2, 3], [0, 4], [1, 5], [2, 5], [5, 6], [3, 6], [4, 7], [5, 7], [6, 8], [7, 8]];
function NoahStation() {
  const nodes = useRef<THREE.Mesh[]>([]);
  const thread = useMemo(() => { const g = new THREE.BufferGeometry(); const pts: number[] = []; LINKS.forEach(([a, b]) => { pts.push(NODES[a][0], NODES[a][1], 0.03, NODES[b][0], NODES[b][1], 0.03); }); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); return g; }, []);
  const card = useMemo(() => canvasTexture(256, 160, (c, w, h) => { c.fillStyle = '#fffdf8'; c.fillRect(0, 0, w, h); c.fillStyle = SKY; c.fillRect(0, 0, w, 18); c.fillStyle = 'rgba(10,22,35,.55)'; for (let i = 0; i < 5; i++) c.fillRect(16, 36 + i * 22, w - 32 - (i % 2) * 60, 8); }), []);
  useFrame(({ clock }) => {
    const st = statusOf('noah'); const busy = BUSY.has(st); const t = now(clock);
    nodes.current.forEach((m, i) => { if (!m) return; const mat = m.material as THREE.MeshBasicMaterial; const k = busy ? (Math.sin(t * 2.4 - i * 0.8) + 1) / 2 : 0; mat.color.set(busy ? SKY : '#9aa3ad').lerp(new THREE.Color('#ffffff'), k * 0.5); m.scale.setScalar(1 + k * 0.45); });
  });
  const d = deskOf('noah'); if (!d) return null;
  return (
    <group position={[d.x + 1.55, 0, d.z - 0.1]} rotation={[0, -0.45, 0]}>
      <Leg p={[-0.8, 0.8, 0]} h={1.6} r={0.022} /><Leg p={[0.8, 0.8, 0]} h={1.6} r={0.022} />
      <mesh position={[0, 0.02, 0]} material={frameM}><boxGeometry args={[1.8, 0.04, 0.4]} /></mesh>
      <mesh position={[0, 1.2, 0]} material={M('#c9a77c', { roughness: 0.95 })} castShadow><boxGeometry args={[1.62, 1.0, 0.04]} /></mesh>
      <group position={[0, 1.2, 0.03]}>
        <lineSegments geometry={thread}><lineBasicMaterial color="#e5674f" /></lineSegments>
        {NODES.map(([x, y], i) => <mesh key={i} ref={(m) => { if (m) nodes.current[i] = m; }} position={[x, y, 0.035]}><sphereGeometry args={[0.032, 12, 10]} /><meshBasicMaterial color="#9aa3ad" toneMapped={false} /></mesh>)}
        {[[-0.62, 0.28], [0.64, 0.36], [0.02, 0.0], [-0.2, -0.36], [0.46, -0.08]].map(([x, y], i) => <mesh key={`c${i}`} position={[x + 0.13, y - 0.07, 0.025]} rotation={[0, 0, (i % 2 ? 1 : -1) * 0.05]}><planeGeometry args={[0.22, 0.14]} /><meshStandardMaterial map={card} roughness={0.9} /></mesh>)}
      </group>
    </group>
  );
}

/* ───────── Ava: review stand ───────── */
function drawReview(c: CanvasRenderingContext2D, w: number, h: number, ticks: number, label: string, color: string) {
  c.fillStyle = '#fffdf8'; c.fillRect(0, 0, w, h); c.fillStyle = NAVY; c.font = '700 30px "Plus Jakarta Sans Variable", system-ui'; c.fillText('Review', 28, 50);
  c.fillStyle = color; c.beginPath(); c.arc(w - 40, 40, 12, 0, Math.PI * 2); c.fill();
  const rows = ['Claims match the site', 'Evidence quoted', 'Tone and voice', 'Platform rules', 'Length and format'];
  rows.forEach((r, i) => { const y = 100 + i * 64; c.strokeStyle = 'rgba(10,22,35,.35)'; c.lineWidth = 3; c.strokeRect(28, y - 22, 30, 30);
    if (i < ticks) { c.strokeStyle = '#1b7a6c'; c.lineWidth = 5; c.beginPath(); c.moveTo(33, y - 8); c.lineTo(42, y + 2); c.lineTo(55, y - 16); c.stroke(); }
    c.fillStyle = i < ticks ? NAVY : 'rgba(10,22,35,.55)'; c.font = '500 24px "Plus Jakarta Sans Variable", system-ui'; c.fillText(r, 76, y); });
  c.fillStyle = 'rgba(10,22,35,.6)'; c.font = '500 20px "Plus Jakarta Sans Variable", system-ui'; c.fillText(label.slice(0, 36), 28, h - 24);
}
function AvaStation() {
  const tex = useMemo(() => canvasTexture(512, 440, (c, w, h) => drawReview(c, w, h, 0, 'Idle', STATUS_META.idle.color)), []);
  const lamp = useRef<THREE.MeshBasicMaterial>(null!); const tick = useRef({ n: -1, last: 0 });
  useFrame(({ clock }) => {
    const st = statusOf('ava'); const meta = STATUS_META[st]; const busy = BUSY.has(st); const t = now(clock);
    // While Ava is reviewing, the checklist steps through as a sign of work in progress (not a result); at rest it is clear.
    const n = busy ? Math.floor(t / 1.2) % 6 : st === 'celebrating' ? 5 : 0;
    if (n !== tick.current.n) { tick.current.n = n; const cap = useStore.getState().presence.ava?.caption; redraw(tex, (c, w, h) => drawReview(c, w, h, n, busy && cap ? cap : meta.label, meta.color)); }
    if (lamp.current) lamp.current.color.set(meta.color);
  });
  const d = deskOf('ava'); if (!d) return null;
  return (
    <group position={[d.x + 1.25, 0, d.z + 0.05]} rotation={[0, -0.4, 0]}>
      <Leg p={[0, 0.55, 0]} h={1.1} r={0.025} />
      <mesh position={[0, 0.02, 0]} material={frameM}><cylinderGeometry args={[0.22, 0.24, 0.04, 24]} /></mesh>
      <mesh position={[0, 1.32, 0]} rotation={[-0.08, 0, 0]} material={frameM} castShadow><boxGeometry args={[0.66, 0.58, 0.035]} /></mesh>
      <mesh position={[0, 1.32, 0.02]} rotation={[-0.08, 0, 0]}><planeGeometry args={[0.6, 0.52]} /><meshStandardMaterial map={tex} roughness={0.85} /></mesh>
      <mesh position={[0, 1.66, -0.02]}><sphereGeometry args={[0.035, 14, 10]} /><meshBasicMaterial ref={lamp} color={MINT} toneMapped={false} /></mesh>
    </group>
  );
}

/* ───────── Leo: camera rig, softbox and edit monitor ───────── */
function drawEdit(c: CanvasRenderingContext2D, w: number, h: number, play: number) {
  c.fillStyle = '#111c28'; c.fillRect(0, 0, w, h); c.fillStyle = '#1d2c3c'; c.fillRect(16, 16, w * 0.6, h * 0.52);
  c.fillStyle = SUN; c.globalAlpha = 0.85; c.beginPath(); c.arc(16 + w * 0.3, 16 + h * 0.26, 30, 0, Math.PI * 2); c.fill(); c.globalAlpha = 1;
  const tracks = [[SKY, [0.0, 0.32, 0.36, 0.7, 0.74, 1]], [MINT, [0.05, 0.6, 0.62, 0.95]], [APRICOT, [0.1, 0.4, 0.5, 0.85]]] as const;
  tracks.forEach(([col, segs], r) => { const y = h * 0.64 + r * 26; for (let i = 0; i < segs.length; i += 2) { c.fillStyle = col; c.fillRect(16 + segs[i] * (w - 32), y, (segs[i + 1] - segs[i]) * (w - 32) - 3, 18); } });
  c.fillStyle = '#e5674f'; c.fillRect(16 + play * (w - 32), h * 0.6, 3, h * 0.36);
}
function LeoStation() {
  const tex = useMemo(() => canvasTexture(400, 250, (c, w, h) => drawEdit(c, w, h, 0)), []);
  const tally = useRef<THREE.MeshBasicMaterial>(null!); const head = useRef<THREE.Group>(null!); const last = useRef(0);
  useFrame(({ clock }) => {
    const busy = BUSY.has(statusOf('leo')); const t = now(clock);
    if (tally.current) { tally.current.color.set(busy ? (Math.sin(t * 5) > 0 ? '#ff3b30' : '#5a1410') : '#3a3f46'); }
    if (head.current) head.current.rotation.y = busy ? Math.sin(t * 0.6) * 0.18 : 0;
    if (busy && t - last.current > 0.12) { last.current = t; redraw(tex, (c, w, h) => drawEdit(c, w, h, (t * 0.08) % 1)); }
  });
  const d = deskOf('leo'); if (!d) return null;
  return (
    <group position={[d.x + 1.35, 0, d.z + 0.5]} rotation={[0, -0.9, 0]}>
      {/* tripod */}
      {[0, 2.1, 4.2].map((a) => <Leg key={a} p={[Math.sin(a) * 0.18, 0.62, Math.cos(a) * 0.18]} h={1.26} r={0.014} rot={[Math.cos(a) * 0.28, 0, -Math.sin(a) * 0.28]} />)}
      <group ref={head} position={[0, 1.3, 0]}>
        <mesh material={M('#1b2a3a', { roughness: 0.4, metalness: 0.3 })} castShadow><boxGeometry args={[0.22, 0.15, 0.13]} /></mesh>
        <mesh position={[0, 0, 0.12]} rotation={[Math.PI / 2, 0, 0]} material={M('#0a1623', { roughness: 0.25, metalness: 0.6 })}><cylinderGeometry args={[0.055, 0.065, 0.12, 20]} /></mesh>
        <mesh position={[0.07, 0.09, 0.0]}><sphereGeometry args={[0.018, 10, 8]} /><meshBasicMaterial ref={tally} color="#3a3f46" toneMapped={false} /></mesh>
      </group>
      {/* softbox */}
      <group position={[-0.75, 0, -0.35]}>
        <Leg p={[0, 0.8, 0]} h={1.6} r={0.016} />
        <mesh position={[0, 1.62, 0.04]} rotation={[0.15, 0.5, 0]} material={M('#20262d', { roughness: 0.8 })}><boxGeometry args={[0.5, 0.5, 0.16]} /></mesh>
        <mesh position={[0.04, 1.63, 0.13]} rotation={[0.15, 0.5, 0]}><planeGeometry args={[0.44, 0.44]} /><meshBasicMaterial color="#fff6e5" toneMapped={false} /></mesh>
      </group>
      {/* edit monitor on a cart */}
      <group position={[0.7, 0, -0.45]} rotation={[0, 0.5, 0]}>
        <mesh position={[0, 0.45, 0]} material={steel}><boxGeometry args={[0.6, 0.04, 0.4]} /></mesh>
        <mesh position={[0, 0.85, 0]} material={steel}><boxGeometry args={[0.6, 0.04, 0.4]} /></mesh>
        {[-0.27, 0.27].map((x) => [-0.17, 0.17].map((z) => <Leg key={`${x}${z}`} p={[x, 0.43, z]} h={0.86} r={0.012} />))}
        <mesh position={[0, 1.12, 0]} material={frameM} castShadow><boxGeometry args={[0.58, 0.38, 0.03]} /></mesh>
        <mesh position={[0, 1.12, 0.017]}><planeGeometry args={[0.54, 0.34]} /><meshBasicMaterial map={tex} toneMapped={false} /></mesh>
      </group>
    </group>
  );
}

export function Stations() {
  const ids = useStore((s) => s.order.join(','));
  const has = (id: string) => ids.split(',').includes(id);
  return <group>{has('mira') && <MiraStation />}{has('noah') && <NoahStation />}{has('ava') && <AvaStation />}{has('leo') && <LeoStation />}</group>;
}
