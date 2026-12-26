import fs from 'node:fs';
import path from 'node:path';
import type { HealthDto, Snapshot } from '@ovelle/shared';
import { loadConfig, type RuntimeConfig } from './config.js';
import { openDatabase, type DB } from './db/database.js';
import { EventBus } from './events/eventBus.js';
import { SecretBox } from './security/crypto.js';
import { AuditLog } from './services/audit.js';
import { SettingsService } from './services/settings.js';
import { ProviderService } from './services/providerService.js';
import { LocalAiService } from './services/localAi.js';
import { ModelDiscovery } from './services/modelDiscovery.js';
import { AgentStore } from './agents/agentStore.js';
import { UsageService } from './services/usage.js';
import { SpendService } from './services/spend.js';
import { RecoveryService } from './services/recovery.js';
import { ModelGateway } from './providers/gateway.js';
import { MemoryService } from './services/memory.js';
import { PresenceService } from './services/presence.js';
import { MessageService } from './services/messages.js';
import { ApprovalService } from './services/approvals.js';
import { DeliverableService } from './services/deliverables.js';
import { WorkspaceFs } from './services/workspaceFs.js';
import { EnvService } from './services/envService.js';
import { HiggsfieldAccount } from './services/higgsfieldAccount.js';
import { HiggsfieldHosted } from './services/higgsfieldHosted.js';
import { HiggsfieldHostedVideo } from './media/higgsfieldHostedVideo.js';
import { higgsfieldCli } from './media/higgsfieldCli.js';
import { BrandService } from './services/brands.js';
import { SearchService } from './tools/search.js';
import { SmtpMailer, type Mailer } from './tools/mailer.js';
import { ToolRegistry } from './tools/registry.js';
import { ToolExecutor } from './tools/executor.js';
import { TaskStore, WorkflowStore } from './orchestration/stores.js';
import { AgentRunner } from './agents/runner.js';
import { Planner } from './orchestration/planner.js';
import { Engine } from './orchestration/engine.js';
import { ChatService } from './orchestration/chat.js';
import { MockAdapter } from './providers/mock.js';
import { nowIso } from './util/ids.js';
import { TraceService } from './services/trace.js';
import { SecurityService } from './security/guard.js';
import { GrantService } from './security/grants.js';
import { PolicyEngine } from './security/policy.js';
import { ReplayService } from './harness/replay.js';
import { EvalService } from './harness/evals.js';
import { ImprovementService } from './harness/improvement.js';
import { CredentialProxy } from './security/credentialProxy.js';
import { VersionService } from './harness/versions.js';
import { ProfileService, SkillService } from './harness/profiles.js';
import { SessionService } from './harness/sessions.js';
import { Intel } from './intel/index.js';
import { verifyBackup } from './services/care.js';
import { MoodEngine } from './services/mood.js';
import { BanterService } from './services/banter.js';

export const VERSION = '1.1.0';
const WORKSPACE_ID = 'ws_default';
const OWNER_ID = 'owner';

/** Composition root. Every service is constructed once here and shared. */
export class Ovelle {
  readonly startedAt = Date.now();
  hf!: HiggsfieldHosted; hfVideo!: HiggsfieldHostedVideo;
  db!: DB; bus!: EventBus; box!: SecretBox; audit!: AuditLog; env!: EnvService; brands!: BrandService; settings!: SettingsService; providers!: ProviderService; localAi!: LocalAiService; discovery!: ModelDiscovery; agents!: AgentStore; usage!: UsageService; spend!: SpendService; recovery!: RecoveryService;
  improvement!: ImprovementService; replay!: ReplayService; evals!: EvalService; grants!: GrantService; policy!: PolicyEngine; proxy!: CredentialProxy; security!: SecurityService; traces!: TraceService; versions!: VersionService; profiles!: ProfileService; skills!: SkillService; sessions!: SessionService;
  gateway!: ModelGateway; memory!: MemoryService; presence!: PresenceService; messages!: MessageService; approvals!: ApprovalService; deliverables!: DeliverableService; workspace!: WorkspaceFs;
  mood!: MoodEngine; banter!: BanterService;
  intel!: Intel; search!: SearchService; mailer!: Mailer; registry!: ToolRegistry; executor!: ToolExecutor; tasks!: TaskStore; workflows!: WorkflowStore; runner!: AgentRunner; planner!: Planner; engine!: Engine; chat!: ChatService;

