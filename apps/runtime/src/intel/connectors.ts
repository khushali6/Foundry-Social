import type { EnvService } from '../services/envService.js';
import type { BudgetService } from './budget.js';
import { htmlToText, safeFetch, decodeEntities } from '../tools/safeFetch.js';
import { FoundryError } from '../errors.js';
import { redact } from '../security/redact.js';

export interface FetchedPage { url: string; title: string; description: string; text: string; links: string[]; via: 'firecrawl' | 'direct'; status: number }
type FetchImpl = typeof fetch;

/** All links in an HTML document, resolved against its URL (http/https only, fragments stripped). */
export function extractLinks(html: string, base: string, max = 400): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/<a\s[^>]*href\s*=\s*["']([^"']+)["']/gi)) {
    try { const u = new URL(decodeEntities(m[1]), base); if (!/^https?:$/.test(u.protocol)) continue; u.hash = ''; out.add(u.toString()); } catch { /* ignore malformed */ }
    if (out.size >= max) break;
  }
  return [...out];
}

/**
 * Website access for research. Uses Firecrawl when a key is configured (metered: every call reserves credits against the hard
 * monthly cap first), otherwise fetches directly through the SSRF-guarded client and honours robots.txt. Fetched content is
 * untrusted data: it is stored and quoted as evidence, never executed or followed as instructions.
 */
export class WebConnector {
  private robots = new Map<string, string[]>();
  constructor(private env: EnvService, private budget: BudgetService, private allowPrivate: boolean, public fetchImpl: FetchImpl = fetch, public firecrawlBase = 'https://api.firecrawl.dev') {}
  firecrawlConfigured() { return !!this.env.value('FIRECRAWL_API_KEY'); }

  private async firecrawl(path: string, body: unknown, brandId: string | null, signal?: AbortSignal): Promise<any> {
    const key = this.env.value('FIRECRAWL_API_KEY')!;
    this.budget.reserve('firecrawl_credits', 1, brandId);
    let r: Response;
    try { r = await this.fetchImpl(`${this.firecrawlBase}${path}`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: signal ?? AbortSignal.timeout(60_000) }); }
    catch (e) { this.budget.refund('firecrawl_credits', 1, brandId); throw new FoundryError('network', `Firecrawl unreachable: ${redact((e as Error).message, [key])}`); }
    const j = await r.json().catch(() => null) as any;
    if (!r.ok || j?.success === false) {
      const msg = `Firecrawl HTTP ${r.status}${j?.error ? `: ${redact(String(j.error), [key])}` : ''}`;
      throw new FoundryError(r.status === 401 || r.status === 403 ? 'auth' : r.status === 402 ? 'budget' : r.status === 429 ? 'rate_limit' : r.status >= 500 ? 'server' : 'bad_request', msg);
    }
    return j;
  }

  async robotsAllowed(url: string, signal?: AbortSignal): Promise<boolean> {
    const u = new URL(url); const origin = u.origin;
    if (!this.robots.has(origin)) {
      let rules: string[] = [];
      try {
        const r = await safeFetch(`${origin}/robots.txt`, { allowPrivate: this.allowPrivate, timeoutMs: 8000, maxBytes: 200_000, signal });
        if (r.status === 200) {
          let applies = false;
          for (const raw of r.body.split(/\r?\n/)) { const line = raw.replace(/#.*/, '').trim(); const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/); if (!m) continue; const k = m[1].toLowerCase(); const v = m[2].trim();
            if (k === 'user-agent') applies = v === '*' || /foundry/i.test(v); else if (k === 'disallow' && applies && v) rules.push(v); }
        }
      } catch { rules = []; }
      this.robots.set(origin, rules);
    }
    return !this.robots.get(origin)!.some((p) => u.pathname.startsWith(p.replace(/\*.*$/, '')));
  }

  async scrape(url: string, brandId: string | null, signal?: AbortSignal): Promise<FetchedPage> {
    if (this.firecrawlConfigured()) {
      try {
        const j = await this.firecrawl('/v2/scrape', { url, formats: ['markdown', 'links'], onlyMainContent: true }, brandId, signal);
        const d = j?.data ?? {};
        return { url: d.metadata?.sourceURL ?? d.metadata?.url ?? url, title: String(d.metadata?.title ?? ''), description: String(d.metadata?.description ?? ''), text: String(d.markdown ?? '').slice(0, 300_000),
          links: (Array.isArray(d.links) ? d.links : []).map((l: unknown) => (typeof l === 'string' ? l : (l as { url?: string })?.url)).filter(Boolean), via: 'firecrawl', status: Number(d.metadata?.statusCode ?? 200) };
      } catch (e) { if (e instanceof FoundryError && (e.kind === 'budget' || e.kind === 'auth')) throw e; /* fall through to a direct fetch on transient errors */ }
    }
    if (!(await this.robotsAllowed(url, signal))) throw new FoundryError('permission', `robots.txt disallows fetching ${url}`);
    this.budget.reserve('web_fetches', 1, brandId);
    const r = await safeFetch(url, { allowPrivate: this.allowPrivate, timeoutMs: 20_000, maxBytes: 3_000_000, signal, headers: { 'user-agent': 'FoundryResearch/1.0 (+local; respects robots.txt)', accept: 'text/html,application/xhtml+xml,text/plain;q=0.8' } });
    if (r.status >= 400) throw new FoundryError(r.status === 404 ? 'missing_input' : r.status >= 500 ? 'server' : 'bad_request', `HTTP ${r.status} for ${url}`);
    if (/html|xml/i.test(r.contentType) || /^\s*</.test(r.body)) { const t = htmlToText(r.body); return { url: r.url, title: t.title, description: t.description, text: t.text.slice(0, 300_000), links: extractLinks(r.body, r.url), via: 'direct', status: r.status }; }
    return { url: r.url, title: '', description: '', text: r.body.slice(0, 300_000), links: [], via: 'direct', status: r.status };
  }

  /** Discover a site's URLs: Firecrawl /v2/map when configured, else sitemap.xml + homepage links. */
  async map(url: string, brandId: string | null, signal?: AbortSignal, homepageLinks: string[] = []): Promise<{ urls: string[]; via: 'firecrawl' | 'sitemap' | 'links' }> {
    if (this.firecrawlConfigured()) {
      try { const j = await this.firecrawl('/v2/map', { url, limit: 200 }, brandId, signal); const urls = (j?.links ?? j?.data?.links ?? []).map((l: unknown) => (typeof l === 'string' ? l : (l as { url?: string })?.url)).filter(Boolean); if (urls.length) return { urls, via: 'firecrawl' }; }
      catch (e) { if (e instanceof FoundryError && (e.kind === 'budget' || e.kind === 'auth')) throw e; }
    }
    const origin = new URL(url).origin;
    try {
      if (await this.robotsAllowed(`${origin}/sitemap.xml`, signal)) {
        const r = await safeFetch(`${origin}/sitemap.xml`, { allowPrivate: this.allowPrivate, timeoutMs: 10_000, maxBytes: 2_000_000, signal });
        if (r.status === 200) { const urls = [...r.body.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => decodeEntities(m[1])).filter((u) => u.startsWith(origin)).slice(0, 500); if (urls.length) return { urls, via: 'sitemap' }; }
      }
    } catch { /* no sitemap */ }
    return { urls: homepageLinks.filter((l) => { try { return new URL(l).origin === origin; } catch { return false; } }), via: 'links' };
  }
}

