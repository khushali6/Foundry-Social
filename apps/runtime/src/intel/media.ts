import { FFMPEG, withRender } from '../media/renderGate.js';
import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawnSync } from 'node:child_process';
import type { MediaAssetDto, VideoAnalysisDto, ClaimType } from '@ovelle/shared';
import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import type { JobCtx, JobQueue } from './jobs.js';
import type { BudgetService } from './budget.js';
import { newId, nowIso, safeJson } from '../util/ids.js';
import { OvelleError } from '../errors.js';
import { sha256 } from './text.js';
import { sniff } from '../media/generation.js';

/** Parse SubRip text into timestamped segments. */
export function parseSrt(srt: string): { start: number; end: number; text: string }[] {
  const toS = (h: string, m: string, sec: string, ms: string) => Number(h) * 3600 + Number(m) * 60 + Number(sec) + Number(ms) / 1000; const out: { start: number; end: number; text: string }[] = [];
  for (const block of srt.replace(/\r/g, '').split(/\n\n+/)) {
    const m = block.match(/(\d+):(\d+):(\d+)[,.](\d+)\s*-->\s*(\d+):(\d+):(\d+)[,.](\d+)\s*\n([\s\S]+)/); if (!m) continue;
    const text = m[9].replace(/\n+/g, ' ').replace(/<[^>]+>/g, '').trim(); if (text) out.push({ start: +toS(m[1], m[2], m[3], m[4]).toFixed(2), end: +toS(m[5], m[6], m[7], m[8]).toFixed(2), text });
  }
  return out;
}
const run = (bin: string, args: string[], signal: AbortSignal, timeoutMs = 300_000) => withRender(() => new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
  const cmd: string[] = bin === 'ffmpeg' ? FFMPEG : [bin];
  execFile(cmd[0], [...cmd.slice(1), ...args], { signal, timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024, encoding: 'utf8' }, (err, stdout, stderr) => (err ? reject(Object.assign(err, { stderr })) : resolve({ stdout, stderr })));
}));
const which = (bin: string) => { try { const r = spawnSync(bin, ['-version'], { timeout: 5000 }); return r.status === 0 || (r.stdout?.length ?? 0) > 0; } catch { return false; } };
const ALLOWED = /^(video\/(mp4|quicktime|webm|x-matroska|x-msvideo)|audio\/(mpeg|mp4|wav|x-wav|webm|ogg|aac)|image\/(jpeg|png|webp|gif))$/;
const EXT: Record<string, string> = { 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/x-matroska': 'mkv', 'video/x-msvideo': 'avi', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/webm': 'weba', 'audio/ogg': 'ogg', 'audio/aac': 'aac', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };

/**
 * Local media analysis with FFmpeg: metadata (ffprobe), scene changes, keyframes, loudness/silence, and transcription when a local
 * speech-to-text engine is installed (whisper.cpp `whisper-cli` + WHISPER_MODEL, or the `whisper` CLI). Nothing here leaves the machine.
 * Media that cannot be accessed or tools that are missing produce an explicit "skipped" with the reason — never a fabricated result.
 */
export class MediaService {
  readonly ffmpeg: boolean; readonly ffprobe: boolean; readonly transcriber: { bin: string; kind: 'whisper.cpp' | 'openai-whisper' } | null;
  constructor(private db: DB, private bus: EventBus, private jobs: JobQueue, private budget: BudgetService, private dir: string, probe = true) {
    this.ffmpeg = probe && which('ffmpeg'); this.ffprobe = probe && which('ffprobe');
    const model = process.env.WHISPER_MODEL;
    this.transcriber = probe && model && fs.existsSync(model) && which('whisper-cli') ? { bin: 'whisper-cli', kind: 'whisper.cpp' } : probe && spawnSync('whisper', ['--help'], { timeout: 5000 }).status === 0 ? { bin: 'whisper', kind: 'openai-whisper' } : null;
  }
  capabilities() { return { ffmpeg: this.ffmpeg, ffprobe: this.ffprobe, transcription: this.transcriber ? this.transcriber.kind : null, transcriptionHelp: this.transcriber ? null : 'Install whisper.cpp (`whisper-cli`) and set WHISPER_MODEL to a ggml model file, or install the `whisper` CLI. Transcripts are then produced locally.' }; }

