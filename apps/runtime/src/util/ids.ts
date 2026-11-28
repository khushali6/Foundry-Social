import { randomBytes } from 'node:crypto';
export const newId = (prefix: string) => `${prefix}_${randomBytes(6).toString('hex')}`;
export const nowIso = () => new Date().toISOString();
export const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Aborted', 'AbortError'));
    const t = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
    const onAbort = () => { clearTimeout(t); reject(new DOMException('Aborted', 'AbortError')); };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
export function safeJson<T>(s: string | null | undefined, fallback: T): T {
  if (s == null) return fallback;
  try { return JSON.parse(s) as T; } catch { return fallback; }
}
export function truncate(s: string, n: number): string { return s.length <= n ? s : `${s.slice(0, n)}… [truncated ${s.length - n} chars]`; }
export const approxTokens = (s: string) => Math.ceil(s.length / 4);
