import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeHarness, type Harness } from './helpers.js';
import { canonicalMetrics, curveAt, diagnose, dropOff, parseCurve, parseMetricValue, postUrl } from '../src/intel/retention.js';
import { parseFeed, parsePasted, trendStatus } from '../src/intel/trendFeeds.js';
import { specificity } from '../src/intel/stories.js';
import { judgeHooks, MIN_VIEWS } from '../src/intel/hookTests.js';
import { framingOf, shotList } from '../src/intel/shoot.js';
import { onsetsFromEnvelope, snapToOnsets, subShots, whooshGraph } from '../src/media/craftEdit.js';
import { assemble } from '../src/media/assembly.js';

const hasFfmpeg = (() => { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const beats = [
  { t0: 0, t1: 2, visual: 'Founder talking to camera', voiceover: 'We burned 400 loaves to get this right.', onScreen: '400 burnt loaves' },
  { t0: 2, t1: 8, visual: 'Hands kneading dough', voiceover: 'Every batch rests for 48 hours.', onScreen: '48-hour dough' },
  { t0: 8, t1: 13, visual: 'Close-up of the loaf crust', voiceover: 'That is why the crust cracks like this.', onScreen: '' },
  { t0: 13, t1: 15, visual: 'The bakery, wide', voiceover: 'Come and hear it yourself.', onScreen: 'Open 7am' },
];

describe('watch time (pure)', () => {
  it('reads watch-time numbers whatever the export calls them', () => {
    expect(parseMetricValue('12.5%', 'completionRate')).toBeCloseTo(0.125); expect(parseMetricValue('00:07', 'avgWatchSec')).toBe(7); expect(parseMetricValue('7200ms', 'avgWatchSec')).toBe(7.2);
    const m = canonicalMetrics({ 'Average watch time': '6.4s', 'Watched full video': '22%', 'Video duration': '15', views: 1200, Shares: '48' });
    expect(m).toMatchObject({ avgWatchSec: 6.4, completionRate: 0.22, durationSec: 15, shares: 48, views: 1200 });
    expect(canonicalMetrics({ total_watch_time: 6000, views: 1000 }).avgWatchSec).toBe(6);
    expect(canonicalMetrics({ 'Skip rate': '38%' }).hold3s).toBeCloseTo(0.62); expect(canonicalMetrics({ '2s hold': '55%' }).hold2s).toBeCloseTo(0.55); expect(canonicalMetrics({ 'Stayed to watch': '71%' }).hold2s).toBeCloseTo(0.71);
  });
  it('matches a pasted post link to the one the platform reports', () => {
    expect(postUrl('https://www.tiktok.com/@a/video/1/?is_from_webapp=1')).toBe('https://tiktok.com/@a/video/1');
    expect(postUrl('https://m.youtube.com/watch?v=abc&t=3s')).toBe('https://youtube.com/watch?v=abc');
    expect(postUrl('https://www.instagram.com/reel/XYZ/?igsh=1#c')).toBe(postUrl('https://instagram.com/reel/XYZ'));
    expect(postUrl('javascript:alert(1)')).toBeNull();
  });
  it('parses retention curves in the usual shapes and finds where viewers leave', () => {
    expect(parseCurve('0:100|1:70|2:50|5:40')).toEqual([{ t: 0, pct: 1 }, { t: 1, pct: 0.7 }, { t: 2, pct: 0.5 }, { t: 5, pct: 0.4 }]);
    expect(parseCurve([{ time: 0, percentage: 100 }, { time: 1, percentage: 90 }, { time: 2, percentage: 85 }])!.at(-1)!.pct).toBeCloseTo(0.85);
    expect(parseCurve('nope')).toBeNull();
    const c = parseCurve('100,96,93,91,90,89,88,60,55,52,50,49,47,46,40')!;
    expect(curveAt(c, 1.5)).toBeCloseTo(0.945, 2);
    const d = dropOff(c, 15); expect(d.at).toBeCloseTo(6.5, 1); expect(d.halfAt).toBe(11);
  });
  it('ties the drop to the script beat on screen and says what to fix; a weak opening is called out', () => {
    const late = diagnose({ id: 'x', caption: 'Bread', url: null, platform: 'tiktok', publishedAt: null, metrics: { durationSec: 15, views: 2000 }, curve: parseCurve('100,96,93,91,90,89,88,60,55,52,50,49,47,46,40'), beats, projectId: 'p', projectTitle: 'Bread', accountHoldMedian: null })!;
    expect(late.beat).toMatchObject({ index: 1, role: 'setup' }); expect(late.verdict).toMatch(/6\.5 s/); expect(late.fix).toMatch(/setup is too slow/);
    const early = diagnose({ id: 'y', caption: 'Bread', url: null, platform: 'tiktok', publishedAt: null, metrics: { durationSec: 15, avgWatchSec: 3, hold2s: 0.42, views: 900 }, curve: null, beats, projectId: 'p', projectTitle: 'Bread', accountHoldMedian: 0.4 })!;
    expect(early.severity).toBe('weak'); expect(early.verdict).toMatch(/first seconds/); expect(early.verdict).toMatch(/400 burnt loaves/); expect(early.basis).toMatch(/42% still watching/);
    const fine = diagnose({ id: 'f', caption: 'Fold', url: null, platform: 'tiktok', publishedAt: null, metrics: { durationSec: 15 }, curve: parseCurve('0:100|2:85|4:82|6:45|15:20'), beats, projectId: 'p', projectTitle: 'Bread', accountHoldMedian: null })!;
    expect(fine.verdict).not.toMatch(/first seconds/); expect(fine.dropAt).toBe(5); expect(fine.beat).toMatchObject({ role: 'setup' }); // 85% kept at 2 s: the opening worked, the drop at 4–6 s is the story
    expect(diagnose({ id: 'z', caption: '', url: null, platform: 'x', publishedAt: null, metrics: { likes: 3 }, curve: null, beats: null, projectId: null, projectTitle: null, accountHoldMedian: null })).toBeNull(); // no watch-time data: no claim
  });
});

describe('live trends (pure)', () => {
  it('reads Google Trends RSS and Atom feeds', () => {
    const rss = '<rss><channel><item><title>sourdough starter</title><ht:approx_traffic>20,000+</ht:approx_traffic><link>https://trends.google.com/x</link><pubDate>Mon, 21 Dec 2026 08:00:00 GMT</pubDate></item><item><title><![CDATA[Bread &amp; butter]]></title></item></channel></rss>';
    expect(parseFeed(rss)).toEqual([{ title: 'sourdough starter', url: 'https://trends.google.com/x', value: 20000, date: '2026-12-21T08:00:00.000Z' }, { title: 'Bread & butter', url: null, value: null, date: null }]);
    expect(parseFeed('<feed><entry><title>New post</title><link href="https://blog.example/a"/></entry></feed>')[0]).toMatchObject({ title: 'New post', url: 'https://blog.example/a' });
  });
  it('reads a pasted trends list: ranks, kinds and counts', () => {
    const p = parsePasted('1. #breadtok 1.2M posts\n2) Espresso — Sabrina Carpenter\n3 Day in my life as a baker', 'topic');
    expect(p).toEqual([{ label: '#breadtok', kind: 'hashtag', rank: 1, value: 1_200_000 }, { label: 'Espresso — Sabrina Carpenter', kind: 'sound', rank: 2, value: null }, { label: 'Day in my life as a baker', kind: 'topic', rank: 3, value: null }]);
    expect(parsePasted('Get ready with me — bakery edition', 'format')[0].kind).toBe('format'); // in a list of formats, a dash is not a song
  });
  it('tells new, rising, peaking and fading apart', () => {
    const now = Date.parse('2026-12-28T12:00:00Z'); const h = (x: number) => new Date(now - x * 3600_000).toISOString();
    expect(trendStatus([{ seen_at: h(3), value: 1000, rank: 5 }], h(3), now).status).toBe('new');
    expect(trendStatus([{ seen_at: h(50), value: 1000, rank: 9 }, { seen_at: h(1), value: 2000, rank: 2 }], h(1), now)).toEqual({ status: 'rising', change: 1 });
    expect(trendStatus([{ seen_at: h(50), value: 1000, rank: 3 }, { seen_at: h(1), value: 1100, rank: 3 }], h(1), now).status).toBe('peaking');
    expect(trendStatus([{ seen_at: h(50), value: 1000, rank: 3 }, { seen_at: h(20), value: 900, rank: 4 }], h(1), now).status).toBe('fading'); // missing from the latest refresh
  });
});

describe('hook tests, shot lists, editing craft (pure)', () => {
  const r = (key: string, hold2s: number | null, views = 500) => ({ key, hook: key, views, hold2s, holdRate: null, engagementRate: 0.05, enough: views >= MIN_VIEWS });
  it('only calls a winner with enough views and a clear lead', () => {
    expect(judgeHooks([r('A', 0.6), r('B', 0.4, 50), r('C', 0.5, 80)]).winner).toBeNull();
    expect(judgeHooks([r('A', 0.6), r('B', 0.4), r('C', 0.5)])).toMatchObject({ winner: 'A', metric: 'hold2s', margin: 0.2 });
    const close = judgeHooks([r('A', 0.52), r('B', 0.5), r('C', 0.4)]); expect(close.winner).toBeNull(); expect(close.summary).toMatch(/Too close/);
    expect(judgeHooks([r('A', null), r('B', 0.5), r('C', 0.4)]).metric).toBe('engagementRate'); // one shared metric only
  });
  it('turns a script into a shot list someone can film', () => {
    expect(framingOf(beats[1], 1)).toBe('hands'); expect(framingOf(beats[2], 2)).toBe('product'); expect(framingOf(beats[3], 3)).toBe('wide'); expect(framingOf(beats[0], 0)).toBe('face');
    const s = shotList(beats, true); expect(s).toHaveLength(4); expect(s[0].tips[0]).toMatch(/hook/); expect(s[0].tips.join(' ')).toMatch(/upright/); expect(s[3].tips.join(' ')).toMatch(/loop/);
  });
  it('cuts long shots into pieces, finds music beats and snaps cuts to them', () => {
    expect(subShots(1.5, 1.6)).toEqual([{ t0: 0, t1: 1.5, zoom: 1 }]);
    const p = subShots(5, 1.6); expect(p).toHaveLength(3); expect(p.map((x) => x.zoom)).toEqual([1, 1.12, 1]); expect(p.at(-1)!.t1).toBe(5);
    const env = Array.from({ length: 80 }, (_, k) => (k % 10 === 0 ? 1 : 0.05)); expect(onsetsFromEnvelope(env, 0.05)).toEqual([0.5, 1, 1.5, 2, 2.5, 3, 3.5]);
    const snap = snapToOnsets([{ t0: 0, t1: 2.1 }, { t0: 2.1, t1: 4 }, { t0: 4, t1: 6 }], [2, 4.15]); expect(snap.moved).toBe(2); expect(snap.timing[0].t1).toBe(2); expect(snap.timing[2].t0).toBe(4.15);
    expect(whooshGraph([1, 2], 3)).toMatch(/\[3:a\].*asplit=2.*amix=inputs=3/);
  });
  it('asks whether an owner story is specific', () => { expect(specificity('We burned 400 loaves in March').specific).toBe(true); expect(specificity('we work hard and care a lot').specific).toBe(false); });
});

describe.skipIf(!hasFfmpeg)('punchy edit renders', () => {
  it('cuts with punch-ins and lays whooshes under scene changes', async () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'craft-')); const clip = path.join(d, 'c.mp4'); const vo = path.join(d, 'vo.wav');
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=180x320:d=6:r=30', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', clip]);
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=300:d=5.5', vo]);
    const b = [{ t0: 0, t1: 1.5, visual: '', voiceover: 'one two three', onScreen: 'Hook' }, { t0: 1.5, t1: 6, visual: '', voiceover: 'four five six seven eight', onScreen: '' }];
    const r = await assemble({ scenes: [{ file: clip, kind: 'video' }], beats: b, width: 180, height: 320, durationSec: 6, voiceover: vo, captions: false, craft: { cutEvery: 1.5, punchIn: true, whoosh: true, beatSync: false }, out: path.join(d, 'out.mp4') });
    expect(fs.statSync(r.file).size).toBeGreaterThan(1000); expect(r.notes.join(' ')).toMatch(/punch-ins/); expect(r.notes.join(' ')).toMatch(/whoosh/);
    fs.rmSync(d, { recursive: true, force: true });
  }, 60_000);
});

