import { z } from 'zod';

/** Creative angles tracked across projects so the studio does not keep proposing the same kind of idea. */
export const ARCHETYPES = ['storytelling', 'tutorial', 'behind_the_scenes', 'myth_bust', 'ugc_testimonial', 'trend_riff', 'humor_skit', 'product_demo', 'founder_pov', 'challenge', 'asmr_sensory', 'comparison', 'day_in_the_life', 'quiz_poll', 'transformation'] as const;
export type Archetype = (typeof ARCHETYPES)[number];

export const DELIVERABLES = ['image', 'carousel', 'video', 'voiceover'] as const;
export const creativeRequestSchema = z.object({
  brief: z.string().trim().min(10, 'Describe what you want in at least a sentence').max(4000),
  platform: z.enum(['instagram', 'linkedin', 'tiktok', 'youtube']),
  preset: z.string().max(40),
  deliverables: z.array(z.enum(DELIVERABLES)).min(1).max(4),
  durationSec: z.number().int().min(5).max(180).nullish(),
  goal: z.string().trim().max(300).nullish(),
  audience: z.string().trim().max(600).nullish(),
  products: z.array(z.string().trim().min(1).max(120)).max(10).optional(),
  conceptCount: z.number().int().min(3).max(6).optional(),
  /** Client-supplied key so a double-click or retried request cannot create two projects. */
  idempotencyKey: z.string().max(80).optional(),
});
export type CreativeRequest = z.infer<typeof creativeRequestSchema>;

export type ProjectStatus = 'queued' | 'gathering' | 'ideating' | 'scripting' | 'critiquing' | 'awaiting_approval' | 'producing' | 'qa' | 'completed' | 'failed' | 'cancelled' | 'rejected';
export interface EvidenceRef { id: string; kind: 'fact' | 'trend' | 'theme' | 'competitor' | 'learning'; label: string; url?: string | null }
export interface ScoreLine { key: string; label: string; value: number; why: string }
export interface ConceptDto2 {
  id: string; projectId: string; title: string; angle: string; hook: string; archetype: string; tone: string; visual: string; evidence: EvidenceRef[];
  score: { total: number; lines: ScoreLine[]; note: string }; novelty: { closest: string | null; similarity: number }; status: 'candidate' | 'selected' | 'rejected'; rejectReason: string | null; createdAt: string;
}
export interface Beat { t0: number; t1: number; visual: string; voiceover: string; onScreen: string }
export interface ScriptDto { id: string; projectId: string; conceptId: string; iteration: number; durationSec: number | null; beats: Beat[]; caption: string; hashtags: string[]; cta: string; wordCount: number; estSpeechSec: number; imagePrompt: string; createdAt: string }
export interface CritiqueIssue { severity: 'blocker' | 'major' | 'minor'; area: string; detail: string; fix: string; source: 'rule' | 'critic' }
export interface IterationDto { n: number; reason: string; verdict: 'approve' | 'revise'; issues: CritiqueIssue[]; scriptId: string; createdAt: string }
export interface AssetDto { id: string; kind: 'image' | 'video' | 'audio'; status: 'pending' | 'generating' | 'ready' | 'failed' | 'missing_key' | 'skipped'; provider: string | null; model: string | null; width: number | null; height: number | null; durationSec: number | null; url: string | null; error: string | null; qa: { ok: boolean; checks: { label: string; ok: boolean; detail: string }[] } | null; meta: Record<string, unknown>; createdAt: string }
export interface ProjectReport {
  summary: string; brief: string; preset: { key: string; label: string; width: number; height: number } | null; selectedConcept: string | null;
  evidence: EvidenceRef[]; gaps: { key: string; label: string; detail: string }[]; iterations: IterationDto[]; unresolved: CritiqueIssue[];
  assets: { id: string; kind: string; url: string | null; status: string; provider: string | null; qaOk: boolean | null }[]; missingKeys: string[];
  modelCalls: number; costUsd: number; caption: string | null; hashtags: string[]; performanceNote: string; generatedAt: string;
}
export interface CreativeProjectDto {
  id: string; brandId: string; title: string; request: CreativeRequest; status: ProjectStatus; stage: string | null; error: string | null; approvalId: string | null; jobId: string | null; workflowId: string | null;
  iterations: IterationDto[]; concepts: ConceptDto2[]; script: ScriptDto | null; scripts: ScriptDto[]; assets: AssetDto[]; report: ProjectReport | null; evidencePack: { evidence: EvidenceRef[]; gaps: { key: string; label: string; detail: string }[] } | null; createdAt: string; updatedAt: string;
}
