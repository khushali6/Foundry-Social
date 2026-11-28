import type { MessageDto, MessageType } from '@foundry/shared';
import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import type { AgentStore } from '../agents/agentStore.js';
import type { PresenceService } from './presence.js';
import type { SettingsService } from './settings.js';
import { newId, nowIso, safeJson, truncate } from '../util/ids.js';
import { FoundryError } from '../errors.js';
import type { TraceService } from './trace.js';

export interface SendInput {
  workflowId?: string | null; taskId?: string | null; from: string; to: string; type: MessageType; content: string;
  contextRefs?: MessageDto['contextRefs']; inReplyTo?: string | null; animate?: boolean;
}
/** Chatter types are capped per workflow to prevent endless agent-to-agent conversations. */
const CHATTER: ReadonlySet<MessageType> = new Set(['help_request', 'help_response', 'info']);
/** Messages after which the sender physically walks over to the recipient's desk. */
const VISIT: ReadonlySet<MessageType> = new Set(['task_completed', 'review_request', 'feedback']);

const toDto = (r: Record<string, any>): MessageDto => ({ id: r.id, workflowId: r.workflow_id, taskId: r.task_id, from: r.from_id, to: r.to_id, type: r.type, content: r.content, contextRefs: safeJson(r.context_refs, []), createdAt: r.created_at, inReplyTo: r.in_reply_to });

export class MessageService {
  constructor(private db: DB, private bus: EventBus, private agents: AgentStore, private presence: PresenceService, private settings: SettingsService, private traces: TraceService | null = null) {}

  chatterCount(workflowId: string | null | undefined, taskId?: string | null, from?: string): number {
    if (!workflowId) return 0;
    const types = [...CHATTER];
    const q = `SELECT COUNT(*) n FROM agent_messages WHERE workflow_id=? AND type IN (${types.map(() => '?').join(',')})${taskId ? ' AND task_id=?' : ''}${from ? ' AND from_id=?' : ''}`;
    const args: unknown[] = [workflowId, ...types]; if (taskId) args.push(taskId); if (from) args.push(from);
    return (this.db.prepare(q).get(...args) as { n: number }).n;
  }

  send(i: SendInput): MessageDto {
    if (CHATTER.has(i.type) && i.workflowId && i.from !== 'user') {
      if (this.chatterCount(i.workflowId) >= this.settings.get().maxMessagesPerWorkflow) throw new FoundryError('tool_failure', 'Agent message limit reached for this workflow (conversation-loop protection)');
    }
    const id = newId('msg');
    this.db.prepare('INSERT INTO agent_messages (id,workflow_id,task_id,from_id,to_id,type,content,context_refs,in_reply_to,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(id, i.workflowId ?? null, i.taskId ?? null, i.from, i.to, i.type, i.content, JSON.stringify(i.contextRefs ?? []), i.inReplyTo ?? null, nowIso());
    const dto = this.get(id)!;
    if (this.traces && i.workflowId) this.traces.point({ traceId: i.workflowId, parentId: this.traces.parentFor(i.workflowId, i.taskId), kind: 'message', name: `${i.from} → ${i.to} · ${i.type}`, workflowId: i.workflowId, taskId: i.taskId, agentId: i.from === 'user' || i.from === 'system' ? null : i.from, input: { from: i.from, to: i.to, type: i.type, content: i.content, contextRefs: i.contextRefs ?? [] } });
    this.bus.emit({ type: 'agent.message_created', workflowId: i.workflowId, taskId: i.taskId, agentId: i.from === 'user' || i.from === 'system' ? null : i.from, payload: { message: dto } });
    if (i.animate !== false) this.animate(dto);
    return dto;
  }
  /** Visual side-effects of a real message: speaker talks, listener listens, handoffs walk to the colleague's desk. */
  private animate(m: MessageDto) {
    const fromA = this.agents.get(m.from); const toA = this.agents.get(m.to);
    const preview = truncate(m.content.replace(/\s+/g, ' '), 70);
    const ms = this.presence.dwellMs;
    if (fromA && ms > 0) {
      const visit = VISIT.has(m.type) && toA && toA.id !== fromA.id;
      this.presence.transient(fromA.id, { status: m.type === 'task_completed' || m.type === 'review_request' ? 'presenting' : 'talking', caption: toA ? `To ${toA.name}: ${preview}` : preview, ...(visit ? { moveTo: `near:${toA!.deskSlot}` } : {}) }, ms);
    }
    if (toA && fromA && toA.id !== fromA.id && ms > 0 && this.presence.get(toA.id).status === 'idle') {
      this.presence.transient(toA.id, { status: 'listening', caption: `Listening to ${fromA.name}…` }, ms);
    }
  }
  get(id: string): MessageDto | null { const r = this.db.prepare('SELECT * FROM agent_messages WHERE id=?').get(id) as Record<string, any> | undefined; return r ? toDto(r) : null; }
  list(f: { workflowId?: string; taskId?: string; agentId?: string; limit?: number } = {}): MessageDto[] {
    const where = ['1=1']; const args: unknown[] = [];
    if (f.workflowId) { where.push('workflow_id=?'); args.push(f.workflowId); }
    if (f.taskId) { where.push('task_id=?'); args.push(f.taskId); }
    if (f.agentId) { where.push('(from_id=? OR to_id=?)'); args.push(f.agentId, f.agentId); }
    const rows = this.db.prepare(`SELECT * FROM agent_messages WHERE ${where.join(' AND ')} ORDER BY created_at DESC, rowid DESC LIMIT ?`).all(...args, f.limit ?? 200) as Record<string, any>[];
    return rows.map(toDto).reverse();
  }
  /** Messages an agent should see as context for a task: addressed to it (or broadcast) in this workflow, bounded. */
  inboxFor(agentId: string, workflowId: string, limit = 8): MessageDto[] {
    const rows = this.db.prepare(`SELECT * FROM agent_messages WHERE workflow_id=? AND (to_id=? OR to_id='all') AND type IN ('feedback','help_response','info','user_instruction','user_reply','escalation') ORDER BY created_at DESC, rowid DESC LIMIT ?`).all(workflowId, agentId, limit) as Record<string, any>[];
    return rows.map(toDto).reverse();
  }
  markRead(ids: string[]) { const st = this.db.prepare('UPDATE agent_messages SET read_at=? WHERE id=? AND read_at IS NULL'); for (const id of ids) st.run(nowIso(), id); }
}
