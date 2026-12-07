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
