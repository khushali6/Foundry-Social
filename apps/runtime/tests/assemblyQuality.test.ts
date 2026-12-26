import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { assemble, captionChunks, captionFont, drawtextCaptions, ffmpegFilters, measureLoudness, measureLufs, MAX_SILENT_TAIL, retime, useFfmpegFilters, wrapLine } from '../src/media/assembly.js';
import { captionPng, glyphsFor, loadFont, type TtFont } from '../src/media/captionImage.js';

/** The fixes from the first live video: no replayed footage, no long silent ending, captions without libass, measured loudness. */
const hasFfmpeg = (() => { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'asmq-'));
const ff = (args: string[]) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
/** Mean colour of one frame (r, g, b) at time t. */
const colourAt = (file: string, t: number) => { const b = execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', 'scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']); return [b[0], b[1], b[2]]; };

describe('assembly quality', () => {
  it('caption cues follow phrases: a short line stays whole, no lone last word, no cue ending on "for" or "a"', () => {
    const cues = (t: string, max = 6) => captionChunks(t.split(' '), max).map(([a, z]) => t.split(' ').slice(a, z).join(' '));
    expect(cues('A floral and crisp blend for a soothing night.')).toEqual(['A floral and crisp blend for a soothing night.']);
    expect(cues('Light and refreshing, a perfect evening sip.')).toEqual(['Light and refreshing, a perfect evening sip.']);
    const long = cues('As the sun sets over the city, unwind with a cold can of Jasmine Dusk and let the day go.');
    expect(long.length).toBeGreaterThan(1); for (const c of long) { expect(c.split(' ').length).toBeGreaterThan(1); expect(c).not.toMatch(/\b(for|a|the|with|and|of)$/i); }
    expect(long[0]).toMatch(/,$/); // breaks at the comma
  });

  it('a short voice-over without music ends the video soon after the last word; music may carry it longer', () => {
    const beats = [{ t0: 0, t1: 5, visual: '', voiceover: 'a', onScreen: '' }, { t0: 5, t1: 15, visual: '', voiceover: '', onScreen: '' }];
    expect(retime(beats, 15, 8.96).at(-1)!.t1).toBeCloseTo(8.96 + MAX_SILENT_TAIL, 1); // live test: was 12 s with 3 s of silence
    expect(retime(beats, 15, 8.96, false, true).at(-1)!.t1).toBeCloseTo(12, 1); // with music, 80 % of the length asked for
    expect(retime(beats, 15, 13).at(-1)!.t1).toBeCloseTo(13.5, 1); // a voice-over that nearly fills it is unchanged
  });

  it.skipIf(!hasFfmpeg)('a clip shorter than the beats it covers is slowed a little, then holds its last frame: it never jumps back to its start', async () => {
    const d = tmp(); const clip = path.join(d, 'clip.mp4');
    // 2 s of red, then 2 s of blue: if the clip looped, red would appear again at the end
    ff(['-f', 'lavfi', '-i', 'color=red:s=180x320:d=2:r=30', '-f', 'lavfi', '-i', 'color=blue:s=180x320:d=2:r=30', '-filter_complex', '[0:v][1:v]concat=n=2:v=1[v]', '-map', '[v]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', clip]);
    const beats = [{ t0: 0, t1: 3, visual: '', voiceover: '', onScreen: '' }, { t0: 3, t1: 7.5, visual: '', voiceover: '', onScreen: '' }];
    const out = path.join(d, 'out.mp4');
    const r = await assemble({ scenes: [{ file: clip, kind: 'video' }], sceneOfBeat: [0, 0], beats, width: 180, height: 320, durationSec: 7.5, captions: false, out } as never);
    expect(r.durationSec).toBeGreaterThan(7);
    const [rr, , bb] = colourAt(out, 7.2); expect(bb).toBeGreaterThan(150); expect(rr).toBeLessThan(80); // still blue at the end (held), not red again
    const [r2, , b2] = colourAt(out, 0.5); expect(r2).toBeGreaterThan(150); expect(b2).toBeLessThan(80);
    fs.rmSync(d, { recursive: true, force: true });
  });

  it.skipIf(!hasFfmpeg || !captionFont())('drawtext captions render each line in its time window (used when FFmpeg has no libass)', () => {
    const d = tmp(); const out = path.join(d, 'cap.mp4');
    const vf = drawtextCaptions([{ t0: 0, t1: 1, text: "Find your calm: it's here" }, { t0: 1, t1: 2, text: 'Stay calm and focused, every afternoon at work' }], 360, 640, false, captionFont()!, d);
    ff(['-f', 'lavfi', '-i', 'color=black:s=360x640:d=2:r=30', '-vf', vf, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', out]);
    const lit = (t: number) => { const b = execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-ss', String(t), '-i', out, '-frames:v', '1', '-vf', 'crop=360:200:0:380', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']); return b.reduce((n, v) => n + (v > 200 ? 1 : 0), 0); };
    expect(lit(0.5)).toBeGreaterThan(50); expect(lit(1.5)).toBeGreaterThan(50); // white text on the lower part of the frame
    expect(wrapLine('Stay calm and focused, every afternoon at work', 26)).toBe('Stay calm and focused,\nevery afternoon at work');
    fs.rmSync(d, { recursive: true, force: true });
  });

  it.skipIf(!hasFfmpeg)('a loud voice-over that peaks above 0 dBTP is brought under −1 dBTP at about −14 LUFS (live test: −13.0 LUFS, +0.23 dBTP)', async () => {
    const d = tmp(); const vo = path.join(d, 'vo.wav'); const img = path.join(d, 'p.png'); const out = path.join(d, 'out.mp4');
    ff(['-f', 'lavfi', '-i', 'anoisesrc=d=4:c=pink:a=0.9', '-af', 'volume=6dB', vo]); // hot, clipping-level input
    ff(['-f', 'lavfi', '-i', 'color=gray:s=180x320', '-frames:v', '1', img]);
    const r = await assemble({ scenes: [{ file: img, kind: 'image' }], beats: [{ t0: 0, t1: 4, visual: '', voiceover: 'one two three four', onScreen: '' }], width: 180, height: 320, durationSec: 4, voiceover: vo, captions: false, out } as never);
    const m = (await measureLoudness(out))!;
    expect(m.tp).toBeLessThanOrEqual(-0.9); expect(Math.abs(m.i + 14)).toBeLessThanOrEqual(1.2); expect(r.truePeakDb).toBeLessThanOrEqual(-0.9);
    fs.rmSync(d, { recursive: true, force: true });
  });

  it('caption characters the font lacks are drawn as look-alikes, never as a gap', () => {
    // A font with ASCII only, plus an empty glyph for U+2011 (the non-breaking hyphen that drew "flambé‑ing" as "flamb ing").
    const font = { glyphOf: (cp: number) => (cp < 128 ? cp : cp === 0x2011 ? 999 : 0) } as unknown as TtFont;
    const text = (t: string) => [...t].flatMap((ch) => glyphsFor(font, ch)).map((g) => String.fromCodePoint(g)).join('');
    expect(text('cold‑brew, 14‑hour')).toBe('cold-brew, 14-hour');
    expect(text('flambé… “tea”')).toBe('flambe... "tea"');
    expect(text('a\u00A0b ☕')).toBe('a b '); // no-break space → space; a symbol the font lacks → nothing, not a box
  });

  it.skipIf(!hasFfmpeg || !captionFont())('without subtitles or drawtext (Homebrew FFmpeg on a Mac), captions are drawn as images and still burned in', async () => {
    const font = loadFont(captionFont()!); expect(font).not.toBeNull();
    const cap = captionPng(font!, 'Find your calm\nCafé & tea', 40); expect(cap.png.subarray(1, 4).toString()).toBe('PNG'); expect(cap.width).toBeGreaterThan(150);
    const d = tmp(); const img = path.join(d, 'p.png'); const out = path.join(d, 'out.mp4');
    ff(['-f', 'lavfi', '-i', 'color=0x203040:s=360x640', '-frames:v', '1', img]);
    const real = await ffmpegFilters(); useFfmpegFilters(new Set([...real].filter((x) => x !== 'subtitles' && x !== 'drawtext')));
    try {
      const r = await assemble({ scenes: [{ file: img, kind: 'image' }], beats: [{ t0: 0, t1: 2, visual: '', voiceover: 'Find your calm', onScreen: '' }, { t0: 2, t1: 4, visual: '', voiceover: 'Stay calm and focused', onScreen: '' }], width: 360, height: 640, durationSec: 4, captions: true, out } as never);
      expect(r.notes.join(' ')).toMatch(/Captions burned in as images/);
      const lit = (t: number) => { const b = execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-ss', String(t), '-i', out, '-frames:v', '1', '-vf', 'crop=360:200:0:360', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']); let n = 0; for (const v of b) if (v > 200) n++; return n; };
      expect(lit(0.8)).toBeGreaterThan(200); expect(lit(3)).toBeGreaterThan(200); // white caption text where the captions sit
    } finally { useFfmpegFilters(real); fs.rmSync(d, { recursive: true, force: true }); }
  });

  it.skipIf(!hasFfmpeg)('loudness is measured on the final file and corrected to about −14 LUFS', async () => {
    const d = tmp(); const vo = path.join(d, 'vo.wav'); const img = path.join(d, 'p.png'); const out = path.join(d, 'out.mp4');
    ff(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', '-af', 'volume=-24dB', vo]);
    ff(['-f', 'lavfi', '-i', 'color=gray:s=180x320', '-frames:v', '1', img]);
    const r = await assemble({ scenes: [{ file: img, kind: 'image' }], beats: [{ t0: 0, t1: 3, visual: '', voiceover: 'one two three', onScreen: '' }], width: 180, height: 320, durationSec: 3, voiceover: vo, captions: false, out } as never);
    expect(r.loudnessLufs).not.toBeNull(); expect(Math.abs(r.loudnessLufs! + 14)).toBeLessThanOrEqual(1.2);
    expect(Math.abs((await measureLufs(out))! + 14)).toBeLessThanOrEqual(1.2);
    expect(r.notes.join(' ')).toMatch(/Loudness measured at -1[345]\.\d LUFS, peak -\d+\.\d dBTP/);
    fs.rmSync(d, { recursive: true, force: true });
  });
});
