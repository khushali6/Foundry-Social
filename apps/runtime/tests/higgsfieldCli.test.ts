import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { HiggsfieldCli, allowedFixes, jobsBetween, bundledCli, cliEnv, findCli, findJobId, findVideoUrl, parseWorkspaces, signInUrlFrom, type HfProc, type HfRun } from '../src/media/higgsfieldCli.js';
import { createApp } from '../src/api/server.js';
import { MEDIA_ADAPTERS } from '../src/media/generation.js';
import { makeHarness, type Harness } from './helpers.js';

/** A fake `higgsfield` binary: answers by sub-command, records every call (args and environment). */
function fakeCli(answers: Record<string, HfRun | ((args: string[]) => HfRun)>) {
  const calls: { args: string[]; env: NodeJS.ProcessEnv }[] = [];
  const cli = new HiggsfieldCli(); cli.bin = '/usr/local/bin/higgsfield'; cli.hosted = () => false;
  cli.runner = async (_bin, args, o) => {
    calls.push({ args, env: o.env });
    const key = Object.keys(answers).find((k) => args.join(' ').startsWith(k));
    if (!key) return { stdout: '', stderr: `unexpected ${args.join(' ')}`, code: 1 };
    const a = answers[key]; return typeof a === 'function' ? a(args) : a;
  };
  return { cli, calls };
}
const ok = (j: unknown): HfRun => ({ stdout: JSON.stringify(j), stderr: '', code: 0 });
const MODEL = { name: 'seedance_2_0', params: [{ name: 'prompt' }, { name: 'duration' }, { name: 'aspect_ratio' }, { name: 'resolution' }, { name: 'generate_audio' }] };

