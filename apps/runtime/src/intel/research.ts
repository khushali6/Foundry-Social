import { parseJson } from './studio-craft.js';
import type { BrandDto, CoverageDimension, CoverageDto, ResearchRunDto, ResearchStageDto, StageStatus, SourceDto } from '@ovelle/shared';
import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import type { JobCtx, JobQueue } from './jobs.js';
import type { BudgetService } from './budget.js';
import type { WebConnector, FetchedPage, PageImage, ZernioConnector } from './connectors.js';
import { imageSize } from '../services/care.js';
import type { EvidenceService } from './evidence.js';
import type { FactExtractor } from './extract.js';
import type { KnowledgeGraph } from './graph.js';
import type { SocialService } from './social.js';
import type { MediaService } from './media.js';
import type { CommentService } from './comments.js';
import type { AudienceService, CompetitorService } from './audience.js';
import type { PerformanceService } from './performance.js';
import type { BrandService } from '../services/brands.js';
import type { WorkflowStore } from '../orchestration/stores.js';
import type { TraceService } from '../services/trace.js';
import type { SearchService } from '../tools/search.js';
import type { ModelGateway } from '../providers/gateway.js';
import type { Crew } from './crew.js';
import { newId, nowIso, safeJson } from '../util/ids.js';
import { OvelleError, isAbort } from '../errors.js';
import { hashtags, normKey, hookOf } from './text.js';
import { parseSocialProfile } from './social.js';
import { host } from './extract.js';

export interface ResearchOptions { objective?: string; stages?: string[]; geography?: string | null; dateFrom?: string | null; dateTo?: string | null; platforms?: string[]; competitors?: string[]; depth?: 'quick' | 'standard' | 'deep'; sources?: { web?: boolean; search?: boolean; social?: boolean };
  /** A video brief: market and trend searches look for this topic (not only the brand's category). */ focus?: string | null;
  /** Run inside the caller's job (the studio's brief research) instead of queueing a separate job. */ inline?: boolean;
  /** The caller's workflow (a studio project): the run's model calls are counted there, and the run never changes that workflow's status. */ workflowId?: string }
const DEPTH_MULT = { quick: 0.4, standard: 1, deep: 2 } as const;
export const STAGES: { key: string; title: string; agent: string }[] = [
  { key: 'brand_profile', title: 'Brand profile & discovery', agent: 'mira' },
  { key: 'official_website', title: 'Official website', agent: 'noah' },
  { key: 'products', title: 'Products & site map', agent: 'noah' },
  { key: 'market', title: 'Market & category context', agent: 'noah' },
  { key: 'competitor_identification', title: 'Competitor identification', agent: 'ava' },
  { key: 'competitor_analysis', title: 'Competitor analysis', agent: 'noah' },
  { key: 'social_discovery', title: 'Social account discovery', agent: 'leo' },
  { key: 'social_ingestion', title: 'Social content ingestion', agent: 'leo' },
  { key: 'content_analysis', title: 'Content & video analysis', agent: 'mira' },
  { key: 'comment_analysis', title: 'Comment intelligence', agent: 'ava' },
  { key: 'audience', title: 'Audience insights', agent: 'ava' },
  { key: 'trends', title: 'Trends & memes', agent: 'mira' },
  { key: 'knowledge_graph', title: 'Knowledge graph', agent: 'mira' },
  { key: 'opportunities', title: 'Opportunity analysis', agent: 'mira' },
  { key: 'synthesis', title: 'Synthesis & coverage report', agent: 'mira' },
];
type StageOut = { status: Exclude<StageStatus, 'pending' | 'running'>; reason?: string | null; detail?: Record<string, unknown> };
interface Sx { run: ResearchRunDto; brand: BrandDto; signal: AbortSignal; wf: string; heartbeat(): void }
const PAGE_HINT = /(product|products|range|brand|brands|flavou?r|our-|about|story|heritage|portfolio|shop|collection|chocolate|bar|menu|offer)/i;
const PAGE_SKIP = /(login|signin|sign-in|register|account|cart|checkout|privacy|cookie|terms|legal|career|jobs|press-release|investor|sitemap|\.pdf$|\.jpe?g$|\.png$|\.zip$|mailto:|tel:)/i;

export interface ResearchDeps {
  db: DB; bus: EventBus; jobs: JobQueue; budget: BudgetService; web: WebConnector; zernio: ZernioConnector; evidence: EvidenceService; extractor: FactExtractor; graph: KnowledgeGraph;
  social: SocialService; media: MediaService; comments: CommentService; audience: AudienceService; competitors: CompetitorService; perf: PerformanceService; brands: BrandService;
  workflows: WorkflowStore; traces: TraceService; crew: Crew; search: SearchService; gateway: ModelGateway; hasModel: () => boolean;
}

/**
 * Brand research engine: a durable, staged, resumable run. Each stage records what it did, what it could not do and why, and every
 * claim it produces is a fact with verbatim evidence. The run executes as a job (leases + checkpoints), so a restart resumes after
 * the last completed stage. Office animation is driven from the real stage transitions.
 */
/** Product photos kept per brand from its own website. */
export const MAX_SITE_IMAGES = 4;

export class ResearchEngine {
  private fetches = new Map<string, number>(); private searches = new Map<string, number>();
  /** URL scheme for brand/competitor domains (tests serve fixture sites over plain http). */
  scheme: 'https' | 'http' = 'https';
  constructor(private d: ResearchDeps) {}

  /* ── run lifecycle ── */
  private sdto(r: Record<string, any>): ResearchStageDto { return { key: r.key, idx: r.idx, title: r.title, agentId: r.agent_id, status: r.status, reason: r.reason, detail: safeJson(r.detail, {}), startedAt: r.started_at, endedAt: r.ended_at }; }
  get(id: string, brandId?: string): ResearchRunDto {
    const r = this.d.db.prepare('SELECT * FROM research_runs WHERE id=?').get(id) as Record<string, any> | undefined;
    if (!r || (brandId && r.brand_id !== brandId)) throw new OvelleError('missing_input', 'Research run not found');
    const stages = (this.d.db.prepare('SELECT * FROM research_stages WHERE run_id=? ORDER BY idx').all(id) as Record<string, any>[]).map((x) => this.sdto(x));
    return { id: r.id, brandId: r.brand_id, workflowId: r.workflow_id, jobId: r.job_id, status: r.status, objective: r.objective, options: safeJson(r.options, {}), coverage: safeJson(r.coverage, null), summary: r.summary, error: r.error, createdAt: r.created_at, startedAt: r.started_at, endedAt: r.ended_at, stages };
  }
  list(brandId: string): ResearchRunDto[] { return (this.d.db.prepare('SELECT id FROM research_runs WHERE brand_id=? ORDER BY created_at DESC LIMIT 50').all(brandId) as { id: string }[]).map((r) => this.get(r.id)); }
  latest(brandId: string): ResearchRunDto | null { const r = this.d.db.prepare('SELECT id FROM research_runs WHERE brand_id=? ORDER BY created_at DESC LIMIT 1').get(brandId) as { id: string } | undefined; return r ? this.get(r.id) : null; }

