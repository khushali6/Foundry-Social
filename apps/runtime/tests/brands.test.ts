import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/api/server.js';
import { makeHarness, type Harness } from './helpers.js';

let h: Harness; let base: string; let server: http.Server;
beforeEach(async () => {
  h = await makeHarness();
  server = createApp(h.f).listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); await h.cleanup(); });
const call = async (method: string, path: string, body?: unknown) => { const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, body: (await r.json().catch(() => null)) as any }; };

describe('Brand workspaces', () => {
  it('creates, edits, archives, restores and deletes brands; first brand becomes active', async () => {
    const a = await call('POST', '/api/brands', { name: 'Cadbury 5 Star', domain: 'https://www.cadbury.co.in/brands/5star', industry: 'Confectionery', geography: 'India', languages: ['en', 'hi'], competitors: ['Snickers'] });
    expect(a.status).toBe(201); expect(a.body).toMatchObject({ name: 'Cadbury 5 Star', domain: 'www.cadbury.co.in', languages: ['en', 'hi'], competitors: ['Snickers'], status: 'active' });
    expect((await call('GET', '/api/brands')).body.activeBrandId).toBe(a.body.id);
    expect((await call('POST', '/api/brands', { name: 'cadbury 5 star' })).status).toBe(400); // unique per workspace, case-insensitive
    expect((await call('POST', '/api/brands', { name: 'X', domain: 'not a domain' })).status).toBe(400);
    const e = await call('PATCH', `/api/brands/${a.body.id}`, { tone: 'Playful, lazy-humour', products: ['5 Star 3D'] });
    expect(e.body).toMatchObject({ tone: 'Playful, lazy-humour', products: ['5 Star 3D'] });
    expect((await call('PATCH', `/api/brands/${a.body.id}`, { status: 'archived' })).body.status).toBe('archived');
    expect((await call('GET', '/api/brands')).body.activeBrandId).toBeNull(); // archived brands are never active
    expect((await call('POST', '/api/workflows', { objective: 'Research this archived brand please', brandId: a.body.id })).status).toBe(400);
    expect((await call('PATCH', `/api/brands/${a.body.id}`, { status: 'active' })).body.status).toBe('active');
    expect((await call('DELETE', `/api/brands/${a.body.id}`)).status).toBe(200);
    expect((await call('GET', `/api/brands/${a.body.id}`)).status).toBe(404);
  });

  it('isolates memory between brands and keeps workspace-wide memory shared', () => {
    const f = h.f; const a = f.brands.create({ name: 'Alpha' }); const b = f.brands.create({ name: 'Beta' });
    f.memory.add({ scope: 'shared', brandId: a.id, kind: 'fact', content: 'Alpha audience loves lazy humour campaigns' });
    f.memory.add({ scope: 'shared', brandId: b.id, kind: 'fact', content: 'Beta audience loves fitness humour campaigns' });
    f.memory.add({ scope: 'shared', kind: 'preference', content: 'Owner prefers humour campaigns with sources', importance: 0.9 });
    const ra = f.memory.retrieve({ agentId: 'noah', query: 'audience humour campaigns', brandId: a.id }).map((m) => m.content);
    const rb = f.memory.retrieve({ agentId: 'noah', query: 'audience humour campaigns', brandId: b.id }).map((m) => m.content);
    const rn = f.memory.retrieve({ agentId: 'noah', query: 'audience humour campaigns' }).map((m) => m.content);
    expect(ra.some((c) => c.startsWith('Alpha'))).toBe(true); expect(ra.some((c) => c.startsWith('Beta'))).toBe(false);
    expect(rb.some((c) => c.startsWith('Beta'))).toBe(true); expect(rb.some((c) => c.startsWith('Alpha'))).toBe(false);
    expect(rn.some((c) => /^(Alpha|Beta)/.test(c))).toBe(false);
    for (const r of [ra, rb, rn]) expect(r).toContain('Owner prefers humour campaigns with sources');
    // same content in two brands is two separate records (no cross-brand dedup)
    f.memory.add({ scope: 'shared', brandId: b.id, kind: 'fact', content: 'Alpha audience loves lazy humour campaigns' });
    expect(f.memory.list({ brandId: b.id }).length).toBe(2);
    // deleting a brand removes its memories and nothing else
    f.brands.remove(a.id);
    expect(f.memory.list({ brandId: a.id }).length).toBe(0); expect(f.memory.list({ brandId: b.id }).length).toBe(2); expect(f.memory.list({ brandId: null }).length).toBe(1);
  });

  it('attaches workflows to the active brand and filters lists by brand', async () => {
    const a = (await call('POST', '/api/brands', { name: 'Alpha' })).body; const b = (await call('POST', '/api/brands', { name: 'Beta' })).body;
    h.script.persist('plan', () => '{"tasks":[]}'); h.script.fallback = () => '{"final":{"summary":"ok"}}';
    const w1 = await call('POST', '/api/workflows', { objective: 'Research Alpha in India please' });
    expect(w1.body.brandId).toBe(a.id); // first brand created is active
    await call('PUT', '/api/brands/active', { brandId: b.id });
    const w2 = await call('POST', '/api/workflows', { objective: 'Research Beta in India please' });
    const w3 = await call('POST', '/api/workflows', { objective: 'A workspace-wide task please', brandId: null });
    expect(w2.body.brandId).toBe(b.id); expect(w3.body.brandId).toBeNull();
    expect((await call('GET', `/api/workflows?brandId=${a.id}`)).body.map((w: any) => w.id)).toEqual([w1.body.id]);
    expect((await call('GET', `/api/brands/${b.id}/workflows`)).body.map((w: any) => w.id)).toEqual([w2.body.id]);
    expect((await call('GET', '/api/workflows?brandId=none')).body.map((w: any) => w.id)).toEqual([w3.body.id]);
    expect((await call('DELETE', `/api/brands/${b.id}`)).status).toBe(400); // active work → refuse
  });
});
