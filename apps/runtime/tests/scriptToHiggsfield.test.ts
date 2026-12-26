import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeHarness, J, type Harness } from './helpers.js';
import { OvelleError } from '../src/errors.js';
import { MAX_AUTO_RESUMES } from '../src/intel/studio.js';
import type { HfStatus, HfVideoSource } from '../src/media/higgsfieldCli.js';

/**
 * Follows one script from the writers to the video provider with the real pipeline (scripted model, stand-in Higgsfield that only
 * records what it is asked for and never makes a video). Shows what Higgsfield would be sent for each shot and what the owner approved.
 */
let h: Harness;
beforeEach(async () => { h = await makeHarness(); h.f.intel.jobs.backoffBaseMs = 1; });
afterEach(async () => { await h.cleanup(); });

const BEATS = [[0, 3, 'Phone alarm buzzes on a cluttered bathroom shelf, soft morning light', 'Seven forty. The bus leaves at eight.', 'Seven forty'], [3, 7, 'Close-up, hand presses one drop of Glow Serum onto the cheek', 'One drop. That is the whole routine.', 'One drop'], [7, 11, 'Mirror shot, calm skin, coffee mug in the background', 'Skin calm before the first sip.', 'Calm by 7:45'], [11, 15, 'Hand grabs keys, bottle stays on the shelf, door closes', 'Glow Serum. Busy mornings, handled.', 'Glow Serum']] as const;
const script = (tag: string) => J({ beats: BEATS.map(([t0, t1, visual, voiceover, on_screen]) => ({ t0, t1, visual, voiceover, on_screen })), caption: `One drop before the bus (${tag}). Save this for tomorrow.`, hashtags: ['#skincare'], cta: 'Save this for tomorrow', image_prompt: 'Glow Serum bottle on a bathroom shelf' });
const V = (t: string, a: string) => ({ title: t, angle: a, hook: 'Seven forty. The bus leaves at eight.', archetype: 'day_in_the_life', changed: 'A deadline and a place', tone: 'warm', visual: 'bathroom mirror, morning light', evidence: ['F1'] });

class Recorder implements HfVideoSource {
  status: HfStatus = { state: 'ready', detail: 'stand-in', plan: 'basic', credits: 120, checkedAt: 'now', installed: true };
  calls: { prompt: string; durationSec: number; aspectRatio: string; references: number; refPaths: string[]; maxCredits: number | null }[] = [];
  hosted() { return false; } readyToken() { return 'stand-in'; } async refresh() { return this.status; }
  async cost(sec: number) { return sec * 7; } cachedCost(sec: number) { return sec * 7; } async warmCosts() { /* prices are fixed here */ }
  async video(req: { prompt: string; durationSec: number; aspectRatio: string; references: string[] }, _s: AbortSignal | undefined, o: { maxCredits?: number | null } = {}): Promise<{ url: string; jobId: string }> {
    this.calls.push({ prompt: req.prompt, durationSec: req.durationSec, aspectRatio: req.aspectRatio, references: req.references.length, refPaths: req.references, maxCredits: o.maxCredits ?? null });
    throw new OvelleError('server', 'stand-in Higgsfield: no video is made in this test (not charged)', { detail: 'not_charged' });
  }
}

