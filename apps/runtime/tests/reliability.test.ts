import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FoundryError } from '../src/errors.js';
import { LONG, final, hang, makeHarness, plan, reopen, tool, waitFor, waitWorkflow, type Harness } from './helpers.js';

let h: Harness;
beforeEach(async () => { h = await makeHarness(); });
afterEach(async () => { await h.cleanup(); });

const onePlan = (agent = 'Noah', extra: Record<string, unknown> = {}) => plan([{ key: 't1', title: 'Do the research', description: 'Research the topic thoroughly and report.', agent, dependsOn: [], kind: 'work', ...extra }, { key: 'd', title: 'Deliver', description: 'Deliver the final result of the work.', agent: 'Leo', dependsOn: ['t1'], kind: 'deliver' }]);
const leoOk = () => h.script.on('leo', final(LONG('Delivered report for the owner'), 'Delivered'));
const strategies = (wfId: string) => h.f.recovery.list({ workflowId: wfId }).map((r) => `${r.strategy}:${r.status}`);

describe('API failures, retry & backoff', () => {
  it('retries a 5xx with backoff, records the recovery, and succeeds', async () => {
    let n = 0;
    h.script.on('plan', onePlan()).persist('noah', () => { if (++n === 1) throw new FoundryError('server', 'HTTP 503 upstream unavailable'); return final(LONG('Research findings with sources'), 'ok'); }); leoOk();
    const wf = h.f.engine.createWorkflow('Research a topic for me please');
    const done = await waitWorkflow(h, wf.id, ['completed', 'failed']);
    expect(done.status).toBe('completed');
    const s = strategies(wf.id);
    expect(s).toContain('retry_backoff:succeeded');
    expect(h.events.some((e) => e.type === 'model.call_failed' && e.payload.kind === 'server')).toBe(true);
    expect(h.f.usage.summary().totals.failedCalls).toBeGreaterThanOrEqual(1);
  });

  it('tracks rate limits (429 + retry-after) and keeps retrying within the cap', async () => {
    let n = 0;
    h.script.on('plan', onePlan()).persist('noah', () => { if (++n <= 2) throw new FoundryError('rate_limit', 'HTTP 429', { status: 429, retryAfterMs: 15 }); return final(LONG('Findings after rate limit'), 'ok'); }); leoOk();
    const wf = h.f.engine.createWorkflow('Research something that gets rate limited');
    expect((await waitWorkflow(h, wf.id, ['completed', 'failed'])).status).toBe('completed');
    expect(h.f.usage.summary().totals.rateLimited).toBe(2);
    expect(strategies(wf.id).filter((x) => x.startsWith('retry_backoff')).length).toBe(2);
  });

  it('switches to a configured fallback model when the primary keeps failing', async () => {
    const fb = h.f.providers.createModelConfig({ providerId: h.providerId, model: 'mock-fallback' });
    h.f.agents.updateConfig('noah', { modelConfigId: h.modelId, fallbackModelConfigIds: [fb.id], maxRetries: 1 });
    // Leo shares the primary model: once Noah's 401 trips that model's breaker, Leo goes straight to the fallback without re-sending to the dead model.
    h.f.agents.updateConfig('leo', { modelConfigId: h.modelId, fallbackModelConfigIds: [fb.id] });
    const used: string[] = [];
    h.mock.handler = async (req) => {
      const sys = req.messages[0].content;
      if (sys.includes('You are Noah,')) { used.push(req.model); if (req.model === 'mock-model') throw new FoundryError('auth', 'HTTP 401 bad key'); return final(LONG('Findings from the fallback model'), 'ok'); }
      return h.script.handler(req);
    };
    h.script.on('plan', onePlan()); leoOk();
    const wf = h.f.engine.createWorkflow('Research with a broken primary model');
    expect((await waitWorkflow(h, wf.id, ['completed', 'failed'])).status).toBe('completed');
    expect(used).toEqual(['mock-model', 'mock-fallback']);
    expect(strategies(wf.id)).toContain('model_fallback:succeeded');
    expect(h.f.gateway.counters.circuitRejected).toBeGreaterThanOrEqual(1);
    expect(h.f.usage.summary().byModel.map((m) => m.model)).toEqual(expect.arrayContaining(['mock-model', 'mock-fallback']));
  });

  it('shrinks an oversized prompt on context overflow and retries', async () => {
    const huge = 'X'.repeat(20_000);
    let seenLens: number[] = [];
    h.script.on('plan', onePlan('Noah', { description: `Analyse this long brief: ${huge}` }))
      .persist('noah', (req) => { const len = req.messages.at(-1)!.content.length; seenLens.push(len); if (len > 9500) throw new FoundryError('context_overflow', 'HTTP 400: maximum context length exceeded'); return final(LONG('Findings from a shrunk prompt'), 'ok'); }); leoOk();
    const wf = h.f.engine.createWorkflow('Analyse a very long brief');
    expect((await waitWorkflow(h, wf.id, ['completed', 'failed'])).status).toBe('completed');
    expect(seenLens[0]).toBeGreaterThan(9500); expect(seenLens.at(-1)!).toBeLessThan(seenLens[0]);
    expect(strategies(wf.id)).toContain('reduce_context:succeeded');
  });
});

