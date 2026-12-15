/**
 * Live contract tests: call the real provider and Zernio APIs (free, read-only endpoints) and check that the response
 * shapes Foundry depends on are still there. Off by default because they need real keys and network access:
 *   FOUNDRY_LIVE_TESTS=1 OPENAI_API_KEY=… ZERNIO_API_KEY=… npx vitest run tests/contracts.live.test.ts
 * Each test is skipped when its key is missing. Nothing here posts, generates or spends.
 */
import { describe, expect, it } from 'vitest';
import { KEY_CHECKS } from '../src/media/generation.js';

const live = process.env.FOUNDRY_LIVE_TESTS === '1';
const get = async (envKey: string) => { const c = KEY_CHECKS[envKey](process.env[envKey]!); const r = await fetch(c.url, { headers: c.headers }); return { status: r.status, body: await r.json().catch(() => null) as any }; };

describe.skipIf(!live)('live provider contracts', () => {
  it.skipIf(!process.env.OPENAI_API_KEY)('OpenAI lists models as { data: [{ id }] }', async () => {
    const r = await get('OPENAI_API_KEY'); expect(r.status).toBe(200); expect(Array.isArray(r.body.data)).toBe(true); expect(typeof r.body.data[0]?.id).toBe('string');
  });
  it.skipIf(!process.env.GEMINI_API_KEY)('Gemini lists models as { models: [{ name }] }', async () => {
    const r = await get('GEMINI_API_KEY'); expect(r.status).toBe(200); expect(typeof r.body.models?.[0]?.name).toBe('string');
  });
  it.skipIf(!process.env.ELEVENLABS_API_KEY)('ElevenLabs lists models as [{ model_id }]', async () => {
    const r = await get('ELEVENLABS_API_KEY'); expect(r.status).toBe(200); expect(typeof (Array.isArray(r.body) ? r.body[0]?.model_id : undefined)).toBe('string');
  });
  it.skipIf(!process.env.ZERNIO_API_KEY)('Zernio lists accounts with _id/id and platform', async () => {
    const r = await fetch('https://zernio.com/api/v1/accounts', { headers: { authorization: `Bearer ${process.env.ZERNIO_API_KEY}` } });
    expect(r.status).toBe(200); const body: any = await r.json(); const list: any[] = Array.isArray(body) ? body : body?.accounts ?? body?.data ?? [];
    expect(Array.isArray(list)).toBe(true);
    for (const a of list.slice(0, 3)) { expect(a._id ?? a.id).toBeTruthy(); expect(typeof a.platform).toBe('string'); }
  });
});
