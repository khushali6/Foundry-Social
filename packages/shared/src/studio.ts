import { z } from 'zod';
import { ugcRequestSchema } from './ugc.js';
import { THEME_IDS, videoTheme } from './themes.js';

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
  /** How many rough concepts to generate before judging (only the top 3 are developed). */
  conceptCount: z.number().int().min(3).max(24).optional(),
  /** Spend cap for this project in USD (model calls + media). Reaching it pauses the project and asks before continuing. */
  budgetUsd: z.number().positive().max(10_000).nullish(),
  /** Most subscription credits (Higgsfield) this video may use. Reaching it pauses the project and asks before continuing. */
  creditCap: z.number().int().positive().max(1_000_000).nullish(),
  /** Use the brand's own uploaded media first (free, already approved) before paying for generation. */
  useBrandAssets: z.boolean().optional(),
  /** Uploaded brand images used as visual references so every generated slot looks consistent. */
  referenceAssetIds: z.array(z.string().max(64)).max(4).optional(),
  /** Background music from the brand's own uploads (the owner confirms the rights when uploading). */
  musicAssetId: z.string().max(64).nullish(),
  /** Extra placements to resize the finished video/image to (e.g. one Reel also as a square post). */
  extraPresets: z.array(z.string().max(40)).max(4).optional(),
  /** Provider chosen per media kind for this project (set when the owner retries failed parts with another provider). */
  providerPrefs: z.object({ image: z.string().max(40), video: z.string().max(40), audio: z.string().max(40) }).partial().optional(),
  /** Product video in a UGC style: the owner's product photos, the chosen style and who appears on screen. */
  ugc: ugcRequestSchema.nullish(),
  /** The kind of video: a theme with its own structure and rules (see themes.ts). Unset = no theme. Not combined with a UGC product video. */
  theme: z.enum(THEME_IDS).nullish(),
  /** research = the team researches the brief first (live, cited); idea = the owner's own idea, sharpened into stronger versions. Both write 3 scripts and keep the best. Unset = the original single-script flow. */
  mode: z.enum(['research', 'idea']).optional(),
  /** Voice for the voice-over (an ElevenLabs voice id or an OpenAI voice name). */
  voice: z.string().trim().max(64).optional(),
  /** per_beat = one shot per script beat (more cuts); fewer = fewer, longer shots (cheaper). Unset = the original clip count. */
  shots: z.enum(['per_beat', 'fewer']).optional(),
  /** When the clips would cost more Higgsfield credits than the account has: make as many 5-second clips as the credits cover and reuse them across the whole script (the full voice-over is kept). */
  fitToCredits: z.boolean().optional(),
  /** Set by Ovelle when the owner approves a project with fitToCredits: the clip count and length fixed for production, so the plan cannot change as credits are spent. Ignored on create. */
  creditFit: z.object({ clips: z.number().int().min(1).max(8), sec: z.number().int().min(1).max(15) }).nullish(),
  /** punchy (default for short video) = cuts every 1–2 s with punch-ins, cuts on the music's beat, bold captions; calm = one steady shot per beat. */
  editStyle: z.enum(['punchy', 'calm']).optional(),
  /** Client-supplied key so a double-click or retried request cannot create two projects. */
  idempotencyKey: z.string().max(80).optional(),
}).superRefine((r, ctx) => { if (r.theme && r.ugc) ctx.addIssue({ code: 'custom', path: ['theme'], message: 'A product video in a UGC style cannot also have a theme. Choose one.' });
  if (videoTheme(r.theme)?.sound === 'silent' && r.deliverables.includes('voiceover')) ctx.addIssue({ code: 'custom', path: ['deliverables'], message: `${videoTheme(r.theme)!.label} is a silent video: remove the voice-over.` }); });
export type CreativeRequest = z.infer<typeof creativeRequestSchema>;

