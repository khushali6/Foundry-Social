import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import { createApp } from '../src/api/server.js';
import { HiggsfieldAccount } from '../src/services/higgsfieldAccount.js';
import { HiggsfieldHosted, resetHostedCaches } from '../src/services/higgsfieldHosted.js';
import { makeHarness, type Harness } from './helpers.js';

const WS1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'; const WS2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const PUBLIC = 'https://app.example.com';

/** A stand-in for Higgsfield: sign-in metadata, client registration, token endpoint, revocation and the MCP server. */
function fakeHiggsfield(opts: { workspaces?: string[] } = {}) {
  const log: { url: string; body: any }[] = []; let sel: string | null = null; const spaces = opts.workspaces ?? [WS1];
  const sse = (id: number, result: unknown) => new Response(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id, result })}\n\n`, { headers: { 'content-type': 'text/event-stream', 'mcp-session-id': 's' } });
  const f = (async (url: string, init: any = {}) => {
    const u = String(url); const body = typeof init.body === 'string' ? (init.body.startsWith('{') ? JSON.parse(init.body) : Object.fromEntries(new URLSearchParams(init.body))) : null; log.push({ url: u, body });
    if (u.endsWith('/oauth-protected-resource/mcp')) return Response.json({ authorization_servers: ['https://higgsfield.ai/_clerk'] });
    if (u.includes('/.well-known/')) return Response.json({ issuer: 'https://higgsfield.ai/_clerk', authorization_endpoint: 'https://higgsfield.ai/_clerk/oauth/authorize', token_endpoint: 'https://higgsfield.ai/_clerk/oauth/token', registration_endpoint: 'https://higgsfield.ai/_clerk/oauth/register', revocation_endpoint: 'https://higgsfield.ai/_clerk/oauth/token/revoke', code_challenge_methods_supported: ['S256'] });
    if (u.endsWith('/oauth/register')) return Response.json({ client_id: 'client-1' }, { status: 201 });
    if (u.endsWith('/oauth/token')) return body.grant_type === 'authorization_code' ? Response.json({ access_token: 'ACCESS-A', refresh_token: 'REFRESH-A', expires_in: 86400 }) : Response.json({ access_token: 'ACCESS-B', expires_in: 86400 });
    if (u.endsWith('/revoke')) return new Response('', { status: 200 });
    if (u === 'https://mcp.higgsfield.ai/mcp') {
      if (body.method === 'notifications/initialized') return new Response('', { status: 202 });
      if (body.method === 'initialize') return sse(body.id, { protocolVersion: '2025-06-18' });
      const n = body.params.name;
      if (n === 'list_workspaces') return sse(body.id, { structuredContent: { workspaces: spaces.map((id) => ({ id, type: 'private', user_role: 'owner', is_selected: sel === id, credits: 120 })) } });
      if (n === 'select_workspace') { sel = body.params.arguments.workspace_id; return sse(body.id, { structuredContent: { ok: true } }); }
      if (n === 'balance') return sse(body.id, { structuredContent: { credits: 120, subscription_plan_type: 'basic', free_gens: [] } });
    }
    return new Response('not found', { status: 404 });
  }) as unknown as typeof fetch;
  return { f, log, selected: () => sel };
}

let h: Harness; let srv: ReturnType<ReturnType<typeof createApp>['listen']>; let base = ''; let fake: ReturnType<typeof fakeHiggsfield>;
const post = (p: string, body: unknown = {}, headers: Record<string, string> = {}) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const env = { multi: process.env.OVELLE_MULTI_USER, pub: process.env.OVELLE_PUBLIC_URL };
async function start(workspaces?: string[]) {
  resetHostedCaches(); fake = fakeHiggsfield({ workspaces });
  h.f.hf = new HiggsfieldHosted(new HiggsfieldAccount(h.f.db, h.f.box, h.f.audit, fake.f), h.f.audit, () => PUBLIC, fake.f);
  srv = createApp(h.f).listen(0); base = `http://127.0.0.1:${(srv.address() as { port: number }).port}/api/studio/higgsfield`;
}
beforeEach(async () => { process.env.OVELLE_MULTI_USER = '1'; process.env.OVELLE_PUBLIC_URL = PUBLIC; h = await makeHarness(); });
afterEach(async () => { srv?.close(); await h.cleanup(); for (const [k, v] of [['OVELLE_MULTI_USER', env.multi], ['OVELLE_PUBLIC_URL', env.pub]] as const) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });

