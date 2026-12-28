import fs from 'node:fs';
import path from 'node:path';
import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import type { JobCtx, JobQueue } from './jobs.js';
import type { CreativeStudio } from './studio.js';
import type { PublishingService } from './publishing.js';
import { assemble } from '../media/assembly.js';
import { newId, nowIso, safeJson } from '../util/ids.js';
import { OvelleError } from '../errors.js';
import { normKey } from './text.js';
import { hookStyle } from './history.js';
import { canonicalMetrics, curveAt, parseCurve, postUrl, RetentionService } from './retention.js';

/**
 * Hook tests. The first two seconds decide whether a short video is watched, and nobody can predict which opening wins. A hook test
 * re-cuts a finished video 3–5 times with different openings (free: the same clips and voice-over, edited locally), the owner posts
 * them (themselves, or through Zernio with ONE approval for the whole batch), and once each has enough views Ovelle compares how many
 * viewers each opening kept and turns the winner into the next brief. Never claims a winner without enough views and a clear margin.
 */

export const MIN_VARIANTS = 3, MAX_VARIANTS = 5;
/** Views each variant needs before it is compared. */
export const MIN_VIEWS = 200;
/** How far ahead the winner must be (relative) to be called a winner. */
export const MIN_MARGIN = 0.1;
const KEYS = ['A', 'B', 'C', 'D', 'E'];

export type HookTestStatus = 'rendering' | 'ready' | 'posting' | 'collecting' | 'decided' | 'inconclusive' | 'failed';
export interface HookVariant { key: string; hook: string; source: 'original' | 'alternative' | 'owner'; style: string; file: string | null; draftId: string | null; publishJobId: string | null; contentItemId: string | null; url: string | null; error: string | null }
export interface VariantResult { key: string; hook: string; views: number | null; hold2s: number | null; holdRate: number | null; engagementRate: number | null; enough: boolean }
export interface HookVerdict { metric: 'hold2s' | 'holdRate' | 'engagementRate' | null; winner: string | null; margin: number | null; results: VariantResult[]; summary: string; decidedAt: string }
export interface HookTestDto { id: string; projectId: string; round: number; status: HookTestStatus; variants: HookVariant[]; verdict: HookVerdict | null; nextBrief: string | null; nextProjectId: string | null; approvalId: string | null; error: string | null; createdAt: string; updatedAt: string }

/** Compare variants. Pure, so the rules are tested: enough views on ≥3 variants, one shared metric, a ≥10 % lead. */
export function judgeHooks(rs: VariantResult[]): Omit<HookVerdict, 'decidedAt'> {
  const ready = rs.filter((r) => r.enough);
  if (ready.length < MIN_VARIANTS) return { metric: null, winner: null, margin: null, results: rs, summary: `Waiting for data: ${ready.length} of ${rs.length} openings have ${MIN_VIEWS}+ views (need at least ${MIN_VARIANTS}).` };
  const metric = (['hold2s', 'holdRate', 'engagementRate'] as const).find((m) => ready.every((r) => r[m] !== null)) ?? null;
  if (!metric) return { metric: null, winner: null, margin: null, results: rs, summary: 'The posts have views but no comparable watch-time or engagement numbers yet. Sync again or import the export.' };
  const sorted = [...ready].sort((a, b) => b[metric]! - a[metric]!); const [first, second] = sorted;
  const margin = second[metric]! > 0 ? (first[metric]! - second[metric]!) / second[metric]! : first[metric]! > 0 ? 1 : 0;
  const label = metric === 'hold2s' ? 'still watching at 2–3 s' : metric === 'holdRate' ? 'of the video watched on average' : 'engagement rate';
  const fmt = (v: number) => `${(v * 100).toFixed(metric === 'engagementRate' ? 2 : 0)}%`;
  const table = sorted.map((r) => `${r.key} ${fmt(r[metric]!)}`).join(', ');
  if (margin < MIN_MARGIN) return { metric, winner: null, margin: +margin.toFixed(3), results: rs, summary: `Too close to call: ${table} (${label}). The best is only ${Math.round(margin * 100)}% ahead; it needs ${Math.round(MIN_MARGIN * 100)}%. Test more different openings.` };
  return { metric, winner: first.key, margin: +margin.toFixed(3), results: rs, summary: `Opening ${first.key} won: ${fmt(first[metric]!)} ${label}, ${Math.round(margin * 100)}% ahead of the next best (${table}).` };
}

