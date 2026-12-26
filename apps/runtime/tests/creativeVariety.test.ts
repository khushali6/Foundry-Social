import { describe, expect, it } from 'vitest';
import type { BrandDto, CreativeRequest } from '@ovelle/shared';
import { alignAttributes, attributeInFacts, consistencyCheck } from '../src/intel/skills/consistency.js';
import { aiTells, dropGreeting } from '../src/intel/skills/scriptCraft.js';
import { DEVICES, freshDevices, recentDevices } from '../src/intel/skills/creativeDevices.js';
import { deviceRules, ruleCheck, scoreConcepts, surpriseOf, type CraftCtx } from '../src/intel/studio-craft.js';

/** Scripts stay true to the brief, and ideas are different, funny or surprising, never the same kind of video again. */
const brand = { id: 'b1', name: 'Lumen & Leaf', category: 'sparkling cold-brew tea', products: ['Jasmine Dusk', 'Yuzu Morning', 'Smoked Oolong'], positioning: 'Zero-sugar sparkling cold-brew tea in cans', tone: 'calm, warm', restrictions: '', audience: 'office workers', values: '', description: '' } as unknown as BrandDto;
const req = { brief: 'Sparkling cold-brew tea in cans (Lumen & Leaf) as a zero-sugar afternoon pick-me-up for office workers', platform: 'tiktok', preset: 'tiktok_vertical', deliverables: ['video', 'voiceover'], durationSec: 15 } as unknown as CreativeRequest;
const beat = (t0: number, t1: number, visual: string, voiceover: string, onScreen = '') => ({ t0, t1, visual, voiceover, onScreen });

describe('scripts stay true to the brief', () => {
  it('the second live script is sent back: low-sugar for a zero-sugar drink, sunset for an afternoon brief, steam on a cold tea', () => {
    const live = { caption: 'Enjoy a calming, low-sugar evening with Lumen & Leaf. 🍵☕✨', hashtags: ['#tea'], beats: [
      beat(0, 3, 'Close-up of someone holding a Lumen & Leaf can as the sun sets outside the window', 'As the sun sets, unwind with Lumen & Leaf.'),
      beat(3, 7, 'Close-up of pouring Jasmine Dusk into a glass in a cozy evening living room, steam rising', 'A floral and crisp blend for a soothing night.'),
      beat(7, 11, 'Close-up of pouring Yuzu Morning into a clear glass in the kitchen', 'Light and refreshing, a perfect evening sip.'),
      beat(11, 15, 'Close-up of pouring Smoked Oolong into a teacup in a dimly lit dining room', 'Evening offers a quiet, smoky escape.')] };
    const issues = consistencyCheck(live, req, brand, []);
    expect(issues.map((i) => i.area).sort()).toEqual(['brief', 'claims', 'product']);
    expect(issues.find((i) => i.area === 'claims')!.detail).toMatch(/“low sugar”.*“zero sugar”/);
    expect(issues.find((i) => i.area === 'brief')!.detail).toMatch(/about the afternoon.*evening\/night|about the afternoon.*evening/);
    expect(issues.find((i) => i.area === 'product')!.detail).toMatch(/steam/); expect(issues.find((i) => i.area === 'product')!.detail).toMatch(/teacup/);
    // the critique loop sees them as major issues, so the script is rewritten
    expect(ruleCheck({ durationSec: 15, ...live }, req, brand, []).issues.filter((i) => ['brief', 'product'].includes(i.area) && i.severity === 'major')).toHaveLength(2);
  });
  it('a script true to the brief passes, and a flavour called "Morning" is not a time of day', () => {
    const ok = { caption: 'Zero sugar, all fizz. Your 3pm just got interesting.', hashtags: ['#AfternoonSlump'], beats: [
      beat(0, 4, 'An office at 3pm, a laptop with 47 unread emails', 'It is 3pm. Your brain has left the building.'),
      beat(4, 8, 'A hand cracks open a cold can of Yuzu Morning, condensation on the can', 'Crack open a Yuzu Morning.'),
      beat(8, 15, 'She pours it over ice in a tall glass and the fizz rises', 'Zero sugar, cold brewed, and the afternoon is back on.')] };
    expect(consistencyCheck(ok, req, brand, [])).toEqual([]);
  });
  it('the facts\' wording is put back where the script contradicts it, and nothing else changes', () => {
    expect(alignAttributes('A crisp, low-sugar sparkle. Less sugar, more calm.', req, brand, [])).toEqual({ text: 'A crisp, zero sugar sparkle. Zero sugar, more calm.', changed: ['“low sugar” → “zero sugar”'] });
    expect(alignAttributes('Zero sugar, cold brewed.', req, brand, []).changed).toEqual([]);
    const noFacts = { ...req, brief: 'A video about tea' } as CreativeRequest; const plain = { ...brand, positioning: 'Tea' } as BrandDto;
    expect(alignAttributes('Low sugar tea.', noFacts, plain, []).changed).toEqual([]); // no facts to align with: left for the critic
  });
  it('the critic calling a stated attribute "invented" is recognised as a false alarm; a real invention is not', () => {
    expect(attributeInFacts('The script claims the drink is “zero‑sugar” (caption: “zero‑sugar pause”), but the provided evidence never states that Smoked Oolong is zero‑sugar.', req, brand, [])).toBe('zero sugar');
    expect(attributeInFacts('The script says it is vegan, which the evidence never states.', req, brand, [])).toBeNull();
    expect(attributeInFacts('The zero sugar line is clunky.', req, brand, [])).toBeNull(); // not a claim complaint
  });
  it('stock "stay to the end" lines are flagged like other AI tells', () => {
    expect(aiTells("By the end you'll find a calmer sip.")).toContain("by the end you'll");
    expect(aiTells('The fizz wins.')).toEqual([]);
  });
  it('a greeting is cut from the opening line when what follows still says something', () => {
    expect(dropGreeting('Welcome back, today we’re flambé‑ing… a tea?')).toBe('Today we’re flambé‑ing… a tea?');
    expect(dropGreeting('Hey guys! This can is lying to you.')).toBe('This can is lying to you.');
    expect(dropGreeting('Welcome back!')).toBe('Welcome back!'); // nothing left: left for the writer
    expect(dropGreeting('Welcomed by the fizz, the chef bows.')).toBe('Welcomed by the fizz, the chef bows.');
  });
  it('a claim that is nowhere in the brief, the brand or the research is flagged', () => {
    const s = { caption: 'Caffeine-free calm.', beats: [beat(0, 15, 'A glass over ice', 'Caffeine free and calm, all afternoon.')] };
    expect(consistencyCheck(s, req, brand, [])[0]).toMatchObject({ area: 'claims', severity: 'major', detail: expect.stringMatching(/“caffeine free”, which is not in the brief/) });
    expect(consistencyCheck(s, req, brand, ['Lumen & Leaf teas are caffeine-free'])).toEqual([]); // research that states it
  });
});

