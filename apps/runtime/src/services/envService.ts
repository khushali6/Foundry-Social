import nodemailer from 'nodemailer';
import type { DB } from '../db/database.js';
import type { SecretBox } from '../security/crypto.js';
import type { RuntimeConfig } from '../config.js';
import type { AuditLog } from './audit.js';
import { keyHint, redact } from '../security/redact.js';
import { nowIso } from '../util/ids.js';
import { OvelleError } from '../errors.js';

export type EnvGroup = 'ai' | 'search' | 'email' | 'integrations' | 'media';
/** Name to give every key created for Ovelle, so it is recognisable (and revocable) in each provider's dashboard. */
export const KEY_NAME = 'Ovelle';
/** Settings that no longer exist. A saved value is deleted at startup. */
export const RETIRED_KEYS = ['HIGGSFIELD_API_KEY'];
export interface ZernioAccountInfo { id: string; platform: string; username: string | null; displayName: string | null; profile: string | null; connected: boolean }
export interface EnvSpec { name: string; label: string; group: EnvGroup; secret: boolean; help: string; placeholder?: string; /** where the user creates this key (opened in a new tab) */ keyUrl?: string; /** true when Ovelle can obtain the key through a browser sign-in (see oauthConnect.ts) */ connect?: boolean }
export interface EnvEntry extends EnvSpec { source: 'ui' | 'env' | 'none'; hint: string | null; /** only for non-secret entries */ value: string | null }

/** The only names the Env tab may read or write. Anything else is rejected. */
export const ENV_CATALOG: EnvSpec[] = [
  { name: 'OPENAI_API_KEY', label: 'OpenAI', group: 'ai', secret: true, help: 'Paid. platform.openai.com → API keys.', placeholder: 'sk-…', keyUrl: 'https://platform.openai.com/api-keys' },
  { name: 'OPENAI_ADMIN_KEY', label: 'OpenAI admin key (bills)', group: 'ai', secret: true, help: 'Optional. Read-only use: imports your real monthly OpenAI cost into Settings → Your data → Provider bills. platform.openai.com → Admin keys.', placeholder: 'sk-admin-…', keyUrl: 'https://platform.openai.com/settings/organization/admin-keys' },
  { name: 'ANTHROPIC_API_KEY', label: 'Anthropic', group: 'ai', secret: true, help: 'Paid. console.anthropic.com → API keys.', placeholder: 'sk-ant-…', keyUrl: 'https://console.anthropic.com/settings/keys' },
  { name: 'GEMINI_API_KEY', label: 'Google Gemini', group: 'ai', secret: true, help: 'Google AI Studio key. Free-tier limits change — check Google’s terms.', placeholder: 'AIza…', keyUrl: 'https://aistudio.google.com/apikey' },
  { name: 'GROQ_API_KEY', label: 'Groq', group: 'ai', secret: true, help: 'OpenAI-compatible. Free tier availability changes.', placeholder: 'gsk_…', keyUrl: 'https://console.groq.com/keys' },
  { name: 'OPENROUTER_API_KEY', label: 'OpenRouter', group: 'ai', secret: true, help: 'One key, many models (some free-tier).', placeholder: 'sk-or-…', keyUrl: 'https://openrouter.ai/settings/keys', connect: true },
  { name: 'OPENAI_COMPATIBLE_API_KEY', label: 'Custom OpenAI-compatible', group: 'ai', secret: true, help: 'LM Studio, vLLM, Together, Mistral… Set the base URL on the Models panel.' },
  { name: 'BRAVE_API_KEY', label: 'Brave Search', group: 'search', secret: true, help: 'Optional. Reliable web search for the research agent.', keyUrl: 'https://api-dashboard.search.brave.com/app/keys' },
  { name: 'TAVILY_API_KEY', label: 'Tavily', group: 'search', secret: true, help: 'Optional. Search API built for agents.', keyUrl: 'https://app.tavily.com/home' },
  { name: 'FIRECRAWL_API_KEY', label: 'Firecrawl', group: 'integrations', secret: true, help: 'Optional. Website discovery and crawling for brand research. Free tier has a monthly credit allowance; Ovelle never enables paid billing.', placeholder: 'fc-…', keyUrl: 'https://www.firecrawl.dev/app/api-keys' },
  { name: 'ZERNIO_API_KEY', label: 'Zernio', group: 'integrations', secret: true, help: 'Optional. Authorized social accounts (posts, metrics, comments, publishing). Publishing always needs your approval.', placeholder: 'sk_…', keyUrl: 'https://zernio.com/dashboard/api-keys' },
  { name: 'ELEVENLABS_API_KEY', label: 'ElevenLabs', group: 'media', secret: true, help: 'Optional. Voice-over (text to speech) for video scripts; preferred over OpenAI voices when set. Paid per character.', keyUrl: 'https://elevenlabs.io/app/settings/api-keys' },
  { name: 'SMTP_HOST', label: 'SMTP host', group: 'email', secret: false, help: 'Agents can draft email without this; sending always needs your approval.', placeholder: 'smtp.example.com' },
  { name: 'SMTP_PORT', label: 'SMTP port', group: 'email', secret: false, help: '587 (STARTTLS) or 465 (implicit TLS).', placeholder: '587' },
  { name: 'SMTP_USER', label: 'SMTP user', group: 'email', secret: false, help: 'Also used as the From address unless you set one in Settings.' },
  { name: 'SMTP_PASS', label: 'SMTP password', group: 'email', secret: true, help: 'Stored encrypted; never shown again.' },
  { name: 'SMTP_SECURE', label: 'Implicit TLS', group: 'email', secret: false, help: '1 for port 465, otherwise 0.', placeholder: '0' },
];
const NAMES = new Set(ENV_CATALOG.map((e) => e.name));