export type ProjectStatus = 'queued' | 'gathering' | 'ideating' | 'scripting' | 'critiquing' | 'awaiting_approval' | 'producing' | 'qa' | 'completed' | 'failed' | 'cancelled' | 'rejected' | 'paused_budget' | 'paused_confirm';
export interface EvidenceRef { id: string; kind: 'fact' | 'trend' | 'theme' | 'competitor' | 'learning' | 'reference' | 'feedback' | 'pain' | 'question' | 'objection' | 'history' | 'story' | 'live_trend'; label: string; url?: string | null; date?: string | null }
/** One candidate opening line, scored by transparent rules plus the judge. */
export interface HookOption { text: string; score: number; why: string; chosen: boolean }
export interface ScoreLine { key: string; label: string; value: number; why: string }
export interface ConceptDto2 {
  id: string; projectId: string; title: string; angle: string; hook: string; archetype: string; tone: string; visual: string; evidence: EvidenceRef[];
  score: { total: number; lines: ScoreLine[]; note: string }; novelty: { closest: string | null; similarity: number }; status: 'candidate' | 'shortlisted' | 'selected' | 'rejected'; rejectReason: string | null; createdAt: string;
  /** rough = one of the wide set; developed = shortlisted and expanded (angle, visual, 10 hooks). */
  stage: 'rough' | 'developed'; judge: { score: number; why: string; rubric: Record<string, number> } | null; hooks: HookOption[];
  /** How the idea surprises (twist_ending, deadpan, misdirection…) and its unexpected turn. */ device?: string | null; twist?: string | null;
}
export interface Beat { t0: number; t1: number; visual: string; voiceover: string; onScreen: string }
export interface ScriptDto { id: string; projectId: string; conceptId: string; iteration: number; durationSec: number | null; beats: Beat[]; caption: string; hashtags: string[]; cta: string; wordCount: number; estSpeechSec: number; imagePrompt: string; createdAt: string;
  /** critique = written in the critique loop; edit = an owner's natural-language edit ("make the hook punchier"). */ origin: 'critique' | 'edit';
  /** Attention checklist, computed from the script itself (not stored). A checklist of habits, not a prediction of views or reach. */ review?: RetentionReview }
/** One observable check of the attention checklist. `na` = does not apply to this format. */
export interface ReviewCheck { key: string; label: string; status: 'pass' | 'fail' | 'na'; why: string; fix: string | null; source: string }
export interface RetentionReview { passed: number; total: number; checks: ReviewCheck[]; note: string }
export interface CritiqueIssue { severity: 'blocker' | 'major' | 'minor'; area: string; detail: string; fix: string; source: 'rule' | 'critic' }
export interface IterationDto { n: number; reason: string; verdict: 'approve' | 'revise'; issues: CritiqueIssue[]; scriptId: string; createdAt: string }
export interface VisionVerdict { ok: boolean; /** true when no vision model was available: the asset was NOT checked */ skipped?: boolean; model: string | null; issues: { severity: 'blocker' | 'major' | 'minor'; detail: string }[]; matches: number | null; note: string }
export interface AssetDto { id: string; kind: 'image' | 'video' | 'audio'; status: 'pending' | 'generating' | 'ready' | 'failed' | 'missing_key' | 'skipped' | 'stale'; provider: string | null; model: string | null; width: number | null; height: number | null; durationSec: number | null; url: string | null; error: string | null; qa: { ok: boolean; checks: { label: string; ok: boolean; detail: string }[] } | null; meta: Record<string, unknown>; createdAt: string;
  /** Times this slot was generated (1 + automatic re-generations after a failed vision check). */ attempts: number; vision: VisionVerdict | null }
