/**
 * Visual-verification fixture (NOT part of the product). Serves a fictional brand website ("Slowbar Chocolate Co."), a market page,
 * a trend page and a competitor site from a local HTTP server, plus a local fake of the Zernio REST API with fictional posts and
 * comments, then drives the REAL research engine, ingestion, media analysis, campaign scoring, production and publishing request
 * through the normal services. Nothing here is shown as real-world data: the brand and all content are invented.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import type { Foundry } from '../src/core.js';

const page = (t: string, d: string, body: string) => `<!doctype html><html><head><title>${t}</title><meta name="description" content="${d}"></head><body>${body}</body></html>`;
export async function seedIntelDemo(f: Foundry, opts: { port?: number; runResearch?: boolean } = {}) {
  const port = opts.port ?? 4798; const base = `http://127.0.0.1:${port}`;
  const delay = Number(process.env.INTEL_DEMO_LATENCY ?? 0); // emulate real-world network latency for screenshots
  const srv = http.createServer((req, res) => setTimeout(() => {
    const host = String(req.headers.host ?? ''); const u = req.url ?? '/'; const send = (s: number, b: string, t = 'text/html') => { res.writeHead(s, { 'content-type': t }); res.end(b); };
    if (host.startsWith('localhost')) return u === '/' ? send(200, page('Rushbar — chocolate for people in a hurry', 'Rushbar makes high-energy peanut and caramel bars for busy commuters.', '<p>Rushbar launched the Rushbar Turbo bar in 2025 for people on the go.</p><p>Rushbar sponsors city marathons and morning radio shows.</p>')) : send(404, '');
    switch (u) {
      case '/robots.txt': return send(200, 'User-agent: *\nDisallow: /internal', 'text/plain');
      case '/sitemap.xml': return send(200, `<urlset>${['/products/original', '/products/crunch', '/products/nightcap', '/about', '/internal/products-roadmap'].map((p) => `<url><loc>${base}${p}</loc></url>`).join('')}</urlset>`, 'application/xml');
      case '/': return send(200, page('Slowbar Chocolate Co.', 'Slowbar makes caramel and nougat chocolate bars for people who like to take their time.', `<h1>Slowbar</h1><p>Slowbar was founded in 1982 in Leeds by two confectioners who believed chocolate should never be rushed.</p><p>Our range includes the Slowbar Original, the Slowbar Crunch and the limited-edition Slowbar Nightcap.</p><p>We celebrate doing nothing: every year we host National Do Nothing Day.</p>
        <a href="/products/original">Original</a><a href="/products/crunch">Crunch</a><a href="/products/nightcap">Nightcap</a><a href="/about">About</a><a href="/privacy">Privacy</a><a href="https://www.instagram.com/slowbarchoc/">Instagram</a><a href="https://www.tiktok.com/@slowbarchoc">TikTok</a><a href="https://www.youtube.com/@slowbarchoc">YouTube</a>`));
      case '/products/original': return send(200, page('Slowbar Original', 'The original slow bar', '<p>The Slowbar Original is made with milk chocolate, soft caramel and whipped nougat.</p><p>Each Slowbar Original weighs 45 g and is sold in supermarkets across the UK.</p>'));
      case '/products/crunch': return send(200, page('Slowbar Crunch', 'Crunchy', '<p>The Slowbar Crunch adds crispy rice to the original caramel recipe.</p><p>Slowbar Crunch was introduced in 2019 after fans asked for more texture.</p>'));
      case '/products/nightcap': return send(200, page('Slowbar Nightcap', 'Limited edition', '<p>The limited-edition Slowbar Nightcap pairs dark chocolate with salted caramel for slow evenings.</p>'));
      case '/about': return send(200, page('About Slowbar', 'Our story', "<p>Slowbar's mission is to give people permission to slow down, one bar at a time.</p><p>We are committed to sustainably sourced cocoa and recyclable wrappers by 2027.</p>"));
      case '/market': return send(200, page('UK chocolate confectionery market review', 'Market report', '<p>The UK chocolate confectionery market grew in 2025 as consumers treated themselves to small indulgences.</p><p>Rushbar and Cocoa King are among the fastest-growing chocolate brands with younger shoppers.</p><p>Price increases and smaller pack sizes were the most common consumer complaints in the category.</p>'));
      case '/trends': return send(200, page('Slow living goes mainstream', 'Trend piece', '<p>Slow-living and do-nothing memes are trending with Gen Z on TikTok in 2026.</p><p>Creators post "bed rotting" and "unplugged evening" videos that celebrate rest.</p>'));
      default: return send(404, 'not found');
    }
  }, delay));
  await new Promise<void>((r) => srv.listen(port, '127.0.0.1', () => r()));
  const prev = f.search.override;
  f.search.override = { search: async (q, max, signal) => (/chocolate|slowbar|confection/i.test(q) ? (/trend|meme/i.test(q) ? [{ title: 'Slow living goes mainstream', url: `${base}/trends`, snippet: '' }] : [{ title: 'UK chocolate market review', url: `${base}/market`, snippet: '' }]) : prev ? prev.search(q, max, signal) : []) };

  // Fake Zernio (shapes from the official SDK), fictional posts/comments only.
  const caps = ['Take five minutes. Unwrap. Breathe. #slowbar #donothingday', 'POV: you finally sit down after a long week 🛋️ #slowbar', 'Which Slowbar are you tonight? Original, Crunch or Nightcap? #slowbar', 'The caramel pull you have been waiting for. #slowbar', 'Nothing planned this weekend? Perfect. #donothingday', 'Behind the scenes: how we make our nougat so soft #slowbar', 'Rate this unwrap from 1–10 #slowbar', 'Slow mornings > busy mornings #slowbar', 'New: Slowbar Nightcap, for slow evenings 🌙 #slowbar', 'Doing absolutely nothing, professionally #donothingday', 'Your sign to log off early today #slowbar', 'Tag someone who needs a break #slowbar', 'A carousel of our favourite slow moments #slowbar', 'Crunch or no crunch? #slowbar', 'Recipe: Slowbar Crunch brownies #slowbar', 'Unplugged evening, sorted #slowbar', 'Fan art Friday 🎨 #slowbar', 'The slowest unboxing ever #donothingday'];
  const kinds = ['video', 'video', 'image', 'video', 'carousel', 'video', 'image', 'image', 'video', 'video', 'image', 'image', 'carousel', 'image', 'carousel', 'video', 'image', 'video'];
  const posts = caps.map((c, i) => { const v = kinds[i] === 'video'; const views = (v ? 18000 : 7000) + ((i * 7919) % 9000); const likes = Math.round(views * (v ? 0.075 : 0.045) * (1 + ((i * 31) % 7) / 10)); return { _id: `sb${i}`, content: c, publishedAt: new Date(Date.UTC(2026, 9, 2 + i * 2, 17)).toISOString(), platformPostUrl: `https://www.instagram.com/p/demo${i}/`, mediaType: kinds[i], platforms: [{ accountId: 'zacc_ig', analytics: { views, reach: Math.round(views * 0.8), likes, comments: 6 + (i % 5) * 3, shares: Math.round(likes * 0.08), saves: Math.round(likes * 0.05) } }] }; });
  const CMTS = ['Love this, so relaxing 😍', 'This is my favourite bar ever, the caramel is perfect', 'Where can I buy the Nightcap? Can\'t find it anywhere', 'Where can I buy Slowbar in Scotland?', 'Is the Nightcap vegan?', 'Is there a vegan version coming?', 'Too expensive now, the bar got smaller 😒', 'The bar got smaller and the price went up', 'Love the do nothing day idea, needed this', 'Do nothing day is the best tradition', 'The caramel pull 🤤🤤', 'caramel is unreal in this one', 'Crunch is better than original, fight me', 'Original forever', 'Bring back the big bars please', 'Me every Sunday 😂', 'This made me log off early lol', 'Nightcap with a cup of tea is perfect', 'When is the Nightcap coming back?', 'My kids love the crunch'];
  const zfetch = (async (input: string | URL, init: RequestInit = {}) => {
    const url = String(input); const json = (s: number, b: unknown) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });
    if (url.endsWith('/v1/accounts')) return json(200, { accounts: [{ _id: 'zacc_ig', platform: 'instagram', username: 'slowbarchoc', displayName: 'Slowbar', followersCount: 48200, isActive: true }, { _id: 'zacc_tt', platform: 'tiktok', username: 'slowbarchoc', displayName: 'Slowbar', followersCount: 91300, isActive: true }], hasAnalyticsAccess: true });
    if (url.includes('/v1/analytics?')) return json(200, url.includes('zacc_ig') ? { posts, pagination: { page: 1, pages: 1 } } : { posts: [], pagination: { page: 1, pages: 0 } });
    if (url.includes('/v1/inbox/comments/')) { const id = Number(url.match(/comments\/sb(\d+)/)?.[1] ?? 0); return json(200, { comments: CMTS.filter((_, k) => (k + id) % 3 !== 0).map((m, k) => ({ id: `c${id}_${k}`, message: m, from: { id: `u${(k * 13 + id) % 40}` }, likeCount: (k * 5 + id) % 23 })) }); }
    if (url.endsWith('/v1/posts') && init.method === 'POST') return json(201, { post: { _id: `zp_${Date.now()}`, status: 'scheduled', platforms: [{ platformPostUrl: null }] } });
    return json(404, { error: 'not found' });
  }) as typeof fetch;
  f.intel.zernio.fetchImpl = zfetch; f.env.set({ ZERNIO_API_KEY: 'sk_demo_fixture_only_000' });
  f.intel.research.scheme = 'http'; f.intel.hasModel = () => false;

  const brand = f.brands.create({ name: 'Slowbar', domain: `127.0.0.1:${port}`, description: 'Fictional chocolate brand used for visual verification.', industry: 'Food & drink', category: 'chocolate confectionery', geography: 'UK', languages: ['en'],
    positioning: 'The chocolate bar that gives you permission to slow down.', audience: 'Young adults (18–30) who feel busy and want small moments of rest.', tone: 'Warm, unhurried, gently funny', values: 'rest, indulgence, kindness', products: ['Slowbar Original', 'Slowbar Crunch', 'Slowbar Nightcap'], competitors: [], restrictions: 'alcohol, diet claims, children under 12' } as never);
  f.brands.setActive(brand.id);
  f.intel.competitors.upsert(brand.id, { name: 'Rushbar', domain: `localhost:${port}`, status: 'confirmed', source: 'user', rationale: 'Main rival' });
  await f.intel.social.link(brand.id, 'zacc_ig');
  f.intel.social.addDiscovered(brand.id, { platform: 'tiktok', handle: 'slowbarchoc', url: 'https://www.tiktok.com/@slowbarchoc' }, 'website');
  f.intel.social.enqueueSync(brand.id);
  try {
    const clip = path.join(f.cfg.dataDir, 'demo-reel.webm');
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=d=2:s=540x960:r=25', '-f', 'lavfi', '-i', 'color=c=0x7a4a2a:s=540x960:d=2:r=25', '-f', 'lavfi', '-i', 'smptebars=d=2:s=540x960:r=25', '-f', 'lavfi', '-i', 'sine=f=330:d=6',
      '-filter_complex', '[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]', '-map', '[v]', '-map', '3:a', '-c:v', 'libvpx', '-b:v', '600k', '-c:a', 'libopus', '-shortest', clip]);
    f.intel.media.upload(brand.id, { filename: 'slowbar-reel-draft.webm', mime: 'video/webm', data: fs.readFileSync(clip) });
  } catch { /* no ffmpeg: analysis page shows its banner */ }
  if (opts.runResearch !== false) {
    const wait = async () => { for (let i = 0; i < 600; i++) { const busy = f.db.prepare("SELECT COUNT(*) n FROM jobs WHERE status IN ('queued','running')").get() as { n: number }; if (!busy.n) return; await new Promise((r) => setTimeout(r, 200)); } };
    await wait();
    if (process.env.INTEL_DEMO_TRANSCRIPT) { // fixture only: the sandbox has no speech engine, so seed timestamped segments to exercise click-to-seek
      f.db.prepare("UPDATE video_analyses SET segments=?, transcript=?, transcript_status='completed', transcript_reason=NULL WHERE brand_id=?").run(JSON.stringify([{ start: 0.2, end: 1.9, text: 'Fixture line one: take a slow moment.' }, { start: 2.0, end: 3.9, text: 'Fixture line two: unwrap, breathe, enjoy.' }, { start: 4.0, end: 5.8, text: 'Fixture line three: nothing planned today.' }]), 'Fixture transcript (seeded for UI verification)', brand.id);
    }
    f.intel.research.start(brand.id); await wait();
    const camp = f.intel.campaigns.create(brand.id, { name: 'National Do Nothing Day', objective: 'Grow engagement with busy young adults by owning the idea of guilt-free rest around Do Nothing Day.', brief: { platforms: ['instagram'] } });
    const concepts = await f.intel.campaigns.generate(brand.id, camp.id);
    const top = concepts.find((c) => c.status === 'proposed');
    if (top) { f.intel.campaigns.decide(brand.id, top.id, 'approved'); const drafts = await f.intel.production.produce(brand.id, top.id);
      const d = f.intel.production.update(brand.id, drafts[0].id, { mediaUrl: 'https://cdn.example.com/slowbar/do-nothing-day.mp4' });
      const acc = f.intel.social.accounts(brand.id).find((a) => a.authorized)!;
      if (d.qa?.passed) f.intel.publishing.request(brand.id, { draftId: d.id, accountId: acc.id, scheduledFor: new Date(Date.now() + 3 * 86400_000).toISOString() }); }
    f.intel.perf.learn(brand.id);
    f.intel.reports.generate(brand.id, 'brand');
  }
  return { brandId: brand.id, server: srv };
}