/**
 * Keys entered in the UI. Encrypted with the same AES-256-GCM SecretBox as provider credentials; values are never returned
 * (only a masked hint), never logged and never audited. A UI value overrides the process environment / .env file.
 */
export class EnvService {
  constructor(private db: DB, private box: SecretBox, private audit: AuditLog, private cfg: RuntimeConfig, private proc: NodeJS.ProcessEnv = process.env) { this.dropRetired(); }
  /** Keys for integrations that were removed (Higgsfield's API: Higgsfield now runs through its CLI on your subscription). A stored copy is deleted, never left behind unused. */
  private dropRetired() {
    try { const n = this.db.prepare(`DELETE FROM env_values WHERE name IN (${RETIRED_KEYS.map(() => '?').join(',')})`).run(...RETIRED_KEYS).changes; if (n) this.audit.log('system', 'env.retired', null, { names: RETIRED_KEYS }); } catch { /* table missing in a partial test setup */ }
  }

  isKnown(name: string) { return NAMES.has(name); }
  private stored(name: string): string | null {
    const r = this.db.prepare('SELECT ciphertext,iv,tag FROM env_values WHERE name=?').get(name) as { ciphertext: string; iv: string; tag: string } | undefined;
    if (!r) return null;
    try { return this.box.decrypt(r); } catch { return null; }
  }
  /** Server-side only. UI value first, then the process environment. */
  value(name: string): string | null {
    const v = this.stored(name);
    if (v) return v;
    const e = this.proc[name];
    return e ? e : null;
  }
  smtp(): { host: string; port: number; user: string | null; pass: string | null; secure: boolean } | null {
    const host = this.value('SMTP_HOST');
    if (!host) return this.cfg.smtp;
    return { host, port: Number(this.value('SMTP_PORT') ?? 587) || 587, user: this.value('SMTP_USER'), pass: this.value('SMTP_PASS'), secure: this.value('SMTP_SECURE') === '1' };
  }
  braveKey() { return this.value('BRAVE_API_KEY') ?? this.cfg.braveKey; }
  tavilyKey() { return this.value('TAVILY_API_KEY') ?? this.cfg.tavilyKey; }

  list(): EnvEntry[] {
    const hasStored = new Map((this.db.prepare('SELECT name,hint FROM env_values').all() as { name: string; hint: string | null }[]).map((r) => [r.name, r.hint]));
    return ENV_CATALOG.map((s) => {
      const ui = hasStored.has(s.name) && this.stored(s.name) !== null;
      const envVal = this.proc[s.name] || null;
      const source: EnvEntry['source'] = ui ? 'ui' : envVal ? 'env' : 'none';
      const cur = source === 'none' ? null : this.value(s.name);
      return { ...s, source, hint: cur ? (s.secret ? keyHint(cur) : null) : null, value: !s.secret && cur ? cur : null };
    });
  }

