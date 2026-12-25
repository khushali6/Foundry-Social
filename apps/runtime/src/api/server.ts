import express, { type NextFunction, type Request, type Response } from 'express';
import { spawn } from 'node:child_process';
import { addBill, bills, dirBytes, diskStatus, openAiMonthCost, exportEntries, recentFailures, removeBill } from '../services/care.js';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { ZodError } from 'zod';
import {
  approvalDecisionBody, chatBody, createAgentBody, createModelConfigBody, createProviderBody, createWorkflowBody, memoryBody, memoryPatch, settingsPatch, updateAgentBody, updateModelConfigBody, updateProviderBody,
  DESK_SLOTS, type AgentStatus,
} from '@ovelle/shared';
import { VERSION, type Ovelle } from '../core.js';
import { OvelleError, classifyUnknown } from '../errors.js';
import { redact } from '../security/redact.js';
import { int } from '../util/int.js';
import { registerHarnessRoutes } from './harnessRoutes.js';
import { teamLock } from './teamLock.js';
import { registerEnvRoutes } from './envRoutes.js';
import { registerBrandRoutes } from './brandRoutes.js';
import { registerStudioRoutes } from './studioRoutes.js';
import { registerXrayRoutes } from './xrayRoutes.js';
import { registerIntelRoutes } from './intelRoutes.js';

const STATUS_BY_KIND: Record<string, number> = { missing_input: 404, bad_request: 400, no_model: 409, budget: 429, permission: 403, auth: 401 };
const wrap = (fn: (req: Request, res: Response) => unknown | Promise<unknown>) => async (req: Request, res: Response, next: NextFunction) => { try { const out = await fn(req, res); if (out !== undefined && !res.headersSent) res.json(out); } catch (e) { next(e); } };
const param = (req: Request, k: string) => String(req.params[k]);
const q = (req: Request, k: string) => (typeof req.query[k] === 'string' ? (req.query[k] as string) : undefined);

const exporting = new Set<string>();

/**
 * Headers every response carries. No other site may frame the app (its buttons approve spending and posting), the
 * browser must not guess content types, and links out don't carry our URLs. Scripts and styles are not restricted
 * here, so nothing the pages load changes.
 */