/** A sentence that makes a health, money or comparison claim, and whether the cited evidence supports it. */
export interface ClaimFinding { category: 'health' | 'money' | 'comparison' | 'stat' | 'contradiction'; sentence: string; supported: boolean; support: string | null; severity: 'blocker' | 'major' }
export interface PolicyFinding { key: string; severity: 'blocker' | 'major' | 'minor' | 'info'; detail: string; fix: string }
export interface ProjectReport {
  summary: string; brief: string; preset: { key: string; label: string; width: number; height: number } | null; selectedConcept: string | null;
  evidence: EvidenceRef[]; gaps: { key: string; label: string; detail: string }[]; iterations: IterationDto[]; unresolved: CritiqueIssue[];
  assets: { id: string; kind: string; url: string | null; status: string; provider: string | null; qaOk: boolean | null }[]; missingKeys: string[];
  modelCalls: number; costUsd: number; caption: string | null; hashtags: string[]; performanceNote: string; generatedAt: string;
  /** Model cost + estimated media cost charged to this project. */ spendUsd?: number; claims?: ClaimFinding[]; policy?: PolicyFinding[]; aiDisclosure?: string | null;
  /** Attention checklist of the produced script (not a prediction) and the one look every shot followed. */ review?: RetentionReview; look?: string | null;
  /** Research / idea / tournament record of the project. */ craft?: ProjectCraft | null;
}
/** Brief research run for this video (mode: research). Facts it found are in the evidence pack, each with its source. */
export interface CraftResearch { status: 'fresh' | 'reused' | 'skipped' | 'failed'; runId: string | null; detail: string; facts: number; sources: number; stages: { key: string; title: string; status: string; reason: string | null }[] }
/** The owner's raw idea, what had to stay, and the sharper versions written from it (mode: idea). */
export interface IdeaVersion { conceptId: string | null; title: string; hook: string; angle: string; changed: string; /** share of the idea's must-keep words this version still carries, 0–1 */ keeps: number; original: boolean }
export interface IdeaRefinement { raw: string; core: string; mustKeep: string[]; versions: IdeaVersion[]; note: string }
/** One script in the script tournament: written, checked, fixed once, then compared by Ava in two orders. */
export interface TournamentEntry {
  conceptId: string; title: string; hook: string; draft: { beats: Beat[]; caption: string; hashtags: string[]; cta: string; imagePrompt: string };
  issues: { blocker: number; major: number; minor: number; top: string[] }; checklist: { passed: number; total: number }; fixed: boolean;
  /** Ava's rank in each order (1 = best); empty when the comparison could not run. */ ranks: number[];
  verdict: 'winner' | 'runner_up' | 'out'; why: string; usedAt: string | null;
}
export interface ScriptTournament { entries: TournamentEntry[]; judged: boolean; consistent: boolean; note: string }
export interface ProjectCraft { mode: 'research' | 'idea'; research?: CraftResearch; idea?: IdeaRefinement; tournament?: ScriptTournament }
export interface CreativeProjectDto {
  id: string; brandId: string; title: string; request: CreativeRequest; status: ProjectStatus; stage: string | null; error: string | null; approvalId: string | null; jobId: string | null; workflowId: string | null;
  iterations: IterationDto[]; concepts: ConceptDto2[]; script: ScriptDto | null; scripts: ScriptDto[]; assets: AssetDto[]; report: ProjectReport | null; evidencePack: { evidence: EvidenceRef[]; gaps: { key: string; label: string; detail: string }[] } | null; createdAt: string; updatedAt: string;
  budgetUsd: number | null; spentUsd: number; claims: ClaimFinding[]; policy: PolicyFinding[]; planItemId: string | null;
  /** How this video was made in the research or idea mode (brief research, idea versions, script tournament). */ craft?: ProjectCraft | null;
}

/* ───────── creative brain: feedback, references, voice, plans, prompt variants ───────── */
export interface FeedbackDto { id: string; brandId: string; projectId: string | null; kind: 'rejected' | 'changes' | 'switched' | 'edit' | 'approved' | 'note'; area: string; note: string; active: boolean; createdAt: string }
export interface FeedbackLesson { area: string; count: number; latest: string; notes: string[] }
export interface ReferenceDto { id: string; brandId: string; title: string; url: string | null; note: string; why: string; tags: string[]; createdAt: string }
export interface VoiceProfile {
  posts: number; basis: string; avgWords: number; avgSentenceWords: number; emojiPerPost: number; hashtagsPerPost: number; questionRate: number; exclamationRate: number;
  person: 'we' | 'i' | 'you' | 'mixed'; casing: 'sentence' | 'lower' | 'title' | 'mixed'; openers: string[]; phrases: string[]; examples: { text: string; index: number | null }[]; summary: string;
}
export interface HistoryStat { key: string; n: number; medianIndex: number }
export interface PerformanceHistory { hookStyles: HistoryStat[]; archetypes: HistoryStat[]; formats: HistoryStat[]; posts: number; note: string }
export interface ContentPlanItemDto { id: string; day: string; platform: string; preset: string; deliverables: string[]; durationSec: number | null; brief: string; goal: string | null; archetype: string | null; why: string; evidence: EvidenceRef[]; projectId: string | null; status: string; projectStatus?: string | null }
export interface ContentPlanDto { id: string; brandId: string; weekStart: string; status: 'drafting' | 'awaiting_approval' | 'approved' | 'rejected' | 'failed' | 'completed'; rationale: string; approvalId: string | null; budgetUsd: number | null; error: string | null; items: ContentPlanItemDto[]; createdAt: string }
export const PROMPT_STAGES = ['ideation', 'judge', 'hooks', 'scripting', 'critique'] as const;
export type PromptStage = (typeof PROMPT_STAGES)[number];
export interface PromptVariantDto { id: string; stage: PromptStage; name: string; addendum: string; status: 'draft' | 'testing' | 'pending_approval' | 'active' | 'retired' | 'rejected'; approvalId: string | null; createdAt: string; promotedAt: string | null }
export interface StudioEvalCase { id: string; title: string; brief: string; platform: string; preset: string; deliverables: string[]; durationSec: number | null; restrictions: string; evidence: string[]; trap?: string }
export interface StudioEvalResult { caseId: string; title: string; ok: boolean; metrics: Record<string, number>; notes: string[]; error?: string }
export interface StudioEvalRunDto { id: string; variantId: string | null; stage: string | null; status: 'running' | 'completed' | 'failed'; results: StudioEvalResult[]; summary: { score: number; metrics: Record<string, number> } | null; error: string | null; createdAt: string; endedAt: string | null }
export interface WatchDto { id: string; brandId: string; kind: 'trends' | 'competitors'; everyHours: number; enabled: boolean; nextRunAt: string | null; lastRunAt: string | null; lastRunId: string | null; lastRunStatus: string | null; lastSummary: string | null; createdAt: string }

