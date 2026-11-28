import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { J, LONG, final, makeHarness, plan, tool, waitFor, waitWorkflow, type Harness } from './helpers.js';

let h: Harness;
beforeEach(async () => { h = await makeHarness(); });
afterEach(async () => { await h.cleanup(); });

describe('end-to-end: plan → research → review loop → approval → delivery', () => {
  it('runs the full scenario with real tool calls, agent messages, a review-driven revision, and human approval', async () => {
    h.f.search.override = { async search(q) { return [{ title: 'Acme AI', url: 'https://acme.test/about', snippet: `Acme AI builds agents (query: ${q})` }, { title: 'Beta Labs', url: 'https://beta.test', snippet: 'Beta Labs — LLM tooling' }]; } };
    h.script
      .on('plan', plan([
        { key: 't1', title: 'Research AI startups', description: 'Research startups and list founders with sources.', agent: 'Noah', dependsOn: [], kind: 'work' },
        { key: 't2', title: 'Review research', description: 'Check the research for accuracy and sources.', agent: 'Ava', dependsOn: ['t1'], kind: 'review' },
        { key: 't3', title: 'Draft outreach and report', description: 'Draft an outreach email, ask to send it, and compile the final report.', agent: 'Leo', dependsOn: ['t2'], kind: 'deliver' },
      ]))
      .on('noah',
        tool('web_search', { query: 'AI startups founders' }),
        final(LONG('Acme AI — founder unknown. Beta Labs — founder Jane Doe'), 'First pass of research', { memories: [{ kind: 'fact', content: 'Acme AI builds agent platforms (source acme.test)', importance: 0.7 }] }),
        tool('web_search', { query: 'Acme AI founder official source' }), // the research harness requires a revision to re-retrieve its evidence
        final(LONG('Acme AI — founder John Roe (https://acme.test/about). Beta Labs — founder Jane Doe (https://beta.test)'), 'Revised with sources'))
      .on('ava',
        final('Needs work: founder claim for Acme has no source.', 'Missing source for Acme founder', { verdict: 'revise', issues: [{ target: 't1', problem: 'Acme AI founder is not sourced', fix: 'Add an official source URL' }] }),
        final('All claims now carry sources. Approved.', 'Review passed', { verdict: 'pass', issues: [] }))
      .on('leo',
        tool('draft_email', { to: 'founder@acme.test', subject: 'Hello Acme', body: 'Hi John, we loved what Acme is building with agent platforms.' }),
        tool('send_email', { to: 'founder@acme.test', subject: 'Hello Acme', body: 'Hi John, we loved what Acme is building with agent platforms.' }),
        tool('generate_report', { title: 'AI Startup Research', summary: 'Two startups researched', sections: [{ heading: 'Findings', body: 'Acme AI — John Roe. Beta Labs — Jane Doe.' }] }),
        final(LONG('Final report prepared; the outreach email was sent after approval'), 'Report delivered'));

    const wf = h.f.engine.createWorkflow('Research 50 AI startups, identify founders, prepare outreach emails. Ask me before sending any email.');
    // Leo must stop at the email approval gate.
    const approval = await waitFor(() => h.f.approvals.list('pending').find((a) => a.kind === 'tool_action'), 15_000, 'email approval request');
    expect(approval.title).toContain('founder@acme.test');
    expect(h.sentMail).toHaveLength(0); // nothing sent before approval
    expect(h.f.presence.get('leo').status).toBe('waiting_approval');
    expect(h.f.workflows.dto(wf.id).status).toBe('running');
    h.f.approvals.resolve(approval.id, 'approve', 'looks good');

    const done = await waitWorkflow(h, wf.id, ['completed', 'failed']);
    expect(done.status).toBe('completed');
    expect(done.tasks.map((t) => [t.key, t.status])).toEqual([['plan', 'done'], ['t1', 'done'], ['t2', 'done'], ['t3', 'done']]);
    expect(done.tasks.find((t) => t.key === 't1')!.revisionCount).toBe(1);
    expect(h.sentMail).toHaveLength(1);
    expect(h.sentMail[0].to).toBe('founder@acme.test');

    // Real agent-to-agent messages, persisted and linked to tasks.
    const msgs = h.f.messages.list({ workflowId: wf.id });
    const types = msgs.map((m) => `${m.from}>${m.to}:${m.type}`);
    expect(types).toContain('mira>noah:task_assignment');
    expect(types).toContain('noah>mira:task_accepted');
    expect(types).toContain('ava>noah:feedback');
    expect(types).toContain('noah>mira:task_completed');
    expect(msgs.find((m) => m.type === 'feedback' && m.to === 'noah')!.taskId).toBeTruthy();

    // Deliverables, memory, usage were produced from real activity.
    expect(h.f.deliverables.list(wf.id).map((d) => d.kind)).toEqual(expect.arrayContaining(['email_draft', 'report']));
    expect(h.f.memory.list({ agentId: 'noah' }).some((m) => m.content.includes('Acme AI builds agent platforms'))).toBe(true);
    expect(h.f.usage.summary().totals.calls).toBeGreaterThan(5);

    // Event stream carries everything the 3D office reacts to.
    const types2 = new Set(h.events.map((e) => e.type));
    for (const t of ['workflow.created', 'workflow.plan_created', 'agent.task_started', 'agent.task_completed', 'agent.message_created', 'agent.status_changed', 'agent.moved', 'approval.requested', 'approval.resolved', 'tool.started', 'tool.completed', 'task.revision_requested', 'workflow.completed', 'model.call_completed']) expect(types2.has(t as never), `missing event ${t}`).toBe(true);
    const noahStatuses = h.events.filter((e) => e.type === 'agent.status_changed' && e.agentId === 'noah').map((e) => e.payload.status);
    expect(noahStatuses).toEqual(expect.arrayContaining(['thinking', 'working']));
    // Noah's workflow order: first pass, revision, then Ava's second review, then Leo.
    const completed = h.events.filter((e) => e.type === 'agent.task_completed').map((e) => `${e.payload.key}:${e.payload.verdict ?? ''}`);
    expect(completed).toEqual(['plan:', 't1:', 't2:revise', 't1:', 't2:pass', 't3:']);
  });
});
