import type { AgentDto, PermissionCategory, PermissionLevel, ToolExecutionDto } from '@foundry/shared';
import { DEFAULT_PERMISSIONS } from '@foundry/shared';
import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import type { SettingsService } from '../services/settings.js';
import type { ApprovalService } from '../services/approvals.js';
import type { AuditLog } from '../services/audit.js';
import type { PresenceService } from '../services/presence.js';
import { FoundryError, classifyUnknown } from '../errors.js';
import { newId, nowIso, safeJson, truncate } from '../util/ids.js';
import { redact } from '../security/redact.js';
import type { ToolRegistry } from './registry.js';
import type { NetPort, ProxyPort, ToolAuth, ToolContext, ToolDef, ToolEnv } from './types.js';
import type { PolicyEngine } from '../security/policy.js';
import type { SecurityService } from '../security/guard.js';
import type { CredentialProxy } from '../security/credentialProxy.js';
import { safeFetch } from './safeFetch.js';
import type { HarnessConfig } from '@foundry/shared';
import type { TraceService } from '../services/trace.js';

export interface ToolRunInput { mode?: 'live' | 'eval' | 'replay'; env?: ToolEnv; config?: HarnessConfig; sessionId?: string | null; agent: AgentDto; taskId: string; workflowId: string; step: number; tool: string; rawArgs: unknown; signal: AbortSignal; ctx: Omit<ToolContext, 'agent' | 'taskId' | 'workflowId' | 'signal' | 'auth' | 'net' | 'proxy'> }
export interface ToolObservation { ok: boolean; text: string; denied?: boolean; fatal?: FoundryError }

export function effectiveLevel(agent: AgentDto, category: PermissionCategory, workspacePerms: Partial<Record<PermissionCategory, PermissionLevel>>): PermissionLevel {
  return agent.config.permissionOverrides[category] ?? workspacePerms[category] ?? DEFAULT_PERMISSIONS[category];
}

/**
 * The single choke point for agent actions. Order: tool exists → agent allowed → permission level → argument validation →
 * approval (re-verified in the DB right before execution) → execution with timeout → recorded + audited.
 */
export class ToolExecutor {
  constructor(private db: DB, private bus: EventBus, private registry: ToolRegistry, private settings: SettingsService, private approvals: ApprovalService, private audit: AuditLog, private presence: PresenceService, private traces: TraceService | null,
    private policy: PolicyEngine, private security: SecurityService, private proxy: CredentialProxy, private allowPrivateNetworks: boolean) {}

  levelFor(agent: AgentDto, tool: ToolDef): PermissionLevel {
    if (agent.config.allowedTools && !agent.config.allowedTools.includes(tool.name)) return 'restricted';
    if (tool.plannerOnly && !agent.canPlan) return 'restricted';
    return effectiveLevel(agent, tool.category, this.settings.get().permissions);
  }
  /** Tools to advertise to an agent (restricted ones are hidden, and refused if called anyway). */
  availableTools(agent: AgentDto, config?: HarnessConfig): { tool: ToolDef; level: PermissionLevel }[] {
    const allow = config?.tools.allow; const deny = config?.tools.deny ?? [];
    return this.registry.all().filter((t) => (!allow || allow.includes(t.name)) && !deny.includes(t.name)).map((tool) => ({ tool, level: this.levelFor(agent, tool) })).filter((x) => x.level !== 'restricted');
  }
  def(name: string) { return this.registry.get(name); }

  private pres(i: ToolRunInput, p: Parameters<PresenceService['set']>[1]) { if ((i.mode ?? 'live') === 'live') this.presence.set(i.agent.id, p); }

  private record(id: string, patch: Partial<{ status: string; result: string | null; error: string | null; approval_id: string | null; ended: boolean }>) {
    const sets: string[] = []; const args: unknown[] = [];
    if (patch.status) { sets.push('status=?'); args.push(patch.status); }
    if (patch.result !== undefined) { sets.push('result=?'); args.push(patch.result); }
    if (patch.error !== undefined) { sets.push('error=?'); args.push(patch.error); }
    if (patch.approval_id !== undefined) { sets.push('approval_id=?'); args.push(patch.approval_id); }
    if (patch.ended) { sets.push('ended_at=?'); args.push(nowIso()); }
    if (sets.length) this.db.prepare(`UPDATE tool_executions SET ${sets.join(',')} WHERE id=?`).run(...args, id);
  }

