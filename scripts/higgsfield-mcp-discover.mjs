#!/usr/bin/env node
/**
 * One-time developer check for the hosted "Connect Higgsfield" design: signs in to Higgsfield's MCP server in your browser
 * (standard OAuth: discovery → dynamic client registration → authorization code + PKCE on a 127.0.0.1 callback), then lists
 * what the server offers. It NEVER calls a tool, so no credits are spent.
 *
 * The access token is kept in memory only: never printed, never written to disk, and revoked at the end when Higgsfield
 * offers revocation. Output: data/higgsfield-mcp-discovery.json (tool names, descriptions and input schemas; no tokens).
 *
 *   node scripts/higgsfield-mcp-discover.mjs
 */
import { createHash, randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const MCP = 'https://mcp.higgsfield.ai/mcp';
const PORT = Number(process.env.HF_DISCOVER_PORT ?? 8799);
const REDIRECT = `http://127.0.0.1:${PORT}/callback`;
const OUT = path.resolve(process.cwd(), 'data', 'higgsfield-mcp-discovery.json');
const PROBE = process.argv.includes('--probe'); // also call four read-only tools (no credits) to record response shapes
const DRY = process.argv.includes('--dry-run'); // stop before the browser: checks discovery, registration and the sign-in link only

const b64url = (b) => b.toString('base64url');
const getJson = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`${url} → ${r.status}`); return r.json(); };
const form = (o) => new URLSearchParams(o).toString();
const scrub = (v) => JSON.parse(JSON.stringify(v ?? null, (k, x) => (/token|secret|password/i.test(k) ? '[hidden]' : typeof x === 'string' ? x.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]') : x)));

async function authServer() {
  const prm = await getJson('https://mcp.higgsfield.ai/.well-known/oauth-protected-resource/mcp');
  const issuer = prm.authorization_servers?.[0];
  if (!issuer) throw new Error('The MCP server names no authorization server');
  const u = new URL(issuer); const p = u.pathname.replace(/\/$/, '');
  for (const cand of [`${u.origin}/.well-known/oauth-authorization-server${p}`, `${u.origin}/.well-known/openid-configuration${p}`, `${issuer.replace(/\/$/, '')}/.well-known/oauth-authorization-server`, `${issuer.replace(/\/$/, '')}/.well-known/openid-configuration`]) {
    try { const m = await getJson(cand); if (m.authorization_endpoint && m.token_endpoint) return { prm, meta: m, metaUrl: cand }; } catch { /* next */ }
  }
  // Fallback: the sign-in server the MCP server publishes on its own origin
  try { const m = await getJson('https://mcp.higgsfield.ai/.well-known/oauth-authorization-server'); if (m.authorization_endpoint && m.token_endpoint) return { prm, meta: m, metaUrl: 'https://mcp.higgsfield.ai/.well-known/oauth-authorization-server' }; } catch { /* none */ }
  throw new Error(`No OAuth metadata found for ${issuer}`);
}

function waitForCode(state) {
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      const u = new URL(req.url ?? '/', REDIRECT);
      if (u.pathname !== '/callback') { res.writeHead(404).end(); return; }
      const ok = u.searchParams.get('state') === state && u.searchParams.get('code');
      res.writeHead(ok ? 200 : 400, { 'content-type': 'text/html; charset=utf-8' }).end(ok ? '<p style="font:16px system-ui">Higgsfield approved. You can close this tab and go back to the terminal.</p>' : '<p style="font:16px system-ui">Sign-in did not complete. Check the terminal.</p>');
      srv.close(); clearTimeout(t);
      if (ok) resolve(u.searchParams.get('code')); else reject(new Error(u.searchParams.get('error_description') ?? u.searchParams.get('error') ?? 'state mismatch'));
    });
    const t = setTimeout(() => { srv.close(); reject(new Error('No approval within 5 minutes')); }, 5 * 60_000);
    srv.on('error', reject); srv.listen(PORT, '127.0.0.1');
  });
}

function openBrowser(url) {
  const [cmd, args] = process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]];
  execFile(cmd, args, () => undefined);
}

async function mcpSession(token) {
  let sid = null; let id = 0;
  return async (method, params, notify = false) => {
    const h = { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-06-18' };
    if (sid) h['mcp-session-id'] = sid;
    const r = await fetch(MCP, { method: 'POST', headers: h, body: JSON.stringify(notify ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id: ++id, method, params }) });
    sid = r.headers.get('mcp-session-id') ?? sid; const text = await r.text();
    if (notify) return null;
    if (!r.ok) throw new Error(`${method} → HTTP ${r.status}: ${text.slice(0, 200)}`);
    const msgs = (r.headers.get('content-type') ?? '').includes('event-stream') ? text.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).filter(Boolean).map((l) => JSON.parse(l)) : [JSON.parse(text)];
    const m = msgs.find((x) => x.id === id); if (!m) throw new Error(`${method}: no response`);
    if (m.error) throw new Error(`${method}: ${m.error.message}`);
    return m.result;
  };
}