  constructor(public cfg: RuntimeConfig, opts: { mailer?: Mailer; env?: NodeJS.ProcessEnv; hfFetch?: typeof fetch } = {}) {
    const db = (this.db = openDatabase(cfg.dbPath));
    const now = nowIso();
    db.prepare('INSERT OR IGNORE INTO users (id,name,created_at) VALUES (?,?,?)').run(OWNER_ID, 'Owner', now);
    db.prepare('INSERT OR IGNORE INTO workspaces (id,name,owner_id,created_at) VALUES (?,?,?,?)').run(WORKSPACE_ID, 'My Office', OWNER_ID, now);
    this.bus = new EventBus(db);
    this.box = new SecretBox(cfg.dataDir, cfg.masterKey);
    higgsfieldCli.useStateFile(path.join(cfg.dataDir, 'higgsfield-learned.json')); // models your plan refuses, allowed values
    this.audit = new AuditLog(db);
    // Hosted Connect Higgsfield: the signed-in user's own Higgsfield sign-in (encrypted, in this user's database). Idle on a personal install.
    this.hf = new HiggsfieldHosted(new HiggsfieldAccount(db, this.box, this.audit, opts.hfFetch), this.audit, () => (process.env.OVELLE_MULTI_USER === '1' ? process.env.OVELLE_PUBLIC_URL || null : null), opts.hfFetch);
    this.hfVideo = new HiggsfieldHostedVideo(this.hf);
    this.env = new EnvService(db, this.box, this.audit, cfg, opts.env ?? process.env);
    this.brands = new BrandService(db, this.bus, this.audit, WORKSPACE_ID);
    this.mailer = opts.mailer ?? new SmtpMailer(() => this.env.smtp());
    this.settings = new SettingsService(db, () => this.mailer.configured());
    this.providers = new ProviderService(db, this.box, this.audit, WORKSPACE_ID, (n) => this.env.value(n));
    if (cfg.enableMockProvider) this.providers.registerAdapter(new MockAdapter());
    this.agents = new AgentStore(db, WORKSPACE_ID); this.agents.seedDefaults();
    this.traces = new TraceService(db);
    this.security = new SecurityService(db, this.bus, this.traces);
    this.grants = new GrantService(db);
    this.versions = new VersionService(db, this.bus, this.audit);
    this.profiles = new ProfileService(db, this.versions, this.agents); this.profiles.seed();
    this.skills = new SkillService(db, this.versions); this.skills.seed();
    this.usage = new UsageService(db, this.bus, this.agents, this.settings);
    this.spend = new SpendService(db, this.settings); this.usage.spend = this.spend;
    this.recovery = new RecoveryService(db, this.bus, this.traces);
    this.gateway = new ModelGateway(this.providers, this.agents, this.settings, this.usage, this.recovery, this.bus, undefined, this.traces);
    this.gateway.useSlowFile(path.join(cfg.dataDir, 'slow-models.json')); // local models that ran out of time go to the back of the chain for a week
    this.gateway.isKilled = () => this.security.isKilled();
    this.gateway.db = db;
    this.memory = new MemoryService(db, this.bus);
    this.presence = new PresenceService(this.bus, this.agents, this.settings); this.presence.init();
    this.messages = new MessageService(db, this.bus, this.agents, this.presence, this.settings, this.traces);
    this.approvals = new ApprovalService(db, this.bus, this.audit, this.traces);
    this.deliverables = new DeliverableService(db, this.bus);
    this.workspace = new WorkspaceFs(cfg.workspaceDir);
    this.search = new SearchService(this.settings, { brave: () => this.env.braveKey(), tavily: () => this.env.tavilyKey(), allowPrivateNetworks: cfg.allowPrivateNetworks });
    this.registry = new ToolRegistry(); this.registry.syncToDb(db);
    this.sessions = new SessionService(db, this.versions, this.profiles, this.skills, this.traces, this.registry, this.agents);
    this.policy = new PolicyEngine(this.registry, this.settings, this.security, this.grants);
    this.proxy = new CredentialProxy(db, cfg, this.mailer, this.search, this.grants, this.security);
    this.proxy.fromAddress = () => this.settings.get().emailFrom ?? this.env.smtp()?.user ?? 'ovelle@localhost';
    this.executor = new ToolExecutor(db, this.bus, this.registry, this.settings, this.approvals, this.audit, this.presence, this.traces, this.policy, this.security, this.proxy, cfg.allowPrivateNetworks);
    this.tasks = new TaskStore(db, this.bus);
    this.workflows = new WorkflowStore(db, this.tasks, this.bus, this.usage, WORKSPACE_ID);
    this.runner = new AgentRunner(this.bus, this.agents, this.gateway, this.executor, this.memory, this.messages, this.presence, this.recovery, this.settings, this.tasks, this.workflows,
      { workspace: this.workspace, deliverables: this.deliverables, messages: this.messages, agents: this.agents }, this.sessions, this.traces, this.security, this.grants);
    this.planner = new Planner(this.agents, this.gateway, this.memory, this.recovery, this.settings, this.bus, this.tasks, this.workflows);
    this.engine = new Engine(db, this.bus, this.agents, this.tasks, this.workflows, this.runner, this.planner, this.gateway, this.presence, this.messages, this.approvals, this.recovery, this.settings, this.memory, this.deliverables, this.audit, this.traces, this.sessions, this.security, this.grants);
    this.runner.hooks = {
      consult: (from, to, q, ctx) => this.runner.consult(from, to, q, ctx),
      addTask: (wf, t, by) => this.engine.addTask(wf, t, by),
      workflowStatus: (wf) => this.engine.workflowStatus(wf),
    };
    this.replay = new ReplayService(db, this.bus, this.traces, this.sessions, this.runner, this.tasks, this.workflows, this.agents);
    this.evals = new EvalService(db, this.bus, this.traces, this.sessions, this.runner, this.tasks, this.workflows, this.agents, this.gateway, this.executor, this.security, cfg.dataDir); this.evals.seedBuiltin();
    this.improvement = new ImprovementService(db, this.bus, this.versions, this.approvals, this.evals, this.sessions, this.traces, this.agents, this.audit);
    this.chat = new ChatService(this.agents, this.gateway, this.memory, this.messages, this.presence, this.workflows, this.tasks, this.engine);
    this.localAi = new LocalAiService(this.providers, this.settings, this.bus);
    this.discovery = new ModelDiscovery(this.providers, this.settings, this.bus, this.audit);
    this.intel = new Intel({ db, bus: this.bus, env: this.env, brands: this.brands, approvals: this.approvals, audit: this.audit, presence: this.presence, messages: this.messages, traces: this.traces, agents: this.agents,
      gateway: this.gateway, search: this.search, workflows: this.workflows, settings: this.settings, dataDir: cfg.dataDir, allowPrivateNetworks: cfg.allowPrivateNetworks, hasModel: () => !this.setupRequired(), security: this.security, spend: this.spend, providers: this.providers, hf: () => (higgsfieldCli.hosted() ? this.hfVideo : higgsfieldCli) });
    const addendum = (id: string) => { try { return String((this.versions.active('profile', id)?.content as { instructionsAddendum?: string } | undefined)?.instructionsAddendum ?? ''); } catch { return ''; } };
    this.intel.extractor.addendum = addendum; this.intel.campaigns.addendum = addendum; this.intel.production.addendum = addendum;
    // Office life: moods react to real events; small talk is rate-limited templates over real state (no model calls).
    this.mood = new MoodEngine(this.bus, this.presence, (id) => this.agents.get(id)?.name ?? id); this.mood.start();
    this.banter = new BanterService(this.bus, this.presence, this.agents, () => {
      const today = new Date().toISOString().slice(0, 10);
      const last = db.prepare("SELECT title FROM creative_projects WHERE status='completed' ORDER BY completed_at DESC LIMIT 1").get() as { title: string } | undefined;
      const n = (db.prepare("SELECT COUNT(*) n FROM creative_projects WHERE status='completed' AND completed_at >= ?").get(today) as { n: number }).n;
      return { pendingApprovals: this.approvals.pendingCount(), lastDelivered: last?.title ?? null, recoveredProvider: this.mood.recoveredProvider(), projectsToday: n };
    }, () => this.security.isKilled());
  }

