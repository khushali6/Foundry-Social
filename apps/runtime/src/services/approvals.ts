import type { ApprovalDto, ApprovalStatus } from '@foundry/shared';
import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import type { AuditLog } from './audit.js';
import { newId, nowIso } from '../util/ids.js';
import { FoundryError } from '../errors.js';
import type { TraceService } from './trace.js';

export type Decision = 'approve' | 'reject' | 'request_changes';
const STATUS: Record<Decision, ApprovalStatus> = { approve: 'approved', reject: 'rejected', request_changes: 'changes_requested' };

const toDto = (db: DB, r: Record<string, any>): ApprovalDto => {
  const d = db.prepare('SELECT comment FROM approval_decisions WHERE approval_id=? ORDER BY decided_at DESC LIMIT 1').get(r.id) as { comment: string | null } | undefined;
  return { id: r.id, workflowId: r.workflow_id, taskId: r.task_id, agentId: r.agent_id, kind: r.kind, title: r.title, description: r.description, proposedAction: JSON.parse(r.proposed_action), status: r.status, createdAt: r.created_at, resolvedAt: r.resolved_at, decisionComment: d?.comment ?? null };
};

/** Approval state lives in the database; the backend (not the UI) checks it before any gated action runs. */
export class ApprovalService {
  private waiters = new Map<string, ((a: ApprovalDto) => void)[]>();
  private listeners: ((a: ApprovalDto) => void)[] = [];
  private spans = new Map<string, string>();
  constructor(private db: DB, private bus: EventBus, private audit: AuditLog, private traces: TraceService | null = null) {}
  onResolved(fn: (a: ApprovalDto) => void) { this.listeners.push(fn); }

  /** Idempotent per dedupeKey so a task resumed after a restart finds its existing request instead of creating a duplicate. */
  request(i: { workflowId?: string | null; taskId?: string | null; agentId: string; kind: 'tool_action' | 'escalation' | 'harness_change'; dedupeKey: string; title: string; description: string; proposedAction: Record<string, unknown> }): ApprovalDto {
    const existing = this.db.prepare('SELECT * FROM approval_requests WHERE dedupe_key=?').get(i.dedupeKey) as Record<string, any> | undefined;
    if (existing) return toDto(this.db, existing);
    const id = newId('apr');
    this.db.prepare('INSERT INTO approval_requests (id,workflow_id,task_id,agent_id,kind,dedupe_key,title,description,proposed_action,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .run(id, i.workflowId ?? null, i.taskId ?? null, i.agentId, i.kind, i.dedupeKey, i.title, i.description, JSON.stringify(i.proposedAction), 'pending', nowIso());
    const dto = this.get(id)!;
    this.audit.log(i.agentId, 'approval.requested', id, { title: i.title, kind: i.kind });
    if (this.traces && i.workflowId) this.spans.set(id, this.traces.start({ traceId: i.workflowId, parentId: this.traces.parentFor(i.workflowId, i.taskId), kind: 'approval', name: i.title.slice(0, 120), workflowId: i.workflowId, taskId: i.taskId, agentId: i.agentId, input: { kind: i.kind, proposedAction: i.proposedAction } }));
    this.bus.emit({ type: 'approval.requested', workflowId: i.workflowId, taskId: i.taskId, agentId: i.agentId, payload: { approval: dto } });
    return dto;
  }
  get(id: string): ApprovalDto | null { const r = this.db.prepare('SELECT * FROM approval_requests WHERE id=?').get(id) as Record<string, any> | undefined; return r ? toDto(this.db, r) : null; }
  list(status?: ApprovalStatus | 'all', limit = 200): ApprovalDto[] {
    const rows = (status && status !== 'all' ? this.db.prepare('SELECT * FROM approval_requests WHERE status=? ORDER BY created_at DESC LIMIT ?').all(status, limit) : this.db.prepare('SELECT * FROM approval_requests ORDER BY created_at DESC LIMIT ?').all(limit)) as Record<string, any>[];
    return rows.map((r) => toDto(this.db, r));
  }
  pendingCount(): number { return (this.db.prepare("SELECT COUNT(*) n FROM approval_requests WHERE status='pending'").get() as { n: number }).n; }

  resolve(id: string, decision: Decision, comment: string | undefined, by = 'owner'): ApprovalDto {
    const cur = this.get(id);
    if (!cur) throw new FoundryError('missing_input', 'Approval request not found');
    if (cur.status !== 'pending') throw new FoundryError('bad_request', `Approval already resolved (${cur.status})`);
    if (decision === 'request_changes' && !comment?.trim()) throw new FoundryError('missing_input', 'Please describe the changes you want');
    this.db.transaction(() => {
      this.db.prepare('UPDATE approval_requests SET status=?, resolved_at=? WHERE id=? AND status=\'pending\'').run(STATUS[decision], nowIso(), id);
      this.db.prepare('INSERT INTO approval_decisions (id,approval_id,decision,comment,decided_by,decided_at) VALUES (?,?,?,?,?,?)').run(newId('dec'), id, decision, comment ?? null, by, nowIso());
    })();
    const dto = this.get(id)!;
    this.audit.log(by, `approval.${decision}`, id, { title: dto.title, comment });
    const sp = this.spans.get(id); if (sp && this.traces) { this.traces.end(sp, { status: decision === 'approve' ? 'ok' : 'denied', output: { decision, comment, by } }); this.spans.delete(id); }
    this.bus.emit({ type: 'approval.resolved', workflowId: dto.workflowId, taskId: dto.taskId, agentId: dto.agentId, payload: { approval: dto, decision } });
    for (const w of this.waiters.get(id) ?? []) w(dto);
    this.waiters.delete(id);
    for (const l of this.listeners) l(dto);
    return dto;
  }
  /** Resolve every pending approval of a workflow (used on cancel) so nothing is left dangling. */
  cancelForWorkflow(workflowId: string) {
    for (const a of this.list('pending')) if (a.workflowId === workflowId) this.resolve(a.id, 'reject', 'Workflow was cancelled', 'system');
  }
  /** Resolves when the request leaves "pending". Returns immediately if it already has. Aborts with the signal. */
  waitFor(id: string, signal?: AbortSignal): Promise<ApprovalDto> {
    const cur = this.get(id);
    if (cur && cur.status !== 'pending') return Promise.resolve(cur);
    return new Promise((resolve, reject) => {
      const onAbort = () => reject(new FoundryError('cancelled', 'Cancelled while waiting for approval'));
      if (signal?.aborted) return onAbort();
      const w = (a: ApprovalDto) => { signal?.removeEventListener('abort', onAbort); resolve(a); };
      signal?.addEventListener('abort', () => { const arr = this.waiters.get(id) ?? []; this.waiters.set(id, arr.filter((x) => x !== w)); onAbort(); }, { once: true });
      this.waiters.set(id, [...(this.waiters.get(id) ?? []), w]);
    });
  }
}
