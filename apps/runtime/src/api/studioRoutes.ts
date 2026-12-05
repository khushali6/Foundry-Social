import type { Express, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import type { Foundry } from '../core.js';
import { FoundryError } from '../errors.js';
import { FORMAT_PRESETS } from '../media/generation.js';

const wrap = (fn: (req: Request, res: Response) => unknown) => async (req: Request, res: Response, next: NextFunction) => { try { const out = await fn(req, res); if (out !== undefined && !res.headersSent) res.json(out); } catch (e) { next(e); } };
const P = (req: Request, k: string) => String(req.params[k]);

/** Creative studio API: projects (brief → approval → production → report), media providers and format presets. */
export function registerStudioRoutes(app: Express, f: Foundry) {
  const S = () => f.intel.studio;
  const brand = (req: Request) => { const id = P(req, 'b'); f.brands.require(id); return id; };
  app.get('/api/studio/presets', wrap(() => FORMAT_PRESETS));
  app.get('/api/studio/media-providers', wrap(() => f.intel.generator.providers()));
  app.get('/api/studio/:b/projects', wrap((req) => S().list(brand(req))));
  app.post('/api/studio/:b/projects', wrap((req) => {
    try { return S().create(brand(req), req.body); }
    catch (e) { if (e instanceof z.ZodError) throw new FoundryError('bad_request', e.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ')); throw e; }
  }));
  app.get('/api/studio/:b/projects/:id', wrap((req) => S().get(brand(req), P(req, 'id'))));
  app.get('/api/studio/:b/projects/:id/plan', wrap((req) => { const p = S().get(brand(req), P(req, 'id')); return S().productionPlan(p.request).map((x) => ({ kind: x.kind, slot: x.slot, provider: x.adapter ? { id: x.adapter.id, label: x.adapter.label, estCostUsd: x.adapter.estCostUsd } : null, missing: x.missing, reason: x.reason })); }));
  app.post('/api/studio/:b/projects/:id/cancel', wrap((req) => S().cancel(brand(req), P(req, 'id'))));
  app.post('/api/studio/:b/projects/:id/decision', wrap((req) => {
    const b = z.object({ decision: z.enum(['approve', 'reject', 'request_changes']), comment: z.string().max(2000).optional(), conceptId: z.string().max(64).optional() }).safeParse(req.body);
    if (!b.success) throw new FoundryError('bad_request', 'decision must be approve, reject or request_changes');
    return S().decide(brand(req), P(req, 'id'), b.data.decision, b.data.comment, b.data.conceptId);
  }));
  app.get('/api/studio/:b/diversity', wrap((req) => S().diversity(brand(req))));
  app.get('/api/studio/:b/assets/:id/file', (req, res, next) => {
    try { const a = S().assetFile(brand(req), P(req, 'id')); res.setHeader('content-type', a.mime); res.setHeader('cache-control', 'private, max-age=600'); res.setHeader('x-content-type-options', 'nosniff'); res.sendFile(a.path, { dotfiles: 'allow' }, (e) => { if (e && !res.headersSent) next(e); }); }
    catch (e) { next(e); }
  });
}
