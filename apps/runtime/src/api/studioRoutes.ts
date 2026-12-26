import type { Express, Request, Response, NextFunction } from 'express';
import { HF_INSTALL, HF_LOGIN, higgsfieldCli, type HfStatus } from '../media/higgsfieldCli.js';
import { z } from 'zod';
import type { Ovelle } from '../core.js';
import { OvelleError } from '../errors.js';
import { FORMAT_PRESETS } from '../media/generation.js';

const wrap = (fn: (req: Request, res: Response) => unknown) => async (req: Request, res: Response, next: NextFunction) => { try { const out = await fn(req, res); if (out !== undefined && !res.headersSent) res.json(out); } catch (e) { next(e); } };
const P = (req: Request, k: string) => String(req.params[k]);

/** Creative studio API: projects (brief → approval → production → report), media providers and format presets. */
export function registerStudioRoutes(app: Express, f: Ovelle) {
  const S = () => f.intel.studio;
  const brand = (req: Request) => { const id = P(req, 'b'); f.brands.require(id); return id; };
  app.get('/api/studio/presets', wrap(() => FORMAT_PRESETS));
  app.get('/api/studio/media-providers', wrap(() => f.intel.generator.providers()));
  // Higgsfield through its CLI (your subscription credits): signed in? plan and credits left. Check again after installing or signing in.
  // Ovelle never reads or returns the CLI's own sign-in token: only the state, plan and credit balance it reports.
  const hfDto = (st: HfStatus) => ({ ...st, install: HF_INSTALL, login: HF_LOGIN, connect: higgsfieldCli.connect });
  // The Connect button signs this computer in to Higgsfield (browser sign-in run by the CLI) or out of it. A web page on another
  // site must not be able to start that, and CORS alone does not stop a cross-site form post: these need a JSON body (so another
  // origin's request needs a CORS preflight, which is refused) and, when the browser sends an Origin, this server's own origin.
  const guard = (req: Request) => {
    if (!req.is('application/json')) throw new OvelleError('bad_request', 'Send a JSON body');
    const origin = req.headers.origin;
    if (origin && origin !== 'null') { let host = ''; try { host = new URL(origin).host; } catch { /* bad origin */ } if (host !== req.headers.host && !f.cfg.corsOrigins.includes(origin) && !hostedOrigin(origin)) throw new OvelleError('permission', 'Only Ovelle itself can connect Higgsfield'); }
    else if (origin === 'null') throw new OvelleError('permission', 'Only Ovelle itself can connect Higgsfield');
  };
  // Behind a proxy the Host header may not be the public name; on the hosted app the public address is the one allowed origin.
  const hostedOrigin = (origin: string) => { const u = higgsfieldCli.hosted() ? process.env.OVELLE_PUBLIC_URL : null; try { return !!u && new URL(u).origin === origin; } catch { return false; } };
  const sameSite = (req: Request) => {
    if (higgsfieldCli.hosted()) throw new OvelleError('permission', 'Higgsfield through your subscription works in the Ovelle app on your own computer, not on the shared hosted server.');
    guard(req);
  };
  const hosted = () => higgsfieldCli.hosted();
  app.get('/api/studio/higgsfield', wrap(async () => hosted() ? f.hf.status() : hfDto(higgsfieldCli.status.state === 'unchecked' ? await higgsfieldCli.refresh(60_000) : higgsfieldCli.status)));
  app.post('/api/studio/higgsfield/check', wrap(async () => hosted() ? f.hf.status(true) : hfDto(await higgsfieldCli.refresh())));
  app.post('/api/studio/higgsfield/connect', wrap(async (req) => {
    if (hosted()) { guard(req); const url = await f.hf.begin(); f.audit.log('user', 'higgsfield.connect_started', null, {}); const st = await f.hf.status(true); return { ...st, state: 'signed_out', connect: { ...st.connect!, step: 'signing_in', signInUrl: url, redirect: true } }; }
    sameSite(req); await higgsfieldCli.start(); f.audit.log('user', 'higgsfield.connect', null, { step: higgsfieldCli.connect.step }); return hfDto(higgsfieldCli.status);
  }));
  // Higgsfield sends the browser back here after the user approves. Needs the user's own signed-in session, and a state this user started.
  app.get('/api/studio/higgsfield/callback', async (req, res) => {
    res.set('cache-control', 'no-store').set('referrer-policy', 'no-referrer').type('html');
    const page = (ok: boolean, msg: string) => `<!doctype html><meta charset="utf-8"><title>Ovelle</title><body style="font:16px system-ui;display:grid;place-items:center;height:100vh;margin:0"><div style="max-width:420px;text-align:center"><h2>${ok ? 'Higgsfield connected' : 'Could not connect Higgsfield'}</h2><p>${msg.replace(/[<>&"]/g, '')}</p><a href="/">Back to Ovelle</a></div><script>${ok ? "setTimeout(function(){location.replace('/')},1200)" : ''}</script>`;
    if (!hosted()) return void res.status(404).send(page(false, 'This address is only used by the hosted app.'));
    try {
      if (typeof req.query.error === 'string') { f.hf.abandon(String(req.query.state ?? '')); throw new OvelleError('permission', req.query.error === 'access_denied' ? 'You did not approve the connection. Nothing was changed.' : 'Higgsfield did not approve the connection.'); }
      await f.hf.finish(String(req.query.state ?? ''), String(req.query.code ?? '')); f.audit.log('user', 'higgsfield.connect', null, {});
      res.send(page(true, 'Your Higgsfield account is connected. Returning to Ovelle…'));
    } catch (e) { res.status(400).send(page(false, e instanceof OvelleError ? e.message : 'Something went wrong. Press Connect Higgsfield to try again.')); }
  });
  app.post('/api/studio/higgsfield/workspace', wrap(async (req) => {
    if (hosted()) { guard(req); const b = z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/) }).safeParse(req.body); if (!b.success) throw new OvelleError('bad_request', 'Choose a workspace'); await f.hf.chooseWorkspace(b.data.id); return f.hf.status(true); }
    sameSite(req); const b = z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/) }).safeParse(req.body);
    if (!b.success) throw new OvelleError('bad_request', 'Choose a workspace');
    await higgsfieldCli.useWorkspace(b.data.id); f.audit.log('user', 'higgsfield.workspace', null, { step: higgsfieldCli.connect.step }); return hfDto(higgsfieldCli.status);
  }));
  app.post('/api/studio/higgsfield/cancel', wrap(async (req) => { if (hosted()) { guard(req); return f.hf.status(true); } sameSite(req); higgsfieldCli.cancel(); return hfDto(higgsfieldCli.status); }));
  app.post('/api/studio/higgsfield/disconnect', wrap(async (req) => { if (hosted()) { guard(req); await f.hf.disconnect(); return f.hf.status(true); } sameSite(req); const st = await higgsfieldCli.disconnect(); f.audit.log('user', 'higgsfield.disconnect', null, {}); return hfDto(st); }));
  app.get('/api/studio/:b/projects', wrap((req) => S().list(brand(req))));
  app.post('/api/studio/:b/projects', wrap((req) => {
    try { return S().create(brand(req), req.body); }
    catch (e) { if (e instanceof z.ZodError) throw new OvelleError('bad_request', e.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ')); throw e; }
  }));
  app.get('/api/studio/:b/projects/:id', wrap((req) => S().get(brand(req), P(req, 'id'))));
  app.get('/api/studio/:b/projects/:id/ledger', wrap((req) => { const p = S().get(brand(req), P(req, 'id')); return f.spend.forProject(p.id); }));
  app.get('/api/studio/:b/projects/:id/runlog', wrap((req) => S().runLog(brand(req), P(req, 'id'))));
  app.get('/api/studio/:b/projects/:id/plan', wrap((req) => { const b = brand(req); const p = S().get(b, P(req, 'id')); return S().productionPlan(p.request, b, p.script).map((x) => ({ kind: x.kind, slot: x.slot, source: x.source, estUsd: x.estUsd, brandAsset: x.brandAsset ? { id: x.brandAsset.id, filename: x.brandAsset.filename } : null, provider: x.adapter ? { id: x.adapter.id, label: x.adapter.label, estCostUsd: x.adapter.estCostUsd } : null, missing: x.missing, reason: x.reason })); }));
  app.post('/api/studio/:b/projects/:id/edit', wrap((req) => {
    const b = z.object({ instruction: z.string().trim().min(4).max(800) }).safeParse(req.body);
    if (!b.success) throw new OvelleError('bad_request', 'Say what to change (4–800 characters)');
    return S().edit(brand(req), P(req, 'id'), b.data.instruction);
  }));
  // Hand a finished project to the calendar: a draft, then the normal publish approval (Zernio needs a public https media URL).
  app.post('/api/studio/:b/projects/:id/schedule', wrap((req) => {
    const b = z.object({ accountId: z.string().max(64).optional(), scheduledFor: z.string().max(40).optional(), mediaUrl: z.string().max(2000).nullish() }).safeParse(req.body ?? {});
    if (!b.success) throw new OvelleError('bad_request', 'Invalid schedule request');
    const bid = brand(req); const draftId = S().toDraft(bid, P(req, 'id'), b.data.mediaUrl);
    const review = f.intel.production.review(bid, draftId);
    if (!b.data.accountId || !b.data.scheduledFor) return { draftId, review, publish: null };
    return { draftId, review, publish: f.intel.publishing.request(bid, { draftId, accountId: b.data.accountId, scheduledFor: b.data.scheduledFor }) };
  }));
  app.post('/api/studio/:b/preflight', wrap((req) => S().preflightLive(brand(req), req.body)));
  app.post('/api/studio/:b/projects/:id/retry', wrap((req) => S().retry(brand(req), P(req, 'id'))));
  // Re-make only the parts of a finished project that failed or were skipped (optionally with another provider); asks approval first.
  app.post('/api/studio/:b/projects/:id/retry-parts', wrap((req) => {
    const id = z.string().max(40).optional();
    const b = z.object({ providers: z.object({ image: id, video: id, audio: id }).optional() }).safeParse(req.body ?? {});
    if (!b.success) throw new OvelleError('bad_request', 'providers must name a provider per kind (image, video, audio)');
    return S().retryParts(brand(req), P(req, 'id'), { providers: b.data.providers });
  }));
  // Rebuild the final video from the parts already made (free: FFmpeg only); asks approval first.
  app.post('/api/studio/:b/projects/:id/reassemble', wrap((req) => S().reassemble(brand(req), P(req, 'id'))));
  app.post('/api/studio/:b/projects/:id/use-script', wrap((req) => { const b = z.object({ conceptId: z.string().min(1).max(80) }).safeParse(req.body); if (!b.success) throw new OvelleError('bad_request', 'Choose one of the compared scripts'); return S().useCandidate(brand(req), P(req, 'id'), b.data.conceptId); }));
  app.post('/api/studio/:b/projects/:id/restore', wrap((req) => { const b = z.object({ scriptId: z.string().min(1).max(80) }).safeParse(req.body); if (!b.success) throw new OvelleError('bad_request', 'Choose a script version to restore'); return S().restoreScript(brand(req), P(req, 'id'), b.data.scriptId); }));
  app.post('/api/studio/:b/projects/:id/cancel', wrap((req) => S().cancel(brand(req), P(req, 'id'))));
  app.post('/api/studio/:b/projects/:id/decision', wrap((req) => {
    const b = z.object({ decision: z.enum(['approve', 'reject', 'request_changes']), comment: z.string().max(2000).optional(), conceptId: z.string().max(64).optional() }).safeParse(req.body);
    if (!b.success) throw new OvelleError('bad_request', 'decision must be approve, reject or request_changes');
    return S().decide(brand(req), P(req, 'id'), b.data.decision, b.data.comment, b.data.conceptId);
  }));
  app.get('/api/studio/:b/diversity', wrap((req) => S().diversity(brand(req))));
  // Memory and taste: owner feedback, creative references, learned voice, performance history.
  app.get('/api/studio/:b/feedback', wrap((req) => { const b = brand(req); return { items: f.intel.feedback.list(b), lessons: f.intel.feedback.lessons(b) }; }));
  app.post('/api/studio/:b/feedback', wrap((req) => { const b = z.object({ note: z.string().trim().min(3).max(600) }).safeParse(req.body); if (!b.success) throw new OvelleError('bad_request', 'Write a note (3–600 characters)'); return f.intel.feedback.record(brand(req), { kind: 'note', note: b.data.note }); }));
  app.patch('/api/studio/:b/feedback/:id', wrap((req) => f.intel.feedback.setActive(brand(req), P(req, 'id'), req.body?.active !== false)));
  app.get('/api/studio/:b/references', wrap((req) => f.intel.references.list(brand(req))));
  app.post('/api/studio/:b/references', wrap((req) => {
    const b = z.object({ title: z.string().trim().min(2).max(160), url: z.string().max(2000).nullish(), note: z.string().trim().min(10).max(1500), why: z.string().max(600).optional(), tags: z.array(z.string().max(40)).max(10).optional() }).safeParse(req.body);
    if (!b.success) throw new OvelleError('bad_request', 'A reference needs a title and a note describing what you like about it (at least 10 characters)');
    return f.intel.references.add(brand(req), b.data);
  }));
  app.delete('/api/studio/:b/references/:id', wrap((req) => { f.intel.references.remove(brand(req), P(req, 'id')); return { ok: true }; }));
  app.get('/api/studio/:b/voice', wrap((req) => { const b = f.brands.require(brand(req)); return f.intel.history.voice(b.id, b.name); }));
  app.get('/api/studio/:b/history', wrap((req) => f.intel.history.history(brand(req))));
  // Weekly plans.
  app.get('/api/studio/:b/plans', wrap((req) => f.intel.planner.list(brand(req))));
  app.post('/api/studio/:b/plans', wrap((req) => {
    const b = z.object({ weekStart: z.string().max(10).optional(), posts: z.number().int().min(3).max(7).optional(), platforms: z.array(z.string().max(20)).max(4).optional(), budgetUsd: z.number().positive().max(10_000).nullish(), focus: z.string().max(400).optional() }).safeParse(req.body ?? {});
    if (!b.success) throw new OvelleError('bad_request', 'Invalid plan request');
    return f.intel.planner.draft(brand(req), b.data);
  }));
  app.get('/api/studio/:b/plans/:id', wrap((req) => f.intel.planner.get(brand(req), P(req, 'id'))));
  app.patch('/api/studio/:b/plans/:id/items/:item', wrap((req) => {
    const b = z.object({ removed: z.boolean().optional(), brief: z.string().max(1200).optional(), day: z.string().max(10).optional() }).safeParse(req.body ?? {});
    if (!b.success) throw new OvelleError('bad_request', 'Invalid item change');
    return f.intel.planner.setItem(brand(req), P(req, 'id'), P(req, 'item'), b.data);
  }));
  app.post('/api/studio/:b/plans/:id/approve-scripts', wrap((req) => f.intel.planner.approveAllScripts(brand(req), P(req, 'id'), typeof req.body?.comment === 'string' ? req.body.comment.slice(0, 500) : undefined)));
  // Prompt variants and the fixed-brief evaluation lab (workspace-wide).
  app.get('/api/studio-lab/variants', wrap(() => f.intel.prompts.list()));
  app.post('/api/studio-lab/variants', wrap((req) => {
    const b = z.object({ stage: z.string().max(20), name: z.string().max(80), addendum: z.string().max(3000) }).safeParse(req.body);
    if (!b.success) throw new OvelleError('bad_request', 'A variant needs a stage, a name and the extra instructions');
    return f.intel.prompts.create(b.data);
  }));
  app.post('/api/studio-lab/variants/:id/retire', wrap((req) => f.intel.prompts.retire(P(req, 'id'))));
  app.get('/api/studio-lab/cases', wrap(() => f.intel.studioEval.cases()));
  app.get('/api/studio-lab/runs', wrap(() => f.intel.studioEval.list()));
  app.post('/api/studio-lab/runs', wrap((req) => {
    const b = z.object({ variantId: z.string().max(64).nullish(), ab: z.boolean().optional(), caseIds: z.array(z.string().max(40)).max(20).optional() }).safeParse(req.body ?? {});
    if (!b.success) throw new OvelleError('bad_request', 'Invalid evaluation request');
    return f.intel.studioEval.start(b.data);
  }));
  app.get('/api/studio/:b/assets/:id/file', (req, res, next) => {
    try { const a = S().assetFile(brand(req), P(req, 'id')); res.setHeader('content-type', a.mime); res.setHeader('cache-control', 'private, max-age=600'); res.setHeader('x-content-type-options', 'nosniff'); res.sendFile(a.path, { dotfiles: 'allow' }, (e) => { if (e && !res.headersSent) next(e); }); }
    catch (e) { next(e); }
  });
}
