import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '../src/db/database.js';
import { SecretBox } from '../src/security/crypto.js';
import { AuditLog } from '../src/services/audit.js';
import { HiggsfieldAccount } from '../src/services/higgsfieldAccount.js';
import { ALLOWED_TOOLS, HiggsfieldMcp, checkArgs, videoParams } from '../src/media/higgsfieldMcp.js';

const U1 = '11111111-1111-4111-8111-111111111111'; const J1 = '22222222-2222-4222-8222-222222222222';

describe('Higgsfield MCP: the fixed tool list', () => {
  it('allows exactly nine tools', () => { expect([...ALLOWED_TOOLS].sort()).toEqual(['balance', 'estimate_video_cost', 'generate_video_batch', 'job_status', 'jobs_wait', 'list_workspaces', 'media_import_url', 'models_explore', 'select_workspace']); });

  it('refuses every other tool before any request is made', async () => {
    let calls = 0; const f = (async () => { calls++; return new Response('{}'); }) as unknown as typeof fetch;
    const c = new HiggsfieldMcp({ access: async () => 't', refresh: async () => 't' }, f);
    for (const t of ['publish_website', 'meta_ads_write', 'tiktok_publish', 'delete_project', 'gpu_rent', 'sandbox_exec', 'confirm_billing_purchase', 'share_project', 'use_higgsfield', 'generate_video', 'constructor', '__proto__']) await expect(c.call(t, {})).rejects.toThrow(/not available/);
    expect(calls).toBe(0);
  });

  it('never sends the switches that change how Higgsfield charges, nor any unknown field', () => {
    for (const k of ['use_unlim', 'use_free_gens', 'use_credits', 'continue_usage_limit', 'use_free_upscale', 'folder_id', 'preset_id', 'run_id', 'drama_ads_id', 'get_cost', 'draft', 'anything_else']) {
      expect(() => videoParams({ prompt: 'a calm shot', [k]: true })).toThrow(/not allowed/);
    }
  });

  it('takes plain text only: no sandbox/preset references, no other models, no editing or 4k', () => {
    expect(() => videoParams({ prompt: { ref: 'sandbox:/home/user/x#/p' } })).toThrow();
    expect(() => videoParams({ prompt: 'x', model: 'kling_4_5_preview' })).toThrow();
    expect(() => videoParams({ prompt: 'x', mode: 'video_edit' })).toThrow();
    expect(() => videoParams({ prompt: 'x', resolution: '4k' })).toThrow();
    expect(() => videoParams({ prompt: 'x', count: 3 })).toThrow(/count must be 1/);
    expect(() => videoParams({ prompt: 'x', medias: [{ value: 'https://evil.example/a.png', role: 'image_references' }] })).toThrow(/media id/);
    expect(videoParams({ prompt: 'x', duration: 5, aspect_ratio: '9:16', medias: [{ value: U1, role: 'image_references' }] })).toEqual({ model: 'auto', prompt: 'x', count: 1, duration: 5, aspect_ratio: '9:16', medias: [{ value: U1, role: 'image_references' }] });
  });

  it('a quote reference travels alone', () => {
    expect(videoParams({ ref: 'quote:yhI1zYRvO1GDuu3-n2YmIQ' })).toEqual({ ref: 'quote:yhI1zYRvO1GDuu3-n2YmIQ' });
    expect(() => videoParams({ ref: 'quote:yhI1zYRvO1GDuu3-n2YmIQ', use_credits: true })).toThrow();
    expect(() => videoParams({ ref: 'sandbox:/etc/passwd' })).toThrow();
  });

  it('checks the other tools’ arguments', () => {
    expect(() => checkArgs('balance', { x: 1 })).toThrow();
    expect(() => checkArgs('select_workspace', { workspace_id: 'not-an-id' })).toThrow();
    expect(checkArgs('models_explore', { action: 'list', type: 'audio', limit: 5 })).toEqual({ action: 'list', type: 'video', limit: 5 }); // video only
    expect(() => checkArgs('generate_video_batch', { requests: [] })).toThrow();
    expect(() => checkArgs('generate_video_batch', { requests: Array.from({ length: 13 }, (_, i) => ({ index: i, params: { prompt: 'x' } })) })).toThrow();
    expect(() => checkArgs('jobs_wait', { jobs: [{ index: 0, job_id: J1 }], timeout_seconds: 60 })).toThrow();
    expect(() => checkArgs('job_status', { jobId: '../x' })).toThrow();
    expect(() => checkArgs('media_import_url', { url: 'http://x.example/a.png' })).toThrow(/https/);
    expect(() => checkArgs('media_import_url', { url: 'https://user:pw@x.example/a.png' })).toThrow();
    expect(checkArgs('generate_video_batch', { requests: [{ index: 0, params: { prompt: 'x' } }] })).toEqual({ requests: [{ index: 0, params: { model: 'auto', prompt: 'x', count: 1 } }] });
  });
});

