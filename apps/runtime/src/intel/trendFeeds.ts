import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import { newId, nowIso, safeJson } from '../util/ids.js';
import { OvelleError } from '../errors.js';
import { normKey, tokens } from './text.js';
import { SemanticIndex } from './semantic.js';

/**
 * Live trends. Web articles lag the platforms by days; trends that spread live inside the apps (sounds, formats, hashtags) and
 * last a week or two. This service keeps every sighting of a trend with its time, so the team can tell what is new, rising,
 * peaking or fading, and act while a trend is early. Sources, all public and allowed:
 *  - Google Trends' daily trending searches feed (RSS) for the brand's country;
 *  - any RSS or Atom feed the owner adds (a subreddit's .rss, an industry newsletter, a YouTube channel feed);
 *  - lists the owner pastes from TikTok Creative Center or Instagram's trending audio (those apps have no public feed, and
 *    Ovelle does not scrape them).
 * Nothing here reaches an idea without its source and the dates it was seen.
 */

export type TrendKind = 'search' | 'sound' | 'hashtag' | 'format' | 'topic';
export type TrendStatus = 'new' | 'rising' | 'peaking' | 'fading';
export interface TrendSignalDto { key: string; label: string; kind: TrendKind; source: string; url: string | null; status: TrendStatus; firstSeen: string; lastSeen: string; ageDays: number; sightings: number; latest: number | null; change: number | null; relevance: number; why: string }
export interface TrendSourcesDto { geo: string | null; feeds: string[]; everyHours: number; enabled: boolean; nextRunAt: string | null; lastRunAt: string | null; lastSummary: string | null }
export interface FeedFetcher { fetchText(url: string, brandId: string, signal?: AbortSignal): Promise<string> }
interface Brandish { id: string; name: string; category?: string | null; description?: string | null; products?: string[] | null; audience?: string | null }

const GOOGLE_TRENDS = (geo: string) => `https://trends.google.com/trending/rss?geo=${encodeURIComponent(geo)}`;
const decode = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/<[^>]+>/g, '').trim();
const tag = (block: string, name: string) => { const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i')); return m ? decode(m[1]) : null; };

/** Items of an RSS or Atom feed: title, link, and a traffic number when the feed has one (Google Trends' approx_traffic "20,000+"). */
export function parseFeed(xml: string): { title: string; url: string | null; value: number | null; date: string | null }[] {
  const blocks = [...xml.matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/gi)].map((m) => m[0]).slice(0, 100);
  return blocks.map((b) => {
    const title = tag(b, 'title') ?? ''; const link = tag(b, 'link') || (b.match(/<link[^>]*href="([^"]+)"/i)?.[1] ?? null);
    const traffic = tag(b, 'ht:approx_traffic'); const value = traffic ? Number(traffic.replace(/[^\d]/g, '')) || null : null;
    const date = tag(b, 'pubDate') ?? tag(b, 'published') ?? tag(b, 'updated');
    return { title: title.slice(0, 200), url: link && /^https?:/.test(link) ? link : null, value, date: date && !Number.isNaN(Date.parse(date)) ? new Date(date).toISOString() : null };
  }).filter((x) => x.title.length >= 2);
}

/**
 * A list pasted from a trends page: one trend a line, optionally numbered ("1. #booktok", "2) Espresso — Sabrina Carpenter 1.2M").
 * The kind is read from the text: #tags are hashtags, "song", "sound" or "audio" lines are sounds, else the kind the owner chose.
 */
export function parsePasted(text: string, kind: TrendKind): { label: string; kind: TrendKind; rank: number; value: number | null }[] {
  const out: { label: string; kind: TrendKind; rank: number; value: number | null }[] = [];
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.trim(); if (!line || line.length > 200) continue;
    const num = line.match(/^(\d{1,3})[.)\s-]+/); line = line.replace(/^(\d{1,3})[.)\s-]+/, '').trim();
    const vm = line.match(/(\d+(?:[.,]\d+)?)\s*([kKmMbB])\b(?!.*\d)/); const value = vm ? Number(vm[1].replace(',', '.')) * ({ k: 1e3, m: 1e6, b: 1e9 }[vm[2].toLowerCase() as 'k' | 'm' | 'b']) : null;
    const label = line.replace(/\s+\d+(?:[.,]\d+)?\s*[kKmMbB]\s*(posts|views|videos|uses)?\s*$/i, '').trim(); if (label.length < 2) continue;
    const k: TrendKind = label.startsWith('#') ? 'hashtag' : /\b(song|sound|audio|remix)\b|—|–/.test(label) && kind !== 'format' ? 'sound' : kind;
    out.push({ label: label.slice(0, 160), kind: k, rank: num ? Number(num[1]) : out.length + 1, value });
  }
  return out.slice(0, 100);
}

