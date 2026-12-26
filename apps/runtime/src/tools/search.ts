import { OvelleError } from '../errors.js';
import { decodeEntities, safeFetch } from './safeFetch.js';
import type { SettingsService } from '../services/settings.js';

export interface SearchResult { title: string; url: string; snippet: string }
export interface SearchProvider { search(query: string, max: number, signal?: AbortSignal): Promise<SearchResult[]> }

export function parseDuckDuckGoHtml(html: string, max: number): SearchResult[] {
  const out: SearchResult[] = [];
  const re = /<a[^>]+class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>([\s\S]*?)(?=<a[^>]+class="[^"]*result__a|$)/gi;
  for (const m of html.matchAll(re)) {
    let href = decodeEntities(m[1]);
    const uddg = href.match(/[?&]uddg=([^&]+)/); if (uddg) href = decodeURIComponent(uddg[1]);
    if (href.startsWith('//')) href = `https:${href}`;
    if (!/^https?:\/\//.test(href) || /duckduckgo\.com\/y\.js/.test(href)) continue;
    const snip = m[3].match(/class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|td|div)>/i)?.[1] ?? '';
    out.push({ title: decodeEntities(m[2].replace(/<[^>]+>/g, '').trim()), url: href, snippet: decodeEntities(snip.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()) });
    if (out.length >= max) break;
  }
  return out;
}

