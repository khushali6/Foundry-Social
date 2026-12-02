import type { Express, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import type { Foundry } from '../core.js';
import { FoundryError } from '../errors.js';
import { ENV_CATALOG, KEY_NAME } from '../services/envService.js';
import { OAuthConnect } from '../services/oauthConnect.js';

const wrap = (fn: (req: Request, res: Response) => unknown | Promise<unknown>) => async (req: Request, res: Response, next: NextFunction) => { try { const out = await fn(req, res); if (out !== undefined && !res.headersSent) res.json(out); } catch (e) { next(e); } };
const setBody = z.object({ values: z.record(z.string(), z.string().max(2000).nullable()).refine((v) => Object.keys(v).length <= 40, 'too many values') });
const importBody = z.object({ text: z.string().max(20_000) });

export function envOverview(f: Foundry) {
  const providers = f.providers.list(); const models = f.providers.listModelConfigs();
  const defId = f.settings.get().defaultModelConfigId;
  const def = models.find((m) => m.id === defId) ?? models[0] ?? null;
  const defProvider = def ? providers.find((p) => p.id === def.providerId) ?? null : null;
  const preset = defProvider ? f.providers.presets().find((p) => p.kind === defProvider.kind) : null;
  const s = f.settings.get();
  const search = s.searchProvider === 'brave' ? !!f.env.braveKey() : s.searchProvider === 'tavily' ? !!f.env.tavilyKey() : s.searchProvider === 'searxng' ? !!s.searchBaseUrl : true;
  const checks = [
    { id: 'provider', label: 'An AI provider with a key', ok: providers.some((p) => p.hasCredential || f.providers.presets().find((x) => x.kind === p.kind)?.needsKey !== true), required: true, hint: 'Paste a key above, or add Ollama / a local endpoint.' },
    { id: 'model', label: 'A default model', ok: !!def, required: true, hint: 'Pick a model for the provider you configured.' },
    { id: 'modelKey', label: 'Default model can authenticate', ok: !!def && (preset?.needsKey !== true || !!defProvider?.hasCredential), required: true, hint: 'The provider behind the default model has no key.' },
    { id: 'search', label: `Web search (${s.searchProvider})`, ok: search, required: false, hint: s.searchProvider === 'duckduckgo' ? 'Keyless DuckDuckGo works but may rate-limit.' : 'The selected search provider has no key / URL.' },
    { id: 'smtp', label: 'Email sending (SMTP)', ok: !!f.env.smtp(), required: false, hint: 'Optional — agents can still draft email; sending needs your approval.' },
    { id: 'kill', label: 'Kill switch released', ok: !f.security.isKilled(), required: true, hint: 'Release it from the top bar.' },
  ];
  return { keyName: KEY_NAME, entries: f.env.list(), groups: [{ id: 'ai', label: 'AI providers' }, { id: 'search', label: 'Web search' }, { id: 'email', label: 'Email (SMTP)' }, { id: 'integrations', label: 'Research & social integrations' }], checks, ready: checks.filter((c) => c.required).every((c) => c.ok), defaultModel: def ? { id: def.id, model: def.model, provider: defProvider?.name ?? null } : null, search: { provider: s.searchProvider, baseUrl: s.searchBaseUrl }, mode: f.cfg.enableMockProvider ? 'test' : 'live' };
}

const page = (ok: boolean, msg: string) => `<!doctype html><meta charset="utf-8"><title>Foundry</title><body style="font:16px system-ui;background:#0f1115;color:#e8eaf0;display:grid;place-items:center;height:100vh;margin:0"><div style="max-width:420px;text-align:center"><h2>${ok ? 'Connected' : 'Could not connect'}</h2><p style="color:#9aa3b2">${msg.replace(/[<>&]/g, '')}</p><a style="color:#7cc4ff" href="/">Back to Foundry</a></div><script>${ok ? "setTimeout(function(){location.replace('/')},1500)" : ''}</script>`;

export function registerEnvRoutes(app: Express, f: Foundry, fetchImpl: typeof fetch = fetch) {
  const connect = new OAuthConnect((name, key) => { f.env.set({ [name]: key }); f.providers.seedFromEnv(); f.audit.log('user', 'env.connect', null, { name }); }, fetchImpl);
  app.post('/api/env/connect/:name/start', wrap((req) => connect.start(String(req.params.name), `http://localhost:${f.cfg.port}`)));
  app.get('/api/env/connect/callback', async (req, res) => {
    res.set('cache-control', 'no-store').set('referrer-policy', 'no-referrer').type('html');
    try { const name = await connect.finish(String(req.query.state ?? ''), String(req.query.code ?? '')); res.send(page(true, `${ENV_CATALOG.find((e) => e.name === name)?.label ?? name} is connected. Returning to Foundry…`)); }
    catch (e) { res.status(400).send(page(false, e instanceof FoundryError ? e.message : 'Something went wrong.')); }
  });
  app.get('/api/env', wrap(() => envOverview(f)));
  app.put('/api/env', wrap((req) => {
    const b = setBody.parse(req.body);
    const changed = f.env.set(b.values);
    f.providers.seedFromEnv();
    return { changed, ...envOverview(f) };
  }));
  app.delete('/api/env/:name', wrap((req) => {
    const name = String(req.params.name);
    if (!f.env.isKnown(name)) throw new FoundryError('missing_input', 'Unknown setting');
    f.env.set({ [name]: null });
    return envOverview(f);
  }));
  app.post('/api/env/import', wrap((req) => {
    const { text } = importBody.parse(req.body);
    const { values, ignored } = f.env.parseDotenv(text);
    const changed = f.env.set(values);
    f.providers.seedFromEnv();
    return { imported: changed, ignored, ...envOverview(f) };
  }));
  app.post('/api/env/verify/:target', wrap(async (req) => {
    const t = String(req.params.target);
    if (t === 'smtp') return f.env.verifySmtp();
    if (t === 'firecrawl') return f.env.verifyFirecrawl();
    if (t === 'zernio') return f.env.verifyZernio();
    if (t === 'search') {
      const t0 = Date.now();
      try { const r = await f.search.search('foundry agent', 3); return { ok: true, results: r.length, latencyMs: Date.now() - t0 }; }
      catch (e) { return { ok: false, error: (e as Error).message, latencyMs: Date.now() - t0 }; }
    }
    throw new FoundryError('bad_request', 'target must be smtp, search, firecrawl or zernio');
  }));
  app.get('/api/env/catalog', wrap(() => ENV_CATALOG));
}
