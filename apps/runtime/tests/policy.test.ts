import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { FoundryError } from '../src/errors.js';
import { J, LONG, final, hang, makeHarness, plan, reopen, tool, waitFor, waitWorkflow, type Harness } from './helpers.js';
import { startServer } from './fakeProvider.js';
import { parseHarnessConfig, type HarnessConfig } from '@foundry/shared';
import { WorkspaceFs } from '../src/services/workspaceFs.js';

let h: Harness;
beforeEach(async () => { h = await makeHarness({ cfg: { smtp: { host: 'smtp.test', port: 587, user: 'owner@test', pass: 'SMTP-SECRET-PW-123', secure: false } } }); });
afterEach(async () => { await h.cleanup(); });
const onePlan = (agent = 'Noah') => plan([{ key: 't1', title: 'Research the topic', description: 'Research the topic thoroughly and report with sources.', agent, dependsOn: [] }, { key: 'd', title: 'Deliver', description: 'Deliver the final result of the work.', agent: 'Leo', dependsOn: ['t1'], kind: 'deliver' }]);
const agent = (id: string) => h.f.agents.get(id)!; const tdef = (n: string) => h.f.registry.get(n)!;
const cfg = (o: Record<string, unknown> = {}): HarnessConfig => parseHarnessConfig(o);

describe('policy engine', () => {
  it('decides outside the model, in a fixed order, and explains every denial', () => {
    const P = h.f.policy;
    expect(P.decide({ agent: agent('noah'), tool: tdef('web_search') })).toMatchObject({ decision: 'allow' });
    expect(P.decide({ agent: agent('noah'), tool: tdef('send_email') })).toMatchObject({ decision: 'approval', sideEffect: 'external_effect' });
    expect(P.decide({ agent: agent('noah'), tool: tdef('create_task') })).toMatchObject({ decision: 'deny', reasons: [expect.stringContaining('coordinator')] });
    expect(P.decide({ agent: agent('mira'), tool: tdef('create_task') }).decision).toBe('allow');
    expect(P.decide({ agent: agent('noah'), tool: tdef('write_file'), config: cfg({ tools: { deny: ['write_file'] } }) }).reasons.join()).toContain('denies write_file');
    expect(P.decide({ agent: agent('noah'), tool: tdef('send_email'), config: cfg({ tools: { allow: ['web_search'] } }) }).reasons.join()).toContain('allow-list');
    h.f.agents.updateConfig('noah', { permissionOverrides: { research: 'notify' } }); expect(P.decide({ agent: agent('noah'), tool: tdef('web_search') }).decision).toBe('notify');
    h.f.agents.updateConfig('noah', { permissionOverrides: { research: 'restricted' } }); expect(P.decide({ agent: agent('noah'), tool: tdef('web_search') }).decision).toBe('deny');
  });
  it('eval/replay modes refuse external effects and anything needing an approver, even if the permission level would allow it', () => {
    h.f.agents.updateConfig('noah', { permissionOverrides: { send_email: 'autonomous' } });
    expect(h.f.policy.decide({ agent: agent('noah'), tool: tdef('send_email'), mode: 'live' }).decision).toBe('allow');
    for (const mode of ['eval', 'replay'] as const) {
      expect(h.f.policy.decide({ agent: agent('noah'), tool: tdef('send_email'), mode })).toMatchObject({ decision: 'deny', reasons: [expect.stringContaining(`disabled in ${mode} mode`)] });
      expect(h.f.policy.decide({ agent: agent('noah'), tool: tdef('delete_file'), mode }).reasons.join()).toContain('no owner is present');
      expect(h.f.policy.decide({ agent: agent('noah'), tool: tdef('web_search'), mode }).decision).toBe('allow');
    }
  });
  it('simulates an agent\'s effective permissions for every tool before any workflow runs', () => {
    const sim = h.f.policy.simulate(agent('mira'), h.f.profiles.resolveFor(agent('mira')).config);
    expect(sim).toHaveLength(h.f.registry.all().length); expect(Object.fromEntries(sim.map((d) => [d.tool, d.decision]))).toMatchObject({ draft_email: 'allow', send_email: 'approval', delete_file: 'approval', create_task: 'allow' }); // Mira leads the team, so she may add tasks
    expect(h.f.policy.simulate(agent('ava'), h.f.profiles.resolveFor(agent('ava')).config).find((d) => d.tool === 'create_task')!.decision).toBe('deny');
    const coding = h.f.policy.simulate(agent('noah'), cfg({ tools: { allow: ['read_file', 'write_file'] } })); expect(coding.filter((d) => d.decision !== 'deny').map((d) => d.tool).sort()).toEqual(['read_file', 'write_file']);
  });
});

