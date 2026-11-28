import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseHarnessConfig, type HarnessConfig } from '@foundry/shared';
import { applyPatch, assertSafePatch, categorize } from '../src/harness/improvement.js';
import { J, LONG, final, makeHarness, plan, tool, waitFor, waitWorkflow, type Harness } from './helpers.js';

let h: Harness;
beforeEach(async () => { h = await makeHarness(); h.f.search.override = { async search() { return [{ title: 'About Acme', url: 'https://acme.test/about', snippet: 'Acme AI founder John Roe' }]; } }; });
afterEach(async () => { await h.cleanup(); });

/** One live workflow in which Ava sends Noah's unsourced research back. */
async function reviewedRun() {
  h.script.on('plan', plan([{ key: 't1', title: 'Research the Acme founder', description: 'Research who founded Acme AI and report with sources.', agent: 'Noah', dependsOn: [] }, { key: 'r', title: 'Review research', description: 'Review the research for accuracy and sources.', agent: 'Ava', dependsOn: ['t1'], kind: 'review' }, { key: 'd', title: 'Deliver', description: 'Deliver the final result of the work.', agent: 'Leo', dependsOn: ['r'], kind: 'deliver' }]))
    .on('noah', tool('web_search', { query: 'acme founder' }), final(LONG('The founder is John Roe, who started the company in 2021.'), 'no sources'), tool('web_search', { query: 'acme founder' }), final(LONG('The founder is John Roe — https://acme.test/about'), 'sourced'))
    .on('ava', final('Needs a source: the founder claim is not backed by any URL.', 'missing source', { verdict: 'revise', issues: [{ target: 't1', problem: 'The founder claim has no source URL', fix: 'Cite the page you retrieved' }] }), final('The claim is now sourced and the review passes.', 'ok', { verdict: 'pass', issues: [] }))
    .on('leo', final(LONG('Delivered'), 'ok'));
  const wf = h.f.engine.createWorkflow('Research the Acme founder and cite your sources please'); await waitWorkflow(h, wf.id, ['completed', 'failed']); return wf;
}
const stateful = () => h.script.persist('noah', (req) => { // behaves like the OLD harness: cites nothing unless a rule rejects it
  const asst = req.messages.filter((m) => m.role === 'assistant').length; const rejected = req.messages.some((m) => m.content.includes('Your final answer was rejected'));
  return rejected ? final(LONG('The founder is John Roe — https://acme.test/about'), 'repaired') : asst === 0 ? tool('web_search', { query: 'acme founder' }) : final(LONG('The founder is John Roe, who started the company in 2021.'), 'no sources');
});

describe('failure clustering', () => {
  it('groups recurring failures from reviews, recovery, tool errors and security events with evidence and a hypothesis', async () => {
    expect(categorize('The claim has no source URL')).toBe('missing_sources'); expect(categorize('This is incorrect and unsupported')).toBe('inaccurate'); expect(categorize('The answer is incomplete')).toBe('incomplete'); expect(categorize('Tone is off')).toBe('style'); expect(categorize('hmm')).toBe('other');
    for (let i = 0; i < 3; i++) await reviewedRun();
    const cl = h.f.improvement.clusters(); const c = cl.find((x) => x.source === 'review_issue' && x.kind === 'missing_sources')!;
    expect(c).toMatchObject({ agentId: 'noah', profileId: 'research', count: 3, actionable: true, suggestedTarget: 'profile:research' }); expect(c.examples).toHaveLength(3); expect(c.examples.every((e) => e.taskId && e.traceId && e.text.includes('no source URL'))).toBe(true); expect(c.hypothesis).toMatch(/unsourced/);
    expect(cl.every((x) => x.id.length === 10)).toBe(true); expect(cl[0].count).toBeGreaterThanOrEqual(cl.at(-1)!.count); // ordered by frequency
    h.f.db.prepare("INSERT INTO tool_executions (id,task_id,workflow_id,agent_id,tool,args,status,level,error,started_at) VALUES ('t1','x',?,'noah','web_search','{}','error','autonomous','HTTP 429 rate limited',?)").run(h.f.workflows.list()[0].id, new Date().toISOString());
    const te = h.f.improvement.clusters().find((x) => x.source === 'tool_error')!; expect(te.actionable).toBe(false); expect(te.hypothesis).toContain('environment'); expect(() => h.f.improvement.propose(te.id)).toThrow(/not fixable by a harness change/);
  });
});