/** Status of a trend from its sightings: new (first seen < 24 h), rising (up ≥ 30 % or ≥ 3 places), fading (gone from its source's latest list, or a week old), else peaking. */
export function trendStatus(s: { seen_at: string; value: number | null; rank: number | null }[], latestRunOfSource: string, now = Date.now()): { status: TrendStatus; change: number | null } {
  const first = s[0], last = s[s.length - 1]; const age = (now - Date.parse(first.seen_at)) / 864e5;
  let change: number | null = null;
  // One sighting has nothing to compare with: no change, rather than a misleading +0 %.
  if (s.length >= 2) { if (first.value && last.value) change = (last.value - first.value) / first.value; else if (first.rank && last.rank) change = (first.rank - last.rank) / Math.max(1, first.rank); }
  if (Date.parse(last.seen_at) < Date.parse(latestRunOfSource) - 60_000 || age > 7) return { status: 'fading', change };
  if (age < 1 && s.length <= 2) return { status: 'new', change };
  if ((first.value && last.value && change !== null && change >= 0.3) || (first.rank && last.rank && first.rank - last.rank >= 3)) return { status: 'rising', change };
  return { status: 'peaking', change };
}

export class TrendFeedService {
  constructor(private db: DB, private bus: EventBus, private fetcher: FeedFetcher, private brand: (id: string) => Brandish) {}

  sources(brandId: string): TrendSourcesDto {
    const r = this.db.prepare('SELECT * FROM trend_sources WHERE brand_id=?').get(brandId) as Record<string, any> | undefined;
    return r ? { geo: r.geo, feeds: safeJson<string[]>(r.feeds, []), everyHours: r.every_hours, enabled: !!r.enabled, nextRunAt: r.next_run_at, lastRunAt: r.last_run_at, lastSummary: r.last_summary } : { geo: null, feeds: [], everyHours: 6, enabled: false, nextRunAt: null, lastRunAt: null, lastSummary: null };
  }
  setSources(brandId: string, i: { geo?: string | null; feeds?: string[]; everyHours?: number; enabled?: boolean }): TrendSourcesDto {
    const cur = this.sources(brandId);
    const geo = i.geo === undefined ? cur.geo : i.geo ? i.geo.trim().toUpperCase() : null; if (geo && !/^[A-Z]{2}$/.test(geo)) throw new OvelleError('bad_request', 'Country must be a two-letter code such as US, GB or IN');
    const feeds = (i.feeds ?? cur.feeds).map((f) => f.trim()).filter(Boolean); if (feeds.length > 10) throw new OvelleError('bad_request', 'At most 10 feeds');
    for (const f of feeds) { let u: URL; try { u = new URL(f); } catch { throw new OvelleError('bad_request', `Not a link: ${f}`); } if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new OvelleError('bad_request', `Feeds must be web links: ${f}`); }
    const every = Math.round(i.everyHours ?? cur.everyHours); if (every < 2 || every > 168) throw new OvelleError('bad_request', 'Check every 2 hours to 7 days');
    const enabled = i.enabled ?? true;
    this.db.prepare(`INSERT INTO trend_sources (brand_id, geo, feeds, every_hours, enabled, next_run_at) VALUES (?,?,?,?,?,?)
      ON CONFLICT(brand_id) DO UPDATE SET geo=excluded.geo, feeds=excluded.feeds, every_hours=excluded.every_hours, enabled=excluded.enabled, next_run_at=COALESCE(trend_sources.next_run_at, excluded.next_run_at)`).run(brandId, geo, JSON.stringify(feeds), every, enabled ? 1 : 0, nowIso());
    this.bus.emit({ type: 'intel.updated', payload: { brandId, area: 'trends' } });
    return this.sources(brandId);
  }

  private record(brandId: string, source: string, items: { label: string; kind: TrendKind; url?: string | null; value?: number | null; rank?: number | null }[], at = nowIso()) {
    const ins = this.db.prepare('INSERT INTO trend_signals (id,brand_id,source,kind,key,label,url,value,rank,seen_at) VALUES (?,?,?,?,?,?,?,?,?,?)');
    this.db.transaction(() => { for (const it of items) ins.run(newId('trs'), brandId, source, it.kind, `${it.kind}:${normKey(it.label).slice(0, 80)}`, it.label, it.url ?? null, it.value ?? null, it.rank ?? null, at); })();
    return items.length;
  }

  /** Owner-pasted list (TikTok Creative Center, Instagram trending audio…). */
  paste(brandId: string, text: string, kind: TrendKind, sourceName: string): { added: number } {
    const items = parsePasted(text, kind); if (!items.length) throw new OvelleError('bad_request', 'Paste one trend a line (hashtags, sound names or formats)');
    const source = `pasted:${(sourceName.trim() || 'trends list').slice(0, 60)}`;
    const added = this.record(brandId, source, items);
    this.bus.emit({ type: 'intel.updated', payload: { brandId, area: 'trends' } });
    return { added };
  }

