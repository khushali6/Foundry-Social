import { describe, expect, it } from 'vitest';
import type { Beat, BrandDto, CreativeRequest } from '@ovelle/shared';
import { checkScript, hookCraftRules, scriptCraftRules, aiTells, hookMaxSec } from '../src/intel/skills/scriptCraft.js';
import { retentionReview, REVIEW_NOTE } from '../src/intel/skills/retention.js';
import { ageFor, lookBible, lookPrompt } from '../src/intel/skills/lookBible.js';

const req = (o: Partial<CreativeRequest> = {}): CreativeRequest => ({ brief: 'Show how our cold brew concentrate makes iced coffee in one minute', platform: 'tiktok', preset: 'tiktok_video', deliverables: ['video'], durationSec: 24, products: ['Cold brew concentrate'], ...o } as CreativeRequest);
const brand = { id: 'b1', name: 'Juniper', audience: 'busy commuters 25-34', products: ['Cold brew concentrate'], restrictions: null } as unknown as BrandDto;
const b = (t0: number, t1: number, voiceover: string, onScreen = '', visual = 'Hands pour cold brew over ice in a kitchen'): Beat => ({ t0, t1, voiceover, onScreen, visual });

// A script written to the craft rules: topic in the first line, on-screen hook, a turn in the middle, one action, no outro.
const good = [
  b(0, 3, 'Iced coffee in one minute.', 'Iced coffee, 1 minute'),
  b(3, 7, 'Pour two fingers of cold brew over ice.', 'Step 1'),
  b(7, 12, 'Top it with cold water, one to one.', 'Step 2'),
  b(12, 18, 'But skip the syrup, so it stays bold.', 'Skip the syrup'),
  b(18, 24, 'Try it tomorrow and save this for later.', 'Save this'),
];

describe('script craft checker (port of vargHQ check_script.py)', () => {
  it('passes a script written to the rules', () => {
    expect(checkScript({ durationSec: 24, beats: good, cta: 'Try it' }, req())).toEqual([]);
  });
  it('flags a warm-up opener, machine phrasing, a crammed beat, a missing visual, an outro and "and then" chains', () => {
    const bad = [
      b(0, 4, 'Hey guys, welcome back! Say goodbye to boring coffee.', ''),
      b(4, 6, 'This game-changer will seamlessly elevate your mornings and your afternoons too', '', ''),
      b(6, 18, 'And then you pour it. And then you stir it.', 'Pour, stir, sip, repeat, enjoy, done, again, more, yes'),
      b(18, 24, 'Thanks for watching!', ''),
    ];
    const issues = checkScript({ durationSec: 24, beats: bad }, req());
    const has = (area: string, rx: RegExp, sev?: string) => issues.some((i) => i.area === area && rx.test(i.detail) && (!sev || i.severity === sev));
    expect(has('hook', /hey guys/, 'major')).toBe(true);
    expect(has('hook', /ends at 4s/)).toBe(true); // TikTok social: hook by 3 s
    expect(has('voice', /machine-written/, 'major')).toBe(true); // in the hook and more than once → major
    expect(has('pace', /Beat 2: \d+ spoken words in 2\.0s/, 'major')).toBe(true);
    expect(has('visual', /Beat 2 has no visual/, 'major')).toBe(true);
    expect(has('shots', /Beat 3 is 12\.0s/)).toBe(true);
    expect(has('structure', /and then/)).toBe(true);
    expect(has('ending', /outro/)).toBe(true);
    expect(issues.every((i) => i.source === 'rule')).toBe(true);
  });
  it('catches the "it\'s not X, it\'s Y" template and gives demos and long YouTube videos 5 s for the hook', () => {
    expect(aiTells("It's not a coffee. It's a ritual.")).toContain("it's not X. it's Y");
    expect(aiTells('Pour it over ice.')).toEqual([]);
    expect(hookMaxSec(req())).toBe(3);
    expect(hookMaxSec(req({ platform: 'youtube', durationSec: 90 }))).toBe(5);
    expect(hookMaxSec(req(), 'tutorial')).toBe(5);
  });
  it('asks product videos for one action at the end', () => {
    const ugc = req({ ugc: { style: 'demo', presenter: 'hands', productAssetIds: ['m1'], productName: 'Cold brew concentrate' } } as Partial<CreativeRequest>);
    const noCta = good.map((x, i) => (i === good.length - 1 ? { ...x, voiceover: 'Bold and cold.', onScreen: 'Bold' } : x));
    expect(checkScript({ durationSec: 24, beats: noCta }, ugc).some((i) => i.area === 'ending')).toBe(true);
    expect(checkScript({ durationSec: 24, beats: noCta }, req()).some((i) => i.area === 'ending')).toBe(false); // organic posts may end without one
  });
  it('puts the craft rules into the hook and script prompts, with the word budget and a re-hook only for longer videos', () => {
    expect(hookCraftRules(req())).toMatch(/Vary the TYPE/);
    expect(scriptCraftRules(req())).toMatch(/Re-hook: around 10–17 s/);
    expect(scriptCraftRules(req({ durationSec: 15 }))).not.toMatch(/Re-hook/);
    expect(scriptCraftRules(req({ durationSec: null, deliverables: ['carousel'] }))).toMatch(/Slide 1 is the hook/);
    expect(scriptCraftRules(req())).toMatch(/not promises of reach/);
  });
});

