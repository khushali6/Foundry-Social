/**
 * Renders real vertical videos with burned-in captions and measures where the text lands, so captions stay clear of
 * TikTok's / Reels' bottom overlay (description, music line, buttons): roughly the bottom 20% of the frame.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { assemble } from '../src/media/assembly.js';

const ok = (() => { try { return execFileSync('ffmpeg', ['-hide_banner', '-filters']).toString().includes('subtitles'); } catch { return false; } })();

/** Lowest row (0 = top) that has bright caption pixels in the middle of the clip. */
function lowestTextRow(file: string, w: number, h: number): number {
  const raw = execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-ss', '1', '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 64 << 20 });
  for (let y = h - 1; y >= 0; y--) { let n = 0; for (let x = 0; x < w; x++) if (raw[y * w + x] > 200) n++; if (n > 3) return y; }
  return -1;
}

describe.skipIf(!ok)('caption safe areas on real renders', () => {
  for (const [platform, ugc] of [['tiktok', false], ['instagram', false], ['youtube', false], ['linkedin', false], ['tiktok', true]] as const) {
    it(`keeps ${ugc ? 'UGC ' : ''}captions above the ${platform} overlay`, async () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cap-')); const W = 540, H = 960;
      const bg = path.join(dir, 'bg.png'); execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}`, '-frames:v', '1', bg]);
      const out = path.join(dir, 'v.mp4');
      const beats = [{ t0: 0, t1: 3, visual: 'x', voiceover: 'Mornings are busy so keep your routine short and calm', onScreen: '' }] as never;
      const r = await assemble({ scenes: [{ file: bg, kind: 'image' }], beats, width: W, height: H, durationSec: 3, captions: true, captionStyle: ugc ? 'ugc' : 'standard', platform, out });
      expect(r.notes.join(' ')).not.toMatch(/not burned/);
      const y = lowestTextRow(r.file, W, H);
      expect(y).toBeGreaterThan(H * 0.4); // the caption is drawn, in the lower part of the frame
      expect(y).toBeLessThan(H * 0.8); // and clear of the bottom 20% overlay
      fs.rmSync(dir, { recursive: true, force: true });
    }, 60_000);
  }
});
