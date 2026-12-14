import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { verifyToken } from '@clerk/backend';
import { Foundry } from '../core.js';
import type { RuntimeConfig } from '../config.js';
import { createApp } from '../api/server.js';
import { isPrivateAddress } from '../tools/safeFetch.js';

/**
 * Multi-user mode. Sign-in and sign-up are handled entirely by Clerk (clerk.com, free plan): Foundry never sees
 * passwords. Each request carries Clerk's short-lived session token (the `__session` cookie, kept fresh by Clerk's
 * script in the page); we verify it and route the request to that user's private workspace.
 */
export interface MultiUserOptions {
  publicUrl: string;            // e.g. https://foundry.example.com
  publishableKey: string;       // CLERK_PUBLISHABLE_KEY (safe to show in the browser)
  secretKey: string | null;     // CLERK_SECRET_KEY (server only)
  jwtKey: string | null;        // CLERK_JWT_KEY: optional PEM public key for verifying without a network call
  clerkJsVersion: string;
}

export function multiUserOptionsFromEnv(env: NodeJS.ProcessEnv = process.env): MultiUserOptions {
  const publicUrl = (env.FOUNDRY_PUBLIC_URL ?? '').replace(/\/+$/, '');
  if (!publicUrl) throw new Error('FOUNDRY_PUBLIC_URL is required when FOUNDRY_MULTI_USER=1 (for example https://foundry.example.com).');
  const publishableKey = env.CLERK_PUBLISHABLE_KEY ?? env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  if (!publishableKey) throw new Error('CLERK_PUBLISHABLE_KEY is required when FOUNDRY_MULTI_USER=1. Create a free application at clerk.com.');
  if (!env.CLERK_SECRET_KEY && !env.CLERK_JWT_KEY) throw new Error('Set CLERK_SECRET_KEY (or CLERK_JWT_KEY) so Foundry can verify sign-ins.');
  return { publicUrl, publishableKey, secretKey: env.CLERK_SECRET_KEY ?? null, jwtKey: env.CLERK_JWT_KEY?.replace(/\\n/g, '\n') ?? null, clerkJsVersion: env.CLERK_JS_VERSION ?? '5' };
}

/** The Clerk Frontend API host is encoded in the publishable key: pk_(test|live)_base64("host$"). */
export function clerkFrontendApi(publishableKey: string): string {
  const enc = publishableKey.replace(/^pk_(test|live)_/, '');
  const host = Buffer.from(enc, 'base64').toString('utf8').replace(/\$$/, '');
  if (!/^[a-z0-9.-]+$/i.test(host)) throw new Error('CLERK_PUBLISHABLE_KEY does not look right.');
  return host;
}

function cookie(req: Request, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) { const i = part.indexOf('='); if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim()); }
  return undefined;
}

/** One private workspace (its own database, files, keys, budgets and AI team) per signed-in user. */
export class Workspaces {
  private live = new Map<string, { foundry: Foundry; app: Express }>();
  constructor(private base: RuntimeConfig) {}
  private root() { return path.join(this.base.dataDir, 'users'); }
  existing(): string[] { try { return fs.readdirSync(this.root()).filter((d) => /^[A-Za-z0-9_-]+$/.test(d)); } catch { return []; } }
  get(userId: string) {
    let w = this.live.get(userId);
    if (!w) {
      if (!/^[A-Za-z0-9_-]{3,80}$/.test(userId)) throw new Error('bad user id');
      const dir = path.join(this.root(), userId); fs.mkdirSync(dir, { recursive: true });
      const cfg: RuntimeConfig = { ...this.base, dataDir: dir, dbPath: path.join(dir, 'foundry.db'), workspaceDir: path.join(dir, 'workspace'), allowPrivateNetworks: false, enableMockProvider: false, smtp: null, braveKey: null, tavilyKey: null };
      // Users only use keys they add themselves; the server's own environment keys are never shared with them.
      const foundry = new Foundry(cfg, { env: {} }); foundry.start();
      w = { foundry, app: createApp(foundry) }; this.live.set(userId, w);
    }
    return w;
  }
  async stopAll() { for (const w of this.live.values()) await w.foundry.stop(); this.live.clear(); }
}

export function createMultiUserApp(base: RuntimeConfig, opts: MultiUserOptions) {
  const spaces = new Workspaces(base);
  for (const id of spaces.existing()) spaces.get(id); // keep scheduled publishing running for everyone
  const origin = new URL(opts.publicUrl).origin;
  const frontendApi = clerkFrontendApi(opts.publishableKey);
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Cross-site request protection: state-changing requests must come from our own origin.
  app.use((req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const o = req.headers.origin;
    if (o && o !== origin) return res.status(403).json({ error: { kind: 'permission', message: 'Cross-site request refused' } });
    next();
  });

  app.get('/auth/config', (_req, res) => res.json({ clerk: { publishableKey: opts.publishableKey, scriptUrl: `https://${frontendApi}/npm/@clerk/clerk-js@${opts.clerkJsVersion}/dist/clerk.browser.js` } }));

  const userId = async (req: Request): Promise<string | null> => {
    const h = req.headers.authorization;
    const token = h?.startsWith('Bearer ') ? h.slice(7) : cookie(req, '__session');
    if (!token) return null;
    try {
      const claims = await verifyToken(token, { secretKey: opts.secretKey ?? undefined, jwtKey: opts.jwtKey ?? undefined, authorizedParties: [origin] });
      return typeof claims.sub === 'string' ? claims.sub : null;
    } catch { return null; }
  };
  app.get('/auth/me', async (req, res) => { const id = await userId(req); return id ? res.json({ userId: id }) : res.status(401).json({ error: { kind: 'auth', message: 'Not signed in' } }); });

  // Public files: landing site, login page and the built JS/CSS (no user data in them).
  if (base.webDist) {
    app.get('/login', (_req, res) => res.sendFile(path.join(base.webDist!, 'login.html')));
    app.use('/site', express.static(path.join(base.webDist, 'site')));
    app.use('/assets', express.static(path.join(base.webDist, 'assets'), { index: false }));
  }

  // Everything else belongs to the signed-in user's own workspace.
  app.use(async (req: Request, res: Response, next: NextFunction) => {
    const id = await userId(req);
    if (!id) {
      if (req.path.startsWith('/api/')) return res.status(401).json({ error: { kind: 'auth', message: 'Please sign in.' } });
      return res.redirect('/login');
    }
    // Shared-server guards: a user may not point a model provider at the server's own network, or download models onto it.
    if (req.method === 'POST' && req.path === '/api/local-ai/pull') return res.status(403).json({ error: { kind: 'permission', message: 'Downloading local models is turned off on a shared server.' } });
    if ((req.method === 'POST' && req.path === '/api/providers') || (req.method === 'PATCH' && /^\/api\/providers\/[^/]+$/.test(req.path))) {
      return express.json({ limit: '1mb' })(req, res, () => {
        const url = typeof req.body?.baseUrl === 'string' ? req.body.baseUrl : null;
        if (url && privateUrl(url)) return res.status(403).json({ error: { kind: 'permission', message: 'Provider addresses on a private network are not allowed on a shared server.' } });
        spaces.get(id).app(req, res, next);
      });
    }
    spaces.get(id).app(req, res, next);
  });

  return { app, spaces, async stop() { await spaces.stopAll(); } };
}

function privateUrl(raw: string): boolean {
  try {
    const h = new URL(raw).hostname.replace(/^\[|\]$/g, '').toLowerCase();
    return h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.internal') || h.endsWith('.local') || (net.isIP(h) !== 0 && isPrivateAddress(h));
  } catch { return true; }
}
