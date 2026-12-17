import type { Express, NextFunction, Request, Response } from 'express';
import { int } from '../util/int.js';
import { z } from 'zod';
import { evalCaseBody, evalRunBody, evalSuiteBody, harnessConfigSchema, skillContentSchema, parseHarnessConfig } from '@foundry/shared';
import type { Foundry } from '../core.js';
import { FoundryError } from '../errors.js';

const wrap = (fn: (req: Request, res: Response) => unknown | Promise<unknown>) => async (req: Request, res: Response, next: NextFunction) => { try { const out = await fn(req, res); if (out !== undefined && !res.headersSent) res.json(out); } catch (e) { next(e); } };
const p = (req: Request, k: string) => String(req.params[k]); const q = (req: Request, k: string) => (typeof req.query[k] === 'string' ? (req.query[k] as string) : undefined);

const profileBody = z.object({ name: z.string().min(2).max(60), description: z.string().max(400).default(''), config: harnessConfigSchema.optional() });
const versionBody = z.object({ config: harnessConfigSchema, note: z.string().max(200).optional() });
const skillBody = z.object({ name: z.string().min(2).max(60), description: z.string().max(400).default(''), content: skillContentSchema });
const caseUpdate = evalCaseBody.partial();
const killBody = z.object({ reason: z.string().max(300).optional() });