  start(brandId: string, o: ResearchOptions = {}): ResearchRunDto {
    const brand = this.d.brands.requireActive(brandId);
    const active = this.d.db.prepare("SELECT id FROM research_runs WHERE brand_id=? AND status IN ('queued','running')").get(brandId) as { id: string } | undefined;
    if (active) throw new OvelleError('bad_request', 'A research run is already in progress for this brand');
    const objective = o.objective?.trim() || `Research ${brand.name}: brand, products, market, competitors, social presence, audience and opportunities`;
    // Brief research for a video runs inside that project's workflow, so its model cost counts towards the project's budget cap.
    const wf = o.workflowId ? { id: o.workflowId } : this.d.workflows.create(objective, null, 'intel', 'running', brandId);
    if (!o.workflowId) this.d.traces.start({ traceId: wf.id, kind: 'workflow', name: `Brand research · ${brand.name}`, workflowId: wf.id, agentId: 'mira', input: { brandId, objective } });
    const id = newId('run'); const now = nowIso();
    const only = o.stages?.length ? new Set(o.stages) : null;
    const src = { web: true, search: true, social: true, ...(o.sources ?? {}) };
    const off = (key: string): string | null => only && !only.has(key) ? 'Not selected for this run'
      : !src.search && ['market', 'trends'].includes(key) ? 'Web search is turned off for this run'
      : !src.social && ['social_discovery', 'social_ingestion'].includes(key) ? 'Social sources are turned off for this run'
      : !src.web && ['official_website', 'products', 'competitor_analysis'].includes(key) ? 'Website fetching is turned off for this run' : null;
    const stored: Record<string, unknown> = { stages: o.stages ?? null, geography: o.geography ?? null, dateFrom: o.dateFrom ?? null, dateTo: o.dateTo ?? null, platforms: o.platforms ?? [], competitors: o.competitors ?? [], depth: o.depth ?? 'standard', sources: src, ...(o.focus ? { focus: o.focus.slice(0, 300) } : {}), ...(o.workflowId ? { sharedWorkflow: true } : {}) };
    this.d.db.transaction(() => {
      this.d.db.prepare('INSERT INTO research_runs (id,brand_id,workflow_id,status,objective,options,created_at) VALUES (?,?,?,?,?,?,?)').run(id, brandId, wf.id, 'queued', objective, JSON.stringify(stored), now);
      STAGES.forEach((s, i) => { const why = off(s.key); this.d.db.prepare('INSERT INTO research_stages (id,run_id,key,idx,title,agent_id,status,reason) VALUES (?,?,?,?,?,?,?,?)').run(newId('stg'), id, s.key, i, s.title, s.agent, why ? 'skipped' : 'pending', why); });
    })();
    for (const raw of o.competitors ?? []) { const m = raw.match(/^\s*(.+?)\s*(?:[(,|]\s*((?:[\w-]+\.[\w.-]*[a-z]{2,}|localhost)(?::\d+)?)\s*\)?)?\s*$/i); const name = (m?.[1] ?? raw).trim(); if (name) this.d.competitors.upsert(brandId, { name, domain: m?.[2] ?? null, status: 'confirmed', source: 'user', rationale: 'Added for this research run' }); }
    if (!o.inline) {
      const job = this.d.jobs.enqueue({ kind: 'research.run', brandId, payload: { runId: id }, idempotencyKey: `research:${id}:start`, maxAttempts: 3, timeoutMs: 60 * 60_000 });
      this.d.db.prepare('UPDATE research_runs SET job_id=? WHERE id=?').run(job.id, id);
    }
    this.d.crew.say(wf.id, 'mira', 'noah', 'task_assignment', `New brand research for ${brand.name}. Start with the brand profile and the official website${brand.domain ? ` (${brand.domain})` : ''}; every claim needs a quoted source.`);
    this.emit(id);
    return this.get(id);
  }
  pause(id: string, brandId: string) { const r = this.get(id, brandId); if (!['queued', 'running'].includes(r.status)) throw new OvelleError('bad_request', `Run is ${r.status}`); this.setRun(id, { status: 'paused' }); this.wfSet(r, 'paused', { paused: true }); this.emit(id); return this.get(id); }
  resume(id: string, brandId: string) {
    const r = this.get(id, brandId); if (!['paused', 'needs_input', 'failed', 'cancelled'].includes(r.status)) throw new OvelleError('bad_request', `Run is ${r.status}`);
    for (const s of r.stages) if (s.status === 'running') this.setStage(id, s.key, { status: 'pending' });
    this.setRun(id, { status: 'queued', error: null, ended_at: null });
    const n = (this.d.db.prepare("SELECT COUNT(*) n FROM jobs WHERE kind='research.run' AND json_extract(payload,'$.runId')=?").get(id) as { n: number }).n;
    const job = this.d.jobs.enqueue({ kind: 'research.run', brandId, payload: { runId: id }, idempotencyKey: `research:${id}:resume:${n}`, maxAttempts: 3, timeoutMs: 60 * 60_000 });
    this.setRun(id, { job_id: job.id }); this.wfSet(r, 'running'); this.emit(id); return this.get(id);
  }
  /** Inline runs (inside a studio job) that are executing right now in this process. */
  private liveInline = new Set<string>();
  /** Mark a run that nothing is executing any more as failed, with its unfinished stages skipped. */
  closeOrphan(id: string, why: string) {
    this.setRun(id, { status: 'failed', error: why, ended_at: nowIso() });
    for (const s of this.get(id).stages) if (s.status === 'running' || s.status === 'pending') this.setStage(id, s.key, { status: 'skipped', reason: why });
    this.emit(id);
  }
  /** Runs left "running" with no live job (an inline run whose job died, or a crash): close them. */
  recoverOrphans(): number {
    const rows = this.d.db.prepare("SELECT id, job_id FROM research_runs WHERE status IN ('queued','running')").all() as { id: string; job_id: string | null }[];
    let n = 0;
    for (const r of rows) {
      const inline = !r.job_id; // runs inside a studio job have no job of their own
      if (inline ? this.liveInline.has(r.id) : ['queued', 'running'].includes(this.d.jobs.get(r.job_id!)?.status ?? '')) continue;
      this.closeOrphan(r.id, inline ? 'Ended with the video job' : 'Its background job is no longer running'); n++;
    }
    return n;
  }
  cancel(id: string, brandId: string) {
    const r = this.get(id, brandId); if (['completed', 'cancelled'].includes(r.status)) return r;
    this.setRun(id, { status: 'cancelled', ended_at: nowIso() }); if (r.jobId) { try { this.d.jobs.cancel(r.jobId); } catch { /* finished */ } }
    for (const s of r.stages) if (s.status === 'running' || s.status === 'pending') this.setStage(id, s.key, { status: 'skipped', reason: 'Run cancelled' });
    this.wfSet(r, 'cancelled', { completed: true }); this.emit(id); return this.get(id);
  }
  rerunStage(id: string, brandId: string, key: string) {
    const r = this.get(id, brandId); if (!STAGES.some((s) => s.key === key)) throw new OvelleError('bad_request', 'Unknown stage');
    if (['queued', 'running'].includes(r.status)) throw new OvelleError('bad_request', 'Wait for the run to finish or pause it first');
    this.setStage(id, key, { status: 'pending', reason: null }); this.setRun(id, { status: 'queued' });
    const job = this.d.jobs.enqueue({ kind: 'research.run', brandId, payload: { runId: id, only: [key, 'synthesis'] }, idempotencyKey: `research:${id}:rerun:${key}:${Date.now()}`, maxAttempts: 2 });
    this.setRun(id, { job_id: job.id }); this.wfSet(r, 'running'); this.emit(id); return this.get(id);
  }
  /** A run inside a studio project's workflow never changes that workflow's status (the project owns it). */
  private wfSet(r: { workflowId?: string | null; options?: unknown }, status: Parameters<WorkflowStore['setStatus']>[1], extra?: Parameters<WorkflowStore['setStatus']>[2]) { if ((r.options as { sharedWorkflow?: boolean } | null)?.sharedWorkflow || !r.workflowId) return; this.d.workflows.setStatus(r.workflowId, status, extra); }
  private setRun(id: string, p: Record<string, unknown>) { const k = Object.keys(p); this.d.db.prepare(`UPDATE research_runs SET ${k.map((x) => `${x}=?`).join(',')} WHERE id=?`).run(...k.map((x) => (p[x] !== null && typeof p[x] === 'object' ? JSON.stringify(p[x]) : p[x])), id); }
  private setStage(runId: string, key: string, p: { status?: StageStatus; reason?: string | null; detail?: Record<string, unknown>; started_at?: string | null; ended_at?: string | null }) {
    const sets: string[] = []; const a: unknown[] = [];
    for (const [k, v] of Object.entries(p)) { sets.push(`${k}=?`); a.push(k === 'detail' ? JSON.stringify(v) : v); }
    this.d.db.prepare(`UPDATE research_stages SET ${sets.join(',')} WHERE run_id=? AND key=?`).run(...a, runId, key);
  }
  private emit(id: string) { const r = this.d.db.prepare('SELECT brand_id, status FROM research_runs WHERE id=?').get(id) as { brand_id: string; status: string }; this.d.bus.emit({ type: 'research.updated', payload: { runId: id, brandId: r.brand_id, status: r.status } }); }

  /**
   * Research for one video brief, run inside the studio's own job: the market stage searches what people say about the topic, the
   * trend stage what is being made about it now, and competitor identification who else talks to this audience. It is an ordinary
   * research run (listed under Research, every fact with its quoted source); nothing is invented when search or pages fail.
   */
  async briefScan(brandId: string, focus: string, objective: string, ctx: Pick<JobCtx, 'signal' | 'heartbeat'> & { workflowId?: string }): Promise<{ runId: string; status: string; stages: { key: string; title: string; status: string; reason: string | null }[]; facts: number; sources: number }> {
    // The brand's own site needs no search: read it first when nothing from it is known yet, so a blocked search still leaves real,
    // quoted facts about the products (the live test had 0 facts while the site was one fetch away).
    const brand = this.d.brands.require(brandId);
    const ownSite = !!brand.domain && !(this.d.db.prepare("SELECT COUNT(*) n FROM facts WHERE brand_id=? AND stage='official_website' AND status='grounded'").get(brandId) as { n: number }).n;
    const keys = [...(ownSite ? ['official_website', 'products'] : []), 'market', 'competitor_identification', 'trends'];
    const run = this.start(brandId, { objective, focus, workflowId: ctx.workflowId, depth: 'quick', stages: keys, sources: { web: true, search: true, social: false }, inline: true });
    this.liveInline.add(run.id);
    try {
      await this.execute({ runId: run.id }, { job: { id: `inline:${run.id}` } as JobCtx['job'], signal: ctx.signal, attempt: 1, checkpoint: () => null, saveCheckpoint: () => undefined, heartbeat: ctx.heartbeat });
    } finally {
      this.liveInline.delete(run.id);
      // Runs inside the studio's job: if that job is stopped or times out, close the run so it never stays "running" (which
      // blocked deleting the brand in the live test).
      if (['queued', 'running'].includes(this.get(run.id).status)) this.closeOrphan(run.id, ctx.signal.aborted ? 'Stopped with the video job' : 'Ended with the video job');
    }
    const fin = this.get(run.id);
    const facts = (this.d.db.prepare("SELECT COUNT(*) n FROM facts WHERE run_id=? AND status='grounded'").get(run.id) as { n: number }).n;
    const sources = (this.d.db.prepare("SELECT COUNT(*) n FROM sources WHERE run_id=? AND status='ok'").get(run.id) as { n: number }).n;
    return { runId: run.id, status: fin.status, stages: fin.stages.filter((x) => keys.includes(x.key)).map((x) => ({ key: x.key, title: x.title, status: x.status, reason: x.reason })), facts, sources };
  }
  /** When this brand last finished a research run (any kind), for deciding whether a brief needs fresh research. */
  lastCompletedAt(brandId: string): string | null { return (this.d.db.prepare("SELECT ended_at FROM research_runs WHERE brand_id=? AND status IN ('completed','needs_input') ORDER BY ended_at DESC LIMIT 1").get(brandId) as { ended_at: string } | undefined)?.ended_at ?? null; }
  activeRun(brandId: string): boolean { return !!this.d.db.prepare("SELECT id FROM research_runs WHERE brand_id=? AND status IN ('queued','running')").get(brandId); }

