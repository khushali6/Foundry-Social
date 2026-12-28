import { FFMPEG, withRender } from './renderGate.js';
import { captionMarginV } from '../services/care.js';
import { loadFont, captionPng } from './captionImage.js';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Beat } from '@ovelle/shared';
import { OvelleError } from '../errors.js';
import { probe } from './generation.js';
import { subShots, musicOnsets, snapToOnsets, whooshGraph, WHOOSH_SRC, type CraftOptions } from './craftEdit.js';

/**
 * Video assembly with FFmpeg (local, free): one clip or still per scene, each trimmed or looped to its scene length; scenes re-timed
 * to the real voice-over; captions burned in; an optional music bed ducked under the voice; the result fitted to the exact placement
 * and, on request, resized to extra placements. Stills get a slow push-in so a slideshow does not look frozen.
 */
const run = (args: string[], cwd: string, signal?: AbortSignal) => withRender(() => new Promise<void>((resolve, reject) => execFile(FFMPEG[0], [...FFMPEG.slice(1), '-hide_banner', '-loglevel', 'error', '-y', ...args], { cwd, signal, timeout: 600_000, maxBuffer: 8 << 20 }, (e, _o, err) => (e ? reject(new OvelleError('server', `FFmpeg failed: ${String(err || e.message).slice(0, 400)}`)) : resolve()))));
let filters: Set<string> | null = null;
/** Tests: pretend FFmpeg has only these filters (null = ask FFmpeg again). */
export function useFfmpegFilters(f: Set<string> | null): void { filters = f; }
export function ffmpegFilters(): Promise<Set<string>> {
  if (filters) return Promise.resolve(filters);
  return new Promise((resolve) => execFile('ffmpeg', ['-hide_banner', '-filters'], { timeout: 20_000 }, (e, out) => { filters = new Set(e ? [] : out.split('\n').map((l) => l.trim().split(/\s+/)[1]).filter(Boolean)); resolve(filters); }));
}

export const TARGET_LUFS = -14;
/** Integrated loudness (LUFS) of a file, measured with loudnorm's analysis pass; null when it cannot be read. */
/** Integrated loudness (LUFS) and true peak (dBTP) of a file, from FFmpeg's loudnorm analysis; null if it cannot be read. */
export function measureLoudness(file: string, signal?: AbortSignal): Promise<{ i: number; tp: number } | null> {
  return new Promise((resolve) => {
    execFile('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json', '-f', 'null', '-'], { timeout: 120_000, signal, maxBuffer: 8 << 20 }, (_e, _out, err) => {
      const t = String(err ?? ''); const a = t.lastIndexOf('{'); if (a < 0) return resolve(null);
      try { const j = JSON.parse(t.slice(a, t.indexOf('}', a) + 1)); const v = Number(j.input_i), tp = Number(j.input_tp); resolve(Number.isFinite(v) ? { i: v, tp: Number.isFinite(tp) ? tp : 0 } : null); } catch { resolve(null); }
    });
  });
}
export async function measureLufs(file: string, signal?: AbortSignal): Promise<number | null> { return (await measureLoudness(file, signal))?.i ?? null; }
/** The highest true peak allowed in the final file (platforms recommend −1 dBTP; above 0 it clips on playback). */
export const MAX_TRUE_PEAK = -1;
const FONT_CANDIDATES = ['/System/Library/Fonts/Supplemental/Arial Bold.ttf', '/Library/Fonts/Arial Bold.ttf', '/System/Library/Fonts/Supplemental/Verdana Bold.ttf', '/System/Library/Fonts/Supplemental/Tahoma Bold.ttf', '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf', '/usr/share/fonts/liberation-sans/LiberationSans-Bold.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/TTF/DejaVuSans-Bold.ttf', '/System/Library/Fonts/Supplemental/Arial Bold.ttf', '/Library/Fonts/Arial Bold.ttf', '/System/Library/Fonts/Helvetica.ttc', '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf', 'C:\\Windows\\Fonts\\arialbd.ttf'];
let fontFound: string | null | undefined;
/** A bold sans font file drawtext can use (OVELLE_CAPTION_FONT, else a common system font); null when none is found. */
export function captionFont(): string | null {
  if (process.env.OVELLE_CAPTION_FONT) return fs.existsSync(process.env.OVELLE_CAPTION_FONT) ? process.env.OVELLE_CAPTION_FONT : null;
  if (fontFound === undefined) fontFound = FONT_CANDIDATES.find((f) => { try { return fs.statSync(f).isFile(); } catch { return false; } }) ?? null;
  return fontFound;
}
/** A drawtext filter chain showing each caption in its time window, white bold text on a dark box near the bottom. Text goes through files, so no escaping problems. */
export function drawtextCaptions(caps: Caption[], W: number, H: number, ugc: boolean, font: string, work: string): string {
  const size = Math.round((W < H ? W : H) * (ugc ? 0.062 : 0.05)); const esc = (p: string) => p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
  return caps.map((c, k) => {
    const file = path.join(work, `cap-${k}.txt`); fs.writeFileSync(file, wrapLine(c.text.replace(/[{}\\]/g, ''), W < H ? 26 : 40));
    return `drawtext=fontfile='${esc(font)}':textfile='${esc(file)}':fontsize=${size}:fontcolor=white:line_spacing=${Math.round(size * 0.25)}:box=1:boxcolor=black@0.45:boxborderw=${Math.round(size * 0.35)}:x=(w-text_w)/2:y=h*0.72-text_h/2:enable='between(t,${c.t0.toFixed(2)},${c.t1.toFixed(2)})'`;
  }).join(',');
}
/** Wrap a caption to at most `max` characters a line (two lines at most; the rest joins the second). */
export function wrapLine(t: string, max: number): string {
  const words = t.trim().split(/\s+/); const lines: string[] = [''];
  for (const w of words) { const cur = lines[lines.length - 1]; if (cur && (cur + ' ' + w).length > max && lines.length < 2) lines.push(w); else lines[lines.length - 1] = cur ? `${cur} ${w}` : w; }
  return lines.join('\n');
}

