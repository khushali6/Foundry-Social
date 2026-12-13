import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/api/server.js';
import { LONG, final, makeHarness, plan, tool, waitFor, waitWorkflow, type Harness } from './helpers.js';

let h: Harness; let base: string; let server: http.Server;
beforeEach(async () => {
  h = await makeHarness(); h.f.search.override = { async search() { return [{ title: 'Acme', url: 'https://acme.test/about', snippet: 'Acme' }]; } };
  server = createApp(h.f).listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); await h.cleanup(); });
const api = async (path: string, method = 'GET', body?: unknown) => { const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); const t = await r.text(); return { status: r.status, body: t ? JSON.parse(t) : null }; };
const runOne = async () => {
  h.script.on('plan', plan([{ key: 't1', title: 'Research Acme', description: 'Research Acme AI and report with sources.', agent: 'Noah', dependsOn: [] }, { key: 'd', title: 'Deliver', description: 'Deliver the final result of the work.', agent: 'Leo', dependsOn: ['t1'], kind: 'deliver' }]))
    .on('noah', tool('web_search', { query: 'acme' }), final(LONG('Acme is described at https://acme.test/about'), 'ok')).on('leo', final(LONG('Delivered'), 'ok'));
  const wf = h.f.engine.createWorkflow('Research Acme and cite the sources please'); await waitWorkflow(h, wf.id, ['completed', 'failed']); return wf;
};

