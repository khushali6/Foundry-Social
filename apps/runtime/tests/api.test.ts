import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/api/server.js';
import { LONG, final, makeHarness, plan, tool, waitFor, type Harness } from './helpers.js';

let h: Harness; let base: string; let server: http.Server;
beforeEach(async () => {
  h = await makeHarness();
  server = createApp(h.f).listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); await h.cleanup(); });
const api = async (path: string, init: RequestInit = {}) => { const r = await fetch(base + path, { ...init, headers: { 'content-type': 'application/json', ...init.headers }, body: init.body && typeof init.body !== 'string' ? JSON.stringify(init.body) : init.body }); const t = await r.text(); return { status: r.status, body: t ? JSON.parse(t) : null, raw: t, headers: r.headers }; };
const post = (p: string, body: unknown, method = 'POST') => api(p, { method, body: body as never });

describe('HTTP API', () => {
  it('serves a snapshot with all seven agents and typed presence', async () => {
    const r = await api('/api/snapshot');
    expect(r.status).toBe(200); expect(r.body.agents.map((a: any) => a.name)).toEqual(['Mira', 'Noah', 'Bobo', 'Ava', 'Nia', 'Leo', 'Pip']);
    expect(r.body.presence).toHaveLength(7); expect(r.body).toMatchObject({ setupRequired: false, mode: 'test' }); expect(typeof r.body.seq).toBe('number');
    expect((await api('/api/health')).body).toMatchObject({ status: 'ok', dbOk: true });
  });
  it('drives a workflow through the API incl. approval decision, profile, analytics and deliverable download', async () => {
    h.script.on('plan', plan([{ key: 'a', title: 'Email the founder', description: 'Draft and send an email to the founder.', agent: 'Nia', dependsOn: [] }, { key: 'd', title: 'Deliver', description: 'Deliver the final results for owner.', agent: 'Leo', dependsOn: ['a'], kind: 'deliver' }]))
      .on('nia', tool('send_email', { to: 'a@b.test', subject: 'Hi', body: 'Hello there, nice to meet you.' }), final(LONG('Email sent after approval'), 'sent')).on('leo', tool('generate_report', { title: 'Outcome', sections: [{ heading: 'Result', body: 'The email was sent.' }] }), final(LONG('Delivered'), 'ok'));
    expect((await post('/api/workflows', { objective: 'short' })).status).toBe(400);
    const created = await post('/api/workflows', { objective: 'Email the founder and ask me first' }); expect(created.status).toBe(201);
    const id = created.body.id;
    const ap = await waitFor(async () => undefined as never, 1).catch(() => null) ?? await (async () => { for (let i = 0; i < 300; i++) { const l = (await api('/api/approvals?status=pending')).body; if (l.length) return l[0]; await new Promise((r) => setTimeout(r, 20)); } throw new Error('no approval'); })();
    expect((await api('/api/agents/nia/profile')).body).toMatchObject({ presence: { status: 'waiting_approval' }, currentObjective: expect.stringContaining('Email the founder'), tools: expect.any(Array) });
    expect((await post(`/api/approvals/${ap.id}/decision`, { decision: 'maybe' })).status).toBe(400);
    expect((await post(`/api/approvals/${ap.id}/decision`, { decision: 'approve' })).body.status).toBe('approved');
    expect((await post(`/api/approvals/${ap.id}/decision`, { decision: 'approve' })).status).toBe(400); // already resolved
    for (let i = 0; i < 400; i++) { if ((await api(`/api/workflows/${id}`)).body.status === 'completed') break; await new Promise((r) => setTimeout(r, 25)); }
    const wf = (await api(`/api/workflows/${id}`)).body; expect(wf.status).toBe('completed'); expect(wf.deliverables.length).toBeGreaterThan(0); expect(wf.executions).toHaveLength(1);
    const dl = await fetch(`${base}/api/deliverables/${wf.deliverables.find((d: any) => d.kind === 'report').id}/download`); expect(dl.headers.get('content-disposition')).toContain('attachment'); expect(await dl.text()).toContain('The email was sent');
    expect((await api('/api/analytics')).body.tasks).toMatchObject({ done: 3, failed: 0, successRate: 1 });
    expect((await api(`/api/workflows/${id}/messages`)).body.length).toBeGreaterThan(3);
    expect((await api('/api/tool-executions?agentId=nia')).body[0]).toMatchObject({ tool: 'send_email', status: 'ok' });
  });
  it('returns 409 no_model when nothing is configured', async () => {
    await api(`/api/models/${h.modelId}`, { method: 'DELETE' });
    const r = await post('/api/workflows', { objective: 'Do something that needs a model' }); expect(r.status).toBe(409); expect(r.body.error.kind).toBe('no_model');
    expect((await api('/api/snapshot')).body.setupRequired).toBe(true);
  });
  it('never returns API keys; supports add/test/remove credential and model assignment per agent', async () => {
    const KEY = 'sk-API-SECRET-0123456789abcdef';
    const p = await post('/api/providers', { kind: 'openai', name: 'My OpenAI', apiKey: KEY }); expect(p.status).toBe(201); expect(p.raw).not.toContain('SECRET'); expect(p.body).toMatchObject({ hasCredential: true, keyHint: '••••cdef' });
    expect((await api('/api/providers')).raw).not.toContain('SECRET');
    const m = await post('/api/models', { providerId: p.body.id, model: 'gpt-x', inputPricePerM: 1 }); expect(m.status).toBe(201);
    expect((await post('/api/agents/noah'.replace('/noah', ''), { name: 'Q', role: 'Tester' })).status).toBe(201);
    expect((await post('/api/agents/noah', { config: { modelConfigId: m.body.id, temperature: 0.1 } }, 'PATCH')).body.config.modelConfigId).toBe(m.body.id);
    expect((await post('/api/agents/noah', { config: { temperature: 9 } }, 'PATCH')).status).toBe(400);
    expect((await api(`/api/providers/${p.body.id}/credential`, { method: 'DELETE' })).body.hasCredential).toBe(false);
    const t = await post(`/api/providers/${p.body.id}/test`, {}); expect(t.body.ok).toBe(false); expect(t.raw).not.toContain('SECRET');
    expect((await post('/api/settings', { defaultModelConfigId: m.body.id, maxParallelTasks: 2 }, 'PATCH')).body).toMatchObject({ defaultModelConfigId: m.body.id, maxParallelTasks: 2 });
    expect((await post('/api/settings', { permissions: { send_email: 'restricted' } }, 'PATCH')).body.permissions.send_email).toBe('restricted');
    expect((await post('/api/settings', { permissions: { send_email: 'yolo' } }, 'PATCH')).status).toBe(400);
  });
  it('memory CRUD, tools listing and data backup work', async () => {
    const m = await post('/api/memory', { scope: 'shared', kind: 'preference', content: 'Owner likes short reports' }); expect(m.status).toBe(201);
    expect((await post(`/api/memory/${m.body.id}`, { content: 'Owner likes very short reports' }, 'PATCH')).body.content).toContain('very short');
    expect((await api('/api/memory?q=short')).body).toHaveLength(1); await api(`/api/memory/${m.body.id}`, { method: 'DELETE' }); expect((await api('/api/memory')).body).toHaveLength(0);
    const tools = (await api('/api/tools')).body; expect(tools.map((t: any) => t.name)).toEqual(expect.arrayContaining(['web_search', 'fetch_url', 'send_email', 'generate_report', 'ask_agent']));
    expect(tools.find((t: any) => t.name === 'send_email').defaultLevel).toBe('approval');
    const b = await post('/api/data/backup', {}); expect(b.body.file).toMatch(/\.db$/); expect((await api('/api/data/backups')).body[0].bytes).toBeGreaterThan(1000);
  });
  it('rejects foreign Host headers (DNS rebinding) and disallowed CORS origins', async () => {
    const port = (server.address() as AddressInfo).port;
    const status = await new Promise<number>((res) => http.get({ host: '127.0.0.1', port, path: '/api/health', headers: { host: 'evil.example.com' } }, (r) => { r.resume(); res(r.statusCode!); }));
    expect(status).toBe(403);
    expect((await api('/api/health', { headers: { origin: 'https://evil.example.com' } })).headers.get('access-control-allow-origin')).toBeNull();
    expect((await api('/api/health', { headers: { origin: 'http://localhost:5173' } })).headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
  });
});

describe('real-time event stream (SSE)', () => {
  const readSse = async (path: string, until: (e: any) => boolean, headers: Record<string, string> = {}) => {
    const ac = new AbortController(); const res = await fetch(base + path, { headers, signal: ac.signal }); const out: any[] = []; const dec = new TextDecoder(); let buf = '';
    const timer = setTimeout(() => ac.abort(), 8000);
    try { for await (const chunk of res.body as any) { buf += dec.decode(chunk); let i; while ((i = buf.indexOf('\n\n')) >= 0) { const frame = buf.slice(0, i); buf = buf.slice(i + 2); const d = frame.split('\n').find((l) => l.startsWith('data: ')); if (d) { const e = JSON.parse(d.slice(6)); out.push(e); if (until(e)) { ac.abort(); return out; } } } } } catch { /* aborted */ } finally { clearTimeout(timer); }
    return out;
  };
  it('streams live events, and replays missed events by Last-Event-ID / ?after so the UI recovers after a refresh', async () => {
    h.script.on('plan', plan([{ key: 'a', title: 'Quick research task', description: 'Do a quick research task for the owner.', agent: 'Noah', dependsOn: [] }, { key: 'd', title: 'Deliver', description: 'Deliver the final results for owner.', agent: 'Leo', dependsOn: ['a'], kind: 'deliver' }])).on('noah', final(LONG('r'), 'x')).on('leo', final(LONG('d'), 'z'));
    const start = (await api('/api/snapshot')).body.seq;
    const live = readSse(`/api/events/stream?after=${start}`, (e) => e.type === 'workflow.completed');
    await new Promise((r) => setTimeout(r, 100));
    await post('/api/workflows', { objective: 'Quick research then deliver it' });
    const events = await live;
    expect(events.at(-1).type).toBe('workflow.completed');
    const types = events.map((e) => e.type); for (const t of ['workflow.created', 'agent.status_changed', 'agent.task_started', 'agent.message_created', 'agent.task_completed']) expect(types).toContain(t);
    expect(events.every((e, i) => i === 0 || e.seq > events[i - 1].seq)).toBe(true);
    // "page refresh": reconnect from an old cursor → persisted events are replayed in order
    const replay = await readSse('/api/events/stream', (e) => e.type === 'workflow.completed', { 'last-event-id': String(start) });
    expect(replay.map((e) => e.seq)).toEqual(events.map((e) => e.seq));
    expect((await api(`/api/events?after=${start}&types=agent.task_started`)).body.every((e: any) => e.type === 'agent.task_started')).toBe(true);
  });
});