  /** Boot: seed providers from env, prune memory, resume interrupted work. */
  start(opts: { recover?: boolean; presenceTimer?: boolean } = {}) {
    this.providers.seedFromEnv();
    // Free by default: a model already in Ollama is connected without any setup.
    // Then every Groq / Ollama provider's writing models are found and added, so a rate-limited model has others to switch to.
    if (opts.recover !== false) void this.localAi.autoConnect().then((m) => { if (m) this.bus.emit({ type: 'localai.updated', payload: { connected: m, auto: true } }); }).catch(() => undefined)
      .then(() => this.discovery.discoverAll()).catch(() => undefined);
    this.memory.prune(this.settings.get().memoryRetentionDays);
    if (opts.presenceTimer !== false) { this.presence.start(); this.banter.start(); }
    if (opts.recover !== false) { this.evals.recoverOnBoot(); this.engine.recoverOnBoot(); }
    this.intel.start();
  }
  async stop() {
    this.presence.stop(); this.banter.stop(); this.mood.stop(); this.engine.shutdown(); this.intel.stop();
    await new Promise((r) => setTimeout(r, 20));
    try { this.db.close(); } catch { /* already closed */ }
  }

  setupRequired(): boolean { return !this.providers.hasAnyModel() || !this.settings.get().defaultModelConfigId && !this.agents.list().some((a) => a.config.modelConfigId); }
  health(): HealthDto {
    let dbOk = true; try { this.db.prepare('SELECT 1').get(); } catch { dbOk = false; }
    const models = this.providers.listModelConfigs().length;
    return { status: dbOk && models > 0 ? 'ok' : 'degraded', uptimeSec: Math.round((Date.now() - this.startedAt) / 1000), providers: this.providers.list().length, models, pendingApprovals: this.approvals.pendingCount(), activeWorkflows: this.workflows.active().length, dbOk, version: VERSION };
  }
  snapshot(): Snapshot {
    return { seq: this.bus.lastSeq(), setupRequired: this.setupRequired(), agents: this.agents.list(), presence: this.presence.all(), workflows: this.workflows.list(30), approvals: this.approvals.list('pending'), health: this.health(), mode: this.cfg.enableMockProvider ? 'test' : 'live', killed: this.security.isKilled() };
  }
  backup(): Promise<string> {
    const dir = path.join(this.cfg.dataDir, 'backups'); fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `ovelle-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
    // A backup is only kept if it opens and passes SQLite's integrity check; a damaged copy is deleted and reported.
    return this.db.backup(file).then(() => { const v = verifyBackup(file); if (!v.ok) { try { fs.rmSync(file, { force: true }); } catch { /* ignore */ } throw new Error(`Backup failed verification: ${v.detail}`); } return file; });
  }
}
export { loadConfig };
