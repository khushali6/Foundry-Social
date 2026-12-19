import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeHarness, J, type Harness } from './helpers.js';
import { briefFocus } from '../src/intel/studio.js';
import { keepsIdea } from '../src/intel/studio-craft.js';

let h: Harness;
beforeEach(async () => { h = await makeHarness(); h.f.intel.jobs.backoffBaseMs = 1; (h.f.intel.generator as unknown as { keyOf: (k: string) => string | null }).keyOf = (k) => (k === 'HIGGSFIELD_CLI' ? 'higgsfield-cli' : k === 'OPENAI_API_KEY' ? 'sk-test' : null); });
afterEach(async () => { await h.cleanup(); });

const mkBrand = () => {
  const b = h.f.brands.create({ name: 'Lumen & Leaf', domain: 'lumen.test', category: 'skincare', tone: 'calm, warm', restrictions: 'alcohol, medical claims', products: ['Glow Serum'] } as never);
  const src = h.f.intel.evidence.addSource({ brandId: b.id, url: 'https://lumen.test/serum', title: 'Glow Serum', kind: 'official_site', fetchedVia: 'direct', status: 'ok', httpStatus: 200, text: 'Our Glow Serum with niacinamide is made for calm mornings.' });
  h.f.intel.evidence.addFact({ brandId: b.id, stage: 'official_website', subject: 'Lumen & Leaf', predicate: 'offers_product', object: 'Glow Serum', statement: 'Lumen & Leaf sells a Glow Serum with niacinamide for calm mornings', claimType: 'observed', confidence: 0.9, method: 'test', evidence: [{ sourceId: src.id, excerpt: 'Our Glow Serum with niacinamide is made for calm mornings.' }] } as never);
  return b;
};
const VERSIONS = [
  { title: 'Spill first', angle: 'Open on a busy morning spill, then the Glow Serum calm', hook: 'Coffee on the shirt, Glow Serum still on time', archetype: 'storytelling', changed: 'Opens on the problem so it lands in the first second' },
  { title: 'Two-minute mirror', angle: 'A real-time busy morning routine with the Glow Serum', hook: 'Two minutes, one mirror, one Glow Serum', archetype: 'tutorial', changed: 'Real-time format makes the promise of speed visible' },
  { title: 'Myth of the ten steps', angle: 'Busy mornings do not need ten steps; the Glow Serum is one', hook: 'Ten steps? Not on busy mornings', archetype: 'myth_bust', changed: 'Turns the idea into a myth to bust, a stronger reason to watch' },
  { title: 'Founder alarm', angle: 'The founder on why the Glow Serum suits busy mornings', hook: 'I made this for my own busy mornings', archetype: 'founder_pov', changed: 'A person with a reason, instead of a product shot' },
  { title: 'Before the bus', angle: 'Glow Serum applied in the minute before the bus on a busy morning', hook: 'One minute before the bus leaves', archetype: 'day_in_the_life', changed: 'A specific place and deadline instead of a general morning' },
];
const refine = J({ core: 'Glow Serum fits into busy mornings', must_keep: ['Glow Serum', 'busy mornings'], versions: VERSIONS.map((v) => ({ ...v, tone: 'warm', visual: 'bathroom mirror, morning light', evidence: ['F1'] })) });
const still = (tag: string) => J({ beats: [{ t0: 0, t1: 0, visual: `Glow Serum on a sink, ${tag}`, voiceover: '', on_screen: 'Calm skin' }], caption: `The Glow Serum for calm mornings (${tag}). Save this for tomorrow.`, hashtags: ['#skincare'], cta: 'Save this for tomorrow', image_prompt: `Glow Serum bottle on a sink, ${tag}` });
const approve = J({ verdict: 'approve', issues: [] });
const wide = J({ concepts: VERSIONS.map((v) => ({ ...v, tone: 'warm', visual: 'bathroom mirror', evidence: ['F1'] })) });
const idea = (extra: Record<string, unknown> = {}) => ({ brief: 'Show the Glow Serum fitting into busy mornings.', platform: 'instagram', preset: 'instagram_portrait', deliverables: ['image'], mode: 'idea', ...extra });

