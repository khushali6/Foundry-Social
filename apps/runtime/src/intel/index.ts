import path from 'node:path';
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

export interface IntelDeps {
  db: DB; bus: EventBus; env: EnvService; brands: BrandService; approvals: ApprovalService; audit: AuditLog; presence: PresenceService; messages: MessageService; traces: TraceService;
  agents: AgentStore; gateway: ModelGateway; search: SearchService; workflows: WorkflowStore; dataDir: string; allowPrivateNetworks: boolean; hasModel: () => boolean; probeMedia?: boolean;
}

/** Composition root of the brand-intelligence platform. */
export class Intel {
  jobs: JobQueue; budget: BudgetService; web: WebConnector; zernio: ZernioConnector; evidence: EvidenceService; graph: KnowledgeGraph; extractor: FactExtractor; comments: CommentService;
  perf: PerformanceService; social: SocialService; media: MediaService; audience: AudienceService; competitors: CompetitorService; research: ResearchEngine; campaigns: CampaignService;
  production: ProductionService; publishing: PublishingService; reports: ReportService; crew: Crew; brands: BrandService;
  private timer: NodeJS.Timeout | null = null;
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
    this.social = new SocialService(d.db, d.bus, this.zernio, this.budget, this.jobs, this.comments, this.perf);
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
    this.jobs.register('research.run', (p, ctx) => this.research.execute(p, ctx));
    this.jobs.register('social.sync', (p, ctx) => this.social.sync(p, ctx));
    this.jobs.register('media.analyze', (p, ctx) => this.media.analyze(p, ctx));
    this.jobs.register('publish.post', (p, ctx) => this.publishing.execute(p, ctx));
    d.brands.onRemove = (brandId) => this.purge(brandId);
  }
  start() {
    this.jobs.start();
    // Keep metrics of authorized accounts fresh (every 6 h) so the learning loop sees post-publication performance.
    this.timer = setInterval(() => {
      if (!this.zernio.configured()) return;
      const brands = this.d.db.prepare('SELECT DISTINCT brand_id FROM social_accounts WHERE authorized=1').all() as { brand_id: string }[];
      for (const b of brands) try { this.social.enqueueSync(b.brand_id); } catch { /* not configured */ }
    }, 6 * 3600_000); this.timer.unref();
  }
  stop() { if (this.timer) clearInterval(this.timer); this.jobs.stop(); }
  /** Brand deletion: remove derived indexes and files that are not covered by foreign-key cascades. */
  purge(brandId: string) {
    this.d.db.prepare('DELETE FROM facts_fts WHERE brand_id=?').run(brandId);
    this.graph.purge(brandId);
    this.d.db.prepare('DELETE FROM usage_counters WHERE brand_id=?').run(brandId);
    for (const a of this.media.assets(brandId)) try { this.media.remove(brandId, a.id); } catch { /* ignore */ }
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