export class HookTestService {
  constructor(private db: DB, private bus: EventBus, private jobs: JobQueue, private studio: () => CreativeStudio, private publishing: PublishingService) {}

  private dto(r: Record<string, any>): HookTestDto { return { id: r.id, projectId: r.project_id, round: r.round, status: r.status, variants: safeJson<HookVariant[]>(r.variants, []), verdict: safeJson<HookVerdict | null>(r.verdict, null), nextBrief: r.next_brief, nextProjectId: r.next_project_id, approvalId: r.approval_id, error: r.error, createdAt: r.created_at, updatedAt: r.updated_at }; }
  private set(id: string, p: Record<string, unknown>) { const k = Object.keys(p); this.db.prepare(`UPDATE hook_tests SET ${k.map((x) => `${x}=?`).join(',')}, updated_at=? WHERE id=?`).run(...k.map((x) => (x === 'variants' || x === 'verdict') && p[x] !== null && typeof p[x] === 'object' ? JSON.stringify(p[x]) : p[x]), nowIso(), id); const r = this.db.prepare('SELECT brand_id, project_id FROM hook_tests WHERE id=?').get(id) as { brand_id: string; project_id: string } | undefined; if (r) this.bus.emit({ type: 'intel.updated', payload: { brandId: r.brand_id, area: 'hook_tests', projectId: r.project_id } }); }
  get(brandId: string, id: string): HookTestDto { const r = this.db.prepare('SELECT * FROM hook_tests WHERE id=? AND brand_id=?').get(id, brandId) as Record<string, any> | undefined; if (!r) throw new OvelleError('missing_input', 'Hook test not found'); return this.dto(r); }
  list(brandId: string, projectId?: string): HookTestDto[] { return (this.db.prepare(`SELECT * FROM hook_tests WHERE brand_id=? ${projectId ? 'AND project_id=?' : ''} ORDER BY created_at DESC LIMIT 50`).all(...[brandId, ...(projectId ? [projectId] : [])]) as Record<string, any>[]).map((r) => this.dto(r)); }

  /** Openings to test: the video's own, then the concept's best alternative hooks, then the owner's own lines (owner's first when given). */
  candidates(brandId: string, projectId: string, own: string[] = []): { hook: string; source: HookVariant['source'] }[] {
    const p = this.studio().get(brandId, projectId); if (!p.script) throw new OvelleError('bad_request', 'This project has no script');
    const original = (p.script.beats[0]?.onScreen || p.script.beats[0]?.voiceover || '').trim();
    const concept = p.concepts.find((c) => c.status === 'selected');
    const alts = (concept?.hooks ?? []).filter((h) => !h.chosen).sort((a, b) => b.score - a.score).map((h) => h.text.trim());
    const out: { hook: string; source: HookVariant['source'] }[] = []; const seen = new Set<string>();
    const add = (hook: string, source: HookVariant['source']) => { const h = hook.replace(/\s+/g, ' ').trim().slice(0, 120); const k = normKey(h); if (h.length >= 3 && !seen.has(k) && out.length < MAX_VARIANTS) { seen.add(k); out.push({ hook: h, source }); } };
    if (original) add(original, 'original');
    for (const h of own) add(h, 'owner');
    // Prefer alternatives of a different style, so the test compares kinds of opening, not near-copies.
    const styles = new Set(out.map((o) => hookStyle(o.hook))); for (const h of alts) if (!styles.has(hookStyle(h))) { add(h, 'alternative'); styles.add(hookStyle(h)); }
    for (const h of alts) add(h, 'alternative');
    return out;
  }

