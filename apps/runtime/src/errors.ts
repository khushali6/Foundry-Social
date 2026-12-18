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

export class OvelleError extends Error {
  constructor(public kind: FailureKind, message: string, public opts: { status?: number; retryAfterMs?: number; cause?: unknown; detail?: string; requestId?: string } = {}) {
    super(message);
    this.name = 'OvelleError';
  }
  get retryable() { return RETRYABLE.has(this.kind); }
  get status() { return this.opts.status; }
  get retryAfterMs() { return this.opts.retryAfterMs; }
}
export const isAbort = (e: unknown) => e instanceof Error && (e.name === 'AbortError' || (e instanceof OvelleError && e.kind === 'cancelled'));

export function classifyUnknown(e: unknown): OvelleError {
  if (e instanceof OvelleError) return e;
  if (e instanceof Error) {
    if (e.name === 'AbortError') return new OvelleError('cancelled', 'Cancelled');
    if (e.name === 'TimeoutError') return new OvelleError('timeout', e.message || 'Timed out');
    return new OvelleError('agent_crash', e.message || String(e), { cause: e });
  }
  return new OvelleError('unknown', String(e));
}
