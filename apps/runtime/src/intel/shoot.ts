import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import type { Beat } from '@ovelle/shared';
import type { JobCtx, JobQueue } from './jobs.js';
import type { CreativeStudio } from './studio.js';
import type { MediaService } from './media.js';
import { assemble } from '../media/assembly.js';
import { presetOf, probe } from '../media/generation.js';
import { FFMPEG } from '../media/renderGate.js';
import { newId, nowIso, safeJson } from '../util/ids.js';
import { OvelleError } from '../errors.js';

/**
 * Film it yourself. The most-watched small-business videos are a real person, on a phone, talking. Ovelle can't film, but it can do
 * everything around the filming: turn the script into a shot list (what to frame, what to say, for how long, how to hold the phone),
 * take one clip per shot, and edit them (fast cuts, punch-ins, captions, loudness) into the finished video, with the owner's own sound.
 * Local and free: no clip generation, no credits.
 */

export type Framing = 'face' | 'hands' | 'product' | 'wide' | 'screen';
export interface Shot { index: number; beat: number; framing: Framing; framingLabel: string; say: string; onScreen: string; seconds: number; direction: string; tips: string[]; take: { mediaAssetId: string; filename: string; durationSec: number | null } | null }
export interface ShotListDto { projectId: string; title: string; vertical: boolean; totalSec: number; shots: Shot[]; ready: boolean; general: string[] }

const FRAMING: Record<Framing, { label: string; tip: string }> = {
  face: { label: 'You, talking to the camera', tip: 'Phone at eye level, an arm’s length away; look into the lens, not the screen.' },
  hands: { label: 'Close-up of your hands at work', tip: 'Shoot from above or the side, 30 cm away; move slowly.' },
  product: { label: 'The product, close', tip: 'Fill the frame with the product, window light from the side; turn it slowly or move the phone past it.' },
  wide: { label: 'The place, wide', tip: 'Step back so the whole space is in view; hold still for 2 seconds.' },
  screen: { label: 'A screen recording', tip: 'Record the screen on your phone or computer; zoom in on the part that matters.' },
};

/** What to point the camera at for a beat, from the words of its visual direction. */
export function framingOf(b: Pick<Beat, 'visual' | 'voiceover'>, k: number): Framing {
  const v = `${b.visual} `.toLowerCase();
  if (/\b(screen|app|dashboard|website|ui|phone screen|scroll)/.test(v)) return 'screen';
  if (/\b(hand|hands|pour|knead|cut|fold|stitch|apply|unbox|pick|press|wrap|craft|making)/.test(v)) return 'hands';
  if (/\b(product|bottle|jar|box|package|close[- ]?up|detail|macro|bag|cup|plate|loaf)/.test(v)) return 'product';
  if (/\b(shop|store|studio|kitchen|room|street|outside|exterior|wide|space|counter|bakery|office)/.test(v)) return 'wide';
  if (/\b(face|talking|speaks|says|to camera|selfie|founder|owner|person|me|you)/.test(v)) return 'face';
  return k === 0 ? 'face' : (['product', 'hands', 'face', 'wide'] as Framing[])[k % 4];
}

/** One shot per beat. Each shot is filmed a little longer than it plays (1 s either side) so the edit can cut on the action. */
export function shotList(beats: Beat[], vertical: boolean): Omit<Shot, 'take'>[] {
  return beats.map((b, k) => {
    const framing = framingOf(b, k); const seconds = Math.max(1, +(b.t1 - b.t0).toFixed(1));
    const tips = [FRAMING[framing].tip, vertical ? 'Hold the phone upright (9:16).' : 'Hold the phone sideways (16:9).'];
    if (k === 0) tips.unshift('This is the hook: start mid-sentence or mid-action, no “hi” or intro. Say it in under 2 seconds.');
    if (k === beats.length - 1) tips.push('End on the action, not on a pause, so the video can loop.');
    if (framing !== 'face' && b.voiceover) tips.push('Say the line while you film, or film silently and record the line in a quiet room as its own take.');
    return { index: k + 1, beat: k, framing, framingLabel: FRAMING[framing].label, say: b.voiceover.trim(), onScreen: b.onScreen.trim(), seconds, direction: b.visual.trim(), tips };
  });
}

export class ShootService {
  constructor(private db: DB, private bus: EventBus, private jobs: JobQueue, private studio: () => CreativeStudio, private media: MediaService, private dataDir: string) {}