const sse = (id: number, result: unknown) => new Response(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id, result })}\n\n`, { headers: { 'content-type': 'text/event-stream', 'mcp-session-id': 's1' } });
describe('Higgsfield MCP client', () => {
  it('initialises once, reads results from a stream, and sends only checked arguments', async () => {
    const seen: any[] = [];
    const f = (async (_u: string, init: any) => { const b = JSON.parse(init.body); seen.push({ b, auth: init.headers.authorization }); if (b.method === 'notifications/initialized') return new Response('', { status: 202 }); return b.method === 'initialize' ? sse(b.id, { protocolVersion: '2025-06-18' }) : sse(b.id, { content: [{ type: 'text', text: 'Credits: 120' }], structuredContent: { credits: 120, subscription_plan_type: 'basic' } }); }) as unknown as typeof fetch;
    const c = new HiggsfieldMcp({ access: async () => 'tok', refresh: async () => 'tok2' }, f);
    expect(await c.balance()).toEqual({ credits: 120, plan: 'basic' }); await c.balance();
    expect(seen.filter((s) => s.b.method === 'initialize')).toHaveLength(1);
    expect(seen.at(-1).b.params).toEqual({ name: 'balance', arguments: {} }); expect(seen[0].auth).toBe('Bearer tok');
  });
  it('renews the sign-in once after a 401, then gives up with a clear message', async () => {
    let n = 0; let refreshed = 0;
    const f = (async (_u: string, init: any) => { const b = JSON.parse(init.body); if (init.headers.authorization === 'Bearer old') return new Response('no', { status: 401 }); if (b.method === 'notifications/initialized') return new Response('', { status: 202 }); n++; return b.method === 'initialize' ? sse(b.id, {}) : sse(b.id, { structuredContent: { credits: 5 } }); }) as unknown as typeof fetch;
    let cur = 'old'; const c = new HiggsfieldMcp({ access: async () => cur, refresh: async () => { refreshed++; cur = 'new'; return cur; } }, f);
    expect((await c.balance()).credits).toBe(5); expect(refreshed).toBe(1);
    const dead = new HiggsfieldMcp({ access: async () => 'old', refresh: async () => 'old' }, f);
    await expect(dead.balance()).rejects.toThrow(/Connect Higgsfield again/);
  });
  it('reads a price and the quote reference; a tool error becomes an error', async () => {
    const f = (async (_u: string, init: any) => { const b = JSON.parse(init.body); if (b.method === 'notifications/initialized') return new Response('', { status: 202 }); if (b.method === 'initialize') return sse(b.id, {}); return b.params.name === 'estimate_video_cost' ? sse(b.id, { structuredContent: { cost: { credits: 35, credits_exact: 35 }, quote_ref: 'quote:yhI1zYRvO1GDuu3-n2YmIQ' } }) : sse(b.id, { isError: true, content: [{ type: 'text', text: 'No credits' }] }); }) as unknown as typeof fetch;
    const c = new HiggsfieldMcp({ access: async () => 't', refresh: async () => 't' }, f);
    expect(await c.estimate({ prompt: 'x', duration: 5 })).toEqual({ credits: 35, quote: 'quote:yhI1zYRvO1GDuu3-n2YmIQ' });
    await expect(c.balance()).rejects.toThrow(/No credits/);
  });
  it('only talks to the fixed address', () => { expect(() => new HiggsfieldMcp({ access: async () => 't', refresh: async () => 't' }, fetch, 'https://evil.example/mcp')).toThrow(/fixed/); });
});

const mkAccount = (fetchImpl: typeof fetch, now = { t: Date.parse('2026-12-19T10:00:00Z') }) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hfacct-')); const db = openDatabase(path.join(dir, 'ovelle.db'));
  return { acct: new HiggsfieldAccount(db, new SecretBox(dir, null), new AuditLog(db), fetchImpl, () => now.t), db, dir, now };
};
const signIn = { accessToken: 'ACCESS-1', refreshToken: 'REFRESH-1', expiresIn: 3600, clientId: 'cid', tokenEndpoint: 'https://higgsfield.ai/_clerk/oauth/token', revocationEndpoint: 'https://higgsfield.ai/_clerk/oauth/token/revoke' };

describe('Higgsfield account store', () => {
  it('stores tokens encrypted and never shows them', () => {
    const { acct, db } = mkAccount((async () => new Response('{}')) as any); expect(acct.status().connected).toBe(false); acct.save(signIn);
    const raw = JSON.stringify(db.prepare('SELECT * FROM higgsfield_account').all()); expect(raw).not.toContain('ACCESS-1'); expect(raw).not.toContain('REFRESH-1');
    expect(JSON.stringify(db.prepare('SELECT * FROM audit_logs').all())).not.toMatch(/ACCESS-1|REFRESH-1/);
    expect(acct.status()).toMatchObject({ connected: true, workspaceId: null }); expect(JSON.stringify(acct.status())).not.toMatch(/ACCESS|REFRESH/);
  });
  it('refuses sign-in addresses that are not on higgsfield.ai', () => {
    const { acct } = mkAccount((async () => new Response('{}')) as any);
    for (const e of ['https://evil.example/token', 'http://higgsfield.ai/token', 'https://higgsfield.ai.evil.example/t', 'https://user:p@higgsfield.ai/t']) expect(() => acct.save({ ...signIn, tokenEndpoint: e })).toThrow();
    expect(() => acct.save({ ...signIn, revocationEndpoint: 'https://evil.example/r' })).toThrow();
  });
  it('keeps one user’s tokens out of another’s database', async () => {
    const a = mkAccount((async () => new Response('{}')) as any); const b = mkAccount((async () => new Response('{}')) as any);
    a.acct.save(signIn); expect(b.acct.status().connected).toBe(false);
    await expect(b.acct.access()).rejects.toThrow(/not connected/); expect(await a.acct.access()).toBe('ACCESS-1');
  });
  it('renews an expiring token once for many callers, and keeps a rotated refresh token', async () => {
    let hits = 0; const bodies: string[] = [];
    const f = (async (_u: string, init: any) => { hits++; bodies.push(String(init.body)); return new Response(JSON.stringify({ access_token: 'ACCESS-2', refresh_token: 'REFRESH-2', expires_in: 3600 }), { status: 200 }); }) as unknown as typeof fetch;
    const { acct, now } = mkAccount(f); acct.save(signIn); expect(await acct.access()).toBe('ACCESS-1'); expect(hits).toBe(0);
    now.t += 3_590_000; // inside the last minute
    expect(await Promise.all([acct.access(), acct.access(), acct.access()])).toEqual(['ACCESS-2', 'ACCESS-2', 'ACCESS-2']); expect(hits).toBe(1);
    expect(bodies[0]).toContain('refresh_token=REFRESH-1'); expect(bodies[0]).toContain('grant_type=refresh_token');
    now.t += 3_590_000; await acct.access(); expect(bodies[1]).toContain('refresh_token=REFRESH-2');
  });
  it('a refused renewal signs the user out and asks them to connect again', async () => {
    const { acct } = mkAccount((async () => new Response('{"error":"invalid_grant"}', { status: 400 })) as any, { t: Date.parse('2026-12-19T10:00:00Z') });
    acct.save({ ...signIn, expiresIn: 60 }); await expect(acct.refresh()).rejects.toThrow(/Connect Higgsfield again/); expect(acct.status().connected).toBe(false);
  });
  it('disconnect revokes both tokens and deletes the row', async () => {
    const hints: string[] = []; const f = (async (_u: string, init: any) => { hints.push(new URLSearchParams(String(init.body)).get('token_type_hint')!); return new Response('', { status: 200 }); }) as unknown as typeof fetch;
    const { acct } = mkAccount(f); acct.save(signIn);
    expect(await acct.disconnect()).toEqual({ revoked: true }); expect(hints).toEqual(['refresh_token', 'access_token']); expect(acct.status().connected).toBe(false);
  });
  it('disconnect still forgets the sign-in when Higgsfield cannot be reached', async () => {
    const { acct } = mkAccount((async () => { throw new Error('offline'); }) as any); acct.save(signIn);
    expect(await acct.disconnect()).toEqual({ revoked: false }); expect(acct.status().connected).toBe(false);
  });
});
