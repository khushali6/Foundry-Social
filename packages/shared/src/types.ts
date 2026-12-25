import type { PermissionCategory, PermissionLevel } from './permissions.js';

/* ───────── Agent ───────── */
export type AgentStatus =
  | 'idle' | 'thinking' | 'working' | 'reading' | 'talking' | 'listening' | 'collaborating'
  | 'presenting' | 'waiting_approval' | 'blocked' | 'error' | 'celebrating' | 'paused';

export interface Appearance {
  skin: string; hair: string; hairStyle: 'bun' | 'short' | 'ponytail' | 'cap' | 'long' | 'spiky';
  outfit: string; accent: string; glasses: boolean; headphones: boolean;
}

export interface AgentDto {
  id: string; name: string; role: string; title: string; personality: string; instructions: string;
  appearance: Appearance; deskSlot: number; enabled: boolean; builtin: boolean; canPlan: boolean;
  config: AgentConfigDto;
}
export interface AgentConfigDto {
  modelConfigId: string | null; fallbackModelConfigIds: string[]; temperature: number | null; maxTokens: number | null;
  budgetTokens: number | null; budgetCostUsd: number | null; maxRetries: number; stepLimit: number;
  allowedTools: string[] | null; // null = all tools the permission system allows
  profileId: string | null; // harness profile (null = general)
  permissionOverrides: Partial<Record<PermissionCategory, PermissionLevel>>;
}
export interface AgentPresence {
  agentId: string; status: AgentStatus; caption: string; taskId: string | null; workflowId: string | null;
  location: string; pace: 'walk' | 'run' | 'none'; since: string; speech: string | null; paused: boolean;
  /** Short-lived emotion caused by a real event (a failed call, an approval, a delivery). `moodReason` names that event. */
  mood: AgentMood | null; moodReason: string | null;
}
export type AgentMood = 'happy' | 'proud' | 'relieved' | 'focused' | 'frustrated' | 'disappointed';

/* ───────── Workflow / tasks ───────── */
export type WorkflowStatus = 'planning' | 'running' | 'paused' | 'needs_attention' | 'completed' | 'failed' | 'cancelled';
export type TaskStatus = 'pending' | 'queued' | 'running' | 'waiting_approval' | 'done' | 'failed' | 'cancelled' | 'blocked';
export type TaskKind = 'plan' | 'work' | 'review' | 'deliver';

export interface TaskDto {
  id: string; workflowId: string; key: string; title: string; description: string; kind: TaskKind;
  agentId: string; originalAgentId: string; status: TaskStatus; attempt: number; revisionCount: number;
  result: string | null; summary: string | null; error: string | null; dependsOn: string[]; reviewsTaskId: string | null;
  createdAt: string; startedAt: string | null; endedAt: string | null; deadlineAt: string | null; progress: number;
  tokensUsed: number;
}
export interface WorkflowDto {
  brandId: string | null;
  id: string; title: string; objective: string; status: WorkflowStatus; summary: string | null; error: string | null;
  createdAt: string; startedAt: string | null; completedAt: string | null; budgetTokens: number | null;
  tokensUsed: number; costUsd: number; progress: number; tasks: TaskDto[]; runNumber: number;
}
export interface WorkflowExecutionDto { id: string; workflowId: string; runNumber: number; status: string; startedAt: string; endedAt: string | null; note: string | null }

export type MessageType =
  | 'task_assignment' | 'task_accepted' | 'task_completed' | 'help_request' | 'help_response'
  | 'review_request' | 'feedback' | 'escalation' | 'approval_request' | 'user_instruction' | 'user_reply' | 'info';
export interface MessageDto {
  id: string; workflowId: string | null; taskId: string | null; from: string; to: string; type: MessageType;
  content: string; contextRefs: { kind: string; id: string; label?: string }[]; createdAt: string; inReplyTo: string | null;
}

/* ───────── Approvals ───────── */
export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'changes_requested';
export interface ApprovalDto {
  id: string; workflowId: string | null; taskId: string | null; agentId: string; kind: 'tool_action' | 'escalation' | 'harness_change';
  title: string; description: string; proposedAction: Record<string, unknown>; status: ApprovalStatus;
  createdAt: string; resolvedAt: string | null; decisionComment: string | null;
}

