import fs from 'node:fs';
import path from 'node:path';
import { higgsfieldCli } from '../media/higgsfieldCli.js';
import { checkKeys, sweepLateSchedules, type KeyHealth } from '../services/care.js';
import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import type { EnvService } from '../services/envService.js';
import type { BrandService } from '../services/brands.js';
import type { ApprovalService } from '../services/approvals.js';
import type { AuditLog } from '../services/audit.js';
import type { PresenceService } from '../services/presence.js';
import type { MessageService } from '../services/messages.js';
import type { TraceService } from '../services/trace.js';
import type { AgentStore } from '../agents/agentStore.js';
import type { ModelGateway } from '../providers/gateway.js';
import type { SearchService } from '../tools/search.js';
import type { WorkflowStore } from '../orchestration/stores.js';
import { JobQueue } from './jobs.js';
import { BudgetService } from './budget.js';
import { WebConnector, ZernioConnector } from './connectors.js';
import { EvidenceService } from './evidence.js';
import { KnowledgeGraph } from './graph.js';
import { FactExtractor } from './extract.js';
import { CommentService } from './comments.js';
import { PerformanceService } from './performance.js';
import { SocialService } from './social.js';
import { MediaService } from './media.js';
import { AudienceService, CompetitorService } from './audience.js';
import { ResearchEngine } from './research.js';
import { CampaignService } from './campaigns.js';
import { ProductionService } from './production.js';
import { PublishingService } from './publishing.js';
import { ReportService } from './reports.js';
import { Crew } from './crew.js';
import { BrandXray } from './xray.js';
import { CreativeStudio, type StudioDeps } from './studio.js';
import { MediaGenerator, KEY_CHECKS, HIGGSFIELD_CLI_KEY } from '../media/generation.js';
import { FeedbackService } from './feedback.js';
import { HistoryService } from './history.js';
import { ReferenceService } from './references.js';
import { PromptVariantService } from './promptVariants.js';
import { SemanticIndex } from './semantic.js';
import { WatchService } from './watches.js';
import { PlannerService } from './planner.js';
import { StudioEvalService } from './studioEval.js';
import type { SpendService } from '../services/spend.js';
import type { ProviderService } from '../services/providerService.js';
import type { JobCtx } from './jobs.js';
import type { SettingsService } from '../services/settings.js';
import { normKey, tokens } from './text.js';

export interface IntelDeps {
  db: DB; bus: EventBus; env: EnvService; brands: BrandService; approvals: ApprovalService; audit: AuditLog; presence: PresenceService; messages: MessageService; traces: TraceService;
  agents: AgentStore; gateway: ModelGateway; search: SearchService; workflows: WorkflowStore; settings: SettingsService; dataDir: string; allowPrivateNetworks: boolean; hasModel: () => boolean; probeMedia?: boolean;
  security?: StudioDeps['security']; hf?: StudioDeps['hf']; spend: SpendService; providers?: ProviderService | null;
}
/** When results are collected after a post goes out: one day, three days and a week later. */
export const COLLECT_AFTER_DAYS = [1, 3, 7];

/** Composition root of the brand-intelligence platform. */
import { RetentionService } from './retention.js';
import { TrendFeedService } from './trendFeeds.js';
import { PatternService } from './patterns.js';
import { StoryService } from './stories.js';
import { HookTestService } from './hookTests.js';
import { ShootService } from './shoot.js';

