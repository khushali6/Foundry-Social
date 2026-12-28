import type { DB } from '../db/database.js';
import type { Beat } from '@ovelle/shared';
import { safeJson } from '../util/ids.js';
import { median } from './text.js';
import { hookStyle } from './history.js';

/**
 * Watch time. On short video, reach follows how long people keep watching (and how often they share), not likes. This module reads
 * the watch-time numbers a platform or an export gives (average watch time, completion, a retention curve), finds where viewers
 * leave, ties that moment to the beat of the script that was on screen, and says in plain words what probably went wrong.
 * Rule-based and stated with its numbers, so it works without an AI model and never claims more than the data shows.
 */

export interface RetentionPoint { t: number; pct: number }
/**
 * A post's link in one canonical form, so the link the owner pastes matches the one the platform reports: https, lower-case host
 * without "www." or "m.", no query or fragment (share links add ?is_from_webapp, ?igsh, ?utm_…), no trailing slash. YouTube's
 * watch?v= links keep their video id. Null when it is not an http(s) link.
 */
export function postUrl(raw: string | null | undefined): string | null {
  if (!raw) return null; let u: URL; try { u = new URL(raw.trim()); } catch { return null; } if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase().replace(/^(www|m|mobile|vm)\./, ''); const v = /youtube\.com$/.test(host) && u.pathname === '/watch' ? u.searchParams.get('v') : null;
  return `https://${host}${u.pathname.replace(/\/+$/, '') || '/'}${v ? `?v=${v}` : ''}`;
}
/** The watch-time metrics Ovelle understands, whatever the platform or export calls them. */
export const RETENTION_KEYS = ['avgWatchSec', 'completionRate', 'watchTimeSec', 'durationSec', 'hold2s', 'hold3s', 'replays'] as const;

const ALIASES: [RegExp, (typeof RETENTION_KEYS)[number] | 'shares' | 'views' | 'saves'][] = [
  [/^(avg|average)_?(watch|view|play)_?(time|duration)(_?(s|sec|secs|seconds))?$|^avg_?time_?watched$|^average_?percentage_?viewed_?sec$/, 'avgWatchSec'],
  [/^(full_?video_?watched(_?rate)?|watched_?full_?video|completion(_?rate)?|finish(_?rate)?|percent_?watched_?full|average_?percentage_?viewed|completed_?views?_?rate)$/, 'completionRate'],
  [/^(total_?(watch|play|view)_?time|watch_?time|play_?time|total_?time_?watched)(_?(s|sec|secs|seconds))?$/, 'watchTimeSec'],
  [/^(duration|video_?duration|length|video_?length)(_?(s|sec|secs|seconds))?$/, 'durationSec'],
  [/^(hold_?2s|2s_?hold|2_?sec(ond)?_?hold|retention_?(at_?)?2s|two_?second_?hold|plays_?2s_?rate|stayed_?to_?watch(_?rate)?)$/, 'hold2s'],
  [/^(hold_?3s|3s_?hold|3_?sec(ond)?_?hold|retention_?(at_?)?3s|three_?second_?hold|3_?second_?view_?rate|thruplay_?rate)$/, 'hold3s'],
  [/^(replays?|rewatch(es)?|loops?|repeat_?views?)$/, 'replays'],
  [/^(sends?|shares?|reposts?_?and_?sends?)$/, 'shares'],
  [/^(video_?views|plays|play_?count|views)$/, 'views'],
  [/^(saves?|bookmarks?|favorites?|favourites?)$/, 'saves'],
];
const keyOf = (k: string) => k.trim().replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase().replace(/[\s-]+/g, '_').replace(/[^a-z0-9_]/g, '');