/** What a project needs before it may start (keys, tools), checked when it is created and shown in the New project dialog. */
export interface PreflightKey { envKey: string; label: string; keyUrl: string | null; help: string | null }
export interface PreflightCheck {
  id: string; label: string;
  /** missing = the project cannot start until fixed; warn = it can start, but something will be skipped or limited. */
  status: 'ok' | 'missing' | 'warn';
  detail: string; provider?: string | null;
  /** The key the chosen provider uses (checked live before Start). */
  envKey?: string;
  /** Any ONE of these keys fixes a missing provider. */
  keys?: PreflightKey[];
  /** Steps to run on this computer instead of a key (the Higgsfield CLI), and a button that checks again. */
  steps?: string[]; action?: 'higgsfield-check';
}
export interface PreflightDto {
  ok: boolean; checks: PreflightCheck[]; estUsd: number;
  /** Subscription credits the paid steps are expected to use, and the balance last read from the provider (Higgsfield). */
  estCredits?: number | null; credits?: number | null;
}
export interface HiggsfieldStatusDto { state: 'ready' | 'not_installed' | 'signed_out' | 'no_workspace' | 'error' | 'hosted' | 'unchecked'; detail: string; plan: string | null; credits: number | null; checkedAt: string | null; installed: boolean; install: string; login: string; connect?: HiggsfieldConnectDto }
/** The Connect Higgsfield button's progress (the local app only). `signInUrl` is Higgsfield's own sign-in page, for when the browser did not open. */
export interface HiggsfieldConnectDto { step: 'idle' | 'signing_in' | 'choose_workspace' | 'done' | 'failed' | 'cancelled'; signInUrl: string | null; workspaces: { id: string; name: string }[]; error: string | null; startedAt: string | null; /** Hosted app: Connect sends this browser tab to `signInUrl` (Higgsfield asks once, then returns here) instead of opening a window beside it. */ redirect?: boolean }

/**
 * What a project actually did, from the harness's own records: every model step (calls, failures, tokens, cost, time), every media
 * charge (with its settlement status) and the guardrails that bounded the run. Built from usage records and the spend ledger, not
 * from anything a model said about itself.
 */
export interface RunLogStep { purpose: string; label: string; agent: string | null; calls: number; failed: number; inputTokens: number; outputTokens: number; costUsd: number; ms: number; models: string[]; firstAt: string; lastAt: string }
export interface RunLogMedia { ts: string; slot: string | null; kind: string; provider: string; usd: number; status: string; attempt: number | null; note: string | null }
export interface ProjectRunLog {
  steps: RunLogStep[]; media: RunLogMedia[];
  totals: { calls: number; failed: number; inputTokens: number; outputTokens: number; modelUsd: number; mediaUsd: number; mediaUncertainUsd: number; elapsedMs: number };
  guardrails: { label: string; value: string }[];
}

/** Voices offered in the New video screen. ElevenLabs: premade voices (the owner's own cloned voices also work, by id). */
export const ELEVENLABS_VOICES: { id: string; label: string }[] = [
  { id: 'XrExE9yKIg1WjnnlVkGX', label: 'Matilda: calm, professional' }, { id: 'EXAVITQu4vr4xnSDxMaL', label: 'Sarah: soft, friendly' }, { id: 'cgSgspJ2msm6clMCkdW9', label: 'Jessica: bright, expressive' },
  { id: 'JBFqnCBsd6RMkjVDRZzb', label: 'George: warm, British' }, { id: 'TX3LPaxmHKxFdv7VOQHJ', label: 'Liam: young, upbeat' }, { id: 'nPczCjzI2devNBz1zQrb', label: 'Brian: deep, steady' },
];
export const OPENAI_VOICES: { id: string; label: string }[] = ['coral', 'alloy', 'ash', 'echo', 'fable', 'nova', 'onyx', 'sage', 'shimmer'].map((id) => ({ id, label: id[0].toUpperCase() + id.slice(1) }));