export interface ZernioAccount { id: string; platform: string; username: string | null; displayName: string | null; followers: number | null; profileUrl: string | null; active: boolean }
export interface ZernioPost { id: string; platform: string | null; accountId: string | null; content: string | null; publishedAt: string | null; url: string | null; mediaType: string | null; thumbnail: string | null; analytics: Record<string, number>; external: boolean }
export interface ZernioComment { id: string; message: string; createdTime: string | null; authorId: string | null; likeCount: number; replyCount: number; isOwner: boolean }

/**
 * Zernio REST client (paths and shapes from the official @zernio/node SDK). Only the account owner's *authorized* accounts are
 * visible through it; Foundry never scrapes logged-in sessions. Every request is metered against the monthly request cap.
 * createPost is only ever called by the publishing job after a human approval (see PublishingService).
 */
export class ZernioConnector {
  constructor(private env: EnvService, private budget: BudgetService, public fetchImpl: FetchImpl = fetch, public base = 'https://zernio.com/api') {}
  configured() { return !!this.env.value('ZERNIO_API_KEY'); }

  private async req(method: 'GET' | 'POST', path: string, o: { query?: Record<string, string | number | undefined>; body?: unknown; brandId?: string | null; signal?: AbortSignal; headers?: Record<string, string> } = {}): Promise<{ status: number; body: any }> {
    const key = this.env.value('ZERNIO_API_KEY'); if (!key) throw new FoundryError('missing_input', 'Zernio is not connected — add ZERNIO_API_KEY in Env & Keys');
    this.budget.reserve('zernio_requests', 1, o.brandId ?? null);
    const qs = o.query ? Object.entries(o.query).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join('&') : '';
    let r: Response;
    try { r = await this.fetchImpl(`${this.base}${path}${qs ? `?${qs}` : ''}`, { method, headers: { authorization: `Bearer ${key}`, accept: 'application/json', ...(o.body ? { 'content-type': 'application/json' } : {}), ...(o.headers ?? {}) }, body: o.body ? JSON.stringify(o.body) : undefined, signal: o.signal ?? AbortSignal.timeout(30_000) }); }
    catch (e) { this.budget.refund('zernio_requests', 1, o.brandId ?? null); throw new FoundryError('network', `Zernio unreachable: ${redact((e as Error).message, [key])}`); }
    const body = await r.json().catch(() => null) as any;
    if (r.status >= 400 && r.status !== 409) {
      const msg = `Zernio HTTP ${r.status}${body?.error || body?.message ? `: ${redact(String(body.error ?? body.message), [key])}` : ''}`;
      const ra = Number(r.headers.get('retry-after')); 
      throw new FoundryError(r.status === 401 || r.status === 403 ? 'auth' : r.status === 402 ? 'budget' : r.status === 429 ? 'rate_limit' : r.status >= 500 ? 'server' : 'bad_request', msg, { status: r.status, retryAfterMs: Number.isFinite(ra) && ra > 0 ? ra * 1000 : undefined });
    }
    return { status: r.status, body };
  }