const ctx = (past: CraftCtx['past'] = []) => ({ brand, req, pack: { evidence: [], text: '', gaps: [], brandAssets: [] }, past, refs: [], blocks: { feedback: '', history: '', voice: '', references: '' },
  scoreHistory: () => ({ value: 0.5, why: '' }), scoreFeedback: () => ({ value: 0.6, why: '' }), copyCheck: () => null, voiceFit: () => ({ value: 0.5, why: '' }), competitors: [], addendum: () => '' }) as unknown as CraftCtx;

describe('ideas are different, funny or surprising', () => {
  it('offers the devices this brand has not used lately first, always with funny and twist ones near the top', () => {
    const recent = ['twist_ending', 'deadpan', 'misdirection', 'escalation'];
    const fresh = freshDevices(recent, 6);
    expect(fresh.slice(0, 4).map((d) => d.id)).not.toEqual(expect.arrayContaining(['twist_ending'])); // used recently: later
    expect(fresh.filter((d) => d.funny).length).toBeGreaterThanOrEqual(2); expect(fresh.filter((d) => d.twist).length).toBeGreaterThanOrEqual(2);
    expect(recentDevices([{ device: 'deadpan' }, { device: 'deadpan' }, { device: 'pov' }, { device: null }])).toEqual(['deadpan', 'pov']);
    const rules = deviceRules(ctx([{ title: 'x', hook: 'y', archetype: 'humor_skit', fp: [], device: 'deadpan' }]));
    expect(rules).toMatch(/at least two concepts are genuinely funny and at least two have a twist/); expect(rules).toMatch(/recently used: deadpan/);
    for (const d of DEVICES) expect(rules).toContain(d.id);
  });
  it('a plain mood montage scores low on surprise; a fresh device with a twist scores high', () => {
    const mood = surpriseOf({ device: null, twist: '', text: 'Golden hour calm: unwind with a can at sunset', visual: 'slow pans' }, []);
    const twist = surpriseOf({ device: 'misdirection', twist: 'The nature documentary about a rare creature turns out to be about an office worker at 3pm', text: 'x', visual: 'y' }, ['deadpan']);
    const stale = surpriseOf({ device: 'deadpan', twist: 'The intern is actually the CEO all along, revealed at the end', text: 'x', visual: 'y' }, ['deadpan']);
    expect(surpriseOf({ device: null, twist: '', text: 'The Calming Routine: in the chaos, peace is just a sip away', visual: 'Savor the peace, embrace tranquility' }, []).value).toBeLessThan(0.2); // third live script
    expect(mood.value).toBeLessThan(0.2); expect(twist.value).toBe(1); expect(stale.value).toBeLessThan(twist.value);
  });
  it('a set keeps at most two ideas per device, and a mood piece ranks below an idea with a turn', () => {
    const ARCH: Record<string, string> = { 'Nature documentary office': 'humor_skit', 'Fridge heist thriller': 'storytelling', 'Weather report for your brain': 'trend_riff' };
    const idea = (title: string, device: string, twist = '', angle = 'A specific situation at the office') => ({ title, angle, hook: `${title} hook`, archetype: ARCH[title] ?? 'humor_skit', device, twist, tone: 'playful', visual: 'office' });
    const out = scoreConcepts(ctx(), [
      idea('Nature documentary office', 'misdirection', 'The rare creature is a worker finding the last can in the fridge'),
      idea('Fridge heist thriller', 'misdirection', 'The thief is the manager, caught mid sip at the end'),
      idea('Weather report for your brain', 'misdirection', 'The forecast clears the moment the can opens'),
      { ...idea('Golden hour calm', '', '', 'Unwind and enjoy the moment with a can at sunset'), archetype: 'day_in_the_life' }]);
    expect(out[2]).toMatchObject({ status: 'rejected', reason: expect.stringMatching(/Already 2 “Genre misdirection” ideas/) });
    const total = (t: string) => out.find((c) => c.title === t)!.score.total;
    expect(total('Golden hour calm')).toBeLessThan(total('Nature documentary office'));
    expect(out[0].score.lines.find((l) => l.key === 'surprise')!.value).toBeGreaterThan(0.8);
  });
});
