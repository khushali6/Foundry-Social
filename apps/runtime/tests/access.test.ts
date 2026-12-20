import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { createMultiUserApp } from '../src/auth/multiUser.js';
import { AccessStore, accessOptionsFromEnv } from '../src/auth/access.js';

const DAY = 86_400_000;
describe('AccessStore: cohorts of a fixed size with time windows', () => {
  let dir: string; let t = Date.parse('2030-01-01T00:00:00Z'); let s: AccessStore;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovelle-acc-')); t = Date.parse('2030-01-01T00:00:00Z'); s = new AccessStore(path.join(dir, 'access.db'), { slots: 3, days: 7, admins: ['admin_1'] }, () => t); });
  afterEach(() => { s.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const join = (n: number) => { for (let i = 1; i <= n; i++) { t += 1000; s.touch(`user_${String(i).padStart(2, '0')}`); } };

  it('queues people in order and reports a position', () => {
    join(5);
    expect(s.state('user_01')).toMatchObject({ status: 'waiting', position: 1, waiting: 5 });
    expect(s.state('user_05').position).toBe(5);
    expect(s.allowed('user_01')).toBe(false);
  });
  it('admits only up to the free slots, oldest first, and never beyond the limit', () => {
    join(5);
    const r = s.admitNext(); expect(r.admitted).toEqual(['user_01', 'user_02', 'user_03']); expect(r.slotsFree).toBe(0);
    expect(s.admitNext().admitted).toEqual([]); expect(s.admit('user_04')).toBe(false);
    expect(s.allowed('user_02')).toBe(true); expect(s.allowed('user_04')).toBe(false);
    expect(s.state('user_04').position).toBe(1);
  });
  it('ends each window after the set days and frees the slots for the next batch', () => {
    join(6); s.admitNext(); t += 6 * DAY; expect(s.state('user_01').daysLeft).toBe(1); expect(s.allowed('user_01')).toBe(true);
    t += 2 * DAY; expect(s.allowed('user_01')).toBe(false); expect(s.state('user_01').status).toBe('expired');
    const second = s.admitNext(); expect(second.admitted).toEqual(['user_04', 'user_05', 'user_06']); expect(second.batch).toBe(2);
    expect(s.allowed('user_01')).toBe(false); // an expired person does not get back in by signing in again
    s.touch('user_01'); expect(s.state('user_01').status).toBe('expired');
  });
  it('revokes, extends, and lets admins in without a place', () => {
    join(2); s.admitNext(1); expect(s.extend('user_01', 14)).toBe(true); expect(s.state('user_01').daysLeft).toBe(14); expect(s.extend('user_02', 5)).toBe(false); expect(s.extend('user_01', 0)).toBe(false);
    expect(s.revoke('user_01')).toBe(true); expect(s.allowed('user_01')).toBe(false); expect(s.allowed('admin_1')).toBe(true);
  });
  it('is off unless OVELLE_ACCESS_CONTROL=1 and reads sane limits', () => {
    expect(accessOptionsFromEnv({})).toBeNull();
    expect(accessOptionsFromEnv({ OVELLE_ACCESS_CONTROL: '1' })).toEqual({ slots: 20, days: 7, admins: [] });
    expect(accessOptionsFromEnv({ OVELLE_ACCESS_CONTROL: '1', OVELLE_ACCESS_SLOTS: '0', OVELLE_ACCESS_DAYS: 'x', OVELLE_ADMIN_USERS: 'a1, b2' })).toEqual({ slots: 20, days: 7, admins: ['a1', 'b2'] });
  });
});

describe('the gate in multi-user mode', () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const ORIGIN = 'http://127.0.0.1'; const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const token = (sub: string) => { const now = Math.floor(Date.now() / 1000); const body = `${b64({ alg: 'RS256', typ: 'JWT', kid: 'test', cat: 'cl_B7d4PD111AAA' })}.${b64({ sub, azp: ORIGIN, iat: now - 5, nbf: now - 5, exp: now + 60, iss: 'https://example.clerk.accounts.dev' })}`; return `${body}.${crypto.sign('RSA-SHA256', Buffer.from(body), privateKey).toString('base64url')}`; };
  let dir: string; let server: http.Server; let base: string; let mu: ReturnType<typeof createMultiUserApp>;
  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovelle-gate-'));
    const cfg = loadConfig({ dataDir: dir, dbPath: path.join(dir, 'x.db'), workspaceDir: path.join(dir, 'ws'), masterKey: 'test-master-key', webDist: null });
    mu = createMultiUserApp(cfg, { publicUrl: ORIGIN, publishableKey: `pk_test_${Buffer.from('example.clerk.accounts.dev$').toString('base64')}`, secretKey: null, jwtKey: publicKey.export({ type: 'spki', format: 'pem' }).toString(), clerkJsVersion: '5' }, { slots: 2, days: 7, admins: ['admin_1'] });
    server = mu.app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); await mu.stop(); fs.rmSync(dir, { recursive: true, force: true }); });
  const call = async (p: string, as: string, o: { method?: string; body?: unknown } = {}) => { const r = await fetch(base + p, { method: o.method ?? 'GET', redirect: 'manual', headers: { 'content-type': 'application/json', cookie: `__session=${token(as)}`, ...(o.method && o.method !== 'GET' ? { origin: ORIGIN } : {}) }, body: o.body ? JSON.stringify(o.body) : undefined }); const text = await r.text(); let json: any = null; try { json = JSON.parse(text); } catch { /* */ } return { status: r.status, json, location: r.headers.get('location') }; };

  it('keeps waiting people out, opens nothing for them, lets the admitted in, and shuts them out when the window ends', async () => {
    const a = await call('/api/brands', 'user_a'); expect(a.status).toBe(403); expect(a.json.error).toMatchObject({ kind: 'access', status: 'waiting' });
    expect((await call('/', 'user_b')).location).toBe('/waitlist');
    expect(mu.spaces.existing()).toEqual([]); // no workspace was created for anyone waiting
    expect((await call('/auth/access', 'user_a')).json).toMatchObject({ status: 'waiting', position: 1 });
    expect((await call('/auth/access', 'user_b')).json).toMatchObject({ position: 2 });
    // only the operator can admit
    expect((await call('/admin/api/access/admit-next', 'user_a', { method: 'POST', body: {} })).status).toBe(403);
    const r = await call('/admin/api/access/admit-next', 'admin_1', { method: 'POST', body: { count: 1 } }); expect(r.json.admitted).toEqual(['user_a']);
    expect((await call('/api/brands', 'user_a')).status).toBe(200);
    expect((await call('/api/brands', 'user_b')).status).toBe(403);
    // one place is taken by user_a, so only one more fits; user_a's data stays apart from user_b's
    await call('/admin/api/access/admit', 'admin_1', { method: 'POST', body: { userId: 'user_b' } });
    expect((await call('/api/brands', 'user_b')).status).toBe(200);
    // the window ends: blocked from the app, but may still export and delete their own data
    mu.access!.extend('user_a', 1); (mu.access as any).now = () => Date.now() + 2 * DAY;
    const x = await call('/api/brands', 'user_a'); expect(x.status).toBe(403); expect(x.json.error.status).toBe('expired');
    expect((await call('/api/data/export', 'user_a')).status).not.toBe(403);
    expect((await call('/admin/api/access', 'admin_1')).json.members.map((m: any) => m.status).sort()).toEqual(['active', 'expired']);
  });
  it('is not applied when access control is off', async () => {
    const cfg = loadConfig({ dataDir: dir + '-b', dbPath: path.join(dir, 'y.db'), workspaceDir: path.join(dir, 'ws2'), masterKey: 'test-master-key', webDist: null });
    const open = createMultiUserApp(cfg, { publicUrl: ORIGIN, publishableKey: `pk_test_${Buffer.from('example.clerk.accounts.dev$').toString('base64')}`, secretKey: null, jwtKey: publicKey.export({ type: 'spki', format: 'pem' }).toString(), clerkJsVersion: '5' }, null);
    const s2 = open.app.listen(0, '127.0.0.1'); await new Promise((r) => s2.once('listening', r));
    const r = await fetch(`http://127.0.0.1:${(s2.address() as AddressInfo).port}/api/brands`, { headers: { cookie: `__session=${token('user_z')}` } });
    expect(r.status).toBe(200); s2.closeAllConnections(); await new Promise((res) => s2.close(res)); await open.stop();
  });
});