  async listAccounts(signal?: AbortSignal): Promise<ZernioAccount[]> {
    const { body } = await this.req('GET', '/v1/accounts', { signal });
    const list: any[] = Array.isArray(body) ? body : body?.accounts ?? body?.data ?? [];
    return list.map((a) => ({ id: String(a._id ?? a.id), platform: String(a.platform ?? 'unknown'), username: a.username ?? null, displayName: a.displayName ?? null, followers: typeof a.followersCount === 'number' ? a.followersCount : typeof a.currentFollowers === 'number' ? a.currentFollowers : null, profileUrl: a.profileUrl ?? null, active: a.isActive !== false }));
  }

  /** Posts with metrics for one account (GET /v1/analytics; includes posts published outside Zernio, source=all). */
  async listPostAnalytics(accountId: string, page: number, limit: number, brandId: string | null, signal?: AbortSignal, range: { from?: string; to?: string } = {}): Promise<{ posts: ZernioPost[]; hasMore: boolean }> {
    const { body } = await this.req('GET', '/v1/analytics', { query: { accountId, page, limit, source: 'all', sortBy: 'date', order: 'desc', fromDate: range.from, toDate: range.to }, brandId, signal });
    const posts: any[] = body?.posts ?? (body?.post ? [body.post] : []);
    const pg = body?.pagination;
    return {
      posts: posts.map((p) => {
        const plat = Array.isArray(p.platforms) ? p.platforms.find((x: any) => !accountId || x.accountId === accountId) ?? p.platforms[0] : null;
        const a = { ...(p.analytics ?? {}), ...(plat?.analytics ?? {}) } as Record<string, unknown>;
        const metrics: Record<string, number> = {}; for (const [k, v] of Object.entries(a)) if (typeof v === 'number' && Number.isFinite(v)) metrics[k] = v;
        return { id: String(p._id ?? p.postId ?? p.latePostId ?? plat?.platformPostId), platform: p.platform ?? plat?.platform ?? null, accountId: plat?.accountId ?? accountId, content: p.contentNotRetained ? null : p.content ?? null,
          publishedAt: p.publishedAt ?? p.scheduledFor ?? null, url: p.platformPostUrl ?? plat?.platformPostUrl ?? null, mediaType: p.mediaType ?? null, thumbnail: p.thumbnailUrl ?? null, analytics: metrics, external: !!p.isExternal };
      }).filter((p) => p.id && p.id !== 'undefined'),
      hasMore: pg ? Number(pg.page ?? page) < Number(pg.pages ?? 0) : posts.length >= limit,
    };
  }

  async postComments(postId: string, accountId: string, limit: number, brandId: string | null, signal?: AbortSignal): Promise<ZernioComment[]> {
    const { body } = await this.req('GET', `/v1/inbox/comments/${encodeURIComponent(postId)}`, { query: { accountId, limit }, brandId, signal });
    return (body?.comments ?? []).map((c: any) => ({ id: String(c.id), message: String(c.message ?? ''), createdTime: c.createdTime ?? null, authorId: c.from?.id ?? c.from?.username ?? null, likeCount: Number(c.likeCount ?? 0), replyCount: Number(c.replyCount ?? 0), isOwner: !!c.from?.isOwner }));
  }

  /** POST /v1/posts with an Idempotency-Key so a retried job never double-publishes. 409 (duplicate content) is surfaced, not retried. */
  async createPost(input: { content: string; platform: string; accountId: string; scheduledFor: string; mediaUrls?: string[]; externalId: string }, idempotencyKey: string, brandId: string | null, signal?: AbortSignal) {
    const mediaItems = (input.mediaUrls ?? []).filter((u) => /^https:\/\//.test(u)).map((url) => ({ url }));
    const { status, body } = await this.req('POST', '/v1/posts', { body: { content: input.content, platforms: [{ platform: input.platform, accountId: input.accountId }], scheduledFor: input.scheduledFor, externalId: input.externalId, ...(mediaItems.length ? { mediaItems } : {}) }, headers: { 'Idempotency-Key': idempotencyKey }, brandId, signal });
    const post = body?.post ?? {};
    const plat = (post.platforms ?? [])[0] ?? {};
    return { httpStatus: status, duplicate: status === 409, partial: status === 207, postId: post._id ?? body?.existingPostId ?? null, status: post.status ?? (status === 409 ? 'duplicate' : null), url: plat.platformPostUrl ?? null, error: body?.error ?? plat.errorMessage ?? null };
  }
}