const { prm, meta, metaUrl } = await authServer();
console.log(`Authorization server: ${meta.issuer} (metadata ${metaUrl})`);
if (!meta.registration_endpoint) throw new Error('Higgsfield offers no client registration');
const reg = await fetch(meta.registration_endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'Ovelle (discovery)', redirect_uris: [REDIRECT], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none', scope: (prm.scopes_supported ?? ['openid', 'email', 'offline_access']).join(' ') }) });
const client = await reg.json(); if (!reg.ok || !client.client_id) throw new Error(`Registration refused: ${reg.status} ${JSON.stringify(scrub(client))}`);
console.log(`Registered as client ${client.client_id} (grants: ${client.grant_types?.join(', ')})`);

const verifier = b64url(randomBytes(32)); const state = b64url(randomBytes(16));
const auth = new URL(meta.authorization_endpoint);
for (const [k, v] of Object.entries({ response_type: 'code', client_id: client.client_id, redirect_uri: REDIRECT, scope: client.scope ?? 'openid email offline_access', state, code_challenge: b64url(createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256', resource: prm.resource ?? MCP })) auth.searchParams.set(k, v);
if (DRY) { const r = await fetch(auth, { redirect: 'manual' }); console.log(`Dry run: the sign-in link answers ${r.status}${r.headers.get('location') ? ` → ${new URL(r.headers.get('location'), auth).host}` : ''}. Stopping before the browser.`); process.exit(0); }

console.log('\nOpening Higgsfield sign-in in your browser. If nothing opens, open this link:\n' + auth.toString() + '\n');
const pending = waitForCode(state); openBrowser(auth.toString());
const code = await pending;
const tr = await fetch(meta.token_endpoint, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: client.client_id, code_verifier: verifier, resource: prm.resource ?? MCP }) });
const tok = await tr.json(); if (!tr.ok || !tok.access_token) throw new Error(`Token exchange failed: ${tr.status} ${JSON.stringify(scrub(tok))}`);
console.log(`Signed in. Token kept in memory only (expires in ${tok.expires_in ?? '?'} s, refresh token: ${tok.refresh_token ? 'yes' : 'no'}).`);

const out = { checkedAt: new Date().toISOString(), authorizationServer: meta.issuer, client: { grants: client.grant_types, scope: client.scope }, token: { expiresIn: tok.expires_in ?? null, refresh: !!tok.refresh_token, scope: tok.scope ?? null } };
try {
  const rpc = await mcpSession(tok.access_token);
  const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'ovelle-discovery', version: '0' } });
  await rpc('notifications/initialized', {}, true);
  out.server = scrub({ protocolVersion: init.protocolVersion, serverInfo: init.serverInfo, capabilities: init.capabilities, instructions: init.instructions });
  out.tools = []; let cursor;
  do { const r = await rpc('tools/list', cursor ? { cursor } : {}); out.tools.push(...(r.tools ?? [])); cursor = r.nextCursor; } while (cursor);
  out.tools = scrub(out.tools);
  if (init.capabilities?.resources) { out.resources = scrub(await rpc('resources/list', {}).catch((e) => ({ error: e.message }))); out.resourceTemplates = scrub(await rpc('resources/templates/list', {}).catch((e) => ({ error: e.message }))); }
  if (init.capabilities?.prompts) out.prompts = scrub(await rpc('prompts/list', {}).catch((e) => ({ error: e.message })));
  if (PROBE) {
    // Opt-in (--probe): calls ONLY these four read-only tools (they spend no credits and change nothing), to record response shapes.
    // Hard-coded: nothing else can be called from here. select_workspace is deliberately not among them.
    const READ_ONLY = {
      balance: {},
      list_workspaces: {},
      models_explore: { action: 'list', type: 'video', limit: 20 },
      estimate_video_cost: { params: { model: 'auto', prompt: 'A calm product shot on a table', duration: 5, aspect_ratio: '9:16', count: 1 } },
    };
    out.probe = {};
    for (const [name, args] of Object.entries(READ_ONLY)) {
      try {
        const r = await rpc('tools/call', { name, arguments: args });
        out.probe[name] = { isError: !!r.isError, structuredContent: scrub(r.structuredContent ?? null), content: scrub((r.content ?? []).map((c) => (c.type === 'text' ? { type: 'text', text: String(c.text).slice(0, 8000) } : { type: c.type }))) };
      } catch (e) { out.probe[name] = { error: String(e.message).slice(0, 300) }; }
      console.log(`Probed ${name} (read-only)`);
    }
  }
} finally {
  if (meta.revocation_endpoint) for (const k of ['refresh_token', 'access_token']) if (tok[k]) { const r = await fetch(meta.revocation_endpoint, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ token: tok[k], token_type_hint: k, client_id: client.client_id }) }).catch(() => null); console.log(`Revoked ${k.replace('_', ' ')}: ${r?.ok ? 'yes' : `no (${r?.status ?? 'network'})`}`); }
}
fs.mkdirSync(path.dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
console.log(`\n${out.tools.length} tools (${PROBE ? 'only the four read-only probes were called' : 'none were called'}).`);
if (!PROBE) for (const t of out.tools) console.log(`- ${t.name}${t.annotations?.readOnlyHint ? ' (read-only)' : ''}: ${(t.description ?? '').replace(/\s+/g, ' ').slice(0, 120)}`);
console.log(`\nSaved to ${path.relative(process.cwd(), OUT)} (no tokens in it).`);
