import type { AnalyticsDto, UsageSummary } from '@foundry/shared';
import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import { newId, nowIso } from '../util/ids.js';
import { FoundryError } from '../errors.js';
import type { AgentStore } from '../agents/agentStore.js';
import type { SettingsService } from './settings.js';
import type { SpendService } from './spend.js';

export interface UsageInput {
  agentId: string | null; taskId?: string | null; workflowId?: string | null; providerId: string; modelConfigId: string; model: string;
  inputTokens: number; outputTokens: number; tokensReported: boolean; costUsd: number; latencyMs: number; status: 'ok' | 'error'; errorKind?: string | null; rateLimited?: boolean;
  requestId?: string | null; purpose?: string | null; attempt?: number | null;
}

export class UsageService {
  /** Injected by the core: project and monthly spend caps. */
  spend: SpendService | null = null;
  constructor(private db: DB, private bus: EventBus, private agents: AgentStore, private settings: SettingsService) {}
  record(u: UsageInput) {
    this.db.prepare('INSERT INTO usage_records (id,ts,agent_id,task_id,workflow_id,provider_id,model_config_id,model,input_tokens,output_tokens,tokens_reported,est_cost_usd,latency_ms,status,error_kind,rate_limited,request_id,purpose,attempt) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(newId('use'), nowIso(), u.agentId, u.taskId ?? null, u.workflowId ?? null, u.providerId, u.modelConfigId, u.model, u.inputTokens, u.outputTokens, u.tokensReported ? 1 : 0, u.costUsd, u.latencyMs, u.status, u.errorKind ?? null, u.rateLimited ? 1 : 0, u.requestId ?? null, u.purpose ?? null, u.attempt ?? null);
    if (u.taskId && u.status === 'ok') this.db.prepare('UPDATE tasks SET tokens_used = tokens_used + ? WHERE id=?').run(u.inputTokens + u.outputTokens, u.taskId);
  }
  private sum(where: string, args: unknown[]) {
    return this.db.prepare(`SELECT COALESCE(SUM(input_tokens+output_tokens),0) AS tokens, COALESCE(SUM(est_cost_usd),0) AS cost FROM usage_records WHERE status='ok' AND ${where}`).get(...args) as { tokens: number; cost: number };
  }
  workflowUsage(workflowId: string) { return this.sum('workflow_id=?', [workflowId]); }

  /** Throws FoundryError('budget') if a configured limit has been reached. Called before every model call. */
  assertWithinBudget(o: { agentId: string | null; taskId?: string | null; workflowId?: string | null }) {
    const s = this.settings.get();
    const fail = (scope: string, msg: string) => {
      this.bus.emit({ type: 'budget.exceeded', workflowId: o.workflowId, taskId: o.taskId, agentId: o.agentId, payload: { scope, message: msg } });
      throw new FoundryError('budget', msg);
    };
    if (o.taskId && s.taskBudgetTokens) { const u = this.sum('task_id=?', [o.taskId]); if (u.tokens >= s.taskBudgetTokens) fail('task', `Task token budget reached (${u.tokens}/${s.taskBudgetTokens})`); }
    if (o.workflowId) {
      const wf = this.db.prepare('SELECT budget_tokens FROM workflows WHERE id=?').get(o.workflowId) as { budget_tokens: number | null } | undefined;
      const limit = wf?.budget_tokens ?? s.workflowBudgetTokens;
      if (limit) { const u = this.workflowUsage(o.workflowId); if (u.tokens >= limit) fail('workflow', `Workflow token budget reached (${u.tokens}/${limit})`); }
    }
    const cap = this.spend?.check({ workflowId: o.workflowId ?? null });
    if (cap) { this.bus.emit({ type: 'budget.exceeded', workflowId: o.workflowId, taskId: o.taskId, agentId: o.agentId, payload: { scope: cap.scope, message: cap.message, projectId: cap.projectId, spent: cap.spent, cap: cap.cap } }); throw new FoundryError('budget', cap.message, { detail: `cap:${cap.scope}` }); }
    if (o.agentId && o.workflowId) {
      const cfg = this.agents.get(o.agentId)?.config;
      if (cfg?.budgetTokens || cfg?.budgetCostUsd) {
        const u = this.sum('agent_id=? AND workflow_id=?', [o.agentId, o.workflowId]);
        if (cfg.budgetTokens && u.tokens >= cfg.budgetTokens) fail('agent', `Agent token budget for this workflow reached (${u.tokens}/${cfg.budgetTokens})`);
        if (cfg.budgetCostUsd && u.cost >= cfg.budgetCostUsd) fail('agent', `Agent cost budget for this workflow reached ($${u.cost.toFixed(4)}/$${cfg.budgetCostUsd})`);
      }
    }
  }

