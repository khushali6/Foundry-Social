import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { DESK_SLOTS, DESK_SIZE, SEAT_LOCAL, type AgentDto } from '@foundry/shared';
import { DeskFrame, DeskLamp, DeskPlant, Keyboard, Monitor, Mug, OfficeChair, Papers } from './furniture';
import { useStore } from '../store';
import { canvasTexture, redraw, wrapText } from './materials';
import { STATUS_META } from './status';


function drawMain(ctx: CanvasRenderingContext2D, w: number, h: number, agent: AgentDto | undefined) {
  const st = useStore.getState(); const g = ctx.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#f7f7f3'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  if (!agent) { ctx.fillStyle = '#6d6868'; ctx.font = '700 30px "Plus Jakarta Sans Variable", system-ui'; ctx.fillText('EMPTY DESK', 24, h / 2); return; }
  const p = st.presence[agent.id]; const meta = STATUS_META[p?.status ?? 'idle']; const task = p?.taskId ? st.workflows[p.workflowId ?? '']?.tasks.find((t) => t.id === p.taskId) : undefined;
  ctx.fillStyle = agent.appearance.accent; ctx.fillRect(0, 0, w, 50); ctx.fillStyle = '#1a1a1a'; ctx.font = '800 34px "Plus Jakarta Sans Variable", system-ui'; ctx.fillText(agent.name.toUpperCase(), 16, 36);
  ctx.textAlign = 'right'; ctx.font = '700 22px "Plus Jakarta Sans Variable", system-ui'; ctx.fillText(meta.label.toUpperCase(), w - 14, 34); ctx.textAlign = 'left';
  ctx.fillStyle = meta.color; ctx.fillRect(16, 74, 22, 22); ctx.fillStyle = '#1a1a1a'; ctx.font = '600 28px "Plus Jakarta Sans Variable", system-ui'; wrapText(ctx, p?.caption ?? '', 52, 94, w - 70, 34, 3);
  if (task) { ctx.fillStyle = '#4d4d4d'; ctx.font = '600 22px "Plus Jakarta Sans Variable", system-ui'; ctx.fillText(`${task.key} · ${task.kind}${task.attempt > 1 ? ` · try ${task.attempt}` : ''}`, 16, h - 40); }
}
function drawSide(ctx: CanvasRenderingContext2D, w: number, h: number, agent: AgentDto | undefined) {
  const st = useStore.getState(); const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#f7f7f3'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); if (!agent) return;
  const tasks = Object.values(st.workflows).flatMap((wf) => wf.status === 'completed' || wf.status === 'cancelled' ? [] : wf.tasks).filter((t) => t.agentId === agent.id && t.kind !== 'plan').slice(0, 4);
  ctx.fillStyle = '#4d4d4d'; ctx.font = '800 24px "Plus Jakarta Sans Variable", system-ui'; ctx.fillText('QUEUE', 14, 32);
  if (!tasks.length) { ctx.fillStyle = '#6d6868'; ctx.font = '600 22px "Plus Jakarta Sans Variable", system-ui'; ctx.fillText('no open tasks', 14, 76); return; }
  tasks.forEach((t, i) => { const y = 52 + i * 34; ctx.fillStyle = t.status === 'done' ? '#304801' : t.status === 'running' ? '#505cf9' : t.status === 'failed' ? '#c4320a' : t.status === 'waiting_approval' ? '#ffba09' : '#d4d4d0'; ctx.fillRect(14, y, 22, 22); ctx.fillStyle = '#1a1a1a'; ctx.font = '600 21px "Plus Jakarta Sans Variable", system-ui'; ctx.fillText(t.title.slice(0, 15), 46, y + 18); });
}

/** One real-scale workstation (metres). The worker sits on −z facing +z; monitors show live agent state (presence + task queue). */
export function Desk({ slot, agent }: { slot: number; agent?: AgentDto }) {
  const d = DESK_SLOTS[slot]; const { w } = DESK_SIZE;
  const main = useMemo(() => canvasTexture(640, 380, (c, cw, ch) => drawMain(c, cw, ch, agent)), [agent?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const side = useMemo(() => canvasTexture(640, 380, (c, cw, ch) => drawSide(c, cw, ch, agent)), [agent?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const glow = useRef<THREE.MeshBasicMaterial>(null!);
  useEffect(() => {
    if (!agent) return; let timer: ReturnType<typeof setTimeout> | null = null;
    const update = () => { timer = null; redraw(main, (c, cw, ch) => drawMain(c, cw, ch, agent)); redraw(side, (c, cw, ch) => drawSide(c, cw, ch, agent)); if (glow.current) glow.current.color.set(STATUS_META[useStore.getState().presence[agent.id]?.status ?? 'idle'].color); };
    const unsub = useStore.subscribe((s, prev) => { if (s.presence[agent.id] !== prev.presence[agent.id] || s.workflows !== prev.workflows) { if (!timer) timer = setTimeout(update, 250); } });
    update();
    return () => { unsub(); if (timer) clearTimeout(timer); };
  }, [agent, main, side]);
  const select = (e: { stopPropagation(): void }) => { if (agent) { e.stopPropagation(); useStore.getState().selectAgent(agent.id, false); } };
  const accent = agent?.appearance.accent ?? '#7c8aa8'; const H = 0.75;
  return (
    <group position={[d.x, 0, d.z]} rotation={[0, d.rot, 0]} onClick={select}>
      <DeskFrame />
      <OfficeChair p={[SEAT_LOCAL.x, 0, SEAT_LOCAL.z - 0.06]} />
      <Monitor p={[-0.26, H, 0.18]} rotY={0.2} screen={main} />
      <Monitor p={[0.42, H, 0.14]} rotY={-0.42} screen={side} scale={0.85} />
      <Keyboard p={[-0.08, H, -0.2]} />
      <Mug p={[-0.62, H, -0.12]} />
      <Papers p={[0.55, H, -0.18]} rotY={-0.2} />
      <DeskLamp p={[-0.66, H, 0.22]} rotY={0.6} />
      <DeskPlant p={[0.7, H, 0.25]} />
      {/* identity strip on the modesty panel (faces the room) + live status underglow (colour = real presence status) */}
      <mesh position={[0, 0.44, DESK_SIZE.d / 2 - 0.07]}><boxGeometry args={[w - 0.3, 0.012, 0.004]} /><meshBasicMaterial color={accent} toneMapped={false} /></mesh>
      <mesh position={[0, 0.006, -0.1]} rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[w + 0.2, 1.5]} /><meshBasicMaterial ref={glow} color="#ffba09" toneMapped={false} transparent opacity={agent ? 0.05 : 0.02} depthWrite={false} /></mesh>
    </group>
  );
}
