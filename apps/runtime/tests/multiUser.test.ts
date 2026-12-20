import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { clerkFrontendApi, createMultiUserApp, Workspaces } from '../src/auth/multiUser.js';
import { renderQueue, withRender } from '../src/media/renderGate.js';
import { moveSpace } from '../src/auth/moveSpace.js';

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const ORIGIN = 'http://127.0.0.1';
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
/** A session token shaped like Clerk's: RS256, sub = user id, azp = our origin. */
function token(sub: string, o: { azp?: string; exp?: number; key?: crypto.KeyObject } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: 'RS256', typ: 'JWT', kid: 'test', cat: 'cl_B7d4PD111AAA' })}.${b64({ sub, azp: o.azp ?? ORIGIN, iat: now - 5, nbf: now - 5, exp: o.exp ?? now + 60, iss: 'https://example.clerk.accounts.dev', sid: 'sess_1' })}`;
  return `${body}.${crypto.sign('RSA-SHA256', Buffer.from(body), o.key ?? privateKey).toString('base64url')}`;
}
const PK = `pk_test_${Buffer.from('example.clerk.accounts.dev$').toString('base64')}`;

let dir: string; let server: http.Server; let base: string; let mu: ReturnType<typeof createMultiUserApp>;
beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovelle-mu-'));
  const cfg = loadConfig({ dataDir: dir, dbPath: path.join(dir, 'x.db'), workspaceDir: path.join(dir, 'ws'), masterKey: 'test-master-key', webDist: null });
  mu = createMultiUserApp(cfg, { publicUrl: ORIGIN, publishableKey: PK, secretKey: null, jwtKey: publicKey.export({ type: 'spki', format: 'pem' }).toString(), clerkJsVersion: '5' });
  server = mu.app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); await mu.stop(); fs.rmSync(dir, { recursive: true, force: true }); });

const call = async (p: string, opts: { method?: string; body?: unknown; as?: string; tok?: string; origin?: string } = {}) => {
  const t = opts.tok ?? (opts.as ? token(opts.as) : undefined);
  const r = await fetch(base + p, { method: opts.method ?? 'GET', redirect: 'manual', headers: { 'content-type': 'application/json', ...(t ? { cookie: `__session=${t}` } : {}), ...(opts.origin ? { origin: opts.origin } : {}) }, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
  const text = await r.text(); let json: any = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, json, location: r.headers.get('location') };
};

describe('multi-user mode (Clerk sign-in)', () => {
  it('requires a valid Clerk session for the API and app', async () => {
    expect((await call('/api/brands')).status).toBe(401);
    const page = await call('/'); expect(page.status).toBe(302); expect(page.location).toBe('/login');
    const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
    expect((await call('/api/brands', { tok: token('user_a', { key: other }) })).status).toBe(401);
    expect((await call('/api/brands', { tok: token('user_a', { exp: Math.floor(Date.now() / 1000) - 120 }) })).status).toBe(401);
    expect((await call('/api/brands', { tok: token('user_a', { azp: 'https://evil.example' }) })).status).toBe(401);
    expect((await call('/auth/me', { as: 'user_a' })).json.userId).toBe('user_a');
    const hz = await call('/healthz'); expect(hz.status).toBe(200); expect(hz.json).toEqual({ ok: true }); // host health check: no sign-in, no data
    expect((await call('/auth/config')).json.clerk.scriptUrl).toContain('example.clerk.accounts.dev');
    expect(clerkFrontendApi(PK)).toBe('example.clerk.accounts.dev');
  });

  it('gives every user a separate workspace', async () => {
    expect((await call('/api/brands', { method: 'POST', as: 'user_a', body: { name: 'Alpha Coffee' } })).status).toBe(201);
    expect((await call('/api/brands', { as: 'user_a' })).json.brands.map((x: any) => x.name)).toContain('Alpha Coffee');
    expect((await call('/api/brands', { as: 'user_b' })).json.brands.map((x: any) => x.name)).not.toContain('Alpha Coffee');
  });

  it('refuses cross-site writes', async () => {
    expect((await call('/api/brands', { method: 'POST', as: 'user_e', origin: 'https://evil.example', body: { name: 'x' } })).status).toBe(403);
  });

  it('blocks private provider addresses and model downloads', async () => {
    const as = 'user_g';
    expect((await call('/api/providers', { method: 'POST', as, body: { kind: 'openai_compatible', name: 'x', baseUrl: 'http://169.254.169.254/v1' } })).status).toBe(403);
    expect((await call('/api/providers', { method: 'POST', as, body: { kind: 'openai_compatible', name: 'x', baseUrl: 'http://localhost:11434/v1' } })).status).toBe(403);
    // other spellings of the same path must not get past the guard and still reach the handler
    for (const p of ['/API/providers', '/api/Providers', '/api/providers/', '//api/providers']) expect((await call(p, { method: 'POST', as, body: { kind: 'openai_compatible', name: 'x', baseUrl: 'http://169.254.169.254/v1' } })).status).not.toBe(201);
    expect((await call('/API/local-ai/pull', { method: 'POST', as, body: { model: 'llama3.1' } })).status).not.toBe(200);
    expect((await call('/api/providers', { method: 'POST', as, body: { kind: 'openai_compatible', name: 'x', baseUrl: 'https://api.groq.com/openai/v1' } })).status).toBe(201);
    expect((await call('/api/local-ai/pull', { method: 'POST', as, body: { model: 'llama3' } })).status).toBe(403);
  });

  it('closes idle workspaces and reopens them on the next request', async () => {
    expect((await call('/api/brands', { method: 'POST', as: 'user_i', body: { name: 'Idle Co' } })).status).toBe(201);
    expect(mu.spaces.loaded()).toContain('user_i');
    const sp = mu.spaces as unknown as { idleMs: number }; sp.idleMs = 0;
    await mu.spaces.sweep();
    expect(mu.spaces.loaded()).not.toContain('user_i');
    expect((await call('/api/brands', { as: 'user_i' })).json.brands.map((x: any) => x.name)).toContain('Idle Co');
    expect(mu.spaces.loaded()).toContain('user_i');
  });

  it('keeps a workspace with due background work open', async () => {
    await call('/api/brands', { as: 'user_w' });
    const ws = (mu.spaces as unknown as { live: Map<string, { ovelle: { db: any; cfg: { dbPath: string } } }> }).live.get('user_w')!;
    const now = new Date().toISOString();
    ws.ovelle.db.prepare("INSERT INTO jobs (id,kind,payload,status,run_after,created_at,updated_at) VALUES ('j1','noop','{}','queued',?,?,?)").run(now, now, now);
    expect(Workspaces.hasPendingWork(ws.ovelle.cfg.dbPath, true)).toBe(true);
  });

  it('wakes a workspace whose scheduled post has missed its slot', async () => {
    await call('/api/brands', { as: 'user_late' });
    const ws = (mu.spaces as unknown as { live: Map<string, { ovelle: { db: any; cfg: { dbPath: string } } }> }).live.get('user_late')!;
    const now = new Date().toISOString(); const old = new Date(Date.now() - 3600_000).toISOString();
    expect(Workspaces.hasPendingWork(ws.ovelle.cfg.dbPath, true)).toBe(false);
    ws.ovelle.db.pragma('foreign_keys = OFF');
    ws.ovelle.db.prepare("INSERT INTO publishing_jobs (id, brand_id, draft_id, account_id, platform, scheduled_for, status, created_at, updated_at) VALUES ('pjw','b','d','a','tiktok',?,'awaiting_approval',?,?)").run(old, now, now);
    expect(Workspaces.hasPendingWork(ws.ovelle.cfg.dbPath, true)).toBe(true);
    ws.ovelle.db.prepare("UPDATE publishing_jobs SET error='Missed its slot: x' WHERE id='pjw'").run();
    expect(Workspaces.hasPendingWork(ws.ovelle.cfg.dbPath, true)).toBe(false);
  });

  it("never lets one user reach another user's records, files or keys", async () => {
    // User A builds up real data: a brand, a saved key, a provider key, an uploaded photo and a project.
    const brand = (await call('/api/brands', { method: 'POST', as: 'user_aa', body: { name: 'Secret Alpha Brand' } })).json;
    const b = brand.id ?? brand.brand?.id; expect(b).toBeTruthy();
    const FAKE = 'gsk_FAKE_test_value_0123456789abcdef';
    expect((await call('/api/env', { method: 'PUT', as: 'user_aa', body: { values: { GROQ_API_KEY: FAKE } } })).status).toBe(200);
    const prov = (await call('/api/providers', { method: 'POST', as: 'user_aa', body: { kind: 'openai_compatible', name: 'Mine', baseUrl: 'https://api.groq.com/openai/v1', apiKey: 'sk-FAKE-provider-key-987654321' } })).json;
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    const up = await fetch(`${base}/api/intel/${b}/media`, { method: 'POST', headers: { cookie: `__session=${token('user_aa')}`, 'content-type': 'image/png', 'x-filename': 'a.png', origin: ORIGIN }, body: png });
    const media = await up.json() as any; const mediaId = media.id ?? media.asset?.id ?? media.media?.id;
    // No AI model is set up in this test, so put A's project in A's database directly.
    const projectId = 'proj_alpha_secret';
    const wsA = (mu.spaces as unknown as { live: Map<string, { ovelle: { db: any } }> }).live.get('user_aa')!;
    const nowIso = new Date().toISOString();
    wsA.ovelle.db.prepare("INSERT INTO creative_projects (id,brand_id,title,request,status,stage,workflow_id,idempotency_key,budget_usd,plan_item_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)").run(projectId, b, 'Secret Alpha Brand launch', '{}', 'awaiting_approval', 'approval', null, null, 5, null, nowIso, nowIso);
    expect(up.status).toBe(201); expect(mediaId).toBeTruthy();
    expect((await call(`/api/studio/${b}/projects/${projectId}`, { as: 'user_aa' })).status).toBe(200);
    expect((await call(`/api/intel/${b}/media/${mediaId}/file`, { as: 'user_aa' })).status).toBe(200);

    // A can see their own data, and nothing A owns ever echoes a saved key back.
    const own = JSON.stringify([(await call('/api/env', { as: 'user_aa' })).json, (await call('/api/providers', { as: 'user_aa' })).json, (await call(`/api/brands/${b}`, { as: 'user_aa' })).json]);
    expect(own).toContain('Secret Alpha Brand');
    expect(own).not.toContain(FAKE); expect(own).not.toContain('sk-FAKE-provider-key-987654321');

    // User B tries A's ids on every kind of route, and tries to claim to be A in headers, query and body.
    const spoof = { 'x-user-id': 'user_aa', 'x-clerk-user-id': 'user_aa', 'x-forwarded-user': 'user_aa' };
    const tries: [string, string, unknown?][] = [
      ['GET', `/api/brands/${b}`], ['PATCH', `/api/brands/${b}`, { name: 'hijack' }], ['DELETE', `/api/brands/${b}`],
      ['GET', `/api/intel/${b}/media`], ['GET', `/api/intel/${b}/media/${mediaId}/file`], ['DELETE', `/api/intel/${b}/media/${mediaId}`],
      ['GET', `/api/studio/${b}/projects`], ['GET', `/api/studio/${b}/projects/${projectId}`], ['GET', `/api/studio/${b}/projects/${projectId}/runlog`],
      ['POST', `/api/studio/${b}/projects/${projectId}/cancel`, {}], ['GET', `/api/intel/${b}/export/content`],
      ['GET', `/api/providers/${prov?.id ?? 'x'}/models`], ['PATCH', `/api/providers/${prov?.id ?? 'x'}`, { name: 'hijack' }], ['DELETE', `/api/providers/${prov?.id ?? 'x'}`],
      ['GET', `/api/brands?userId=user_aa`], ['POST', '/api/brands', { name: 'B brand', userId: 'user_aa', ownerId: 'user_aa' }],
    ];
    for (const [method, p, body] of tries) {
      const r = await fetch(base + p, { method, redirect: 'manual', headers: { 'content-type': 'application/json', cookie: `__session=${token('user_bb')}`, origin: ORIGIN, ...spoof }, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await r.text();
      expect(text, `${method} ${p}`).not.toContain('Secret Alpha Brand');
      expect(text).not.toContain(FAKE); expect(text).not.toContain('sk-FAKE-provider-key');
      // Reads and changes of A's ids fail; a delete of an id that doesn't exist in B's space is a harmless no-op.
      if (method !== 'DELETE' && (!p.startsWith('/api/brands') || p.includes(b))) expect(r.status, `${method} ${p}`).toBeGreaterThanOrEqual(400);
    }
    expect((await call('/api/providers', { as: 'user_aa' })).json.providers.map((x: any) => x.name)).toContain('Mine');
    expect((await call(`/api/intel/${b}/media`, { as: 'user_aa' })).status).toBe(200);
    const env = (await call('/api/env', { as: 'user_bb' })).json;
    expect(JSON.stringify(env)).not.toContain(FAKE);
    expect((await call('/api/providers', { as: 'user_bb' })).json.providers?.map((x: any) => x.name) ?? []).not.toContain('Mine');
    // B's write landed in B's own space, not A's; A's data is untouched.
    expect((await call('/api/brands', { as: 'user_aa' })).json.brands.map((x: any) => x.name)).toEqual(['Secret Alpha Brand']);
    expect(fs.existsSync(path.join(dir, 'users', 'user_bb', 'ovelle.db'))).toBe(true);
    // A's whole-space export is A's only, and the saved key is not in it in plain text.
    const exp = await fetch(`${base}/api/data/export`, { headers: { cookie: `__session=${token('user_bb')}` } });
    const zip = Buffer.from(await exp.arrayBuffer()).toString('latin1');
    expect(zip).not.toContain('Secret Alpha Brand'); expect(zip).not.toContain(FAKE);
  });

  it('refuses user ids that could escape the data folder', async () => {
    for (const bad of ['../etc', 'a/b', '..', 'x'.repeat(90)]) {
      const r = await call('/api/brands', { tok: token(bad) });
      expect(r.status).toBe(403);
    }
    expect(fs.readdirSync(path.join(dir)).filter((d) => d === 'etc')).toEqual([]);
  });

  it('turns off the server-side local AI on a shared server', async () => {
    expect((await call('/api/local-ai/connect', { method: 'POST', as: 'user_l', body: { model: 'llama3' } })).status).toBe(403);
  });

  it('keeps a space locked while it is being deleted, so nothing reopens it', async () => {
    await call('/api/brands', { method: 'POST', as: 'user_del', body: { name: 'Gone Co' } });
    const sp = mu.spaces;
    const p = sp.remove('user_del', 400);
    expect(sp.isDeleting('user_del')).toBe(true);
    expect(() => sp.get('user_del')).toThrow(/being deleted/);
    await p;
    // A late write from work that was already running when the space stopped.
    fs.mkdirSync(path.join(dir, 'users', 'user_del', 'workspace'), { recursive: true }); fs.writeFileSync(path.join(dir, 'users', 'user_del', 'workspace', 'late.mp4'), 'x');
    expect((await call('/api/brands', { as: 'user_del' })).status).toBe(409);
    await new Promise((r) => setTimeout(r, 300));
    expect(fs.existsSync(path.join(dir, 'users', 'user_del'))).toBe(false);
    expect(sp.isDeleting('user_del')).toBe(false);
    expect((await call('/api/brands', { as: 'user_del' })).json.brands).toEqual([]);
    expect(fs.readdirSync(path.join(dir, 'users')).filter((d) => d.startsWith('.trash'))).toEqual([]);
  });

  it('moves a duplicate sign-in to the right account, and never merges two people', async () => {
    await call('/api/brands', { method: 'POST', as: 'user_dup_email', body: { name: 'Dup Co' } });
    await call('/api/brands', { as: 'user_dup_google' }); // opened once, nothing made in it
    await call('/api/brands', { method: 'POST', as: 'user_someone', body: { name: 'Someone Else' } });
    await mu.stop();
    expect(() => moveSpace(dir, 'user_dup_email', 'user_someone')).toThrow(/already has its own data/);
    expect(() => moveSpace(dir, '../x', 'user_dup_google')).toThrow();
    expect(moveSpace(dir, 'user_dup_email', 'user_dup_google')).toEqual({ moved: true, replacedEmpty: true });
    expect(fs.existsSync(path.join(dir, 'users', 'user_dup_email'))).toBe(false);
    expect((await call('/api/brands', { as: 'user_dup_google' })).json.brands.map((x: any) => x.name)).toEqual(['Dup Co']);
    expect((await call('/api/brands', { as: 'user_someone' })).json.brands.map((x: any) => x.name)).toEqual(['Someone Else']);
  });

  it('limits requests per user', async () => {
    let last = 0;
    for (let i = 0; i < 125; i++) last = (await call('/api/brands', { method: 'POST', as: 'user_r', body: { name: `B${i}` } })).status;
    expect(last).toBe(429);
    expect((await call('/api/brands', { as: 'user_other' })).status).toBe(200);
  });
});

describe('render queue', () => {
  it('never runs more renders at once than the limit', async () => {
    const { limit } = renderQueue(); let peak = 0; let now = 0;
    await Promise.all(Array.from({ length: limit + 4 }, () => withRender(async () => { now++; peak = Math.max(peak, now); await new Promise((r) => setTimeout(r, 15)); now--; })));
    expect(peak).toBe(limit); expect(renderQueue().active).toBe(0);
  });

  it('deletes only my own data, and only after a typed confirmation', async () => {
    await call('/api/brands', { method: 'POST', as: 'user_alice', body: { name: 'Alice Co' } });
    await call('/api/brands', { method: 'POST', as: 'user_bob', body: { name: 'Bob Co' } });
    expect((await call('/api/account', { method: 'DELETE', as: 'user_alice', body: {} })).status).toBe(400);
    expect(fs.existsSync(path.join(dir, 'users', 'user_alice'))).toBe(true);
    const r = await call('/api/account', { method: 'DELETE', as: 'user_alice', body: { confirm: 'DELETE MY DATA' } });
    expect(r.status).toBe(200);
    expect(fs.existsSync(path.join(dir, 'users', 'user_alice'))).toBe(false);
    expect((await call('/api/brands', { as: 'user_bob' })).json.brands.map((b: any) => b.name)).toEqual(['Bob Co']);
    // Locked for a short grace period while late writes are swept, then a fresh empty space.
    expect((await call('/api/brands', { as: 'user_alice' })).status).toBe(409);
  });

  it('refuses uploads past the per-user storage cap', async () => {
    process.env.OVELLE_USER_STORAGE_MB = '50';
    try {
      const b = (await call('/api/brands', { method: 'POST', as: 'user_carol', body: { name: 'Carol Co' } })).json;
      const id = b.id ?? b.brand?.id;
      fs.writeFileSync(path.join(dir, 'users', 'user_carol', 'big.bin'), Buffer.alloc(51 * 1024 * 1024));
      const r = await fetch(`${base}/api/intel/${id}/media`, { method: 'POST', headers: { cookie: `__session=${token('user_carol')}`, 'content-type': 'image/png', 'x-filename': 'a.png' }, body: Buffer.alloc(100) });
      expect(r.status).toBe(413);
      // Generated media counts too: a full space can't start a new project.
      const p = await call(`/api/studio/${id}/projects`, { method: 'POST', as: 'user_carol', body: {} });
      expect(p.status).toBe(413);
    } finally { delete process.env.OVELLE_USER_STORAGE_MB; }
  });
});
