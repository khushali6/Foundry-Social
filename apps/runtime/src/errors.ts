export type FailureKind =
  | 'rate_limit' | 'timeout' | 'network' | 'server' | 'auth' | 'bad_request' | 'context_overflow' | 'invalid_json' | 'invalid_response'
  | 'budget' | 'tool_failure' | 'missing_input' | 'dependency_failed' | 'invalid_deliverable' | 'agent_crash' | 'cancelled' | 'permission'
  | 'no_model' | 'loop_exhausted' | 'unknown'
  /** Account is out of credits / quota: retrying cannot succeed until a human tops up. */
  | 'quota'
  /** The model declined to answer (safety filter / refusal stop reason). */
  | 'refusal'
  /** The provider's circuit breaker is open after repeated auth/quota/outage failures; the call was not sent. */
  | 'circuit_open';

/** Failures worth retrying on the same model after a backoff. */
export const RETRYABLE: ReadonlySet<FailureKind> = new Set(['rate_limit', 'timeout', 'network', 'server']);

export class FoundryError extends Error {
  constructor(public kind: FailureKind, message: string, public opts: { status?: number; retryAfterMs?: number; cause?: unknown; detail?: string; requestId?: string } = {}) {
    super(message);
    this.name = 'FoundryError';
  }
  get retryable() { return RETRYABLE.has(this.kind); }
  get status() { return this.opts.status; }
  get retryAfterMs() { return this.opts.retryAfterMs; }
}
export const isAbort = (e: unknown) => e instanceof Error && (e.name === 'AbortError' || (e instanceof FoundryError && e.kind === 'cancelled'));

export function classifyUnknown(e: unknown): FoundryError {
  if (e instanceof FoundryError) return e;
  if (e instanceof Error) {
    if (e.name === 'AbortError') return new FoundryError('cancelled', 'Cancelled');
    if (e.name === 'TimeoutError') return new FoundryError('timeout', e.message || 'Timed out');
    return new FoundryError('agent_crash', e.message || String(e), { cause: e });
  }
  return new FoundryError('unknown', String(e));
}