describe('Higgsfield CLI (your subscription)', () => {
  const env = { ...process.env };
  afterEach(() => { process.env = { ...env }; });

  it('a plan refusal moves to the next video model for free, checks its price against the approved credits, and is remembered', async () => {
    const created: string[] = [];
    const { cli, calls } = fakeCli({
      'model get': ok(MODEL), 'account status': ok({ credits: 120, subscription_plan_type: 'basic' }),
      'generate cost': (a) => a[2] === 'seedance_2_0' ? { stdout: '', stderr: 'Error: "Pro" or "Ultimate" plan required', code: 1 } : ok({ credits: a[2] === 'seedance_2_0_mini' ? 40 : 30 }),
      'generate create': (a) => { created.push(a[2]); return ok({ id: 'job-1', status: 'queued' }); },
      'generate wait': ok({ status: 'completed', video: { url: 'https://cdn.example.com/a.mp4' } }),
    });
    const out = await cli.video({ prompt: 'p', durationSec: 5, aspectRatio: '9:16', references: [] }, undefined, { maxCredits: 60 });
    expect(out.jobId).toBe('job-1'); expect(created).toEqual(['seedance_2_0_mini']); // the refused model was never created
    expect(cli.model()).toBe('seedance_2_0_mini'); expect(cli.refusedModels()).toEqual(['seedance_2_0']);
    expect(calls.filter((c) => c.args.join(' ').startsWith('generate cost seedance_2_0 ')).length).toBe(1); // remembered: not asked again
    // over the approved credits: nothing is sent
    await expect(cli.video({ prompt: 'p', durationSec: 5, aspectRatio: '9:16', references: [] }, undefined, { maxCredits: 20 })).rejects.toThrow(/prices this clip at 40 credits.*more than the 20 you approved.*Nothing was sent/);
    expect(created).toHaveLength(1);
  });

  it('a refusal at create time (no cost check) also falls through to the next model', async () => {
    const created: string[] = [];
    const { cli } = fakeCli({ 'model get': ok(MODEL), 'account status': ok({ credits: 1 }),
      'generate create': (a) => { created.push(a[2]); return a[2] === 'seedance_2_0' ? { stdout: '', stderr: 'Error: "Pro" or "Ultimate" plan required', code: 1 } : ok({ id: 'job-2' }); },
      'generate wait': ok({ status: 'completed', video: { url: 'https://cdn.example.com/b.mp4' } }) });
    expect((await cli.video({ prompt: 'p', durationSec: 5, aspectRatio: '9:16', references: [] }, undefined)).jobId).toBe('job-2');
    expect(created).toEqual(['seedance_2_0', 'seedance_2_0_mini']);
  });

  it('a refused value (1080p on Seedance Mini) is replaced by the best allowed one and the clip is sent again, once', async () => {
    const sent: string[] = [];
    const bad = { stdout: '', stderr: 'Error: Invalid values: resolution=1080p (allowed: 480p,720p) Hint: Run: hf model get seedance_2_0_mini', code: 1 };
    const { cli } = fakeCli({ 'model get': ok(MODEL), 'account status': ok({ credits: 1 }),
      'generate create': (a) => { const r = a.find((x) => x.startsWith('--resolution='))!; sent.push(`${a[2]} ${r}`); return a[2] === 'seedance_2_0' ? { stdout: '', stderr: 'Error: "Pro" or "Ultimate" plan required', code: 1 } : r === '--resolution=1080p' ? bad : ok({ id: 'job-3' }); },
      'generate wait': ok({ status: 'completed', video: { url: 'https://cdn.example.com/c.mp4' } }) });
    expect((await cli.video({ prompt: 'p', durationSec: 5, aspectRatio: '9:16', references: [] }, undefined)).jobId).toBe('job-3');
    expect(sent).toEqual(['seedance_2_0 --resolution=1080p', 'seedance_2_0_mini --resolution=1080p', 'seedance_2_0_mini --resolution=720p']);
    await cli.video({ prompt: 'p', durationSec: 5, aspectRatio: '9:16', references: [] }, undefined);
    expect(sent.at(-1)).toBe('seedance_2_0_mini --resolution=720p'); expect(sent).toHaveLength(4); // remembered
  });

  it('reads a job id from list-shaped, numeric or text replies', () => {
    expect(findJobId({ job_ids: ['abc-123'] })).toBe('abc-123');
    expect(findJobId({ jobs: [{ id: 42001 }] })).toBe('42001');
    expect(findJobId(null, 'Created job 3f2a9c1e-1b2c-4d5e-8f90-123456789abc, waiting…')).toBe('3f2a9c1e-1b2c-4d5e-8f90-123456789abc');
    expect(findJobId({ status: 'queued' }, 'ok')).toBeNull();
  });

  it('a create reply without a job id is matched to the job in the account list instead of being lost', async () => {
    const now = Date.now();
    const list = { items: [{ id: 'old-1', model: 'seedance_2_0_mini', created_at: new Date(now - 3600_000).toISOString() }, { id: 'taken-1', model: 'seedance_2_0_mini', created_at: new Date(now).toISOString() }, { id: 'new-2', model: 'seedance_2_0_mini', created_at: new Date(now + 1000).toISOString() }] };
    expect(jobsBetween(list, now - 60_000, now + 60_000).map((x) => x.id)).toEqual(['taken-1', 'new-2']);
    const { cli } = fakeCli({ 'model get': ok(MODEL), 'account status': ok({ credits: 1 }), 'generate create': ok({ status: 'queued' }), 'generate list': ok(list),
      'generate wait': ok({ status: 'completed', video: { url: 'https://cdn.example.com/c.mp4' } }) });
    const got: string[] = [];
    const r = await cli.video({ prompt: 'p', durationSec: 5, aspectRatio: '9:16', references: [] }, undefined, { exclude: ['taken-1'], onSubmitted: (id) => got.push(id) });
    expect(r.jobId).toBe('new-2'); expect(got).toEqual(['new-2']);
    expect(await cli.findJob(now - 60_000, now + 60_000, ['taken-1', 'new-2'])).toBeNull();
  });

  it('reports what a clip really cost: from the job, else the price of the model it ran on', async () => {
    const mk = (wait: object) => fakeCli({ 'model get': ok(MODEL), 'account status': ok({ credits: 1 }), 'generate create': ok({ id: 'job-c1' }), 'generate cost': ok({ credits: 5 }), 'generate wait': ok(wait) }).cli;
    expect((await mk({ status: 'completed', credits_used: 4, video: { url: 'https://cdn.example.com/c.mp4' } }).video({ prompt: 'p', durationSec: 5, aspectRatio: '9:16', references: [] }, undefined)).credits).toBe(4);
    const c = mk({ status: 'completed', video: { url: 'https://cdn.example.com/c.mp4' } }); await c.cost(5);
    expect((await c.video({ prompt: 'p', durationSec: 5, aspectRatio: '9:16', references: [] }, undefined)).credits).toBe(5);
  });

  it('reads allowed values from a refusal', () => {
    expect(allowedFixes('Error: Invalid values: resolution=1080p (allowed: 480p,720p)')).toEqual({ resolution: '720p' });
    expect(allowedFixes('Invalid values: duration=15 (allowed: 5,10), resolution=4k (allowed: 720p,1080p)')).toEqual({ duration: '10', resolution: '1080p' });
    expect(allowedFixes('Error: something else')).toEqual({});
  });

  it('remembers refused models and allowed values across restarts, and skips Seedance 2.0 on a Basic plan before asking', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-learn-')); const file = path.join(dir, 'learned.json');
    const a = fakeCli({ 'model get': ok(MODEL), 'account status': ok({ credits: 1 }),
      'generate create': (x) => x[2] === 'seedance_2_0' ? { stdout: '', stderr: 'Error: "Pro" or "Ultimate" plan required', code: 1 } : x.includes('--resolution=1080p') ? { stdout: '', stderr: 'Invalid values: resolution=1080p (allowed: 480p,720p)', code: 1 } : ok({ id: 'job-j1' }),
      'generate wait': ok({ status: 'completed', video: { url: 'https://cdn.example.com/c.mp4' } }) }).cli;
    a.useStateFile(file); await a.video({ prompt: 'p', durationSec: 5, aspectRatio: '9:16', references: [] }, undefined);
    const sent: string[] = [];
    const b = fakeCli({ 'model get': ok(MODEL), 'account status': ok({ credits: 1 }), 'generate create': (x) => { sent.push(`${x[2]} ${x.find((y) => y.startsWith('--resolution='))}`); return ok({ id: 'job-j2' }); },
      'generate wait': ok({ status: 'completed', video: { url: 'https://cdn.example.com/c.mp4' } }) }).cli;
    b.useStateFile(file); // a restart: nothing is refused again
    expect(b.model()).toBe('seedance_2_0_mini'); await b.video({ prompt: 'p', durationSec: 5, aspectRatio: '9:16', references: [] }, undefined);
    expect(sent).toEqual(['seedance_2_0_mini --resolution=720p']);
    const c = fakeCli({}).cli; c.useStateFile(null); expect(c.model()).toBe('seedance_2_0');
    c.status = { ...c.status, plan: 'basic' }; expect(c.model()).toBe('seedance_2_0_mini'); // Higgsfield said Seedance 2.0 needs Pro or Ultimate
    c.status = { ...c.status, plan: 'pro' }; expect(c.model()).toBe('seedance_2_0');
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('a pinned model is never swapped: its plan refusal is reported as is', async () => {
    process.env.OVELLE_HIGGSFIELD_VIDEO_MODEL = 'seedance_2_0';
    const { cli } = fakeCli({ 'model get': ok(MODEL), 'generate create': { stdout: '', stderr: 'Error: "Pro" or "Ultimate" plan required', code: 1 } });
    await expect(cli.video({ prompt: 'p', durationSec: 5, aspectRatio: '9:16', references: [] }, undefined)).rejects.toThrow(/plan required/);
  });

  it('reads the plan from account status (subscription_plan_type)', async () => {
    const { cli } = fakeCli({ 'account status': ok({ credits: 120, email: 'x', subscription_plan_type: 'basic' }), 'model get': ok(MODEL), 'generate cost': ok({ credits: 1 }) });
    expect((await cli.refresh()).plan).toBe('basic');
  });

  it('reads sign-in, plan and credits from `account status`, and warms the credit table', async () => {
    const { cli, calls } = fakeCli({ 'account status': ok({ email: 'x', plan: 'Creator', credits: 412.5 }), 'model get': ok(MODEL), 'generate cost': (a) => ok({ credits: Number(a.find((x) => x.startsWith('--duration='))!.split('=')[1]) * 3 }) });
    const st = await cli.refresh();
    expect(st).toMatchObject({ state: 'ready', plan: 'Creator', credits: 412.5, installed: true });
    expect(cli.readyToken()).toBe('higgsfield-cli');
    await cli.warmCosts([5, 10]);
    expect(cli.cachedCost(5)).toBe(15); expect(cli.cachedCost(10)).toBe(30);
    const cost = calls.find((c) => c.args[0] === 'generate' && c.args[1] === 'cost')!;
    expect(cost.args).toEqual(expect.arrayContaining(['seedance_2_0', expect.stringMatching(/^--duration=\d+$/), '--aspect_ratio=9:16', '--resolution=1080p', '--generate_audio=false', '--json']));  });

  it('reads plan_type as the plan, and sends a lower resolution only when OVELLE_HIGGSFIELD_RESOLUTION names one', async () => {
    const { cli, calls } = fakeCli({ 'account status': ok({ plan_type: 'basic', credits: 120 }), 'model get': ok(MODEL), 'generate cost': ok({ credits: 90 }) });
    expect(await cli.refresh()).toMatchObject({ state: 'ready', plan: 'basic', credits: 120 });
    const prev = process.env.OVELLE_HIGGSFIELD_RESOLUTION;
    try {
      process.env.OVELLE_HIGGSFIELD_RESOLUTION = '720p'; await cli.cost(15);
      expect(calls.at(-1)!.args).toContain('--resolution=720p'); expect(cli.cachedCost(15)).toBe(90);
      process.env.OVELLE_HIGGSFIELD_RESOLUTION = '4k; rm -rf /'; expect(cli.cachedCost(15)).toBeNull(); // a different resolution is a different price
      await cli.cost(15); expect(calls.at(-1)!.args).toContain('--resolution=1080p');
    } finally { if (prev === undefined) delete process.env.OVELLE_HIGGSFIELD_RESOLUTION; else process.env.OVELLE_HIGGSFIELD_RESOLUTION = prev; }
  });

  it('signed out, no workspace, not installed and hosted are told apart, and none of them is "ready"', async () => {
    let r = fakeCli({ 'account status': { stdout: '', stderr: 'Error: Not authenticated. Run higgsfield auth login', code: 1 } });
    expect(await r.cli.refresh()).toMatchObject({ state: 'signed_out' }); expect(r.cli.readyToken()).toBeNull();
    r = fakeCli({ 'account status': { stdout: '', stderr: 'No workspace selected. Hint: Run: hf workspace set <workspace_id>', code: 1 } });
    expect(await r.cli.refresh()).toMatchObject({ state: 'no_workspace' }); expect(r.cli.readyToken()).toBeNull();
    const none = new HiggsfieldCli(); none.hosted = () => false; none.locate = () => null;
    expect(await none.refresh()).toMatchObject({ state: 'not_installed', installed: false }); expect(none.readyToken()).toBeNull();
    const hosted = new HiggsfieldCli(); hosted.hosted = () => true; hosted.runner = async () => { throw new Error('must not run on the hosted server'); };
    expect(await hosted.refresh()).toMatchObject({ state: 'hosted' }); expect(hosted.readyToken()).toBeNull();
  });

  it('never runs `hf` (another tool uses that name) and passes only an allowlisted environment', async () => {
    process.env.PATH = '/nonexistent'; delete process.env.OVELLE_HIGGSFIELD_CLI; expect(findCli(process.env, { bundled: false })).toBeNull();
    // With nothing on PATH, the only candidate is the copy installed with Ovelle, run by its full path (never a bare `hf`)
    const b = bundledCli(); expect(findCli()).toBe(b);
    if (b) expect(b).toMatch(/[\\/]@higgsfield[\\/]cli[\\/]vendor[\\/]hf(\.exe)?$/);
    process.env.OVELLE_HIGGSFIELD_CLI = 'relative/higgsfield'; expect(findCli()).toBeNull(); // an explicit path must be absolute
    process.env.OPENAI_API_KEY = 'sk-should-not-leak'; process.env.CLERK_SECRET_KEY = 'clerk-should-not-leak'; process.env.OVELLE_MASTER_KEY = 'mk'; process.env.HIGGSFIELD_WORKSPACE_ID = 'ws-1';
    const e = cliEnv();
    expect(e.OPENAI_API_KEY).toBeUndefined(); expect(e.CLERK_SECRET_KEY).toBeUndefined(); expect(e.OVELLE_MASTER_KEY).toBeUndefined();
    expect(e).toMatchObject({ HIGGSFIELD_WORKSPACE_ID: 'ws-1', HIGGSFIELD_NO_UPDATE_CHECK: '1', NO_COLOR: '1' });
  });

  it('creates a clip, hands over the job id before waiting, then reads the result link', async () => {
    const { cli, calls } = fakeCli({ 'model get': ok(MODEL), 'generate create': ok({ id: 'job-7', status: 'queued' }), 'generate wait': ok({ id: 'job-7', status: 'completed', result: { video_url: 'https://cdn.example.com/out/job-7.mp4', thumbnail_url: 'https://cdn.example.com/out/job-7.jpg' } }), 'account status': ok({ credits: 100 }) });
    const seen: string[] = [];
    const out = await cli.video({ prompt: 'a calm pour', durationSec: 10, aspectRatio: '9:16', references: ['/tmp/product.png'] }, undefined, { onSubmitted: (id) => { seen.push(id); expect(calls.some((c) => c.args[1] === 'wait')).toBe(false); } });
    expect(seen).toEqual(['job-7']); expect(out).toEqual({ url: 'https://cdn.example.com/out/job-7.mp4', jobId: 'job-7' });
    const create = calls.find((c) => c.args[1] === 'create')!.args;
    expect(create).toEqual(expect.arrayContaining(['seedance_2_0', '--prompt=a calm pour', '--duration=10', '--image-references=/tmp/product.png', '--json']));
  });

  it('a resumed job is waited on, never created again (no second charge)', async () => {
    const { cli, calls } = fakeCli({ 'generate wait': ok({ status: 'completed', video: { url: 'https://cdn.example.com/a.mp4' } }), 'account status': ok({ credits: 1 }) });
    await cli.video({ prompt: 'p', durationSec: 5, aspectRatio: '9:16', references: [] }, undefined, { resumeId: 'job-1' });
    expect(calls.some((c) => c.args[1] === 'create')).toBe(false);
    expect(calls.find((c) => c.args[1] === 'wait')!.args.slice(0, 3)).toEqual(['generate', 'wait', 'job-1']);
  });

  it('failures: not enough credits (not charged), filtered (not charged), sign-in expired, and a job that failed', async () => {
    const run = (answers: Parameters<typeof fakeCli>[0]) => fakeCli({ 'model get': ok(MODEL), ...answers }).cli.video({ prompt: 'p', durationSec: 5, aspectRatio: '9:16', references: [] }, undefined).catch((e) => e);
    expect(await run({ 'generate create': { stdout: '', stderr: 'Error: insufficient credits', code: 1 } })).toMatchObject({ kind: 'quota' });
    expect(await run({ 'generate create': { stdout: '', stderr: 'Error: Not authenticated', code: 1 } })).toMatchObject({ kind: 'auth' });
    expect(await run({ 'generate create': ok({ id: 'job-9' }), 'generate wait': ok({ status: 'nsfw' }) })).toMatchObject({ kind: 'refusal', opts: { detail: 'not_charged' } });
    const failed = await run({ 'generate create': ok({ id: 'job-9' }), 'generate wait': ok({ status: 'failed', error: 'bad input' }) });
    expect(failed).toMatchObject({ kind: 'server' }); expect(failed.message).toMatch(/not charged/);
    expect(await run({ 'generate create': ok({ status: 'queued' }) })).toMatchObject({ kind: 'invalid_response' }); // accepted, but no job id: may have been charged
  });

  it('reads job ids and links defensively, and never picks a thumbnail or a non-https link', () => {
    expect(findJobId({ data: { job: { id: 'abc' } } })).toBe('abc');
    expect(findVideoUrl({ thumbnail: 'https://x.com/t.jpg', output: { url: 'https://x.com/v.mp4' } })).toBe('https://x.com/v.mp4');
    expect(findVideoUrl({ video_url: 'http://x.com/v.mp4' })).toBeNull();
  });

  it('the adapter is billed in credits (never priced in dollars) and can resume a job', () => {
    const a = MEDIA_ADAPTERS.find((x) => x.id === 'higgsfield-cli')!;
    expect(a).toMatchObject({ unit: 'credits', resumable: true, envKey: 'HIGGSFIELD_CLI' }); expect(a.estUsd!({ kind: 'video', prompt: '' })).toBe(0);
  });
});

describe('credit reservations', () => {
  let h: Harness;
  beforeEach(async () => { h = await makeHarness(); });
  afterEach(async () => { await h.cleanup(); });
  it('holds credits atomically: the credit cap pauses, too small a balance refuses, dollars still count', () => {
    const spend = h.f.spend; const pid = 'prj_credit';
    const base = { projectId: pid, kind: 'video', provider: 'higgsfield-cli', estUsd: 0, attempt: 1 };
    expect(spend.reserve({ ...base, slot: 'clip-1', credits: 30, creditCap: 50, creditBalance: 100 })).toHaveProperty('id');
    expect(spend.projectCredits(pid)).toBe(30);
    const capped = spend.reserve({ ...base, slot: 'clip-2', credits: 30, creditCap: 50, creditBalance: 100 });
    expect(capped).toMatchObject({ cap: { scope: 'credits', spent: 30, cap: 50, adding: 30 } });
    const poor = spend.reserve({ ...base, slot: 'clip-2', credits: 30, creditCap: null, creditBalance: 20 });
    expect(poor).toMatchObject({ cap: { scope: 'balance' } }); expect((poor as { cap: { message: string } }).cap.message).toMatch(/Not enough Higgsfield credits/);
    expect(spend.projectCredits(pid)).toBe(30); // refused reservations hold nothing
    const r = spend.reserve({ ...base, slot: 'clip-2', credits: 15, creditCap: 50, creditBalance: 70 }) as { id: string };
    spend.settle(r.id, 'released'); expect(spend.projectCredits(pid)).toBe(30); // released credits are not counted
    expect(spend.ledger(pid).map((x) => x.credits)).toEqual([30, 15]);
  });
});

/** A fake `higgsfield auth login`: prints what the real one prints, and exits when the test says (approved or not). */
function fakeLogin(lines: string[]) {
  let finish!: (code: number) => void; let killed = false; const subs: ((l: string) => void)[] = [];
  const proc: HfProc = { onLine: (cb) => { subs.push(cb); queueMicrotask(() => lines.forEach((l) => cb(l))); }, done: new Promise<number>((r) => { finish = r; }), kill: () => { killed = true; finish(-2); } };
  return { proc, exit: (code: number) => finish(code), killed: () => killed };
}
const tick = () => new Promise((r) => setTimeout(r, 10));

describe('Connect Higgsfield (one button, browser sign-in)', () => {
  let dir = '';
  afterEach(() => { if (dir) fs.rmSync(dir, { recursive: true, force: true }); dir = ''; });

  it('signs in through the browser, offers the listed workspaces, and only accepts one of them', async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-login-'));
    const auth = 'https://clerk.higgsfield.ai/oauth/authorize?client_id=abc&amp;code_challenge=xyz&amp;redirect_uri=http%3A%2F%2Flocalhost%3A8765%2Fcallback&amp;state=s1';
    fs.writeFileSync(path.join(dir, 'sign-in.html'), `<a href="https://evil.example/higgsfield.ai/login">x</a><a href="${auth}">Sign in</a>`);
    let state = 'signed_out'; const calls: string[][] = []; let spawned: string[] = [];
    const login = fakeLogin(['Opening browser for authentication...', `If browser does not open, open this file in your browser: ${pathToFileURL(path.join(dir, 'sign-in.html')).href}`, 'Waiting for approval...']);
    const cli = new HiggsfieldCli(); cli.bin = '/usr/local/bin/higgsfield'; cli.hosted = () => false;
    cli.spawner = (_b, args) => { spawned = args; return login.proc; };
    cli.runner = async (_b, args) => {
      calls.push(args); const a = args.join(' ');
      if (a.startsWith('account status')) return state === 'ready' ? ok({ plan: 'Creator', credits: 300 }) : { stdout: '', stderr: state === 'no_workspace' ? 'Error: No workspace selected' : 'Error: Not authenticated', code: 1 };
      if (a.startsWith('workspace list')) return ok({ workspaces: [{ id: 'ws_a', name: 'Personal' }, { id: 'ws_b', name: 'Studio team' }] });
      if (a.startsWith('workspace set')) { state = 'ready'; return ok({}); }
      return { stdout: '', stderr: `unexpected ${a}`, code: 1 };
    };
    await cli.start();
    expect(spawned).toEqual(['auth', 'login', '--no-color']); expect(cli.connect.step).toBe('signing_in');
    await tick();
    // The sign-in link is Higgsfield's own page, unescaped; the look-alike link before it is ignored
    expect(cli.connect.signInUrl).toBe('https://clerk.higgsfield.ai/oauth/authorize?client_id=abc&code_challenge=xyz&redirect_uri=http%3A%2F%2Flocalhost%3A8765%2Fcallback&state=s1');
    state = 'no_workspace'; login.exit(0); await tick();
    expect(cli.connect).toMatchObject({ step: 'choose_workspace', workspaces: [{ id: 'ws_a', name: 'Personal' }, { id: 'ws_b', name: 'Studio team' }], signInUrl: null });
    await expect(cli.useWorkspace('ws_other')).rejects.toThrow(/workspaces Higgsfield listed/);
    expect(calls.some((c) => c[0] === 'workspace' && c[1] === 'set')).toBe(false);
    await cli.useWorkspace('ws_b');
    expect(calls).toContainEqual(['workspace', 'set', 'ws_b']);
    expect(cli.connect.step).toBe('done'); expect(cli.status).toMatchObject({ state: 'ready', credits: 300 });
    expect(calls.some((c) => c[0] === 'auth' && c[1] === 'token')).toBe(false); // Ovelle never asks the CLI for its token
  });

  it('picks the only workspace by itself, and goes straight to it when already signed in', async () => {
    let state = 'no_workspace'; const calls: string[][] = [];
    const cli = new HiggsfieldCli(); cli.bin = '/usr/local/bin/higgsfield'; cli.hosted = () => false;
    cli.spawner = () => { throw new Error('already signed in: no browser sign-in'); };
    cli.runner = async (_b, args) => {
      calls.push(args); const a = args.join(' ');
      if (a.startsWith('account status')) return state === 'ready' ? ok({ plan: 'Basic', credits: 50 }) : { stdout: '', stderr: 'No workspace selected', code: 1 };
      if (a.startsWith('workspace list')) return ok([{ id: 'only_one', name: null, plan_type: 'basic', credits: 120, is_selected: false, user_role: 'owner' }]); // CLI 1.2.2 shape: personal workspace, no name
      if (a.startsWith('workspace set')) { state = 'ready'; return ok({}); }
      return { stdout: '', stderr: 'unexpected', code: 1 };
    };
    await cli.start();
    expect(calls).toContainEqual(['workspace', 'set', 'only_one']); expect(cli.connect.step).toBe('done'); expect(cli.status.state).toBe('ready');
  });

  it('"No workspace selected" while signed out (the CLI checks the workspace first) still opens the browser sign-in', async () => {
    const cli = new HiggsfieldCli(); cli.bin = '/usr/local/bin/higgsfield'; cli.hosted = () => false; let spawned = false;
    cli.runner = async (_b, args) => args[0] === 'account' ? { stdout: '', stderr: 'Error: No workspace selected.', code: 1 } : { stdout: '', stderr: 'Error: higgsfield: request failed. Hint: Run: hf auth login', code: 1 };
    cli.spawner = () => { spawned = true; return fakeLogin([]).proc; };
    await cli.start(); expect(spawned).toBe(true); expect(cli.connect.step).toBe('signing_in'); cli.cancel();
  });

  it('cancel stops the sign-in; a refused or failed sign-in says so; disconnect signs out; the hosted server refuses', async () => {
    const cli = new HiggsfieldCli(); cli.bin = '/usr/local/bin/higgsfield'; cli.hosted = () => false;
    let signedIn = false; const calls: string[][] = [];
    cli.runner = async (_b, args) => { calls.push(args); const a = args.join(' '); if (a.startsWith('auth logout')) { signedIn = false; return ok({}); } if (a.startsWith('account status')) return signedIn ? ok({ credits: 9 }) : { stdout: '', stderr: 'Not authenticated', code: 1 }; return { stdout: '', stderr: 'unexpected', code: 1 }; };
    let login = fakeLogin(['Waiting for approval...']); cli.spawner = () => login.proc;
    await cli.start(); cli.cancel();
    expect(login.killed()).toBe(true); expect(cli.connect.step).toBe('cancelled'); await tick(); expect(cli.connect.step).toBe('cancelled');
    login = fakeLogin(['Error: access denied']); await cli.start(); await tick(); login.exit(1); await tick();
    expect(cli.connect).toMatchObject({ step: 'failed', error: expect.stringMatching(/did not finish.*access denied/) });
    signedIn = true; await cli.refresh(); expect(cli.status.state).toBe('ready');
    expect(await cli.disconnect()).toMatchObject({ state: 'signed_out' }); expect(calls).toContainEqual(['auth', 'logout']);
    const hosted = new HiggsfieldCli(); hosted.hosted = () => true; hosted.spawner = () => { throw new Error('must not run'); };
    await expect(hosted.start()).rejects.toThrow(/own computer/); await expect(hosted.disconnect()).rejects.toThrow(/hosted/);
  });

  it('reads workspaces and the sign-in link defensively', () => {
    expect(parseWorkspaces({ data: [{ workspace_id: 'w1', title: 'One' }, { id: 'bad id!', name: 'x' }, { id: 'w2' }] })).toEqual([{ id: 'w1', name: 'One' }]);
    // CLI 1.2.2's real output for a Basic-plan account: the personal workspace has no name.
    const real = JSON.parse('[{"id":"fe22770f-f31c-465c-8775-75ec40b4c5fe","name":null,"plan_type":"basic","credits":120,"is_selected":false,"user_role":"owner"}]');
    expect(parseWorkspaces(real)).toEqual([{ id: 'fe22770f-f31c-465c-8775-75ec40b4c5fe', name: 'Personal workspace (basic plan)' }]);
    expect(parseWorkspaces([{ id: 'w3', name: null, plan_type: '<b>x</b>' }])).toEqual([{ id: 'w3', name: 'Personal workspace' }]);
    expect(signInUrlFrom('<a href="http://clerk.higgsfield.ai/x">')).toBeNull();
    expect(signInUrlFrom('https://higgsfield.ai.evil.example/oauth')).toBeNull();
    expect(signInUrlFrom('go to https://clerk.higgsfield.ai/oauth/authorize?a=1&amp;b=2 now')).toBe('https://clerk.higgsfield.ai/oauth/authorize?a=1&b=2');
  });
});

