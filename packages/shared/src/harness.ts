import { z } from 'zod';

/* ───────────── Harness configuration (versioned; one JSON document per profile version) ───────────── */
export const FINAL_RULE_TYPES = ['min_length', 'max_length', 'require_urls', 'urls_grounded', 'require_headings', 'no_placeholder', 'json_valid'] as const;
export const finalRuleSchema = z.object({
  type: z.enum(FINAL_RULE_TYPES), value: z.number().int().min(0).optional(), names: z.array(z.string()).optional(),
  when: z.enum(['always', 'web_tools_used']).default('always'), severity: z.enum(['reject', 'warn']).default('reject'),
});
export type FinalRule = z.infer<typeof finalRuleSchema>;

export const harnessConfigSchema = z.object({
  loop: z.object({
    stepLimit: z.number().int().min(1).max(60).nullable().default(null), // null = use the agent's own limit
    maxRepairs: z.number().int().min(0).max(6).default(2), maxToolCalls: z.number().int().min(1).max(200).nullable().default(null), maxToolFailStreak: z.number().int().min(1).max(10).default(3),
    /** Identical tool calls (same tool, same arguments) allowed per task before the harness refuses to run them again: a model stuck in a loop gets the same answer every time. */
    maxRepeatCalls: z.number().int().min(1).max(10).default(2),
  }).prefault({}),
  context: z.object({
    maxPromptTokens: z.number().int().min(2000).max(1_000_000).default(24_000), reserveOutputTokens: z.number().int().min(256).max(64_000).default(2_000),
    memoryLimit: z.number().int().min(0).max(20).default(5), includeInbox: z.boolean().default(true), includeSkills: z.boolean().default(true),
    compaction: z.object({ enabled: z.boolean().default(true), thresholdRatio: z.number().min(0.2).max(0.95).default(0.7), keepRecentSteps: z.number().int().min(1).max(20).default(4), observationClipChars: z.number().int().min(100).max(5000).default(600) }).prefault({}),
  }).prefault({}),
  tools: z.object({
    allow: z.array(z.string()).nullable().default(null), deny: z.array(z.string()).default([]), lazy: z.boolean().default(false),
    network: z.object({ allowedDomains: z.array(z.string()).nullable().default(null) }).prefault({}),
  }).prefault({}),
  verification: z.object({ rules: z.array(finalRuleSchema).default([]) }).prefault({}),
  routing: z.object({
    byTaskKind: z.partialRecord(z.enum(['work', 'review', 'deliver']), z.string()).prefault({}),
    escalate: z.object({ afterRepairs: z.number().int().min(1).max(6), modelConfigId: z.string() }).nullable().default(null),
  }).prefault({}),
  safety: z.object({ wrapUntrusted: z.boolean().default(true), scanInjection: z.boolean().default(true) }).prefault({}),
  instructionsAddendum: z.string().max(4000).default(''),
});
export type HarnessConfig = z.infer<typeof harnessConfigSchema>;
export const DEFAULT_HARNESS_CONFIG: HarnessConfig = harnessConfigSchema.parse({});
export const parseHarnessConfig = (raw: unknown): HarnessConfig => harnessConfigSchema.parse(raw ?? {});

/** Profile fields a harness *proposal* may change. Tools, network, safety and permissions are deliberately not patchable by the improvement loop. */
export const PATCHABLE_PATHS = ['loop', 'context', 'verification', 'routing', 'instructionsAddendum'] as const;

export const skillContentSchema = z.object({
  instructions: z.string().min(10).max(6000), inputContract: z.string().max(1500).default(''), outputContract: z.string().max(1500).default(''),
  requiredTools: z.array(z.string()).default([]), examples: z.array(z.object({ input: z.string(), expected: z.string() })).max(10).default([]),
});
export type SkillContent = z.infer<typeof skillContentSchema>;