  /* ── execution (job handler) ── */
  async execute(p: { runId: string; only?: string[] }, ctx: JobCtx) {
    const run0 = this.get(p.runId);
    if (['cancelled', 'completed'].includes(run0.status) && !p.only) return { skipped: run0.status };
    if (run0.status === 'paused') return { paused: true };
    const brand = this.d.brands.require(run0.brandId);
    this.setRun(p.runId, { status: 'running', started_at: run0.startedAt ?? nowIso() });
    this.wfSet(run0, 'running', { started: true });
    this.fetches.set(p.runId, (this.d.db.prepare("SELECT COUNT(*) n FROM sources WHERE run_id=? AND kind NOT IN ('user','social_comments','metrics','social_content','media')").get(p.runId) as { n: number }).n);
    const root = (run0.options as { sharedWorkflow?: boolean } | null)?.sharedWorkflow ? null : this.d.traces.rootSpan(run0.workflowId!); // a studio project's root span is the project's to close
    const cp = ctx.checkpoint<{ done: string[] }>() ?? { done: [] };
    this.emit(p.runId);
    for (const st of STAGES) {
      ctx.signal.throwIfAborted();
      const cur = this.get(p.runId);
      if (cur.status === 'paused') { this.d.crew.idle(st.agent); return { paused: true }; }
      if (cur.status === 'cancelled') return { cancelled: true };
      if (p.only && !p.only.includes(st.key)) continue;
      const stage = cur.stages.find((s) => s.key === st.key)!;
      if (!p.only && (cp.done.includes(st.key) || ['completed', 'skipped', 'needs_input', 'failed', 'blocked'].includes(stage.status))) continue;
      this.setStage(p.runId, st.key, { status: 'running', reason: null, started_at: nowIso(), ended_at: null });
      this.d.crew.work(st.agent, cur.workflowId, st.key === 'synthesis' || st.key === 'knowledge_graph' ? 'thinking' : st.key.includes('analysis') || st.key === 'audience' ? 'reading' : 'working', `${st.title} · ${brand.name}`);
      this.emit(p.runId);
      const span = this.d.traces.start({ traceId: cur.workflowId!, parentId: root, kind: 'task', name: `Stage ${stage.idx + 1}: ${st.title}`, workflowId: cur.workflowId, agentId: st.agent, input: { stage: st.key, brandId: brand.id } });
      let out: StageOut;
      try { out = await this.runStage(st.key, { run: cur, brand: this.d.brands.require(brand.id), signal: ctx.signal, wf: cur.workflowId!, heartbeat: ctx.heartbeat }); }
      catch (e) {
        if (isAbort(e) || ctx.signal.aborted) { this.setStage(p.runId, st.key, { status: 'pending', reason: null }); this.d.traces.end(span, { status: 'cancelled' }); this.d.crew.idle(st.agent); throw e; }
        const fe = e instanceof OvelleError ? e : null;
        out = { status: fe?.kind === 'budget' || fe?.kind === 'auth' || fe?.kind === 'permission' ? 'blocked' : 'failed', reason: (e as Error).message.slice(0, 500) };
      }
      if (out.status === 'completed') {
        const retired = this.d.graph.retireStale(brand.id, p.runId, [st.key]);
        if (retired) out = { ...out, detail: { ...(out.detail ?? {}), graphEdgesRetired: retired } };
      }
      this.setStage(p.runId, st.key, { status: out.status, reason: out.reason ?? null, detail: out.detail ?? {}, ended_at: nowIso() });
      this.d.traces.end(span, { status: out.status === 'failed' ? 'error' : 'ok', output: { status: out.status, reason: out.reason, detail: out.detail } });
      cp.done.push(st.key); ctx.saveCheckpoint(cp); ctx.heartbeat();
      this.handoff(st.key, cur.workflowId!, brand, out);
      this.emit(p.runId);
    }
    const fin = this.get(p.runId);
    const coverage = this.coverage(fin);
    const status = fin.stages.some((s) => s.status === 'needs_input') ? 'needs_input' : fin.stages.every((s) => s.status === 'failed' || s.status === 'skipped') ? 'failed' : 'completed';
    this.setRun(p.runId, { status, coverage, ended_at: nowIso(), error: status === 'failed' ? 'No stage completed' : null });
    this.wfSet(fin, status === 'failed' ? 'failed' : 'completed', { completed: true, summary: fin.summary ?? null });
    if (root) this.d.traces.end(root, { status: status === 'failed' ? 'error' : 'ok', output: { coverage: coverage.score } });
    for (const s of STAGES) this.d.crew.idle(s.agent);
    if (status !== 'failed') this.d.crew.celebrate('mira', `Research on ${brand.name} ${status === 'needs_input' ? 'needs your input' : 'complete'} · coverage ${Math.round(coverage.score * 100)}%`);
    this.emit(p.runId);
    return { status, coverage: coverage.score };
  }
  private handoff(key: string, wf: string, brand: BrandDto, out: StageOut) {
    const s = STAGES.findIndex((x) => x.key === key); const next = STAGES[s + 1]; const from = STAGES[s].agent;
    const msg = `${STAGES[s].title}: ${out.status}${out.reason ? ` — ${out.reason}` : ''}.`;
    if (next && next.agent !== from) this.d.crew.say(wf, from, next.agent, out.status === 'completed' ? 'task_completed' : 'info', `${msg} Over to you for ${next.title.toLowerCase()} on ${brand.name}.`);
    else if (out.status === 'needs_input') this.d.crew.say(wf, from, 'mira', 'escalation', msg);
  }

  /* ── helpers ── */
  private opts(sx: Sx): ResearchOptions { return (sx.run.options ?? {}) as ResearchOptions; }
  private mult(sx: Sx) { return DEPTH_MULT[this.opts(sx).depth ?? 'standard'] ?? 1; }
  private async fetchPage(sx: Sx, url: string, kind: string): Promise<{ source: SourceDto; page: FetchedPage } | null> {
    const used = this.fetches.get(sx.run.id) ?? 0; const limit = Math.max(2, Math.round(this.d.budget.settings().webFetchesPerRun * this.mult(sx)));
    if (used >= limit) return null;
    this.fetches.set(sx.run.id, used + 1); sx.heartbeat();
    try {
      const page = await this.d.web.scrape(url, sx.brand.id, sx.signal);
      const text = `Title: ${page.title}\nDescription: ${page.description}\n${page.text}`;
      const source = this.d.evidence.addSource({ brandId: sx.brand.id, runId: sx.run.id, url: page.url || url, title: page.title || host(url), kind, fetchedVia: page.via, status: 'ok', httpStatus: page.status, text });
      return { source, page };
    } catch (e) {
      if (isAbort(e) || sx.signal.aborted) throw e;
      if (e instanceof OvelleError && e.kind === 'budget') throw e;
      this.d.evidence.addSource({ brandId: sx.brand.id, runId: sx.run.id, url, title: host(url), kind, fetchedVia: this.d.web.firecrawlConfigured() ? 'firecrawl' : 'direct', status: 'failed', error: (e as Error).message.slice(0, 400) });
      return null;
    }
  }
  private async searchWeb(sx: Sx, q: string, max = 5) {
    const used = this.searches.get(sx.run.id) ?? 0; if (used >= Math.max(1, Math.round(this.d.budget.settings().searchQueriesPerRun * this.mult(sx)))) return [];
    this.searches.set(sx.run.id, used + 1); this.d.budget.reserve('search_queries', 1, sx.brand.id);
    return this.d.search.search(q, max, sx.signal);
  }
  private stageDetail(runId: string, key: string): Record<string, any> { return safeJson((this.d.db.prepare('SELECT detail FROM research_stages WHERE run_id=? AND key=?').get(runId, key) as { detail: string } | undefined)?.detail, {}); }
  /** Provenance for graph writes: which run and stage asserted an edge, so later runs can retire what they no longer support. */
  private prov(sx: Sx, stage: string) { return { runId: sx.run.id, stage }; }
  private brandNode(brand: BrandDto) { return this.d.graph.upsertNode(brand.id, 'brand', brand.name, { domain: brand.domain, category: brand.category, industry: brand.industry }, 1); }

  private async runStage(key: string, sx: Sx): Promise<StageOut> {
    switch (key) {
      case 'brand_profile': return this.stBrandProfile(sx);
      case 'official_website': return this.stWebsite(sx);
      case 'products': return this.stProducts(sx);
      case 'market': return this.stMarket(sx);
      case 'competitor_identification': return this.stCompetitorId(sx);
      case 'competitor_analysis': return this.stCompetitorAnalysis(sx);
      case 'social_discovery': return this.stSocialDiscovery(sx);
      case 'social_ingestion': return this.stSocialIngestion(sx);
      case 'content_analysis': return this.stContent(sx);
      case 'comment_analysis': return this.stComments(sx);
      case 'audience': return this.stAudience(sx);
      case 'trends': return this.stTrends(sx);
      case 'knowledge_graph': return this.stGraph(sx);
      case 'opportunities': return this.stOpportunities(sx);
      case 'synthesis': return this.stSynthesis(sx);
      default: throw new OvelleError('bad_request', `Unknown stage ${key}`);
    }
  }

