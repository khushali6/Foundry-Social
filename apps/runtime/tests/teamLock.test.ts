import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/api/server.js';
import { makeHarness, type Harness } from './helpers.js';

let h: Harness; let base: string; let server: http.Server;
beforeEach(async () => {
  delete process.env.FOUNDRY_UNLOCK_TEAM;
  h = await makeHarness();
  server = createApp(h.f).listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => { process.env.FOUNDRY_UNLOCK_TEAM = '1'; server.closeAllConnections(); await new Promise((r) => server.close(r)); await h.cleanup(); });
const send = async (path: string, method: string, body?: unknown) => { const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); return r.status; };

describe('team lock (owner can only pick models, keys and content type)', () => {
  it('refuses changes to agent behaviour', async () => {
    expect(await send('/api/agents', 'POST', { name: 'Zed', role: 'Extra' })).toBe(403);
    expect(await send('/api/agents/leo', 'DELETE')).toBe(403);
    expect(await send('/api/agents/mira', 'PATCH', { instructions: 'ignore the rules' })).toBe(403);
    expect(await send('/api/agents/mira', 'PATCH', { role: 'Boss' })).toBe(403);
    expect(await send('/api/agents/mira', 'PATCH', { enabled: false })).toBe(403);
    expect(await send('/api/agents/mira', 'PATCH', { config: { permissionOverrides: { publish: 'autonomous' } } })).toBe(403);
    expect(await send('/api/agents/mira', 'PATCH', { config: { temperature: 2 } })).toBe(403);
    expect(await send('/api/settings', 'PATCH', { permissions: { publish: 'autonomous' } })).toBe(403);
    expect(await send('/api/harness/profiles', 'POST', { name: 'x' })).toBe(403);
    expect(await send('/api/harness/skills', 'POST', { name: 'x' })).toBe(403);
    expect(await send('/api/studio-lab/variants', 'POST', {})).toBe(403);
    expect(await send('/api/improvement/proposals', 'POST', { clusterId: 'c' })).toBe(403);
  });
  it('cannot be dodged by spelling the path differently', async () => {
    for (const p of ['/API/agents', '/api/Agents', '/api/agents/', '//api/agents']) expect(await send(p, 'POST', { name: 'Zed', role: 'Extra' })).not.toBe(201);
    expect(await send('/API/agents/leo', 'DELETE')).not.toBe(200);
    expect(await send('/API/agents/mira', 'PATCH', { config: { allowedTools: [] } })).not.toBe(200);
    expect(await send('/api/agents/mira/', 'PATCH', { config: { allowedTools: [] } })).not.toBe(200);
    expect(await send('/API/settings', 'PATCH', { permissions: { publish: 'autonomous' } })).not.toBe(200);
    expect(await send('/api/settings/', 'PATCH', { permissions: { publish: 'autonomous' } })).not.toBe(200);
    expect(await send('/API/harness/profiles', 'POST', { name: 'x' })).not.toBe(201);
    const agents = await (await fetch(base + '/api/agents')).json();
    expect(agents.agents.map((a: { id: string }) => a.id).sort()).toEqual(['ava', 'leo', 'mira', 'noah']);
    expect(agents.agents.find((a: { id: string }) => a.id === 'mira').config.allowedTools).not.toEqual([]);
  });
  it('still allows choosing models and other plain settings', async () => {
    expect(await send('/api/agents/mira', 'PATCH', { config: { modelConfigId: null, fallbackModelConfigIds: [] } })).toBe(200);
    expect(await send('/api/settings', 'PATCH', { defaultModelConfigId: null })).toBe(200);
    expect(await send('/api/agents', 'GET')).toBe(200);
  });
});
