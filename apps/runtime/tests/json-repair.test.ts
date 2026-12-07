import { describe, expect, it } from 'vitest';
import { parseJson } from '../src/intel/studio-craft.js';

describe('lenient model JSON', () => {
  it('drops placeholder ellipses copied from the schema', () => {
    expect(parseJson<{ hooks: string[] }>('{"concepts":[{"id":"S1","hooks":["a","b", ...]}, ...]}')).toEqual({ concepts: [{ id: 'S1', hooks: ['a', 'b'] }] });
    expect(parseJson<{ x: string[] }>('{"x":["a", …]}')).toEqual({ x: ['a'] });
  });
  it('keeps "..." inside strings', () => { expect(parseJson('{"t":"wait... ok"}')).toEqual({ t: 'wait... ok' }); });
  it('handles prose, fences, trailing commas, comments and a cut-off reply', () => {
    expect(parseJson('Sure! Here it is:\n```json\n{"a":1,}\n```')).toEqual({ a: 1 });
    expect(parseJson('{"a":1, // note\n"b":[1,2,]}')).toEqual({ a: 1, b: [1, 2] });
    expect(parseJson('{"beats":[{"t0":0,"voiceover":"Slow eve')).toEqual({ beats: [{ t0: 0, voiceover: 'Slow eve' }] });
  });
  it('fails with a readable error, never a raw SyntaxError', () => {
    expect(() => parseJson('no json here')).toThrow('The model replied in a format we could not read');
  });
});

import { draftFrom } from '../src/intel/studio-craft.js';
import { findClaims } from '../src/intel/claims.js';
describe('script clean-up and claims', () => {
  it('strips labels the model adds to fields', () => {
    const d = draftFrom({ beats: [{ t0: 0, t1: 5, voiceover: 'Narrator: "Slow down."', on_screen: 'On-screen text: 3 PM' }], caption: 'Caption: A calm break.', cta: 'CTA: Shop the tea', image_prompt: 'image_prompt: A can on a desk' });
    expect(d).toMatchObject({ caption: 'A calm break.', cta: 'Shop the tea', imagePrompt: 'A can on a desk', beats: [{ voiceover: 'Slow down.', onScreen: '3 PM' }] });
  });
  it('flags unsupported antioxidant and energy-boost claims', () => {
    const c = findClaims({ beats: [], caption: 'Packed with nourishing antioxidants. A real energy boost.' }, []);
    expect(c.filter((x) => !x.supported).length).toBe(2);
  });
});

describe('weak-model JSON patterns', () => {
  it('unescaped quotes inside a string (the reply in the bug report)', () => {
    expect(parseJson('{"beats":[{"voiceover":"Narrator: "Welcome to the 3 PM reset."","t0":0}]}')).toEqual({ beats: [{ voiceover: 'Narrator: "Welcome to the 3 PM reset."', t0: 0 }] });
    expect(parseJson('{"issues":[{"detail":"The line "packed with antioxidants" is unsupported","severity":"blocker"}]}')).toEqual({ issues: [{ detail: 'The line "packed with antioxidants" is unsupported', severity: 'blocker' }] });
  });
  it('raw line breaks and tabs inside strings', () => {
    expect(parseJson('{"caption":"Line one\nLine\ttwo"}')).toEqual({ caption: 'Line one\nLine\ttwo' });
  });
  it('curly quotes, single quotes with apostrophes, Python literals and unquoted keys', () => {
    expect(parseJson('{“a”: “b”}')).toEqual({ a: 'b' });
    expect(parseJson("{'verdict': 'approve', 'note': 'don't change it', ok: True, x: None}")).toEqual({ verdict: 'approve', note: "don't change it", ok: true, x: null });
  });
  it('never rewrites words or punctuation inside text', () => {
    expect(parseJson('{"detail":"None of these, note: True story, ]"}')).toEqual({ detail: 'None of these, note: True story, ]' });
    expect(parseJson('{"a":"x" ,}')).toEqual({ a: 'x' });
  });
  it('skips prose with braces before the real object', () => {
    expect(parseJson('Here is {the} plan you asked for:\n{"verdict":"approve","issues":[]}')).toEqual({ verdict: 'approve', issues: [] });
  });
});

import { listOf } from '../src/intel/studio-craft.js';
describe('lists in odd places', () => {
  it('finds the list under another key, at the root, nested, or as a single object', () => {
    expect(listOf({ ideas: [{ title: 'a' }] }, 'concepts')).toEqual([{ title: 'a' }]);
    expect(listOf([{ title: 'a' }], 'concepts')).toEqual([{ title: 'a' }]);
    expect(listOf({ result: { concepts: [{ title: 'a' }] } }, 'concepts')).toEqual([{ title: 'a' }]);
    expect(listOf({ title: 'a', hook: 'h' }, 'concepts', ['title', 'hook'])).toEqual([{ title: 'a', hook: 'h' }]);
    expect(listOf({ verdict: 'approve' }, 'issues', ['detail'])).toEqual([]);
  });
  it('reads a script nested under a wrapper key, with hashtags as one string', () => {
    const d = draftFrom({ script: { beats: [{ t0: 0, t1: 20, voiceover: 'Hi' }], caption: 'c' }, hashtags: '#a #b' });
    expect(d.beats).toHaveLength(1); expect(d.caption).toBe('c'); expect(d.hashtags).toEqual(['#a', '#b']);
  });
});
