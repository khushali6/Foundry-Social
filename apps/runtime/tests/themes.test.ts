import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { creativeRequestSchema, VIDEO_THEMES, THEME_IDS, type Beat, type CreativeRequest } from '@ovelle/shared';
import { themeRuleCheck, themeScriptRules, themeIdeationRules, themeMediaSuffix } from '../src/intel/themes.js';
import { formatOf } from '../src/intel/skills/scriptCraft.js';
import { lookBible, lookShot } from '../src/intel/skills/lookBible.js';
import { makeHarness, J, type Harness } from './helpers.js';
import type { HfStatus, HfVideoSource } from '../src/media/higgsfieldCli.js';

class Recorder implements HfVideoSource {
  status: HfStatus = { state: 'ready', detail: 'stand-in', plan: 'basic', credits: 1000, checkedAt: 'now', installed: true };
  hosted() { return false; } readyToken() { return 'stand-in'; } async refresh() { return this.status; }
  async cost(sec: number) { return sec * 7; } cachedCost(sec: number) { return sec * 7; } async warmCosts() { /* fixed prices */ }
  async video(): Promise<{ url: string; jobId: string }> { throw new Error('no video is made in this test'); }
}

const base = { brief: 'Teach what a doji candle shows', platform: 'tiktok', preset: 'tiktok_vertical', deliverables: ['video', 'voiceover'], durationSec: 30 } as const;
const req = (o: Partial<CreativeRequest> = {}): CreativeRequest => creativeRequestSchema.parse({ ...base, ...o });
const beat = (t0: number, t1: number, voiceover: string, onScreen: string, visual = 'A single green and red candle on a dark desk'): Beat => ({ t0, t1, visual, voiceover, onScreen });

describe('video themes: schema', () => {
  it('has a complete definition for every theme id', () => {
    expect(VIDEO_THEMES.map((t) => t.id).sort()).toEqual([...THEME_IDS].sort());
    for (const t of VIDEO_THEMES) { expect(t.beats.length).toBeGreaterThanOrEqual(4); expect(t.craft.length).toBeGreaterThan(0); expect(t.look.length).toBeGreaterThan(20); expect(t.label).toBeTruthy(); }
  });
  it('accepts a theme, rejects an unknown one, and refuses a theme together with a UGC product video', () => {
    expect(creativeRequestSchema.safeParse({ ...base, theme: 'candlestick' }).success).toBe(true);
    expect(creativeRequestSchema.safeParse({ ...base, theme: 'nonsense' }).success).toBe(false);
    expect(creativeRequestSchema.safeParse({ ...base, theme: 'promo', ugc: { style: 'demo', presenter: 'hands', productAssetIds: ['m1'], productName: 'Mug' } }).success).toBe(false);
  });
  it('refuses a voice-over on a silent theme', () => {
    expect(creativeRequestSchema.safeParse({ ...base, theme: 'read_along' }).success).toBe(false);
    expect(creativeRequestSchema.safeParse({ ...base, theme: 'read_along', deliverables: ['video'] }).success).toBe(true);
  });
  it('leaves requests without a theme unchanged', () => {
    const r = req(); expect(r.theme).toBeUndefined(); expect(themeScriptRules(r)).toBe(''); expect(themeIdeationRules(r)).toBe(''); expect(themeMediaSuffix(r)).toBe(''); expect(themeRuleCheck([beat(0, 3, 'a', 'b')], 'c', r)).toEqual([]);
  });
});

describe('video themes: rules', () => {
  it('tell Mira to write every line and to follow the theme structure', () => {
    for (const t of VIDEO_THEMES) {
      const r = req({ theme: t.id, deliverables: t.sound === 'silent' ? ['video'] : ['video', 'voiceover'] }); const s = themeScriptRules(r);
      expect(s).toMatch(/Write every line in full/); expect(s).toContain(t.beats[0]); expect(s).toMatch(/ONE action/);
      expect(themeIdeationRules(r)).toContain(t.label);
    }
  });
  it('picks a script format and a steady camera for themes that need one', () => {
    expect(formatOf(req({ theme: 'promo' }), null)).toBe('ad'); expect(formatOf(req({ theme: 'candlestick' }), null)).toBe('demo');
    const brand = { name: 'B', products: [] } as never;
    expect(lookBible({ projectId: 'p1', brand, req: req({ theme: 'read_along', deliverables: ['video'] }), concept: null }).camera).toMatch(/Locked-off tripod/);
    expect(lookBible({ projectId: 'p1', brand, req: req(), concept: null }).camera).toMatch(/Handheld 35mm/);
    const l = lookBible({ projectId: 'p1', brand, req: req({ theme: 'explainer' }), concept: null });
    expect(lookShot(l).length).toBeLessThan(900); expect(lookShot(l)).toMatch(/filmed, not generated/);
  });
});

