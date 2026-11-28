import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import type { AgentStore } from '../agents/agentStore.js';
import type { AgentRunner } from '../agents/runner.js';
import type { TaskStore, WorkflowStore } from '../orchestration/stores.js';
import type { TraceService } from '../services/trace.js';
import { FoundryError } from '../errors.js';
import { newId, nowIso, safeJson } from '../util/ids.js';
import type { SessionService } from './sessions.js';
import { RecordedModelPort, RecordedToolPort, argsHash, type RecordedTool } from './ports.js';

export interface ReplayResult {
  id: string; sourceSessionId: string; sourceTraceId: string; mode: 'recorded' | 'live_model'; status: 'completed' | 'failed'; newTraceId: string; newSessionId: string | null;
  sameResult: boolean | null; sameToolSequence: boolean; originalSteps: number; replayedSteps: number; originalTools: string[]; replayedTools: string[]; toolHits: number; toolMisses: { tool: string; args: unknown }[];
  externalSideEffects: 0; liveToolExecutions: number; originalResult: string | null; replayedResult: string | null; error: string | null;
}

/**
 * Replays a recorded session through the SAME harness loop. Tool calls are answered from the recording by a port that holds no reference to
 * the real executor, so external side effects cannot be repeated. `recorded` also replays the model's responses (deterministic verification of
 * the harness); `live_model` re-asks a real model against the recorded observations (to test a new model / prompt / profile on the same evidence).
 */
export class ReplayService {
  constructor(private db: DB, private bus: EventBus, private traces: TraceService, private sessions: SessionService, private runner: AgentRunner, private tasks: TaskStore, private workflows: WorkflowStore, private agents: AgentStore) {}

  async replay(sessionId: string, o: { mode: 'recorded' | 'live_model'; profileVersionId?: string | null; modelConfigId?: string | null }): Promise<ReplayResult> {
    const src = this.sessions.get(sessionId); if (!src) throw new FoundryError('missing_input', `Session ${sessionId} not found`);
    const base = this.sessions.basePrompt(sessionId); if (!base) throw new FoundryError('bad_request', 'This session has no recorded base prompt (it predates the harness layer) and cannot be replayed');
    const spans = this.traces.spansForSession(sessionId);
    const tools: RecordedTool[] = spans.filter((s) => s.kind === 'tool_call' && s.status !== 'running').map((s) => ({ tool: s.name, hash: argsHash(s.input), text: typeof s.output === 'string' ? s.output : JSON.stringify(s.output ?? ''), ok: s.status === 'ok', denied: s.status === 'denied' }));
    const modelTexts = spans.filter((s) => s.kind === 'model_call' && (s.meta as any).purpose === 'task_step' && s.status === 'ok').map((s) => String(s.output ?? ''));
    if (o.mode === 'recorded' && modelTexts.length === 0) throw new FoundryError('bad_request', 'The recording contains no model responses');
    const srcTask = this.tasks.require(src.taskId); const agent = this.agents.require(src.agentId);
    const taskSpan = spans.find((s) => s.kind === 'session') ? this.db.prepare("SELECT output FROM trace_spans WHERE task_id=? AND kind='task' AND status='ok' ORDER BY seq DESC LIMIT 1").get(src.taskId) as { output: string | null } | undefined : undefined;
    const originalResult: string | null = safeJson<{ result?: string } | null>(taskSpan?.output ?? null, null)?.result ?? srcTask.result ?? null;

    // a hidden workflow + task that mirror the source, so the unmodified loop (checkpoints, session, trace) can run
    const wf = this.workflows.create(`replay of ${srcTask.title}`, null, 'replay', 'running');
    this.traces.start({ traceId: wf.id, kind: 'workflow', name: `replay · ${srcTask.title}`, workflowId: wf.id, input: { sourceSession: sessionId, mode: o.mode }, meta: { replayOf: src.traceId } });
    const task = this.tasks.create({ workflowId: wf.id, key: srcTask.key, title: srcTask.title, description: srcTask.description, kind: srcTask.kind, agentId: src.agentId });
    this.tasks.update(task.id, { status: 'running', attempt: 1, started_at: nowIso() }, false);
    const id = newId('rpl'); this.db.prepare('INSERT INTO replay_runs (id,source_session_id,source_trace_id,mode,status,new_workflow_id,new_task_id,created_at) VALUES (?,?,?,?,?,?,?,?)').run(id, sessionId, src.traceId, o.mode, 'running', wf.id, task.id, nowIso());

    const modelPort = o.mode === 'recorded' ? new RecordedModelPort(modelTexts) : undefined; const toolPort = new RecordedToolPort(tools);
    const ctl = new AbortController();
    const out = await this.runner.runTask(task.id, ctl.signal, { mode: 'replay', profileVersionId: o.profileVersionId ?? src.profileVersionId, skillVersionIds: src.skillVersionIds, baseMessages: base, modelPort, toolPort, modelChain: o.modelConfigId ? [o.modelConfigId] : undefined });
    const replaySession = this.sessions.forTask(task.id)[0] ?? null;
    const rSpans = replaySession ? this.traces.spansForSession(replaySession.id) : [];
    const replayedTools = rSpans.filter((s) => s.kind === 'decision' && s.name.startsWith('use ')).map((s) => `${s.name.slice(4)}#${argsHash((s.output as any)?.args)}`);
    const originalTools = spans.filter((s) => s.kind === 'decision' && s.name.startsWith('use ') && s.status === 'ok').map((s) => `${s.name.slice(4)}#${argsHash((s.output as any)?.args)}`);
    const replayedResult = out.ok ? out.result : null;
    const live = (this.db.prepare('SELECT COUNT(*) n FROM tool_executions WHERE task_id=?').get(task.id) as { n: number }).n;
    this.tasks.update(task.id, { status: out.ok ? 'done' : 'failed', result: replayedResult, error: out.ok ? null : out.error.message, ended_at: nowIso() }, false);
    this.workflows.setStatus(wf.id, out.ok ? 'completed' : 'failed', { completed: true, error: out.ok ? null : out.error.message });
    const rs = this.traces.rootSpan(wf.id); if (rs) this.traces.end(rs, { status: out.ok ? 'ok' : 'error' });
    const res: ReplayResult = {
      id, sourceSessionId: sessionId, sourceTraceId: src.traceId, mode: o.mode, status: out.ok ? 'completed' : 'failed', newTraceId: wf.id, newSessionId: replaySession?.id ?? null,
      sameResult: originalResult != null && replayedResult != null ? originalResult.trim() === replayedResult.trim() : null, sameToolSequence: JSON.stringify(originalTools) === JSON.stringify(replayedTools),
      originalSteps: modelTexts.length, replayedSteps: rSpans.filter((s) => s.kind === 'model_call').length || (modelPort ? modelPort.consumed : 0), originalTools, replayedTools, toolHits: toolPort.hits, toolMisses: toolPort.misses,
      externalSideEffects: 0, liveToolExecutions: live, originalResult, replayedResult, error: out.ok ? null : out.error.message,
    };
    this.db.prepare('UPDATE replay_runs SET status=?, result=?, ended_at=? WHERE id=?').run(res.status, JSON.stringify(res), nowIso(), id);
    this.bus.emit({ type: 'replay.completed', workflowId: wf.id, payload: { replayId: id, mode: o.mode, status: res.status, sameResult: res.sameResult } });
    return res;
  }
  list(limit = 30): ReplayResult[] { return (this.db.prepare("SELECT result FROM replay_runs WHERE result IS NOT NULL ORDER BY created_at DESC LIMIT ?").all(limit) as { result: string }[]).map((r) => JSON.parse(r.result)); }
}
