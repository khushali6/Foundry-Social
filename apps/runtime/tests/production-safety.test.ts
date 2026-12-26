/**
 * Production-safety scenarios (the "golden" list): money, approvals, state, recovery, publishing and isolation.
 * Providers are local fakes; nothing here calls a live API.
 */
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeHarness, J, type Harness } from './helpers.js';
import { assertMedia, isPublicHttps, safeDownload, sniff, type GenerateOpts, type MediaAdapter, type MediaRequest } from '../src/media/generation.js';
import { OvelleError } from '../src/errors.js';
import { higgsfieldCli } from '../src/media/higgsfieldCli.js';

let h: Harness;
const hasFfmpeg = (() => { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const PNG = (() => {
  const f = path.join(os.tmpdir(), `ps-${process.pid}.png`);
  if (hasFfmpeg && !fs.existsSync(f)) execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=teal:s=1080x1350', '-frames:v', '1', f]);
  return hasFfmpeg ? fs.readFileSync(f) : Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200)]);
})();

/** A scriptable paid image provider. `behave` decides each call; calls are recorded with their options. */
interface Call { req: MediaRequest; opts?: GenerateOpts }
function provider(id: string, behave: (n: number, opts?: GenerateOpts, signal?: AbortSignal) => Promise<Buffer>, o: { resumable?: boolean; estUsd?: number } = {}): MediaAdapter & { calls: Call[] } {
  const calls: Call[] = [];
  return { id, label: `Fake ${id}`, kind: 'image', envKey: 'FAKE_IMAGE_KEY', enabled: true, resumable: o.resumable, note: '', estCostUsd: 'test', capabilities: { kind: 'image', aspectRatios: ['4:5'] },
    estUsd: () => o.estUsd ?? 0.1, calls,
    async generate(req, _key, signal, opts) { calls.push({ req, opts }); const bytes = await behave(calls.length, opts, signal); return { bytes, mime: 'image/png', ext: 'png', model: 'fake' }; } };
}
const use = (...a: MediaAdapter[]) => { h.f.intel.generator.adapters = [...a, ...h.f.intel.generator.adapters.filter((x) => x.kind !== 'image')]; };
/** A call that never answers on its own (like a slow provider); it ends only when the run is interrupted, as real adapters do. */
const hang = (signal?: AbortSignal) => new Promise<Buffer>((_r, reject) => signal?.addEventListener('abort', () => reject(signal.reason), { once: true }));
const ok = async () => PNG;

const WORDS = ['amber', 'birch', 'cobalt', 'dune', 'ember', 'fjord', 'garnet', 'harbor', 'indigo', 'juniper', 'kelp', 'lagoon', 'meadow', 'nectar', 'orchid', 'pebble', 'quartz', 'russet', 'saffron', 'tundra'];
/** Fresh, distinct concepts on every call (later projects must not look like repeats of earlier ones). */
const concepts = (_r: unknown, n: number) => J({ concepts: [0, 1, 2].map((i) => { const w = WORDS[(n * 3 + i) % WORDS.length]; const v = WORDS[(n * 7 + i * 5 + 3) % WORDS.length]; return { title: `${w} ${v} story ${n}-${i}`, angle: `${w} ${v} angle variant ${n * 10 + i}`, hook: `${v} ${w} opener ${n}${i}`, archetype: ['storytelling', 'myth_bust', 'tutorial'][i], tone: 'warm', visual: 'Serum on linen', evidence: ['F1'] }; }) });
const script = J({ beats: [{ t0: 0, t1: 0, visual: 'Serum bottle on linen', voiceover: '', on_screen: 'Calm mornings' }], caption: 'Meet the Glow Serum.', hashtags: ['#skincare'], cta: 'Shop now', image_prompt: 'Serum bottle on linen, morning light' });
const approveJ = J({ verdict: 'approve', issues: [] });

beforeEach(async () => {
  h = await makeHarness(); h.f.intel.jobs.backoffBaseMs = 1;
  (h.f.intel.generator as unknown as { keyOf: (k: string) => string | null }).keyOf = (k) => (k === 'FAKE_IMAGE_KEY' ? 'test-key' : null);
  h.script.persist('ideas', concepts).persist('mira', script).persist('ava', approveJ);
});
afterEach(async () => { await h.cleanup(); higgsfieldCli.forget(); higgsfieldCli.bin = null; higgsfieldCli.runner = realHf.runner; higgsfieldCli.hosted = realHf.hosted; });
const realHf = { runner: higgsfieldCli.runner, hosted: higgsfieldCli.hosted };