describe('proposal → regression suite → A/B evaluation → approval → deploy → monitor → rollback', () => {
  async function toEvaluated() {
    for (let i = 0; i < 3; i++) await reviewedRun();
    const cluster = h.f.improvement.clusters().find((x) => x.kind === 'missing_sources')!; const p0 = h.f.improvement.propose(cluster.id);
    expect(h.f.improvement.generateRegressionSuite(p0.id).regressionSuiteId).toBeTruthy(); stateful();
    return h.f.improvement.evaluate(p0.id, {});
  }
  it('runs the whole loop with evidence-derived regression cases, a measured improvement, backend-enforced approval, monitoring and rollback', async () => {
    const cluster = (await (async () => { for (let i = 0; i < 3; i++) await reviewedRun(); return h.f.improvement.clusters().find((x) => x.kind === 'missing_sources')!; })());
    expect(() => h.f.improvement.propose(cluster.id, { minCount: 5 })).toThrow(/at least 5/);
    const base = h.f.versions.active('profile', 'research')!; const p = h.f.improvement.propose(cluster.id);
    expect(p).toMatchObject({ status: 'draft', targetKind: 'profile', targetRef: 'research', baseVersionId: base.id }); expect(() => h.f.improvement.propose(cluster.id)).toThrow(/already an open proposal/);
    const cand = p.candidate as HarnessConfig; expect(cand.verification.rules.some((r) => r.type === 'require_urls' && r.severity === 'reject')).toBe(true); expect(cand.instructionsAddendum).toContain('source URL');
    expect(h.f.versions.diff(base.id, p.candidateVersionId!).map((d) => d.path)).toEqual(expect.arrayContaining(['instructionsAddendum'])); expect((base.content as HarnessConfig).tools).toEqual(cand.tools); // tools/safety untouched
    expect(h.f.versions.active('profile', 'research')!.id).toBe(base.id); // proposing never activates anything
    expect(() => h.f.improvement.requestApproval(p.id)).toThrow(/evaluated/); // cannot skip evaluation

    // regression suite is generated from the recorded failures and clearly marked as generated
    const withSuite = h.f.improvement.generateRegressionSuite(p.id); const suite = h.f.evals.getSuite(withSuite.regressionSuiteId!);
    expect(suite.cases).toHaveLength(3); expect(suite.cases.every((c) => c.generated && c.sourceRef === cluster.signature && c.agentId === 'noah')).toBe(true);
    expect(suite.cases[0].assertions.map((a) => a.type)).toEqual(['completed', 'has_urls', 'urls_grounded']); expect(suite.cases[0].fixtures.search[0].results[0].url).toBe('https://acme.test/about'); // fixtures rebuilt from the recorded tool results
    // evaluate baseline vs candidate on IDENTICAL cases and model behaviour
    stateful(); const ev = await h.f.improvement.evaluate(p.id, {}); const cmp = ev.comparison as any;
    expect(ev.status).toBe('evaluated'); expect(cmp.aTotals.passRate).toBe(0); expect(cmp.bTotals.passRate).toBe(1); expect(cmp.verdict).toBe('improvement'); expect(cmp.regressions).toEqual([]); expect(cmp.improvements).toHaveLength(3);
    expect(h.f.versions.active('profile', 'research')!.id).toBe(base.id); // still not deployed
    expect(h.f.evals.getRun(ev.baselineRunId!).config).toMatchObject({ profileVersionId: base.id }); expect(h.f.evals.getRun(ev.candidateRunId!).config).toMatchObject({ profileVersionId: p.candidateVersionId });

    // approval is the only path to production
    const asked = h.f.improvement.requestApproval(p.id); expect(asked.status).toBe('pending_approval');
    const ap = h.f.approvals.list('pending').find((a) => a.kind === 'harness_change')!; expect(ap.description).toContain('CHANGES'); expect(ap.description).toContain('baseline pass rate 0% → candidate 100%'); expect(ap.description).toContain('REGRESSIONS: none');
    expect(h.f.versions.active('profile', 'research')!.id).toBe(base.id);
    h.f.approvals.resolve(ap.id, 'approve', 'Evaluation looks right');
    const dep = h.f.improvement.get(p.id); expect(dep).toMatchObject({ status: 'deployed', previousVersionId: base.id, deployedVersionId: p.candidateVersionId }); expect(h.f.versions.active('profile', 'research')!.id).toBe(p.candidateVersionId);
    expect(h.f.audit.list().some((a: any) => a.action === 'proposal.deployed')).toBe(true); expect(h.events.some((e) => e.type === 'harness.version_changed' && e.payload.reason === 'improvement_deploy')).toBe(true);
    expect(dep.monitor!.verdict).toBe('insufficient_data');
    // new work really uses the deployed harness: an unsourced answer is now sent back for repair before it reaches the reviewer
    h.script.persist('noah', undefined as never); h.script.persistent.delete('noah'); h.script.on('plan', plan([{ key: 't1', title: 'Research Acme again', description: 'Research who founded Acme AI and report with sources.', agent: 'Noah', dependsOn: [] }, { key: 'd', title: 'Deliver', description: 'Deliver the final result of the work.', agent: 'Leo', dependsOn: ['t1'], kind: 'deliver' }]))
      .on('noah', tool('web_search', { query: 'acme founder' }), final(LONG('John Roe founded it in 2021.'), 'x'), final(LONG('John Roe founded it — https://acme.test/about'), 'y')).on('leo', final(LONG('d'), 'ok'));
    const wf = h.f.engine.createWorkflow('Research Acme again and cite your sources please'); await waitWorkflow(h, wf.id, ['completed', 'failed']);
    expect(h.f.recovery.list({ workflowId: wf.id }).some((r) => r.strategy === 'repair_deliverable' && r.error.includes('cites 0 source URL'))).toBe(true); expect(h.f.sessions.forTask(h.f.tasks.byKey(wf.id, 't1')!.id)[0].profileVersionId).toBe(p.candidateVersionId);

    // monitor: after deployment, outcomes are compared with the pre-deployment baseline (needs ≥5 tasks before judging)
    const mk = (status: 'done' | 'failed', n: number) => { for (let i = 0; i < n; i++) { const w = h.f.workflows.create('synthetic', null, 'live', 'completed'); const t = h.f.tasks.create({ workflowId: w.id, key: 'k', title: 'T', description: 'Synthetic outcome row for monitoring', kind: 'work', agentId: 'noah' }); h.f.tasks.update(t.id, { status, ended_at: new Date().toISOString() }, false); } };
    mk('failed', 5); const mon = h.f.improvement.monitor(p.id)!; expect(mon.after.tasks).toBeGreaterThanOrEqual(6); expect(mon.verdict).toBe('worse'); expect(mon.note).toContain('consider rolling back');
    const rb = h.f.improvement.rollback(p.id); expect(rb.status).toBe('rolled_back'); expect(h.f.versions.active('profile', 'research')!.id).toBe(base.id); expect(h.f.versions.get(p.candidateVersionId!)).toBeTruthy(); expect(h.f.audit.list().some((a: any) => a.action === 'proposal.rolled_back')).toBe(true);
    expect(() => h.f.improvement.rollback(p.id)).toThrow(/Only a deployed/);
  });

  it('approval is enforced in the backend: rejecting discards, requesting changes returns to draft, regressions need an explicit acknowledgement, and a changed base blocks deployment', async () => {
    const ev = await toEvaluated(); const base = ev.baseVersionId;
    // 1) reject
    h.f.improvement.requestApproval(ev.id); h.f.approvals.resolve(h.f.approvals.list('pending').find((a) => a.kind === 'harness_change')!.id, 'reject', 'No thanks');
    expect(h.f.improvement.get(ev.id).status).toBe('rejected'); expect(h.f.versions.active('profile', 'research')!.id).toBe(base);
    // 2) request changes → draft with the owner's note
    const ev2 = await toEvaluatedAgain(ev.signature); h.f.improvement.requestApproval(ev2.id); h.f.approvals.resolve(h.f.approvals.list('pending').find((a) => a.kind === 'harness_change')!.id, 'request_changes', 'Also require headings');
    expect(h.f.improvement.get(ev2.id)).toMatchObject({ status: 'draft', rationale: expect.stringContaining('OWNER FEEDBACK: Also require headings') });
    // 3) regressions: approving WITHOUT a comment must not deploy, with one it does
    const ev3 = await evaluateWithRegressions(ev2.id); h.f.improvement.requestApproval(ev3.id); const ap = h.f.approvals.list('pending').find((a) => a.kind === 'harness_change')!; expect(ap.description).toContain('REGRESSES');
    h.f.approvals.resolve(ap.id, 'approve'); expect(h.f.improvement.get(ev3.id).status).toBe('evaluated'); expect(h.f.versions.active('profile', 'research')!.id).toBe(base); expect(h.f.audit.list().some((a: any) => a.action === 'proposal.deploy_blocked')).toBe(true);
    h.f.improvement.requestApproval(ev3.id); h.f.approvals.resolve(h.f.approvals.list('pending').find((a) => a.kind === 'harness_change')!.id, 'approve', 'I accept the regression on the old case');
    expect(h.f.improvement.get(ev3.id).status).toBe('deployed');
    // 4) base moved since evaluation → refuse to deploy a stale candidate
    h.f.improvement.rollback(ev3.id); const ev4 = await toEvaluatedAgain(ev.signature); const c = structuredClone(h.f.versions.active('profile', 'research')!.content as HarnessConfig); c.loop.maxRepairs = 3; h.f.profiles.saveVersion('research', c, 'owner edit');
    h.f.improvement.requestApproval(ev4.id); h.f.approvals.resolve(h.f.approvals.list('pending').find((a) => a.kind === 'harness_change')!.id, 'approve', 'go'); expect(h.f.improvement.get(ev4.id).status).toBe('evaluated'); expect(h.f.audit.list().some((a: any) => a.action === 'proposal.deploy_failed')).toBe(true);
  });
  async function toEvaluatedAgain(signature: string) { const cl = h.f.improvement.clusters().find((c) => c.signature === signature)!; const p = h.f.improvement.propose(cl.id); h.f.improvement.generateRegressionSuite(p.id); stateful(); return h.f.improvement.evaluate(p.id, {}); }
  async function evaluateWithRegressions(id: string) { h.f.db.prepare('UPDATE improvement_proposals SET comparison=? WHERE id=?').run(JSON.stringify({ regressions: ['An older passing case'], improvements: [], aTotals: { cases: 1, passRate: 1 }, bTotals: { cases: 1, passRate: 0.5 }, tokenDelta: 0, verdict: 'regression' }), id); h.f.db.prepare("UPDATE improvement_proposals SET status='evaluated' WHERE id=?").run(id); return h.f.improvement.get(id); }
});

describe('guard rails', () => {
  it('proposals can never widen tools or touch safety settings, and agents have no way to edit their own harness', () => {
    const base = parseHarnessConfig({ tools: { allow: ['web_search'] } }); const widened = parseHarnessConfig({ tools: { allow: ['web_search', 'send_email'] } });
    expect(() => assertSafePatch(base, widened)).toThrow(/may not change "tools"/); expect(() => assertSafePatch(base, parseHarnessConfig({ tools: { allow: ['web_search'] }, safety: { wrapUntrusted: false } }))).toThrow(/"safety"/);
    const out = applyPatch(base, { addRules: [{ type: 'urls_grounded', severity: 'reject', when: 'always' }], addendum: ['Be careful.'], loop: { stepLimit: 16 } }); expect(out.tools).toEqual(base.tools); expect(out.verification.rules).toHaveLength(1); expect(applyPatch(out, { addendum: ['Be careful.'] }).instructionsAddendum).toBe('Be careful.'); // idempotent
    const names = h.f.registry.all().map((t) => t.name); expect(names.filter((n) => /profile|harness|version|skill|policy|permission|prompt|eval/.test(n))).toEqual([]);
  });
});
