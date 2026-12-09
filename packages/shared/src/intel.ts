/* ───────── Brand intelligence DTOs (shared by runtime + web) ───────── */
export type ClaimType = 'observed' | 'stated' | 'interpretation' | 'hypothesis' | 'prediction';
export type StageStatus = 'pending' | 'running' | 'completed' | 'blocked' | 'needs_input' | 'failed' | 'skipped';
export type RunStatus = 'queued' | 'running' | 'paused' | 'needs_input' | 'completed' | 'failed' | 'cancelled';

export interface ResearchStageDto { key: string; idx: number; title: string; agentId: string; status: StageStatus; reason: string | null; detail: Record<string, unknown>; startedAt: string | null; endedAt: string | null }
export interface CoverageDto {
  stages: { key: string; title: string; status: StageStatus; reason: string | null }[];
  sources: { total: number; ok: number; failed: number; byKind: Record<string, number>; via: Record<string, number> };
  facts: { grounded: number; ungrounded: number; byType: Record<string, number> };
  social: { discovered: number; authorized: number; contentItems: number; comments: number; videosAnalyzed: number };
  notAnalyzed: string[]; limitations: string[];
  /** Overall evidence coverage (0–1). Capped when few or no grounded facts exist — a finished run is not a successful one. */
  score: number;
  /** Separate dimensions: finishing the workflow, fetching sources, extracting facts, verifying evidence and completing the analyses are different things. */
  dimensions: CoverageDimension[];
  verdict: 'sufficient' | 'partial' | 'insufficient';
  warnings: string[];
}
export interface CoverageDimension { key: 'execution' | 'sources' | 'facts' | 'verification' | 'analysis'; label: string; value: number | null; state: 'good' | 'partial' | 'poor' | 'na'; detail: string }
export interface ResearchRunDto { id: string; brandId: string; workflowId: string | null; jobId: string | null; status: RunStatus; objective: string; options: Record<string, unknown>; coverage: CoverageDto | null; summary: string | null; error: string | null; createdAt: string; startedAt: string | null; endedAt: string | null; stages: ResearchStageDto[] }
export interface SourceDto { id: string; brandId: string; runId: string | null; url: string; title: string | null; kind: string; fetchedVia: string; status: string; httpStatus: number | null; chars: number; error: string | null; fetchedAt: string; facts?: number }
export interface EvidenceDto { id: string; sourceId: string; sourceUrl: string; sourceTitle: string | null; excerpt: string; location: number | null; grounded: boolean }
export interface FactDto { id: string; brandId: string; runId: string | null; stage: string | null; subject: string; predicate: string; object: string; statement: string; claimType: ClaimType; confidence: number; status: 'grounded' | 'ungrounded' | 'rejected'; method: string; createdAt: string; evidence: EvidenceDto[] }
export interface CompetitorDto { id: string; brandId: string; name: string; domain: string | null; status: 'suggested' | 'confirmed' | 'rejected'; source: string; rationale: string | null; createdAt: string; facts: number }
export interface SocialAccountDto { id: string; brandId: string; platform: string; handle: string; url: string | null; source: 'zernio' | 'website' | 'manual'; zernioAccountId: string | null; authorized: boolean; displayName: string | null; followers: number | null; status: string; lastSyncedAt: string | null; syncError: string | null; contentItems: number }
export interface ContentItemDto { id: string; brandId: string; accountId: string | null; platform: string; externalId: string; url: string | null; kind: string; caption: string | null; publishedAt: string | null; metrics: Record<string, number>; normalized: Record<string, number | null>; thumbnail: string | null; mediaAssetId: string | null; source: string; campaignId: string | null; comments: number; analysisId: string | null }
export interface MediaAssetDto { id: string; brandId: string; contentItemId: string | null; filename: string; mime: string; bytes: number; sha256: string; origin: string; consentCloud: boolean; createdAt: string; /** owner confirmed the brand owns or licensed it for social use */ rightsConfirmed: boolean; tags: string[] }
export interface VideoAnalysisDto { id: string; brandId: string; mediaAssetId: string; status: 'queued' | 'running' | 'completed' | 'failed'; metadata: Record<string, unknown> | null; scenes: { t: number; score: number }[]; keyframes: { t: number; file: string }[]; audio: Record<string, unknown> | null; transcript: string | null; segments: { start: number; end: number; text: string }[]; transcriptStatus: 'completed' | 'skipped' | 'failed' | null; transcriptReason: string | null; observations: { kind: string; text: string; claimType: ClaimType }[]; error: string | null; createdAt: string; endedAt: string | null }
export interface CommentThemeDto { id: string; theme: string; terms: string[]; count: number; sentiment: number; questions: number; objections: number; examples: string[]; updatedAt: string }
export interface AudienceInsightDto { id: string; brandId: string; kind: string; statement: string; claimType: ClaimType; confidence: number; sampleSize: number; evidence: { kind: string; id: string; label: string }[]; createdAt: string }
export interface KgNodeDto { id: string; type: string; label: string; props: Record<string, unknown>; confidence: number; degree?: number; aliases?: string[]; lastSeen?: string | null }
/** How an edge is known: stated by the owner, a grounded/observed fact, a hypothesis (inference), or structural (account → platform). */
export type KgEdgeKind = 'stated' | 'fact' | 'hypothesis' | 'structural';
export interface KgEdgeDto { id: string; src: string; dst: string; relation: string; confidence: number; method: string; status: 'active' | 'corrected' | 'rejected' | 'stale'; evidence: string[]; note: string | null; createdAt: string; updatedAt: string;
  kind: KgEdgeKind; runId: string | null; stage: string | null; firstSeen: string; lastSeen: string }
