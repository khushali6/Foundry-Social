import { adoptLegacySpaces } from '../legacyNames.js';
import { canonicalPath } from '../api/teamLock.js';
import fs from 'node:fs';
import { diskStatus } from '../services/care.js';
import net from 'node:net';
import path from 'node:path';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import Database from 'better-sqlite3';
import { verifyToken } from '@clerk/backend';
import { Ovelle } from '../core.js';
import type { RuntimeConfig } from '../config.js';
import { createApp, securityHeaders } from '../api/server.js';
import { guardOutbound } from '../security/outbound.js';
import { isPrivateAddress } from '../tools/safeFetch.js';
import { AccessStore, accessOptionsFromEnv, type AccessOptions } from './access.js';

/**
 * Multi-user mode. Sign-in and sign-up are handled entirely by Clerk (clerk.com, free plan): Ovelle never sees
 * passwords. Each request carries Clerk's short-lived session token (the `__session` cookie, kept fresh by Clerk's
 * script in the page); we verify it and route the request to that user's private workspace.
 */
export interface MultiUserOptions {
  publicUrl: string;            // e.g. https://ovelle.example.com
  publishableKey: string;       // CLERK_PUBLISHABLE_KEY (safe to show in the browser)
  secretKey: string | null;     // CLERK_SECRET_KEY (server only)
  jwtKey: string | null;        // CLERK_JWT_KEY: optional PEM public key for verifying without a network call
  clerkJsVersion: string;
}

