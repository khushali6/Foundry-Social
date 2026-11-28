import type { AgentDto } from '@foundry/shared';
import type { EventBus } from '../events/eventBus.js';
import type { AgentStore } from './agentStore.js';
import type { ModelGateway } from '../providers/gateway.js';
import type { ChatMessage } from '../providers/types.js';
import type { ToolExecutor } from '../tools/executor.js';
import type { ToolContext, ToolHooks } from '../tools/types.js';
import type { MemoryService } from '../services/memory.js';
import type { MessageService } from '../services/messages.js';
import type { PresenceService } from '../services/presence.js';
import type { RecoveryService } from '../services/recovery.js';
import type { SettingsService } from '../services/settings.js';
import type { TaskStore, TaskRow } from '../orchestration/stores.js';
import type { WorkflowStore } from '../orchestration/stores.js';
import { FoundryError, classifyUnknown } from '../errors.js';
import { truncate } from '../util/ids.js';
import { extractJsonObject } from './json.js';
import { agentSystemPrompt, taskPrompt } from './prompts.js';

export interface ReviewIssue { target: string; problem: string; fix: string }
export type TaskOutcome =
  | { ok: true; result: string; summary: string; verdict?: 'pass' | 'revise'; issues: ReviewIssue[] }
  | { ok: false; error: FoundryError };

export type ToolCtxBase = Omit<ToolContext, 'agent' | 'taskId' | 'workflowId' | 'signal' | 'hooks'>;
const MAX_REPAIRS = 2;

export class AgentRunner {
  hooks!: ToolHooks;
  /** Awaits while the workflow/agent is paused; rejects if the task is cancelled meanwhile. Injected by the engine. */
  gate: (task: TaskRow, signal: AbortSignal) => Promise<void> = async () => undefined;
  constructor(
    private bus: EventBus, private agents: AgentStore, private gateway: ModelGateway, private tools: ToolExecutor, private memory: MemoryService, private messages: MessageService,
    private presence: PresenceService, private recovery: RecoveryService, private settings: SettingsService, private tasks: TaskStore, private workflows: WorkflowStore, private toolCtx: ToolCtxBase,
  ) {}

  private caption(task: TaskRow, objective: string) {
    return task.kind === 'review' ? `Reviewing: ${truncate(task.title, 60)}` : task.kind === 'deliver' ? `Preparing delivery: ${truncate(task.title, 50)}` : `Working on: ${truncate(task.title, 60)}`;
  }

  /** Executes one task attempt to completion. Fully checkpointed: after a crash it resumes from the persisted transcript. */
  async runTask(taskId: string, signal: AbortSignal): Promise<TaskOutcome> {
    try { return await this.run(taskId, signal); }
    catch (e) { return { ok: false, error: classifyUnknown(e) }; }
  }