export interface SceneInput { file: string; kind: 'video' | 'image' }
/** The most a clip is slowed to cover the beats it plays under (more looks like slow motion). */
export const MAX_SLOW = 1.5;
export interface Caption { t0: number; t1: number; text: string }
export interface AssemblyInput { scenes: SceneInput[]; beats: Beat[]; width: number; height: number; durationSec: number; voiceover?: string | null; music?: string | null; captions?: boolean;
  /** Time of every spoken word in the voice-over (ElevenLabs): cuts and captions follow the words instead of an estimate. */ words?: { w: string; t0: number; t1: number }[];
  /** Which scene plays under each beat (one shot per beat). -1 or missing = the round-robin default. */ sceneOfBeat?: number[];
  /** ugc: shorter caption chunks, larger type, placed higher (clear of the platform's own buttons and description). */ captionStyle?: 'standard' | 'ugc' | 'punchy';
  /** Editing craft: cut long shots into 1–2 s sub-shots with punch-ins, cut on the music's beats, a soft whoosh under scene changes. */ craft?: CraftOptions | null; /** The owner's own footage with its own sound: keep the beat times exactly as given (each beat is one take), no re-timing or speed-up. */ keepTiming?: boolean; /** Where it will be posted: sets how far captions sit above the platform's own overlay. */ platform?: string; out: string; signal?: AbortSignal }
export interface AssemblyResult { file: string; durationSec: number; width: number; height: number; timing: { t0: number; t1: number }[]; captions: Caption[]; notes: string[]; /** Integrated loudness of the final file, measured. */ loudnessLufs?: number | null; truePeakDb?: number | null }

