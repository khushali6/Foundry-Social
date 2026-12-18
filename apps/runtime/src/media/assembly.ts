import { FFMPEG, withRender } from './renderGate.js';
import { captionMarginV } from '../services/care.js';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Beat } from '@ovelle/shared';
import { OvelleError } from '../errors.js';
import { probe } from './generation.js';

/**
 * Video assembly with FFmpeg (local, free): one clip or still per scene, each trimmed or looped to its scene length; scenes re-timed
 * to the real voice-over; captions burned in; an optional music bed ducked under the voice; the result fitted to the exact placement
 * and, on request, resized to extra placements. Stills get a slow push-in so a slideshow does not look frozen.
 */
const run = (args: string[], cwd: string, signal?: AbortSignal) => withRender(() => new Promise<void>((resolve, reject) => execFile(FFMPEG[0], [...FFMPEG.slice(1), '-hide_banner', '-loglevel', 'error', '-y', ...args], { cwd, signal, timeout: 600_000, maxBuffer: 8 << 20 }, (e, _o, err) => (e ? reject(new OvelleError('server', `FFmpeg failed: ${String(err || e.message).slice(0, 400)}`)) : resolve()))));
let filters: Set<string> | null = null;
export function ffmpegFilters(): Promise<Set<string>> {
  if (filters) return Promise.resolve(filters);
  return new Promise((resolve) => execFile('ffmpeg', ['-hide_banner', '-filters'], { timeout: 20_000 }, (e, out) => { filters = new Set(e ? [] : out.split('\n').map((l) => l.trim().split(/\s+/)[1]).filter(Boolean)); resolve(filters); }));
}

export interface SceneInput { file: string; kind: 'video' | 'image' }
export interface Caption { t0: number; t1: number; text: string }
export interface AssemblyInput { scenes: SceneInput[]; beats: Beat[]; width: number; height: number; durationSec: number; voiceover?: string | null; music?: string | null; captions?: boolean;
  /** Time of every spoken word in the voice-over (ElevenLabs): cuts and captions follow the words instead of an estimate. */ words?: { w: string; t0: number; t1: number }[];
  /** Which scene plays under each beat (one shot per beat). -1 or missing = the round-robin default. */ sceneOfBeat?: number[];
  /** ugc: shorter caption chunks, larger type, placed higher (clear of the platform's own buttons and description). */ captionStyle?: 'standard' | 'ugc'; /** Where it will be posted: sets how far captions sit above the platform's own overlay. */ platform?: string; out: string; signal?: AbortSignal }
export interface AssemblyResult { file: string; durationSec: number; width: number; height: number; timing: { t0: number; t1: number }[]; captions: Caption[]; notes: string[] }

/** Scene boundaries scaled so the video ends just after the voice-over (within −20 % / +15 % of the requested length, or longer when `fit`). */
export function retime(beats: Beat[], requested: number, voDur: number | null, fit = false): { t0: number; t1: number }[] {
  const end = beats.at(-1)?.t1 || requested; const lo = Math.max(requested * 0.8, (voDur ?? 0) + 0.5);
  const target = voDur ? (fit ? lo : Math.min(requested * 1.15, lo)) : requested;
  const k = target / end; return beats.map((b) => ({ t0: +(b.t0 * k).toFixed(2), t1: +(b.t1 * k).toFixed(2) }));
}
/**
 * How to fit a voice-over that is longer than the video may run: speed it up slightly (≤ 12 %, still natural), and if it is still
 * too long, let the video run longer. Speech is never cut off.
 */
export function fitVoice(requested: number, voDur: number | null): { tempo: number; voDur: number | null; extended: boolean } {
  if (!voDur) return { tempo: 1, voDur, extended: false };
  const room = requested * 1.15 - 0.5; if (voDur <= room) return { tempo: 1, voDur, extended: false };
  const tempo = +Math.min(1.12, voDur / room).toFixed(3); const eff = voDur / tempo;
  return { tempo, voDur: eff, extended: eff > room + 0.01 };
}
const wordCount = (s: string) => (s || '').trim().split(/\s+/).filter(Boolean).length;
/**
 * Beat boundaries from the real voice-over: each spoken beat starts just before its first word; beats without speech share the gap
 * around them in their scripted proportion. Returns null when the words do not line up with the script (then the estimate is used).
 */