export function securityHeaders(_req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'self'");
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
}
export function createApp(f: Ovelle) {
  const app = express();
  app.disable('x-powered-by');
  // Only the exact path reaches a route: "/API/agents" or "/api/agents/" must not slip past checks that compare paths
  // (the team lock here, the shared-server guards in multi-user mode) and still land on the handler.
  app.set('case sensitive routing', true); app.set('strict routing', true);
  app.use(securityHeaders);
  const loopback = ['127.0.0.1', 'localhost', '::1', '[::1]'];
  const extra = (process.env.OVELLE_ALLOWED_HOSTS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  // DNS-rebinding defence: a local service that can spend API credits must only answer requests addressed to loopback.
  app.use((req, res, next) => {
    if (!loopback.includes(f.cfg.host) && !extra.length) return next();
    const host = (req.headers.host ?? '').replace(/:\d+$/, '');
    if (loopback.includes(host) || extra.includes(host)) return next();
    res.status(403).json({ error: { kind: 'permission', message: `Host "${host}" is not allowed` } });
  });
  app.use(cors({ origin: (origin, cb) => cb(null, !origin || f.cfg.corsOrigins.includes(origin)), credentials: false }));
  app.use(express.json({ limit: '1mb' }));
  app.use(teamLock);

  /* ── meta ── */
  app.get('/healthz', (_req, res) => res.json({ ok: true }));
  app.get('/api/health', wrap(() => f.health()));
  app.get('/api/snapshot', wrap(() => f.snapshot()));
  app.get('/api/events', wrap((req) => f.bus.since(int(q(req, 'after'), 0, 0, Number.MAX_SAFE_INTEGER), int(q(req, 'limit'), 500, 1, 2000), { workflowId: q(req, 'workflowId'), agentId: q(req, 'agentId'), types: q(req, 'types')?.split(',') })));
  app.get('/api/events/recent', wrap((req) => f.bus.recent(int(q(req, 'limit'), 200, 1, 1000), { workflowId: q(req, 'workflowId'), agentId: q(req, 'agentId') })));
  app.get('/api/events/stream', (req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    const after = int(req.headers['last-event-id'] ?? q(req, 'after'), f.bus.lastSeq(), 0, Number.MAX_SAFE_INTEGER);
    const send = (e: { seq: number }) => res.write(`id: ${e.seq}\nevent: ovelle\ndata: ${JSON.stringify(e)}\n\n`);
    res.write('retry: 2000\n\n');
    let cursor = after;
    for (const e of f.bus.since(after, 5000)) { send(e); cursor = e.seq; }
    const off = f.bus.subscribe((e) => { if (e.seq > cursor) { cursor = e.seq; send(e); } });
    const hb = setInterval(() => res.write(': ping\n\n'), 15_000);
    req.on('close', () => { clearInterval(hb); off(); });
  });

  /* ── agents ── */
  app.get('/api/agents', wrap(() => ({ agents: f.agents.list(), presence: f.presence.all(), slots: DESK_SLOTS.length })));
  app.post('/api/agents', wrap((req, res) => { const b = createAgentBody.parse(req.body); const a = f.agents.create(b); f.presence.init(); f.bus.emit({ type: 'agent.updated', agentId: a.id, payload: { created: true } }); f.audit.log('user', 'agent.create', a.id); res.status(201); return a; }));
  app.get('/api/agents/:id', wrap((req) => f.agents.require(param(req, 'id'))));
  app.patch('/api/agents/:id', wrap((req) => { const body = updateAgentBody.parse(req.body); const a = f.agents.update(param(req, 'id'), body); if (body.config?.permissionOverrides || body.config?.allowedTools !== undefined || body.config?.profileId !== undefined) f.security.record('policy_changed', 'info', { scope: `agent:${a.id}`, permissionOverrides: body.config?.permissionOverrides, allowedTools: body.config?.allowedTools, profileId: body.config?.profileId }, { agentId: a.id }); f.bus.emit({ type: 'agent.updated', agentId: a.id, payload: { updated: true } }); f.audit.log('user', 'agent.update', a.id); return a; }));
  app.delete('/api/agents/:id', wrap((req) => { f.agents.remove(param(req, 'id')); f.bus.emit({ type: 'agent.updated', agentId: param(req, 'id'), payload: { deleted: true } }); f.audit.log('user', 'agent.delete', param(req, 'id')); return { ok: true }; }));
  app.get('/api/agents/:id/profile', wrap((req) => {
    const id = param(req, 'id'); const agent = f.agents.require(id);
    const tasks = f.db.prepare("SELECT id FROM tasks WHERE agent_id=? AND workflow_id IN (SELECT id FROM workflows WHERE kind='live') ORDER BY created_at DESC LIMIT 30").all(id) as { id: string }[];
    const taskDtos = tasks.map((t) => f.tasks.dto(f.tasks.require(t.id)));
    const presence = f.presence.get(id);
    const current = presence.taskId ? f.tasks.row(presence.taskId) : undefined;
    const wf = presence.workflowId ? f.workflows.row(presence.workflowId) : undefined;
    return {
      agent, presence, currentObjective: wf?.objective ?? null, currentTask: current ? f.tasks.dto(current) : null, tasks: taskDtos,
      messages: f.messages.list({ agentId: id, limit: 40 }), toolExecutions: f.executor.list({ agentId: id, limit: 25 }), memory: f.memory.summary(id),
      model: agent.config.modelConfigId ? f.providers.getModelConfig(agent.config.modelConfigId) : f.providers.getModelConfig(f.settings.get().defaultModelConfigId ?? ''),
      errors: { failedTasks: taskDtos.filter((t) => t.status === 'failed'), recovery: f.recovery.list({ agentId: id, limit: 15 }) },
      usage: f.usage.summary({ agentId: id }), tools: f.executor.availableTools(agent).map((t) => ({ name: t.tool.name, level: t.level, category: t.tool.category })),
      stats: { done: taskDtos.filter((t) => t.status === 'done').length, failed: taskDtos.filter((t) => t.status === 'failed').length, running: taskDtos.filter((t) => t.status === 'running').length },
    };
  }));
  app.post('/api/agents/:id/chat', wrap(async (req) => { const b = chatBody.parse(req.body); return f.chat.chat(param(req, 'id'), b.message, b.workflowId); }));
  app.post('/api/agents/:id/pause', wrap((req) => { f.engine.pauseAgent(param(req, 'id')); return { ok: true }; }));
  app.post('/api/agents/:id/resume', wrap((req) => { f.engine.resumeAgent(param(req, 'id')); return { ok: true }; }));
  app.post('/api/agents/:id/retry', wrap((req) => {
    const failed = f.db.prepare("SELECT id FROM tasks WHERE agent_id=? AND status='failed' ORDER BY ended_at DESC").all(param(req, 'id')) as { id: string }[];
    if (!failed.length) throw new OvelleError('bad_request', 'This agent has no failed tasks');
    f.engine.retryTask(failed[0].id, undefined, 'owner'); return { retried: failed[0].id };
  }));

  /* ── workflows / tasks ── */
  app.get('/api/workflows', wrap((req) => { const b = q(req, 'brandId'); return f.workflows.list(60, b === undefined ? undefined : b === 'none' ? null : b); }));
  app.post('/api/workflows', wrap((req, res) => { const b = createWorkflowBody.parse(req.body); const brandId = b.brandId === undefined ? f.brands.active() : b.brandId; if (brandId) f.brands.requireActive(brandId); const w = f.engine.createWorkflow(b.objective, b.budgetTokens ?? null, 'live', brandId ?? null); res.status(201); return w; }));
  app.get('/api/workflows/:id', wrap((req) => { const id = param(req, 'id'); f.workflows.require(id); return { ...f.workflows.dto(id), executions: f.workflows.executions(id), recovery: f.recovery.list({ workflowId: id, limit: 100 }), deliverables: f.deliverables.list(id).map(({ content, ...d }) => ({ ...d, size: content.length })) }; }));
  app.post('/api/workflows/:id/pause', wrap((req) => { f.engine.pause(param(req, 'id')); return f.workflows.dto(param(req, 'id')); }));
  app.post('/api/workflows/:id/resume', wrap((req) => { f.engine.resume(param(req, 'id')); return f.workflows.dto(param(req, 'id')); }));
  app.post('/api/workflows/:id/stop', wrap((req) => { f.engine.stop(param(req, 'id')); return f.workflows.dto(param(req, 'id')); }));
  app.delete('/api/workflows/:id', wrap((req) => { const w = f.workflows.require(param(req, 'id')); if (['planning', 'running', 'paused', 'needs_attention'].includes(w.status)) throw new OvelleError('bad_request', 'Stop the workflow before deleting it'); f.db.prepare('DELETE FROM workflows WHERE id=?').run(w.id); f.audit.log('user', 'workflow.delete', w.id); return { ok: true }; }));
  app.get('/api/workflows/:id/messages', wrap((req) => f.messages.list({ workflowId: param(req, 'id'), limit: 500 })));
  app.get('/api/workflows/:id/events', wrap((req) => f.bus.recent(500, { workflowId: param(req, 'id') })));
  app.post('/api/tasks/:id/retry', wrap((req) => { const t = f.engine.retryTask(param(req, 'id'), typeof req.body?.guidance === 'string' ? req.body.guidance : undefined, 'owner'); return f.tasks.dto(t); }));
  app.get('/api/tasks/:id', wrap((req) => { const t = f.tasks.require(param(req, 'id')); return { task: f.tasks.dto(t), checkpoints: f.tasks.checkpoints(t.id).map((c) => ({ seq: c.seq, kind: c.kind, text: String(c.data.text ?? '').slice(0, 3000) })), tools: f.executor.list({ taskId: t.id }), messages: f.messages.list({ taskId: t.id }), recovery: f.recovery.list({ taskId: t.id }) }; }));
  app.get('/api/messages', wrap((req) => f.messages.list({ workflowId: q(req, 'workflowId'), agentId: q(req, 'agentId'), limit: int(q(req, 'limit'), 200, 1, 1000) })));
  app.get('/api/deliverables', wrap((req) => f.deliverables.list(q(req, 'workflowId'))));
  app.get('/api/deliverables/:id', wrap((req) => { const d = f.deliverables.get(param(req, 'id')); if (!d) throw new OvelleError('missing_input', 'Deliverable not found'); return d; }));
  app.get('/api/deliverables/:id/download', (req, res, next) => { const d = f.deliverables.get(param(req, 'id')); if (!d) return next(new OvelleError('missing_input', 'Deliverable not found')); res.setHeader('content-disposition', `attachment; filename="${d.title.replace(/[^\w.-]+/g, '_').slice(0, 60)}.md"`); res.type(d.mime).send(d.content); });

  /* ── approvals ── */
  app.get('/api/approvals', wrap((req) => f.approvals.list((q(req, 'status') as never) ?? 'all')));
  app.post('/api/approvals/:id/decision', wrap((req) => { const b = approvalDecisionBody.parse(req.body); return f.approvals.resolve(param(req, 'id'), b.decision, b.comment, 'owner'); }));

  /* ── memory ── */
  app.get('/api/memory', wrap((req) => { const b = q(req, 'brandId'); return f.memory.list({ scope: q(req, 'scope') as never, agentId: q(req, 'agentId'), kind: q(req, 'kind'), q: q(req, 'q'), limit: 500, brandId: b === undefined ? undefined : b === 'none' ? null : b }); }));
  app.post('/api/memory', wrap((req, res) => { const b = memoryBody.parse(req.body); const brandId = typeof req.body?.brandId === 'string' ? f.brands.requireActive(req.body.brandId).id : null; res.status(201); return f.memory.add({ ...b, brandId, source: 'owner' }); }));
  app.patch('/api/memory/:id', wrap((req) => f.memory.update(param(req, 'id'), memoryPatch.parse(req.body) as never)));
  app.delete('/api/memory/:id', wrap((req) => { f.memory.remove(param(req, 'id')); return { ok: true }; }));
  app.post('/api/memory/prune', wrap(() => ({ removed: f.memory.prune(f.settings.get().memoryRetentionDays) })));
  app.get('/api/memory/search', wrap((req) => f.memory.retrieve({ agentId: q(req, 'agentId') ?? 'mira', query: q(req, 'q') ?? '', limit: 10 })));

  /* ── providers & models (keys never leave the server) ── */
  app.get('/api/providers/presets', wrap(() => f.providers.presets()));
  app.get('/api/providers', wrap(() => ({ providers: f.providers.list(), models: f.providers.listModelConfigs(), settings: { defaultModelConfigId: f.settings.get().defaultModelConfigId, fallbackModelConfigIds: f.settings.get().fallbackModelConfigIds } })));
  // Adding a Groq key or Ollama finds its writing models at once (a failure here never blocks saving the provider).
  const discovered = async (id: string) => f.discovery.discover(id).catch((e) => ({ providerId: id, found: 0, added: [], defaultSet: null, error: (e as Error).message }));
  app.post('/api/providers', wrap(async (req, res) => { res.status(201); const p = f.providers.create(createProviderBody.parse(req.body)); return { ...p, discovery: await discovered(p.id) }; }));
  app.patch('/api/providers/:id', wrap(async (req) => { const body = updateProviderBody.parse(req.body); const p = f.providers.update(param(req, 'id'), body); return { ...p, ...('apiKey' in body || 'baseUrl' in body ? { discovery: await discovered(p.id) } : {}) }; }));
  app.post('/api/providers/:id/discover', wrap(async (req) => discovered(param(req, 'id'))));
  app.delete('/api/providers/:id', wrap((req) => { f.providers.remove(param(req, 'id')); return { ok: true }; }));
  app.delete('/api/providers/:id/credential', wrap((req) => { f.providers.removeCredential(param(req, 'id')); return f.providers.get(param(req, 'id')); }));
  app.post('/api/providers/:id/test', wrap((req) => f.providers.test(param(req, 'id'), typeof req.body?.model === 'string' ? req.body.model : undefined)));
  app.get('/api/providers/:id/models', wrap(async (req) => ({ models: await f.providers.listModels(param(req, 'id')) })));
  app.post('/api/models', wrap((req, res) => { res.status(201); return f.providers.createModelConfig(createModelConfigBody.parse(req.body)); }));
  app.patch('/api/models/:id', wrap((req) => f.providers.updateModelConfig(param(req, 'id'), updateModelConfigBody.parse(req.body))));
  app.delete('/api/models/:id', wrap((req) => {
    const id = param(req, 'id'); f.providers.removeModelConfig(id);
    const s = f.settings.get();
    f.settings.patch({ defaultModelConfigId: s.defaultModelConfigId === id ? null : s.defaultModelConfigId, fallbackModelConfigIds: s.fallbackModelConfigIds.filter((x) => x !== id) });
    for (const a of f.agents.list()) if (a.config.modelConfigId === id || a.config.fallbackModelConfigIds.includes(id)) f.agents.updateConfig(a.id, { modelConfigId: a.config.modelConfigId === id ? null : a.config.modelConfigId, fallbackModelConfigIds: a.config.fallbackModelConfigIds.filter((x) => x !== id) });
    return { ok: true };
  }));

  /* ── settings / tools / analytics / data ── */
  app.get('/api/settings', wrap(() => f.settings.get()));
  app.patch('/api/settings', wrap((req) => { const body = settingsPatch.parse(req.body); const s = f.settings.patch(body as never); f.audit.log('user', 'settings.update', null, req.body); if (body.permissions) f.security.record('policy_changed', 'info', { scope: 'workspace', permissions: body.permissions }); return s; }));
  app.get('/api/tools', wrap(() => f.registry.list()));
  app.get('/api/tool-executions', wrap((req) => f.executor.list({ agentId: q(req, 'agentId'), workflowId: q(req, 'workflowId'), taskId: q(req, 'taskId'), limit: 200 })));
  app.get('/api/gateway/status', wrap(() => ({ providers: f.gateway.status(), counters: f.gateway.counters })));
  app.post('/api/gateway/providers/:id/reset', wrap((req) => { f.gateway.resetBreaker(String(req.params.id)); return { ok: true }; }));
  // Routing, cache and spend.
  app.get('/api/gateway/routes', wrap(() => ({ routes: Object.fromEntries(f.gateway.routes), cache: f.gateway.cacheStats() })));
  app.delete('/api/gateway/cache', wrap(() => ({ removed: f.gateway.clearCache() })));
  app.get('/api/spend', wrap(() => f.spend.summary()));
  // Local models: find a running Ollama and list what it has pulled (nothing leaves the machine).
  app.get('/api/providers/ollama/detect', wrap(async () => {
    const base = (process.env.OLLAMA_HOST ? (process.env.OLLAMA_HOST.startsWith('http') ? process.env.OLLAMA_HOST : `http://${process.env.OLLAMA_HOST}`) : 'http://127.0.0.1:11434').replace(/\/+$/, '');
    try {
      const r = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(1500) }); if (!r.ok) return { running: false, baseUrl: `${base}/v1`, models: [], note: `Ollama answered ${r.status}` };
      const j = await r.json() as { models?: { name: string; size?: number }[] };
      return { running: true, baseUrl: `${base}/v1`, models: (j.models ?? []).map((m) => ({ name: m.name, sizeGb: m.size ? +(m.size / 1e9).toFixed(1) : null })), note: 'Add it as an "Ollama (local)" provider, then choose "Auto" for cheap jobs to use it for free.' };
    } catch { return { running: false, baseUrl: `${base}/v1`, models: [], note: 'Ollama is not running on this machine. Install it from ollama.com, run `ollama pull llama3.1`, then check again.' }; }
  }));
  app.get('/api/gateway/calls', wrap((req) => f.db.prepare(`SELECT u.request_id requestId, u.ts, u.agent_id agentId, p.name provider, u.model, u.purpose, u.attempt, u.status, u.error_kind errorKind, u.latency_ms latencyMs, u.input_tokens inputTokens, u.output_tokens outputTokens, u.tokens_reported tokensReported, u.est_cost_usd costUsd FROM usage_records u LEFT JOIN model_providers p ON p.id=u.provider_id ORDER BY u.ts DESC LIMIT ?`).all(int(q(req, 'limit'), 100, 1, 500))));
  app.get('/api/usage', wrap((req) => f.usage.summary({ workflowId: q(req, 'workflowId'), agentId: q(req, 'agentId') })));
  app.get('/api/analytics', wrap(() => f.usage.analytics()));
  app.get('/api/recovery', wrap((req) => f.recovery.list({ workflowId: q(req, 'workflowId'), agentId: q(req, 'agentId'), limit: 200 })));
  app.get('/api/audit', wrap(() => f.audit.list(300)));
  app.get('/api/workspace/files', wrap((req) => f.workspace.list(q(req, 'path') ?? '.')));
  app.post('/api/data/backup', wrap(async () => ({ file: path.basename(await f.backup()) })));
  app.get('/api/data/backups', wrap(() => { const d = path.join(f.cfg.dataDir, 'backups'); return fs.existsSync(d) ? fs.readdirSync(d).filter((x) => x.endsWith('.db')).sort().reverse().map((n) => ({ name: n, bytes: fs.statSync(path.join(d, n)).size })) : []; }));
  app.post('/api/data/prune-events', wrap((req) => { const days = int(req.body?.days, 30, 1, 3650); const r = f.db.prepare('DELETE FROM execution_events WHERE ts < ?').run(new Date(Date.now() - days * 86400_000).toISOString()); f.audit.log('user', 'events.prune', null, { days, removed: r.changes }); return { removed: r.changes }; }));

  /* ── your data, health and diagnostics ── */
  // Everything this space holds, as a .tar.gz: a fresh verified copy of the database plus uploaded and produced media.
  // Saved API keys stay encrypted in the database and the master key is never included, so keys in an export are unreadable.
  app.get('/api/data/export', async (_req, res) => {
    // One export at a time per space, and a size ceiling, so a very large library can't tie up the server.
    if (exporting.has(f.cfg.dataDir)) return res.status(429).json({ error: { kind: 'rate_limited', message: 'An export is already being prepared. Wait for it to finish, then try again.' } });
    const maxMb = Math.max(50, Number(process.env.OVELLE_EXPORT_MAX_MB) || 4096); const size = dirBytes(f.cfg.dataDir);
    if (size > maxMb * 1048576) return res.status(413).json({ error: { kind: 'limit', message: `Your data is ${Math.round(size / 1048576)} MB, over the ${maxMb} MB export limit. Delete old media or backups first, or ask the server owner for a full copy.` } });
    exporting.add(f.cfg.dataDir);
    try {
      const file = await f.backup();
      res.setHeader('content-type', 'application/gzip');
      res.setHeader('content-disposition', `attachment; filename="ovelle-export-${new Date().toISOString().slice(0, 10)}.tar.gz"`);
      const tar = spawn('tar', ['-czf', '-', '-C', f.cfg.dataDir, ...exportEntries(f.cfg.dataDir, file)], { stdio: ['ignore', 'pipe', 'ignore'] });
      tar.stdout.pipe(res);
      tar.on('error', () => { if (!res.headersSent) res.status(500).json({ error: { kind: 'server', message: 'Export needs the tar program on the server' } }); else res.end(); });
      tar.on('close', () => { exporting.delete(f.cfg.dataDir); try { fs.rmSync(file, { force: true }); } catch { /* ignore */ } });
      res.on('close', () => { if (tar.exitCode === null) tar.kill(); });
    } catch (e) { exporting.delete(f.cfg.dataDir); if (!res.headersSent) res.status(500).json({ error: { kind: 'server', message: (e as Error).message } }); }
  });
  app.get('/api/env/health', wrap(() => f.intel.keyHealth));
  app.post('/api/env/health', wrap(() => f.intel.checkKeys()));
  app.get('/api/spend/bills', wrap((req) => ({ rows: bills(f.db, int(req.query.months, 6, 1, 24)) })));
  app.post('/api/spend/bills', wrap((req) => addBill(f.db, req.body ?? {})));
  app.post('/api/spend/bills/import', wrap(async (req) => {
    const month = String(req.body?.month ?? new Date().toISOString().slice(0, 7)); const key = f.env.value('OPENAI_ADMIN_KEY');
    if (!key) throw new OvelleError('missing_input', 'Add an OpenAI admin key (OPENAI_ADMIN_KEY) under Connections to import the real bill.');
    const usd = await openAiMonthCost(key, month); addBill(f.db, { month, provider: 'openai', actualUsd: usd, note: 'Imported from OpenAI Costs API' }); return { month, provider: 'openai', actualUsd: usd };
  }));
  app.delete('/api/spend/bills/:id', wrap((req) => { removeBill(f.db, param(req, 'id')); return { ok: true }; }));
  // A support bundle with no keys, no content and no personal details: versions, health, key verdicts and recent failures.
  app.get('/api/diagnostics', wrap(() => ({
    generatedAt: new Date().toISOString(), version: VERSION, node: process.version, platform: process.platform, uptimeSec: Math.round(process.uptime()),
    health: f.health(), killed: f.security.isKilled(),
    providers: f.providers.list().map((p) => ({ kind: (p as { kind?: string }).kind, name: (p as { name?: string }).name })),
    envKeysSet: f.env.list().filter((e) => e.source !== 'none').map((e) => e.name),
    keyHealth: f.intel.keyHealth, ffmpeg: !!f.intel.media.ffmpeg, disk: diskStatus(f.cfg.dataDir),
    failures: recentFailures(f.db),
  })));

  registerHarnessRoutes(app, f);
  registerEnvRoutes(app, f);
  registerBrandRoutes(app, f);
  registerIntelRoutes(app, f);
  registerStudioRoutes(app, f);
  registerXrayRoutes(app, f);

  /* ── static web app ── */
  if (f.cfg.webDist) {
    app.use(express.static(f.cfg.webDist));
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(f.cfg.webDist!, 'index.html')));
  }

  app.use('/api', (_req, res) => { res.status(404).json({ error: { kind: 'missing_input', message: 'Not found' } }); });
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    // body-parser's own refusals are the caller's mistake, not a crash: say what was wrong, with a 4xx
    const bp = err as { type?: string; status?: number };
    if (bp?.type === 'entity.parse.failed') return void res.status(400).json({ error: { kind: 'bad_request', message: 'The request body is not valid JSON.' } });
    if (bp?.type === 'entity.too.large') return void res.status(413).json({ error: { kind: 'limit', message: 'The request body is too large.' } });
    if (typeof bp?.status === 'number' && bp.status >= 400 && bp.status < 500 && typeof bp.type === 'string') return void res.status(bp.status).json({ error: { kind: 'bad_request', message: 'The request body could not be read.' } });
    if (err instanceof ZodError) return void res.status(400).json({ error: { kind: 'bad_request', message: err.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '), issues: err.issues } });
    const fe = classifyUnknown(err);
    const status = fe.kind === 'agent_crash' ? 500 : STATUS_BY_KIND[fe.kind] ?? (fe.kind === 'rate_limit' ? 429 : 502);
    if (status >= 500) console.error('[api] error:', redact(String((err as Error)?.stack ?? err)));
    res.status(status).json({ error: { kind: fe.kind, message: redact(fe.message) } });
  });
  return app;
}
export type { AgentStatus };