  async run(i: ToolRunInput): Promise<ToolObservation> {
    const tdef = this.registry.get(i.tool);
    const span = this.traces?.start({ traceId: i.workflowId, parentId: this.traces.parentFor(i.workflowId, i.taskId), kind: 'tool_call', name: i.tool, workflowId: i.workflowId, taskId: i.taskId, sessionId: i.sessionId, agentId: i.agent.id, input: i.rawArgs, meta: { step: i.step, category: tdef?.category, sideEffect: tdef?.sideEffect, idempotent: tdef?.idempotent, mode: i.mode ?? 'live' } });
    try {
      const obs = await this.runInner(i);
      if (span) this.traces!.end(span, { status: obs.ok ? 'ok' : obs.denied ? 'denied' : 'error', output: obs.text });
      return obs;
    } catch (e) { if (span) this.traces!.end(span, { status: 'cancelled', output: String((e as Error).message) }); throw e; }
  }

  /** Network as a capability: allow-listed domains, private ranges blocked, or served from fixtures in an evaluation (no real egress). */
  private netFor(i: ToolRunInput, ev: { workflowId: string; taskId: string; agentId: string }): NetPort {
    const fx = i.env?.fixtures;
    if (fx) return { async fetch(url) { const body = fx.pages[url] ?? fx.pages[url.replace(/\/+$/, '')]; if (body === undefined) throw new FoundryError('tool_failure', `HTTP 404 fetching ${url} (not in this evaluation's fixtures)`); return { url, status: 200, contentType: 'text/html', body, truncated: false }; } };
    const domains = i.env?.allowedDomains ?? i.config?.tools.network.allowedDomains ?? null; const security = this.security; const allowPrivate = this.allowPrivateNetworks;
    return {
      async fetch(url, o) {
        if (domains) {
          let host = ''; try { host = new URL(url).hostname.toLowerCase(); } catch { /* validated below by safeFetch */ }
          if (!domains.some((d) => host === d.toLowerCase() || host.endsWith(`.${d.toLowerCase()}`))) { security.record('network_blocked', 'warn', { url, allowedDomains: domains }, ev); throw new FoundryError('permission', `Network policy: ${host || url} is not on this task's allowed-domain list (${domains.join(', ')})`); }
        }
        return safeFetch(url, { allowPrivate, signal: o?.signal });
      },
    };
  }
  private proxyFor(i: ToolRunInput): ProxyPort {
    const fx = i.env?.fixtures;
    if (fx) return {
      async web(_a, query) { const hit = fx.search.find((s) => s.query && query.toLowerCase().includes(s.query.toLowerCase())) ?? fx.search.find((s) => !s.query); return hit?.results ?? []; },
      async sendMail() { throw new FoundryError('permission', 'Email is disabled in evaluation mode'); },
    };
    return { web: (a, q, m, s) => this.proxy.web(a, q, m, s), sendMail: (a, m) => this.proxy.sendMail(a, m) };
  }

