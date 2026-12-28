import type { ContentItemDto, SocialAccountDto } from '@ovelle/shared';
import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import type { JobCtx, JobQueue } from './jobs.js';
import type { ZernioConnector } from './connectors.js';
import type { BudgetService } from './budget.js';
import type { CommentService } from './comments.js';
import type { PerformanceService } from './performance.js';
import { newId, nowIso, safeJson } from '../util/ids.js';
import { OvelleError } from '../errors.js';
import { toCsv } from './text.js';
import { canonicalMetrics, parseCurve, postUrl, type RetentionService } from './retention.js';

const PLATFORM_HOSTS: [RegExp, string][] = [[/(^|\.)instagram\.com$/, 'instagram'], [/(^|\.)tiktok\.com$/, 'tiktok'], [/(^|\.)youtube\.com$|(^|\.)youtu\.be$/, 'youtube'], [/(^|\.)(twitter|x)\.com$/, 'twitter'],
  [/(^|\.)facebook\.com$/, 'facebook'], [/(^|\.)linkedin\.com$/, 'linkedin'], [/(^|\.)threads\.net$/, 'threads'], [/(^|\.)pinterest\.[a-z.]+$/, 'pinterest']];
const RESERVED = new Set(['share', 'sharer', 'intent', 'watch', 'embed', 'p', 'reel', 'reels', 'explore', 'hashtag', 'search', 'channel', 'c', 'company', 'in', 'pages', 'login', 'signup', 'help', 'about', 'privacy', 'legal', 'tv', 'stories', 'plugins', 'dialog', 'home', 'results', 'playlist', 'shorts', 'feed', 'groups']);

/** Recognise a public social profile link (not a post, share or login link). */
export function parseSocialProfile(url: string): { platform: string; handle: string; url: string } | null {
  let u: URL; try { u = new URL(url); } catch { return null; }
  const host = u.hostname.toLowerCase(); const plat = PLATFORM_HOSTS.find(([re]) => re.test(host))?.[1]; if (!plat) return null;
  const parts = u.pathname.split('/').filter(Boolean); if (!parts.length) return null;
  let h = parts[0]; if (plat === 'youtube' && (h === 'c' || h === 'channel' || h === 'user') && parts[1]) h = parts[1]; else if (plat === 'linkedin' && h === 'company' && parts[1]) h = parts[1];
  if (RESERVED.has(h.toLowerCase()) && !(plat === 'linkedin' && parts[0] === 'company')) return null;
  h = h.replace(/^@/, ''); if (!/^[\w.\-]{2,60}$/.test(h)) return null;
  return { platform: plat, handle: h.toLowerCase(), url: `${u.origin}/${parts[0] === 'company' || parts[0] === 'c' || parts[0] === 'channel' ? `${parts[0]}/` : ''}${parts[0] === 'company' || parts[0] === 'c' || parts[0] === 'channel' ? h : parts[0]}` };
}
const kindOf = (mediaType: string | null, platform: string | null) => { const m = (mediaType ?? '').toLowerCase(); if (m === 'video') return platform === 'youtube' ? 'video' : 'short_video'; if (m === 'carousel') return 'carousel'; if (m === 'image' || m === 'gif') return 'image'; if (m === 'document') return 'document'; return m || 'text'; };

/** Minimal RFC-4180 CSV parser (quoted fields, escaped quotes, CRLF). */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = []; let row: string[] = []; let cell = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true; else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows.filter((r) => r.some((x) => x.trim())); if (!head) return [];
  const keys = head.map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])));
}

/**
 * Social accounts and the content library. Only accounts the owner has authorized in Zernio are ingested; profiles found on a
 * website are recorded as "discovered" and never scraped. Each Zernio account can belong to one brand only, so data never mixes.
 */
export class SocialService {
  constructor(private db: DB, private bus: EventBus, private zernio: ZernioConnector, private budget: BudgetService, private jobs: JobQueue, private comments: CommentService, private perf: PerformanceService, private retention?: RetentionService) {}

  private adto(r: Record<string, any>): SocialAccountDto { return { id: r.id, brandId: r.brand_id, platform: r.platform, handle: r.handle, url: r.url, source: r.source, zernioAccountId: r.zernio_account_id, authorized: !!r.authorized, displayName: r.display_name, followers: r.followers, status: r.status, lastSyncedAt: r.last_synced_at, syncError: r.sync_error, contentItems: r.items ?? 0 }; }
  accounts(brandId: string): SocialAccountDto[] { return (this.db.prepare('SELECT a.*, (SELECT COUNT(*) FROM content_items c WHERE c.account_id=a.id) items FROM social_accounts a WHERE a.brand_id=? ORDER BY a.authorized DESC, a.platform').all(brandId) as Record<string, any>[]).map((r) => this.adto(r)); }
  account(brandId: string, id: string): SocialAccountDto { const r = this.db.prepare('SELECT * FROM social_accounts WHERE id=? AND brand_id=?').get(id, brandId) as Record<string, any> | undefined; if (!r) throw new OvelleError('missing_input', 'Account not found'); return this.adto(r); }

