import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { creativeRequestSchema, ugcBrief, UGC_STYLES } from '@ovelle/shared';
import { makeHarness, J, type Harness } from './helpers.js';
import type { MediaAdapter, MediaRequest } from '../src/media/generation.js';
import type { ChatRequest } from '../src/providers/types.js';
import { ugcRuleCheck, ugcPolicy } from '../src/intel/ugc.js';
import { captionsFor } from '../src/media/assembly.js';

let h: Harness;
const hasFfmpeg = (() => { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const tmp = (ext: string) => path.join(os.tmpdir(), `ugc-${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`);
const png = (color: string, size = '1200x1200') => { const f = tmp('png'); execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${color}:s=${size}`, '-frames:v', '1', f]); return fs.readFileSync(f); };
const sysText = (req: ChatRequest) => req.messages[0]?.content ?? '';

/** A paid video provider that accepts reference images; records what it was sent. */
const videoCalls: MediaRequest[] = [];
function fakeVideoAdapter(): MediaAdapter {
  const mp4 = tmp('mp4');
  if (hasFfmpeg) execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=720x1280:rate=30', '-t', '5', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', mp4]);
  return { id: 'fake-video', label: 'Fake video', kind: 'video', envKey: 'FAKE_VIDEO_KEY', enabled: true, note: '', estCostUsd: '$0.10 (test)', capabilities: { kind: 'video', aspectRatios: ['9:16'], references: true, minDurationSec: 4, maxDurationSec: 10 }, estUsd: () => 0.1,
    async generate(req) { videoCalls.push(req); return { bytes: fs.readFileSync(mp4), mime: 'video/mp4', ext: 'mp4', model: 'fake-v1', width: 720, height: 1280, durationSec: 5 }; } };
}

const ARCH = ['storytelling', 'myth_bust', 'tutorial', 'comparison', 'founder_pov'];
const ANG = ['pouring the first coffee of a cold morning on the balcony', 'a desk at noon where coffee usually goes cold', 'a camping trip, coffee still hot at the summit', 'a parent juggling a school run with one free hand', 'a night shift nurse topping up before rounds'];
const ideas = () => J({ concepts: ['Balcony pour', 'Desk at noon', 'Summit test', 'School run', 'Night shift'].map((t, i) => ({ title: t, angle: ANG[i], hook: `Opening for ${t}`, archetype: ARCH[i], tone: 'casual', visual: `Hands holding the mug: ${ANG[i]}`, evidence: ['F1'] })) });
const script = (vo1 = 'This mug keeps coffee hot for hours.', extra: Record<string, unknown> = {}) => J({ beats: [{ t0: 0, t1: 3, visual: 'Hands lift the Trail Mug from a desk', voiceover: vo1, on_screen: 'Still hot at 3pm' }, { t0: 3, t1: 8, visual: 'Hands pour coffee into the Trail Mug, steam rising', voiceover: 'Pour once, sip all afternoon.', on_screen: 'Trail Mug' }], caption: 'Hot coffee, all afternoon.', hashtags: ['#coffee'], cta: 'Link in bio', image_prompt: 'The Trail Mug on a desk', ...extra });
const approve = J({ verdict: 'approve', issues: [] });

beforeEach(async () => {
  h = await makeHarness(); h.f.intel.jobs.backoffBaseMs = 1; videoCalls.length = 0;
  (h.f.intel.generator as unknown as { keyOf: (k: string) => string | null }).keyOf = () => null; // no paid providers unless a test adds one
});
afterEach(async () => { await h.cleanup(); });

const mkBrand = () => {
  const b = h.f.brands.create({ name: 'Trailhead Goods', domain: 'trail.test', category: 'outdoor gear', tone: 'friendly', products: ['Trail Mug'] } as never);
  const src = h.f.intel.evidence.addSource({ brandId: b.id, url: 'https://trail.test/mug', title: 'Trail Mug', kind: 'official_site', fetchedVia: 'direct', status: 'ok', httpStatus: 200, text: 'The Trail Mug is a double-wall steel mug that keeps coffee hot for hours.' });
  h.f.intel.evidence.addFact({ brandId: b.id, stage: 'official_website', subject: 'Trailhead Goods', predicate: 'offers_product', object: 'Trail Mug', statement: 'The Trail Mug is a double-wall steel mug that keeps coffee hot for hours', claimType: 'observed', confidence: 0.8, method: 'heuristic', evidence: [{ sourceId: src.id, excerpt: 'keeps coffee hot for hours' }] } as never);
  return b;
};
const photo = (b: { id: string }, rights = true, color = 'teal') => h.f.intel.media.upload(b.id, { filename: `trail-mug-${color}.png`, mime: 'image/png', data: png(color), rightsConfirmed: rights, tags: ['product'] }).asset;
const ugcReq = (productIds: string[], ugc: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => {
  const u = { style: 'demo', presenter: 'hands', productAssetIds: productIds, productName: 'Trail Mug', keyBenefit: 'keeps coffee hot for hours', ...ugc };
  return { brief: ugcBrief(u as never), platform: 'tiktok', preset: 'tiktok_vertical', deliverables: ['video'], durationSec: 8, products: ['Trail Mug'], useBrandAssets: true, ugc: u, ...extra };
};

describe('UGC product videos', () => {
  it('validates the request: proof for review styles, an explicit AI acknowledgement for an AI creator', () => {
    const base = { brief: 'A product video for the Trail Mug', platform: 'tiktok', preset: 'tiktok_vertical', deliverables: ['video'], durationSec: 15 };
    const bad = creativeRequestSchema.safeParse({ ...base, ugc: { style: 'review', presenter: 'creator', productAssetIds: ['med_1'], productName: 'Trail Mug' } });
    expect(bad.success).toBe(false);
    expect(bad.error!.issues.map((i) => i.path.at(-1))).toEqual(expect.arrayContaining(['proof', 'acknowledgedAi']));
    expect(creativeRequestSchema.safeParse({ ...base, ugc: { style: 'review', presenter: 'hands', productAssetIds: ['med_1'], productName: 'Trail Mug', proof: '“Still warm after my whole commute.” — Sam, verified buyer' } }).success).toBe(true);
    expect(creativeRequestSchema.safeParse({ ...base, ugc: { style: 'demo', presenter: 'hands', productAssetIds: [], productName: 'Trail Mug' } }).success).toBe(false);
    expect(UGC_STYLES.every((s) => s.beats.length >= 4 && s.defaultSec >= 5)).toBe(true);
  });

  it.skipIf(!hasFfmpeg)('refuses product photos that are not confirmed as the owner’s own, or are not images', () => {
    const b = mkBrand(); const unconfirmed = photo(b, false);
    expect(() => h.f.intel.studio.create(b.id, ugcReq([unconfirmed.id]))).toThrow(/Confirm that .* is a photo of your own product/);
    const pf = h.f.intel.studio.preflight(b.id, ugcReq([unconfirmed.id]));
    expect(pf.checks.find((c) => c.id === 'product')).toMatchObject({ status: 'missing' });
  });

  it.skipIf(!hasFfmpeg)('without a video key: one format, three developed concepts, UGC rules in every prompt, and a captioned video made from the product photos', async () => {
    const b = mkBrand(); const front = photo(b, true, 'teal'); const side = photo(b, true, 'navy');
    let ideaSys = ''; let scriptSys = ''; let critiqueSys = '';
    h.script.on('ideas', (r) => { ideaSys = sysText(r); return ideas(); }).persist('mira', (r) => { scriptSys = sysText(r); return script(); }).persist('ava', (r) => { critiqueSys = sysText(r); return approve; });
    const r0 = ugcReq([front.id, side.id]);
    const pf = h.f.intel.studio.preflight(b.id, r0);
    expect(pf.ok).toBe(true);
    expect(pf.checks.find((c) => c.id === 'video')).toMatchObject({ status: 'warn', label: 'Video from your product photos' });
    expect(pf.estUsd).toBe(0);

    const p0 = h.f.intel.studio.create(b.id, r0); await h.f.intel.jobs.drain(20_000);
    const p = h.f.intel.studio.get(b.id, p0.id);
    expect(p.status).toBe('awaiting_approval');
    // Every idea is the chosen format (How it works → tutorial); variety comes from the angle, and three are still developed.
    expect(new Set(p.concepts.map((c) => c.archetype))).toEqual(new Set(['tutorial']));
    expect(p.concepts.filter((c) => ['shortlisted', 'selected'].includes(c.status))).toHaveLength(3);
    expect(ideaSys).toMatch(/How it works product video in a user-generated \(UGC\) style for “Trail Mug”/);
    expect(ideaSys).not.toMatch(/Spread them across these archetypes/);
    expect(ideaSys).toMatch(/No customer proof was supplied/);
    expect(scriptSys).toMatch(/UGC PRODUCT VIDEO RULES/); expect(scriptSys).toMatch(/only hands and forearms are visible/);
    expect(critiqueSys).toMatch(/UGC-style product video/);
    const desc = h.f.approvals.get(p.approvalId!)!.description;
    expect(desc).toMatch(/scene-1: your asset “trail-mug-teal.png” \(free\)/);
    expect(desc).toMatch(/scene-2: your asset “trail-mug-navy.png” \(free\)/);

    h.f.intel.studio.decide(b.id, p.id, 'approve'); await h.f.intel.jobs.drain(30_000);
    const done = h.f.intel.studio.get(b.id, p.id);
    expect(done.status).toBe('completed');
    const video = done.assets.find((a) => a.provider === 'ffmpeg')!;
    expect(video).toMatchObject({ status: 'ready', kind: 'video', width: 1080, height: 1920 });
    expect(done.assets.filter((a) => a.provider === 'brand-library').map((a) => a.meta.filename)).toEqual(['trail-mug-teal.png', 'trail-mug-navy.png']);
    expect(videoCalls).toHaveLength(0);
    // The run log is built from the harness records: every model step, nothing paid, and the guardrails that applied.
    const log = h.f.intel.studio.runLog(b.id, p.id);
    expect(log.steps.map((s) => s.label)).toEqual(expect.arrayContaining(["Ideas (Mira)", "Judging ideas (Ava)", "Opening lines (Mira)", "Script (Mira)", "Critique (Ava)"]));
    expect(log.totals.calls).toBe(log.steps.reduce((a, s) => a + s.calls, 0));
    expect(log.totals.calls).toBeGreaterThanOrEqual(5);
    expect(log.media).toHaveLength(0); expect(log.totals.mediaUsd).toBe(0);
    expect(log.guardrails.map((g) => g.label)).toEqual(expect.arrayContaining(["Your approval", "Project budget", "Critique rounds"]));
  }, 60_000);

  it.skipIf(!hasFfmpeg)('with a video provider: the product photo is the first reference, prompts keep the product faithful, and Ava compares against it', async () => {
    const b = mkBrand(); const front = photo(b, true, 'teal');
    const extraRef = h.f.intel.media.upload(b.id, { filename: 'mood.png', mime: 'image/png', data: png('beige'), rightsConfirmed: true }).asset;
    h.f.intel.generator.adapters = [fakeVideoAdapter(), ...h.f.intel.generator.adapters.filter((a) => a.kind !== 'video')];
    (h.f.intel.generator as unknown as { keyOf: (k: string) => string | null }).keyOf = (k) => (k === 'FAKE_VIDEO_KEY' ? 'test' : null);
    h.f.settings.patch({ jobModelDefaults: { vision: h.modelId } } as never);
    let visionSys = ''; let visionImages = 0;
    h.script.on('ideas', ideas()).persist('mira', script()).persist('ava', approve).persist('vision', (r) => { visionSys = sysText(r); visionImages = r.messages.at(-1)?.images?.length ?? 0; return J({ matches: 0.9, issues: [] }); });
    const p0 = h.f.intel.studio.create(b.id, ugcReq([front.id], { presenter: 'product', style: 'showcase' }, { referenceAssetIds: [extraRef.id] }));
    await h.f.intel.jobs.drain(20_000);
    const p = h.f.intel.studio.get(b.id, p0.id); expect(p.status).toBe('awaiting_approval');
    h.f.intel.studio.decide(b.id, p.id, 'approve'); await h.f.intel.jobs.drain(30_000);
    const done = h.f.intel.studio.get(b.id, p.id);
    expect(done.status).toBe('completed');
    expect(videoCalls.length).toBeGreaterThan(0);
    const call = videoCalls[0];
    expect(call.references![0].path).toBe(h.f.intel.media.asset(b.id, front.id).path); // the product first
    expect(call.references!.map((x) => x.path)).toContain(h.f.intel.media.asset(b.id, extraRef.id).path);
    expect(call.prompt).toMatch(/exactly as in the reference photos/);
    expect(call.prompt).toMatch(/No people or body parts in frame/);
    expect(call.prompt).toMatch(/only lettering is what is printed on the product/);
    expect(call.prompt).not.toMatch(/No text, captions, watermarks or logos/);
    // Look bible: one light, a phone camera character and the product lock in every shot; no person for a product-only video.
    expect(call.prompt).toMatch(/Light: .*Keep across every shot of this post: the same room, light/); expect(call.prompt).toMatch(/phone|sensor noise/); expect(call.prompt).not.toMatch(/same ordinary-looking person/);
    const log = h.f.intel.studio.runLog(b.id, p.id);
    expect(log.media.some((m) => m.provider === "fake-video" && m.status === "charged")).toBe(true);
    expect(log.totals.mediaUsd).toBeGreaterThan(0);
    expect(log.steps.map((s) => s.label)).toContain("Vision check (Ava)");
    expect(visionSys).not.toBe(''); { expect(visionSys).toMatch(/REFERENCE photos of the owner's real product “Trail Mug”/); expect(visionImages).toBeGreaterThanOrEqual(3); } expect(visionSys).toMatch(/generated rather than filmed/); // 2 frames + the product
  }, 60_000);

  it('flags first-person experience that is not from the owner’s real proof, and labels AI creators', () => {
    const base = { brief: 'x'.repeat(20), platform: 'tiktok', preset: 'tiktok_vertical', deliverables: ['video'], durationSec: 15 } as const;
    const beats = (vo: string) => [{ t0: 0, t1: 3, visual: 'Hands hold the Trail Mug', voiceover: vo, onScreen: 'Still hot' }, { t0: 3, t1: 15, visual: 'Pouring', voiceover: 'Pour once.', onScreen: '' }];
    const noProof = { ...base, ugc: { style: 'demo', presenter: 'hands', productAssetIds: ['m'], productName: 'Trail Mug' } } as never;
    expect(ugcRuleCheck(beats("I've been using this mug for a month and it changed my mornings."), '', noProof).map((x) => x.area)).toContain('honesty');
    expect(ugcRuleCheck(beats('This mug keeps coffee hot for hours.'), '', noProof).filter((x) => x.severity !== 'minor')).toHaveLength(0);
    const proof = 'I have been using this mug on my commute and it is still warm when I arrive.';
    const withProof = { ...base, ugc: { style: 'review', presenter: 'hands', productAssetIds: ['m'], productName: 'Trail Mug', proof } } as never;
    expect(ugcRuleCheck(beats(`One customer wrote: “${proof}”`), '', withProof).map((x) => x.area)).not.toContain('honesty');
    expect(ugcRuleCheck([{ t0: 0, t1: 3, visual: 'A sunrise', voiceover: 'Mornings.', onScreen: '' }], '', noProof).map((x) => x.detail).join(' ')).toMatch(/not clearly shown|no on-screen text/);
    expect(ugcPolicy({ ...base, ugc: { style: 'demo', presenter: 'creator', productAssetIds: ['m'], productName: 'Trail Mug', acknowledgedAi: true } } as never).map((x) => x.key)).toContain('synthetic_person');
    expect(ugcRuleCheck(beats('I love it'), '', base as never)).toEqual([]); // ordinary projects are untouched
  });

  it('uses shorter caption chunks for UGC captions', () => {
    const beats = [{ t0: 0, t1: 4, visual: '', voiceover: 'one two three four five six seven eight', onScreen: '' }];
    expect(captionsFor(beats, [{ t0: 0, t1: 4 }]).map((c) => c.text)).toEqual(['one two three four five six seven eight']); // fits two caption lines: one cue
    expect(captionsFor(beats, [{ t0: 0, t1: 4 }], 4).map((c) => c.text)).toEqual(['one two three four', 'five six seven eight']);
  });
});

describe('growth loop on a finished video', () => {
  it.skipIf(!hasFfmpeg)('hook test: cuts each opening locally, reads the linked posts, names a winner only with data, and starts the next brief; then the owner films it themselves', async () => {
    const b = mkBrand(); const front = photo(b, true, 'teal');
    h.script.on('ideas', ideas()).persist('mira', script()).persist('ava', approve);
    const p0 = h.f.intel.studio.create(b.id, ugcReq([front.id])); await h.f.intel.jobs.drain(20_000);
    h.f.intel.studio.decide(b.id, p0.id, 'approve'); await h.f.intel.jobs.drain(30_000);
    expect(h.f.intel.studio.get(b.id, p0.id).status).toBe('completed');

    const t0 = h.f.intel.hookTests.create(b.id, p0.id, { hooks: ['Coffee at 5pm, still steaming?', 'Nobody believes this mug'] });
    expect(t0.variants.slice(0, 3).map((v) => v.source)).toEqual(['original', 'owner', 'owner']); expect(t0.variants.length).toBeLessThanOrEqual(5);
    expect(() => h.f.intel.hookTests.create(b.id, p0.id)).toThrow(/already being prepared/);
    await h.f.intel.jobs.drain(60_000);
    const t1 = h.f.intel.hookTests.get(b.id, t0.id); expect(t1.status).toBe('ready');
    for (const v of t1.variants) expect(fs.existsSync(v.file!)).toBe(true);
    expect(h.f.approvals.list('pending')).toHaveLength(0); // cutting versions spends nothing and asks for nothing

    // Share links carry tracking parameters; the platform's export does not. They must still match.
    for (const [k, v] of t1.variants.entries()) h.f.intel.hookTests.link(b.id, t0.id, v.key, `https://m.tiktok.com/@trail/video/${k + 1}/?is_from_webapp=1&sender_device=pc`);
    expect(() => h.f.intel.hookTests.link(b.id, t0.id, 'A', 'https://www.tiktok.com/@trail/video/2')).toThrow(/already linked to version B/);
    expect(h.f.intel.hookTests.get(b.id, t0.id).status).toBe('collecting');
    expect(h.f.intel.hookTests.evaluate(b.id, t0.id).verdict!.winner).toBeNull(); // no views yet: no winner
    const holds = t1.variants.map((_, k) => (k === 1 ? 0.62 : 0.3 + k * 0.02));
    const csv = ['platform,url,views,likes,2s hold', ...holds.map((x, k) => `tiktok,https://www.tiktok.com/@trail/video/${k + 1},900,20,${Math.round(x * 100)}%`)].join('\n');
    expect(h.f.intel.social.importCsv(b.id, csv)).toMatchObject({ imported: holds.length });
    expect(h.f.db.prepare("SELECT COUNT(*) n FROM content_items WHERE brand_id=?").get(b.id)).toEqual({ n: holds.length }); // the import updated the linked posts, no copies
    await new Promise((r) => setTimeout(r, 20));
    const t2 = h.f.intel.hookTests.get(b.id, t0.id); expect(t2.status).toBe('decided'); expect(t2.verdict).toMatchObject({ winner: 'B', metric: 'hold2s' });
    expect(t2.nextBrief).toMatch(/Coffee at 5pm/);
    // The project's own draft stays the one to schedule, never a test version.
    const base = h.f.intel.studio.toDraft(b.id, p0.id, null); expect(h.f.db.prepare('SELECT variant_of FROM content_drafts WHERE id=?').get(base)).toEqual({ variant_of: null });
    const t3 = h.f.intel.hookTests.nextRound(b.id, t0.id); const next = h.f.intel.studio.get(b.id, t3.nextProjectId!);
    expect(next.request.mode).toBe('idea'); expect(next.request.brief).toMatch(/Coffee at 5pm/);

    // Film it yourself: a shot list from the script, one clip per shot, edited locally with the clips' own sound.
    const sl = h.f.intel.shoot.list(b.id, p0.id); expect(sl.shots.length).toBeGreaterThan(1); expect(sl.ready).toBe(false);
    expect(() => h.f.intel.shoot.edit(b.id, p0.id)).toThrow(/every shot/);
    for (const s of sl.shots) {
      const f = tmp('mp4'); execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=720x1280:rate=30', '-f', 'lavfi', '-i', 'sine=f=440', '-t', String(s.seconds + 2), '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-c:a', 'aac', '-shortest', f]);
      const a = h.f.intel.media.upload(b.id, { filename: `shot-${s.index}.mp4`, mime: 'video/mp4', data: fs.readFileSync(f) }).asset;
      h.f.intel.shoot.setTake(b.id, p0.id, s.index, a.id);
    }
    expect(h.f.intel.shoot.list(b.id, p0.id).ready).toBe(true);
    h.f.intel.shoot.edit(b.id, p0.id); await h.f.intel.jobs.drain(90_000);
    const video = h.f.intel.studio.get(b.id, p0.id).assets.find((a) => a.model === 'own-footage')!;
    expect(video).toMatchObject({ status: 'ready', kind: 'video' }); expect((video.meta.notes as string[]).join(' ')).toMatch(/own footage/);
    expect(videoCalls).toHaveLength(0);
  }, 180_000);
});
