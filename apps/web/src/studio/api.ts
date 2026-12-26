import type { HiggsfieldStatusDto, ProjectRunLog, ContentPlanDto, CreativeProjectDto, CreativeRequest, PreflightDto, FeedbackDto, FeedbackLesson, MediaAssetDto, PerformanceHistory, PromptVariantDto, ReferenceDto, StudioEvalCase, StudioEvalRunDto, VoiceProfile, WatchDto } from '@ovelle/shared';
import { ApiError } from '../api';

async function req<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let res: Response;
  try { res = await fetch(`/api${path}`, { method, headers: body !== undefined ? { 'content-type': 'application/json' } : undefined, body: body !== undefined ? JSON.stringify(body) : undefined }); }
  catch { throw new ApiError('network', 'Cannot reach the Ovelle runtime. Is it running?', 0); }
  const text = await res.text(); let json: any = null; try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  if (!res.ok) throw new ApiError(json?.error?.kind ?? 'error', json?.error?.message ?? res.statusText, res.status);
  return json as T;
}
export interface Preset { platform: string; label: string; width: number; height: number }
export interface MediaProvider { id: string; label: string; kind: 'image' | 'video' | 'audio'; envKey: string; configured: boolean; enabled: boolean; note: string; estCostUsd: string; unit?: 'usd' | 'credits' }
export interface PlanItem { kind: string; slot: string; source: 'generate' | 'brand' | 'assemble' | 'resize'; estUsd: number; brandAsset: { id: string; filename: string } | null; provider: { id: string; label: string; estCostUsd: string } | null; missing: { envKey: string; label: string }[]; reason: string }
export interface GatewayStatus { providers: { providerId: string; breaker: { state: string; reason: string | null; kind: string | null; openUntil: string | null; recentFailures: number }; models: { model: string; state: string; reason: string | null }[]; active: number; queued: number; max: number; retriesLastMinute: number }[]; counters: { sent: number; deduped: number; circuitRejected: number; retryBudgetExhausted: number } }
export interface CallRow { requestId: string | null; ts: string; agentId: string | null; provider: string | null; model: string; purpose: string | null; attempt: number | null; status: string; errorKind: string | null; latencyMs: number; inputTokens: number; outputTokens: number; tokensReported: number; costUsd: number }