export class Intel {
  jobs: JobQueue; budget: BudgetService; web: WebConnector; zernio: ZernioConnector; evidence: EvidenceService; graph: KnowledgeGraph; extractor: FactExtractor; comments: CommentService;
  perf: PerformanceService; social: SocialService; media: MediaService; audience: AudienceService; competitors: CompetitorService; research: ResearchEngine; campaigns: CampaignService;
  production: ProductionService; publishing: PublishingService; reports: ReportService; crew: Crew; brands: BrandService; studio: CreativeStudio; generator: MediaGenerator; xray: BrandXray;
  feedback: FeedbackService; history: HistoryService; references: ReferenceService; prompts: PromptVariantService; semantic: SemanticIndex; watches: WatchService; planner: PlannerService; studioEval: StudioEvalService;
  retention: RetentionService; trends: TrendFeedService; patterns: PatternService; stories: StoryService; hookTests: HookTestService; shoot: ShootService;
  private watchTimer: NodeJS.Timeout | null = null;
  private timer: NodeJS.Timeout | null = null;
  private stuckTimer: NodeJS.Timeout | null = null;
  private careTimer: NodeJS.Timeout | null = null;
  private keyTimer: NodeJS.Timeout | null = null;
  /** Last periodic check of saved provider keys (names and verdicts only). */
  keyHealth: KeyHealth = { checkedAt: null, keys: [] };
  /** Overridable (tests): whether a model is configured for extraction/generation. */
  hasModel: () => boolean;

