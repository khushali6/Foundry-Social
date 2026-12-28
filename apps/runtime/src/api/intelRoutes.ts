import express, { type Express, type Request, type Response, type NextFunction } from 'express';
import { int } from '../util/int.js';
import fs from 'node:fs';
import { z } from 'zod';
import type { Ovelle } from '../core.js';
import { OvelleError } from '../errors.js';
import { toCsv } from '../intel/text.js';
import { STAGES } from '../intel/research.js';

const wrap = (fn: (req: Request, res: Response) => unknown | Promise<unknown>) => async (req: Request, res: Response, next: NextFunction) => { try { const out = await fn(req, res); if (out !== undefined && !res.headersSent) res.json(out); } catch (e) { next(e); } };
const P = (req: Request, k: string) => String(req.params[k]);
const Q = (req: Request, k: string) => { const v = req.query[k]; return typeof v === 'string' && v !== '' ? v : undefined; };
const parse = <T extends z.ZodTypeAny>(s: T, v: unknown): z.infer<T> => { const r = s.safeParse(v); if (!r.success) throw new OvelleError('bad_request', r.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ')); return r.data; };
const sendCsv = (res: Response, name: string, csv: string) => { res.setHeader('content-type', 'text/csv; charset=utf-8'); res.setHeader('content-disposition', `attachment; filename="${name.replace(/[^\w.-]/g, '_')}"`); res.send(csv); };

/** Simple fixed-window limiter for expensive endpoints (per client IP). The app is local-first; this protects against runaway loops/scripts. */
function limiter(max: number, windowMs: number) {
  const hits = new Map<string, { n: number; t: number }>();
  return (req: Request, res: Response, next: NextFunction) => {
    const k = `${req.ip}:${req.path.split('/').slice(0, 5).join('/')}`; const now = Date.now(); const h = hits.get(k);
    if (!h || now - h.t > windowMs) { hits.set(k, { n: 1, t: now }); return next(); }
    if (++h.n > max) { res.setHeader('retry-after', String(Math.ceil((windowMs - (now - h.t)) / 1000))); return res.status(429).json({ error: { kind: 'rate_limit', message: 'Too many requests — slow down' } }); }
    next();
  };
}

const weights = z.object({ brandFit: z.number().min(0).max(100), audienceResonance: z.number().min(0).max(100), evidenceStrength: z.number().min(0).max(100), culturalRelevance: z.number().min(0).max(100), distinctiveness: z.number().min(0).max(100), feasibility: z.number().min(0).max(100), brandSafety: z.number().min(0).max(100) });
const settingsBody = z.object({ firecrawlMonthlyCredits: z.number().int().min(0).max(1_000_000), zernioMonthlyRequests: z.number().int().min(0).max(10_000_000), webFetchesPerRun: z.number().int().min(1).max(500), searchQueriesPerRun: z.number().int().min(0).max(100),
  maxPostsPerSync: z.number().int().min(1).max(5000), maxCommentsPerPost: z.number().int().min(0).max(1000), allowCloudModelsForPrivateContent: z.boolean(), transcription: z.enum(['auto', 'off']), weights }).partial();
const platform = z.enum(['instagram', 'tiktok', 'youtube', 'twitter', 'facebook', 'linkedin', 'threads', 'pinterest']);
const format = z.enum(['image', 'carousel', 'short_video', 'video', 'meme', 'ugc', 'story', 'text', 'live']);

export function registerIntelRoutes(app: Express, f: Ovelle) {
  const I = f.intel;
  const brand = (req: Request) => { const id = P(req, 'b'); f.brands.require(id); return id; };
  const heavy = limiter(30, 60_000);

  app.get('/api/intel/capabilities', wrap(() => ({ ...I.media.capabilities(), firecrawl: I.web.firecrawlConfigured(), zernio: I.zernio.configured(), model: I.hasModel(), stages: STAGES })));
  app.get('/api/intel/overview', wrap(() => I.overview()));
  app.get('/api/intel/settings', wrap(() => I.budget.settings()));
  app.patch('/api/intel/settings', wrap((req) => I.budget.patch(parse(settingsBody, req.body) as never)));
  app.get('/api/intel/usage', wrap(() => I.budget.summary()));
  app.get('/api/intel/jobs', wrap((req) => I.jobs.list({ brandId: Q(req, 'brandId'), status: Q(req, 'status'), kind: Q(req, 'kind'), limit: 200 })));
  app.post('/api/intel/jobs/:id/cancel', wrap((req) => I.jobs.cancel(P(req, 'id'))));
  app.post('/api/intel/jobs/:id/retry', wrap((req) => I.jobs.retry(P(req, 'id'))));
  app.get('/api/intel/zernio/accounts', heavy, wrap(() => I.social.connectedAccounts()));

  app.get('/api/intel/:b/status', wrap((req) => I.status(brand(req))));

  // research
  app.get('/api/intel/:b/research/runs', wrap((req) => I.research.list(brand(req))));
  const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'use YYYY-MM-DD');
  app.post('/api/intel/:b/research/runs', heavy, wrap((req, res) => {
    const b = parse(z.object({ objective: z.string().max(2000).optional(), stages: z.array(z.string()).max(20).optional(), geography: z.string().max(120).nullish(), dateFrom: day.nullish(), dateTo: day.nullish(), platforms: z.array(platform).max(8).optional(),
      competitors: z.array(z.string().max(160)).max(20).optional(), depth: z.enum(['quick', 'standard', 'deep']).optional(), sources: z.object({ web: z.boolean(), search: z.boolean(), social: z.boolean() }).partial().optional() }), req.body ?? {});
    res.status(201); return I.research.start(brand(req), b);
  }));
  app.get('/api/intel/:b/research/runs/:id', wrap((req) => I.research.get(P(req, 'id'), brand(req))));
  app.post('/api/intel/:b/research/runs/:id/pause', wrap((req) => I.research.pause(P(req, 'id'), brand(req))));
  app.post('/api/intel/:b/research/runs/:id/resume', wrap((req) => I.research.resume(P(req, 'id'), brand(req))));
  app.post('/api/intel/:b/research/runs/:id/cancel', wrap((req) => I.research.cancel(P(req, 'id'), brand(req))));
  app.post('/api/intel/:b/research/runs/:id/stages/:key/rerun', wrap((req) => I.research.rerunStage(P(req, 'id'), brand(req), P(req, 'key'))));

  // sources, facts, evidence
  app.get('/api/intel/:b/sources', wrap((req) => I.evidence.sources(brand(req), { runId: Q(req, 'runId'), kind: Q(req, 'kind') })));
  app.get('/api/intel/:b/sources/:id', wrap((req) => { const s = I.evidence.sourceText(brand(req), P(req, 'id')); return { ...s.source, text: s.text.slice(0, 120_000), truncated: s.text.length > 120_000, facts: I.evidence.facts(s.source.brandId, { limit: 2000 }).filter((x) => x.evidence.some((e) => e.sourceId === s.source.id)) }; }));
  app.get('/api/intel/:b/facts', wrap((req) => I.evidence.facts(brand(req), { status: Q(req, 'status'), stage: Q(req, 'stage'), claimType: Q(req, 'claimType'), q: Q(req, 'q'), subject: Q(req, 'subject'), runId: Q(req, 'runId'), limit: Math.min(2000, Number(Q(req, 'limit') ?? 500)) })));
  app.post('/api/intel/:b/facts/:id/reject', wrap((req) => { const b = brand(req); const { reason } = parse(z.object({ reason: z.string().min(1).max(500) }), req.body); return I.evidence.reject(b, P(req, 'id'), reason, (fid, r) => I.graph.onFactRejected(b, fid, r)); }));

  // knowledge graph
  app.get('/api/intel/:b/graph', wrap((req) => I.graph.graph(brand(req), { types: Q(req, 'types')?.split(','), minConfidence: Number(Q(req, 'minConfidence') ?? 0), includeInactive: Q(req, 'includeInactive') === '1' })));
  app.post('/api/intel/:b/graph/sync', wrap((req) => { const b = brand(req); const r = I.graph.syncProfile(I.brands.require(b)); return { ...r, stats: I.graph.stats(b) }; }));
  app.get('/api/intel/:b/graph/gaps', wrap((req) => I.graph.gaps(brand(req))));
  app.get('/api/intel/:b/graph/search', wrap((req) => I.graph.search(brand(req), Q(req, 'q') ?? '')));
  app.get('/api/intel/:b/graph/path', wrap((req) => I.graph.path(brand(req), Q(req, 'from') ?? '', Q(req, 'to') ?? '') ?? { nodes: [], edges: [] }));
  app.get('/api/intel/:b/graph/nodes/:id', wrap((req) => { const b = brand(req); const n = I.graph.nodeOf(b, P(req, 'id')); if (!n) throw new OvelleError('missing_input', 'Node not found'); return { node: n, ...I.graph.neighbors(b, n.id, Number(Q(req, 'depth') ?? 1)), history: I.graph.history(n.id) }; }));
  app.get('/api/intel/:b/graph/edges/:id', wrap((req) => { const b = brand(req); const e = I.graph.edgeOf(b, P(req, 'id')); if (!e) throw new OvelleError('missing_input', 'Edge not found'); return { edge: e, facts: e.evidence.map((id) => I.evidence.fact(id)).filter((x) => x && x.brandId === b), history: I.graph.history(e.id) }; }));
  app.patch('/api/intel/:b/graph/edges/:id', wrap((req) => { const b = parse(z.object({ status: z.enum(['active', 'rejected', 'corrected']).optional(), confidence: z.number().min(0).max(1).optional(), relation: z.string().min(1).max(60).optional(), note: z.string().max(500).optional(), reason: z.string().min(1).max(500) }), req.body); const { reason, ...patch } = b; return I.graph.correct(brand(req), P(req, 'id'), patch, reason); }));
  app.get('/api/intel/:b/graph/export', wrap((req, res) => {
    const b = brand(req); const g = I.graph.graph(b, { includeInactive: true });
    if (Q(req, 'format') === 'csv') { const label = new Map(g.nodes.map((n) => [n.id, n.label])); return sendCsv(res, 'knowledge-graph-edges.csv', toCsv(g.edges.map((e) => ({ source: label.get(e.src), relation: e.relation, target: label.get(e.dst), confidence: e.confidence, method: e.method, status: e.status, evidence_fact_ids: e.evidence.join(' ') })))); }
    res.setHeader('content-disposition', 'attachment; filename="knowledge-graph.json"'); return g;
  }));

  // competitors
  app.get('/api/intel/:b/competitors/compare', wrap((req) => I.compare(brand(req), (Q(req, 'ids') ?? '').split(',').filter(Boolean))));
  app.get('/api/intel/:b/competitors', wrap((req) => I.competitors.list(brand(req))));
  app.post('/api/intel/:b/competitors', wrap((req, res) => { const b = parse(z.object({ name: z.string().min(1).max(120), domain: z.string().max(200).nullish() }), req.body); res.status(201); return I.competitors.upsert(brand(req), { ...b, status: 'confirmed', source: 'user', rationale: 'Added by you' }); }));
  app.patch('/api/intel/:b/competitors/:id', wrap((req) => { const b = parse(z.object({ status: z.enum(['confirmed', 'rejected']), domain: z.string().max(200).nullish() }), req.body); return I.competitors.decide(brand(req), P(req, 'id'), b.status, b.domain); }));
  app.delete('/api/intel/:b/competitors/:id', wrap((req) => { I.competitors.remove(brand(req), P(req, 'id')); return { ok: true }; }));

  // social accounts + content library
  app.get('/api/intel/:b/social/accounts', wrap((req) => I.social.accounts(brand(req))));
  app.post('/api/intel/:b/social/accounts', wrap((req, res) => { const b = parse(z.object({ platform, handle: z.string().min(1).max(60), url: z.string().url().max(300).optional() }), req.body); res.status(201); return I.social.addDiscovered(brand(req), { platform: b.platform, handle: b.handle.replace(/^@/, ''), url: b.url ?? '' }, 'manual'); }));
  app.post('/api/intel/:b/social/link', heavy, wrap((req) => I.social.link(brand(req), parse(z.object({ zernioAccountId: z.string().min(1).max(64) }), req.body).zernioAccountId)));
  app.post('/api/intel/:b/social/accounts/:id/unlink', wrap((req) => I.social.unlink(brand(req), P(req, 'id'))));
  app.delete('/api/intel/:b/social/accounts/:id', wrap((req) => { I.social.remove(brand(req), P(req, 'id')); return { ok: true }; }));
  app.post('/api/intel/:b/social/sync', heavy, wrap((req) => I.social.enqueueSync(brand(req), parse(z.object({ accountId: z.string().max(64).optional() }), req.body ?? {}).accountId)));
  app.get('/api/intel/:b/content', wrap((req) => I.social.library(brand(req), { platform: Q(req, 'platform'), kind: Q(req, 'kind'), accountId: Q(req, 'accountId'), q: Q(req, 'q'), from: Q(req, 'from'), to: Q(req, 'to'), perf: Q(req, 'perf'), campaignId: Q(req, 'campaignId'), sort: Q(req, 'sort'), order: Q(req, 'order'), page: Number(Q(req, 'page') ?? 1), pageSize: Number(Q(req, 'pageSize') ?? 24) })));
  app.get('/api/intel/:b/content/:id', wrap((req) => { const b = brand(req); const it = I.social.item(b, P(req, 'id')); return { item: it, comments: I.comments.forItem(b, it.id), timeline: I.perf.timeline(b, it.id), analysis: it.analysisId ? I.media.analysis(b, it.analysisId) : null }; }));
  app.post('/api/intel/:b/content/import', express.text({ type: ['text/csv', 'text/plain'], limit: '10mb' }), wrap((req) => I.social.importCsv(brand(req), typeof req.body === 'string' ? req.body : parse(z.object({ csv: z.string().max(10_000_000) }), req.body).csv)));
  app.post('/api/intel/:b/comments/import', wrap((req) => { const b = brand(req); const body = parse(z.object({ contentItemId: z.string().max(64).nullish(), comments: z.array(z.string().max(5000)).min(1).max(20_000) }), req.body); if (body.contentItemId) I.social.item(b, body.contentItemId); const r = I.comments.ingest(b, body.contentItemId ?? null, body.comments.map((text) => ({ text }))); I.comments.recomputeThemes(b); return r; }));
  app.get('/api/intel/:b/comments/summary', wrap((req) => I.comments.summary(brand(req))));
  app.post('/api/intel/:b/comments/recompute', wrap((req) => I.comments.recomputeThemes(brand(req))));
  app.get('/api/intel/:b/audience', wrap((req) => I.audience.list(brand(req))));
  app.post('/api/intel/:b/audience/rebuild', wrap((req) => I.audience.rebuild(f.brands.require(brand(req)))));

  // media
  app.get('/api/intel/:b/media', wrap((req) => I.media.assets(brand(req))));
  app.post('/api/intel/:b/media', heavy, express.raw({ type: () => true, limit: '500mb' }), wrap((req, res) => {
    const b = brand(req); if (!Buffer.isBuffer(req.body) || !req.body.length) throw new OvelleError('bad_request', 'Send the file as the request body');
    const r = I.media.upload(b, { filename: decodeURIComponent(String(req.headers['x-filename'] ?? 'upload')), mime: String(req.headers['content-type'] ?? ''), data: req.body, contentItemId: (req.headers['x-content-item'] as string) || null, consentCloud: req.headers['x-consent-cloud'] === '1', rightsConfirmed: req.headers['x-rights-confirmed'] === '1', tags: String(req.headers['x-tags'] ?? '').split(',').map((t) => decodeURIComponent(t).trim()).filter(Boolean).slice(0, 12) });
    res.status(201); return r;
  }));
  app.delete('/api/intel/:b/media/:id', wrap((req) => { I.media.remove(brand(req), P(req, 'id')); return { ok: true }; }));
  // The owner confirms they hold the rights (needed before an upload is used in production or as music) and tags it for matching.
  app.patch('/api/intel/:b/media/:id', wrap((req) => { const b = z.object({ rightsConfirmed: z.boolean().optional(), tags: z.array(z.string().max(40)).max(12).optional() }).safeParse(req.body ?? {}); if (!b.success) throw new OvelleError('bad_request', 'Invalid media update'); return I.media.setRights(brand(req), P(req, 'id'), b.data); }));
  // Comment mining, semantic search and scheduled watches.
  app.get('/api/intel/:b/comments/mined', wrap((req) => I.comments.mine(brand(req))));
  app.get('/api/intel/:b/search', wrap((req) => I.semantic.search(brand(req), String(req.query.q ?? '').slice(0, 400), { k: int(req.query.k, 12, 1, 50), kinds: req.query.kinds ? String(req.query.kinds).split(',') as never : undefined })));
  app.post('/api/intel/:b/search/reindex', wrap((req) => I.semantic.reindex(brand(req))));
  app.get('/api/intel/:b/watches', wrap((req) => I.watches.list(brand(req))));
  app.put('/api/intel/:b/watches/:kind', wrap((req) => { const b = z.object({ everyHours: z.number().int().optional(), enabled: z.boolean().optional() }).safeParse(req.body ?? {}); if (!b.success) throw new OvelleError('bad_request', 'Invalid watch'); return I.watches.set(brand(req), P(req, 'kind'), b.data); }));
  app.delete('/api/intel/:b/watches/:id', wrap((req) => { I.watches.remove(brand(req), P(req, 'id')); return { ok: true }; }));
  app.post('/api/intel/:b/media/:id/analyze', wrap((req) => { const b = brand(req); I.media.asset(b, P(req, 'id')); return { analysisId: I.media.enqueue(b, P(req, 'id')) }; }));
  app.get('/api/intel/:b/media/analyses', wrap((req) => I.media.analyses(brand(req))));
  app.get('/api/intel/:b/media/analyses/:id', wrap((req) => I.media.analysis(brand(req), P(req, 'id'))));
  app.get('/api/intel/:b/media/:id/file', (req, res, next) => { try { const a = I.media.asset(brand(req), P(req, 'id')); res.setHeader('content-type', a.mime); res.setHeader('cache-control', 'private, max-age=600'); res.setHeader('content-disposition', 'inline'); res.sendFile(a.path, { dotfiles: 'allow' }, (e) => { if (e && !res.headersSent) next(e); }); } catch (e) { next(e); } });
  app.get('/api/intel/:b/media/analyses/:id/full', wrap((req) => {
    const b = brand(req); const an = I.media.analysis(b, P(req, 'id')); const asset = I.media.asset(b, an.mediaAssetId); const { path: _p, ...pub } = asset;
    const row = f.db.prepare('SELECT id FROM content_items WHERE brand_id=? AND media_asset_id=?').get(b, asset.id) as { id: string } | undefined; const item = row ? I.social.item(b, row.id) : null;
    return { analysis: an, asset: pub, item, comments: item ? I.comments.forItem(b, item.id) : [], timeline: item ? I.perf.timeline(b, item.id) : [] };
  }));
  app.get('/api/intel/:b/media/analyses/:id/keyframes/:n', (req, res, next) => { try { const p = I.media.keyframePath(brand(req), P(req, 'id'), Number(P(req, 'n'))); if (!fs.existsSync(p)) throw new OvelleError('missing_input', 'Keyframe missing'); res.setHeader('content-type', 'image/jpeg'); res.setHeader('cache-control', 'private, max-age=3600'); fs.createReadStream(p).pipe(res); } catch (e) { next(e); } });

  // campaigns
  app.get('/api/intel/:b/campaigns', wrap((req) => I.campaigns.list(brand(req))));
  app.post('/api/intel/:b/campaigns', wrap((req, res) => { const b = parse(z.object({ name: z.string().min(1).max(120), objective: z.string().min(3).max(2000), brief: z.object({ platforms: z.array(platform).max(8).optional(), audience: z.string().max(1000).optional(), timing: z.string().max(200).optional(), budget: z.string().max(200).optional(), notes: z.string().max(2000).optional() }).optional() }), req.body); res.status(201); return I.campaigns.create(brand(req), b); }));
  app.get('/api/intel/:b/campaigns/:id', wrap((req) => I.campaigns.get(brand(req), P(req, 'id'))));
  app.delete('/api/intel/:b/campaigns/:id', wrap((req) => { I.campaigns.remove(brand(req), P(req, 'id')); return { ok: true }; }));
  app.put('/api/intel/:b/campaigns/:id/weights', wrap((req) => I.campaigns.setWeights(brand(req), P(req, 'id'), parse(weights, req.body))));
  app.post('/api/intel/:b/campaigns/:id/generate', heavy, wrap((req) => I.campaigns.generate(brand(req), P(req, 'id'))));
  app.post('/api/intel/:b/campaigns/:id/concepts', wrap((req, res) => { const b = parse(z.object({ title: z.string().min(2).max(160), idea: z.string().min(5).max(3000), hook: z.string().max(300).nullish(), format, platforms: z.array(platform).min(1).max(8), rationale: z.string().max(2000).nullish(), factIds: z.array(z.string()).max(20).optional() }), req.body); const bid = brand(req); res.status(201); return I.campaigns.addConcept(bid, P(req, 'id'), { ...b, evidence: (b.factIds ?? []).map((id) => I.evidence.fact(id)).filter((x) => x && x.brandId === bid).map((x) => ({ kind: 'fact', id: x!.id, label: x!.statement.slice(0, 140) })), author: 'user', method: 'user' }); }));
  app.post('/api/intel/:b/concepts/:id/decision', wrap((req) => I.campaigns.decide(brand(req), P(req, 'id'), parse(z.object({ status: z.enum(['approved', 'rejected']) }), req.body).status)));
  app.post('/api/intel/:b/concepts/:id/produce', heavy, wrap((req) => I.production.produce(brand(req), P(req, 'id'))));

  // production + publishing
  app.get('/api/intel/:b/drafts', wrap((req) => I.production.list(brand(req), { campaignId: Q(req, 'campaignId'), status: Q(req, 'status') })));
  app.patch('/api/intel/:b/drafts/:id', wrap((req) => I.production.update(brand(req), P(req, 'id'), parse(z.object({ caption: z.string().max(70_000), script: z.string().max(20_000).nullable(), shotList: z.array(z.string().max(500)).max(40), hashtags: z.array(z.string().max(100)).max(60), altText: z.string().max(1000).nullable(), mediaUrl: z.string().max(2000).nullable(), platform }).partial(), req.body))));
  app.get('/api/intel/:b/drafts/:id/revisions', wrap((req) => I.production.revisions(brand(req), P(req, 'id'))));
  app.post('/api/intel/:b/drafts/:id/restore', wrap((req) => I.production.restore(brand(req), P(req, 'id'), parse(z.object({ revisionId: z.string().max(64) }), req.body).revisionId)));
  app.post('/api/intel/:b/drafts/:id/review', wrap((req) => I.production.review(brand(req), P(req, 'id'))));
  app.delete('/api/intel/:b/drafts/:id', wrap((req) => { I.production.remove(brand(req), P(req, 'id')); return { ok: true }; }));
  app.get('/api/intel/:b/publishing', wrap((req) => I.publishing.list(brand(req), { from: Q(req, 'from'), to: Q(req, 'to') })));
  app.post('/api/intel/:b/publishing', wrap((req, res) => { res.status(201); return I.publishing.request(brand(req), parse(z.object({ draftId: z.string().max(64), accountId: z.string().max(64), scheduledFor: z.string().max(40) }), req.body)); }));
  app.post('/api/intel/:b/publishing/:id/cancel', wrap((req) => I.publishing.cancel(brand(req), P(req, 'id'))));

  // performance & learning
  const pf = (req: Request) => ({ from: Q(req, 'from'), to: Q(req, 'to'), platform: Q(req, 'platform'), campaignId: Q(req, 'campaignId') });
  app.get('/api/intel/:b/performance', wrap((req) => I.perf.summary(brand(req), pf(req))));
  app.get('/api/intel/:b/performance/series', wrap((req) => I.perf.series(brand(req), pf(req))));
  app.get('/api/intel/:b/performance/items/:id/timeline', wrap((req) => I.perf.timeline(brand(req), P(req, 'id'))));
  app.post('/api/intel/:b/performance/learn', wrap((req) => I.perf.learn(brand(req))));
  // growth loop: watch time, reference pacing, live trends, owner stories, hook tests, film-it-yourself
  app.get('/api/intel/:b/retention', wrap((req) => I.retention.summary(brand(req))));
  app.get('/api/intel/:b/patterns', wrap((req) => I.patterns.summary(brand(req))));
  app.get('/api/intel/:b/trend-feeds', wrap((req) => { const b = brand(req); return { sources: I.trends.sources(b), trends: I.trends.list(b) }; }));
  app.put('/api/intel/:b/trend-feeds', wrap((req) => I.trends.setSources(brand(req), parse(z.object({ geo: z.string().max(4).nullable().optional(), feeds: z.array(z.string().max(500)).max(10).optional(), everyHours: z.number().int().min(2).max(168).optional(), enabled: z.boolean().optional() }), req.body))));
  app.post('/api/intel/:b/trend-feeds/refresh', heavy, wrap((req) => { const b = brand(req); return I.jobs.enqueue({ kind: 'trends.refresh', brandId: b, payload: { brandId: b }, idempotencyKey: `trends:${b}:${Math.floor(Date.now() / 60_000)}`, maxAttempts: 1 }); }));
  app.post('/api/intel/:b/trend-feeds/paste', wrap((req) => { const v = parse(z.object({ text: z.string().min(2).max(20_000), kind: z.enum(['search', 'sound', 'hashtag', 'format', 'topic']), source: z.string().max(60).default('') }), req.body); return I.trends.paste(brand(req), v.text, v.kind, v.source); }));
  app.get('/api/intel/:b/stories', wrap((req) => { const b = brand(req); return { stories: I.stories.list(b), open: I.stories.open(b) }; }));
  app.post('/api/intel/:b/stories', wrap((req) => I.stories.save(brand(req), parse(z.object({ id: z.string().max(64).optional(), question: z.string().min(1).max(300), answer: z.string().min(1).max(2000) }), req.body))));
  app.delete('/api/intel/:b/stories/:id', wrap((req) => I.stories.remove(brand(req), P(req, 'id'))));
  app.get('/api/intel/:b/hook-tests', wrap((req) => I.hookTests.list(brand(req), Q(req, 'projectId'))));
  app.post('/api/intel/:b/hook-tests', heavy, wrap((req, res) => { const v = parse(z.object({ projectId: z.string().max(64), hooks: z.array(z.string().max(160)).max(4).optional() }), req.body); res.status(201); return I.hookTests.create(brand(req), v.projectId, { hooks: v.hooks }); }));
  app.get('/api/intel/:b/hook-tests/:id', wrap((req) => I.hookTests.get(brand(req), P(req, 'id'))));
  app.get('/api/intel/:b/hook-tests/:id/video/:key', (req, res, next) => { try { const file = I.hookTests.file(brand(req), P(req, 'id'), parse(z.enum(['A', 'B', 'C', 'D', 'E']), P(req, 'key'))); res.setHeader('content-type', 'video/mp4'); res.setHeader('cache-control', 'private, max-age=600'); res.setHeader('content-disposition', Q(req, 'download') ? `attachment; filename="hook-${P(req, 'key')}.mp4"` : 'inline'); res.sendFile(file, { dotfiles: 'allow' }, (e) => { if (e && !res.headersSent) next(e); }); } catch (e) { next(e); } });
  app.post('/api/intel/:b/hook-tests/:id/link', wrap((req) => { const v = parse(z.object({ key: z.enum(['A', 'B', 'C', 'D', 'E']), url: z.string().max(500) }), req.body); return I.hookTests.link(brand(req), P(req, 'id'), v.key, v.url); }));
  app.post('/api/intel/:b/hook-tests/:id/publish', wrap((req) => I.hookTests.publish(brand(req), P(req, 'id'), parse(z.object({ accountId: z.string().max(64), startAt: z.string().max(40), spacingHours: z.number().min(1).max(72), mediaUrls: z.record(z.string(), z.string().max(1000)) }), req.body))));
  app.post('/api/intel/:b/hook-tests/:id/evaluate', wrap((req) => I.hookTests.evaluate(brand(req), P(req, 'id'))));
  app.post('/api/intel/:b/hook-tests/:id/next', wrap((req) => I.hookTests.nextRound(brand(req), P(req, 'id'))));
  app.get('/api/intel/:b/shoot/:projectId', wrap((req) => I.shoot.list(brand(req), P(req, 'projectId'))));
  app.put('/api/intel/:b/shoot/:projectId/:shot', wrap((req) => I.shoot.setTake(brand(req), P(req, 'projectId'), int(P(req, 'shot'), 0, 1, 99), parse(z.object({ mediaAssetId: z.string().max(64) }), req.body).mediaAssetId)));
  app.delete('/api/intel/:b/shoot/:projectId/:shot', wrap((req) => I.shoot.removeTake(brand(req), P(req, 'projectId'), int(P(req, 'shot'), 0, 1, 99))));
  app.post('/api/intel/:b/shoot/:projectId/edit', heavy, wrap((req) => I.shoot.edit(brand(req), P(req, 'projectId'))));
  app.get('/api/intel/:b/learnings', wrap((req) => I.perf.learnings(brand(req))));
  app.post('/api/intel/:b/learnings/:id/propose', wrap((req) => I.perf.proposeGuideline(brand(req), P(req, 'id'))));
  app.get('/api/intel/:b/guidelines', wrap((req) => I.perf.guidelines(brand(req))));
  app.post('/api/intel/:b/guidelines', wrap((req) => I.perf.addGuideline(brand(req), parse(z.object({ text: z.string().min(3).max(1000) }), req.body).text)));
  app.delete('/api/intel/:b/guidelines/:id', wrap((req) => I.perf.removeGuideline(brand(req), P(req, 'id'))));

  // reports + exports
  app.get('/api/intel/:b/reports', wrap((req) => I.reports.list(brand(req))));
  app.post('/api/intel/:b/reports', wrap((req, res) => { const b = parse(z.object({ kind: z.enum(['brand', 'campaign', 'performance']), refId: z.string().max(64).optional() }), req.body); res.status(201); return I.reports.generate(brand(req), b.kind, b.refId); }));
  app.get('/api/intel/:b/reports/:id', wrap((req) => I.reports.get(brand(req), P(req, 'id'))));
  app.get('/api/intel/:b/reports/:id/html', (req, res, next) => { try { const html = I.reports.html(brand(req), P(req, 'id')); res.setHeader('content-type', 'text/html; charset=utf-8'); res.setHeader('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data:"); res.send(html); } catch (e) { next(e); } });
  app.delete('/api/intel/:b/reports/:id', wrap((req) => { I.reports.remove(brand(req), P(req, 'id')); return { ok: true }; }));
  app.get('/api/intel/:b/export/:what', (req, res, next) => { try { const what = parse(z.enum(['facts', 'sources', 'content', 'performance', 'audience']), P(req, 'what').replace(/\.csv$/, '')); sendCsv(res, `${what}.csv`, I.reports.csv(brand(req), what)); } catch (e) { next(e); } });
}