describe('video themes: checks', () => {
  const rd = req({ theme: 'read_along', deliverables: ['video'], durationSec: 20 });
  it('flags placeholders and a missing punchline', () => {
    const issues = themeRuleCheck([beat(0, 5, '', 'It started at 7am'), beat(5, 10, '', '[insert your joke here]'), beat(10, 15, '', 'Then it got worse'), beat(15, 20, '', '')], 'Caption TBD', rd);
    const areas = issues.map((i) => i.area);
    expect(areas).toContain('unfinished'); expect(areas).toContain('punchline');
  });
  it('holds a silent theme to read time and no spoken words', () => {
    const issues = themeRuleCheck([beat(0, 1, '', 'Nobody warned me about the third floor stairs again'), beat(1, 5, 'He said hello', 'Hello'), beat(5, 10, '', ''), beat(10, 15, '', 'So I moved')], 'x', rd);
    expect(issues.some((i) => i.area === 'read time' && i.severity === 'major')).toBe(true);
    expect(issues.some((i) => i.area === 'silent')).toBe(true);
    const ok = themeRuleCheck([beat(0, 3, '', 'The barista knew my order'), beat(3, 7, '', 'Every single morning'), beat(7, 11, '', ''), beat(11, 15, '', 'I never ordered it')], 'x', rd);
    expect(ok.filter((i) => i.severity === 'major' || i.severity === 'blocker')).toEqual([]);
  });
  it('blocks calls, predictions and income claims in a candlestick video, and needs the disclaimer and the risk', () => {
    const cs = req({ theme: 'candlestick' });
    const bad = themeRuleCheck([beat(0, 5, 'This candle means price will go up tomorrow', 'Buy now'), beat(5, 10, 'Guaranteed 80% win rate', 'x'), beat(10, 15, 'Learn it', 'x'), beat(15, 20, 'Go', 'Do it')], 'Easy money', cs);
    expect(bad.some((i) => i.severity === 'blocker' && i.area === 'financial claims')).toBe(true);
    expect(bad.some((i) => i.area === 'disclaimer')).toBe(true);
    const good = themeRuleCheck([beat(0, 5, 'What does this one candle show?', 'One candle'), beat(5, 12, 'The body is open to close, the wicks are the high and the low.', 'Body and wicks'), beat(12, 20, 'A doji has almost no body. It describes what already happened, and it fails often.', 'Doji'), beat(20, 30, 'Charts describe the past and trading carries risk. Educational, not financial advice.', 'Educational, not financial advice')], 'Reading candles. Educational, not financial advice. Trading carries risk of loss.', cs);
    expect(good.filter((i) => i.severity === 'blocker' || i.severity === 'major')).toEqual([]);
  });
});

describe('video themes: through the studio', () => {
  let h: Harness;
  beforeEach(async () => { h = await makeHarness(); h.f.intel.jobs.backoffBaseMs = 1; });
  afterEach(async () => { await h.cleanup(); });
  it('puts the theme rules in the scripting prompt and files concepts under the theme', async () => {
    const seen: string[] = []; const rec = new Recorder();
    const gen = h.f.intel.generator as unknown as { keyOf: (k: string) => string | null; hf: () => HfVideoSource }; const prev = gen.keyOf;
    gen.keyOf = (k) => (k === 'HIGGSFIELD_CLI' ? 'k' : prev(k)); gen.hf = () => rec;
    (h.f.intel.studio as unknown as { d: { hf: () => HfVideoSource } }).d.hf = () => rec; (h.f.intel.media as unknown as { ffmpeg: boolean }).ffmpeg = true;
    const b = h.f.brands.create({ name: 'Chart School', domain: 'chart.test', category: 'education', tone: 'plain', products: [] } as never);
    const sc = (tag: string) => J({ beats: [[0, 5, 'What does one candle show?', 'One candle'], [5, 12, 'Body is open to close; wicks are high and low.', 'Body and wicks'], [12, 20, 'A doji has almost no body, and it fails often.', 'Doji'], [20, 30, 'Charts describe the past; trading carries risk. Educational, not financial advice.', 'Educational, not financial advice']].map(([t0, t1, voiceover, on_screen]) => ({ t0, t1, visual: 'Close-up of one green candle graphic on a dark desk, slow push-in', voiceover, on_screen })), caption: `Reading candles (${tag}). Educational, not financial advice.`, hashtags: ['#charts'], cta: 'Save this' });
    const V = (t: string) => ({ title: t, angle: 'One candle, explained', hook: 'What does one candle show?', archetype: 'tutorial', changed: 'Opens on the candle', tone: 'plain', visual: 'one green candle on a dark desk', evidence: [] });
    h.script.on('refine', J({ core: 'Explain a doji', must_keep: ['doji'], versions: [V('A'), V('B'), V('C'), V('D'), V('E')] }))
      .persist('mira', (r) => { seen.push(r.messages[0].content); return sc('x'); })
      .on('compare', J({ ranking: ['A', 'B', 'C'], why: { A: 'Clear' } }), J({ ranking: ['A', 'C', 'B'], why: { A: 'Clear' } })).persist('ava', J({ verdict: 'approve', issues: [] }));
    const p0 = h.f.intel.studio.create(b.id, { ...base, deliverables: ['video'], brief: 'Explain what a doji candle shows and why it is not a signal.', theme: 'candlestick', mode: 'idea', shots: 'per_beat' } as never);
    await h.f.intel.jobs.drain(20_000);
    const p = h.f.intel.studio.get(b.id, p0.id);
    expect(p.request.theme).toBe('candlestick');
    expect(seen.some((s) => /THEME: CANDLESTICK CHARTS/.test(s) && /Write every line in full/.test(s))).toBe(true);
    expect(p.status).toBe('awaiting_approval');
  });
});
