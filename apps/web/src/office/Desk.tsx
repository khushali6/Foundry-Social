import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { DESK_SLOTS, DESK_SIZE, SEAT_LOCAL, type AgentDto } from '@foundry/shared';
import { useStore } from '../store';
import { canvasTexture, redraw, wrapText } from './materials';
import { STATUS_META } from './status';

const wood = new THREE.MeshStandardMaterial({ color: '#3a3f72', roughness: 0.32, metalness: 0.45 });
const woodDark = new THREE.MeshStandardMaterial({ color: '#171936', roughness: 0.5, metalness: 0.4 });
const woodFront = new THREE.MeshStandardMaterial({ color: '#202345', roughness: 0.45, metalness: 0.4 });
const metal = new THREE.MeshStandardMaterial({ color: '#2b2d3a', roughness: 0.4, metalness: 0.6 });
const black = new THREE.MeshStandardMaterial({ color: '#10111a', roughness: 0.5 });
const chairMat = new THREE.MeshStandardMaterial({ color: '#2f2b4a', roughness: 0.8 });

function drawMain(ctx: CanvasRenderingContext2D, w: number, h: number, agent: AgentDto | undefined) {
  const st = useStore.getState(); const g = ctx.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#12315a'); g.addColorStop(1, '#0b1a3c'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  if (!agent) { ctx.fillStyle = '#3a4a78'; ctx.font = '700 30px ui-monospace, monospace'; ctx.fillText('EMPTY DESK', 24, h / 2); return; }
  const p = st.presence[agent.id]; const meta = STATUS_META[p?.status ?? 'idle']; const task = p?.taskId ? st.workflows[p.workflowId ?? '']?.tasks.find((t) => t.id === p.taskId) : undefined;
  ctx.fillStyle = agent.appearance.accent; ctx.fillRect(0, 0, w, 50); ctx.fillStyle = '#0b0a1f'; ctx.font = '800 34px ui-monospace, monospace'; ctx.fillText(agent.name.toUpperCase(), 16, 36);
  ctx.textAlign = 'right'; ctx.font = '700 22px ui-monospace, monospace'; ctx.fillText(meta.label.toUpperCase(), w - 14, 34); ctx.textAlign = 'left';
  ctx.fillStyle = meta.color; ctx.fillRect(16, 74, 22, 22); ctx.fillStyle = '#f4f6ff'; ctx.font = '600 28px ui-monospace, monospace'; wrapText(ctx, p?.caption ?? '', 52, 94, w - 70, 34, 3);
  if (task) { ctx.fillStyle = '#9fb4e8'; ctx.font = '600 22px ui-monospace, monospace'; ctx.fillText(`${task.key} · ${task.kind}${task.attempt > 1 ? ` · try ${task.attempt}` : ''}`, 16, h - 40); }
}
function drawSide(ctx: CanvasRenderingContext2D, w: number, h: number, agent: AgentDto | undefined) {
  const st = useStore.getState(); const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#1a2850'); g.addColorStop(1, '#0c1330'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); if (!agent) return;
  const tasks = Object.values(st.workflows).flatMap((wf) => wf.status === 'completed' || wf.status === 'cancelled' ? [] : wf.tasks).filter((t) => t.agentId === agent.id && t.kind !== 'plan').slice(0, 4);
  ctx.fillStyle = '#9fb4e8'; ctx.font = '800 24px ui-monospace, monospace'; ctx.fillText('QUEUE', 14, 32);
  if (!tasks.length) { ctx.fillStyle = '#4a5c94'; ctx.font = '600 22px ui-monospace, monospace'; ctx.fillText('no open tasks', 14, 76); return; }
  tasks.forEach((t, i) => { const y = 52 + i * 34; ctx.fillStyle = t.status === 'done' ? '#34d399' : t.status === 'running' ? '#a78bfa' : t.status === 'failed' ? '#f87171' : t.status === 'waiting_approval' ? '#fbbf24' : '#5b6fa8'; ctx.fillRect(14, y, 22, 22); ctx.fillStyle = '#e8ecff'; ctx.font = '600 21px ui-monospace, monospace'; ctx.fillText(t.title.slice(0, 15), 46, y + 18); });
}

