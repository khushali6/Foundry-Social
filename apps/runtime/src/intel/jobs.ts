import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import { newId, nowIso, safeJson } from '../util/ids.js';
import { FoundryError, isAbort } from '../errors.js';
import { redact } from '../security/redact.js';

export type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'dead' | 'cancelled';
export interface JobDto {
  id: string; kind: string; brandId: string | null; payload: Record<string, unknown>; status: JobStatus; attempts: number; maxAttempts: number; timeoutMs: number;
  idempotencyKey: string | null; runAfter: string; leaseOwner?: string | null; leaseUntil: string | null; heartbeatAt: string | null; checkpoint: unknown; result: unknown; error: string | null;
  cancelRequested: boolean; createdAt: string; updatedAt: string; startedAt: string | null; endedAt: string | null;
}
export interface JobCtx {
  job: JobDto; signal: AbortSignal; attempt: number;
  checkpoint<T>(): T | null; saveCheckpoint(v: unknown): void; heartbeat(): void;
}
export type JobHandler = (payload: any, ctx: JobCtx) => Promise<unknown>;
export interface EnqueueInput { kind: string; brandId?: string | null; payload?: Record<string, unknown>; idempotencyKey?: string; maxAttempts?: number; timeoutMs?: number; delayMs?: number }

/**
 * Durable SQLite job queue. Jobs survive restarts: a worker holds a lease that it renews with heartbeats; a lease that expires
 * (crash, kill -9) makes the job claimable again and the handler resumes from its last checkpoint. Retries use exponential
 * backoff; a job that exhausts its attempts goes to the dead-letter state ('dead') with its last error, and can be retried by hand.
 * Idempotency keys make enqueueing the same logical work twice return the original job.
 */
export class JobQueue {
  readonly owner = newId('worker');
  leaseMs = 30_000; pollMs = 400; maxConcurrent = 2; backoffBaseMs = 2_000;
  private handlers = new Map<string, JobHandler>();
  private running = new Map<string, AbortController>();
  private timer: NodeJS.Timeout | null = null;
  private ticking = false;

  constructor(private db: DB, private bus: EventBus) {}

  register(kind: string, fn: JobHandler) { this.handlers.set(kind, fn); }

  private dto(r: Record<string, any>): JobDto {
    return { id: r.id, kind: r.kind, brandId: r.brand_id, payload: safeJson(r.payload, {}), status: r.status, attempts: r.attempts, maxAttempts: r.max_attempts, timeoutMs: r.timeout_ms,
      idempotencyKey: r.idempotency_key, runAfter: r.run_after, leaseOwner: r.lease_owner, leaseUntil: r.lease_until, heartbeatAt: r.heartbeat_at, checkpoint: safeJson(r.checkpoint, null), result: safeJson(r.result, null),
      error: r.error, cancelRequested: !!r.cancel_requested, createdAt: r.created_at, updatedAt: r.updated_at, startedAt: r.started_at, endedAt: r.ended_at };
  }
  get(id: string): JobDto | null { const r = this.db.prepare('SELECT * FROM jobs WHERE id=?').get(id) as Record<string, any> | undefined; return r ? this.dto(r) : null; }
  list(f: { brandId?: string; status?: string; kind?: string; limit?: number } = {}): JobDto[] {
    const w: string[] = []; const a: unknown[] = [];
    if (f.brandId) { w.push('brand_id=?'); a.push(f.brandId); }
    if (f.status) { w.push('status=?'); a.push(f.status); }
    if (f.kind) { w.push('kind=?'); a.push(f.kind); }
    return (this.db.prepare(`SELECT * FROM jobs ${w.length ? `WHERE ${w.join(' AND ')}` : ''} ORDER BY created_at DESC LIMIT ?`).all(...a, f.limit ?? 100) as Record<string, any>[]).map((r) => this.dto(r));
  }