/** Scene boundaries scaled so the video ends just after the voice-over (within −20 % / +15 % of the requested length, or longer when `fit`). */
/** Seconds the picture may run on after the last spoken word when there is no music to carry it. */
export const MAX_SILENT_TAIL = 1.5;
export function retime(beats: Beat[], requested: number, voDur: number | null, fit = false, music = false): { t0: number; t1: number }[] {
  const end = beats.at(-1)?.t1 || requested;
  // Without music, a short voice-over ends the video soon after the last word (live test: 3 s of silence closed a 12 s video).
  const floor = music || !voDur ? requested * 0.8 : Math.min(requested * 0.8, voDur + MAX_SILENT_TAIL);
  const lo = Math.max(floor, (voDur ?? 0) + 0.5);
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
const WEAK_END = new Set(['a', 'an', 'the', 'and', 'or', 'but', 'for', 'of', 'to', 'with', 'in', 'on', 'at', 'by', 'your', 'my', 'our', 'their', 'its', 'is', 'are', 'that', 'this']);
/**
 * Split a spoken line into caption cues as [start, end) word ranges. A line that fits two caption lines stays whole; a longer one is
 * split into balanced cues at punctuation where possible, never ending a cue on "for", "a", "the"… and never leaving one word alone
 * (live test: "A floral and crisp blend for" / "a soothing night." and "Light and refreshing, a perfect evening" / "sip.").
 */
export function captionChunks(tokens: string[], max = 6): [number, number][] {
  const n = tokens.length; if (!n) return [];
  if (n <= max + 3 && tokens.join(' ').length <= 48) return [[0, n]];
  const k = Math.ceil(n / (max + 1)); const cuts: number[] = [];
  for (let i = 1; i < k; i++) {
    const target = Math.round((n * i) / k); let best = target; let bestScore = -Infinity;
    for (let p = Math.max((cuts.at(-1) ?? 0) + 2, target - 2); p <= Math.min(n - 2, target + 2); p++) {
      const last = tokens[p - 1]; const score = (/[,.;:!?—]$/.test(last) ? 3 : 0) - (WEAK_END.has(last.toLowerCase().replace(/[^a-z']/g, '')) ? 4 : 0) - Math.abs(p - target);
      if (score > bestScore) { bestScore = score; best = p; }
    }
    cuts.push(best);
  }
  const edges = [0, ...cuts, n]; return edges.slice(0, -1).map((a, i) => [a, edges[i + 1]] as [number, number]);
}
export function captionsFromWords(beats: Beat[], timing: { t0: number; t1: number }[], words: { w: string; t0: number; t1: number }[], tempo: number, chunk = 6): Caption[] {
  const out: Caption[] = []; let idx = 0;
  beats.forEach((b, k) => {
    const n = wordCount(b.voiceover); const mine = words.slice(idx, idx + n); idx += n;
    const { t0: b0, t1: b1 } = timing[k]; const text = (b.onScreen || '').trim();
    if (text) { out.push({ t0: b0, t1: b1, text }); return; }
    if (!mine.length) return;
    const tokens = b.voiceover.trim().split(/\s+/).filter(Boolean);
    for (const [j, z] of captionChunks(tokens.slice(0, mine.length), chunk)) {
      const s0 = Math.max(b0, mine[j].t0 / tempo); const next = mine[z]; const e = next ? next.t0 / tempo : Math.min(b1, mine[z - 1].t1 / tempo + 0.3);
      out.push({ t0: +s0.toFixed(2), t1: +Math.max(s0 + 0.3, e).toFixed(2), text: tokens.slice(j, z === mine.length ? tokens.length : z).join(' ') });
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
    const chunks = captionChunks(words, chunk).map(([a, z]) => words.slice(a, z).join(' '));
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
    const fit = i.keepTiming ? { tempo: 1, voDur, extended: false } : fitVoice(i.durationSec, voDur);
    const estimated = retime(beats, i.durationSec, fit.voDur, fit.extended, !!i.music);
    const synced = voDur && i.words?.length ? syncToWords(beats, i.words, fit.tempo, estimated.at(-1)!.t1) : null;
    let timing = i.keepTiming ? beats.map((b) => ({ t0: b.t0, t1: b.t1 })) : synced ?? estimated;
    if (i.craft?.beatSync && i.music) {
      const onsets = await musicOnsets(i.music, timing.at(-1)!.t1 + 1, i.signal);
      const snap = snapToOnsets(timing, onsets, synced ? 0.12 : 0.2); timing = snap.timing;
      if (snap.moved) notes.push(`${snap.moved} cut${snap.moved === 1 ? '' : 's'} moved onto the beat of the music`);
    }
    if (i.keepTiming) notes.push('Edited from your own footage, with its own sound');
    else if (synced) notes.push('Cuts and captions follow the real word timings of the voice-over');
    else if (voDur) notes.push(`Scenes re-timed to the ${voDur.toFixed(1)}s voice-over`);
    if (fit.tempo > 1) notes.push(`Voice-over sped up ${Math.round((fit.tempo - 1) * 100)}% to fit`);
    if (!i.keepTiming && voDur && !i.music && !fit.extended && estimated.at(-1)!.t1 < i.durationSec * 0.8 - 0.01) notes.push(`The voice-over is ${voDur.toFixed(1)}s, so the video ends ${MAX_SILENT_TAIL}s after the last word (${estimated.at(-1)!.t1.toFixed(1)}s instead of ${i.durationSec}s) rather than running on in silence. Write a longer script, or add music, for the full length`);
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
        // It never loops back to its start (live test: the person walked to the door a second time after drinking): all the beats a
        // clip covers share one gentle slow-down (≤ 1.5×), and if that is still not enough the last frame is held.
        if (!clipLen.has(si)) clipLen.set(si, (await probe(sc.file)).durationSec ?? d);
        const len = clipLen.get(si)!; const from = used.get(si) ?? 0;
        const groupDur = timing.reduce((a, tt, kk) => a + ((i.sceneOfBeat?.[kk] ?? kk % i.scenes.length) === si ? Math.max(0.5, tt.t1 - tt.t0) : 0), 0);
        const slow = Math.min(MAX_SLOW, Math.max(1, groupDur / Math.max(0.1, len)));
        const srcUse = d / slow; used.set(si, from + srcUse);
        const start = Math.min(from, Math.max(0, len - 0.1));
        await run([...(start > 0 ? ['-ss', start.toFixed(3)] : []), '-i', sc.file, '-t', d.toFixed(2), '-vf', `${slow > 1.001 ? `setpts=${slow.toFixed(3)}*PTS,` : ''}${cover},fps=30,tpad=stop_mode=clone:stop_duration=${(d + 1).toFixed(2)},format=yuv420p`, '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', seg], work, i.signal);
      } else if (sc.kind === 'video') await run(['-stream_loop', '-1', '-i', sc.file, '-t', d.toFixed(2), '-vf', `${cover},fps=30,format=yuv420p`, '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', seg], work, i.signal);
      else { const frames = Math.round(d * 30); await run(['-loop', '1', '-i', sc.file, '-t', d.toFixed(2), '-vf', `${cover},zoompan=z='min(zoom+${(0.08 / frames).toFixed(5)},1.08)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${W}x${H}:fps=30,format=yuv420p`, '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', seg], work, i.signal); }
      if (i.craft?.punchIn) {
        // Punch-in cuts: a long shot becomes 1–2 s pieces that alternate between the full frame and a 12 % crop, so the picture keeps changing.
        const parts = subShots(d, i.craft.cutEvery, k % 2 === 1);
        if (parts.length > 1 || parts[0]?.zoom !== 1) {
          for (const [j, sh] of parts.entries()) {
            const sub = `seg-${k}-${j}.mp4`; const z = sh.zoom;
            await run(['-ss', sh.t0.toFixed(3), '-i', seg, '-t', (sh.t1 - sh.t0).toFixed(3), '-vf', `${z !== 1 ? `crop=iw/${z}:ih/${z},` : ''}scale=${W}:${H},setsar=1,fps=30,format=yuv420p`, '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', sub], work, i.signal);
            list.push(`file '${sub}'`);
          }
          continue;
        }
      }
      list.push(`file '${seg}'`);
    }
    const subCount = list.length; if (i.craft?.punchIn && subCount > timing.length) notes.push(`${subCount} shots in ${timing.length} scenes: long shots cut into ${i.craft.cutEvery.toFixed(1)} s pieces with punch-ins`);
    fs.writeFileSync(path.join(work, 'list.txt'), list.join('\n'));
    await run(['-f', 'concat', '-safe', '0', '-i', 'list.txt', '-c', 'copy', 'video.mp4'], work, i.signal);
    const total = timing.at(-1)!.t1;
    // 2. Captions (burned in) when libass is available.
    let vf = 'null'; let caps: Caption[] = []; let overlays: { file: string; t0: number; t1: number }[] = [];
    if (i.captions !== false) {
      const punchy = i.captionStyle === 'punchy'; const ugc = i.captionStyle === 'ugc' || punchy; const chunk = punchy ? 3 : ugc ? 4 : 6; caps = synced && i.words ? captionsFromWords(beats, timing, i.words, fit.tempo, chunk) : captionsFor(beats, timing, chunk);
      const f = await ffmpegFilters();
      if (caps.length && f.has('subtitles')) { fs.writeFileSync(path.join(work, 'captions.srt'), toSrt(caps)); /* libass scales styles to a 288-px-high canvas */ vf = `subtitles=captions.srt:force_style='FontName=DejaVu Sans,Fontsize=${ugc ? (W < H ? 14 : 16) : W < H ? 11 : 14},Bold=1,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BackColour=&H64000000,BorderStyle=1,Outline=${punchy ? 3 : ugc ? 2 : 1.5},Shadow=${ugc ? 1 : 0},Alignment=2,MarginL=${ugc ? 28 : 20},MarginR=${ugc ? 28 : 20},MarginV=${captionMarginV(i.platform, ugc, W < H)}'`; }
      else if (caps.length && f.has('drawtext') && captionFont()) {
        // No libass (common in slim FFmpeg builds, e.g. on a Mac): draw the same captions with drawtext, one timed line each.
        vf = drawtextCaptions(caps, W, H, ugc, captionFont()!, work);
        notes.push('Captions burned in with drawtext (this FFmpeg build has no libass)'); fs.writeFileSync(`${i.out.replace(/\.mp4$/, '')}.srt`, toSrt(caps));
      }
      else if (caps.length && f.has('overlay') && captionFont() && loadFont(captionFont()!)) {
        // Neither libass nor freetype (Homebrew's FFmpeg on a Mac, live test): draw each caption into a PNG and lay it over the video.
        const font = loadFont(captionFont()!)!; const size = Math.round((W < H ? W : H) * (ugc ? 0.062 : 0.05));
        overlays = caps.map((c, k) => { const file = `cap-${k}.png`; fs.writeFileSync(path.join(work, file), captionPng(font, wrapLine(c.text, W < H ? 26 : 40), size).png); return { file, t0: c.t0, t1: c.t1 }; });
        notes.push('Captions burned in as images (this FFmpeg build has no text filters)'); fs.writeFileSync(`${i.out.replace(/\.mp4$/, '')}.srt`, toSrt(caps));
      }
      else if (caps.length) { notes.push('Captions not burned in: this FFmpeg build has neither the subtitles filter (libass) nor drawtext, and no TrueType font was found (set OVELLE_CAPTION_FONT to a .ttf file). The caption file is kept; install an FFmpeg with libass or freetype to burn them in.'); fs.writeFileSync(`${i.out.replace(/\.mp4$/, '')}.srt`, toSrt(caps)); }
    }
    // 3. Audio: voice-over, music ducked under it, or silence.
    const args = ['-i', 'video.mp4']; let amap: string[] = []; let fc = '';
    if (i.voiceover && i.music) { args.push('-i', i.voiceover, '-stream_loop', '-1', '-i', i.music); fc = `[1:a]aresample=44100${at},apad,asplit=2[vo][sc];[2:a]aresample=44100,volume=0.25[mu];[mu][sc]sidechaincompress=threshold=0.04:ratio=10:attack=15:release=350[duck];[duck][vo]amix=inputs=2:duration=first:dropout_transition=0,volume=1.6[a]`; amap = ['-map', '[a]']; notes.push('Music ducked under the voice-over'); }
    else if (i.voiceover) { args.push('-i', i.voiceover); fc = `[1:a]aresample=44100${at},apad[a]`; amap = ['-map', '[a]']; }
    else if (i.music) { args.push('-stream_loop', '-1', '-i', i.music); fc = `[1:a]aresample=44100,volume=0.8,afade=t=out:st=${Math.max(0, total - 1).toFixed(2)}:d=1[a]`; amap = ['-map', '[a]']; }
    if (i.craft?.whoosh && fc && timing.length > 1) {
      const f2 = await ffmpegFilters();
      if (['anoisesrc', 'adelay', 'amix', 'asplit'].every((x) => f2.has(x))) { const idx = args.filter((a) => a === '-i').length; args.push('-f', 'lavfi', '-i', WHOOSH_SRC); fc = `${fc.replace(/\[a\]$/, '[a0]')};${whooshGraph(timing.slice(1).map((t) => t.t0), idx)}`; notes.push(`A soft whoosh under each of the ${timing.length - 1} scene changes`); }
    }
    // Loudness: normalised to −14 LUFS, the level TikTok, Reels and YouTube play at, so the video is neither quiet nor clipped.
    const canLoud = !!fc && (await ffmpegFilters()).has('loudnorm');
    if (canLoud) fc = fc.replace(/\[a\]$/, ',loudnorm=I=-14:TP=-1.5:LRA=11,aresample=44100[a]');
    let vfFull = vf === 'null' ? '[0:v]null[v]' : `[0:v]${vf}[v]`;
    if (overlays.length) {
      const first = args.filter((a) => a === '-i').length; for (const o of overlays) args.push('-i', o.file);
      vfFull = ['[0:v]null[c0]', ...overlays.map((o, k) => `[c${k}][${first + k}:v]overlay=x=(W-w)/2:y=H*0.72-h/2:eof_action=repeat:enable='between(t,${o.t0.toFixed(2)},${o.t1.toFixed(2)})'${k === overlays.length - 1 ? '[v]' : `[c${k + 1}]`}`)].join(';');
    }
    await run([...args, '-filter_complex', fc ? `${vfFull};${fc}` : vfFull, '-map', '[v]', ...amap, '-t', total.toFixed(2), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', ...(amap.length ? ['-c:a', 'aac', '-b:a', '160k'] : []), '-movflags', '+faststart', 'final.mp4'], work, i.signal);
    let loud: number | null = null; let peak: number | null = null;
    if (canLoud) {
      // One-pass loudnorm misses on short clips (live tests: −15.8 LUFS, then −13.0 LUFS with a +0.23 dBTP peak that clips).
      // Measure, and correct the gain under a peak limiter (auto-level off) until it is within 0.5 LU and under −1 dBTP.
      let m = await measureLoudness(path.join(work, 'final.mp4'), i.signal);
      for (let pass = 0; m && pass < 2 && (Math.abs(m.i - TARGET_LUFS) > 0.5 || m.tp > MAX_TRUE_PEAK); pass++) {
        const gain = Math.max(-12, Math.min(12, TARGET_LUFS - m.i));
        await run(['-i', 'final.mp4', '-c:v', 'copy', '-af', `volume=${gain.toFixed(2)}dB,alimiter=limit=0.79:level=disabled:attack=2:release=40`, '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', 'final2.mp4'], work, i.signal);
        fs.renameSync(path.join(work, 'final2.mp4'), path.join(work, 'final.mp4')); m = await measureLoudness(path.join(work, 'final.mp4'), i.signal);
      }
      loud = m?.i ?? null; peak = m?.tp ?? null;
      notes.push(m ? `Loudness measured at ${m.i.toFixed(1)} LUFS, peak ${m.tp.toFixed(1)} dBTP (target −14 LUFS and under −1 dBTP, the level the platforms play at)` : 'Loudness normalised towards −14 LUFS (could not measure the result)');
    }
    fs.mkdirSync(path.dirname(i.out), { recursive: true }); fs.copyFileSync(path.join(work, 'final.mp4'), i.out);
    const p = await probe(i.out);
    return { file: i.out, durationSec: p.durationSec ?? total, width: p.width ?? W, height: p.height ?? H, timing, captions: caps, notes, loudnessLufs: loud, truePeakDb: peak };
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