describe('invalid model output', () => {
  it('repairs malformed JSON and too-short deliverables, recording each repair', async () => {
    h.script.on('plan', onePlan()).on('noah', 'Sure! Here is my answer in prose, not JSON.', final('too short'), final(LONG('Complete findings with sources'), 'ok')); leoOk();
    const wf = h.f.engine.createWorkflow('Research and report back properly');
    expect((await waitWorkflow(h, wf.id, ['completed', 'failed'])).status).toBe('completed');
    const s = strategies(wf.id);
    expect(s).toContain('repair_prompt:succeeded'); expect(s).toContain('repair_deliverable:succeeded');
  });
  it('repairs an invalid plan (unknown agent + cycle) before executing anything', async () => {
    h.script.on('plan', plan([{ key: 'a', title: 'Alpha', description: 'Do alpha work thoroughly please.', agent: 'Zed', dependsOn: [] }]), plan([{ key: 'a', title: 'Alpha', description: 'Do alpha work thoroughly please.', agent: 'Noah', dependsOn: ['b'] }, { key: 'b', title: 'Beta', description: 'Do beta work thoroughly please.', agent: 'Bobo', dependsOn: ['a'] }]), onePlan());
    h.script.on('noah', final(LONG('Findings'), 'ok')); leoOk();
    const wf = h.f.engine.createWorkflow('Make a plan that needs two repairs');
    expect((await waitWorkflow(h, wf.id, ['completed', 'failed'])).status).toBe('completed');
    expect(strategies(wf.id).filter((x) => x.startsWith('repair_plan')).length).toBe(2);
  });
});