  private adto(r: Record<string, any>): MediaAssetDto { return { id: r.id, brandId: r.brand_id, contentItemId: r.content_item_id, filename: r.filename, mime: r.mime, bytes: r.bytes, sha256: r.sha256, origin: r.origin, consentCloud: !!r.consent_cloud, createdAt: r.created_at, rightsConfirmed: !!r.rights_confirmed, tags: safeJson<string[]>(r.tags, []) }; }
  /** Owner's rights confirmation and tags for a brand asset (used by own-assets-first production and the rights check). */
  setRights(brandId: string, id: string, p: { rightsConfirmed?: boolean; tags?: string[] }) {
    this.asset(brandId, id);
    if (p.rightsConfirmed !== undefined) this.db.prepare('UPDATE media_assets SET rights_confirmed=? WHERE id=? AND brand_id=?').run(p.rightsConfirmed ? 1 : 0, id, brandId);
    if (p.tags) this.db.prepare('UPDATE media_assets SET tags=? WHERE id=? AND brand_id=?').run(JSON.stringify(p.tags.map((t) => t.trim().slice(0, 40)).filter(Boolean).slice(0, 12)), id, brandId);
    return this.asset(brandId, id);
  }
  asset(brandId: string, id: string): MediaAssetDto & { path: string } { const r = this.db.prepare('SELECT * FROM media_assets WHERE id=? AND brand_id=?').get(id, brandId) as Record<string, any> | undefined; if (!r) throw new OvelleError('missing_input', 'Media not found'); return { ...this.adto(r), path: r.path }; }
  assets(brandId: string): MediaAssetDto[] { return (this.db.prepare('SELECT * FROM media_assets WHERE brand_id=? ORDER BY created_at DESC').all(brandId) as Record<string, any>[]).map((r) => this.adto(r)); }