  addDiscovered(brandId: string, p: { platform: string; handle: string; url: string }, source: 'website' | 'manual' = 'website'): SocialAccountDto {
    const ex = this.db.prepare('SELECT * FROM social_accounts WHERE brand_id=? AND platform=? AND handle=?').get(brandId, p.platform, p.handle.toLowerCase()) as Record<string, any> | undefined;
    if (ex) return this.adto(ex);
    const id = newId('soc');
    this.db.prepare('INSERT INTO social_accounts (id,brand_id,platform,handle,url,source,authorized,status,created_at) VALUES (?,?,?,?,?,?,0,?,?)').run(id, brandId, p.platform, p.handle.toLowerCase(), p.url, source, 'discovered', nowIso());
    return this.account(brandId, id);
  }
  remove(brandId: string, id: string) { this.account(brandId, id); this.db.prepare('DELETE FROM social_accounts WHERE id=? AND brand_id=?').run(id, brandId); }

  /** Connected Zernio accounts, annotated with the brand each is linked to (if any). */
  async connectedAccounts(signal?: AbortSignal) {
    const list = await this.zernio.listAccounts(signal);
    return list.map((a) => { const l = this.db.prepare('SELECT brand_id, id FROM social_accounts WHERE zernio_account_id=?').get(a.id) as { brand_id: string; id: string } | undefined; return { ...a, linkedBrandId: l?.brand_id ?? null, linkedAccountId: l?.id ?? null }; });
  }
  async link(brandId: string, zernioAccountId: string): Promise<SocialAccountDto> {
    const other = this.db.prepare('SELECT brand_id FROM social_accounts WHERE zernio_account_id=? AND brand_id!=?').get(zernioAccountId, brandId) as { brand_id: string } | undefined;
    if (other) throw new OvelleError('bad_request', 'That account is already linked to another brand. Unlink it there first — accounts are never shared between brands.');
    const a = (await this.zernio.listAccounts()).find((x) => x.id === zernioAccountId); if (!a) throw new OvelleError('missing_input', 'Account not found in your Zernio workspace');
    const handle = (a.username ?? a.displayName ?? a.id).replace(/^@/, '').toLowerCase();
    const ex = this.db.prepare('SELECT id FROM social_accounts WHERE brand_id=? AND platform=? AND handle=?').get(brandId, a.platform, handle) as { id: string } | undefined;
    if (ex) this.db.prepare("UPDATE social_accounts SET source='zernio', zernio_account_id=?, authorized=1, display_name=?, followers=?, url=COALESCE(?,url), status='connected' WHERE id=?").run(a.id, a.displayName, a.followers, a.profileUrl, ex.id);
    else this.db.prepare("INSERT INTO social_accounts (id,brand_id,platform,handle,url,source,zernio_account_id,authorized,display_name,followers,status,created_at) VALUES (?,?,?,?,?,'zernio',?,1,?,?,'connected',?)").run(newId('soc'), brandId, a.platform, handle, a.profileUrl, a.id, a.displayName, a.followers, nowIso());
    this.bus.emit({ type: 'intel.updated', payload: { brandId, area: 'social' } });
    return this.accounts(brandId).find((x) => x.zernioAccountId === a.id)!;
  }
  unlink(brandId: string, id: string) { this.account(brandId, id); this.db.prepare("UPDATE social_accounts SET authorized=0, zernio_account_id=NULL, status='unlinked' WHERE id=?").run(id); return this.account(brandId, id); }

  enqueueSync(brandId: string, accountId?: string) {
    if (!this.zernio.configured()) throw new OvelleError('missing_input', 'Zernio is not connected — add ZERNIO_API_KEY in Env & Keys, or import a CSV export instead.');
    return this.jobs.enqueue({ kind: 'social.sync', brandId, payload: { brandId, accountId: accountId ?? null }, idempotencyKey: `sync:${brandId}:${accountId ?? 'all'}:${Math.floor(Date.now() / 60_000)}`, maxAttempts: 4 });
  }

