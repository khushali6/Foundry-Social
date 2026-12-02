import crypto from 'node:crypto';
import { FoundryError } from '../errors.js';
import { redact } from '../security/redact.js';
import { KEY_NAME } from './envService.js';

/**
 * "Connect" buttons: sign in on the provider's site and Foundry receives the API key itself, so nobody pastes a key.
 * Only providers that publish such a flow are listed. Today that is OpenRouter (OAuth PKCE → POST /api/v1/auth/keys).
 * Anthropic, OpenAI, Google, Groq, Brave, Tavily, Firecrawl and Zernio document no browser-to-key flow, so for those the
 * UI links to the provider's key page and offers one-click paste instead. Nothing here guesses undocumented endpoints.
 *
 * Security: PKCE verifier never leaves this process; `state` is random, single use and expires in 10 minutes; the returned
 * key goes straight into the encrypted env store and is never logged, audited, or sent back to the browser.
 */
export interface ConnectProvider { envName: string; label: string; authUrl: string; exchangeUrl: string }
export const CONNECT_PROVIDERS: Record<string, ConnectProvider> = {
  OPENROUTER_API_KEY: { envName: 'OPENROUTER_API_KEY', label: 'OpenRouter', authUrl: 'https://openrouter.ai/auth', exchangeUrl: 'https://openrouter.ai/api/v1/auth/keys' },
};
const TTL_MS = 10 * 60_000;
const b64u = (b: Buffer) => b.toString('base64url');

export class OAuthConnect {
  private pending = new Map<string, { envName: string; verifier: string; expires: number }>();
  constructor(private save: (envName: string, key: string) => void, private fetchImpl: typeof fetch = fetch, private now: () => number = Date.now) {}

  start(envName: string, callbackBase: string): { url: string; provider: string } {
    const p = CONNECT_PROVIDERS[envName]; if (!p) throw new FoundryError('bad_request', 'Sign-in connect is not available for this provider — use "Get key" and paste it.');
    for (const [k, v] of this.pending) if (v.expires < this.now()) this.pending.delete(k);
    const verifier = b64u(crypto.randomBytes(48)); const state = b64u(crypto.randomBytes(24));
    this.pending.set(state, { envName, verifier, expires: this.now() + TTL_MS });
    const challenge = b64u(crypto.createHash('sha256').update(verifier).digest());
    // OpenRouter returns `state` unchanged on the callback (documented), and prefills the new key's label from `key_label`.
    const u = new URL(p.authUrl); u.searchParams.set('callback_url', `${callbackBase}/api/env/connect/callback`); u.searchParams.set('state', state); u.searchParams.set('key_label', KEY_NAME); u.searchParams.set('code_challenge', challenge); u.searchParams.set('code_challenge_method', 'S256');
    return { url: u.toString(), provider: p.label };
  }

  /** Called when the provider redirects back. Returns the env name that was saved. Throws a FoundryError on any problem. */
  async finish(state: string, code: string): Promise<string> {
    const rec = this.pending.get(state); this.pending.delete(state); // single use, even on failure
    if (!rec || rec.expires < this.now()) throw new FoundryError('bad_request', 'This sign-in link expired or was already used. Start again from Foundry.');
    if (!code || code.length > 2000) throw new FoundryError('bad_request', 'The provider did not return a sign-in code.');
    const p = CONNECT_PROVIDERS[rec.envName];
    let r: Response;
    try { r = await this.fetchImpl(p.exchangeUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, code_verifier: rec.verifier, code_challenge_method: 'S256' }), signal: AbortSignal.timeout(20_000) }); }
    catch (e) { throw new FoundryError('network', `${p.label} could not be reached: ${redact((e as Error).message, [code])}`); }
    const body = await r.json().catch(() => null) as { key?: unknown; error?: unknown } | null;
    if (!r.ok || typeof body?.key !== 'string' || !body.key) throw new FoundryError('server', `${p.label} did not issue a key (HTTP ${r.status}). Paste a key instead.`);
    this.save(rec.envName, body.key);
    return rec.envName;
  }
}