describe('task failure → diagnosis → reassignment / escalation', () => {
  it('reassigns a persistently failing task to another agent after another agent diagnoses it', async () => {
    h.f.agents.updateConfig('noah', { maxRetries: 1 });
    h.script.on('plan', onePlan());
    h.script.on('diagnose', JSON.stringify({ action: 'reassign', agent: 'Bobo', diagnosis: 'Noah keeps returning malformed output; Bobo can take it.' }));
    h.script.on('bobo', final(LONG('Bobo completed the task'), 'Bobo did it')); leoOk();
    h.script.fallback = (_r, key) => { if (key === 'noah') return 'this is never valid json'; throw new Error(`unscripted ${key}`); };
    const wf = h.f.engine.createWorkflow('Do research even if Noah is struggling today');
    const done = await waitWorkflow(h, wf.id, ['completed', 'failed'], 20_000);
    expect(done.status).toBe('completed');
    const t1 = done.tasks.find((t) => t.key === 't1')!;
    expect(t1.agentId).toBe('bobo'); expect(t1.originalAgentId).toBe('noah');
    const s = strategies(wf.id);
    expect(s.some((x) => x.startsWith('retry_task'))).toBe(true); expect(s).toContain('diagnose:succeeded'); expect(s.some((x) => x.startsWith('reassign'))).toBe(true);
    expect(h.events.some((e) => e.type === 'agent.task_failed' && e.agentId === 'noah')).toBe(true);
  });

  it('escalates to the owner when recovery fails, never marks the workflow complete, and resumes on owner approval', async () => {
    h.f.agents.updateConfig('noah', { maxRetries: 0 });
    let fail = true;
    h.script.on('plan', onePlan()).on('diagnose', JSON.stringify({ action: 'escalate', diagnosis: 'Needs a human.' })); leoOk();
    h.script.fallback = (_r, key) => { if (key === 'noah') return fail ? 'never json' : final(LONG('Findings after owner intervention'), 'ok'); throw new Error(`unscripted ${key}`); };
    const wf = h.f.engine.createWorkflow('Research something that fails at first');
    const esc = await waitFor(() => h.f.approvals.list('pending').find((a) => a.kind === 'escalation'), 15_000, 'escalation');
    const w1 = h.f.workflows.dto(wf.id);
    expect(w1.status).toBe('needs_attention'); expect(w1.tasks.find((t) => t.key === 't1')!.status).toBe('failed');
    expect(esc.description).toContain('Recovery attempted');
    expect(h.f.presence.get('noah').status).toBe('error');
    expect(strategies(wf.id)).toContain('escalate_to_owner:escalated');
    fail = false;
    h.f.approvals.resolve(esc.id, 'request_changes', 'Try focusing on primary sources only');
    const done = await waitWorkflow(h, wf.id, ['completed', 'failed']);
    expect(done.status).toBe('completed');
    expect(h.f.tasks.require(done.tasks.find((t) => t.key === 't1')!.id).feedback).toContain('primary sources');
  });

  it('fails the workflow and blocks dependants when the owner rejects the escalation', async () => {
    h.f.agents.updateConfig('noah', { maxRetries: 0 });
    h.script.on('plan', onePlan()).on('diagnose', JSON.stringify({ action: 'escalate', diagnosis: 'x' }));
    h.script.fallback = (_r, key) => { if (key === 'noah') return 'nope'; throw new Error(`unscripted ${key}`); };
    const wf = h.f.engine.createWorkflow('Research something that cannot succeed');
    const esc = await waitFor(() => h.f.approvals.list('pending').find((a) => a.kind === 'escalation'), 15_000);
    h.f.approvals.resolve(esc.id, 'reject', 'Give up');
    const w = await waitWorkflow(h, wf.id, 'failed');
    expect(w.tasks.find((t) => t.key === 't1')!.status).toBe('failed');
    expect(w.tasks.find((t) => t.key === 'd')!.status).toBe('blocked');
    expect(h.events.some((e) => e.type === 'workflow.completed')).toBe(false);
  });

  it('stops spending when a token budget is hit and escalates instead of retrying', async () => {
    h.f.settings.patch({ workflowBudgetTokens: 400 });
    h.script.on('plan', onePlan()); h.script.fallback = (_r, key) => { if (key === 'noah') return tool('list_files', {}); throw new Error(key); };
    const wf = h.f.engine.createWorkflow('Research while on a tiny token budget');
    const esc = await waitFor(() => h.f.approvals.list('pending').find((a) => a.kind === 'escalation'), 15_000);
    expect(esc.description).toContain('budget');
    expect(h.events.some((e) => e.type === 'budget.exceeded')).toBe(true);
    expect(h.f.workflows.dto(wf.id).status).toBe('needs_attention');
  });
});

describe('pause / resume / stop', () => {
  it('pauses dispatching, resumes, and completes', async () => {
    h.mock.latencyMs = 40;
    h.script.on('plan', onePlan()).on('noah', tool('list_files', {}), final(LONG('Findings after a pause'), 'ok')); leoOk();
    const wf = h.f.engine.createWorkflow('Research with a pause in the middle');
    await waitFor(() => h.f.tasks.byKey(wf.id, 't1')?.status === 'running', 10_000);
    h.f.engine.pause(wf.id);
    expect(h.f.workflows.dto(wf.id).status).toBe('paused');
    await new Promise((r) => setTimeout(r, 400));
    expect(h.f.workflows.dto(wf.id).status).toBe('paused');
    expect(h.f.tasks.byKey(wf.id, 'd')!.status).toBe('pending'); // nothing new started
    expect(h.f.presence.get('noah').status).toBe('paused');
    h.f.engine.resume(wf.id);
    expect((await waitWorkflow(h, wf.id, ['completed', 'failed'])).status).toBe('completed');
  });
  it('stops a workflow: aborts running work, cancels tasks, resolves approvals', async () => {
    h.script.on('plan', onePlan()).on('noah', hang);
    const wf = h.f.engine.createWorkflow('Research something I will cancel');
    await waitFor(() => h.f.tasks.byKey(wf.id, 't1')?.status === 'running', 10_000);
    h.f.engine.stop(wf.id);
    const w = h.f.workflows.dto(wf.id);
    expect(w.status).toBe('cancelled'); expect(w.tasks.filter((t) => t.key !== 'plan').every((t) => t.status === 'cancelled')).toBe(true);
    await h.f.engine.idle(); expect(h.f.engine.runningCount()).toBe(0);
    expect(h.events.some((e) => e.type === 'workflow.cancelled')).toBe(true);
  });
});