  /** Set (string) or delete (null/empty string) each named value. Returns the names that changed — never the values. */
  set(values: Record<string, string | null>): string[] {
    const changed: string[] = [];
    for (const name of Object.keys(values)) if (!NAMES.has(name)) throw new OvelleError('bad_request', `"${name}" is not a configurable setting`);
    for (const [name, raw] of Object.entries(values)) {
      const v = raw === null ? '' : String(raw).trim();
      if (/[\r\n\0]/.test(v)) throw new OvelleError('bad_request', `${name}: value must be a single line`);
      if (v.length > 2000) throw new OvelleError('bad_request', `${name}: value is too long`);
      const spec = ENV_CATALOG.find((e) => e.name === name)!;
      if (name === 'SMTP_PORT' && v && !(Number.isInteger(Number(v)) && Number(v) > 0 && Number(v) < 65536)) throw new OvelleError('bad_request', 'SMTP port must be a number between 1 and 65535');
      if (name === 'SMTP_SECURE' && v && !['0', '1'].includes(v)) throw new OvelleError('bad_request', 'Implicit TLS must be 0 or 1');
      if (!v) { if (this.db.prepare('DELETE FROM env_values WHERE name=?').run(name).changes) changed.push(name); continue; }
      const enc = this.box.encrypt(v);
      this.db.prepare('INSERT INTO env_values (name,ciphertext,iv,tag,hint,secret,updated_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(name) DO UPDATE SET ciphertext=excluded.ciphertext, iv=excluded.iv, tag=excluded.tag, hint=excluded.hint, secret=excluded.secret, updated_at=excluded.updated_at')
        .run(name, enc.ciphertext, enc.iv, enc.tag, spec.secret ? keyHint(v) : null, spec.secret ? 1 : 0, nowIso());
      changed.push(name);
    }
    if (changed.length) this.audit.log('user', 'env.update', null, { names: changed }); // names only — never values
    return changed;
  }

  /** Parse pasted .env text; only catalog names are imported. Returns names imported and names ignored — never values. */
  parseDotenv(text: string): { values: Record<string, string>; ignored: string[] } {
    const values: Record<string, string> = {}; const ignored: string[] = [];
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (!m || line.trim().startsWith('#')) continue;
      let v = m[2];
      if (/^(".*"|'.*')$/.test(v)) v = v.slice(1, -1); else v = v.replace(/\s+#.*$/, '');
      if (!v) continue;
      if (NAMES.has(m[1])) values[m[1]] = v; else ignored.push(m[1]);
    }
    return { values, ignored };
  }

  /** Firecrawl: read-only credit check (GET /v2/team/credit-usage — the endpoint the official SDK uses; consumes no credits). */
  async verifyFirecrawl(fetchImpl: typeof fetch = fetch): Promise<{ ok: boolean; error?: string; detail?: unknown }> {
    const key = this.value('FIRECRAWL_API_KEY'); if (!key) return { ok: false, error: 'Firecrawl key is not set' };
    try { const r = await fetchImpl('https://api.firecrawl.dev/v2/team/credit-usage', { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15_000) }); const body = await r.json().catch(() => null) as Record<string, any> | null;
      return r.ok ? { ok: true, detail: { remainingCredits: body?.data?.remainingCredits ?? body?.data?.remaining_credits ?? null } } : { ok: false, error: `Firecrawl HTTP ${r.status}${body?.error ? `: ${redact(String(body.error), [key])}` : ''}` }; }
    catch (e) { return { ok: false, error: redact((e as Error).message, [key]) }; }
  }
  /** Zernio: read-only list of connected accounts (GET /api/v1/accounts — as in the official @zernio/node SDK). Publishes nothing. */
  async verifyZernio(fetchImpl: typeof fetch = fetch): Promise<{ ok: boolean; error?: string; detail?: unknown; accounts?: ZernioAccountInfo[] }> {
    const key = this.value('ZERNIO_API_KEY'); if (!key) return { ok: false, error: 'Zernio key is not set' };
    try { const r = await fetchImpl('https://zernio.com/api/v1/accounts', { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15_000) }); const body = await r.json().catch(() => null) as any;
      const list = Array.isArray(body) ? body : Array.isArray(body?.accounts) ? body.accounts : Array.isArray(body?.data) ? body.data : null;
      if (!r.ok) return { ok: false, error: `Zernio HTTP ${r.status}${body?.error ? `: ${redact(String(body.error), [key])}` : ''}` };
      const accounts: ZernioAccountInfo[] = (list ?? []).map((a: any) => ({ id: String(a._id ?? a.id ?? ''), platform: String(a.platform ?? 'unknown'), username: typeof a.username === 'string' ? a.username : null, displayName: typeof a.displayName === 'string' ? a.displayName : null, profile: typeof a.profileId === 'object' && a.profileId ? String(a.profileId.name ?? '') || null : null, connected: a.isActive !== false }));
      return { ok: true, detail: { connectedAccounts: list ? list.length : null }, accounts }; }
    catch (e) { return { ok: false, error: redact((e as Error).message, [key]) }; }
  }

  /** Real connectivity checks. Never throws; errors are redacted. */
  async verifySmtp(): Promise<{ ok: boolean; error?: string }> {
    const c = this.smtp();
    if (!c) return { ok: false, error: 'SMTP host is not set' };
    try {
      const t = nodemailer.createTransport({ host: c.host, port: c.port, secure: c.secure, auth: c.user ? { user: c.user, pass: c.pass ?? '' } : undefined, connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 10000 });
      await t.verify();
      return { ok: true };
    } catch (e) { return { ok: false, error: redact((e as Error).message, [c.pass ?? '']) }; }
  }
}
