import type { ApprovalDto, PublishJobDto } from '@ovelle/shared';
import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import type { ApprovalService } from '../services/approvals.js';
import type { AuditLog } from '../services/audit.js';
import type { JobCtx, JobQueue } from './jobs.js';
import type { ZernioConnector } from './connectors.js';
import type { ProductionService } from './production.js';
import type { Crew } from './crew.js';
import { newId, nowIso } from '../util/ids.js';
import { OvelleError } from '../errors.js';
import { sha256 } from './text.js';

/**
 * Calendar & publishing. Nothing reaches a social platform without an explicit human approval of the exact caption, account and
 * time. The publish job re-checks the approval and the draft fingerprint at execution time, sends an Idempotency-Key so a retried
 * job cannot double-post, and records whatever Zernio reports (scheduled / published / partial / failed).
 */
export class PublishingService {
  /** Called after a post was handed to Zernio (scheduled or published) so result collection can be scheduled. */
  onSent: ((i: { brandId: string; accountId: string; publishJobId: string; scheduledFor: string }) => void) | null = null;
  constructor(private db: DB, private bus: EventBus, private jobs: JobQueue, private approvals: ApprovalService, private zernio: ZernioConnector, private production: ProductionService, private crew: Crew, private audit: AuditLog) {
    approvals.onResolved((a) => this.onApproval(a));
  }
  private dto(r: Record<string, any>): PublishJobDto { return { id: r.id, brandId: r.brand_id, draftId: r.draft_id, accountId: r.account_id, platform: r.platform, scheduledFor: r.scheduled_for, status: r.status, approvalId: r.approval_id, jobId: r.job_id, zernioPostId: r.zernio_post_id, platformPostUrl: r.platform_post_url, error: r.error, attempts: r.attempts, createdAt: r.created_at, updatedAt: r.updated_at, caption: r.caption ?? undefined }; }
  get(brandId: string, id: string): PublishJobDto { const r = this.db.prepare('SELECT p.*, d.caption FROM publishing_jobs p JOIN content_drafts d ON d.id=p.draft_id WHERE p.id=? AND p.brand_id=?').get(id, brandId) as Record<string, any> | undefined; if (!r) throw new OvelleError('missing_input', 'Scheduled post not found'); return this.dto(r); }
  list(brandId: string, f: { from?: string; to?: string } = {}): PublishJobDto[] {
    return (this.db.prepare(`SELECT p.*, d.caption FROM publishing_jobs p JOIN content_drafts d ON d.id=p.draft_id WHERE p.brand_id=? ${f.from ? 'AND p.scheduled_for>=?' : ''} ${f.to ? 'AND p.scheduled_for<=?' : ''} ORDER BY p.scheduled_for`).all(...[brandId, ...(f.from ? [f.from] : []), ...(f.to ? [f.to] : [])]) as Record<string, any>[]).map((r) => this.dto(r));
  }
  private set(id: string, p: Record<string, unknown>) { const k = Object.keys(p); this.db.prepare(`UPDATE publishing_jobs SET ${k.map((x) => `${x}=?`).join(',')}, updated_at=? WHERE id=?`).run(...k.map((x) => p[x]), nowIso(), id); const r = this.db.prepare('SELECT brand_id FROM publishing_jobs WHERE id=?').get(id) as { brand_id: string }; this.bus.emit({ type: 'intel.updated', payload: { brandId: r.brand_id, area: 'publishing', publishJobId: id } }); }
  private fingerprint(d: { caption: string; mediaUrl: string | null; platform: string }) { return sha256(`${d.platform}\n${d.caption}\n${d.mediaUrl ?? ''}`).slice(0, 32); }

