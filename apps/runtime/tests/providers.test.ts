import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeHarness, type Harness } from './helpers.js';
import { json, startServer } from './fakeProvider.js';
import { OpenAICompatAdapter } from '../src/providers/openaiCompat.js';
import { GeminiAdapter } from '../src/providers/gemini.js';
import { AnthropicAdapter } from '../src/providers/anthropic.js';
import { OvelleError } from '../src/errors.js';
import { backoffDelay, shrinkMessages } from '../src/providers/gateway.js';

const KEY = 'sk-live-TOPSECRETKEY1234567890';
const msgs = [{ role: 'system' as const, content: 'sys' }, { role: 'user' as const, content: 'hi' }];
const kindOf = async (p: Promise<unknown>) => p.then(() => 'ok', (e: OvelleError) => e.kind);

describe('OpenAI-compatible adapter', () => {
  it('sends bearer auth, parses text + usage, lists models', async () => {
    const srv = await startServer((r, res) => r.url.endsWith('/models') ? json(res, 200, { data: [{ id: 'b' }, { id: 'a' }] }) : json(res, 200, { model: 'm', choices: [{ message: { content: 'hello' }, finish_reason: 'stop' }], usage: { prompt_tokens: 11, completion_tokens: 3 } }));
    const a = new OpenAICompatAdapter('groq'); const conn = { baseUrl: srv.url, apiKey: KEY, kind: 'groq' };
    const r = await a.chat({ model: 'm', messages: msgs, temperature: 0.3, maxTokens: 100 }, conn);
    expect(r).toMatchObject({ text: 'hello', usage: { inputTokens: 11, outputTokens: 3 } });
    expect(srv.requests[0].headers.authorization).toBe(`Bearer ${KEY}`); expect(srv.requests[0].body).toMatchObject({ model: 'm', temperature: 0.3, max_tokens: 100 });
    expect(await a.listModels(conn)).toEqual(['a', 'b']);
    await srv.close();
  });
  it('uses max_completion_tokens for OpenAI proper and no auth header for keyless local servers (Ollama)', async () => {
    const srv = await startServer((_r, res) => json(res, 200, { choices: [{ message: { content: 'x' } }] }));
    await new OpenAICompatAdapter('openai').chat({ model: 'm', messages: msgs, maxTokens: 5 }, { baseUrl: srv.url, apiKey: 'k', kind: 'openai' });
    expect(srv.requests[0].body.max_completion_tokens).toBe(5);
    const r = await new OpenAICompatAdapter('ollama').chat({ model: 'llama', messages: msgs }, { baseUrl: srv.url, apiKey: null, kind: 'ollama' });
    expect(srv.requests[1].headers.authorization).toBeUndefined(); expect(r.usage).toBeNull(); // no usage reported → caller estimates & flags it
    await srv.close();
  });
  it('maps failures onto the error taxonomy without leaking the key', async () => {
    const cases: [number, unknown, Record<string, string>, string][] = [
      [429, { error: { message: `rate limited key ${KEY}` } }, { 'retry-after': '2' }, 'rate_limit'], [401, { error: 'bad key' }, {}, 'auth'], [403, {}, {}, 'auth'], [503, {}, {}, 'server'], [504, {}, {}, 'timeout'],
      [400, { error: { message: "This model's maximum context length is 8192 tokens" } }, {}, 'context_overflow'], [400, { error: { message: 'bad param' } }, {}, 'bad_request'], [404, { error: { message: 'model not found' } }, {}, 'bad_request'],
    ];
    let i = 0; const srv = await startServer((_r, res) => { const [s, b, hd] = cases[i++]; json(res, s, b, hd); });
    for (const [, , , kind] of cases) {
      try { await new OpenAICompatAdapter('openai').chat({ model: 'm', messages: msgs }, { baseUrl: srv.url, apiKey: KEY, kind: 'openai' }); expect.unreachable(); }
      catch (e) { const fe = e as OvelleError; expect(fe.kind).toBe(kind); expect(fe.message).not.toContain('TOPSECRET'); if (kind === 'rate_limit') expect(fe.retryAfterMs).toBe(2000); }
    }
    await srv.close();
  });
  it('detects invalid/empty responses, network errors, timeouts and retries without temperature when a model rejects it', async () => {
    let n = 0;
    const srv = await startServer((r, res) => {
      n++; if (n === 1) return json(res, 200, { choices: [{ message: { content: '' }, finish_reason: 'length' }] });
      if (n === 2) { res.writeHead(200); return void res.end('<html>oops</html>'); }
      if (n === 3) return json(res, 400, { error: { message: "Unsupported value: 'temperature' does not support 0.2 with this model" } });
      if (n === 4) { expect(r.body.temperature).toBeUndefined(); return json(res, 200, { choices: [{ message: { content: 'ok' } }] }); }
      /* n===5 hangs */
    });
    const a = new OpenAICompatAdapter('openai'); const c = { baseUrl: srv.url, apiKey: 'k', kind: 'openai' };
    expect(await kindOf(a.chat({ model: 'm', messages: msgs }, c))).toBe('invalid_response');
    expect(await kindOf(a.chat({ model: 'm', messages: msgs }, c))).toBe('invalid_response');
    expect((await a.chat({ model: 'm', messages: msgs, temperature: 0.2 }, c)).text).toBe('ok');
    expect(await kindOf(a.chat({ model: 'm', messages: msgs, timeoutMs: 100 }, c))).toBe('timeout');
    await srv.close();
    expect(await kindOf(a.chat({ model: 'm', messages: msgs }, { ...c, baseUrl: 'http://127.0.0.1:1' }))).toBe('network');
    const ac = new AbortController(); ac.abort(); expect(await kindOf(a.chat({ model: 'm', messages: msgs, signal: ac.signal }, c))).toBe('cancelled');
  });
});

