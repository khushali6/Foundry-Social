import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import { OAuthConnect } from '../src/services/oauthConnect.js';

const mk = (resp: { ok: boolean; status?: number; body: unknown }, now = { t: 1000 }) => {
  const saved: Record<string, string> = {}; const calls: any[] = [];
  const f = (async (url: string, init: any) => { calls.push({ url, body: JSON.parse(init.body) }); return { ok: resp.ok, status: resp.status ?? 200, json: async () => resp.body }; }) as unknown as typeof fetch;
  return { c: new OAuthConnect((n, k) => { saved[n] = k; }, f, () => now.t), saved, calls, now };
};
const parts = (url: string) => { const u = new URL(url); return { u, state: u.searchParams.get('state')!, challenge: u.searchParams.get('code_challenge')! }; };

describe('OAuthConnect (PKCE)', () => {
  it('builds an S256 auth URL and exchanges code + verifier for the key', async () => {
    const { c, saved, calls } = mk({ ok: true, body: { key: 'sk-or-v1-abc' } });
    const { u, state, challenge } = parts(c.start('OPENROUTER_API_KEY', 'http://127.0.0.1:4777').url);
    expect(u.origin + u.pathname).toBe('https://openrouter.ai/auth'); expect(u.searchParams.get('code_challenge_method')).toBe('S256'); expect(u.searchParams.get('key_label')).toBe('Cofoundary Social'); expect(u.searchParams.get('callback_url')).toBe('http://127.0.0.1:4777/api/env/connect/callback');
    expect(await c.finish(state, 'code123')).toBe('OPENROUTER_API_KEY');
    expect(saved.OPENROUTER_API_KEY).toBe('sk-or-v1-abc');
    expect(crypto.createHash('sha256').update(calls[0].body.code_verifier).digest('base64url')).toBe(challenge);
    expect(calls[0].body.code).toBe('code123');
  });
  it('state is single use', async () => {
    const { c } = mk({ ok: true, body: { key: 'k' } }); const { state } = parts(c.start('OPENROUTER_API_KEY', 'http://x').url);
    await c.finish(state, 'c'); await expect(c.finish(state, 'c')).rejects.toThrow(/expired or was already used/);
  });
  it('rejects unknown state, expired state, unsupported provider and failed exchange without saving', async () => {
    const m = mk({ ok: false, status: 403, body: {} });
    await expect(m.c.finish('nope', 'c')).rejects.toThrow();
    expect(() => m.c.start('OPENAI_API_KEY', 'http://x')).toThrow(/not available/);
    const { state } = parts(m.c.start('OPENROUTER_API_KEY', 'http://x').url);
    await expect(m.c.finish(state, 'c')).rejects.toThrow(/did not issue a key/); expect(m.saved).toEqual({});
    const { state: s2 } = parts(m.c.start('OPENROUTER_API_KEY', 'http://x').url); m.now.t += 11 * 60_000;
    await expect(m.c.finish(s2, 'c')).rejects.toThrow(/expired/);
  });
});