export function syncToWords(beats: Beat[], words: { t0: number; t1: number }[], tempo: number, total: number): { t0: number; t1: number }[] | null {
  const counts = beats.map((b) => wordCount(b.voiceover)); const sum = counts.reduce((a, b) => a + b, 0);
  if (!sum || words.length !== sum || beats.length < 1) return null;
  const starts: (number | null)[] = []; let idx = 0;
  beats.forEach((_, k) => { starts.push(k === 0 ? 0 : counts[k] ? Math.max(0, words[idx].t0 / tempo - 0.08) : null); idx += counts[k]; });
  // fill beats without speech by interpolating between known starts, weighted by their scripted length
  const bounds = [...starts, total];
  for (let k = 1; k < beats.length; k++) {
    if (bounds[k] !== null) continue;
    let j = k; while (bounds[j] === null) j++;
    const a = bounds[k - 1]!, b = bounds[j]!; const lens = beats.slice(k - 1, j).map((x) => Math.max(0.1, x.t1 - x.t0)); const tot = lens.reduce((x, y) => x + y, 0);
    let acc = a; for (let m = k; m < j; m++) { acc += ((b - a) * lens[m - k]) / tot; bounds[m] = acc; }
  }
  const out: { t0: number; t1: number }[] = []; let prev = 0;
  for (let k = 0; k < beats.length; k++) {
    const t0 = k === 0 ? 0 : Math.max(prev + 0.4, bounds[k]!); const t1 = k === beats.length - 1 ? Math.max(t0 + 0.4, total) : Math.max(t0 + 0.4, bounds[k + 1]!);
    out.push({ t0: +t0.toFixed(2), t1: +t1.toFixed(2) }); prev = t0;
  }
  for (let k = 0; k < out.length - 1; k++) out[k].t1 = out[k + 1].t0;
  return out;
}
/** Captions on the real word times: each beat's spoken words in chunks, shown from the first word of a chunk to the next chunk. */
export function captionsFromWords(beats: Beat[], timing: { t0: number; t1: number }[], words: { w: string; t0: number; t1: number }[], tempo: number, chunk = 6): Caption[] {
  const out: Caption[] = []; let idx = 0;
  beats.forEach((b, k) => {
    const n = wordCount(b.voiceover); const mine = words.slice(idx, idx + n); idx += n;
    const { t0: b0, t1: b1 } = timing[k]; const text = (b.onScreen || '').trim();
    if (text) { out.push({ t0: b0, t1: b1, text }); return; }
    if (!mine.length) return;
    const tokens = b.voiceover.trim().split(/\s+/).filter(Boolean);
    for (let j = 0; j < mine.length; j += chunk) {
      const s0 = Math.max(b0, mine[j].t0 / tempo); const next = mine[j + chunk]; const e = next ? next.t0 / tempo : Math.min(b1, mine[Math.min(mine.length, j + chunk) - 1].t1 / tempo + 0.3);
      out.push({ t0: +s0.toFixed(2), t1: +Math.max(s0 + 0.3, e).toFixed(2), text: tokens.slice(j, j + chunk).join(' ') });
    }
  });
  return out;
}
/** Captions: the on-screen text of a scene, or its voice-over in chunks of ≤ 6 words spread over the scene. */
export function captionsFor(beats: Beat[], timing: { t0: number; t1: number }[], chunk = 6): Caption[] {
  const out: Caption[] = [];
  beats.forEach((b, i) => {
    const { t0, t1 } = timing[i]; const text = (b.onScreen || '').trim();
    if (text) { out.push({ t0, t1, text }); return; }
    const words = (b.voiceover || '').trim().split(/\s+/).filter(Boolean); if (!words.length) return;
    const chunks: string[] = []; for (let k = 0; k < words.length; k += chunk) chunks.push(words.slice(k, k + chunk).join(' '));
    const d = (t1 - t0) / chunks.length; chunks.forEach((c, j) => out.push({ t0: +(t0 + j * d).toFixed(2), t1: +(t0 + (j + 1) * d).toFixed(2), text: c }));
  });
  return out;
}
const srtTime = (t: number) => { const ms = Math.round(t * 1000); const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), s = Math.floor((ms % 60000) / 1000); return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`; };
export const toSrt = (caps: Caption[]) => caps.map((c, i) => `${i + 1}\n${srtTime(c.t0)} --> ${srtTime(c.t1)}\n${c.text.replace(/[{}\\]/g, '')}\n`).join('\n');

export async function assemble(i: AssemblyInput): Promise<AssemblyResult> {
  if (!i.scenes.length) throw new OvelleError('missing_input', 'No clips or stills to assemble');
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ovelle-asm-')); const notes: string[] = [];
  const W = i.width, H = i.height; const cover = `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}`;
  try {
    const voDur = i.voiceover ? (await probe(i.voiceover)).durationSec ?? null : null;
    const beats = i.beats.length ? i.beats : [{ t0: 0, t1: i.durationSec, visual: '', voiceover: '', onScreen: '' }];
    const fit = fitVoice(i.durationSec, voDur);
    const estimated = retime(beats, i.durationSec, fit.voDur, fit.extended);
    const synced = voDur && i.words?.length ? syncToWords(beats, i.words, fit.tempo, estimated.at(-1)!.t1) : null;
    const timing = synced ?? estimated;
    if (synced) notes.push('Cuts and captions follow the real word timings of the voice-over');
    else if (voDur) notes.push(`Scenes re-timed to the ${voDur.toFixed(1)}s voice-over`);
    if (fit.tempo > 1) notes.push(`Voice-over sped up ${Math.round((fit.tempo - 1) * 100)}% to fit`);
    if (fit.extended) notes.push(`The voice-over is long, so the video runs ${timing.at(-1)!.t1.toFixed(1)}s instead of ${i.durationSec}s rather than cutting the speech off — shorten the script for an exact length`);
    const at = fit.tempo > 1 ? `,atempo=${fit.tempo}` : '';
    // 1. One normalised segment per scene (scenes reuse clips round-robin when there are fewer clips than scenes).
    const list: string[] = []; const used = new Map<number, number>(); const clipLen = new Map<number, number>();
    for (const [k, t] of timing.entries()) {
      const mapped = i.sceneOfBeat?.[k]; const si = mapped !== undefined && mapped >= 0 && mapped < i.scenes.length ? mapped : k % i.scenes.length;
      const sc = i.scenes[si]; const d = Math.max(0.5, t.t1 - t.t0); const seg = `seg-${k}.mp4`;
      if (sc.kind === 'video' && i.sceneOfBeat) {
        // One shot per beat: a clip that covers two beats plays on from where it stopped, and a clip a little shorter than its beat is
        // slowed (up to 25 %) instead of jumping back to its first frame.
        if (!clipLen.has(si)) clipLen.set(si, (await probe(sc.file)).durationSec ?? d);
        const len = clipLen.get(si)!; const from = used.get(si) ?? 0; const left = Math.max(0.1, len - from);
        const slow = d > left && d / left <= 1.25 ? d / left : 1;
        used.set(si, from + d / slow);
        await run([...(from > 0 && from < len - 0.2 ? ['-ss', from.toFixed(2)] : []), '-stream_loop', '-1', '-i', sc.file, '-t', d.toFixed(2), '-vf', `${slow > 1 ? `setpts=${slow.toFixed(3)}*PTS,` : ''}${cover},fps=30,format=yuv420p`, '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', seg], work, i.signal);
      } else if (sc.kind === 'video') await run(['-stream_loop', '-1', '-i', sc.file, '-t', d.toFixed(2), '-vf', `${cover},fps=30,format=yuv420p`, '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', seg], work, i.signal);
      else { const frames = Math.round(d * 30); await run(['-loop', '1', '-i', sc.file, '-t', d.toFixed(2), '-vf', `${cover},zoompan=z='min(zoom+${(0.08 / frames).toFixed(5)},1.08)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${W}x${H}:fps=30,format=yuv420p`, '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', seg], work, i.signal); }
      list.push(`file '${seg}'`);
    }
    fs.writeFileSync(path.join(work, 'list.txt'), list.join('\n'));
    await run(['-f', 'concat', '-safe', '0', '-i', 'list.txt', '-c', 'copy', 'video.mp4'], work, i.signal);
    const total = timing.at(-1)!.t1;
    // 2. Captions (burned in) when libass is available.
    let vf = 'null'; let caps: Caption[] = [];
    if (i.captions !== false) {
      const ugc = i.captionStyle === 'ugc'; caps = synced && i.words ? captionsFromWords(beats, timing, i.words, fit.tempo, ugc ? 4 : 6) : captionsFor(beats, timing, ugc ? 4 : 6);
      const f = await ffmpegFilters();
      if (caps.length && f.has('subtitles')) { fs.writeFileSync(path.join(work, 'captions.srt'), toSrt(caps)); /* libass scales styles to a 288-px-high canvas */ vf = `subtitles=captions.srt:force_style='FontName=DejaVu Sans,Fontsize=${ugc ? (W < H ? 14 : 16) : W < H ? 11 : 14},Bold=1,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BackColour=&H64000000,BorderStyle=1,Outline=${ugc ? 2 : 1.5},Shadow=${ugc ? 1 : 0},Alignment=2,MarginL=${ugc ? 28 : 20},MarginR=${ugc ? 28 : 20},MarginV=${captionMarginV(i.platform, ugc, W < H)}'`; }
      else if (caps.length) { notes.push('Captions not burned in: this FFmpeg build has no subtitles filter (libass). The caption file is kept.'); fs.writeFileSync(`${i.out.replace(/\.mp4$/, '')}.srt`, toSrt(caps)); }
    }
    // 3. Audio: voice-over, music ducked under it, or silence.
    const args = ['-i', 'video.mp4']; let amap: string[] = []; let fc = '';
    if (i.voiceover && i.music) { args.push('-i', i.voiceover, '-stream_loop', '-1', '-i', i.music); fc = `[1:a]aresample=44100${at},apad,asplit=2[vo][sc];[2:a]aresample=44100,volume=0.25[mu];[mu][sc]sidechaincompress=threshold=0.04:ratio=10:attack=15:release=350[duck];[duck][vo]amix=inputs=2:duration=first:dropout_transition=0,volume=1.6[a]`; amap = ['-map', '[a]']; notes.push('Music ducked under the voice-over'); }
    else if (i.voiceover) { args.push('-i', i.voiceover); fc = `[1:a]aresample=44100${at},apad[a]`; amap = ['-map', '[a]']; }
    else if (i.music) { args.push('-stream_loop', '-1', '-i', i.music); fc = `[1:a]aresample=44100,volume=0.8,afade=t=out:st=${Math.max(0, total - 1).toFixed(2)}:d=1[a]`; amap = ['-map', '[a]']; }
    // Loudness: normalised to −14 LUFS, the level TikTok, Reels and YouTube play at, so the video is neither quiet nor clipped.
    if (fc && (await ffmpegFilters()).has('loudnorm')) { fc = fc.replace(/\[a\]$/, ',loudnorm=I=-14:TP=-1.5:LRA=11,aresample=44100[a]'); notes.push('Loudness normalised to −14 LUFS (the level the platforms play at)'); }
    const vfFull = vf === 'null' ? '[0:v]null[v]' : `[0:v]${vf}[v]`;
    await run([...args, '-filter_complex', fc ? `${vfFull};${fc}` : vfFull, '-map', '[v]', ...amap, '-t', total.toFixed(2), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', ...(amap.length ? ['-c:a', 'aac', '-b:a', '160k'] : []), '-movflags', '+faststart', 'final.mp4'], work, i.signal);
    fs.mkdirSync(path.dirname(i.out), { recursive: true }); fs.copyFileSync(path.join(work, 'final.mp4'), i.out);
    const p = await probe(i.out);
    return { file: i.out, durationSec: p.durationSec ?? total, width: p.width ?? W, height: p.height ?? H, timing, captions: caps, notes };
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
}

/** Resize a finished video or image to another placement (scale to cover, centre crop). */
/**
 * Resize to an exact placement. `cover` crops to fill; `contain` keeps the whole picture and fills the rest with a blurred copy of it
 * (used for product photos, where cropping would cut off part of the product).
 */
export async function resizeTo(input: string, output: string, width: number, height: number, signal?: AbortSignal, fit: 'cover' | 'contain' = 'cover') {
  const dir = path.dirname(output); fs.mkdirSync(dir, { recursive: true });
  const cover = `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height}`;
  const vf = fit === 'contain' ? `split[a][b];[a]${cover},boxblur=24:2,eq=brightness=-0.04[bg];[b]scale=${width}:${height}:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2` : cover;
  await run(['-i', input, '-vf', vf, ...(output.endsWith('.mp4') ? ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'copy', '-movflags', '+faststart'] : ['-frames:v', '1']), output], dir, signal);
  return probe(output);
}
/** A JPEG frame from a video (for vision QA). */
export async function frameOf(video: string, atSec: number, out: string, signal?: AbortSignal) {
  await run(['-ss', atSec.toFixed(2), '-i', video, '-frames:v', '1', '-vf', 'scale=768:-2', out], path.dirname(out), signal);
  return out;
}