/* ───────── Memory ───────── */
export type MemoryScope = 'agent' | 'shared';
export type MemoryKind = 'fact' | 'preference' | 'decision' | 'lesson' | 'task_summary' | 'note';
export interface MemoryDto {
  trust: 'trusted' | 'unverified'; brandId: string | null;
  id: string; scope: MemoryScope; agentId: string | null; kind: MemoryKind; content: string; source: string | null;
  sourceRef: string | null; importance: number; createdAt: string; updatedAt: string; expiresAt: string | null; lastAccessedAt: string | null;
}

/* ───────── Models / providers ───────── */
export const PROVIDER_KINDS = ['openai', 'openai_compatible', 'gemini', 'groq', 'openrouter', 'ollama', 'anthropic'] as const;
export type ProviderKind = (typeof PROVIDER_KINDS)[number];
export interface ProviderDto { id: string; kind: ProviderKind; name: string; baseUrl: string; hasCredential: boolean; keyHint: string | null; keySource: 'stored' | 'env' | 'none'; createdAt: string }
export interface ModelConfigDto {
  id: string; providerId: string; model: string; label: string; temperature: number | null; maxTokens: number | null;
  inputPricePerM: number | null; outputPricePerM: number | null; contextWindow: number | null; isDefault: boolean; createdAt: string;
}
export interface ProviderPreset { kind: ProviderKind; label: string; baseUrl: string; needsKey: boolean; envVar: string; note: string }

/* ───────── Tools ───────── */
export interface ToolDto { sideEffect?: string; idempotent?: boolean; untrustedOutput?: boolean; capabilities?: string[]; name: string; description: string; category: PermissionCategory; inputSchema: unknown; outputDescription: string; timeoutMs: number; defaultLevel: PermissionLevel }
export interface ToolExecutionDto {
  id: string; taskId: string | null; agentId: string; tool: string; args: unknown; status: 'running' | 'ok' | 'error' | 'denied' | 'awaiting_approval';
  result: string | null; error: string | null; level: PermissionLevel; startedAt: string; endedAt: string | null; approvalId: string | null;
}

/* ───────── Reliability / usage ───────── */
export interface RecoveryDto {
  id: string; workflowId: string | null; taskId: string | null; agentId: string | null; failureKind: string; error: string;
  strategy: string; status: 'started' | 'succeeded' | 'failed' | 'escalated'; detail: string | null; createdAt: string; finishedAt: string | null;
}
export interface DeliverableDto { id: string; workflowId: string; taskId: string | null; agentId: string; title: string; kind: string; path: string | null; mime: string; content: string; createdAt: string }
export interface UsageSummary {
  totals: { calls: number; failedCalls: number; inputTokens: number; outputTokens: number; costUsd: number; rateLimited: number };
  byAgent: { agentId: string; calls: number; tokens: number; costUsd: number; failed: number }[];
  byModel: { model: string; calls: number; tokens: number; costUsd: number; failed: number }[];
  recent: { ts: string; agentId: string | null; model: string; inputTokens: number; outputTokens: number; status: string; errorKind: string | null }[];
}
export interface AnalyticsDto {
  tasks: { total: number; done: number; failed: number; running: number; successRate: number; failureRate: number; avgDurationMs: number };
  workflows: { total: number; completed: number; failed: number; running: number };
  agents: { agentId: string; done: number; failed: number; busyMs: number; utilization: number }[];
  usage: UsageSummary;
  recovery: { total: number; succeeded: number; failed: number; escalated: number; byStrategy: Record<string, number> };
}

