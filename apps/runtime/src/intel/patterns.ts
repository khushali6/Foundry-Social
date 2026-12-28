import type { DB } from '../db/database.js';
import { safeJson } from '../util/ids.js';
import { median } from './text.js';

/**
 * What the videos that work have in common. Every reference or competitor video the owner uploads (tag it "reference" or
 * "competitor") and every own post that did better than usual is analysed locally with FFmpeg (scene cuts, first sound, silence,
 * length, framing). This module turns those measurements into a few pacing rules for the writers and a target cut length for the
 * editor. Measured, not guessed: each rule says how many videos it comes from.
 */

export const REFERENCE_TAGS = ['reference', 'competitor', 'inspiration'];
export interface VideoStudy { assetId: string; filename: string; origin: 'reference' | 'own_top'; duration: number; cuts: number; avgShotSec: number; firstCutSec: number | null; firstSoundSec: number | null; silenceRatio: number | null; vertical: boolean | null; opening: string | null }
export interface PatternSummary {
  videos: number; references: number; ownTop: number;
  medianShotSec: number | null; medianFirstCutSec: number | null; medianFirstSoundSec: number | null; medianDurationSec: number | null; medianSilence: number | null; verticalShare: number | null;
  /** Seconds between cuts the editor should aim for (clamped to 0.8–3 s), or null when fewer than 3 videos were studied. */ targetCutSec: number | null;
  rules: string[]; studies: VideoStudy[]; pending: number; note: string;
}

export class PatternService {
  constructor(private db: DB) {}

  studies(brandId: string): { studies: VideoStudy[]; pending: number } {
    const rows = this.db.prepare(`SELECT v.media_asset_id, v.status, v.metadata, v.scenes, v.audio, v.transcript, m.filename, m.tags,
      (SELECT MAX(COALESCE(json_extract(c.normalized,'$.holdIndex'), json_extract(c.normalized,'$.engagementIndex'))) FROM content_items c WHERE c.media_asset_id=m.id) perf
      FROM video_analyses v JOIN media_assets m ON m.id=v.media_asset_id WHERE v.brand_id=? ORDER BY v.created_at DESC LIMIT 200`).all(brandId) as Record<string, any>[];
    const seen = new Set<string>(); const out: VideoStudy[] = []; let pending = 0;
    for (const r of rows) {
      if (seen.has(r.media_asset_id)) continue; seen.add(r.media_asset_id);
      const tags = safeJson<string[]>(r.tags, []).map((t) => t.toLowerCase()); const isRef = tags.some((t) => REFERENCE_TAGS.includes(t)); const top = typeof r.perf === 'number' && r.perf >= 1.2;
      if (!isRef && !top) continue;
      if (r.status !== 'completed') { if (r.status === 'queued' || r.status === 'running') pending++; continue; }
      const meta = safeJson<Record<string, any>>(r.metadata, {}); const scenes = safeJson<{ t: number }[]>(r.scenes, []); const audio = safeJson<Record<string, any> | null>(r.audio, null);
      const duration = Number(meta.duration ?? 0); if (!duration || meta.hasVideo === false) continue;
      out.push({ assetId: r.media_asset_id, filename: r.filename, origin: isRef ? 'reference' : 'own_top', duration: +duration.toFixed(1), cuts: scenes.length, avgShotSec: +(duration / (scenes.length + 1)).toFixed(2), firstCutSec: scenes[0]?.t ?? null,
        firstSoundSec: audio && typeof audio.firstSoundAt === 'number' ? audio.firstSoundAt : null, silenceRatio: audio && typeof audio.silenceRatio === 'number' ? audio.silenceRatio : null,
        vertical: meta.width && meta.height ? meta.height > meta.width : null, opening: r.transcript ? String(r.transcript).split(/(?<=[.!?])\s/)[0].slice(0, 120) : null });
    }
    return { studies: out, pending };
  }

  summary(brandId: string): PatternSummary {
    const { studies, pending } = this.studies(brandId);
    const med = (xs: (number | null)[], d = 2) => { const v = xs.filter((x): x is number => x !== null && Number.isFinite(x)); return v.length ? +median(v).toFixed(d) : null; };
    const shot = med(studies.map((s) => s.avgShotSec)); const firstCut = med(studies.map((s) => s.firstCutSec)); const firstSound = med(studies.map((s) => s.firstSoundSec));
    const dur = med(studies.map((s) => s.duration), 1); const silence = med(studies.map((s) => s.silenceRatio)); const vert = studies.filter((s) => s.vertical !== null);
    const n = studies.length; const rules: string[] = [];
    if (n >= 3) {
      if (shot !== null) rules.push(`Cut every ~${shot.toFixed(1)} s: that is the median shot length of the ${n} videos studied.`);
      if (firstCut !== null) rules.push(`Make the first cut by ${Math.max(0.5, firstCut).toFixed(1)} s (median first cut).`);
      if (firstSound !== null) rules.push(firstSound <= 0.3 ? 'Start talking or with sound immediately: none of the openings start silent.' : `Sound starts by ${firstSound.toFixed(1)} s in the videos studied.`);
      if (dur !== null) rules.push(`Aim for about ${Math.round(dur)} s (median length).`);
      if (silence !== null && silence < 0.08) rules.push('Leave almost no silence: under 8 % of these videos is quiet.');
      if (vert.length >= 3) { const v = vert.filter((s) => s.vertical).length / vert.length; if (v >= 0.8) rules.push('Frame vertically (9:16).'); }
    }
    return {
      videos: n, references: studies.filter((s) => s.origin === 'reference').length, ownTop: studies.filter((s) => s.origin === 'own_top').length,
      medianShotSec: shot, medianFirstCutSec: firstCut, medianFirstSoundSec: firstSound, medianDurationSec: dur, medianSilence: silence, verticalShare: vert.length ? +(vert.filter((s) => s.vertical).length / vert.length).toFixed(2) : null,
      targetCutSec: n >= 3 && shot !== null ? +Math.max(0.8, Math.min(3, shot)).toFixed(2) : null, rules, studies: studies.slice(0, 40), pending,
      note: n >= 3 ? `Measured on ${n} video${n === 1 ? '' : 's'} (${studies.filter((s) => s.origin === 'reference').length} references, ${studies.filter((s) => s.origin === 'own_top').length} of your own posts that did better than usual).` : `Upload at least 3 videos that work in your niche and tag them “reference” (Library). ${n ? `${n} studied so far.` : ''}${pending ? ` ${pending} still being analysed.` : ''}`.trim(),
    };
  }

  /** Pacing rules for the writers; empty until 3 videos have been studied. */
  promptBlock(brandId: string): string {
    const s = this.summary(brandId); if (!s.rules.length) return '';
    const openings = s.studies.map((x) => x.opening).filter(Boolean).slice(0, 3) as string[];
    return `WHAT WORKS IN THIS NICHE (measured on ${s.videos} reference videos; follow the pacing, never copy their words):\n${s.rules.map((r) => `- ${r}`).join('\n')}${openings.length ? `\nTheir openings, for style only: ${openings.map((o) => `“${o}”`).join(' / ')}` : ''}`;
  }
}
