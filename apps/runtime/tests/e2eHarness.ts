/**
 * End-to-end check server (NOT part of the product). Boots the real runtime, API and built web app with:
 *  - a scripted model (no API credits), routed the same way as the unit tests;
 *  - a fake paid image provider that returns real PNGs (so production, cropping and QA run for real);
 *  - a small local brand website for X-Ray and research.
 * Every model request without a script is logged, so gaps in the flow show up.
 *   PORT=4790 npx tsx tests/e2eHarness.ts
 */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createApp } from '../src/api/server.js';
import type { MediaAdapter } from '../src/media/generation.js';
import { makeHarness, J } from './helpers.js';
import { FoundryError } from '../src/errors.js';

const port = Number(process.env.PORT ?? 4790); const sitePort = Number(process.env.SITE_PORT ?? 4791);
const SITE = `http://127.0.0.1:${sitePort}`;

// A small brand website.
const page = (title: string, body: string) => `<!doctype html><html><head><title>${title}</title><meta name="description" content="Lumen & Leaf makes calm, simple skincare."></head><body><nav><a href="/">Home</a> <a href="/serum">Glow Serum</a> <a href="/about">About</a></nav>${body}</body></html>`;
const pages: Record<string, string> = {
  '/': page('Lumen & Leaf — calm skincare', '<h1>Calm skincare for busy mornings</h1><p>Lumen & Leaf makes a Glow Serum with niacinamide and a gentle cream cleanser. Free shipping over $40.</p><p>Made in small batches in Portland.</p>'),
  '/serum': page('Glow Serum — Lumen & Leaf', '<h1>Glow Serum</h1><p>Our Glow Serum with 5% niacinamide is made for calm mornings. 30 ml, $34.</p><p>Fragrance free. Vegan.</p>'),
  '/about': page('About — Lumen & Leaf', '<h1>About us</h1><p>Lumen & Leaf was founded in 2019 by Ana Ruiz to make skincare simpler.</p>'),
  '/robots.txt': 'User-agent: *\nAllow: /\n',
};
http.createServer((q, r) => { const p = pages[(q.url ?? '/').split('?')[0]]; if (!p) { r.writeHead(404); return r.end('not found'); } r.writeHead(200, { 'content-type': q.url === '/robots.txt' ? 'text/plain' : 'text/html' }); r.end(p); }).listen(sitePort, '127.0.0.1');

// E2E_DIR keeps data between runs (to test restart recovery); SLOW_MS makes each image take that long;
// while the file named by FAIL_FILE exists, the image provider fails like an outage (HTTP 503).
const keep = process.env.E2E_DIR ? { dataDir: process.env.E2E_DIR, dbPath: path.join(process.env.E2E_DIR, 'foundry.db'), workspaceDir: path.join(process.env.E2E_DIR, 'workspace') } : {};
if (process.env.E2E_DIR) fs.mkdirSync(process.env.E2E_DIR, { recursive: true });
const h = await makeHarness({ cfg: { port, webDist: path.resolve(import.meta.dirname, '../../web/dist'), ...keep } });
const f = h.f;
console.log(`data ${h.dir}`);

// Fake paid image provider returning a real PNG at the provider's size.
const png = path.join(os.tmpdir(), `e2e-img-${Date.now()}.png`);
execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0xE8B4A0:s=1024x1536', '-frames:v', '1', png]);
const fakeImage: MediaAdapter = { id: 'fake-image', label: 'Test image provider', kind: 'image', envKey: 'FAKE_IMAGE_KEY', enabled: true, note: 'E2E check only', estCostUsd: '$0.04', capabilities: { kind: 'image', aspectRatios: ['2:3', '1:1', '9:16'] },
  estUsd: () => 0.04,
  async generate() { if (process.env.FAIL_FILE && fs.existsSync(process.env.FAIL_FILE)) throw new FoundryError('server', 'HTTP 503: Service unavailable (simulated outage)', { status: 503 }); if (process.env.SLOW_MS) await new Promise((r) => setTimeout(r, Number(process.env.SLOW_MS))); return { bytes: fs.readFileSync(png), mime: 'image/png', ext: 'png', model: 'fake-1', width: 1024, height: 1536 }; } };
f.intel.generator.adapters = [fakeImage, ...f.intel.generator.adapters.filter((a) => a.kind !== 'image')];
const gen = f.intel.generator as unknown as { keyOf: (k: string) => string | null }; const prevKey = gen.keyOf.bind(gen);
gen.keyOf = (k) => (k === 'FAKE_IMAGE_KEY' ? 'test-key' : prevKey(k));