  /** Ask the owner to approve one post. Returns the pending request; nothing is sent to Zernio yet. */
  request(brandId: string, i: { draftId: string; accountId: string; scheduledFor: string }): PublishJobDto {
    const d = this.production.review(brandId, i.draftId);
    if (!d.qa?.passed) throw new OvelleError('bad_request', `Draft failed QA: ${d.qa?.checks.filter((c) => !c.passed && c.severity === 'block').map((c) => c.label).join(', ')}`);
    const acc = this.db.prepare('SELECT * FROM social_accounts WHERE id=? AND brand_id=?').get(i.accountId, brandId) as Record<string, any> | undefined;
    if (!acc || !acc.authorized || !acc.zernio_account_id) throw new OvelleError('bad_request', 'Choose an account of this brand that is authorized through Zernio');
    if (acc.platform !== d.platform) throw new OvelleError('bad_request', `This draft is for ${d.platform}, the account is on ${acc.platform}`);
    const when = Date.parse(i.scheduledFor); if (!Number.isFinite(when)) throw new OvelleError('bad_request', 'Invalid date'); if (when < Date.now() - 60_000) throw new OvelleError('bad_request', 'Scheduled time is in the past');
    const open = this.db.prepare("SELECT id FROM publishing_jobs WHERE draft_id=? AND status IN ('awaiting_approval','approved','publishing','scheduled')").get(i.draftId) as { id: string } | undefined;
    if (open) throw new OvelleError('bad_request', 'This draft already has a pending or scheduled post');
    const id = newId('pub'); const iso = new Date(when).toISOString();
    this.db.prepare('INSERT INTO publishing_jobs (id,brand_id,draft_id,account_id,platform,scheduled_for,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)').run(id, brandId, d.id, acc.id, d.platform, iso, 'awaiting_approval', nowIso(), nowIso());
    const a = this.approvals.request({ agentId: 'leo', kind: 'tool_action', dedupeKey: `publish:${id}`, title: `Publish to ${acc.platform} @${acc.handle} on ${iso.slice(0, 16).replace('T', ' ')} UTC`,
      description: `Leo wants to schedule this post through Zernio.\n\nAccount: ${acc.platform} @${acc.handle}\nWhen: ${iso}\n\n${d.caption}${d.mediaUrl ? `\n\nMedia: ${d.mediaUrl}` : ''}`,
      proposedAction: { type: 'intel.publish', brandId, publishJobId: id, platform: d.platform, account: `@${acc.handle}`, scheduledFor: iso, fingerprint: this.fingerprint(d) } });
    this.set(id, { approval_id: a.id });
    this.crew.work('leo', null, 'waiting_approval', `Waiting for approval: ${acc.platform} post`);
    this.audit.log('leo', 'publish.requested', id, { platform: d.platform, scheduledFor: iso });
    return this.get(brandId, id);
  }
  /**
   * Ask the owner to approve several posts at once (a hook test's versions): one approval listing every post, its time and caption.
   * Each post is checked like a single one (QA, account, no open post for the draft) and, when sent, against its own approved fingerprint.
   */
  requestBatch(brandId: string, items: { draftId: string; accountId: string; scheduledFor: string }[], title: string): { approvalId: string; jobs: { id: string; draftId: string }[] } {
    if (items.length < 2 || items.length > 6) throw new OvelleError('bad_request', 'A batch has 2 to 6 posts');
    const checked = items.map((i) => {
      const d = this.production.review(brandId, i.draftId);
      if (!d.qa?.passed) throw new OvelleError('bad_request', `Draft failed QA: ${d.qa?.checks.filter((c) => !c.passed && c.severity === 'block').map((c) => c.label).join(', ')}`);
      const acc = this.db.prepare('SELECT * FROM social_accounts WHERE id=? AND brand_id=?').get(i.accountId, brandId) as Record<string, any> | undefined;
      if (!acc || !acc.authorized || !acc.zernio_account_id) throw new OvelleError('bad_request', 'Choose an account of this brand that is authorized through Zernio');
      if (acc.platform !== d.platform) throw new OvelleError('bad_request', `This draft is for ${d.platform}, the account is on ${acc.platform}`);
      const when = Date.parse(i.scheduledFor); if (!Number.isFinite(when)) throw new OvelleError('bad_request', 'Invalid date'); if (when < Date.now() - 60_000) throw new OvelleError('bad_request', 'Scheduled time is in the past');
      if (this.db.prepare("SELECT id FROM publishing_jobs WHERE draft_id=? AND status IN ('awaiting_approval','approved','publishing','scheduled')").get(i.draftId)) throw new OvelleError('bad_request', 'One of these drafts already has a pending or scheduled post');
      return { d, acc, iso: new Date(when).toISOString() };
    });
    const jobs = this.db.transaction(() => checked.map((c) => { const id = newId('pub'); this.db.prepare('INSERT INTO publishing_jobs (id,brand_id,draft_id,account_id,platform,scheduled_for,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)').run(id, brandId, c.d.id, c.acc.id, c.d.platform, c.iso, 'awaiting_approval', nowIso(), nowIso()); return { id, draftId: c.d.id, c }; }))();
    const a = this.approvals.request({ agentId: 'leo', kind: 'tool_action', dedupeKey: `publish-batch:${jobs.map((j) => j.id).join(',')}`, title,
      description: `Leo wants to schedule ${jobs.length} posts through Zernio. Approving sends all of them, each at its own time.\n\n${jobs.map((j, k) => `${k + 1}. ${j.c.acc.platform} @${j.c.acc.handle}, ${j.c.iso.slice(0, 16).replace('T', ' ')} UTC\n${j.c.d.caption.slice(0, 280)}${j.c.d.mediaUrl ? `\nMedia: ${j.c.d.mediaUrl}` : ''}`).join('\n\n')}`,
      proposedAction: { type: 'intel.publish_batch', brandId, items: jobs.map((j) => ({ publishJobId: j.id, platform: j.c.d.platform, account: `@${j.c.acc.handle}`, scheduledFor: j.c.iso, fingerprint: this.fingerprint(j.c.d) })) } });
    for (const j of jobs) this.set(j.id, { approval_id: a.id });
    this.crew.work('leo', null, 'waiting_approval', `Waiting for approval: ${jobs.length} posts`);
    this.audit.log('leo', 'publish.batch_requested', a.id, { posts: jobs.length });
    return { approvalId: a.id, jobs: jobs.map((j) => ({ id: j.id, draftId: j.draftId })) };
  }
  /** The fingerprint the owner approved for this post (single or batch approval). */
  private approvedFingerprint(a: ApprovalDto, publishJobId: string): string | undefined {
    const pa = a.proposedAction as { type?: string; fingerprint?: string; publishJobId?: string; items?: { publishJobId: string; fingerprint: string }[] };
    if (pa.type === 'intel.publish') return pa.publishJobId === publishJobId ? pa.fingerprint : undefined;
    if (pa.type === 'intel.publish_batch') return pa.items?.find((x) => x.publishJobId === publishJobId)?.fingerprint;
    return undefined;
  }
  private onApproval(a: ApprovalDto) {
    const pb = a.proposedAction as { type?: string; items?: { publishJobId: string }[] };
    if (pb.type === 'intel.publish_batch' && Array.isArray(pb.items)) { for (const it of pb.items) this.approveOne(a, it.publishJobId); return; }
    const pa = a.proposedAction as { type?: string; publishJobId?: string; brandId?: string }; if (pa.type !== 'intel.publish' || !pa.publishJobId) return;
    this.approveOne(a, pa.publishJobId);
  }
  private approveOne(a: ApprovalDto, publishJobId: string) {
    const pa = { publishJobId };
    const r = this.db.prepare('SELECT * FROM publishing_jobs WHERE id=?').get(pa.publishJobId) as Record<string, any> | undefined; if (!r || r.approval_id !== a.id || r.status !== 'awaiting_approval') return;
    this.crew.idle('leo');
    if (a.status !== 'approved') { this.set(r.id, { status: 'rejected', error: a.decisionComment ?? 'Rejected by owner' }); return; }
    const job = this.jobs.enqueue({ kind: 'publish.post', brandId: r.brand_id, payload: { publishJobId: r.id }, idempotencyKey: `publish:${r.id}`, maxAttempts: 4 });
    this.set(r.id, { status: 'approved', job_id: job.id });
  }
  cancel(brandId: string, id: string): PublishJobDto {
    const p = this.get(brandId, id);
    if (p.status === 'awaiting_approval' && p.approvalId) { this.approvals.resolve(p.approvalId, 'reject', 'Cancelled by owner'); this.set(id, { status: 'cancelled' }); }
    else if (p.status === 'approved') { if (p.jobId) try { this.jobs.cancel(p.jobId); } catch { /* done */ } this.set(id, { status: 'cancelled' }); }
    else throw new OvelleError('bad_request', p.status === 'unknown' || p.status === 'publishing' ? "We're still confirming whether this post reached Zernio — check the account in Zernio before cancelling" : p.status === 'scheduled' ? 'Already handed to Zernio — cancel it in Zernio' : `Cannot cancel a ${p.status} post`);
    return this.get(brandId, id);
  }

