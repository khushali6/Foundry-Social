import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { createMultiUserApp } from '../src/auth/multiUser.js';

let dir: string; let server: http.Server; let base: string; let mu: ReturnType<typeof createMultiUserApp>;
beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foundry-mu-'));
  const cfg = loadConfig({ dataDir: dir, dbPath: path.join(dir, 'x.db'), workspaceDir: path.join(dir, 'ws'), masterKey: 'test-master-key', webDist: null });
  mu = createMultiUserApp(cfg, { publicUrl: 'http://127.0.0.1', google: { id: 'g', secret: 's' }, github: null, passwordSignup: true, allowedEmails: [] });
  server = mu.app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); await mu.stop(); fs.rmSync(dir, { recursive: true, force: true }); });

const call = async (p: string, opts: { method?: string; body?: unknown; cookie?: string; origin?: string } = {}) => {
  const r = await fetch(base + p, { method: opts.method ?? 'GET', redirect: 'manual', headers: { 'content-type': 'application/json', ...(opts.cookie ? { cookie: opts.cookie } : {}), ...(opts.origin ? { origin: opts.origin } : {}) }, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
  const text = await r.text(); let json: any = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, json, cookie: (r.headers.get('set-cookie') ?? '').split(';')[0], location: r.headers.get('location') };
};
const signup = async (email: string) => { const r = await call('/auth/signup', { method: 'POST', body: { email, password: 'correct horse battery', name: email } }); expect(r.status).toBe(200); return r.cookie; };

describe('multi-user mode', () => {
  it('requires sign-in for the API and app', async () => {
    expect((await call('/api/brands')).status).toBe(401);
    const page = await call('/');
    expect(page.status).toBe(302); expect(page.location).toBe('/login');
    expect((await call('/auth/me')).status).toBe(401);
  });

  it('gives every user a separate workspace', async () => {
    const a = await signup('a@example.com'); const b = await signup('b@example.com');
    expect((await call('/api/brands', { method: 'POST', cookie: a, body: { name: 'Alpha Coffee' } })).status).toBe(201);
    const listA = await call('/api/brands', { cookie: a }); const listB = await call('/api/brands', { cookie: b });
    expect(listA.json.brands.map((x: any) => x.name)).toContain('Alpha Coffee');
    expect(listB.json.brands.map((x: any) => x.name)).not.toContain('Alpha Coffee');
    expect((await call('/auth/me', { cookie: b })).json.user.email).toBe('b@example.com');
  });

  it('checks passwords, refuses duplicates and ends sessions on logout', async () => {
    const c = await signup('c@example.com');
    expect((await call('/auth/signup', { method: 'POST', body: { email: 'C@example.com', password: 'another password' } })).status).toBe(409);
    expect((await call('/auth/login', { method: 'POST', body: { email: 'c@example.com', password: 'wrong password!!' } })).status).toBe(401);
    expect((await call('/auth/login', { method: 'POST', body: { email: 'c@example.com', password: 'correct horse battery' } })).status).toBe(200);
    expect((await call('/auth/signup', { method: 'POST', body: { email: 'd@example.com', password: 'short' } })).status).toBe(400);
    await call('/auth/logout', { method: 'POST', cookie: c });
    expect((await call('/api/brands', { cookie: c })).status).toBe(401);
  });

  it('refuses cross-site writes and bad OAuth state', async () => {
    const a = await signup('e@example.com');
    expect((await call('/api/brands', { method: 'POST', cookie: a, origin: 'https://evil.example', body: { name: 'x' } })).status).toBe(403);
    const start = await call('/auth/google/start');
    expect(start.status).toBe(302); expect(start.location).toContain('accounts.google.com');
    const cb = await call('/auth/google/callback?state=forged&code=x');
    expect(cb.location).toContain('/login?error=');
  });

  it('blocks private provider addresses and model downloads', async () => {
    const a = await signup('g@example.com');
    expect((await call('/api/providers', { method: 'POST', cookie: a, body: { kind: 'openai_compatible', name: 'x', baseUrl: 'http://169.254.169.254/v1' } })).status).toBe(403);
    expect((await call('/api/providers', { method: 'POST', cookie: a, body: { kind: 'openai_compatible', name: 'x', baseUrl: 'http://localhost:11434/v1' } })).status).toBe(403);
    expect((await call('/api/providers', { method: 'POST', cookie: a, body: { kind: 'openai_compatible', name: 'x', baseUrl: 'https://api.groq.com/openai/v1' } })).status).toBe(201);
    expect((await call('/api/local-ai/pull', { method: 'POST', cookie: a, body: { model: 'llama3' } })).status).toBe(403);
  });

  it('linking a verified Google login removes a pre-registered password', async () => {
    await signup('f@example.com');
    const u = mu.auth.upsertOAuth('google', 'g-123', 'f@example.com', 'F', null, true);
    expect(u?.email).toBe('f@example.com');
    expect((await call('/auth/login', { method: 'POST', body: { email: 'f@example.com', password: 'correct horse battery' } })).status).toBe(401);
  });
});
