import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { DESK_SLOTS, type AgentDto } from '@foundry/shared';
import { useStore } from '../store';
import { canvasTexture, redraw, wrapText } from './materials';
import { STATUS_META } from './status';

const wood = new THREE.MeshStandardMaterial({ color: '#8a5a3b', roughness: 0.6 });
const woodDark = new THREE.MeshStandardMaterial({ color: '#5a3a26', roughness: 0.7 });
const metal = new THREE.MeshStandardMaterial({ color: '#2b2d3a', roughness: 0.4, metalness: 0.6 });
const black = new THREE.MeshStandardMaterial({ color: '#10111a', roughness: 0.5 });
const chairMat = new THREE.MeshStandardMaterial({ color: '#2f2b4a', roughness: 0.8 });

function drawMain(ctx: CanvasRenderingContext2D, w: number, h: number, agent: AgentDto | undefined) {
  const st = useStore.getState(); ctx.fillStyle = '#070a18'; ctx.fillRect(0, 0, w, h);
  if (!agent) { ctx.fillStyle = '#1e2442'; ctx.font = '600 22px system-ui'; ctx.fillText('EMPTY WORKSTATION', 18, 40); return; }
  const p = st.presence[agent.id]; const meta = STATUS_META[p?.status ?? 'idle']; const task = p?.taskId ? st.workflows[p.workflowId ?? '']?.tasks.find((t) => t.id === p.taskId) : undefined;
  ctx.fillStyle = agent.appearance.accent; ctx.fillRect(0, 0, w, 34); ctx.fillStyle = '#0b0a1f'; ctx.font = '700 20px system-ui'; ctx.fillText(agent.name.toUpperCase(), 12, 24);
  ctx.textAlign = 'right'; ctx.font = '600 14px system-ui'; ctx.fillText(meta.label.toUpperCase(), w - 12, 23); ctx.textAlign = 'left';
  ctx.fillStyle = meta.color; ctx.beginPath(); ctx.arc(20, 58, 6, 0, 7); ctx.fill();
  ctx.fillStyle = '#e8e9ff'; ctx.font = '500 17px system-ui'; wrapText(ctx, p?.caption ?? '', 34, 64, w - 48, 22, 3);
  if (task) { ctx.fillStyle = '#8b8fb8'; ctx.font = '500 13px system-ui'; ctx.fillText(`${task.key} · ${task.kind}${task.attempt > 1 ? ` · attempt ${task.attempt}` : ''}`, 14, h - 36); ctx.fillStyle = '#1c2144'; ctx.fillRect(14, h - 26, w - 28, 10); ctx.fillStyle = agent.appearance.accent; ctx.fillRect(14, h - 26, (w - 28) * Math.max(0.04, task.progress), 10); }
}
function drawSide(ctx: CanvasRenderingContext2D, w: number, h: number, agent: AgentDto | undefined) {
  const st = useStore.getState(); ctx.fillStyle = '#070a18'; ctx.fillRect(0, 0, w, h); if (!agent) return;
  const tasks = Object.values(st.workflows).flatMap((wf) => wf.status === 'completed' || wf.status === 'cancelled' ? [] : wf.tasks).filter((t) => t.agentId === agent.id && t.kind !== 'plan').slice(0, 5);
  ctx.fillStyle = '#8b8fb8'; ctx.font = '700 13px system-ui'; ctx.fillText('QUEUE', 12, 22);
  if (!tasks.length) { ctx.fillStyle = '#30365e'; ctx.font = '500 15px system-ui'; ctx.fillText('No open tasks', 12, 52); return; }
  tasks.forEach((t, i) => { const y = 46 + i * 24; ctx.fillStyle = t.status === 'done' ? '#34d399' : t.status === 'running' ? '#a78bfa' : t.status === 'failed' ? '#f87171' : t.status === 'waiting_approval' ? '#fbbf24' : '#475077'; ctx.beginPath(); ctx.arc(18, y - 5, 5, 0, 7); ctx.fill(); ctx.fillStyle = '#d7d9ff'; ctx.font = '500 14px system-ui'; ctx.fillText(t.title.length > 22 ? `${t.title.slice(0, 21)}…` : t.title, 32, y); });
}

function Monitor({ tex, pos, rot = 0, size = [0.78, 0.46] }: { tex: THREE.CanvasTexture; pos: [number, number, number]; rot?: number; size?: [number, number] }) {
  return (
    <group position={pos} rotation={[0, rot, 0]}>
      <mesh material={black} castShadow><boxGeometry args={[size[0] + 0.05, size[1] + 0.05, 0.04]} /></mesh>
      <mesh position={[0, 0, 0.023]}><planeGeometry args={size} /><meshBasicMaterial map={tex} toneMapped={false} /></mesh>
      <mesh material={metal} position={[0, -size[1] / 2 - 0.08, -0.02]}><boxGeometry args={[0.07, 0.16, 0.05]} /></mesh>
      <mesh material={metal} position={[0, -size[1] / 2 - 0.16, 0]}><boxGeometry args={[0.28, 0.015, 0.18]} /></mesh>
    </group>
  );
}

