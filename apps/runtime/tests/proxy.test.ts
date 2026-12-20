import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { createMultiUserApp } from '../src/auth/multiUser.js';

/**
 * The shape of the real deployment: the browser talks to a Vercel address, Vercel forwards /api, /auth and /admin/api to
 * the server under the SERVER's own host name, and the server's public address (OVELLE_PUBLIC_URL) is the Vercel one.
 * These requests are made the way that proxy makes them: another Host header, the Vercel Origin, a live event stream.
 */
const VERCEL = 'https://ovelle-app.vercel.app';
const SERVER_HOST = 'api.contabo.example';

describe('behind the Vercel proxy', () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const token = (sub: string, azp = VERCEL) => { const now = Math.floor(Date.now() / 1000); const body = `${b64({ alg: 'RS256', typ: 'JWT', kid: 'test', cat: 'cl_B7d4PD111AAA' })}.${b64({ sub, azp, iat: now - 5, nbf: now - 5, exp: now + 300, iss: 'https://example.clerk.accounts.dev' })}`; return `${body}.${crypto.sign('RSA-SHA256', Buffer.from(body), privateKey).toString('base64url')}`; };
  let dir: string; let server: http.Server; let port: number; let mu: ReturnType<typeof createMultiUserApp>; let prevHosts: string | undefined;

  beforeAll(async () => {
    prevHosts = process.env.OVELLE_ALLOWED_HOSTS; process.env.OVELLE_ALLOWED_HOSTS = SERVER_HOST;
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovelle-proxy-'));
    const cfg = loadConfig({ dataDir: dir, dbPath: path.join(dir, 'x.db'), workspaceDir: path.join(dir, 'ws'), masterKey: 'test-master-key', webDist: null });
    mu = createMultiUserApp(cfg, { publicUrl: VERCEL, publishableKey: `pk_test_${Buffer.from('example.clerk.accounts.dev$').toString('base64')}`, secretKey: null, jwtKey: publicKey.export({ type: 'spki', format: 'pem' }).toString(), clerkJsVersion: '5' }, null);
    server = mu.app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r)); port = (server.address() as AddressInfo).port;
  });
  afterAll(async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); await mu.stop(); fs.rmSync(dir, { recursive: true, force: true }); if (prevHosts === undefined) delete process.env.OVELLE_ALLOWED_HOSTS; else process.env.OVELLE_ALLOWED_HOSTS = prevHosts; });

  const req = (p: string, o: { method?: string; host?: string; origin?: string; as?: string; body?: unknown; azp?: string } = {}) => new Promise<{ status: number; headers: http.IncomingHttpHeaders; text: string }>((resolve, reject) => {
    const data = o.body ? JSON.stringify(o.body) : undefined;
    const r = http.request({ host: '127.0.0.1', port, path: p, method: o.method ?? 'GET', headers: { host: o.host ?? SERVER_HOST, ...(o.origin ? { origin: o.origin } : {}), ...(o.as ? { cookie: `__session=${token(o.as, o.azp)}` } : {}), ...(data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {}) } }, (res) => { let text = ''; res.on('data', (c) => (text += c)); res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, text })); });
    r.on('error', reject); if (data) r.write(data); r.end();
  });

  it('answers the health check under the server host name', async () => { expect((await req('/healthz')).status).toBe(200); });

  it('serves a signed-in user under the server host and never lets a shared cache keep the reply', async () => {
    const r = await req('/api/brands', { as: 'user_a', origin: VERCEL });
    expect(r.status).toBe(200); expect(r.headers['cache-control']).toBe('no-store');
    expect((await req('/auth/me', { as: 'user_a' })).headers['cache-control']).toBe('no-store');
  });

  it('accepts writes from the Vercel origin and refuses any other origin', async () => {
    expect((await req('/api/brands', { method: 'POST', as: 'user_a', origin: VERCEL, body: { name: 'Alpha' } })).status).toBe(201);
    expect((await req('/api/brands', { method: 'POST', as: 'user_a', origin: 'https://evil.example', body: { name: 'X' } })).status).toBe(403);
  });

  it('rejects a sign-in token issued for some other site', async () => {
    expect((await req('/api/brands', { as: 'user_a', azp: 'https://evil.example' })).status).toBe(401);
  });

  it('rejects a Host header the operator did not list', async () => {
    const r = await req('/api/brands', { as: 'user_a', host: 'attacker.example' });
    expect(r.status).toBeGreaterThanOrEqual(400);
  });

  it('keeps one user\'s data out of another\'s view', async () => {
    const r = await req('/api/brands', { as: 'user_b', origin: VERCEL }); expect(r.status).toBe(200);
    expect(JSON.parse(r.text).brands).toEqual([]);
  });

  it('streams live events right away and keeps the connection open', async () => {
    const got = await new Promise<string>((resolve, reject) => {
      const r = http.request({ host: '127.0.0.1', port, path: '/api/events/stream?after=0', headers: { host: SERVER_HOST, cookie: `__session=${token('user_a')}` } }, (res) => {
        expect(res.headers['content-type']).toContain('text/event-stream'); expect(res.headers['x-accel-buffering']).toBe('no');
        res.once('data', (c) => { resolve(String(c)); r.destroy(); });
      });
      r.on('error', (e) => { if ((e as NodeJS.ErrnoException).code !== 'ECONNRESET') reject(e); }); r.setTimeout(3000, () => { r.destroy(); reject(new Error('no event data within 3 s')); }); r.end();
    });
    expect(got).toContain('retry:');
  });
});
