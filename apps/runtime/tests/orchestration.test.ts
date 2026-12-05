import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { J, LONG, final, hang, makeHarness, plan, tool, waitFor, waitWorkflow, type Harness } from './helpers.js';
import { validatePlan } from '../src/orchestration/planner.js';

let h: Harness;
beforeEach(async () => { h = await makeHarness(); });
afterEach(async () => { await h.cleanup(); });

const diamond = plan([
  { key: 'a', title: 'Research competitors', description: 'Research the competitors and list sources.', agent: 'Noah', dependsOn: [], kind: 'work' },
  { key: 'b', title: 'Brainstorm angles', description: 'Brainstorm creative campaign angles for us.', agent: 'Bobo', dependsOn: [], kind: 'work' },
  { key: 'c', title: 'Review all work', description: 'Review the research and ideas for quality.', agent: 'Ava', dependsOn: ['a', 'b'], kind: 'review' },
  { key: 'd', title: 'Deliver', description: 'Prepare the final deliverable for the owner.', agent: 'Leo', dependsOn: ['c'], kind: 'deliver' },
]);
const script = () => h.script.on('plan', diamond).on('noah', final(LONG('NOAH-RESEARCH-RESULT with sources'), 'research done')).on('bobo', final(LONG('BOBO-IDEAS-RESULT three concepts'), 'ideas done'))
  .on('ava', final('Everything is accurate and complete.', 'passed', { verdict: 'pass', issues: [] })).on('leo', final(LONG('Final deliverable'), 'delivered'));
const order = () => h.events.filter((e) => e.type === 'agent.task_started' || e.type === 'agent.task_completed').map((e) => `${e.type === 'agent.task_started' ? 'start' : 'done'}:${e.payload.key}`);

describe('dependencies, parallel & sequential execution', () => {
  it('runs independent tasks in parallel, then fans in through dependencies', async () => {
    h.mock.latencyMs = 60; script();
    const wf = h.f.engine.createWorkflow('Analyse competitors and brainstorm a campaign');
    expect((await waitWorkflow(h, wf.id, ['completed', 'failed'])).status).toBe('completed');
    const o = order();
    expect(o.indexOf('start:b')).toBeLessThan(o.indexOf('done:a')); // b started before a finished → parallel
    expect(o.indexOf('start:c')).toBeGreaterThan(Math.max(o.indexOf('done:a'), o.indexOf('done:b')));
    expect(o.indexOf('start:d')).toBeGreaterThan(o.indexOf('done:c'));
    // context passing: the reviewer saw both upstream results
    const ava = h.mock.calls.find((c) => c.messages[0].content.includes('You are Ava,'))!.messages[1].content;
    expect(ava).toContain('NOAH-RESEARCH-RESULT'); expect(ava).toContain('BOBO-IDEAS-RESULT'); expect(ava).toContain('You are reviewing');
  });
  it('honours maxParallelTasks=1 (sequential execution)', async () => {
    h.f.settings.patch({ maxParallelTasks: 1 }); h.mock.latencyMs = 30; script();
    const wf = h.f.engine.createWorkflow('Analyse competitors and brainstorm a campaign');
    await waitWorkflow(h, wf.id, ['completed', 'failed']);
    const o = order().filter((x) => !x.endsWith(':plan"') && !x.includes('plan'));
    for (let i = 0; i < o.length; i += 2) expect(o[i].startsWith('start') && o[i + 1].startsWith('done') && o[i].split(':')[1] === o[i + 1].split(':')[1], o.join(',')).toBe(true);
  });
  it('one agent runs one task at a time', async () => {
    h.mock.latencyMs = 20;
    h.script.on('plan', plan([{ key: 'a', title: 'First noah task', description: 'First research task for Noah to do.', agent: 'Noah', dependsOn: [] }, { key: 'b', title: 'Second noah task', description: 'Second research task for Noah to do.', agent: 'Noah', dependsOn: [] }, { key: 'd', title: 'Deliver', description: 'Deliver the final results for owner.', agent: 'Leo', dependsOn: ['a', 'b'], kind: 'deliver' }]))
      .on('noah', final(LONG('first'), 'x'), final(LONG('second'), 'y')).on('leo', final(LONG('delivered'), 'z'));
    const wf = h.f.engine.createWorkflow('Two tasks for the same agent');
    await waitWorkflow(h, wf.id, ['completed', 'failed']);
    const o = order().filter((x) => x.includes(':a') || x.includes(':b'));
    expect(o).toEqual(['start:a', 'done:a', 'start:b', 'done:b']);
  });
  it('persists the graph: dependencies are rows, and deliver tasks are auto-added when the plan omits them', async () => {
    h.script.on('plan', plan([{ key: 'a', title: 'Only a research task', description: 'Research something small for the owner.', agent: 'Noah', dependsOn: [] }])).on('noah', final(LONG('r'), 'x')).on('leo', final(LONG('delivered'), 'z'));
    const wf = h.f.engine.createWorkflow('A plan without a delivery step');
    const done = await waitWorkflow(h, wf.id, ['completed', 'failed']);
    const d = done.tasks.find((t) => t.kind === 'deliver')!; expect(d.agentId).toBe('leo'); expect(d.dependsOn).toEqual([done.tasks.find((t) => t.key === 'a')!.id]);
    expect((h.f.db.prepare('SELECT COUNT(*) n FROM task_dependencies').get() as { n: number }).n).toBe(2); // plan→a, a→deliver
    expect(h.f.deliverables.list(wf.id).length).toBe(1); // deliver task auto-produced a deliverable from the agent's result
  });
});

