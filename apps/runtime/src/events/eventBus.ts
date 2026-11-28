import { EventEmitter } from 'node:events';
import type { EventType, FoundryEvent } from '@foundry/shared';
import type { DB } from '../db/database.js';
import { newId, nowIso, safeJson } from '../util/ids.js';

export interface EmitInput { type: EventType; workflowId?: string | null; taskId?: string | null; agentId?: string | null; payload?: Record<string, unknown> }

/** Every event is persisted first (so the UI can replay after reconnect/refresh), then fanned out to live subscribers. */
export class EventBus {
  private emitter = new EventEmitter();
  private insert;
  constructor(private db: DB) {
    this.emitter.setMaxListeners(200);
    this.insert = db.prepare('INSERT INTO execution_events (id, ts, type, workflow_id, task_id, agent_id, payload) VALUES (?,?,?,?,?,?,?)');
  }
  emit(e: EmitInput): FoundryEvent {
    const id = newId('evt');
    const ts = nowIso();
    const payload = e.payload ?? {};
    const info = this.insert.run(id, ts, e.type, e.workflowId ?? null, e.taskId ?? null, e.agentId ?? null, JSON.stringify(payload));
    const ev: FoundryEvent = { seq: Number(info.lastInsertRowid), id, ts, type: e.type, workflowId: e.workflowId ?? null, taskId: e.taskId ?? null, agentId: e.agentId ?? null, payload };
    this.emitter.emit('event', ev);
    return ev;
  }
  subscribe(fn: (e: FoundryEvent) => void): () => void {
    this.emitter.on('event', fn);
    return () => this.emitter.off('event', fn);
  }
  /** Wait for the first future event matching a predicate (used by tests and a few coordination points). */
  waitFor(pred: (e: FoundryEvent) => boolean, timeoutMs = 10_000): Promise<FoundryEvent> {
    return new Promise((resolve, reject) => {
      const off = this.subscribe((e) => { if (pred(e)) { clearTimeout(t); off(); resolve(e); } });
      const t = setTimeout(() => { off(); reject(new Error('waitFor timeout')); }, timeoutMs);
    });
  }
  since(afterSeq: number, limit = 1000, filter?: { workflowId?: string; agentId?: string; types?: string[] }): FoundryEvent[] {
    const where: string[] = ['seq > ?']; const args: unknown[] = [afterSeq];
    if (filter?.workflowId) { where.push('workflow_id = ?'); args.push(filter.workflowId); }
    if (filter?.agentId) { where.push('agent_id = ?'); args.push(filter.agentId); }
    if (filter?.types?.length) { where.push(`type IN (${filter.types.map(() => '?').join(',')})`); args.push(...filter.types); }
    const rows = this.db.prepare(`SELECT * FROM execution_events WHERE ${where.join(' AND ')} ORDER BY seq ASC LIMIT ?`).all(...args, limit) as Record<string, string | number | null>[];
    return rows.map(rowToEvent);
  }
  recent(limit = 200, filter?: { workflowId?: string; agentId?: string }): FoundryEvent[] {
    const where: string[] = ['1=1']; const args: unknown[] = [];
    if (filter?.workflowId) { where.push('workflow_id = ?'); args.push(filter.workflowId); }
    if (filter?.agentId) { where.push('agent_id = ?'); args.push(filter.agentId); }
    const rows = this.db.prepare(`SELECT * FROM execution_events WHERE ${where.join(' AND ')} ORDER BY seq DESC LIMIT ?`).all(...args, limit) as Record<string, string | number | null>[];
    return rows.map(rowToEvent).reverse();
  }
  lastSeq(): number { return (this.db.prepare('SELECT COALESCE(MAX(seq),0) AS s FROM execution_events').get() as { s: number }).s; }
}
function rowToEvent(r: Record<string, string | number | null>): FoundryEvent {
  return { seq: r.seq as number, id: r.id as string, ts: r.ts as string, type: r.type as FoundryEvent['type'], workflowId: (r.workflow_id as string) ?? null, taskId: (r.task_id as string) ?? null, agentId: (r.agent_id as string) ?? null, payload: safeJson(r.payload as string, {}) };
}