describe('growth loop in the app', () => {
  let h: Harness;
  beforeEach(async () => { h = await makeHarness(); h.f.intel.hasModel = () => false; });
  afterEach(async () => { await h.cleanup(); });
  const mk = (name = 'Crumb') => h.f.brands.create({ name, category: 'bakery', audience: 'bread lovers', products: ['sourdough loaf'] } as never);

  it('imports watch time and curves from an export, indexes hold and explains drop-offs', () => {
    const b = mk();
    const csv = ['platform,url,caption,views,likes,shares,published_at,Average watch time,Video duration,Watched full video,retention_curve',
      'tiktok,https://t/1,Why our bread cracks,1000,50,20,2026-12-01,9.2,15,35%,"0:100|2:88|5:80|10:70|15:40"',
      'tiktok,https://t/2,Our new oven,1000,30,2,2026-12-02,2.1,15,4%,"0:100|1:50|2:35|5:20|15:5"',
      'tiktok,https://t/3,Sourdough myths,1000,40,10,2026-12-03,6,15,20%,',
      'tiktok,https://t/4,Morning routine,1000,35,8,2026-12-04,5.5,15,18%,'].join('\n');
    expect(h.f.intel.social.importCsv(b.id, csv)).toMatchObject({ imported: 4 });
    h.f.intel.perf.normalize(b.id);
    const items = h.f.db.prepare("SELECT url, metrics, normalized, retention FROM content_items WHERE brand_id=? ORDER BY url").all(b.id) as { url: string; metrics: string; normalized: string; retention: string | null }[];
    expect(JSON.parse(items[0].metrics)).toMatchObject({ avgWatchSec: 9.2, durationSec: 15, completionRate: 0.35 }); expect(items[0].retention).toBeTruthy();
    expect(JSON.parse(items[0].normalized).holdIndex).toBeGreaterThan(1); expect(JSON.parse(items[1].normalized).holdIndex).toBeLessThan(1);
    const s = h.f.intel.retention.summary(b.id); expect(s.withData).toBe(4);
    const weak = s.diagnoses.find((d) => d.url === 'https://t/2')!; expect(weak.severity).toBe('weak'); expect(weak.verdict).toMatch(/first seconds/);
    expect(h.f.intel.retention.promptBlock(b.id)).toMatch(/WATCH-TIME LESSONS/);
  });

  it('keeps live trend sightings with velocity and feeds relevant ones to ideas; owner stories lead the evidence', async () => {
    const b = mk(); let n = 0;
    h.f.intel.trends = new (h.f.intel.trends.constructor as never as typeof import('../src/intel/trendFeeds.js').TrendFeedService)(h.f.db, h.f.bus, { fetchText: async () => { n++; return `<rss><item><title>sourdough loaf hacks</title><ht:approx_traffic>${n * 5000}+</ht:approx_traffic></item><item><title>football scores</title></item></rss>`; } }, (id) => h.f.brands.require(id));
    expect(() => h.f.intel.trends.setSources(b.id, { geo: 'GBR' })).toThrow(/two-letter/);
    h.f.intel.trends.setSources(b.id, { geo: 'gb' });
    expect((await h.f.intel.trends.refresh(b.id)).added).toBe(2);
    h.f.intel.trends.paste(b.id, '1. Espresso — Sabrina Carpenter\n2. #breadtok', 'sound', 'TikTok Creative Center');
    const list = h.f.intel.trends.list(b.id); expect(list.find((t) => t.label === 'sourdough loaf hacks')).toMatchObject({ status: 'new', kind: 'search' });
    const live = h.f.intel.trends.live(b.id); expect(live.map((t) => t.label)).toContain('sourdough loaf hacks'); expect(live.map((t) => t.label)).not.toContain('football scores');
    h.f.intel.stories.save(b.id, { question: 'What mistake turned into something customers love?', answer: 'In March we burned 400 loaves; the charred crust became our best seller.' });
    const pack = h.f.intel.studio.gather(b as never, { brief: 'A video about our sourdough loaf', platform: 'tiktok', preset: 'tiktok_9x16', deliverables: ['video'] } as never);
    expect(pack.evidence[0].kind).toBe('story'); expect(pack.text).toMatch(/owner's true story/); expect(pack.evidence.some((e) => e.kind === 'live_trend' && /sourdough/.test(e.label))).toBe(true);
    expect(h.f.intel.stories.open(b.id).length).toBe(7);
  });

  it('deleting a brand removes the videos made for it', () => {
    const b = mk(); const dir = path.join(h.f.cfg.dataDir, 'media', 'generated', b.id, 'cp_x'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'hook-A.mp4'), 'x');
    const other = mk('Other bakery'); const keep = path.join(h.f.cfg.dataDir, 'media', 'generated', other.id); fs.mkdirSync(keep, { recursive: true });
    h.f.brands.remove(b.id); expect(fs.existsSync(path.join(h.f.cfg.dataDir, 'media', 'generated', b.id))).toBe(false); expect(fs.existsSync(keep)).toBe(true);
  });

  it('learns pacing from reference videos', () => {
    const b = mk(); const now = new Date().toISOString();
    for (let k = 0; k < 3; k++) {
      h.f.db.prepare("INSERT INTO media_assets (id,brand_id,filename,path,mime,bytes,sha256,origin,created_at,tags) VALUES (?,?,?,?,?,1,'x','upload',?,'[\"reference\"]')").run(`m${k}`, b.id, `ref${k}.mp4`, `/tmp/ref${k}.mp4`, 'video/mp4', now);
      h.f.db.prepare("INSERT INTO video_analyses (id,brand_id,media_asset_id,status,metadata,scenes,audio,created_at) VALUES (?,?,?,'completed',?,?,?,?)").run(`va${k}`, b.id, `m${k}`, JSON.stringify({ duration: 20, width: 1080, height: 1920, hasVideo: true }), JSON.stringify(Array.from({ length: 11 + k }, (_, i) => ({ t: 0.6 + i * 1.6, score: 0.5 }))), JSON.stringify({ firstSoundAt: 0, silenceRatio: 0.02 }), now);
    }
    const s = h.f.intel.patterns.summary(b.id); expect(s.videos).toBe(3); expect(s.targetCutSec).toBeGreaterThan(1.4); expect(s.targetCutSec).toBeLessThan(1.8);
    expect(s.rules.join(' ')).toMatch(/Frame vertically/); expect(h.f.intel.patterns.promptBlock(b.id)).toMatch(/WHAT WORKS IN THIS NICHE/);
  });

  it('a batch of posts needs ONE approval, sends nothing before it, and checks each post against what was approved', async () => {
    const b = mk(); const posts: { key: string | null; body: Record<string, unknown> }[] = [];
    h.f.intel.zernio.fetchImpl = (async (u: string | URL, init: RequestInit = {}) => { if (String(u).endsWith('/v1/posts') && init.method === 'POST') { posts.push({ key: new Headers(init.headers).get('idempotency-key'), body: JSON.parse(String(init.body)) }); return new Response(JSON.stringify({ post: { _id: `zp_${posts.length}`, status: 'scheduled', platforms: [{}] } }), { status: 201, headers: { 'content-type': 'application/json' } }); } return new Response('{}', { status: 404 }); }) as typeof fetch;
    h.f.env.set({ ZERNIO_API_KEY: 'sk_test_zernio_batch' });
    const now = new Date().toISOString();
    h.f.db.prepare("INSERT INTO social_accounts (id,brand_id,platform,handle,source,zernio_account_id,authorized,status,created_at) VALUES ('sa1',?,'tiktok','crumb','zernio','z1',1,'active',?)").run(b.id, now);
    const drafts = ['Burnt loaves made us famous. #bread', 'Nobody believes our crust. #bread', 'The 48-hour dough. #bread'].map((caption, k) => { const id = `d${k}`; h.f.db.prepare("INSERT INTO content_drafts (id,brand_id,platform,format,caption,media_url,author,method,status,created_at,updated_at) VALUES (?,?,'tiktok','video',?,?,'mira','studio','draft',?,?)").run(id, b.id, caption, `https://cdn.example.com/${k}.mp4`, now, now); return id; });
    const batch = h.f.intel.publishing.requestBatch(b.id, drafts.map((d, k) => ({ draftId: d, accountId: 'sa1', scheduledFor: new Date(Date.now() + (k + 1) * 86400_000).toISOString() })), 'Hook test');
    expect(h.f.approvals.list('pending').filter((a) => a.id === batch.approvalId)).toHaveLength(1);
    await h.f.intel.jobs.drain(); expect(posts).toHaveLength(0);
    // One draft changes after approval was asked: that post is refused, the others go out once each.
    h.f.db.prepare("UPDATE content_drafts SET caption='Changed after approval #bread' WHERE id='d1'").run();
    h.f.approvals.resolve(batch.approvalId, 'approve', undefined); await h.f.intel.jobs.drain(); await h.f.intel.jobs.drain();
    expect(posts).toHaveLength(2); expect(new Set(posts.map((p) => p.key)).size).toBe(2);
    expect(h.f.intel.publishing.get(b.id, batch.jobs[1].id)).toMatchObject({ status: 'failed', error: expect.stringMatching(/changed after approval/) });
  });
});