describe('plan validation', () => {
  const agents = () => h.f.agents.list(); const mira = () => h.f.agents.get('mira')!;
  it('rejects cycles, unknown agents/keys, reviews without targets and oversize plans', () => {
    const t = (o: object) => ({ title: 'Title', description: 'A sufficiently detailed description.', agent: 'Noah', dependsOn: [], ...o });
    expect(validatePlan({ tasks: [t({ key: 'a', dependsOn: ['b'] }), t({ key: 'b', dependsOn: ['a'] })] }, agents(), 10, mira()).errors.join()).toMatch(/cycle/);
    expect(validatePlan({ tasks: [t({ key: 'a', agent: 'Zed' })] }, agents(), 10, mira()).errors.join()).toMatch(/unknown agent/);
    expect(validatePlan({ tasks: [t({ key: 'a', dependsOn: ['x'] })] }, agents(), 10, mira()).errors.join()).toMatch(/unknown key/);
    expect(validatePlan({ tasks: [t({ key: 'a', kind: 'review' })] }, agents(), 10, mira()).errors.join()).toMatch(/must depend/);
    expect(validatePlan({ tasks: [t({ key: 'a' }), t({ key: 'b' }), t({ key: 'c' })] }, agents(), 2, mira()).errors.join()).toMatch(/Too many/);
    expect(validatePlan({ tasks: [t({ key: 'plan' })] }, agents(), 10, mira()).errors.join()).toMatch(/reserved/);
    expect(validatePlan({}, agents(), 10, mira()).errors.length).toBe(1);
  });
});

