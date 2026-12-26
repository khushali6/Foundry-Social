import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import type { Beat } from '@ovelle/shared';
import { shotGroups } from '../src/intel/studio.js';
import { captionsFromWords, syncToWords, assemble } from '../src/media/assembly.js';
import { MEDIA_ADAPTERS, MEDIA_ENDPOINTS, wordsFromAlignment, ELEVENLABS_VOICES } from '../src/media/generation.js';
import { startServer, json } from './fakeProvider.js';

const hasFfmpeg = (() => { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const beat = (t0: number, t1: number, voiceover: string, onScreen = ''): Beat => ({ t0, t1, visual: `shot ${t0}`, voiceover, onScreen });

describe('one shot per beat', () => {
  it('gives every beat its own shot within the provider limits, joining the shortest beats past 8', () => {
    expect(shotGroups([beat(0, 2, ''), beat(2, 5, ''), beat(5, 9, ''), beat(9, 12, ''), beat(12, 15, '')], 4, 15)).toEqual([{ beats: [0], sec: 4 }, { beats: [1], sec: 4 }, { beats: [2], sec: 4 }, { beats: [3], sec: 4 }, { beats: [4], sec: 4 }]);
    expect(shotGroups([beat(0, 20, '')], 4, 15)).toEqual([{ beats: [0], sec: 15 }]);
    const ten = Array.from({ length: 10 }, (_, i) => beat(i * 3, i * 3 + (i === 4 || i === 5 ? 1 : 3), ''));
    const g = shotGroups(ten, 4, 15);
    expect(g).toHaveLength(8); expect(g.flatMap((x) => x.beats)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(g.filter((x) => x.beats.length > 1).map((x) => x.beats)).toEqual([[3, 4, 5]]); // the two 1-second beats first, then their shortest neighbour
  });
});

describe('word timings', () => {
  const alignment = (text: string, perChar = 0.05) => ({ characters: [...text], character_start_times_seconds: [...text].map((_, i) => i * perChar), character_end_times_seconds: [...text].map((_, i) => (i + 1) * perChar) });
  it('turns ElevenLabs character alignment into words', () => {
    expect(wordsFromAlignment(alignment('Hi there you'))).toEqual([{ w: 'Hi', t0: 0, t1: 0.1 }, { w: 'there', t0: 0.15, t1: 0.4 }, { w: 'you', t0: 0.45, t1: 0.6 }]);
    expect(wordsFromAlignment(null)).toEqual([]);
  });
  it('starts each spoken beat at its first word and fills silent beats in proportion', () => {
    const beats = [beat(0, 3, 'one two three'), beat(3, 5, ''), beat(5, 10, 'four five')];
    const words = [{ w: 'one', t0: 0.1, t1: 0.4 }, { w: 'two', t0: 0.5, t1: 0.8 }, { w: 'three', t0: 0.9, t1: 1.2 }, { w: 'four', t0: 6.0, t1: 6.4 }, { w: 'five', t0: 6.5, t1: 7 }];
    const t = syncToWords(beats, words, 1, 9)!;
    expect(t[0].t0).toBe(0); expect(t[2].t0).toBeCloseTo(5.92, 2); expect(t[2].t1).toBe(9);
    expect(t[1].t0).toBeGreaterThan(t[0].t0); expect(t[1].t1).toBe(t[2].t0);
    // the voice-over sped up 10 %: every word comes earlier
    expect(syncToWords(beats, words, 1.1, 9)![2].t0).toBeCloseTo(6 / 1.1 - 0.08, 2);
    // words that do not line up with the script → null (the estimate is used instead)
    expect(syncToWords(beats, words.slice(1), 1, 9)).toBeNull();
    const caps = captionsFromWords(beats, t, words, 1, 2);
    expect(caps.map((c) => c.text)).toEqual(['one two three', 'four five']); // a short line stays whole: no lone "three"
    expect(caps[0].t0).toBeCloseTo(0.1, 2); expect(caps[0].t1).toBeGreaterThan(0.9); expect(caps[0].t1).toBeLessThanOrEqual(t[0].t1); expect(caps[1].t0).toBe(6);
  });
});

describe('ElevenLabs voice-over with timestamps', () => {
  it('asks for word timings and the chosen voice, returns audio plus words', async () => {
    const audio = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(200)]);
    const srv = await startServer((r, res) => json(res, 200, { audio_base64: audio.toString('base64'), alignment: { characters: [...'Hi you'], character_start_times_seconds: [0, 0.1, 0.2, 0.3, 0.4, 0.5], character_end_times_seconds: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6] } }));
    const prev = MEDIA_ENDPOINTS.elevenlabs; MEDIA_ENDPOINTS.elevenlabs = srv.url;
    try {
      const a = MEDIA_ADAPTERS.find((x) => x.id === 'elevenlabs-tts')!;
      const out = await a.generate({ kind: 'audio', prompt: '', text: 'Hi you', voice: ELEVENLABS_VOICES[3].id }, 'k');
      expect(srv.requests[0].url).toBe(`/text-to-speech/${ELEVENLABS_VOICES[3].id}/with-timestamps?output_format=mp3_44100_128`);
      expect(out.bytes.equals(audio)).toBe(true); expect(out.meta).toMatchObject({ voice: ELEVENLABS_VOICES[3].id, words: [{ w: 'Hi' }, { w: 'you' }] });
      // an OpenAI voice name is not an ElevenLabs id: the default voice is used
      await a.generate({ kind: 'audio', prompt: '', text: 'Hi you', voice: 'coral' }, 'k');
      expect(srv.requests[1].url).toContain(`/text-to-speech/${ELEVENLABS_VOICES[0].id}/`);
    } finally { MEDIA_ENDPOINTS.elevenlabs = prev; await srv.close(); }
  });
});

describe.skipIf(!hasFfmpeg)('assembly with real word timings', () => {
  it('cuts on the words, gives each beat its own clip, and normalises loudness', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asm-'));
    const clip = (c: string, f: string) => { execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${c}:s=360x640:d=4`, '-r', '30', path.join(dir, f)]); return path.join(dir, f); };
    const a = clip('red', 'a.mp4'), b = clip('blue', 'b.mp4');
    const vo = path.join(dir, 'vo.mp3'); execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=5', '-ac', '1', vo]);
    const beats = [beat(0, 3, 'one two three'), beat(3, 6, 'four five six')];
    const words = [{ w: 'one', t0: 0.1, t1: 0.5 }, { w: 'two', t0: 0.6, t1: 1 }, { w: 'three', t0: 1.1, t1: 1.6 }, { w: 'four', t0: 2.5, t1: 3 }, { w: 'five', t0: 3.1, t1: 3.6 }, { w: 'six', t0: 3.7, t1: 4.5 }];
    const res = await assemble({ scenes: [{ file: a, kind: 'video' }, { file: b, kind: 'video' }], beats, width: 360, height: 640, durationSec: 6, voiceover: vo, words, sceneOfBeat: [0, 1], out: path.join(dir, 'out.mp4') });
    expect(res.notes).toEqual(expect.arrayContaining(['Cuts and captions follow the real word timings of the voice-over'])); expect(res.notes.join(' ')).toMatch(/Loudness measured at -1[345]\.\d LUFS/);
    expect(res.timing[1].t0).toBeCloseTo(2.42, 1); // the second beat starts at its first word, not at the scripted 3 s
    expect(res.captions[1]).toMatchObject({ text: 'four five six' });
    expect(res.durationSec).toBeGreaterThan(4.5);
    fs.rmSync(dir, { recursive: true, force: true });
  }, 60_000);
});
