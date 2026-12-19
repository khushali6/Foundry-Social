import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/api/server.js';
import { makeHarness, type Harness } from './helpers.js';
import { EnvService } from '../src/services/envService.js';

let h: Harness; let base: string; let server: http.Server;
beforeEach(async () => {
  h = await makeHarness();
  server = createApp(h.f).listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); await h.cleanup(); });
const call = async (method: string, path: string, body?: unknown) => { const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) as any }; };
const request = (_a?: unknown) => ({ get: (p: string) => call('GET', p), put: (p: string) => ({ send: (b: unknown) => call('PUT', p, b) }), post: (p: string) => ({ send: (b: unknown) => call('POST', p, b) }), delete: (p: string) => call('DELETE', p) });
const app = undefined;

describe('Env settings', () => {
  it('stores keys encrypted, never returns them, and creates the provider', async () => {
    const SECRET = 'sk-test-ENVSECRET-1234567890abcd';
    const put = await request(app).put('/api/env').send({ values: { OPENAI_API_KEY: SECRET, SMTP_HOST: 'smtp.test', SMTP_PORT: '2525', SMTP_PASS: 'PW-SECRET-98765' } });
    expect(put.status).toBe(200);
    expect(JSON.stringify(put.body)).not.toContain(SECRET);
    expect(JSON.stringify(put.body)).not.toContain('PW-SECRET-98765');
    const openai = put.body.entries.find((e: any) => e.name === 'OPENAI_API_KEY');
    expect(openai).toMatchObject({ source: 'ui', hint: '••••abcd', value: null });
    expect(put.body.entries.find((e: any) => e.name === 'SMTP_HOST').value).toBe('smtp.test');
    expect(put.body.entries.find((e: any) => e.name === 'SMTP_PASS').value).toBeNull();
    // ciphertext at rest
    const raw = JSON.stringify(h.f.db.prepare('SELECT * FROM env_values').all());
    expect(raw).not.toContain(SECRET); expect(raw).not.toContain('PW-SECRET-98765');
    // provider seeded and connection resolves the UI key server-side
    const prov = h.f.providers.list().find((p) => p.kind === 'openai');
    expect(prov?.keySource).toBe('env');
    expect(h.f.providers.connection(prov!.id).apiKey).toBe(SECRET);
    expect(h.f.env.smtp()).toMatchObject({ host: 'smtp.test', port: 2525, pass: 'PW-SECRET-98765' });
    // audit has names, not values
    expect(JSON.stringify(h.f.audit.list(50))).not.toContain(SECRET);
    expect(JSON.stringify(h.f.audit.list(50))).toContain('OPENAI_API_KEY');
  });
  it('deletes a Higgsfield API key saved by an earlier version (the API integration was removed) and logs it', () => {
    const enc = h.f.box.encrypt('hf-old-key-should-be-gone');
    h.f.db.prepare('INSERT INTO env_values (name, ciphertext, iv, tag, updated_at) VALUES (?,?,?,?,?)').run('HIGGSFIELD_API_KEY', enc.ciphertext, enc.iv, enc.tag, new Date().toISOString());
    const env = new EnvService(h.f.db, h.f.box, h.f.audit, h.f.cfg, {});
    expect(h.f.db.prepare("SELECT COUNT(*) n FROM env_values WHERE name='HIGGSFIELD_API_KEY'").get()).toEqual({ n: 0 });
    expect(env.isKnown('HIGGSFIELD_API_KEY')).toBe(false);
    expect(JSON.stringify(h.f.db.prepare("SELECT * FROM audit_logs WHERE action='env.retired'").all())).toContain('HIGGSFIELD_API_KEY');
  });
  it('deletes values and rejects unknown names / bad input', async () => {
    await request(app).put('/api/env').send({ values: { GROQ_API_KEY: 'gsk_abcdefghijklmnop1234' } });
    const del = await request(app).delete('/api/env/GROQ_API_KEY');
    expect(del.body.entries.find((e: any) => e.name === 'GROQ_API_KEY').source).toBe('none');
    expect((await request(app).put('/api/env').send({ values: { PATH: 'x' } })).status).toBe(400);
    expect((await request(app).put('/api/env').send({ values: { SMTP_PORT: 'abc' } })).status).toBe(400);
    expect((await request(app).put('/api/env').send({ values: { BRAVE_API_KEY: 'a\nb' } })).status).toBe(400);
    expect((await request(app).delete('/api/env/NOPE')).status).toBe(404);
  });
  it('imports pasted .env text for known names only', async () => {
    const r = await request(app).post('/api/env/import').send({ text: '# c\nANTHROPIC_API_KEY="sk-ant-abcdefghijklmnop9999"\nexport TAVILY_API_KEY=tvly-abcdefghijkl1111 # note\nHOME=/root\nSMTP_PORT=\n' });
    expect(r.body.imported.sort()).toEqual(['ANTHROPIC_API_KEY', 'TAVILY_API_KEY']);
    expect(r.body.ignored).toEqual(['HOME']);
    expect(h.f.env.tavilyKey()).toBe('tvly-abcdefghijkl1111');
    expect(JSON.stringify(r.body)).not.toContain('abcdefghijkl');
  });
  it('reports readiness', async () => {
    const r = await request(app).get('/api/env');
    expect(r.body.ready).toBe(true);
    const ids = r.body.checks.map((c: any) => c.id);
    expect(ids).toEqual(expect.arrayContaining(['provider', 'model', 'modelKey', 'search', 'smtp', 'kill']));
  });
  it('search uses a UI-entered key', async () => {
    h.f.settings.patch({ searchProvider: 'brave' });
    await expect(h.f.search.search('x y')).rejects.toThrow(/Env tab/);
    h.f.env.set({ BRAVE_API_KEY: 'BSA-testkey-123456' });
    expect(h.f.env.braveKey()).toBe('BSA-testkey-123456');
  });
});