/** Parse "12.5%", "0.125", "1,204", "00:07", "7.2s" or "7200ms" into a number in the unit the key expects (seconds or a 0–1 share). */
export function parseMetricValue(raw: string | number, key: string): number | undefined {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : undefined;
  const s = raw.trim(); if (!s) return undefined;
  const clock = s.match(/^(\d+):(\d{1,2})(?:\.(\d+))?$/); if (clock) return Number(clock[1]) * 60 + Number(clock[2]) + (clock[3] ? Number(`0.${clock[3]}`) : 0);
  const pct = /%$/.test(s); const ms = /ms$/i.test(s); const n = Number(s.replace(/[%,\s]|ms$|s$|sec(onds)?$/gi, ''));
  if (!Number.isFinite(n)) return undefined;
  if (pct) return n / 100; if (ms) return n / 1000;
  return key === 'completionRate' || key === 'hold2s' || key === 'hold3s' ? (n > 1 ? n / 100 : n) : n;
}

/**
 * Add the canonical watch-time keys to a metrics record (the original keys stay). Shares-in-percent and millisecond times are converted;
 * an average watch time longer than the video (a sign of milliseconds) is divided by 1000.
 */
export function canonicalMetrics(raw: Record<string, string | number | undefined | null>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k0, v] of Object.entries(raw)) {
    if (v === undefined || v === null || v === '') continue; const k = keyOf(k0);
    const hit = ALIASES.find(([re]) => re.test(k)); const target = hit?.[1];
    const num = parseMetricValue(v as string | number, target ?? k);
    if (num === undefined) continue;
    if (typeof v === 'number' || !target) { if (/^[a-z][a-zA-Z0-9]*$/.test(k0)) out[k0] = num; }
    if (target && out[target] === undefined) out[target] = /_ms$|Ms$/.test(k0) || /^(avg|average).*ms/i.test(k0) ? num / 1000 : num;
  }
  // Instagram reports a skip rate (left in the first 3 seconds): what stayed is the 3-second hold.
  const skip = Object.entries(raw).find(([k]) => /^(skip_?rate|swipe_?away_?rate)$/.test(keyOf(k)));
  if (skip && out.hold3s === undefined) { const v = parseMetricValue(skip[1] as string | number, 'hold3s'); if (v !== undefined && v >= 0 && v <= 1) out.hold3s = +(1 - v).toFixed(4); }
  if (out.durationSec && out.avgWatchSec && out.avgWatchSec > out.durationSec * 3 && out.avgWatchSec > 200) out.avgWatchSec /= 1000;
  if (out.durationSec && out.durationSec > 3600 * 3) out.durationSec /= 1000;
  if (!out.avgWatchSec && out.watchTimeSec && out.views) out.avgWatchSec = +(out.watchTimeSec / out.views).toFixed(2);
  return out;
}

/**
 * A retention curve from an export cell or API value: "0:100|1:82|2:64", "100,82,64" (one value a second), or an array of numbers or
 * {time|t|second, percentage|pct|value} objects. Percentages become 0–1. Returns null when it is not a usable curve.
 */
export function parseCurve(v: unknown): RetentionPoint[] | null {
  let pts: RetentionPoint[] = [];
  if (typeof v === 'string') {
    const parts = v.split(/[|;]/).map((x) => x.trim()).filter(Boolean);
    if (parts.length > 1 && parts.every((x) => x.includes(':'))) pts = parts.map((x) => { const [t, p] = x.split(':'); return { t: Number(t), pct: Number(String(p).replace('%', '')) }; });
    else pts = v.split(/[,\s|;]+/).filter(Boolean).map((x, i) => ({ t: i, pct: Number(x.replace('%', '')) }));
  } else if (Array.isArray(v)) {
    pts = v.map((x, i) => typeof x === 'number' ? { t: i, pct: x } : { t: Number((x as any)?.time ?? (x as any)?.t ?? (x as any)?.second ?? (x as any)?.timestamp ?? i), pct: Number((x as any)?.percentage ?? (x as any)?.pct ?? (x as any)?.value ?? (x as any)?.retention ?? NaN) });
  } else return null;
  pts = pts.filter((p) => Number.isFinite(p.t) && Number.isFinite(p.pct) && p.t >= 0).sort((a, b) => a.t - b.t);
  if (pts.length < 3) return null;
  const scale = pts.some((p) => p.pct > 1.0001) ? 100 : 1; pts = pts.map((p) => ({ t: +p.t.toFixed(2), pct: +Math.max(0, Math.min(1, p.pct / scale)).toFixed(4) }));
  return pts;
}

