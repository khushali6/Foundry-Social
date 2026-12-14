import crypto from 'node:crypto';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { Foundry } from '../core.js';
import type { RuntimeConfig } from '../config.js';
import { createApp } from '../api/server.js';
import { isPrivateAddress } from '../tools/safeFetch.js';
import { AuthStore, type OAuthProvider, type User } from './authStore.js';
import { authorizeUrl, exchange, type OAuthClient } from './oauth.js';

export interface MultiUserOptions {
  publicUrl: string;                       // e.g. https://foundry.example.com
  google: OAuthClient | null; github: OAuthClient | null;
  passwordSignup: boolean;                 // allow email + password accounts
  allowedEmails: string[];                 // empty = anyone may sign up; otherwise exact emails or "@domain.com"
}

export function multiUserOptionsFromEnv(env: NodeJS.ProcessEnv = process.env): MultiUserOptions {
  const client = (p: string): OAuthClient | null => (env[`${p}_CLIENT_ID`] && env[`${p}_CLIENT_SECRET`] ? { id: env[`${p}_CLIENT_ID`]!, secret: env[`${p}_CLIENT_SECRET`]! } : null);
  const publicUrl = (env.FOUNDRY_PUBLIC_URL ?? '').replace(/\/+$/, '');
  if (!publicUrl) throw new Error('FOUNDRY_PUBLIC_URL is required when FOUNDRY_MULTI_USER=1 (for example https://foundry.example.com).');
  return { publicUrl, google: client('GOOGLE'), github: client('GITHUB'), passwordSignup: env.FOUNDRY_PASSWORD_SIGNUP !== '0', allowedEmails: (env.FOUNDRY_ALLOWED_EMAILS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean) };
}

const COOKIE = 'fdy_sid'; const STATE = 'fdy_oauth';
function cookies(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (req.headers.cookie ?? '').split(';')) { const i = part.indexOf('='); if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); }
  return out;
}

/** One private workspace (its own database, files, keys, budgets and AI team) per signed-in user. */
export class Workspaces {
  private live = new Map<string, { foundry: Foundry; app: Express }>();
  constructor(private base: RuntimeConfig) {}
  get(userId: string) {
    let w = this.live.get(userId);
    if (!w) {
      if (!/^u_[A-Za-z0-9_-]+$/.test(userId)) throw new Error('bad user id');
      const dir = path.join(this.base.dataDir, 'users', userId); fs.mkdirSync(dir, { recursive: true });
      const cfg: RuntimeConfig = { ...this.base, dataDir: dir, dbPath: path.join(dir, 'foundry.db'), workspaceDir: path.join(dir, 'workspace'), allowPrivateNetworks: false, enableMockProvider: false, smtp: null, braveKey: null, tavilyKey: null };
      // Users only see keys they add themselves; the server's own environment keys are never shared with them.
      const foundry = new Foundry(cfg, { env: {} }); foundry.start();
      w = { foundry, app: createApp(foundry) }; this.live.set(userId, w);
    }
    return w;
  }
  async stopAll() { for (const w of this.live.values()) await w.foundry.stop(); this.live.clear(); }
}