describe('attention checklist', () => {
  it('passes a well-built script and never claims to predict views', () => {
    const r = retentionReview({ durationSec: 24, beats: good, caption: 'Cold brew, iced, in a minute.', cta: 'Try it' }, req(), { title: 'One-minute iced coffee', angle: 'speed', archetype: 'tutorial' });
    expect(r.note).toBe(REVIEW_NOTE); expect(r.note).toMatch(/not a prediction/);
    const failed = r.checks.filter((c) => c.status === 'fail').map((c) => c.key);
    expect(failed).toEqual([]);
    expect(r.passed).toBe(r.total);
    expect(r.checks.every((c) => c.source.length > 0)).toBe(true);
  });
  it('names what is missing, with a fix, and skips the re-hook for short videos', () => {
    const weak = [b(0, 5, 'Hey guys, so today', ''), b(5, 12, 'We made something nice for everyone and it is honestly a really lovely thing that we think you will like a lot', ''), b(12, 15, 'Thanks for watching!', '')];
    const r = retentionReview({ durationSec: 15, beats: weak, caption: 'New.' }, req({ durationSec: 15 }), null);
    const st = Object.fromEntries(r.checks.map((c) => [c.key, c.status]));
    expect(st).toMatchObject({ hook_time: 'fail', muted: 'fail', topic: 'fail', no_warmup: 'fail', ending: 'fail', human_voice: 'fail', share_reason: 'fail', rehook: 'na' });
    expect(r.checks.filter((c) => c.status === 'fail').every((c) => !!c.fix)).toBe(true);
    expect(r.total).toBe(r.checks.filter((c) => c.status !== 'na').length);
  });
});

describe('look bible', () => {
  it('a role the idea depends on decides the outfit; otherwise the outfit is the project\'s own', () => {
    const chef = lookBible({ projectId: 'cp_1', brand, req: req(), concept: { title: 'Chef\'s Sparkling Brew', visual: 'A cooking-show parody', tone: 'deadpan' } });
    expect(chef.person).toContain("a chef's white double-breasted jacket");
    const byScript = lookBible({ projectId: 'cp_1', brand, req: req(), concept: { title: 'Case closed' }, scriptText: 'A detective holds the can up to the light' });
    expect(byScript.person).toContain("a detective's trench coat");
    const plain = lookBible({ projectId: 'cp_1', brand, req: req(), concept: { title: 'The 3PM Wall', visual: 'A tired worker at a desk' } });
    expect(plain.person).not.toMatch(/chef|robe|trench|lab coat/);
  });
  it('is the same for every shot of one project and differs between projects', () => {
    const a1 = lookBible({ projectId: 'cp_1', brand, req: req(), concept: null }); const a2 = lookBible({ projectId: 'cp_1', brand, req: req(), concept: null });
    expect(a1).toEqual(a2);
    const looks = new Set(['cp_1', 'cp_2', 'cp_3', 'cp_4', 'cp_5', 'cp_6'].map((id) => { const l = lookBible({ projectId: id, brand, req: req(), concept: null }); return `${l.light}|${l.person}`; }));
    expect(looks.size).toBeGreaterThan(1);
  });
  it('takes the light from the concept, the age from the audience, and keeps the person and hands consistent', () => {
    // a light the script's own shots name is used when the concept names none; the concept still wins over the script
    expect(lookBible({ projectId: 'cp_9', brand, req: req(), concept: { visual: 'a bathroom', tone: 'calm' }, scriptText: 'Phone alarm on the shelf, soft morning light' }).light).toMatch(/early-morning/);
    expect(lookBible({ projectId: 'cp_9', brand, req: req(), concept: { visual: 'a rainy commute', tone: 'calm' }, scriptText: 'soft morning light' }).light).toMatch(/overcast/);
    const l = lookBible({ projectId: 'cp_9', brand, req: req(), concept: { visual: 'A rainy commute, coffee at the bus stop', tone: 'calm' } });
    expect(l.light).toBe('soft overcast daylight');
    expect(l.person).toMatch(/same person in every shot: a (woman|man) with .*, in their (early|mid|late) 20s|in their early 30s/);
    expect(l.person).toMatch(/exactly two arms and two hands/);
    const p = lookPrompt(l, 'video'); expect(p).toMatch(/35mm/); expect(p).toMatch(/filmed, not generated/);
    expect(lookPrompt(l, 'image')).toMatch(/A photograph on a 35mm-equivalent lens/);
    const hands = lookBible({ projectId: 'cp_9', brand, req: req({ ugc: { style: 'demo', presenter: 'hands', productAssetIds: ['m1'], productName: 'Cold brew' } } as Partial<CreativeRequest>), concept: null });
    expect(hands.person).toMatch(/The same pair of hands in every shot/); expect(hands.camera).toMatch(/phone/); expect(hands.locks).toMatch(/label text is spelled exactly/);
    expect(ageFor('women 35-44')).toBe('in their late 30s'); expect(ageFor('new parents')).toBe('in their 30s'); expect(ageFor('everyone')).toBeNull();
  });
});
