import dns from 'node:dns';
import net from 'node:net';
import { Agent, fetch as undiciFetch } from 'undici';
import { OvelleError } from '../errors.js';

export function isPrivateAddress(addr: string): boolean {
  if (addr.startsWith('::ffff:')) return isPrivateAddress(addr.slice(7));
  if (net.isIPv4(addr)) {
    const [a, b] = addr.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  if (net.isIPv6(addr)) { const l = addr.toLowerCase(); return l === '::1' || l === '::' || l.startsWith('fc') || l.startsWith('fd') || l.startsWith('fe8') || l.startsWith('fe9') || l.startsWith('fea') || l.startsWith('feb'); }
  return true;
}

/** A socket `lookup` that refuses hosts resolving to private, loopback or link-local addresses: checked on the address
 * actually connected to, so DNS rebinding and public names pointing inward cannot get round it. */
export function guardedLookup(allowPrivate: boolean) {
  return (hostname: string, options: dns.LookupOptions, cb: (...a: any[]) => void) => {
    dns.lookup(hostname, { ...options, all: true }, (err, addrs) => {
      if (err) return cb(err);
      const list = addrs as dns.LookupAddress[];
      if (!allowPrivate) {
        const bad = list.find((a) => isPrivateAddress(a.address));
        if (bad) return cb(new OvelleError('permission', `Blocked: ${hostname} resolves to a private address (${bad.address})`));
      }
      if ((options as any)?.all) return cb(null, list);
      return cb(null, list[0].address, list[0].family);
    });
  };
}

export interface SafeFetchOptions { allowPrivate?: boolean; timeoutMs?: number; maxBytes?: number; signal?: AbortSignal; headers?: Record<string, string>; method?: string; body?: string; maxRedirects?: number }
export interface SafeFetchResult { url: string; status: number; contentType: string; body: string; truncated: boolean; /** The raw response bytes (for images). */ bytes?: Buffer }

/**
 * Outbound fetch for agent tools. Blocks non-http(s) schemes and private/loopback/link-local targets. The IP check runs inside the
 * socket `lookup`, i.e. on the address actually connected to, so DNS-rebinding cannot bypass it. Redirects are followed manually and re-validated.
 */
export async function safeFetch(rawUrl: string, o: SafeFetchOptions = {}): Promise<SafeFetchResult> {
  const maxBytes = o.maxBytes ?? 2 * 1024 * 1024;
  const agent = new Agent({ connect: { lookup: guardedLookup(!!o.allowPrivate) as any } });
  try {
    let url = rawUrl;
    for (let hop = 0; hop <= (o.maxRedirects ?? 5); hop++) {
      let u: URL;
      try { u = new URL(url); } catch { throw new OvelleError('missing_input', `Invalid URL: ${url}`); }
      if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new OvelleError('permission', `Only http(s) URLs are allowed (got ${u.protocol})`);
      if (!o.allowPrivate && net.isIP(u.hostname.replace(/^\[|\]$/g, '')) && isPrivateAddress(u.hostname.replace(/^\[|\]$/g, ''))) throw new OvelleError('permission', `Blocked: private address ${u.hostname}`);
      const timeout = AbortSignal.timeout(o.timeoutMs ?? 15_000);
      const signal = o.signal ? AbortSignal.any([o.signal, timeout]) : timeout;
      let res;
      try {
        res = await undiciFetch(u, { dispatcher: agent, redirect: 'manual', signal, method: o.method ?? 'GET', body: o.body, headers: { 'user-agent': 'Mozilla/5.0 (compatible; OvelleBot/1.0)', accept: 'text/html,application/xhtml+xml,application/json,text/plain;q=0.9,*/*;q=0.5', ...o.headers } });
      } catch (e) {
        if (o.signal?.aborted) throw new OvelleError('cancelled', 'Cancelled');
        if (timeout.aborted) throw new OvelleError('timeout', `Fetch timed out: ${url}`);
        const cause = (e as { cause?: unknown }).cause;
        if (cause instanceof OvelleError) throw cause;
        throw new OvelleError('network', `Fetch failed for ${u.host}: ${(cause as Error)?.message ?? (e as Error).message}`);
      }
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { url = new URL(res.headers.get('location')!, u).toString(); await res.body?.cancel(); continue; }
      const chunks: Uint8Array[] = []; let size = 0; let truncated = false;
      if (res.body) {
        for await (const c of res.body as unknown as AsyncIterable<Uint8Array>) { size += c.length; if (size > maxBytes) { truncated = true; chunks.push(c.slice(0, c.length - (size - maxBytes))); break; } chunks.push(c); }
      }
      const raw = Buffer.concat(chunks);
      return { url: u.toString(), status: res.status, contentType: res.headers.get('content-type') ?? '', body: raw.toString('utf8'), truncated, bytes: raw };
    }
    throw new OvelleError('bad_request', 'Too many redirects');
  } finally { await agent.close().catch(() => undefined); }
}

const ENT: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&apos;': "'", '&nbsp;': ' ', '&mdash;': '—', '&ndash;': '–', '&hellip;': '…' };
export const decodeEntities = (s: string) => s.replace(/&(?:amp|lt|gt|quot|#39|apos|nbsp|mdash|ndash|hellip);/g, (m) => ENT[m] ?? m).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));

export function htmlToText(html: string): { title: string; description: string; text: string; links: { text: string; href: string }[] } {
  const title = decodeEntities((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').replace(/\s+/g, ' ').trim());
  const description = decodeEntities(html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i)?.[1] ?? html.match(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i)?.[1] ?? '');
  const links: { text: string; href: string }[] = [];
  for (const m of html.matchAll(/<a\s[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) { if (links.length >= 40) break; const t = decodeEntities(m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()); if (t && /^https?:/.test(m[1])) links.push({ text: t.slice(0, 80), href: m[1] }); }
  const text = decodeEntities(html.replace(/<head[\s>][\s\S]*?<\/head>/i, ' ').replace(/<(script|style|noscript|svg|template|title)[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ')
    // Menus are lists of links, not sentences: drop them so menu words never run into the page's first heading.
    .replace(/<nav[\s>][\s\S]*?<\/nav>/gi, '\n').replace(/<\/(p|div|section|article|li|h[1-6]|tr|br|ul|ol|table|header|footer|main|aside|form|button|label|td|th|dt|dd|blockquote|figcaption)>/gi, '\n').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ')).replace(/[ \t\f\v]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
  return { title, description, text, links };
}