  /** Read every configured feed once. Failures are reported per feed; one bad feed does not stop the others. */
  async refresh(brandId: string, signal?: AbortSignal): Promise<{ added: number; errors: string[] }> {
    const src = this.sources(brandId); const at = nowIso(); let added = 0; const errors: string[] = [];
    const urls: { url: string; source: string; kind: TrendKind }[] = [...(src.geo ? [{ url: GOOGLE_TRENDS(src.geo), source: `google-trends:${src.geo}`, kind: 'search' as const }] : []), ...src.feeds.map((u) => ({ url: u, source: `feed:${new URL(u).hostname}`, kind: 'topic' as const }))];
    for (const f of urls) {
      try { const xml = await this.fetcher.fetchText(f.url, brandId, signal); const items = parseFeed(xml); if (!items.length) { errors.push(`${f.source}: no items in the feed`); continue; } added += this.record(brandId, f.source, items.slice(0, 40).map((x, i) => ({ label: x.title, kind: f.kind, url: x.url, value: x.value, rank: i + 1 })), at); }
      catch (e) { if (signal?.aborted) throw e; errors.push(`${f.source}: ${(e as Error).message.slice(0, 200)}`); }
    }
    const summary = urls.length ? `${added} sightings from ${urls.length - errors.length}/${urls.length} feed(s)${errors.length ? `; ${errors.join('; ')}` : ''}` : 'No feeds set: choose a country or add a feed';
    this.db.prepare('UPDATE trend_sources SET last_run_at=?, next_run_at=?, last_summary=? WHERE brand_id=?').run(at, new Date(Date.now() + src.everyHours * 3600_000).toISOString(), summary.slice(0, 600), brandId);
    this.bus.emit({ type: 'intel.updated', payload: { brandId, area: 'trends' } });
    return { added, errors };
  }

  /** Refresh every brand whose feeds are due. */
  async tick(now = Date.now()): Promise<number> {
    const due = this.db.prepare('SELECT brand_id FROM trend_sources WHERE enabled=1 AND (next_run_at IS NULL OR next_run_at<=?)').all(new Date(now).toISOString()) as { brand_id: string }[];
    for (const d of due) { try { await this.refresh(d.brand_id); } catch { /* recorded in last_summary */ } }
    return due.length;
  }

  /** Every trend seen in the last 14 days with its status, newest movement first, scored for relevance to the brand. */
  list(brandId: string, now = Date.now()): TrendSignalDto[] {
    const since = new Date(now - 14 * 864e5).toISOString();
    const rows = this.db.prepare('SELECT source, kind, key, label, url, value, rank, seen_at FROM trend_signals WHERE brand_id=? AND seen_at>=? ORDER BY seen_at').all(brandId, since) as { source: string; kind: TrendKind; key: string; label: string; url: string | null; value: number | null; rank: number | null; seen_at: string }[];
    const latestRun = new Map<string, string>(); for (const r of rows) if (!latestRun.has(r.source) || r.seen_at > latestRun.get(r.source)!) latestRun.set(r.source, r.seen_at);
    const groups = new Map<string, typeof rows>(); for (const r of rows) { const k = `${r.source}|${r.key}`; if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(r); }
    let b: Brandish | null = null; try { b = this.brand(brandId); } catch { b = null; }
    const about = b ? `${b.name} ${b.category ?? ''} ${(b.products ?? []).join(' ')} ${b.audience ?? ''} ${b.description ?? ''}` : ''; const aboutT = new Set(tokens(about));
    const order: Record<TrendStatus, number> = { new: 0, rising: 1, peaking: 2, fading: 3 };
    return [...groups.values()].map((s) => {
      const first = s[0], last = s[s.length - 1]; const { status, change } = trendStatus(s, latestRun.get(first.source)!, now);
      const overlap = tokens(first.label).filter((t) => aboutT.has(t)).length; const sim = about ? SemanticIndex.similarity(first.label, about) : 0;
      // Pasted sounds and formats are chosen by the owner for this brand: they count as relevant.
      const pasted = first.source.startsWith('pasted:'); const relevance = +Math.min(1, (pasted ? 0.6 : 0) + overlap * 0.25 + sim).toFixed(2);
      const ageDays = +((now - Date.parse(first.seen_at)) / 864e5).toFixed(1);
      const why = `${status === 'new' ? 'First seen' : 'Seen since'} ${first.seen_at.slice(0, 16).replace('T', ' ')} (${s.length} sighting${s.length === 1 ? '' : 's'})${change !== null ? `, ${change >= 0 ? '+' : ''}${Math.round(change * 100)}%${first.value ? ' traffic' : ' in rank'}` : ''}`;
      return { key: first.key, label: last.label, kind: first.kind, source: first.source, url: last.url, status, firstSeen: first.seen_at, lastSeen: last.seen_at, ageDays, sightings: s.length, latest: last.value ?? last.rank, change: change !== null ? +change.toFixed(2) : null, relevance, why };
    }).sort((a, b2) => order[a.status] - order[b2.status] || b2.relevance - a.relevance || b2.lastSeen.localeCompare(a.lastSeen));
  }

  /** Trends worth acting on now for this brand: new, rising or peaking, and relevant (or chosen by the owner). */
  live(brandId: string, max = 6): TrendSignalDto[] { return this.list(brandId).filter((t) => t.status !== 'fading' && t.relevance >= 0.25).slice(0, max); }
}
