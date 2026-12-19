import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HiggsfieldCli, cliEnv, findCli, findJobId, findVideoUrl, type HfRun } from '../src/media/higgsfieldCli.js';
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

  it('reads sign-in, plan and credits from `account status`, and warms the credit table', async () => {
    const { cli, calls } = fakeCli({ 'account status': ok({ email: 'x', plan: 'Creator', credits: 412.5 }), 'model get': ok(MODEL), 'generate cost': (a) => ok({ credits: Number(a.find((x) => x.startsWith('--duration='))!.split('=')[1]) * 3 }) });
    const st = await cli.refresh();
    expect(st).toMatchObject({ state: 'ready', plan: 'Creator', credits: 412.5, installed: true });
    expect(cli.readyToken()).toBe('higgsfield-cli');
    await cli.warmCosts([5, 10]);
    expect(cli.cachedCost(5)).toBe(15); expect(cli.cachedCost(10)).toBe(30);
    const cost = calls.find((c) => c.args[0] === 'generate' && c.args[1] === 'cost')!;
    expect(cost.args).toEqual(expect.arrayContaining(['seedance_2_0', expect.stringMatching(/^--duration=\d+$/), '--aspect_ratio=9:16', '--resolution=1080p', '--generate_audio=false', '--json']));
  });

  it('signed out, no workspace, not installed and hosted are told apart, and none of them is "ready"', async () => {
    let r = fakeCli({ 'account status': { stdout: '', stderr: 'Error: Not authenticated. Run higgsfield auth login', code: 1 } });
    expect(await r.cli.refresh()).toMatchObject({ state: 'signed_out' }); expect(r.cli.readyToken()).toBeNull();
    r = fakeCli({ 'account status': { stdout: '', stderr: 'No workspace selected. Hint: Run: hf workspace set <workspace_id>', code: 1 } });
    expect(await r.cli.refresh()).toMatchObject({ state: 'no_workspace' }); expect(r.cli.readyToken()).toBeNull();
    const none = new HiggsfieldCli(); none.hosted = () => false; process.env.PATH = '/nonexistent'; delete process.env.OVELLE_HIGGSFIELD_CLI;
    expect(await none.refresh()).toMatchObject({ state: 'not_installed', installed: false }); expect(none.readyToken()).toBeNull();
    const hosted = new HiggsfieldCli(); hosted.hosted = () => true; hosted.runner = async () => { throw new Error('must not run on the hosted server'); };
    expect(await hosted.refresh()).toMatchObject({ state: 'hosted' }); expect(hosted.readyToken()).toBeNull();
  });

  it('never runs `hf` (another tool uses that name) and passes only an allowlisted environment', async () => {
    process.env.PATH = '/nonexistent'; delete process.env.OVELLE_HIGGSFIELD_CLI; expect(findCli()).toBeNull();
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
