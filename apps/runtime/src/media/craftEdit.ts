import { execFile } from 'node:child_process';
import { FFMPEG } from './renderGate.js';

/**
 * Editing craft for short video: what separates an edit that holds attention from a slideshow. Pure planning functions (tested
 * without FFmpeg) plus two small FFmpeg helpers:
 *  - cut plan: long shots are split into sub-shots of ~1–2 s, alternating a 12 % punch-in, so the picture changes as often as in
 *    the videos that work (target from the brand's reference videos when there are enough);
 *  - music onsets: the beats of the music bed, so cuts land on them;
 *  - a soft whoosh, synthesised (no sample files, no rights questions), laid under real scene changes.
 */

export interface CraftOptions { cutEvery: number; punchIn: boolean; whoosh: boolean; beatSync: boolean }
export const DEFAULT_CUT_SEC = 1.6;
/** Do not split a shot into pieces shorter than this. */
export const MIN_SUBSHOT = 0.7;
export const PUNCH_ZOOM = 1.12;

/** Sub-shots of one scene: [start, end) offsets inside the scene and whether it is punched in. Shots shorter than 1.4× the target stay whole. */
export function subShots(duration: number, cutEvery: number, startPunched = false): { t0: number; t1: number; zoom: number }[] {
  if (!(duration > 0)) return [];
  const target = Math.max(MIN_SUBSHOT, cutEvery);
  if (duration < target * 1.4) return [{ t0: 0, t1: +duration.toFixed(3), zoom: startPunched ? PUNCH_ZOOM : 1 }];
  const n = Math.max(2, Math.round(duration / target)); const len = duration / n;
  return Array.from({ length: n }, (_, j) => ({ t0: +(j * len).toFixed(3), t1: +(j === n - 1 ? duration : (j + 1) * len).toFixed(3), zoom: (j % 2 === 1) !== startPunched ? PUNCH_ZOOM : 1 }));
}

/**
 * Onsets in a mono energy envelope (one value per hop): frames where the rise in energy is well above the typical rise and that are
 * local peaks, at least `minGap` seconds apart.
 */
export function onsetsFromEnvelope(env: number[], hopSec: number, minGap = 0.25): number[] {
  if (env.length < 8) return [];
  const flux = env.map((e, k) => (k ? Math.max(0, e - env[k - 1]) : 0));
  const mean = flux.reduce((a, b) => a + b, 0) / flux.length; const sd = Math.sqrt(flux.reduce((a, b) => a + (b - mean) ** 2, 0) / flux.length) || 1e-9;
  const thr = mean + 1.2 * sd; const out: number[] = [];
  for (let k = 1; k < flux.length - 1; k++) {
    if (flux[k] < thr || flux[k] < flux[k - 1] || flux[k] < flux[k + 1]) continue;
    const t = +(k * hopSec).toFixed(3); if (!out.length || t - out[out.length - 1] >= minGap) out.push(t);
  }
  return out;
}

/** Move each scene boundary to the nearest music onset within `tol` seconds, keeping every scene at least `minLen` long. */
export function snapToOnsets(timing: { t0: number; t1: number }[], onsets: number[], tol = 0.2, minLen = 0.4): { timing: { t0: number; t1: number }[]; moved: number } {
  if (!onsets.length || timing.length < 2) return { timing, moved: 0 };
  const out = timing.map((t) => ({ ...t })); let moved = 0;
  for (let k = 1; k < out.length; k++) {
    const b = out[k].t0; let best: number | null = null;
    for (const o of onsets) { if (Math.abs(o - b) <= tol && (best === null || Math.abs(o - b) < Math.abs(best - b))) best = o; if (o > b + tol) break; }
    if (best === null || best === b) continue;
    if (best - out[k - 1].t0 < minLen || out[k].t1 - best < minLen) continue;
    out[k - 1].t1 = +best.toFixed(2); out[k].t0 = +best.toFixed(2); moved++;
  }
  return { timing: out, moved };
}

/** Energy envelope of an audio file (mono, 11025 Hz, 512-sample hops ≈ 46 ms), read through FFmpeg. */
export function musicOnsets(file: string, maxSec: number, signal?: AbortSignal): Promise<number[]> {
  const rate = 11025, hop = 512;
  return new Promise((resolve) => {
    execFile(FFMPEG[0], [...FFMPEG.slice(1), '-hide_banner', '-loglevel', 'error', '-t', String(Math.min(180, Math.max(1, maxSec))), '-i', file, '-ac', '1', '-ar', String(rate), '-f', 's16le', '-'], { encoding: 'buffer', maxBuffer: 64 << 20, timeout: 60_000, signal }, (e, out) => {
      if (e || !out?.length) return resolve([]);
      const buf = out as Buffer; const n = Math.floor(buf.length / 2); const env: number[] = [];
      for (let s = 0; s + hop <= n; s += hop) { let acc = 0; for (let j = 0; j < hop; j++) { const v = buf.readInt16LE((s + j) * 2) / 32768; acc += v * v; } env.push(Math.sqrt(acc / hop)); }
      resolve(onsetsFromEnvelope(env, hop / rate));
    });
  });
}

/** FFmpeg lavfi source of a short, soft whoosh (pink noise swept through a band-pass, faded in and out). */
export const WHOOSH_SRC = 'anoisesrc=d=0.4:c=pink:a=0.6:r=44100,highpass=f=500,lowpass=f=5000,afade=t=in:d=0.18,afade=t=out:st=0.2:d=0.2,volume=0.55';

/**
 * Audio graph that lays one whoosh just before each scene change under an existing mix labelled `[a0]`, giving `[a]`.
 * `whooshInput` is the index of the whoosh input in the FFmpeg command.
 */
export function whooshGraph(times: number[], whooshInput: number): string {
  const t = times.filter((x) => x > 0.3).slice(0, 24); if (!t.length) return '[a0]anull[a]';
  const splits = t.map((_, k) => `[w${k}]`).join('');
  const delays = t.map((x, k) => { const ms = Math.max(0, Math.round((x - 0.2) * 1000)); return `[w${k}]adelay=${ms}|${ms}[d${k}]`; }).join(';');
  return `[${whooshInput}:a]aresample=44100,asplit=${t.length}${splits};${delays};[a0]${t.map((_, k) => `[d${k}]`).join('')}amix=inputs=${t.length + 1}:duration=first:normalize=0[a]`;
}