  list(brandId: string, projectId: string): ShotListDto {
    const p = this.studio().get(brandId, projectId); if (!p.script) throw new OvelleError('bad_request', 'Write the script first: the shot list comes from it');
    const preset = presetOf(p.request.preset); const vertical = preset ? preset.height > preset.width : true;
    const takes = new Map((this.db.prepare('SELECT shot, media_asset_id FROM shoot_takes WHERE project_id=? AND brand_id=?').all(projectId, brandId) as { shot: number; media_asset_id: string }[]).map((t) => [t.shot, t.media_asset_id]));
    const shots: Shot[] = shotList(p.script.beats, vertical).map((s) => {
      const id = takes.get(s.index); let take: Shot['take'] = null;
      if (id) { try { const m = this.media.asset(brandId, id); const a = this.db.prepare("SELECT metadata FROM video_analyses WHERE media_asset_id=? AND status='completed' ORDER BY created_at DESC LIMIT 1").get(id) as { metadata: string } | undefined; take = { mediaAssetId: id, filename: m.filename, durationSec: a ? Number(safeJson<Record<string, unknown>>(a.metadata, {}).duration ?? 0) || null : null }; } catch { take = null; } }
      return { ...s, take };
    });
    return { projectId, title: p.title, vertical, totalSec: +shots.reduce((a, s) => a + s.seconds, 0).toFixed(1), shots, ready: shots.length > 0 && shots.every((s) => s.take),
      general: ['Film near a window in daylight; turn off the overhead light.', 'Clean the lens. Lock focus and exposure by holding your finger on the screen.', 'Record each shot 2–3 times; upload the best.', 'Silence the room: fridge, fan, music. Sound matters more than picture.'] };
  }

  /** Attach an uploaded clip (from the Library) to a shot. The file must be a video the owner has rights to (their own footage). */
  setTake(brandId: string, projectId: string, shot: number, mediaAssetId: string): ShotListDto {
    const l = this.list(brandId, projectId); if (!l.shots.some((s) => s.index === shot)) throw new OvelleError('bad_request', 'No such shot');
    const m = this.media.asset(brandId, mediaAssetId); if (!m.mime.startsWith('video/')) throw new OvelleError('bad_request', 'Upload a video clip for this shot');
    if (!m.rightsConfirmed) this.media.setRights(brandId, mediaAssetId, { rightsConfirmed: true, tags: ['own footage'] });
    this.db.prepare('INSERT INTO shoot_takes (id,brand_id,project_id,shot,media_asset_id,created_at) VALUES (?,?,?,?,?,?) ON CONFLICT(project_id, shot) DO UPDATE SET media_asset_id=excluded.media_asset_id, created_at=excluded.created_at').run(newId('tk'), brandId, projectId, shot, mediaAssetId, nowIso());
    this.bus.emit({ type: 'intel.updated', payload: { brandId, area: 'shoot', projectId } });
    return this.list(brandId, projectId);
  }
  removeTake(brandId: string, projectId: string, shot: number): ShotListDto { this.db.prepare('DELETE FROM shoot_takes WHERE project_id=? AND brand_id=? AND shot=?').run(projectId, brandId, shot); return this.list(brandId, projectId); }

  edit(brandId: string, projectId: string): { jobId: string } {
    const st = this.studio().get(brandId, projectId).status; if (st === 'producing' || st === 'qa') throw new OvelleError('bad_request', 'This project is being produced: cancel it first, or wait until it is done');
    const l = this.list(brandId, projectId); if (!l.ready) throw new OvelleError('bad_request', `Upload a clip for every shot first (${l.shots.filter((s) => !s.take).map((s) => s.index).join(', ')} missing)`);
    // A double click must not start two edits: while one is queued or running, the same job is returned.
    const busy = this.db.prepare("SELECT id FROM jobs WHERE kind='shoot.edit' AND status IN ('queued','running') AND payload LIKE ?").get(`%${projectId}%`) as { id: string } | undefined;
    if (busy) return { jobId: busy.id };
    const takes = l.shots.map((x) => x.take!.mediaAssetId).join(',');
    const job = this.jobs.enqueue({ kind: 'shoot.edit', brandId, payload: { projectId }, idempotencyKey: `shoot:${projectId}:${createHash('sha256').update(takes).digest('hex').slice(0, 12)}:${Date.now()}`, maxAttempts: 1 });
    return { jobId: job.id };
  }