export interface ScoreComponent { key: string; label: string; weight: number; value: number; points: number; explanation: string; signals: string[] }
export interface OpportunityScore { total: number; components: ScoreComponent[]; confidence: 'low' | 'medium' | 'high'; coverage: number; caveat: string }
export interface ConceptDto { id: string; campaignId: string; title: string; idea: string; hook: string | null; format: string; platforms: string[]; rationale: string | null; evidence: { kind: string; id: string; label: string }[]; score: OpportunityScore; risks: string[]; status: 'proposed' | 'approved' | 'rejected'; author: string; method: string; decidedAt: string | null; createdAt: string }
export interface CampaignDto { id: string; brandId: string; name: string; objective: string; brief: Record<string, unknown>; status: string; weights: Record<string, number>; workflowId: string | null; createdAt: string; updatedAt: string; concepts: ConceptDto[] }
export interface QaCheck { key: string; label: string; passed: boolean; severity: 'block' | 'warn'; detail: string }
export interface DraftDto { id: string; brandId: string; campaignId: string | null; conceptId: string | null; platform: string; format: string; caption: string; script: string | null; shotList: string[]; hashtags: string[]; altText: string | null; mediaUrl: string | null; variantOf: string | null; author: string; method: string; status: 'draft' | 'qa_failed' | 'qa_passed' | 'scheduled' | 'published' | 'failed'; qa: { passed: boolean; checks: QaCheck[]; reviewedAt: string } | null; createdAt: string; updatedAt: string }
export interface PublishJobDto { id: string; brandId: string; draftId: string; accountId: string; platform: string; scheduledFor: string; status: 'awaiting_approval' | 'approved' | 'publishing' | 'unknown' | 'scheduled' | 'published' | 'partial' | 'failed' | 'rejected' | 'cancelled'; approvalId: string | null; jobId: string | null; zernioPostId: string | null; platformPostUrl: string | null; error: string | null; attempts: number; createdAt: string; updatedAt: string; caption?: string }
export interface LearningDto { id: string; brandId: string; statement: string; claimType: ClaimType; sampleSize: number; evidence: { kind: string; id: string; label: string }[]; proposedGuideline: string | null; status: 'proposed' | 'pending_approval' | 'accepted' | 'rejected'; approvalId: string | null; createdAt: string; decidedAt: string | null }
export interface ReportDto { id: string; brandId: string; kind: string; title: string; data: Record<string, unknown>; createdAt: string }