  enqueue(i: EnqueueInput): JobDto {
    if (i.idempotencyKey) { const ex = this.db.prepare('SELECT * FROM jobs WHERE idempotency_key=?').get(i.idempotencyKey) as Record<string, any> | undefined; if (ex) return this.dto(ex); }
    const id = newId('job'); const now = nowIso();
    this.db.prepare(`INSERT INTO jobs (id,kind,brand_id,payload,status,max_attempts,timeout_ms,idempotency_key,run_after,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, i.kind, i.brandId ?? null, JSON.stringify(i.payload ?? {}), 'queued', i.maxAttempts ?? 3, i.timeoutMs ?? 900_000, i.idempotencyKey ?? null, new Date(Date.now() + (i.delayMs ?? 0)).toISOString(), now, now);
    const j = this.get(id)!; this.emit(j); this.kick(); return j;
  }

  cancel(id: string): JobDto {
    const j = this.get(id); if (!j) throw new FoundryError('missing_input', 'Job not found');
    if (j.status === 'queued') this.finish(id, 'cancelled', { error: 'Cancelled by user' });
    else if (j.status === 'running') { this.db.prepare('UPDATE jobs SET cancel_requested=1, updated_at=? WHERE id=?').run(nowIso(), id); this.running.get(id)?.abort(); }
    return this.get(id)!;
  }
  /** Re-queue a dead, failed or cancelled job (manual dead-letter replay). The checkpoint is kept so work resumes. */
  retry(id: string): JobDto {
    const j = this.get(id); if (!j) throw new FoundryError('missing_input', 'Job not found');
    if (!['dead', 'failed', 'cancelled'].includes(j.status)) throw new FoundryError('bad_request', `Job is ${j.status}; only dead, failed or cancelled jobs can be retried`);
    this.db.prepare("UPDATE jobs SET status='queued', attempts=0, cancel_requested=0, error=NULL, run_after=?, ended_at=NULL, updated_at=? WHERE id=?").run(nowIso(), nowIso(), id);
    const out = this.get(id)!; this.emit(out); this.kick(); return out;
  }

  start() {
    // Leases held by a previous process can never be renewed: make them claimable now (the handler resumes from its checkpoint).
    this.db.prepare("UPDATE jobs SET lease_until=? WHERE status='running' AND (lease_owner IS NULL OR lease_owner!=?)").run(new Date(0).toISOString(), this.owner);
    if (!this.timer) { this.timer = setInterval(() => void this.tick(), this.pollMs); this.timer.unref(); }
    this.kick();
  }
  stop() { if (this.timer) clearInterval(this.timer); this.timer = null; for (const c of this.running.values()) c.abort(new FoundryError('cancelled', 'Shutting down')); }
  private kick() { if (this.timer) setImmediate(() => void this.tick()); }

  /** Claim one ready job (queued and due, or running with an expired lease) for this worker. */
  private claim(): JobDto | null {
    const kinds = [...this.handlers.keys()]; if (!kinds.length) return null;
    const now = nowIso();
    return this.db.transaction(() => {
      const r = this.db.prepare(`SELECT * FROM jobs WHERE kind IN (${kinds.map(() => '?').join(',')}) AND ((status='queued' AND run_after<=?) OR (status='running' AND lease_until<?)) ORDER BY run_after LIMIT 1`).get(...kinds, now, now) as Record<string, any> | undefined;
      if (!r) return null;
      if (this.running.has(r.id)) return null; // our own handler is still on it (e.g. a slow heartbeat); never run it twice
      const lease = new Date(Date.now() + this.leaseMs).toISOString();
      this.db.prepare('UPDATE jobs SET status=?, lease_owner=?, lease_until=?, heartbeat_at=?, attempts=attempts+1, started_at=COALESCE(started_at,?), updated_at=? WHERE id=?').run('running', this.owner, lease, now, now, now, r.id);
      return this.get(r.id);
    })();
  }

  async tick() {
    if (this.ticking) return; this.ticking = true;
    try {
      while (this.running.size < this.maxConcurrent) {
        const j = this.claim(); if (!j) break;
        void this.execute(j);
      }
    } finally { this.ticking = false; }
  }

  private async execute(j: JobDto) {
    const handler = this.handlers.get(j.kind)!;
    const ctrl = new AbortController(); this.running.set(j.id, ctrl);
    this.emit(j);
    const hb = setInterval(() => this.beat(j.id, ctrl), Math.max(50, Math.floor(this.leaseMs / 3))); hb.unref();
    const to = setTimeout(() => ctrl.abort(new FoundryError('timeout', `Job timed out after ${Math.round(j.timeoutMs / 1000)}s`)), j.timeoutMs); to.unref();
    const ctx: JobCtx = {
      job: j, signal: ctrl.signal, attempt: j.attempts,
      checkpoint: <T>() => this.get(j.id)?.checkpoint as T | null,
      saveCheckpoint: (v) => { this.db.prepare('UPDATE jobs SET checkpoint=?, heartbeat_at=?, updated_at=? WHERE id=?').run(JSON.stringify(v), nowIso(), nowIso(), j.id); },
      heartbeat: () => this.beat(j.id, ctrl),
    };
    try {
      const result = await handler(j.payload, ctx);
      this.finish(j.id, 'succeeded', { result }, true);
    } catch (e) {
      const cur = this.get(j.id);
      const reason = ctrl.signal.reason;
      if (cur?.cancelRequested || (isAbort(e) && !(reason instanceof FoundryError && reason.kind === 'timeout') && !(reason instanceof FoundryError && (reason.message === 'Shutting down' || reason.message === 'Lease lost')))) {
        this.finish(j.id, 'cancelled', { error: 'Cancelled' }, true);
      } else if (reason instanceof FoundryError && (reason.message === 'Shutting down' || reason.message === 'Lease lost')) {
        // leave it running; the lease expires and the next process resumes it
      } else {
        const msg = redact(reason instanceof FoundryError && reason.kind === 'timeout' ? reason.message : (e as Error)?.message ?? String(e)).slice(0, 2000);
        const permanent = e instanceof FoundryError && ['bad_request', 'permission', 'auth', 'budget', 'missing_input'].includes(e.kind);
        if (cur?.leaseOwner !== undefined && cur.leaseOwner !== this.owner) { /* lost the lease: another worker owns it now */ }
        else if (permanent || (cur?.attempts ?? 0) >= j.maxAttempts) this.finish(j.id, permanent ? 'failed' : 'dead', { error: msg }, true);
        else {
          const delay = this.backoffBaseMs * 2 ** Math.max(0, (cur?.attempts ?? 1) - 1);
          this.db.prepare("UPDATE jobs SET status='queued', error=?, lease_owner=NULL, lease_until=NULL, run_after=?, updated_at=? WHERE id=? AND lease_owner=?").run(msg, new Date(Date.now() + delay).toISOString(), nowIso(), j.id, this.owner);
          this.emit(this.get(j.id)!);
        }
      }
    } finally {
      clearInterval(hb); clearTimeout(to); this.running.delete(j.id); this.kick();
    }
  }
  private beat(id: string, ctrl: AbortController) {
    const r = this.db.prepare('SELECT cancel_requested FROM jobs WHERE id=?').get(id) as { cancel_requested: number } | undefined;
    if (!r || r.cancel_requested) { ctrl.abort(); return; }
    const res = this.db.prepare('UPDATE jobs SET lease_until=?, heartbeat_at=? WHERE id=? AND lease_owner=?').run(new Date(Date.now() + this.leaseMs).toISOString(), nowIso(), id, this.owner);
    if (!res.changes) ctrl.abort(new FoundryError('cancelled', 'Lease lost')); // someone else owns this job now: stop before doing more paid work
  }
  /** `fenced`: only the worker that still holds the lease may record the outcome (a worker that lost its lease is stale). */
  private finish(id: string, status: JobStatus, o: { result?: unknown; error?: string }, fenced = false) {
    const res = this.db.prepare(`UPDATE jobs SET status=?, result=?, error=?, lease_owner=NULL, lease_until=NULL, ended_at=?, updated_at=? WHERE id=?${fenced ? ' AND lease_owner=?' : ''}`).run(status, o.result === undefined ? null : JSON.stringify(o.result), o.error ?? null, nowIso(), nowIso(), id, ...(fenced ? [this.owner] : []));
    if (res.changes) this.emit(this.get(id)!);
  }
  private emit(j: JobDto) { this.bus.emit({ type: 'job.updated', payload: { id: j.id, kind: j.kind, brandId: j.brandId, status: j.status, attempts: j.attempts, error: j.error } }); }

  /** Test/CLI helper: process jobs until none are ready or running. */
  async drain(timeoutMs = 20_000) {
    const end = Date.now() + timeoutMs;
    for (;;) {
      await this.tick();
      const busy = this.running.size > 0 || !!this.db.prepare("SELECT 1 FROM jobs WHERE status='queued' AND run_after<=? LIMIT 1").get(nowIso());
      if (!busy) return;
      if (Date.now() > end) throw new Error('drain timeout');
      await new Promise((r) => setTimeout(r, 15));
    }
  }
  isRunning(id: string) { return this.running.has(id); }
}