  create(brandId: string, projectId: string, i: { hooks?: string[] } = {}): HookTestDto {
    this.studio().cutInputs(brandId, projectId); // throws unless the project is a finished video with clips
    const open = this.db.prepare("SELECT id, job_id, status FROM hook_tests WHERE project_id=? AND status IN ('rendering','posting')").get(projectId) as { id: string; job_id: string | null; status: string } | undefined;
    if (open) {
      // A test whose cutting job died (crash past its retries, cancelled) must not block the next one forever.
      const job = open.status === 'rendering' && open.job_id ? this.db.prepare('SELECT status FROM jobs WHERE id=?').get(open.job_id) as { status: string } | undefined : undefined;
      if (job && ['dead', 'failed', 'cancelled', 'succeeded'].includes(job.status)) this.set(open.id, { status: 'failed', error: 'Cutting the versions stopped before it finished' });
      else throw new OvelleError('bad_request', 'A hook test for this video is already being prepared');
    }
    const c = this.candidates(brandId, projectId, (i.hooks ?? []).filter((h) => typeof h === 'string'));
    if (c.length < MIN_VARIANTS) throw new OvelleError('bad_request', `Need at least ${MIN_VARIANTS} different openings: add ${MIN_VARIANTS - c.length} of your own`);
    const round = ((this.db.prepare('SELECT MAX(round) r FROM hook_tests WHERE project_id=?').get(projectId) as { r: number | null }).r ?? 0) + 1;
    const id = newId('hkt'); const now = nowIso();
    const variants: HookVariant[] = c.map((x, k) => ({ key: KEYS[k], hook: x.hook, source: x.source, style: hookStyle(x.hook), file: null, draftId: null, publishJobId: null, contentItemId: null, url: null, error: null }));
    this.db.prepare('INSERT INTO hook_tests (id,brand_id,project_id,round,status,variants,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)').run(id, brandId, projectId, round, 'rendering', JSON.stringify(variants), now, now);
    const job = this.jobs.enqueue({ kind: 'hooktest.render', brandId, payload: { testId: id }, idempotencyKey: `hooktest:${id}`, maxAttempts: 2 });
    this.set(id, { job_id: job.id });
    return this.get(brandId, id);
  }

  /** Job: cut one video per opening from the project's own clips and voice-over (local FFmpeg, no credits). */
  async render(p: { testId: string }, ctx: JobCtx) {
    const r = this.db.prepare('SELECT * FROM hook_tests WHERE id=?').get(p.testId) as Record<string, any> | undefined; if (!r || r.status !== 'rendering') return { skipped: true };
    const t = this.dto(r); const brandId = r.brand_id as string;
    try {
      const c = this.studio().cutInputs(brandId, t.projectId); const script = c.project.script!;
      const variants = [...t.variants];
      for (const v of variants) {
        if (ctx.signal.aborted) throw new Error('aborted');
        ctx.heartbeat();
        const beats = script.beats.map((b, k) => (k === 0 ? { ...b, onScreen: v.hook } : b));
        const out = path.join(c.outDir, `hook-${t.id}-${v.key}.mp4`); fs.mkdirSync(c.outDir, { recursive: true });
        try { const res = await assemble({ ...c.input, beats, width: c.preset.width, height: c.preset.height, durationSec: c.project.request.durationSec ?? 8, out, signal: ctx.signal }); v.file = res.file; v.error = null; }
        catch (e) { if (ctx.signal.aborted) throw e; v.error = (e as Error).message.slice(0, 300); }
      }
      const ok = variants.filter((v) => v.file).length;
      this.set(t.id, { variants, status: ok >= MIN_VARIANTS ? 'ready' : 'failed', error: ok >= MIN_VARIANTS ? null : `Only ${ok} of ${variants.length} versions could be cut` });
      return { rendered: ok };
    } catch (e) {
      if (ctx.signal.aborted) throw e; // cancelled or shutting down: a retry resumes from 'rendering'
      this.set(t.id, { status: 'failed', error: (e as Error).message.slice(0, 400) }); return { failed: true };
    }
  }

  file(brandId: string, id: string, key: string): string { const v = this.get(brandId, id).variants.find((x) => x.key === key); if (!v?.file || !fs.existsSync(v.file)) throw new OvelleError('missing_input', 'This version has no video'); return v.file; }

  /** The owner posted a version themselves: link its URL so its numbers are read when the account syncs (or from an import). */
  link(brandId: string, id: string, key: string, url: string): HookTestDto {
    const t = this.get(brandId, id); const variants = [...t.variants]; const v = variants.find((x) => x.key === key); if (!v) throw new OvelleError('missing_input', 'No such version');
    const norm = postUrl(url); if (!norm) throw new OvelleError('bad_request', 'Paste the https link of the post');
    // One post per version: the same post linked twice would give two versions the same numbers.
    const other = variants.find((x) => x.key !== key && x.url && postUrl(x.url) === norm); if (other) throw new OvelleError('bad_request', `That post is already linked to version ${other.key}`);
    const u = new URL(norm);
    const p = this.studio().get(brandId, t.projectId); const now = nowIso();
    const ex = (this.db.prepare('SELECT id FROM content_items WHERE brand_id=? AND url=?').get(brandId, norm) ?? this.db.prepare('SELECT id FROM content_items WHERE brand_id=? AND url=?').get(brandId, url.trim())) as { id: string } | undefined;
    const ciId = ex?.id ?? newId('ci');
    if (!ex) this.db.prepare("INSERT INTO content_items (id,brand_id,account_id,platform,external_id,url,kind,caption,published_at,source,draft_id,ingested_at,updated_at,metrics) VALUES (?,?,NULL,?,?,?,'video',?,?,'link',?,?,?,'{}')").run(ciId, brandId, p.request.platform, `link:${u.toString()}`.slice(0, 300), u.toString(), `${v.hook}\n\n${p.script?.caption ?? ''}`.slice(0, 2000), now, v.draftId ?? this.variantDraft(brandId, t, v), now, now);
    v.url = u.toString(); v.contentItemId = ciId;
    this.set(id, { variants, status: t.status === 'ready' || t.status === 'posting' ? (variants.every((x) => x.contentItemId || !x.file) ? 'collecting' : t.status) : t.status });
    return this.get(brandId, id);
  }