  private async run(taskId: string, signal: AbortSignal): Promise<TaskOutcome> {
    const task = this.tasks.require(taskId);
    const agent = this.agents.require(task.agent_id);
    const wf = this.workflows.require(task.workflow_id);
    const team = this.agents.list();
    const toolList = this.tools.availableTools(agent);
    const deps = this.tasks.depsOf(task.id).map((d) => this.tasks.require(d));
    const nameOf = (id: string) => this.agents.get(id)?.name ?? id;
    const upstream = deps.filter((d) => d.kind !== 'plan' && d.result).map((d) => ({ key: d.key, title: d.title, agentName: nameOf(d.agent_id), result: d.result! }));
    const reviewTargets = task.kind === 'review' ? deps.filter((d) => d.kind !== 'plan').map((d) => ({ key: d.key, title: d.title, agentName: nameOf(d.agent_id) })) : [];
    const inbox = this.messages.inboxFor(agent.id, wf.id).map((m) => ({ ...m, fromName: m.from === 'user' ? 'Owner' : nameOf(m.from) }));
    const seen = new Set(inbox.map((m) => m.id));
    const memories = this.memory.retrieve({ agentId: agent.id, query: `${task.title} ${task.description} ${wf.objective}`, limit: 5 });
    const upstreamBudget = Math.max(1500, Math.floor(14000 / Math.max(1, upstream.length)));
    const messages: ChatMessage[] = [
      { role: 'system', content: agentSystemPrompt(agent, team, toolList, 'task') },
      { role: 'user', content: taskPrompt({ task: this.tasks.dto(task), objective: wf.objective, upstream, reviewTargets, feedback: task.feedback, previousResult: task.feedback ? task.result : null, inbox, memories, maxUpstreamChars: upstreamBudget }) },
    ];

    // ── rebuild the transcript from checkpoints (resume-after-restart) ──
    const cps = this.tasks.checkpoints(task.id);
    let pending: { seq: number; action: any } | null = null;
    let replayedFinal: any = null;
    for (const cp of cps) {
      if (cp.kind === 'assistant') messages.push({ role: 'assistant', content: cp.data.text });
      else messages.push({ role: 'user', content: cp.data.text });
    }
    const last = cps[cps.length - 1];
    if (last?.kind === 'assistant') { if (last.data.action?.action === 'tool') pending = { seq: last.seq, action: last.data.action }; else if (last.data.action?.action === 'final') replayedFinal = last.data.action; }

    this.presence.goToDesk(agent.id, 'task');
    this.presence.set(agent.id, { status: 'thinking', caption: this.caption(task, wf.objective), taskId: task.id, workflowId: wf.id });

    const limit = agent.config.stepLimit;
    let steps = cps.filter((c) => c.kind === 'assistant').length;
    let repairs = 0; let openRepair = null as { id: string; kind: 'invalid_json' | 'invalid_deliverable' } | null;
    const failStreak = new Map<string, number>();

    const finalize = (obj: any): TaskOutcome | { invalid: string } => this.validateFinal(task, obj);

    for (;;) {
      if (signal.aborted) throw new FoundryError('cancelled', 'Cancelled');
      await this.gate(task, signal);

      if (replayedFinal) {
        const v = finalize(replayedFinal); replayedFinal = null;
        if (!('invalid' in v)) return v;
      }
      if (pending) {
        const p = pending; pending = null;
        const obs = await this.execTool(agent, task, p.seq, p.action, signal);
        if (obs.fatal) return { ok: false, error: obs.fatal };
        const text = `Observation (${p.action.tool})${obs.ok ? '' : ' — FAILED'}:\n${obs.text}`;
        this.tasks.addCheckpoint(task.id, 'observation', { text, tool: p.action.tool, ok: obs.ok });
        messages.push({ role: 'user', content: text });
        const n = obs.ok || obs.denied ? 0 : (failStreak.get(p.action.tool) ?? 0) + 1; failStreak.set(p.action.tool, n);
        if (n >= 3) return { ok: false, error: new FoundryError('tool_failure', `Tool "${p.action.tool}" failed ${n} times in a row: ${truncate(obs.text, 300)}`) };
        continue;
      }
      if (steps >= limit) return { ok: false, error: new FoundryError('loop_exhausted', `Agent used all ${limit} steps without finishing`) };

      for (const m of this.messages.inboxFor(agent.id, wf.id, 6)) {
        if (seen.has(m.id)) continue; seen.add(m.id);
        const text = `New message from ${m.from === 'user' ? 'the Owner' : nameOf(m.from)} (${m.type.replace('_', ' ')}): ${m.content}`;
        this.tasks.addCheckpoint(task.id, 'note', { text }); messages.push({ role: 'user', content: text });
      }
      if (steps === limit - 1 && limit > 1) { const text = 'This is your LAST step. Reply now with the final action (action:"final") using what you have; state limitations honestly.'; this.tasks.addCheckpoint(task.id, 'note', { text }); messages.push({ role: 'user', content: text }); }

      this.presence.set(agent.id, { status: 'thinking', caption: this.caption(task, wf.objective) });
      const res = await this.gateway.call({
        agentId: agent.id, taskId: task.id, workflowId: wf.id, messages, purpose: 'task_step', signal,
        onRetry: (r) => this.presence.set(agent.id, { status: 'blocked', caption: `Model ${r.kind.replace('_', ' ')} — retrying in ${Math.ceil(r.delayMs / 1000)}s` }),
        onFallback: (f) => this.presence.set(agent.id, { status: 'thinking', caption: `Switching to fallback model ${f.to}` }),
      });
      steps++;
      const obj = extractJsonObject(res.text) as any;
      const seq = this.tasks.addCheckpoint(task.id, 'assistant', { text: res.text, action: obj && typeof obj === 'object' ? obj : null });
      messages.push({ role: 'assistant', content: res.text });
      this.tasks.update(task.id, { progress: Math.min(0.9, steps / limit) });

      const reject = (kind: 'invalid_json' | 'invalid_deliverable', why: string): FoundryError | null => {
        repairs++;
        if (openRepair) { this.recovery.finish(openRepair.id, 'failed', 'Reply still invalid'); openRepair = null; }
        if (repairs > MAX_REPAIRS) return new FoundryError(kind, `${why} (gave up after ${MAX_REPAIRS} repair attempts)`);
        const rid = this.recovery.begin({ workflowId: wf.id, taskId: task.id, agentId: agent.id, failureKind: kind, error: why, strategy: kind === 'invalid_json' ? 'repair_prompt' : 'repair_deliverable', detail: `Asked ${agent.name} to correct the reply (${repairs}/${MAX_REPAIRS})` });
        openRepair = { id: rid, kind };
        const text = kind === 'invalid_json'
          ? `Your last reply could not be used: ${why}. Reply again with exactly ONE JSON object following the response protocol (action "tool" or "final").`
          : `Your final answer was rejected: ${why}. Fix it and reply again with the final action.`;
        this.tasks.addCheckpoint(task.id, 'note', { text }); messages.push({ role: 'user', content: text });
        return null;
      };

      if (!obj || typeof obj !== 'object' || (obj.action !== 'tool' && obj.action !== 'final')) {
        const err = reject('invalid_json', !obj ? 'it was not valid JSON' : 'the object has no valid "action" ("tool" or "final")');
        if (err) return { ok: false, error: err }; continue;
      }
      if (obj.action === 'tool') {
        if (typeof obj.tool !== 'string') { const err = reject('invalid_json', 'tool call is missing the "tool" name'); if (err) return { ok: false, error: err }; continue; }
        if (openRepair) { this.recovery.finish(openRepair.id, 'succeeded', 'Valid reply received'); openRepair = null; }
        pending = { seq, action: obj };
        continue;
      }
      if (openRepair?.kind === 'invalid_json') { this.recovery.finish(openRepair.id, 'succeeded', 'Reply is now well-formed'); openRepair = null; }
      const v = finalize(obj);
      if ('invalid' in v) { const err = reject('invalid_deliverable', v.invalid); if (err) return { ok: false, error: err }; continue; }
      if (openRepair) { this.recovery.finish(openRepair.id, 'succeeded', 'Valid final answer received'); openRepair = null; }
      this.storeMemories(agent, task, obj);
      return v;
    }
  }

