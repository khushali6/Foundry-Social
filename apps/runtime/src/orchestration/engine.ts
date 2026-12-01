import { EventEmitter } from 'node:events';
import type { ApprovalDto, TaskKind, WorkflowDto, WorkflowStatus } from '@foundry/shared';
import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import type { AgentStore } from '../agents/agentStore.js';
import type { AgentRunner, ReviewIssue, TaskOutcome } from '../agents/runner.js';
import type { ModelGateway, RetryPolicy } from '../providers/gateway.js';
import { backoffDelay, DEFAULT_RETRY } from '../providers/gateway.js';
import type { ApprovalService } from '../services/approvals.js';
import type { AuditLog } from '../services/audit.js';
import type { DeliverableService } from '../services/deliverables.js';
import type { MemoryService } from '../services/memory.js';
import type { MessageService } from '../services/messages.js';
import type { PresenceService } from '../services/presence.js';
import type { RecoveryService } from '../services/recovery.js';
import type { SettingsService } from '../services/settings.js';
import { FoundryError, classifyUnknown, type FailureKind } from '../errors.js';
import { extractJsonObject } from '../agents/json.js';
import { agentSystemPrompt } from '../agents/prompts.js';
import { truncate } from '../util/ids.js';
import type { Planner } from './planner.js';
import type { TraceService } from '../services/trace.js';
import type { SessionService } from '../harness/sessions.js';
import type { SecurityService } from '../security/guard.js';
import type { GrantService } from '../security/grants.js';
import { type TaskRow, type TaskStore, type WorkflowStore, ACTIVE, TERMINAL } from './stores.js';

const RECOVERABLE: ReadonlySet<FailureKind> = new Set(['rate_limit', 'timeout', 'network', 'server', 'invalid_json', 'invalid_deliverable', 'tool_failure', 'agent_crash', 'loop_exhausted', 'invalid_response', 'unknown']);
const KEEP_TRANSCRIPT: ReadonlySet<FailureKind> = new Set(['rate_limit', 'timeout', 'network', 'server']);
const NO_REASSIGN: ReadonlySet<FailureKind> = new Set(['budget', 'auth', 'no_model', 'permission', 'cancelled', 'missing_input']);
const LIVE_WF = ['planning', 'running', 'needs_attention'];

interface Running { abort: AbortController; agentId: string; workflowId: string; timeoutSignal: AbortSignal }

export class Engine {
  private running = new Map<string, Running>();
  private notBefore = new Map<string, number>();
  private wake = new EventEmitter();
  private timers = new Set<NodeJS.Timeout>();
  private pumping = false;
  private closed = false;
  retryPolicy: RetryPolicy = DEFAULT_RETRY;

