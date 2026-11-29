import { FoundryError } from '../errors.js';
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

export class SearchService implements SearchProvider {
  override?: SearchProvider;
  constructor(private settings: SettingsService, private keys: { brave: () => string | null; tavily: () => string | null; allowPrivateNetworks: boolean }) {}
  async search(query: string, max = 8, signal?: AbortSignal): Promise<SearchResult[]> {
    if (this.override) return this.override.search(query, max, signal);
    const s = this.settings.get();
    switch (s.searchProvider) {
      case 'brave': {
        const brave = this.keys.brave();
        if (!brave) throw new FoundryError('auth', 'Brave search selected but no Brave key is set (Env tab)');
        const r = await safeFetch(`https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${max}`, { headers: { 'x-subscription-token': brave, accept: 'application/json' }, signal });
        if (r.status >= 400) throw new FoundryError(r.status === 429 ? 'rate_limit' : 'tool_failure', `Brave search HTTP ${r.status}`);
        return ((JSON.parse(r.body).web?.results ?? []) as any[]).slice(0, max).map((x) => ({ title: x.title, url: x.url, snippet: decodeEntities(String(x.description ?? '').replace(/<[^>]+>/g, '')) }));
      }
      case 'tavily': {
        const tavily = this.keys.tavily();
        if (!tavily) throw new FoundryError('auth', 'Tavily search selected but no Tavily key is set (Env tab)');
        const r = await safeFetch('https://api.tavily.com/search', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${tavily}` }, body: JSON.stringify({ query, max_results: max }), signal });
        if (r.status >= 400) throw new FoundryError(r.status === 429 ? 'rate_limit' : 'tool_failure', `Tavily HTTP ${r.status}`);
        return ((JSON.parse(r.body).results ?? []) as any[]).slice(0, max).map((x) => ({ title: x.title, url: x.url, snippet: x.content ?? '' }));
      }
      case 'searxng': {
        if (!s.searchBaseUrl) throw new FoundryError('missing_input', 'SearXNG selected but no base URL configured');
        const r = await safeFetch(`${s.searchBaseUrl.replace(/\/+$/, '')}/search?q=${encodeURIComponent(query)}&format=json`, { allowPrivate: this.keys.allowPrivateNetworks || /^https?:\/\/(localhost|127\.|192\.168\.|10\.)/.test(s.searchBaseUrl), signal });
        if (r.status >= 400) throw new FoundryError('tool_failure', `SearXNG HTTP ${r.status}`);
        return ((JSON.parse(r.body).results ?? []) as any[]).slice(0, max).map((x) => ({ title: x.title, url: x.url, snippet: x.content ?? '' }));
      }
      default: {
        const r = await safeFetch('https://html.duckduckgo.com/html/', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `q=${encodeURIComponent(query)}`, signal });
        if (r.status === 202 || r.status === 429 || /anomaly|captcha|unusual traffic/i.test(r.body.slice(0, 4000))) throw new FoundryError('rate_limit', 'DuckDuckGo is rate-limiting this client. Add a Brave/Tavily key in the Env tab or choose SearXNG in Settings → Tools for reliable search.', { retryAfterMs: 8000 });
        if (r.status >= 400) throw new FoundryError('tool_failure', `DuckDuckGo HTTP ${r.status}`);
        return parseDuckDuckGoHtml(r.body, max);
      }
    }
  }
}
