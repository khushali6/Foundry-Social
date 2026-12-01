import type { Express, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { brandBody, brandPatch } from '@foundry/shared';
import type { Foundry } from '../core.js';

const wrap = (fn: (req: Request, res: Response) => unknown | Promise<unknown>) => async (req: Request, res: Response, next: NextFunction) => { try { const out = await fn(req, res); if (out !== undefined && !res.headersSent) res.json(out); } catch (e) { next(e); } };
const p = (req: Request) => String(req.params.id);

/** Brand workspaces: CRUD, archive/restore, the active brand, and brand-scoped views of workflows and memory. */
export function registerBrandRoutes(app: Express, f: Foundry) {
  app.get('/api/brands', wrap(() => ({ brands: f.brands.list(), activeBrandId: f.brands.active() })));
  app.post('/api/brands', wrap((req, res) => { const b = f.brands.create(brandBody.parse(req.body) as never); if (!f.brands.active()) f.brands.setActive(b.id); res.status(201); return b; }));
  app.put('/api/brands/active', wrap((req) => f.brands.setActive(z.object({ brandId: z.string().max(64).nullable() }).parse(req.body).brandId)));
  app.get('/api/brands/:id', wrap((req) => f.brands.require(p(req))));
  app.patch('/api/brands/:id', wrap((req) => { const b = f.brands.update(p(req), brandPatch.parse(req.body) as never); if (b.status === 'archived' && f.brands.active() === null) { /* active cleared implicitly */ } return b; }));
  app.delete('/api/brands/:id', wrap((req) => { f.brands.remove(p(req)); return { ok: true, activeBrandId: f.brands.active() }; }));
  app.get('/api/brands/:id/workflows', wrap((req) => { f.brands.require(p(req)); return f.workflows.list(100, p(req)); }));
  app.get('/api/brands/:id/memory', wrap((req) => { f.brands.require(p(req)); return f.memory.list({ brandId: p(req), limit: 300 }); }));
}