  constructor(
    private db: DB, private bus: EventBus, private agents: AgentStore, private tasks: TaskStore, private workflows: WorkflowStore, private runner: AgentRunner, private planner: Planner,
    private gateway: ModelGateway, private presence: PresenceService, private messages: MessageService, private approvals: ApprovalService, private recovery: RecoveryService,
    private settings: SettingsService, private memory: MemoryService, private deliverables: DeliverableService, private audit: AuditLog, private traces: TraceService, private sessions: SessionService, private security: SecurityService, private grants: GrantService,
  ) {
    this.wake.setMaxListeners(100);
    this.runner.gate = (task, signal) => this.gate(task, signal);
    this.approvals.onResolved((a) => this.onApprovalResolved(a));
  }
  shutdown() { this.closed = true; for (const t of this.timers) clearTimeout(t); for (const r of this.running.values()) r.abort.abort(new FoundryError('cancelled', 'shutdown')); }
  isBusy(agentId: string) { return [...this.running.values()].some((r) => r.agentId === agentId); }
  runningCount() { return this.running.size; }
  /** Resolves when no tasks are running and nothing can be dispatched (test helper / graceful drain). */
  async idle(timeoutMs = 15_000) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) { if (this.running.size === 0 && this.notBefore.size === 0) return; await new Promise((r) => setTimeout(r, 15)); }
  }

  /* ───────────── workflow lifecycle ───────────── */
  createWorkflow(objective: string, budgetTokens: number | null = null, kind: 'live' | 'eval' | 'replay' = 'live', brandId: string | null = null): WorkflowDto {
    if (this.security.isKilled()) throw new FoundryError('permission', 'The global kill switch is engaged. Release it (Harness Lab → Security) before starting work.');
    const planner = this.agents.planner();
    if (!planner) throw new FoundryError('missing_input', 'No enabled coordinator agent is available');
    if (!this.gateway.chainFor(planner.id).length) throw new FoundryError('no_model', 'No AI model is configured. Add a provider and model in Settings → Models before starting work.');
    const { id } = this.workflows.create(objective, budgetTokens, kind, 'planning', brandId);
    this.traces.start({ traceId: id, kind: 'workflow', name: objective.length > 80 ? `${objective.slice(0, 77)}…` : objective, workflowId: id, input: { objective, budgetTokens } });
    this.workflows.beginExecution(id, 'initial run');
    this.tasks.create({ workflowId: id, key: 'plan', title: 'Create execution plan', description: `Understand the objective and break it into tasks: ${objective}`, kind: 'plan', agentId: planner.id });
    this.audit.log('user', 'workflow.create', id, { objective: truncate(objective, 300) });
    this.bus.emit({ type: 'workflow.created', workflowId: id, payload: { workflow: this.workflows.dto(id) } });
    this.bus.emit({ type: 'workflow.started', workflowId: id, payload: { objective } });
    this.messages.send({ workflowId: id, from: 'user', to: planner.id, type: 'user_instruction', content: objective });
    this.pump();
    return this.workflows.dto(id);
  }

  private async executePlan(task: TaskRow, signal: AbortSignal): Promise<TaskOutcome> {
    const wf = this.workflows.require(task.workflow_id); const planner = this.agents.require(task.agent_id);
    this.presence.goToDesk(planner.id, 'planning');
    this.presence.set(planner.id, { status: 'thinking', caption: `Planning: ${truncate(wf.objective, 70)}`, taskId: task.id, workflowId: wf.id });
    try {
      const plan = await this.planner.createPlan(wf.id, signal);
      const idByKey = new Map<string, string>();
      const order: typeof plan.tasks = []; const placed = new Set<string>();
      while (order.length < plan.tasks.length) for (const t of plan.tasks) if (!placed.has(t.key) && t.dependsOn.every((d) => placed.has(d))) { order.push(t); placed.add(t.key); }
      this.db.transaction(() => {
        for (const t of order) {
          const deps = t.dependsOn.length ? t.dependsOn.map((d) => idByKey.get(d)!) : [task.id];
          const row = this.tasks.create({ workflowId: wf.id, key: t.key, title: t.title, description: t.description, kind: t.kind, agentId: t.agentId, dependsOn: deps });
          idByKey.set(t.key, row.id);
        }
      })();
      this.workflows.setStatus(wf.id, wf.paused ? 'paused' : 'running', { started: true, title: plan.title, plan: { plannerId: planner.id, summary: plan.summary, tasks: plan.tasks } });
      this.bus.emit({ type: 'workflow.plan_created', workflowId: wf.id, agentId: planner.id, payload: { title: plan.title, summary: plan.summary, tasks: plan.tasks.map((t) => ({ key: t.key, title: t.title, agent: t.agentId, dependsOn: t.dependsOn, kind: t.kind })) } });
      this.messages.send({ workflowId: wf.id, taskId: task.id, from: planner.id, to: 'user', type: 'info', content: `Plan ready: ${plan.summary || plan.title} (${plan.tasks.length} tasks).` });
      return { ok: true, result: plan.summary || plan.title, summary: `Planned ${plan.tasks.length} tasks`, issues: [] };
    } catch (e) { return { ok: false, error: classifyUnknown(e) }; }
  }

  /* ───────────── scheduling ───────────── */
  pump() {
    if (this.pumping || this.closed || this.security.isKilled()) return;
    this.pumping = true;
    try {
      const maxPar = this.settings.get().maxParallelTasks;
      const wfs = this.db.prepare(`SELECT id, paused FROM workflows WHERE kind='live' AND status IN ('planning','running','needs_attention') ORDER BY created_at`).all() as { id: string; paused: number }[];
      for (const w of wfs) {
        if (w.paused) continue;
        const rows = this.tasks.rows(w.id);
        for (const t of rows) {
          if (this.running.size >= maxPar) return;
          if (t.status !== 'pending') continue;
          if ((this.notBefore.get(t.id) ?? 0) > Date.now()) continue;
          if (!this.tasks.depsOf(t.id).every((d) => this.tasks.row(d)?.status === 'done')) continue;
          const agent = this.agents.get(t.agent_id);
          if (!agent || !agent.enabled || this.presence.get(agent.id).paused || this.isBusy(agent.id)) continue;
          this.notBefore.delete(t.id);
          this.launch(t);
        }
      }
    } finally { this.pumping = false; }
  }
  private schedulePump(ms: number) {
    const t = setTimeout(() => { this.timers.delete(t); this.pump(); }, ms); t.unref(); this.timers.add(t);
  }

  private launch(task: TaskRow) {
    const agent = this.agents.require(task.agent_id); const wf = this.workflows.require(task.workflow_id);
    const abort = new AbortController();
    const timeoutMs = task.timeout_ms ?? this.settings.get().taskTimeoutMs;
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const signal = AbortSignal.any([abort.signal, timeoutSignal]);
    const first = task.attempt === 0;
    const started = this.tasks.update(task.id, { status: 'running', attempt: task.attempt + 1, started_at: task.started_at ?? new Date().toISOString(), ended_at: null, error: null });
    this.running.set(task.id, { abort, agentId: agent.id, workflowId: wf.id, timeoutSignal });
    this.traces.start({ traceId: wf.id, parentId: this.traces.rootSpan(wf.id), kind: 'task', name: `${task.key} · ${task.title}`, workflowId: wf.id, taskId: task.id, agentId: agent.id, input: { description: task.description, feedback: task.feedback }, meta: { key: task.key, kind: task.kind, attempt: started.attempt } });
    this.bus.emit({ type: 'agent.task_started', workflowId: wf.id, taskId: task.id, agentId: agent.id, payload: { title: task.title, key: task.key, kind: task.kind, attempt: started.attempt } });
    const plannerId = (JSON.parse(wf.plan ?? '{}') as { plannerId?: string }).plannerId ?? this.agents.planner()?.id;
    if (task.kind !== 'plan' && first && plannerId && plannerId !== agent.id) {
      const refs = [{ kind: 'task', id: task.id, label: task.title }, ...this.tasks.depsOf(task.id).map((d) => this.tasks.row(d)).filter((d): d is TaskRow => !!d && d.kind !== 'plan').map((d) => ({ kind: 'task', id: d.id, label: d.title }))];
      this.messages.send({ workflowId: wf.id, taskId: task.id, from: plannerId, to: agent.id, type: 'task_assignment', content: `${agent.name}, ${task.title}: ${truncate(task.description, 280)}`, contextRefs: refs });
      this.messages.send({ workflowId: wf.id, taskId: task.id, from: agent.id, to: plannerId, type: 'task_accepted', content: `Understood — starting "${task.title}".`, animate: false });
    }
    void (task.kind === 'plan' ? this.executePlan(task, signal) : this.runner.runTask(task.id, signal))
      .then((o) => this.onOutcome(task.id, o))
      .catch((e) => this.onOutcome(task.id, { ok: false, error: classifyUnknown(e) }))
      .finally(() => { this.running.delete(task.id); if (!this.closed) this.pump(); });
  }

  private async onOutcome(taskId: string, outcome: TaskOutcome) {
    const info = this.running.get(taskId);
    const t = this.tasks.row(taskId);
    if (!t || this.closed) return;
    if (TERMINAL.has(t.status) && t.status !== 'running') return; // cancelled / handled elsewhere
    if (t.status !== 'running') return;
    const tspan = this.traces.openSpan(taskId, 'task');
    if (outcome.ok) { if (tspan) this.traces.end(tspan, { output: { summary: outcome.summary, verdict: outcome.verdict ?? null, result: outcome.result } }); return this.completeTask(t, outcome); }
    let err = outcome.error;
    if (err.kind === 'cancelled') {
      if (info?.timeoutSignal.aborted && !info.abort.signal.aborted) err = new FoundryError('timeout', `Task exceeded its time limit (${Math.round((t.timeout_ms ?? this.settings.get().taskTimeoutMs) / 1000)}s)`);
      else { if (tspan) this.traces.end(tspan, { status: 'cancelled' }); this.tasks.update(t.id, { status: 'cancelled', ended_at: new Date().toISOString() }); return; }
    }
    if (tspan) this.traces.end(tspan, { status: 'error', output: { kind: err.kind, error: err.message } });
    await this.handleFailure(t, err);
  }

  /* ───────────── success path ───────────── */
  private completeTask(t: TaskRow, o: Extract<TaskOutcome, { ok: true }>) {
    const agent = this.agents.require(t.agent_id); const wf = this.workflows.require(t.workflow_id);
    const plannerId = (JSON.parse(wf.plan ?? '{}') as { plannerId?: string }).plannerId ?? this.agents.planner()?.id ?? agent.id;
    if (t.kind === 'review' && o.verdict === 'revise') return this.handleRevise(t, o, agent.id, plannerId);
    this.recovery.closeOpenForTask(t.id, 'succeeded');
    const done = this.tasks.update(t.id, { status: 'done', result: o.result, summary: o.summary, progress: 1, ended_at: new Date().toISOString(), error: null });
    if (t.kind === 'deliver' && !(this.db.prepare('SELECT 1 FROM deliverables WHERE task_id=?').get(t.id))) {
      this.deliverables.create({ workflowId: wf.id, taskId: t.id, agentId: agent.id, title: t.title, kind: 'summary', content: o.result });
    }
    this.bus.emit({ type: 'agent.task_completed', workflowId: wf.id, taskId: t.id, agentId: agent.id, payload: { title: t.title, key: t.key, summary: o.summary, verdict: o.verdict ?? null, tokens: done.tokens_used } });
    if (plannerId !== agent.id && t.kind !== 'plan') {
      const content = t.kind === 'review' ? `Review of "${t.title}" passed. ${o.summary}` : `Finished "${t.title}". ${o.summary}`;
      this.messages.send({ workflowId: wf.id, taskId: t.id, from: agent.id, to: plannerId, type: t.kind === 'review' ? 'feedback' : 'task_completed', content, contextRefs: [{ kind: 'task', id: t.id, label: t.title }] });
    }
    if (t.kind !== 'plan') {
      this.memory.add({ brandId: wf.brand_id ?? null, scope: 'agent', agentId: agent.id, kind: 'task_summary', content: `${t.title}: ${o.summary}`, source: `workflow ${wf.title}`, sourceRef: t.id, importance: 0.4 });
      this.presence.celebrate(agent.id, `Done: ${truncate(t.title, 50)}`);
    }
    this.evaluateWorkflow(wf.id);
  }

  private evaluateWorkflow(workflowId: string) {
    const w = this.workflows.require(workflowId);
    if (['completed', 'failed', 'cancelled'].includes(w.status)) return;
    const rows = this.tasks.rows(workflowId);
    if (rows.length > 1 && rows.every((r) => r.status === 'done')) {
      const finalTask = [...rows].reverse().find((r) => r.kind === 'deliver') ?? rows[rows.length - 1];
      const summary = finalTask.summary ?? finalTask.result ?? null;
      this.workflows.setStatus(workflowId, 'completed', { completed: true, summary, error: null, paused: false });
      this.workflows.endExecutions(workflowId, 'completed');
      const rs = this.traces.rootSpan(workflowId); if (rs) this.traces.end(rs, { output: { summary } });
      this.memory.add({ brandId: w.brand_id ?? null, scope: 'shared', kind: 'task_summary', content: `Completed workflow "${w.title}": ${truncate(summary ?? '', 400)}`, source: `workflow ${workflowId}`, sourceRef: workflowId, importance: 0.5 });
      this.audit.log('system', 'workflow.completed', workflowId);
      this.bus.emit({ type: 'workflow.completed', workflowId, payload: { title: w.title, summary } });
      const plannerId = (JSON.parse(w.plan ?? '{}') as { plannerId?: string }).plannerId; if (plannerId) this.presence.celebrate(plannerId, 'Workflow complete!');
    }
  }

  /* ───────────── review loop ───────────── */
  private handleRevise(review: TaskRow, o: Extract<TaskOutcome, { ok: true }>, reviewerId: string, plannerId: string) {
    const wf = this.workflows.require(review.workflow_id);
    const maxRev = this.settings.get().maxRevisions;
    const targets = this.tasks.depsOf(review.id).map((d) => this.tasks.require(d)).filter((d) => d.kind !== 'plan');
    const byTarget = new Map<string, ReviewIssue[]>();
    for (const i of o.issues) { const tgt = targets.find((t) => t.key === i.target) ?? (targets.length === 1 ? targets[0] : undefined); const k = tgt?.key ?? '*'; byTarget.set(k, [...(byTarget.get(k) ?? []), i]); }
    if (byTarget.has('*')) { // issues that name no known task apply to every reviewed task
      const generic = byTarget.get('*')!; byTarget.delete('*');
      for (const t of targets) byTarget.set(t.key, [...(byTarget.get(t.key) ?? []), ...generic]);
    }
    const fmt = (issues: ReviewIssue[]) => issues.map((i, n) => `${n + 1}. ${i.problem}${i.fix ? `\n   Fix: ${i.fix}` : ''}`).join('\n');
    const stalled = [...byTarget.keys()].map((k) => targets.find((t) => t.key === k)!).filter((t) => t.revision_count >= maxRev);
    this.recovery.closeOpenForTask(review.id, 'succeeded');
    this.tasks.update(review.id, { summary: o.summary, result: o.result, error: null, ended_at: new Date().toISOString() }, false);
    this.bus.emit({ type: 'agent.task_completed', workflowId: wf.id, taskId: review.id, agentId: reviewerId, payload: { title: review.title, key: review.key, summary: o.summary, verdict: 'revise' } });

    if (stalled.length) {
      const all = [...byTarget.entries()].map(([k, is]) => `${k}:\n${fmt(is)}`).join('\n\n');
      this.tasks.update(review.id, { status: 'failed', error: `Review still failing after ${maxRev} revision(s)` });
      this.workflows.setStatus(wf.id, 'needs_attention');
      this.bus.emit({ type: 'workflow.needs_attention', workflowId: wf.id, taskId: review.id, payload: { reason: 'review_stalemate' } });
      const n = (this.db.prepare("SELECT COUNT(*) n FROM approval_requests WHERE task_id=? AND kind='escalation'").get(review.id) as { n: number }).n;
      this.presence.set(reviewerId, { status: 'waiting_approval', caption: 'Waiting for owner decision on review' });
      this.approvals.request({ workflowId: wf.id, taskId: review.id, agentId: reviewerId, kind: 'escalation', dedupeKey: `esc:${review.id}:${n + 1}`, title: `Review unresolved: "${review.title}"`, description: `${this.agents.get(reviewerId)?.name} still finds problems after ${maxRev} revision round(s):\n\n${all}\n\nApprove = accept the work as-is. Reject = stop the workflow. Request changes = give guidance for one more revision.`, proposedAction: { type: 'review_stalemate', reviewTaskId: review.id, targets: [...byTarget.keys()] } });
      return;
    }
    // Send each target back to its owner with the reviewer's feedback, reset dependants and re-queue the review.
    for (const [k, issues] of byTarget) {
      const tgt = targets.find((t) => t.key === k)!;
      const feedback = `Review by ${this.agents.get(reviewerId)?.name} (round ${tgt.revision_count + 1}):\n${fmt(issues)}`;
      this.messages.send({ workflowId: wf.id, taskId: tgt.id, from: reviewerId, to: tgt.agent_id, type: 'feedback', content: `"${tgt.title}" needs revision:\n${fmt(issues)}`, contextRefs: [{ kind: 'task', id: tgt.id, label: tgt.title }, { kind: 'task', id: review.id, label: review.title }] });
      this.resetTaskForRework(tgt, { feedback, revision: true });
      this.bus.emit({ type: 'task.revision_requested', workflowId: wf.id, taskId: tgt.id, agentId: tgt.agent_id, payload: { reviewer: reviewerId, issues: issues.length, round: tgt.revision_count + 1 } });
    }
    this.tasks.clearCheckpoints(review.id);
    this.tasks.update(review.id, { status: 'pending', attempt: 0, result: null });
    this.presence.set(reviewerId, { status: 'idle', caption: 'Idle', taskId: null });
  }

  /** Reset a task (and everything that depends on it) so it runs again. */
  private resetTaskForRework(t: TaskRow, o: { feedback?: string | null; revision?: boolean; keepAttempts?: boolean }) {
    for (const d of this.tasks.descendants(t.id)) {
      const row = this.tasks.require(d);
      if (['done', 'failed', 'blocked', 'cancelled', 'waiting_approval'].includes(row.status)) { this.tasks.clearCheckpoints(d); this.tasks.update(d, { status: 'pending', result: null, summary: null, error: null, attempt: 0, ended_at: null }); }
    }
    this.tasks.clearCheckpoints(t.id);
    this.tasks.update(t.id, { status: 'pending', attempt: o.keepAttempts ? t.attempt : 0, error: null, ended_at: null, feedback: o.feedback ?? t.feedback, ...(o.revision ? { revision_count: t.revision_count + 1 } : {}) });
  }

  /* ───────────── failure handling & recovery ───────────── */
  private async handleFailure(task: TaskRow, fe: FoundryError) {
    const agent = this.agents.require(task.agent_id); const wf = this.workflows.require(task.workflow_id);
    if (['completed', 'failed', 'cancelled'].includes(wf.status)) return;
    const maxRetries = agent.config.maxRetries;
    const recoverable = RECOVERABLE.has(fe.kind);
    const msg = truncate(fe.message, 600);
    this.audit.log(agent.id, 'task.failed', task.id, { kind: fe.kind, error: msg, attempt: task.attempt });

    if (recoverable && task.attempt <= maxRetries) {
      const delay = backoffDelay(task.attempt, this.retryPolicy, fe.retryAfterMs);
      this.recovery.begin({ workflowId: wf.id, taskId: task.id, agentId: agent.id, failureKind: fe.kind, error: msg, strategy: 'retry_task', detail: `Attempt ${task.attempt + 1}/${maxRetries + 1} in ${Math.round(delay / 100) / 10}s${KEEP_TRANSCRIPT.has(fe.kind) ? ' (resuming from checkpoint)' : ' (fresh start)'}` });
      if (!KEEP_TRANSCRIPT.has(fe.kind)) this.tasks.clearCheckpoints(task.id);
      this.tasks.update(task.id, { status: 'pending', error: msg });
      this.notBefore.set(task.id, Date.now() + delay);
      this.presence.set(agent.id, { status: 'blocked', caption: `${fe.kind.replace('_', ' ')} — retrying in ${Math.ceil(delay / 1000)}s`, taskId: task.id });
      const t = setTimeout(() => { this.timers.delete(t); this.notBefore.delete(task.id); this.pump(); }, delay); t.unref(); this.timers.add(t);
      return;
    }

    this.tasks.update(task.id, { status: 'failed', error: msg, ended_at: new Date().toISOString() });
    this.bus.emit({ type: 'agent.task_failed', workflowId: wf.id, taskId: task.id, agentId: agent.id, payload: { title: task.title, key: task.key, kind: fe.kind, error: msg, attempts: task.attempt } });
    this.presence.set(agent.id, { status: 'error', caption: `Failed: ${truncate(msg, 60)}`, taskId: task.id });

    const alreadyReassigned = (this.db.prepare("SELECT COUNT(*) n FROM recovery_attempts WHERE task_id=? AND strategy='reassign'").get(task.id) as { n: number }).n > 0;
    if (task.kind !== 'plan' && !alreadyReassigned && !NO_REASSIGN.has(fe.kind)) {
      if (await this.diagnoseAndReassign(this.tasks.require(task.id), fe)) { this.pump(); return; }
    }
    this.escalateFailure(this.tasks.require(task.id), fe);
  }

  /** Another agent diagnoses the failure and may reassign the task. Every step is recorded; never raises. */
  private async diagnoseAndReassign(task: TaskRow, fe: FoundryError): Promise<boolean> {
    const failing = this.agents.require(task.agent_id);
    const enabled = this.agents.list().filter((a) => a.enabled);
    const diagnoser = enabled.find((a) => a.canPlan && a.id !== failing.id) ?? enabled.find((a) => a.id !== failing.id);
    const candidates = enabled.filter((a) => a.id !== failing.id && !a.canPlan);
    if (!diagnoser || candidates.length === 0) return false;
    const rid = this.recovery.begin({ workflowId: task.workflow_id, taskId: task.id, agentId: diagnoser.id, failureKind: fe.kind, error: fe.message, strategy: 'diagnose', detail: `${diagnoser.name} is diagnosing ${failing.name}'s failure` });
    this.presence.set(diagnoser.id, { status: 'thinking', caption: `Diagnosing ${failing.name}'s failed task…` });
    try {
      const prompt = `${failing.name} failed the task "${task.title}" (${task.description.slice(0, 400)}) with ${fe.kind}: ${fe.message.slice(0, 400)}\nAfter ${task.attempt} attempt(s) it cannot recover alone.\nAvailable colleagues:\n${candidates.map((a) => `- ${a.name}: ${a.role}`).join('\n')}\nDecide: reassign the task to the best-suited colleague, or escalate to the owner. Reply with ONE JSON object: {"action":"reassign"|"escalate","agent":"<name, if reassign>","diagnosis":"<one or two sentences: likely cause>"}`;
      const res = await this.gateway.call({ agentId: diagnoser.id, taskId: task.id, workflowId: task.workflow_id, purpose: 'diagnose', messages: [{ role: 'system', content: agentSystemPrompt(diagnoser, enabled, [], 'chat') }, { role: 'user', content: prompt }] });
      const obj = extractJsonObject(res.text) as { action?: string; agent?: string; diagnosis?: string } | undefined;
      const target = obj?.action === 'reassign' ? candidates.find((a) => a.name.toLowerCase() === String(obj.agent).toLowerCase() || a.id === String(obj.agent).toLowerCase()) : undefined;
      if (!target) { this.recovery.finish(rid, 'failed', `Diagnosis by ${diagnoser.name}: ${truncate(obj?.diagnosis ?? 'no reassignment possible', 300)} — escalating to owner`); return false; }
      this.recovery.finish(rid, 'succeeded', `Diagnosis by ${diagnoser.name}: ${truncate(obj?.diagnosis ?? '', 300)}`);
      this.recovery.begin({ workflowId: task.workflow_id, taskId: task.id, agentId: target.id, failureKind: fe.kind, error: fe.message, strategy: 'reassign', detail: `Reassigned from ${failing.name} to ${target.name}` });
      this.tasks.clearCheckpoints(task.id);
      this.db.prepare('UPDATE tasks SET agent_id=? WHERE id=?').run(target.id, task.id);
      this.tasks.update(task.id, { status: 'pending', attempt: 0, error: null, ended_at: null });
      this.messages.send({ workflowId: task.workflow_id, taskId: task.id, from: diagnoser.id, to: target.id, type: 'task_assignment', content: `${target.name}, please take over "${task.title}". ${failing.name} could not complete it (${fe.kind}). ${obj?.diagnosis ?? ''}`.trim() });
      this.presence.set(failing.id, { status: 'idle', caption: 'Idle', taskId: null });
      return true;
    } catch (e) {
      this.recovery.finish(rid, 'failed', `Diagnosis unavailable: ${truncate(classifyUnknown(e).message, 200)}`);
      return false;
    }
  }

  private escalateFailure(task: TaskRow, fe: FoundryError) {
    const agent = this.agents.require(task.agent_id); const wf = this.workflows.require(task.workflow_id);
    this.recovery.closeOpenForTask(task.id, 'failed');
    const rid = this.recovery.begin({ workflowId: wf.id, taskId: task.id, agentId: agent.id, failureKind: fe.kind, error: fe.message, strategy: 'escalate_to_owner', detail: 'Automatic recovery exhausted — owner decision needed' });
    this.recovery.finish(rid, 'escalated', 'Waiting for the owner');
    this.workflows.setStatus(wf.id, 'needs_attention', { error: `${task.title}: ${truncate(fe.message, 300)}` });
    this.bus.emit({ type: 'workflow.needs_attention', workflowId: wf.id, taskId: task.id, agentId: agent.id, payload: { reason: 'task_failure', kind: fe.kind } });
    const n = (this.db.prepare("SELECT COUNT(*) n FROM approval_requests WHERE task_id=? AND kind='escalation'").get(task.id) as { n: number }).n;
    const history = this.recovery.list({ taskId: task.id, limit: 10 }).reverse().map((r) => `• ${r.strategy} — ${r.status}${r.detail ? `: ${truncate(r.detail, 120)}` : ''}`).join('\n');
    this.approvals.request({
      workflowId: wf.id, taskId: task.id, agentId: agent.id, kind: 'escalation', dedupeKey: `esc:${task.id}:${n + 1}`,
      title: task.kind === 'plan' ? 'Planning failed' : `${agent.name} is stuck on "${task.title}"`,
      description: `What failed: ${fe.kind} — ${truncate(fe.message, 500)}\nAgent: ${agent.name} · Attempts: ${task.attempt}\n\nRecovery attempted:\n${history || '• (none)'}\n\nApprove = retry the task. Request changes = retry with your guidance. Reject = stop the workflow.`,
      proposedAction: { type: task.kind === 'plan' ? 'plan_failure' : 'task_failure', taskId: task.id, kind: fe.kind },
    });
  }

  /* ───────────── approvals → engine ───────────── */
  private onApprovalResolved(a: ApprovalDto) {
    if (a.kind !== 'escalation' || !a.taskId || !a.workflowId) return;
    const t = this.tasks.row(a.taskId); const wf = this.workflows.row(a.workflowId);
    if (!t || !wf || ['completed', 'failed', 'cancelled'].includes(wf.status)) return;
    const type = a.proposedAction.type as string;
    if (a.status === 'rejected') { this.failWorkflow(wf.id, `Stopped by owner: ${a.title}`); return; }
    if (type === 'review_stalemate') {
      if (a.status === 'approved') { // accept the work as-is
        this.tasks.update(t.id, { status: 'done', error: null, summary: `${t.summary ?? ''} (accepted by owner with open issues)`.trim(), progress: 1 });
        this.afterEscalation(wf.id); this.evaluateWorkflow(wf.id); this.pump(); return;
      }
      const targets = (a.proposedAction.targets as string[]).map((k) => this.tasks.byKey(wf.id, k)).filter((x): x is TaskRow => !!x);
      for (const tg of targets) this.resetTaskForRework({ ...tg, revision_count: Math.max(0, this.settings.get().maxRevisions - 1) } as TaskRow, { feedback: `${tg.feedback ?? ''}\n\nOWNER GUIDANCE: ${a.decisionComment}`.trim(), revision: true });
      this.tasks.clearCheckpoints(t.id); this.tasks.update(t.id, { status: 'pending', attempt: 0, result: null, error: null });
      this.afterEscalation(wf.id); this.pump(); return;
    }
    // task_failure / plan_failure → owner chose to retry (optionally with guidance)
    this.retryTask(t.id, a.status === 'changes_requested' ? a.decisionComment ?? undefined : undefined, 'owner');
  }
  private afterEscalation(workflowId: string) {
    const pendingEsc = (this.approvals.list('pending').filter((p) => p.workflowId === workflowId && p.kind === 'escalation')).length;
    const w = this.workflows.require(workflowId);
    if (!pendingEsc && w.status === 'needs_attention') this.workflows.setStatus(workflowId, w.paused ? 'paused' : this.tasks.rows(workflowId).some((r) => r.kind !== 'plan') ? 'running' : 'planning', { error: null });
  }

  /** Manual or approved retry of a failed task (also revives blocked/cancelled dependants after a stop-on-failure). */
  retryTask(taskId: string, guidance?: string, by = 'owner'): TaskRow {
    const t = this.tasks.require(taskId); const wf = this.workflows.require(t.workflow_id);
    if (wf.status === 'cancelled' || wf.status === 'completed') throw new FoundryError('bad_request', `Workflow is ${wf.status}; start a new one instead`);
    if (!['failed', 'blocked', 'cancelled'].includes(t.status)) throw new FoundryError('bad_request', `Task is ${t.status}; only failed tasks can be retried`);
    if (wf.status === 'failed') {
      for (const r of this.tasks.rows(wf.id)) if (['blocked', 'cancelled'].includes(r.status) && r.id !== t.id) this.tasks.update(r.id, { status: 'pending', error: null, attempt: 0 });
      this.workflows.beginExecution(wf.id, `retry by ${by}`);
    }
    this.audit.log(by, 'task.retry', t.id, { guidance });
    const rid = this.recovery.begin({ workflowId: wf.id, taskId: t.id, agentId: t.agent_id, failureKind: 'unknown', error: t.error ?? 'retry', strategy: 'owner_retry', detail: guidance ? `Retry with guidance: ${truncate(guidance, 200)}` : 'Retry approved by owner' });
    this.recovery.finish(rid, 'succeeded', 'Task re-queued');
    this.resetTaskForRework(t, { feedback: guidance ? `${t.feedback ?? ''}\n\nOWNER GUIDANCE: ${guidance}`.trim() : t.feedback });
    this.presence.set(t.agent_id, { status: 'idle', caption: 'Idle', taskId: null });
    this.workflows.setStatus(wf.id, wf.paused ? 'paused' : t.kind === 'plan' ? 'planning' : 'running', { error: null, completed: false });
    this.bus.emit({ type: 'workflow.resumed', workflowId: wf.id, payload: { reason: 'retry', taskId: t.id } });
    this.pump();
    return this.tasks.require(t.id);
  }

  private failWorkflow(workflowId: string, reason: string) {
    for (const [id, r] of this.running) if (r.workflowId === workflowId) r.abort.abort(new FoundryError('cancelled', reason));
    const failedIds = new Set(this.tasks.rows(workflowId).filter((r) => r.status === 'failed').map((r) => r.id));
    for (const r of this.tasks.rows(workflowId)) {
      if (r.status === 'running' || r.status === 'queued' || r.status === 'waiting_approval') this.tasks.update(r.id, { status: 'cancelled', ended_at: new Date().toISOString() });
      else if (r.status === 'pending') {
        const blocked = [...failedIds].some((f) => this.tasks.descendants(f).includes(r.id));
        this.tasks.update(r.id, blocked ? { status: 'blocked', error: 'Dependency failed' } : { status: 'cancelled' });
      }
    }
    this.approvals.cancelForWorkflow(workflowId);
    this.workflows.setStatus(workflowId, 'failed', { error: reason, completed: true, paused: false });
    this.workflows.endExecutions(workflowId, 'failed');
    const rsf = this.traces.rootSpan(workflowId); if (rsf) this.traces.end(rsf, { status: 'error', output: { reason } });
    this.audit.log('system', 'workflow.failed', workflowId, { reason });
    this.bus.emit({ type: 'workflow.failed', workflowId, payload: { reason } });
    this.resetPresenceFor(workflowId);
  }
  private resetPresenceFor(workflowId: string) {
    for (const a of this.agents.list()) { const p = this.presence.get(a.id); if (p.workflowId === workflowId && p.status !== 'idle') this.presence.set(a.id, { status: 'idle', caption: 'Idle', taskId: null, workflowId: null }); }
  }

  /* ───────────── pause / resume / stop ───────────── */
  pause(workflowId: string) {
    const w = this.workflows.require(workflowId);
    if (!['planning', 'running', 'needs_attention'].includes(w.status)) throw new FoundryError('bad_request', `Cannot pause a ${w.status} workflow`);
    this.workflows.setStatus(workflowId, 'paused', { paused: true });
    this.audit.log('user', 'workflow.pause', workflowId);
    this.bus.emit({ type: 'workflow.paused', workflowId, payload: {} });
    for (const r of this.running.values()) if (r.workflowId === workflowId) this.presence.set(r.agentId, { status: 'paused', caption: 'Paused — will continue at the next step' });
  }
  resume(workflowId: string) {
    const w = this.workflows.require(workflowId);
    if (w.status !== 'paused') throw new FoundryError('bad_request', `Workflow is ${w.status}, not paused`);
    const rows = this.tasks.rows(workflowId);
    const hasEsc = this.approvals.list('pending').some((a) => a.workflowId === workflowId && a.kind === 'escalation');
    this.workflows.setStatus(workflowId, hasEsc ? 'needs_attention' : rows.some((r) => r.kind !== 'plan') ? 'running' : 'planning', { paused: false });
    this.audit.log('user', 'workflow.resume', workflowId);
    this.bus.emit({ type: 'workflow.resumed', workflowId, payload: {} });
    this.wake.emit('resume'); this.pump();
  }
  stop(workflowId: string) {
    const w = this.workflows.require(workflowId);
    if (['completed', 'failed', 'cancelled'].includes(w.status)) throw new FoundryError('bad_request', `Workflow already ${w.status}`);
    this.workflows.setStatus(workflowId, 'cancelled', { completed: true, paused: false, error: 'Stopped by owner' });
    for (const r of this.tasks.rows(workflowId)) if (ACTIVE.has(r.status)) this.tasks.update(r.id, { status: 'cancelled', ended_at: new Date().toISOString() });
    for (const r of this.running.values()) if (r.workflowId === workflowId) r.abort.abort(new FoundryError('cancelled', 'Stopped by owner'));
    this.approvals.cancelForWorkflow(workflowId);
    this.workflows.endExecutions(workflowId, 'cancelled');
    const rsc = this.traces.rootSpan(workflowId); if (rsc) this.traces.end(rsc, { status: 'cancelled' });
    this.audit.log('user', 'workflow.stop', workflowId);
    this.bus.emit({ type: 'workflow.cancelled', workflowId, payload: {} });
    this.resetPresenceFor(workflowId);
    this.wake.emit('resume');
  }
  /** Emergency stop: nothing runs, nothing is granted, nothing can start until the owner releases it. Every live workflow is cancelled (history is kept). */
  killAll(reason = 'Owner engaged the kill switch'): { workflows: number; grantsRevoked: number } {
    this.security.setKilled(true, reason);
    const grantsRevoked = this.grants.revokeAll(); let n = 0;
    for (const w of this.db.prepare("SELECT id FROM workflows WHERE status IN ('planning','running','paused','needs_attention')").all() as { id: string }[]) { try { this.stop(w.id); n++; } catch { /* already finished */ } }
    for (const r of this.running.values()) r.abort.abort(new FoundryError('cancelled', 'kill switch'));
    this.audit.log('user', 'security.kill_switch', null, { reason, workflows: n, grantsRevoked });
    return { workflows: n, grantsRevoked };
  }
  releaseKill() { this.security.setKilled(false, 'released by owner'); this.audit.log('user', 'security.kill_switch_released'); this.pump(); }
  pauseAgent(agentId: string) { this.agents.require(agentId); this.presence.setPaused(agentId, true); this.audit.log('user', 'agent.pause', agentId); }
  resumeAgent(agentId: string) { this.agents.require(agentId); this.presence.setPaused(agentId, false); this.audit.log('user', 'agent.resume', agentId); this.wake.emit('resume'); this.pump(); }
  /** Called by the runner before each step. */
  private async gate(task: TaskRow, signal: AbortSignal): Promise<void> {
    for (;;) {
      if (signal.aborted) throw new FoundryError('cancelled', 'Cancelled');
      const w = this.workflows.row(task.workflow_id);
      if (!w?.paused && !this.presence.get(task.agent_id).paused) return;
      this.presence.set(task.agent_id, { status: 'paused', caption: w?.paused ? 'Paused by owner' : 'Paused (agent)' });
      await new Promise<void>((resolve, reject) => {
        const onWake = () => { signal.removeEventListener('abort', onAbort); resolve(); };
        const onAbort = () => { this.wake.off('resume', onWake); reject(new FoundryError('cancelled', 'Cancelled')); };
        this.wake.once('resume', onWake); signal.addEventListener('abort', onAbort, { once: true });
      });
    }
  }

  /* ───────────── dynamic graph edits ───────────── */
  addTask(workflowId: string, spec: { title: string; description: string; agent: string; dependsOn?: string[]; kind?: TaskKind }, by: string): { key: string; id: string } {
    const w = this.workflows.require(workflowId);
    if (!['running', 'paused', 'needs_attention'].includes(w.status)) throw new FoundryError('bad_request', `Cannot add tasks to a ${w.status} workflow`);
    const agent = this.agents.findByNameOrId(spec.agent);
    if (!agent || !agent.enabled) throw new FoundryError('missing_input', `Unknown agent "${spec.agent}"`);
    const rows = this.tasks.rows(workflowId);
    if (rows.length >= this.settings.get().maxTasksPerPlan * 2) throw new FoundryError('budget', 'Workflow already has the maximum number of tasks');
    const deps = (spec.dependsOn ?? []).map((k) => { const d = this.tasks.byKey(workflowId, k); if (!d) throw new FoundryError('missing_input', `Unknown dependency key "${k}"`); return d.id; });
    let n = rows.length; let key = `t${n}`; while (this.tasks.byKey(workflowId, key)) key = `t${++n}`;
    const row = this.tasks.create({ workflowId, key, title: spec.title, description: spec.description, kind: spec.kind ?? 'work', agentId: agent.id, dependsOn: deps.length ? deps : [rows.find((r) => r.kind === 'plan')?.id].filter((x): x is string => !!x) });
    this.audit.log(by, 'task.added', row.id, { title: spec.title, agent: agent.id });
    this.pump();
    return { key, id: row.id };
  }
  workflowStatus(workflowId: string): string {
    return this.tasks.rows(workflowId).map((r) => `${r.key.padEnd(10)} ${r.status.padEnd(16)} ${(this.agents.get(r.agent_id)?.name ?? r.agent_id).padEnd(8)} ${r.title}${r.error ? ` [error: ${truncate(r.error, 80)}]` : ''}`).join('\n');
  }

  /* ───────────── restart recovery ───────────── */
  /** Re-queue anything that was in flight when the process died; checkpoints let agents continue where they stopped. */
  recoverOnBoot(): { workflows: number; tasks: number } {
    let nt = 0; let nw = 0;
    // Hidden evaluation/replay workflows are never resumed (they spend credits); anything left open by a crash is closed.
    this.db.prepare("UPDATE workflows SET status='cancelled', error='Interrupted by restart', completed_at=? WHERE kind!='live' AND status IN ('planning','running','paused','needs_attention')").run(new Date().toISOString());
    const wfs = this.db.prepare(`SELECT id FROM workflows WHERE kind='live' AND status IN ('planning','running','needs_attention','paused')`).all() as { id: string }[];
    for (const { id } of wfs) {
      nw++;
      this.workflows.endExecutions(id, 'interrupted');
      this.workflows.beginExecution(id, 'resumed after restart');
      for (const t of this.tasks.rows(id)) {
        if (t.status === 'running' || t.status === 'queued' || t.status === 'waiting_approval') {
          nt++;
          this.sessions.markInterrupted(t.id);
          const rid = this.recovery.begin({ workflowId: id, taskId: t.id, agentId: t.agent_id, failureKind: 'agent_crash', error: 'Runtime stopped while this task was in progress', strategy: 'resume_after_restart', detail: `Resuming from ${this.tasks.checkpoints(t.id).length} checkpoint(s)` });
          this.tasks.update(t.id, { status: 'pending', attempt: Math.max(0, t.attempt - 1) });
          this.recovery.finish(rid, 'succeeded', 'Task re-queued');
        }
      }
    }
    this.bus.emit({ type: 'system.notice', payload: { message: nw ? `Recovered ${nw} workflow(s); re-queued ${nt} interrupted task(s).` : 'Runtime started.', recovered: { workflows: nw, tasks: nt } } });
    this.pump();
    return { workflows: nw, tasks: nt };
  }
}
export type { WorkflowStatus };