/** Share of viewers still watching at time t (linear between points). */
export function curveAt(c: RetentionPoint[], t: number): number {
  if (t <= c[0].t) return c[0].pct; for (let i = 1; i < c.length; i++) if (t <= c[i].t) { const a = c[i - 1], b = c[i]; return a.pct + ((b.pct - a.pct) * (t - a.t)) / Math.max(1e-6, b.t - a.t); }
  return c.at(-1)!.pct;
}
/**
 * Where viewers leave: the steepest fall per second in the first 90 % of the video (the last seconds always fall), from `from`
 * seconds on, and when the curve first drops below half of the audience.
 */
export function dropOff(c: RetentionPoint[], duration?: number | null, from = 0): { at: number; loss: number; halfAt: number | null } {
  const end = (duration ?? c.at(-1)!.t) * 0.9; let best = { at: c[0].t, loss: 0 };
  for (let i = 1; i < c.length; i++) { if (c[i].t > end && i > 1) break; if (c[i - 1].t < from) continue; const loss = (c[i - 1].pct - c[i].pct) / Math.max(0.25, c[i].t - c[i - 1].t); if (loss > best.loss) best = { at: +((c[i - 1].t + c[i].t) / 2).toFixed(2), loss: +loss.toFixed(4) }; }
  const half = c.find((p) => p.pct < 0.5); return { ...best, halfAt: half ? half.t : null };
}

export type BeatRole = 'hook' | 'setup' | 'payoff' | 'cta';
export interface Diagnosis {
  itemId: string; caption: string; url: string | null; platform: string; publishedAt: string | null; projectId: string | null; projectTitle: string | null;
  durationSec: number | null; avgWatchSec: number | null; holdRate: number | null; completionRate: number | null; hold2s: number | null; shareRate: number | null; views: number | null;
  /** Compared with the median of the same account (1 = typical). */ holdIndex: number | null;
  dropAt: number | null; halfAt: number | null; beat: { index: number; role: BeatRole; line: string } | null; hookStyle: string | null;
  verdict: string; fix: string; severity: 'good' | 'ok' | 'weak'; basis: string;
}

const roleOf = (k: number, n: number): BeatRole => (k === 0 ? 'hook' : k === n - 1 ? 'cta' : k >= Math.floor(n * 0.6) ? 'payoff' : 'setup');
const pct = (x: number) => `${Math.round(x * 100)}%`;
const lineOf = (b: Beat) => (b.onScreen || b.voiceover || b.visual || '').trim().slice(0, 110);

