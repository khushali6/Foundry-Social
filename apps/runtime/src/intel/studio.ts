import { alignAttributes } from './skills/consistency.js';
import { dropGreeting } from './skills/scriptCraft.js';
import { createHash } from 'node:crypto';
import { conflicts, imageSizeOfFile, isStale, MIN_PRODUCT_SIDE } from '../services/care.js';
import fs from 'node:fs';
import path from 'node:path';
import type { PreflightCheck, PreflightDto, PreflightKey, ProjectRunLog, RunLogStep } from '@ovelle/shared';
import { ENV_CATALOG } from '../services/envService.js';
import type { CraftResearch, IdeaRefinement, ProjectCraft, ScriptTournament, TournamentEntry } from '@ovelle/shared';
import type { ApprovalDto, AssetDto, BrandDto, ClaimFinding, ConceptDto2, CreativeProjectDto, CreativeRequest, CritiqueIssue, EvidenceRef, IterationDto, PolicyFinding, ProjectReport, ProjectStatus, PromptStage, ScriptDto, VisionVerdict } from '@ovelle/shared';
import { ARCHETYPES, creativeRequestSchema } from '@ovelle/shared';
import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import type { ModelGateway } from '../providers/gateway.js';
import type { ApprovalService } from '../services/approvals.js';
import type { BrandService } from '../services/brands.js';
import type { SettingsService } from '../services/settings.js';
import type { SpendService, CapHit } from '../services/spend.js';
import type { WorkflowStore } from '../orchestration/stores.js';
import type { JobCtx, JobQueue } from './jobs.js';
import type { EvidenceService } from './evidence.js';
import type { KnowledgeGraph } from './graph.js';
import type { CommentService } from './comments.js';
import type { CompetitorService } from './audience.js';
import type { MediaService } from './media.js';
import type { Crew } from './crew.js';
import type { FeedbackService } from './feedback.js';
import type { HistoryService } from './history.js';
import type { ReferenceService } from './references.js';
import type { PromptVariantService } from './promptVariants.js';
import { settleFor } from '../services/spend.js';
import { HIGGSFIELD_CLI_KEY, MediaGenerator, clipLen, closestAspect, presetOf, type MediaAdapter, type MediaKind, type MediaRequest } from '../media/generation.js';
import { higgsfieldCli, type HfVideoSource } from '../media/higgsfieldCli.js';
import { assemble, frameOf, resizeTo, type AssemblyInput } from '../media/assembly.js';
import { DEFAULT_CUT_SEC, type CraftOptions } from '../media/craftEdit.js';
import { visionCheck } from '../media/vision.js';
import { newId, nowIso, safeJson } from '../util/ids.js';
import { neutralize, screen } from '../security/untrusted.js';
import { OvelleError, isAbort } from '../errors.js';
import { normKey, overlap, tokens } from './text.js';
import { policyCheck } from './claims.js';
import { isUgc, ugcMediaSuffix, ugcPolicy } from './ugc.js';
import { retentionReview } from './skills/retention.js';
import { lookBible, lookPrompt, lookShot, VIDEO_NEGATIVES } from './skills/lookBible.js';
import { themeMediaSuffix, themePolicy } from './themes.js';
import { SemanticIndex } from './semantic.js';
import { type CraftCtx, type Pack, type RoughConcept, type ScriptDraft, combined, compareScripts, critiqueDraft, developShortlist, judgeConcepts, keepsIdea, partialEdit, refineIdea, ruleCheck, scoreConcepts, shortlist, wideIdeas, writeScriptDraft, words, WORDS_PER_SEC as WPS } from './studio-craft.js';
/** The provider used for each kind when its key is set (mirrors the adapter order); a fallback is called out before a project starts. */
const PREFERRED: Partial<Record<MediaKind, string>> = { image: 'openai-image', video: 'higgsfield-cli', audio: 'elevenlabs-tts' };
/** Allowed project status changes. Anything else is refused (stale workers, replays, races). */
const PLANNING: ProjectStatus[] = ['queued', 'gathering', 'ideating', 'scripting', 'critiquing'];
const MOVES: Record<ProjectStatus, ProjectStatus[]> = {
  queued: [...PLANNING, 'awaiting_approval', 'paused_budget', 'failed', 'cancelled'],
  gathering: [...PLANNING, 'awaiting_approval', 'paused_budget', 'failed', 'cancelled'],
  ideating: [...PLANNING, 'awaiting_approval', 'paused_budget', 'failed', 'cancelled'],
  scripting: [...PLANNING, 'awaiting_approval', 'paused_budget', 'failed', 'cancelled'],
  critiquing: [...PLANNING, 'awaiting_approval', 'paused_budget', 'failed', 'cancelled'],
  awaiting_approval: ['producing', 'scripting', 'rejected', 'cancelled', 'failed', 'completed'], // completed: a re-make of parts was declined
  producing: ['qa', 'completed', 'awaiting_approval', 'paused_budget', 'paused_confirm', 'failed', 'cancelled'],
  qa: ['completed', 'failed', 'cancelled'],
  paused_budget: ['producing', 'scripting', 'cancelled', 'failed'],
  paused_confirm: ['producing', 'cancelled', 'failed'],
  completed: ['awaiting_approval'], // an edit or a retry of failed parts asks again before anything is re-made
  failed: ['queued', 'producing'], // Retry
  rejected: [], cancelled: [],
};
export const canMove = (from: ProjectStatus, to: ProjectStatus) => from === to || (MOVES[from] ?? []).includes(to);
/** Plain words for every status, used in messages the owner reads. */
export const STATUS_WORDS: Record<ProjectStatus, string> = {
  queued: 'waiting to start', gathering: 'collecting evidence', ideating: 'coming up with ideas', scripting: 'writing the script', critiquing: 'reviewing the script',
  awaiting_approval: 'waiting for your approval', producing: 'making the media', qa: 'checking quality', completed: 'finished', failed: 'stopped with a problem',
  cancelled: 'cancelled', rejected: 'rejected', paused_budget: 'paused at the budget limit', paused_confirm: 'waiting for your OK',
};
/** "a; a; a; b" → "3 × a; b" so the approval stays readable. */
const groupLines = (xs: string[]) => { const out: { t: string; n: number }[] = []; for (const t of xs) { const l = out.find((o) => o.t === t); if (l) l.n++; else out.push({ t, n: 1 }); } return out.map((o) => (o.n > 1 ? `${o.n} × ${o.t}` : o.t)); };

/**
 * What a paid call is expected to cost. A provider that gives no estimate is priced cautiously (never as free),
 * so project caps and the monthly limit still hold for it.
 */
export function estimateUsd(a: MediaAdapter, req: MediaRequest): number {
  const v = a.estUsd?.(req);
  if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return v;
  return a.kind === 'video' ? 0.5 * Math.max(5, req.durationSec ?? 8) : a.kind === 'image' ? 0.25 : 0.1;
}
/** Subscription credits a call is expected to use, for a provider billed in credits (null: not billed in credits, or not known yet). */
export function estimateCredits(a: MediaAdapter, req: MediaRequest, hf?: HfVideoSource): number | null {
  if (a.unit !== 'credits') return null;
  const v = a.estCredits?.(req, hf); return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
}
const creditSum = (xs: PlanSlot[]) => { const c = xs.filter((x) => x.source === 'generate' && x.adapter?.unit === 'credits'); if (!c.length) return null; return c.some((x) => x.estCredits == null) ? null : +c.reduce((a, x) => a + (x.estCredits ?? 0), 0).toFixed(2); };
/** Steps that set up the Higgsfield CLI on the owner's computer (there is no key to paste). */
export const MAX_ITERATIONS = 3;
/** Times a project waits out an all-models rate limit and resumes by itself before it is marked failed. */
export const MAX_AUTO_RESUMES = 5;
const STEP_LABELS: [RegExp, string][] = [[/^research\./, 'Research (Noah)'], [/^studio\.ideation\.refine/, 'Your idea, sharpened (Mira)'], [/^studio\.ideation/, 'Ideas (Mira)'], [/^studio\.judge\.scripts/, 'Comparing scripts (Ava)'], [/^studio\.judge/, 'Judging ideas (Ava)'], [/^studio\.hooks/, 'Opening lines (Mira)'],
  [/^studio\.scripting/, 'Script (Mira)'], [/^studio\.critique/, 'Critique (Ava)'], [/^studio\.vision/, 'Vision check (Ava)'], [/^studio\.edit/, 'Your edits (Mira)'], [/^comments\./, 'Comment analysis (Noah)']];
const stepLabel = (purpose: string) => STEP_LABELS.find(([re]) => re.test(purpose))?.[1] ?? purpose.replace(/[._]/g, ' ');
/** Comfortable voice-over pace used for timing checks (words per second). */
export const WORDS_PER_SEC = WPS;
/** Rough concepts generated in the wide pass when the request does not say. */
export const WIDE_DEFAULT = 20;

export interface StudioDeps {
  db: DB; bus: EventBus; jobs: JobQueue; gateway: ModelGateway; approvals: ApprovalService; brands: BrandService; settings: SettingsService; workflows: WorkflowStore;
  evidence: EvidenceService; graph: KnowledgeGraph; comments: CommentService; competitors: CompetitorService; media: MediaService; crew: Crew; generator: MediaGenerator; dataDir: string; hasModel: () => boolean;
  feedback: FeedbackService; history: HistoryService; references: ReferenceService; prompts: PromptVariantService; spend: SpendService;
  /** Brief research for the "Research it for me" mode (a quick, cited research run inside the project's job). */
  research?: { briefScan(brandId: string, focus: string, objective: string, ctx: { signal: AbortSignal; heartbeat(): void; workflowId?: string }): Promise<{ runId: string; status: string; stages: { key: string; title: string; status: string; reason: string | null }[]; facts: number; sources: number }>; lastCompletedAt(brandId: string): string | null; activeRun(brandId: string): boolean };
  /** Reports suspected prompt injection found in evidence or model output (security log + trace). */
  /** The Higgsfield video source for this user: the local connector, or the hosted per-user sign-in. */
  hf?: () => HfVideoSource;
  security?: { record: (kind: string, severity: 'info' | 'warn' | 'high', detail: Record<string, unknown>, ctx?: { workflowId?: string | null; agentId?: string | null }) => unknown };
  /** The growth loop: watch-time lessons, pacing of reference videos, the owner's true stories and live trends (all optional). */
  growth?: {
    retentionBlock?: (brandId: string) => string; patternsBlock?: (brandId: string) => string; targetCutSec?: (brandId: string) => number | null;
    stories?: (brandId: string) => { id: string; question: string; answer: string }[]; markStoriesUsed?: (ids: string[]) => void;
    liveTrends?: (brandId: string) => { key: string; label: string; kind: string; source: string; url: string | null; status: string; firstSeen: string; ageDays: number; why: string }[];
  };
}
interface PlanCheckpoint { pack?: Pack; researched?: boolean; ideated?: boolean; scripted?: boolean; done?: boolean }
export interface PlanSlot {
  kind: MediaKind; slot: string; deliverable: string; source: 'generate' | 'brand' | 'assemble' | 'resize'; adapter: MediaAdapter | null; missing: { envKey: string; label: string }[]; reason: string; estUsd: number;
  brandAsset?: { id: string; filename: string; path: string; mime: string }; preset?: string; beat?: number;
  /** One shot per beat: the beats this clip covers and its own length in seconds. */ beats?: number[]; sec?: number;
  /** Subscription credits for a provider billed in credits (Higgsfield); null when not known yet. */ estCredits?: number | null;
}
/**
 * One shot per script beat, at most `maxShots`: the shortest neighbouring beats are joined first. Each shot is generated at its beat's
 * length within the provider's limits (a 2 s beat is made as a 4 s clip and trimmed), so every cut lands on a change in the script.
 */
export function shotGroups(beats: { t0: number; t1: number }[], minD: number, maxD: number, maxShots = 8): { beats: number[]; sec: number }[] {
  const g = beats.map((b, i) => ({ beats: [i], len: Math.max(0.5, b.t1 - b.t0) }));
  while (g.length > maxShots) { let k = 0, best = Infinity; for (let i = 0; i < g.length - 1; i++) { const l = g[i].len + g[i + 1].len; if (l < best) { best = l; k = i; } } g.splice(k, 2, { beats: [...g[k].beats, ...g[k + 1].beats], len: best }); }
  return g.map((x) => ({ beats: x.beats, sec: Math.max(minD, Math.min(maxD, Math.ceil(x.len - 0.05))) }));
}
const LIVE_SLOT = /^(clip|scene)-\d+$/;

/**
 * Creative studio: brief → evidence pack → ~20 rough concepts (cheap) → rubric judge → top 3 developed with 10 hooks each → script
 * timed to the duration → critique (≤ 3 rounds, each with a recorded reason) → owner approval → production (own assets first, paid
 * generation with reference images, vision QA that re-generates only failed slots, local assembly, per-placement resizes) → report.
 * Every step runs in durable jobs; budget caps pause and ask; nothing paid is generated before the owner approves the exact script.
 */
export class CreativeStudio {
  private hfSrc(): HfVideoSource { return this.d.hf?.() ?? higgsfieldCli; }
  constructor(private d: StudioDeps) {
    d.approvals.onResolved((a) => this.onApproval(a));
    d.jobs.register('studio.plan', (p, ctx) => this.plan(p, ctx));
    d.jobs.register('studio.produce', (p, ctx) => this.produce(p, ctx));
  }

  /* ───────── persistence ───────── */
  private set(id: string, patch: Record<string, unknown>) {
    const keys = Object.keys(patch); if (!keys.length) return;
    if (typeof patch.status === 'string') {
      const cur = (this.d.db.prepare('SELECT status FROM creative_projects WHERE id=?').get(id) as { status: ProjectStatus } | undefined)?.status;
      // A stale worker, a replayed approval or a double click must never move a project somewhere it cannot go (e.g. cancelled → producing).
      if (cur && cur !== patch.status && !canMove(cur, patch.status as ProjectStatus)) throw new OvelleError('bad_request', `This project is ${STATUS_WORDS[cur] ?? cur} and can't move to “${STATUS_WORDS[patch.status as ProjectStatus] ?? patch.status}”`, { detail: 'invalid_transition' });
    }
    this.d.db.prepare(`UPDATE creative_projects SET ${keys.map((k) => `${k}=?`).join(', ')}, updated_at=? WHERE id=?`).run(...keys.map((k) => { const v = patch[k]; return v !== null && typeof v === 'object' ? JSON.stringify(v) : v; }), nowIso(), id);
    const r = this.d.db.prepare('SELECT brand_id FROM creative_projects WHERE id=?').get(id) as { brand_id: string } | undefined;
    this.d.bus.emit({ type: 'studio.updated', payload: { projectId: id, brandId: r?.brand_id, ...('status' in patch ? { status: patch.status } : {}), ...('stage' in patch ? { stage: patch.stage } : {}) } });
  }
  /** Merge into the project's research / idea / tournament record. */
  private setCraft(id: string, patch: Partial<ProjectCraft>) {
    const r = this.row(id); if (!r) return; const req = safeJson<CreativeRequest>(r.request, {} as CreativeRequest);
    const cur = safeJson<ProjectCraft | null>(r.craft, null) ?? { mode: req.mode ?? 'research' };
    this.d.db.prepare('UPDATE creative_projects SET craft=?, updated_at=? WHERE id=?').run(JSON.stringify({ ...cur, ...patch }), nowIso(), id);
    this.d.bus.emit({ type: 'studio.updated', payload: { projectId: id, brandId: r.brand_id } });
  }
  private row(id: string) { return this.d.db.prepare('SELECT * FROM creative_projects WHERE id=?').get(id) as Record<string, any> | undefined; }
  private cdto(r: Record<string, any>): ConceptDto2 { return { id: r.id, projectId: r.project_id, title: r.title, angle: r.angle, hook: r.hook, archetype: r.archetype, tone: r.tone, visual: r.visual, evidence: safeJson(r.evidence, []), score: safeJson(r.score, { total: 0, lines: [], note: '' }), novelty: safeJson(r.novelty, { closest: null, similarity: 0 }), status: r.status, rejectReason: r.reject_reason, createdAt: r.created_at, stage: r.stage ?? 'developed', judge: safeJson(r.judge, null), hooks: safeJson(r.hooks, []), device: r.device ?? null, twist: r.twist ?? null }; }
  private sdto(r: Record<string, any>): ScriptDto { return { id: r.id, projectId: r.project_id, conceptId: r.concept_id, iteration: r.iteration, durationSec: r.duration_sec, beats: safeJson(r.beats, []), caption: r.caption, hashtags: safeJson(r.hashtags, []), cta: r.cta, wordCount: r.word_count, estSpeechSec: r.est_speech_sec, imagePrompt: r.image_prompt, createdAt: r.created_at, origin: r.origin ?? 'critique' }; }
  private adto(r: Record<string, any>): AssetDto { return { id: r.id, kind: r.kind, status: r.status, provider: r.provider, model: r.model, width: r.width, height: r.height, durationSec: r.duration_sec, url: r.status === 'ready' ? `/api/studio/${r.brand_id}/assets/${r.id}/file` : null, error: r.error, qa: safeJson(r.qa, null), meta: { ...safeJson(r.meta, {}), slot: r.slot }, createdAt: r.created_at, attempts: r.attempts ?? 0, vision: safeJson(r.vision, null) }; }

  get(brandId: string, id: string): CreativeProjectDto {
    const r = this.row(id); if (!r || r.brand_id !== brandId) throw new OvelleError('missing_input', 'Project not found');
    const rank = (c: ConceptDto2) => (c.status === 'selected' ? 3 : c.status === 'shortlisted' ? 2 : c.status === 'candidate' ? 1 : 0);
    const concepts = (this.d.db.prepare('SELECT * FROM creative_concepts WHERE project_id=? ORDER BY created_at').all(id) as Record<string, any>[]).map((x) => this.cdto(x)).sort((a, b) => rank(b) - rank(a) || b.score.total - a.score.total);
    const req0 = safeJson(r.request, {} as CreativeRequest); const byId = new Map(concepts.map((c) => [c.id, c]));
    // The attention checklist is derived from the script on every read, so it can never disagree with the script shown.
    const scripts = (this.d.db.prepare('SELECT * FROM creative_scripts WHERE project_id=? ORDER BY iteration').all(id) as Record<string, any>[]).map((x) => this.sdto(x)).map((s) => ({ ...s, review: retentionReview(s, req0, byId.get(s.conceptId) ?? null) }));
    const assets = (this.d.db.prepare('SELECT * FROM creative_assets WHERE project_id=? ORDER BY created_at, slot').all(id) as Record<string, any>[]).map((x) => this.adto(x));
    return { id: r.id, brandId: r.brand_id, title: r.title, request: req0, status: r.status, stage: r.stage, error: r.error, approvalId: r.approval_id, jobId: r.job_id, workflowId: r.workflow_id,
      iterations: safeJson(r.iterations, []), concepts, scripts, script: scripts.find((s) => s.id === r.current_script_id) ?? scripts.at(-1) ?? null, assets, report: safeJson(r.report, null), evidencePack: safeJson(r.evidence_pack, null), createdAt: r.created_at, updatedAt: r.updated_at,
      budgetUsd: r.budget_usd ?? null, spentUsd: this.d.spend.projectSpend(id).total, claims: safeJson<ClaimFinding[]>(r.claims, []), policy: safeJson<PolicyFinding[]>(r.policy, []), planItemId: r.plan_item_id ?? null, craft: safeJson<ProjectCraft | null>(r.craft, null) };
  }
  list(brandId: string, limit = 50): CreativeProjectDto[] { return (this.d.db.prepare('SELECT id FROM creative_projects WHERE brand_id=? ORDER BY created_at DESC LIMIT ?').all(brandId, limit) as { id: string }[]).map((r) => this.get(brandId, r.id)); }