describe('Gemini & Anthropic adapters', () => {
  it('Gemini: header auth (key not in URL), system instruction, role mapping, usage, model listing', async () => {
    const srv = await startServer((r, res) => r.url.includes(':generateContent') ? json(res, 200, { candidates: [{ content: { parts: [{ text: 'gem' }, { text: 'ini' }] } }], usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 2, thoughtsTokenCount: 3 } }) : json(res, 200, { models: [{ name: 'models/gemini-x', supportedGenerationMethods: ['generateContent'] }, { name: 'models/embed', supportedGenerationMethods: ['embedContent'] }] }));
    const a = new GeminiAdapter(); const c = { baseUrl: srv.url, apiKey: 'AIzaSyKEY', kind: 'gemini' };
    const r = await a.chat({ model: 'models/gemini-x', messages: [...msgs, { role: 'assistant', content: 'prev' }, { role: 'user', content: 'next' }], json: true, maxTokens: 50 }, c);
    expect(r).toMatchObject({ text: 'gemini', usage: { inputTokens: 7, outputTokens: 5 } });
    const q = srv.requests[0]; expect(q.url).toBe('/models/gemini-x:generateContent'); expect(q.headers['x-goog-api-key']).toBe('AIzaSyKEY'); expect(q.url).not.toContain('AIza');
    expect(q.body.systemInstruction.parts[0].text).toBe('sys'); expect(q.body.contents.map((x: any) => x.role)).toEqual(['user', 'model', 'user']); expect(q.body.generationConfig).toMatchObject({ responseMimeType: 'application/json', maxOutputTokens: 50 });
    expect(await a.listModels(c)).toEqual(['gemini-x']);
    await srv.close();
  });
  it('Anthropic: x-api-key, system field, content blocks, usage', async () => {
    const srv = await startServer((_r, res) => json(res, 200, { model: 'claude-x', content: [{ type: 'text', text: 'hi there' }], usage: { input_tokens: 5, output_tokens: 2 } }));
    const r = await new AnthropicAdapter().chat({ model: 'claude-x', messages: msgs }, { baseUrl: srv.url, apiKey: 'sk-ant-abc', kind: 'anthropic' });
    expect(r).toMatchObject({ text: 'hi there', usage: { inputTokens: 5, outputTokens: 2 } });
    expect(srv.requests[0].headers['x-api-key']).toBe('sk-ant-abc'); expect(srv.requests[0].body.system).toBe('sys'); expect(srv.requests[0].body.messages).toEqual([{ role: 'user', content: 'hi' }]);
    await srv.close();
  });
});