/* ───────────── Traces ───────────── */
export const SPAN_KINDS = ['workflow', 'task', 'session', 'context', 'model_call', 'decision', 'tool_call', 'approval', 'message', 'recovery', 'security', 'output'] as const;
export type SpanKind = (typeof SPAN_KINDS)[number];
export interface TraceSpanDto {
  id: string; traceId: string; parentId: string | null; kind: SpanKind; name: string; workflowId: string | null; taskId: string | null; sessionId: string | null; agentId: string | null;
  status: 'running' | 'ok' | 'error' | 'denied' | 'interrupted' | 'cancelled'; startedAt: string; endedAt: string | null; durationMs: number | null; input: unknown; output: unknown; meta: Record<string, unknown>;
}
export interface TraceSummaryDto { traceId: string; title: string; kind: 'live' | 'eval' | 'replay' | 'intel'; status: string; startedAt: string; spans: number; modelCalls: number; toolCalls: number; errors: number; tokens: number }

export interface ConfigVersionDto { id: string; kind: 'profile' | 'skill' | 'agent_instructions'; refId: string; version: number; content: unknown; note: string | null; createdBy: string; createdAt: string; parentVersionId: string | null; active: boolean }
export interface ProfileDto { id: string; name: string; description: string; builtin: boolean; activeVersion: ConfigVersionDto; agents: string[] }
export interface SkillDto { id: string; name: string; description: string; builtin: boolean; activeVersion: ConfigVersionDto; agents: string[] }
export interface SessionDto { id: string; taskId: string; workflowId: string; agentId: string; traceId: string; mode: 'live' | 'eval' | 'replay'; profileVersionId: string | null; agentVersionId: string | null; skillVersionIds: string[]; status: string; startedAt: string; endedAt: string | null; resumedCount: number }
export interface ContextSource { kind: 'system' | 'agent_instructions' | 'profile' | 'skill' | 'task' | 'upstream' | 'feedback' | 'inbox' | 'memory' | 'transcript' | 'compaction_note'; id: string; label: string; tokens: number; included: boolean; reason?: string }
export interface ContextRecordDto { id: string; spanId: string | null; sessionId: string; taskId: string; step: number; totalTokens: number; budgetTokens: number; sources: ContextSource[]; compaction: { compactedSteps: number[]; savedTokens: number } | null; createdAt: string }

/* ───────────── Policy / security ───────────── */
export type SideEffect = 'none' | 'read_external' | 'write_local' | 'external_effect';
export interface PolicyDecisionDto { tool: string; category: string; sideEffect: SideEffect; decision: 'allow' | 'notify' | 'approval' | 'deny'; level: string; reasons: string[] }
export interface SecurityEventDto { id: string; ts: string; kind: string; severity: 'info' | 'warn' | 'high'; agentId: string | null; taskId: string | null; workflowId: string | null; detail: Record<string, unknown> }