describe('from script to Higgsfield', () => {
  it('turns the winning script into one clip per beat, priced and capped per clip, with the shot text as the prompt', async () => {
    const rec = new Recorder();
    const gen = h.f.intel.generator as unknown as { keyOf: (k: string) => string | null; hf: () => HfVideoSource }; const prev = gen.keyOf;
    gen.keyOf = (k) => (k === 'HIGGSFIELD_CLI' ? 'k' : prev(k)); gen.hf = () => rec;
    (h.f.intel.studio as unknown as { d: { hf: () => HfVideoSource } }).d.hf = () => rec;
    (h.f.intel.media as unknown as { ffmpeg: boolean }).ffmpeg = true;
    const b = h.f.brands.create({ name: 'Lumen & Leaf', domain: 'lumen.test', category: 'skincare', tone: 'calm, warm', restrictions: 'alcohol, medical claims', products: ['Glow Serum'] } as never);
    h.script.on('refine', J({ core: 'Glow Serum fits into busy mornings', must_keep: ['Glow Serum'], versions: [V('Before the bus', 'Glow Serum in the minute before the bus'), V('Two minutes', 'A real-time routine'), V('Ten steps', 'One step, not ten'), V('Founder', 'Why I made it'), V('Spill', 'A spill, then calm')] }))
      .on('mira', script('one'), script('two'), script('three'))
      .on('compare', J({ ranking: ['A', 'B', 'C'], why: { A: 'Clear deadline, every beat needed' } }), J({ ranking: ['A', 'C', 'B'], why: { A: 'Clear deadline' } }))
      .on('ava', J({ verdict: 'approve', issues: [] }));
    const p0 = h.f.intel.studio.create(b.id, { brief: 'Show the Glow Serum fitting into busy mornings.', platform: 'instagram', preset: 'instagram_story', deliverables: ['video'], durationSec: 15, shots: 'per_beat', mode: 'idea' } as never);
    await h.f.intel.jobs.drain(20_000);
    const p = h.f.intel.studio.get(b.id, p0.id);
    expect(p.status).toBe('awaiting_approval');
    const plan = h.f.intel.studio.productionPlan(p.request, b.id, p.script as never).filter((x) => x.slot.startsWith('clip-'));
    // one clip per beat, at the beat's own length (4 s minimum), priced from the provider's own figures
    expect(plan.map((x) => [x.slot, x.sec, x.estCredits])).toEqual([['clip-1', 4, 28], ['clip-2', 4, 28], ['clip-3', 4, 28], ['clip-4', 4, 28]]);
    // approve the exact plan, then let production run until the stand-in refuses (it makes no video)
    h.f.intel.studio.decide(b.id, p.id, 'approve');
    await h.f.intel.jobs.drain(30_000);
    expect(rec.calls.length).toBeGreaterThanOrEqual(1);
    const first = rec.calls[0];
    expect(first.aspectRatio).toBe('9:16'); expect(first.durationSec).toBe(4); expect(first.maxCredits).toBe(28);
    expect(first.prompt).toMatch(/Light: soft early-morning daylight/); expect(first.prompt).not.toMatch(/evening/); // the script says morning, so the look must too
    expect(first.prompt).toMatch(/Phone alarm buzzes/); // the beat's own visual is in the prompt
    expect(first.prompt).toMatch(/Do not write readable words on packaging/); expect(first.references).toBe(0); // no product photo: no invented label text
    if (process.env.TRACE) (await import('node:fs')).writeFileSync(process.env.TRACE, JSON.stringify({ winner: p.script!.beats, plan: plan.map((x) => ({ slot: x.slot, sec: x.sec, credits: x.estCredits })), sentToHiggsfield: rec.calls }, null, 2));
  });

  it('a clip that Higgsfield started but whose job id was lost is found in the account and picked up, not paid for again', async () => {
    const JOBS = ['job-1', 'job-2', 'job-3', 'job-4', 'job-5', 'job-6'];
    class Lost extends Recorder {
      lost = true; lostCalls = 0; resumed: (string | null)[] = []; asked: string[][] = [];
      async findJob(_from: number, _to: number, exclude: string[] = []) { this.asked.push(exclude); return JOBS.find((x) => !exclude.includes(x)) ?? null; }
      override async video(req: { prompt: string; durationSec: number; aspectRatio: string; references: string[] }, s: AbortSignal | undefined, o: { maxCredits?: number | null; resumeId?: string | null } = {}) {
        if (this.lost) { this.lostCalls++; throw new OvelleError('invalid_response', 'Higgsfield accepted the video request but did not say which job it started (it may have been charged)'); }
        this.resumed.push(o.resumeId ?? null); return super.video(req, s, o);
      }
    }
    const rec = new Lost(); rec.status.credits = 1000;
    const gen = h.f.intel.generator as unknown as { keyOf: (k: string) => string | null; hf: () => HfVideoSource }; const prev = gen.keyOf;
    gen.keyOf = (k) => (k === 'HIGGSFIELD_CLI' ? 'k' : prev(k)); gen.hf = () => rec;
    (h.f.intel.studio as unknown as { d: { hf: () => HfVideoSource } }).d.hf = () => rec;
    (h.f.intel.media as unknown as { ffmpeg: boolean }).ffmpeg = true;
    const b = h.f.brands.create({ name: 'Lumen & Leaf', domain: 'lumen.test', category: 'skincare', tone: 'calm, warm', products: ['Glow Serum'] } as never);
    h.script.on('refine', J({ core: 'Glow Serum fits into busy mornings', must_keep: ['Glow Serum'], versions: [V('Before the bus', 'Glow Serum in the minute before the bus'), V('Two minutes', 'A real-time routine'), V('Ten steps', 'One step, not ten')] }))
      .on('mira', script('one'), script('two'), script('three'))
      .on('compare', J({ ranking: ['A', 'B', 'C'], why: { A: 'Clear deadline' } }), J({ ranking: ['A', 'C', 'B'], why: { A: 'Clear deadline' } }))
      .on('ava', J({ verdict: 'approve', issues: [] }));
    const p0 = h.f.intel.studio.create(b.id, { brief: 'Show the Glow Serum fitting into busy mornings.', platform: 'instagram', preset: 'instagram_story', deliverables: ['video'], durationSec: 15, shots: 'per_beat', mode: 'idea' } as never);
    await h.f.intel.jobs.drain(20_000);
    const p1 = h.f.intel.studio.get(b.id, p0.id); expect(p1.error ?? p1.status).toBe('awaiting_approval');
    h.f.intel.studio.decide(b.id, p0.id, 'approve'); await h.f.intel.jobs.drain(30_000);
    const clips = () => h.f.intel.studio.get(b.id, p0.id).assets.filter((a) => String(a.meta.slot).startsWith('clip-'));
    const n = clips().length; expect(n).toBeGreaterThanOrEqual(2);
    // only clip-1 was sent; the later clips waited for it (same person) and were not made or charged
    expect(rec.lostCalls).toBe(1); expect(clips().find((a) => a.meta.slot === 'clip-1')!.status).toBe('failed');
    for (const a of clips().filter((x) => x.meta.slot !== 'clip-1')) { expect(a.status).toBe('skipped'); expect(a.error).toMatch(/Waiting for clip-1.*Not charged/); }
    // the retry finds each lost job in the account instead of starting (and paying for) a new one
    rec.lost = false; h.f.intel.studio.retryParts(b.id, p0.id); h.f.intel.studio.decide(b.id, p0.id, 'approve'); await h.f.intel.jobs.drain(30_000);
    expect(rec.resumed[0]).toBe('job-1'); expect(rec.asked[0]).toEqual([]); // clip-1 picked up its job instead of starting (and paying for) a new one
    expect(rec.resumed.slice(1).every((x) => x === null)).toBe(true); // nothing else was lost, so nothing else is looked up
  });

  it('a confirmed product photo (uploaded or from the website) is sent as a reference and the label is copied, not invented', async () => {
    const rec = new Recorder();
    const gen = h.f.intel.generator as unknown as { keyOf: (k: string) => string | null; hf: () => HfVideoSource }; const prev = gen.keyOf;
    gen.keyOf = (k) => (k === 'HIGGSFIELD_CLI' ? 'k' : prev(k)); gen.hf = () => rec;
    (h.f.intel.studio as unknown as { d: { hf: () => HfVideoSource } }).d.hf = () => rec;
    (h.f.intel.media as unknown as { ffmpeg: boolean }).ffmpeg = true;
    const b = h.f.brands.create({ name: 'Lumen & Leaf', domain: 'lumen.test', category: 'tea', tone: 'calm, warm', products: ['Jasmine Dusk'] } as never);
    const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(64)]);
    const site = h.f.intel.media.upload(b.id, { filename: 'Jasmine Dusk can.png', mime: 'image/png', data: png, origin: 'website', tags: ['product', 'from website'] }).asset;
    const base = { brief: 'A calm moment with Jasmine Dusk before the bus.', platform: 'tiktok', preset: 'tiktok_vertical', deliverables: ['video'], durationSec: 15, shots: 'per_beat', mode: 'idea' };
    expect((await h.f.intel.studio.preflightLive(b.id, base as never)).checks.find((c) => c.id === 'product_photos')?.detail).toMatch(/1 photo of your product was found on your website. Confirm/);
    h.f.intel.media.setRights(b.id, site.id, { rightsConfirmed: true });
    expect((await h.f.intel.studio.preflightLive(b.id, base as never)).checks.find((c) => c.id === 'product_photos')).toBeUndefined();
    h.script.on('refine', J({ core: 'Jasmine Dusk calms the afternoon', must_keep: ['Jasmine Dusk'], versions: [V('Before the bus', 'A calm minute'), V('Two minutes', 'A real-time pause'), V('Ten steps', 'One step, not ten')] }))
      .on('mira', script('one'), script('two'), script('three'))
      .on('compare', J({ ranking: ['A', 'B', 'C'], why: { A: 'Clear' } }), J({ ranking: ['A', 'C', 'B'], why: { A: 'Clear' } }))
      .on('ava', J({ verdict: 'approve', issues: [] }));
    const p0 = h.f.intel.studio.create(b.id, base as never); await h.f.intel.jobs.drain(20_000);
    h.f.intel.studio.decide(b.id, p0.id, 'approve'); await h.f.intel.jobs.drain(30_000);
    expect(rec.calls[0].references).toBeGreaterThanOrEqual(1); expect(rec.calls[0].prompt).toMatch(/copy its shape, colours and label exactly/);
  });

  it('each shot gets the photo of the product it names, never another product\'s (live test: the same two photos went to every clip)', async () => {
    const rec = new Recorder();
    const gen = h.f.intel.generator as unknown as { keyOf: (k: string) => string | null; hf: () => HfVideoSource }; const prev = gen.keyOf;
    gen.keyOf = (k) => (k === 'HIGGSFIELD_CLI' ? 'k' : prev(k)); gen.hf = () => rec;
    (h.f.intel.studio as unknown as { d: { hf: () => HfVideoSource } }).d.hf = () => rec;
    (h.f.intel.media as unknown as { ffmpeg: boolean }).ffmpeg = true;
    const b = h.f.brands.create({ name: 'Lumen & Leaf', domain: 'lumen.test', category: 'tea', tone: 'calm, warm', products: ['Jasmine Dusk', 'Yuzu Morning'] } as never);
    const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(64)]);
    const up = (filename: string) => { const a = h.f.intel.media.upload(b.id, { filename, mime: 'image/png', data: Buffer.concat([png, Buffer.from(filename)]), origin: 'website', tags: ['product', 'from website'] }).asset; h.f.intel.media.setRights(b.id, a.id, { rightsConfirmed: true }); return a; };
    const jas = up('can-jasmine-dusk.1j55.png'); const yuzu = up('can-yuzu-morning.3ej4.png');
    const beats = [[0, 4, 'Close-up of a hand opening a cold can of Yuzu Morning in a bright kitchen', 'Bright mornings start here.', 'Yuzu Morning'], [4, 8, 'Pouring Jasmine Dusk into a glass at sunset', 'Evenings slow down.', ''], [8, 12, 'She sips by the window', 'Find your calm.', ''], [12, 15, 'The can on the sill', 'Lumen & Leaf.', 'Lumen & Leaf']];
    const sc = J({ beats: beats.map(([t0, t1, visual, voiceover, on_screen]) => ({ t0, t1, visual, voiceover, on_screen })), caption: 'Calm in a can.', hashtags: ['#tea'], cta: 'Try it', image_prompt: 'A tea can' });
    h.script.on('refine', J({ core: 'Calm in a can', must_keep: ['Lumen & Leaf'], versions: [V('Morning', 'A bright start'), V('Evening', 'A slow end'), V('Day', 'All day')] }))
      .on('mira', sc, sc, sc).on('compare', J({ ranking: ['A', 'B', 'C'], why: { A: 'Clear' } }), J({ ranking: ['A', 'C', 'B'], why: { A: 'Clear' } })).on('ava', J({ verdict: 'approve', issues: [] }));
    const p0 = h.f.intel.studio.create(b.id, { brief: 'Calm in a can.', platform: 'tiktok', preset: 'tiktok_vertical', deliverables: ['video'], durationSec: 15, shots: 'per_beat', mode: 'idea' } as never); await h.f.intel.jobs.drain(20_000);
    h.f.intel.studio.decide(b.id, p0.id, 'approve'); await h.f.intel.jobs.drain(30_000);
    const first = rec.calls[0]; expect(first.refPaths.length).toBeGreaterThanOrEqual(1);
    expect(first.refPaths).toContain(yuzu.path); expect(first.refPaths).not.toContain(jas.path); // clip-1 shows Yuzu Morning, so only its photo
    expect(first.prompt).toMatch(/copy its shape, colours and label exactly/);
  });

  it('a shot whose lines name no product shows the product the script is about, not the first photo (live test: white can in a Smoked Oolong video)', async () => {
    const rec = new Recorder();
    const gen = h.f.intel.generator as unknown as { keyOf: (k: string) => string | null; hf: () => HfVideoSource }; const prev = gen.keyOf;
    gen.keyOf = (k) => (k === 'HIGGSFIELD_CLI' ? 'k' : prev(k)); gen.hf = () => rec;
    (h.f.intel.studio as unknown as { d: { hf: () => HfVideoSource } }).d.hf = () => rec;
    (h.f.intel.media as unknown as { ffmpeg: boolean }).ffmpeg = true;
    const b = h.f.brands.create({ name: 'Lumen & Leaf', domain: 'lumen.test', category: 'tea', tone: 'calm, warm', products: ['Jasmine Dusk', 'Smoked Oolong'] } as never);
    const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(64)]);
    const up = (filename: string) => { const a = h.f.intel.media.upload(b.id, { filename, mime: 'image/png', data: Buffer.concat([png, Buffer.from(filename)]), origin: 'website', tags: ['product', 'from website'] }).asset; h.f.intel.media.setRights(b.id, a.id, { rightsConfirmed: true }); return a; };
    const jas = up('can-jasmine-dusk.1j55.png'); const oolong = up('can-smoked-oolong.9k2a.png');
    const beats = [[0, 4, 'A tired office worker at a desk, a can beside the keyboard', 'Can a sip replace that third coffee?', ''], [4, 8, 'Hand lifts the Smoked Oolong can', 'Smoked Oolong is lightly smoked.', ''], [8, 12, 'He leans back and exhales', 'That sigh becomes release.', ''], [12, 15, 'The can in a relaxed hand', 'Take a slow sip.', '']];
    const sc = J({ beats: beats.map(([t0, t1, visual, voiceover, on_screen]) => ({ t0, t1, visual, voiceover, on_screen })), caption: 'Smoked Oolong for the 3 PM slump.', hashtags: ['#tea'], cta: 'Try it', image_prompt: 'A tea can' });
    h.script.on('refine', J({ core: 'Calm in a can', must_keep: ['Lumen & Leaf'], versions: [V('Morning', 'A bright start'), V('Evening', 'A slow end'), V('Day', 'All day')] }))
      .on('mira', sc, sc, sc).on('compare', J({ ranking: ['A', 'B', 'C'], why: { A: 'Clear' } }), J({ ranking: ['A', 'C', 'B'], why: { A: 'Clear' } })).on('ava', J({ verdict: 'approve', issues: [] }));
    const p0 = h.f.intel.studio.create(b.id, { brief: 'Calm in a can.', platform: 'tiktok', preset: 'tiktok_vertical', deliverables: ['video'], durationSec: 15, shots: 'per_beat', mode: 'idea' } as never); await h.f.intel.jobs.drain(20_000);
    h.f.intel.studio.decide(b.id, p0.id, 'approve'); await h.f.intel.jobs.drain(30_000);
    const first = rec.calls[0];
    expect(first.refPaths).toContain(oolong.path); expect(first.refPaths).not.toContain(jas.path);
    expect(rec.calls.every((c) => !c.refPaths.includes(jas.path))).toBe(true);
  });

  it('fits to credits: fewer 5-second clips spread over every beat, fixed at approval, and blocked without the option', async () => {
    const rec = new Recorder(); rec.status.credits = 80; // 4 clips x 4 s x 7 credits = 112 > 80
    const gen = h.f.intel.generator as unknown as { keyOf: (k: string) => string | null; hf: () => HfVideoSource }; const prev = gen.keyOf;
    gen.keyOf = (k) => (k === 'HIGGSFIELD_CLI' ? 'k' : prev(k)); gen.hf = () => rec;
    (h.f.intel.studio as unknown as { d: { hf: () => HfVideoSource } }).d.hf = () => rec;
    (h.f.intel.media as unknown as { ffmpeg: boolean }).ffmpeg = true;
    const b = h.f.brands.create({ name: 'Lumen & Leaf', domain: 'lumen.test', category: 'skincare', tone: 'calm, warm', products: ['Glow Serum'] } as never);
    const base = { brief: 'Show the Glow Serum fitting into busy mornings.', platform: 'instagram', preset: 'instagram_story', deliverables: ['video'], durationSec: 15, shots: 'per_beat', mode: 'idea' };
    const blocked = await h.f.intel.studio.preflightLive(b.id, base as never);
    expect(blocked.ok).toBe(false); expect(blocked.checks.find((c) => c.id === 'credits')?.status).toBe('missing');
    const fits = await h.f.intel.studio.preflightLive(b.id, { ...base, fitToCredits: true } as never);
    expect(fits.ok).toBe(true); expect(fits.estCredits).toBe(70); // 2 x 5 s x 7
    h.script.on('refine', J({ core: 'Glow Serum fits into busy mornings', must_keep: ['Glow Serum'], versions: [V('Before the bus', 'Glow Serum in the minute before the bus'), V('Two minutes', 'A real-time routine'), V('Ten steps', 'One step, not ten'), V('Founder', 'Why I made it'), V('Spill', 'A spill, then calm')] }))
      .on('mira', script('one'), script('two'), script('three'))
      .on('compare', J({ ranking: ['A', 'B', 'C'], why: { A: 'Clear deadline' } }), J({ ranking: ['A', 'C', 'B'], why: { A: 'Clear deadline' } }))
      .on('ava', J({ verdict: 'approve', issues: [] }));
    const p0 = h.f.intel.studio.create(b.id, { ...base, fitToCredits: true, creditFit: { clips: 8, sec: 15 } } as never);
    expect(p0.request.creditFit).toBeUndefined(); // only Ovelle sets it, at approval
    await h.f.intel.jobs.drain(20_000);
    const p = h.f.intel.studio.get(b.id, p0.id); expect(p.status).toBe('awaiting_approval');
    const plan = h.f.intel.studio.productionPlan(p.request, b.id, p.script as never).filter((x) => x.slot.startsWith('clip-'));
    expect(plan.map((x) => [x.slot, x.sec, x.estCredits, x.beats])).toEqual([['clip-1', 5, 35, [0, 1]], ['clip-2', 5, 35, [2, 3]]]);
    expect(plan[0].reason).toMatch(/Fitted to your credits: 2 × 5s clips instead of 4/);
    h.f.intel.studio.decide(b.id, p.id, 'approve');
    const approved = h.f.intel.studio.get(b.id, p.id); expect(approved.request.creditFit).toEqual({ clips: 2, sec: 5 });
    rec.status.credits = 40; // credits drop as clips are made: the approved plan must not shrink
    expect(h.f.intel.studio.productionPlan(approved.request, b.id, approved.script as never).filter((x) => x.slot.startsWith('clip-')).map((x) => x.slot)).toEqual(['clip-1', 'clip-2']);
    await h.f.intel.jobs.drain(30_000);
    expect(rec.calls[0]).toMatchObject({ durationSec: 5, maxCredits: 35 });
  });

  it('when the only models are resting because they are too slow, the wait says so and points to adding a cloud model', async () => {
    const rec = new Recorder();
    const gen = h.f.intel.generator as unknown as { keyOf: (k: string) => string | null; hf: () => HfVideoSource }; const prev = gen.keyOf;
    gen.keyOf = (k) => (k === 'HIGGSFIELD_CLI' ? 'k' : prev(k)); gen.hf = () => rec;
    (h.f.intel.studio as unknown as { d: { hf: () => HfVideoSource } }).d.hf = () => rec;
    (h.f.intel.media as unknown as { ffmpeg: boolean }).ffmpeg = true;
    const b = h.f.brands.create({ name: 'Slow Co', domain: 'slow.test', category: 'tea', products: ['Leaf'] } as never);
    h.script.on('refine', (() => { throw new OvelleError('circuit_open', 'Provider paused: Local models are too slow right now (no answer within the time limit); using other models for 10 min'); }) as never);
    const p0 = h.f.intel.studio.create(b.id, { brief: 'Show Leaf in a slow afternoon.', platform: 'instagram', preset: 'instagram_story', deliverables: ['video'], durationSec: 15, shots: 'per_beat', mode: 'idea', fitToCredits: true } as never);
    await h.f.intel.jobs.drain(20_000);
    const w = h.f.intel.studio.get(b.id, p0.id);
    expect(w.status).toBe('queued'); expect(w.stage).toMatch(/every AI model is resting \(local models are too slow; adding a cloud model such as Groq/); expect(w.stage).not.toMatch(/rate-limited/);
  });

  it('when every model is rate-limited, waits and resumes from where it stopped instead of failing', async () => {
    const rec = new Recorder();
    const gen = h.f.intel.generator as unknown as { keyOf: (k: string) => string | null; hf: () => HfVideoSource }; const prev = gen.keyOf;
    gen.keyOf = (k) => (k === 'HIGGSFIELD_CLI' ? 'k' : prev(k)); gen.hf = () => rec;
    (h.f.intel.studio as unknown as { d: { hf: () => HfVideoSource } }).d.hf = () => rec;
    (h.f.intel.media as unknown as { ffmpeg: boolean }).ffmpeg = true;
    const b = h.f.brands.create({ name: 'Lumen & Leaf', domain: 'lumen.test', category: 'skincare', tone: 'calm, warm', products: ['Glow Serum'] } as never);
    const limited = () => { throw new OvelleError('rate_limit', 'HTTP 429: Rate limit reached on tokens per minute (TPM). Please try again in 45s.', { retryAfterMs: 45_000 }); };
    h.script.on('refine', J({ core: 'Glow Serum fits into busy mornings', must_keep: ['Glow Serum'], versions: [V('Before the bus', 'Glow Serum in the minute before the bus'), V('Two minutes', 'A real-time routine'), V('Ten steps', 'One step, not ten'), V('Founder', 'Why I made it'), V('Spill', 'A spill, then calm')] }))
      .on('mira', script('one'), script('two'), script('three'))
      .on('compare', limited as never);
    const p0 = h.f.intel.studio.create(b.id, { brief: 'Show the Glow Serum fitting into busy mornings.', platform: 'instagram', preset: 'instagram_story', deliverables: ['video'], durationSec: 15, shots: 'per_beat', mode: 'idea', fitToCredits: true } as never);
    await h.f.intel.jobs.drain(20_000);
    const waiting = h.f.intel.studio.get(b.id, p0.id);
    expect(waiting.status).toBe('queued'); expect(waiting.error).toBeNull();
    expect(waiting.stage).toMatch(new RegExp(`rate-limited, resuming in 45s \\(1/${MAX_AUTO_RESUMES}\\)`));
    const job = h.f.intel.jobs.get(waiting.jobId!)!; expect(job.status).toBe('queued'); expect(Date.parse(job.runAfter!)).toBeGreaterThan(Date.now() + 30_000);
    // the limit has passed: the resume runs and carries on from the script comparison, without asking for the ideas again
    h.f.gateway.resetBreaker(h.providerId); h.f.db.prepare('UPDATE jobs SET run_after=? WHERE id=?').run(new Date().toISOString(), job.id);
    h.script.on('mira', script('one'), script('two'), script('three')).on('compare', J({ ranking: ['A', 'B', 'C'], why: { A: 'Clear deadline' } }), J({ ranking: ['A', 'C', 'B'], why: { A: 'Clear deadline' } })).on('ava', J({ verdict: 'approve', issues: [] }));
    await h.f.intel.jobs.drain(20_000);
    expect(h.f.intel.studio.get(b.id, p0.id).status).toBe('awaiting_approval');
    expect(h.script.counts.get('refine')).toBe(1); // the idea step was not repeated
  });
});