  /** Job handler: page through each authorized account's posts (checkpointed per account+page), snapshot metrics, then fetch comments. */
  async sync(p: { brandId: string; accountId: string | null; platforms?: string[]; from?: string; to?: string }, ctx: JobCtx) {
    const s = this.budget.settings();
    const accounts = this.accounts(p.brandId).filter((a) => a.authorized && a.zernioAccountId && (!p.accountId || a.id === p.accountId) && (!p.platforms?.length || p.platforms.includes(a.platform)));
    const cp = ctx.checkpoint<{ done: string[]; page: Record<string, number> }>() ?? { done: [], page: {} };
    let posts = 0; let commentsAdded = 0; const errors: string[] = [];
    for (const a of accounts) {
      if (cp.done.includes(a.id)) continue;
      try {
        let page = cp.page[a.id] ?? 1; let count = 0;
        for (;;) {
          ctx.signal.throwIfAborted();
          const { posts: batch, hasMore } = await this.zernio.listPostAnalytics(a.zernioAccountId!, page, 50, p.brandId, ctx.signal, { from: p.from, to: p.to });
          for (const z of batch) { this.upsertItem(p.brandId, a, z); count++; }
          posts += batch.length; page++; cp.page[a.id] = page; ctx.saveCheckpoint(cp);
          if (!hasMore || !batch.length || count >= s.maxPostsPerSync) break;
        }
        // comments for the most recent posts that have any
        const items = this.db.prepare("SELECT id, external_id FROM content_items WHERE account_id=? AND COALESCE(json_extract(metrics,'$.comments'),0)>0 ORDER BY published_at DESC LIMIT 30").all(a.id) as { id: string; external_id: string }[];
        for (const it of items) {
          ctx.signal.throwIfAborted();
          try { const c = await this.zernio.postComments(it.external_id, a.zernioAccountId!, s.maxCommentsPerPost, p.brandId, ctx.signal); commentsAdded += this.comments.ingest(p.brandId, it.id, c.map((x) => ({ externalId: x.id, text: x.message, authorId: x.authorId, likeCount: x.likeCount, createdTime: x.createdTime, isOwner: x.isOwner }))).added; }
          catch (e) { if (e instanceof OvelleError && (e.kind === 'budget' || e.kind === 'auth')) throw e; errors.push(`comments for ${it.external_id}: ${(e as Error).message}`); }
        }
        this.db.prepare("UPDATE social_accounts SET last_synced_at=?, sync_error=NULL, status=CASE WHEN status='needs_reconnect' THEN 'connected' ELSE status END WHERE id=?").run(nowIso(), a.id);
      } catch (e) {
        if (ctx.signal.aborted) throw e;
        this.db.prepare('UPDATE social_accounts SET sync_error=? WHERE id=?').run((e as Error).message.slice(0, 500), a.id); errors.push(`${a.platform}/${a.handle}: ${(e as Error).message}`);
        if (e instanceof OvelleError && (e.kind === 'budget' || e.kind === 'auth')) { cp.done.push(a.id); ctx.saveCheckpoint(cp); continue; }
        throw e;
      }
      cp.done.push(a.id); ctx.saveCheckpoint(cp);
    }
    this.perf.normalize(p.brandId);
    if (commentsAdded) this.comments.recomputeThemes(p.brandId);
    this.bus.emit({ type: 'intel.updated', payload: { brandId: p.brandId, area: 'content' } });
    return { accounts: accounts.length, posts, commentsAdded, errors };
  }

  private upsertItem(brandId: string, a: SocialAccountDto, z: { retention?: unknown[] | null; id: string; platform: string | null; content: string | null; publishedAt: string | null; url: string | null; mediaType: string | null; thumbnail: string | null; analytics: Record<string, number> }) {
    const platform = z.platform ?? a.platform; const now = nowIso();
    z = { ...z, analytics: { ...z.analytics, ...canonicalMetrics(z.analytics) } };
    let ex = this.db.prepare('SELECT id FROM content_items WHERE brand_id=? AND platform=? AND external_id=?').get(brandId, platform, z.id) as { id: string } | undefined;
    // A post the owner linked by its URL (hook tests, manual posting) becomes the synced post instead of a second copy.
    if (!ex && z.url) { const linked = this.db.prepare("SELECT id FROM content_items WHERE brand_id=? AND platform=? AND source='link' AND url IN (?,?)").get(brandId, platform, z.url, postUrl(z.url) ?? z.url) as { id: string } | undefined; if (linked) { this.db.prepare("UPDATE content_items SET external_id=?, account_id=?, source='zernio' WHERE id=?").run(z.id, a.id, linked.id); ex = linked; } }
    const id = ex?.id ?? newId('ci');
    if (ex) this.db.prepare('UPDATE content_items SET url=COALESCE(?,url), caption=COALESCE(?,caption), published_at=COALESCE(?,published_at), metrics=?, thumbnail=COALESCE(?,thumbnail), updated_at=? WHERE id=?').run(z.url, z.content, z.publishedAt, JSON.stringify(z.analytics), z.thumbnail, now, id);
    else this.db.prepare("INSERT INTO content_items (id,brand_id,account_id,platform,external_id,url,kind,caption,published_at,metrics,thumbnail,source,ingested_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,'zernio',?,?)")
      .run(id, brandId, a.id, platform, z.id, z.url, kindOf(z.mediaType, platform), z.content, z.publishedAt, JSON.stringify(z.analytics), z.thumbnail, now, now);
    this.perf.snapshot(brandId, id, z.analytics, 'zernio');
    const curve = parseCurve((z as { retention?: unknown }).retention ?? null); if (curve) this.retention?.setCurve(id, curve);
  }

