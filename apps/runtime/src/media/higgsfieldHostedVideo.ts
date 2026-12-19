import { OvelleError } from '../errors.js';
import { redact } from '../security/redact.js';
import { sleep } from '../util/ids.js';
import { findString, findVideoUrl, jobStatus, parseJson, type HfStatus, type HfVideoSource } from './higgsfieldCli.js';
import type { HiggsfieldMcp } from './higgsfieldMcp.js';
import type { HiggsfieldHosted } from '../services/higgsfieldHosted.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const HOSTED_MARKER = 'higgsfield-mcp';
/** Reads a job id only where a job id is expected, and only if it is a UUID (the next tool call would refuse anything else). */
export function jobIdFrom(...parts: unknown[]): string | null {
  for (const p of parts) { const j = typeof p === 'string' ? parseJson(p) : p; const id = findString(j, /^(job_?id|jobId)$/i) ?? findString(j, /^id$/i); if (id && UUID.test(id)) return id; }
  return null;
}

/**
 * Video on a hosted Ovelle, through the user's own Higgsfield account (see higgsfieldHosted.ts). Same shape as the local connector so the
 * studio's approval, credit cap, reservation and resume code is shared. How a clip is paid for:
 *   1. ask Higgsfield what exactly this request costs (free) and receive a quote reference;
 *   2. refuse if that is more than the credits the owner approved;
 *   3. generate by sending only that quote reference, so what is made is exactly what was priced;
 *   4. hand the job id over at once (a restart waits on the same job and never pays twice), then wait for the result.
 * Ovelle never sends Higgsfield's billing switches. Text-to-video only for now: reference photos need a public link, which a private
 * server does not have, so they are not sent.
 */
export class HiggsfieldHostedVideo implements HfVideoSource {
  private cur: HfStatus = { state: 'unchecked', detail: '', plan: null, credits: null, checkedAt: null, installed: true };
  private costs = new Map<string, { at: number; credits: number }>();
  private warming: Promise<void> | null = null;
  constructor(private hf: HiggsfieldHosted, private mcp: HiggsfieldMcp = hf.mcp, private wait: (ms: number, s?: AbortSignal) => Promise<unknown> = sleep) {}

  hosted() { return false; } // this source works on the hosted server; `hosted()` means "the local connector cannot run here"
  get status(): HfStatus { return this.cur; }
  readyToken() { return this.cur.state === 'ready' ? HOSTED_MARKER : null; }
  async refresh(maxAgeMs = 0): Promise<HfStatus> {
    const s = await this.hf.status(maxAgeMs === 0);
    this.cur = { state: s.state, detail: s.detail, plan: s.plan, credits: s.credits, checkedAt: s.checkedAt, installed: true };
    return this.cur;
  }
  private params(prompt: string, durationSec: number, aspectRatio: string) {
    return { model: 'auto', prompt, count: 1, duration: durationSec, aspect_ratio: aspectRatio, generate_audio: false };
  }
  async cost(durationSec: number, aspectRatio = '9:16'): Promise<number | null> {
    const k = `${durationSec}:${aspectRatio}`; const hit = this.costs.get(k);
    if (hit && Date.now() - hit.at < 3600_000) return hit.credits;
    try { const { credits } = await this.mcp.estimate(this.params('A calm product shot', durationSec, aspectRatio)); this.costs.set(k, { at: Date.now(), credits }); return credits; } catch { return null; }
  }
  cachedCost(durationSec: number, aspectRatio = '9:16') { return this.costs.get(`${durationSec}:${aspectRatio}`)?.credits ?? null; }
  async warmCosts(durations: number[] = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]): Promise<void> {
    if (this.warming) return this.warming;
    this.warming = (async () => { for (const d of durations) { if (this.cur.state !== 'ready') break; await this.cost(d); } })().finally(() => { this.warming = null; });
    return this.warming;
  }

  async video(req: { prompt: string; durationSec: number; aspectRatio: string; references: string[] }, signal: AbortSignal | undefined, opts: { resumeId?: string | null; onSubmitted?: (id: string) => void; maxCredits?: number | null } = {}): Promise<{ url: string; jobId: string }> {
    let id = opts.resumeId ?? null;
    if (id && !UUID.test(id)) throw new OvelleError('bad_request', 'The saved Higgsfield job id is not valid, so it was not resumed');
    if (!id) {
      const ws = this.hf.account.status().workspaceId; if (ws) await this.mcp.selectWorkspace(ws);
      const est = await this.mcp.estimate(this.params(req.prompt, req.durationSec, req.aspectRatio));
      if (!est.quote) throw new OvelleError('invalid_response', 'Higgsfield did not give a price reference for this clip, so nothing was started (not charged)', { detail: 'not_charged' });
      if (opts.maxCredits != null && est.credits > opts.maxCredits + 0.01) throw new OvelleError('bad_request', `Higgsfield now prices this clip at ${Math.ceil(est.credits)} credits, more than the ${Math.ceil(opts.maxCredits)} you approved. Nothing was started (not charged).`, { detail: 'not_charged' });
      const bal = await this.mcp.balance(); if (Number.isFinite(bal.credits) && bal.credits < est.credits) throw new OvelleError('bad_request', `This clip needs about ${Math.ceil(est.credits)} Higgsfield credits and you have ${Math.floor(bal.credits)}. Nothing was started (not charged).`, { detail: 'not_charged' });
      if (signal?.aborted) throw new OvelleError('cancelled', 'Cancelled');
      const r = await this.mcp.call('generate_video_batch', { requests: [{ index: 0, params: { ref: est.quote } }] });
      id = jobIdFrom(r.data, r.text);
      if (!id) throw new OvelleError('invalid_response', 'Higgsfield accepted the video request but did not say which job it started (it may have been charged)');
      opts.onSubmitted?.(id);
    }
    const deadline = Date.now() + 20 * 60_000; let last = '';
    while (Date.now() < deadline) {
      if (signal?.aborted) throw new OvelleError('cancelled', 'Cancelled');
      const w = await this.mcp.call('jobs_wait', { jobs: [{ index: 0, job_id: id }], timeout_seconds: 15 });
      let j: unknown = w.data ?? parseJson(w.text); let st = jobStatus(j); let url = findVideoUrl(j);
      if (!url && !(st && /fail|error|cancel|nsfw|reject/.test(st))) { const s = await this.mcp.call('job_status', { jobId: id }); j = s.data ?? parseJson(s.text); st = jobStatus(j) ?? st; url = findVideoUrl(j); }
      if (st && /nsfw|reject/.test(st)) throw new OvelleError('refusal', 'Higgsfield filtered the video as unsafe (not charged). Try a different visual.', { detail: 'not_charged' });
      if (st && /cancel/.test(st)) throw new OvelleError('server', 'The Higgsfield job was cancelled (not charged)', { detail: 'not_charged' });
      if (st && /fail|error/.test(st)) { const why = findString(j, /^(error|message|reason)$/i); throw new OvelleError('server', `The Higgsfield job failed${why ? `: ${redact(why.slice(0, 200))}` : ''} (not charged)`, { detail: 'not_charged' }); }
      if (url && (!st || /complet|succe|done|finish|ready/.test(st))) { void this.refresh().catch(() => undefined); return { url, jobId: id }; }
      last = st ?? last; await this.wait(3000, signal);
    }
    throw new OvelleError('timeout', `Higgsfield job ${id} did not finish in 20 minutes${last ? ` (last status: ${last})` : ''}. It is saved, and Retry waits on the same job instead of paying again.`);
  }
}