export const studio = {
  presets: () => req<Record<string, Preset>>('/studio/presets'),
  mediaProviders: () => req<MediaProvider[]>('/studio/media-providers'),
  /** Higgsfield through its CLI on this computer (your subscription credits): signed in? plan, credits left. */
  higgsfield: () => req<HiggsfieldStatusDto>('/studio/higgsfield'),
  checkHiggsfield: () => req<HiggsfieldStatusDto>('/studio/higgsfield/check', 'POST'),
  /** Connect button: starts Higgsfield's browser sign-in on this computer (JSON body required by the runtime). */
  connectHiggsfield: () => req<HiggsfieldStatusDto>('/studio/higgsfield/connect', 'POST', {}),
  higgsfieldWorkspace: (id: string) => req<HiggsfieldStatusDto>('/studio/higgsfield/workspace', 'POST', { id }),
  cancelHiggsfield: () => req<HiggsfieldStatusDto>('/studio/higgsfield/cancel', 'POST', {}),
  disconnectHiggsfield: () => req<HiggsfieldStatusDto>('/studio/higgsfield/disconnect', 'POST', {}),
  projects: (b: string) => req<CreativeProjectDto[]>(`/studio/${b}/projects`),
  project: (b: string, id: string) => req<CreativeProjectDto>(`/studio/${b}/projects/${id}`),
  plan: (b: string, id: string) => req<PlanItem[]>(`/studio/${b}/projects/${id}/plan`),
  runlog: (b: string, id: string) => req<ProjectRunLog>(`/studio/${b}/projects/${id}/runlog`),
  create: (b: string, r: CreativeRequest) => req<CreativeProjectDto>(`/studio/${b}/projects`, 'POST', r),
  preflight: (b: string, body: CreativeRequest) => req<PreflightDto>(`/studio/${b}/preflight`, 'POST', body),
  restoreScript: (b: string, id: string, scriptId: string) => req<CreativeProjectDto>(`/studio/${b}/projects/${id}/restore`, 'POST', { scriptId }),
  useScript: (b: string, id: string, conceptId: string) => req<CreativeProjectDto>(`/studio/${b}/projects/${id}/use-script`, 'POST', { conceptId }),
  retry: (b: string, id: string) => req<CreativeProjectDto>(`/studio/${b}/projects/${id}/retry`, 'POST'),
  retryParts: (b: string, id: string, providers?: Partial<Record<'image' | 'video' | 'audio', string>>) => req<CreativeProjectDto>(`/studio/${b}/projects/${id}/retry-parts`, 'POST', { providers }),
  reassemble: (b: string, id: string) => req<CreativeProjectDto>(`/studio/${b}/projects/${id}/reassemble`, 'POST', {}),
  cancel: (b: string, id: string) => req<CreativeProjectDto>(`/studio/${b}/projects/${id}/cancel`, 'POST'),
  decide: (b: string, id: string, decision: 'approve' | 'reject' | 'request_changes', comment?: string, conceptId?: string) => req<CreativeProjectDto>(`/studio/${b}/projects/${id}/decision`, 'POST', { decision, comment, conceptId }),
  diversity: (b: string) => req<{ used: { archetype: string; n: number }[]; unused: string[] }>(`/studio/${b}/diversity`),
  gateway: () => req<GatewayStatus>('/gateway/status'),
  resetProvider: (id: string) => req<{ ok: boolean }>(`/gateway/providers/${id}/reset`, 'POST'),
  calls: (limit = 100) => req<CallRow[]>(`/gateway/calls?limit=${limit}`),
  edit: (b: string, id: string, instruction: string) => req<CreativeProjectDto>(`/studio/${b}/projects/${id}/edit`, 'POST', { instruction }),
  schedule: (b: string, id: string, body: { accountId?: string; scheduledFor?: string; mediaUrl?: string | null }) => req<{ draftId: string; review: unknown; publish: unknown }>(`/studio/${b}/projects/${id}/schedule`, 'POST', body),
  feedback: (b: string) => req<{ items: FeedbackDto[]; lessons: FeedbackLesson[] }>(`/studio/${b}/feedback`),
  addFeedback: (b: string, note: string) => req<FeedbackDto>(`/studio/${b}/feedback`, 'POST', { note }),
  setFeedback: (b: string, id: string, active: boolean) => req<FeedbackDto[]>(`/studio/${b}/feedback/${id}`, 'PATCH', { active }),
  references: (b: string) => req<ReferenceDto[]>(`/studio/${b}/references`),
  addReference: (b: string, r: { title: string; url?: string | null; note: string; why?: string }) => req<ReferenceDto>(`/studio/${b}/references`, 'POST', r),
  removeReference: (b: string, id: string) => req<{ ok: boolean }>(`/studio/${b}/references/${id}`, 'DELETE'),
  voice: (b: string) => req<VoiceProfile>(`/studio/${b}/voice`),
  history: (b: string) => req<PerformanceHistory>(`/studio/${b}/history`),
  plans: (b: string) => req<ContentPlanDto[]>(`/studio/${b}/plans`),
  draftPlan: (b: string, body: { posts?: number; platforms?: string[]; budgetUsd?: number | null; focus?: string }) => req<ContentPlanDto>(`/studio/${b}/plans`, 'POST', body),
  setPlanItem: (b: string, plan: string, item: string, patch: { removed?: boolean; brief?: string }) => req<ContentPlanDto>(`/studio/${b}/plans/${plan}/items/${item}`, 'PATCH', patch),
  approveScripts: (b: string, plan: string) => req<{ approved: string[]; skipped: { projectId: string; reason: string }[] }>(`/studio/${b}/plans/${plan}/approve-scripts`, 'POST', {}),
  variants: () => req<PromptVariantDto[]>('/studio-lab/variants'),
  addVariant: (v: { stage: string; name: string; addendum: string }) => req<PromptVariantDto>('/studio-lab/variants', 'POST', v),
  retireVariant: (id: string) => req<PromptVariantDto>(`/studio-lab/variants/${id}/retire`, 'POST'),
  evalCases: () => req<StudioEvalCase[]>('/studio-lab/cases'),
  evalRuns: () => req<StudioEvalRunDto[]>('/studio-lab/runs'),
  startEval: (body: { variantId?: string | null; ab?: boolean }) => req<{ runs: StudioEvalRunDto[] }>('/studio-lab/runs', 'POST', body),
  media: (b: string) => req<MediaAssetDto[]>(`/intel/${b}/media`),
  setRights: (b: string, id: string, patch: { rightsConfirmed?: boolean; tags?: string[] }) => req<MediaAssetDto>(`/intel/${b}/media/${id}`, 'PATCH', patch),
  mined: (b: string) => req<{ total: number; pains: MinedGroup[]; questions: MinedGroup[]; objections: MinedGroup[]; method: string }>(`/intel/${b}/comments/mined`),
  search: (b: string, q: string) => req<{ model: string; hits: { kind: string; id: string; label: string; score: number }[] }>(`/intel/${b}/search?q=${encodeURIComponent(q)}`),
  watches: (b: string) => req<WatchDto[]>(`/intel/${b}/watches`),
  setWatch: (b: string, kind: string, body: { everyHours?: number; enabled?: boolean }) => req<WatchDto>(`/intel/${b}/watches/${kind}`, 'PUT', body),
  routes: () => req<{ routes: Record<string, string>; cache: { entries: number; hits: number; sessionHits?: number } }>('/gateway/routes'),
  clearCache: () => req<{ removed: number }>('/gateway/cache', 'DELETE'),
  spend: () => req<SpendSummary>('/spend'),
  ollama: () => req<{ running: boolean; baseUrl: string; models: { name: string; sizeGb: number | null }[]; note: string }>('/providers/ollama/detect'),
};
export interface MinedGroup { topic: string; count: number; examples: string[] }
export interface SpendSummary { since: string; model: number; media: number; total: number; monthlyCap: number | null; defaultProjectCap: number | null; byKind: { kind: string; provider: string; n: number; usd: number }[]; note: string }