  constructor(private d: IntelDeps) {
    this.hasModel = d.hasModel; const hasModel = () => this.hasModel();
    this.brands = d.brands;
    this.jobs = new JobQueue(d.db, d.bus);
    this.budget = new BudgetService(d.db, d.bus);
    this.web = new WebConnector(d.env, this.budget, d.allowPrivateNetworks);
    this.zernio = new ZernioConnector(d.env, this.budget);
    this.evidence = new EvidenceService(d.db);
    this.graph = new KnowledgeGraph(d.db);
    this.extractor = new FactExtractor(d.gateway, this.evidence, hasModel);
    this.comments = new CommentService(d.db, d.bus, this.evidence);
    this.perf = new PerformanceService(d.db, d.bus, d.approvals, this.evidence, this.graph);
    this.retention = new RetentionService(d.db);
    this.social = new SocialService(d.db, d.bus, this.zernio, this.budget, this.jobs, this.comments, this.perf, this.retention);
    this.media = new MediaService(d.db, d.bus, this.jobs, this.budget, path.join(d.dataDir, 'media'), d.probeMedia !== false);
    this.audience = new AudienceService(d.db, d.bus, this.comments, this.evidence, this.perf);
    this.competitors = new CompetitorService(d.db, d.bus);
    this.crew = new Crew(d.presence, d.messages, d.agents);
    this.research = new ResearchEngine({ db: d.db, bus: d.bus, jobs: this.jobs, budget: this.budget, web: this.web, zernio: this.zernio, evidence: this.evidence, extractor: this.extractor, graph: this.graph, social: this.social, media: this.media,
      comments: this.comments, audience: this.audience, competitors: this.competitors, perf: this.perf, brands: d.brands, workflows: d.workflows, traces: d.traces, crew: this.crew, search: d.search, gateway: d.gateway, hasModel });
    this.campaigns = new CampaignService(d.db, d.bus, d.gateway, this.budget, this.evidence, this.comments, this.perf, this.competitors, this.audience, this.graph, d.brands, d.workflows, this.crew, hasModel);
    this.production = new ProductionService(d.db, d.bus, d.gateway, this.evidence, this.campaigns, d.brands, this.perf, this.crew, hasModel);
    this.publishing = new PublishingService(d.db, d.bus, this.jobs, d.approvals, this.zernio, this.production, this.crew, d.audit);
    this.reports = new ReportService(d.db, this);
    // Higgsfield runs through its CLI on the owner's subscription: its "key" is a marker that the CLI is installed and signed in.
    const hf = () => d.hf?.() ?? higgsfieldCli;
    this.generator = new MediaGenerator((k) => (k === HIGGSFIELD_CLI_KEY ? hf().readyToken() : d.env.value(k)), () => this.media.ffmpeg, undefined, hf);
    this.feedback = new FeedbackService(d.db, d.bus);
    this.history = new HistoryService(d.db);
    this.references = new ReferenceService(d.db, d.bus);
    this.prompts = new PromptVariantService(d.db, d.bus, d.approvals);
    this.semantic = new SemanticIndex(d.db, d.settings, d.providers ?? null);
    this.trends = new TrendFeedService(d.db, d.bus, { fetchText: (u, b, sig) => this.web.fetchText(u, b, sig) }, (id) => d.brands.require(id));
    this.patterns = new PatternService(d.db);
    this.stories = new StoryService(d.db, d.bus);
    this.studio = new CreativeStudio({ security: d.security, hf: d.hf, db: d.db, bus: d.bus, jobs: this.jobs, gateway: d.gateway, approvals: d.approvals, brands: d.brands, settings: d.settings, workflows: d.workflows, evidence: this.evidence, graph: this.graph,
      comments: this.comments, competitors: this.competitors, media: this.media, crew: this.crew, generator: this.generator, dataDir: d.dataDir, hasModel,
      feedback: this.feedback, history: this.history, references: this.references, prompts: this.prompts, spend: d.spend, research: this.research,
      growth: { retentionBlock: (b) => this.retention.promptBlock(b), patternsBlock: (b) => this.patterns.promptBlock(b), targetCutSec: (b) => this.patterns.summary(b).targetCutSec,
        stories: (b) => this.stories.forIdeas(b), markStoriesUsed: (ids) => this.stories.markUsed(ids), liveTrends: (b) => this.trends.live(b) } });
    this.hookTests = new HookTestService(d.db, d.bus, this.jobs, () => this.studio, this.publishing);
    this.shoot = new ShootService(d.db, d.bus, this.jobs, () => this.studio, this.media, d.dataDir);
    this.watches = new WatchService(d.db, d.bus, this.research);
    this.xray = new BrandXray({ db: d.db, bus: d.bus, jobs: this.jobs, web: this.web, brands: d.brands, evidence: this.evidence, gateway: d.gateway, crew: this.crew, hasModel });
    this.planner = new PlannerService({ db: d.db, bus: d.bus, jobs: this.jobs, gateway: d.gateway, approvals: d.approvals, brands: d.brands, workflows: d.workflows, studio: this.studio, feedback: this.feedback, history: this.history, crew: this.crew, hasModel });
    this.studioEval = new StudioEvalService(d.db, d.bus, this.jobs, this.studio, this.prompts);
    // After a post goes out, collect its results automatically (metrics sync → normalise against the brand's history → learnings).
    this.publishing.onSent = (i) => { for (const days of COLLECT_AFTER_DAYS) this.jobs.enqueue({ kind: 'perf.collect', brandId: i.brandId, payload: { brandId: i.brandId, accountId: i.accountId, day: days }, idempotencyKey: `collect:${i.publishJobId}:${days}`, maxAttempts: 3, delayMs: Math.max(0, Date.parse(i.scheduledFor) - Date.now()) + days * 86_400_000 }); };
    this.jobs.register('perf.collect', (p, ctx) => this.collect(p, ctx));
    this.jobs.register('research.run', (p, ctx) => this.research.execute(p, ctx));
    this.jobs.register('social.sync', (p, ctx) => this.social.sync(p, ctx));
    this.jobs.register('media.analyze', (p, ctx) => this.media.analyze(p, ctx));
    this.jobs.register('publish.post', (p, ctx) => this.publishing.execute(p, ctx));
    this.jobs.register('hooktest.render', (p, ctx) => this.hookTests.render(p as { testId: string }, ctx));
    this.jobs.register('shoot.edit', (p, ctx) => this.shoot.runEdit(p as { projectId: string }, ctx));
    this.jobs.register('trends.refresh', (p, ctx) => this.trends.refresh((p as { brandId: string }).brandId, ctx.signal));
    // New numbers for posts (sync or import): re-read open hook tests, a tick later so the import's own transaction is done.
    d.bus.subscribe((e) => { const pl = e.payload as { brandId?: string; area?: string } | undefined; if (e.type === 'intel.updated' && pl?.area === 'content' && pl.brandId) { const b = pl.brandId; setImmediate(() => { try { this.perf.normalize(b); this.hookTests.evaluateAll(b); } catch { /* next sync */ } }); } });
    d.brands.onRemove = (brandId) => this.purge(brandId);
    d.brands.onChange = (b) => { this.graph.syncProfile(b); d.bus.emit({ type: 'intel.updated', payload: { brandId: b.id, what: 'graph' } }); };
    // Backfill: brands created before the graph mirrored profiles get their profile nodes now.
    for (const b of d.brands.list()) try { this.graph.syncProfile(b); } catch { /* one bad profile must not stop startup */ }
  }
  start() {
    this.jobs.start();
    // Watchdog: a project whose job died (crash past its retries, killed process) is marked failed with a Retry path, never left "producing".
    try { this.studio.recoverStuck(); this.research.recoverOrphans(); } catch { /* never block startup */ }
    this.stuckTimer = setInterval(() => { try { this.studio.recoverStuck(); this.research.recoverOrphans(); } catch { /* next round */ } }, 2 * 60_000); this.stuckTimer.unref();
    this.d.bus.subscribe((e) => { if (e.type === 'job.updated' && ['dead', 'failed', 'cancelled'].includes(String((e.payload as { status?: string }).status)) && String((e.payload as { kind?: string }).kind).startsWith('studio.')) setImmediate(() => { try { this.studio.recoverStuck(); } catch { /* next round */ } }); });
    // Keep metrics of authorized accounts fresh (every 6 h) so the learning loop sees post-publication performance.
    this.timer = setInterval(() => {
      if (!this.zernio.configured()) return;
      const brands = this.d.db.prepare('SELECT DISTINCT brand_id FROM social_accounts WHERE authorized=1').all() as { brand_id: string }[];
      for (const b of brands) try { this.social.enqueueSync(b.brand_id); } catch { /* not configured */ }
    }, 6 * 3600_000); this.timer.unref();
    // Scheduled research watches (trends / competitors): check every 15 minutes which are due.
    this.loadKeyHealth(); this.sweepLate();
    void (this.d.hf?.() ?? higgsfieldCli).refresh().catch(() => undefined); // is the Higgsfield connector installed and signed in? (local app only; free)
    this.careTimer = setInterval(() => this.sweepLate(), 5 * 60_000); this.careTimer.unref();
    this.keyTimer = setInterval(() => { void this.checkKeys(); }, 12 * 3600_000); this.keyTimer.unref();
    this.watchTimer = setInterval(() => { try { this.watches.tick(); } catch { /* logged per watch */ } void this.trends.tick().catch(() => undefined); }, 15 * 60_000); this.watchTimer.unref();
  }
  /** Scheduled posts that missed their slot get a plain message and an event, once. */
  sweepLate() { try { for (const r of sweepLateSchedules(this.d.db)) this.d.bus.emit({ type: 'intel.updated', payload: { brandId: r.brandId, area: 'publishing', late: r.id } }); } catch { /* next round */ } }
  /** Checks every saved key that has a free check (a models list), so a revoked or expired key shows up before a project needs it. */
  async checkKeys() {
    const names = Object.keys(KEY_CHECKS).filter((k) => !!this.generator.keyOf(k)); this.keyHealth = await checkKeys(names, (k) => this.generator.verifyKey(k));
    // Kept in the database so a restart (or an idle space being closed) doesn't forget the last result.
    try { this.d.db.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at').run('key_health', JSON.stringify(this.keyHealth), new Date().toISOString()); } catch { /* best effort */ }
    return this.keyHealth;
  }
  private loadKeyHealth() {
    try { const r = this.d.db.prepare("SELECT value FROM settings WHERE key='key_health'").get() as { value: string } | undefined; if (r) this.keyHealth = JSON.parse(r.value) as KeyHealth; } catch { /* none yet */ }
    const stale = !this.keyHealth.checkedAt || Date.now() - Date.parse(this.keyHealth.checkedAt) > 12 * 3600_000;
    if (stale && Object.keys(KEY_CHECKS).some((k) => !!this.generator.keyOf(k))) { const t = setTimeout(() => { void this.checkKeys().catch(() => undefined); }, 5_000); t.unref(); }
  }
  stop() { if (this.careTimer) clearInterval(this.careTimer); if (this.keyTimer) clearInterval(this.keyTimer); if (this.stuckTimer) clearInterval(this.stuckTimer); if (this.timer) clearInterval(this.timer); if (this.watchTimer) clearInterval(this.watchTimer); this.jobs.stop(); }
  /** Job: pull fresh metrics for one account (when Zernio is connected), then re-normalise and update learnings. */
  async collect(p: { brandId: string; accountId: string; day: number }, ctx: JobCtx) {
    let synced = false; let note = '';
    if (this.zernio.configured()) { try { await this.social.sync({ brandId: p.brandId, accountId: p.accountId }, ctx); synced = true; } catch (e) { note = (e as Error).message.slice(0, 200); } }
    else note = 'Zernio is not connected, so metrics could not be fetched; import a CSV export instead.';
    this.perf.normalize(p.brandId); const learnings = this.perf.learn(p.brandId).length; this.hookTests.evaluateAll(p.brandId);
    this.d.bus.emit({ type: 'intel.updated', payload: { brandId: p.brandId, area: 'performance' } });
    return { synced, day: p.day, learnings, note };
  }
  /** Brand deletion: remove derived indexes and files that are not covered by foreign-key cascades. */
  purge(brandId: string) {
    this.d.db.prepare('DELETE FROM facts_fts WHERE brand_id=?').run(brandId);
    this.graph.purge(brandId);
    this.d.db.prepare('DELETE FROM usage_counters WHERE brand_id=?').run(brandId);
    for (const a of this.media.assets(brandId)) try { this.media.remove(brandId, a.id); } catch { /* ignore */ }
    // Videos, images, voice-overs, hook-test cuts and edited footage made for this brand go with it.
    const root = path.resolve(this.d.dataDir, 'media', 'generated'); const dir = path.resolve(root, brandId);
    if (/^[\w-]+$/.test(brandId) && dir.startsWith(`${root}${path.sep}`)) try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ }
  }
  /** Side-by-side comparison of the brand with chosen competitors, built only from grounded facts and the knowledge graph. */
  compare(brandId: string, ids: string[]) {
    const brand = this.brands.require(brandId); const comps = this.competitors.list(brandId, 'confirmed').filter((c) => ids.includes(c.id)).slice(0, 4);
    const g = this.graph.graph(brandId); const byId = new Map(g.nodes.map((n) => [n.id, n]));
    const productsOf = (type: string, name: string) => { const node = g.nodes.find((n) => n.type === type && normKey(n.label) === normKey(name)); return node ? [...new Set(g.edges.filter((e) => e.src === node.id && e.relation === 'offers').map((e) => byId.get(e.dst)?.label).filter((x): x is string => !!x))] : []; };
    const ents = [{ id: 'brand', kind: 'brand' as const, name: brand.name, domain: brand.domain }, ...comps.map((c) => ({ id: c.id, kind: 'competitor' as const, name: c.name, domain: c.domain }))];
    const rows = ents.map((e) => {
      const facts = this.evidence.facts(brandId, { status: 'grounded', subject: e.name, limit: 400 }); const termFacts = facts.filter((f) => !['brand_profile', 'content_analysis', 'audience_insights', 'performance', 'opportunities'].includes(f.stage ?? '')); const own = new Set(tokens(e.name)); const freq = new Map<string, number>();
      for (const f of termFacts) for (const t of new Set(tokens(f.statement))) if (!own.has(t) && t.length > 3 && !/[.]/.test(t) && !/^\d/.test(t) && !['https', 'http', 'www'].includes(t)) freq.set(t, (freq.get(t) ?? 0) + 1);
      return { ...e, factCount: facts.length, products: productsOf(e.kind === 'brand' ? 'brand' : 'competitor', e.name).length ? productsOf(e.kind === 'brand' ? 'brand' : 'competitor', e.name) : e.kind === 'brand' ? brand.products : [],
        positioning: facts.filter((f) => ['describes', 'positioning', 'values', 'marketing'].includes(f.predicate)).slice(0, 4).map((f) => ({ id: f.id, statement: f.statement, claimType: f.claimType })),
        terms: [...freq.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([term, count]) => ({ term, count })), texts: facts.map((f) => f.statement) };
    });
    const themes = this.comments.themes(brandId);
    const gaps = themes.slice(0, 10).map((t) => { const mentions: Record<string, number> = {}; for (const r of rows) mentions[r.id] = r.texts.filter((x) => { const tk = new Set(tokens(x)); return t.terms.some((term) => tk.has(term)); }).length; return { theme: t.theme, comments: t.count, sentiment: t.sentiment, mentions, uncovered: Object.values(mentions).every((n) => n === 0) }; });
    return { entities: rows.map(({ texts: _t, ...r }) => r), gaps, note: 'Built from facts extracted from each brand’s own website and pages. Competitor social content is not collected unless you provide it.' };
  }
  /** One row per brand for the Brands table (avoids N+1 calls from the UI). */
  overview() {
    const rows = this.d.db.prepare(`SELECT b.id,
      (SELECT COUNT(*) FROM social_accounts a WHERE a.brand_id=b.id AND a.authorized=1) accounts,
      (SELECT COUNT(*) FROM social_accounts a WHERE a.brand_id=b.id AND a.authorized=0) discovered,
      (SELECT COUNT(*) FROM campaigns c WHERE c.brand_id=b.id AND c.status NOT IN ('archived','completed')) campaigns,
      (SELECT COUNT(*) FROM facts f WHERE f.brand_id=b.id AND f.status='grounded') facts,
      (SELECT id FROM research_runs r WHERE r.brand_id=b.id ORDER BY r.created_at DESC LIMIT 1) run_id FROM brands b`).all() as { id: string; accounts: number; discovered: number; campaigns: number; facts: number; run_id: string | null }[];
    return rows.map((r) => { const run = r.run_id ? this.research.get(r.run_id) : null; return { brandId: r.id, accounts: r.accounts, discovered: r.discovered, campaigns: r.campaigns, facts: r.facts, run: run ? { id: run.id, status: run.status, verdict: run.coverage?.verdict ?? null, score: run.coverage?.score ?? null, at: run.endedAt ?? run.createdAt } : null }; });
  }
  status(brandId: string) {
    const q = (sql: string) => (this.d.db.prepare(sql).get(brandId) as { n: number }).n;
    return {
      latestRun: this.research.latest(brandId), facts: this.evidence.counts(brandId), sources: q("SELECT COUNT(*) n FROM sources WHERE brand_id=? AND status='ok'"), competitors: this.competitors.list(brandId),
      accounts: this.social.accounts(brandId).length, contentItems: q('SELECT COUNT(*) n FROM content_items WHERE brand_id=?'), comments: q('SELECT COUNT(*) n FROM comment_records WHERE brand_id=?'),
      graph: this.graph.stats(brandId), campaigns: q('SELECT COUNT(*) n FROM campaigns WHERE brand_id=?'), drafts: q('SELECT COUNT(*) n FROM content_drafts WHERE brand_id=?'), scheduled: q("SELECT COUNT(*) n FROM publishing_jobs WHERE brand_id=? AND status IN ('awaiting_approval','approved','scheduled')"),
      integrations: { model: this.hasModel(), firecrawl: this.web.firecrawlConfigured(), zernio: this.zernio.configured(), ffmpeg: this.media.ffmpeg, transcription: this.media.transcriber?.kind ?? null },
      usage: this.budget.summary(),
    };
  }
}
