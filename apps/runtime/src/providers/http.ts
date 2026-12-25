import { OvelleError, type FailureKind } from '../errors.js';
import { redact } from '../security/redact.js';
import { guardedFetch } from '../security/outbound.js';

export function parseRetryAfter(h: string | null): number | undefined {
  if (!h) return undefined;
  const secs = Number(h);
  if (!Number.isNaN(secs)) return Math.max(0, secs * 1000);
  const d = Date.parse(h);
  return Number.isNaN(d) ? undefined : Math.max(0, d - Date.now());
}

/** "Please try again in 7.66s" / "in 1m2.5s" / "in 450ms" (Groq, OpenAI) when there is no Retry-After header. */
export function retryAfterFromBody(body: string): number | undefined {
  const m = /try again in\s+(?:(\d+)h)?\s*(?:(\d+)m(?!s))?\s*(?:(\d+(?:\.\d+)?)s)?\s*(?:(\d+(?:\.\d+)?)ms)?/i.exec(body);
  if (!m || !(m[1] || m[2] || m[3] || m[4])) return undefined;
  return Math.round(((Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0)) * 60 + Number(m[3] ?? 0)) * 1000 + Number(m[4] ?? 0));
}

export function classifyHttp(status: number, body: string): FailureKind {
  // Links are not evidence: Groq's per-minute 429 ends with "Upgrade … console.groq.com/settings/billing".
  const b = body.toLowerCase().replace(/https?:\/\/\S+/g, ' ');
  // A per-minute/hour/day limit clears by itself: wait or switch models, do not pause the whole provider as if it were out of credits.
  if (status === 429 && /rate limit|requests per|tokens per|\b(?:tpm|rpm|tpd|rpd|itpm|otpm)\b|try again in/.test(b) && !/insufficient_quota|exceeded your current quota|credit balance|out of credits/.test(b)) return 'rate_limit';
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

/** fetch wrapper that maps transport + HTTP failures onto OvelleError kinds and never leaks the key in messages. */
export async function httpJson(url: string, init: RequestInit & { timeoutMs?: number; secrets?: string[] }): Promise<{ status: number; json: any; headers: Headers }> {
  const timeoutMs = init.timeoutMs ?? 120_000;
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  let res: Response;
  try {
    res = await guardedFetch(url, { ...init, signal });
  } catch (e) {
    if (e instanceof OvelleError) throw e; // refused by the outbound guard
    if (init.signal?.aborted) throw new OvelleError('cancelled', 'Request cancelled');
    if (timeout.aborted) throw new OvelleError('timeout', `Request timed out after ${timeoutMs}ms`);
    const cause = (e as Error & { cause?: { code?: string; message?: string } }).cause;
    throw new OvelleError('network', redact(`Network error: ${cause?.code ?? ''} ${cause?.message ?? (e as Error).message}`.trim(), init.secrets));
  }
  const text = await res.text();
  if (!res.ok) {
    const kind = classifyHttp(res.status, text);
    const hint = redact(text.slice(0, 400), init.secrets);
    throw new OvelleError(kind, `HTTP ${res.status}: ${hint}`, { status: res.status, retryAfterMs: parseRetryAfter(res.headers.get('retry-after')) ?? (kind === 'rate_limit' ? retryAfterFromBody(text) : undefined), detail: hint });
  }
  try { return { status: res.status, json: text ? JSON.parse(text) : {}, headers: res.headers }; }
  catch { throw new OvelleError('invalid_response', `Provider returned non-JSON: ${redact(text.slice(0, 200), init.secrets)}`); }
}