/** Diagnose one post. `beats` are the script beats of the video that was posted, scaled to its real length when known. */
export function diagnose(i: { id: string; caption: string | null; url: string | null; platform: string; publishedAt: string | null; metrics: Record<string, number>; curve: RetentionPoint[] | null; beats: Beat[] | null; projectId: string | null; projectTitle: string | null; accountHoldMedian: number | null }): Diagnosis | null {
  const m = i.metrics; const views = m.views ?? m.plays ?? null;
  const duration = m.durationSec ?? (i.beats?.length ? i.beats.at(-1)!.t1 : null) ?? (i.curve ? i.curve.at(-1)!.t : null);
  const avg = m.avgWatchSec ?? (i.curve && duration ? +(i.curve.reduce((a, p, k) => a + (k ? ((p.pct + i.curve![k - 1].pct) / 2) * (p.t - i.curve![k - 1].t) : 0), 0)).toFixed(2) : null);
  const holdRate = avg && duration ? Math.min(1.5, avg / duration) : null;
  const completion = m.completionRate ?? (i.curve ? i.curve.at(-1)!.pct : null);
  const hold2s = m.hold2s ?? m.hold3s ?? (i.curve ? curveAt(i.curve, 2) : null);
  if (holdRate === null && completion === null && hold2s === null) return null;
  const shares = m.shares ?? m.reposts ?? null; const shareRate = shares !== null && views ? shares / views : null;
  // Every curve falls fastest in its first second (scrolling past is normal), so the opening is judged by the 2-second hold, and
  // the drop worth explaining is looked for after it. A low hold at 2 s says where people left: at the opening.
  const weakOpening = hold2s !== null && hold2s < 0.6;
  const d = i.curve ? dropOff(i.curve, duration, weakOpening ? 0 : 2.5) : null;
  let dropAt = weakOpening ? 1 : d && d.loss > 0 ? d.at : null; const halfAt = d?.halfAt ?? null;
  const beats = i.beats?.length ? i.beats : null;
  let beat: Diagnosis['beat'] = null;
  if (dropAt !== null && beats) { const scale = duration && beats.at(-1)!.t1 ? duration / beats.at(-1)!.t1 : 1; const k = Math.max(0, beats.findIndex((b) => dropAt! < b.t1 * scale)); const idx = k < 0 ? beats.length - 1 : k; beat = { index: idx, role: roleOf(idx, beats.length), line: lineOf(beats[idx]) }; }
  else if (dropAt !== null && duration) { const r = dropAt / duration; beat = { index: -1, role: dropAt <= 3 ? 'hook' : r >= 0.8 ? 'cta' : r >= 0.55 ? 'payoff' : 'setup', line: '' }; }
  const hookLine = beats ? lineOf(beats[0]) : (i.caption ?? '').split('\n')[0].slice(0, 110);
  const idx = holdRate !== null && i.accountHoldMedian ? +(holdRate / i.accountHoldMedian).toFixed(2) : null;
  const early = weakOpening;
  const basis = [hold2s !== null ? `${pct(hold2s)} still watching at 2–3 s` : '', holdRate !== null ? `average watch ${avg!.toFixed(1)} s of ${duration!.toFixed(1)} s (${pct(holdRate)})` : '', completion !== null ? `${pct(completion)} watched to the end` : '', dropAt !== null && i.curve && !weakOpening ? `steepest drop at ${dropAt.toFixed(1)} s` : '', idx !== null ? `${idx.toFixed(2)}× this account's usual hold` : '', shareRate !== null ? `${(shareRate * 1000).toFixed(1)} shares per 1,000 views` : ''].filter(Boolean).join('; ');
  let verdict: string; let fix: string; let severity: Diagnosis['severity'];
  if (early) {
    severity = 'weak'; verdict = `Most people left in the first seconds${hookLine ? `: the opening “${hookLine}” did not stop the scroll` : ''}.`;
    fix = 'Open on the result or the most surprising image, say the strongest line first, and cut any logo or greeting. Test 3–5 openings on this video (Hook test) before changing anything else.';
  } else if (beat && beat.role === 'cta') {
    severity = idx !== null && idx < 0.8 ? 'ok' : 'good'; verdict = `The video held until the call to action${beat.line ? ` (“${beat.line}”)` : ''}; the drop at the end is normal.`;
    fix = 'Keep this structure. A shorter sign-off, or a last line that loops back to the opening, can lift completion and replays.';
  } else if (beat) {
    severity = idx !== null && idx >= 1.15 ? 'ok' : 'weak';
    verdict = `Viewers left at ${dropAt!.toFixed(1)} s, during the ${beat.role}${beat.index >= 0 ? ` (beat ${beat.index + 1}${beat.line ? `: “${beat.line}”` : ''})` : ''}.`;
    fix = beat.role === 'setup' ? 'The setup is too slow: cut this beat or halve it, change the picture every 1–2 s here, and get to the payoff sooner.' : 'The payoff came late or did not match the promise of the opening: show it earlier, or make the opening promise what the payoff delivers.';
  } else if (holdRate !== null) {
    severity = idx !== null ? (idx >= 1.15 ? 'good' : idx < 0.85 ? 'weak' : 'ok') : holdRate >= 0.5 ? 'good' : holdRate < 0.3 ? 'weak' : 'ok';
    verdict = severity === 'good' ? 'People watched most of this video: one to learn from.' : severity === 'weak' ? 'People left early on this one, but the platform gave no curve to say exactly where.' : 'Typical watch time for this account.';
    fix = severity === 'weak' ? 'Import a retention curve (or the 2-second hold) to see where they left; meanwhile test new openings.' : severity === 'good' ? 'Reuse its opening style and pacing in the next brief.' : 'Try a stronger opening or a shorter cut to beat the usual.';
  } else { severity = completion !== null && completion >= 0.3 ? 'good' : 'ok'; verdict = completion !== null ? `${pct(completion)} watched to the end.` : 'Watch-time data is partial.'; fix = 'Add average watch time or a retention curve for a fuller reading.'; }
  return { itemId: i.id, caption: (i.caption ?? '').slice(0, 160), url: i.url, platform: i.platform, publishedAt: i.publishedAt, projectId: i.projectId, projectTitle: i.projectTitle, durationSec: duration, avgWatchSec: avg, holdRate: holdRate !== null ? +holdRate.toFixed(3) : null, completionRate: completion !== null ? +completion.toFixed(3) : null, hold2s: hold2s !== null ? +hold2s.toFixed(3) : null, shareRate: shareRate !== null ? +shareRate.toFixed(4) : null, views, holdIndex: idx, dropAt, halfAt, beat, hookStyle: hookLine ? hookStyle(hookLine) : null, verdict, fix, severity, basis };
}

