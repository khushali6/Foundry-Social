import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LONG, final, makeHarness, plan, tool, waitFor, waitWorkflow, type Harness } from './helpers.js';
import { startServer } from './fakeProvider.js';
import { safeFetch, isPrivateAddress, htmlToText } from '../src/tools/safeFetch.js';
import { WorkspaceFs } from '../src/services/workspaceFs.js';
import { parseDuckDuckGoHtml } from '../src/tools/search.js';
import { redact } from '../src/security/redact.js';
import { SecretBox } from '../src/security/crypto.js';
import { effectiveLevel } from '../src/tools/executor.js';

let h: Harness;
beforeEach(async () => { h = await makeHarness(); });
afterEach(async () => { await h.cleanup(); });

const emailPlan = (agent = 'Mira') => plan([{ key: 't1', title: 'Email the founder', description: 'Send the introduction email to the founder now.', agent, dependsOn: [], kind: 'work' }, { key: 'd', title: 'Deliver', description: 'Deliver the final outcome to the owner.', agent: 'Leo', dependsOn: ['t1'], kind: 'deliver' }]);
const mail = { to: 'a@b.test', subject: 'Hi', body: 'Hello there, nice to meet you.' };

describe('human-in-the-loop approvals (backend-enforced)', () => {
  it('does not execute a gated action until approved; executes exactly once afterwards', async () => {
    h.script.on('plan', emailPlan()).on('mira', tool('send_email', mail), final(LONG('The email was sent after owner approval'), 'sent')).on('leo', final(LONG('Delivered'), 'ok'));
    const wf = h.f.engine.createWorkflow('Email the founder only with my approval');
    const ap = await waitFor(() => h.f.approvals.list('pending')[0], 10_000);
    expect(ap.kind).toBe('tool_action'); expect(ap.proposedAction.tool).toBe('send_email');
    await new Promise((r) => setTimeout(r, 200));
    expect(h.sentMail).toHaveLength(0);
    expect(h.f.presence.get('mira').status).toBe('waiting_approval');
    expect(h.events.some((e) => e.type === 'approval.requested' && e.agentId === 'mira')).toBe(true);
    h.f.approvals.resolve(ap.id, 'approve');
    expect((await waitWorkflow(h, wf.id, ['completed', 'failed'])).status).toBe('completed');
    expect(h.sentMail).toHaveLength(1);
    const decisions = h.f.db.prepare('SELECT decision, decided_by FROM approval_decisions WHERE approval_id=?').all(ap.id);
    expect(decisions).toEqual([{ decision: 'approve', decided_by: 'owner' }]);
    expect(h.f.audit.list().some((a: any) => a.action === 'approval.approve')).toBe(true);
  });
  it('rejection means the action never runs and the agent is told', async () => {
    h.script.on('plan', emailPlan()).on('mira', tool('send_email', mail), final(LONG('Owner declined, so I did not send the email'), 'not sent')).on('leo', final(LONG('Delivered'), 'ok'));
    const wf = h.f.engine.createWorkflow('Email the founder only with my approval');
    const ap = await waitFor(() => h.f.approvals.list('pending')[0], 10_000);
    h.f.approvals.resolve(ap.id, 'reject', 'Not yet');
    await waitWorkflow(h, wf.id, ['completed', 'failed']);
    expect(h.sentMail).toHaveLength(0);
    const seen = h.mock.calls.filter((c) => c.messages[0].content.includes('You are Mira,')).flatMap((c) => c.messages).map((m) => m.content);
    const obs = seen.find((c) => c.startsWith('Observation (send_email)'))!;
    expect(obs).toContain('NOT EXECUTED'); expect(obs).toContain('Not yet');
  });
  it('request-changes sends feedback to the agent, which can propose again', async () => {
    h.script.on('plan', emailPlan()).on('mira', tool('send_email', mail), tool('send_email', { ...mail, subject: 'Hi (shorter)' }), final(LONG('Sent the revised email'), 'sent')).on('leo', final(LONG('Delivered'), 'ok'));
    const wf = h.f.engine.createWorkflow('Email the founder, with changes if I ask');
    const a1 = await waitFor(() => h.f.approvals.list('pending')[0], 10_000);
    h.f.approvals.resolve(a1.id, 'request_changes', 'Make the subject shorter');
    const a2 = await waitFor(() => h.f.approvals.list('pending').find((a) => a.id !== a1.id), 10_000);
    expect(h.sentMail).toHaveLength(0);
    h.f.approvals.resolve(a2.id, 'approve');
    await waitWorkflow(h, wf.id, ['completed', 'failed']);
    expect(h.sentMail.map((m) => m.subject)).toEqual(['Hi (shorter)']);
  });
  it('cannot resolve an approval twice, and request_changes needs a comment', () => {
    const a = h.f.approvals.request({ agentId: 'mira', kind: 'tool_action', dedupeKey: 'k1', title: 't', description: 'd', proposedAction: {} });
    expect(() => h.f.approvals.resolve(a.id, 'request_changes', '  ')).toThrow(/describe the changes/);
    h.f.approvals.resolve(a.id, 'approve');
    expect(() => h.f.approvals.resolve(a.id, 'reject')).toThrow(/already resolved/);
    expect(h.f.approvals.request({ agentId: 'mira', kind: 'tool_action', dedupeKey: 'k1', title: 't', description: 'd', proposedAction: {} }).id).toBe(a.id); // idempotent
  });
  it('autonomous override skips approval; notify level runs and notifies', async () => {
    h.f.agents.updateConfig('mira', { permissionOverrides: { send_email: 'notify' } });
    h.script.on('plan', emailPlan()).on('mira', tool('send_email', mail), final(LONG('Sent with notification only'), 'sent')).on('leo', final(LONG('Delivered'), 'ok'));
    const wf = h.f.engine.createWorkflow('Email the founder, notify me only');
    await waitWorkflow(h, wf.id, ['completed', 'failed']);
    expect(h.sentMail).toHaveLength(1);
    expect(h.f.approvals.list('all').length).toBe(0);
    expect(h.events.some((e) => e.type === 'system.notice' && e.payload.notify === true)).toBe(true);
  });
});