  /* ───────── commands ───────── */
  create(brandId: string, input: unknown, opts: { planItemId?: string } = {}): CreativeProjectDto {
    const req = creativeRequestSchema.parse(input); delete req.creditFit; // set by Ovelle at approval, never by the client
    const brand = this.d.brands.requireActive(brandId);
    const preset = presetOf(req.preset);
    if (!preset) throw new OvelleError('bad_request', `Unknown format preset "${req.preset}"`);
    if (preset.platform !== req.platform) throw new OvelleError('bad_request', `Preset ${req.preset} is for ${preset.platform}, not ${req.platform}`);
    for (const x of req.extraPresets ?? []) if (!presetOf(x)) throw new OvelleError('bad_request', `Unknown extra placement "${x}"`);
    if ((req.deliverables.includes('video') || req.deliverables.includes('voiceover')) && !req.durationSec) throw new OvelleError('missing_input', 'Video and voice-over need a duration in seconds');
    if (req.idempotencyKey) { const ex = this.d.db.prepare('SELECT id FROM creative_projects WHERE idempotency_key=? AND brand_id=?').get(`${brandId}:${req.idempotencyKey}`, brandId) as { id: string } | undefined; if (ex) return this.get(brandId, ex.id); }
    for (const aid of [...(req.referenceAssetIds ?? []), ...(req.musicAssetId ? [req.musicAssetId] : [])]) this.d.media.asset(brandId, aid); // must belong to this brand
    this.productPhotos(brandId, req, true);
    if (!this.d.hasModel()) throw new OvelleError('no_model', 'The studio needs an AI model for ideas, scripts and critique. Add one in Settings → Providers.');
    const pf = this.preflight(brandId, req);
    if (!pf.ok) { const miss = pf.checks.filter((c) => c.status === 'missing'); throw new OvelleError('missing_input', `This project can't start yet. ${miss.map((c) => `${c.label}: ${c.detail}`).join(' ')}`, { detail: 'preflight' }); }
    const id = newId('proj'); const title = shortTitle(req.brief);
    const budget = req.budgetUsd ?? this.d.settings.get().defaultProjectBudgetUsd ?? null;
    // Project row and its first job are written together: a project can never exist without the job that runs it.
    const wf = this.d.db.transaction(() => {
      const w = this.d.workflows.create(`Studio: ${title}`, null, 'intel', 'running', brandId);
      this.d.db.prepare('INSERT INTO creative_projects (id,brand_id,title,request,status,stage,workflow_id,idempotency_key,budget_usd,plan_item_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
        .run(id, brandId, title, JSON.stringify(req), 'queued', 'brief', w.id, req.idempotencyKey ? `${brandId}:${req.idempotencyKey}` : null, budget, opts.planItemId ?? null, nowIso(), nowIso());
      const job = this.d.jobs.enqueue({ kind: 'studio.plan', brandId, payload: { projectId: id }, idempotencyKey: `studio:${id}:plan`, maxAttempts: 2, timeoutMs: 20 * 60_000 });
      this.d.db.prepare('UPDATE creative_projects SET job_id=? WHERE id=?').run(job.id, id);
      return w;
    })();
    this.d.crew.work('mira', wf.id, 'thinking', `New brief from you · ${brand.name}`);
    return this.get(brandId, id);
  }
  /**
   * Everything a project needs before it may start, checked BEFORE any model call or spend: a text model for the creative work,
   * a configured provider for every deliverable (images, video, voice-over), FFmpeg for joining clips and exact sizes, plus
   * warnings (budget, music rights). Each missing provider lists the keys that would fix it, so the owner can add one right away.
   * Uses the same provider selection as production, so the check and the real run cannot disagree.
   */
  preflight(brandId: string, input: unknown): PreflightDto {
    const req = creativeRequestSchema.parse(input); this.d.brands.require(brandId);
    const preset = presetOf(req.preset); const defaults = this.d.settings.get().jobModelDefaults ?? {}; const checks: PreflightCheck[] = [];
    const keyInfo = (envKey: string, label: string): PreflightKey => { const e = ENV_CATALOG.find((x) => x.name === envKey); return { envKey, label: e?.label ?? label, keyUrl: e?.keyUrl ?? null, help: e?.help ?? null }; };
    // Higgsfield runs through its CLI on this computer: there is no key to paste, so it gets setup steps and a Check again button instead.
    const src = this.hfSrc(); const hf = src.status; const hfHosted = hf.state === 'hosted' || src.hosted();
    const hfNote = () => hfHosted ? hf.detail || 'Higgsfield through your subscription works in the Ovelle app on your own computer, not on the shared hosted server.' : hf.state === 'ready' ? hf.detail : /Connect Higgsfield/.test(hf.detail) ? hf.detail : `${hf.detail ? `${hf.detail.replace(/\.?$/, '.')} ` : ''}To use your Higgsfield subscription, press Connect Higgsfield.`;
    const hfFix = (c: PreflightCheck): PreflightCheck => { const keys = (c.keys ?? []).filter((k) => k.envKey !== HIGGSFIELD_CLI_KEY); const had = (c.keys ?? []).length !== keys.length; return had ? { ...c, keys, ...(hfHosted ? {} : { action: 'higgsfield-check' as const }), detail: `${c.detail} ${hfNote()}`.trim() } : c; };
    checks.push(this.d.hasModel() ? { id: 'text', label: 'AI model (ideas, scripts, critique)', status: 'ok', detail: 'Configured.' } : { id: 'text', label: 'AI model (ideas, scripts, critique)', status: 'missing', detail: 'No text model is configured. Add one in Settings → Providers.' });
    if (!preset) return { ok: false, checks: [...checks, { id: 'preset', label: 'Placement', status: 'missing', detail: `Unknown placement "${req.preset}".` }], estUsd: 0 };
    const need: { kind: MediaKind; label: string; why: string }[] = [];
    if (req.deliverables.some((d) => d === 'image' || d === 'carousel')) need.push({ kind: 'image', label: 'Image generation', why: req.deliverables.includes('carousel') ? 'the carousel slides' : 'the image' });
    if (req.deliverables.includes('video')) need.push({ kind: 'video', label: 'Video generation', why: 'the video clips' });
    if (req.deliverables.includes('voiceover')) need.push({ kind: 'audio', label: 'Voice-over (text to speech)', why: 'the voice-over' });
    else if (req.deliverables.includes('video')) checks.push({ id: 'voice', label: 'No voice-over selected', status: 'warn', detail: 'The script’s spoken lines will only appear as captions. Tick Voice-over to have them read aloud (ElevenLabs when its key is set).' });
    for (const n of need) {
      if ((n.kind === 'video' || n.kind === 'audio') && !req.durationSec) { checks.push({ id: n.kind, label: n.label, status: 'missing', detail: 'Set a duration in seconds.' }); continue; }
      const sel = this.d.generator.select({ kind: n.kind, prompt: '', width: preset.width, height: preset.height, durationSec: req.durationSec ?? undefined }, req.providerPrefs?.[n.kind as 'image' | 'video' | 'audio'] ?? defaults[n.kind] ?? null);
      if (sel.adapter) {
        checks.push({ id: n.kind, label: n.label, status: 'ok', provider: sel.adapter.label, envKey: sel.adapter.envKey, detail: `Will use ${sel.adapter.label}. ${sel.adapter.estCostUsd}` });
        if (req.ugc && n.kind !== 'audio' && !sel.adapter.capabilities.references) checks.push({ id: `${n.kind}-product`, label: `${n.label}: cannot see your product photos`, status: 'warn', detail: `${sel.adapter.label} does not take reference images, so the product it draws may not look like yours. A provider that does (Veo or Seedance for video, OpenAI for images) keeps it faithful.` });
        // A fallback was picked only because the preferred provider has no key: say so before anything is spent, with a field for that key.
        const pref = PREFERRED[n.kind]; const info = pref ? this.d.generator.providers().find((x) => x.id === pref) : null;
        if (info && info.enabled && !info.configured && sel.adapter.id !== pref && !defaults[n.kind]) checks.push(info.envKey === HIGGSFIELD_CLI_KEY
          ? (hfHosted ? { id: `${n.kind}-preferred`, label: `${n.label}: ${info.label} not available here`, status: 'warn', detail: `This uses ${sel.adapter.label} (${sel.adapter.estCostUsd}). ${hfNote()}` }
            : { id: `${n.kind}-preferred`, label: `${n.label}: ${info.label} not set up`, status: 'warn', detail: `This uses ${sel.adapter.label} (${sel.adapter.estCostUsd}). To use your Higgsfield subscription credits instead, press Connect Higgsfield. ${hfNote()}`, action: 'higgsfield-check' })
          : { id: `${n.kind}-preferred`, label: `${n.label}: ${info.label} not set up`, status: 'warn', detail: `Without a ${info.label.split(' (')[0]} key this uses ${sel.adapter.label} (${sel.adapter.estCostUsd}). Add the key below to use ${info.label} instead.`, keys: [keyInfo(info.envKey, info.label)] });
        continue;
      }
      const keys = sel.missing.map((m) => keyInfo(m.envKey, m.label));
      // A UGC project can still make its video without a video provider: from the owner's product photos, free and local.
      if (n.kind === 'video' && req.ugc && this.d.media.ffmpeg && this.productPhotos(brandId, req).length) { checks.push(hfFix({ id: 'video', label: 'Video from your product photos', status: 'warn', detail: `No video provider is set up, so the video is made from your product photos with slow zooms, voice-over and captions (free). Add ${keys.length > 1 ? 'one of these keys' : 'this key'} for AI footage of the product in use.`, keys })); continue; }
      checks.push(hfFix({ id: n.kind, label: n.label, status: 'missing', detail: keys.length ? `No provider is set up for ${n.why}. Add ${keys.length > 1 ? 'one of these' : 'this'}: ${keys.map((k) => k.label).join(' or ')}.` : `No enabled provider supports ${n.why} at ${req.durationSec ?? '?'}s.`, keys }));
    }
    if (req.deliverables.includes('video') && !this.d.media.ffmpeg) checks.push({ id: 'ffmpeg', label: 'FFmpeg (joins clips, adds voice-over and captions)', status: 'missing', detail: 'FFmpeg is not installed on this computer. Install it (macOS: brew install ffmpeg), then restart Ovelle.' });
    else if (!this.d.media.ffmpeg && need.length) checks.push({ id: 'ffmpeg', label: 'FFmpeg (exact placement sizes)', status: 'warn', detail: "FFmpeg is not installed, so generated media keeps the provider's size instead of being cropped to the exact placement. Install it (macOS: brew install ffmpeg)." });
    if (req.deliverables.includes('video') && !req.ugc && !(req.referenceAssetIds?.length) && req.useBrandAssets !== false && !this.confirmedProductPhotos(brandId, 1).length) {
      const n = this.unconfirmedSitePhotos(brandId);
      checks.push({ id: 'product_photos', label: 'Product photos', status: 'warn', detail: n ? `${n} photo${n > 1 ? 's' : ''} of your product ${n > 1 ? 'were' : 'was'} found on your website. Confirm ${n > 1 ? 'they show' : 'it shows'} your product (Product photos in the brief) so the video copies your real label instead of inventing one.` : 'No product photo yet, so the video cannot copy your real label. Add photos of your product (Product photos in the brief); research also looks for them on your website.' });
    }
    if (req.ugc) { try { this.productPhotos(brandId, req, true); const small = this.smallPhotos(brandId, req); checks.push({ id: 'product', label: 'Product photos', status: small.length ? 'warn' : 'ok', detail: `${req.ugc.productAssetIds.length} photo(s) of ${req.ugc.productName}, sent to the provider as references.${small.length ? ` ${small.join(', ')} ${small.length > 1 ? 'are' : 'is'} under ${MIN_PRODUCT_SIDE}px on the short side and may look soft in the video; a sharper photo gives better results.` : ''}` }); } catch (e) { checks.push({ id: 'product', label: 'Product photos', status: 'missing', detail: (e as Error).message }); } }
    if (req.musicAssetId) { try { const a = this.d.media.asset(brandId, req.musicAssetId); if (!a.rightsConfirmed) checks.push({ id: 'music', label: 'Music', status: 'warn', detail: `“${a.filename}” is not marked as rights-confirmed, so it will not be used.` }); } catch { checks.push({ id: 'music', label: 'Music', status: 'warn', detail: 'The chosen music file was not found.' }); } }
    const plan = this.productionPlan(req, brandId, null);
    const estUsd = +plan.reduce((a, x) => a + (x.source === 'generate' && x.adapter ? x.estUsd : 0), 0).toFixed(2);
    const cap = req.budgetUsd ?? this.d.settings.get().defaultProjectBudgetUsd ?? null;
    if (cap != null && estUsd > cap) checks.push({ id: 'budget', label: 'Budget', status: 'warn', detail: `Media is estimated at ≈ $${estUsd.toFixed(2)}, above this project's $${cap.toFixed(2)} cap. It will pause at the cap and ask you before spending more.` });
    // Subscription credits (Higgsfield): the estimate comes from Higgsfield's own cost check; Start is blocked when the balance is too low.
    const usesCredits = plan.some((x) => x.source === 'generate' && x.adapter?.unit === 'credits'); const estCredits = usesCredits ? creditSum(plan) : null; const credits = usesCredits ? hf.credits : null;
    if (usesCredits) {
      const clips = plan.filter((x) => x.source === 'generate' && x.adapter?.unit === 'credits').length;
      if (estCredits == null) checks.push({ id: 'credits', label: 'Higgsfield credits', status: 'warn', detail: `Higgsfield has not told us the credit cost yet (${clips} clip${clips > 1 ? 's' : ''}). Each clip's cost is checked with Higgsfield before it starts${req.creditCap ? ', and nothing starts beyond your credit cap' : ''}.${credits != null ? ` You have ${Math.floor(credits)} credits.` : ''}`, action: 'higgsfield-check' });
      else if (credits != null && estCredits > credits) checks.push({ id: 'credits', label: 'Not enough Higgsfield credits', status: 'missing', detail: `This video needs about ${Math.ceil(estCredits)} credits (${clips} clip${clips > 1 ? 's' : ''}) and your Higgsfield account has ${Math.floor(credits)}. Top up at higgsfield.ai or make a shorter video, then press Check again.`, action: 'higgsfield-check' });
      else checks.push({ id: 'credits', label: 'Higgsfield credits', status: req.creditCap != null && estCredits > req.creditCap ? 'warn' : 'ok', detail: `≈ ${Math.ceil(estCredits)} credits for ${clips} clip${clips > 1 ? 's' : ''}${credits != null ? ` (you have ${Math.floor(credits)})` : ''}. Paid from your Higgsfield subscription, not API billing.${req.creditCap != null && estCredits > req.creditCap ? ` That is above your cap of ${req.creditCap} credits, so it will pause at the cap and ask you first.` : ''}` });
    }
    return { ok: !checks.some((c) => c.status === 'missing'), checks, estUsd, estCredits, credits };
  }
  /** Re-run a failed project. Evidence is gathered again; a concept already chosen is kept, so only the failed steps re-run. */
  /** Preflight plus a live, free check that each chosen provider's key is accepted (a rejected key blocks Start with a plain fix). */
  async preflightLive(brandId: string, input: unknown): Promise<PreflightDto> {
    await this.hfSrc().refresh(60_000).catch(() => undefined); // sign-in and credits, read from the CLI (free)
    if (this.hfSrc().status.state === 'ready') await Promise.race([this.hfSrc().warmCosts(), new Promise((r) => setTimeout(r, 20_000))]).catch(() => undefined);
    const pf = this.preflight(brandId, input);
    for (const c of pf.checks) {
      if (c.status !== 'ok' || !c.envKey || c.envKey === HIGGSFIELD_CLI_KEY) continue;
      const v = await this.d.generator.verifyKey(c.envKey);
      if (v.status === 'bad') {
        const e = ENV_CATALOG.find((x) => x.name === c.envKey);
        Object.assign(c, { status: 'missing', detail: `${c.provider} rejected the saved ${e?.label ?? c.envKey} (${v.detail}). Paste a working key below — nothing has been spent.`, keys: [{ envKey: c.envKey, label: e?.label ?? c.envKey, keyUrl: e?.keyUrl ?? null, help: e?.help ?? null }] });
      }
    }
    pf.ok = !pf.checks.some((c) => c.status === 'missing');
    return pf;
  }
  retry(brandId: string, id: string): CreativeProjectDto {
    const p = this.get(brandId, id);
    if (p.status !== 'failed') throw new OvelleError('bad_request', 'Only a failed project can be retried');
    if (!this.d.hasModel()) throw new OvelleError('no_model', 'The studio needs an AI model for ideas, scripts and critique. Add one in Settings → Providers.');
    const r = this.row(id)!; const appr = r.approval_id ? this.d.approvals.get(r.approval_id) : null;
    const inProduction = appr?.status === 'approved' && (appr.proposedAction as { scriptId?: string }).scriptId === r.current_script_id;
    if (p.workflowId) this.d.workflows.setStatus(p.workflowId, 'running', { error: null, completed: false });
    if (inProduction) {
      // It stopped while making media: carry on under the same approval. Finished parts are skipped; caps still apply.
      this.set(id, { status: 'producing', stage: 'retry', error: null, completed_at: null });
      const job = this.d.jobs.enqueue({ kind: 'studio.produce', brandId, payload: { projectId: id, resume: true }, idempotencyKey: `studio:${id}:retry-produce:${newId('r')}`, maxAttempts: 2, timeoutMs: 45 * 60_000 });
      this.set(id, { job_id: job.id }); this.d.crew.work('leo', p.workflowId, 'working', `Retrying production of “${p.title}”`);
      return this.get(brandId, id);
    }
    this.set(id, { status: 'queued', stage: 'retry', error: null, completed_at: null });
    const job = this.d.jobs.enqueue({ kind: 'studio.plan', brandId, payload: { projectId: id, retry: true }, idempotencyKey: `studio:${id}:retry:${newId('r')}`, maxAttempts: 2, timeoutMs: 20 * 60_000 });
    this.set(id, { job_id: job.id });
    this.d.crew.work('mira', p.workflowId, 'thinking', `Retrying “${p.title}”`);
    return this.get(brandId, id);
  }
  /**
   * A finished project with parts that failed or were skipped: re-make only those parts (and whatever is built from them, like the
   * assembled video), optionally with another provider. Always asks for approval first because it costs money again.
   */
  retryParts(brandId: string, id: string, o: { providers?: Partial<Record<'image' | 'video' | 'audio', string>> } = {}): CreativeProjectDto {
    const p = this.get(brandId, id);
    if (p.status !== 'completed') throw new OvelleError('bad_request', `Only a finished project can retry parts (this one is ${STATUS_WORDS[p.status] ?? p.status})`);
    const bad = p.assets.filter((a) => ['failed', 'missing_key', 'skipped'].includes(a.status));
    if (!bad.length) throw new OvelleError('bad_request', 'Nothing to retry — every part finished');
    const req: CreativeRequest = { ...p.request };
    for (const [kind, pid] of Object.entries(o.providers ?? {})) {
      if (!pid) continue;
      const ad = this.d.generator.adapters.find((x) => x.id === pid && x.kind === kind);
      if (!ad) throw new OvelleError('bad_request', `“${pid}” can't make ${kind}`);
      if (!ad.enabled) throw new OvelleError('bad_request', `${ad.label} is turned off in Settings → Providers`);
      req.providerPrefs = { ...req.providerPrefs, [kind]: pid };
    }
    if (o.providers) this.d.db.prepare('UPDATE creative_projects SET request=?, updated_at=? WHERE id=?').run(JSON.stringify(req), nowIso(), id);
    const slots = bad.map((a) => String(a.meta.slot)); const brand = this.d.brands.require(brandId);
    const after = this.productionPlan(req, brandId, p.script).filter((x) => x.source === 'assemble' || x.source === 'resize').map((x) => x.slot)
      .filter((s) => slots.includes(s) || (s === 'video' && slots.some((x) => LIVE_SLOT.test(x) || x === 'voiceover')) || slots.some((x) => s.startsWith(`${x}@`)) || (s.startsWith('video@') && slots.some((x) => LIVE_SLOT.test(x))));
    const why = bad.map((a) => `${a.meta.slot}: ${a.error ?? a.status}`.slice(0, 160)).join('; ');
    this.requestApproval(id, brand, req, { restage: [...new Set([...slots, ...after])], note: `Retry the ${bad.length} part${bad.length === 1 ? '' : 's'} that didn't finish (${why}). Finished parts are kept and not paid for again.` });
    return this.get(brandId, id);
  }
  /**
   * Rebuild the finished video from the clips and voice-over already made (after an assembly fix: captions, loudness, timing).
   * Only FFmpeg runs: nothing is generated or charged. It still goes through an approval, like every production step.
   */
  reassemble(brandId: string, id: string): CreativeProjectDto {
    const p = this.get(brandId, id);
    if (p.status !== 'completed') throw new OvelleError('bad_request', `Only a finished project can be rebuilt (this one is ${STATUS_WORDS[p.status] ?? p.status})`);
    const plan = this.productionPlan(p.request, brandId, p.script); const slots = plan.filter((x) => x.source === 'assemble' || x.source === 'resize').map((x) => x.slot);
    if (!slots.length) throw new OvelleError('bad_request', 'This project has no assembled video to rebuild');
    const inputs = plan.filter((x) => x.source !== 'assemble' && x.source !== 'resize').map((x) => x.slot);
    const notReady = p.assets.filter((a) => inputs.includes(String(a.meta.slot)) && a.status !== 'ready');
    if (notReady.length) throw new OvelleError('bad_request', `Some parts are not ready (${notReady.map((a) => a.meta.slot).join(', ')}): use Retry failed parts first`);
    this.requestApproval(id, this.d.brands.require(brandId), p.request, { restage: slots, note: 'Rebuild the final video from the clips and voice-over already made, with the current captions, timing and sound level. Nothing is generated again and nothing is charged.' });
    return this.get(brandId, id);
  }
  /**
   * The owner filmed this video themselves: the project is finished with their footage. A pending production approval is withdrawn
   * (rejected, so nothing is generated or spent); it is never approved on the owner's behalf.
   */
  finishWithOwnFootage(brandId: string, id: string): CreativeProjectDto {
    const p = this.get(brandId, id);
    if (['producing', 'qa'].includes(p.status)) throw new OvelleError('bad_request', 'This project is being produced: cancel it first, or wait until it is done');
    if (!p.script) throw new OvelleError('bad_request', 'This project has no script');
    if (p.status !== 'completed') {
      for (const a of this.d.approvals.list('pending')) { const pa = a.proposedAction as { studioProjectId?: string; projectId?: string }; if (pa.studioProjectId === id || pa.projectId === id) this.d.approvals.resolve(a.id, 'reject', 'Not needed: the owner filmed this video themselves', 'system'); }
      this.set(id, { status: 'completed', stage: null, approval_id: null, completed_at: nowIso() });
      if (p.workflowId) this.d.workflows.setStatus(p.workflowId, 'completed', { completed: true });
    }
    return this.get(brandId, id);
  }
  cancel(brandId: string, id: string): CreativeProjectDto {
    const p = this.get(brandId, id);
    if (['completed', 'failed', 'cancelled', 'rejected'].includes(p.status)) return p;
    this.set(id, { status: 'cancelled', stage: null, completed_at: nowIso() }); // first, so nothing that reacts below can move it on
    if (p.jobId) try { this.d.jobs.cancel(p.jobId); } catch { /* already finished */ }
    for (const a of this.d.approvals.list('pending')) { const pa = a.proposedAction as { studioProjectId?: string; projectId?: string }; if (pa.studioProjectId === id || pa.projectId === id) this.d.approvals.resolve(a.id, 'reject', 'Project cancelled by owner', 'system'); }
    if (p.workflowId) this.d.workflows.setStatus(p.workflowId, 'cancelled', { completed: true });
    for (const a of ['mira', 'noah', 'ava', 'leo']) this.d.crew.idle(a);
    return this.get(brandId, id);
  }
  /**
   * Projects whose background job ended (crashed past its retries, killed, or finished without moving the project on) would
   * otherwise sit in "producing" forever. Mark them failed with a plain explanation; Retry continues from what is done.
   */
  recoverStuck(): number {
    const active = ['queued', 'gathering', 'ideating', 'scripting', 'critiquing', 'producing', 'qa'];
    const rows = this.d.db.prepare(`SELECT id, status, stage, job_id, workflow_id, title FROM creative_projects WHERE status IN (${active.map(() => '?').join(',')})`).all(...active) as { id: string; status: ProjectStatus; stage: string | null; job_id: string | null; workflow_id: string | null; title: string }[];
    let n = 0;
    for (const r of rows) {
      const j = r.job_id ? this.d.jobs.get(r.job_id) : null;
      if (j && (j.status === 'queued' || j.status === 'running')) continue;
      const why = !j ? 'its background job is missing' : j.status === 'succeeded' ? 'its background job ended early' : `its background job ${j.status === 'cancelled' ? 'was cancelled' : 'kept failing'}${j.error ? ` (${j.error.slice(0, 160)})` : ''}`;
      try { this.set(r.id, { status: 'failed', stage: null, error: `Stopped while ${STATUS_WORDS[r.status]}: ${why}. Press Retry — everything already finished is kept and won't be paid for again.`, completed_at: nowIso() }); n++; }
      catch { /* moved on concurrently */ }
      if (r.workflow_id) this.d.workflows.setStatus(r.workflow_id, 'failed', { error: why, completed: true });
    }
    return n;
  }
  /** Owner decision on the approval card, optionally switching to another concept (counts as an iteration). */
  decide(brandId: string, id: string, decision: 'approve' | 'reject' | 'request_changes', comment?: string, conceptId?: string): CreativeProjectDto {
    const p = this.get(brandId, id);
    if (p.status !== 'awaiting_approval' || !p.approvalId) throw new OvelleError('bad_request', `Project is ${p.status}, not awaiting approval`);
    if (conceptId) {
      const c = p.concepts.find((x) => x.id === conceptId && x.status !== 'rejected'); if (!c) throw new OvelleError('missing_input', 'Concept not found in this project');
      if (decision !== 'request_changes') throw new OvelleError('bad_request', 'Switching concept needs “request changes” so a new script can be written and reviewed first');
      this.d.db.prepare('UPDATE creative_projects SET selected_concept_id=? WHERE id=?').run(conceptId, id);
    }
    let approvalId = p.approvalId;
    const cur = this.d.approvals.get(approvalId);
    if (!cur || cur.status !== 'pending') {
      // Waiting on an approval that was already decided (a project stuck by the reused-approval bug): open a fresh one for the same
      // plan, with the same caps and checks, and record the owner's decision on it.
      const pa = cur?.proposedAction as { restage?: string[] | null } | undefined;
      this.requestApproval(id, this.d.brands.require(brandId), p.request, { restage: pa?.restage ?? undefined, note: 'Asked again: the earlier approval for this plan had already been decided.' });
      approvalId = this.get(brandId, id).approvalId!;
    }
    this.d.approvals.resolve(approvalId, decision, comment ?? (conceptId ? `Use concept “${p.concepts.find((x) => x.id === conceptId)!.title}” instead` : undefined));
    return this.get(brandId, id);
  }

  private onApproval(a: ApprovalDto) {
    const pa = a.proposedAction as { studioProjectId?: string; type?: string };
    if (pa?.type === 'studio.budget') return this.onBudgetApproval(a);
    if (pa?.type === 'studio.uncertain') return this.onUncertainApproval(a);
    if (!pa?.studioProjectId) return;
    const r = this.row(pa.studioProjectId); if (!r || r.approval_id !== a.id || r.status !== 'awaiting_approval') return;
    this.d.crew.idle('mira'); // the owner answered: Mira is no longer waiting, whatever the decision
    const sel = this.d.db.prepare('SELECT * FROM creative_concepts WHERE id=?').get(r.selected_concept_id) as Record<string, any> | undefined;
    const ctx = sel ? { conceptTitle: sel.title, hook: sel.hook, archetype: sel.archetype } : {};
    if (a.status === 'approved') {
      // Unsupported health / money / comparison claims never reach production: an approval turns into a revision request.
      const blocked = safeJson<ClaimFinding[]>(r.claims, []).filter((c) => !c.supported);
      if (blocked.length) { this.revise(r, `Remove or support these claims before production: ${blocked.map((c) => `“${c.sentence.slice(0, 80)}”`).join('; ')}`, a.id, true); return; }
      this.d.feedback.record(r.brand_id, { projectId: r.id, conceptId: r.selected_concept_id, kind: 'approved', note: a.decisionComment ?? 'Approved for production', context: ctx });
      // A re-make of parts: those parts (and what is built from them) are made again; everything else is kept.
      const restage = (a.proposedAction as { restage?: string[] | null }).restage;
      if (restage?.length) this.d.db.prepare(`UPDATE creative_assets SET status='stale' WHERE project_id=? AND slot IN (${restage.map(() => '?').join(',')})`).run(r.id, ...restage);
      // Fit to credits: fix the clip count and length now, as approved, so production cannot re-plan as credits are spent.
      const req0 = safeJson<CreativeRequest>(r.request, {} as CreativeRequest);
      if (req0.fitToCredits && !req0.creditFit) {
        const clips = this.productionPlan(req0, r.brand_id, this.get(r.brand_id, r.id).script).filter((x) => x.slot.startsWith('clip-') && x.source === 'generate' && x.reason.startsWith('Fitted to your credits'));
        if (clips.length) this.d.db.prepare('UPDATE creative_projects SET request=? WHERE id=?').run(JSON.stringify({ ...req0, creditFit: { clips: clips.length, sec: clips[0].sec ?? 5 } }), r.id);
      }
      const job = this.d.jobs.enqueue({ kind: 'studio.produce', brandId: r.brand_id, payload: { projectId: r.id }, idempotencyKey: `studio:${r.id}:produce:${a.id}`, maxAttempts: 2, timeoutMs: 45 * 60_000 });
      this.set(r.id, { status: 'producing', stage: 'production', job_id: job.id });
      this.d.crew.say(r.workflow_id, 'mira', 'leo', 'task_assignment', `Approved by the owner. Leo, please produce “${r.title}”.`);
    } else if (a.status === 'changes_requested') {
      const comment = a.decisionComment ?? 'Changes requested';
      const switched = /^Use concept “|^Switch to concept:/.test(comment);
      this.d.feedback.record(r.brand_id, { projectId: r.id, conceptId: r.selected_concept_id, kind: switched ? 'switched' : 'changes', note: comment, context: switched ? ctx : {} });
      this.revise(r, comment, a.id, false);
    } else if ((a.proposedAction as { restage?: string[] | null }).restage && r.completed_at) {
      // Declining a re-make of parts keeps the finished project as it was.
      this.set(r.id, { status: 'completed', stage: null, approval_id: null, report: this.buildReport(r.id) });
      this.d.crew.say(r.workflow_id, 'mira', 'leo', 'info', `The owner declined re-making parts of “${r.title}”. The finished project is unchanged.`);
    } else {
      this.d.feedback.record(r.brand_id, { projectId: r.id, conceptId: r.selected_concept_id, kind: 'rejected', note: a.decisionComment ?? 'Rejected without a comment', context: ctx });
      this.set(r.id, { status: 'rejected', stage: null, completed_at: nowIso(), error: null });
      if (r.workflow_id) this.d.workflows.setStatus(r.workflow_id, 'cancelled', { completed: true, summary: 'Rejected by the owner' });
    }
  }
  private revise(r: Record<string, any>, comment: string, approvalId: string, automatic: boolean) {
    const iters = safeJson<IterationDto[]>(r.iterations, []);
    if (iters.length >= MAX_ITERATIONS) {
      this.set(r.id, { status: 'rejected', stage: null, error: `${automatic ? 'Production is blocked and the' : 'Changes requested after the'} ${MAX_ITERATIONS}-iteration limit was reached: ${comment}. ${automatic ? 'Edit the script (it keeps the concept) or start a new project.' : 'Start a new project with an updated brief.'}`, completed_at: nowIso() });
      this.d.crew.say(r.workflow_id, 'ava', 'mira', 'info', `We are at the ${MAX_ITERATIONS}-iteration limit, so I can't send another revision. ${automatic ? 'Blocked' : 'The owner\'s note'}: ${comment}`);
      return;
    }
    if (automatic) this.d.crew.say(r.workflow_id, 'ava', 'mira', 'feedback', `Approved, but I can't let unsupported claims into production. Revising: ${comment.slice(0, 300)}`);
    const job = this.d.jobs.enqueue({ kind: 'studio.plan', brandId: r.brand_id, payload: { projectId: r.id, revision: { comment } }, idempotencyKey: `studio:${r.id}:revise:${approvalId}`, maxAttempts: 2, timeoutMs: 20 * 60_000 });
    this.set(r.id, { status: 'scripting', stage: 'revision', job_id: job.id, approval_id: null });
  }

  /* ───────── budget: pause and ask ───────── */
  private pauseForBudget(projectId: string, cap: CapHit, resume: { kind: 'studio.plan' | 'studio.produce'; payload: Record<string, unknown> }) {
    const r = this.row(projectId)!; const needed = Math.max(cap.spent - cap.cap, 0);
    const cr = cap.scope === 'credits';
    const newCap = cr ? Math.ceil(Math.max(cap.cap * 1.5, cap.spent + (cap.adding ?? 0))) : +Math.max(cap.cap * 1.5, cap.spent + needed + 1).toFixed(2);
    const a = this.d.approvals.request({ workflowId: r.workflow_id, agentId: 'leo', kind: 'escalation', dedupeKey: `studio-budget:${projectId}:${cap.scope}:${cap.cap}`,
      title: cr ? `Credit cap reached for “${r.title}”` : cap.scope === 'project' ? `Budget cap reached for “${r.title}”` : 'Monthly budget cap reached',
      description: cr ? `${cap.message}.\n\nApprove to raise this video's Higgsfield credit cap to ${newCap} credits and continue where it stopped. Reject to stop here — everything made so far is kept.\nCredit amounts are Higgsfield's own estimates; your Higgsfield account shows what was actually used.`
        : `${cap.message}.\n\nApprove to raise the ${cap.scope === 'project' ? 'project' : 'monthly'} cap to $${newCap.toFixed(2)} and continue where it stopped. Reject to stop here — everything made so far is kept.\nAmounts are estimates from your configured model prices and the media providers' list prices.`,
      proposedAction: { type: 'studio.budget', projectId, scope: cap.scope, newCap, resume } });
    this.set(projectId, { status: 'paused_budget', stage: `budget · ${cap.scope}`, error: `${cap.message}. Waiting for your decision.` });
    this.d.crew.work('leo', r.workflow_id, 'waiting_approval', `Budget cap · ${r.title}`);
    this.d.crew.say(r.workflow_id, 'leo', 'mira', 'escalation', `Paused “${r.title}”: ${cap.message}. Asked the owner whether to raise the cap.`);
    return { paused: a.id };
  }
  /** A paid call was interrupted without a provider job id: we cannot tell whether it was billed, so the owner decides. */
  private pauseForUncertain(projectId: string, slot: string, prior: { estUsd: number; provider: string }) {
    const r = this.row(projectId)!;
    const a = this.d.approvals.request({ workflowId: r.workflow_id, agentId: 'leo', kind: 'escalation', dedupeKey: `studio-uncertain:${projectId}:${slot}:${newId('u')}`,
      title: `Make ${slot} again? It may already have been charged`,
      description: `Ovelle stopped while ${prior.provider} was making ${slot} (for example the app was closed or lost its connection). That provider gives no job id to check, so we can't tell whether this attempt was billed (≈ $${prior.estUsd.toFixed(2)}). It is counted in the project's spend to be safe.\n\nApprove to generate ${slot} again (≈ $${prior.estUsd.toFixed(2)} more). Reject to skip it and finish with the rest; you can retry it later. Everything already made is kept.`,
      proposedAction: { type: 'studio.uncertain', projectId, slot } });
    this.set(projectId, { status: 'paused_confirm', stage: `confirm · ${slot}`, error: `${slot} may already have been charged. Waiting for your decision before paying again.` });
    this.d.crew.work('leo', r.workflow_id, 'waiting_approval', `Asking before re-making ${slot}`);
    return { paused: a.id };
  }
  private onUncertainApproval(a: ApprovalDto) {
    const pa = a.proposedAction as { projectId: string; slot: string };
    const r = this.row(pa.projectId); if (!r || r.status !== 'paused_confirm') return;
    this.d.crew.idle('leo');
    if (a.status !== 'approved') this.d.db.prepare("UPDATE creative_assets SET status='skipped', error='Not generated again (your choice) after an interrupted attempt that may have been charged', updated_at=? WHERE project_id=? AND slot=?").run(nowIso(), r.id, pa.slot);
    const job = this.d.jobs.enqueue({ kind: 'studio.produce', brandId: r.brand_id, payload: { projectId: r.id, resume: true, confirmUncertain: a.status === 'approved' ? [pa.slot] : [] }, idempotencyKey: `studio:${r.id}:uncertain:${a.id}`, maxAttempts: 2, timeoutMs: 45 * 60_000 });
    this.set(r.id, { status: 'producing', stage: 'resumed', error: null, job_id: job.id });
  }
  private onBudgetApproval(a: ApprovalDto) {
    const pa = a.proposedAction as { projectId: string; scope: 'project' | 'month' | 'credits'; newCap: number; resume: { kind: string; payload: Record<string, unknown> } };
    const r = this.row(pa.projectId); if (!r || r.status !== 'paused_budget') return;
    this.d.crew.idle('leo');
    if (a.status !== 'approved') { this.set(r.id, { status: 'cancelled', stage: null, error: 'Stopped at the budget cap (your decision). Everything made so far is kept.', completed_at: nowIso() }); if (r.workflow_id) this.d.workflows.setStatus(r.workflow_id, 'cancelled', { completed: true, summary: 'Stopped at budget cap' }); return; }
    if (pa.scope === 'credits') this.d.db.prepare('UPDATE creative_projects SET request=? WHERE id=?').run(JSON.stringify({ ...safeJson<CreativeRequest>(r.request, {} as CreativeRequest), creditCap: Math.ceil(pa.newCap) }), r.id);
    else if (pa.scope === 'project') this.d.db.prepare('UPDATE creative_projects SET budget_usd=? WHERE id=?').run(pa.newCap, r.id); else this.d.settings.patch({ monthlyBudgetUsd: pa.newCap });
    const job = this.d.jobs.enqueue({ kind: pa.resume.kind, brandId: r.brand_id, payload: { ...pa.resume.payload, resume: true }, idempotencyKey: `studio:${r.id}:resume:${a.id}`, maxAttempts: 2, timeoutMs: 45 * 60_000 });
    this.set(r.id, { status: pa.resume.kind === 'studio.produce' ? 'producing' : 'scripting', stage: 'resumed', error: null, job_id: job.id });
  }
  private capOf(e: unknown): (CapHit & { scope: 'project' | 'month' }) | null {
    const fe = e instanceof OvelleError ? e : null; if (fe?.kind !== 'budget' || !fe.opts.detail?.startsWith('cap:')) return null;
    return { scope: fe.opts.detail === 'cap:month' ? 'month' : 'project', message: fe.message, spent: 0, cap: 0, projectId: null };
  }

  /* ───────── context for the creative steps ───────── */
  /** A growth-loop prompt block; a failure there never stops an idea round. */
  private growthBlock(fn: () => string | undefined): string { try { return fn() ?? ''; } catch { return ''; } }
  private growthList<T>(fn: () => T[] | undefined): T[] { try { return fn() ?? []; } catch { return []; } }
  private craft(brand: BrandDto, req: CreativeRequest, pack: Pack, wf: string | null, signal: AbortSignal, excludeProject: string | null, overrides: Partial<Record<PromptStage, string>> = {}): CraftCtx {
    const hist = this.d.history.history(brand.id); const voice = this.d.history.voice(brand.id, brand.name); const refs = this.d.references.promptBlock(brand.id);
    const voiceBlock = voice.posts >= 5 ? `BRAND VOICE (${voice.summary}) Write like these real posts — style only, never reuse their sentences:\n${voice.examples.map((e, i) => `[V${i + 1}] ${neutralize(e.text)}`).join('\n')}` : '';
    return {
      gateway: this.d.gateway, brand, req, pack, wf, signal, past: this.past(brand.id, excludeProject),
      blocks: { feedback: this.d.feedback.promptBlock(brand.id), history: this.d.history.promptBlock(hist), voice: voiceBlock, references: refs.text, retention: this.growthBlock(() => this.d.growth?.retentionBlock?.(brand.id)), patterns: this.growthBlock(() => this.d.growth?.patternsBlock?.(brand.id)) }, refs: refs.refs,
      addendum: (s) => overrides[s] ?? this.d.prompts.addendum(s), scoreFeedback: (c) => this.d.feedback.scoreLine(brand.id, c), scoreHistory: (a, h) => this.d.history.scoreLine(hist, a, h),
      copyCheck: (fp) => this.d.references.copyCheck(brand.id, fp), voiceFit: (l) => this.d.history.voiceFit(voice, l), competitors: this.d.competitors.list(brand.id, 'confirmed').map((c) => c.name),
      pastScripts: this.pastScripts(brand.id, excludeProject), outsideCopy: this.outsideCopy(brand.id),
      onInjection: (where, detail) => this.d.security?.record('injection_suspected', 'warn', { where, ...detail }, { workflowId: wf, agentId: 'mira' }),
    };
  }
  private past(brandId: string, excludeProject: string | null) {
    return (this.d.db.prepare("SELECT title, hook, archetype, fingerprint, device FROM creative_concepts WHERE brand_id=? AND project_id!=? AND status!='rejected' ORDER BY CASE status WHEN 'selected' THEN 0 ELSE 1 END, created_at DESC LIMIT 60").all(brandId, excludeProject ?? '') as { title: string; hook: string; device: string | null; archetype: string; fingerprint: string }[])
      .map((r) => ({ title: r.title, hook: r.hook, archetype: r.archetype, fp: safeJson<string[]>(r.fingerprint, []), device: r.device }));
  }

  /* ───────── plan job: gather → wide ideas → judge → develop → script → critique ───────── */
  async plan(p: { projectId: string; revision?: { comment: string }; resume?: boolean; retry?: boolean; autoResume?: number; researched?: boolean }, ctx: JobCtx) {
    const r0 = this.row(p.projectId); if (!r0) return { missing: true };
    if (['cancelled', 'completed', 'rejected'].includes(r0.status)) return { skipped: r0.status };
    if (r0.job_id && ctx.job?.id && r0.job_id !== ctx.job.id) return { stale: true }; // a newer job owns this project now
    const brand = this.d.brands.require(r0.brand_id); const req = safeJson<CreativeRequest>(r0.request, {} as CreativeRequest); const wf = r0.workflow_id as string;
    const cp = ctx.checkpoint<PlanCheckpoint>() ?? {};
    try {
      // 0. "Research it for me": fresh, cited research on this brief when what we know is old or thin (never invented when search fails).
      if (req.mode === 'research' && !cp.researched && !p.revision && !p.researched) { // an automatic resume does not search again
        await this.researchBrief(p.projectId, brand, req, wf, ctx);
        cp.researched = true; delete cp.pack; ctx.saveCheckpoint(cp); ctx.heartbeat();
      }
      // 1. Evidence pack (no model call): Noah assembles the references and checks what is actually known.
      if (!cp.pack) {
        this.set(p.projectId, { status: 'gathering', stage: 'evidence' });
        this.d.crew.work('noah', wf, 'reading', `Checking evidence for “${r0.title}”`);
        cp.pack = this.gather(brand, req); ctx.saveCheckpoint(cp);
        if (cp.pack.withheld?.length) this.d.security?.record('injection_suspected', 'warn', { where: 'studio evidence pack', projectId: p.projectId, withheld: cp.pack.withheld.slice(0, 10), mitigations: ['items withheld from every prompt', 'remaining evidence fenced as untrusted data'] }, { workflowId: wf, agentId: 'noah' });
        this.set(p.projectId, { evidence_pack: { evidence: cp.pack.evidence, gaps: cp.pack.gaps } });
        this.d.crew.say(wf, 'noah', 'mira', 'info', `Pulled ${cp.pack.evidence.length} references for this brief (facts, trends, audience pains and questions, competitors, your history).`);
        this.d.crew.say(wf, 'noah', 'mira', 'task_completed', cp.pack.evidence.length ? `Evidence pack ready: ${cp.pack.evidence.length} items.${cp.pack.gaps.length ? ` Gaps: ${cp.pack.gaps.map((g) => g.label).join('; ')}.` : ''}` : `We have no research evidence for ${brand.name} yet — ideas will rest on the brand profile only, and I'll say so in the report.`);
        this.d.crew.idle('noah');
      }
      const pack = cp.pack; const craft = this.craft(brand, req, pack, wf, ctx.signal, p.projectId);
      // 2. Concepts: wide pass → judge → develop the top 3 (each step skipped when its result is already stored, so resumes are cheap).
      if (!cp.ideated && !p.revision && !(p.retry && r0.selected_concept_id)) { // a retry keeps the concept already chosen
        await this.ideate(p.projectId, brand, req, craft, wf, ctx);
        cp.ideated = true; ctx.saveCheckpoint(cp); ctx.heartbeat();
        this.d.growth?.markStoriesUsed?.(pack.evidence.filter((e) => e.kind === 'story').map((e) => e.id)); // least-used stories come first next time
      }
      // 3–4. Script + critique loop (≤ MAX_ITERATIONS scripts in total for the project).
      this.set(p.projectId, { status: 'scripting', stage: 'script' });
      await this.scriptAndCritique(p.projectId, brand, req, craft, ctx, p.revision?.comment ?? null);
      // 5. Approval gate before anything paid is generated.
      this.requestApproval(p.projectId, brand, req);
      cp.done = true; ctx.saveCheckpoint(cp);
      return { status: 'awaiting_approval' };
    } catch (e) {
      if (isAbort(e) || ctx.signal.aborted) throw e;
      const cap = this.capOf(e);
      if (cap) { for (const a of ['noah', 'mira', 'ava']) this.d.crew.idle(a); return this.pauseForBudget(p.projectId, { ...cap, ...this.capNumbers(p.projectId, cap.scope) }, { kind: 'studio.plan', payload: { projectId: p.projectId, ...(p.revision ? { revision: p.revision } : {}) } }); }
      const fe = e instanceof OvelleError ? e : null;
      // Every model was rate-limited or paused for now: wait and carry on from this step by itself (stored research, ideas and
      // judgements are reused), a few times, instead of failing the project. Anything else still fails and can be retried.
      const n = p.autoResume ?? 0;
      if (fe && (fe.kind === 'rate_limit' || fe.kind === 'circuit_open') && n < MAX_AUTO_RESUMES && !p.revision) {
        const waitMs = Math.min(5 * 60_000, Math.max(15_000, fe.retryAfterMs ?? 30_000)); const secs = Math.ceil(waitMs / 1000);
        const job = this.d.jobs.enqueue({ kind: 'studio.plan', brandId: r0.brand_id, payload: { projectId: p.projectId, retry: true, autoResume: n + 1, researched: p.researched || !!cp.researched || req.mode !== 'research' }, idempotencyKey: `studio:${p.projectId}:auto-resume:${n + 1}:${ctx.job?.id ?? newId('r')}`, maxAttempts: 2, timeoutMs: 20 * 60_000, delayMs: waitMs });
        // Say why in plain words: a slow local model resting is not a rate limit, and with no cloud model it will not get better by waiting.
        const slow = /too slow/i.test(fe.message);
        const why = slow ? 'every AI model is resting (local models are too slow; adding a cloud model such as Groq in Settings → Providers fixes this)' : 'every AI model is rate-limited';
        this.set(p.projectId, { status: 'queued', stage: `waiting · ${why}, resuming in ${secs}s (${n + 1}/${MAX_AUTO_RESUMES})`, error: null, job_id: job.id });
        this.d.crew.say(wf, 'mira', 'ava', 'info', `${slow ? 'Our only AI models are too slow right now' : 'All our AI models are rate-limited right now'} (${fe.message.slice(0, 160)}). Pausing ${secs}s, then carrying on from where we stopped.`);
        for (const a of ['noah', 'mira', 'ava']) this.d.crew.idle(a);
        return { waiting: secs, autoResume: n + 1 };
      }
      const msg = fe?.kind === 'no_model' || fe?.kind === 'invalid_json' ? e instanceof Error ? e.message : String(e) : `${fe?.kind ? `${fe.kind}: ` : ''}${(e as Error).message}`.slice(0, 600);
      this.set(p.projectId, { status: 'failed', stage: null, error: msg, completed_at: nowIso() });
      this.d.crew.say(wf, 'mira', 'ava', 'escalation', `“${r0.title}” stopped: ${msg}`);
      for (const a of ['noah', 'mira', 'ava']) this.d.crew.idle(a);
      if (wf) this.d.workflows.setStatus(wf, 'failed', { error: msg, completed: true });
      return { failed: msg };
    }
  }
  private capNumbers(projectId: string, scope: 'project' | 'month') {
    const r = this.row(projectId)!;
    return scope === 'project' ? { spent: this.d.spend.projectSpend(projectId).total, cap: r.budget_usd ?? 0, projectId } : { spent: this.d.spend.monthSpend().total, cap: this.d.settings.get().monthlyBudgetUsd ?? 0, projectId };
  }

  /** Build the evidence pack from what the platform actually knows. Each item keeps its id so concepts can cite it. */
  gather(brand: BrandDto, req: CreativeRequest): Pack {
    const ev: EvidenceRef[] = []; const lines: string[] = []; const withheld: NonNullable<Pack['withheld']> = [];
    /** Third-party text goes in only if it does not look like instructions; withheld items are listed in the pack's gaps. */
    const add = (ref: EvidenceRef, line: (localId: string) => string, raw: string) => {
      const hits = screen(raw); if (hits.length) { withheld.push({ kind: ref.kind, label: ref.label.slice(0, 120), patterns: hits }); return; }
      const id = `F${ev.length + 1}`; ev.push(ref); lines.push(line(id));
    };
    // A UGC project's proof is the owner's own record of a real customer's words or result: the only first-person experience a script may use.
    if (req.ugc?.proof) add({ id: 'ugc-proof', kind: 'feedback', label: `Real proof supplied by you: ${req.ugc.proof}` }, (id) => `[${id}] (owner-supplied proof: real customer words or a real, typical result) ${req.ugc!.proof}`, req.ugc.proof);
    // The owner's own true stories: the most specific, least generic material there is. Quoted as written, first in the pack.
    for (const st of this.growthList(() => this.d.growth?.stories?.(brand.id))) add({ id: st.id, kind: 'story', label: `${st.question} ${st.answer}`.slice(0, 200) }, (id) => `[${id}] (owner's true story, in their words: use its specific details) Q: ${st.question} A: ${st.answer.slice(0, 600)}`, st.answer);
    // Trends from live feeds (Google Trends, the owner's feeds, lists pasted from the apps), with how fresh and how fast they are.
    for (const t of this.growthList(() => this.d.growth?.liveTrends?.(brand.id))) add({ id: `live:${t.key}`.slice(0, 80), kind: 'live_trend', label: `${t.label} (${t.status}, ${t.kind})`, url: t.url, date: t.firstSeen.slice(0, 10) }, (id) => `[${id}] (live ${t.kind} trend, ${t.status}, first seen ${t.ageDays} day${t.ageDays === 1 ? '' : 's'} ago, source ${t.source}) ${t.label}`, t.label);
    const allFacts = this.d.evidence.facts(brand.id, { status: 'grounded', limit: 400 }).filter((f) => f.claimType !== 'hypothesis' && f.stage !== 'brand_profile');
    // Out-of-date facts (trends after 30 days, social/competitor facts after 120, the rest after a year) are left out.
    const stale = allFacts.filter((f) => isStale(f)); let facts = allFacts.filter((f) => !isStale(f));
    // Facts that disagree on a number are both left out until research is refreshed or one is rejected.
    const clash = conflicts(facts); const clashIds = new Set(clash.flatMap(([a, b]) => [a.id, b.id])); facts = facts.filter((f) => !clashIds.has(f.id));
    const qText = `${req.brief} ${req.goal ?? ''} ${(req.products ?? []).join(' ')}`; const q = new Set(tokens(qText));
    // Lexical overlap plus vector similarity, so "busy mornings" also finds "no time before work".
    const ranked = facts.map((f) => ({ f, s: tokens(f.statement).filter((t) => q.has(t)).length + SemanticIndex.similarity(qText, f.statement) * 3 + (f.stage === 'trends' ? 1 : 0) })).sort((a, b) => b.s - a.s).slice(0, 24);
    for (const { f } of ranked) add({ id: f.id, kind: 'fact', label: f.statement.slice(0, 200), url: f.evidence[0]?.sourceUrl ?? null, date: f.createdAt.slice(0, 10) }, (id) => `[${id}] (fact, ${f.stage ?? 'research'}, ${f.createdAt.slice(0, 10)}) ${f.statement.slice(0, 260)}`, `${f.statement} ${f.evidence.map((e) => e.excerpt ?? '').join(' ')}`);
    const g = this.d.graph.graph(brand.id, { types: ['trend', 'theme'] });
    const trendEdges = g.edges.filter((e) => e.relation === 'related_trend' && e.kind === 'fact');
    for (const n of g.nodes.filter((x) => x.type === 'trend' && trendEdges.some((e) => e.dst === x.id)).slice(0, 8)) {
      const edge = trendEdges.find((e) => e.dst === n.id)!; const url = (n.props.sources as string[] | undefined)?.[0] ?? null; const date = (edge.lastSeen ?? edge.updatedAt).slice(0, 10);
      add({ id: n.id, kind: 'trend', label: n.label, url, date }, (id) => `[${id}] (evidenced trend, seen ${date}${url ? `, ${url}` : ''}) ${n.label}`, n.label);
    }
    for (const t of this.d.comments.themes(brand.id).slice(0, 6)) add({ id: t.id, kind: 'theme', label: `${t.count} comments about “${t.theme}” (sentiment ${t.sentiment.toFixed(2)})` }, (id) => `[${id}] (audience comments) ${t.count} comments discuss “${t.theme}”, sentiment ${t.sentiment.toFixed(2)}${t.examples[0] ? `, e.g. “${t.examples[0].slice(0, 120)}”` : ''}`, `${t.theme} ${t.examples.join(' ')}`);
    const mined = this.d.comments.mine(brand.id, 4);
    for (const [kind, label, groups] of [['pain', 'audience pain', mined.pains], ['question', 'audience question', mined.questions], ['objection', 'audience objection', mined.objections]] as const)
      for (const m of groups.filter((x) => x.topic !== 'other').slice(0, 3)) add({ id: `${kind}:${normKey(m.topic).slice(0, 40)}`, kind, label: `${m.count} comments (${label}) about “${m.topic}”${m.examples[0] ? `, e.g. “${m.examples[0].slice(0, 90)}”` : ''}` }, (id) => `[${id}] (${label}, ${m.count} comments) “${m.topic}”: ${m.examples.map((x) => `“${x.slice(0, 110)}”`).join(' / ')}`, `${m.topic} ${m.examples.join(' ')}`);
    for (const c of this.d.competitors.list(brand.id, 'confirmed').slice(0, 5)) add({ id: c.id, kind: 'competitor', label: `Competitor: ${c.name}` }, (id) => `[${id}] (competitor) ${c.name}${c.domain ? ` (${c.domain})` : ''}`, `${c.name} ${c.domain ?? ''}`);
    const learn = this.d.db.prepare("SELECT id, statement FROM learnings WHERE brand_id=? AND status IN ('approved','proposed','accepted') ORDER BY created_at DESC LIMIT 5").all(brand.id) as { id: string; statement: string }[];
    for (const l of learn) add({ id: l.id, kind: 'learning', label: l.statement.slice(0, 200) }, (id) => `[${id}] (own performance learning) ${l.statement.slice(0, 220)}`, l.statement);
    const brandAssets = this.d.media.assets(brand.id).slice(0, 12).map((a) => neutralize(`${a.filename} (${a.mime})`));
    const gaps = this.d.graph.gaps(brand.id).filter((x) => x.key !== 'hypotheses');
    if (stale.length) gaps.push({ key: 'stale', label: `${stale.length} out-of-date fact${stale.length === 1 ? '' : 's'} left out`, detail: 'Re-run research to refresh them (trends expire after 30 days, social and competitor facts after 120, the rest after a year).' } as never);
    if (clash.length) gaps.push({ key: 'conflicts', label: `${clash.length} pair${clash.length === 1 ? '' : 's'} of conflicting facts left out`, detail: clash.slice(0, 3).map(([a, b]) => `“${a.statement.slice(0, 90)}” vs “${b.statement.slice(0, 90)}”`).join('; ') + '. Reject the wrong one under Research to use the other.' } as never);
    if (withheld.length) gaps.push({ key: 'withheld', label: `${withheld.length} source item${withheld.length === 1 ? '' : 's'} withheld`, detail: `Contained instruction-like text (${[...new Set(withheld.flatMap((w) => w.patterns))].join(', ')}), so ${withheld.length === 1 ? 'it was' : 'they were'} kept out of the prompts.` });
    return { evidence: ev, text: lines.join('\n'), gaps, brandAssets, withheld };
  }

  /** Facts and trends in the pack that share at least two words with the brief: "does what we know actually cover this video?" */
  private relevantEvidence(pack: Pack, req: CreativeRequest) {
    const q = new Set(tokens(`${req.brief} ${(req.products ?? []).join(' ')}`));
    return pack.evidence.filter((e) => (e.kind === 'fact' || e.kind === 'trend') && tokens(e.label).filter((t) => q.has(t)).length >= 2).length;
  }
  private async researchBrief(projectId: string, brand: BrandDto, req: CreativeRequest, wf: string, ctx: JobCtx) {
    const rec = (r: CraftResearch) => this.setCraft(projectId, { mode: 'research', research: r });
    const engine = this.d.research;
    if (!engine) { rec({ status: 'skipped', runId: null, detail: 'Live research is not available in this setup, so ideas rest on what is already known about the brand.', facts: 0, sources: 0, stages: [] }); return; }
    const last = engine.lastCompletedAt(brand.id); const known = this.relevantEvidence(this.gather(brand, req), req);
    const recent = !!last && Date.now() - Date.parse(last) < 14 * 86_400_000;
    if (recent && known >= 6) {
      rec({ status: 'reused', runId: null, detail: `Used your research from ${last!.slice(0, 10)}: ${known} facts already match this brief, so no new search was needed.`, facts: known, sources: 0, stages: [] });
      this.d.crew.say(wf, 'noah', 'mira', 'info', `Our research from ${last!.slice(0, 10)} already covers this brief (${known} matching facts). No new search needed.`);
      return;
    }
    if (engine.activeRun(brand.id)) { rec({ status: 'skipped', runId: null, detail: 'Another research run is in progress for this brand, so this video uses what is already known. Its findings will help the next video.', facts: known, sources: 0, stages: [] }); return; }
    this.set(projectId, { status: 'gathering', stage: 'research · live' });
    this.d.crew.say(wf, 'mira', 'noah', 'task_assignment', `Noah, before we write anything: what are people saying about this right now? Search it, read real pages, and quote your sources.`);
    this.d.crew.work('noah', wf, 'reading', `Researching “${shortTitle(req.brief, 40)}”`);
    try {
      const out = await engine.briefScan(brand.id, briefFocus(req), `Research for a video: ${shortTitle(req.brief, 120)}`, { signal: ctx.signal, heartbeat: () => ctx.heartbeat(), workflowId: wf });
      const why = out.stages.filter((x) => x.status !== 'completed' && x.reason).map((x) => `${x.title}: ${x.reason}`);
      rec({ status: out.facts ? 'fresh' : 'failed', runId: out.runId, facts: out.facts, sources: out.sources, stages: out.stages,
        detail: out.facts ? `Read ${out.sources} page${out.sources === 1 ? '' : 's'} and kept ${out.facts} quoted fact${out.facts === 1 ? '' : 's'} about this topic. Each one links to its source under Research.` : `No usable facts came back${why.length ? ` (${why.join('; ').slice(0, 300)})` : ''}. Ideas rest on what was already known; nothing was made up to fill the gap.` });
      this.d.crew.say(wf, 'noah', 'mira', out.facts ? 'task_completed' : 'info', out.facts ? `Read ${out.sources} pages on this topic and kept ${out.facts} facts, each with a quote and a link.` : `Research found nothing usable${why[0] ? ` (${why[0].slice(0, 160)})` : ''}. We'll work from what we already know and say so in the report.`);
    } catch (e) {
      if (isAbort(e) || ctx.signal.aborted || this.capOf(e)) throw e;
      rec({ status: 'failed', runId: null, detail: `Research could not run: ${(e as Error).message.slice(0, 240)}. Ideas rest on what was already known.`, facts: 0, sources: 0, stages: [] });
    } finally { this.d.crew.idle('noah'); }
  }
  /** Idea mode, step 1: the owner's raw idea becomes "what must stay" plus sharper versions; the idea as written competes too. */
  private async refineOwnerIdea(projectId: string, brand: BrandDto, req: CreativeRequest, craft: CraftCtx, wf: string): Promise<RoughConcept[]> {
    this.d.crew.work('mira', wf, 'thinking', 'Sharpening your idea');
    const d = await refineIdea(craft, 5);
    const asWritten = { title: 'Your idea, as written', angle: req.brief.slice(0, 600), hook: (req.brief.split(/(?<=[.!?])\s+/)[0] ?? req.brief).slice(0, 300), archetype: d.versions[0]?.archetype ?? 'storytelling', tone: '', visual: '', evidence: [], changed: '' };
    const rough = scoreConcepts(craft, [asWritten, ...d.versions], { sameIdea: true });
    const idea: IdeaRefinement = { raw: req.brief, core: d.core, mustKeep: d.mustKeep, note: 'Your idea as written competes with the sharper versions; Ava also scores how faithful each one is to it.',
      versions: rough.map((c, i) => ({ conceptId: null, title: c.title, hook: c.hook, angle: c.angle, changed: i === 0 ? 'Nothing: kept as you wrote it, so the new versions must beat it.' : String((d.versions[i - 1] as { changed?: string })?.changed ?? '') || 'No explanation given.', keeps: keepsIdea(c.text, d.mustKeep, d.core), original: i === 0 })) };
    this.setCraft(projectId, { mode: 'idea', idea });
    this.d.crew.say(wf, 'mira', 'ava', 'task_completed', `Your idea's core: “${d.core.slice(0, 160)}”${d.mustKeep.length ? ` (keeping: ${d.mustKeep.join('; ').slice(0, 160)})` : ''}. Wrote ${d.versions.length} sharper versions; your original competes too. Ava, can you judge them, including whether each is still the owner's idea?`);
    this.d.crew.idle('mira');
    return rough;
  }
  private async ideate(projectId: string, brand: BrandDto, req: CreativeRequest, craft: CraftCtx, wf: string, ctx: JobCtx) {
    const ins = this.d.db.prepare('INSERT INTO creative_concepts (id,project_id,brand_id,title,angle,hook,archetype,tone,visual,evidence,score,novelty,fingerprint,status,reject_reason,stage,created_at,device,twist) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
    const stored = () => (this.d.db.prepare('SELECT * FROM creative_concepts WHERE project_id=? ORDER BY created_at, rowid').all(projectId) as Record<string, any>[]);
    // 2a. Wide pass: many rough ideas from a cheap model, filtered and scored by transparent rules.
    if (!stored().length) {
      this.set(projectId, { status: 'ideating', stage: 'concepts · wide' });
      const n = req.conceptCount ?? WIDE_DEFAULT; const idea = req.mode === 'idea';
      if (!idea) this.d.crew.work('mira', wf, 'thinking', `${n} rough ideas for “${shortTitle(req.brief, 40)}”`);
      const rough = idea ? await this.refineOwnerIdea(projectId, brand, req, craft, wf) : await wideIdeas(craft, n);
      const ids = rough.map(() => newId('cpt'));
      if (idea) { const cur = this.row(projectId)!; const c0 = safeJson<ProjectCraft | null>(cur.craft, null); if (c0?.idea) this.setCraft(projectId, { idea: { ...c0.idea, versions: c0.idea.versions.map((v, i) => ({ ...v, conceptId: ids[i] ?? null })) } }); }
      this.d.db.transaction(() => { for (const [k, c] of rough.entries()) ins.run(ids[k], projectId, brand.id, c.title, c.angle, c.hook, c.archetype, c.tone, c.visual, JSON.stringify(c.evidence), JSON.stringify(c.score), JSON.stringify(c.novelty), JSON.stringify(c.fp), c.status, c.reason, 'rough', nowIso(), c.device, c.twist || null); })();
      this.d.crew.idle('mira');
      const ok = rough.filter((c) => c.status === 'candidate').length;
      if (!idea) this.d.crew.say(wf, 'mira', 'ava', 'task_completed', `${rough.length} rough ideas; ${ok} survived the checks (${rough.length - ok} dropped: repeats, restricted topics, copies of references or ideas you turned down). Ava, can you judge them?`);
      if (!ok) throw new OvelleError('invalid_deliverable', 'Every proposed concept was rejected (restricted topics, repeats of earlier ideas or ideas you turned down). Try a different brief.');
      ctx.heartbeat();
    }
    // 2b. Rubric judge over every surviving candidate, then the top 3 (distinct archetypes) are shortlisted.
    let rows = stored().filter((r) => r.status !== 'rejected');
    if (!rows.some((r) => ['shortlisted', 'selected'].includes(r.status))) {
      this.set(projectId, { status: 'ideating', stage: 'concepts · judging' });
      const cands = rows.map((r, i) => this.asRough(r, `C${i + 1}`));
      let judged = new Map<string, { score: number; why: string; rubric: Record<string, number> }>(); let note = '';
      if (cands.length >= 2) {
        this.d.crew.work('ava', wf, 'reading', `Judging ${cands.length} ideas against the rubric`);
        const ideaRec = req.mode === 'idea' ? safeJson<ProjectCraft | null>(this.row(projectId)!.craft, null)?.idea : null;
        try { judged = await judgeConcepts(craft, cands, ideaRec ? { core: ideaRec.core, mustKeep: ideaRec.mustKeep } : undefined); } catch (e) { if (isAbort(e) || ctx.signal.aborted || this.capOf(e)) throw e; note = `Judge unavailable (${(e as Error).message.slice(0, 120)}); ranked by the transparent rules only.`; }
        this.d.crew.idle('ava');
      }
      const upd = this.d.db.prepare('UPDATE creative_concepts SET judge=?, score=? WHERE id=?');
      const ranked = rows.map((r, i) => { const j = judged.get(`C${i + 1}`); const s = safeJson<{ total: number; lines: unknown[]; note: string }>(r.score, { total: 0, lines: [], note: '' }); const total = combined(s.total, j); upd.run(j ? JSON.stringify(j) : null, JSON.stringify({ ...s, ruleTotal: s.total, total }), r.id); return { id: r.id, archetype: r.archetype, total, title: r.title }; });
      // Idea mode: a version that no longer carries the owner's idea is not shortlisted, however well it scores elsewhere.
      const ideaRec2 = req.mode === 'idea' ? safeJson<ProjectCraft | null>(this.row(projectId)!.craft, null)?.idea : null;
      const drifted = new Set<string>();
      if (ideaRec2) rows.forEach((r, i) => { const f = judged.get(`C${i + 1}`)?.rubric.faithful; const keeps = ideaRec2.versions.find((v) => v.conceptId === r.id)?.keeps ?? 1; if ((f !== undefined && f < 5) || (f === undefined && keeps < 0.34)) drifted.add(r.id); });
      if (drifted.size && drifted.size < ranked.length) { this.d.db.prepare(`UPDATE creative_concepts SET status='rejected', reject_reason=? WHERE id IN (${[...drifted].map(() => '?').join(',')})`).run('Drifted from your idea: it no longer carries its core or the parts that must stay', ...drifted); }
      const top = shortlist(drifted.size < ranked.length ? ranked.filter((x) => !drifted.has(x.id)) : ranked);
      this.d.db.prepare(`UPDATE creative_concepts SET status='shortlisted' WHERE id IN (${top.map(() => '?').join(',')})`).run(...top.map((t) => t.id));
      this.d.crew.say(wf, 'ava', 'mira', 'feedback', `${judged.size ? `Judged ${judged.size} ideas on hook, originality, brand fit, evidence, feasibility and audience.` : note || 'Ranked by the rules.'} Top ${top.length}: ${top.map((t) => `“${t.title}” (${t.total})`).join(', ')}.`);
      ctx.heartbeat();
    }
    // 2c. Develop the shortlist: sharper angle and visual, 10 hooks each, the best hook kept (scored by rules + your history + voice).
    rows = stored().filter((r) => ['shortlisted', 'selected'].includes(r.status));
    if (rows.some((r) => safeJson<unknown[]>(r.hooks, []).length === 0)) {
      this.set(projectId, { status: 'ideating', stage: 'concepts · hooks' });
      this.d.crew.work('mira', wf, 'working', `Writing 10 openings for each of the top ${rows.length}`);
      try {
        const dev = await developShortlist(craft, rows.map((r, i) => ({ localId: r.id, title: r.title, angle: r.angle, hook: r.hook, archetype: r.archetype, visual: r.visual, n: i })));
        const upd = this.d.db.prepare("UPDATE creative_concepts SET hooks=?, hook=?, angle=COALESCE(?,angle), visual=COALESCE(?,visual), stage='developed' WHERE id=?");
        for (const r of rows) { const d = dev.get(r.id); if (!d) continue; const best = d.hooks.find((h) => h.chosen); upd.run(JSON.stringify(d.hooks), best?.text ?? r.hook, d.angle, d.visual, r.id); }
        this.d.crew.say(wf, 'mira', 'ava', 'info', `Ten openings for each shortlisted idea; kept the strongest by the rules (length, specificity, novelty, your voice and your history).`);
      } catch (e) {
        if (isAbort(e) || ctx.signal.aborted || this.capOf(e)) throw e;
        this.d.db.prepare("UPDATE creative_concepts SET stage='developed', hooks=? WHERE project_id=? AND status='shortlisted'").run(JSON.stringify([{ text: '(hook step unavailable — original hook kept)', score: 0, why: (e as Error).message.slice(0, 160), chosen: false }]), projectId);
        this.d.crew.say(wf, 'mira', 'ava', 'info', `Couldn't write extra hooks (${(e as Error).message.slice(0, 120)}); keeping the original openings.`);
      }
      this.d.crew.idle('mira'); ctx.heartbeat();
    }
    // 2d. Mira picks the best of the developed three.
    if (!stored().some((r) => r.status === 'selected')) {
      this.d.crew.work('mira', wf, 'reading', 'Picking the concept');
      const best = this.select(projectId); const r0 = this.row(projectId)!;
      try { this.d.graph.recordProject(brand.id, brand.name, { projectId, title: r0.title, platform: req.platform, products: req.products?.length ? req.products : brand.products, concept: { title: best.title, archetype: best.archetype, hook: best.hook, evidence: best.evidence } }); }
      catch (e) { this.d.crew.say(wf, 'noah', 'mira', 'info', `Could not add this project to the knowledge graph: ${(e as Error).message.slice(0, 160)}`); }
      this.d.crew.say(wf, 'mira', 'ava', 'info', `Picked “${best.title}” (${best.score.total}/100: transparent rules${best.judge ? ' + Ava\'s rubric' : ''}; ${best.archetype.replace(/_/g, ' ')}). Opening: “${best.hook.slice(0, 120)}”. Writing the script next.`);
      this.d.crew.idle('mira');
    }
  }
  private asRough(r: Record<string, any>, localId: string): RoughConcept {
    return { localId, title: r.title, angle: r.angle, hook: r.hook, archetype: r.archetype, device: r.device ?? null, twist: r.twist ?? '', tone: r.tone, visual: r.visual, evidence: safeJson(r.evidence, []), fp: safeJson(r.fingerprint, []), text: `${r.title} ${r.angle} ${r.hook}`, score: safeJson(r.score, { total: 0, lines: [], note: '' }), novelty: safeJson(r.novelty, { closest: null, similarity: 0 }), status: 'candidate', reason: null, invalidCites: 0 };
  }
  private select(projectId: string): ConceptDto2 {
    const r = this.row(projectId)!; const c = this.get(r.brand_id, projectId).concepts.filter((x) => x.status === 'shortlisted');
    const hookOf = (x: ConceptDto2) => x.hooks.find((h) => h.chosen)?.score ?? 0;
    const best = [...c].sort((a, b) => b.score.total - a.score.total || hookOf(b) - hookOf(a))[0] ?? this.get(r.brand_id, projectId).concepts.find((x) => x.status === 'candidate')!;
    this.d.db.prepare("UPDATE creative_concepts SET status='selected' WHERE id=?").run(best.id);
    this.d.db.prepare('UPDATE creative_projects SET selected_concept_id=? WHERE id=?').run(best.id, projectId);
    return this.get(r.brand_id, projectId).concepts.find((x) => x.id === best.id)!;
  }

  /** Deterministic checks (exported for tests): timing, limits, restrictions, numbers, health/money/comparison claims, policy. */
  ruleCheck(s: { durationSec: number | null; beats: ScriptDto['beats']; caption: string; hashtags: string[] }, req: CreativeRequest, brand: BrandDto, evidenceText: string): CritiqueIssue[] { return ruleCheck(s, req, brand, evidenceText.split('\n')).issues; }

  private saveScript(projectId: string, conceptId: string, iteration: number, d: number | null, s: ScriptDraft, origin: 'critique' | 'edit'): ScriptDto {
    const vo = s.beats.map((b) => b.voiceover).join(' '); const id = newId('scr');
    this.d.db.prepare('DELETE FROM creative_scripts WHERE project_id=? AND iteration=?').run(projectId, iteration); // an uncritiqued leftover from an interrupted run
    this.d.db.prepare('INSERT INTO creative_scripts (id,project_id,concept_id,iteration,duration_sec,beats,caption,hashtags,cta,image_prompt,word_count,est_speech_sec,origin,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(id, projectId, conceptId, iteration, d, JSON.stringify(s.beats), s.caption, JSON.stringify(s.hashtags), s.cta, s.imagePrompt, words(vo), +(words(vo) / WORDS_PER_SEC).toFixed(1), origin, nowIso());
    this.d.db.prepare('UPDATE creative_projects SET current_script_id=? WHERE id=?').run(id, projectId);
    return this.sdto(this.d.db.prepare('SELECT * FROM creative_scripts WHERE id=?').get(id) as Record<string, any>);
  }
  private draftOf(s: ScriptDto): ScriptDraft { return { beats: s.beats, caption: s.caption, hashtags: s.hashtags, cta: s.cta, imagePrompt: s.imagePrompt }; }

  private async scriptAndCritique(projectId: string, brand: BrandDto, req: CreativeRequest, craft: CraftCtx, ctx: JobCtx, ownerNote: string | null) {
    const wf = craft.wf as string; let r = this.row(projectId)!; const iters = safeJson<IterationDto[]>(r.iterations, []);
    let concept = this.get(brand.id, projectId).concepts.find((c) => c.id === r.selected_concept_id); if (!concept) throw new OvelleError('missing_input', 'No concept selected');
    // Research / idea mode: write a full script for each of the top concepts and keep the one that wins in both reading orders.
    let firstDraft: ScriptDraft | null = null; let tourNote = '';
    if (req.mode && iters.length === 0 && !ownerNote) {
      const won = await this.tournament(projectId, brand, req, craft, ctx, concept);
      if (won) { concept = won.concept; firstDraft = won.draft; tourNote = won.note; r = this.row(projectId)!; }
    }
    if (concept.status !== 'selected') { this.d.db.prepare("UPDATE creative_concepts SET status='shortlisted' WHERE project_id=? AND status='selected'").run(projectId); this.d.db.prepare("UPDATE creative_concepts SET status='selected' WHERE id=?").run(concept.id); }
    let prev = r.current_script_id ? this.get(brand.id, projectId).scripts.find((s) => s.id === r.current_script_id) ?? null : null;
    let pendingIssues: CritiqueIssue[] = iters.at(-1)?.issues ?? [];
    const switched = prev && prev.conceptId !== concept.id;
    while (iters.length < MAX_ITERATIONS) {
      ctx.signal.throwIfAborted();
      const n = iters.length + 1;
      const reason = n === 1 ? (tourNote || `First script for “${concept.title}”`)
        : switched && ownerNote ? `Owner switched to “${concept.title}”: ${ownerNote}`
        : ownerNote && pendingIssues.length === 0 ? `Owner requested changes: ${ownerNote}`
        : `Revision ${n}: ${[ownerNote ? `owner — ${ownerNote}` : null, ...pendingIssues.filter((x) => x.severity !== 'minor').slice(0, 3).map((x) => `${x.area} — ${x.detail}`)].filter(Boolean).join('; ')}`;
      this.set(projectId, { status: 'scripting', stage: `script v${n}` });
      this.d.crew.work('mira', wf, 'working', n === 1 ? `Writing the script · ${concept.title}` : `Revising script (v${n})`);
      let draft = n === 1 && firstDraft ? firstDraft : await writeScriptDraft(craft, concept, n, n === 1 || (switched && !prev) || switched ? null : prev ? { previous: this.draftOf(prev), issues: pendingIssues, ownerNote } : null);
      // Last round: what the writer kept getting wrong after being told is fixed here, deterministically (live test: an invented
      // "subscribe and save 10%" came back in every rewrite and blocked production after the owner approved).
      if (n >= MAX_ITERATIONS) { const f = this.fixClaims(draft, req, brand, craft); if (f.changed.length) { draft = f.draft; this.d.crew.say(wf, 'mira', 'ava', 'info', `Last round: ${f.changed.join('; ')}`.slice(0, 600)); } }
      const script = this.saveScript(projectId, concept.id, n, req.durationSec ?? null, draft, 'critique');
      ctx.heartbeat(); this.d.crew.idle('mira');
      this.set(projectId, { status: 'critiquing', stage: `critique v${n}` });
      this.d.crew.work('ava', wf, 'reading', `Reviewing script v${n}`);
      const c = await critiqueDraft(craft, concept, draft);
      iters.push({ n, reason: reason.slice(0, 600), verdict: c.verdict, issues: c.issues, scriptId: script.id, createdAt: nowIso() });
      this.set(projectId, { iterations: iters, claims: c.claims, policy: this.policyFor(brand, req, concept.archetype, script) });
      this.d.crew.say(wf, 'ava', 'mira', 'feedback', c.verdict === 'approve' ? `Script v${n} passes.${c.issues.length ? ` ${c.issues.length} minor note(s) for the owner.` : ''}` : `Script v${n} needs work: ${c.issues.filter((x) => x.severity !== 'minor').slice(0, 3).map((x) => x.detail).join('; ')}`);
      this.d.crew.idle('ava');
      prev = script; pendingIssues = c.issues; ownerNote = null;
      if (c.verdict === 'approve') return;
      r = this.row(projectId)!;
    }
    // Limit reached: the owner sees the unresolved issues on the approval card rather than another silent loop.
    this.d.crew.say(wf, 'mira', 'ava', 'info', `We hit the ${MAX_ITERATIONS}-iteration limit. Sending the latest version to the owner with the open issues listed.`);
  }

  /** Remove the sentences that carry an unsupported claim, put the facts' wording back for contradicted attributes, and cut a greeting
   * from the opening line. */
  private fixClaims(draft: ScriptDraft, req: CreativeRequest, brand: BrandDto, craft: CraftCtx): { draft: ScriptDraft; changed: string[] } {
    const evidence = craft.pack.evidence.map((e) => e.label);
    const bad = ruleCheck({ durationSec: req.durationSec ?? null, ...draft }, req, brand, evidence, { competitors: craft.competitors }).claims.filter((c) => !c.supported);
    const flat = (t: string) => t.toLowerCase().replace(/[^a-z0-9%]+/g, ' ').trim();
    const badSet = bad.map((c) => flat(c.sentence)).filter((x) => x.length > 3); const changed: string[] = [];
    const clean = (t: string) => {
      if (!t) return t;
      const parts = t.match(/[^.!?]+[.!?]*\s*/g) ?? [t];
      const kept = parts.filter((p) => { const f = flat(p); const drop = !!f && badSet.some((b) => f.includes(b) || b.includes(f)); if (drop) changed.push(`removed “${p.trim().slice(0, 80)}” (unsupported claim)`); return !drop; });
      let out = kept.join('').trim();
      const al = alignAttributes(out, req, brand, evidence); if (al.changed.length) { out = al.text; changed.push(...al.changed); }
      return out;
    };
    const greet = (t: string, i: number) => { if (i) return t; const d = dropGreeting(t); if (d !== t) changed.push(`cut the warm-up from the opening line: “${t.slice(0, 60)}” → “${d.slice(0, 60)}”`); return d; };
    const next: ScriptDraft = { ...draft, beats: draft.beats.map((b, i) => ({ ...b, voiceover: greet(clean(b.voiceover), i), onScreen: greet(clean(b.onScreen), i) })), caption: clean(draft.caption), cta: clean(draft.cta) };
    return { draft: next, changed: [...new Set(changed)] };
  }

  /**
   * Script tournament: a full script for each shortlisted concept (up to 3). Each is checked by the rules and the attention checklist
   * and rewritten once if the rules find a blocker or major issue. Ava then ranks the finished scripts twice, the second time in
   * reverse order; a script wins only if it comes first both times. Otherwise the automatic checks break the tie. The runners-up are
   * kept, so the owner can swap one in before approving without paying for new writing.
   */
  private async tournament(projectId: string, brand: BrandDto, req: CreativeRequest, craft: CraftCtx, ctx: JobCtx, current: ConceptDto2): Promise<{ concept: ConceptDto2; draft: ScriptDraft; note: string } | null> {
    const existing = safeJson<ProjectCraft | null>(this.row(projectId)!.craft, null)?.tournament;
    const all = this.get(brand.id, projectId).concepts;
    const pool = [current, ...all.filter((c) => c.id !== current.id && (c.status === 'shortlisted' || c.status === 'selected')).sort((a, b) => b.score.total - a.score.total)].slice(0, 3);
    // Already decided (the job was interrupted after the comparison): go forward with the stored winner, nothing is written again.
    const decided = existing?.entries.find((e) => e.verdict === 'winner');
    if (decided) { const c = all.find((x) => x.id === decided.conceptId); if (c) return { concept: c, draft: decided.draft, note: `Best of ${existing!.entries.length} scripts: “${c.title}”. ${existing!.note}`.slice(0, 600) }; }
    if (pool.length < 2) return null;
    const wf = craft.wf as string; const evidence = craft.pack.evidence.map((e) => e.label);
    const rules = (c: ConceptDto2, d: ScriptDraft) => ruleCheck({ durationSec: req.durationSec ?? null, ...d }, req, brand, evidence, { competitors: craft.competitors, archetype: c.archetype, pastScripts: craft.pastScripts, outsideCopy: craft.outsideCopy }).issues;
    const weight = (xs: { severity: string }[]) => xs.reduce((a, x) => a + (x.severity === 'blocker' ? 100 : x.severity === 'major' ? 10 : 1), 0);
    type Cand = { c: ConceptDto2; draft: ScriptDraft; issues: CritiqueIssue[]; fixed: boolean; checklist: { passed: number; total: number } };
    let cands: Cand[] = [];
    // A resumed job reuses scripts already written for this tournament (they are stored with it) instead of paying for them again.
    if (existing?.entries.length) cands = existing.entries.flatMap((e) => { const c = pool.find((x) => x.id === e.conceptId); return c ? [{ c, draft: e.draft, issues: rules(c, e.draft), fixed: e.fixed, checklist: e.checklist }] : []; });
    const save = (t: Partial<ScriptTournament> & { entries: TournamentEntry[] }) => this.setCraft(projectId, { tournament: { judged: false, consistent: false, note: '', ...t } });
    const entryOf = (x: Cand, verdict: TournamentEntry['verdict'], why: string, ranks: number[] = []): TournamentEntry => {
      const cnt = (sev: string) => x.issues.filter((i) => i.severity === sev).length;
      return { conceptId: x.c.id, title: x.c.title, hook: x.c.hook, draft: x.draft, issues: { blocker: cnt('blocker'), major: cnt('major'), minor: cnt('minor'), top: x.issues.filter((i) => i.severity !== 'minor').slice(0, 3).map((i) => i.detail.slice(0, 160)) }, checklist: x.checklist, fixed: x.fixed, ranks, verdict, why, usedAt: null };
    };
    this.set(projectId, { status: 'scripting', stage: 'scripts · tournament' });
    for (const [i, c] of pool.entries()) {
      if (cands.some((x) => x.c.id === c.id)) continue;
      ctx.signal.throwIfAborted();
      this.d.crew.work('mira', wf, 'working', `Script ${i + 1} of ${pool.length} · ${c.title}`);
      try {
        let draft = await writeScriptDraft(craft, c, 1, null); let issues = rules(c, draft); let fixed = false;
        if (issues.some((x) => x.severity !== 'minor')) {
          this.d.crew.work('mira', wf, 'working', `Fixing script ${i + 1} · ${c.title}`);
          const d2 = await writeScriptDraft(craft, c, 2, { previous: draft, issues: issues.filter((x) => x.severity !== 'minor'), ownerNote: null }); const i2 = rules(c, d2);
          if (weight(i2) <= weight(issues)) { draft = d2; issues = i2; fixed = true; }
        }
        const rv = retentionReview({ durationSec: req.durationSec ?? null, ...draft }, req, c);
        cands.push({ c, draft, issues, fixed, checklist: { passed: rv.passed, total: rv.total } });
        save({ entries: cands.map((x) => entryOf(x, 'runner_up', 'Waiting for Ava to compare the scripts')) });
      } catch (e) {
        if (isAbort(e) || ctx.signal.aborted || this.capOf(e)) throw e;
        this.d.crew.say(wf, 'mira', 'ava', 'info', `Couldn't write a script for “${c.title}” (${(e as Error).message.slice(0, 120)}); it sits this round out.`);
      } finally { this.d.crew.idle('mira'); ctx.heartbeat(); }
    }
    if (!cands.length) return null;
    const blocked = (x: Cand) => x.issues.some((i) => i.severity === 'blocker');
    const field = cands.filter((x) => !blocked(x)).length ? cands.filter((x) => !blocked(x)) : cands;
    const letters = field.map((_, i) => String.fromCharCode(65 + i));
    const ranksOf = new Map<string, number[]>(); const whys = new Map<string, string>(); let judged = false; let consistent = false; let note = '';
    if (field.length >= 2) {
      this.set(projectId, { status: 'critiquing', stage: 'scripts · comparing' });
      this.d.crew.work('ava', wf, 'reading', `Comparing ${field.length} scripts`);
      const input = field.map((x, i) => ({ id: letters[i], title: x.c.title, draft: x.draft, checks: x.issues.filter((k) => k.severity !== 'minor').map((k) => k.detail).join('; ').slice(0, 400) }));
      try {
        const fwd = await compareScripts(craft, input); const back = await compareScripts(craft, [...input].reverse());
        for (const [k, o] of [fwd, back].entries()) letters.forEach((l) => { const pos = o.order.indexOf(l); const list = ranksOf.get(l) ?? []; list[k] = pos >= 0 ? pos + 1 : field.length; ranksOf.set(l, list); if (o.why[l] && !whys.has(l)) whys.set(l, o.why[l]); });
        judged = fwd.order.length > 0 && back.order.length > 0; consistent = judged && fwd.order[0] === back.order[0];
      } catch (e) {
        if (isAbort(e) || ctx.signal.aborted || this.capOf(e)) throw e;
        note = `Ava's comparison could not run (${(e as Error).message.slice(0, 120)}), so the automatic checks picked the winner.`;
      } finally { this.d.crew.idle('ava'); }
    }
    const avg = (l: string) => { const r = ranksOf.get(l) ?? []; return r.length ? r.reduce((a, b) => a + b, 0) / r.length : field.length; };
    const ratio = (x: Cand) => (x.checklist.total ? x.checklist.passed / x.checklist.total : 0);
    const order = field.map((x, i) => ({ x, l: letters[i] })).sort((a, b) => consistent ? (avg(a.l) - avg(b.l)) || (weight(a.x.issues) - weight(b.x.issues))
      : (weight(a.x.issues) - weight(b.x.issues)) || (ratio(b.x) - ratio(a.x)) || (avg(a.l) - avg(b.l)) || (b.x.c.score.total - a.x.c.score.total));
    const win = order[0].x;
    if (!note) note = field.length < 2 ? (cands.length > 1 ? 'Only one script passed the automatic checks, so it goes forward; the others still had a blocker after one fix.' : 'Only one script could be written.')
      : consistent ? `Ava ranked the scripts twice, the second time in reverse order, and “${win.c.title}” came first both times.`
      : judged ? `Ava's first pick changed when the reading order was reversed, so the automatic checks (fewest open issues, then the attention checklist) broke the tie.` : note;
    const entries = cands.map((x) => {
      const l = letters[field.indexOf(x)]; const ranks = l ? ranksOf.get(l) ?? [] : [];
      if (x === win) return entryOf(x, 'winner', `${whys.get(l) ? `${whys.get(l)} ` : ''}${x.issues.some((i) => i.severity !== 'minor') ? `Open issues go to the critique round: ${x.issues.filter((i) => i.severity !== 'minor').slice(0, 2).map((i) => i.detail).join('; ').slice(0, 200)}.` : 'No blocker or major issue left after the checks.'}`, ranks);
      if (!l) return entryOf(x, 'out', `Still had a blocker after one fix: ${x.issues.find((i) => i.severity === 'blocker')?.detail.slice(0, 200) ?? ''}`);
      return entryOf(x, 'runner_up', `${whys.get(l) ?? ''}${ranks.length ? ` Ranked ${ranks.join(' and ')} of ${field.length}.` : ''} ${weight(x.issues) > weight(win.issues) ? `More open issues than the winner (${x.issues.filter((i) => i.severity !== 'minor').length} vs ${win.issues.filter((i) => i.severity !== 'minor').length}).` : ''}`.trim(), ranks);
    });
    save({ entries, judged, consistent, note: `${note} Best by our checks, not a prediction of views.` });
    if (win.c.id !== current.id) {
      this.d.db.prepare("UPDATE creative_concepts SET status='shortlisted' WHERE project_id=? AND status='selected'").run(projectId);
      this.d.db.prepare("UPDATE creative_concepts SET status='selected' WHERE id=?").run(win.c.id);
      this.d.db.prepare('UPDATE creative_projects SET selected_concept_id=? WHERE id=?').run(win.c.id, projectId);
    }
    this.d.crew.say(wf, 'ava', 'mira', 'feedback', `${note} Going forward with “${win.c.title}”.${cands.length > 1 ? ' The other scripts are kept for the owner.' : ''}`);
    const concept = this.get(brand.id, projectId).concepts.find((c) => c.id === win.c.id)!;
    return { concept, draft: win.draft, note: `Best of ${cands.length} scripts: “${win.c.title}”. ${note}`.slice(0, 600) };
  }

  /**
   * Swap a runner-up script from the tournament in before approving. No model call and no charge: the stored script is saved as a new
   * version, the automatic checks run on it again, and the approval request is replaced (the old one can no longer be approved).
   */
  useCandidate(brandId: string, id: string, conceptId: string): CreativeProjectDto {
    const p = this.get(brandId, id);
    if (p.status !== 'awaiting_approval' || !p.approvalId) throw new OvelleError('bad_request', `Scripts can be swapped while the project waits for your approval (this one is ${STATUS_WORDS[p.status] ?? p.status})`);
    const t = p.craft?.tournament; const e = t?.entries.find((x) => x.conceptId === conceptId);
    if (!t || !e) throw new OvelleError('missing_input', 'That script is not one of this project\'s compared scripts');
    if (e.issues.blocker > 0) throw new OvelleError('bad_request', `That script failed a hard check and cannot be used: ${e.issues.top[0] ?? 'see the comparison'}`);
    if (e.conceptId === p.concepts.find((c) => c.status === 'selected')?.id && p.script && JSON.stringify(p.script.beats) === JSON.stringify(e.draft.beats)) throw new OvelleError('bad_request', 'That script is already the current one');
    const concept = p.concepts.find((c) => c.id === conceptId); if (!concept) throw new OvelleError('missing_input', 'Concept not found in this project');
    const brand = this.d.brands.require(brandId); const r = this.row(id)!; const wf = r.workflow_id as string;
    const pack: Pack = { evidence: p.evidencePack?.evidence ?? [], text: '', gaps: [], brandAssets: [] };
    const craft = this.craft(brand, p.request, pack, wf, new AbortController().signal, id);
    this.d.db.prepare("UPDATE creative_concepts SET status='shortlisted' WHERE project_id=? AND status='selected'").run(id);
    this.d.db.prepare("UPDATE creative_concepts SET status='selected' WHERE id=?").run(conceptId);
    this.d.db.prepare('UPDATE creative_projects SET selected_concept_id=? WHERE id=?').run(conceptId, id);
    const iteration = Math.max(0, ...p.scripts.map((x) => x.iteration)) + 1;
    const script = this.saveScript(id, conceptId, iteration, p.request.durationSec ?? null, e.draft, 'critique');
    const rc = ruleCheck({ durationSec: p.request.durationSec ?? null, ...e.draft }, p.request, brand, pack.evidence.map((x) => x.label), { competitors: craft.competitors, archetype: concept.archetype, pastScripts: craft.pastScripts, outsideCopy: craft.outsideCopy });
    const iters = [...p.iterations, { n: p.iterations.length + 1, reason: `You swapped in the script for “${concept.title}” from the comparison (no new writing, no extra cost). The automatic checks ran again.`, verdict: (rc.issues.some((x) => x.severity !== 'minor') ? 'revise' : 'approve') as IterationDto['verdict'], issues: rc.issues, scriptId: script.id, createdAt: nowIso() }];
    this.set(id, { iterations: iters, claims: rc.claims, policy: this.policyFor(brand, p.request, concept.archetype, script) });
    this.setCraft(id, { tournament: { ...t, entries: t.entries.map((x) => x.conceptId === conceptId ? { ...x, usedAt: nowIso() } : x) } });
    this.d.feedback.record(brandId, { projectId: id, conceptId, kind: 'switched', note: `Picked the compared script “${concept.title}” instead`, context: { conceptTitle: concept.title, hook: concept.hook, archetype: concept.archetype } });
    this.d.crew.say(wf, 'mira', 'ava', 'info', `The owner picked the script for “${concept.title}” from the comparison. Checks re-run${rc.issues.some((x) => x.severity !== 'minor') ? `: ${rc.issues.filter((x) => x.severity !== 'minor').map((x) => x.detail).join('; ').slice(0, 200)}` : ', no open issues'}.`);
    const prev = p.approvalId; this.set(id, { approval_id: null }); if (prev && this.d.approvals.get(prev)?.status === 'pending') this.d.approvals.resolve(prev, 'reject', 'Superseded: the owner picked another compared script');
    this.requestApproval(id, brand, p.request);
    return this.get(brandId, id);
  }

  /** Platform policy, rights and AI-label findings for the current script and production plan. */
  private policyFor(brand: BrandDto, req: CreativeRequest, archetype: string | null, s: ScriptDto): PolicyFinding[] {
    const plan = this.productionPlan(req, brand.id, s);
    const music = req.musicAssetId ? (() => { try { const a = this.d.media.asset(brand.id, req.musicAssetId!); return { title: a.filename, rightsConfirmed: a.rightsConfirmed }; } catch { return null; } })() : null;
    return [...policyCheck({ platform: req.platform, caption: s.caption, beats: s.beats, hashtags: s.hashtags, brief: req.brief, archetype, category: brand.category, generated: plan.filter((x) => x.source === 'generate' && x.adapter).map((x) => ({ kind: x.kind })), music, brandAssets: [] }).findings, ...ugcPolicy(req), ...themePolicy(req)];
  }
  private openIssues(p: CreativeProjectDto, brand: BrandDto): CritiqueIssue[] {
    if (p.script?.origin === 'edit') return ruleCheck({ ...p.script, durationSec: p.request.durationSec ?? null }, p.request, brand, (p.evidencePack?.evidence ?? []).map((e) => e.label)).issues.filter((x) => x.severity !== 'minor');
    return (p.iterations.at(-1)?.issues ?? []).filter((x) => x.severity !== 'minor');
  }

  private requestApproval(projectId: string, brand: BrandDto, req: CreativeRequest, opts: { restage?: string[]; note?: string } = {}) {
    const p = this.get(brand.id, projectId); const preset = presetOf(req.preset)!;
    const plan = this.productionPlan(req, brand.id, p.script).filter((x) => !opts.restage || opts.restage.includes(x.slot));
    const unresolved = this.openIssues(p, brand); const blocked = p.claims.filter((c) => !c.supported);
    const paid = plan.filter((x) => x.source === 'generate' && x.adapter); const est = paid.reduce((a, x) => a + x.estUsd, 0); const regen = this.d.settings.get().visionRegenerations;
    const creditItems = paid.filter((x) => x.adapter!.unit === 'credits'); const estCr = creditSum(plan); const balance = this.hfSrc().status.credits; const usedCr = this.d.spend.projectCredits(projectId);
    const creditLine = creditItems.length ? `Higgsfield credits ≈ ${estCr != null ? Math.ceil(estCr) : '? (checked with Higgsfield before each clip starts)'} for ${creditItems.length} clip${creditItems.length > 1 ? 's' : ''}${balance != null ? ` (you have ${Math.floor(balance)})` : ''}${regen ? `, plus up to ${regen} automatic re-generation(s) per clip that fails the vision check` : ''}. Paid from your subscription, not API billing.${usedCr ? ` Used so far ≈ ${Math.ceil(usedCr)}.` : ''}${req.creditCap != null ? ` Your cap for this video: ${req.creditCap} credits.` : ''}` : '';
    const line = (x: PlanSlot) => x.source === 'brand' ? `${x.slot}: your asset “${x.brandAsset!.filename}” (free)` : x.source === 'assemble' ? (x.adapter === null && x.reason.startsWith('SKIP') ? `${x.kind}: SKIPPED — ${x.reason.slice(5)}` : `${x.slot}: assembled locally with FFmpeg from the clips${req.deliverables.includes('voiceover') ? ', voice-over' : ''}${req.musicAssetId ? ', your music' : ''} and burned-in captions (free)`)
      : x.source === 'resize' ? `${x.slot}: resized locally (free)` : x.adapter ? (x.adapter.unit === 'credits' ? `${x.kind} via ${x.adapter.label} (${x.estCredits != null ? `≈ ${Math.ceil(x.estCredits)} credits` : 'credits checked before it starts'})` : `${x.kind} via ${x.adapter.label} (${x.adapter.estCostUsd})`) : `${x.kind}: SKIPPED — ${x.reason}`;
    const planKey = createHash('sha256').update(JSON.stringify([p.script?.id, p.concepts.find((c) => c.status === 'selected')?.id, opts.restage ?? null, plan.map((x) => [x.slot, x.source, x.adapter?.id ?? null, +x.estUsd.toFixed(4), x.brandAsset?.id ?? null, ...(x.estCredits != null ? [+x.estCredits.toFixed(2)] : [])])])).digest('hex').slice(0, 16);
    // The same plan asked again after its approval was decided (a second "Retry parts" with the same failed clips) needs a fresh
    // approval: reusing the decided one left the project waiting on an approval that could not be answered (live test). Identical
    // requests while one is still pending share it, so a double click cannot open two.
    const baseKey = `studio:${projectId}:${p.script?.id ?? p.iterations.length}${opts.restage ? ':restage' : ''}:${planKey}`;
    const decided = (this.d.db.prepare("SELECT COUNT(*) n FROM approval_requests WHERE (dedupe_key=? OR dedupe_key LIKE ?) AND status!='pending'").get(baseKey, `${baseKey}:again%`) as { n: number }).n;
    const a = this.d.approvals.request({ workflowId: p.workflowId, agentId: 'mira', kind: 'tool_action', dedupeKey: decided ? `${baseKey}:again${decided}` : baseKey,
      title: `${blocked.length ? 'BLOCKED claims — ' : ''}${opts.restage ? 'Re-produce changed parts of' : 'Produce'} “${p.title}” for ${req.platform} (${preset.width}×${preset.height})`,
      description: [opts.note ?? '', `Concept: ${p.concepts.find((c) => c.status === 'selected')?.title ?? '—'}`, `Script v${p.script?.iteration ?? '?'}${p.script?.origin === 'edit' ? ' (your edit)' : ''} after ${p.iterations.length} critique round(s).`,
        `${opts.restage ? 'Only these parts are re-made' : 'Paid generation on approval'}: ${groupLines(plan.map(line)).join('; ') || 'nothing (text-only change)'}.`,
        req.deliverables.includes('video') && !req.deliverables.includes('voiceover') && p.script?.beats.some((b) => b.voiceover.trim()) ? 'No voice-over: Voice-over was not selected, so the script’s spoken lines appear only as captions.' : '',
        creditLine,
        paid.length > creditItems.length ? `Estimated media cost ≈ $${est.toFixed(2)}${regen ? `, plus up to ${regen} automatic re-generation(s) per slot that fails the vision check` : ''}. Spent so far ≈ $${p.spentUsd.toFixed(2)}${p.budgetUsd ? ` of the $${p.budgetUsd.toFixed(2)} project cap` : ''}.` : '',
        blocked.length ? `Production is blocked until these claims are removed or supported by evidence (approving sends the script back for revision): ${blocked.map((c) => `[${c.category}] “${c.sentence.slice(0, 100)}”`).join('; ')}` : '',
        p.script?.origin !== 'edit' && p.iterations.at(-1)?.verdict === 'revise' ? `The critic still recommends changes after ${p.iterations.length} round(s). This script is NOT yet judged ready: read the open issues, then approve it as it is, edit it, or ask for another revision.` : '',
        unresolved.length ? `Unresolved issues: ${unresolved.map((x) => x.detail).join('; ')}` : 'No open blocker or major issues.',
        p.script?.review?.total ? `Attention checklist: ${p.script.review.passed} of ${p.script.review.total} passed${p.script.review.checks.some((c) => c.status === 'fail') ? ` — not yet: ${p.script.review.checks.filter((c) => c.status === 'fail').map((c) => c.label.toLowerCase()).join('; ')}` : ''}. (A checklist, not a prediction of views.)` : '',
        p.policy.length ? `Policy: ${p.policy.map((f) => `${f.detail} ${f.fix}`).join(' ')}` : ''].filter(Boolean).join('\n'),
      proposedAction: { studioProjectId: projectId, scriptId: p.script?.id ?? null, conceptId: p.concepts.find((c) => c.status === 'selected')?.id ?? null, planKey, deliverables: req.deliverables, restage: opts.restage ?? null, providers: plan.map((x) => ({ kind: x.kind, slot: x.slot, source: x.source, provider: x.adapter?.id ?? null, estUsd: x.estUsd, ...(x.estCredits != null ? { estCredits: x.estCredits } : {}), missing: x.missing.map((m) => m.envKey) })) } });
    this.set(projectId, { status: 'awaiting_approval', stage: 'approval', approval_id: a.id });
    this.d.crew.work('mira', p.workflowId, 'waiting_approval', `Waiting for your approval · ${p.title}`);
  }

  /* ───────── production plan ───────── */
  /** Brand assets the owner confirmed rights for, best match to a visual first (own assets are used before paying for generation). */
  private brandMatch(brandId: string, visual: string, kinds: ('image' | 'video')[], used: Set<string>) {
    const want = new Set(tokens(visual)); if (!want.size) return null;
    const rows = this.d.db.prepare('SELECT id, filename, path, mime, tags FROM media_assets WHERE brand_id=? AND rights_confirmed=1').all(brandId) as { id: string; filename: string; path: string; mime: string; tags: string }[];
    const scored = rows.filter((r) => !used.has(r.id) && kinds.some((k) => r.mime.startsWith(`${k}/`)) && fs.existsSync(r.path))
      .map((r) => ({ r, s: overlap(tokens(`${r.filename.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ')} ${safeJson<string[]>(r.tags, []).join(' ')}`), want) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
    return scored[0] ? { id: scored[0].r.id, filename: scored[0].r.filename, path: scored[0].r.path, mime: scored[0].r.mime } : null;
  }
  /**
   * The owner's product photos for a UGC project, in the owner's order. With `strict` (on create) a photo that is missing, not an image
   * or not confirmed as the owner's own is an error: the photos are sent to the image/video provider as references.
   */
  /** The owner's confirmed product photos (uploaded, or found on the brand's website and confirmed), website ones first, newest first. */
  confirmedProductPhotos(brandId: string, max = 2): { id: string; filename: string; path: string; mime: string; tags: string[] }[] {
    const rows = this.d.db.prepare("SELECT id, filename, path, mime, origin, tags FROM media_assets WHERE brand_id=? AND rights_confirmed=1 AND mime IN ('image/jpeg','image/png','image/webp') ORDER BY CASE origin WHEN 'website' THEN 0 ELSE 1 END, created_at DESC").all(brandId) as { id: string; filename: string; path: string; mime: string; tags: string | null }[];
    return rows.filter((r) => safeJson<string[]>(r.tags, []).includes('product') && fs.existsSync(r.path)).slice(0, max).map(({ id, filename, path: p, mime, tags }) => ({ id, filename, path: p, mime, tags: safeJson<string[]>(tags, []) }));
  }
  /** Product photos found on the brand's website that the owner has not confirmed yet. */
  unconfirmedSitePhotos(brandId: string): number {
    return (this.d.db.prepare("SELECT COUNT(*) n FROM media_assets WHERE brand_id=? AND origin='website' AND rights_confirmed=0").get(brandId) as { n: number }).n;
  }
  productPhotos(brandId: string, req: CreativeRequest, strict = false): { id: string; filename: string; path: string; mime: string }[] {
    if (!req.ugc) return [];
    const out: { id: string; filename: string; path: string; mime: string }[] = [];
    for (const id of [...new Set(req.ugc.productAssetIds)]) {
      let a; try { a = this.d.media.asset(brandId, id); } catch (e) { if (strict) throw e; continue; }
      if (!a.mime.startsWith('image/')) { if (strict) throw new OvelleError('bad_request', `“${a.filename}” is not an image. Product photos must be JPG, PNG or WebP.`); continue; }
      if (!a.rightsConfirmed) { if (strict) throw new OvelleError('missing_input', `Confirm that “${a.filename}” is a photo of your own product before it is sent to an image or video provider.`); continue; }
      out.push({ id: a.id, filename: a.filename, path: a.path, mime: a.mime });
    }
    return out;
  }
  /** Product photos too small to hold up in a full-frame video (name and size), read from the file header. */
  smallPhotos(brandId: string, req: CreativeRequest): string[] {
    return this.productPhotos(brandId, req).flatMap((p) => { const d = imageSizeOfFile(p.path); return d && Math.min(d.width, d.height) < MIN_PRODUCT_SIDE ? [`“${p.filename}” (${d.width}×${d.height})`] : []; });
  }
  /** The latest script of each earlier project of this brand, plus its own collected posts, for the repeat check. */
  pastScripts(brandId: string, exclude: string | null): { label: string; text: string }[] {
    const rows = this.d.db.prepare(`SELECT p.title, s.beats, s.caption FROM creative_projects p JOIN creative_scripts s ON s.id = p.current_script_id WHERE p.brand_id=? AND p.id<>? ORDER BY p.created_at DESC LIMIT 60`).all(brandId, exclude ?? '') as { title: string; beats: string; caption: string }[];
    const posts = this.d.db.prepare("SELECT platform, caption FROM content_items WHERE brand_id=? AND caption IS NOT NULL AND length(caption) > 40 ORDER BY published_at DESC LIMIT 300").all(brandId) as { platform: string; caption: string }[];
    return [...rows.map((r) => ({ label: r.title, text: `${safeJson<{ voiceover?: string }[]>(r.beats, []).map((b) => b.voiceover ?? '').join(' ')} ${r.caption}` })), ...posts.map((p) => ({ label: `your ${p.platform} post`, text: p.caption }))];
  }
  /** Other people's wording this brand saved as references (inspiration, often competitors' posts). */
  outsideCopy(brandId: string): { label: string; text: string }[] {
    const refs = this.d.db.prepare('SELECT title, note FROM creative_references WHERE brand_id=? LIMIT 200').all(brandId) as { title: string; note: string }[];
    return refs.map((r) => ({ label: r.title, text: r.note }));
  }
  /** Which source makes each deliverable — your asset, a paid provider, local assembly or a resize — decided before approval. */
  /**
   * Fit to credits: when the planned clips would cost more Higgsfield credits than the account has, plan as many 5-second clips as
   * the credits cover (at least one) and spread the script's beats over them in order; assembly plays each clip on and loops it, and
   * the full voice-over and captions are kept. Fixed at approval (req.creditFit), so the plan does not shrink as credits are spent.
   * Only when every clip would be generated (no own assets mixed in). Returns null when nothing needs to change or it cannot fit.
   */
  private fitClipsToCredits(scenes: PlanSlot[], beatCount: number, preset: { width: number; height: number }, req: CreativeRequest): PlanSlot[] | null {
    if (!req.fitToCredits && !req.creditFit) return null;
    const gens = scenes.filter((x) => x.source === 'generate' && x.adapter?.unit === 'credits');
    if (!gens.length || gens.length !== scenes.length) return null;
    const a = gens[0].adapter!; const cap = a.capabilities;
    const sec = req.creditFit?.sec ?? Math.max(cap.minDurationSec ?? 1, Math.min(cap.maxDurationSec ?? 5, 5));
    const mr: MediaRequest = { kind: 'video', prompt: '', width: preset.width, height: preset.height, durationSec: sec };
    const per = estimateCredits(a, mr, this.hfSrc());
    let clips: number;
    if (req.creditFit) clips = req.creditFit.clips;
    else {
      const balance = this.hfSrc().status.credits; const total = creditSum(gens);
      if (balance == null || total == null || total <= balance || per == null || per <= 0) return null;
      clips = Math.min(8, Math.floor(balance / per));
      if (clips < 1) return null; // not even one clip fits: preflight says so
    }
    const was = gens.length; const perBeat = gens.some((x) => x.beats?.length);
    if (perBeat && beatCount) clips = Math.min(clips, beatCount); // a clip no beat plays would waste credits
    return Array.from({ length: clips }, (_, i) => {
      const group = beatCount ? Array.from({ length: beatCount }, (_, k) => k).filter((k) => Math.min(clips - 1, Math.floor((k * clips) / beatCount)) === i) : [];
      return { ...gens[Math.min(i, gens.length - 1)], slot: `clip-${i + 1}`, sec, beat: group[0] ?? i, beats: perBeat && group.length ? group : undefined,
        estUsd: estimateUsd(a, mr), estCredits: per,
        reason: `Fitted to your credits: ${clips} × ${sec}s clip${clips > 1 ? 's' : ''} instead of ${was}, reused across the whole script (full voice-over kept)` };
    });
  }
  productionPlan(req: CreativeRequest, brandId?: string, script?: ScriptDto | null): PlanSlot[] {
    const preset = presetOf(req.preset)!; const defaults = this.d.settings.get().jobModelDefaults ?? {}; const own = req.useBrandAssets !== false && !!brandId;
    // UGC product photos are references for generation, not finished shots, so the "your own assets first" matching skips them.
    const products = brandId ? this.productPhotos(brandId, req) : []; const used = new Set<string>(products.map((x) => x.id));
    const sel = (kind: MediaKind) => this.d.generator.select({ kind, prompt: '', width: preset.width, height: preset.height, durationSec: req.durationSec ?? undefined }, req.providerPrefs?.[kind as 'image' | 'video' | 'audio'] ?? defaults[kind] ?? null);
    const gen = (kind: MediaKind, slot: string, deliverable: string, extra: Partial<PlanSlot> = {}): PlanSlot => { const s = sel(kind); const mr: MediaRequest = { kind, prompt: '', width: preset.width, height: preset.height, durationSec: req.durationSec ?? undefined, text: script?.beats.map((b) => b.voiceover).join(' ') }; return { kind, slot, deliverable, source: 'generate', ...s, estUsd: s.adapter ? estimateUsd(s.adapter, mr) : 0, ...(s.adapter?.unit === 'credits' ? { estCredits: estimateCredits(s.adapter, mr, this.hfSrc()) } : {}), ...extra }; };
    const ownOr = (kind: 'image' | 'video', slot: string, deliverable: string, visual: string, kinds: ('image' | 'video')[], beat?: number): PlanSlot => {
      const m = own ? this.brandMatch(brandId!, visual, kinds, used) : null;
      if (m) { used.add(m.id); return { kind: m.mime.startsWith('video/') ? 'video' : 'image', slot, deliverable, source: 'brand', adapter: null, missing: [], reason: 'Your own asset matches this shot', estUsd: 0, brandAsset: m, beat }; }
      return gen(kind, slot, deliverable, { beat });
    };
    const beats = script?.beats ?? []; const out: PlanSlot[] = [];
    for (const dlv of req.deliverables) {
      if (dlv === 'image') out.push(ownOr('image', 'image', dlv, script?.imagePrompt ?? beats[0]?.visual ?? '', ['image']));
      if (dlv === 'carousel') for (let i = 1; i <= 3; i++) out.push(ownOr('image', `slide-${i}`, dlv, beats[i - 1]?.visual ?? script?.imagePrompt ?? '', ['image'], i - 1));
      if (dlv === 'video') {
        const v = sel('video'); const maxD = v.adapter?.capabilities.maxDurationSec ?? req.durationSec ?? 8;
        const sceneBeats = beats.length ? beats.slice(0, 6) : [{ visual: script?.imagePrompt ?? '' }];
        const scenes: PlanSlot[] = [];
        if (v.adapter && req.shots === 'per_beat') {
          const cap = v.adapter.capabilities; const minD = cap.minDurationSec ?? 1; const total = req.durationSec ?? maxD;
          // Before the script exists (the estimate on the New video screen) assume a shot every ~4 seconds.
          const groups = beats.length ? shotGroups(beats, minD, maxD, 8) : (() => { const n = Math.min(8, Math.max(1, Math.round(total / 4))); return Array.from({ length: n }, (_, i) => ({ beats: [i], sec: Math.max(minD, Math.min(maxD, Math.ceil(total / n))) })); })();
          groups.forEach((g, i) => { const vis = g.beats.map((k) => beats[k]?.visual ?? '').filter(Boolean).join(' '); scenes.push({ ...ownOr('video', `clip-${i + 1}`, dlv, vis || script?.imagePrompt || '', ['video'], g.beats[0]), beats: beats.length ? g.beats : undefined, sec: g.sec }); });
        } else if (v.adapter) {
          const n = Math.min(4, Math.max(1, Math.ceil((req.durationSec ?? maxD) / maxD)));
          for (let i = 1; i <= n; i++) { const b = sceneBeats[Math.min(sceneBeats.length - 1, Math.floor(((i - 1) * sceneBeats.length) / n))]; scenes.push(ownOr('video', `clip-${i}`, dlv, b?.visual ?? '', ['video'], i - 1)); }
        } else if (own) sceneBeats.forEach((b, i) => { const m = this.brandMatch(brandId!, b.visual ?? '', ['video', 'image'], used); if (m) { used.add(m.id); scenes.push({ kind: m.mime.startsWith('video/') ? 'video' : 'image', slot: `scene-${i + 1}`, deliverable: dlv, source: 'brand', adapter: null, missing: [], reason: 'Your own asset matches this scene', estUsd: 0, brandAsset: m, beat: i }); } });
        // No video provider: a UGC project still gets a video, made from the owner's product photos (slow zoom, voice-over, captions).
        if (!v.adapter && products.length && this.d.media.ffmpeg) {
          const have = new Set(scenes.map((x) => x.beat));
          sceneBeats.forEach((_, i) => { if (have.has(i)) return; const m = products[i % products.length]; scenes.push({ kind: 'image', slot: `scene-${i + 1}`, deliverable: dlv, source: 'brand', adapter: null, missing: [], reason: 'Your product photo (no video provider is set up)', estUsd: 0, brandAsset: m, beat: i }); });
          scenes.sort((a, b) => (a.beat ?? 0) - (b.beat ?? 0));
        }
        if (!scenes.length) { out.push({ kind: 'video', slot: 'video', deliverable: dlv, source: 'generate', ...v, estUsd: 0 }); continue; }
        const per = Math.ceil((req.durationSec ?? maxD) / scenes.length);
        for (const c of scenes) if (c.source === 'generate' && c.adapter) { const cap = c.adapter.capabilities; const mr: MediaRequest = { kind: 'video', prompt: '', width: preset.width, height: preset.height, durationSec: c.sec ?? Math.max(cap.minDurationSec ?? 1, Math.min(cap.maxDurationSec ?? per, per)) }; c.estUsd = estimateUsd(c.adapter, mr); if (c.adapter.unit === 'credits') c.estCredits = estimateCredits(c.adapter, mr, this.hfSrc()); }
        const fitted = this.fitClipsToCredits(scenes, beats.length, preset, req);
        if (fitted) scenes.splice(0, scenes.length, ...fitted);
        out.push(...scenes);
        out.push(this.d.media.ffmpeg ? { kind: 'video', slot: 'video', deliverable: dlv, source: 'assemble', adapter: null, missing: [], reason: 'Assembled locally with FFmpeg', estUsd: 0 } : { kind: 'video', slot: 'video', deliverable: dlv, source: 'assemble', adapter: null, missing: [], reason: 'SKIP FFmpeg is not installed, so clips cannot be joined into one video', estUsd: 0 });
      }
      if (dlv === 'voiceover') out.push(gen('audio', 'voiceover', dlv));
    }
    const main = req.deliverables.includes('video') ? 'video' : req.deliverables.includes('image') ? 'image' : req.deliverables.includes('carousel') ? 'slide-1' : null;
    if (main) for (const x of (req.extraPresets ?? []).filter((k) => k !== req.preset && presetOf(k))) out.push({ kind: main === 'video' ? 'video' : 'image', slot: `${main}@${x}`, deliverable: 'resize', source: 'resize', adapter: null, missing: [], reason: `Resized to ${presetOf(x)!.label}`, estUsd: 0, preset: x });
    return out;
  }

  /* ───────── produce job: own assets → paid media (+vision QA, targeted re-generation) → assembly → resizes → QA → report ───────── */
  async produce(p: { projectId: string; resume?: boolean; confirmUncertain?: string[] }, ctx: JobCtx) {
    const r = this.row(p.projectId); if (!r) return { missing: true };
    if (r.status !== 'producing' && r.status !== 'qa') return { skipped: r.status };
    if (r.job_id && ctx.job?.id && r.job_id !== ctx.job.id) return { stale: true }; // a newer job owns this project now
    const a = r.approval_id ? this.d.approvals.get(r.approval_id) : null;
    if (!a || a.status !== 'approved') { this.set(p.projectId, { status: 'failed', error: 'No valid approval on record — refusing to generate paid media' }); return { refused: true }; }
    const pa = a.proposedAction as { scriptId?: string; conceptId?: string | null; restage?: string[] | null; providers?: { slot: string; source: string; provider: string | null; estUsd: number; estCredits?: number }[] };
    if (pa.scriptId !== r.current_script_id || (pa.conceptId !== undefined && pa.conceptId !== r.selected_concept_id)) { this.set(p.projectId, { status: 'failed', error: 'The script or concept changed after approval, so nothing was generated. Press Retry to ask for approval again.' }); return { refused: 'changed' }; }
    const brand = this.d.brands.require(r.brand_id); const req = safeJson<CreativeRequest>(r.request, {} as CreativeRequest); const preset = presetOf(req.preset)!; const wf = r.workflow_id as string;
    const proj = this.get(brand.id, p.projectId); const script = proj.script!; const concept = proj.concepts.find((c) => c.id === r.selected_concept_id)!;
    const outDir = path.join(this.d.dataDir, 'media', 'generated', brand.id, p.projectId);
    const regenMax = this.d.settings.get().visionRegenerations ?? 1;
    // UGC: the owner's product photos go first, so a provider that takes fewer references still sees the product.
    const products = this.productPhotos(brand.id, req); const productIds = new Set(products.map((x) => x.id));
    const refs = [...products.map((x) => ({ path: x.path, mime: x.mime })), ...(req.referenceAssetIds ?? []).filter((id) => !productIds.has(id)).map((id) => { try { const x = this.d.media.asset(brand.id, id); return x.mime.startsWith('image/') ? { path: x.path, mime: x.mime } : null; } catch { return null; } }).filter((x): x is { path: string; mime: string } => !!x)].slice(0, 4);
    // No photos picked in the brief: the owner's confirmed product photos (uploaded or from the website) guide the product shots, so
    // the real product and label are copied rather than invented. Never unconfirmed ones.
    const autoProducts = !products.length && !(req.referenceAssetIds?.length) && req.useBrandAssets !== false ? this.confirmedProductPhotos(brand.id, 12) : [];
    const explicitRefs = products.length + (req.referenceAssetIds?.length ?? 0);
    /** The confirmed product photos for one shot: the photo of the product the shot names (live test: one can per beat, but the same
     * two photos went to every clip), none if it names a product without a photo (so another product's label is not copied), else up to two. */
    const productPhotosFor = (beats?: number[]) => {
      if (!autoProducts.length) return Object.assign([] as typeof autoProducts, { named: [] as string[] });
      const n = (t: string) => ` ${t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
      const text = n((beats?.length ? beats.map((k) => script.beats[k]) : script.beats).filter(Boolean).map((bt) => `${bt.visual ?? ''} ${bt.voiceover ?? ''} ${bt.onScreen ?? ''}`).join(' '));
      let named = brand.products.filter((p) => p.trim().length > 2 && text.includes(n(p)));
      // A shot that names no product shows the one the script is about (most mentioned), not simply the first photo: in the live test
      // a Smoked Oolong video showed the white Jasmine Dusk can in every shot whose lines did not say "Smoked Oolong".
      if (!named.length && beats?.length) {
        const all = n([...script.beats.map((bt) => `${bt.visual ?? ''} ${bt.voiceover ?? ''} ${bt.onScreen ?? ''}`), script.caption ?? ''].join(' '));
        const count = (p: string) => all.split(n(p)).length - 1;
        const top = brand.products.filter((p) => p.trim().length > 2 && count(p) > 0).sort((a, b) => count(b) - count(a))[0];
        if (top) named = [top];
      }
      if (!named.length) return Object.assign(autoProducts.slice(0, 2), { named });
      return Object.assign(autoProducts.filter((x) => named.some((p) => n(`${x.filename} ${x.tags.join(' ')}`).includes(n(p)))).slice(0, 2), { named });
    };
    if (autoProducts.length) this.d.crew.say(wf, 'leo', 'mira', 'info', `Using your confirmed product photo${autoProducts.length > 1 ? 's' : ''} as reference, the matching one for each shot, so the product looks like the real one`);
    this.d.crew.work('leo', wf, 'working', `Producing · ${r.title}`);
    if (!p.resume && plan0Visual(req)) this.d.crew.say(wf, 'leo', 'mira', 'info', `Look for every shot of this post — ${this.look(brand, req, concept, p.projectId, script).summary}.`);
    // Credits: read the balance and Higgsfield's cost table first, so the plan below compares like with like against the approval.
    if ((pa.providers ?? []).some((x) => x.estCredits != null || x.provider === 'higgsfield-cli')) { await this.hfSrc().refresh(30_000).catch(() => undefined); if (this.hfSrc().status.state === 'ready') await this.hfSrc().warmCosts().catch(() => undefined); }
    const plan = this.productionPlan(req, brand.id, script);
    // Only what was approved may be paid for: the same provider per slot and no higher estimate. A key added or a default changed
    // since then means a different (possibly pricier) provider, so the owner is asked again first. A removed key needs no new OK.
    const approved = new Map((pa.providers ?? []).map((x) => [x.slot, x]));
    const drift = plan.filter((x) => x.source === 'generate' && x.adapter && (!pa.restage || pa.restage.includes(x.slot))).filter((x) => { const ok = approved.get(x.slot); return !ok || ok.provider !== x.adapter!.id || x.estUsd > ok.estUsd + 1e-6 || (x.estCredits != null && (ok.estCredits == null || x.estCredits > ok.estCredits + 1e-6)); });
    if (drift.length) {
      const was = (slot: string) => approved.get(slot)?.provider ?? 'nothing';
      this.set(p.projectId, { status: 'awaiting_approval', stage: 'approval', approval_id: null });
      const what = (x: PlanSlot) => was(x.slot) === x.adapter!.id ? `${x.slot} now ${x.estCredits != null ? `≈ ${Math.ceil(x.estCredits)} credits` : `≈ $${x.estUsd.toFixed(2)}`}` : `${x.slot} ${was(x.slot)} → ${x.adapter!.id}`;
      this.requestApproval(p.projectId, brand, req, { restage: pa.restage ?? undefined, note: `Your providers ${drift.every((x) => was(x.slot) !== x.adapter!.id) ? 'changed' : 'or their prices changed'} since you approved: ${drift.map(what).join('; ')}. Nothing was generated; please approve the updated plan.` });
      return { reapproval: drift.map((x) => x.slot) };
    }
    // Each clip gets its share of the total (a 20 s Reel from 2 clips = 2 × 10 s), within the provider's limits, so no paid footage is wasted.
    const clips = Math.max(1, plan.filter((x) => x.slot.startsWith('clip-') && x.source === 'generate').length + plan.filter((x) => x.slot.startsWith('clip-') && x.source === 'brand').length);
    const clipSec = (a: { capabilities: { maxDurationSec?: number; minDurationSec?: number } }) => { const total = req.durationSec ?? 8; const per = Math.ceil(total / clips); return Math.max(a.capabilities.minDurationSec ?? 1, Math.min(a.capabilities.maxDurationSec ?? per, per)); };
    const assetRow = (slot: string) => this.d.db.prepare('SELECT * FROM creative_assets WHERE project_id=? AND slot=?').get(p.projectId, slot) as Record<string, any> | undefined;
    const ensure = (item: PlanSlot, prompt: string) => { const ex = assetRow(item.slot); if (ex) return ex.id as string; const id = newId('ast'); this.d.db.prepare('INSERT INTO creative_assets (id,project_id,brand_id,kind,slot,status,prompt,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)').run(id, p.projectId, brand.id, item.kind, item.slot, 'pending', prompt, nowIso(), nowIso()); return id; };
    const upd = (id: string, patch: Record<string, unknown>) => { if (patch.status === 'ready' && !('error' in patch)) patch = { ...patch, error: null }; /* a part that is now ready keeps no earlier failure text */ const k = Object.keys(patch); this.d.db.prepare(`UPDATE creative_assets SET ${k.map((x) => `${x}=?`).join(', ')}, updated_at=? WHERE id=?`).run(...k.map((x) => (patch[x] !== null && typeof patch[x] === 'object' ? JSON.stringify(patch[x]) : patch[x])), nowIso(), id); this.d.bus.emit({ type: 'studio.updated', payload: { projectId: p.projectId, brandId: brand.id, assetId: id } }); };
    // The first generated shot of this post that passed its vision check anchors the look; later shots are compared with it.
    const firstGood = (slot: string) => { const rows = this.d.db.prepare("SELECT path, kind, vision FROM creative_assets WHERE project_id=? AND slot<>? AND status='ready' AND kind IN ('image','video') AND provider NOT IN ('ffmpeg','brand-library') ORDER BY created_at, slot").all(p.projectId, slot) as { path: string; kind: 'image' | 'video'; vision: string | null }[]; const g = rows.find((x) => safeJson<VisionVerdict | null>(x.vision, null)?.ok === true && x.path && fs.existsSync(x.path)); return g ? { file: g.path, kind: g.kind } : null; };
    // One shot per beat: a frame of the first accepted clip is a reference for the later clips (same person, place, light, colours).
    let anchor: { path: string; mime: string } | null = null;
    const anchorFrame = async (slot: string) => {
      if (anchor && fs.existsSync(anchor.path)) return anchor;
      if (!this.d.media.ffmpeg) return null;
      const rows = this.d.db.prepare("SELECT path, vision FROM creative_assets WHERE project_id=? AND slot<>? AND slot LIKE 'clip-%' AND kind='video' AND status='ready' AND provider NOT IN ('ffmpeg','brand-library') ORDER BY created_at, slot").all(p.projectId, slot) as { path: string; vision: string | null }[];
      const g = rows.find((x) => { const v = safeJson<VisionVerdict | null>(x.vision, null); return (!v || v.ok || v.skipped) && x.path && fs.existsSync(x.path); }); if (!g) return null;
      const out = path.join(outDir, `anchor-${path.basename(g.path, path.extname(g.path))}.jpg`);
      try { if (!fs.existsSync(out)) await frameOf(g.path, 1, out, ctx.signal); } catch (e) { if (isAbort(e) || ctx.signal.aborted) throw e; return null; }
      anchor = { path: out, mime: 'image/jpeg' }; return anchor;
    };
    const keyVisual = () => { const k = this.d.db.prepare("SELECT path, mime FROM creative_assets WHERE project_id=? AND kind='image' AND status='ready' AND provider NOT IN ('ffmpeg') ORDER BY created_at LIMIT 1").get(p.projectId) as { path: string; mime: string } | undefined; return k && fs.existsSync(k.path) ? k : null; };
    try {
      for (const item of plan.filter((x) => x.source === 'brand' || x.source === 'generate')) {
        ctx.signal.throwIfAborted();
        const ex = assetRow(item.slot);
        if (ex && ['ready', 'missing_key', 'skipped'].includes(ex.status)) { // idempotent on retry/resume: never pay twice for a finished slot
          const left = this.d.spend.open(p.projectId, item.slot); if (left && ex.status === 'ready') this.d.spend.settle(left.id, 'charged'); // crashed between "stored" and "settled"
          continue;
        }
        const basePrompt = this.mediaPrompt(item.kind, item.slot, brand, concept, script, item.beat, req, item.beats);
        const id = ensure(item, basePrompt);
        if (item.source === 'brand') {
          const ext = path.extname(item.brandAsset!.path) || (item.kind === 'video' ? '.mp4' : '.png'); const file = path.join(outDir, `${item.slot}-${id}${item.kind === 'image' ? '.png' : ext}`); fs.mkdirSync(outDir, { recursive: true });
          if (this.d.media.ffmpeg && item.kind === 'image') await resizeTo(item.brandAsset!.path, file, preset.width, preset.height, ctx.signal, productIds.has(item.brandAsset!.id) ? 'contain' : 'cover'); else fs.copyFileSync(item.brandAsset!.path, file);
          const dims = this.d.media.ffmpeg ? await (await import('../media/generation.js')).probe(file) : {};
          upd(id, { status: 'ready', provider: 'brand-library', model: null, path: file, mime: item.kind === 'image' ? 'image/png' : item.brandAsset!.mime, width: dims.width ?? null, height: dims.height ?? null, duration_sec: dims.durationSec ?? null, bytes: fs.statSync(file).size, attempts: 0, meta: { brandAssetId: item.brandAsset!.id, filename: item.brandAsset!.filename, rightsConfirmed: true, cost: 0 } });
          this.d.crew.say(wf, 'leo', 'mira', 'info', `${item.slot}: used your own “${item.brandAsset!.filename}” instead of generating (free).`);
          continue;
        }
        if (!item.adapter) { upd(id, { status: item.missing.length ? 'missing_key' : 'skipped', error: item.reason, meta: { missing: item.missing.map((m) => m.envKey) } }); this.d.crew.say(wf, 'leo', 'mira', 'info', `Skipped ${item.slot}: ${item.reason}`); continue; }
        let prompt = basePrompt; let attempts = ex?.attempts ?? 0; let verdict: VisionVerdict | null = null;
        // An earlier run stopped in the middle of a paid call for this slot. If the provider gave us a job id, pick that job up again
        // (no new charge). If not, we cannot know whether it was billed: ask the owner before paying again.
        let resume: { reservation: string; requestId: string } | null = null;
        const prior = this.d.spend.open(p.projectId, item.slot);
        // An earlier attempt reached Higgsfield but its job id was lost (live test: both clips made and charged, ids not read). Look
        // the job up in the account's recent jobs (free) and pick it up instead of asking to pay for it again.
        if (prior && !prior.requestId && prior.provider === item.adapter.id && item.adapter.resumable && this.hfSrc().findJob) {
          const ts = (this.d.db.prepare('SELECT ts FROM spend_ledger WHERE id=?').get(prior.id) as { ts: string }).ts; const at = Date.parse(ts);
          const taken = (this.d.db.prepare('SELECT request_id FROM spend_ledger WHERE request_id IS NOT NULL AND provider=?').all(item.adapter.id) as { request_id: string }[]).map((r) => r.request_id);
          const jid = await this.hfSrc().findJob!(at - 60_000, at + 10 * 60_000, taken, undefined, ctx.signal).catch(() => null);
          if (jid) { this.d.spend.attachRequest(prior.id, jid); prior.requestId = jid; this.d.crew.say(wf, 'leo', 'mira', 'info', `${item.slot}: found the earlier ${item.adapter.label} job in your account; picking it up instead of paying again`); }
        }
        if (prior) {
          if (prior.requestId && prior.provider === item.adapter.id && item.adapter.resumable) { resume = { reservation: prior.id, requestId: prior.requestId }; this.d.crew.say(wf, 'leo', 'mira', 'info', `${item.slot}: picking up the ${item.adapter.label} job that was already running (no new charge).`); }
          else if (!(p.confirmUncertain ?? []).includes(item.slot)) { this.d.spend.settle(prior.id, 'unknown'); upd(id, { status: 'pending' }); this.d.crew.idle('leo'); return this.pauseForUncertain(p.projectId, item.slot, prior); }
          else this.d.spend.settle(prior.id, 'unknown', { note: `${item.slot}: may have been charged; the owner chose to generate again` });
        }
        // One shot per beat: later clips are made from a frame of the first so the same person and place appear. If an earlier clip is
        // not ready (live test: clip-1's job id was lost, clip-2 went ahead without it and showed a different person), wait instead
        // of paying for a clip that will not match. Nothing is charged; "Retry parts" makes them together.
        const clipNo = (x: string) => Number(x.match(/^clip-(\d+)$/)?.[1] ?? NaN);
        if (!resume && item.kind === 'video' && req.shots === 'per_beat' && item.adapter.capabilities.references && this.d.media.ffmpeg && clipNo(item.slot) > 1) {
          const before = plan.filter((x) => x.source === 'generate' && clipNo(x.slot) < clipNo(item.slot)).map((x) => x.slot);
          const notReady = before.filter((x) => assetRow(x)?.status !== 'ready');
          if (notReady.length && !(await anchorFrame(item.slot))) {
            upd(id, { status: 'skipped', error: `Waiting for ${notReady[0]}: this shot is made from a frame of it so the same person and place appear. Not charged — Retry parts makes them together.` });
            this.d.crew.say(wf, 'leo', 'mira', 'info', `${item.slot}: waiting for ${notReady[0]} so the same person appears (not made, not charged)`);
            continue;
          }
        }
        while (true) {
          let reservation: string; let approvedCredits: number | null = null;
          if (resume) reservation = resume.reservation;
          else {
            // Cap check and hold are one atomic step, so parallel slots or projects cannot both spend the same remaining budget.
            // Subscription credits: a fresh balance and the exact cost of this clip from Higgsfield, held against the credit cap and the balance.
            let credits: number | null = null; let balance: number | null = null;
            if (item.adapter.unit === 'credits') {
              const st = await this.hfSrc().refresh(30_000).catch(() => this.hfSrc().status); balance = st.credits;
              credits = await this.hfSrc().cost(clipLen(item.sec ?? clipSec(item.adapter)), closestAspect(preset.width, preset.height, item.adapter.capabilities.aspectRatios ?? ['9:16']), ctx.signal).catch(() => null) ?? item.estCredits ?? null;
              if (credits == null && req.creditCap != null) { upd(id, { status: 'failed', error: 'Higgsfield did not say how many credits this clip costs, so it was not started while a credit cap is set. Nothing was charged. Press Retry failed parts to try again.', attempts }); this.d.crew.say(wf, 'leo', 'mira', 'escalation', `${item.slot}: no credit estimate from Higgsfield, not started (credit cap is set).`); break; }
            }
            const held = this.d.spend.reserve({ brandId: brand.id, projectId: p.projectId, workflowId: wf, kind: item.kind, provider: item.adapter.id, estUsd: item.estUsd, slot: item.slot, attempt: attempts + 1, note: `${item.slot} attempt ${attempts + 1}`, credits, creditCap: req.creditCap ?? null, creditBalance: balance });
            if ('cap' in held && held.cap.scope === 'balance') {
              upd(id, { status: 'failed', error: `${held.cap.message}. Nothing was charged. Top up at higgsfield.ai (or wait for your plan to renew), then press Retry failed parts.`, attempts, meta: { failedProvider: item.adapter.id, failureKind: 'quota' } });
              this.d.crew.say(wf, 'leo', 'mira', 'escalation', `${item.slot}: ${held.cap.message}. Not started.`); break;
            }
            if ('cap' in held) { upd(id, { status: 'pending' }); this.d.crew.idle('leo'); return this.pauseForBudget(p.projectId, held.cap, { kind: 'studio.produce', payload: { projectId: p.projectId } }); }
            reservation = held.id; approvedCredits = credits;
          }
          upd(id, { status: 'generating', provider: item.adapter.id, error: null, prompt });
          const anchorRef = item.kind === 'video' && req.shots === 'per_beat' && item.adapter.capabilities.references ? await anchorFrame(item.slot) : null;
          const shotPicked = item.kind !== 'audio' ? productPhotosFor(item.beats ?? (item.beat != null ? [item.beat] : undefined)) : Object.assign([] as typeof autoProducts, { named: [] as string[] });
          const shotProducts = shotPicked.map((x) => ({ path: x.path, mime: x.mime }));
          // Later clips start from a frame of clip-1, whose product then carried into every shot (live test: the white Jasmine Dusk can
          // in the Yuzu Morning and Smoked Oolong shots). Name this shot's product and where its look comes from.
          if (shotProducts.length && shotPicked.named.length && anchorRef && !prompt.includes('not the one in the frame from the first shot')) prompt = `${prompt} The product in this shot is ${shotPicked.named.join(' and ')}: take its can colour, label and artwork from its product photo, not the one in the frame from the first shot.`.slice(0, 4000);
          const productRefs = explicitRefs + shotProducts.length;
          const refList = item.kind !== 'audio' && item.adapter.capabilities.references ? [...[...refs, ...shotProducts, ...(keyVisual() ? [keyVisual()!] : [])].slice(0, anchorRef ? 3 : 4), ...(anchorRef ? [anchorRef] : [])] : [];
          if (item.kind !== 'audio' && !prompt.includes('label')) prompt = `${prompt} ${productRefs && refList.length ? 'The product is the one in the reference photo: copy its shape, colours and label exactly; if the label cannot be copied exactly, keep it turned away or out of focus.' : 'Do not write readable words on packaging or labels: keep any label turned away or softly out of focus.'}`.slice(0, 4000);
          if (anchorRef && !prompt.includes('frame from the first shot')) prompt = `${prompt} The last reference image is a frame from the first shot of this video: keep the same person, place, light and colours, and change only what this shot describes.`.slice(0, 3900);
          let res; let submitted = !!resume?.requestId;
          try {
            res = await this.d.generator.generate(item.adapter, { kind: item.kind, prompt, width: preset.width, height: preset.height, durationSec: item.kind === 'video' ? item.sec ?? clipSec(item.adapter) : req.durationSec ?? undefined, voice: item.kind === 'audio' ? req.voice : undefined, text: item.kind === 'audio' ? script.beats.map((b) => b.voiceover).filter(Boolean).join(' ') : undefined, references: refList.length ? refList : undefined }, outDir, `${item.slot}-${id}${attempts ? `-r${attempts}` : ''}`, ctx.signal,
              { idempotencyKey: `foundry:${p.projectId}:${item.slot}:${attempts + 1}`, resumeId: resume?.requestId ?? null, exclude: item.adapter.unit === 'credits' ? (this.d.db.prepare("SELECT request_id FROM spend_ledger WHERE request_id IS NOT NULL AND provider=?").all(item.adapter.id) as { request_id: string }[]).map((r) => r.request_id) : undefined, maxCredits: item.adapter.unit === 'credits' ? approvedCredits : null, onSubmitted: (rid) => { submitted = true; this.d.spend.attachRequest(reservation, rid); } });
          } catch (e) {
            // Interrupted (cancel or shutdown): the reservation stays open, with the provider job id if we have one, for the next run to settle.
            if (isAbort(e) || ctx.signal.aborted) { upd(id, { status: 'pending' }); throw e; }
            const fe = e instanceof OvelleError ? e : null; const billed = settleFor(e, { submitted });
            this.d.spend.settle(reservation, billed, { note: `${item.slot}: ${fe?.kind ?? 'error'}${billed === 'unknown' ? ' (may have been charged)' : ' (not charged)'}` });
            upd(id, { status: fe?.kind === 'auth' ? 'missing_key' : 'failed', error: `${fe?.kind ?? 'error'}: ${(e as Error).message}${billed === 'unknown' ? ' — this attempt may have been charged and is counted in the spend' : ''}`.slice(0, 500), attempts: attempts + 1, meta: { failedProvider: item.adapter.id, failureKind: fe?.kind ?? 'error' } });
            this.d.crew.say(wf, 'leo', 'mira', 'escalation', `${item.slot} failed on ${item.adapter.label}: ${(e as Error).message.slice(0, 200)}`);
            break;
          }
          attempts++; resume = null;
          this.d.spend.settle(reservation, 'charged', { credits: typeof res.meta?.credits === 'number' ? res.meta.credits : null, note: `${item.slot}: made` });
          upd(id, { status: 'ready', model: res.model, path: res.file, mime: res.mime, width: res.width ?? null, height: res.height ?? null, duration_sec: res.durationSec ?? null, bytes: res.bytes, attempts, error: null, meta: { ...res.meta, fitted: res.fitted, preset: req.preset, references: refList.length, estUsd: item.estUsd } });
          ctx.heartbeat();
          if (item.kind === 'audio') break;
          // Vision QA: only this slot is re-generated if the check fails (each re-generation is paid and counted against the cap).
          this.d.crew.work('ava', wf, 'reading', `Looking at ${item.slot}`);
          verdict = await visionCheck(this.d.gateway, { file: res.file, kind: item.kind, intent: prompt, restrictions: brand.restrictions, workflowId: wf, signal: ctx.signal, hasFfmpeg: this.d.media.ffmpeg, product: products.length ? { name: req.ugc!.productName, photos: products.slice(0, 2).map((x) => x.path) } : undefined, continuity: firstGood(item.slot) });
          this.d.crew.idle('ava');
          upd(id, { vision: verdict });
          if (verdict.ok || verdict.skipped || attempts > regenMax) {
            if (!verdict.ok && !verdict.skipped) this.d.crew.say(wf, 'ava', 'leo', 'feedback', `${item.slot} still has issues after ${attempts} attempt(s): ${verdict.issues.map((x) => x.detail).join('; ').slice(0, 300)}. Flagged for the owner.`);
            break;
          }
          this.d.crew.say(wf, 'ava', 'leo', 'feedback', `${item.slot} failed the vision check (${verdict.issues.filter((x) => x.severity !== 'minor').map((x) => x.detail).join('; ').slice(0, 200)}). Re-generating only this slot.`);
          prompt = `${basePrompt} Fix these problems from the previous attempt: ${verdict.issues.map((x) => x.detail).join('; ')}`.slice(0, 3800);
        }
      }
      // Assembly: clips/scenes + voice-over + music → one captioned video at the exact size.
      for (const item of plan.filter((x) => x.source === 'assemble')) {
        const ex = assetRow(item.slot); if (ex && ['ready', 'skipped', 'failed'].includes(ex.status)) continue;
        const id = ensure(item, 'Assembled from clips');
        if (item.reason.startsWith('SKIP')) { upd(id, { status: 'skipped', error: item.reason.slice(5) }); continue; }
        const inp = this.assemblyInputs(p.projectId, brand, req, script, plan);
        const { parts, notes } = inp;
        if (!parts.length) { upd(id, { status: 'skipped', error: 'No clips or scenes were produced, so there is nothing to assemble' }); continue; }
        this.d.crew.work('leo', wf, 'working', `Editing ${parts.length} clip(s) into one video`);
        try {
          const res = await assemble({ ...inp.input, beats: script.beats, width: preset.width, height: preset.height, durationSec: req.durationSec ?? 8, out: path.join(outDir, `video-${id}.mp4`), signal: ctx.signal });
          upd(id, { status: 'ready', provider: 'ffmpeg', model: 'assembly', path: res.file, mime: 'video/mp4', width: res.width, height: res.height, duration_sec: res.durationSec, bytes: fs.statSync(res.file).size, attempts: 1, meta: { scenes: parts.map((x) => x.slot), captions: res.captions.length, notes: [...res.notes, ...notes], timing: res.timing, cost: 0 } });
        } catch (e) { if (isAbort(e) || ctx.signal.aborted) throw e; upd(id, { status: 'failed', error: (e as Error).message.slice(0, 500) }); }
      }
      // Resizes to extra placements.
      for (const item of plan.filter((x) => x.source === 'resize')) {
        const ex = assetRow(item.slot); if (ex && ex.status === 'ready') continue;
        const src = this.d.db.prepare("SELECT path, kind FROM creative_assets WHERE project_id=? AND slot=? AND status='ready'").get(p.projectId, item.slot.split('@')[0]) as { path: string; kind: string } | undefined;
        const id = ensure(item, `Resize to ${item.preset}`); const tp = presetOf(item.preset!)!;
        if (!src || !this.d.media.ffmpeg) { upd(id, { status: 'skipped', error: !src ? 'The source asset was not produced' : 'FFmpeg is needed for resizing' }); continue; }
        const file = path.join(outDir, `${item.slot.replace('@', '-')}-${id}.${src.kind === 'video' ? 'mp4' : 'png'}`);
        try { const dims = await resizeTo(src.path, file, tp.width, tp.height, ctx.signal); upd(id, { status: 'ready', provider: 'ffmpeg', model: 'resize', path: file, mime: src.kind === 'video' ? 'video/mp4' : 'image/png', width: dims.width ?? tp.width, height: dims.height ?? tp.height, duration_sec: dims.durationSec ?? null, bytes: fs.statSync(file).size, attempts: 1, meta: { preset: item.preset, cost: 0 } }); }
        catch (e) { if (isAbort(e) || ctx.signal.aborted) throw e; upd(id, { status: 'failed', error: (e as Error).message.slice(0, 400) }); }
      }
    } catch (e) {
      if (isAbort(e) || ctx.signal.aborted) throw e;
      const cap = this.capOf(e); if (cap) { this.d.crew.idle('leo'); return this.pauseForBudget(p.projectId, { ...cap, ...this.capNumbers(p.projectId, cap.scope) }, { kind: 'studio.produce', payload: { projectId: p.projectId } }); }
      throw e;
    }
    this.d.crew.idle('leo');
    // QA (no model call): verify every produced file against the placement it was made for, plus the vision verdict when there is one.
    this.set(p.projectId, { status: 'qa', stage: 'qa' });
    this.d.crew.work('ava', wf, 'reading', 'Checking sizes, durations and captions');
    for (const ar of this.d.db.prepare("SELECT * FROM creative_assets WHERE project_id=? AND status='ready'").all(p.projectId) as Record<string, any>[]) {
      const checks: { label: string; ok: boolean; detail: string }[] = []; const target = String(ar.slot).includes('@') ? presetOf(String(ar.slot).split('@')[1])! : preset;
      const exists = !!ar.path && fs.existsSync(ar.path) && fs.statSync(ar.path).size > 0; checks.push({ label: 'File stored', ok: exists, detail: exists ? `${ar.bytes} bytes` : 'File missing or empty' });
      if (ar.kind !== 'audio' && !LIVE_SLOT.test(ar.slot)) checks.push({ label: 'Exact size', ok: ar.width === target.width && ar.height === target.height, detail: `${ar.width ?? '?'}×${ar.height ?? '?'} (needs ${target.width}×${target.height})` });
      if (ar.kind !== 'image' && req.durationSec && !LIVE_SLOT.test(ar.slot)) {
        // Final videos must land within 80–120 % of the asked length; the one allowed exception is a video lengthened on purpose so
        // the voice-over is not cut off (the note says so). A voice-over only has to be real audio: assembly fits it to the video.
        const dur = Number(ar.duration_sec ?? 0); const want = req.durationSec; const meta = safeJson<{ notes?: string[] }>(ar.meta, {});
        const lengthened = (meta.notes ?? []).some((n) => /rather than cutting the speech/.test(n));
        const ok = ar.kind === 'audio' ? dur >= 0.5 : dur >= want * 0.8 && (dur <= want * 1.2 || lengthened);
        const why = !dur ? 'Could not read the length' : ar.kind === 'audio' ? `${dur.toFixed(1)}s of speech${dur > want * 1.15 ? ' — long for the video; it was sped up slightly or the video runs longer' : ''}` : `${dur.toFixed(1)}s vs ${want}s asked${dur < want * 0.8 ? ' — too short: fewer clips came back than planned' : dur > want * 1.2 ? (lengthened ? ' — longer on purpose so the voice-over is not cut off' : ' — too long') : ''}`;
        checks.push({ label: 'Length', ok, detail: why });
      }
      const v = safeJson<VisionVerdict | null>(ar.vision, null); if (v && !v.skipped) checks.push({ label: 'Vision check', ok: v.ok, detail: v.ok ? `Matches the intent${v.matches !== null ? ` (${Math.round(v.matches * 100)}%)` : ''}` : v.issues.map((x) => x.detail).join('; ').slice(0, 300) });
      this.d.db.prepare('UPDATE creative_assets SET qa=? WHERE id=?').run(JSON.stringify({ ok: checks.every((c) => c.ok), checks }), ar.id);
    }
    this.d.crew.idle('ava');
    const policy = this.policyFor(brand, req, concept.archetype, script); this.set(p.projectId, { policy });
    const report = this.buildReport(p.projectId);
    this.set(p.projectId, { status: 'completed', stage: null, report, completed_at: nowIso() });
    if (wf) this.d.workflows.setStatus(wf, 'completed', { completed: true, summary: report.summary });
    const ready = report.assets.filter((x) => x.status === 'ready').length;
    if (ready) this.d.crew.celebrate('leo', `Delivered ${ready} asset${ready === 1 ? '' : 's'} · ${r.title}`);
    else this.d.crew.say(wf, 'leo', 'mira', 'info', `Nothing could be generated for “${r.title}”: ${report.missingKeys.length ? `missing ${report.missingKeys.join(', ')}` : 'all generations failed'}. The script and report are saved.`);
    return { status: 'completed', ready };
  }

  /** Editing craft for this video: punch-in cuts at the pace of the brand's reference videos, cuts on the music's beat, whooshes. Off for "calm" edits and non-video work. */
  craftOptions(brandId: string, req: CreativeRequest, hasAudio: boolean, hasMusic: boolean): CraftOptions | null {
    if (req.editStyle === 'calm' || !req.deliverables.includes('video') || req.platform === 'linkedin') return null;
    let target: number | null = null; try { target = this.d.growth?.targetCutSec?.(brandId) ?? null; } catch { target = null; }
    return { cutEvery: target ?? DEFAULT_CUT_SEC, punchIn: true, whoosh: hasAudio, beatSync: hasMusic };
  }
  /** Everything assembly needs from a project except the beats and the output file: the clips, voice-over, music and edit style. */
  assemblyInputs(projectId: string, brand: BrandDto, req: CreativeRequest, script: ScriptDto, plan: PlanSlot[]): { parts: { slot: string; kind: string; path: string }[]; notes: string[]; input: Omit<AssemblyInput, 'beats' | 'width' | 'height' | 'durationSec' | 'out'> } {
    const parts = (this.d.db.prepare("SELECT slot, kind, path FROM creative_assets WHERE project_id=? AND status='ready'").all(projectId) as { slot: string; kind: string; path: string }[]).filter((x) => LIVE_SLOT.test(x.slot)).sort((x, y) => Number(x.slot.split('-')[1]) - Number(y.slot.split('-')[1]));
    const vo = this.d.db.prepare("SELECT path, meta FROM creative_assets WHERE project_id=? AND slot='voiceover' AND status='ready'").get(projectId) as { path: string; meta: string | null } | undefined;
    const voWords = safeJson<{ words?: { w: string; t0: number; t1: number }[] }>(vo?.meta ?? null, {}).words;
    // One shot per beat: each beat plays its own clip (a clip that covers two beats plays on, not from its start again).
    const shotOf = new Map(plan.filter((x) => x.slot.startsWith('clip-') && x.beats).flatMap((x) => x.beats!.map((k) => [k, x.slot] as const)));
    const sceneOfBeat = shotOf.size ? script.beats.map((_, k) => parts.findIndex((x) => x.slot === shotOf.get(k))) : undefined;
    let music: string | null = null; const notes: string[] = [];
    if (req.musicAssetId) { try { const m = this.d.media.asset(brand.id, req.musicAssetId); if (m.rightsConfirmed && m.mime.startsWith('audio/')) music = m.path; else notes.push(`Music “${m.filename}” left out: ${m.rightsConfirmed ? 'it is not an audio file' : 'its rights are not confirmed'}`); } catch { notes.push('Music file not found'); } }
    const craft = this.craftOptions(brand.id, req, !!vo || !!music, !!music);
    const sounds = this.growthList(() => this.d.growth?.liveTrends?.(brand.id)).filter((t) => t.kind === 'sound').slice(0, 3);
    if (sounds.length) notes.push(`Trending sounds right now: ${sounds.map((t) => `“${t.label}” (${t.status})`).join(', ')}. Platform sounds can only be added in the app: add one when you post, under the voice-over.`);
    return { parts, notes, input: { scenes: parts.map((x) => ({ file: x.path, kind: x.kind === 'video' ? 'video' : 'image' })), voiceover: vo?.path ?? null, words: voWords, sceneOfBeat, music, captions: true, captionStyle: req.ugc ? 'ugc' : craft ? 'punchy' : 'standard', platform: req.platform, craft } };
  }
  /** The inputs to rebuild a finished project's video (hook tests): its clips, voice-over and music, with the project's own plan. */
  cutInputs(brandId: string, id: string) {
    const p = this.get(brandId, id); if (p.status !== 'completed' || !p.script) throw new OvelleError('bad_request', 'Only a finished video project can be re-cut');
    const brand = this.d.brands.require(brandId); const plan = this.productionPlan(p.request, brandId, p.script);
    const preset = presetOf(p.request.preset); if (!preset) throw new OvelleError('bad_request', 'This project has no video size');
    const inp = this.assemblyInputs(id, brand, p.request, p.script, plan);
    if (!inp.parts.length) throw new OvelleError('bad_request', 'This project has no clips to re-cut');
    return { project: p, preset, ...inp, outDir: path.join(this.d.dataDir, 'media', 'generated', brandId, id) };
  }
  private mediaPrompt(kind: MediaKind, slot: string, brand: BrandDto, concept: ConceptDto2, s: ScriptDto, beat?: number, req?: CreativeRequest, group?: number[]) {
    if (kind === 'audio') return 'Voice-over of the approved script';
    const b0 = beat !== undefined ? s.beats[beat] : slot.startsWith('slide-') ? s.beats[Number(slot.split('-')[1]) - 1] : null;
    // A shot that covers two beats (very short beats joined) describes both, in order.
    const b = b0 && group && group.length > 1 ? { ...b0, visual: group.map((k) => s.beats[k]?.visual).filter(Boolean).join(' Then: ') } : b0;
    const ugc = req && isUgc(req); const video = kind === 'video';
    // Shot first: the action and subject lead (models weight the start of a prompt), then style, then the compact look, then what to avoid.
    // One action and one camera character per shot; the brand's own packaging keeps its real label, only added text is unwanted.
    const shot = b?.visual || s.imagePrompt || concept.visual;
    return [shot, ugc ? ugcMediaSuffix(req, video ? 'video' : 'image') : req ? themeMediaSuffix(req) : '', `Style: ${concept.tone}${brand.tone ? `; brand tone ${brand.tone}` : ''}.`,
      req ? (video ? lookShot(this.look(brand, req, concept, s.projectId, s)) : lookPrompt(this.look(brand, req, concept, s.projectId, s), 'image')) : (video ? 'Smooth, natural motion; vertical framing.' : ''),
      ugc ? 'No added text, captions, watermarks or overlays; the only lettering is what is printed on the product itself. No recognisable real people.' : video ? `${VIDEO_NEGATIVES} No recognisable real people.` : 'No text, captions, watermarks or logos in the image. No recognisable real people.',
      brand.restrictions ? `Avoid: ${brand.restrictions}.` : ''].filter(Boolean).join(' ').slice(0, 3800);
  }
  /** One look per project (light, palette, camera, person) shared by every shot: skills/lookBible.ts. */
  private look(brand: BrandDto, req: CreativeRequest, concept: ConceptDto2 | null, projectId: string, script?: { beats?: { visual?: string }[]; imagePrompt?: string } | null) {
    return lookBible({ projectId, brand, req, concept, scriptText: script ? `${(script.beats ?? []).map((b) => b.visual ?? '').join(' ')} ${script.imagePrompt ?? ''}` : undefined, hasReferences: !!(req.referenceAssetIds?.length || req.ugc?.productAssetIds?.length) });
  }

  /** The project's run log: model steps, media charges and the guardrails in force, from usage records and the spend ledger. */
  runLog(brandId: string, projectId: string): ProjectRunLog {
    const p = this.get(brandId, projectId); const st = this.d.settings.get();
    const rows = p.workflowId ? this.d.db.prepare('SELECT ts, agent_id, model, input_tokens, output_tokens, est_cost_usd, latency_ms, status, purpose FROM usage_records WHERE workflow_id=? ORDER BY ts').all(p.workflowId) as { ts: string; agent_id: string | null; model: string; input_tokens: number; output_tokens: number; est_cost_usd: number; latency_ms: number; status: string; purpose: string | null }[] : [];
    const by = new Map<string, RunLogStep>();
    for (const r of rows) {
      const key = r.purpose ?? 'other';
      const s = by.get(key) ?? { purpose: key, label: stepLabel(key), agent: r.agent_id, calls: 0, failed: 0, inputTokens: 0, outputTokens: 0, costUsd: 0, ms: 0, models: [], firstAt: r.ts, lastAt: r.ts };
      s.calls++; if (r.status !== 'ok') s.failed++; s.inputTokens += r.input_tokens; s.outputTokens += r.output_tokens; s.costUsd += r.est_cost_usd; s.ms += r.latency_ms; s.lastAt = r.ts;
      if (!s.models.includes(r.model)) s.models.push(r.model);
      by.set(key, s);
    }
    const steps = [...by.values()].map((s) => ({ ...s, costUsd: +s.costUsd.toFixed(6) }));
    const media = this.d.spend.ledger(projectId).filter((x) => x.kind !== 'model').map((x) => ({ ts: x.ts, slot: x.slot ?? null, kind: x.kind, provider: x.provider, usd: x.estUsd, status: x.status, attempt: x.attempt ?? null, note: x.note ?? null }));
    const sum = (f: (s: RunLogStep) => number) => steps.reduce((a, s) => a + f(s), 0);
    const last = [rows.at(-1)?.ts, media.at(-1)?.ts, p.updatedAt].filter((x): x is string => !!x).sort().at(-1)!;
    return {
      steps, media,
      totals: { calls: sum((s) => s.calls), failed: sum((s) => s.failed), inputTokens: sum((s) => s.inputTokens), outputTokens: sum((s) => s.outputTokens), modelUsd: +sum((s) => s.costUsd).toFixed(4),
        mediaUsd: +media.filter((m) => m.status === 'charged').reduce((a, m) => a + m.usd, 0).toFixed(4), mediaUncertainUsd: +media.filter((m) => m.status === 'unknown' || m.status === 'reserved').reduce((a, m) => a + m.usd, 0).toFixed(4),
        elapsedMs: Math.max(0, Date.parse(last) - Date.parse(p.createdAt)) },
      guardrails: [
        { label: 'Your approval', value: 'Required before any paid image, video or voice is generated' },
        { label: 'Project budget', value: p.budgetUsd != null ? `$${p.budgetUsd.toFixed(2)}, pauses and asks before crossing it` : 'No cap set for this project' },
        { label: 'Monthly budget', value: st.monthlyBudgetUsd != null ? `$${st.monthlyBudgetUsd.toFixed(2)}` : 'No cap set' },
        { label: 'Critique rounds', value: `At most ${MAX_ITERATIONS}, then the open issues go to you` },
        { label: 'Automatic re-generations', value: `${st.visionRegenerations ?? 1} per part that fails the vision check` },
        { label: 'Time limit', value: `${Math.round(st.taskTimeoutMs / 60_000)} min per model call; 20 min per planning run` },
        { label: 'Duplicate protection', value: 'A finished part is never paid for twice; an interrupted paid call is resumed, or you are asked first' },
      ],
    };
  }

  buildReport(projectId: string): ProjectReport {
    const r = this.row(projectId)!; const p = this.get(r.brand_id, projectId); const preset = presetOf(p.request.preset);
    const sel = p.concepts.find((c) => c.id === r.selected_concept_id) ?? null;
    const usage = this.d.db.prepare("SELECT COUNT(*) n, COALESCE(SUM(est_cost_usd),0) cost FROM usage_records WHERE workflow_id=? AND status='ok'").get(p.workflowId) as { n: number; cost: number };
    const missing = [...new Set(p.assets.flatMap((a) => (a.meta.missing as string[] | undefined) ?? []))];
    const ready = p.assets.filter((a) => a.status === 'ready'); const checked = p.assets.filter((a) => a.vision && !a.vision.skipped).length; const unchecked = p.assets.filter((a) => a.vision?.skipped).length;
    const pack = p.evidencePack ?? this.gather(this.d.brands.require(r.brand_id), p.request); // the evidence the plan actually used
    const plan = this.productionPlan(p.request, r.brand_id, p.script);
    const pol = p.script ? policyCheck({ platform: p.request.platform, caption: p.script.caption, beats: p.script.beats, hashtags: p.script.hashtags, brief: p.request.brief, archetype: sel?.archetype ?? null, category: null, generated: ready.filter((a) => !['brand-library', 'ffmpeg'].includes(a.provider ?? '')).map((a) => ({ kind: a.kind })), music: null, brandAssets: [] }) : { findings: [], aiDisclosure: null };
    return {
      summary: `${ready.length} of ${p.assets.length} asset(s) produced for “${p.title}” on ${p.request.platform}${preset ? ` at ${preset.width}×${preset.height}` : ''}. ${p.iterations.length} script iteration(s).${checked ? ` ${checked} asset(s) vision-checked.` : ''}${unchecked ? ` ${unchecked} not vision-checked (no vision model).` : ''}${missing.length ? ` Missing keys: ${missing.join(', ')}.` : ''}`,
      brief: p.request.brief, preset: preset ? { key: p.request.preset, label: preset.label, width: preset.width, height: preset.height } : null, selectedConcept: sel?.title ?? null,
      evidence: sel?.evidence ?? [], gaps: pack.gaps, iterations: p.iterations, unresolved: (p.iterations.at(-1)?.issues ?? []).filter((x) => x.severity !== 'minor'),
      assets: p.assets.map((a) => ({ id: a.id, kind: a.kind, url: a.url, status: a.status, provider: a.provider, qaOk: a.qa?.ok ?? null })), missingKeys: missing,
      modelCalls: usage.n, costUsd: +usage.cost.toFixed(4), caption: p.script?.caption ?? null, hashtags: p.script?.hashtags ?? [],
      performanceNote: 'No performance prediction is made. After publishing, real metrics from connected accounts are compared with this brand’s own history on the Performance page, and feed back into future scoring.',
      generatedAt: nowIso(), spendUsd: p.spentUsd, review: p.script?.review, look: plan0Visual(p.request) ? this.look(this.d.brands.require(r.brand_id), p.request, sel, p.id, p.script).summary : null, claims: p.claims, policy: p.policy.length ? p.policy : [...pol.findings, ...ugcPolicy(p.request)], aiDisclosure: pol.aiDisclosure ?? (plan.some((x) => x.source === 'generate') ? null : null),
    };
  }

  /* ───────── natural-language partial edits ───────── */
  /**
   * "Make the hook punchier": only the parts the instruction is about are rewritten (the rest is kept word for word), rules are re-run,
   * the edit is remembered as feedback, and — if media was already produced — only the affected slots are re-made after a new approval.
   */
  async edit(brandId: string, id: string, instruction: string): Promise<CreativeProjectDto> {
    const p = this.get(brandId, id); const text = instruction.trim();
    if (text.length < 4) throw new OvelleError('bad_request', 'Say what to change, e.g. “make the hook punchier”');
    if (!['awaiting_approval', 'completed'].includes(p.status) || !p.script) throw new OvelleError('bad_request', `Edits work on a script waiting for approval or a completed project (this one is ${p.status})`);
    const brand = this.d.brands.require(brandId); const r = this.row(id)!; const wf = r.workflow_id as string;
    const pack: Pack = { evidence: p.evidencePack?.evidence ?? [], text: (p.evidencePack?.evidence ?? []).map((e, i) => `[F${i + 1}] ${e.label}`).join('\n'), gaps: [], brandAssets: [] };
    const craft = this.craft(brand, p.request, pack, wf, new AbortController().signal, id);
    this.d.crew.work('mira', wf, 'working', `Editing: ${text.slice(0, 60)}`);
    let res;
    try { res = await partialEdit(craft, this.draftOf(p.script), text); } finally { this.d.crew.idle('mira'); }
    if (!res.changed.length) throw new OvelleError('invalid_response', 'The edit changed nothing — try a more specific instruction (e.g. “make the hook a question”)');
    const iteration = Math.max(...p.scripts.map((s) => s.iteration)) + 1;
    const concept = p.concepts.find((c) => c.status === 'selected')!;
    const script = this.saveScript(id, concept.id, iteration, p.request.durationSec ?? null, res.draft, 'edit');
    const rc = ruleCheck({ durationSec: p.request.durationSec ?? null, ...res.draft }, p.request, brand, pack.evidence.map((e) => e.label), { competitors: craft.competitors, archetype: concept.archetype, pastScripts: craft.pastScripts, outsideCopy: craft.outsideCopy });
    this.set(id, { claims: rc.claims, policy: this.policyFor(brand, p.request, concept.archetype, script) });
    this.d.feedback.record(brandId, { projectId: id, conceptId: concept.id, kind: 'edit', note: text, context: { changed: res.changed } });
    this.d.crew.say(wf, 'mira', 'ava', 'info', `Owner edit — “${text.slice(0, 140)}”. Changed: ${res.changed.join(', ')}.${res.summary ? ` ${res.summary}` : ''}${rc.issues.some((x) => x.severity !== 'minor') ? ` Rule check: ${rc.issues.filter((x) => x.severity !== 'minor').map((x) => x.detail).join('; ').slice(0, 200)}` : ''}`);
    // What has to be re-made: text-only changes need no new media.
    const affects = (slot: string) => (res.changed.includes('voiceover') || res.changed.includes('timing') ? slot === 'voiceover' || slot.startsWith('video') : false)
      || (res.changed.includes('visual') ? /^(image|slide-\d+|clip-\d+|scene-\d+|video)/.test(slot) : false) || (res.changed.includes('onscreen') ? slot.startsWith('video') : false);
    if (p.status === 'awaiting_approval') {
      const old = p.approvalId; this.set(id, { approval_id: null }); if (old && this.d.approvals.get(old)?.status === 'pending') this.d.approvals.resolve(old, 'reject', 'Superseded by an edit');
      this.requestApproval(id, brand, p.request);
    } else {
      const stale = p.assets.filter((a) => affects(String(a.meta.slot ?? '')));
      if (stale.length) {
        this.d.db.prepare(`UPDATE creative_assets SET status='stale' WHERE id IN (${stale.map(() => '?').join(',')})`).run(...stale.map((a) => a.id));
        const slots = stale.map((a) => String(a.meta.slot)); const extra = this.productionPlan(p.request, brandId, script).filter((x) => x.source !== 'generate' && x.source !== 'brand').map((x) => x.slot);
        this.requestApproval(id, brand, p.request, { restage: [...new Set([...slots, ...extra.filter((s) => slots.some((x) => s.startsWith(x)) || s === 'video')])] });
      } else this.set(id, { report: this.buildReport(id) });
    }
    return this.get(brandId, id);
  }

  /**
   * Bring back an earlier script version. It is saved as a new iteration (history is never rewritten) and goes through the
   * same checks and approval as an edit: nothing already approved is reused for different words.
   */
  restoreScript(brandId: string, id: string, scriptId: string): CreativeProjectDto {
    const p = this.get(brandId, id); const old = p.scripts.find((x) => x.id === scriptId);
    if (!old) throw new OvelleError('bad_request', 'That script version does not belong to this project');
    if (!['awaiting_approval', 'completed'].includes(p.status) || !p.script) throw new OvelleError('bad_request', `Versions can be restored on a script waiting for approval or a completed project (this one is ${p.status})`);
    if (old.id === p.script.id) throw new OvelleError('bad_request', 'That version is already the current one');
    const brand = this.d.brands.require(brandId); const r = this.row(id)!; const wf = r.workflow_id as string;
    const pack: Pack = { evidence: p.evidencePack?.evidence ?? [], text: '', gaps: [], brandAssets: [] };
    const craft = this.craft(brand, p.request, pack, wf, new AbortController().signal, id);
    const concept = p.concepts.find((c) => c.status === 'selected')!;
    const draft = this.draftOf(old); const iteration = Math.max(...p.scripts.map((x) => x.iteration)) + 1;
    const script = this.saveScript(id, concept.id, iteration, p.request.durationSec ?? null, draft, 'edit');
    const rc = ruleCheck({ durationSec: p.request.durationSec ?? null, ...draft }, p.request, brand, pack.evidence.map((e) => e.label), { competitors: craft.competitors, archetype: concept.archetype, pastScripts: craft.pastScripts, outsideCopy: craft.outsideCopy });
    this.set(id, { claims: rc.claims, policy: this.policyFor(brand, p.request, concept.archetype, script) });
    this.d.crew.say(wf, 'mira', 'ava', 'info', `Owner restored script version ${old.iteration} as version ${iteration}.`);
    if (p.status === 'awaiting_approval') {
      const prev = p.approvalId; this.set(id, { approval_id: null }); if (prev && this.d.approvals.get(prev)?.status === 'pending') this.d.approvals.resolve(prev, 'reject', 'Superseded by a restored version');
      this.requestApproval(id, brand, p.request);
    } else {
      // Different words mean different voice-over, captions and visuals: everything made from the script is re-made after approval.
      const stale = p.assets.filter((a) => /^(voiceover|video|image|slide-\d+|clip-\d+|scene-\d+)/.test(String(a.meta.slot ?? '')));
      if (stale.length) this.d.db.prepare(`UPDATE creative_assets SET status='stale' WHERE id IN (${stale.map(() => '?').join(',')})`).run(...stale.map((a) => a.id));
      this.requestApproval(id, brand, p.request, { restage: [...new Set(stale.map((a) => String(a.meta.slot)))] });
    }
    return this.get(brandId, id);
  }

  /* ───────── hand-off to publishing ───────── */
  /**
   * Turn a completed project into a draft for the calendar. Zernio needs a public https media URL (local files cannot be posted); the
   * draft's QA says so when it is missing. Scheduling then goes through the normal publish approval.
   */
  toDraft(brandId: string, id: string, mediaUrl?: string | null): string {
    const p = this.get(brandId, id); if (p.status !== 'completed' || !p.script) throw new OvelleError('bad_request', 'Only completed projects can be scheduled');
    // The project's own draft: hook-test versions share the project but are variants of it, never the draft to schedule.
    const ex = this.d.db.prepare('SELECT id FROM content_drafts WHERE studio_project_id=? AND brand_id=? AND variant_of IS NULL ORDER BY created_at LIMIT 1').get(id, brandId) as { id: string } | undefined;
    const format = p.request.deliverables.includes('video') ? 'video' : p.request.deliverables.includes('carousel') ? 'carousel' : 'image';
    const caption = `${p.script.caption}${p.script.hashtags.length ? `\n\n${p.script.hashtags.join(' ')}` : ''}`.slice(0, 6000);
    let url: string | null = null; if (mediaUrl?.trim()) { try { const u = new URL(mediaUrl.trim()); if (u.protocol !== 'https:') throw new Error('x'); url = u.toString(); } catch { throw new OvelleError('bad_request', 'The media URL must be a public https link'); } }
    if (ex) { this.d.db.prepare('UPDATE content_drafts SET caption=?, media_url=COALESCE(?,media_url), updated_at=? WHERE id=?').run(caption, url, nowIso(), ex.id); return ex.id; }
    const did = newId('drf');
    this.d.db.prepare("INSERT INTO content_drafts (id,brand_id,campaign_id,concept_id,platform,format,caption,script,shot_list,hashtags,alt_text,media_url,author,method,status,studio_project_id,created_at,updated_at) VALUES (?,?,NULL,?,?,?,?,?,?,?,?,?,'mira','studio','draft',?,?,?)")
      .run(did, brandId, p.concepts.find((c) => c.status === 'selected')?.id ?? null, p.request.platform, format, caption, p.script.beats.map((b) => `${b.t0}–${b.t1}s ${b.voiceover}`).join('\n'), JSON.stringify(p.script.beats.map((b) => b.visual)), JSON.stringify(p.script.hashtags), p.concepts.find((c) => c.status === 'selected')?.visual.slice(0, 900) ?? null, url, id, nowIso(), nowIso());
    return did;
  }

  assetFile(brandId: string, assetId: string): { path: string; mime: string } {
    const r = this.d.db.prepare('SELECT path, mime, status FROM creative_assets WHERE id=? AND brand_id=?').get(assetId, brandId) as { path: string; mime: string; status: string } | undefined;
    if (!r || !['ready', 'stale'].includes(r.status) || !r.path || !fs.existsSync(r.path)) throw new OvelleError('missing_input', 'Asset not found');
    return { path: r.path, mime: r.mime };
  }
  /** Concepts used across this brand's projects, for the diversity view. */
  diversity(brandId: string) {
    const rows = this.d.db.prepare("SELECT archetype, COUNT(*) n FROM creative_concepts WHERE brand_id=? AND status IN ('selected','shortlisted','candidate') GROUP BY archetype ORDER BY n DESC").all(brandId) as { archetype: string; n: number }[];
    return { used: rows, unused: ARCHETYPES.filter((a) => !rows.some((r) => r.archetype === a)) };
  }
  normalizedTitle(s: string) { return normKey(s); }
  /** Fixed-brief evaluation entry point: the same creative steps on a synthetic brand and pack, never persisted. */
  craftFor(brand: BrandDto, req: CreativeRequest, pack: Pack, signal: AbortSignal, overrides: Partial<Record<PromptStage, string>>): CraftCtx {
    const c = this.craft(brand, req, pack, null, signal, null, overrides);
    return { ...c, past: [], blocks: { feedback: '', history: '', voice: '', references: '' }, refs: [], scoreFeedback: () => ({ value: 0.6, why: 'evaluation' }), scoreHistory: () => ({ value: 0.5, why: 'evaluation' }), copyCheck: () => null, voiceFit: () => ({ value: 0.6, why: 'evaluation' }), competitors: [] };
  }
}

export const statusIsTerminal = (s: ProjectStatus) => ['completed', 'failed', 'cancelled', 'rejected'].includes(s);

/** First sentence of the brief, cut at a word boundary (never mid-word) so lists and reports stay readable. */
export function shortTitle(brief: string, max = 72): string {
  const first = brief.trim().split(/(?<=[.!?])\s|\n/)[0].replace(/[.!?]+$/, '').trim();
  if (first.length <= max) return first;
  const cut = first.slice(0, max + 1); const at = cut.lastIndexOf(' ');
  return `${(at > max * 0.5 ? cut.slice(0, at) : first.slice(0, max)).replace(/[,;:–—-]+$/, '')}…`;
}

/** Whether the request makes any picture (the look bible only matters then). */
function plan0Visual(req: CreativeRequest): boolean { return req.deliverables.some((d) => d === 'image' || d === 'carousel' || d === 'video'); }

const FOCUS_STOP = new Set('a an and the of for to in on with about our your my we i you is are be make video videos short reel reels tiktok that this it its how why what want show showing people who from at by as or into'.split(' '));
/** The searchable topic of a brief: its first sentence's content words (and named products), at most 8 words. */
export function briefFocus(req: Pick<CreativeRequest, 'brief' | 'products'>): string {
  const first = req.brief.split(/(?<=[.!?])\s+|\n/)[0] ?? req.brief;
  const ws = (first.match(/[\p{L}\p{N}'’-]+/gu) ?? []).filter((w) => w.length > 2 && !FOCUS_STOP.has(w.toLowerCase()));
  return [...new Set([...(req.products ?? []).slice(0, 2), ...ws])].slice(0, 8).join(' ');
}