describe('restart persistence & recovery', () => {
  it('resumes an interrupted task from its checkpoint without re-running completed tool calls', async () => {
    let searches = 0;
    h.f.search.override = { async search() { searches++; return [{ title: 'T', url: 'https://x.test', snippet: 's' }]; } };
    h.script.on('plan', onePlan()).on('noah', tool('web_search', { query: 'something' }), hang);
    const wf = h.f.engine.createWorkflow('Research that gets interrupted by a crash');
    await waitFor(() => h.f.tasks.checkpoints(h.f.tasks.byKey(wf.id, 't1')?.id ?? '').filter((c) => c.kind === 'observation').length >= 1 && h.mock.calls.length >= 3, 10_000, 'checkpointed observation');
    expect(searches).toBe(1);
    await h.f.stop(); // "crash"

    const h2 = reopen(h);
    h2.f.search.override = { async search() { searches++; return []; } };
    h2.script.on('noah', final(LONG('Findings completed after restart'), 'ok')).on('leo', final(LONG('Delivered after restart'), 'ok'));
    expect(h2.f.workflows.dto(wf.id).tasks.find((t) => t.key === 't1')!.status).not.toBe('done');
    const done = await waitWorkflow(h2, wf.id, ['completed', 'failed']);
    expect(done.status).toBe('completed');
    expect(searches).toBe(1); // not re-executed
    expect(h2.f.workflows.executions(wf.id).map((e) => e.status)).toEqual(['interrupted', 'completed']);
    expect(h2.f.recovery.list({ workflowId: wf.id }).some((r) => r.strategy === 'resume_after_restart' && r.status === 'succeeded')).toBe(true);
    // the model saw the earlier observation in its transcript
    const noahCall = h2.mock.calls.find((c) => c.messages[0].content.includes('You are Noah,'))!;
    expect(noahCall.messages.some((m) => m.content.includes('Observation (web_search)'))).toBe(true);
    await h2.f.stop(); h.f = h2.f;
  });

  it('keeps pending approvals across a restart and still executes exactly once after approval', async () => {
    h.script.on('plan', plan([{ key: 't1', title: 'Email the founder', description: 'Send the introduction email to the founder.', agent: 'Nia', dependsOn: [], kind: 'work' }, { key: 'd', title: 'Deliver', description: 'Deliver the final outcome to the owner.', agent: 'Leo', dependsOn: ['t1'], kind: 'deliver' }]))
      .on('nia', tool('send_email', { to: 'a@b.test', subject: 'Hi', body: 'Hello there, nice to meet you.' }));
    const wf = h.f.engine.createWorkflow('Email the founder but only after I approve');
    const ap = await waitFor(() => h.f.approvals.list('pending')[0], 10_000);
    await h.f.stop();
    const h2 = reopen(h);
    expect(h2.f.approvals.list('pending').map((a) => a.id)).toEqual([ap.id]);
    // The checkpoint already holds the send_email step, so the resumed agent goes straight to waiting for approval, then to its next model call.
    h2.script.on('nia', final(LONG('Email sent to the founder after approval'), 'sent')).on('leo', final(LONG('Delivered'), 'ok'));
    await waitFor(() => h2.f.presence.get('nia').status === 'waiting_approval', 10_000, 'nia waiting again');
    expect(h2.f.approvals.list('pending').length).toBe(1); // deduped, not duplicated
    expect(h.sentMail).toHaveLength(0);
    h2.f.approvals.resolve(ap.id, 'approve');
    expect((await waitWorkflow(h2, wf.id, ['completed', 'failed'])).status).toBe('completed');
    expect(h.sentMail).toHaveLength(1);
    await h2.f.stop(); h.f = h2.f;
  });
});