describe('tool permissions', () => {
  it('restricted tools are refused by the backend even if the model calls them, and are hidden from the prompt', async () => {
    h.f.agents.updateConfig('mira', { permissionOverrides: { send_email: 'restricted' } });
    h.script.on('plan', emailPlan()).on('mira', tool('send_email', mail), final(LONG('I was not permitted to send email'), 'blocked')).on('leo', final(LONG('Delivered'), 'ok'));
    const wf = h.f.engine.createWorkflow('Try to email while restricted');
    await waitWorkflow(h, wf.id, ['completed', 'failed']);
    expect(h.sentMail).toHaveLength(0); expect(h.f.approvals.list('all')).toHaveLength(0);
    const first = h.mock.calls.find((c) => c.messages[0].content.includes('You are Mira,'))!;
    expect(first.messages[0].content).not.toContain('- send_email');
    expect(h.events.some((e) => e.type === 'tool.denied')).toBe(true);
    expect(h.f.executor.list({ agentId: 'mira' }).find((t) => t.tool === 'send_email')!.status).toBe('denied');
  });
  it('spend_money is restricted by default; allowedTools whitelist is enforced; planner-only tools are hidden from others', () => {
    expect(effectiveLevel(h.f.agents.get('noah')!, 'spend_money', {})).toBe('restricted');
    expect(effectiveLevel(h.f.agents.get('noah')!, 'send_email', {})).toBe('approval');
    expect(effectiveLevel(h.f.agents.get('noah')!, 'research', {})).toBe('autonomous');
    h.f.agents.updateConfig('noah', { allowedTools: ['web_search'] });
    expect(h.f.executor.availableTools(h.f.agents.get('noah')!).map((t) => t.tool.name)).toEqual(['web_search']);
    expect(h.f.executor.availableTools(h.f.agents.get('leo')!).map((t) => t.tool.name)).not.toContain('create_task');
    expect(h.f.executor.availableTools(h.f.agents.get('mira')!).map((t) => t.tool.name)).toContain('create_task');
    h.f.settings.patch({ permissions: { research: 'restricted' } });
    expect(effectiveLevel(h.f.agents.get('ava')!, 'research', h.f.settings.get().permissions)).toBe('restricted');
  });
  it('invalid tool arguments become an error observation, not a crash', async () => {
    h.script.on('plan', emailPlan('Noah')).on('noah', tool('web_search', { query: 1 }), tool('nonexistent_tool', {}), final(LONG('Gave up on bad tools'), 'ok')).on('leo', final(LONG('Delivered'), 'ok'));
    const wf = h.f.engine.createWorkflow('Call tools with bad arguments');
    expect((await waitWorkflow(h, wf.id, ['completed', 'failed'])).status).toBe('completed');
    const obs = h.mock.calls.flatMap((c) => c.messages).map((m) => m.content);
    expect(obs.some((c) => c.includes('Invalid arguments for web_search'))).toBe(true); expect(obs.some((c) => c.includes('Unknown tool "nonexistent_tool"'))).toBe(true);
  });
});