const YAW = Math.PI / 4;
function Monitor({ tex, pos, yaw = YAW, size = [0.92, 0.55] }: { tex: THREE.CanvasTexture; pos: [number, number, number]; yaw?: number; size?: [number, number] }) {
  return (
    <group position={pos} rotation={[0, yaw, 0]}>
      <mesh material={black} castShadow><boxGeometry args={[size[0] + 0.07, size[1] + 0.07, 0.05]} /></mesh>
      <mesh position={[0, 0, 0.03]}><planeGeometry args={size} /><meshBasicMaterial map={tex} toneMapped={false} /></mesh>
      <mesh material={metal} position={[0, -size[1] / 2 - 0.1, -0.03]}><boxGeometry args={[0.08, 0.2, 0.05]} /></mesh>
      <mesh material={metal} position={[0, -size[1] / 2 - 0.2, 0]}><boxGeometry args={[0.36, 0.02, 0.22]} /></mesh>
    </group>
  );
}
const H = 0.85;
export function Desk({ slot, agent }: { slot: number; agent?: AgentDto }) {
  const d = DESK_SLOTS[slot]; const { w, d: dp } = DESK_SIZE;
  const main = useMemo(() => canvasTexture(384, 224, (c, cw, ch) => drawMain(c, cw, ch, agent)), [agent?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const side = useMemo(() => canvasTexture(256, 192, (c, cw, ch) => drawSide(c, cw, ch, agent)), [agent?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const glow = useRef<THREE.MeshBasicMaterial>(null!);
  useEffect(() => {
    if (!agent) return; let timer: ReturnType<typeof setTimeout> | null = null;
    const update = () => { timer = null; redraw(main, (c, cw, ch) => drawMain(c, cw, ch, agent)); redraw(side, (c, cw, ch) => drawSide(c, cw, ch, agent)); if (glow.current) glow.current.color.set(STATUS_META[useStore.getState().presence[agent.id]?.status ?? 'idle'].color); };
    const unsub = useStore.subscribe((s, prev) => { if (s.presence[agent.id] !== prev.presence[agent.id] || s.workflows !== prev.workflows) { if (!timer) timer = setTimeout(update, 250); } });
    update();
    return () => { unsub(); if (timer) clearTimeout(timer); };
  }, [agent, main, side]);
  const select = (e: { stopPropagation(): void }) => { if (agent) { e.stopPropagation(); useStore.getState().selectAgent(agent.id, false); } };
  const hasAgent = !!agent;
  return (
    <group position={[d.x, 0, d.z]} rotation={[0, d.rot, 0]} onClick={select}>
      {/* top, end panels, modesty panel, drawers */}
      <mesh position={[0, H, 0]} material={wood} castShadow receiveShadow><boxGeometry args={[w, 0.08, dp]} /></mesh>
      <mesh position={[0, H - 0.04, dp / 2]} material={woodFront}><boxGeometry args={[w, 0.06, 0.03]} /></mesh>
      <mesh position={[-w / 2 + 0.04, H / 2, 0]} material={woodDark} castShadow><boxGeometry args={[0.07, H, dp - 0.1]} /></mesh>
      <mesh position={[0, H * 0.6, -dp / 2 + 0.1]} material={woodDark}><boxGeometry args={[w - 0.1, H * 0.55, 0.04]} /></mesh>
      <mesh position={[w / 2 - 0.5, H / 2 - 0.02, 0.0]} material={woodFront} castShadow><boxGeometry args={[0.95, H - 0.08, dp - 0.14]} /></mesh>
      {[0.62, 0.42, 0.22].map((y) => <mesh key={y} position={[w / 2 - 0.5, y, dp / 2 - 0.06]} material={metal}><boxGeometry args={[0.7, 0.025, 0.02]} /></mesh>)}
      <mesh position={[0, H + 0.045, dp / 2 + 0.005]}><boxGeometry args={[w, 0.018, 0.02]} /><meshBasicMaterial color={agent?.appearance.accent ?? '#4c4f7a'} toneMapped={false} /></mesh>
      {/* status underglow: colour comes from the live presence status */}
      <mesh position={[-0.3, 0.05, 0.05]} rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[w - 1.5, dp - 0.3]} /><meshBasicMaterial ref={glow} color="#4c4f7a" toneMapped={false} transparent opacity={hasAgent ? 0.4 : 0.12} depthWrite={false} /></mesh>
      {/* tower PC */}
      <mesh position={[-w / 2 + 0.5, 0.3, 0.05]} material={black} castShadow><boxGeometry args={[0.32, 0.55, 0.5]} /></mesh>
      {/* monitors face the camera diagonal so their screens read in the isometric view */}
      <Monitor tex={main} pos={[0.12, H + 0.5, -0.12]} />
      <Monitor tex={side} pos={[1.05, H + 0.44, -0.2]} yaw={YAW + 0.12} size={[0.62, 0.46]} />
      {/* keyboard, mouse, mug, lamp, paper */}
      <mesh position={[-0.35, H + 0.05, 0.3]} rotation={[0, YAW * 0.35, 0]} material={black}><boxGeometry args={[0.62, 0.03, 0.2]} /></mesh>
      <mesh position={[0.1, H + 0.05, 0.36]} material={black}><boxGeometry args={[0.1, 0.03, 0.15]} /></mesh>
      <mesh position={[-1.15, H + 0.11, 0.1]}><cylinderGeometry args={[0.07, 0.065, 0.14, 12]} /><meshStandardMaterial color="#e5e7eb" /></mesh>
      <mesh position={[-1.1, H + 0.05, 0.35]} rotation={[0, 0.3, 0]}><boxGeometry args={[0.32, 0.02, 0.42]} /><meshStandardMaterial color="#e8e4d8" /></mesh>
      <mesh position={[1.25, H + 0.12, 0.28]}><cylinderGeometry args={[0.03, 0.05, 0.24, 8]} /><meshStandardMaterial color={agent?.appearance.accent ?? '#7c7fa8'} emissive={agent?.appearance.accent ?? '#7c7fa8'} emissiveIntensity={0.5} /></mesh>
      {/* chair behind the desk, under the sprite */}
      <group position={[SEAT_LOCAL.x, 0, SEAT_LOCAL.z]}>
        <mesh position={[0, 0.42, 0.05]} material={chairMat} castShadow><boxGeometry args={[0.7, 0.1, 0.62]} /></mesh>
        <mesh position={[0, 0.98, -0.34]} material={chairMat} castShadow><boxGeometry args={[0.66, 0.9, 0.1]} /></mesh>
        <mesh position={[0, 0.22, 0.05]} material={metal}><cylinderGeometry args={[0.05, 0.05, 0.36, 8]} /></mesh>
        {[0, 1, 2, 3, 4].map((i) => <mesh key={i} position={[Math.cos((i / 5) * 6.28) * 0.26, 0.05, 0.05 + Math.sin((i / 5) * 6.28) * 0.26]} rotation={[0, -(i / 5) * 6.28, 0]} material={metal}><boxGeometry args={[0.5, 0.04, 0.06]} /></mesh>)}
      </group>
    </group>
  );
}