describe('agent-to-agent communication', () => {
  it('ask_agent persists a request + reply, gives the answer to the asker as an observation, and enforces limits', async () => {
    h.f.settings.patch({ maxHelpRequestsPerTask: 1 });
    h.script.on('plan', plan([{ key: 'a', title: 'Research with help', description: 'Research, asking a colleague if blocked.', agent: 'Noah', dependsOn: [] }, { key: 'd', title: 'Deliver', description: 'Deliver the final results for owner.', agent: 'Leo', dependsOn: ['a'], kind: 'deliver' }]))
      .on('noah', tool('ask_agent', { agent: 'Bobo', question: 'What angle should the pricing research take?' }), tool('ask_agent', { agent: 'Bobo', question: 'And one more question please?' }), final(LONG('Research using the creative angle'), 'ok'))
      .on('consult:bobo', 'Focus on value-based pricing tiers.').on('leo', final(LONG('delivered'), 'z'));
    const wf = h.f.engine.createWorkflow('Research with a colleague consultation');
    await waitWorkflow(h, wf.id, ['completed', 'failed']);
    const msgs = h.f.messages.list({ workflowId: wf.id });
    const req = msgs.find((m) => m.type === 'help_request')!; const rep = msgs.find((m) => m.type === 'help_response')!;
    expect([req.from, req.to, rep.from, rep.to]).toEqual(['noah', 'bobo', 'bobo', 'noah']); expect(rep.inReplyTo).toBe(req.id); expect(req.taskId).toBeTruthy();
    const seen = h.mock.calls.flatMap((c) => c.messages).map((m) => m.content);
    expect(seen.some((c) => c.includes('Focus on value-based pricing tiers'))).toBe(true);
    expect(seen.some((c) => c.includes('Help-request limit reached'))).toBe(true); // second ask refused → no unbounded chatter
    expect(msgs.filter((m) => m.type === 'help_request').length).toBe(1);
    expect(h.events.some((e) => e.type === 'agent.moved' && e.agentId === 'noah' && String(e.payload.to).startsWith('near:'))).toBe(true);
  });
  it('caps agent chatter per workflow (loop protection)', async () => {
    h.f.settings.patch({ maxMessagesPerWorkflow: 10 });
    const wf = h.f.workflows.create('x', null).id;
    for (let i = 0; i < 10; i++) h.f.messages.send({ workflowId: wf, from: 'noah', to: 'bobo', type: 'info', content: `m${i}` });
    expect(() => h.f.messages.send({ workflowId: wf, from: 'noah', to: 'bobo', type: 'info', content: 'one too many' })).toThrow(/message limit/);
    expect(() => h.f.messages.send({ workflowId: wf, from: 'ava', to: 'noah', type: 'feedback', content: 'workflow-critical messages still flow' })).not.toThrow();
  });
  it('messages sent to an agent become context for its running task', async () => {
    let release!: () => void; const gate = new Promise<void>((r) => (release = r));
    h.script.on('plan', plan([{ key: 'a', title: 'Slow research', description: 'Research slowly while the owner steers.', agent: 'Noah', dependsOn: [] }, { key: 'd', title: 'Deliver', description: 'Deliver the final results for owner.', agent: 'Leo', dependsOn: ['a'], kind: 'deliver' }]))
      .persist('noah', async (_r, n) => { if (n === 1) await gate; return n === 1 ? tool('list_files', {}) : final(LONG('Findings that focus on pricing'), 'ok'); })
      .on('chat:noah', J({ reply: 'Got it, I will focus on pricing.', actions: [] })).on('leo', final(LONG('delivered'), 'z'));
    const wf = h.f.engine.createWorkflow('Research slowly while I steer you');
    await waitFor(() => h.mock.calls.some((c) => c.messages[0].content.includes('You are Noah,')), 5000);
    const r = await h.f.chat.chat('noah', 'Please focus on pricing models only', wf.id);
    expect(r.reply).toContain('pricing');
    release();
    await waitWorkflow(h, wf.id, ['completed', 'failed']);
    const noahCalls = h.mock.calls.filter((c) => c.messages[0].content.includes('You are Noah,'));
    expect(noahCalls.at(-1)!.messages.some((m) => m.content.includes('New message from the Owner') && m.content.includes('focus on pricing'))).toBe(true);
    const types = h.f.messages.list({ workflowId: wf.id }).map((m) => `${m.from}>${m.to}:${m.type}`);
    expect(types).toContain('user>noah:user_instruction'); expect(types).toContain('noah>user:user_reply');
  });
});

describe('talking to the coordinator', () => {
  it('"Mira, help Noah" is interpreted by Mira, who adds a real task to the live workflow', async () => {
    h.script.on('plan', plan([{ key: 'a', title: 'Big research job', description: 'A big research job for Noah to complete.', agent: 'Noah', dependsOn: [] }, { key: 'd', title: 'Deliver', description: 'Deliver the final results for owner.', agent: 'Leo', dependsOn: ['a'], kind: 'deliver' }]))
      .on('noah', hang)
      .on('chat:mira', J({ reply: "On it — I've asked Bobo to take the second half of Noah's research.", actions: [{ type: 'create_task', title: 'Assist Noah with research', description: 'Research the second half of the competitor list, with source URLs.', agent: 'Bobo', dependsOn: [] }] }))
      .on('bobo', final(LONG('Second half researched'), 'helped'));
    const wf = h.f.engine.createWorkflow('Research many competitors thoroughly');
    await waitFor(() => h.f.tasks.byKey(wf.id, 'a')?.status === 'running', 10_000);
    const r = await h.f.chat.chat('mira', 'Mira, help Noah with the research.', wf.id);
    expect(r.actions).toEqual([{ type: 'create_task', ok: true, detail: expect.stringContaining('created task') }]);
    const added = h.f.workflows.dto(wf.id).tasks.find((t) => t.title === 'Assist Noah with research')!;
    expect(added.agentId).toBe('bobo');
    await waitFor(() => h.f.tasks.require(added.id).status === 'done', 10_000);
    h.f.engine.stop(wf.id);
    expect(h.f.audit.list().some((a: any) => a.action === 'task.added')).toBe(true);
  });
  it('is honest when an agent cannot do what was asked', async () => {
    h.script.on('chat:noah', J({ reply: 'Sure!', actions: [{ type: 'create_task', title: 'x', description: 'yyyyyyyyyyyyyy', agent: 'Bobo' }, { type: 'remember', content: 'Owner prefers concise bullet-point reports', kind: 'preference', scope: 'shared' }] }));
    const r = await h.f.chat.chat('noah', 'add a task please');
    expect(r.actions.map((a) => [a.type, a.ok])).toEqual([['create_task', false], ['remember', true]]);
    expect(r.reply).toContain("couldn't do");
    expect(h.f.memory.list({ scope: 'shared' })[0].content).toContain('concise bullet-point');
  });
});

