import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LONG, final, makeHarness, plan, waitWorkflow, type Harness } from './helpers.js';

let h: Harness;
beforeEach(async () => { h = await makeHarness(); });
afterEach(async () => { await h.cleanup(); });

describe('memory', () => {
  it('retrieves by relevance with agent/shared scoping and source attribution', () => {
    const m = h.f.memory;
    m.add({ scope: 'agent', agentId: 'noah', kind: 'fact', content: 'Competitor Acme charges per seat with enterprise pricing tiers', source: 'task t1', importance: 0.6 });
    m.add({ scope: 'agent', agentId: 'noah', kind: 'fact', content: 'The office plants need watering on Fridays', source: 'task t9', importance: 0.3 });
    m.add({ scope: 'agent', agentId: 'bobo', kind: 'fact', content: 'Bobo secret idea about pricing gamification', importance: 0.6 });
    m.add({ scope: 'shared', kind: 'preference', content: 'Owner prefers concise bullet-point reports', importance: 0.9 });
    const r = m.retrieve({ agentId: 'noah', query: 'analyse competitor pricing models', limit: 4 });
    expect(r[0].content).toContain('Acme charges per seat'); expect(r[0].source).toBe('task t1');
    expect(r.some((x) => x.content.includes('Bobo secret'))).toBe(false); // other agent's private memory is not leaked
    expect(r.some((x) => x.content.includes('concise bullet-point'))).toBe(true); // standing preference surfaces without lexical overlap
    expect(r.some((x) => x.content.includes('plants'))).toBe(false); // irrelevant memory not injected
    expect(m.retrieve({ agentId: 'bobo', query: 'pricing', limit: 5 }).map((x) => x.content).join()).toContain('Bobo secret');
  });
  it('supports correction, deletion, de-duplication and retention', () => {
    const m = h.f.memory;
    const a = m.add({ scope: 'agent', agentId: 'noah', kind: 'fact', content: 'Acme founder is Jane', importance: 0.5 });
    expect(m.add({ scope: 'agent', agentId: 'noah', kind: 'fact', content: 'Acme founder is Jane' }).id).toBe(a.id);
    m.update(a.id, { content: 'Acme founder is John Roe (corrected)' });
    expect(m.get(a.id)!.source).toBe('user-correction');
    expect(m.retrieve({ agentId: 'noah', query: 'who founded acme' }).some((x) => x.content.includes('John Roe'))).toBe(true);
    expect(m.list({ q: 'Jane' })).toHaveLength(0); // FTS index followed the edit
    m.remove(a.id); expect(m.get(a.id)).toBeNull(); expect(m.retrieve({ agentId: 'noah', query: 'acme founder' })).toHaveLength(0);
    const e = m.add({ scope: 'shared', kind: 'note', content: 'Temporary note', retentionDays: 1 });
    h.f.db.prepare('UPDATE memory_records SET expires_at=? WHERE id=?').run(new Date(Date.now() - 1000).toISOString(), e.id);
    expect(m.list({ scope: 'shared' })).toHaveLength(0); expect(m.prune(null)).toBe(1);
    const old = m.add({ scope: 'shared', kind: 'fact', content: 'Old low-importance trivia', importance: 0.2 });
    h.f.db.prepare('UPDATE memory_records SET updated_at=? WHERE id=?').run(new Date(Date.now() - 90 * 86400_000).toISOString(), old.id);
    expect(m.prune(30)).toBe(1);
  });
  it('injects only relevant memory into a task prompt, persists new memories from tasks, and survives restart', async () => {
    h.f.memory.add({ scope: 'agent', agentId: 'noah', kind: 'lesson', content: 'Always verify pricing pages directly rather than trusting aggregator sites', source: 'earlier failure', importance: 0.8 });
    h.f.memory.add({ scope: 'agent', agentId: 'noah', kind: 'fact', content: 'Quarterly cat photo contest results', importance: 0.5 });
    h.script.on('plan', plan([{ key: 'a', title: 'Research competitor pricing', description: 'Research competitor pricing pages carefully.', agent: 'Noah', dependsOn: [] }, { key: 'd', title: 'Deliver', description: 'Deliver the final results for owner.', agent: 'Leo', dependsOn: ['a'], kind: 'deliver' }]))
      .on('noah', final(LONG('Pricing findings'), 'ok', { memories: [{ kind: 'lesson', content: 'Official pricing pages hide enterprise prices behind contact forms', importance: 0.7 }] })).on('leo', final(LONG('delivered'), 'z'));
    const wf = h.f.engine.createWorkflow('Research competitor pricing for me');
    await waitWorkflow(h, wf.id, ['completed', 'failed']);
    const prompt = h.mock.calls.find((c) => c.messages[0].content.includes('You are Noah,'))!.messages[1].content;
    expect(prompt).toContain('verify pricing pages directly'); expect(prompt).toContain('source: earlier failure'); expect(prompt).not.toContain('cat photo');
    expect(h.f.memory.list({ agentId: 'noah' }).map((m) => m.content).join('|')).toContain('hide enterprise prices');
    expect(h.f.memory.list({ scope: 'shared' }).some((m) => m.kind === 'task_summary')).toBe(true);
    const { reopen } = await import('./helpers.js'); await h.f.stop();
    const h2 = reopen(h, { recover: false });
    expect(h2.f.memory.list({ agentId: 'noah' }).length).toBeGreaterThanOrEqual(3); h.f = h2.f;
  });
});