export function createMultiUserApp(base: RuntimeConfig, opts: MultiUserOptions) {
  const auth = new AuthStore(base.dataDir);
  const spaces = new Workspaces(base);
  for (const id of auth.listUserIds()) spaces.get(id); // keep scheduled publishing running for everyone
  const secure = opts.publicUrl.startsWith('https://');
  const origin = new URL(opts.publicUrl).origin;
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  const setCookie = (res: Response, name: string, value: string, maxAgeSec: number) =>
    res.append('Set-Cookie', `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure ? '; Secure' : ''}`);
  const signIn = (res: Response, u: User) => setCookie(res, COOKIE, auth.createSession(u.id), 30 * 86400);
  const allowed = (email: string) => !opts.allowedEmails.length || opts.allowedEmails.some((a) => (a.startsWith('@') ? email.toLowerCase().endsWith(a) : email.toLowerCase() === a));

  // Cross-site request protection: state-changing requests must come from our own origin.
  app.use((req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const o = req.headers.origin;
    if (o && o !== origin) return res.status(403).json({ error: { kind: 'permission', message: 'Cross-site request refused' } });
    next();
  });

  // Simple login rate limit per IP: 20 attempts per 15 minutes.
  const attempts = new Map<string, { n: number; until: number }>();
  const limited = (req: Request) => { const k = req.ip ?? 'x'; const now = Date.now(); const a = attempts.get(k); if (!a || a.until < now) { attempts.set(k, { n: 1, until: now + 15 * 60_000 }); return false; } a.n++; return a.n > 20; };

  const providers = { google: opts.google, github: opts.github } as Record<OAuthProvider, OAuthClient | null>;
  app.get('/auth/config', (_req, res) => res.json({ google: !!opts.google, github: !!opts.github, password: opts.passwordSignup }));
  app.get('/auth/:provider/start', (req, res) => {
    const p = req.params.provider as OAuthProvider; const c = providers[p];
    if (!c) return res.redirect('/login?error=' + encodeURIComponent('That sign-in option is not set up.'));
    const state = crypto.randomBytes(24).toString('base64url'); setCookie(res, STATE, state, 600);
    res.redirect(authorizeUrl(p, c, `${opts.publicUrl}/auth/${p}/callback`, state));
  });
  app.get('/auth/:provider/callback', async (req, res) => {
    const p = req.params.provider as OAuthProvider; const c = providers[p];
    const fail = (m: string) => res.redirect('/login?error=' + encodeURIComponent(m));
    try {
      if (!c) return fail('That sign-in option is not set up.');
      const want = cookies(req)[STATE]; setCookie(res, STATE, '', 0);
      const got = typeof req.query.state === 'string' ? req.query.state : '';
      if (!want || got.length !== want.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(got))) return fail('Sign-in expired. Please try again.');
      if (typeof req.query.code !== 'string') return fail('Sign-in was cancelled.');
      const prof = await exchange(p, c, `${opts.publicUrl}/auth/${p}/callback`, req.query.code);
      const u = auth.upsertOAuth(p, prof.providerId, prof.email, prof.name, prof.avatar, allowed(prof.email));
      if (!u) return fail('This email is not invited to this Foundry.');
      spaces.get(u.id); signIn(res, u); res.redirect('/');
    } catch (e) { fail((e as Error).message); }
  });
  app.post('/auth/signup', express.json({ limit: '10kb' }), (req, res) => {
    if (!opts.passwordSignup) return res.status(403).json({ error: { message: 'Email sign-up is turned off. Use Google or GitHub.' } });
    if (limited(req)) return res.status(429).json({ error: { message: 'Too many attempts. Try again in 15 minutes.' } });
    const { email, password, name } = req.body ?? {};
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return res.status(400).json({ error: { message: 'Enter a valid email.' } });
    if (typeof password !== 'string' || password.length < 10 || password.length > 200) return res.status(400).json({ error: { message: 'Use a password of at least 10 characters.' } });
    if (!allowed(email)) return res.status(403).json({ error: { message: 'This email is not invited to this Foundry.' } });
    const u = auth.signUpPassword(email, typeof name === 'string' ? name : '', password);
    if (u === 'exists') return res.status(409).json({ error: { message: 'An account with this email exists. Sign in instead.' } });
    spaces.get(u.id); signIn(res, u); res.json({ ok: true });
  });
  app.post('/auth/login', express.json({ limit: '10kb' }), (req, res) => {
    if (limited(req)) return res.status(429).json({ error: { message: 'Too many attempts. Try again in 15 minutes.' } });
    const { email, password } = req.body ?? {};
    const u = typeof email === 'string' && typeof password === 'string' ? auth.checkPassword(email, password) : null;
    if (!u) return res.status(401).json({ error: { message: 'Wrong email or password.' } });
    spaces.get(u.id); signIn(res, u); res.json({ ok: true });
  });
  app.post('/auth/logout', (req, res) => { auth.endSession(cookies(req)[COOKIE]); setCookie(res, COOKIE, '', 0); res.json({ ok: true }); });
  app.get('/auth/me', (req, res) => { const u = auth.userForSession(cookies(req)[COOKIE]); return u ? res.json({ user: u, multiUser: true }) : res.status(401).json({ error: { message: 'Not signed in' } }); });

  // Public files: landing site, login page and the built JS/CSS (no user data in them).
  if (base.webDist) {
    app.get('/login', (_req, res) => res.sendFile(path.join(base.webDist!, 'login.html')));
    app.use('/site', express.static(path.join(base.webDist, 'site')));
    app.use('/assets', express.static(path.join(base.webDist, 'assets'), { index: false }));
  }

  // Everything else belongs to the signed-in user's own workspace.
  app.use((req: Request, res: Response, next: NextFunction) => {
    const u = auth.userForSession(cookies(req)[COOKIE]);
    if (!u) {
      if (req.path.startsWith('/api/')) return res.status(401).json({ error: { kind: 'auth', message: 'Please sign in.' } });
      return res.redirect('/login');
    }
    // Shared-server guards: a user may not point a model provider at the server's own network, or download models onto it.
    if (req.method === 'POST' && req.path === '/api/local-ai/pull') return res.status(403).json({ error: { kind: 'permission', message: 'Downloading local models is turned off on a shared server.' } });
    if ((req.method === 'POST' && req.path === '/api/providers') || (req.method === 'PATCH' && /^\/api\/providers\/[^/]+$/.test(req.path))) {
      return express.json({ limit: '1mb' })(req, res, () => {
        const url = typeof req.body?.baseUrl === 'string' ? req.body.baseUrl : null;
        if (url && privateUrl(url)) return res.status(403).json({ error: { kind: 'permission', message: 'Provider addresses on a private network are not allowed on a shared server.' } });
        spaces.get(u.id).app(req, res, next);
      });
    }
    spaces.get(u.id).app(req, res, next);
  });

  return { app, auth, spaces, async stop() { await spaces.stopAll(); auth.close(); } };
}

function privateUrl(raw: string): boolean {
  try {
    const h = new URL(raw).hostname.replace(/^\[|\]$/g, '').toLowerCase();
    return h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.internal') || h.endsWith('.local') || (net.isIP(h) !== 0 && isPrivateAddress(h));
  } catch { return true; }
}
