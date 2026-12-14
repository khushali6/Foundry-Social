import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { clerkFrontendApi, createMultiUserApp } from '../src/auth/multiUser.js';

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
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foundry-mu-'));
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
    expect((await call('/api/providers', { method: 'POST', as, body: { kind: 'openai_compatible', name: 'x', baseUrl: 'https://api.groq.com/openai/v1' } })).status).toBe(201);
    expect((await call('/api/local-ai/pull', { method: 'POST', as, body: { model: 'llama3' } })).status).toBe(403);
  });
});
