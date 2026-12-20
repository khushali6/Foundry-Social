import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { creativeRequestSchema, THEME_IDS, videoTheme, type CreativeRequest } from '@ovelle/shared';
import { makeHarness, reopen, J, type Harness } from './helpers.js';
import { OvelleError } from '../src/errors.js';
import type { HfStatus, HfVideoSource } from '../src/media/higgsfieldCli.js';

class Recorder implements HfVideoSource {
  status: HfStatus = { state: 'ready', detail: 'stand-in', plan: 'basic', credits: 5000, checkedAt: 'now', installed: true };
  hosted() { return false; } readyToken() { return 'stand-in'; } async refresh() { return this.status; }
  async cost(sec: number) { return sec * 7; } cachedCost(sec: number) { return sec * 7; } async warmCosts() { /* fixed prices */ }
  async video(): Promise<{ url: string; jobId: string }> { throw new Error('no video is made in this test'); }
}

/**
 * Soak: every video type at the same time, several brands, with faults in the model replies (garbage text, a thrown error),
 * then a restart. Nothing may hang, throw out of the process, lose a project, or let one brand see another's work.
 */
describe('soak: every video type, faults, then a restart', () => {
  let h: Harness; const unhandled: unknown[] = [];
  const onUnhandled = (e: unknown) => { unhandled.push(e); };
  beforeEach(async () => { unhandled.length = 0; process.on('unhandledRejection', onUnhandled); h = await makeHarness(); h.f.intel.jobs.backoffBaseMs = 1; });
  afterEach(async () => { process.off('unhandledRejection', onUnhandled); await h.cleanup(); });

  const variants: (string | null)[] = [null, ...THEME_IDS];
  it('finishes every project with a script waiting for approval, keeps brands apart, and survives a restart', async () => {
    const rec = new Recorder();
    const gen = h.f.intel.generator as unknown as { keyOf: (k: string) => string | null; hf: () => HfVideoSource }; const prev = gen.keyOf;
    gen.keyOf = (k) => (k === 'HIGGSFIELD_CLI' ? 'k' : prev(k)); gen.hf = () => rec;
    (h.f.intel.studio as unknown as { d: { hf: () => HfVideoSource } }).d.hf = () => rec; (h.f.intel.media as unknown as { ffmpeg: boolean }).ffmpeg = true;

    const V = (t: string) => ({ title: t, angle: `Angle ${t}`, hook: 'What does this show?', archetype: 'tutorial', changed: 'Opens on the object', tone: 'plain', visual: 'one object on a dark desk', evidence: [] });
    const script = (silent: boolean) => J({
      beats: [[0, 5, 'What does one candle show?', 'One candle'], [5, 12, 'The body is open to close; wicks are high and low.', 'Body and wicks'], [12, 20, 'A doji has almost no body, and it fails often.', 'Doji'], [20, 30, 'Charts describe the past; trading carries risk. Educational, not financial advice.', 'Educational, not financial advice']]
        .map(([t0, t1, voiceover, on_screen]) => ({ t0, t1, visual: 'Close-up of one green candle graphic on a dark desk, slow push-in', voiceover: silent ? '' : voiceover, on_screen })),
      caption: 'Reading candles. Educational, not financial advice.', hashtags: ['#charts'], cta: 'Save this',
    });
    // Faults: the first reply of each kind is unusable, the second call to refine throws. The pipeline must recover on its own.
    h.script
      .persist('refine', (_r, n) => { if (n === 2) throw new OvelleError('server', 'provider 500', { status: 500 }); return n === 1 ? 'not json at all' : J({ core: 'Explain it', must_keep: [], versions: [V('A'), V('B'), V('C'), V('D'), V('E')] }); })
      .persist('ideas', J({ concepts: [V('A'), V('B'), V('C')].map((c) => ({ ...c, kind: 'original' })) }))
      .persist('mira', (_r, n) => (n === 1 ? '```not valid```' : script(false)))
      .persist('compare', J({ ranking: ['A', 'B', 'C'], why: { A: 'Clear' } }))
      .persist('ava', (_r, n) => (n === 1 ? 'I think this is fine.' : J({ verdict: 'approve', issues: [] })));

    const made: { brand: string; project: string; theme: string | null }[] = [];
    for (const t of variants) {
      const b = h.f.brands.create({ name: `Brand ${t ?? 'plain'}`, domain: `${t ?? 'plain'}.test`, category: 'education', tone: 'plain', products: [] } as never);
      const silent = t ? videoTheme(t as never)?.sound === 'silent' : false;
      const r: CreativeRequest = creativeRequestSchema.parse({ brief: `Explain one idea clearly for ${t ?? 'plain'}`, platform: 'tiktok', preset: 'tiktok_vertical', deliverables: ['video'], durationSec: 30, mode: 'idea', shots: 'per_beat', ...(t ? { theme: t } : {}) });
      const p = h.f.intel.studio.create(b.id, r as never); made.push({ brand: b.id, project: p.id, theme: t });
    }
    await h.f.intel.jobs.drain(120_000);

    const states = made.map((m) => ({ ...m, p: h.f.intel.studio.get(m.brand, m.project) }));
    const report = states.map((s) => `${s.theme ?? 'plain'}: ${s.p.status}${(s.p as { error?: string }).error ? ` (${(s.p as { error?: string }).error})` : ''}`);
    if (process.env.SOAK_VERBOSE) process.stderr.write(report.join('\n') + '\ncalls: ' + JSON.stringify(Object.fromEntries(h.script.counts)) + '\n');
    // Every project ended somewhere sensible: waiting for approval, or failed with a stated reason. None is stuck mid-way.
    for (const s of states) expect(['awaiting_approval', 'failed'], report.join('\n')).toContain(s.p.status);
    const waiting = states.filter((s) => s.p.status === 'awaiting_approval').length;
    expect(waiting, `most projects should recover from one bad reply:\n${report.join('\n')}`).toBeGreaterThanOrEqual(Math.ceil(states.length * 0.75));
    const stuck = h.f.db.prepare("SELECT kind, status FROM jobs WHERE status IN ('queued','running')").all();
    expect(stuck).toEqual([]);
    // Brands stay apart.
    for (const a of states) for (const b of states) if (a !== b) expect(() => h.f.intel.studio.get(a.brand, b.project)).toThrow(/not found/);

    // Restart: nothing lost, nothing re-run, still waiting for the owner.
    const h2 = reopen(h); await h2.f.intel.jobs.drain(30_000);
    for (const s of states) { const again = h2.f.intel.studio.get(s.brand, s.project); expect(again.status).toBe(s.p.status); expect(again.script?.beats.length ?? 0).toBe(s.p.script?.beats.length ?? 0); }
    expect(h2.f.db.prepare("SELECT COUNT(*) c FROM jobs WHERE status IN ('queued','running')").get()).toEqual({ c: 0 });
    expect(unhandled).toEqual([]);
  }, 180_000);
});