  /** Job: trim each take to its shot (from the middle, keeping 1 s of lead-in where there is room), join their sound, and edit. */
  async runEdit(p: { projectId: string }, ctx: JobCtx & { brandId?: string }) {
    const row = this.db.prepare('SELECT brand_id FROM creative_projects WHERE id=?').get(p.projectId) as { brand_id: string } | undefined; if (!row) return { skipped: true };
    const brandId = row.brand_id; const l = this.list(brandId, p.projectId); const proj = this.studio().get(brandId, p.projectId);
    const preset = presetOf(proj.request.preset) ?? { width: 1080, height: 1920 };
    const outDir = path.join(this.dataDir, 'media', 'generated', brandId, p.projectId); fs.mkdirSync(outDir, { recursive: true });
    const beats: Beat[] = []; const scenes: { file: string; kind: 'video' }[] = []; const audioParts: string[] = []; let t = 0;
    for (const s of l.shots) {
      ctx.heartbeat(); const m = this.media.asset(brandId, s.take!.mediaAssetId); const info = await probe(m.path);
      const dur = info.durationSec ?? s.seconds; const use = Math.min(dur, Math.max(s.seconds, Math.min(dur, s.seconds + 1.5)));
      const start = dur - use > 1 ? Math.min(1, (dur - use) / 2) : 0;
      const clip = path.join(outDir, `take-${s.index}.mp4`); const snd = path.join(outDir, `take-${s.index}.wav`);
      await ff(['-ss', start.toFixed(2), '-i', m.path, '-t', use.toFixed(2), '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-y', clip], ctx.signal);
      await ff(['-ss', start.toFixed(2), '-i', m.path, '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-filter_complex', `[0:a]aresample=44100,pan=mono|c0=c0[a0];[a0][1:a]amix=inputs=2:duration=longest:normalize=0,atrim=0:${use.toFixed(2)}[a]`, '-map', '[a]', '-t', use.toFixed(2), '-y', snd], ctx.signal)
        .catch(() => ff(['-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-t', use.toFixed(2), '-y', snd], ctx.signal)); // a take without sound
      scenes.push({ file: clip, kind: 'video' }); audioParts.push(snd);
      beats.push({ t0: +t.toFixed(2), t1: +(t + use).toFixed(2), visual: s.direction, voiceover: s.say, onScreen: s.onScreen }); t += use;
    }
    const list = path.join(outDir, 'takes-audio.txt'); fs.writeFileSync(list, audioParts.map((a) => `file '${a.replace(/'/g, "'\\''")}'`).join('\n'));
    const sound = path.join(outDir, 'takes-audio.wav'); await ff(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-y', sound], ctx.signal);
    const craft = this.studio().craftOptions(brandId, { ...proj.request, deliverables: ['video'] }, true, false);
    const out = path.join(outDir, `own-footage-${Date.now()}.mp4`);
    const res = await assemble({ scenes, beats, width: preset.width, height: preset.height, durationSec: t, voiceover: sound, captions: true, captionStyle: craft ? 'punchy' : 'standard', platform: proj.request.platform, craft: craft ? { ...craft, whoosh: false } : null, keepTiming: true, out, signal: ctx.signal });
    const now = nowIso();
    this.db.prepare(`INSERT INTO creative_assets (id,project_id,brand_id,kind,slot,status,provider,model,path,mime,width,height,duration_sec,bytes,meta,created_at,updated_at) VALUES (?,?,?,'video','video','ready','ffmpeg','own-footage',?,'video/mp4',?,?,?,?,?,?,?)
      ON CONFLICT(project_id, slot) DO UPDATE SET status='ready', provider='ffmpeg', model='own-footage', path=excluded.path, width=excluded.width, height=excluded.height, duration_sec=excluded.duration_sec, bytes=excluded.bytes, meta=excluded.meta, error=NULL, updated_at=excluded.updated_at`)
      .run(newId('ast'), p.projectId, brandId, res.file, res.width, res.height, res.durationSec, fs.statSync(res.file).size, JSON.stringify({ slot: 'video', notes: res.notes, timing: res.timing, captions: res.captions, cost: 0, ownFootage: true }), now, now);
    this.studio().finishWithOwnFootage(brandId, p.projectId);
    this.bus.emit({ type: 'intel.updated', payload: { brandId, area: 'shoot', projectId: p.projectId } });
    return { file: path.basename(res.file), durationSec: res.durationSec, notes: res.notes };
  }
}

function ff(args: string[], signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => execFile(FFMPEG[0], [...FFMPEG.slice(1), '-hide_banner', '-loglevel', 'error', ...args], { timeout: 300_000, signal, maxBuffer: 8 << 20 }, (e, _o, err) => (e ? reject(new Error(String(err || e.message).slice(-400))) : resolve())));
}