describe('provider service, model config & gateway policy', () => {
  let h: Harness;
  beforeEach(async () => { h = await makeHarness(); }); afterEach(async () => { await h.cleanup(); });
  it('tests a real connection (list + completion), reports failures cleanly, and manages model configs / defaults / fallbacks', async () => {
    const srv = await startServer((r, res) => r.url.endsWith('/models') ? json(res, 200, { data: [{ id: 'llama-x' }] }) : r.headers.authorization === 'Bearer good-key-123456' ? json(res, 200, { choices: [{ message: { content: 'OK' } }] }) : json(res, 401, { error: 'nope' }));
    const good = h.f.providers.create({ kind: 'openai_compatible', name: 'Local', baseUrl: srv.url, apiKey: 'good-key-123456' });
    const bad = h.f.providers.create({ kind: 'openai_compatible', name: 'Bad', baseUrl: srv.url, apiKey: 'wrong-key-123456' });
    expect(await h.f.providers.test(good.id)).toMatchObject({ ok: true, models: ['llama-x'] });
    expect(await h.f.providers.test(good.id, 'llama-x')).toMatchObject({ ok: true, sample: 'OK' });
    const badRes = await h.f.providers.test(bad.id, 'llama-x'); expect(badRes.ok).toBe(false); expect(badRes.kind).toBe('auth'); expect(JSON.stringify(badRes)).not.toContain('wrong-key');
    expect(await h.f.providers.test('prov_missing')).toMatchObject({ ok: false });
    const m1 = h.f.providers.createModelConfig({ providerId: good.id, model: 'llama-x', temperature: 0.5, maxTokens: 1000, inputPricePerM: 0.1, outputPricePerM: 0.2 });
    const m2 = h.f.providers.createModelConfig({ providerId: good.id, model: 'llama-y' });
    h.f.settings.patch({ defaultModelConfigId: m1.id, fallbackModelConfigIds: [m2.id] }); h.f.agents.updateConfig('ava', { modelConfigId: m2.id });
    expect(h.f.gateway.chainFor('noah').slice(0, 2)).toEqual([m1.id, m2.id]); expect(h.f.gateway.chainFor('ava').slice(0, 2)).toEqual([m2.id, m1.id]); // then the other models, as a last resort
    expect(h.f.providers.listModelConfigs().find((m) => m.id === m1.id)!.isDefault).toBe(true);
    h.f.providers.remove(good.id); expect(h.f.providers.listModelConfigs().find((m) => m.id === m1.id)).toBeUndefined();
    await srv.close();
  });
  it('refuses to run without a configured model (never pretends AI works)', () => {
    h.f.settings.patch({ defaultModelConfigId: null }); h.f.providers.removeModelConfig(h.modelId);
    expect(h.f.setupRequired()).toBe(true);
    expect(() => h.f.engine.createWorkflow('Do something that needs a model')).toThrow(/No AI model is configured/);
  });
  it('records usage with real token counts, flags estimates, prices only when configured, and enforces agent budgets', async () => {
    const call = (agent: string) => h.f.gateway.call({ agentId: agent, workflowId: null, purpose: 't', messages: msgs });
    h.script.on('unknown', '{"a":1}'); await call('noah');
    h.mock.handler = () => ({ text: 'x'.repeat(40), usage: null }); await call('noah');
    const rows = h.f.db.prepare('SELECT tokens_reported r, est_cost_usd c, input_tokens i, output_tokens o FROM usage_records ORDER BY ts').all() as any[];
    expect(rows[0].r).toBe(1); expect(rows[0].c).toBeGreaterThan(0); expect(rows[1].r).toBe(0); expect(rows[1].o).toBe(10);
    const s = h.f.usage.summary(); expect(s.totals.calls).toBe(2); expect(s.byModel[0].model).toBe('mock-model');
    h.f.db.prepare("INSERT INTO workflows (id,workspace_id,title,objective,status,created_at) VALUES ('w1','ws_default','t','o','running',?)").run(new Date().toISOString());
    h.f.agents.updateConfig('leo', { budgetTokens: 5 }); h.mock.handler = () => ({ text: 'y'.repeat(100) });
    await h.f.gateway.call({ agentId: 'leo', workflowId: 'w1', purpose: 't', messages: msgs });
    await expect(h.f.gateway.call({ agentId: 'leo', workflowId: 'w1', purpose: 't', messages: msgs })).rejects.toMatchObject({ kind: 'budget' });
  });
  it('backoff grows exponentially with jitter, honours retry-after; shrinkMessages trims only when needed', () => {
    const p = { baseDelayMs: 100, maxDelayMs: 1000, jitter: false };
    expect([1, 2, 3, 5].map((a) => backoffDelay(a, p))).toEqual([100, 200, 400, 1000]); expect(backoffDelay(1, p, 5000)).toBe(5000);
    for (let i = 0; i < 50; i++) { const d = backoffDelay(3, { ...p, jitter: true }); expect(d).toBeGreaterThanOrEqual(200); expect(d).toBeLessThanOrEqual(400); }
    expect(shrinkMessages(msgs)).toBeNull();
    const big = shrinkMessages([{ role: 'system', content: 's' }, { role: 'user', content: 'z'.repeat(30000) }])!; expect(big[1].content.length).toBeLessThan(16000);
  });
});