describe('idea mode and the script tournament', () => {
  it('keeps the owner idea, writes sharper versions, compares 3 scripts in two orders and lets the owner swap one in', async () => {
    const b = mkBrand();
    h.script.on('refine', refine).on('mira', still('one'), still('two'), still('three')).on('compare', J({ ranking: ['B', 'A', 'C'], why: { B: 'Clear turn, every beat needed' } }), J({ ranking: ['B', 'C', 'A'], why: { B: 'Still the clearest' } })).on('ava', approve);
    const p0 = h.f.intel.studio.create(b.id, idea());
    await h.f.intel.jobs.drain(20_000);
    const p = h.f.intel.studio.get(b.id, p0.id);
    expect(p.status).toBe('awaiting_approval');
    // the idea: its core, what must stay, the idea as written competing with 5 versions, each saying what changed
    expect(p.craft?.mode).toBe('idea');
    expect(p.craft!.idea).toMatchObject({ core: 'Glow Serum fits into busy mornings', mustKeep: ['Glow Serum', 'busy mornings'] });
    expect(p.craft!.idea!.versions).toHaveLength(6);
    expect(p.craft!.idea!.versions[0]).toMatchObject({ original: true, title: 'Your idea, as written' });
    expect(p.craft!.idea!.versions[1]).toMatchObject({ changed: 'Opens on the problem so it lands in the first second' });
    expect(p.craft!.idea!.versions[1].keeps).toBeGreaterThanOrEqual(0.5);
    expect(p.craft!.idea!.versions.every((v) => v.conceptId && p.concepts.some((c) => c.id === v.conceptId))).toBe(true);
    // the tournament: three scripts, B first in both orders → B wins; the label never promises views
    const t = p.craft!.tournament!;
    expect(t.entries).toHaveLength(3); expect(t.judged).toBe(true); expect(t.consistent).toBe(true);
    expect(t.note).toMatch(/not a prediction of views/);
    const win = t.entries.find((e) => e.verdict === 'winner')!;
    expect(win.ranks).toEqual([1, 1]); expect(win.why).toMatch(/Clear turn/);
    expect(t.entries.filter((e) => e.verdict === 'runner_up')).toHaveLength(2);
    expect(p.concepts.find((c) => c.status === 'selected')!.id).toBe(win.conceptId);
    expect(p.iterations[0].reason).toMatch(/Best of 3 scripts/);
    expect(p.script!.caption).toBe(win.draft.caption); // the winner's script is the one sent to approval, not a rewrite
    expect(h.script.counts.get('compare')).toBe(2);
    // swap in a runner-up: no model call, checks re-run, the old approval can no longer be approved
    const calls = [...h.script.counts.values()].reduce((a, n) => a + n, 0);
    const other = t.entries.find((e) => e.verdict === 'runner_up')!;
    const oldApproval = p.approvalId!;
    const q = h.f.intel.studio.useCandidate(b.id, p.id, other.conceptId);
    expect([...h.script.counts.values()].reduce((a, n) => a + n, 0)).toBe(calls);
    expect(q.status).toBe('awaiting_approval'); expect(q.approvalId).not.toBe(oldApproval);
    expect(h.f.approvals.get(oldApproval)!.status).toBe('rejected');
    expect(q.script!.caption).toBe(other.draft.caption);
    expect(q.concepts.find((c) => c.status === 'selected')!.id).toBe(other.conceptId);
    expect(q.iterations.at(-1)!.reason).toMatch(/swapped in/);
    expect(q.craft!.tournament!.entries.find((e) => e.conceptId === other.conceptId)!.usedAt).toBeTruthy();
    expect(() => h.f.intel.studio.useCandidate(b.id, p.id, 'cpt_nope')).toThrow(/not one of/);
    // a script that failed a hard check cannot be swapped in
    const third = t.entries.find((e) => e.verdict === 'runner_up' && e.conceptId !== other.conceptId)!;
    const craft = JSON.parse((h.f.db.prepare('SELECT craft FROM creative_projects WHERE id=?').get(p.id) as { craft: string }).craft);
    craft.tournament.entries.find((e: { conceptId: string }) => e.conceptId === third.conceptId).issues.blocker = 1;
    h.f.db.prepare('UPDATE creative_projects SET craft=? WHERE id=?').run(JSON.stringify(craft), p.id);
    expect(() => h.f.intel.studio.useCandidate(b.id, p.id, third.conceptId)).toThrow(/hard check/);
    // approving the swapped script still goes through the normal gate
    h.f.intel.studio.decide(b.id, p.id, 'approve');
    expect(h.f.intel.studio.get(b.id, p.id).status).toBe('producing');
  });

  it('does not count a win that flips when the reading order is reversed', async () => {
    const b = mkBrand();
    h.script.on('refine', refine).on('mira', still('one'), still('two'), still('three')).on('compare', J({ ranking: ['A', 'B', 'C'] }), J({ ranking: ['C', 'B', 'A'] })).on('ava', approve);
    const p0 = h.f.intel.studio.create(b.id, idea());
    await h.f.intel.jobs.drain(20_000);
    const t = h.f.intel.studio.get(b.id, p0.id).craft!.tournament!;
    expect(t.judged).toBe(true); expect(t.consistent).toBe(false);
    expect(t.note).toMatch(/reading order was reversed/);
    expect(t.entries.filter((e) => e.verdict === 'winner')).toHaveLength(1);
  });

  it('measures how much of the idea a version keeps', () => {
    expect(keepsIdea('Two minutes with the Glow Serum on busy mornings', ['Glow Serum', 'busy mornings'], '')).toBe(1);
    expect(keepsIdea('A beach holiday montage', ['Glow Serum', 'busy mornings'], '')).toBe(0);
  });
});