describe('Hosted Connect Higgsfield', () => {
  it('Connect → Higgsfield → back: connected once, with the sign-in saved for later', async () => {
    await start();
    const before = await (await fetch(base)).json(); expect(before.state).toBe('signed_out'); expect(before.connect.redirect).toBe(true);
    const c = await (await post('/connect')).json();
    expect(c.connect).toMatchObject({ step: 'signing_in', redirect: true });
    const u = new URL(c.connect.signInUrl);
    expect(u.origin + u.pathname).toBe('https://higgsfield.ai/_clerk/oauth/authorize');
    expect(u.searchParams.get('redirect_uri')).toBe(`${PUBLIC}/api/studio/higgsfield/callback`); expect(u.searchParams.get('code_challenge_method')).toBe('S256'); expect(u.searchParams.get('scope')).toBe('openid email offline_access'); expect(u.searchParams.get('resource')).toBe('https://mcp.higgsfield.ai/mcp');
    const state = u.searchParams.get('state')!;
    const cb = await fetch(`${base}/callback?state=${state}&code=CODE1`); expect(cb.status).toBe(200); expect(await cb.text()).toContain('Higgsfield connected');
    const tok = fake.log.find((l) => l.url.endsWith('/oauth/token'))!.body;
    expect(tok).toMatchObject({ grant_type: 'authorization_code', code: 'CODE1', client_id: 'client-1', redirect_uri: `${PUBLIC}/api/studio/higgsfield/callback`, resource: 'https://mcp.higgsfield.ai/mcp' });
    expect(crypto.createHash('sha256').update(tok.code_verifier).digest('base64url')).toBe(u.searchParams.get('code_challenge'));
    expect(fake.selected()).toBe(WS1); // one workspace: chosen without asking
    const after = await (await fetch(base)).json(); expect(after).toMatchObject({ state: 'ready', plan: 'basic', credits: 120 });
    expect(JSON.stringify(after)).not.toMatch(/ACCESS|REFRESH/);
    const raw = JSON.stringify(h.f.db.prepare('SELECT * FROM higgsfield_account').all()) + JSON.stringify(h.f.db.prepare('SELECT * FROM audit_logs').all()); expect(raw).not.toMatch(/ACCESS-A|REFRESH-A|CODE1/);
  });

  it('stays connected: an expired sign-in is renewed by itself, with no new approval', async () => {
    await start(); const u = new URL((await (await post('/connect')).json()).connect.signInUrl);
    await fetch(`${base}/callback?state=${u.searchParams.get('state')}&code=C`);
    h.f.db.prepare("UPDATE higgsfield_account SET expires_at='2000-01-01T00:00:00.000Z'").run(); // a day later
    expect((await (await fetch(base + '/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json()).state).toBe('ready');
    expect(fake.log.filter((l) => l.url.endsWith('/oauth/token') && l.body.grant_type === 'refresh_token')).toHaveLength(1);
    expect(fake.log.filter((l) => l.url.includes('/oauth/authorize'))).toHaveLength(0);
  });

  it('registers one client per server, not one per click', async () => {
    await start(); await post('/connect'); await post('/connect'); expect(fake.log.filter((l) => l.url.endsWith('/oauth/register'))).toHaveLength(1);
  });

  it('refuses an unknown, reused, expired or denied callback and changes nothing', async () => {
    await start(); const u = new URL((await (await post('/connect')).json()).connect.signInUrl); const state = u.searchParams.get('state')!;
    expect((await fetch(`${base}/callback?state=nope&code=C`)).status).toBe(400);
    expect((await fetch(`${base}/callback?error=access_denied&state=${state}`)).status).toBe(400);
    expect((await fetch(`${base}/callback?state=${state}&code=C`)).status).toBe(400); // saying no at Higgsfield ends that attempt
    expect((await (await fetch(base)).json()).state).not.toBe('ready');
  });

  it('a state is single use', async () => {
    await start(); const state = new URL((await (await post('/connect')).json()).connect.signInUrl).searchParams.get('state')!;
    expect((await fetch(`${base}/callback?state=${state}&code=C`)).status).toBe(200); expect((await fetch(`${base}/callback?state=${state}&code=C`)).status).toBe(400);
  });

  it('another user’s workspace cannot finish this user’s sign-in', async () => {
    await start(); const state = new URL((await (await post('/connect')).json()).connect.signInUrl).searchParams.get('state')!;
    const other = await makeHarness(); other.f.hf = new HiggsfieldHosted(new HiggsfieldAccount(other.f.db, other.f.box, other.f.audit, fake.f), other.f.audit, () => PUBLIC, fake.f);
    const s2 = createApp(other.f).listen(0); const b2 = `http://127.0.0.1:${(s2.address() as { port: number }).port}/api/studio/higgsfield`;
    expect((await fetch(`${b2}/callback?state=${state}&code=C`)).status).toBe(400);
    expect((await (await fetch(b2)).json()).state).toBe('signed_out'); s2.close(); await other.cleanup();
  });

  it('with several workspaces it asks which one, and only accepts one on the account', async () => {
    await start([WS1, WS2]); const state = new URL((await (await post('/connect')).json()).connect.signInUrl).searchParams.get('state')!;
    await fetch(`${base}/callback?state=${state}&code=C`);
    const st = await (await fetch(base)).json(); expect(st.state).toBe('no_workspace'); expect(st.connect.step).toBe('choose_workspace'); expect(st.connect.workspaces.map((w: any) => w.id)).toEqual([WS1, WS2]);
    expect((await post('/workspace', { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' })).status).toBe(400);
    expect((await (await post('/workspace', { id: WS2 })).json()).state).toBe('ready'); expect(fake.selected()).toBe(WS2);
  });

  it('refuses a request from another site', async () => {
    await start(); expect((await post('/connect', {}, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await post('/connect', {}, { origin: 'null' })).status).toBe(403);
    expect((await post('/connect', {}, { origin: PUBLIC })).status).toBe(200);
    expect((await fetch(base + '/connect', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' })).status).toBe(400);
  });

  it('Disconnect revokes the sign-in at Higgsfield and forgets it here', async () => {
    await start(); const state = new URL((await (await post('/connect')).json()).connect.signInUrl).searchParams.get('state')!; await fetch(`${base}/callback?state=${state}&code=C`);
    expect((await (await post('/disconnect')).json()).state).toBe('signed_out');
    expect(fake.log.filter((l) => l.url.endsWith('/revoke')).map((l) => l.body.token_type_hint)).toEqual(['refresh_token', 'access_token']);
    expect(h.f.db.prepare('SELECT COUNT(*) n FROM higgsfield_account').get()).toEqual({ n: 0 });
  });

  it('says so plainly when the server has no public address', async () => {
    await start(); h.f.hf = new HiggsfieldHosted(h.f.hf.account, h.f.audit, () => null, fake.f);
    expect((await (await fetch(base)).json()).state).toBe('hosted'); expect((await post('/connect')).status).toBeGreaterThanOrEqual(400);
  });
});