describe('Connect Higgsfield routes', () => {
  let h: Harness;
  beforeEach(async () => { h = await makeHarness(); });
  afterEach(async () => { await h.cleanup(); });

  it('only Ovelle itself can start a sign-in or sign out: JSON body, same origin, never on the hosted server', async () => {
    const { higgsfieldCli } = await import('../src/media/higgsfieldCli.js');
    const saved = { runner: higgsfieldCli.runner, spawner: higgsfieldCli.spawner, bin: higgsfieldCli.bin, hosted: higgsfieldCli.hosted };
    const started: string[][] = [];
    higgsfieldCli.forget(); higgsfieldCli.bin = '/usr/local/bin/higgsfield'; higgsfieldCli.hosted = () => false;
    higgsfieldCli.runner = async (_b, args) => (args[0] === 'account' ? { stdout: '', stderr: 'Not authenticated', code: 1 } : ok({}));
    higgsfieldCli.spawner = (_b, args) => { started.push(args); return fakeLogin([]).proc; };
    const srv = createApp(h.f).listen(0); const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}/api/studio/higgsfield`;
    try {
      // A cross-site form post (no JSON) and a page on another origin are refused before anything runs
      expect((await fetch(`${base}/connect`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' })).status).toBe(400);
      expect((await fetch(`${base}/connect`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: '{}' })).status).toBe(403);
      expect((await fetch(`${base}/disconnect`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'null' }, body: '{}' })).status).toBe(403);
      expect(started).toEqual([]);
      const r = await fetch(`${base}/connect`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base.replace(/\/api.*$/, '') }, body: '{}' });
      expect(r.status).toBe(200); const dto = await r.json();
      expect(dto.connect.step).toBe('signing_in'); expect(started).toEqual([['auth', 'login', '--no-color']]);
      expect((await fetch(`${base}/workspace`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: '../../etc' }) })).status).toBe(400);
      expect((await (await fetch(`${base}/cancel`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json()).connect.step).toBe('cancelled');
      higgsfieldCli.hosted = () => true;
      // Hosted: the local CLI must never be started; without a public address the hosted sign-in cannot begin either
      started.length = 0; delete process.env.OVELLE_PUBLIC_URL;
      expect((await fetch(`${base}/connect`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status).not.toBe(200);
      expect(started).toEqual([]);
    } finally {
      srv.close(); Object.assign(higgsfieldCli, saved); higgsfieldCli.forget();
    }
  });
});
