import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { DESK_SLOTS, DESK_SIZE, SEAT_LOCAL, type AgentDto } from '@foundry/shared';
import { FURN, Prop, SC } from './models';
import { useStore } from '../store';
import { canvasTexture, redraw, wrapText } from './materials';
import { STATUS_META } from './status';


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

const H = 0.79;
/** One workstation built from CC0 Kenney Furniture Kit models. Monitors show live agent state (real presence + task queue). */
export function Desk({ slot, agent }: { slot: number; agent?: AgentDto }) {
  const d = DESK_SLOTS[slot]; const { w } = DESK_SIZE;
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
  const accent = agent?.appearance.accent ?? '#7c8aa8';
  return (
    <group position={[d.x, 0, d.z]} rotation={[0, d.rot, 0]} onClick={select}>
      <Prop file={FURN('desk')} s={SC} pos={[-w / 4, 0, 0]} /><Prop file={FURN('desk')} s={SC} pos={[w / 4, 0, 0]} mirror />
      <Prop file={FURN('chairDesk')} s={SC} pos={[SEAT_LOCAL.x, 0, SEAT_LOCAL.z - 0.12]} rot={0.2} />
      {/* monitors face the room so their screens read from the default camera */}
      <Prop file={FURN('computerScreen')} s={2.1} pos={[0.28, H, -0.12]} rot={0.3}><mesh position={[0, 0.172, 0.0535]}><planeGeometry args={[0.352, 0.206]} /><meshBasicMaterial map={main} toneMapped={false} /></mesh></Prop>
      <Prop file={FURN('computerScreen')} s={1.8} pos={[1.12, H, -0.14]} rot={0.1}><mesh position={[0, 0.172, 0.0535]}><planeGeometry args={[0.352, 0.206]} /><meshBasicMaterial map={side} toneMapped={false} /></mesh></Prop>
      <Prop file={FURN('computerKeyboard')} s={2.2} pos={[-0.85, H, 0.02]} rot={0.14} />
      <Prop file={FURN('books')} s={2.4} pos={[1.38, H, 0.12]} rot={-0.3} />
      <Prop file={FURN('plantSmall1')} s={3.2} pos={[-1.38, H, -0.12]} />
      <Prop file={FURN('lampSquareTable')} s={1.8} pos={[0.72, H, -0.28]} />
      {/* identity strip along the desk front + live status underglow (colour = real presence status) */}
      <mesh position={[0, H - 0.03, 0.43]}><boxGeometry args={[w - 0.08, 0.025, 0.02]} /><meshBasicMaterial color={accent} toneMapped={false} /></mesh>
      <mesh position={[0, 0.02, 0.1]} rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[w - 0.3, 0.8]} /><meshBasicMaterial ref={glow} color="#6c8ab0" toneMapped={false} transparent opacity={agent ? 0.28 : 0.08} depthWrite={false} /></mesh>
    </group>
  );
}