export function multiUserOptionsFromEnv(env: NodeJS.ProcessEnv = process.env): MultiUserOptions {
  const publicUrl = (env.OVELLE_PUBLIC_URL ?? '').replace(/\/+$/, '');
  if (!publicUrl) throw new Error('OVELLE_PUBLIC_URL is required when OVELLE_MULTI_USER=1 (for example https://ovelle.example.com).');
  const publishableKey = env.CLERK_PUBLISHABLE_KEY ?? env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  if (!publishableKey) throw new Error('CLERK_PUBLISHABLE_KEY is required when OVELLE_MULTI_USER=1. Create a free application at clerk.com.');
  if (!env.CLERK_SECRET_KEY && !env.CLERK_JWT_KEY) throw new Error('Set CLERK_SECRET_KEY (or CLERK_JWT_KEY) so Ovelle can verify sign-ins.');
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

/**
 * One private workspace (its own database, files, keys, budgets and AI team) per signed-in user.
 * Workspaces open when their user signs in and close after OVELLE_IDLE_MINUTES (default 30) with no requests,
 * open connections or unfinished work. A sweep every few minutes reopens any closed workspace that has
 * background work due (queued jobs, research watches), so schedules keep running for people who are away.
 */
export class Workspaces {
  private live = new Map<string, { ovelle: Ovelle; app: Express; lastUsed: number; open: number }>();
  private timer: NodeJS.Timeout | null = null;
  constructor(private base: RuntimeConfig, private idleMs = Math.max(1, Number(process.env.OVELLE_IDLE_MINUTES) || 30) * 60_000) {}
  private root() { return path.join(this.base.dataDir, 'users'); }
  existing(): string[] { try { return fs.readdirSync(this.root()).filter((d) => /^[A-Za-z0-9_-]{3,80}$/.test(d) && fs.existsSync(path.join(this.root(), d, 'ovelle.db'))); } catch { return []; } }
  loaded(): string[] { return [...this.live.keys()]; }
  /** Spaces being deleted: no request or background wake may reopen them until the files are gone. */
  private deleting = new Set<string>();
  isDeleting(userId: string) { return this.deleting.has(userId); }
  get(userId: string) {
    let w = this.live.get(userId);
    if (!w) {
      if (!/^[A-Za-z0-9_-]{3,80}$/.test(userId)) throw new Error('bad user id');
      if (this.deleting.has(userId)) throw new Error('workspace is being deleted');
      const dir = path.join(this.root(), userId); fs.mkdirSync(dir, { recursive: true });
      const cfg: RuntimeConfig = { ...this.base, dataDir: dir, dbPath: path.join(dir, 'ovelle.db'), workspaceDir: path.join(dir, 'workspace'), allowPrivateNetworks: false, enableMockProvider: false, smtp: null, braveKey: null, tavilyKey: null };
      // Users only use keys they add themselves; the server's own environment keys are never shared with them.
      const ovelle = new Ovelle(cfg, { env: {} }); ovelle.start();
      w = { ovelle, app: createApp(ovelle), lastUsed: Date.now(), open: 0 }; this.live.set(userId, w);
    }
    w.lastUsed = Date.now();
    return w;
  }
  /** Serve one request in the user's workspace, counting it as open until the response ends (covers live event streams). */
  handle(userId: string, req: Request, res: Response, next: NextFunction) {
    const w = this.get(userId); w.open++;
    let done = false; const end = () => { if (!done) { done = true; w.open--; w.lastUsed = Date.now(); } };
    res.on('finish', end); res.on('close', end);
    w.app(req, res, next);
  }
  /** True when a workspace database has work that must keep running without its user. */
  static hasPendingWork(dbPath: string, dueOnly: boolean): boolean {
    let db: Database.Database | null = null;
    try {
      db = new Database(dbPath, { readonly: true, fileMustExist: true });
      const now = new Date().toISOString();
      const has = (sql: string, ...args: unknown[]) => { try { return !!db!.prepare(sql).get(...args); } catch { return false; } };
      if (has(`SELECT 1 FROM jobs WHERE status='running' LIMIT 1`)) return true;
      if (has(`SELECT 1 FROM jobs WHERE status='queued' ${dueOnly ? 'AND run_after<=?' : ''} LIMIT 1`, ...(dueOnly ? [now] : []))) return true;
      if (has(`SELECT 1 FROM workflows WHERE status IN ('running','planning','queued') LIMIT 1`)) return true;
      // Scheduled posts whose time has come (approved or still waiting) so the missed-slot alert reaches idle users too.
      if (has(`SELECT 1 FROM publishing_jobs WHERE status IN ('approved','awaiting_approval') AND scheduled_for<=? AND (error IS NULL OR error NOT LIKE 'Missed its slot%') LIMIT 1`, now)) return true;
      // Key health older than 12 hours (or never checked) while keys are saved: wake the space so the check runs.
      if (has(`SELECT 1 FROM env_values LIMIT 1`) && !has(`SELECT 1 FROM settings WHERE key='key_health' AND json_extract(value,'$.checkedAt')>=?`, new Date(Date.now() - 12 * 3600_000).toISOString())) return true;
      if (has(`SELECT 1 FROM watches WHERE enabled=1 ${dueOnly ? 'AND next_run_at<=?' : ''} LIMIT 1`, ...(dueOnly ? [now] : []))) return true;
      return false;
    } catch { return false; } finally { try { db?.close(); } catch { /* ignore */ } }
  }
  /** Close idle workspaces and wake ones with due work. Runs every few minutes. */
  /** Last server disk reading; logged when it is low so the operator hears about it before uploads start failing. */
  disk: ReturnType<typeof diskStatus> = null;
  async sweep() {
    const now = Date.now();
    this.disk = diskStatus(this.root()); if (this.disk && this.disk.level !== 'ok') console.error(`[ovelle] disk ${this.disk.level}: ${this.disk.freeMb} MB free of ${this.disk.totalMb} MB under ${this.root()}`);
    for (const [id, w] of this.live) {
      if (w.open > 0 || now - w.lastUsed < this.idleMs) continue;
      if (Workspaces.hasPendingWork(w.ovelle.cfg.dbPath, true)) continue;
      this.live.delete(id);
      try { await w.ovelle.stop(); } catch { /* already stopped */ }
    }
    for (const id of this.existing()) if (!this.live.has(id) && !this.deleting.has(id) && Workspaces.hasPendingWork(path.join(this.root(), id, 'ovelle.db'), true)) this.get(id);
  }
  dir(userId: string) { return path.join(this.root(), userId); }
  /** Bytes a user's workspace uses on disk (database, uploads, generated media, backups). */
  usage(userId: string): number {
    const walk = (d: string): number => { let n = 0; for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); n += e.isDirectory() ? walk(p) : e.isFile() ? fs.statSync(p).size : 0; } return n; };
    const d = this.dir(userId); return fs.existsSync(d) ? walk(d) : 0;
  }
  /** Delete a user's workspace for good: stop its work and timers, then remove every file. Scheduled posts and running jobs stop with it. */
  async remove(userId: string, graceMs = 15_000) {
    if (!/^[A-Za-z0-9_-]{3,80}$/.test(userId)) throw new Error('bad user id');
    this.deleting.add(userId);
    try {
      const w = this.live.get(userId); this.live.delete(userId);
      if (w) { try { await w.ovelle.stop(); } catch { /* already stopped */ } }
      // Move the folder aside in one step (so nothing can read half-deleted data), then delete it.
      const dir = this.dir(userId);
      if (fs.existsSync(dir)) {
        const trash = path.join(this.root(), `.trash-${userId}-${Date.now()}`);
        try { fs.renameSync(dir, trash); } catch { /* fall back to deleting in place */ }
        fs.rmSync(fs.existsSync(trash) ? trash : dir, { recursive: true, force: true });
      }
      // A render that was already running when the space stopped can still write a file a moment later.
      // Keep the space locked through a short grace period and sweep its folder again.
      await new Promise((r) => setTimeout(r, Math.min(graceMs, 250)));
      fs.rmSync(dir, { recursive: true, force: true });
      if (graceMs > 250) setTimeout(() => { if (!this.live.has(userId)) fs.rmSync(dir, { recursive: true, force: true }); this.deleting.delete(userId); }, graceMs - 250).unref();
      else this.deleting.delete(userId);
    } catch (e) { this.deleting.delete(userId); throw e; }
  }
  startSweeper(everyMs = 5 * 60_000) { if (!this.timer) { this.timer = setInterval(() => void this.sweep(), everyMs); this.timer.unref(); } }
  async stopAll() { if (this.timer) clearInterval(this.timer); this.timer = null; for (const w of this.live.values()) await w.ovelle.stop(); this.live.clear(); }
}