const mkBrand = (name = 'Lumen & Leaf') => {
  const b = h.f.brands.create({ name, domain: `${name.toLowerCase().replace(/\W+/g, '')}.test`, category: 'skincare', tone: 'calm', restrictions: 'medical claims', products: ['Glow Serum'] } as never);
  const src = h.f.intel.evidence.addSource({ brandId: b.id, url: `https://${b.id}.test/serum`, title: 'Glow Serum', kind: 'official_site', fetchedVia: 'direct', status: 'ok', httpStatus: 200, text: `${name} Glow Serum with niacinamide for calm mornings.` });
  h.f.intel.evidence.addFact({ brandId: b.id, stage: 'official_website', subject: name, predicate: 'offers_product', object: 'Glow Serum', statement: `${name} sells a Glow Serum with niacinamide for calm mornings`, claimType: 'observed', confidence: 0.8, method: 'heuristic', evidence: [{ sourceId: src.id, excerpt: 'Glow Serum with niacinamide for calm mornings' }] } as never);
  return b;
};
const brief = (extra: Record<string, unknown> = {}) => ({ brief: 'A post that introduces the Glow Serum to people with busy mornings.', platform: 'instagram', preset: 'instagram_portrait', deliverables: ['image'], ...extra });
const run = () => h.f.intel.jobs.drain(20_000);
/** Create a project and run it to the approval card. */
const toApproval = async (b: { id: string }, extra: Record<string, unknown> = {}) => { const p = h.f.intel.studio.create(b.id, brief(extra)); await run(); const got = h.f.intel.studio.get(b.id, p.id); expect(got.status, got.error ?? '').toBe('awaiting_approval'); return got; };
const until = async (cond: () => boolean, ms = 5000) => { const end = Date.now() + ms; while (!cond()) { if (Date.now() > end) throw new Error('timed out waiting'); void h.f.intel.jobs.tick(); await new Promise((r) => setTimeout(r, 10)); } };
/** Simulate the process dying mid-job: stop the queue (the running handler is interrupted), then let a "new process" claim it. */
const crashAndRestart = async () => {
  const q = h.f.intel.jobs; const running = (h.f.db.prepare("SELECT id FROM jobs WHERE status='running'").all() as { id: string }[]).map((r) => r.id);
  q.stop(); await until(() => running.every((id) => !q.isRunning(id)));
  h.f.db.prepare("UPDATE jobs SET lease_owner='dead-worker', lease_until=? WHERE status='running'").run(new Date(0).toISOString());
  q.start();
};
const ledger = (projectId: string) => h.f.spend.ledger(projectId);