describe('task grants & credential proxy', () => {
  const session = () => { const t = h.f.workflows.create('x', null); const task = h.f.tasks.create({ workflowId: t.id, key: 'k', title: 'T', description: 'Do the thing carefully', kind: 'work', agentId: 'noah' }); const s = h.f.sessions.begin(task, agent('noah')); return { wfId: t.id, task, s }; };
  it('a task can only use the tools and credential capabilities it was granted, and only while the grant is valid', async () => {
    const { wfId, task, s } = session(); const auth = (toolName: string) => ({ sessionId: s.id, taskId: task.id, agentId: 'noah', tool: toolName });
    h.f.grants.issue({ sessionId: s.id, taskId: task.id, agentId: 'noah', tools: ['web_search'], capabilities: ['search'], allowedDomains: null, ttlMs: 60_000 });
    h.f.search.override = { async search() { return [{ title: 't', url: 'https://x.test', snippet: 's' }]; } };
    expect(await h.f.proxy.web(auth('web_search'), 'query here', 3)).toHaveLength(1);
    await expect(h.f.proxy.sendMail(auth('send_email'), { to: 'a@b.test', subject: 's', text: 'body text' })).rejects.toThrow(/not granted/);
    expect(h.mailerCalls?.length ?? h.sentMail.length).toBe(0);
    const uses = h.f.proxy.uses() as any[]; expect(uses.map((u) => `${u.capability}:${u.outcome}`)).toEqual(expect.arrayContaining(['search:granted', 'smtp.send:denied']));
    expect(h.f.security.list().some((e) => e.kind === 'credential_denied' && e.detail.capability === 'smtp.send')).toBe(true);
    // the executor refuses tools outside the grant, with the reason recorded
    const ctx = { workspace: h.f.workspace, deliverables: h.f.deliverables, messages: h.f.messages, agents: h.f.agents, hooks: {} as never };
    const out = await h.f.executor.run({ agent: agent('noah'), taskId: task.id, workflowId: wfId, step: 1, tool: 'write_file', rawArgs: { path: 'a.txt', content: 'x' }, signal: new AbortController().signal, sessionId: s.id, ctx });
    expect(out.denied).toBe(true); expect(out.text).toContain('outside this task');
    h.f.grants.revoke(s.id);
    await expect(h.f.proxy.web(auth('web_search'), 'query here', 3)).rejects.toThrow(/revoked/);
    expect((await h.f.executor.run({ agent: agent('noah'), taskId: task.id, workflowId: wfId, step: 2, tool: 'web_search', rawArgs: { query: 'query here' }, signal: new AbortController().signal, sessionId: s.id, ctx })).text).toContain('revoked');
    const exp = h.f.grants.issue({ sessionId: s.id, taskId: task.id, agentId: 'noah', tools: ['web_search'], capabilities: ['search'], allowedDomains: null, ttlMs: -1000 }); expect(exp.revoked).toBe(false); expect(h.f.grants.invalidReason(s.id)).toContain('expired');
  });
  it('tool code never receives credentials: the tool context exposes operations, and secrets are absent from tools, traces and events', async () => {
    let captured: any = null;
    h.f.registry.register({ name: 'probe', description: 'captures its own execution context', category: 'data_processing', input: z.object({}), outputDescription: 'ok', timeoutMs: 5000, sideEffect: 'none', idempotent: true, untrustedOutput: false, capabilities: [], maxOutputChars: 500, describe: () => ({ status: 'working', caption: 'Probing' }), async execute(_a, ctx) { captured = ctx; return { output: 'probed' }; } });
    h.script.on('plan', onePlan()).on('noah', tool('probe', {}), tool('send_email', { to: 'x@y.test', subject: 'S', body: 'Hello there, body text here.' }), final(LONG('Probed'), 'ok')).on('leo', final(LONG('Delivered'), 'ok'));
    const wf = h.f.engine.createWorkflow('Run the probe tool for me please');
    const ap = await waitFor(() => h.f.approvals.list('pending')[0], 10_000); h.f.approvals.resolve(ap.id, 'reject', 'no'); await waitWorkflow(h, wf.id, ['completed', 'failed']);
    expect(Object.keys(captured).sort()).toEqual(['agent', 'agents', 'auth', 'deliverables', 'hooks', 'messages', 'net', 'proxy', 'signal', 'taskId', 'workflowId', 'workspace'].sort()); // no cfg / mailer / search handles
    expect(JSON.stringify(captured, (_k, v) => (typeof v === 'function' ? undefined : v))).not.toContain('SMTP-SECRET-PW');
    expect(JSON.stringify(h.f.traces.spans(wf.id))).not.toContain('SMTP-SECRET-PW'); expect(JSON.stringify(h.events)).not.toContain('SMTP-SECRET-PW'); expect(JSON.stringify(h.f.proxy.uses())).not.toContain('SMTP-SECRET-PW');
  });
  it('an approved email goes through the proxy under a valid grant (and is recorded as a credential use)', async () => {
    h.script.on('plan', onePlan()).on('noah', tool('send_email', { to: 'x@y.test', subject: 'S', body: 'Hello there, body text here.' }), final(LONG('Sent'), 'ok')).on('leo', final(LONG('Delivered'), 'ok'));
    const wf = h.f.engine.createWorkflow('Send the email once I approve it please');
    h.f.approvals.resolve((await waitFor(() => h.f.approvals.list('pending')[0], 10_000)).id, 'approve'); await waitWorkflow(h, wf.id, ['completed', 'failed']);
    expect(h.sentMail).toHaveLength(1); expect(h.sentMail[0].from).toBe('owner@test'); // From resolved inside the proxy from server-side config
    expect((h.f.proxy.uses() as any[]).some((u) => u.capability === 'smtp.send' && u.outcome === 'granted' && u.tool === 'send_email')).toBe(true);
    expect(h.f.grants.invalidReason(h.f.sessions.forTask(h.f.tasks.byKey(wf.id, 't1')!.id)[0].id)).toContain('revoked'); // revoked when the run ended
  });
});

