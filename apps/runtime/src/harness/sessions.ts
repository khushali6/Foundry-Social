import type { AgentDto, HarnessConfig, SessionDto } from '@foundry/shared';
import { parseHarnessConfig, skillContentSchema, type SkillContent } from '@foundry/shared';
import type { DB } from '../db/database.js';
import type { AgentStore } from '../agents/agentStore.js';
import type { ToolRegistry } from '../tools/registry.js';
import type { TraceService } from '../services/trace.js';
import type { TaskRow } from '../orchestration/stores.js';
import { newId, nowIso, safeJson } from '../util/ids.js';
import { hashOf, type VersionService } from './versions.js';
import type { ProfileService, SkillService } from './profiles.js';

export interface SessionOverrides { profileVersionId?: string | null; skillVersionIds?: string[] | null; mode?: 'live' | 'eval' | 'replay' }
export interface ActiveSession { id: string; spanId: string | null; mode: 'live' | 'eval' | 'replay'; profileVersionId: string; agentVersionId: string; config: HarnessConfig; skills: { id: string; name: string; versionId: string; content: SkillContent }[]; resumed: boolean; toolDefsHash: string }

/** A session is the durable identity of one agent working one task: it pins the exact profile / skill / instruction versions so a task resumed after a restart (or a config edit) behaves the way it started. */
export class SessionService {
  constructor(private db: DB, private versions: VersionService, private profiles: ProfileService, private skills: SkillService, private traces: TraceService, private registry: ToolRegistry, private agents: AgentStore) {}

  /** Captures direct edits to an agent's role/personality/instructions as a new immutable version when they changed. */
  ensureAgentVersion(agent: AgentDto): string {
    const content = { role: agent.role, title: agent.title, personality: agent.personality, instructions: agent.instructions };
    const cur = this.versions.active('agent_instructions', agent.id);
    if (cur && hashOf(cur.content) === hashOf(content)) return cur.id;
    return this.versions.create('agent_instructions', agent.id, content, { note: cur ? 'Detected edit' : 'Initial', createdBy: cur ? 'owner' : 'system' }).id;
  }
  toolDefsHash(): string { return hashOf(this.registry.list().map((t) => [t.name, t.category, t.inputSchema])); }