  private validateFinal(task: TaskRow, obj: any): TaskOutcome | { invalid: string } {
    const result = typeof obj.result === 'string' ? obj.result.trim() : '';
    if (result.length < 20) return { invalid: '"result" is missing or too short — provide the complete work product' };
    if (/^(todo|tbd|n\/a|lorem ipsum|\.\.\.)/i.test(result)) return { invalid: '"result" looks like a placeholder' };
    const summary = typeof obj.summary === 'string' && obj.summary.trim() ? obj.summary.trim() : truncate(result.replace(/\s+/g, ' '), 200);
    let verdict: 'pass' | 'revise' | undefined; let issues: ReviewIssue[] = [];
    if (task.kind === 'review') {
      if (obj.verdict !== 'pass' && obj.verdict !== 'revise') return { invalid: 'review tasks must include "verdict": "pass" or "revise"' };
      verdict = obj.verdict;
      issues = (Array.isArray(obj.issues) ? obj.issues : []).filter((i: any) => i && typeof i.problem === 'string').map((i: any) => ({ target: String(i.target ?? ''), problem: String(i.problem), fix: String(i.fix ?? '') }));
      if (verdict === 'revise' && issues.length === 0) return { invalid: 'verdict "revise" requires at least one issue with a "problem" and "fix"' };
    }
    return { ok: true, result, summary, verdict, issues };
  }

