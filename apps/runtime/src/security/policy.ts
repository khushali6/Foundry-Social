import type { AgentDto, HarnessConfig, PolicyDecisionDto } from '@foundry/shared';
import type { ToolRegistry } from '../tools/registry.js';
import type { ToolDef } from '../tools/types.js';
import type { SettingsService } from '../services/settings.js';
import { effectiveLevel } from '../tools/executor.js';
import type { SecurityService } from './guard.js';
import type { GrantService } from './grants.js';

export type RunMode = 'live' | 'eval' | 'replay';
export interface DecideInput { agent: AgentDto; tool: ToolDef; config?: HarnessConfig | null; mode?: RunMode; sessionId?: string | null }

/**
 * The single place where "may this agent run this tool right now?" is decided — outside the model, in code.
 * Order: kill switch → profile allow/deny → agent allow-list → coordinator-only → run-mode isolation → task grant → permission level.
 */
export class PolicyEngine {
  constructor(private registry: ToolRegistry, private settings: SettingsService, private security: SecurityService, private grants: GrantService) {}

  decide(i: DecideInput): PolicyDecisionDto {
    const { agent, tool, config, mode = 'live' } = i; const reasons: string[] = [];
    const level = effectiveLevel(agent, tool.category, this.settings.get().permissions);
    const base = { tool: tool.name, category: tool.category, sideEffect: tool.sideEffect, level };
    const deny = (why: string): PolicyDecisionDto => ({ ...base, decision: 'deny', reasons: [...reasons, why] });
    if (this.security.isKilled()) return deny('the global kill switch is engaged');
    if (config?.tools.deny.includes(tool.name)) return deny(`the "${agent.config.profileId ?? 'general'}" profile denies ${tool.name}`);
    if (config?.tools.allow && !config.tools.allow.includes(tool.name)) return deny(`${tool.name} is not in the profile's tool allow-list`);
    if (agent.config.allowedTools && !agent.config.allowedTools.includes(tool.name)) return deny(`${agent.name}'s own tool allow-list excludes ${tool.name}`);
    if (tool.plannerOnly && !agent.canPlan) return deny(`${tool.name} is reserved for the coordinator`);
    if (mode !== 'live' && tool.sideEffect === 'external_effect') return deny(`external effects are disabled in ${mode} mode`);
    if (i.sessionId) {
      const bad = this.grants.invalidReason(i.sessionId); if (bad) return deny(bad);
      const g = this.grants.get(i.sessionId)!; if (!g.tools.includes(tool.name)) return deny(`${tool.name} is outside this task's grant`);
    }
    if (level === 'restricted') return deny(`${tool.category} is restricted by permission policy`);
    if (level === 'approval') { if (mode !== 'live') return deny(`${tool.name} needs owner approval and no owner is present in ${mode} mode`); return { ...base, decision: 'approval', reasons: ['requires owner approval'] }; }
    if (level === 'notify') return { ...base, decision: 'notify', reasons: ['runs, and the owner is notified'] };
    return { ...base, decision: 'allow', reasons: [] };
  }
  /** "What would this agent be allowed to do?" — evaluated before any workflow runs. */
  simulate(agent: AgentDto, config?: HarnessConfig | null, mode: RunMode = 'live'): PolicyDecisionDto[] { return this.registry.all().map((tool) => this.decide({ agent, tool, config, mode })); }
}