describe('sandboxing', () => {
  it('workspace paths cannot escape (.., absolute, symlink)', () => {
    const ws = new WorkspaceFs(path.join(h.dir, 'ws2'));
    ws.write('a/b.txt', 'hi'); expect(ws.read('a/b.txt').content).toBe('hi');
    expect(() => ws.read('../../etc/passwd')).toThrow(/escapes/);
    expect(() => ws.write('/../../tmp/x', 'x')).toThrow(/escapes/);
    fs.symlinkSync('/etc', path.join(ws.root, 'link'));
    expect(() => ws.read('link/passwd')).toThrow(/symlink/);
    expect(() => ws.delete('a')).toThrow(/directories/);
  });
  it('SSRF: blocks loopback/private/metadata targets, bad schemes and private redirects', async () => {
    for (const a of ['127.0.0.1', '10.0.0.5', '192.168.1.1', '172.16.0.1', '169.254.169.254', '::1', 'fd00::1', '::ffff:127.0.0.1']) expect(isPrivateAddress(a), a).toBe(true);
    for (const a of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111']) expect(isPrivateAddress(a), a).toBe(false);
    await expect(safeFetch('http://127.0.0.1:8099/')).rejects.toThrow(/private/);
    await expect(safeFetch('http://169.254.169.254/latest/meta-data')).rejects.toThrow(/private/);
    await expect(safeFetch('http://localhost:8099/')).rejects.toThrow(/private|Blocked/);
    await expect(safeFetch('file:///etc/passwd')).rejects.toThrow(/http/);
    const srv = await startServer((_r, res) => { res.writeHead(302, { location: 'http://169.254.169.254/' }); res.end(); });
    try { await expect(safeFetch(srv.url, { allowPrivate: false })).rejects.toThrow(/private|Blocked/); } finally { await srv.close(); }
  });
  it('fetch_url reads pages through the tool (private allowed only in test mode) and extracts text', async () => {
    const srv = await startServer((_r, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<html><head><title>Acme AI</title><meta name="description" content="Agents"></head><body><script>x()</script><h1>About</h1><p>Founded by <b>John Roe</b>.</p><a href="https://acme.test/team">Team</a></body></html>'); });
    h.script.on('plan', emailPlan('Noah')).on('noah', tool('fetch_url', { url: srv.url }), final(LONG('Read the page successfully'), 'ok')).on('leo', final(LONG('Delivered'), 'ok'));
    const wf = h.f.engine.createWorkflow('Read the acme page for me please');
    await waitWorkflow(h, wf.id, ['completed', 'failed']); await srv.close();
    const obs = h.mock.calls.flatMap((c) => c.messages).find((m) => m.content.startsWith('Observation (fetch_url)'))!.content;
    expect(obs).toContain('Title: Acme AI'); expect(obs).toContain('Founded by John Roe'); expect(obs).not.toContain('x()');
    expect(htmlToText('<p>a &amp; b</p>').text).toBe('a & b');
  });
  it('parses DuckDuckGo result markup', () => {
    const html = `<div class="result"><h2><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Facme.test%2Fabout&amp;rut=abc">Acme &amp; Co</a></h2><a class="result__snippet" href="x">Agents <b>for</b> teams</a></div><div class="result"><a class="result__a" href="https://beta.test/">Beta</a><a class="result__snippet">Beta snippet</a></div>`;
    expect(parseDuckDuckGoHtml(html, 5)).toEqual([{ title: 'Acme & Co', url: 'https://acme.test/about', snippet: 'Agents for teams' }, { title: 'Beta', url: 'https://beta.test/', snippet: 'Beta snippet' }]);
  });
});

describe('secrets', () => {
  it('stores keys encrypted, never returns them, and redacts them from errors/logs', () => {
    const KEY = 'sk-test-SUPERSECRET1234567890abcdef';
    const p = h.f.providers.create({ kind: 'openai', name: 'OpenAI', apiKey: KEY });
    expect(JSON.stringify(p)).not.toContain('SUPERSECRET'); expect(p.keyHint).toBe('••••cdef'); expect(p.keySource).toBe('stored');
    expect(JSON.stringify(h.f.providers.list())).not.toContain('SUPERSECRET');
    const dbBytes = fs.readFileSync(path.join(h.dir, 'foundry.db')).toString('latin1') + (fs.existsSync(path.join(h.dir, 'foundry.db-wal')) ? fs.readFileSync(path.join(h.dir, 'foundry.db-wal')).toString('latin1') : '');
    expect(dbBytes).not.toContain('SUPERSECRET');
    expect(h.f.providers.connection(p.id).apiKey).toBe(KEY); // decrypts server-side only
    expect(redact(`failed with ${KEY} and Bearer abcdefghijklmnop1234 and ?key=AIzaSyAAAAAAAAAAAAAAAAAAAAAA`, [KEY])).not.toMatch(/SUPERSECRET|abcdefghijklmnop|AIzaSy/);
    // Without an env master key a random one is generated into a 0600 file outside the database.
    const dir = path.join(h.dir, 'keytest'); const box = new SecretBox(dir, null); const enc = box.encrypt('hello');
    expect(enc.ciphertext).not.toContain('hello'); expect(new SecretBox(dir, null).decrypt(enc)).toBe('hello');
    expect(fs.statSync(path.join(dir, 'master.key')).mode & 0o777).toBe(0o600);
    expect(() => new SecretBox(path.join(h.dir, 'other'), null).decrypt(enc)).toThrow();
  });
  it('removing the credential deletes it', () => {
    const p = h.f.providers.create({ kind: 'groq', name: 'Groq', apiKey: 'gsk_abcdefghijklmnopqrstuvwxyz' });
    h.f.providers.removeCredential(p.id);
    expect(h.f.providers.get(p.id)!.hasCredential).toBe(false);
    expect(h.f.db.prepare('SELECT COUNT(*) n FROM credentials').get()).toEqual({ n: 0 });
    expect(() => h.f.providers.connection(p.id)).toThrow(/No API key/);
  });
  it('picks up keys from environment variables without storing them', () => {
    const f2 = h.f; (f2.env as any).proc = { GROQ_API_KEY: 'gsk_envkey1234567890abcdef' };
    f2.providers.seedFromEnv();
    const p = f2.providers.list().find((x) => x.kind === 'groq')!;
    expect(p.keySource).toBe('env'); expect(f2.providers.connection(p.id).apiKey).toBe('gsk_envkey1234567890abcdef');
    expect(f2.db.prepare('SELECT COUNT(*) n FROM credentials').get()).toEqual({ n: 0 });
  });
});