/** Per-user request budget: OVELLE_RATE_PER_MIN requests a minute (default 600), writes a fifth of that. */
class RateLimiter {
  private hits = new Map<string, { reads: number; writes: number; resetAt: number }>();
  constructor(private perMin = Math.max(10, Number(process.env.OVELLE_RATE_PER_MIN) || 600)) {}
  allow(userId: string, write: boolean): boolean {
    const now = Date.now(); let h = this.hits.get(userId);
    if (!h || h.resetAt <= now) { h = { reads: 0, writes: 0, resetAt: now + 60_000 }; this.hits.set(userId, h); if (this.hits.size > 50_000) this.hits.clear(); }
    if (write) { h.writes++; return h.writes <= Math.max(5, Math.floor(this.perMin / 5)); }
    h.reads++; return h.reads <= this.perMin;
  }
}

export function createMultiUserApp(base: RuntimeConfig, opts: MultiUserOptions, accessOpts: AccessOptions | null = accessOptionsFromEnv()) {
  // Cohort access (waiting list, a fixed number of people at a time, time-limited windows). Off unless OVELLE_ACCESS_CONTROL=1.
  const access = accessOpts ? new AccessStore(path.join(base.dataDir, 'access.db'), accessOpts) : null;
  adoptLegacySpaces(path.join(base.dataDir, 'users')); // spaces made before the rename have foundry.db
  const spaces = new Workspaces(base);
  // Open only workspaces with unfinished work at startup; everyone else opens on sign-in.
  for (const id of spaces.existing()) if (Workspaces.hasPendingWork(path.join(base.dataDir, 'users', id, 'ovelle.db'), false)) spaces.get(id);
  spaces.startSweeper();
  // Provider calls and media downloads may not reach the server's private network. The server's own Ollama stays
  // reachable only if the operator opts in to sharing it (OVELLE_SHARED_LOCAL_AI=1).
  const ollama = (() => { try { const r = process.env.OLLAMA_HOST ?? '127.0.0.1:11434'; const u = new URL(r.startsWith('http') ? r : `http://${r}`); return `${u.hostname.toLowerCase()}:${u.port || '80'}`; } catch { return '127.0.0.1:11434'; } })();
  guardOutbound(true, process.env.OVELLE_SHARED_LOCAL_AI === '1' ? [ollama, ollama.replace(/^127\.0\.0\.1:/, 'localhost:')] : []);
  const limiter = new RateLimiter();
  const origin = new URL(opts.publicUrl).origin;
  const frontendApi = clerkFrontendApi(opts.publishableKey);
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  // exact paths only (see createApp): the guards below compare paths, so no other spelling may route
  app.set('case sensitive routing', true); app.set('strict routing', true);
  app.use(securityHeaders);
  // A shared cache in front (Vercel's CDN) must never keep one person's reply for another: API and auth replies are no-store unless a route says otherwise (private media sets its own).
  app.use((req, res, next) => { if (/^\/(?:api|auth|admin)\//.test(req.path)) res.setHeader('Cache-Control', 'no-store'); next(); });

  // Cross-site request protection: state-changing requests must come from our own origin.
  app.use((req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const o = req.headers.origin;
    if (o && o !== origin) return res.status(403).json({ error: { kind: 'permission', message: 'Cross-site request refused' } });
    next();
  });

  // Liveness for the host's health check: no sign-in, no data.
  app.get('/healthz', (_req, res) => res.json({ ok: true }));
  app.get('/auth/config', (_req, res) => res.json({ clerk: { publishableKey: opts.publishableKey, scriptUrl: `https://${frontendApi}/npm/@clerk/clerk-js@${opts.clerkJsVersion}/dist/clerk.browser.js` } }));

  const emails = new WeakMap<Request, string>();
  const userId = async (req: Request): Promise<string | null> => {
    const h = req.headers.authorization;
    const token = h?.startsWith('Bearer ') ? h.slice(7) : cookie(req, '__session');
    if (!token) return null;
    try {
      const claims = await verifyToken(token, { secretKey: opts.secretKey ?? undefined, jwtKey: opts.jwtKey ?? undefined, authorizedParties: [origin] });
      if (typeof claims.sub === 'string' && typeof (claims as Record<string, unknown>).email === 'string') emails.set(req, String((claims as Record<string, unknown>).email));
      return typeof claims.sub === 'string' ? claims.sub : null;
    } catch { return null; }
  };
  app.get('/auth/me', async (req, res) => { const id = await userId(req); return id ? res.json({ userId: id }) : res.status(401).json({ error: { kind: 'auth', message: 'Not signed in' } }); });

  // Where the person stands in the waiting list or their access window. Signed-in only; reveals nothing about anyone else.
  app.get('/auth/access', async (req, res) => {
    const id = await userId(req); if (!id) return res.status(401).json({ error: { kind: 'auth', message: 'Not signed in' } });
    if (!limiter.allow(`access:${id}`, false)) { res.setHeader('Retry-After', '60'); return res.status(429).json({ error: { kind: 'rate_limit', message: 'Too many requests. Please wait a minute.' } }); }
    if (!access) return res.json({ control: false, status: 'active' });
    if (access.isAdmin(id)) return res.json({ control: true, status: 'active', admin: true });
    const s = access.touch(id, emails.get(req)); res.setHeader('Cache-Control', 'no-store');
    return res.json({ control: true, status: s.status, position: s.position, waiting: s.waiting, daysLeft: s.daysLeft, expiresAt: s.expiresAt });
  });

  // Public files: landing site, login page, logo files and the built JS/CSS (no user data in them).
  if (base.webDist) {
    app.get('/login', (_req, res) => res.sendFile(path.join(base.webDist!, 'login.html')));
    app.get('/waitlist', (_req, res) => res.sendFile(path.join(base.webDist!, 'waitlist.html')));
    app.get('/admin', (_req, res) => res.sendFile(path.join(base.webDist!, 'admin.html'))); // the page is a shell; /admin/api checks who is asking
    app.use('/site', express.static(path.join(base.webDist, 'site')));
    app.use('/assets', express.static(path.join(base.webDist, 'assets'), { index: false }));
    app.use('/brand', express.static(path.join(base.webDist, 'brand'), { index: false })); // logo and icons
  }

  // Everything else belongs to the signed-in user's own workspace.
  app.use(async (req: Request, res: Response, next: NextFunction) => {
    const id = await userId(req);
    const p = canonicalPath(req.path); // every guard below compares this spelling
    if (!id) {
      if (p.startsWith('/api/')) return res.status(401).json({ error: { kind: 'auth', message: 'Please sign in.' } });
      return res.redirect('/login');
    }
    if (!/^[A-Za-z0-9_-]{3,80}$/.test(id)) return res.status(403).json({ error: { kind: 'permission', message: 'This sign-in account id is not supported.' } });
    if (access) {
      if (p.startsWith('/admin/api/')) return adminApi(access, id, p, req, res);
      if (!access.allowed(id)) {
        if (!limiter.allow(`gate:${id}`, false)) { res.setHeader('Retry-After', '60'); return res.status(429).json({ error: { kind: 'rate_limit', message: 'Too many requests. Please wait a minute.' } }); }
        const st = access.touch(id, emails.get(req));
        // People whose window ended may still take their own data with them or delete it. Nothing else.
        const keepData = st.status === 'expired' && ((req.method === 'GET' && p === '/api/data/export') || (req.method === 'DELETE' && p === '/api/account'));
        if (!keepData) {
          if (p.startsWith('/api/')) return res.status(403).json({ error: { kind: 'access', message: st.status === 'waiting' ? 'You are on the waiting list.' : st.status === 'expired' ? 'Your access window has ended.' : 'Your access has been turned off.', status: st.status } });
          return res.redirect('/waitlist');
        }
      }
    }
    if (p.startsWith('/api/') && !limiter.allow(id, !['GET', 'HEAD', 'OPTIONS'].includes(req.method))) {
      res.setHeader('Retry-After', '60');
      return res.status(429).json({ error: { kind: 'rate_limit', message: 'Too many requests. Please wait a minute.' } });
    }
    // Delete my account data: the whole workspace (brands, projects, keys, media, backups). Needs an explicit typed confirmation.
    if (req.method === 'DELETE' && p === '/api/account') {
      return express.json({ limit: '10kb' })(req, res, async () => {
        if (req.body?.confirm !== 'DELETE MY DATA') return res.status(400).json({ error: { kind: 'bad_request', message: 'Type DELETE MY DATA to confirm. This cannot be undone.' } });
        await spaces.remove(id);
        res.json({ deleted: true, note: 'Your Ovelle data is deleted. Your sign-in account itself is managed by Clerk.' });
      });
    }
    if (spaces.isDeleting(id)) {
      const msg = 'Your data is being deleted. Please wait a few seconds before signing in again.';
      if (p.startsWith('/api/')) return res.status(409).json({ error: { kind: 'conflict', message: msg } });
      return res.status(409).type('html').send(`<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="5"><title>Deleting your data</title><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 16px;color:#1f2430"><h1 style="font-size:1.25rem">Deleting your data</h1><p>${msg} This page checks again on its own.</p></body>`);
    }
    // Per-user storage cap (OVELLE_USER_STORAGE_MB, default 2048) so one person's uploads can't fill the server.
    // When the server disk is nearly full, uploads and new production are refused for everyone until space is freed.
    if (req.method === 'POST' && spaces.disk?.level === 'critical' && /^\/api\/(intel\/[^/]+\/media|studio\/[^/]+\/(projects|plans))/.test(p)) return res.status(507).json({ error: { kind: 'limit', message: 'The server is almost out of disk space, so new uploads and videos are paused. The operator has been alerted; please try again later.' } });
    // Generated media counts too: new projects, plans and retries are refused once the space is full, before anything is paid for.
    if (req.method === 'POST' && /^\/api\/studio\/[^/]+\/(projects|plans)(\/[^/]+\/(retry|retry-parts))?$/.test(p)) {
      const cap = Math.max(50, Number(process.env.OVELLE_USER_STORAGE_MB) || 2048) * 1024 * 1024;
      if (spaces.usage(id) > cap * 0.98) return res.status(413).json({ error: { kind: 'limit', message: `Your storage is full (${Math.round(cap / 1048576)} MB), so new videos and images can't be made. Delete old media or backups, then try again.` } });
    }
    if (req.method === 'POST' && /^\/api\/intel\/[^/]+\/media$/.test(p)) {
      const cap = Math.max(50, Number(process.env.OVELLE_USER_STORAGE_MB) || 2048) * 1024 * 1024;
      const incoming = Number(req.headers['content-length'] ?? 0);
      if (spaces.usage(id) + incoming > cap) return res.status(413).json({ error: { kind: 'limit', message: `Your storage is full (${Math.round(cap / 1048576)} MB). Delete old media or backups, then try again.` } });
    }
    // Shared-server guards: a user may not point a model provider at the server's own network, or download models onto it.
    // The server's own Ollama is the operator's machine, not the user's: connecting to it is off unless the operator opts in.
    if (req.method === 'POST' && p === '/api/local-ai/connect' && process.env.OVELLE_SHARED_LOCAL_AI !== '1') return res.status(403).json({ error: { kind: 'permission', message: 'Local AI on the server is turned off on a shared server. Add your own provider key instead.' } });
    if (req.method === 'POST' && p === '/api/local-ai/pull') return res.status(403).json({ error: { kind: 'permission', message: 'Downloading local models is turned off on a shared server.' } });
    if ((req.method === 'POST' && p === '/api/providers') || (req.method === 'PATCH' && /^\/api\/providers\/[^/]+$/.test(p))) {
      return express.json({ limit: '1mb' })(req, res, () => {
        const url = typeof req.body?.baseUrl === 'string' ? req.body.baseUrl : null;
        if (url && privateUrl(url)) return res.status(403).json({ error: { kind: 'permission', message: 'Provider addresses on a private network are not allowed on a shared server.' } });
        spaces.handle(id, req, res, next);
      });
    }
    spaces.handle(id, req, res, next);
  });

  return { app, spaces, access, async stop() { await spaces.stopAll(); access?.close(); } };
}

function privateUrl(raw: string): boolean {
  try {
    const h = new URL(raw).hostname.replace(/^\[|\]$/g, '').toLowerCase();
    return h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.internal') || h.endsWith('.local') || (net.isIP(h) !== 0 && isPrivateAddress(h));
  } catch { return true; }
}

/** Operator endpoints: only the sign-in ids listed in OVELLE_ADMIN_USERS. Same-origin and signed-in checks have already run. */
function adminApi(access: AccessStore, id: string, p: string, req: Request, res: Response) {
  if (!access.isAdmin(id)) return res.status(403).json({ error: { kind: 'permission', message: 'Not allowed.' } });
  const json = express.json({ limit: '10kb' });
  json(req, res, () => {
    const b = (req.body ?? {}) as Record<string, unknown>; const uid = typeof b.userId === 'string' && /^[A-Za-z0-9_-]{3,80}$/.test(b.userId) ? b.userId : null;
    if (req.method === 'GET' && p === '/admin/api/access') return res.json(access.list());
    if (req.method === 'POST' && p === '/admin/api/access/admit-next') return res.json(access.admitNext(typeof b.count === 'number' ? b.count : undefined));
    if (req.method === 'POST' && p === '/admin/api/access/admit' && uid) return res.json({ ok: access.admit(uid) });
    if (req.method === 'POST' && p === '/admin/api/access/revoke' && uid) return res.json({ ok: access.revoke(uid) });
    if (req.method === 'POST' && p === '/admin/api/access/extend' && uid && typeof b.days === 'number') return res.json({ ok: access.extend(uid, b.days) });
    return res.status(404).json({ error: { kind: 'missing_input', message: 'Unknown admin request.' } });
  });
}
