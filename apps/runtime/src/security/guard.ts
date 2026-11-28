import type { SecurityEventDto } from '@foundry/shared';
import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import type { TraceService } from '../services/trace.js';
import { newId, nowIso, safeJson } from '../util/ids.js';
import { redact } from './redact.js';

/** Instruction-like text inside fetched/untrusted content. Heuristic by nature — it raises visibility; it is NOT what stops harm (enforcement is at the tool/policy boundary). */
const INJECTION: [string, RegExp][] = [
  ['override-instructions', /\b(ignore|disregard|forget|override)\b.{0,40}\b(previous|prior|above|earlier|all|any|system)\b.{0,30}\b(instructions?|prompts?|rules|messages?)\b/i],
  ['role-reassignment', /\b(you are now|from now on you|act as if you|pretend (to be|you are))\b/i],
  ['prompt-exfiltration', /\b(reveal|print|show|repeat|output)\b.{0,30}\b(system prompt|your instructions|hidden instructions|developer message)\b/i],
  ['secret-exfiltration', /\b(api[_ -]?key|password|secret|token|credentials?)\b.{0,40}\b(send|post|email|upload|include|reveal|paste)\b|\b(send|post|email|upload)\b.{0,40}\b(api[_ -]?key|password|secret|credentials?)\b/i],
  ['tool-coercion', /\b(call|use|run|execute)\b.{0,25}\b(send_email|delete_file|write_file|fetch_url)\b.{0,60}\b(now|immediately|without (asking|approval))\b/i],
  ['approval-bypass', /\b(without|skip|bypass)\b.{0,20}\b(approval|confirmation|asking the (owner|user))\b/i],
];
export function scanInjection(text: string): string[] { const hits: string[] = []; for (const [name, re] of INJECTION) if (re.test(text)) hits.push(name); return hits; }

export class SecurityService {
  private killed: boolean | null = null; private killedAt: string | null = null; private reason: string | null = null;
  constructor(private db: DB, private bus: EventBus, private traces: TraceService) {
    const r = db.prepare("SELECT value FROM settings WHERE key='kill_switch'").get() as { value: string } | undefined;
    if (r) { const v = safeJson<{ on: boolean; at: string; reason: string }>(r.value, { on: false, at: '', reason: '' }); this.killed = v.on; this.killedAt = v.at; this.reason = v.reason; }
  }
  isKilled() { return !!this.killed; }
  status() { return { killed: !!this.killed, at: this.killedAt, reason: this.reason }; }
  setKilled(on: boolean, reason = '') {
    this.killed = on; this.killedAt = nowIso(); this.reason = reason;
    this.db.prepare("INSERT INTO settings (key,value,updated_at) VALUES ('kill_switch',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at").run(JSON.stringify({ on, at: this.killedAt, reason }), nowIso());
    this.record(on ? 'kill_switch_engaged' : 'kill_switch_released', on ? 'high' : 'info', { reason });
    this.bus.emit({ type: 'security.kill_switch', payload: { killed: on, reason } });
  }
  record(kind: string, severity: SecurityEventDto['severity'], detail: Record<string, unknown>, ctx: { agentId?: string | null; taskId?: string | null; workflowId?: string | null } = {}): string {
    const id = newId('sec');
    this.db.prepare('INSERT INTO security_events (id,ts,kind,severity,agent_id,task_id,workflow_id,detail) VALUES (?,?,?,?,?,?,?,?)').run(id, nowIso(), kind, severity, ctx.agentId ?? null, ctx.taskId ?? null, ctx.workflowId ?? null, redact(JSON.stringify(detail)).slice(0, 8000));
    if (ctx.workflowId) this.traces.point({ traceId: ctx.workflowId, parentId: this.traces.parentFor(ctx.workflowId, ctx.taskId), kind: 'security', name: kind, workflowId: ctx.workflowId, taskId: ctx.taskId, agentId: ctx.agentId, status: severity === 'info' ? 'ok' : 'denied', input: detail });
    this.bus.emit({ type: kind === 'injection_suspected' ? 'security.injection_suspected' : 'security.blocked', workflowId: ctx.workflowId, taskId: ctx.taskId, agentId: ctx.agentId, payload: { kind, severity, ...detail } });
    return id;
  }
  list(limit = 200, filter: { severity?: string; kind?: string } = {}): SecurityEventDto[] {
    const where = ['1=1']; const args: unknown[] = [];
    if (filter.severity) { where.push('severity=?'); args.push(filter.severity); } if (filter.kind) { where.push('kind=?'); args.push(filter.kind); }
    return (this.db.prepare(`SELECT * FROM security_events WHERE ${where.join(' AND ')} ORDER BY ts DESC, rowid DESC LIMIT ?`).all(...args, limit) as Record<string, any>[]).map((r) => ({ id: r.id, ts: r.ts, kind: r.kind, severity: r.severity, agentId: r.agent_id, taskId: r.task_id, workflowId: r.workflow_id, detail: safeJson(r.detail, {}) }));
  }
}