/* ───────── Events ───────── */
export const EVENT_TYPES = [
  'agent.status_changed', 'agent.message_created', 'agent.task_started', 'agent.task_completed', 'agent.task_failed',
  'agent.moved', 'agent.updated', 'agent.mood_changed', 'agent.banter',
  'workflow.created', 'workflow.started', 'workflow.paused', 'workflow.resumed', 'workflow.completed', 'workflow.failed', 'workflow.cancelled', 'workflow.plan_created', 'workflow.needs_attention',
  'task.created', 'task.updated', 'task.revision_requested',
  'approval.requested', 'approval.resolved',
  'tool.started', 'tool.completed', 'tool.failed', 'tool.denied',
  'model.call_started', 'model.call_completed', 'model.call_failed', 'model.call_deduped', 'model.call_cached', 'model.call_skipped', 'model.retry_budget_exhausted',
  'recovery.started', 'recovery.completed',
  'deliverable.created', 'memory.changed', 'budget.exceeded', 'system.notice',
  'security.blocked', 'security.injection_suspected', 'security.kill_switch', 'harness.version_changed', 'eval.run_updated', 'improvement.updated', 'replay.completed',
  'research.updated', 'intel.updated', 'job.updated', 'studio.updated', 'xray.updated', 'localai.updated', 'localai.pull', 'models.discovered',
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export interface OvelleEvent<P = Record<string, unknown>> {
  seq: number; id: string; ts: string; type: EventType;
  workflowId: string | null; taskId: string | null; agentId: string | null; payload: P;
}

export interface Snapshot {
  seq: number; setupRequired: boolean; agents: AgentDto[]; presence: AgentPresence[]; workflows: WorkflowDto[];
  approvals: ApprovalDto[]; health: HealthDto; mode: 'live' | 'test'; killed: boolean;
}
export interface HealthDto { status: 'ok' | 'degraded'; uptimeSec: number; providers: number; models: number; pendingApprovals: number; activeWorkflows: number; dbOk: boolean; version: string }

export interface SettingsDto {
  maxParallelTasks: number; maxRetries: number; maxHelpRequestsPerTask: number; maxMessagesPerWorkflow: number; maxTasksPerPlan: number;
  maxRevisions: number; taskTimeoutMs: number; workflowBudgetTokens: number | null; taskBudgetTokens: number | null; defaultModelConfigId: string | null; fallbackModelConfigIds: string[];
  memoryRetentionDays: number | null; idleToLoungeSec: number; notifications: { sound: boolean; desktop: boolean };
  permissions: Partial<Record<PermissionCategory, PermissionLevel>>; searchProvider: 'duckduckgo' | 'brave' | 'tavily' | 'searxng';
  searchBaseUrl: string | null; emailFrom: string | null; smtpConfigured: boolean;
  /** Gateway limits: concurrent calls per provider and per model, and retries allowed per provider per minute. */
  providerConcurrency: number; modelConcurrency: number; retryBudgetPerMinute: number;
  /** Default model config id (text jobs) or media provider id (image/video/audio) per job type. */
  jobModelDefaults: Partial<Record<'research' | 'ideation' | 'scripting' | 'critique' | 'strategy' | 'chat' | 'vision' | 'image' | 'video' | 'audio', string | null>>;
  /** Hard cap on estimated spend (model calls + media) per calendar month; reaching it pauses work and asks. Null = no cap. */
  monthlyBudgetUsd: number | null;
  /** Cap applied to new studio projects that do not set their own. */
  defaultProjectBudgetUsd: number | null;
  /** How long repeatable model answers (research extraction, judging, vision checks) are reused. 0 turns the cache off. */
  cacheTtlHours: number;
  /** Embedding model for semantic search: "provider-model-config-id::model" or null for the built-in local vectors. */
  embeddingModel: string | null;
  /** Automatic re-generations allowed per media slot after a failed vision check (each one is paid). */
  visionRegenerations: number;
}

/* ───────── Brand workspaces ───────── */
export interface BrandDto {
  id: string; name: string; domain: string | null; description: string | null; industry: string | null; category: string | null; geography: string | null;
  languages: string[]; positioning: string | null; audience: string | null; tone: string | null; values: string | null; restrictions: string | null;
  products: string[]; competitors: string[]; status: 'active' | 'archived'; createdAt: string; updatedAt: string;
  stats: { workflows: number; memories: number };
}
