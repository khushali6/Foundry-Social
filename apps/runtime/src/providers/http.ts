import { FoundryError, type FailureKind } from '../errors.js';
import { redact } from '../security/redact.js';
import { guardedFetch } from '../security/outbound.js';

export function parseRetryAfter(h: string | null): number | undefined {
  if (!h) return undefined;
  const secs = Number(h);
  if (!Number.isNaN(secs)) return Math.max(0, secs * 1000);
  const d = Date.parse(h);
  return Number.isNaN(d) ? undefined : Math.max(0, d - Date.now());
}

export function classifyHttp(status: number, body: string): FailureKind {
  const b = body.toLowerCase();
  // Quota/credit exhaustion is not a rate limit: backing off and retrying cannot succeed (and multiplies cost across agents).
  const quota = /insufficient_quota|quota exceeded|exceeded your current quota|credit balance|insufficient (?:credits|balance|funds)|out of credits|billing|payment required|requires more credits/.test(b);
  if (status === 402 || (quota && (status === 429 || status === 400 || status === 403))) return 'quota';
  if (status === 429) return 'rate_limit';
  if (status === 401 || status === 403) return 'auth';
  if (status === 408 || status === 504) return 'timeout';
  if (status === 413 || (status === 400 && /context.?length|maximum context|too many tokens|reduce the length|token limit|context window|prompt is too long|exceeds the (?:maximum|limit)/.test(b))) return 'context_overflow';
  if (status >= 500) return 'server';
  if (status === 404 && /model/.test(b)) return 'bad_request';
  return status >= 400 ? 'bad_request' : 'unknown';
}

/** fetch wrapper that maps transport + HTTP failures onto FoundryError kinds and never leaks the key in messages. */
export async function httpJson(url: string, init: RequestInit & { timeoutMs?: number; secrets?: string[] }): Promise<{ status: number; json: any; headers: Headers }> {
  const timeoutMs = init.timeoutMs ?? 120_000;
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  let res: Response;
  try {
    res = await guardedFetch(url, { ...init, signal });
  } catch (e) {
    if (e instanceof FoundryError) throw e; // refused by the outbound guard
    if (init.signal?.aborted) throw new FoundryError('cancelled', 'Request cancelled');
    if (timeout.aborted) throw new FoundryError('timeout', `Request timed out after ${timeoutMs}ms`);
    const cause = (e as Error & { cause?: { code?: string; message?: string } }).cause;
    throw new FoundryError('network', redact(`Network error: ${cause?.code ?? ''} ${cause?.message ?? (e as Error).message}`.trim(), init.secrets));
  }
  const text = await res.text();
  if (!res.ok) {
    const kind = classifyHttp(res.status, text);
    const hint = redact(text.slice(0, 400), init.secrets);
    throw new FoundryError(kind, `HTTP ${res.status}: ${hint}`, { status: res.status, retryAfterMs: parseRetryAfter(res.headers.get('retry-after')), detail: hint });
  }
  try { return { status: res.status, json: text ? JSON.parse(text) : {}, headers: res.headers }; }
  catch { throw new FoundryError('invalid_response', `Provider returned non-JSON: ${redact(text.slice(0, 200), init.secrets)}`); }
}
