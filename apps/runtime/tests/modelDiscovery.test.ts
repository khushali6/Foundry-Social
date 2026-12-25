import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeHarness, type Harness } from './helpers.js';
import { json, startServer } from './fakeProvider.js';
import { ModelDiscovery, MAX_AUTO_MODELS } from '../src/services/modelDiscovery.js';

// What Groq's /models actually lists: writers mixed with guard, speech and tool-only models.
const GROQ = ['meta-llama/llama-prompt-guard-2-86m', 'whisper-large-v3', 'playai-tts', 'compound-beta', 'allam-2-7b', 'llama-3.1-8b-instant', 'openai/gpt-oss-20b',
  'meta-llama/llama-4-scout-17b-16e-instruct', 'qwen/qwen3-32b', 'llama-3.3-70b-versatile', 'openai/gpt-oss-120b', 'meta-llama/llama-guard-4-12b', 'moonshotai/kimi-k2-instruct', 'gemma2-9b-it'];

let h: Harness;
beforeEach(async () => { h = await makeHarness(); });
afterEach(async () => { await h.cleanup(); });

describe('model discovery', () => {
  it('keeps only writers, strongest first, capped', () => {
    const p = ModelDiscovery.pick(GROQ);
    expect(p).toHaveLength(MAX_AUTO_MODELS);
    expect(p.slice(0, 3)).toEqual(['openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'moonshotai/kimi-k2-instruct']);
    expect(p.some((m) => /guard|whisper|tts|compound|allam/.test(m))).toBe(false);
  });

  it('a Groq key alone gives the gateway several models, replaces a guard default, and never adds twice', async () => {
    const srv = await startServer((r, res) => r.url.endsWith('/models') ? json(res, 200, { data: GROQ.map((id) => ({ id })) }) : json(res, 404, {}));
    try {
      const groq = h.f.providers.create({ kind: 'groq', name: 'Groq', baseUrl: srv.url, apiKey: 'gsk_test_key_1234567890abcdef' });
      const guard = h.f.providers.createModelConfig({ providerId: groq.id, model: 'meta-llama/llama-prompt-guard-2-86m' });
      h.f.settings.patch({ defaultModelConfigId: guard.id }); // the mistake from the live test: a classifier picked as the writer
      const r = await h.f.discovery.discover(groq.id);
      expect(r.found).toBe(GROQ.length); expect(r.added).toHaveLength(MAX_AUTO_MODELS); expect(r.defaultSet).toBe('openai/gpt-oss-120b');
      const chain = h.f.gateway.chainFor('noah').map((id) => h.f.providers.getModelConfig(id)!.model);
      expect(chain[0]).toBe('openai/gpt-oss-120b'); expect(chain).toContain('llama-3.3-70b-versatile'); expect(chain.some((m) => /guard/.test(m))).toBe(false);
      expect((await h.f.discovery.discover(groq.id)).added).toEqual([]); // nothing twice
      expect(h.events.some((e) => e.type === 'models.discovered')).toBe(true);
    } finally { await srv.close(); }
  });

  it('leaves a working default alone and does not touch paid providers', async () => {
    const before = h.f.settings.get().defaultModelConfigId;
    const openai = h.f.providers.create({ kind: 'openai', name: 'OpenAI', apiKey: 'sk-test-123456789012345678901234' });
    const r = await h.f.discovery.discover(openai.id);
    expect(r.skipped).toMatch(/chosen by you/); expect(r.added).toEqual([]);
    expect(h.f.settings.get().defaultModelConfigId).toBe(before);
  });

  it('a provider that cannot list its models is reported, not thrown', async () => {
    const srv = await startServer((_r, res) => json(res, 401, { error: { message: 'Invalid API Key' } }));
    try {
      const groq = h.f.providers.create({ kind: 'groq', name: 'Groq', baseUrl: srv.url, apiKey: 'gsk_bad_key_1234567890abcdef' });
      const r = await h.f.discovery.discover(groq.id);
      expect(r.error).toMatch(/401/); expect(r.added).toEqual([]);
    } finally { await srv.close(); }
  });
});