describe('money: no blind double payment, atomic caps', () => {
  it('ST-011: a crash after the provider accepted the job resumes that job instead of paying again', async () => {
    const b = mkBrand();
    const prov = provider('async-img', (n, opts, sig) => { if (n === 1) { opts?.onSubmitted?.('job-1'); return hang(sig); } return ok(); }, { resumable: true }); use(prov);
    const p = await toApproval(b);
    h.f.intel.studio.decide(b.id, p.id, 'approve');
    await until(() => prov.calls.length === 1); await until(() => ledger(p.id)[0]?.requestId === 'job-1');
    await crashAndRestart(); await run();
    const done = h.f.intel.studio.get(b.id, p.id);
    expect(done.status).toBe('completed');
    expect(prov.calls).toHaveLength(2);
    expect(prov.calls[1].opts?.resumeId).toBe('job-1'); // polled the existing job, no new submission
    expect(ledger(p.id)).toEqual([expect.objectContaining({ slot: 'image', status: 'charged', requestId: 'job-1' })]); // one charge, not two
    expect(prov.calls[0].opts?.idempotencyKey).toBe(`foundry:${p.id}:image:1`);
  });

  it('ST-011b: a crash during a call with no job id asks the owner before paying again (approve → re-made; reject → skipped)', async () => {
    const b = mkBrand();
    const prov = provider('sync-img', (n, _o, sig) => (n === 1 ? hang(sig) : ok())); use(prov);
    const p = await toApproval(b);
    h.f.intel.studio.decide(b.id, p.id, 'approve');
    await until(() => prov.calls.length === 1);
    await crashAndRestart(); await run();
    let cur = h.f.intel.studio.get(b.id, p.id);
    expect(cur.status).toBe('paused_confirm'); expect(prov.calls).toHaveLength(1); // nothing paid twice without asking
    expect(ledger(p.id)).toEqual([expect.objectContaining({ status: 'unknown' })]);
    expect(h.f.spend.projectSpend(p.id).media).toBeCloseTo(0.1); // the uncertain attempt still counts against the cap
    const ask = h.f.approvals.list('pending').find((a) => (a.proposedAction as { type?: string }).type === 'studio.uncertain')!;
    expect(ask.title).toMatch(/may already have been charged/);
    h.f.approvals.resolve(ask.id, 'approve', undefined); await run();
    cur = h.f.intel.studio.get(b.id, p.id);
    expect(cur.status).toBe('completed'); expect(prov.calls).toHaveLength(2);
    expect(ledger(p.id).map((x) => x.status)).toEqual(['unknown', 'charged']);

    // the same situation, rejected: the slot is skipped, nothing more is spent, the project still finishes
    const prov2 = provider('sync-img-2', (n, _o, sig) => (n === 1 ? hang(sig) : ok())); use(prov2);
    const p2 = await toApproval(b);
    h.f.intel.studio.decide(b.id, p2.id, 'approve'); await until(() => prov2.calls.length === 1);
    await crashAndRestart(); await run();
    const ask2 = h.f.approvals.list('pending').find((a) => (a.proposedAction as { type?: string; projectId?: string }).projectId === p2.id)!;
    h.f.approvals.resolve(ask2.id, 'reject', 'skip it'); await run();
    const d2 = h.f.intel.studio.get(b.id, p2.id);
    expect(d2.status).toBe('completed'); expect(prov2.calls).toHaveLength(1); expect(d2.assets[0].status).toBe('skipped');
  });

  it('ST-009: two projects racing for the same monthly cap cannot both spend it', async () => {
    const b = mkBrand();
    let release!: () => void; const gate = new Promise<void>((r) => { release = r; });
    const prov = provider('slow-img', async () => { await gate; return PNG; }, { estUsd: 0.6 }); use(prov);
    const p1 = await toApproval(b); const p2 = await toApproval(b);
    h.f.settings.patch({ monthlyBudgetUsd: h.f.spend.monthSpend().total + 1 }); // room for one $0.60 image, not two
    h.f.intel.studio.decide(b.id, p1.id, 'approve'); h.f.intel.studio.decide(b.id, p2.id, 'approve');
    await until(() => prov.calls.length >= 1 && h.f.intel.studio.list(b.id).some((x) => x.status === 'paused_budget'));
    release(); await run();
    const st = [h.f.intel.studio.get(b.id, p1.id).status, h.f.intel.studio.get(b.id, p2.id).status].sort();
    expect(st).toEqual(['completed', 'paused_budget']);
    expect(prov.calls).toHaveLength(1);
    expect(h.f.spend.monthSpend().media).toBeCloseTo(0.6);
  });

  it('a refusal before acceptance is not counted; a lost connection after sending is counted as "may have been charged"', async () => {
    const b = mkBrand();
    use(provider('quota-img', async () => { throw new OvelleError('quota', 'out of credits'); }));
    const p = await toApproval(b); h.f.intel.studio.decide(b.id, p.id, 'approve'); await run();
    expect(ledger(p.id)).toEqual([expect.objectContaining({ status: 'released' })]); expect(h.f.spend.projectSpend(p.id).media).toBe(0);
    use(provider('flaky-img', async () => { throw new OvelleError('network', 'socket hang up'); }));
    const q = await toApproval(b); h.f.intel.studio.decide(b.id, q.id, 'approve'); await run();
    const got = h.f.intel.studio.get(b.id, q.id);
    expect(ledger(q.id)).toEqual([expect.objectContaining({ status: 'unknown' })]); expect(h.f.spend.projectSpend(q.id).media).toBeCloseTo(0.1);
    expect(got.assets[0].error).toMatch(/may have been charged/);
  });

  it('a 503 that turns the request away is not counted; a 503 after the job was accepted still is', async () => {
    const b = mkBrand();
    use(provider('busy-img', async () => { throw new OvelleError('server', 'HTTP 503: overloaded', { status: 503 }); }));
    const p = await toApproval(b); h.f.intel.studio.decide(b.id, p.id, 'approve'); await run();
    expect(ledger(p.id)).toEqual([expect.objectContaining({ status: 'released' })]); expect(h.f.spend.projectSpend(p.id).media).toBe(0);
    expect(h.f.intel.studio.get(b.id, p.id).assets[0].error).not.toMatch(/may have been charged/);
    use(provider('accepted-then-503', async (_n: number, o?: GenerateOpts) => { o?.onSubmitted?.('job_1'); throw new OvelleError('server', 'HTTP 503 while polling', { status: 503 }); }));
    const q = await toApproval(b); h.f.intel.studio.decide(b.id, q.id, 'approve'); await run();
    expect(ledger(q.id)).toEqual([expect.objectContaining({ status: 'unknown' })]); expect(h.f.spend.projectSpend(q.id).media).toBeCloseTo(0.1);
  });
  it('a provider answering 200 with an empty or wrong file is a failure, never a stored asset', async () => {
    const b = mkBrand();
    use(provider('bad-bytes', async () => Buffer.from('<html>error</html>')));
    const p = await toApproval(b); h.f.intel.studio.decide(b.id, p.id, 'approve'); await run();
    const got = h.f.intel.studio.get(b.id, p.id);
    expect(got.assets[0]).toMatchObject({ status: 'failed' }); expect(got.assets[0].error).toMatch(/not a valid image|empty file/);
  });
});