/** DuckDuckGo Lite results (a separate endpoint, often still answering when the HTML one rate-limits). */
export function parseDuckDuckGoLite(html: string, max: number): SearchResult[] {
  const out: SearchResult[] = [];
  const links = [...html.matchAll(/<a[^>]+href="([^"]+)"[^>]*class=['"]result-link['"][^>]*>([\s\S]*?)<\/a>|<a[^>]+class=['"]result-link['"][^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)];
  const snips = [...html.matchAll(/<td[^>]+class=['"]result-snippet['"][^>]*>([\s\S]*?)<\/td>/gi)].map((m) => decodeEntities(m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()));
  for (const [i, m] of links.entries()) {
    let href = decodeEntities(m[1] ?? m[3] ?? ''); const uddg = href.match(/[?&]uddg=([^&]+)/); if (uddg) href = decodeURIComponent(uddg[1]);
    if (href.startsWith('//')) href = `https:${href}`;
    if (!/^https?:\/\//.test(href) || /duckduckgo\.com/.test(href)) continue;
    out.push({ title: decodeEntities((m[2] ?? m[4] ?? '').replace(/<[^>]+>/g, '').trim()), url: href, snippet: snips[i] ?? '' });
    if (out.length >= max) break;
  }
  return out;
}
const STOP = new Set(['what', 'people', 'say', 'says', 'saying', 'reddit', 'tiktok', 'instagram', 'youtube', 'the', 'a', 'an', 'and', 'or', 'of', 'for', 'to', 'in', 'on', 'about', 'how', 'why', 'is', 'are', 'with', 'vs', 'best', 'review', 'reviews']);
/** A short keyword query for engines that match every word (Wikipedia, Reddit). */
export function keywords(q: string, n = 4) { return q.toLowerCase().replace(/["'“”]/g, ' ').split(/[^a-z0-9-]+/).filter((w) => w.length > 2 && !STOP.has(w)).slice(0, n).join(' '); }

/** run() resolves null when the engine cannot handle this query (e.g. no keywords left): skipped, not an empty answer. */
type Engine = { id: string; label: string; run: (q: string, max: number, signal?: AbortSignal) => Promise<SearchResult[] | null> };
/**
 * Web search with automatic fallback: the provider chosen in Settings first, then every other one that is usable (Brave / Tavily
 * with a key, SearXNG with a URL), then the free ones that need no key: DuckDuckGo (two endpoints), Wikipedia and Reddit. A provider
 * that rate-limits or fails is skipped for a while and the next one answers, so one blocked engine does not leave research empty.
 * Results are real links from whichever engine answered; nothing is made up when all of them fail.
 */
export class SearchService implements SearchProvider {
  override?: SearchProvider;
  /** provider id → time until which it is skipped after a rate limit or failure. */
  private resting = new Map<string, number>();
  lastEngine: string | null = null;
  constructor(private settings: SettingsService, private keys: { brave: () => string | null; tavily: () => string | null; allowPrivateNetworks: boolean }) {}

  engines(): Engine[] {
    const s = this.settings.get(); const brave = this.keys.brave(); const tavily = this.keys.tavily();
    const all: Engine[] = [];
    if (brave) all.push({ id: 'brave', label: 'Brave', run: async (query, max, signal) => {
      const r = await safeFetch(`https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${max}`, { headers: { 'x-subscription-token': brave, accept: 'application/json' }, signal });
      if (r.status >= 400) throw new OvelleError(r.status === 429 ? 'rate_limit' : 'tool_failure', `Brave search HTTP ${r.status}`);
      return ((JSON.parse(r.body).web?.results ?? []) as any[]).slice(0, max).map((x) => ({ title: x.title, url: x.url, snippet: decodeEntities(String(x.description ?? '').replace(/<[^>]+>/g, '')) }));
    } });
    if (tavily) all.push({ id: 'tavily', label: 'Tavily', run: async (query, max, signal) => {
      const r = await safeFetch('https://api.tavily.com/search', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${tavily}` }, body: JSON.stringify({ query, max_results: max }), signal });
      if (r.status >= 400) throw new OvelleError(r.status === 429 ? 'rate_limit' : 'tool_failure', `Tavily HTTP ${r.status}`);
      return ((JSON.parse(r.body).results ?? []) as any[]).slice(0, max).map((x) => ({ title: x.title, url: x.url, snippet: x.content ?? '' }));
    } });
    if (s.searchBaseUrl) all.push({ id: 'searxng', label: 'SearXNG', run: async (query, max, signal) => {
      const r = await safeFetch(`${s.searchBaseUrl!.replace(/\/+$/, '')}/search?q=${encodeURIComponent(query)}&format=json`, { allowPrivate: this.keys.allowPrivateNetworks || /^https?:\/\/(localhost|127\.|192\.168\.|10\.)/.test(s.searchBaseUrl!), signal });
      if (r.status >= 400) throw new OvelleError(r.status === 429 ? 'rate_limit' : 'tool_failure', `SearXNG HTTP ${r.status}`);
      return ((JSON.parse(r.body).results ?? []) as any[]).slice(0, max).map((x) => ({ title: x.title, url: x.url, snippet: x.content ?? '' }));
    } });
    all.push({ id: 'duckduckgo', label: 'DuckDuckGo', run: async (query, max, signal) => {
      const r = await safeFetch('https://html.duckduckgo.com/html/', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `q=${encodeURIComponent(query)}`, signal });
      if (r.status === 202 || r.status === 429 || /anomaly|captcha|unusual traffic/i.test(r.body.slice(0, 4000))) throw new OvelleError('rate_limit', 'DuckDuckGo is rate-limiting this client', { retryAfterMs: 60_000 });
      if (r.status >= 400) throw new OvelleError('tool_failure', `DuckDuckGo HTTP ${r.status}`);
      return parseDuckDuckGoHtml(r.body, max);
    } });
    all.push({ id: 'duckduckgo_lite', label: 'DuckDuckGo Lite', run: async (query, max, signal) => {
      const r = await safeFetch('https://lite.duckduckgo.com/lite/', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `q=${encodeURIComponent(query)}`, signal });
      if (r.status === 202 || r.status === 429 || /anomaly|captcha|unusual traffic/i.test(r.body.slice(0, 4000))) throw new OvelleError('rate_limit', 'DuckDuckGo Lite is rate-limiting this client', { retryAfterMs: 60_000 });
      if (r.status >= 400) throw new OvelleError('tool_failure', `DuckDuckGo Lite HTTP ${r.status}`);
      return parseDuckDuckGoLite(r.body, max);
    } });
    all.push({ id: 'wikipedia', label: 'Wikipedia', run: async (query, max, signal) => {
      const q = keywords(query, 3); if (!q) return null;
      const r = await safeFetch(`https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=${Math.min(max, 10)}&srsearch=${encodeURIComponent(q)}`, { headers: { accept: 'application/json' }, signal });
      if (r.status >= 400) throw new OvelleError(r.status === 429 ? 'rate_limit' : 'tool_failure', `Wikipedia HTTP ${r.status}`);
      return ((JSON.parse(r.body).query?.search ?? []) as any[]).slice(0, max).map((x) => ({ title: String(x.title), url: `https://en.wikipedia.org/wiki/${encodeURIComponent(String(x.title).replace(/ /g, '_'))}`, snippet: decodeEntities(String(x.snippet ?? '').replace(/<[^>]+>/g, '')) }));
    } });
    all.push({ id: 'reddit', label: 'Reddit', run: async (query, max, signal) => {
      const q = keywords(query, 4); if (!q) return null;
      const r = await safeFetch(`https://www.reddit.com/search.json?q=${encodeURIComponent(q)}&limit=${Math.min(max, 10)}&sort=relevance&type=link`, { headers: { accept: 'application/json', 'user-agent': 'Ovelle research (web search fallback)' }, signal });
      if (r.status === 429) throw new OvelleError('rate_limit', 'Reddit is rate-limiting this client', { retryAfterMs: 60_000 });
      if (r.status >= 400) throw new OvelleError('tool_failure', `Reddit HTTP ${r.status}`);
      return ((JSON.parse(r.body).data?.children ?? []) as any[]).map((c) => c.data).filter((d) => d?.permalink).slice(0, max).map((d) => ({ title: String(d.title ?? ''), url: `https://www.reddit.com${d.permalink}`, snippet: String(d.selftext ?? '').replace(/\s+/g, ' ').slice(0, 300) }));
    } });
    const chosen = all.findIndex((e) => e.id === s.searchProvider);
    return chosen > 0 ? [all[chosen], ...all.filter((_, i) => i !== chosen)] : all;
  }

  async search(query: string, max = 8, signal?: AbortSignal): Promise<SearchResult[]> {
    if (this.override) return this.override.search(query, max, signal);
    const s = this.settings.get(); const errors: string[] = []; let answered = false;
    if (s.searchProvider === 'brave' && !this.keys.brave()) errors.push('Brave is selected but has no key (Env tab)');
    if (s.searchProvider === 'tavily' && !this.keys.tavily()) errors.push('Tavily is selected but has no key (Env tab)');
    if (s.searchProvider === 'searxng' && !s.searchBaseUrl) errors.push('SearXNG is selected but has no URL (Settings → Tools)');
    for (const e of this.engines()) {
      if ((this.resting.get(e.id) ?? 0) > Date.now()) { errors.push(`${e.label}: resting after a rate limit`); continue; }
      try {
        const res = await e.run(query, max, signal); if (res === null) continue;
        answered = true;
        if (res.length) { this.lastEngine = e.id; return res; }
      } catch (err) {
        if (signal?.aborted) throw err;
        const fe = err instanceof OvelleError ? err : new OvelleError('tool_failure', (err as Error).message);
        this.resting.set(e.id, Date.now() + (fe.kind === 'rate_limit' ? Math.max(30_000, fe.retryAfterMs ?? 60_000) : 30_000));
        errors.push(`${e.label}: ${fe.message.slice(0, 120)}`);
      }
    }
    if (answered) return []; // an engine answered and found nothing: an honest empty result
    throw new OvelleError('rate_limit', `Every search engine failed or is rate-limited (${errors.join('; ')}). Add a Brave or Tavily key in the Env tab, or a SearXNG URL in Settings → Tools, for reliable search.`, { retryAfterMs: 60_000 });
  }
}