  /** A draft per version (caption led by its opening), linked to the original project so watch-time diagnosis maps back to its beats. */
  private variantDraft(brandId: string, t: HookTestDto, v: HookVariant, mediaUrl: string | null = null): string {
    if (v.draftId) { if (mediaUrl) this.db.prepare('UPDATE content_drafts SET media_url=?, updated_at=? WHERE id=?').run(mediaUrl, nowIso(), v.draftId); return v.draftId; }
    // The project's draft as the owner left it (creating it only if there is none: toDraft would reset an edited caption).
    const existing = this.db.prepare('SELECT id FROM content_drafts WHERE studio_project_id=? AND brand_id=? AND variant_of IS NULL ORDER BY created_at LIMIT 1').get(t.projectId, brandId) as { id: string } | undefined;
    const base = existing?.id ?? this.studio().toDraft(brandId, t.projectId, null);
    const b = this.db.prepare('SELECT * FROM content_drafts WHERE id=?').get(base) as Record<string, any>;
    const did = newId('drf'); const caption = `${v.hook}\n\n${b.caption}`.slice(0, 6000);
    this.db.prepare("INSERT INTO content_drafts (id,brand_id,campaign_id,concept_id,platform,format,caption,script,shot_list,hashtags,alt_text,media_url,variant_of,author,method,status,studio_project_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'mira','studio','draft',?,?,?)")
      .run(did, brandId, b.campaign_id, b.concept_id, b.platform, b.format, caption, b.script, b.shot_list, b.hashtags, b.alt_text, mediaUrl, base, t.projectId, nowIso(), nowIso());
    v.draftId = did; return did;
  }

  /**
   * Post every version through Zernio, spaced apart, with ONE approval for the whole batch. Each version needs a public https link to
   * its video (Zernio fetches media by URL). Nothing is sent until the owner approves; each post is still checked against the approved
   * fingerprint and sent with its own idempotency key.
   */
  publish(brandId: string, id: string, i: { accountId: string; startAt: string; spacingHours: number; mediaUrls: Record<string, string> }): HookTestDto {
    const t = this.get(brandId, id); if (t.status !== 'ready') throw new OvelleError('bad_request', t.status === 'rendering' ? 'The versions are still being cut' : 'This test has already been posted or linked');
    const start = Date.parse(i.startAt); if (!Number.isFinite(start)) throw new OvelleError('bad_request', 'Invalid start time');
    const gap = Math.max(1, Math.min(72, Number(i.spacingHours) || 24));
    const variants = [...t.variants]; const items: { draftId: string; accountId: string; scheduledFor: string }[] = [];
    for (const [k, v] of variants.filter((x) => x.file).entries()) {
      const url = i.mediaUrls[v.key]; if (!url) throw new OvelleError('bad_request', `Add the public link to version ${v.key}'s video`);
      let u: URL; try { u = new URL(url.trim()); } catch { throw new OvelleError('bad_request', `Version ${v.key}: not a link`); } if (u.protocol !== 'https:') throw new OvelleError('bad_request', `Version ${v.key}: the link must be https`);
      items.push({ draftId: this.variantDraft(brandId, t, v, u.toString()), accountId: i.accountId, scheduledFor: new Date(start + k * gap * 3600_000).toISOString() });
    }
    const batch = this.publishing.requestBatch(brandId, items, `Hook test: ${items.length} openings of “${this.studio().get(brandId, t.projectId).title}”`);
    for (const v of variants) { const j = batch.jobs.find((x) => x.draftId === v.draftId); if (j) v.publishJobId = j.id; }
    this.set(id, { variants, status: 'posting', approval_id: batch.approvalId });
    return this.get(brandId, id);
  }