export interface RetentionSummary {
  posts: number; withData: number; medianHold: number | null; medianHold2s: number | null; medianCompletion: number | null; medianShareRate: number | null;
  /** Where viewers most often leave, by script part. */ leaveAt: { role: BeatRole; n: number }[];
  /** Opening styles ranked by how many viewers they kept at 2–3 s (or by hold when there is no 2-s number). */ hookStyles: { style: string; n: number; medianHold: number }[];
  diagnoses: Diagnosis[]; note: string;
}

export class RetentionService {
  constructor(private db: DB) {}

  /** Store a retention curve for a post (from an export or the API). */
  setCurve(itemId: string, curve: RetentionPoint[] | null) { if (curve) this.db.prepare('UPDATE content_items SET retention=? WHERE id=?').run(JSON.stringify(curve), itemId); }

  private rows(brandId: string) {
    return this.db.prepare(`SELECT c.id, c.caption, c.url, c.platform, c.account_id, c.published_at, c.metrics, c.retention, p.id project_id, p.title project_title,
      (SELECT s.beats FROM creative_scripts s WHERE s.id=p.current_script_id) beats,
      (SELECT a.duration_sec FROM creative_assets a WHERE a.project_id=p.id AND a.slot='video' AND a.status='ready' ORDER BY a.created_at DESC LIMIT 1) final_sec
      FROM content_items c LEFT JOIN content_drafts d ON d.id=c.draft_id LEFT JOIN creative_projects p ON p.id=d.studio_project_id
      WHERE c.brand_id=? ORDER BY c.published_at DESC LIMIT 500`).all(brandId) as Record<string, any>[];
  }

  /** Hold rate (average watch ÷ length) per post, for normalisation against the account's median. */
  static holdOf(m: Record<string, number>, curve: RetentionPoint[] | null): number | null {
    const dur = m.durationSec ?? (curve ? curve.at(-1)!.t : null); if (m.avgWatchSec && dur) return Math.min(1.5, m.avgWatchSec / dur);
    if (curve && curve.length >= 3) { let a = 0; for (let k = 1; k < curve.length; k++) a += ((curve[k].pct + curve[k - 1].pct) / 2) * (curve[k].t - curve[k - 1].t); return dur ? a / dur : null; }
    return null;
  }

  diagnoses(brandId: string): Diagnosis[] {
    const rows = this.rows(brandId);
    const holds = new Map<string, number[]>();
    const parsed = rows.map((r) => { const m = safeJson<Record<string, number>>(r.metrics, {}); const curve = r.retention ? parseCurve(safeJson(r.retention, null)) : null; const acc = r.account_id ?? `platform:${r.platform}`; const h = RetentionService.holdOf(m, curve); if (h !== null) holds.set(acc, [...(holds.get(acc) ?? []), h]); return { r, m, curve, acc }; });
    const out: Diagnosis[] = [];
    for (const { r, m, curve, acc } of parsed) {
      const list = holds.get(acc) ?? []; const beats = r.beats ? safeJson<Beat[]>(r.beats, []) : null;
      const metrics = { ...m }; if (!metrics.durationSec && r.final_sec) metrics.durationSec = Number(r.final_sec);
      const d = diagnose({ id: r.id, caption: r.caption, url: r.url, platform: r.platform, publishedAt: r.published_at, metrics, curve, beats, projectId: r.project_id ?? null, projectTitle: r.project_title ?? null, accountHoldMedian: list.length >= 3 ? median(list) : null });
      if (d) out.push(d);
    }
    return out;
  }