describe('agent management', () => {
  it('creates, configures, assigns and deletes custom agents; enforces unique names and desk capacity', async () => {
    const zed = h.f.agents.create({ name: 'Zed', role: 'Data Analyst', personality: 'Precise', instructions: 'Analyse data.', config: { temperature: 0.2, maxRetries: 2 } });
    expect(zed.deskSlot).toBe(7); expect(zed.builtin).toBe(false); expect(zed.config.temperature).toBe(0.2);
    expect(() => h.f.agents.create({ name: 'zed', role: 'x y' })).toThrow(/already exists/);
    const eli = h.f.agents.create({ name: 'Eli', role: 'Support' }); expect(eli.deskSlot).toBe(8);
    h.f.agents.create({ name: 'Ola', role: 'Ops' });
    expect(() => h.f.agents.create({ name: 'Third', role: 'Overflow' })).toThrow(/workstations/);
    h.f.presence.init(); expect(h.f.presence.get('zed').location).toBe('desk:7');
    h.script.on('plan', plan([{ key: 'a', title: 'Analyse the data', description: 'Analyse the dataset and report the trends.', agent: 'Zed', dependsOn: [] }, { key: 'd', title: 'Deliver', description: 'Deliver the final results for owner.', agent: 'Leo', dependsOn: ['a'], kind: 'deliver' }]))
      .on('zed', final(LONG('Trend analysis complete'), 'analysed')).on('leo', final(LONG('delivered'), 'z'));
    const wf = h.f.engine.createWorkflow('Analyse the dataset with the new analyst');
    expect((await waitWorkflow(h, wf.id, ['completed', 'failed'])).tasks.find((t) => t.key === 'a')!.agentId).toBe('zed');
    expect(() => h.f.agents.remove('zed')).toThrow(/work history/); // history is kept; disable instead
    expect(() => h.f.agents.remove('eli')).not.toThrow(); expect(h.f.agents.get('eli')).toBeNull(); expect(() => h.f.agents.remove('mira')).toThrow(/Built-in/);
    h.f.agents.update('bobo', { enabled: false });
    expect(validatePlan({ tasks: [{ key: 'a', title: 'T', description: 'A sufficiently detailed description.', agent: 'Bobo' }] }, h.f.agents.list(), 5, h.f.agents.get('mira')!).errors.join()).toMatch(/unknown agent/);
  });
  it('the seven built-in agents exist with distinct roles and desks', () => {
    const a = h.f.agents.list(); expect(a.map((x) => x.name)).toEqual(['Mira', 'Noah', 'Bobo', 'Ava', 'Nia', 'Leo', 'Pip']);
    expect(new Set(a.map((x) => x.deskSlot)).size).toBe(7);
    expect(h.f.agents.get('pip')!.config.allowedTools).toEqual(['web_search', 'fetch_url', 'read_file', 'list_files']); expect(a.filter((x) => x.canPlan).map((x) => x.name)).toEqual(['Mira']);
    expect(h.f.presence.all().every((p) => p.status === 'idle')).toBe(true);
  });
  it('different agents can use different models', async () => {
    const m2 = h.f.providers.createModelConfig({ providerId: h.providerId, model: 'model-for-noah' });
    h.f.agents.updateConfig('noah', { modelConfigId: m2.id });
    const used: Record<string, string> = {};
    h.mock.handler = async (req) => { const k = h.script.keyOf(req); used[k] = req.model; return h.script.handler(req); };
    h.script.on('plan', plan([{ key: 'a', title: 'Research per model', description: 'Research which model is used here.', agent: 'Noah', dependsOn: [] }, { key: 'd', title: 'Deliver', description: 'Deliver the final results for owner.', agent: 'Leo', dependsOn: ['a'], kind: 'deliver' }]))
      .on('noah', final(LONG('r'), 'x')).on('leo', final(LONG('d'), 'z'));
    const wf = h.f.engine.createWorkflow('Different models for different agents');
    await waitWorkflow(h, wf.id, ['completed', 'failed']);
    expect(used).toMatchObject({ plan: 'mock-model', noah: 'model-for-noah', leo: 'mock-model' });
  });
});
