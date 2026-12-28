import type {
  AudienceInsightDto, CampaignDto, CommentThemeDto, CompetitorDto, ConceptDto, ContentItemDto, DraftDto, FactDto, KgEdgeDto, KgNodeDto, LearningDto, MediaAssetDto, PublishJobDto, ReportDto,
  ResearchRunDto, SocialAccountDto, SourceDto, VideoAnalysisDto,
} from '@ovelle/shared';
import { ApiError } from '../api';

export async function req<T>(path: string, method = 'GET', body?: unknown, raw?: { body: BodyInit; headers: Record<string, string> }): Promise<T> {
  let res: Response;
  try { res = await fetch(`/api/intel${path}`, { method, headers: raw ? raw.headers : body !== undefined ? { 'content-type': 'application/json' } : undefined, body: raw ? raw.body : body !== undefined ? JSON.stringify(body) : undefined }); }
  catch { throw new ApiError('network', 'Cannot reach the Ovelle runtime. Is it running?', 0); }
  const text = await res.text(); let json: any = null; try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  if (!res.ok) throw new ApiError(json?.error?.kind ?? 'error', json?.error?.message ?? res.statusText, res.status);
  return json as T;
}
const qs = (o: Record<string, string | number | undefined | null>) => { const p = Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`); return p.length ? `?${p.join('&')}` : ''; };

export interface IntelStatus {
  latestRun: ResearchRunDto | null; facts: { grounded: number; ungrounded: number; byType: Record<string, number> }; sources: number; competitors: CompetitorDto[]; accounts: number; contentItems: number; comments: number;
  graph: { nodes: number; edges: number }; campaigns: number; drafts: number; scheduled: number;
  integrations: { model: boolean; firecrawl: boolean; zernio: boolean; ffmpeg: boolean; transcription: string | null }; usage: UsageRow[];
}
export interface UsageRow { resource: string; period: string; used: number; limit: number | null }
export interface IntelSettings { firecrawlMonthlyCredits: number; zernioMonthlyRequests: number; webFetchesPerRun: number; searchQueriesPerRun: number; maxPostsPerSync: number; maxCommentsPerPost: number; allowCloudModelsForPrivateContent: boolean; transcription: 'auto' | 'off'; weights: Record<string, number> }
export interface JobDto { id: string; kind: string; brandId: string | null; status: string; attempts: number; maxAttempts: number; error: string | null; createdAt: string; updatedAt: string; startedAt: string | null; endedAt: string | null; payload: Record<string, unknown>; heartbeatAt: string | null }
export interface CommentSummary { range: { from: string | null; to: string | null; basis: string }; sampleDesires: string[]; total: number; avgSentiment: number; questions: number; objections: number; positive: number; negative: number; neutral: number; languages: { lang: string; n: number }[]; sampleQuestions: string[]; sampleObjections: string[]; themes: CommentThemeDto[]; method: string }
export interface PerfSummary { items: number; totals: Record<string, number>; reported: Record<string, number>; byPlatform: Grp[]; byFormat: Grp[]; byWeekday: Grp[]; byCampaign: Grp[]; top: { id: string; platform: string; kind: string; caption: string; url: string | null; publishedAt: string | null; index: number; metrics: Record<string, number> }[]; method: string }
export type PerfFilters = { from?: string; to?: string; platform?: string; campaignId?: string };
export interface PerfWeek { week: string; posts: number; [metric: string]: number | string }
export interface Revision { id: string; caption: string; script: string | null; hashtags: string[]; altText: string | null; mediaUrl: string | null; author: string; note: string | null; createdAt: string }
export interface Comparison { entities: { id: string; kind: 'brand' | 'competitor'; name: string; domain: string | null; factCount: number; products: string[]; positioning: { id: string; statement: string; claimType: string }[]; terms: { term: string; count: number }[] }[]; gaps: { theme: string; comments: number; sentiment: number; mentions: Record<string, number>; uncovered: boolean }[]; note: string }
export interface AnalysisFull { analysis: VideoAnalysisDto; asset: MediaAssetDto; item: ContentItemDto | null; comments: { text: string; lang: string; sentiment: number; question: boolean; objection: boolean; themes: string[]; likes: number; createdTime: string | null }[]; timeline: { at: string; metrics: Record<string, number> }[] }
export interface Grp { key: string; n: number; medianIndex: number }
export interface ZAccount { id: string; platform: string; username: string | null; displayName: string | null; followers: number | null; profileUrl: string | null; active: boolean; linkedBrandId: string | null; linkedAccountId: string | null }
export interface Capabilities { ffmpeg: boolean; ffprobe: boolean; transcription: string | null; transcriptionHelp: string | null; firecrawl: boolean; zernio: boolean; model: boolean; stages: { key: string; title: string; agent: string }[] }

export const intel = {
  overview: () => req<{ brandId: string; accounts: number; discovered: number; campaigns: number; facts: number; run: { id: string; status: string; verdict: 'sufficient' | 'partial' | 'insufficient' | null; score: number | null; at: string } | null }[]>('/overview'),
  caps: () => req<Capabilities>('/capabilities'),
  settings: () => req<IntelSettings>('/settings'), patchSettings: (p: Partial<IntelSettings>) => req<IntelSettings>('/settings', 'PATCH', p),
  usage: () => req<UsageRow[]>('/usage'),
  jobs: (o: { brandId?: string; status?: string } = {}) => req<JobDto[]>(`/jobs${qs(o)}`), cancelJob: (id: string) => req<JobDto>(`/jobs/${id}/cancel`, 'POST'), retryJob: (id: string) => req<JobDto>(`/jobs/${id}/retry`, 'POST'),
  status: (b: string) => req<IntelStatus>(`/${b}/status`),
  runs: (b: string) => req<ResearchRunDto[]>(`/${b}/research/runs`), run: (b: string, id: string) => req<ResearchRunDto>(`/${b}/research/runs/${id}`),
  startRun: (b: string, o: ResearchOptionsInput = {}) => req<ResearchRunDto>(`/${b}/research/runs`, 'POST', o),
  runAction: (b: string, id: string, a: 'pause' | 'resume' | 'cancel') => req<ResearchRunDto>(`/${b}/research/runs/${id}/${a}`, 'POST'),
  rerunStage: (b: string, id: string, key: string) => req<ResearchRunDto>(`/${b}/research/runs/${id}/stages/${key}/rerun`, 'POST'),
  sources: (b: string, runId?: string) => req<SourceDto[]>(`/${b}/sources${qs({ runId })}`), source: (b: string, id: string) => req<SourceDto & { text: string; truncated: boolean; facts: FactDto[] }>(`/${b}/sources/${id}`),
  facts: (b: string, o: { status?: string; stage?: string; claimType?: string; q?: string; subject?: string; runId?: string } = {}) => req<FactDto[]>(`/${b}/facts${qs(o)}`),
  rejectFact: (b: string, id: string, reason: string) => req<FactDto>(`/${b}/facts/${id}/reject`, 'POST', { reason }),
  graphSync: (b: string) => req<{ nodes: number; edges: number }>(`/${b}/graph/sync`, 'POST'),
  graphGaps: (b: string) => req<{ key: string; label: string; detail: string }[]>(`/${b}/graph/gaps`),
  graph: (b: string, o: { types?: string; minConfidence?: number; includeInactive?: boolean } = {}) => req<{ nodes: KgNodeDto[]; edges: KgEdgeDto[] }>(`/${b}/graph${qs({ types: o.types, minConfidence: o.minConfidence, includeInactive: o.includeInactive ? '1' : undefined })}`),
  graphSearch: (b: string, q: string) => req<KgNodeDto[]>(`/${b}/graph/search${qs({ q })}`), graphPath: (b: string, from: string, to: string) => req<{ nodes: KgNodeDto[]; edges: KgEdgeDto[] }>(`/${b}/graph/path${qs({ from, to })}`),
  node: (b: string, id: string, depth = 1) => req<{ node: KgNodeDto; nodes: KgNodeDto[]; edges: KgEdgeDto[]; history: HistoryRow[] }>(`/${b}/graph/nodes/${id}${qs({ depth })}`),
  edge: (b: string, id: string) => req<{ edge: KgEdgeDto; facts: FactDto[]; history: HistoryRow[] }>(`/${b}/graph/edges/${id}`),
  correctEdge: (b: string, id: string, p: { status?: string; confidence?: number; relation?: string; note?: string; reason: string }) => req<KgEdgeDto>(`/${b}/graph/edges/${id}`, 'PATCH', p),
  competitors: (b: string) => req<CompetitorDto[]>(`/${b}/competitors`), addCompetitor: (b: string, name: string, domain?: string) => req<CompetitorDto>(`/${b}/competitors`, 'POST', { name, domain: domain || null }),
  decideCompetitor: (b: string, id: string, status: 'confirmed' | 'rejected', domain?: string | null) => req<CompetitorDto>(`/${b}/competitors/${id}`, 'PATCH', { status, domain }), deleteCompetitor: (b: string, id: string) => req(`/${b}/competitors/${id}`, 'DELETE'),
  accounts: (b: string) => req<SocialAccountDto[]>(`/${b}/social/accounts`), zernioAccounts: () => req<ZAccount[]>('/zernio/accounts'),
  addAccount: (b: string, p: { platform: string; handle: string; url?: string }) => req<SocialAccountDto>(`/${b}/social/accounts`, 'POST', p), link: (b: string, zernioAccountId: string) => req<SocialAccountDto>(`/${b}/social/link`, 'POST', { zernioAccountId }),
  unlink: (b: string, id: string) => req<SocialAccountDto>(`/${b}/social/accounts/${id}/unlink`, 'POST'), removeAccount: (b: string, id: string) => req(`/${b}/social/accounts/${id}`, 'DELETE'), sync: (b: string, accountId?: string) => req<JobDto>(`/${b}/social/sync`, 'POST', { accountId }),
  content: (b: string, o: Record<string, string | number | undefined>) => req<{ items: ContentItemDto[]; total: number; page: number; pageSize: number }>(`/${b}/content${qs(o)}`),
  item: (b: string, id: string) => req<{ item: ContentItemDto; comments: { text: string; lang: string; sentiment: number; question: boolean; objection: boolean; themes: string[]; likes: number }[]; timeline: { at: string; metrics: Record<string, number> }[]; analysis: VideoAnalysisDto | null }>(`/${b}/content/${id}`),
  importCsv: (b: string, csv: string) => req<{ imported: number; skipped: number; errors: string[] }>(`/${b}/content/import`, 'POST', undefined, { body: csv, headers: { 'content-type': 'text/csv' } }),
  importComments: (b: string, comments: string[], contentItemId?: string | null) => req<{ added: number; duplicates: number }>(`/${b}/comments/import`, 'POST', { comments, contentItemId }),
  commentSummary: (b: string) => req<CommentSummary>(`/${b}/comments/summary`),
  audience: (b: string) => req<AudienceInsightDto[]>(`/${b}/audience`), rebuildAudience: (b: string) => req<AudienceInsightDto[]>(`/${b}/audience/rebuild`, 'POST'),
  media: (b: string) => req<MediaAssetDto[]>(`/${b}/media`), analyses: (b: string) => req<(VideoAnalysisDto & { filename: string })[]>(`/${b}/media/analyses`), analysis: (b: string, id: string) => req<VideoAnalysisDto>(`/${b}/media/analyses/${id}`),
  upload: (b: string, file: File, o: { contentItemId?: string; consentCloud?: boolean; rightsConfirmed?: boolean; tags?: string[] } = {}) => req<{ asset: MediaAssetDto; analysisId: string | null }>(`/${b}/media`, 'POST', undefined, { body: file, headers: { 'content-type': file.type || 'application/octet-stream', 'x-filename': encodeURIComponent(file.name), ...(o.contentItemId ? { 'x-content-item': o.contentItemId } : {}), ...(o.consentCloud ? { 'x-consent-cloud': '1' } : {}), ...(o.rightsConfirmed ? { 'x-rights-confirmed': '1' } : {}), ...(o.tags?.length ? { 'x-tags': o.tags.map(encodeURIComponent).join(',') } : {}) } }),
  deleteMedia: (b: string, id: string) => req(`/${b}/media/${id}`, 'DELETE'),
  keyframeUrl: (b: string, analysisId: string, n: number) => `/api/intel/${b}/media/analyses/${analysisId}/keyframes/${n}`,
  campaigns: (b: string) => req<CampaignDto[]>(`/${b}/campaigns`), campaign: (b: string, id: string) => req<CampaignDto>(`/${b}/campaigns/${id}`),
  createCampaign: (b: string, p: { name: string; objective: string; brief?: Record<string, unknown> }) => req<CampaignDto>(`/${b}/campaigns`, 'POST', p), deleteCampaign: (b: string, id: string) => req(`/${b}/campaigns/${id}`, 'DELETE'),
  setWeights: (b: string, id: string, w: Record<string, number>) => req<CampaignDto>(`/${b}/campaigns/${id}/weights`, 'PUT', w), generate: (b: string, id: string) => req<ConceptDto[]>(`/${b}/campaigns/${id}/generate`, 'POST'),
  addConcept: (b: string, id: string, c: Record<string, unknown>) => req<ConceptDto>(`/${b}/campaigns/${id}/concepts`, 'POST', c),
  decideConcept: (b: string, id: string, status: 'approved' | 'rejected') => req<ConceptDto>(`/${b}/concepts/${id}/decision`, 'POST', { status }), produce: (b: string, id: string) => req<DraftDto[]>(`/${b}/concepts/${id}/produce`, 'POST'),
  drafts: (b: string, campaignId?: string) => req<DraftDto[]>(`/${b}/drafts${qs({ campaignId })}`), updateDraft: (b: string, id: string, p: Record<string, unknown>) => req<DraftDto>(`/${b}/drafts/${id}`, 'PATCH', p),
  reviewDraft: (b: string, id: string) => req<DraftDto>(`/${b}/drafts/${id}/review`, 'POST'), deleteDraft: (b: string, id: string) => req(`/${b}/drafts/${id}`, 'DELETE'),
  publishing: (b: string, from?: string, to?: string) => req<PublishJobDto[]>(`/${b}/publishing${qs({ from, to })}`),
  schedule: (b: string, p: { draftId: string; accountId: string; scheduledFor: string }) => req<PublishJobDto>(`/${b}/publishing`, 'POST', p), cancelPost: (b: string, id: string) => req<PublishJobDto>(`/${b}/publishing/${id}/cancel`, 'POST'),
  performance: (b: string, f: PerfFilters = {}) => req<PerfSummary>(`/${b}/performance${qs(f)}`), perfSeries: (b: string, f: PerfFilters = {}) => req<PerfWeek[]>(`/${b}/performance/series${qs(f)}`),
  compare: (b: string, ids: string[]) => req<Comparison>(`/${b}/competitors/compare${qs({ ids: ids.join(',') })}`),
  revisions: (b: string, id: string) => req<Revision[]>(`/${b}/drafts/${id}/revisions`), restoreRevision: (b: string, id: string, revisionId: string) => req<DraftDto>(`/${b}/drafts/${id}/restore`, 'POST', { revisionId }),
  analysisFull: (b: string, id: string) => req<AnalysisFull>(`/${b}/media/analyses/${id}/full`), mediaUrl: (b: string, id: string) => `/api/intel/${b}/media/${id}/file`, learn: (b: string) => req<LearningDto[]>(`/${b}/performance/learn`, 'POST'), learnings: (b: string) => req<LearningDto[]>(`/${b}/learnings`),
  proposeGuideline: (b: string, id: string) => req<LearningDto>(`/${b}/learnings/${id}/propose`, 'POST'),
  guidelines: (b: string) => req<{ id: string; text: string; origin: string; createdAt: string }[]>(`/${b}/guidelines`), addGuideline: (b: string, text: string) => req(`/${b}/guidelines`, 'POST', { text }), removeGuideline: (b: string, id: string) => req(`/${b}/guidelines/${id}`, 'DELETE'),
  reports: (b: string) => req<ReportDto[]>(`/${b}/reports`), createReport: (b: string, kind: string, refId?: string) => req<ReportDto>(`/${b}/reports`, 'POST', { kind, refId }), deleteReport: (b: string, id: string) => req(`/${b}/reports/${id}`, 'DELETE'),
  reportHtmlUrl: (b: string, id: string) => `/api/intel/${b}/reports/${id}/html`, exportUrl: (b: string, what: string) => `/api/intel/${b}/export/${what}.csv`,
};
export interface ResearchOptionsInput { objective?: string; stages?: string[]; geography?: string | null; dateFrom?: string | null; dateTo?: string | null; platforms?: string[]; competitors?: string[]; depth?: 'quick' | 'standard' | 'deep'; sources?: { web?: boolean; search?: boolean; social?: boolean } }
export interface HistoryRow { id: string; action: string; before: unknown; after: unknown; actor: string; reason: string | null; ts: string }