  summary(brandId: string): RetentionSummary {
    const posts = (this.db.prepare('SELECT COUNT(*) n FROM content_items WHERE brand_id=?').get(brandId) as { n: number }).n;
    const ds = this.diagnoses(brandId);
    const med = (xs: (number | null)[]) => { const v = xs.filter((x): x is number => x !== null); return v.length ? +median(v).toFixed(3) : null; };
    const leave = new Map<BeatRole, number>(); for (const d of ds) if (d.beat && d.severity !== 'good') leave.set(d.beat.role, (leave.get(d.beat.role) ?? 0) + 1);
    const styles = new Map<string, number[]>(); for (const d of ds) { const v = d.hold2s ?? d.holdRate; if (d.hookStyle && v !== null) styles.set(d.hookStyle, [...(styles.get(d.hookStyle) ?? []), v]); }
    return {
      posts, withData: ds.length, medianHold: med(ds.map((d) => d.holdRate)), medianHold2s: med(ds.map((d) => d.hold2s)), medianCompletion: med(ds.map((d) => d.completionRate)), medianShareRate: med(ds.map((d) => d.shareRate)),
      leaveAt: [...leave.entries()].map(([role, n]) => ({ role, n })).sort((a, b) => b.n - a.n),
      hookStyles: [...styles.entries()].filter(([, v]) => v.length >= 2).map(([style, v]) => ({ style, n: v.length, medianHold: +median(v).toFixed(3) })).sort((a, b) => b.medianHold - a.medianHold),
      diagnoses: ds.slice(0, 60),
      note: ds.length ? 'Read from the watch-time numbers each platform reports for your own posts. Where people leave is measured; why is Ava’s reading of the script beat on screen at that moment.' : 'No watch-time numbers yet. Connect accounts through Zernio, or import an export with average watch time, completion or a retention curve.',
    };
  }

  /**
   * Lessons for the writers, only from at least 3 posts with watch-time data: where viewers usually leave, and which opening styles
   * kept the most viewers. Empty when there is too little data.
   */
  promptBlock(brandId: string): string {
    const s = this.summary(brandId); if (s.withData < 3) return '';
    const lines: string[] = [];
    if (s.medianHold2s !== null) lines.push(`- Typically ${pct(s.medianHold2s)} of viewers are still watching at 2–3 s (n=${s.withData}).`);
    if (s.medianHold !== null) lines.push(`- Viewers watch ${pct(s.medianHold)} of a video on average.`);
    if (s.leaveAt[0]) lines.push(`- Viewers most often leave during the ${s.leaveAt[0].role} (${s.leaveAt[0].n} post${s.leaveAt[0].n === 1 ? '' : 's'})${s.leaveAt[0].role === 'hook' ? ': the opening must earn the next 2 seconds' : s.leaveAt[0].role === 'setup' ? ': get to the payoff sooner' : ''}.`);
    if (s.hookStyles.length >= 2) lines.push(`- Opening styles by viewers kept: ${s.hookStyles.slice(0, 4).map((h) => `${h.style.replace('_', ' ')} ${pct(h.medianHold)} (n=${h.n})`).join(', ')}.`);
    const weak = s.diagnoses.filter((d) => d.severity === 'weak' && d.beat).slice(0, 2); for (const d of weak) lines.push(`- “${d.caption.slice(0, 70)}”: ${d.verdict}`);
    return lines.length ? `WATCH-TIME LESSONS (measured on this brand's own posts; observational, not proof):\n${lines.join('\n')}` : '';
  }
}