  upload(brandId: string, i: { filename: string; mime: string; data: Buffer; contentItemId?: string | null; consentCloud?: boolean; rightsConfirmed?: boolean; tags?: string[]; /** 'upload' (default) or 'website' (found by research on the brand's own site). */ origin?: 'upload' | 'website' }): { asset: MediaAssetDto; analysisId: string | null } {
    const mime = i.mime.split(';')[0].trim().toLowerCase();
    if (!ALLOWED.test(mime)) throw new OvelleError('bad_request', `Unsupported media type ${mime}`);
    if (!i.data.length) throw new OvelleError('bad_request', 'Empty file');
    // The browser's content type is only a claim: check the file's own bytes so a renamed or corrupt file is refused here, not mid-campaign.
    const want: Record<string, string> = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/quicktime': 'mp4', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/ogg': 'ogg', 'audio/mp4': 'mp4' };
    if (want[mime] && sniff(i.data) !== want[mime]) throw new OvelleError('bad_request', `This file isn't a readable ${EXT[mime]?.toUpperCase() ?? mime} file. It may be damaged or renamed — export it again and re-upload.`);
    if (i.contentItemId && !this.db.prepare('SELECT 1 FROM content_items WHERE id=? AND brand_id=?').get(i.contentItemId, brandId)) throw new OvelleError('bad_request', 'Content item not found for this brand');
    const hash = sha256(i.data);
    const dup = this.db.prepare('SELECT * FROM media_assets WHERE brand_id=? AND sha256=?').get(brandId, hash) as Record<string, any> | undefined;
    if (dup) { const a = this.db.prepare('SELECT id FROM video_analyses WHERE media_asset_id=? ORDER BY created_at DESC LIMIT 1').get(dup.id) as { id: string } | undefined; return { asset: this.adto(dup), analysisId: a?.id ?? null }; }
    const id = newId('med'); const dir = path.join(this.dir, brandId); fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${id}.${EXT[mime] ?? 'bin'}`); fs.writeFileSync(file, i.data);
    const safeName = path.basename(i.filename).replace(/[^\w.\- ]+/g, '_').slice(0, 120) || `${id}.${EXT[mime]}`;
    this.db.prepare('INSERT INTO media_assets (id,brand_id,content_item_id,filename,path,mime,bytes,sha256,origin,consent_cloud,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(id, brandId, i.contentItemId ?? null, safeName, file, mime, i.data.length, hash, i.origin ?? 'upload', i.consentCloud ? 1 : 0, nowIso());
    if (i.contentItemId) this.db.prepare('UPDATE content_items SET media_asset_id=? WHERE id=?').run(id, i.contentItemId);
    if (i.rightsConfirmed || i.tags?.length) this.setRights(brandId, id, { rightsConfirmed: i.rightsConfirmed, tags: i.tags });
    const analysisId = mime.startsWith('image/') ? null : this.enqueue(brandId, id);
    return { asset: this.asset(brandId, id), analysisId };
  }
  enqueue(brandId: string, assetId: string): string {
    const aid = newId('van');
    this.db.prepare('INSERT INTO video_analyses (id,brand_id,media_asset_id,status,created_at) VALUES (?,?,?,?,?)').run(aid, brandId, assetId, 'queued', nowIso());
    this.jobs.enqueue({ kind: 'media.analyze', brandId, payload: { brandId, analysisId: aid }, idempotencyKey: `analyze:${aid}`, maxAttempts: 2, timeoutMs: 20 * 60_000 });
    return aid;
  }
  remove(brandId: string, id: string) { const a = this.asset(brandId, id); try { fs.rmSync(a.path, { force: true }); fs.rmSync(path.join(this.dir, brandId, `${id}_frames`), { recursive: true, force: true }); } catch { /* ignore */ } this.db.prepare('DELETE FROM media_assets WHERE id=?').run(id); this.db.prepare('UPDATE content_items SET media_asset_id=NULL WHERE media_asset_id=?').run(id); }

  private vdto(r: Record<string, any>): VideoAnalysisDto { return { id: r.id, brandId: r.brand_id, mediaAssetId: r.media_asset_id, status: r.status, metadata: safeJson(r.metadata, null), scenes: safeJson(r.scenes, []), keyframes: safeJson(r.keyframes, []), audio: safeJson(r.audio, null), transcript: r.transcript, segments: safeJson(r.segments, []), transcriptStatus: r.transcript_status, transcriptReason: r.transcript_reason, observations: safeJson(r.observations, []), error: r.error, createdAt: r.created_at, endedAt: r.ended_at }; }
  analysis(brandId: string, id: string): VideoAnalysisDto { const r = this.db.prepare('SELECT * FROM video_analyses WHERE id=? AND brand_id=?').get(id, brandId) as Record<string, any> | undefined; if (!r) throw new OvelleError('missing_input', 'Analysis not found'); return this.vdto(r); }
  analyses(brandId: string): (VideoAnalysisDto & { filename: string; consentCloud: boolean })[] { return (this.db.prepare('SELECT v.*, m.filename, m.consent_cloud FROM video_analyses v JOIN media_assets m ON m.id=v.media_asset_id WHERE v.brand_id=? ORDER BY v.created_at DESC').all(brandId) as Record<string, any>[]).map((r) => ({ ...this.vdto(r), filename: r.filename, consentCloud: !!r.consent_cloud })); }
  keyframePath(brandId: string, analysisId: string, n: number): string {
    const a = this.analysis(brandId, analysisId); const k = a.keyframes[n]; if (!k) throw new OvelleError('missing_input', 'Keyframe not found');
    const root = path.resolve(this.dir, brandId); const p = path.resolve(root, k.file); if (!p.startsWith(root + path.sep)) throw new OvelleError('permission', 'Invalid path'); return p;
  }

  /** Job handler. */
  async analyze(p: { brandId: string; analysisId: string }, ctx: JobCtx) {
    const row = this.db.prepare('SELECT v.*, m.path, m.mime FROM video_analyses v JOIN media_assets m ON m.id=v.media_asset_id WHERE v.id=?').get(p.analysisId) as Record<string, any> | undefined;
    if (!row) return { skipped: 'analysis deleted' };
    const set = (patch: Record<string, unknown>) => { const k = Object.keys(patch); this.db.prepare(`UPDATE video_analyses SET ${k.map((x) => `${x}=?`).join(',')} WHERE id=?`).run(...k.map((x) => (typeof patch[x] === 'object' && patch[x] !== null ? JSON.stringify(patch[x]) : patch[x])), p.analysisId); this.bus.emit({ type: 'intel.updated', payload: { brandId: p.brandId, area: 'media', analysisId: p.analysisId } }); };
    if (!this.ffprobe || !this.ffmpeg) { set({ status: 'failed', error: 'FFmpeg/ffprobe are not installed on this machine — media cannot be analysed.', ended_at: nowIso() }); return { skipped: 'no ffmpeg' }; }
    if (!fs.existsSync(row.path)) { set({ status: 'failed', error: 'Media file is missing on disk', ended_at: nowIso() }); return { skipped: 'missing file' }; }
    set({ status: 'running' });
    try {
      const probe = JSON.parse((await run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', row.path], ctx.signal, 60_000)).stdout) as { format?: Record<string, any>; streams?: Record<string, any>[] };
      const v = probe.streams?.find((s) => s.codec_type === 'video'); const au = probe.streams?.find((s) => s.codec_type === 'audio');
      const fpsParts = String(v?.avg_frame_rate ?? '0/1').split('/').map(Number); const rotate = Number(v?.tags?.rotate ?? v?.side_data_list?.find((d: any) => d.rotation !== undefined)?.rotation ?? 0);
      let w = Number(v?.width ?? 0); let h = Number(v?.height ?? 0); if (Math.abs(rotate) === 90) [w, h] = [h, w];
      const duration = Number(probe.format?.duration ?? v?.duration ?? au?.duration ?? 0);
      const meta = { duration, width: w || null, height: h || null, fps: fpsParts[1] ? +(fpsParts[0] / fpsParts[1]).toFixed(2) : null, videoCodec: v?.codec_name ?? null, audioCodec: au?.codec_name ?? null, hasVideo: !!v, hasAudio: !!au, bitrate: Number(probe.format?.bit_rate ?? 0) || null, sizeBytes: Number(probe.format?.size ?? 0) || null, aspect: w && h ? (w / h).toFixed(3) : null };
      set({ metadata: meta }); ctx.heartbeat();

      let scenes: { t: number; score: number }[] = []; const keyframes: { t: number; file: string }[] = [];
      if (v) {
        const sc = await run('ffmpeg', ['-hide_banner', '-nostats', '-i', row.path, '-an', '-vf', "select='gt(scene,0.3)',metadata=print", '-f', 'null', '-'], ctx.signal);
        let t: number | null = null;
        for (const line of sc.stderr.split('\n')) { const m = line.match(/pts_time:([\d.]+)/); if (m) t = Number(m[1]); const s = line.match(/lavfi\.scene_score=([\d.]+)/); if (s && t !== null) { scenes.push({ t: +t.toFixed(2), score: +Number(s[1]).toFixed(3) }); t = null; } }
        scenes = scenes.slice(0, 400); ctx.heartbeat();
        const fdir = path.join(this.dir, p.brandId, `${row.media_asset_id}_frames`); fs.mkdirSync(fdir, { recursive: true });
        const times = [Math.min(0.5, duration / 2), ...scenes.map((s) => s.t + 0.15)].filter((x, i, a) => x < duration && a.findIndex((y) => Math.abs(y - x) < 0.6) === i).slice(0, 12);
        for (const [i, tt] of times.entries()) {
          const out = path.join(fdir, `kf_${i}.jpg`);
          try { await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(tt), '-i', row.path, '-frames:v', '1', '-vf', 'scale=480:-2', out], ctx.signal, 60_000); if (fs.existsSync(out)) keyframes.push({ t: +tt.toFixed(2), file: path.relative(path.join(this.dir, p.brandId), out) }); } catch { /* frame not decodable */ }
        }
        set({ scenes, keyframes }); ctx.heartbeat();
      }

      let audio: Record<string, unknown> | null = null;
      if (au) {
        const ad = await run('ffmpeg', ['-hide_banner', '-nostats', '-i', row.path, '-vn', '-af', 'volumedetect,silencedetect=n=-35dB:d=0.6', '-f', 'null', '-'], ctx.signal);
        const mean = Number(ad.stderr.match(/mean_volume:\s*(-?[\d.]+)/)?.[1]); const max = Number(ad.stderr.match(/max_volume:\s*(-?[\d.]+)/)?.[1]);
        const silences = [...ad.stderr.matchAll(/silence_duration:\s*([\d.]+)/g)].map((m) => Number(m[1])); const silent = silences.reduce((a, b) => a + b, 0);
        const firstSound = Number(ad.stderr.match(/silence_start:\s*0(?:\.0+)?\s[\s\S]*?silence_end:\s*([\d.]+)/)?.[1] ?? 0);
        audio = { meanVolumeDb: Number.isFinite(mean) ? mean : null, maxVolumeDb: Number.isFinite(max) ? max : null, silenceSeconds: +silent.toFixed(2), silenceRatio: duration ? +(silent / duration).toFixed(3) : null, firstSoundAt: firstSound || 0 };
        set({ audio });
      }

      let transcript: string | null = null; let segments: { start: number; end: number; text: string }[] = []; let tStatus: 'completed' | 'skipped' | 'failed' = 'skipped'; let tReason: string | null = null;
      if (!au) tReason = 'No audio track';
      else if (this.budget.settings().transcription === 'off') tReason = 'Transcription is turned off in settings';
      else if (!this.transcriber) tReason = 'No local speech-to-text engine installed. ' + this.capabilities().transcriptionHelp;
      else {
        try {
          const wav = path.join(this.dir, p.brandId, `${row.media_asset_id}.wav`);
          await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', row.path, '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wav], ctx.signal);
          const base = path.join(this.dir, p.brandId, `${row.media_asset_id}_tx`); fs.mkdirSync(path.dirname(base), { recursive: true });
          if (this.transcriber.kind === 'whisper.cpp') { await run('whisper-cli', ['-m', process.env.WHISPER_MODEL!, '-f', wav, '-osrt', '-of', base, '-l', 'auto'], ctx.signal, 30 * 60_000); }
          else { await run('whisper', [wav, '--output_format', 'srt', '--output_dir', path.dirname(base), '--fp16', 'False'], ctx.signal, 30 * 60_000); fs.renameSync(path.join(path.dirname(base), `${row.media_asset_id}.srt`), `${base}.srt`); }
          const srt = fs.existsSync(`${base}.srt`) ? fs.readFileSync(`${base}.srt`, 'utf8') : ''; segments = parseSrt(srt); transcript = segments.map((x) => x.text).join(' ').trim() || null; fs.rmSync(`${base}.srt`, { force: true });
          tStatus = transcript ? 'completed' : 'failed'; if (!transcript) tReason = 'Engine produced no text';
          fs.rmSync(wav, { force: true });
        } catch (e) { tStatus = 'failed'; tReason = `Transcription failed: ${(e as Error).message.slice(0, 300)}`; }
      }

      const obs: { kind: string; text: string; claimType: ClaimType }[] = [];
      if (duration) obs.push({ kind: 'duration', text: `Duration ${duration.toFixed(1)} s${duration <= 60 ? ' (short-form)' : duration <= 180 ? ' (mid-length)' : ' (long-form)'}.`, claimType: 'observed' });
      if (meta.width && meta.height) { const r = meta.width / meta.height; obs.push({ kind: 'aspect', text: `Frame ${meta.width}×${meta.height} (${r < 0.7 ? 'vertical 9:16-like' : r > 1.4 ? 'horizontal 16:9-like' : 'square-ish'}).`, claimType: 'observed' }); if (r < 0.7) obs.push({ kind: 'platform_fit', text: 'Vertical framing fits Reels, TikTok and Shorts placements without cropping.', claimType: 'interpretation' }); }
      if (v && duration) { const cpm = scenes.length / (duration / 60); obs.push({ kind: 'pacing', text: `${scenes.length} detected scene changes (${cpm.toFixed(1)} per minute).`, claimType: 'observed' }); if (scenes.length) obs.push({ kind: 'hook', text: `First scene change at ${scenes[0].t.toFixed(1)} s.`, claimType: 'observed' }); if (cpm >= 20) obs.push({ kind: 'pacing', text: 'Fast cutting — typical of trend-led short-form edits.', claimType: 'interpretation' }); }
      if (audio) { if (typeof audio.silenceRatio === 'number') obs.push({ kind: 'audio', text: `${Math.round((audio.silenceRatio as number) * 100)}% of the runtime is below −35 dB (silence).`, claimType: 'observed' }); if (typeof audio.meanVolumeDb === 'number') obs.push({ kind: 'audio', text: `Mean loudness ${audio.meanVolumeDb} dB, peak ${audio.maxVolumeDb} dB.`, claimType: 'observed' }); }
      if (transcript) obs.push({ kind: 'hook', text: `Opening words: “${transcript.split(/(?<=[.!?])\s/)[0].slice(0, 140)}”`, claimType: 'observed' });
      set({ transcript, segments, transcript_status: tStatus, transcript_reason: tReason, observations: obs, status: 'completed', ended_at: nowIso() });
      return { analysisId: p.analysisId, scenes: scenes.length, keyframes: keyframes.length, transcript: tStatus };
    } catch (e) {
      if (ctx.signal.aborted) throw e;
      set({ status: 'failed', error: `FFmpeg could not process this file: ${String((e as { stderr?: string }).stderr ?? (e as Error).message).slice(-400)}`, ended_at: nowIso() });
      return { failed: true };
    }
  }
}