// Scripted model.
const ANGLES = ['a quiet weekend ritual told as a short story', 'debunking the idea that more layers means better results', 'a one-minute routine filmed in real time', 'how serum and toner differ, side by side', 'the founder explains why the formula exists'];
const TITLES = ['Slow Sunday mornings', 'Myth: more steps, better skin', 'Sixty second routine', 'Serum vs toner', 'Why Ana made it'];
let scriptN = 0;
const SETS = [TITLES, ['Fragrance free, on purpose', 'What sensitive skin taught us', 'Patch test with me', 'Five ingredients we left out', 'A letter to red cheeks'], ['Batch day in Portland', 'The 30 ml question', 'Before coffee, after serum', 'Skincare for people who forget', 'Ana answers your DMs']];
let ideaN = 0;
// After the three fixed sets, build fresh titles so the repeat filter does not reject every later project.
const WORDS = ['umbrella', 'harbor', 'violin', 'tractor', 'meteor', 'pancake', 'lantern', 'glacier', 'bicycle', 'orchid', 'compass', 'volcano'];
const freshSet = (n: number) => ['The %s story', 'A %s myth, busted', 'How to pack like a %s', '%s versus serum', 'Why our founder loves %s'].map((t, i) => t.replace('%s', WORDS[(n * 5 + i) % WORDS.length]));
h.script.persist('ideas', () => { const n = ideaN++; return J({ concepts: (n < SETS.length ? SETS[n] : freshSet(n)).map((t, i) => ({ title: t, angle: `${ANGLES[i]} (${t.toLowerCase()})`, hook: `${t}: what changed for me`, archetype: ['storytelling', 'myth_bust', 'tutorial', 'comparison', 'founder_pov'][i], tone: 'warm', visual: `Morning light, ${t.toLowerCase()}`, evidence: ['F1'] })) }); });
const xrayAnswer = J({ summary: 'Lumen & Leaf sells calm, simple skincare for busy mornings, led by a niacinamide Glow Serum.',
  opportunities: [
    { title: 'Film the one-step morning', why: 'The site promises calm mornings.', idea: 'Show the serum going on in under 10 seconds, real time.', format: 'Reel', basis: 'site', cites: [3] },
    { title: 'Answer the five questions buyers ask', why: 'There is no FAQ.', idea: 'One question per post, answered in 15 seconds.', format: 'Reel', basis: 'gap', cites: [] },
    { title: 'Show where it is made', why: 'Small batches in Portland is a real detail.', idea: 'Behind the scenes of one batch.', format: 'Reel', basis: 'site', cites: [2] },
    { title: 'Ingredient close-ups', why: 'Customers like to see what goes in.', idea: 'Macro shots of niacinamide serum texture.', format: 'Carousel', basis: 'site', cites: [99] },
    { title: 'Founder story in 30 seconds', why: 'The about page names the founder.', idea: 'Ana explains why she started.', format: 'Reel', basis: 'site', cites: [6] }],
  hooks: Array.from({ length: 10 }, (_, k) => ({ text: ['One step. Calm morning.', 'Stop layering five serums.', 'Why we only make small batches', 'What 5% niacinamide does', 'The 10-second morning', 'Fragrance free, on purpose', 'Ana started this in 2019', 'Busy morning? Watch this', 'Serum before or after?', 'What we leave out'][k], why: 'Plain and specific.' })),
  concepts: [{ title: 'The 10-second morning', angle: 'Real time routine', hook: 'The 10-second morning', beats: ['0-2s hook', '2-8s apply', '8-10s result'], cta: 'Try one step' }],
  audienceAngles: [{ segment: 'Busy professionals', angle: 'Time saved', why: 'Owner said busy mornings' }, { segment: 'Sensitive skin', angle: 'Fragrance free', why: 'Site says fragrance free' }],
  plan: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((d) => ({ day: d, format: 'Reel', idea: `Post for ${d}`, hook: 'One step. Calm morning.' })) });
h.script.persist('mira', (req) => { if ((req.messages[0]?.content ?? '').includes('Brand X-Ray')) return xrayAnswer; scriptN++; const claimTest = req.messages.some((m) => m.content.includes('CLAIM-TEST')) && !req.messages.some((m) => /REVISION|revise|Fix these/i.test(m.content) && m.role === 'user' && m.content.includes('87%')); return J({ beats: [{ t0: 0, t1: 3, visual: 'Close-up of a serum drop in morning light', voiceover: scriptN % 2 ? 'Busy mornings need one calm step.' : 'One calm step for a busy morning.', on_screen: 'One calm step' }, { t0: 3, t1: 8, visual: 'Hands pressing serum into skin by a window', voiceover: claimTest ? 'Clinically proven to reduce redness by 87% in one week.' : 'Glow Serum with niacinamide, made for calm mornings.', on_screen: claimTest ? '87% less redness' : 'Glow Serum' }], caption: scriptN % 2 ? 'Calm mornings start with one step.' : 'One step. Calm morning.', hashtags: ['#skincare', '#morningroutine'], cta: 'Find your calm step', image_prompt: 'Soft morning light on a glass serum bottle on a linen cloth' }); });
h.script.persist('ava', () => J({ verdict: 'approve', issues: [] }));
h.script.persist('vision', () => J({ verdict: 'pass', issues: [], score: 8 }));
const unknown = new Map<string, number>();
h.script.fallback = (req, key) => {
  unknown.set(key, (unknown.get(key) ?? 0) + 1);
  const sys = req.messages[0]?.content ?? '';
  console.log(`[e2e] unscripted model call "${key}" #${unknown.get(key)}: ${sys.slice(0, 140).replace(/\s+/g, ' ')}`);
  return J({ action: 'final', result: 'Done.', summary: 'Done', verdict: 'pass', issues: [], reply: 'On it.', actions: [] });
};
f.search.override = { async search(q) { return [{ title: 'Lumen & Leaf — Glow Serum', url: `${SITE}/serum`, snippet: `Result for ${q}` }]; } };

(f.intel as unknown as { research: { scheme: string } }).research.scheme = 'http';
f.start();
createApp(f).listen(port, '127.0.0.1', () => console.log(`e2e harness on http://127.0.0.1:${port} (brand site ${SITE})`));