  /** Job handler — the only code path that calls Zernio createPost. */
  async execute(p: { publishJobId: string }, ctx: JobCtx) {
    const r = this.db.prepare('SELECT * FROM publishing_jobs WHERE id=?').get(p.publishJobId) as Record<string, any> | undefined;
    if (!r || !['approved', 'publishing', 'unknown'].includes(r.status)) return { skipped: r?.status ?? 'missing' };
    const wasUncertain = r.status === 'unknown' || r.status === 'publishing'; // an earlier attempt may have reached Zernio
    const a = r.approval_id ? this.approvals.get(r.approval_id) : null;
    if (!a || a.status !== 'approved') { this.set(r.id, { status: 'failed', error: 'No valid approval on record — refusing to publish' }); return { refused: true }; }
    const d = this.production.get(r.brand_id, r.draft_id);
    if (this.fingerprint(d) !== this.approvedFingerprint(a, r.id)) { this.set(r.id, { status: 'failed', error: 'The draft changed after approval — request approval again' }); return { refused: 'changed' }; }
    const acc = this.db.prepare('SELECT * FROM social_accounts WHERE id=?').get(r.account_id) as Record<string, any> | undefined;
    if (!acc?.authorized || !acc.zernio_account_id) { this.set(r.id, { status: 'failed', error: 'Account is no longer authorized' }); return { refused: 'account' }; }
    this.set(r.id, { status: 'publishing', attempts: (r.attempts ?? 0) + 1 });
    this.crew.work('leo', null, 'working', `Scheduling ${d.platform} post via Zernio`);
    try {
      const res = await this.zernio.createPost({ content: d.caption, platform: d.platform, accountId: acc.zernio_account_id, scheduledFor: r.scheduled_for, mediaUrls: d.mediaUrl ? [d.mediaUrl] : [], externalId: r.id }, `foundry-${r.id}`, r.brand_id, ctx.signal);
      if (res.duplicate) {
        // After an attempt we couldn't confirm, "duplicate" means that attempt DID go through: record it as sent, never post again.
        if (wasUncertain && res.postId) { res.duplicate = false; res.status = res.status === 'duplicate' ? 'scheduled' : res.status; res.error = null; this.audit.log('leo', 'publish.reconciled', r.id, { zernioPostId: res.postId }); }
        else { this.set(r.id, { status: 'failed', error: `Zernio rejected a duplicate of post ${res.postId ?? ''} (same content within 24 h)` }); return res; }
      }
      const status = res.partial ? 'partial' : res.status === 'published' ? 'published' : res.status === 'failed' ? 'failed' : 'scheduled';
      this.set(r.id, { status, zernio_post_id: res.postId, platform_post_url: res.url, error: res.error ?? null });
      this.db.prepare("UPDATE content_drafts SET status=?, updated_at=? WHERE id=?").run(status === 'published' ? 'published' : status === 'failed' ? 'failed' : 'scheduled', nowIso(), d.id);
      if (res.postId) {
        const camp = d.campaignId; const now = nowIso();
        this.db.prepare("INSERT OR IGNORE INTO content_items (id,brand_id,account_id,platform,external_id,url,kind,caption,published_at,source,campaign_id,draft_id,ingested_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,'foundry',?,?,?,?)")
          .run(newId('ci'), r.brand_id, acc.id, d.platform, String(res.postId), res.url, d.format, d.caption, r.scheduled_for, camp, d.id, now, now);
      }
      this.audit.log('leo', 'publish.sent', r.id, { status, zernioPostId: res.postId });
      if (status === 'published' || status === 'scheduled') { this.crew.celebrate('leo', `${d.platform} post ${status}`); try { this.onSent?.({ brandId: r.brand_id, accountId: acc.id, publishJobId: r.id, scheduledFor: r.scheduled_for }); } catch { /* collection is best effort */ } } else this.crew.idle('leo');
      return res;
    } catch (e) {
      this.crew.idle('leo');
      const fe = e instanceof OvelleError ? e : null;
      const permanent = !!fe && ['auth', 'bad_request', 'budget', 'permission', 'missing_input'].includes(fe.kind);
      const last = (this.db.prepare('SELECT attempts FROM jobs WHERE id=?').get(ctx.job?.id ?? '') as { attempts: number } | undefined)?.attempts ?? 1;
      // A lost connection or timeout after sending is not proof the post failed: mark it "unknown" and retry with the same
      // Idempotency-Key (Zernio returns the original post instead of creating a second one).
      const uncertain = !permanent && !!fe && ['network', 'timeout', 'server'].includes(fe.kind);
      const msg = uncertain ? `Couldn't confirm whether Zernio received this post (${fe!.kind}). ${last >= 4 ? 'Check the account or Zernio before posting it again.' : 'Checking again with the same request — it cannot be posted twice.'}` : (e as Error).message.slice(0, 500);
      // The platform or Zernio refused our authorization: flag the account so the owner is asked to reconnect it.
      // An auth error can mean two things: our Zernio key itself was refused (fix the key, the account is fine), or the
      // social account's own login expired (reconnect that account). Asking Zernio for the account list tells them apart.
      if (fe?.kind === 'auth') {
        let zernioKeyBad = false; let accountLive = false;
        try { const list = await this.zernio.listAccounts(); accountLive = list.some((a) => a.id === acc.zernio_account_id && a.active); }
        catch (e2) { zernioKeyBad = e2 instanceof OvelleError && e2.kind === 'auth'; }
        try {
          if (zernioKeyBad) this.bus.emit({ type: 'intel.updated', payload: { brandId: r.brand_id, area: 'publishing', zernioKey: 'refused' } });
          else { this.db.prepare("UPDATE social_accounts SET status='needs_reconnect', sync_error=? WHERE id=?").run(accountLive ? 'The platform refused this post: reconnect this account in Zernio, then retry.' : 'This account is no longer connected in Zernio: reconnect it, then retry.', acc.id); this.bus.emit({ type: 'intel.updated', payload: { brandId: r.brand_id, area: 'accounts', reconnect: acc.id } }); }
        } catch { /* best effort */ }
        if (zernioKeyBad) { this.set(r.id, { status: 'failed', error: 'Zernio refused Ovelle’s API key. Replace the Zernio key in Settings → Connections, then retry this post.' }); throw e; }
      }
      this.set(r.id, { status: permanent ? 'failed' : uncertain ? 'unknown' : last >= 4 ? 'failed' : 'approved', error: msg });
      throw e;
    }
  }
}