describe('research & social integrations', () => {
  it('Firecrawl/Zernio checks are read-only, send the key only to the official hosts and never leak it', async () => {
    const seen: { url: string; auth: string | null }[] = [];
    const fake = (async (url: string, init?: RequestInit) => { seen.push({ url: String(url), auth: new Headers(init?.headers).get('authorization') }); return new Response(String(url).includes('firecrawl') ? JSON.stringify({ success: true, data: { remainingCredits: 812 } }) : JSON.stringify([{ _id: 'a1' }, { _id: 'a2' }]), { status: 200 }); }) as unknown as typeof fetch;
    expect(await h.f.env.verifyFirecrawl(fake)).toMatchObject({ ok: false, error: 'Firecrawl key is not set' });
    h.f.env.set({ FIRECRAWL_API_KEY: 'fc-TESTKEY-1234567890', ZERNIO_API_KEY: 'sk_TESTZERNIO_123456' });
    expect(await h.f.env.verifyFirecrawl(fake)).toEqual({ ok: true, detail: { remainingCredits: 812 } });
    expect(await h.f.env.verifyZernio(fake)).toMatchObject({ ok: true, detail: { connectedAccounts: 2 } });
    expect(seen).toEqual([{ url: 'https://api.firecrawl.dev/v2/team/credit-usage', auth: 'Bearer fc-TESTKEY-1234567890' }, { url: 'https://zernio.com/api/v1/accounts', auth: 'Bearer sk_TESTZERNIO_123456' }]);
    const failing = (async () => new Response(JSON.stringify({ error: 'Invalid key sk_TESTZERNIO_123456' }), { status: 401 })) as unknown as typeof fetch;
    const r = await h.f.env.verifyZernio(failing); expect(r.ok).toBe(false); expect(r.error).not.toContain('sk_TESTZERNIO_123456');
    const ov = (await request(app).get('/api/env')).body; expect(JSON.stringify(ov)).not.toContain('TESTKEY'); expect(ov.entries.find((e: any) => e.name === 'ZERNIO_API_KEY').source).toBe('ui');
  });
});

describe('Zernio connected-accounts check', () => {
  let h: Harness; beforeEach(async () => { h = await makeHarness(); }); afterEach(async () => { await h.cleanup(); });
  it('lists platform, username and status without exposing the key', async () => {
    h.f.env.set({ ZERNIO_API_KEY: 'sk_' + 'a'.repeat(64) });
    const fake = (async () => ({ ok: true, status: 200, json: async () => ({ accounts: [{ _id: 'a1', platform: 'instagram', username: '@lumen', displayName: 'Lumen', isActive: true, profileId: { name: 'Default' } }, { _id: 'a2', platform: 'tiktok', username: '@x', isActive: false }] }) })) as unknown as typeof fetch;
    const r = await h.f.env.verifyZernio(fake);
    expect(r.accounts).toEqual([{ id: 'a1', platform: 'instagram', username: '@lumen', displayName: 'Lumen', profile: 'Default', connected: true }, { id: 'a2', platform: 'tiktok', username: '@x', displayName: null, profile: null, connected: false }]);
    expect(JSON.stringify(r)).not.toContain('sk_');
  });
});