describe('money: subscription credits (Higgsfield through its CLI)', () => {
  /** The CLI signed in with a balance the test can change; credit costs come from the adapter's estimate (no real CLI runs). */
  let balance = 500;
  const signedIn = async () => {
    higgsfieldCli.forget(); higgsfieldCli.bin = '/fake/higgsfield'; higgsfieldCli.hosted = () => false;
    higgsfieldCli.runner = async (_b, args) => args[0] === 'account' ? { stdout: JSON.stringify({ credits: balance }), stderr: '', code: 0 } : { stdout: '', stderr: 'no', code: 1 };
    await higgsfieldCli.refresh();
  };
  const creditImages = () => { const p = provider('credit-img', ok); Object.assign(p, { unit: 'credits', estUsd: () => 0, estCredits: () => 30 }); use(p); return p; };

  it('the credit cap pauses and asks before going over; approving raises it and carries on; credits are in the ledger', async () => {
    balance = 500; await signedIn(); const prov = creditImages(); const b = mkBrand();
    const p = await toApproval(b, { deliverables: ['carousel'], creditCap: 50 });
    expect(h.f.approvals.get(p.approvalId!)!.description).toMatch(/Higgsfield credits ≈ 90 for 3 clips \(you have 500\).*Your cap for this video: 50 credits/s);
    h.f.intel.studio.decide(b.id, p.id, 'approve'); await run();
    let got = h.f.intel.studio.get(b.id, p.id);
    expect(got.status).toBe('paused_budget'); expect(prov.calls).toHaveLength(1);
    const ask = h.f.approvals.list('pending').find((a) => a.title.startsWith('Credit cap reached'))!;
    expect(ask.description).toMatch(/raise this video's Higgsfield credit cap to 75 credits/);
    h.f.approvals.resolve(ask.id, 'approve', undefined); await run();
    got = h.f.intel.studio.get(b.id, p.id); expect(got.status).toBe('paused_budget'); expect(prov.calls).toHaveLength(2); // 60 used, the third clip would reach 90 > 75
    h.f.approvals.resolve(h.f.approvals.list('pending').find((a) => a.title.startsWith('Credit cap reached'))!.id, 'approve', undefined); await run();
    got = h.f.intel.studio.get(b.id, p.id); expect(got.status, got.error ?? '').toBe('completed'); expect(prov.calls).toHaveLength(3);
    expect(ledger(p.id).filter((x) => x.status === 'charged').map((x) => x.credits)).toEqual([30, 30, 30]);
    expect(h.f.spend.projectCredits(p.id)).toBe(90);
  });

  it('too few credits left when a clip is about to start: that part stops, nothing is held or charged', async () => {
    balance = 500; await signedIn(); const prov = creditImages(); const b = mkBrand();
    const p = await toApproval(b, { deliverables: ['image'] });
    balance = 20; higgsfieldCli.status.checkedAt = null; // spent elsewhere since the approval
    h.f.intel.studio.decide(b.id, p.id, 'approve'); await run();
    const got = h.f.intel.studio.get(b.id, p.id);
    expect(prov.calls).toHaveLength(0); expect(ledger(p.id)).toEqual([]);
    expect(got.assets).toHaveLength(1); expect(got.assets[0]).toMatchObject({ status: 'failed', error: expect.stringMatching(/Not enough Higgsfield credits: this step needs about 30 and your account has 20.*Nothing was charged/) });
  });
});

describe('approvals and state: only the exact approved plan is paid for', () => {
  it('ST-008: an edit while approval is pending supersedes the old card; replaying the old approval does nothing', async () => {
    const b = mkBrand(); const prov = provider('img', ok); use(prov);
    const p = await toApproval(b); const oldCard = p.approvalId!;
    h.script.on('edit', J({ beats: [{ t0: 0, t1: 0, visual: 'Serum bottle on linen', voiceover: '', on_screen: 'Calm, finally' }], caption: 'Meet the Glow Serum, made for calm mornings.', hashtags: ['#skincare'], cta: 'Shop now', image_prompt: 'Serum bottle on linen, morning light', summary: 'caption' }));
    const edited = await h.f.intel.studio.edit(b.id, p.id, 'make the caption warmer');
    expect(edited.approvalId).not.toBe(oldCard);
    expect(h.f.approvals.get(oldCard)!.status).toBe('rejected'); // superseded
    expect(() => h.f.approvals.resolve(oldCard, 'approve', undefined)).toThrow(/already resolved/); // a replay is refused
    await run(); expect(prov.calls).toHaveLength(0);
    h.f.intel.studio.decide(b.id, p.id, 'approve'); await run();
    expect(h.f.intel.studio.get(b.id, p.id).status).toBe('completed'); expect(prov.calls).toHaveLength(1);
  });

  it('a provider that changed after approval (new key or default) is not paid for without a new approval', async () => {
    const b = mkBrand(); const cheap = provider('cheap-img', ok, { estUsd: 0.05 }); use(cheap);
    const p = await toApproval(b);
    const pricey = provider('pricey-img', ok, { estUsd: 0.4 }); use(pricey); // e.g. the owner added a key for a preferred, pricier provider
    h.f.intel.studio.decide(b.id, p.id, 'approve'); await run();
    const cur = h.f.intel.studio.get(b.id, p.id);
    expect(cur.status).toBe('awaiting_approval'); expect(pricey.calls).toHaveLength(0); expect(cheap.calls).toHaveLength(0);
    expect(h.f.approvals.get(cur.approvalId!)!.description).toMatch(/providers changed since you approved: image cheap-img → pricey-img/);
    h.f.intel.studio.decide(b.id, p.id, 'approve'); await run();
    expect(h.f.intel.studio.get(b.id, p.id).status).toBe('completed'); expect(pricey.calls).toHaveLength(1);
  });

  it('ST-019: a cancelled project cannot be approved, produced or scheduled afterwards', async () => {
    const b = mkBrand(); const prov = provider('img', ok); use(prov);
    const p = await toApproval(b);
    h.f.intel.studio.cancel(b.id, p.id);
    expect(h.f.intel.studio.get(b.id, p.id).status).toBe('cancelled');
    expect(h.f.approvals.get(p.approvalId!)!.status).toBe('rejected');
    expect(() => h.f.intel.studio.decide(b.id, p.id, 'approve')).toThrow(/not awaiting approval/);
    // even a forged production job cannot start it
    h.f.intel.jobs.enqueue({ kind: 'studio.produce', brandId: b.id, payload: { projectId: p.id }, idempotencyKey: `forged-${p.id}` }); await run();
    expect(prov.calls).toHaveLength(0);
    expect(() => h.f.intel.studio.toDraft(b.id, p.id)).toThrow(/Only completed/);
    expect(h.f.intel.studio.get(b.id, p.id).status).toBe('cancelled');
  });

  it('refuses impossible status changes (strict transition table)', async () => {
    const { canMove } = await import('../src/intel/studio.js');
    expect(canMove('cancelled', 'producing')).toBe(false); expect(canMove('rejected', 'awaiting_approval')).toBe(false);
    expect(canMove('completed', 'producing')).toBe(false); expect(canMove('awaiting_approval', 'producing')).toBe(true);
    expect(canMove('failed', 'queued')).toBe(true); expect(canMove('completed', 'awaiting_approval')).toBe(true);
  });

  it('double-clicking Start makes one project', async () => {
    const b = mkBrand(); use(provider('img', ok));
    const a = h.f.intel.studio.create(b.id, brief({ idempotencyKey: 'click-1' })); const c = h.f.intel.studio.create(b.id, brief({ idempotencyKey: 'click-1' }));
    expect(c.id).toBe(a.id); expect(h.f.intel.studio.list(b.id)).toHaveLength(1);
  });

  it('ST-010/watchdog: a project whose job died is marked failed with a Retry path, and Retry finishes production without re-paying', async () => {
    const b = mkBrand();
    let n = 0; const prov = provider('img', async () => { n++; if (n === 1) throw new Error('worker exploded'); return PNG; }); use(prov);
    // two slots: a carousel, so one finished part must survive the crash
    const p = await toApproval(b, { deliverables: ['carousel'] });
    h.f.intel.studio.decide(b.id, p.id, 'approve');
    // the production job dies outright (simulates a crash loop that exhausted its retries)
    const jobId = h.f.intel.studio.get(b.id, p.id).jobId!;
    h.f.db.prepare("UPDATE jobs SET status='dead', error='worker exploded' WHERE id=?").run(jobId);
    expect(h.f.intel.studio.recoverStuck()).toBe(1);
    const failed = h.f.intel.studio.get(b.id, p.id);
    expect(failed.status).toBe('failed'); expect(failed.error).toMatch(/Stopped while making the media.*Press Retry/);
    // Retry continues production under the same approval (no new script, no new approval)
    h.f.intel.studio.retry(b.id, p.id); await run();
    const done = h.f.intel.studio.get(b.id, p.id);
    expect(done.status).toBe('completed'); expect(done.approvalId).toBe(p.approvalId);
    expect(done.assets.filter((a) => a.status === 'ready')).toHaveLength(2);
  });
});

describe('isolation: one brand can never reach another brand\'s work by id', () => {
  it('rejects every studio, asset and media call that swaps in another brand', async () => {
    const a = mkBrand('Alpha Labs'); const b = mkBrand('Beta Goods'); use(provider('img', ok));
    const p = await toApproval(a);
    expect(() => h.f.intel.studio.get(b.id, p.id)).toThrow();
    expect(() => h.f.intel.studio.decide(b.id, p.id, 'approve')).toThrow();
    expect(() => h.f.intel.studio.cancel(b.id, p.id)).toThrow();
    expect(() => h.f.intel.studio.retry(b.id, p.id)).toThrow();
    expect(h.f.intel.studio.list(b.id).map((x) => x.id)).not.toContain(p.id);
    expect(h.f.intel.studio.get(a.id, p.id).status).toBe('awaiting_approval'); // B's attempts changed nothing
    h.f.intel.studio.decide(a.id, p.id, 'approve'); await run();
    const done = h.f.intel.studio.get(a.id, p.id); expect(done.status).toBe('completed');
    const asset = done.assets.find((x) => x.status === 'ready')!;
    expect(() => h.f.intel.studio.assetFile(b.id, asset.id)).toThrow();
    expect(() => h.f.intel.studio.toDraft(b.id, p.id)).toThrow();
    await expect(h.f.intel.studio.edit(b.id, p.id, 'make it warmer')).rejects.toThrow();
    expect(() => h.f.intel.media.asset(b.id, asset.id)).toThrow();
    expect(h.f.intel.studio.assetFile(a.id, asset.id).path).toBeTruthy();
  });
});

describe('security: downloads and provider output', () => {
  it('only downloads provider output from public https addresses', async () => {
    for (const bad of ['http://cdn.example.com/a.mp4', 'https://localhost/a.png', 'https://127.0.0.1/a', 'https://10.0.0.5/a', 'https://192.168.1.2/a', 'https://172.20.0.1/a',
      'https://169.254.169.254/latest/meta-data', 'https://100.64.0.1/a', 'https://[::1]/a', 'https://[fd00::1]/a', 'https://user:pw@cdn.example.com/a', 'https://metadata.internal/a', 'https://printer.local/a', 'https://intranet/a', 'file:///etc/passwd', 'not a url'])
      expect(isPublicHttps(bad), bad).toBe(false);
    expect(isPublicHttps('https://cdn.example.com/out/a.mp4')).toBe(true);
    await expect(safeDownload('https://169.254.169.254/latest/meta-data', undefined, {}, 'the clip')).rejects.toThrow(/non-public/);
  });
  it('rejects provider "successes" that are not the media they claim to be', () => {
    expect(sniff(Buffer.from('<html>error</html>'))).toBeNull();
    expect(() => assertMedia(Buffer.from('{"error":"quota"}'), 'image', 'Fake')).toThrow();
    expect(() => assertMedia(Buffer.alloc(10), 'video', 'Fake')).toThrow();
    expect(() => assertMedia(PNG, 'video', 'Fake')).toThrow(); // an image where a video was promised
    expect(() => assertMedia(PNG, 'image', 'Fake')).not.toThrow();
  });
});

describe('recovery: a finished project can re-make only what failed', () => {
  it.skipIf(!hasFfmpeg)('ST-003: a carousel is exactly three valid slides at the placement size', async () => {
    const b = mkBrand(); const prov = provider('img', ok); use(prov);
    const p = await toApproval(b, { deliverables: ['carousel'] }); h.f.intel.studio.decide(b.id, p.id, 'approve'); await run();
    const got = h.f.intel.studio.get(b.id, p.id); const slides = got.assets.filter((a) => /^slide-\d$/.test(String(a.meta.slot)));
    expect(got.status).toBe('completed'); expect(slides.map((a) => a.meta.slot).sort()).toEqual(['slide-1', 'slide-2', 'slide-3']);
    for (const a of slides) { expect(a).toMatchObject({ status: 'ready', width: 1080, height: 1350 }); expect(a.qa?.ok).toBe(true); }
    expect(prov.calls).toHaveLength(3);
  });
  it.skipIf(!hasFfmpeg)('rebuilding a finished project re-runs only assembly and resizes, after approval, with nothing generated or charged again', async () => {
    const b = mkBrand(); const prov = provider('img', ok); use(prov);
    const p = await toApproval(b, { extraPresets: ['instagram_story'] }); h.f.intel.studio.decide(b.id, p.id, 'approve'); await run();
    let got = h.f.intel.studio.get(b.id, p.id); expect(got.status).toBe('completed');
    const resized = got.assets.filter((a) => String(a.meta.slot).includes('@')); expect(resized.length).toBeGreaterThan(0);
    const before = ledger(p.id).length;
    got = h.f.intel.studio.reassemble(b.id, p.id);
    const appr = h.f.approvals.get(got.approvalId!); expect(appr.description).toMatch(/Nothing is generated again and nothing is charged/);
    expect(JSON.stringify((appr.proposedAction as { restage: string[] }).restage)).not.toMatch(/"image"/); // the paid image is not in the plan
    h.f.intel.studio.decide(b.id, p.id, 'approve'); await run();
    got = h.f.intel.studio.get(b.id, p.id);
    expect(got.status).toBe('completed'); expect(prov.calls).toHaveLength(1); expect(ledger(p.id)).toHaveLength(before);
    expect(got.assets.filter((a) => String(a.meta.slot).includes('@')).every((a) => a.status === 'ready')).toBe(true);
    // a project with nothing assembled has nothing to rebuild
    const plain = await toApproval(b, { idempotencyKey: 'plain' }); h.f.intel.studio.decide(b.id, plain.id, 'approve'); await run();
    expect(() => h.f.intel.studio.reassemble(b.id, plain.id)).toThrow(/no assembled video/);
  });
  it('retrying the same failed part twice asks for a fresh approval each time (the decided one is not reused)', async () => {
    const b = mkBrand();
    const broken = provider('broken-img', async () => { throw new OvelleError('bad_request', 'Prompt rejected by the provider'); }); use(broken);
    const p = await toApproval(b); h.f.intel.studio.decide(b.id, p.id, 'approve'); await run();
    const first = h.f.intel.studio.retryParts(b.id, p.id); h.f.intel.studio.decide(b.id, p.id, 'approve'); await run();
    expect(h.f.intel.studio.get(b.id, p.id).assets.find((a) => a.meta.slot === 'image')!.status).toBe('failed'); // still failing
    const second = h.f.intel.studio.retryParts(b.id, p.id); // same plan as the first retry
    expect(second.approvalId).not.toBe(first.approvalId); expect(h.f.approvals.get(second.approvalId!).status).toBe('pending');
    expect(() => h.f.intel.studio.decide(b.id, p.id, 'approve')).not.toThrow(); await run();
    expect(broken.calls).toHaveLength(3); // made once, then once per approved retry
    // a project already stuck by the old bug (waiting on a decided approval) is released by the owner's next decision
    const decidedId = second.approvalId!;
    h.f.db.prepare("UPDATE creative_projects SET status='awaiting_approval', stage='approval', approval_id=? WHERE id=?").run(decidedId, p.id);
    expect(() => h.f.intel.studio.decide(b.id, p.id, 'approve')).not.toThrow(); await run();
    expect(h.f.intel.studio.get(b.id, p.id).status).toBe('completed'); expect(broken.calls).toHaveLength(4);
  });
  it('retries a failed part with another provider after approval, keeping everything else; declining keeps the project as it was', async () => {
    const b = mkBrand();
    const broken = provider('broken-img', async () => { throw new OvelleError('bad_request', 'Prompt rejected by the provider'); });
    const good = provider('good-img', ok, { estUsd: 0.2 }); use(broken, good);
    (h.f.intel.studio as unknown as { d: { settings: { get: () => Record<string, unknown> } } }).d.settings.get = ((orig) => () => ({ ...orig(), jobModelDefaults: { image: 'broken-img' } }))(h.f.settings.get.bind(h.f.settings));
    const p = await toApproval(b); h.f.intel.studio.decide(b.id, p.id, 'approve'); await run();
    let got = h.f.intel.studio.get(b.id, p.id);
    expect(got.status).toBe('completed'); expect(got.assets.find((a) => a.meta.slot === 'image')!.status).toBe('failed');
    expect(ledger(p.id)).toEqual([expect.objectContaining({ provider: 'broken-img', status: 'released' })]); // refused, so not counted as spend
    // declining the re-make leaves the finished project untouched
    h.f.intel.studio.retryParts(b.id, p.id);
    expect(h.f.intel.studio.get(b.id, p.id).status).toBe('awaiting_approval');
    h.f.intel.studio.decide(b.id, p.id, 'reject'); await run();
    expect(h.f.intel.studio.get(b.id, p.id).status).toBe('completed');
    // retry with another provider: the approval names it and its cost; only the image is made again
    got = h.f.intel.studio.retryParts(b.id, p.id, { providers: { image: 'good-img' } });
    const appr = h.f.approvals.get(got.approvalId!); expect(appr.description).toMatch(/Retry the 1 part/); expect(JSON.stringify(appr.proposedAction)).toContain('good-img');
    h.f.intel.studio.decide(b.id, p.id, 'approve'); await run();
    got = h.f.intel.studio.get(b.id, p.id);
    expect(got.status).toBe('completed'); expect(got.assets.find((a) => a.meta.slot === 'image')).toMatchObject({ status: 'ready', provider: 'good-img' });
    expect(got.assets.find((a) => a.meta.slot === 'image')!.error ?? null).toBeNull(); // the earlier failure text is gone
    expect(broken.calls).toHaveLength(1); expect(good.calls).toHaveLength(1);
    expect(ledger(p.id).map((l) => [l.provider, l.status])).toEqual([['broken-img', 'released'], ['good-img', 'charged']]);
    expect(() => h.f.intel.studio.retryParts(b.id, p.id)).toThrow(/Nothing to retry/);
    expect(() => h.f.intel.studio.retryParts(b.id, p.id, { providers: { image: 'no-such' } })).toThrow();
  });
});

describe('job queue fencing', () => {
  it('a worker that lost its lease can neither finish nor fail the job another worker now owns', async () => {
    const q = h.f.intel.jobs; let release!: () => void;
    q.register('test.slow', async () => { await new Promise<void>((r) => { release = r; }); return { done: 'stale worker' }; });
    const j = q.enqueue({ kind: 'test.slow', payload: {}, maxAttempts: 3, timeoutMs: 60_000 });
    void q.tick(); await until(() => q.isRunning(j.id));
    // another process took the job over (our lease expired while we were stuck)
    h.f.db.prepare("UPDATE jobs SET lease_owner='other-worker', lease_until=? WHERE id=?").run(new Date(Date.now() + 60_000).toISOString(), j.id);
    release(); await until(() => !q.isRunning(j.id));
    const row = h.f.db.prepare('SELECT status, lease_owner, result FROM jobs WHERE id=?').get(j.id) as { status: string; lease_owner: string; result: string | null };
    expect(row).toMatchObject({ status: 'running', lease_owner: 'other-worker' }); // untouched: the stale result was not written
    expect(row.result).toBeNull();
  });
});