  begin(task: TaskRow, agent: AgentDto, ov: SessionOverrides = {}): ActiveSession {
    const open = this.db.prepare("SELECT * FROM harness_sessions WHERE task_id=? AND status='running' ORDER BY started_at DESC LIMIT 1").get(task.id) as Record<string, any> | undefined;
    if (open && !ov.profileVersionId) return this.resume(open);
    const resolved = this.profiles.resolveFor(agent);
    const pv = ov.profileVersionId ? this.versions.require(ov.profileVersionId) : resolved.version;
    const skillVersions = ov.skillVersionIds ? ov.skillVersionIds.map((id) => this.versions.require(id)) : this.skills.forAgent(agent.id).map((s) => s.skill.activeVersion);
    const skills = skillVersions.map((v) => ({ id: v.refId, name: (this.db.prepare('SELECT name FROM skills WHERE id=?').get(v.refId) as { name: string } | undefined)?.name ?? v.refId, versionId: v.id, content: skillContentSchema.parse(v.content) }));
    const id = newId('ses'); const mode = ov.mode ?? 'live'; const agentVersionId = this.ensureAgentVersion(agent); const hash = this.toolDefsHash();
    const spanId = this.traces.start({ traceId: task.workflow_id, parentId: this.traces.openSpan(task.id, 'task') ?? this.traces.rootSpan(task.workflow_id), kind: 'session', name: `${agent.name} session`, workflowId: task.workflow_id, taskId: task.id, sessionId: id, agentId: agent.id, meta: { mode, profileVersionId: pv.id, agentVersionId, skillVersionIds: skills.map((s) => s.versionId), toolDefsHash: hash } });
    this.db.prepare('INSERT INTO harness_sessions (id,task_id,workflow_id,agent_id,trace_id,span_id,mode,profile_version_id,agent_version_id,skill_version_ids,tool_defs_hash,status,started_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(id, task.id, task.workflow_id, agent.id, task.workflow_id, spanId, mode, pv.id, agentVersionId, JSON.stringify(skills.map((s) => s.versionId)), hash, 'running', nowIso());
    return { id, spanId, mode, profileVersionId: pv.id, agentVersionId, config: parseHarnessConfig(pv.content), skills, resumed: false, toolDefsHash: hash };
  }
  private resume(r: Record<string, any>): ActiveSession {
    const skillIds = safeJson<string[]>(r.skill_version_ids, []);
    const skills = skillIds.map((vid) => { const v = this.versions.require(vid); return { id: v.refId, name: (this.db.prepare('SELECT name FROM skills WHERE id=?').get(v.refId) as { name: string } | undefined)?.name ?? v.refId, versionId: v.id, content: skillContentSchema.parse(v.content) }; });
    this.db.prepare('UPDATE harness_sessions SET resumed_count=resumed_count+1 WHERE id=?').run(r.id);
    // A crash closed the old span as "interrupted"; open a fresh session span so the timeline shows the resume explicitly.
    const spanId = this.traces.start({ traceId: r.trace_id, parentId: this.traces.openSpan(r.task_id, 'task') ?? this.traces.rootSpan(r.trace_id), kind: 'session', name: 'session resumed', workflowId: r.workflow_id, taskId: r.task_id, sessionId: r.id, agentId: r.agent_id, meta: { resumed: true, profileVersionId: r.profile_version_id } });
    this.db.prepare('UPDATE harness_sessions SET span_id=? WHERE id=?').run(spanId, r.id);
    return { id: r.id, spanId, mode: r.mode, profileVersionId: r.profile_version_id, agentVersionId: r.agent_version_id, config: parseHarnessConfig(this.versions.require(r.profile_version_id).content), skills, resumed: true, toolDefsHash: r.tool_defs_hash };
  }
  saveContext(session: ActiveSession, task: TaskRow, step: number, ctx: { totalTokens: number; budgetTokens: number; sources: unknown[]; compaction: unknown }): { id: string; spanId: string } {
    const id = newId('ctx');
    const spanId = this.traces.point({ traceId: task.workflow_id, parentId: session.spanId, kind: 'context', name: `context · step ${step}`, workflowId: task.workflow_id, taskId: task.id, sessionId: session.id, agentId: task.agent_id, input: { sources: ctx.sources }, meta: { tokens: ctx.totalTokens, budget: ctx.budgetTokens, compaction: ctx.compaction } });
    this.db.prepare('INSERT INTO context_records (id,span_id,session_id,task_id,step,total_tokens,budget_tokens,sources,compaction,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(id, spanId, session.id, task.id, step, ctx.totalTokens, ctx.budgetTokens, JSON.stringify(ctx.sources), ctx.compaction ? JSON.stringify(ctx.compaction) : null, nowIso());
    return { id, spanId };
  }
  contexts(sessionId: string) { return (this.db.prepare('SELECT * FROM context_records WHERE session_id=? ORDER BY step, created_at').all(sessionId) as Record<string, any>[]).map((r) => ({ id: r.id, spanId: r.span_id, sessionId: r.session_id, taskId: r.task_id, step: r.step, totalTokens: r.total_tokens, budgetTokens: r.budget_tokens, sources: safeJson(r.sources, []), compaction: r.compaction ? safeJson(r.compaction, null) : null, createdAt: r.created_at })); }
  saveBasePrompt(sessionId: string, base: { system: string; user: string }) { this.db.prepare('UPDATE harness_sessions SET base_prompt=? WHERE id=? AND base_prompt IS NULL').run(JSON.stringify(base), sessionId); }
  basePrompt(sessionId: string): { system: string; user: string } | null { const r = this.db.prepare('SELECT base_prompt b FROM harness_sessions WHERE id=?').get(sessionId) as { b: string | null } | undefined; return r?.b ? JSON.parse(r.b) : null; }
  end(sessionId: string, status: 'completed' | 'failed' | 'cancelled' | 'interrupted') {
    const r = this.db.prepare('SELECT span_id FROM harness_sessions WHERE id=?').get(sessionId) as { span_id: string | null } | undefined;
    this.db.prepare('UPDATE harness_sessions SET status=?, ended_at=? WHERE id=?').run(status, nowIso(), sessionId);
    if (r?.span_id) this.traces.end(r.span_id, { status: status === 'completed' ? 'ok' : status === 'cancelled' ? 'cancelled' : 'error', meta: { outcome: status } });
  }
  /** After a crash: sessions left "running" for tasks that are re-queued stay resumable; their dangling spans are closed as interrupted. */
  markInterrupted(taskId: string) { this.traces.closeInterrupted({ taskId }); }
  dto(r: Record<string, any>): SessionDto { return { id: r.id, taskId: r.task_id, workflowId: r.workflow_id, agentId: r.agent_id, traceId: r.trace_id, mode: r.mode, profileVersionId: r.profile_version_id, agentVersionId: r.agent_version_id, skillVersionIds: safeJson(r.skill_version_ids, []), status: r.status, startedAt: r.started_at, endedAt: r.ended_at, resumedCount: r.resumed_count }; }
  get(id: string): SessionDto | null { const r = this.db.prepare('SELECT * FROM harness_sessions WHERE id=?').get(id) as Record<string, any> | undefined; return r ? this.dto(r) : null; }
  forTrace(traceId: string): SessionDto[] { return (this.db.prepare('SELECT * FROM harness_sessions WHERE trace_id=? ORDER BY started_at').all(traceId) as Record<string, any>[]).map((r) => this.dto(r)); }
  forTask(taskId: string): SessionDto[] { return (this.db.prepare('SELECT * FROM harness_sessions WHERE task_id=? ORDER BY started_at').all(taskId) as Record<string, any>[]).map((r) => this.dto(r)); }
}
