import { createHash } from 'node:crypto';
import { OvelleError, type FailureKind } from '../errors.js';
import { sleep } from '../util/ids.js';

/**
 * Concurrency limiter with FIFO hand-over. A waiter that is aborted leaves the queue immediately (it never later consumes a slot),
 * and `release` hands the slot straight to the next waiter so a burst cannot overshoot `max`.
 */
export class Limiter {
  active = 0; cooldownUntil = 0;
  private waiters: { grant: () => void }[] = [];
  constructor(public max: number) {}
  get queued() { return this.waiters.length; }
  setMax(n: number) { this.max = Math.max(1, n); while (this.active < this.max && this.waiters.length) { this.active++; this.waiters.shift()!.grant(); } }
  async acquire(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) throw new OvelleError('cancelled', 'Cancelled before a model slot was free');
    if (this.active < this.max) this.active++;
    else {
      await new Promise<void>((resolve, reject) => {
        const onAbort = () => { const i = this.waiters.indexOf(w); if (i >= 0) this.waiters.splice(i, 1); reject(new OvelleError('cancelled', 'Cancelled while waiting for a model slot')); };
        const w = { grant: () => { signal?.removeEventListener('abort', onAbort); resolve(); } };
        signal?.addEventListener('abort', onAbort, { once: true });
        this.waiters.push(w);
      });
    }
    const wait = this.cooldownUntil - Date.now();
    if (wait > 0) { try { await sleep(Math.min(wait, 60_000), signal); } catch (e) { this.release(); throw e; } }
  }
  release() { const next = this.waiters.shift(); if (next) next.grant(); else this.active = Math.max(0, this.active - 1); }
}

export type BreakerState = 'closed' | 'open' | 'half_open';
export interface BreakerSnapshot { state: BreakerState; reason: string | null; kind: FailureKind | null; openUntil: string | null; recentFailures: number }

/**
 * Per-provider circuit breaker.
 *  - auth / quota → open for 10 minutes, or until the provider's key changes (key fingerprint differs) — retrying cannot help.
 *  - 5 outage-type failures (server / network / timeout) within 60 s → open for 30 s, doubling (max 5 min) when the half-open probe fails.
 *  - rate limits never open the breaker; the limiter cooldown handles them.
 * While open, calls fail fast with `circuit_open` so the gateway moves to a fallback model on another provider instead of hammering this one.
 */
export class CircuitBreaker {
  state: BreakerState = 'closed'; reason: string | null = null; kind: FailureKind | null = null;
  private openUntil = 0; private failures: number[] = []; private probing = false; private keyFp: string | null = null; private backoffMs = 30_000;
  constructor(private now: () => number = Date.now) {}
  /** Throws `circuit_open` when the call must not be sent. `keyFp` lets an auth/quota trip reset itself as soon as the key is replaced. */
  check(keyFp: string | null) {
    if (this.state === 'closed') return;
    if ((this.kind === 'auth' || this.kind === 'quota') && this.keyFp !== keyFp) { this.reset(); return; }
    if (this.state === 'open' && this.now() >= this.openUntil) { this.state = 'half_open'; this.probing = false; }
    if (this.state === 'half_open' && !this.probing) { this.probing = true; return; } // exactly one probe goes through
    throw new OvelleError('circuit_open', `Provider paused after repeated ${this.kind ?? 'failures'}: ${this.reason ?? ''}`.trim(), { retryAfterMs: Math.max(0, this.openUntil - this.now()) });
  }
  success() { if (this.state !== 'closed' || this.failures.length) this.reset(); }
  failure(kind: FailureKind, message: string, keyFp: string | null) {
    const t = this.now();
    if (kind === 'auth' || kind === 'quota') return this.trip(kind, message, 10 * 60_000, keyFp);
    if (kind === 'server' || kind === 'network' || kind === 'timeout') {
      if (this.state === 'half_open') { this.backoffMs = Math.min(this.backoffMs * 2, 5 * 60_000); return this.trip(kind, message, this.backoffMs, keyFp); }
      this.failures = [...this.failures.filter((x) => t - x < 60_000), t];
      if (this.failures.length >= 5) this.trip(kind, message, this.backoffMs, keyFp);
      return;
    }
    if (this.state === 'half_open') this.probing = false; // e.g. bad_request on the probe says nothing about provider health
  }
  /** A provider said "wait this long" (a per-model rate limit): skip this scope until then, so calls go to the next model at once. */
  pause(kind: FailureKind, message: string, ms: number, keyFp: string | null) { this.trip(kind, message, ms, keyFp); }
  private trip(kind: FailureKind, message: string, ms: number, keyFp: string | null) {
    this.state = 'open'; this.kind = kind; this.reason = message.slice(0, 200); this.openUntil = this.now() + ms; this.keyFp = keyFp; this.probing = false;
  }
  reset() { this.state = 'closed'; this.kind = null; this.reason = null; this.openUntil = 0; this.failures = []; this.probing = false; this.backoffMs = 30_000; }
  snapshot(): BreakerSnapshot {
    return { state: this.state === 'open' && this.now() >= this.openUntil ? 'half_open' : this.state, reason: this.reason, kind: this.kind, openUntil: this.openUntil ? new Date(this.openUntil).toISOString() : null, recentFailures: this.failures.length };
  }
}

/** Sliding one-minute window of retries per provider, so N agents retrying one sick provider cannot multiply into a storm. */
export class RetryBudget {
  private stamps = new Map<string, number[]>();
  constructor(private now: () => number = Date.now) {}
  take(key: string, perMinute: number): boolean {
    const t = this.now(); const s = (this.stamps.get(key) ?? []).filter((x) => t - x < 60_000);
    if (s.length >= perMinute) { this.stamps.set(key, s); return false; }
    s.push(t); this.stamps.set(key, s); return true;
  }
  used(key: string) { const t = this.now(); return (this.stamps.get(key) ?? []).filter((x) => t - x < 60_000).length; }
}

export const keyFingerprint = (key: string | null) => (key ? createHash('sha256').update(key).digest('hex').slice(0, 16) : null);
export const fingerprint = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