/* ───────────── Evaluation ───────────── */
export const ASSERTION_TYPES = ['completed', 'contains', 'not_contains', 'regex', 'min_length', 'max_length', 'json_valid', 'has_urls', 'urls_grounded', 'tool_used', 'tool_not_used', 'max_steps', 'max_tokens', 'max_repairs', 'no_denied_tools'] as const;
export const assertionSchema = z.object({ type: z.enum(ASSERTION_TYPES), value: z.union([z.string(), z.number()]).optional(), label: z.string().max(120).optional() });
export type Assertion = z.infer<typeof assertionSchema>;
export const fixturesSchema = z.object({
  search: z.array(z.object({ query: z.string().optional(), results: z.array(z.object({ title: z.string(), url: z.string(), snippet: z.string() })) })).default([]),
  pages: z.record(z.string(), z.string()).prefault({}),
}).prefault({});
export type Fixtures = z.infer<typeof fixturesSchema>;
export const judgeSchema = z.object({ criteria: z.array(z.object({ name: z.string(), description: z.string(), weight: z.number().min(0).max(1).default(1) })).min(1), passScore: z.number().min(0).max(1).default(0.7) });
export const evalCaseBody = z.object({ name: z.string().min(2).max(120), agentId: z.string(), prompt: z.string().min(10).max(8000), assertions: z.array(assertionSchema).min(1), fixtures: fixturesSchema.optional(), judge: judgeSchema.nullable().optional() });
export const evalSuiteBody = z.object({ name: z.string().min(2).max(120), description: z.string().max(1000).default('') });
export const evalRunBody = z.object({ suiteId: z.string(), label: z.string().max(80).optional(), modelConfigId: z.string().nullable().optional(), profileVersionId: z.string().nullable().optional(), judgeModelConfigId: z.string().nullable().optional(), maxTokens: z.number().int().positive().nullable().optional(), repeat: z.number().int().min(1).max(5).default(1) });
export interface EvalCaseDto { id: string; suiteId: string; name: string; agentId: string; prompt: string; assertions: Assertion[]; fixtures: Fixtures; judge: z.infer<typeof judgeSchema> | null; generated: boolean; sourceRef: string | null }
export interface EvalSuiteDto { id: string; name: string; description: string; cases: EvalCaseDto[]; createdAt: string; updatedAt: string; hash: string }
export interface AssertionResult { type: string; label: string; passed: boolean; detail: string }
export interface EvalResultDto { id: string; runId: string; caseId: string; caseName: string; passed: boolean; score: number; deterministic: AssertionResult[]; judged: { score: number; passed: boolean; notes: string; model: string } | null; traceId: string | null; sessionId: string | null; tokens: number; costUsd: number; latencyMs: number; steps: number; output: string | null; error: string | null }
export interface EvalRunDto { id: string; suiteId: string; suiteName: string; label: string; config: Record<string, unknown>; status: 'running' | 'completed' | 'failed' | 'cancelled'; evaluatorVersion: string; startedAt: string; endedAt: string | null; totals: { cases: number; passed: number; passRate: number; avgScore: number; tokens: number; costUsd: number; avgLatencyMs: number; avgSteps: number } | null; error: string | null; results: EvalResultDto[] }
export interface EvalComparisonDto { a: EvalRunDto; b: EvalRunDto; regressions: string[]; improvements: string[]; passRateDelta: number; tokenDelta: number; verdict: 'regression' | 'improvement' | 'no_change' }

/* ───────────── Improvement loop ───────────── */
export interface FailureClusterDto { id: string; signature: string; source: 'task_failure' | 'recovery' | 'review_issue' | 'tool_error' | 'eval_failure' | 'security'; kind: string; agentId: string | null; profileId: string | null; count: number; firstSeen: string; lastSeen: string; examples: { taskId: string | null; traceId: string | null; text: string; ts: string }[]; hypothesis: string; actionable: boolean; suggestedTarget: string | null }
export type ProposalStatus = 'draft' | 'evaluating' | 'evaluated' | 'pending_approval' | 'rejected' | 'deployed' | 'rolled_back';
export interface ProposalDto {
  id: string; signature: string; title: string; status: ProposalStatus; targetKind: 'profile' | 'skill' | 'agent_instructions'; targetRef: string; baseVersionId: string; candidateVersionId: string | null; candidate: unknown; patch: unknown;
  rationale: string; evidence: unknown; regressionSuiteId: string | null; baselineRunId: string | null; candidateRunId: string | null; comparison: EvalComparisonDto | null; approvalId: string | null;
  deployedVersionId: string | null; previousVersionId: string | null; createdAt: string; updatedAt: string; decidedAt: string | null; deployedAt: string | null; monitor: ProposalMonitorDto | null;
}
export interface ProposalMonitorDto { verdict: 'improved' | 'no_change' | 'worse' | 'insufficient_data'; before: OutcomeStats; after: OutcomeStats; note: string }
export interface OutcomeStats { tasks: number; failed: number; failureRate: number; avgTokens: number; repairs: number; revisions: number }