  summary(filter: { workflowId?: string; agentId?: string } = {}): UsageSummary {
    const where = ['1=1']; const args: unknown[] = [];
    if (filter.workflowId) { where.push('workflow_id=?'); args.push(filter.workflowId); }
    if (filter.agentId) { where.push('agent_id=?'); args.push(filter.agentId); }
    const w = where.join(' AND ');
    const t = this.db.prepare(`SELECT COUNT(*) calls, COALESCE(SUM(status='error'),0) failed, COALESCE(SUM(CASE WHEN status='ok' THEN input_tokens END),0) i, COALESCE(SUM(CASE WHEN status='ok' THEN output_tokens END),0) o, COALESCE(SUM(est_cost_usd),0) cost, COALESCE(SUM(rate_limited),0) rl FROM usage_records WHERE ${w}`).get(...args) as any;
    const byAgent = this.db.prepare(`SELECT agent_id agentId, COUNT(*) calls, COALESCE(SUM(input_tokens+output_tokens),0) tokens, COALESCE(SUM(est_cost_usd),0) costUsd, COALESCE(SUM(status='error'),0) failed FROM usage_records WHERE ${w} AND agent_id IS NOT NULL GROUP BY agent_id`).all(...args) as UsageSummary['byAgent'];
    const byModel = this.db.prepare(`SELECT model, COUNT(*) calls, COALESCE(SUM(input_tokens+output_tokens),0) tokens, COALESCE(SUM(est_cost_usd),0) costUsd, COALESCE(SUM(status='error'),0) failed FROM usage_records WHERE ${w} GROUP BY model`).all(...args) as UsageSummary['byModel'];
    const recent = this.db.prepare(`SELECT ts, agent_id agentId, model, input_tokens inputTokens, output_tokens outputTokens, status, error_kind errorKind FROM usage_records WHERE ${w} ORDER BY ts DESC LIMIT 30`).all(...args) as UsageSummary['recent'];
    return { totals: { calls: t.calls, failedCalls: t.failed, inputTokens: t.i, outputTokens: t.o, costUsd: t.cost, rateLimited: t.rl }, byAgent, byModel, recent };
  }

  analytics(): AnalyticsDto {
    const q = <T>(sql: string, ...a: unknown[]) => this.db.prepare(sql).get(...a) as T;
    const tk = q<any>(`SELECT COUNT(*) total, COALESCE(SUM(status='done'),0) done, COALESCE(SUM(status='failed'),0) failed, COALESCE(SUM(status IN ('running','waiting_approval','queued')),0) running FROM tasks WHERE workflow_id IN (SELECT id FROM workflows WHERE kind='live')`);
    const dur = q<{ avg: number | null }>(`SELECT AVG((julianday(ended_at)-julianday(started_at))*86400000.0) avg FROM tasks WHERE status='done' AND started_at IS NOT NULL AND ended_at IS NOT NULL AND workflow_id IN (SELECT id FROM workflows WHERE kind='live')`);
    const wf = q<any>(`SELECT COUNT(*) total, COALESCE(SUM(status='completed'),0) completed, COALESCE(SUM(status='failed'),0) failed, COALESCE(SUM(status IN ('running','planning','paused','needs_attention')),0) running FROM workflows WHERE kind='live'`);
    const finished = tk.done + tk.failed;
    const agents = (this.db.prepare(`SELECT agent_id agentId, COALESCE(SUM(status='done'),0) done, COALESCE(SUM(status='failed'),0) failed, COALESCE(SUM(CASE WHEN started_at IS NOT NULL AND ended_at IS NOT NULL THEN (julianday(ended_at)-julianday(started_at))*86400000.0 END),0) busyMs FROM tasks GROUP BY agent_id`).all() as any[]);
    const first = q<{ t: string | null }>('SELECT MIN(created_at) t FROM tasks').t;
    const spanMs = first ? Math.max(1, Date.now() - Date.parse(first)) : 1;
    const rec = q<any>(`SELECT COUNT(*) total, COALESCE(SUM(status='succeeded'),0) ok, COALESCE(SUM(status='failed'),0) failed, COALESCE(SUM(status='escalated'),0) esc FROM recovery_attempts`);
    const byStrategy: Record<string, number> = {};
    for (const r of this.db.prepare('SELECT strategy, COUNT(*) n FROM recovery_attempts GROUP BY strategy').all() as { strategy: string; n: number }[]) byStrategy[r.strategy] = r.n;
    return {
      tasks: { total: tk.total, done: tk.done, failed: tk.failed, running: tk.running, successRate: finished ? tk.done / finished : 0, failureRate: finished ? tk.failed / finished : 0, avgDurationMs: dur.avg ?? 0 },
      workflows: { total: wf.total, completed: wf.completed, failed: wf.failed, running: wf.running },
      agents: agents.map((a) => ({ agentId: a.agentId, done: a.done, failed: a.failed, busyMs: a.busyMs, utilization: Math.min(1, a.busyMs / spanMs) })),
      usage: this.summary(), recovery: { total: rec.total, succeeded: rec.ok, failed: rec.failed, escalated: rec.esc, byStrategy },
    };
  }
}