  /** Read each version's numbers and decide when there is enough data. Runs after syncs and on demand. */
  evaluate(brandId: string, id: string): HookTestDto {
    const t = this.get(brandId, id); if (!['posting', 'collecting', 'decided', 'inconclusive', 'ready'].includes(t.status)) return t;
    const variants = [...t.variants];
    // Posts sent through Zernio become content items when published: pick them up by draft.
    for (const v of variants) if (!v.contentItemId && v.draftId) { const ci = this.db.prepare('SELECT id, url FROM content_items WHERE draft_id=? AND brand_id=?').get(v.draftId, brandId) as { id: string; url: string | null } | undefined; if (ci) { v.contentItemId = ci.id; v.url = ci.url; } }
    const results: VariantResult[] = variants.filter((v) => v.file || v.contentItemId).map((v) => {
      const row = v.contentItemId ? this.db.prepare('SELECT metrics, retention FROM content_items WHERE id=?').get(v.contentItemId) as { metrics: string; retention: string | null } | undefined : undefined;
      const m0 = safeJson<Record<string, number>>(row?.metrics ?? null, {}); const m = { ...m0, ...canonicalMetrics(m0) }; const curve = row?.retention ? parseCurve(safeJson(row.retention, null)) : null;
      const views = m.views ?? m.plays ?? null; /* impressions are not views: never counted toward the minimum */ const eng = (m.likes ?? 0) + (m.comments ?? 0) + (m.shares ?? 0) + (m.saves ?? 0);
      return { key: v.key, hook: v.hook, views, hold2s: m.hold2s ?? m.hold3s ?? (curve ? +curveAt(curve, 2).toFixed(3) : null), holdRate: RetentionService.holdOf(m, curve), engagementRate: views ? +(eng / views).toFixed(4) : null, enough: (views ?? 0) >= MIN_VIEWS };
    });
    const j = judgeHooks(results); const verdict: HookVerdict = { ...j, decidedAt: nowIso() };
    const status: HookTestStatus = j.winner ? 'decided' : j.metric && results.filter((r) => r.enough).length === results.length ? 'inconclusive' : variants.some((v) => v.contentItemId) ? 'collecting' : t.status;
    let nextBrief: string | null = t.nextBrief;
    if (j.winner) {
      const w = variants.find((v) => v.key === j.winner)!; const losers = variants.filter((v) => v.key !== j.winner).map((v) => `“${v.hook}”`).join(', ');
      const p = this.studio().get(brandId, t.projectId);
      nextBrief = `Make the next video about the same subject as “${p.title}”, opening the way the winning hook did: “${w.hook}” (${w.style.replace('_', ' ')} style). ${j.summary} Openings that lost: ${losers}. Keep the opening line under 2 seconds, keep the payoff the opening promises, and try a new angle in the body.`;
    }
    this.set(id, { variants, verdict, status, next_brief: nextBrief });
    return this.get(brandId, id);
  }
  /** Evaluate every open test of a brand (after a sync or import). */
  evaluateAll(brandId: string) { for (const t of this.list(brandId)) if (['posting', 'collecting'].includes(t.status)) { try { this.evaluate(brandId, t.id); } catch { /* next */ } } }

  /** Start the next video from the winner: a new project in "my idea" mode (planning only; production still needs approval). */
  nextRound(brandId: string, id: string): HookTestDto {
    const t = this.get(brandId, id); if (t.status !== 'decided' || !t.nextBrief) throw new OvelleError('bad_request', 'There is no winner yet');
    if (t.nextProjectId) return t;
    const p = this.studio().get(brandId, t.projectId); const r = p.request;
    const np = this.studio().create(brandId, { brief: t.nextBrief.slice(0, 2000), platform: r.platform, preset: r.preset, deliverables: r.deliverables, durationSec: r.durationSec, goal: r.goal, audience: r.audience, products: r.products, mode: 'idea', voice: r.voice, editStyle: r.editStyle, useBrandAssets: r.useBrandAssets, referenceAssetIds: r.referenceAssetIds, musicAssetId: r.musicAssetId, ugc: r.ugc, theme: r.theme, shots: r.shots, providerPrefs: r.providerPrefs, idempotencyKey: `hooktest-next:${t.id}` });
    this.set(id, { next_project_id: np.id });
    return this.get(brandId, id);
  }
}