describe('research mode', () => {
  it('runs a brief-focused research pass in the project, and says so plainly when it finds nothing', async () => {
    const b = mkBrand(); const queries: string[] = [];
    h.f.search.override = { async search(q) { queries.push(q); return []; } };
    h.script.on('ideas', wide).on('mira', still('one'), still('two'), still('three')).on('compare', J({ ranking: ['A', 'B', 'C'] }), J({ ranking: ['A', 'C', 'B'] })).persist('ava', () => approve);
    const p0 = h.f.intel.studio.create(b.id, { ...idea(), mode: 'research', brief: 'A post about calm skincare for busy mornings before work.' });
    await h.f.intel.jobs.drain(20_000);
    const p = h.f.intel.studio.get(b.id, p0.id);
    expect(p.status).toBe('awaiting_approval');
    expect(p.craft?.research).toMatchObject({ status: 'failed', facts: 0 });
    expect(p.craft!.research!.detail).toMatch(/nothing was made up/);
    expect(queries.some((q) => /calm skincare busy mornings/i.test(q))).toBe(true); // searched the brief's topic, not just the brand
    // it is an ordinary research run, listed under Research, inside the project's workflow, which it does not close
    const run = h.f.intel.research.list(b.id)[0];
    expect(run.workflowId).toBe(p.workflowId);
    expect((h.f.db.prepare('SELECT status FROM workflows WHERE id=?').get(p.workflowId) as { status: string }).status).toBe('running');
    expect(p.craft!.tournament!.entries.length).toBeGreaterThanOrEqual(2);
  });
  it('reuses recent research that already covers the brief instead of searching again', async () => {
    const b = mkBrand(); let searched = 0;
    h.f.search.override = { async search() { searched++; return []; } };
    for (let i = 0; i < 6; i++) {
      const text = `People with busy mornings want calm skincare routines, says ${['Ana', 'Ben', 'Cleo', 'Dev', 'Eli', 'Fay'][i]} on the forum`;
      const src = h.f.intel.evidence.addSource({ brandId: b.id, url: `https://forum.test/${i}`, title: 'Forum', kind: 'web', fetchedVia: 'direct', status: 'ok', httpStatus: 200, text });
      h.f.intel.evidence.addFact({ brandId: b.id, stage: 'market', subject: 'skincare', predicate: 'says', object: `forum post ${'abcdef'[i]}`, statement: text, claimType: 'observed', confidence: 0.8, method: 'test', evidence: [{ sourceId: src.id, excerpt: text }] } as never);
    }
    h.f.db.prepare("INSERT INTO research_runs (id,brand_id,workflow_id,status,objective,options,created_at,ended_at) VALUES ('run_old',?,NULL,'completed','x','{}',?,?)").run(b.id, new Date().toISOString(), new Date().toISOString());
    h.script.on('ideas', wide).on('mira', still('one'), still('two'), still('three')).on('compare', J({ ranking: ['A', 'B', 'C'] }), J({ ranking: ['A', 'C', 'B'] })).persist('ava', () => approve);
    const p0 = h.f.intel.studio.create(b.id, { ...idea(), mode: 'research', brief: 'A post about calm skincare for busy mornings before work.' });
    await h.f.intel.jobs.drain(20_000);
    const p = h.f.intel.studio.get(b.id, p0.id);
    expect(p.craft?.research?.status).toBe('reused'); expect(searched).toBe(0);
  });
  it('finds the searchable topic of a brief', () => {
    expect(briefFocus({ brief: 'Make a short video about how our cold brew is made. Funny tone.', products: [] })).toBe('cold brew made');
    expect(briefFocus({ brief: 'Morning routine for busy parents', products: ['Glow Serum'] })).toBe('Glow Serum Morning routine busy parents');
  });
});

describe('video plan: one shot per beat', () => {
  it('plans a clip per beat at its own length, priced per clip; without a script, one every ~4 s', () => {
    const b = mkBrand();
    const r = { brief: 'A Reel about busy mornings.', platform: 'instagram', preset: 'instagram_story', deliverables: ['video', 'voiceover'], durationSec: 15, shots: 'per_beat' } as never;
    const sc = { beats: [[0, 3], [3, 7], [7, 10], [10, 15]].map(([t0, t1], i) => ({ t0, t1, visual: `shot ${i}`, voiceover: 'a b c', onScreen: '' })), imagePrompt: '' } as never;
    const plan = h.f.intel.studio.productionPlan(r, b.id, sc);
    const clips = plan.filter((x) => x.slot.startsWith('clip-'));
    expect(clips.map((x) => [x.slot, x.beats, x.sec])).toEqual([['clip-1', [0], 4], ['clip-2', [1], 4], ['clip-3', [2], 4], ['clip-4', [3], 5]]);
    // Higgsfield is paid from subscription credits: no dollars, and the credits come from Higgsfield's own cost check (none cached here)
    expect(clips.map((x) => [x.estUsd, x.estCredits])).toEqual([[0, null], [0, null], [0, null], [0, null]]);
    expect(h.f.intel.studio.productionPlan(r, b.id, null).filter((x) => x.slot.startsWith('clip-'))).toHaveLength(4);
    // the original plan is unchanged when shots are not chosen
    expect(h.f.intel.studio.productionPlan({ ...(r as object), shots: undefined } as never, b.id, sc).filter((x) => x.slot.startsWith('clip-'))).toHaveLength(1);
  });
});
