import type { Express, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import type { Foundry } from '../core.js';
import { FoundryError } from '../errors.js';
import { xrayHtml, xraySvg } from '../intel/xrayExport.js';

const wrap = (fn: (req: Request, res: Response) => unknown) => async (req: Request, res: Response, next: NextFunction) => { try { const out = await fn(req, res); if (out !== undefined && !res.headersSent) res.json(out); } catch (e) { next(e); } };
const P = (req: Request, k: string) => String(req.params[k]);
const zod = <T>(fn: () => T) => { try { return fn(); } catch (e) { if (e instanceof z.ZodError) throw new FoundryError('bad_request', e.issues.map((i) => i.message).join('; ')); throw e; } };

/** Brand X-Ray (free, no keys) and the local, free AI setup (Ollama). */
export function registerXrayRoutes(app: Express, f: Foundry) {
  const X = () => f.intel.xray;
  const brand = (req: Request) => { const id = P(req, 'b'); f.brands.require(id); return id; };
  app.post('/api/xray', wrap((req) => { const x = zod(() => X().start(req.body)); f.brands.setActive(x.brandId); return x; }));
  app.post('/api/xray/demo', wrap(() => { const x = X().demo(); f.brands.setActive(x.brandId); return x; }));
  app.get('/api/xray/:b', wrap((req) => X().list(brand(req))));
  app.get('/api/xray/:b/latest', wrap((req) => X().latest(brand(req))));
  app.get('/api/xray/:b/:id', wrap((req) => X().get(brand(req), P(req, 'id'))));
  const report = (req: Request) => { const x = X().get(brand(req), P(req, 'id')); if (!x.report) throw new FoundryError('bad_request', 'This X-Ray is not finished yet'); return x.report; };
  const anon = (req: Request) => req.query.anonymous === '1' || req.query.anonymous === 'true';
  app.get('/api/xray/:b/:id/export.html', wrap((req, res) => {
    const r = report(req); const name = anon(req) ? 'brand' : r.brand.domain.replace(/[^\w.-]+/g, '-');
    res.setHeader('content-type', 'text/html; charset=utf-8'); res.setHeader('content-disposition', `attachment; filename="xray-${name}.html"`);
    res.setHeader('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data:"); res.send(xrayHtml(r, { anonymous: anon(req) }));
  }));
  app.get('/api/xray/:b/:id/card.svg', wrap((req, res) => { res.setHeader('content-type', 'image/svg+xml'); res.send(xraySvg(report(req), { anonymous: anon(req) })); }));

  app.get('/api/local-ai', wrap(() => f.localAi.status()));
  app.post('/api/local-ai/connect', wrap((req) => { const b = z.object({ model: z.string().min(1).max(120), makeDefault: z.boolean().optional() }).safeParse(req.body); if (!b.success) throw new FoundryError('bad_request', 'Say which model to use'); return f.localAi.connect(b.data.model, b.data.makeDefault); }));
  app.post('/api/local-ai/pull', wrap((req) => { const b = z.object({ model: z.string().min(1).max(120) }).safeParse(req.body); if (!b.success) throw new FoundryError('bad_request', 'Say which model to download'); return f.localAi.startPull(b.data.model); }));
}
