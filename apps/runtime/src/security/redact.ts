/** Remove anything that looks like a credential from strings destined for logs, events or the UI. */
const PATTERNS: RegExp[] = [
  /sk-[A-Za-z0-9_\-]{16,}/g, /gsk_[A-Za-z0-9]{16,}/g, /AIza[0-9A-Za-z_\-]{20,}/g, /sk-ant-[A-Za-z0-9_\-]{16,}/g,
  /(Bearer\s+)[A-Za-z0-9._\-]{12,}/gi, /([?&](?:key|api_key|apikey|token)=)[^&\s"']+/gi,
];
export function redact(input: string, extraSecrets: string[] = []): string {
  let s = input;
  for (const secret of extraSecrets) if (secret && secret.length >= 6) s = s.split(secret).join('[REDACTED]');
  for (const re of PATTERNS) s = s.replace(re, (m, p1) => (typeof p1 === 'string' && p1 ? `${p1}[REDACTED]` : '[REDACTED]'));
  return s;
}
export function keyHint(key: string): string { return key.length <= 8 ? '••••' : `••••${key.slice(-4)}`; }
