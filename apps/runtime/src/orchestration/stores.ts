import type { TaskDto, TaskKind, TaskStatus, WorkflowDto, WorkflowStatus, WorkflowExecutionDto } from '@foundry/shared';
import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import type { UsageService } from '../services/usage.js';
import { newId, nowIso, safeJson } from '../util/ids.js';
import { FoundryError } from '../errors.js';

export interface TaskRow { id: string; workflow_id: string; key: string; title: string; description: string; kind: TaskKind; agent_id: string; original_agent_id: string; status: TaskStatus; attempt: number; revision_count: number; result: string | null; summary: string | null; error: string | null; reviews_task_id: string | null; feedback: string | null; progress: number; tokens_used: number; timeout_ms: number | null; deadline_at: string | null; created_at: string; started_at: string | null; ended_at: string | null }
export const TERMINAL: ReadonlySet<TaskStatus> = new Set(['done', 'failed', 'cancelled', 'blocked']);
export const ACTIVE: ReadonlySet<TaskStatus> = new Set(['pending', 'queued', 'running', 'waiting_approval']);

export class TaskStore {
  constructor(private db: DB, private bus: EventBus) {}
  row(id: string): TaskRow | undefined { return this.db.prepare('SELECT * FROM tasks WHERE id=?').get(id) as TaskRow | undefined; }
  require(id: string): TaskRow { const r = this.row(id); if (!r) throw new FoundryError('missing_input', `Task ${id} not found`); return r; }
  byKey(workflowId: string, key: string): TaskRow | undefined { return this.db.prepare('SELECT * FROM tasks WHERE workflow_id=? AND key=?').get(workflowId, key) as TaskRow | undefined; }
  rows(workflowId: string): TaskRow[] { return this.db.prepare('SELECT * FROM tasks WHERE workflow_id=? ORDER BY rowid').all(workflowId) as TaskRow[]; }
  depsOf(taskId: string): string[] { return (this.db.prepare('SELECT depends_on_task_id d FROM task_dependencies WHERE task_id=?').all(taskId) as { d: string }[]).map((r) => r.d); }
  dependentsOf(taskId: string): string[] { return (this.db.prepare('SELECT task_id t FROM task_dependencies WHERE depends_on_task_id=?').all(taskId) as { t: string }[]).map((r) => r.t); }
  /** Transitive dependents (excluding the task itself). */
  descendants(taskId: string): string[] {
    const seen = new Set<string>(); const stack = [taskId];
    while (stack.length) { for (const d of this.dependentsOf(stack.pop()!)) if (!seen.has(d)) { seen.add(d); stack.push(d); } }
    return [...seen];
  }
  create(i: { workflowId: string; key: string; title: string; description: string; kind: TaskKind; agentId: string; dependsOn?: string[]; timeoutMs?: number | null }): TaskRow {
    const id = newId('task');
    this.db.transaction(() => {
      this.db.prepare('INSERT INTO tasks (id,workflow_id,key,title,description,kind,agent_id,original_agent_id,status,timeout_ms,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(id, i.workflowId, i.key, i.title, i.description, i.kind, i.agentId, i.agentId, 'pending', i.timeoutMs ?? null, nowIso());
      for (const d of i.dependsOn ?? []) this.db.prepare('INSERT INTO task_dependencies (task_id,depends_on_task_id) VALUES (?,?)').run(id, d);
    })();
    const r = this.require(id); this.emitUpdate(r, 'task.created'); return r;
  }
  update(id: string, patch: Partial<{ status: TaskStatus; agent_id: string; attempt: number; revision_count: number; result: string | null; summary: string | null; error: string | null; feedback: string | null; progress: number; started_at: string | null; ended_at: string | null }>, emit = true): TaskRow {
    const keys = Object.keys(patch) as (keyof typeof patch)[];
    if (keys.length) this.db.prepare(`UPDATE tasks SET ${keys.map((k) => `${k}=?`).join(',')} WHERE id=?`).run(...keys.map((k) => patch[k] as never), id);
    const r = this.require(id); if (emit) this.emitUpdate(r); return r;
  }
  emitUpdate(r: TaskRow, type: 'task.created' | 'task.updated' = 'task.updated') {
    this.bus.emit({ type, workflowId: r.workflow_id, taskId: r.id, agentId: r.agent_id, payload: { task: this.dto(r) } });
  }
  dto(r: TaskRow): TaskDto {
    return { id: r.id, workflowId: r.workflow_id, key: r.key, title: r.title, description: r.description, kind: r.kind, agentId: r.agent_id, originalAgentId: r.original_agent_id, status: r.status, attempt: r.attempt, revisionCount: r.revision_count, result: r.result, summary: r.summary, error: r.error, dependsOn: this.depsOf(r.id), reviewsTaskId: r.reviews_task_id, createdAt: r.created_at, startedAt: r.started_at, endedAt: r.ended_at, deadlineAt: r.deadline_at, progress: r.progress, tokensUsed: r.tokens_used };
  }
  // ── checkpoints ──
  addCheckpoint(taskId: string, kind: 'assistant' | 'observation' | 'note', data: Record<string, unknown>): number {
    const seq = ((this.db.prepare('SELECT COALESCE(MAX(seq),0) s FROM task_checkpoints WHERE task_id=?').get(taskId) as { s: number }).s) + 1;
    this.db.prepare('INSERT INTO task_checkpoints (task_id,seq,kind,data,created_at) VALUES (?,?,?,?,?)').run(taskId, seq, kind, JSON.stringify(data), nowIso());
    return seq;
  }
  checkpoints(taskId: string): { seq: number; kind: 'assistant' | 'observation' | 'note'; data: Record<string, any> }[] {
    return (this.db.prepare('SELECT seq, kind, data FROM task_checkpoints WHERE task_id=? ORDER BY seq').all(taskId) as { seq: number; kind: any; data: string }[]).map((r) => ({ seq: r.seq, kind: r.kind, data: safeJson(r.data, {}) }));
  }
  clearCheckpoints(taskId: string) { this.db.prepare('DELETE FROM task_checkpoints WHERE task_id=?').run(taskId); }
}

export class WorkflowStore {
  constructor(private db: DB, private tasks: TaskStore, private bus: EventBus, private usage: UsageService, private workspaceId: string) {}
  create(objective: string, budgetTokens: number | null, kind: 'live' | 'eval' | 'replay' | 'intel' = 'live', status: WorkflowStatus = 'planning', brandId: string | null = null): { id: string } {
    const id = newId('wf'); const title = objective.length > 70 ? `${objective.slice(0, 67)}…` : objective;
    this.db.prepare('INSERT INTO workflows (id,workspace_id,title,objective,status,budget_tokens,created_at,kind,brand_id) VALUES (?,?,?,?,?,?,?,?,?)').run(id, this.workspaceId, title, objective, status, budgetTokens, nowIso(), kind, brandId);
    return { id };
  }
  row(id: string) { return this.db.prepare('SELECT * FROM workflows WHERE id=?').get(id) as Record<string, any> | undefined; }
  require(id: string) { const r = this.row(id); if (!r) throw new FoundryError('missing_input', `Workflow ${id} not found`); return r; }
  setStatus(id: string, status: WorkflowStatus, extra: { error?: string | null; summary?: string | null; completed?: boolean; started?: boolean; paused?: boolean; title?: string; plan?: unknown } = {}) {
    const sets = ['status=?']; const args: unknown[] = [status];
    if (extra.error !== undefined) { sets.push('error=?'); args.push(extra.error); }
    if (extra.summary !== undefined) { sets.push('summary=?'); args.push(extra.summary); }
    if (extra.completed) { sets.push('completed_at=?'); args.push(nowIso()); }
    if (extra.started) { sets.push('started_at=COALESCE(started_at,?)'); args.push(nowIso()); }
    if (extra.paused !== undefined) { sets.push('paused=?'); args.push(extra.paused ? 1 : 0); }
    if (extra.title) { sets.push('title=?'); args.push(extra.title); }
    if (extra.plan !== undefined) { sets.push('plan=?'); args.push(JSON.stringify(extra.plan)); }
    this.db.prepare(`UPDATE workflows SET ${sets.join(',')} WHERE id=?`).run(...args, id);
  }
  progress(tasks: { status: TaskStatus; progress: number }[]): number {
    if (!tasks.length) return 0;
    const done = tasks.reduce((n, t) => n + (t.status === 'done' ? 1 : t.status === 'running' ? Math.min(0.9, t.progress) : 0), 0);
    return Math.round((done / tasks.length) * 1000) / 1000;
  }
  dto(id: string): WorkflowDto {
    const w = this.require(id); const rows = this.tasks.rows(id); const u = this.usage.workflowUsage(id);
    const run = (this.db.prepare('SELECT COALESCE(MAX(run_number),0) n FROM workflow_executions WHERE workflow_id=?').get(id) as { n: number }).n;
    return { brandId: w.brand_id ?? null, id: w.id, title: w.title, objective: w.objective, status: w.status, summary: w.summary, error: w.error, createdAt: w.created_at, startedAt: w.started_at, completedAt: w.completed_at, budgetTokens: w.budget_tokens, tokensUsed: u.tokens, costUsd: u.cost, progress: this.progress(rows), tasks: rows.map((r) => this.tasks.dto(r)), runNumber: run };
  }
  list(limit = 50, brandId?: string | null): WorkflowDto[] {
    const rows = brandId === undefined ? this.db.prepare("SELECT id FROM workflows WHERE kind='live' ORDER BY created_at DESC LIMIT ?").all(limit) : brandId === null ? this.db.prepare("SELECT id FROM workflows WHERE kind='live' AND brand_id IS NULL ORDER BY created_at DESC LIMIT ?").all(limit) : this.db.prepare("SELECT id FROM workflows WHERE kind='live' AND brand_id=? ORDER BY created_at DESC LIMIT ?").all(brandId, limit);
    return (rows as { id: string }[]).map((r) => this.dto(r.id));
  }
  brandOf(workflowId: string | null | undefined): string | null { if (!workflowId) return null; return ((this.db.prepare('SELECT brand_id FROM workflows WHERE id=?').get(workflowId) as { brand_id: string | null } | undefined)?.brand_id) ?? null; }
  active(): WorkflowDto[] { return (this.db.prepare("SELECT id FROM workflows WHERE kind='live' AND status IN ('planning','running','paused','needs_attention') ORDER BY created_at").all() as { id: string }[]).map((r) => this.dto(r.id)); }
  // ── executions (one per start / resume-after-restart) ──
  beginExecution(workflowId: string, note: string | null = null): string {
    const run = (this.db.prepare('SELECT COALESCE(MAX(run_number),0)+1 n FROM workflow_executions WHERE workflow_id=?').get(workflowId) as { n: number }).n;
    const id = newId('exe');
    this.db.prepare("INSERT INTO workflow_executions (id,workflow_id,run_number,status,started_at,note) VALUES (?,?,?,'running',?,?)").run(id, workflowId, run, nowIso(), note);
    return id;
  }
  endExecutions(workflowId: string, status: string) { this.db.prepare("UPDATE workflow_executions SET status=?, ended_at=? WHERE workflow_id=? AND status='running'").run(status, nowIso(), workflowId); }
  executions(workflowId: string): WorkflowExecutionDto[] { return (this.db.prepare('SELECT * FROM workflow_executions WHERE workflow_id=? ORDER BY run_number').all(workflowId) as Record<string, any>[]).map((r) => ({ id: r.id, workflowId: r.workflow_id, runNumber: r.run_number, status: r.status, startedAt: r.started_at, endedAt: r.ended_at, note: r.note })); }
}
