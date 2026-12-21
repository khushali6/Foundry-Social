import type {
  ConfigVersionDto, ContextRecordDto, EvalComparisonDto, EvalRunDto, EvalSuiteDto, FailureClusterDto, HarnessConfig, PolicyDecisionDto, ProfileDto, ProposalDto, SecurityEventDto, SessionDto, SkillDto, TraceSpanDto, TraceSummaryDto,
  AgentDto, AgentPresence, BrandDto, AnalyticsDto, ApprovalDto, DeliverableDto, OvelleEvent, MemoryDto, MessageDto, ModelConfigDto, ProviderDto, ProviderPreset, RecoveryDto, SettingsDto, Snapshot,
  TaskDto, ToolDto, ToolExecutionDto, UsageSummary, WorkflowDto, WorkflowExecutionDto,
} from '@ovelle/shared';

export class ApiError extends Error { constructor(public kind: string, message: string, public status: number) { super(message); } }

/** What to tell a person when the answer came from a proxy or gateway rather than from Ovelle (so it is not JSON). */
function proxyMessage(status: number): string {
  if (status === 413) return 'That file is too large to send through the hosted site. Try a smaller file.';
  if (status === 502 || status === 503 || status === 504) return 'The Ovelle server is not answering right now. Wait a minute and try again; your work is saved.';
  if (status === 429) return 'Too many requests. Please wait a minute.';
  return `The request failed (${status}). Please try again.`;
}
async function req<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let res: Response;
  try { res = await fetch(`/api${path}`, { method, headers: body !== undefined ? { 'content-type': 'application/json' } : undefined, body: body !== undefined ? JSON.stringify(body) : undefined }); }
  catch { throw new ApiError('network', 'Cannot reach the Ovelle runtime. Is it running?', 0); }
  const text = await res.text(); let json: any = null; try { json = text ? JSON.parse(text) : null; } catch { /* a proxy's own error page is not JSON */ }
  if (!res.ok && json === null) throw new ApiError(res.status === 413 ? 'limit' : 'network', proxyMessage(res.status), res.status);
  if (res.status === 401 && json?.error?.kind === 'auth') { window.location.href = '/login'; }
  if (res.status === 403 && json?.error?.kind === 'access') { window.location.href = '/waitlist'; }
  if (!res.ok) throw new ApiError(json?.error?.kind ?? 'error', json?.error?.message ?? res.statusText, res.status);
  return json as T;
}
const q = (o: Record<string, string | number | undefined>) => { const p = Object.entries(o).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`); return p.length ? `?${p.join('&')}` : ''; };

export interface AgentProfile {
  agent: AgentDto; presence: AgentPresence; currentObjective: string | null; currentTask: TaskDto | null; tasks: TaskDto[]; messages: MessageDto[]; toolExecutions: ToolExecutionDto[];
  memory: { total: number; byKind: Record<string, number>; latest: MemoryDto[] }; model: (ModelConfigDto & { providerName: string }) | null;
  errors: { failedTasks: TaskDto[]; recovery: RecoveryDto[] }; usage: UsageSummary; tools: { name: string; level: string; category: string }[]; stats: { done: number; failed: number; running: number };
}
export type WorkflowDetail = WorkflowDto & { executions: WorkflowExecutionDto[]; recovery: RecoveryDto[]; deliverables: (Omit<DeliverableDto, 'content'> & { size: number })[] };

export interface EnvEntry { name: string; label: string; group: 'ai' | 'search' | 'email' | 'integrations' | 'media'; secret: boolean; help: string; placeholder?: string; keyUrl?: string; connect?: boolean; source: 'ui' | 'env' | 'none'; hint: string | null; value: string | null }
export interface EnvOverview {
  keyName?: string; entries: EnvEntry[]; groups: { id: string; label: string }[]; checks: { id: string; label: string; ok: boolean; required: boolean; hint: string }[]; ready: boolean;
  defaultModel: { id: string; model: string; provider: string | null } | null; search: { provider: string; baseUrl: string | null }; mode: 'live' | 'test';
}
export const api = {
  env: () => req<EnvOverview>('/env'), setEnv: (values: Record<string, string | null>) => req<EnvOverview & { changed: string[] }>('/env', 'PUT', { values }), deleteEnv: (name: string) => req<EnvOverview>(`/env/${name}`, 'DELETE'),
  connectStart: (name: string) => req<{ url: string; provider: string }>(`/env/connect/${name}/start`, 'POST'),
  importEnv: (text: string) => req<EnvOverview & { imported: string[]; ignored: string[] }>('/env/import', 'POST', { text }),
  verifyEnv: (t: 'smtp' | 'search' | 'firecrawl' | 'zernio') => req<{ ok: boolean; error?: string; results?: number; latencyMs?: number; detail?: Record<string, unknown>; accounts?: { id: string; platform: string; username: string | null; displayName: string | null; profile: string | null; connected: boolean }[] }>(`/env/verify/${t}`, 'POST'),
  brands: () => req<{ brands: BrandDto[]; activeBrandId: string | null }>('/brands'), createBrand: (b: unknown) => req<BrandDto>('/brands', 'POST', b), updateBrand: (id: string, b: unknown) => req<BrandDto>(`/brands/${id}`, 'PATCH', b),
  deleteBrand: (id: string) => req<{ ok: boolean; activeBrandId: string | null }>(`/brands/${id}`, 'DELETE'), setActiveBrand: (brandId: string | null) => req<{ activeBrandId: string | null }>('/brands/active', 'PUT', { brandId }),
  snapshot: () => req<Snapshot>('/snapshot'),
  agents: () => req<{ agents: AgentDto[]; presence: AgentPresence[]; slots: number }>('/agents'),
  profile: (id: string) => req<AgentProfile>(`/agents/${id}/profile`),
  createAgent: (b: unknown) => req<AgentDto>('/agents', 'POST', b), updateAgent: (id: string, b: unknown) => req<AgentDto>(`/agents/${id}`, 'PATCH', b), deleteAgent: (id: string) => req(`/agents/${id}`, 'DELETE'),
  chat: (id: string, message: string, workflowId?: string | null) => req<{ reply: string; actions: { type: string; ok: boolean; detail: string }[] }>(`/agents/${id}/chat`, 'POST', { message, workflowId }),
  pauseAgent: (id: string) => req(`/agents/${id}/pause`, 'POST'), resumeAgent: (id: string) => req(`/agents/${id}/resume`, 'POST'), retryAgent: (id: string) => req(`/agents/${id}/retry`, 'POST'),
  workflows: () => req<WorkflowDto[]>('/workflows'), workflow: (id: string) => req<WorkflowDetail>(`/workflows/${id}`),
  createWorkflow: (objective: string, budgetTokens?: number | null) => req<WorkflowDto>('/workflows', 'POST', { objective, budgetTokens }),
  wfAction: (id: string, a: 'pause' | 'resume' | 'stop') => req<WorkflowDto>(`/workflows/${id}/${a}`, 'POST'), deleteWorkflow: (id: string) => req(`/workflows/${id}`, 'DELETE'),
  wfMessages: (id: string) => req<MessageDto[]>(`/workflows/${id}/messages`), retryTask: (id: string, guidance?: string) => req<TaskDto>(`/tasks/${id}/retry`, 'POST', { guidance }),
  task: (id: string) => req<{ task: TaskDto; checkpoints: { seq: number; kind: string; text: string }[]; tools: ToolExecutionDto[]; messages: MessageDto[]; recovery: RecoveryDto[] }>(`/tasks/${id}`),
  deliverable: (id: string) => req<DeliverableDto>(`/deliverables/${id}`),
  approvals: (status = 'all') => req<ApprovalDto[]>(`/approvals${q({ status })}`),
  decide: (id: string, decision: 'approve' | 'reject' | 'request_changes', comment?: string) => req<ApprovalDto>(`/approvals/${id}/decision`, 'POST', { decision, comment }),
  events: (o: { limit?: number; workflowId?: string; agentId?: string } = {}) => req<OvelleEvent[]>(`/events/recent${q(o)}`),
  messages: (o: { workflowId?: string; agentId?: string; limit?: number } = {}) => req<MessageDto[]>(`/messages${q(o)}`),
  memory: (o: { scope?: string; agentId?: string; q?: string } = {}) => req<MemoryDto[]>(`/memory${q(o)}`),
  addMemory: (b: unknown) => req<MemoryDto>('/memory', 'POST', b), patchMemory: (id: string, b: unknown) => req<MemoryDto>(`/memory/${id}`, 'PATCH', b), deleteMemory: (id: string) => req(`/memory/${id}`, 'DELETE'), pruneMemory: () => req<{ removed: number }>('/memory/prune', 'POST'),
  presets: () => req<ProviderPreset[]>('/providers/presets'),
  providers: () => req<{ providers: ProviderDto[]; models: ModelConfigDto[]; settings: { defaultModelConfigId: string | null; fallbackModelConfigIds: string[] } }>('/providers'),
  createProvider: (b: unknown) => req<ProviderDto>('/providers', 'POST', b), updateProvider: (id: string, b: unknown) => req<ProviderDto>(`/providers/${id}`, 'PATCH', b), deleteProvider: (id: string) => req(`/providers/${id}`, 'DELETE'),
  removeCredential: (id: string) => req<ProviderDto>(`/providers/${id}/credential`, 'DELETE'),
  testProvider: (id: string, model?: string) => req<{ ok: boolean; models?: string[]; latencyMs?: number; error?: string; kind?: string; sample?: string }>(`/providers/${id}/test`, 'POST', { model }),
  providerModels: (id: string) => req<{ models: string[] }>(`/providers/${id}/models`),
  createModel: (b: unknown) => req<ModelConfigDto>('/models', 'POST', b), updateModel: (id: string, b: unknown) => req<ModelConfigDto>(`/models/${id}`, 'PATCH', b), deleteModel: (id: string) => req(`/models/${id}`, 'DELETE'),
  settings: () => req<SettingsDto>('/settings'), patchSettings: (b: unknown) => req<SettingsDto>('/settings', 'PATCH', b),
  tools: () => req<ToolDto[]>('/tools'), analytics: () => req<AnalyticsDto>('/analytics'), recovery: () => req<RecoveryDto[]>('/recovery'),
  backup: () => req<{ file: string }>('/data/backup', 'POST'), backups: () => req<{ name: string; bytes: number }[]>('/data/backups'), pruneEvents: (days: number) => req<{ removed: number }>('/data/prune-events', 'POST', { days }),
  // ── harness ──
  profiles: () => req<ProfileDto[]>('/harness/profiles'), createProfile: (b: unknown) => req<ProfileDto>('/harness/profiles', 'POST', b), saveProfile: (id: string, config: unknown, note?: string) => req<ConfigVersionDto>(`/harness/profiles/${id}`, 'PUT', { config, note }), deleteProfile: (id: string) => req(`/harness/profiles/${id}`, 'DELETE'),
  versions: (kind: string, ref: string) => req<ConfigVersionDto[]>(`/harness/versions${q({ kind, ref })}`), activateVersion: (id: string) => req<ConfigVersionDto>(`/harness/versions/${id}/activate`, 'POST'), diff: (a: string, b: string) => req<{ path: string; from: unknown; to: unknown }[]>(`/harness/versions/diff${q({ a, b })}`),
  skills: () => req<SkillDto[]>('/harness/skills'), createSkill: (b: unknown) => req<SkillDto>('/harness/skills', 'POST', b), saveSkill: (id: string, content: unknown, note?: string) => req<ConfigVersionDto>(`/harness/skills/${id}`, 'PUT', { content, note }), setSkillAgents: (id: string, agentIds: string[]) => req<SkillDto>(`/harness/skills/${id}/agents`, 'PUT', { agentIds }), deleteSkill: (id: string) => req(`/harness/skills/${id}`, 'DELETE'),
  traces: () => req<TraceSummaryDto[]>('/traces'), trace: (id: string) => req<{ traceId: string; spans: TraceSpanDto[]; sessions: SessionDto[] }>(`/traces/${id}`), span: (id: string) => req<TraceSpanDto>(`/spans/${id}`),
  session: (id: string) => req<{ session: SessionDto; contexts: ContextRecordDto[]; grant: { tools: string[]; capabilities: string[]; allowedDomains: string[] | null; revoked: boolean; expiresAt: string } | null; profileVersion: ConfigVersionDto | null; agentVersion: ConfigVersionDto | null }>(`/sessions/${id}`),
  replay: (id: string, mode: 'recorded' | 'live_model') => req<ReplayResult>(`/sessions/${id}/replay`, 'POST', { mode }), replays: () => req<ReplayResult[]>('/replays'),
  policyMatrix: () => req<{ agentId: string; profileId: string; decisions: PolicyDecisionDto[] }[]>('/policy/matrix'), simulate: (agentId: string, mode: string) => req<PolicyDecisionDto[]>(`/policy/simulate${q({ agentId, mode })}`),
  securityStatus: () => req<{ killed: boolean; at: string | null; reason: string | null }>('/security/status'), securityEvents: (severity?: string) => req<SecurityEventDto[]>(`/security/events${q({ severity })}`), credentialUse: () => req<{ id: string; ts: string; capability: string; tool: string; agent_id: string; outcome: string; detail: string | null }[]>('/security/credential-use'),
  kill: (reason?: string) => req<{ workflows: number; grantsRevoked: number }>('/security/kill', 'POST', { reason }), release: () => req<{ killed: boolean }>('/security/release', 'POST'),
  suites: () => req<EvalSuiteDto[]>('/evals/suites'), createSuite: (b: unknown) => req<EvalSuiteDto>('/evals/suites', 'POST', b), deleteSuite: (id: string) => req(`/evals/suites/${id}`, 'DELETE'), addCase: (suiteId: string, b: unknown) => req(`/evals/suites/${suiteId}/cases`, 'POST', b), updateCase: (id: string, b: unknown) => req(`/evals/cases/${id}`, 'PATCH', b), deleteCase: (id: string) => req(`/evals/cases/${id}`, 'DELETE'),
  evalRuns: (suiteId?: string) => req<EvalRunDto[]>(`/evals/runs${q({ suiteId })}`), evalRun: (id: string) => req<EvalRunDto>(`/evals/runs/${id}`), startEval: (b: unknown) => req<EvalRunDto>('/evals/runs', 'POST', b), cancelEval: (id: string) => req(`/evals/runs/${id}/cancel`, 'POST'), compareRuns: (a: string, b: string) => req<EvalComparisonDto>(`/evals/compare${q({ a, b })}`),
  clusters: () => req<FailureClusterDto[]>('/improvement/clusters'), proposals: () => req<ProposalDto[]>('/improvement/proposals'), propose: (clusterId: string, minCount?: number) => req<ProposalDto>('/improvement/proposals', 'POST', { clusterId, minCount }),
  genRegression: (id: string) => req<ProposalDto>(`/improvement/proposals/${id}/regression-suite`, 'POST'), evaluateProposal: (id: string, b: unknown) => req<ProposalDto>(`/improvement/proposals/${id}/evaluate`, 'POST', b), requestApproval: (id: string) => req<ProposalDto>(`/improvement/proposals/${id}/request-approval`, 'POST'), rollbackProposal: (id: string) => req<ProposalDto>(`/improvement/proposals/${id}/rollback`, 'POST'),
};
export interface ReplayResult { id: string; sourceSessionId: string; mode: 'recorded' | 'live_model'; status: string; newTraceId: string; sameResult: boolean | null; sameToolSequence: boolean; originalSteps: number; replayedSteps: number; toolHits: number; toolMisses: { tool: string; args: unknown }[]; externalSideEffects: number; liveToolExecutions: number; originalResult: string | null; replayedResult: string | null; error: string | null }
export type { HarnessConfig };