  private async runInner(i: ToolRunInput): Promise<ToolObservation> {
    const tool = this.registry.get(i.tool);
    const ev = { workflowId: i.workflowId, taskId: i.taskId, agentId: i.agent.id };
    if (!tool) return { ok: false, text: `Unknown tool "${i.tool}". Available: ${this.availableTools(i.agent, i.config).map((t) => t.tool.name).join(', ')}` };

    // Idempotent replay after a restart: if this exact step already executed successfully, reuse its recorded result (never run a side effect twice).
    const prior = this.db.prepare("SELECT * FROM tool_executions WHERE task_id=? AND step=? AND status IN ('ok')").get(i.taskId, i.step) as Record<string, any> | undefined;
    if (prior && prior.tool === i.tool) return { ok: true, text: prior.result ?? '(no output)' };

    const decision = this.policy.decide({ agent: i.agent, tool, config: i.config, mode: i.mode, sessionId: i.sessionId });
    const level = decision.decision === 'deny' ? decision.level : decision.decision === 'approval' ? 'approval' : decision.decision === 'notify' ? 'notify' : 'autonomous';
    const execId = (this.db.prepare('SELECT id FROM tool_executions WHERE task_id=? AND step=?').get(i.taskId, i.step) as { id: string } | undefined)?.id ?? newId('tex');
    const parsed = tool.input.safeParse(i.rawArgs ?? {});
    const argsForLog = redact(JSON.stringify(i.rawArgs ?? {})).slice(0, 4000);
    const exists = this.db.prepare('SELECT 1 FROM tool_executions WHERE id=?').get(execId);
    if (!exists) this.db.prepare('INSERT INTO tool_executions (id,task_id,workflow_id,agent_id,tool,args,status,level,step,started_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(execId, i.taskId, i.workflowId, i.agent.id, tool.name, argsForLog, 'running', level, i.step, nowIso());

    if (decision.decision === 'deny') {
      const why = decision.reasons.join('; ');
      const byPermission = decision.reasons.length === 1 && /restricted by permission policy|allow-list excludes/.test(why);
      this.record(execId, { status: 'denied', error: why, ended: true });
      this.bus.emit({ type: 'tool.denied', ...ev, payload: { tool: tool.name, level, reason: why } });
      this.audit.log(i.agent.id, 'tool.denied', tool.name, { category: tool.category, reasons: decision.reasons });
      this.security.record('tool_blocked', byPermission ? 'info' : 'warn', { tool: tool.name, reasons: decision.reasons, sideEffect: tool.sideEffect, mode: i.mode ?? 'live' }, ev);
      return { ok: false, denied: true, text: `PERMISSION DENIED: you are not allowed to use "${tool.name}" right now (${why}). Choose a different approach or report that this requires the owner's decision.` };
    }
    if (!parsed.success) {
      const msg = parsed.error.issues.map((x: { path: PropertyKey[]; message: string }) => `${x.path.map(String).join('.') || 'args'}: ${x.message}`).join('; ');
      this.record(execId, { status: 'error', error: `Invalid arguments: ${msg}`, ended: true });
      this.bus.emit({ type: 'tool.failed', ...ev, payload: { tool: tool.name, error: `Invalid arguments: ${msg}` } });
      return { ok: false, text: `Invalid arguments for ${tool.name}: ${msg}` };
    }
    const args = parsed.data;
    const desc = tool.describe(args);

    if (decision.decision === 'approval') {
      const dedupeKey = `tool:${i.taskId}:${i.step}`;
      const ap = this.approvals.request({ workflowId: i.workflowId, taskId: i.taskId, agentId: i.agent.id, kind: 'tool_action', dedupeKey, title: desc.approvalTitle ?? `${i.agent.name} wants to use ${tool.name}`, description: desc.approvalBody ?? truncate(argsForLog, 1500), proposedAction: { tool: tool.name, category: tool.category, sideEffect: tool.sideEffect, args: safeJson(argsForLog, {}) } });
      this.record(execId, { status: 'awaiting_approval', approval_id: ap.id });
      this.pres(i,  { status: 'waiting_approval', caption: `Waiting for approval: ${truncate(desc.approvalTitle ?? tool.name, 60)}` });
      const decided = await this.approvals.waitFor(ap.id, i.signal);
      // Re-verify in the database — execution depends on persisted state, never on an in-memory flag or the UI. The kill switch and grant are re-checked too.
      const verified = this.approvals.get(ap.id);
      const recheck = this.policy.decide({ agent: i.agent, tool, config: i.config, mode: i.mode, sessionId: i.sessionId });
      if (!verified || verified.status !== 'approved' || decided.status !== 'approved' || recheck.decision === 'deny') {
        const why = recheck.decision === 'deny' ? `Blocked after approval: ${recheck.reasons.join('; ')}` : verified?.status === 'changes_requested' ? `The owner requested changes: ${verified.decisionComment}` : `The owner rejected this action${verified?.decisionComment ? `: ${verified.decisionComment}` : ''}.`;
        this.record(execId, { status: 'denied', error: why, ended: true });
        this.bus.emit({ type: 'tool.denied', ...ev, payload: { tool: tool.name, level, reason: verified?.status ?? 'rejected', approvalId: ap.id } });
        return { ok: false, denied: true, text: `NOT EXECUTED. ${why} Do not retry the same action unchanged.${verified?.status === 'changes_requested' ? ' Adjust it per the feedback and propose it again.' : ''}` };
      }
      this.pres(i,  { status: desc.status, caption: desc.caption });
    }

    this.record(execId, { status: 'running' });
    this.bus.emit({ type: 'tool.started', ...ev, payload: { tool: tool.name, level, caption: desc.caption, args: safeJson(argsForLog, {}) } });
    this.pres(i,  { status: desc.status, caption: desc.caption });
    const timeout = AbortSignal.timeout(tool.timeoutMs);
    const signal = AbortSignal.any([i.signal, timeout]);
    const auth: ToolAuth = { sessionId: i.sessionId ?? null, taskId: i.taskId, agentId: i.agent.id, tool: tool.name };
    const ctx: ToolContext = { ...i.ctx, workspace: i.env?.workspace ?? i.ctx.workspace, agent: i.agent, taskId: i.taskId, workflowId: i.workflowId, signal, auth, net: this.netFor(i, ev), proxy: this.proxyFor(i) } as ToolContext;
    try {
      const run = tool.execute(args, ctx);
      const guarded = new Promise<never>((_, rej) => signal.addEventListener('abort', () => rej(i.signal.aborted ? new FoundryError('cancelled', 'Cancelled') : new FoundryError('timeout', `Tool ${tool.name} timed out after ${tool.timeoutMs}ms`)), { once: true }));
      const res = await Promise.race([run, guarded]);
      const out = truncate(res.output, tool.maxOutputChars);
      this.record(execId, { status: 'ok', result: out, ended: true });
      this.bus.emit({ type: 'tool.completed', ...ev, payload: { tool: tool.name, level, summary: truncate(out, 300) } });
      if (level === 'notify') {
        this.audit.log(i.agent.id, 'tool.notify', tool.name, { args: safeJson(argsForLog, {}) });
        this.bus.emit({ type: 'system.notice', ...ev, payload: { notify: true, message: `${i.agent.name} used ${tool.name}: ${desc.caption}` } });
      }
      this.audit.log(i.agent.id, 'tool.executed', tool.name, { level, category: tool.category, sideEffect: tool.sideEffect });
      return { ok: true, text: out };
    } catch (e) {
      const fe = classifyUnknown(e);
      if (fe.kind === 'cancelled') { this.record(execId, { status: 'error', error: 'Cancelled', ended: true }); throw fe; }
      const msg = redact(fe.message);
      this.record(execId, { status: 'error', error: msg, ended: true });
      this.bus.emit({ type: 'tool.failed', ...ev, payload: { tool: tool.name, kind: fe.kind, error: msg } });
      return { ok: false, text: `TOOL ERROR (${fe.kind}): ${msg}`, fatal: fe.kind === 'budget' ? fe : undefined };
    }
  }

  list(f: { taskId?: string; agentId?: string; workflowId?: string; limit?: number } = {}): ToolExecutionDto[] {
    const where = ['1=1']; const args: unknown[] = [];
    if (f.taskId) { where.push('task_id=?'); args.push(f.taskId); }
    if (f.agentId) { where.push('agent_id=?'); args.push(f.agentId); }
    if (f.workflowId) { where.push('workflow_id=?'); args.push(f.workflowId); }
    return (this.db.prepare(`SELECT * FROM tool_executions WHERE ${where.join(' AND ')} ORDER BY started_at DESC LIMIT ?`).all(...args, f.limit ?? 100) as Record<string, any>[]).map((r) => ({
      id: r.id, taskId: r.task_id, agentId: r.agent_id, tool: r.tool, args: safeJson(r.args, {}), status: r.status, result: r.result, error: r.error, level: r.level, startedAt: r.started_at, endedAt: r.ended_at, approvalId: r.approval_id,
    }));
  }
}