  /** No-API path: import the owner's own export (CSV) of posts and metrics. */
  importCsv(brandId: string, csv: string): { imported: number; skipped: number; errors: string[] } {
    const rows = parseCsv(csv); let imported = 0; let skipped = 0; const errors: string[] = [];
    const num = (v: string | undefined) => { const n = Number(String(v ?? '').replace(/[,\s]/g, '')); return Number.isFinite(n) && v !== '' && v !== undefined ? n : undefined; };
    rows.forEach((r, i) => {
      const platform = (r.platform ?? '').toLowerCase().trim(); const caption = r.caption ?? r.text ?? r.content ?? '';
      if (!platform || (!r.url && !r.id && !caption)) { skipped++; errors.push(`row ${i + 2}: needs platform and url/id/caption`); return; }
      const metrics: Record<string, number> = {}; for (const k of ['views', 'reach', 'impressions', 'likes', 'comments', 'shares', 'saves', 'reposts']) { const v = num(r[k]); if (v !== undefined) metrics[k] = v; }
      // Watch time, whatever the export calls it (average watch time, watched full video, total play time, duration…).
      const skip = new Set(['platform', 'caption', 'text', 'content', 'url', 'id', 'published_at', 'date', 'kind', 'type', 'retention_curve', 'retention', 'campaign']);
      const extra = canonicalMetrics(Object.fromEntries(Object.entries(r).filter(([k]) => !skip.has(k))));
      for (const k of ['avgWatchSec', 'completionRate', 'watchTimeSec', 'durationSec', 'hold2s', 'hold3s', 'replays']) if (extra[k] !== undefined) metrics[k] = extra[k];
      if (metrics.shares === undefined && extra.shares !== undefined) metrics.shares = extra.shares; if (metrics.views === undefined && extra.views !== undefined) metrics.views = extra.views;
      if (!metrics.avgWatchSec && metrics.watchTimeSec && metrics.views) metrics.avgWatchSec = +(metrics.watchTimeSec / metrics.views).toFixed(2);
      const curve = parseCurve(r.retention_curve ?? r.retention ?? '');
      const ext = r.id || r.url || `import:${i}:${caption.slice(0, 40)}`; const now = nowIso();
      const published = r.published_at || r.date || null; const pub = published && !Number.isNaN(Date.parse(published)) ? new Date(published).toISOString() : null;
      const ex = (this.db.prepare('SELECT id FROM content_items WHERE brand_id=? AND platform=? AND external_id=?').get(brandId, platform, ext) ?? (r.url ? this.db.prepare("SELECT id FROM content_items WHERE brand_id=? AND platform=? AND source='link' AND url IN (?,?)").get(brandId, platform, r.url, postUrl(r.url) ?? r.url) : undefined)) as { id: string } | undefined;
      const id = ex?.id ?? newId('ci');
      if (ex) this.db.prepare('UPDATE content_items SET metrics=?, caption=?, updated_at=? WHERE id=?').run(JSON.stringify(metrics), caption, now, id);
      else this.db.prepare("INSERT INTO content_items (id,brand_id,platform,external_id,url,kind,caption,published_at,metrics,source,ingested_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,'import',?,?)").run(id, brandId, platform, ext, r.url || null, (r.kind || r.type || 'unknown').toLowerCase(), caption, pub, JSON.stringify(metrics), now, now);
      this.perf.snapshot(brandId, id, metrics, 'import'); if (curve) this.retention?.setCurve(id, curve); imported++;
    });
    this.perf.normalize(brandId);
    this.bus.emit({ type: 'intel.updated', payload: { brandId, area: 'content' } });
    return { imported, skipped, errors: errors.slice(0, 20) };
  }

