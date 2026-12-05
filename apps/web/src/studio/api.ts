import type { CreativeProjectDto, CreativeRequest } from '@foundry/shared';
import { ApiError } from '../api';

async function req<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let res: Response;
  try { res = await fetch(`/api${path}`, { method, headers: body !== undefined ? { 'content-type': 'application/json' } : undefined, body: body !== undefined ? JSON.stringify(body) : undefined }); }
  catch { throw new ApiError('network', 'Cannot reach the Foundry runtime. Is it running?', 0); }
  const text = await res.text(); let json: any = null; try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  if (!res.ok) throw new ApiError(json?.error?.kind ?? 'error', json?.error?.message ?? res.statusText, res.status);
  return json as T;
}
export interface Preset { platform: string; label: string; width: number; height: number }
export interface MediaProvider { id: string; label: string; kind: 'image' | 'video' | 'audio'; envKey: string; configured: boolean; enabled: boolean; note: string; estCostUsd: string }
export interface PlanItem { kind: string; slot: string; provider: { id: string; label: string; estCostUsd: string } | null; missing: { envKey: string; label: string }[]; reason: string }
export interface GatewayStatus { providers: { providerId: string; breaker: { state: string; reason: string | null; kind: string | null; openUntil: string | null; recentFailures: number }; models: { model: string; state: string; reason: string | null }[]; active: number; queued: number; max: number; retriesLastMinute: number }[]; counters: { sent: number; deduped: number; circuitRejected: number; retryBudgetExhausted: number } }
export interface CallRow { requestId: string | null; ts: string; agentId: string | null; provider: string | null; model: string; purpose: string | null; attempt: number | null; status: string; errorKind: string | null; latencyMs: number; inputTokens: number; outputTokens: number; tokensReported: number; costUsd: number }

export const studio = {
  presets: () => req<Record<string, Preset>>('/studio/presets'),
  mediaProviders: () => req<MediaProvider[]>('/studio/media-providers'),
  projects: (b: string) => req<CreativeProjectDto[]>(`/studio/${b}/projects`),
  project: (b: string, id: string) => req<CreativeProjectDto>(`/studio/${b}/projects/${id}`),
  plan: (b: string, id: string) => req<PlanItem[]>(`/studio/${b}/projects/${id}/plan`),
  create: (b: string, r: CreativeRequest) => req<CreativeProjectDto>(`/studio/${b}/projects`, 'POST', r),
  cancel: (b: string, id: string) => req<CreativeProjectDto>(`/studio/${b}/projects/${id}/cancel`, 'POST'),
  decide: (b: string, id: string, decision: 'approve' | 'reject' | 'request_changes', comment?: string, conceptId?: string) => req<CreativeProjectDto>(`/studio/${b}/projects/${id}/decision`, 'POST', { decision, comment, conceptId }),
  diversity: (b: string) => req<{ used: { archetype: string; n: number }[]; unused: string[] }>(`/studio/${b}/diversity`),
  gateway: () => req<GatewayStatus>('/gateway/status'),
  resetProvider: (id: string) => req<{ ok: boolean }>(`/gateway/providers/${id}/reset`, 'POST'),
  calls: (limit = 100) => req<CallRow[]>(`/gateway/calls?limit=${limit}`),
};