describe('network allow-list & isolated execution', () => {
  const ctx = () => ({ workspace: h.f.workspace, deliverables: h.f.deliverables, messages: h.f.messages, agents: h.f.agents, hooks: {} as never });
  const run = (tool: string, rawArgs: unknown, extra: Record<string, unknown> = {}) => h.f.executor.run({ agent: agent('noah'), taskId: 'tx', workflowId: 'wfx', step: Math.floor(Math.random() * 1e6), tool, rawArgs, signal: new AbortController().signal, ctx: ctx(), ...extra } as never);
  it('fetch_url obeys the profile\'s allowed-domain list and records blocked attempts as security events', async () => {
    const srv = await startServer((_r, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<title>Ok</title><p>hello</p>'); });
    const blocked = await run('fetch_url', { url: srv.url }, { config: cfg({ tools: { network: { allowedDomains: ['allowed.example'] } } }) });
    expect(blocked.ok).toBe(false); expect(blocked.text).toContain('allowed-domain list'); expect(h.f.security.list().some((e) => e.kind === 'network_blocked')).toBe(true);
    const ok = await run('fetch_url', { url: srv.url }, { config: cfg({ tools: { network: { allowedDomains: ['127.0.0.1'] } } }) }); expect(ok.ok).toBe(true); expect(ok.text).toContain('hello');
    await srv.close();
  });
  it('eval mode serves the network from fixtures, sandboxes files in a scratch workspace, and cannot send email', async () => {
    const env = { fixtures: { search: [{ query: 'acme', results: [{ title: 'Acme', url: 'https://acme.test', snippet: 'fixture' }] }], pages: { 'https://acme.test': '<title>Acme</title><p>Fixture page</p>' } }, workspace: new WorkspaceFs(path.join(h.dir, 'scratch')) };
    const s = await run('web_search', { query: 'about acme' }, { mode: 'eval', env }); expect(s.text).toContain('Acme'); expect(s.text).toContain('acme.test');
    const f = await run('fetch_url', { url: 'https://acme.test' }, { mode: 'eval', env }); expect(f.text).toContain('Fixture page');
    expect((await run('fetch_url', { url: 'https://other.test' }, { mode: 'eval', env })).text).toContain('not in this evaluation');
    const w = await run('write_file', { path: 'notes.txt', content: 'scratch' }, { mode: 'eval', env }); expect(w.ok).toBe(true);
    expect(fs.existsSync(path.join(h.dir, 'scratch', 'notes.txt'))).toBe(true); expect(h.f.workspace.exists('notes.txt')).toBe(false);
    h.f.agents.updateConfig('noah', { permissionOverrides: { send_email: 'autonomous' } });
    const m = await run('send_email', { to: 'a@b.test', subject: 'S', body: 'Body text here ok.' }, { mode: 'eval', env }); expect(m.denied).toBe(true); expect(m.text).toContain('disabled in eval mode'); expect(h.sentMail).toHaveLength(0);
  });
});

describe('kill switch', () => {
  it('stops everything, revokes grants, blocks starting work / model calls / tools / credentials until released, and survives a restart', async () => {
    h.script.on('plan', onePlan()).on('noah', hang);
    const wf = h.f.engine.createWorkflow('Research something I will kill immediately');
    await waitFor(() => h.f.tasks.byKey(wf.id, 't1')?.status === 'running', 10_000);
    const sid = h.f.sessions.forTask(h.f.tasks.byKey(wf.id, 't1')!.id)[0].id; expect(h.f.grants.invalidReason(sid)).toBeNull();
    const r = h.f.engine.killAll('test'); expect(r.workflows).toBe(1); expect(r.grantsRevoked).toBeGreaterThanOrEqual(1);
    expect(h.f.workflows.dto(wf.id).status).toBe('cancelled'); expect(h.f.grants.invalidReason(sid)).toContain('revoked'); await h.f.engine.idle(); expect(h.f.engine.runningCount()).toBe(0);
    expect(() => h.f.engine.createWorkflow('Try starting new work while killed please')).toThrow(/kill switch/);
    await expect(h.f.gateway.call({ agentId: 'noah', purpose: 't', messages: [{ role: 'user', content: 'hi' }] })).rejects.toThrow(/kill switch/);
    expect(h.f.policy.decide({ agent: agent('noah'), tool: tdef('web_search') })).toMatchObject({ decision: 'deny', reasons: [expect.stringContaining('kill switch')] });
    expect(h.f.security.list().map((e) => e.kind)).toContain('kill_switch_engaged'); expect(h.events.some((e) => e.type === 'security.kill_switch' && e.payload.killed === true)).toBe(true);
    await h.f.stop(); const h2 = reopen(h);
    expect(h2.f.security.isKilled()).toBe(true); expect(() => h2.f.engine.createWorkflow('Still blocked after a restart please')).toThrow(/kill switch/);
    h2.f.engine.releaseKill(); expect(h2.f.security.isKilled()).toBe(false);
    h2.script.on('plan', onePlan()).on('noah', final(LONG('Works again'), 'ok')).on('leo', final(LONG('Delivered'), 'ok'));
    const wf2 = h2.f.engine.createWorkflow('Research something now that it is released'); expect((await waitWorkflow(h2, wf2.id, ['completed', 'failed'])).status).toBe('completed');
    await h2.f.stop(); h.f = h2.f;
  });
});