export function registerHarnessRoutes(app: Express, f: Foundry) {
  /* ── profiles, skills, versions ── */
  app.get('/api/harness/profiles', wrap(() => f.profiles.list()));
  app.post('/api/harness/profiles', wrap((req, res) => { const b = profileBody.parse(req.body); res.status(201); const d = f.profiles.create(b.name, b.description, b.config ?? {}); f.audit.log('owner', 'harness.profile_created', d.id); return d; }));
  app.put('/api/harness/profiles/:id', wrap((req) => { const b = versionBody.parse(req.body); return f.profiles.saveVersion(p(req, 'id'), b.config, b.note ?? 'Edited in Harness Lab'); }));
  app.delete('/api/harness/profiles/:id', wrap((req) => { f.profiles.remove(p(req, 'id')); return { ok: true }; }));
  app.get('/api/harness/versions', wrap((req) => { const kind = q(req, 'kind'); const ref = q(req, 'ref'); if (!kind || !ref || !['profile', 'skill', 'agent_instructions'].includes(kind)) throw new FoundryError('bad_request', 'kind and ref are required'); return f.versions.list(kind as never, ref); }));
  app.get('/api/harness/versions/diff', wrap((req) => f.versions.diff(q(req, 'a') ?? '', q(req, 'b') ?? '')));
  app.post('/api/harness/versions/:id/activate', wrap((req) => {
    const v = f.versions.require(p(req, 'id'));
    if (v.kind === 'agent_instructions') { const c = v.content as { role: string; title: string; personality: string; instructions: string }; f.agents.update(v.refId, { role: c.role, title: c.title, personality: c.personality, instructions: c.instructions }); }
    return f.versions.activate(v.id, 'owner', 'rollback');
  }));
  app.get('/api/harness/skills', wrap(() => f.skills.list()));
  app.post('/api/harness/skills', wrap((req, res) => { const b = skillBody.parse(req.body); res.status(201); return f.skills.create(b.name, b.description, b.content); }));
  app.put('/api/harness/skills/:id', wrap((req) => f.skills.saveVersion(p(req, 'id'), skillContentSchema.parse(req.body?.content), typeof req.body?.note === 'string' ? req.body.note : undefined)));
  app.put('/api/harness/skills/:id/agents', wrap((req) => { f.skills.setAgents(p(req, 'id'), z.array(z.string()).parse(req.body?.agentIds)); return f.skills.dto(p(req, 'id')); }));
  app.delete('/api/harness/skills/:id', wrap((req) => { f.skills.remove(p(req, 'id')); return { ok: true }; }));

  /* ── traces, sessions, replay ── */
  app.get('/api/traces', wrap((req) => f.traces.summaries(int(q(req, 'limit'), 60, 1, 200))));
  app.get('/api/traces/:id', wrap((req) => { const spans = f.traces.spans(p(req, 'id'), { slim: true }); if (!spans.length) throw new FoundryError('missing_input', 'Trace not found'); return { traceId: p(req, 'id'), spans, sessions: f.sessions.forTrace(p(req, 'id')) }; }));
  app.get('/api/spans/:id', wrap((req) => { const s = f.traces.get(p(req, 'id')); if (!s) throw new FoundryError('missing_input', 'Span not found'); return s; }));
  app.get('/api/sessions/:id', wrap((req) => { const s = f.sessions.get(p(req, 'id')); if (!s) throw new FoundryError('missing_input', 'Session not found'); return { session: s, contexts: f.sessions.contexts(s.id), grant: f.grants.get(s.id), profileVersion: s.profileVersionId ? f.versions.get(s.profileVersionId) : null, agentVersion: s.agentVersionId ? f.versions.get(s.agentVersionId) : null }; }));
  app.post('/api/sessions/:id/replay', wrap(async (req) => f.replay.replay(p(req, 'id'), z.object({ mode: z.enum(['recorded', 'live_model']), profileVersionId: z.string().nullable().optional(), modelConfigId: z.string().nullable().optional() }).parse(req.body))));
  app.get('/api/replays', wrap(() => f.replay.list()));

  /* ── policy & security ── */
  app.get('/api/policy/simulate', wrap((req) => { const a = f.agents.require(q(req, 'agentId') ?? ''); return f.policy.simulate(a, f.profiles.resolveFor(a).config, (q(req, 'mode') as never) ?? 'live'); }));
  app.get('/api/policy/matrix', wrap(() => f.agents.list().filter((a) => a.enabled).map((a) => ({ agentId: a.id, profileId: f.profiles.resolveFor(a).profileId, decisions: f.policy.simulate(a, f.profiles.resolveFor(a).config) }))));
  app.get('/api/security/status', wrap(() => f.security.status()));
  app.get('/api/security/events', wrap((req) => f.security.list(int(q(req, 'limit'), 200, 1, 500), { severity: q(req, 'severity'), kind: q(req, 'kind') })));
  app.get('/api/security/credential-use', wrap(() => f.proxy.uses(100)));
  app.post('/api/security/kill', wrap((req) => f.engine.killAll(killBody.parse(req.body ?? {}).reason ?? 'Owner engaged the kill switch')));
  app.post('/api/security/release', wrap(() => { f.engine.releaseKill(); return f.security.status(); }));

  /* ── evaluation lab ── */
  app.get('/api/evals/suites', wrap(() => f.evals.listSuites()));
  app.post('/api/evals/suites', wrap((req, res) => { const b = evalSuiteBody.parse(req.body); res.status(201); return f.evals.createSuite(b.name, b.description); }));
  app.patch('/api/evals/suites/:id', wrap((req) => f.evals.updateSuite(p(req, 'id'), evalSuiteBody.partial().parse(req.body))));
  app.delete('/api/evals/suites/:id', wrap((req) => { f.evals.deleteSuite(p(req, 'id')); return { ok: true }; }));
  app.post('/api/evals/suites/:id/cases', wrap((req, res) => { res.status(201); return f.evals.addCase(p(req, 'id'), evalCaseBody.parse(req.body) as never); }));
  app.patch('/api/evals/cases/:id', wrap((req) => f.evals.updateCase(p(req, 'id'), caseUpdate.parse(req.body) as never)));
  app.delete('/api/evals/cases/:id', wrap((req) => { f.evals.deleteCase(p(req, 'id')); return { ok: true }; }));
  app.get('/api/evals/runs', wrap((req) => f.evals.listRuns(q(req, 'suiteId'))));
  app.post('/api/evals/runs', wrap((req, res) => { const b = evalRunBody.parse(req.body); res.status(202); return f.evals.start(b.suiteId, { modelConfigId: b.modelConfigId, profileVersionId: b.profileVersionId, judgeModelConfigId: b.judgeModelConfigId, maxTokens: b.maxTokens, repeat: b.repeat, label: b.label }); }));
  app.get('/api/evals/runs/:id', wrap((req) => f.evals.getRun(p(req, 'id'))));
  app.post('/api/evals/runs/:id/cancel', wrap((req) => { f.evals.cancel(p(req, 'id')); return { ok: true }; }));
  app.get('/api/evals/compare', wrap((req) => f.evals.compare(q(req, 'a') ?? '', q(req, 'b') ?? '')));

  /* ── improvement loop ── */
  app.get('/api/improvement/clusters', wrap((req) => f.improvement.clusters({ sinceDays: q(req, 'sinceDays') ? Number(q(req, 'sinceDays')) : undefined })));
  app.get('/api/improvement/proposals', wrap(() => f.improvement.list()));
  app.get('/api/improvement/proposals/:id', wrap((req) => f.improvement.get(p(req, 'id'))));
  app.post('/api/improvement/proposals', wrap((req, res) => { const b = z.object({ clusterId: z.string(), minCount: z.number().int().min(1).max(50).optional() }).parse(req.body); res.status(201); return f.improvement.propose(b.clusterId, { minCount: b.minCount }); }));
  app.post('/api/improvement/proposals/:id/regression-suite', wrap((req) => f.improvement.generateRegressionSuite(p(req, 'id'))));
  app.post('/api/improvement/proposals/:id/evaluate', wrap(async (req, res) => { const b = z.object({ modelConfigId: z.string().nullable().optional(), guardSuiteIds: z.array(z.string()).optional(), judgeModelConfigId: z.string().nullable().optional() }).parse(req.body ?? {}); res.status(202); void f.improvement.evaluate(p(req, 'id'), b).catch(() => undefined); return f.improvement.get(p(req, 'id')); }));
  app.post('/api/improvement/proposals/:id/request-approval', wrap((req) => f.improvement.requestApproval(p(req, 'id'))));
  app.post('/api/improvement/proposals/:id/rollback', wrap((req) => f.improvement.rollback(p(req, 'id'))));

  /* ── tool metadata for the Harness Lab ── */
  app.get('/api/harness/config-defaults', wrap(() => parseHarnessConfig({})));
}