  private idto(r: Record<string, any>): ContentItemDto { return { id: r.id, brandId: r.brand_id, accountId: r.account_id, platform: r.platform, externalId: r.external_id, url: r.url, kind: r.kind, caption: r.caption, publishedAt: r.published_at, metrics: safeJson(r.metrics, {}), normalized: safeJson(r.normalized, {}), thumbnail: r.thumbnail, mediaAssetId: r.media_asset_id, source: r.source, campaignId: r.campaign_id, comments: r.ncomments ?? 0, analysisId: r.analysis_id ?? null }; }
  library(brandId: string, f: { platform?: string; kind?: string; accountId?: string; q?: string; from?: string; to?: string; perf?: string; campaignId?: string; sort?: string; order?: string; page?: number; pageSize?: number } = {}): { items: ContentItemDto[]; total: number; page: number; pageSize: number } {
    const w = ['c.brand_id=?']; const a: unknown[] = [brandId];
    if (f.platform) { w.push('c.platform=?'); a.push(f.platform); }
    if (f.kind) { w.push('c.kind=?'); a.push(f.kind); }
    if (f.accountId) { w.push('c.account_id=?'); a.push(f.accountId); }
    if (f.q) { w.push('c.caption LIKE ?'); a.push(`%${f.q.replace(/[%_]/g, '')}%`); }
    if (f.perf === 'above') w.push("json_extract(c.normalized,'$.engagementIndex')>=1.2"); else if (f.perf === 'below') w.push("json_extract(c.normalized,'$.engagementIndex')<=0.8");
    if (f.campaignId) { w.push('c.campaign_id=?'); a.push(f.campaignId); }
    if (f.from) { w.push('c.published_at>=?'); a.push(f.from); }
    if (f.to) { w.push('c.published_at<=?'); a.push(f.to); }
    const sortCol = ({ date: 'c.published_at', views: "COALESCE(json_extract(c.metrics,'$.views'),0)", likes: "COALESCE(json_extract(c.metrics,'$.likes'),0)", comments: "COALESCE(json_extract(c.metrics,'$.comments'),0)", index: "COALESCE(json_extract(c.normalized,'$.engagementIndex'),-1)" } as Record<string, string>)[f.sort ?? 'date'] ?? 'c.published_at';
    const order = f.order === 'asc' ? 'ASC' : 'DESC'; const size = Math.min(200, Math.max(1, f.pageSize ?? 24)); const page = Math.max(1, f.page ?? 1);
    const total = (this.db.prepare(`SELECT COUNT(*) n FROM content_items c WHERE ${w.join(' AND ')}`).get(...a) as { n: number }).n;
    const rows = this.db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM comment_records r WHERE r.content_item_id=c.id) ncomments, (SELECT v.id FROM video_analyses v WHERE v.media_asset_id=c.media_asset_id ORDER BY v.created_at DESC LIMIT 1) analysis_id FROM content_items c WHERE ${w.join(' AND ')} ORDER BY ${sortCol} ${order} NULLS LAST LIMIT ? OFFSET ?`).all(...a, size, (page - 1) * size) as Record<string, any>[];
    return { items: rows.map((r) => this.idto(r)), total, page, pageSize: size };
  }
  item(brandId: string, id: string): ContentItemDto { const r = this.db.prepare('SELECT c.*, (SELECT COUNT(*) FROM comment_records r WHERE r.content_item_id=c.id) ncomments, (SELECT v.id FROM video_analyses v WHERE v.media_asset_id=c.media_asset_id ORDER BY v.created_at DESC LIMIT 1) analysis_id FROM content_items c WHERE c.id=? AND c.brand_id=?').get(id, brandId) as Record<string, any> | undefined; if (!r) throw new OvelleError('missing_input', 'Content item not found'); return this.idto(r); }
  exportCsv(brandId: string, f: Parameters<SocialService['library']>[1] = {}) {
    const { items } = this.library(brandId, { ...f, page: 1, pageSize: 200 });
    const all: ContentItemDto[] = [...items]; for (let p = 2; all.length < 10_000; p++) { const more = this.library(brandId, { ...f, page: p, pageSize: 200 }).items; if (!more.length) break; all.push(...more); }
    return toCsv(all.map((i) => ({ id: i.id, platform: i.platform, kind: i.kind, published_at: i.publishedAt, url: i.url, caption: i.caption, ...i.metrics, engagement_index: i.normalized.engagementIndex ?? '', source: i.source })));
  }
}