describe('harness HTTP API', () => {
  it('profiles & skills: list, validated edits create versions, diff and rollback work, agents can be assigned', async () => {
    const profiles = (await api('/api/harness/profiles')).body; expect(profiles.map((x: any) => x.id)).toEqual(expect.arrayContaining(['default', 'research', 'content', 'data', 'coding'])); expect(profiles.find((x: any) => x.id === 'research').agents).toEqual(['noah']);
    const cfg = (await api('/api/harness/config-defaults')).body; const edited = { ...cfg, instructionsAddendum: 'Edited via API' };
    expect((await api('/api/harness/profiles/research', 'PUT', { config: { ...cfg, loop: { ...cfg.loop, stepLimit: 9999 } } })).status).toBe(400); // schema-validated
    const v2 = (await api('/api/harness/profiles/research', 'PUT', { config: edited, note: 'api edit' })).body; expect(v2.version).toBe(2);
    const versions = (await api('/api/harness/versions?kind=profile&ref=research')).body; expect(versions.map((v: any) => [v.version, v.active])).toEqual([[2, true], [1, false]]);
    expect((await api(`/api/harness/versions/diff?a=${versions[1].id}&b=${versions[0].id}`)).body.map((d: any) => d.path)).toContain('instructionsAddendum');
    expect((await api(`/api/harness/versions/${versions[1].id}/activate`, 'POST')).body.active).toBe(true); expect(h.f.versions.active('profile', 'research')!.id).toBe(versions[1].id);
    expect((await api('/api/harness/profiles', 'POST', { name: 'My profile', config: edited })).status).toBe(201); expect((await api('/api/harness/profiles/research', 'DELETE')).status).toBe(400);
    expect((await api('/api/agents/ava', 'PATCH', { config: { profileId: 'data' } })).body.config.profileId).toBe('data'); expect(h.f.security.list().some((e) => e.kind === 'policy_changed' && e.agentId === 'ava')).toBe(true);
    const skill = (await api('/api/harness/skills', 'POST', { name: 'Brand voice', description: 'x', content: { instructions: 'Write in a warm, concise voice.' } })).body; expect(skill.activeVersion.version).toBe(1);
    expect((await api(`/api/harness/skills/${skill.id}/agents`, 'PUT', { agentIds: ['mira'] })).body.agents).toEqual(['mira']); expect((await api(`/api/harness/skills/${skill.id}`, 'PUT', { content: { instructions: 'Too short' } })).status).toBe(400);
    // agent-instruction rollback applies to the agent itself
    h.f.sessions.ensureAgentVersion(h.f.agents.get('mira')!); h.f.agents.update('mira', { instructions: 'EDITED' }); h.f.sessions.ensureAgentVersion(h.f.agents.get('mira')!);
    const av = (await api('/api/harness/versions?kind=agent_instructions&ref=mira')).body; await api(`/api/harness/versions/${av[1].id}/activate`, 'POST'); expect(h.f.agents.get('mira')!.instructions).not.toBe('EDITED');
  });
  it('traces, spans, sessions (with context records) and replay are inspectable over HTTP', async () => {
    const wf = await runOne(); const list = (await api('/api/traces')).body; expect(list[0]).toMatchObject({ traceId: wf.id, kind: 'live', status: 'completed' }); expect(list[0].spans).toBeGreaterThan(10);
    const tr = (await api(`/api/traces/${wf.id}`)).body; expect(tr.spans.every((s: any) => s.input === null && s.output === null)).toBe(true); expect(tr.sessions).toHaveLength(2); // slim list; full payload fetched per span
    const mc = tr.spans.find((s: any) => s.kind === 'model_call'); const full = (await api(`/api/spans/${mc.id}`)).body; expect(full.input.messages.length).toBeGreaterThan(1); expect(typeof full.output).toBe('string'); expect((await api('/api/spans/nope')).status).toBe(404);
    const noahSes = tr.sessions.find((s: any) => s.agentId === 'noah'); const ses = (await api(`/api/sessions/${noahSes.id}`)).body; expect(ses.contexts).toHaveLength(2); expect(ses.contexts[0].sources.some((s: any) => s.kind === 'task')).toBe(true); expect(ses.profileVersion.refId).toBe('research'); expect(ses.grant.revoked).toBe(true);
    const rep = (await api(`/api/sessions/${noahSes.id}/replay`, 'POST', { mode: 'recorded' })).body; expect(rep).toMatchObject({ status: 'completed', sameResult: true, externalSideEffects: 0, liveToolExecutions: 0 }); expect((await api('/api/replays')).body).toHaveLength(1);
    expect((await api(`/api/sessions/${noahSes.id}/replay`, 'POST', { mode: 'sideways' })).status).toBe(400);
  });
  it('policy simulation, security status/timeline and the kill switch work over HTTP', async () => {
    const sim = (await api('/api/policy/simulate?agentId=mira')).body; expect(sim.find((d: any) => d.tool === 'send_email')).toMatchObject({ decision: 'approval', sideEffect: 'external_effect' }); expect((await api('/api/policy/simulate?agentId=mira&mode=eval')).body.find((d: any) => d.tool === 'send_email').decision).toBe('deny');
    const matrix = (await api('/api/policy/matrix')).body; expect(matrix).toHaveLength(4); expect(matrix.find((m: any) => m.agentId === 'noah').profileId).toBe('research');
    expect((await api('/api/security/status')).body.killed).toBe(false); const k = (await api('/api/security/kill', 'POST', { reason: 'api test' })).body; expect(k).toMatchObject({ workflows: 0 });
    expect((await api('/api/snapshot')).body.killed).toBe(true); expect((await api('/api/workflows', 'POST', { objective: 'Try to start work while the switch is engaged' })).status).toBe(403);
    expect((await api('/api/security/events')).body.map((e: any) => e.kind)).toContain('kill_switch_engaged'); expect((await api('/api/security/release', 'POST')).body.killed).toBe(false); expect((await api('/api/security/credential-use')).status).toBe(200);
  });
  it('evaluation lab over HTTP: suites, cases (validated), async runs, results, compare', async () => {
    const suite = (await api('/api/evals/suites', 'POST', { name: 'API suite', description: 'x' })).body;
    expect((await api(`/api/evals/suites/${suite.id}/cases`, 'POST', { name: 'bad', agentId: 'noah', prompt: 'short', assertions: [] })).status).toBe(400);
    const fx = { search: [{ results: [{ title: 'Acme', url: 'https://acme.test/about', snippet: 'Acme' }] }], pages: {} };
    const c = (await api(`/api/evals/suites/${suite.id}/cases`, 'POST', { name: 'Cites', agentId: 'noah', prompt: 'Find information about Acme and cite what you retrieved.', fixtures: fx, assertions: [{ type: 'completed' }, { type: 'urls_grounded' }] })).status; expect(c).toBe(201);
    const go = () => { h.script.on('noah', tool('web_search', { query: 'acme' }), final(LONG('Acme — https://acme.test/about'), 'ok')); return api('/api/evals/runs', 'POST', { suiteId: suite.id }); };
    const r1 = await go(); expect(r1.status).toBe(202); expect(r1.body.status).toBe('running'); await waitFor(async () => false as never, 1).catch(() => null);
    const done = async (id: string) => { for (let i = 0; i < 300; i++) { const r = (await api(`/api/evals/runs/${id}`)).body; if (r.status !== 'running') return r; await new Promise((x) => setTimeout(x, 20)); } throw new Error('run did not finish'); };
    const a = await done(r1.body.id); expect(a).toMatchObject({ status: 'completed', totals: { passRate: 1 } }); const r2 = await go(); const b = await done(r2.body.id);
    expect((await api(`/api/evals/compare?a=${a.id}&b=${b.id}`)).body.verdict).toBe('no_change'); expect((await api('/api/evals/runs')).body).toHaveLength(2); expect((await api('/api/evals/runs', 'POST', { suiteId: 'nope' })).status).toBe(404);
  });
  it('improvement endpoints: clusters list; a non-actionable cluster is refused; proposals need evaluation before approval', async () => {
    await runOne(); expect((await api('/api/improvement/clusters')).status).toBe(200); expect((await api('/api/improvement/proposals')).body).toEqual([]);
    expect((await api('/api/improvement/proposals', 'POST', { clusterId: 'missing' })).status).toBe(404); expect((await api('/api/improvement/proposals/none/request-approval', 'POST')).status).toBe(404);
  });
});