  private storeMemories(agent: AgentDto, task: TaskRow, obj: any) {
    const mems = Array.isArray(obj.memories) ? obj.memories.slice(0, 5) : [];
    for (const m of mems) {
      if (!m || typeof m.content !== 'string' || m.content.trim().length < 8) continue;
      const kind = ['fact', 'lesson', 'decision', 'preference'].includes(m.kind) ? m.kind : 'fact';
      this.memory.add({ scope: 'agent', agentId: agent.id, kind, content: truncate(m.content.trim(), 600), source: `task ${task.key}: ${truncate(task.title, 60)}`, sourceRef: task.id, importance: Math.min(1, Math.max(0, Number(m.importance) || 0.5)) });
    }
  }

  private async execTool(agent: AgentDto, task: TaskRow, seq: number, action: any, signal: AbortSignal) {
    return this.tools.run({ agent, taskId: task.id, workflowId: task.workflow_id, step: seq, tool: String(action.tool), rawArgs: action.args ?? {}, signal, ctx: { ...this.toolCtx, hooks: this.hooks } });
  }

  /** A colleague answers a focused question (single model call, no tools). Bounded per task and per workflow. */
  async consult(fromId: string, toName: string, question: string, ctx: { taskId: string; workflowId: string }): Promise<string> {
    const from = this.agents.require(fromId);
    const to = this.agents.findByNameOrId(toName);
    if (!to || !to.enabled) throw new FoundryError('missing_input', `No colleague named "${toName}". Colleagues: ${this.agents.list().filter((a) => a.id !== fromId && a.enabled).map((a) => a.name).join(', ')}`);
    if (to.id === from.id) throw new FoundryError('bad_request', 'You cannot ask yourself');
    const maxHelp = this.settings.get().maxHelpRequestsPerTask;
    const used = this.messages.chatterCount(ctx.workflowId, ctx.taskId, from.id) ;
    if (used >= maxHelp * 2 || (this.messages.list({ taskId: ctx.taskId }).filter((m) => m.type === 'help_request' && m.from === from.id).length >= maxHelp)) {
      throw new FoundryError('tool_failure', `Help-request limit reached for this task (${maxHelp}). Continue with what you have.`);
    }
    const task = this.tasks.require(ctx.taskId); const wf = this.workflows.require(ctx.workflowId);
    const req = this.messages.send({ workflowId: ctx.workflowId, taskId: ctx.taskId, from: from.id, to: to.id, type: 'help_request', content: question, animate: false, contextRefs: [{ kind: 'task', id: task.id, label: task.title }] });
    const beforeFrom = this.presence.get(from.id); const beforeTo = this.presence.get(to.id);
    this.presence.move(from.id, `near:${to.deskSlot}`, 'walk', 'help_request');
    this.presence.set(from.id, { status: 'collaborating', caption: `Asking ${to.name}: ${truncate(question, 55)}` });
    if (beforeTo.status === 'idle') this.presence.set(to.id, { status: 'talking', caption: `Answering ${from.name}…` });
    try {
      const memories = this.memory.retrieve({ agentId: to.id, query: question, limit: 4 });
      const sys = agentSystemPrompt(to, this.agents.list(), [], 'consult');
      const user = `${from.name} (working on "${task.title}" for the objective: ${wf.objective}) asks:\n${question}${memories.length ? `\n\nRelevant things you remember:\n${memories.map((m) => `- ${truncate(m.content, 300)}`).join('\n')}` : ''}`;
      const res = await this.gateway.call({ agentId: to.id, taskId: ctx.taskId, workflowId: ctx.workflowId, messages: [{ role: 'system', content: sys }, { role: 'user', content: user }], purpose: 'consult' });
      const answer = res.text.trim();
      this.messages.send({ workflowId: ctx.workflowId, taskId: ctx.taskId, from: to.id, to: from.id, type: 'help_response', content: answer, inReplyTo: req.id, animate: false });
      return answer;
    } finally {
      if (this.presence.get(from.id).status === 'collaborating') this.presence.set(from.id, { status: beforeFrom.status === 'collaborating' ? 'thinking' : beforeFrom.status, caption: beforeFrom.caption });
      this.presence.goToDesk(from.id, 'returning');
      if (this.presence.get(to.id).status === 'talking') this.presence.set(to.id, { status: beforeTo.status, caption: beforeTo.caption });
    }
  }
}
