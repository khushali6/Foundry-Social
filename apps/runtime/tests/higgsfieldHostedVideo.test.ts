import { describe, expect, it } from 'vitest';
import { HiggsfieldHostedVideo, jobIdFrom } from '../src/media/higgsfieldHostedVideo.js';

const JOB = '11111111-2222-4333-8444-555555555555';
const WS = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
function make(o: { credits?: number; balance?: number; quote?: string | null; submit?: unknown; waits?: any[]; statuses?: any[] } = {}) {
  const calls: { tool: string; args: any }[] = []; const waits = [...(o.waits ?? [])]; const statuses = [...(o.statuses ?? [])];
  const mcp: any = {
    selectWorkspace: async (id: string) => { calls.push({ tool: 'select_workspace', args: { id } }); },
    estimate: async (p: unknown) => { calls.push({ tool: 'estimate', args: p }); return { credits: o.credits ?? 35, quote: o.quote === undefined ? 'quote:abc123' : o.quote }; },
    balance: async () => ({ credits: o.balance ?? 120, plan: 'basic' }),
    call: async (tool: string, args: any) => {
      calls.push({ tool, args });
      if (tool === 'generate_video_batch') return { data: o.submit ?? { jobs: [{ job_id: JOB }] }, text: '' };
      if (tool === 'jobs_wait') return { data: waits.shift() ?? { jobs: [{ job_id: JOB, status: 'in_progress' }] }, text: '' };
      if (tool === 'job_status') return { data: statuses.shift() ?? { status: 'in_progress' }, text: '' };
      throw new Error('unexpected ' + tool);
    },
  };
  const hf: any = { mcp, account: { status: () => ({ workspaceId: WS }) }, status: async () => ({ state: 'ready', detail: 'ok', plan: 'basic', credits: 120, checkedAt: 'now', installed: true }) };
  return { v: new HiggsfieldHostedVideo(hf, mcp, async () => undefined), calls };
}
const req = { prompt: 'a calm pour', durationSec: 5, aspectRatio: '9:16', references: [] as string[] };

describe('hosted Higgsfield video', () => {
  it('prices first, then generates only the quote, hands over the job id before waiting, and returns the link', async () => {
    const { v, calls } = make({ waits: [{ jobs: [{ job_id: JOB, status: 'completed', result: { video_url: 'https://cdn.example.com/a.mp4' } }] }] });
    const seen: string[] = [];
    const out = await v.video(req, undefined, { maxCredits: 35, onSubmitted: (id) => { seen.push(id); expect(calls.some((c) => c.tool === 'jobs_wait')).toBe(false); } });
    expect(out).toEqual({ url: 'https://cdn.example.com/a.mp4', jobId: JOB }); expect(seen).toEqual([JOB]);
    const order = calls.map((c) => c.tool); expect(order.indexOf('estimate')).toBeLessThan(order.indexOf('generate_video_batch'));
    const gen = calls.find((c) => c.tool === 'generate_video_batch')!.args;
    expect(gen).toEqual({ requests: [{ index: 0, params: { ref: 'quote:abc123' } }] }); // nothing but the priced quote
    const est = calls.find((c) => c.tool === 'estimate')!.args;
    expect(est).toMatchObject({ model: 'auto', count: 1, duration: 5, aspect_ratio: '9:16', generate_audio: false });
    expect(JSON.stringify(calls)).not.toMatch(/use_credits|use_unlim|use_free|continue_usage/);
  });
  it('does not start when Higgsfield now charges more than was approved, or the balance is too low, or there is no quote', async () => {
    for (const [o, re] of [[{ credits: 80 }, /more than the 35 you approved/], [{ balance: 20 }, /you have 20/], [{ quote: null }, /price reference/]] as const) {
      const { v, calls } = make(o);
      await expect(v.video(req, undefined, { maxCredits: 35 })).rejects.toThrow(re);
      expect(calls.some((c) => c.tool === 'generate_video_batch')).toBe(false);
    }
  });
  it('a resumed job is waited on and never priced or created again', async () => {
    const { v, calls } = make({ waits: [{ status: 'completed', video: { url: 'https://cdn.example.com/b.mp4' } }] });
    expect((await v.video(req, undefined, { resumeId: JOB })).url).toBe('https://cdn.example.com/b.mp4');
    expect(calls.map((c) => c.tool)).toEqual(['jobs_wait']);
    await expect(v.video(req, undefined, { resumeId: 'not a uuid' })).rejects.toThrow(/not valid/);
  });
  it('falls back to the job status when the wait reply has no link, and reports failures and filters as not charged', async () => {
    const a = make({ waits: [{ status: 'completed' }], statuses: [{ status: 'completed', output: { url: 'https://cdn.example.com/c.mp4' } }] });
    expect((await a.v.video(req, undefined, { resumeId: JOB })).url).toBe('https://cdn.example.com/c.mp4');
    await expect(make({ waits: [{ status: 'failed', error: 'boom' }] }).v.video(req, undefined, { resumeId: JOB })).rejects.toThrow(/failed: boom.*not charged/);
    await expect(make({ waits: [{ status: 'nsfw' }] }).v.video(req, undefined, { resumeId: JOB })).rejects.toMatchObject({ kind: 'refusal' });
  });
  it('a reply with no job id is an error that says the clip may have been charged', async () => {
    const { v } = make({ submit: { ok: true } });
    await expect(v.video(req, undefined, {})).rejects.toThrow(/may have been charged/);
    expect(jobIdFrom({ workspace_id: WS }, 'text')).toBeNull(); expect(jobIdFrom({ jobs: [{ job_id: JOB }] })).toBe(JOB);
  });
  it('stops waiting when cancelled and reports the state the studio reads', async () => {
    const { v } = make(); const ac = new AbortController(); ac.abort();
    await expect(v.video(req, ac.signal, { resumeId: JOB })).rejects.toMatchObject({ kind: 'cancelled' });
    expect(v.readyToken()).toBeNull(); await v.refresh(); expect(v.readyToken()).toBe('higgsfield-mcp'); expect(v.status.credits).toBe(120); expect(v.hosted()).toBe(false);
  });
});