  /* 1 */ private stBrandProfile({ brand, run }: Sx): StageOut {
    const lines: [string, string, string][] = [];
    const add = (label: string, pred: string, v: string | null | undefined) => { if (v && v.trim()) lines.push([label, pred, v.trim()]); };
    add('Description', 'describes', brand.description); add('Industry', 'industry', brand.industry); add('Category', 'category', brand.category); add('Geography', 'market', brand.geography);
    add('Positioning', 'positioning', brand.positioning); add('Audience', 'audience', brand.audience); add('Tone of voice', 'tone', brand.tone); add('Values', 'values', brand.values); add('Restrictions', 'restriction', brand.restrictions);
    for (const p of brand.products) add('Product', 'offers_product', p);
    for (const c of brand.competitors) add('Competitor', 'competitor', c);
    if (brand.languages.length) add('Languages', 'language', brand.languages.join(', '));
    const text = [`Brand: ${brand.name}`, ...(brand.domain ? [`Website: ${brand.domain}`] : []), ...lines.map(([l, , v]) => `${l}: ${v}`)].join('\n');
    const src = this.d.evidence.addSource({ brandId: brand.id, runId: run.id, url: `foundry://brand/${brand.id}`, title: `${brand.name} — brand profile (entered by you)`, kind: 'user', fetchedVia: 'user', status: 'ok', text });
    let n = 0;
    for (const [label, pred, v] of lines) { this.d.evidence.addFact({ brandId: brand.id, runId: run.id, stage: 'brand_profile', subject: brand.name, predicate: pred, object: v, statement: `${label} (brand profile): ${v}`, claimType: 'stated', confidence: 0.9, method: 'user_profile', evidence: [{ sourceId: src.id, excerpt: `${label}: ${v}` }] }); n++; }
    this.brandNode(brand);
    for (const c of brand.competitors) this.d.competitors.upsert(brand.id, { name: c, status: 'confirmed', source: 'user', rationale: 'Listed in the brand profile' });
    const missing = ['description', 'positioning', 'audience', 'tone', 'values'].filter((k) => !(brand as unknown as Record<string, unknown>)[k]);
    return { status: 'completed', reason: missing.length ? `Profile incomplete: ${missing.join(', ')} not set` : null, detail: { statedFacts: n, missing, sourceId: src.id } };
  }
  /* 2 */ private async stWebsite(sx: Sx): Promise<StageOut> {
    const { brand, run } = sx;
    if (!brand.domain) return { status: 'skipped', reason: 'No website domain in the brand profile' };
    let got: Awaited<ReturnType<ResearchEngine['fetchPage']>> = null; const tried: string[] = []; let lastErr = '';
    for (const url of [`${this.scheme}://${brand.domain}/`, ...(brand.domain.startsWith('www.') || /:\d+$/.test(brand.domain) ? [] : [`${this.scheme}://www.${brand.domain}/`])]) {
      tried.push(url); got = await this.fetchPage(sx, url, 'official_site'); if (got) break;
      lastErr = (this.d.db.prepare('SELECT error FROM sources WHERE brand_id=? AND url=?').get(brand.id, url) as { error: string } | undefined)?.error ?? '';
    }
    if (!got) return { status: 'failed', reason: `Could not fetch the official website (${lastErr || 'unreachable'})`, detail: { tried } };
    const ex = await this.d.extractor.extract({ brandId: brand.id, runId: run.id, stage: 'official_website', subject: brand.name, source: got.source, text: this.d.evidence.sourceText(brand.id, got.source.id).text, focus: [brand.name, ...brand.products, 'founded', 'mission', 'product', 'range'], agentId: 'noah', workflowId: sx.wf, signal: sx.signal, max: 10 });
    return { status: 'completed', detail: { url: got.source.url, via: got.page.via, facts: ex.facts.length, ungrounded: ex.ungrounded, method: ex.method, injectionSuspected: ex.injectionSuspected, links: got.page.links.slice(0, 400), images: (got.page.images ?? []).slice(0, 60) } };
  }
  /* 3 */ private async stProducts(sx: Sx): Promise<StageOut> {
    const { brand, run } = sx; const site = this.stageDetail(run.id, 'official_website');
    if (!site.url) return { status: 'skipped', reason: 'Official website was not fetched' };
    const origin = new URL(site.url).origin;
    const map = await this.d.web.map(site.url, brand.id, sx.signal, site.links ?? []);
    const slugs = brand.products.map((p) => normKey(p).replace(/ /g, '-')).filter((s) => s.length > 2);
    const cand = [...new Set(map.urls)].filter((u) => { try { const x = new URL(u); return x.origin === origin && x.pathname.length > 1 && !PAGE_SKIP.test(u); } catch { return false; } })
      .map((u) => ({ u, s: (PAGE_HINT.test(u) ? 2 : 0) + (slugs.some((s) => u.toLowerCase().includes(s)) ? 3 : 0) - u.split('/').length * 0.1 })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, Math.max(2, Math.round(8 * this.mult(sx))));
    const fetched: string[] = []; const failed: string[] = []; let facts = 0; let ungrounded = 0;
    const images: (PageImage & { page: string })[] = [...((site.images ?? []) as PageImage[]).map((x) => ({ ...x, page: site.url as string }))];
    for (const { u } of cand) {
      const got = await this.fetchPage(sx, u, 'official_site'); if (!got) { failed.push(u); continue; }
      fetched.push(u); for (const im of got.page.images ?? []) images.push({ ...im, page: u });
      const ex = await this.d.extractor.extract({ brandId: brand.id, runId: run.id, stage: 'products', subject: brand.name, source: got.source, text: this.d.evidence.sourceText(brand.id, got.source.id).text, focus: [...brand.products, 'flavour', 'flavor', 'range', 'variant', 'pack', 'new'], agentId: 'noah', workflowId: sx.wf, signal: sx.signal, max: 8 });
      facts += ex.facts.length; ungrounded += ex.ungrounded;
    }
    const bn = this.brandNode(brand);
    for (const p of brand.products) { const pn = this.d.graph.upsertNode(brand.id, 'product', p, { stated: true }, 0.9); const f = this.d.evidence.facts(brand.id, { subject: brand.name }).filter((x) => x.predicate === 'offers_product' && normKey(x.object) === normKey(p)).map((x) => x.id); this.d.graph.link(brand.id, bn.id, pn.id, 'offers', { ...this.prov(sx, 'products'), confidence: 0.9, method: 'user_profile', evidence: f }); }
    for (const f of this.d.evidence.facts(brand.id, { stage: 'products', status: 'grounded' }).concat(this.d.evidence.facts(brand.id, { stage: 'official_website', status: 'grounded' })).filter((x) => x.predicate === 'offers_product' && x.method.startsWith('model:') && x.object.length <= 60)) {
      const pn = this.d.graph.upsertNode(brand.id, 'product', f.object, {}, f.confidence); this.d.graph.link(brand.id, bn.id, pn.id, 'offers', { ...this.prov(sx, 'products'), confidence: f.confidence, method: 'extracted', evidence: [f.id] });
    }
    const savedImages = await this.productImages(sx, images).catch(() => 0);
    return { status: fetched.length || !cand.length ? 'completed' : 'failed', reason: !cand.length ? `No product pages identified among ${map.urls.length} discovered URLs` : !fetched.length ? 'All candidate product pages failed to load' : null, detail: { productImages: savedImages, discovered: map.urls.length, via: map.via, fetched, failed, facts, ungrounded } };
  }
  /**
   * Product photos from the brand's own website, kept in the brand's media library so video shots can copy the real product (live
   * test: the can's label came out as "Jasmling end-dusk"). Only images on the brand's own pages are considered, the ones that look
   * like the product rank first, and small or non-photo files are skipped. They are NOT marked as the owner's own: nothing is sent to
   * a video provider until the owner confirms them (Product photos in the brief).
   */
  private async productImages(sx: Sx, images: (PageImage & { page: string })[]): Promise<number> {
    const { brand } = sx; if (!images.length) return 0;
    const have = (this.d.db.prepare("SELECT COUNT(*) n FROM media_assets WHERE brand_id=? AND origin='website'").get(brand.id) as { n: number }).n;
    if (have >= MAX_SITE_IMAGES) return 0;
    const names = brand.products.map((p) => normKey(p)).filter((p) => p.length > 2);
    const slugs = names.map((p) => p.replace(/ /g, '-'));
    const score = (im: PageImage & { page: string }) => {
      const t = `${im.alt} ${decodeURIComponent(im.url)}`.toLowerCase();
      return (names.some((n) => t.includes(n)) || slugs.some((x) => t.includes(x)) ? 4 : 0) + (im.kind === 'og' ? (new URL(im.page).pathname.length > 1 ? 3 : 1) : 0)
        + (/(product|can|bottle|pack|jar|tin|box|bag|flavou?r|shop|hero)/.test(t) ? 1 : 0) + (slugs.some((x) => im.page.toLowerCase().includes(x)) ? 1 : 0);
    };
    const seen = new Set<string>(); const cand = images.filter((x) => !seen.has(x.url) && (seen.add(x.url), true)).map((x) => ({ x, s: score(x) })).filter((c) => c.s > 0).sort((a, b) => b.s - a.s).slice(0, 10);
    let saved = 0;
    for (const { x } of cand) {
      if (have + saved >= MAX_SITE_IMAGES) break; sx.signal?.throwIfAborted();
      const got = await this.d.web.fetchImage(x.url, brand.id, sx.signal).catch(() => null); if (!got) continue;
      const size = imageSize(got.bytes); if (!size || Math.min(size.width, size.height) < 400) continue; // too small to guide a full-frame shot
      const flat = (t: string) => ` ${t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `; const match = brand.products.find((p) => flat(`${x.alt} ${decodeURIComponent(x.url)}`).includes(flat(p)));
      const base = (x.alt || decodeURIComponent(new URL(x.url).pathname.split('/').pop() || 'product').replace(/\.(jpe?g|png|webp|gif|avif)$/i, '')).replace(/[^\w.\- ]+/g, ' ').trim().slice(0, 80) || 'product';
      try {
        const r = this.d.media.upload(brand.id, { filename: `${base}.${got.mime.split('/')[1].replace('jpeg', 'jpg')}`, mime: got.mime, data: got.bytes, origin: 'website', tags: ['product', 'from website', ...(match ? [match] : [])] });
        if (r.asset.origin === 'website') saved++;
      } catch { /* not a readable image: skip */ }
    }
    return saved;
  }
  /* 4 */ private async stMarket(sx: Sx): Promise<StageOut> {
    const { brand, run } = sx; const cat = brand.category || brand.industry; const geo = this.opts(sx).geography || brand.geography || '';
    const focus = this.opts(sx).focus;
    // A video brief: what people actually say about the topic (forums and reviews), then the category, so ideas rest on real language.
    const queries = focus ? [`${focus} reddit what people say`.trim(), `${focus} ${cat ?? ''} customers problems ${geo}`.replace(/\s+/g, ' ').trim()] : [`${brand.name} ${cat ?? ''} brand ${geo}`.trim(), ...(cat ? [`${cat} market ${geo} consumers`.trim()] : [])];
    const used: string[] = []; let facts = 0; const errors: string[] = [];
    for (const q of queries) {
      let res: { title: string; url: string; snippet: string }[] = [];
      try { res = await this.searchWeb(sx, q, 6); } catch (e) { if (isAbort(e)) throw e; errors.push(`search "${q}": ${(e as Error).message}`); continue; }
      for (const r of res.filter((x) => !brand.domain || !host(x.url).endsWith(brand.domain.replace(/^www\./, ''))).filter((x) => !parseSocialProfile(x.url)).slice(0, 2)) {
        const got = await this.fetchPage(sx, r.url, 'web'); if (!got) continue; used.push(r.url);
        const ex = await this.d.extractor.extract({ brandId: brand.id, runId: run.id, stage: 'market', subject: cat ?? brand.name, source: got.source, text: this.d.evidence.sourceText(brand.id, got.source.id).text, focus: [...(focus ? focus.split(/\s+/).slice(0, 6) : []), brand.name, ...(cat ? [cat] : []), 'market', 'consumers', 'growth', 'share', geo].filter(Boolean), agentId: 'noah', workflowId: sx.wf, signal: sx.signal, max: 6 });
        facts += ex.facts.length;
      }
    }
    if (!used.length) return { status: errors.length ? 'failed' : 'skipped', reason: errors.length ? errors[0] : 'Web search returned no usable third-party pages', detail: { queries, errors } };
    return { status: 'completed', detail: { queries, sources: used, facts, note: 'Third-party pages are reported as what they say, not as verified truth.' } };
  }
  /* 5 */ private async stCompetitorId(sx: Sx): Promise<StageOut> {
    const { brand } = sx; let suggested = 0;
    if (this.d.hasModel()) {
      const facts = this.d.evidence.facts(brand.id, { status: 'grounded' }).filter((f) => ['market', 'official_website', 'products'].includes(f.stage ?? '')).slice(0, 60);
      if (facts.length) {
        try {
          const res = await this.d.gateway.call({ agentId: 'ava', workflowId: sx.wf, purpose: 'research.competitor_identification', json: true, signal: sx.signal, messages: [
            { role: 'system', content: 'You are Ava, Quality and Strategy at Ovelle. From the numbered facts ONLY, list brands that compete directly with the subject brand. Each must be named verbatim in a fact. Return JSON {"competitors":[{"name":"","fact_id":"","why":""}]} (max 6). If none are named, return an empty list.' },
            { role: 'user', content: `Subject brand: ${brand.name} (${brand.category ?? brand.industry ?? 'category unknown'})\nFacts:\n${facts.map((f) => `[${f.id}] ${f.statement}`).join('\n')}` }] });
          const out = parseJson<any>(res.text) as { competitors?: { name?: string; fact_id?: string; why?: string }[] };
          for (const c of out.competitors ?? []) {
            const f = facts.find((x) => x.id === c.fact_id); const name = String(c.name ?? '').trim();
            if (!f || !name || normKey(name) === normKey(brand.name) || !normKey(`${f.statement} ${f.evidence.map((e) => e.excerpt).join(' ')}`).includes(normKey(name))) continue; // must be named in the cited evidence
            const ex = this.d.competitors.list(brand.id).find((x) => normKey(x.name) === normKey(name));
            if (!ex) { this.d.competitors.upsert(brand.id, { name, status: 'suggested', source: 'research', rationale: `${c.why ?? 'Named in research'} (fact ${f.id})` }); suggested++; }
          }
        } catch (e) { if (isAbort(e)) throw e; }
      }
    }
    const all = this.d.competitors.list(brand.id); const pending = all.filter((c) => c.status === 'suggested');
    if (pending.length) return { status: 'needs_input', reason: `${pending.length} suggested competitor(s) need your confirmation on the Competitors page`, detail: { suggested, pending: pending.map((c) => c.name), confirmed: all.filter((c) => c.status === 'confirmed').map((c) => c.name) } };
    const confirmed = all.filter((c) => c.status === 'confirmed');
    if (!confirmed.length) return { status: 'skipped', reason: this.d.hasModel() ? 'No competitors in the profile and none named in the research sources' : 'No competitors in the profile (automatic suggestions need a configured model)', detail: { suggested } };
    return { status: 'completed', detail: { confirmed: confirmed.map((c) => c.name), suggested } };
  }
  /* 6 */ private async stCompetitorAnalysis(sx: Sx): Promise<StageOut> {
    const { brand, run } = sx; const confirmed = this.d.competitors.list(brand.id, 'confirmed');
    if (!confirmed.length) return { status: 'skipped', reason: this.d.competitors.list(brand.id, 'suggested').length ? 'Waiting for you to confirm suggested competitors' : 'No confirmed competitors' };
    const bn = this.brandNode(brand); const done: string[] = []; const noDomain: string[] = []; let facts = 0;
    for (const c of confirmed) {
      const cn = this.d.graph.upsertNode(brand.id, 'competitor', c.name, { domain: c.domain }, 0.9);
      const stated = this.d.evidence.facts(brand.id, { subject: brand.name }).filter((f) => f.predicate === 'competitor' && normKey(f.object) === normKey(c.name)).map((f) => f.id);
      this.d.graph.link(brand.id, bn.id, cn.id, 'competes_with', { ...this.prov(sx, 'competitor_analysis'), confidence: 0.85, method: c.source === 'user' ? 'user_profile' : 'research_confirmed', evidence: stated });
      if (!c.domain) { noDomain.push(c.name); continue; }
      const got = await this.fetchPage(sx, `${this.scheme}://${c.domain}/`, 'competitor_site'); if (!got) continue;
      const ex = await this.d.extractor.extract({ brandId: brand.id, runId: run.id, stage: 'competitor_analysis', subject: c.name, source: got.source, text: this.d.evidence.sourceText(brand.id, got.source.id).text, focus: [c.name, 'product', 'range', 'new', 'campaign'], agentId: 'noah', workflowId: sx.wf, signal: sx.signal, max: 8 });
      facts += ex.facts.length; done.push(c.name);
      for (const f of ex.facts.filter((x) => x.predicate === 'offers_product' && x.method.startsWith('model:') && x.object.length <= 60)) { const label = normKey(f.object).includes(normKey(c.name)) ? f.object : `${c.name} ${f.object}`; const pn = this.d.graph.upsertNode(brand.id, 'product', label, { owner: c.name }, f.confidence); this.d.graph.link(brand.id, cn.id, pn.id, 'offers', { ...this.prov(sx, 'competitor_analysis'), confidence: f.confidence, method: 'extracted', evidence: [f.id] }); }
    }
    return { status: done.length || noDomain.length === confirmed.length ? 'completed' : 'failed', reason: noDomain.length ? `No website on file for: ${noDomain.join(', ')}` : null, detail: { analysed: done, noDomain, facts } };
  }
  /* 7 */ private async stSocialDiscovery(sx: Sx): Promise<StageOut> {
    const { brand, run } = sx; const links = [...(this.stageDetail(run.id, 'official_website').links ?? [])] as string[];
    const found = new Map<string, { platform: string; handle: string; url: string }>();
    for (const l of links) { const p = parseSocialProfile(l); if (p) found.set(`${p.platform}:${p.handle}`, p); }
    for (const p of found.values()) this.d.social.addDiscovered(brand.id, p, 'website');
    let zernio: { connected: number; linked: number; error?: string } | null = null;
    if (this.d.zernio.configured()) { try { const acc = await this.d.social.connectedAccounts(sx.signal); zernio = { connected: acc.length, linked: acc.filter((a) => a.linkedBrandId === brand.id).length }; } catch (e) { if (isAbort(e)) throw e; zernio = { connected: 0, linked: 0, error: (e as Error).message }; } }
    const accounts = this.d.social.accounts(brand.id);
    return { status: accounts.length || zernio ? 'completed' : 'skipped', reason: !accounts.length && !zernio ? 'No social profile links on the website and Zernio is not connected' : null, detail: { discoveredOnWebsite: [...found.values()].map((p) => `${p.platform}/@${p.handle}`), zernio, accounts: accounts.map((a) => ({ platform: a.platform, handle: a.handle, authorized: a.authorized })), note: 'Discovered public profiles are listed only. Content is ingested solely from accounts you authorize in Zernio.' } };
  }
  /* 8 */ private async stSocialIngestion(sx: Sx): Promise<StageOut> {
    const { brand } = sx;
    if (!this.d.zernio.configured()) { const n = (this.d.db.prepare('SELECT COUNT(*) n FROM content_items WHERE brand_id=?').get(brand.id) as { n: number }).n; return { status: 'skipped', reason: `Zernio is not connected — public profiles are never scraped. ${n ? `Using ${n} previously imported item(s).` : 'Connect Zernio or import a CSV export on the Content Library page.'}`, detail: { existingItems: n } }; }
    const wanted = this.opts(sx).platforms ?? [];
    const linked = this.d.social.accounts(brand.id).filter((a) => a.authorized && (!wanted.length || wanted.includes(a.platform)));
    if (!linked.length) return { status: 'skipped', reason: wanted.length ? `No authorized account on ${wanted.join(', ')} is linked to this brand` : 'No Zernio accounts are linked to this brand (Social Accounts page)' };
    let mem: unknown = null;
    const o = this.opts(sx); const res = await this.d.social.sync({ brandId: brand.id, accountId: null, platforms: o.platforms?.length ? o.platforms : undefined, from: o.dateFrom ?? undefined, to: o.dateTo ?? undefined }, { job: null as never, signal: sx.signal, attempt: 1, checkpoint: <T>() => mem as T, saveCheckpoint: (v) => { mem = v; }, heartbeat: sx.heartbeat });
    return { status: res.errors.length && !res.posts ? 'failed' : 'completed', reason: res.errors.length ? `${res.errors.length} error(s): ${res.errors[0]}` : null, detail: res };
  }
  /* 9 */ private stContent({ brand, run }: Sx): StageOut {
    const items = this.d.db.prepare('SELECT id, platform, kind, caption, published_at, normalized FROM content_items WHERE brand_id=? ORDER BY published_at DESC LIMIT 2000').all(brand.id) as { id: string; platform: string; kind: string; caption: string | null; published_at: string | null; normalized: string }[];
    const analyses = this.d.media.analyses(brand.id).filter((a) => a.status === 'completed');
    if (!items.length && !analyses.length) return { status: 'skipped', reason: 'No content ingested and no media uploaded (Content Library / Content Analysis pages)' };
    const summary: string[] = [];
    if (items.length) {
      const tags = new Map<string, number>(); let q = 0; let withEmoji = 0; let len = 0; const kinds = new Map<string, number>();
      for (const it of items) { const c = it.caption ?? ''; for (const h of hashtags(c)) tags.set(h, (tags.get(h) ?? 0) + 1); if (/\?/.test(hookOf(c))) q++; if (/\p{Extended_Pictographic}/u.test(c)) withEmoji++; len += c.length; kinds.set(`${it.kind} on ${it.platform}`, (kinds.get(`${it.kind} on ${it.platform}`) ?? 0) + 1); }
      const top = [...tags.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
      summary.push(`SUMMARY: ${items.length} posts analysed; formats: ${[...kinds.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} (${n})`).join(', ')}.`);
      if (top.length) summary.push(`SUMMARY: Most used hashtags: ${top.map(([h, n]) => `${h} (${n})`).join(', ')}.`);
      summary.push(`SUMMARY: Average caption length ${Math.round(len / items.length)} characters; ${Math.round((q / items.length) * 100)}% open with a question; ${Math.round((withEmoji / items.length) * 100)}% use emoji.`);
    }
    // Transcript-derived observations (private speech) become facts — which the configured model may later read — only when the owner
    // allowed it globally (Usage & Jobs) AND for that file at upload time. Otherwise they stay on the media page.
    const allowSpeech = this.d.budget.settings().allowCloudModelsForPrivateContent;
    for (const a of analyses) for (const o of a.observations.filter((x) => x.claimType === 'observed' && (!x.text.startsWith('Opening words') || (allowSpeech && a.consentCloud)))) summary.push(`MEDIA ${a.filename}: ${o.text}`);
    const src = this.d.evidence.addSource({ brandId: brand.id, runId: run.id, url: `foundry://content/${brand.id}`, title: 'Content dataset (own posts + analysed media)', kind: 'social_content', fetchedVia: 'computed', status: 'ok', text: [...summary, ...items.map((i) => `[${i.platform} ${i.kind} ${i.published_at ?? ''}] ${(i.caption ?? '').replace(/\s+/g, ' ').slice(0, 300)}`)].join('\n') });
    for (const line of summary) this.d.evidence.addFact({ brandId: brand.id, runId: run.id, stage: 'content_analysis', subject: brand.name, predicate: line.startsWith('MEDIA') ? 'media_observation' : 'content_pattern', object: line, statement: line.replace(/^SUMMARY: |^MEDIA /, ''), claimType: 'observed', confidence: 0.8, method: 'computed', evidence: [{ sourceId: src.id, excerpt: line }] });
    return { status: 'completed', detail: { items: items.length, mediaAnalysed: analyses.length, observations: summary.length } };
  }
  /* 10 */ private stComments({ brand }: Sx): StageOut {
    const n = (this.d.db.prepare('SELECT COUNT(*) n FROM comment_records WHERE brand_id=?').get(brand.id) as { n: number }).n;
    if (!n) return { status: 'skipped', reason: 'No comments available — they come from Zernio-linked accounts or comments you import' };
    const themes = this.d.comments.recomputeThemes(brand.id); const s = this.d.comments.summary(brand.id);
    return { status: 'completed', detail: { comments: n, themes: themes.length, questions: s.questions, objections: s.objections, languages: s.languages.slice(0, 5), method: s.method } };
  }
  /* 11 */ private stAudience({ brand, run }: Sx): StageOut {
    const ins = this.d.audience.rebuild(brand, run.id);
    if (!ins.length) return { status: 'skipped', reason: 'No audience field in the profile and no comments or performance data yet' };
    return { status: 'completed', reason: ins.every((i) => i.claimType === 'stated') ? 'Only the stated audience is available — no observed data yet' : null, detail: { insights: ins.length, byType: ins.reduce((m, i) => ({ ...m, [i.claimType]: ((m as Record<string, number>)[i.claimType] ?? 0) + 1 }), {}) } };
  }
  /* 12 */ private async stTrends(sx: Sx): Promise<StageOut> {
    const { brand, run } = sx; const cat = brand.category || brand.industry || brand.name; const o = this.opts(sx); const year = new Date(o.dateTo || Date.now()).getFullYear(); const geo = o.geography || brand.geography || '';
    const focus = o.focus;
    const queries = focus ? [`${focus} trend ${year} tiktok reels`.trim(), `${focus} short video ${year} ${geo}`.trim()] : [`${cat} trends ${year} ${geo}`.trim(), `${cat} meme social media ${geo}`.trim()];
    const used: string[] = []; const errors: string[] = []; let facts = 0; let trends = 0;
    const catNode = this.d.graph.upsertNode(brand.id, 'theme', cat, { category: true }, 0.8); this.d.graph.link(brand.id, this.brandNode(brand).id, catNode.id, 'in_category', { ...this.prov(sx, 'trends'), confidence: 0.8, method: 'user_profile' });
    for (const q of queries) {
      let res: { title: string; url: string }[] = [];
      try { res = await this.searchWeb(sx, q, 6); } catch (e) { if (isAbort(e)) throw e; errors.push((e as Error).message); continue; }
      for (const r of res.filter((x) => !parseSocialProfile(x.url)).slice(0, 2)) {
        const got = await this.fetchPage(sx, r.url, 'trend'); if (!got) continue; used.push(r.url);
        const ex = await this.d.extractor.extract({ brandId: brand.id, runId: run.id, stage: 'trends', subject: cat, source: got.source, text: this.d.evidence.sourceText(brand.id, got.source.id).text, focus: [...(focus ? focus.split(/\s+/).slice(0, 6) : []), cat, 'trend', 'viral', 'meme', 'gen z', 'creator', String(year)], agentId: 'mira', workflowId: sx.wf, signal: sx.signal, max: 5 });
        facts += ex.facts.length;
        // A trend node exists only when a source explicitly names a trend (predicate "trend", short name, grounded quote) — never a page title.
        for (const f of ex.facts.filter((x) => x.predicate === 'trend' && x.status === 'grounded' && x.object.trim().length >= 3 && x.object.length <= 60 && x.object.split(/\s+/).length <= 8)) {
          const tn = this.d.graph.upsertNode(brand.id, 'trend', f.object.trim(), { sources: [r.url] }, Math.min(0.7, f.confidence));
          this.d.graph.link(brand.id, catNode.id, tn.id, 'related_trend', { ...this.prov(sx, 'trends'), confidence: Math.min(0.7, f.confidence), method: 'trend_extraction', evidence: [f.id] }); trends++;
        }
      }
    }
    if (!used.length) return { status: errors.length ? 'failed' : 'skipped', reason: errors[0] ?? 'Search returned no usable trend pages', detail: { queries } };
    return { status: 'completed', reason: trends ? null : this.d.hasModel() ? 'Sources were read but none explicitly named a trend' : 'Naming trends needs a configured model; the trend sentences are kept as evidence only', detail: { queries, sources: used, facts, trends, note: 'Trend nodes come only from sources that explicitly describe a trend, with a verbatim quote.' } };
  }
  /* 13 */ private stGraph(sx: Sx): StageOut {
    const { brand } = sx; const P = this.prov(sx, 'knowledge_graph');
    const bn = this.brandNode(brand);
    if (brand.values) for (const v of brand.values.split(/[,;\n]/).map((x) => x.trim()).filter((x) => x.length > 1).slice(0, 8)) { const vn = this.d.graph.upsertNode(brand.id, 'value', v, {}, 0.9); this.d.graph.link(brand.id, bn.id, vn.id, 'stands_for', { ...P, confidence: 0.9, method: 'user_profile' }); }
    for (const a of this.d.social.accounts(brand.id)) {
      const pn = this.d.graph.upsertNode(brand.id, 'platform', a.platform, {}, 1); const an = this.d.graph.upsertNode(brand.id, 'account', `${a.platform}/@${a.handle}`, { authorized: a.authorized, followers: a.followers }, a.authorized ? 0.95 : 0.6);
      this.d.graph.link(brand.id, bn.id, an.id, a.authorized ? 'owns_account' : 'links_to_account', { ...P, confidence: a.authorized ? 0.95 : 0.6, method: a.authorized ? 'zernio_authorized' : 'website_link' }); this.d.graph.link(brand.id, an.id, pn.id, 'on_platform', { ...P, confidence: 1, method: 'structural' });
    }
    // Audience nodes only from data: the owner's stated audience, and/or the people who actually comment. No synthetic placeholder.
    const stated = brand.audience?.trim() ? this.d.graph.upsertNode(brand.id, 'audience', brand.audience.trim().split(/[.;\n]/)[0].slice(0, 90), { stated: true, full: brand.audience.trim().slice(0, 600) }, 0.9) : null;
    if (stated) this.d.graph.link(brand.id, bn.id, stated.id, 'serves', { ...P, confidence: 0.9, method: 'user_profile' });
    const themes = this.d.comments.themes(brand.id).slice(0, 10);
    const commentFacts = this.d.evidence.facts(brand.id, { stage: 'audience_insights' });
    const commenters = themes.length ? this.d.graph.upsertNode(brand.id, 'audience', `People commenting on ${brand.name}'s posts`, { observed: true, themes: themes.length }, 0.8) : null;
    if (commenters) this.d.graph.link(brand.id, bn.id, commenters.id, 'engages', { ...P, confidence: 0.8, method: 'comment_clustering', evidence: commentFacts.slice(0, 20).map((f) => f.id) });
    const aud = commenters ?? stated;
    for (const t of aud && commenters ? themes : []) {
      const tn = this.d.graph.upsertNode(brand.id, 'theme', t.theme, { comments: t.count, sentiment: +t.sentiment.toFixed(2) }, 0.7);
      const fids = this.d.evidence.facts(brand.id, { stage: 'audience_insights' }).filter((f) => f.object === t.theme).map((f) => f.id);
      this.d.graph.link(brand.id, aud!.id, tn.id, t.sentiment < -0.15 ? 'objects_to' : 'discusses', { ...P, confidence: Math.min(0.9, 0.3 + t.count / 50), method: 'comment_clustering', evidence: fids });
    }
    for (const i of this.d.audience.list(brand.id).filter((x) => x.claimType !== 'stated').slice(0, 10)) { const n = this.d.graph.upsertNode(brand.id, 'insight', i.statement.slice(0, 120), { kind: i.kind, claimType: i.claimType, sample: i.sampleSize }, i.confidence); this.d.graph.link(brand.id, aud?.id ?? bn.id, n.id, 'insight', { ...P, confidence: i.confidence, method: 'audience_analysis', kind: i.claimType === 'hypothesis' ? 'hypothesis' : undefined, evidence: i.evidence.map((e) => e.id) }); }
    for (const f of this.d.perf.summary(brand.id).byFormat.filter((x) => x.n >= 3).slice(0, 8)) { const fn = this.d.graph.upsertNode(brand.id, 'format', f.key, { medianIndex: f.medianIndex, n: f.n }, 0.7); this.d.graph.link(brand.id, bn.id, fn.id, 'uses_format', { ...P, confidence: 0.8, method: 'content_ingestion' }); }
    for (const f of this.d.evidence.facts(brand.id, { status: 'grounded' }).filter((x) => ['values', 'positioning', 'describes'].includes(x.predicate) && x.subject === brand.name).slice(0, 12)) { const cn = this.d.graph.upsertNode(brand.id, 'claim', f.object.slice(0, 120), { claimType: f.claimType }, f.confidence); this.d.graph.link(brand.id, bn.id, cn.id, 'claims', { ...P, confidence: f.confidence, method: f.method, evidence: [f.id] }); }
    return { status: 'completed', detail: this.d.graph.stats(brand.id) };
  }
  /* 14 */ private async stOpportunities(sx: Sx): Promise<StageOut> {
    const { brand, run } = sx; const made: string[] = [];
    const learnings = this.d.perf.learn(brand.id);
    const add = (statement: string, evidenceFacts: string[], confidence: number) => {
      const ev = evidenceFacts.flatMap((id) => this.d.evidence.fact(id)?.evidence.filter((e) => e.grounded).slice(0, 1).map((e) => ({ sourceId: e.sourceId, excerpt: e.excerpt })) ?? []);
      const f = this.d.evidence.addFact({ brandId: brand.id, runId: run.id, stage: 'opportunities', subject: brand.name, predicate: 'opportunity', object: statement.slice(0, 300), statement, claimType: 'hypothesis', confidence, method: this.d.hasModel() ? 'model+rules' : 'rules', evidence: ev });
      if (f.status === 'grounded') { made.push(f.id); const n = this.d.graph.upsertNode(brand.id, 'insight', statement.slice(0, 120), { claimType: 'hypothesis' }, confidence); this.d.graph.link(brand.id, this.brandNode(brand).id, n.id, 'opportunity', { ...this.prov(sx, 'opportunities'), confidence, method: 'opportunity_analysis', kind: 'hypothesis', evidence: [f.id, ...evidenceFacts] }); }
    };
    for (const i of this.d.audience.list(brand.id)) {
      if (i.kind === 'question') add(`Answer the audience's recurring questions: ${i.statement}`, i.evidence.map((e) => e.id), Math.min(0.6, i.confidence));
      if (i.kind === 'objection') add(`Address or steer clear of a recurring objection: ${i.statement}`, i.evidence.map((e) => e.id), Math.min(0.55, i.confidence));
    }
    for (const l of learnings.filter((x) => x.proposedGuideline)) add(`${l.proposedGuideline}`, l.evidence.map((e) => e.id), 0.5);
    if (this.d.hasModel()) {
      const facts = this.d.evidence.facts(brand.id, { status: 'grounded' }).filter((f) => f.claimType !== 'hypothesis').slice(0, 80);
      if (facts.length >= 3) {
        try {
          const res = await this.d.gateway.call({ agentId: 'mira', workflowId: sx.wf, purpose: 'research.opportunities', json: true, signal: sx.signal, messages: [
            { role: 'system', content: 'You are Mira, the creative lead at Ovelle. Propose up to 5 marketing opportunities for the brand, each supported ONLY by the numbered facts. Never claim anything will go viral. Return JSON {"opportunities":[{"statement":"","fact_ids":[""],"confidence":0.0}]}.' },
            { role: 'user', content: `Brand: ${brand.name}\nRestrictions: ${brand.restrictions ?? 'none'}\nFacts:\n${facts.map((f) => `[${f.id}] (${f.claimType}) ${f.statement}`).join('\n')}` }] });
          const out = parseJson<any>(res.text) as { opportunities?: { statement?: string; fact_ids?: string[]; confidence?: number }[] };
          for (const o of (out.opportunities ?? []).slice(0, 5)) { const ids = (o.fact_ids ?? []).filter((id) => facts.some((f) => f.id === id)); if (o.statement && ids.length && !/guarantee|will go viral|guaranteed/i.test(o.statement)) add(String(o.statement).slice(0, 500), ids, Math.min(0.7, Number(o.confidence ?? 0.5))); }
        } catch (e) { if (isAbort(e)) throw e; }
      }
    }
    if (!made.length) return { status: 'skipped', reason: 'Not enough grounded evidence yet to propose opportunities (needs comments, performance data, or a configured model)', detail: { learnings: learnings.length } };
    return { status: 'completed', detail: { opportunities: made.length, learnings: learnings.length, note: 'Opportunities are hypotheses grounded in cited facts — not predictions of performance.' } };
  }
  /* 15 */ private stSynthesis({ brand, run }: Sx): StageOut {
    const fin = this.get(run.id); fin.stages = fin.stages.map((s) => (s.key === 'synthesis' ? { ...s, status: 'completed' } : s)); const cov = this.coverage(fin);
    const facts = this.d.evidence.facts(brand.id, { status: 'grounded' });
    const pick = (pred: (f: (typeof facts)[number]) => boolean, n: number) => facts.filter(pred).slice(0, n).map((f) => `• ${f.statement} [${f.claimType}]`);
    const summary = [
      `${brand.name} — research summary (${new Date().toISOString().slice(0, 10)}). Evidence coverage ${Math.round(cov.score * 100)}% — ${cov.verdict === 'insufficient' ? 'INSUFFICIENT EVIDENCE' : cov.verdict === 'partial' ? 'partial' : 'sufficient'}.`,
      ...cov.warnings.map((x) => `⚠ ${x}`),
      `${cov.sources.ok} sources fetched, ${cov.facts.grounded} grounded facts (${Object.entries(cov.facts.byType).map(([k, v]) => `${v} ${k}`).join(', ') || 'none'}), ${cov.facts.ungrounded} rejected as ungrounded.`,
      ...(pick((f) => f.stage === 'official_website' || f.stage === 'products', 5).length ? ['Brand & products:', ...pick((f) => f.stage === 'official_website' || f.stage === 'products', 5)] : []),
      ...(pick((f) => f.stage === 'market', 3).length ? ['Market:', ...pick((f) => f.stage === 'market', 3)] : []),
      ...(pick((f) => f.stage === 'audience_insights' || f.stage === 'content_analysis', 4).length ? ['Audience & content:', ...pick((f) => f.stage === 'audience_insights' || f.stage === 'content_analysis', 4)] : []),
      ...(pick((f) => f.stage === 'opportunities', 5).length ? ['Opportunities (hypotheses):', ...pick((f) => f.stage === 'opportunities', 5)] : []),
      ...(cov.notAnalyzed.length ? ['Not analysed:', ...cov.notAnalyzed.map((x) => `• ${x}`)] : []),
    ].join('\n');
    this.setRun(run.id, { summary, coverage: cov });
    return { status: 'completed', detail: { coverage: cov.score } };
  }

  coverage(run: ResearchRunDto): CoverageDto {
    const b = run.brandId; const srcs = this.d.evidence.sources(b, { runId: run.id });
    const byKind: Record<string, number> = {}; const via: Record<string, number> = {};
    for (const s of srcs) { byKind[s.kind] = (byKind[s.kind] ?? 0) + 1; via[s.fetchedVia] = (via[s.fetchedVia] ?? 0) + 1; }
    const facts = this.d.evidence.counts(b, run.id);
    const accounts = this.d.social.accounts(b);
    const q = (sql: string) => (this.d.db.prepare(sql).get(b) as { n: number }).n;
    const social = { discovered: accounts.filter((a) => !a.authorized).length, authorized: accounts.filter((a) => a.authorized).length, contentItems: q('SELECT COUNT(*) n FROM content_items WHERE brand_id=?'), comments: q('SELECT COUNT(*) n FROM comment_records WHERE brand_id=?'), videosAnalyzed: q("SELECT COUNT(*) n FROM video_analyses WHERE brand_id=? AND status='completed'") };
    const notAnalyzed = [
      ...run.stages.filter((s) => s.status === 'skipped' || s.status === 'failed' || s.status === 'blocked').map((s) => `${s.title}: ${s.reason ?? s.status}`),
      ...accounts.filter((a) => !a.authorized).map((a) => `${a.platform}/@${a.handle} was found but not analysed (not authorized via Zernio)`),
      ...srcs.filter((s) => s.status === 'failed').slice(0, 10).map((s) => `${s.url} could not be fetched (${s.error ?? 'error'})`),
    ];
    const limitations = [
      ...(!this.d.hasModel() ? ['No model configured: facts were extracted by a deterministic sentence selector (grounded, but less precise) and competitor suggestions/creative opportunities were limited.'] : []),
      ...(!this.d.web.firecrawlConfigured() ? ['Websites were fetched directly (no Firecrawl): JavaScript-rendered content may be missing.'] : []),
      ...(social.comments ? ['Comment sentiment and language are approximate (local lexicons).'] : []),
      ...(!this.d.media.transcriber && social.videosAnalyzed ? ['No local transcription engine: video speech was not transcribed.'] : []),
      'Third-party web pages are reported as what they say, not independently verified.',
    ];
    // ── separate dimensions (a finished run is not a successful one) ──
    const planned = run.stages.filter((x) => !(x.status === 'skipped' && x.reason === 'Not selected for this run'));
    const done = planned.filter((x) => x.status === 'completed').length;
    const execution = planned.length ? done / planned.length : 0;
    const external = srcs.filter((x) => !['user', 'computed', 'social_comments', 'social_content', 'metrics', 'media'].includes(x.kind));
    const okExt = external.filter((x) => x.status === 'ok').length;
    const sourceCov = external.length ? okExt / external.length : null;
    const grounded = facts.grounded; const ungrounded = facts.ungrounded;
    const verifiedRate = grounded + ungrounded > 0 ? grounded / (grounded + ungrounded) : null;
    const analysisKeys = ['market', 'competitor_analysis', 'social_ingestion', 'content_analysis', 'comment_analysis', 'audience', 'trends', 'knowledge_graph', 'opportunities'];
    const analysisStages = run.stages.filter((x) => analysisKeys.includes(x.key) && !(x.status === 'skipped' && x.reason === 'Not selected for this run'));
    const analysis = analysisStages.length ? analysisStages.filter((x) => x.status === 'completed').length / analysisStages.length : null;
    const evidenceFacts = grounded - (facts.byType.stated ?? 0); // facts that came from sources, not from the user's own profile
    const brandRow = this.d.brands.get(b); const officialFacts = (this.d.db.prepare("SELECT COUNT(DISTINCT f.id) n FROM facts f JOIN evidence e ON e.fact_id=f.id JOIN sources s ON s.id=e.source_id WHERE f.brand_id=? AND f.run_id=? AND f.status='grounded' AND s.kind='official_site'").get(b, run.id) as { n: number }).n;
    const noOwnSite = !!brandRow?.domain && officialFacts === 0;
    const st = (v: number | null, good = 0.8, ok = 0.5): CoverageDimension['state'] => (v === null ? 'na' : v >= good ? 'good' : v >= ok ? 'partial' : 'poor');
    const dimensions: CoverageDimension[] = [
      { key: 'execution', label: 'Execution', value: execution, state: st(execution), detail: `${done} of ${planned.length} stages completed${planned.length - done ? `; ${planned.length - done} skipped, blocked or failed` : ''}.` },
      { key: 'sources', label: 'Source coverage', value: sourceCov, state: st(sourceCov), detail: external.length ? `${okExt} of ${external.length} external pages were fetched.` : 'No external pages were fetched.' },
      { key: 'facts', label: 'Fact extraction', value: evidenceFacts <= 0 ? 0 : Math.min(1, evidenceFacts / 20), state: evidenceFacts <= 0 ? 'poor' : evidenceFacts < 5 ? 'partial' : 'good', detail: evidenceFacts <= 0 ? 'No grounded facts were extracted from sources.' : `${evidenceFacts} grounded fact${evidenceFacts === 1 ? '' : 's'} extracted from sources${facts.byType.stated ? ` (plus ${facts.byType.stated} stated in the brand profile)` : ''}.` },
      { key: 'verification', label: 'Evidence verification', value: verifiedRate, state: st(verifiedRate, 0.9, 0.6), detail: verifiedRate === null ? 'No candidate facts were checked.' : `${grounded} of ${grounded + ungrounded} candidate facts quoted their source verbatim; ${ungrounded} were discarded.` },
      { key: 'analysis', label: 'Analysis completeness', value: analysis, state: st(analysis), detail: analysisStages.length ? `${analysisStages.filter((x) => x.status === 'completed').length} of ${analysisStages.length} analysis stages produced results.` : 'No analysis stages were planned.' },
    ];
    const parts = [execution, sourceCov, verifiedRate, analysis].filter((v): v is number => v !== null);
    let score = parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : 0;
    if (evidenceFacts <= 0) score = Math.min(score, 0.2); else if (noOwnSite) score = Math.min(score, 0.45); else if (evidenceFacts < 5) score = Math.min(score, 0.6);
    const verdict: CoverageDto['verdict'] = evidenceFacts <= 0 ? 'insufficient' : noOwnSite || score < 0.7 || dimensions.some((d) => d.state === 'poor') ? 'partial' : 'sufficient';
    const warnings: string[] = [];
    if (evidenceFacts <= 0) warnings.push('The run finished, but no grounded facts were extracted from any source. A completed workflow does not mean the research succeeded — treat this brand profile as empty.');
    if (noOwnSite && evidenceFacts > 0) warnings.push(`No facts could be extracted from the brand's own website (${brandRow!.domain}). The ${evidenceFacts} fact(s) collected come from third-party pages, so this profile describes the market around the brand rather than the brand itself.`);
    const site = srcs.find((x) => x.kind === 'official_site' && x.status === 'ok');
    if (site && site.chars < 600 && !this.d.web.firecrawlConfigured()) warnings.push(`The official website returned very little text (${site.chars} characters). It is probably rendered with JavaScript — connect Firecrawl to read it.`);
    if (!this.d.hasModel()) warnings.push('No AI model is connected: facts come from a deterministic sentence selector and creative stages are limited.');
    if (!this.d.web.firecrawlConfigured() && external.length === 0) warnings.push('No external pages were fetched.');
    const skippedForIntegration = run.stages.filter((x) => x.status === 'skipped' && /not connected|configured/i.test(x.reason ?? '')).length;
    if (skippedForIntegration) warnings.push(`${skippedForIntegration} stage(s) were skipped because an integration is not connected.`);
    return { stages: run.stages.map((s) => ({ key: s.key, title: s.title, status: s.status, reason: s.reason })), sources: { total: srcs.length, ok: srcs.filter((s) => s.status === 'ok').length, failed: srcs.filter((s) => s.status === 'failed').length, byKind, via }, facts, social, notAnalyzed, limitations, score: +score.toFixed(3), dimensions, verdict, warnings };
  }
}
