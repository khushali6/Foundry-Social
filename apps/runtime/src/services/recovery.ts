import type { RecoveryDto } from '@foundry/shared';
import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import { newId, nowIso } from '../util/ids.js';
import { redact } from '../security/redact.js';
import type { FailureKind } from '../errors.js';
import type { TraceService } from './trace.js';

export interface RecoveryInput { workflowId?: string | null; taskId?: string | null; agentId?: string | null; failureKind: FailureKind; error: string; strategy: string; detail?: string }

/** Every failure + recovery action is recorded here and emitted as recovery.started / recovery.completed. Nothing is retried silently. */
export class RecoveryService {
  private spans = new Map<string, string>();
  constructor(private db: DB, private bus: EventBus, private traces: TraceService | null = null) {}
  begin(i: RecoveryInput): string {
    const id = newId('rec');
    const err = redact(i.error).slice(0, 1000);
    this.db.prepare('INSERT INTO recovery_attempts (id,workflow_id,task_id,agent_id,failure_kind,error,strategy,status,detail,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(id, i.workflowId ?? null, i.taskId ?? null, i.agentId ?? null, i.failureKind, err, i.strategy, 'started', i.detail ?? null, nowIso());
    if (this.traces && i.workflowId) this.spans.set(id, this.traces.start({ traceId: i.workflowId, parentId: this.traces.parentFor(i.workflowId, i.taskId), kind: 'recovery', name: i.strategy.replace(/_/g, ' '), workflowId: i.workflowId, taskId: i.taskId, agentId: i.agentId, input: { failureKind: i.failureKind, error: err }, meta: { strategy: i.strategy, detail: i.detail } }));
    this.bus.emit({ type: 'recovery.started', workflowId: i.workflowId, taskId: i.taskId, agentId: i.agentId, payload: { recoveryId: id, failureKind: i.failureKind, error: err, strategy: i.strategy, detail: i.detail ?? null } });
    return id;
  }
  finish(id: string, status: 'succeeded' | 'failed' | 'escalated', detail?: string) {
    const row = this.db.prepare('SELECT * FROM recovery_attempts WHERE id=?').get(id) as Record<string, string | null> | undefined;
    if (!row || row.status !== 'started') return;
    this.db.prepare('UPDATE recovery_attempts SET status=?, detail=COALESCE(?,detail), finished_at=? WHERE id=?').run(status, detail ?? null, nowIso(), id);
    const sp = this.spans.get(id); if (sp && this.traces) { this.traces.end(sp, { status: status === 'succeeded' ? 'ok' : 'error', output: { status, detail: detail ?? row.detail } }); this.spans.delete(id); }
    this.bus.emit({ type: 'recovery.completed', workflowId: row.workflow_id, taskId: row.task_id, agentId: row.agent_id, payload: { recoveryId: id, status, strategy: row.strategy, failureKind: row.failure_kind, detail: detail ?? row.detail } });
  }
  /** Close any still-open attempts for a task (e.g. after the task finally succeeded / failed). */
  closeOpenForTask(taskId: string, status: 'succeeded' | 'failed') {
    const open = this.db.prepare("SELECT id FROM recovery_attempts WHERE task_id=? AND status='started'").all(taskId) as { id: string }[];
    for (const o of open) this.finish(o.id, status);
  }
  list(filter: { taskId?: string; workflowId?: string; agentId?: string; limit?: number } = {}): RecoveryDto[] {
    const where = ['1=1']; const args: unknown[] = [];
    if (filter.taskId) { where.push('task_id=?'); args.push(filter.taskId); }
    if (filter.workflowId) { where.push('workflow_id=?'); args.push(filter.workflowId); }
    if (filter.agentId) { where.push('agent_id=?'); args.push(filter.agentId); }
    const rows = this.db.prepare(`SELECT * FROM recovery_attempts WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT ?`).all(...args, filter.limit ?? 200) as Record<string, string | null>[];
    return rows.map((r) => ({ id: r.id!, workflowId: r.workflow_id, taskId: r.task_id, agentId: r.agent_id, failureKind: r.failure_kind!, error: r.error!, strategy: r.strategy!, status: r.status as RecoveryDto['status'], detail: r.detail, createdAt: r.created_at!, finishedAt: r.finished_at }));
  }
}