export function Desk({ slot, agent }: { slot: number; agent?: AgentDto }) {
  const d = DESK_SLOTS[slot];
  const main = useMemo(() => canvasTexture(384, 224, (c, w, h) => drawMain(c, w, h, agent)), [agent?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const side = useMemo(() => canvasTexture(256, 192, (c, w, h) => drawSide(c, w, h, agent)), [agent?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!agent) return; let timer: ReturnType<typeof setTimeout> | null = null;
    const update = () => { timer = null; redraw(main, (c, w, h) => drawMain(c, w, h, agent)); redraw(side, (c, w, h) => drawSide(c, w, h, agent)); };
    const unsub = useStore.subscribe((s, prev) => { if (s.presence[agent.id] !== prev.presence[agent.id] || s.workflows !== prev.workflows) { if (!timer) timer = setTimeout(update, 250); } });
    return () => { unsub(); if (timer) clearTimeout(timer); };
  }, [agent, main, side]);
  const accent = agent?.appearance.accent ?? '#4c4f7a';
  const select = (e: { stopPropagation(): void }) => { if (agent) { e.stopPropagation(); useStore.getState().selectAgent(agent.id, false); } };
  return (
    <group position={[d.x, 0, d.z]} rotation={[0, d.rot, 0]} onClick={select}>
      <mesh position={[0, 0.74, 0]} material={wood} castShadow receiveShadow><boxGeometry args={[2.2, 0.06, 1]} /></mesh>
      <mesh position={[-1.02, 0.37, 0]} material={woodDark} castShadow><boxGeometry args={[0.06, 0.74, 0.9]} /></mesh>
      <mesh position={[1.02, 0.37, 0]} material={woodDark} castShadow><boxGeometry args={[0.06, 0.74, 0.9]} /></mesh>
      <mesh position={[0, 0.5, -0.43]} material={woodDark}><boxGeometry args={[2, 0.5, 0.04]} /></mesh>
      <mesh position={[-0.65, 0.4, 0.05]} material={woodDark} castShadow><boxGeometry args={[0.6, 0.62, 0.75]} /></mesh>
      {[0.55, 0.37, 0.19].map((y) => <mesh key={y} position={[-0.65, y, 0.43]} material={metal}><boxGeometry args={[0.5, 0.012, 0.01]} /></mesh>)}
      <mesh position={[0, 0.045, 0]}><boxGeometry args={[2.0, 0.02, 0.84]} /><meshBasicMaterial color={accent} toneMapped={false} transparent opacity={0.55} /></mesh>
      <Monitor tex={main} pos={[0.05, 1.12, -0.28]} rot={0.05} />
      <Monitor tex={side} pos={[0.82, 1.06, -0.18]} rot={-0.42} size={[0.5, 0.37]} />
      <mesh position={[0.05, 0.775, 0.2]} material={black}><boxGeometry args={[0.46, 0.02, 0.15]} /></mesh>
      <mesh position={[0.45, 0.775, 0.22]} material={black}><boxGeometry args={[0.06, 0.02, 0.1]} /></mesh>
      <mesh position={[-0.35, 0.82, 0.25]}><cylinderGeometry args={[0.05, 0.045, 0.1, 14]} /><meshStandardMaterial color="#e5e7eb" /></mesh>
      <mesh position={[-0.9, 0.78, -0.3]}><cylinderGeometry args={[0.06, 0.07, 0.05, 12]} /><meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={0.35} /></mesh>
      <group position={[0, 0, 0.95]}>
        <mesh position={[0, 0.46, 0]} material={chairMat} castShadow><boxGeometry args={[0.54, 0.08, 0.54]} /></mesh>
        <mesh position={[0, 0.82, 0.27]} material={chairMat} castShadow><boxGeometry args={[0.52, 0.62, 0.07]} /></mesh>
        <mesh position={[0, 0.24, 0]} material={metal}><cylinderGeometry args={[0.04, 0.04, 0.4, 8]} /></mesh>
        {[0, 1, 2, 3, 4].map((i) => <mesh key={i} position={[Math.cos((i / 5) * 6.28) * 0.2, 0.05, Math.sin((i / 5) * 6.28) * 0.2]} rotation={[0, -(i / 5) * 6.28, 0]} material={metal}><boxGeometry args={[0.4, 0.03, 0.05]} /></mesh>)}
      </group>
    </group>
  );
}
