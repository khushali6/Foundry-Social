import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeHarness, hang, type Harness } from './helpers.js';
import { CircuitBreaker, Limiter, RetryBudget } from '../src/providers/limits.js';
import { classifyHttp, retryAfterFromBody } from '../src/providers/http.js';
import { baseModel, paramsB } from '../src/providers/gateway.js';
import { OvelleError } from '../src/errors.js';
import { createApp } from '../src/api/server.js';

const msgs = (s = 'hi') => [{ role: 'user' as const, content: s }];

describe('error taxonomy', () => {
  it('separates quota exhaustion from rate limits so it is never retried', () => {
    expect(classifyHttp(402, '{"error":"Payment Required"}')).toBe('quota');
    expect(classifyHttp(429, '{"error":{"code":"insufficient_quota","message":"You exceeded your current quota"}}')).toBe('quota');
    expect(classifyHttp(400, '{"error":{"message":"Your credit balance is too low to access the API"}}')).toBe('quota');
    expect(classifyHttp(429, '{"error":"Too many requests"}')).toBe('rate_limit');
    // Groq's real per-minute 429 links to its billing page: that is a rate limit, not an empty account.
    const groq = '{"error":{"message":"Rate limit reached for model `openai/gpt-oss-120b` in organization `org_x` service tier `on_demand` on tokens per minute (TPM): Limit 8000, Used 6512, Requested 2911. Please try again in 10.82s. Need more tokens? Upgrade to Dev Tier today at https://console.groq.com/settings/billing","type":"tokens","code":"rate_limit_exceeded"}}';
    expect(classifyHttp(429, groq)).toBe('rate_limit');
    expect(classifyHttp(429, groq.replace('tokens per minute (TPM)', 'tokens per day (TPD)'))).toBe('rate_limit');
    expect(retryAfterFromBody(groq)).toBe(10820); expect(retryAfterFromBody('Please try again in 7m54.2s.')).toBe(474200); expect(retryAfterFromBody('try again in 450ms')).toBe(450); expect(retryAfterFromBody('no hint')).toBeUndefined();
    expect(new OvelleError('quota', 'x').retryable).toBe(false);
    expect(new OvelleError('refusal', 'x').retryable).toBe(false);
  });
});

describe('Limiter', () => {
  it('never exceeds max and drops aborted waiters without consuming a slot', async () => {
    const l = new Limiter(2); let peak = 0;
    const run = async (signal?: AbortSignal) => { await l.acquire(signal); peak = Math.max(peak, l.active); await new Promise((r) => setTimeout(r, 5)); l.release(); };
    const ac = new AbortController();
    const jobs = [run(), run(), run(ac.signal).catch((e) => e.kind), run(), run()];
    ac.abort(); // the third caller is still queued
    const res = await Promise.all(jobs);
    expect(res[2]).toBe('cancelled'); expect(peak).toBe(2); expect(l.active).toBe(0); expect(l.queued).toBe(0);
  });
});

describe('CircuitBreaker', () => {
  it('opens on quota, fails fast, and closes when the key changes', () => {
    let t = 0; const b = new CircuitBreaker(() => t);
    b.failure('quota', 'credit balance too low', 'key1');
    expect(() => b.check('key1')).toThrow(expect.objectContaining({ kind: 'circuit_open' }));
    expect(() => b.check('key2')).not.toThrow(); // a new key resets an auth/quota trip
    expect(b.state).toBe('closed');
  });
  it('opens after repeated outages, lets exactly one half-open probe through, and backs off on probe failure', () => {
    let t = 0; const b = new CircuitBreaker(() => t);
    for (let i = 0; i < 4; i++) b.failure('server', '503', null);
    expect(() => b.check(null)).not.toThrow();
    b.failure('server', '503', null);
    expect(() => b.check(null)).toThrow();
    t += 31_000;
    expect(() => b.check(null)).not.toThrow(); // probe
    expect(() => b.check(null)).toThrow(); // second caller blocked while probing
    b.failure('server', '503', null);
    t += 31_000; expect(() => b.check(null)).toThrow(); // backoff doubled to 60 s
    t += 30_000; expect(() => b.check(null)).not.toThrow();
    b.success(); expect(b.state).toBe('closed');
  });
  it('ignores rate limits (the limiter cooldown handles them)', () => {
    const b = new CircuitBreaker(); for (let i = 0; i < 10; i++) b.failure('rate_limit', '429', null);
    expect(b.state).toBe('closed');
  });
});

describe('RetryBudget', () => {
  it('caps retries per provider per minute', () => {
    let t = 0; const rb = new RetryBudget(() => t);
    expect([1, 2, 3].map(() => rb.take('p', 2))).toEqual([true, true, false]);
    t += 61_000; expect(rb.take('p', 2)).toBe(true);
  });
});

describe('ModelGateway hardening', () => {
  let h: Harness;
  beforeEach(async () => { h = await makeHarness(); });
  afterEach(async () => { await h.cleanup(); });

  it('collapses identical concurrent calls into one provider request and tags every result with a request id', async () => {
    let sent = 0; h.mock.handler = async () => { sent++; await new Promise((r) => setTimeout(r, 20)); return 'shared answer'; };
    const call = () => h.f.gateway.call({ agentId: 'noah', workflowId: null, purpose: 'research', messages: msgs('same prompt') });
    const rs = await Promise.all([call(), call(), call()]);
    expect(sent).toBe(1); expect(rs.map((r) => r.text)).toEqual(['shared answer', 'shared answer', 'shared answer']);
    expect(rs.filter((r) => r.deduped).length).toBe(2);
    expect(new Set(rs.map((r) => r.requestId)).size).toBe(1);
    const row = h.f.db.prepare('SELECT request_id, purpose, attempt FROM usage_records ORDER BY ts DESC LIMIT 1').get() as Record<string, unknown>;
    expect(row).toMatchObject({ request_id: rs[0].requestId, purpose: 'research', attempt: 1 });
    // different prompts are not merged; an explicit opt-out is respected
    await Promise.all([h.f.gateway.call({ agentId: 'noah', purpose: 'r', messages: msgs('a') }), h.f.gateway.call({ agentId: 'noah', purpose: 'r', messages: msgs('b') })]);
    expect(sent).toBe(3);
    await Promise.all([1, 2].map(() => h.f.gateway.call({ agentId: 'noah', purpose: 'r', messages: msgs('c'), dedupe: false })));
    expect(sent).toBe(5);
  });

  it('keeps a shared request alive while any subscriber remains, and aborts it when all leave', async () => {
    let aborted = 0; h.mock.handler = (req) => { req.signal?.addEventListener('abort', () => aborted++); return hang(req); };
    const a = new AbortController(); const b = new AbortController();
    const p1 = h.f.gateway.call({ agentId: 'noah', purpose: 'x', messages: msgs(), signal: a.signal }).catch((e) => e.kind);
    const p2 = h.f.gateway.call({ agentId: 'noah', purpose: 'x', messages: msgs(), signal: b.signal }).catch((e) => e.kind);
    await new Promise((r) => setTimeout(r, 10));
    a.abort(); expect(await p1).toBe('cancelled');
    await new Promise((r) => setTimeout(r, 10)); expect(aborted).toBe(0);
    b.abort(); expect(await p2).toBe('cancelled');
    await new Promise((r) => setTimeout(r, 10)); expect(aborted).toBe(1);
  });

  it('does not retry quota exhaustion and opens the breaker so later calls fail fast without being sent', async () => {
    let sent = 0; h.mock.handler = async () => { sent++; throw new OvelleError('quota', 'HTTP 402: insufficient credits'); };
    await expect(h.f.gateway.call({ agentId: 'noah', purpose: 'a', messages: msgs('1') })).rejects.toMatchObject({ kind: 'quota' });
    expect(sent).toBe(1); // no retry storm
    await expect(h.f.gateway.call({ agentId: 'noah', purpose: 'a', messages: msgs('2') })).rejects.toMatchObject({ kind: 'circuit_open' });
    expect(sent).toBe(1);
    expect(h.f.gateway.status().find((s) => s.providerId === h.providerId)?.breaker.state).toBe('open'); // quota is account-wide
    expect(h.events.some((e) => e.type === 'model.call_skipped')).toBe(true);
    h.f.gateway.resetBreaker(h.providerId); h.mock.handler = async () => 'back';
    expect((await h.f.gateway.call({ agentId: 'noah', purpose: 'a', messages: msgs('3') })).text).toBe('back');
  });

  it('a long rate-limit wait pauses only that model and moves the call to the next model at once', async () => {
    const m2 = h.f.providers.createModelConfig({ providerId: h.providerId, model: 'mock-b' }); // same provider, its own limits
    let sentA = 0; h.mock.handler = async (req) => { if (req.model === 'mock-model') { sentA++; throw new OvelleError('rate_limit', 'HTTP 429: tokens per day', { retryAfterMs: 20 * 60_000 }); } return `from ${req.model}`; };
    const t0 = Date.now();
    expect((await h.f.gateway.call({ agentId: 'noah', purpose: 'a', messages: msgs('1') })).text).toBe('from mock-b');
    expect(Date.now() - t0).toBeLessThan(5_000); expect(sentA).toBe(1); // no 20-minute sleep, no retries on the limited model
    expect((await h.f.gateway.call({ agentId: 'noah', purpose: 'a', messages: msgs('2') })).text).toBe('from mock-b');
    expect(sentA).toBe(1); // the limited model is skipped while it waits
    expect(h.f.gateway.status().find((s) => s.providerId === h.providerId)?.breaker.state).toBe('closed'); // the provider itself is fine
    expect(m2.id).toBeTruthy();
  });

  it('a model that times out once is rested and the call moves to the next model, with no retries on the slow one', async () => {
    const m2 = h.f.providers.createModelConfig({ providerId: h.providerId, model: 'mock-b' });
    let sentA = 0; h.mock.handler = async (req) => { if (req.model === 'mock-model') { sentA++; throw new OvelleError('timeout', 'No answer within 180s'); } return `from ${req.model}`; };
    const t0 = Date.now();
    expect((await h.f.gateway.call({ agentId: 'noah', purpose: 'a', messages: msgs('1') })).text).toBe('from mock-b');
    expect(sentA).toBe(1); expect(Date.now() - t0).toBeLessThan(5_000); // one try, no backoff retries on the slow model
    expect((await h.f.gateway.call({ agentId: 'noah', purpose: 'a', messages: msgs('2') })).text).toBe('from mock-b');
    expect(sentA).toBe(1); // still resting: later calls skip it without waiting
    expect(m2.id).toBeTruthy();
  });

  it('the last model in the chain still gets its normal retries on a timeout', async () => {
    let sent = 0; h.mock.handler = async () => { sent++; if (sent === 1) throw new OvelleError('timeout', 'slow'); return 'ok'; };
    expect((await h.f.gateway.call({ agentId: 'noah', purpose: 'a', messages: msgs('x') })).text).toBe('ok'); expect(sent).toBe(2);
  });

  it('a slow local model rests with its other-context copy, and a smaller local model answers instead of everything stopping', async () => {
    const pv = h.f.providers as unknown as { adapters: Map<string, unknown> }; pv.adapters.set('ollama', pv.adapters.get('mock'));
    const ol = h.f.providers.create({ kind: 'ollama', name: 'Ollama', baseUrl: 'http://127.0.0.1:11434' } as never);
    const big = h.f.providers.createModelConfig({ providerId: ol.id, model: 'qwen2.5-coder:32b' });
    h.f.providers.createModelConfig({ providerId: ol.id, model: 'qwen2.5-coder:32b-128k' });
    h.f.providers.createModelConfig({ providerId: ol.id, model: 'llama3.1:8b' });
    h.f.providers.createModelConfig({ providerId: ol.id, model: 'qwen2.5:14b' });
    h.f.providers.removeModelConfig(h.modelId); h.f.settings.patch({ defaultModelConfigId: big.id, fallbackModelConfigIds: [] });
    const sent: string[] = []; h.mock.handler = async (req) => { sent.push(req.model); if (/32b/.test(req.model)) throw new OvelleError('timeout', 'No answer within 180s'); return `from ${req.model}`; };
    expect((await h.f.gateway.call({ agentId: 'noah', purpose: 'a', messages: msgs('1') })).text).toBe('from qwen2.5:14b'); // largest remaining local model
    expect(sent).toEqual(['qwen2.5-coder:32b', 'qwen2.5:14b']); // the -128k copy is the same slow model: skipped
    expect((await h.f.gateway.call({ agentId: 'noah', purpose: 'a', messages: msgs('2') })).text).toBe('from qwen2.5:14b');
    expect(sent.filter((m) => /32b/.test(m))).toHaveLength(1); // still resting
  });

  it('a local model that ran out of time stays at the back of the chain after its rest and after a restart, until it answers again', async () => {
    const pv = h.f.providers as unknown as { adapters: Map<string, unknown> }; pv.adapters.set('ollama', pv.adapters.get('mock'));
    const ol = h.f.providers.create({ kind: 'ollama', name: 'Ollama', baseUrl: 'http://127.0.0.1:11434' } as never);
    const big = h.f.providers.createModelConfig({ providerId: ol.id, model: 'qwen2.5-coder:32b' });
    const small = h.f.providers.createModelConfig({ providerId: ol.id, model: 'qwen2.5:14b' });
    h.f.providers.removeModelConfig(h.modelId); h.f.settings.patch({ defaultModelConfigId: big.id, fallbackModelConfigIds: [] }); // the default chosen when Ollama was the only provider
    const cloud = h.f.providers.create({ kind: 'mock', name: 'Cloud' }); const fast = h.f.providers.createModelConfig({ providerId: cloud.id, model: 'cloud-model' });
    const file = path.join(h.dir, 'slow-models.json'); h.f.gateway.useSlowFile(file);
    h.mock.handler = async (req) => { if (/32b/.test(req.model)) throw new OvelleError('timeout', 'No answer within 180s'); return `from ${req.model}`; };
    await h.f.gateway.call({ agentId: 'noah', purpose: 'a', messages: msgs('1') });
    expect(h.f.gateway.chainFor('noah').at(-1)).toBe(big.id); expect(h.f.gateway.chainFor('noah')[0]).toBe(fast.id); // the cloud model now goes first
    h.f.gateway.resetBreaker(ol.id); // the 30-minute rest is over
    const again = new (h.f.gateway.constructor as never as new (...a: unknown[]) => typeof h.f.gateway)(...(['providers', 'agents', 'settings', 'usage', 'recovery', 'bus'].map((k) => (h.f.gateway as never)[k])));
    again.useSlowFile(file); // a restart reads what it learned
    expect(again.chainFor('noah').at(-1)).toBe(big.id); expect(again.chainFor('noah')).toContain(small.id);
    // it answers in time again (e.g. a faster machine): back to its place
    h.mock.handler = async (req) => `from ${req.model}`;
    await again.call({ agentId: 'noah', purpose: 'b', messages: msgs('2'), modelChain: [big.id] });
    expect(again.chainFor('noah')[0]).toBe(big.id);
  });

  it('when the cloud model is rate-limited for a few seconds, the call waits for it instead of going to a local model', async () => {
    const pv = h.f.providers as unknown as { adapters: Map<string, unknown> }; pv.adapters.set('ollama', pv.adapters.get('mock'));
    const ol = h.f.providers.create({ kind: 'ollama', name: 'Ollama', baseUrl: 'http://127.0.0.1:11434' } as never);
    const local = h.f.providers.createModelConfig({ providerId: ol.id, model: 'qwen2.5:14b' });
    h.f.settings.patch({ fallbackModelConfigIds: [local.id] });
    let waited = false; const sent: string[] = []; h.mock.handler = async (req) => {
      sent.push(req.model);
      // every retry on the cloud model fails; only after the wait does it answer
      if (req.model === 'mock-model' && !waited) throw new OvelleError('rate_limit', 'HTTP 429: tokens per minute', { retryAfterMs: 20 });
      return `from ${req.model}`;
    };
    const onRetry = (i: { kind: string; model: string }) => { if (i.model === 'qwen2.5:14b') waited = true; }; // the wait before the local model
    expect((await h.f.gateway.call({ agentId: 'noah', purpose: 'a', messages: msgs('wait for the cloud model'), cache: false, onRetry })).text).toBe('from mock-model');
    expect(sent).not.toContain('qwen2.5:14b');
  });

  it('model tags: same model with another context size, and parameter count', () => {
    expect(baseModel('qwen2.5-coder:32b-128k')).toBe('qwen2.5-coder:32b'); expect(baseModel('llama3.1:8b')).toBe('llama3.1:8b');
    expect(paramsB('qwen2.5:14b')).toBe(14); expect(paramsB('mistral:latest')).toBeNull(); expect(paramsB('qwen2.5-coder:32b-128k')).toBe(32);
  });

  it('falls back to another provider when the first one is tripped', async () => {
    const p2 = h.f.providers.create({ kind: 'mock', name: 'Mock 2' });
    const m2 = h.f.providers.createModelConfig({ providerId: p2.id, model: 'mock-b' });
    h.f.settings.patch({ fallbackModelConfigIds: [m2.id] });
    h.mock.handler = async (req) => { if (req.model === 'mock-model') throw new OvelleError('auth', 'HTTP 401'); return `from ${req.model}`; };
    expect((await h.f.gateway.call({ agentId: 'noah', purpose: 'a', messages: msgs('1') })).text).toBe('from mock-b');
    expect((await h.f.gateway.call({ agentId: 'noah', purpose: 'a', messages: msgs('2') })).text).toBe('from mock-b');
    expect(h.f.gateway.counters.circuitRejected).toBe(1); // second call skipped the dead provider without sending
  });

  it('respects per-model concurrency under a burst of distinct calls', async () => {
    h.f.settings.patch({ modelConcurrency: 2, providerConcurrency: 8 });
    let active = 0; let peak = 0;
    h.mock.handler = async () => { active++; peak = Math.max(peak, active); await new Promise((r) => setTimeout(r, 15)); active--; return 'ok'; };
    await Promise.all(Array.from({ length: 10 }, (_, i) => h.f.gateway.call({ agentId: 'noah', purpose: 'p', messages: msgs(`m${i}`) })));
    expect(peak).toBe(2);
  });

  it('stops retrying a provider once the per-minute retry budget is spent', async () => {
    h.f.settings.patch({ retryBudgetPerMinute: 2, maxRetries: 5 });
    let sent = 0; h.mock.handler = async () => { sent++; throw new OvelleError('server', 'HTTP 503'); };
    await expect(h.f.gateway.call({ agentId: 'noah', purpose: 'p', messages: msgs('z') })).rejects.toMatchObject({ kind: 'server' });
    expect(sent).toBe(3); // first try + 2 budgeted retries, not 6
    expect(h.f.gateway.counters.retryBudgetExhausted).toBe(1);
  });
});

describe('refusal detection', () => {
  it('maps provider refusal signals onto the refusal kind', async () => {
    const { startServer, json } = await import('./fakeProvider.js');
    const { OpenAICompatAdapter } = await import('../src/providers/openaiCompat.js');
    const { AnthropicAdapter } = await import('../src/providers/anthropic.js');
    let n = 0; const srv = await startServer((_r, res) => (n++ === 0 ? json(res, 200, { choices: [{ message: { content: null, refusal: 'I can’t help with that.' }, finish_reason: 'stop' }] }) : json(res, 200, { content: [], stop_reason: 'refusal' })));
    await expect(new OpenAICompatAdapter('openai').chat({ model: 'm', messages: msgs() }, { baseUrl: srv.url, apiKey: 'k', kind: 'openai' })).rejects.toMatchObject({ kind: 'refusal' });
    await expect(new AnthropicAdapter().chat({ model: 'm', messages: msgs() }, { baseUrl: srv.url, apiKey: 'k', kind: 'anthropic' })).rejects.toMatchObject({ kind: 'refusal' });
    await srv.close();
  });
});

describe('per-job default models', () => {
  let h: Harness;
  beforeEach(async () => { h = await makeHarness(); });
  afterEach(async () => { await h.cleanup(); });
  it('maps call purposes to owner-configurable jobs', async () => {
    const { jobKindFor } = await import('../src/providers/gateway.js');
    expect(jobKindFor('studio.ideation')).toBe('ideation'); expect(jobKindFor('studio.scripting.repair')).toBe('scripting'); expect(jobKindFor('studio.critique')).toBe('critique');
    expect(jobKindFor('research.products')).toBe('research'); expect(jobKindFor('research.opportunities')).toBe('strategy'); expect(jobKindFor('chat')).toBe('chat');
    expect(jobKindFor('tool_loop')).toBeNull(); expect(jobKindFor(null)).toBeNull();
  });
  it('tries the job default first and keeps the agent and workspace chain as fallbacks', () => {
    const strong = h.f.providers.createModelConfig({ providerId: h.providerId, model: 'strong-model' });
    h.f.settings.patch({ jobModelDefaults: { critique: strong.id } } as never);
    expect(h.f.gateway.chainFor('ava', undefined, 'studio.critique')).toEqual([strong.id, h.modelId]);
    expect(h.f.gateway.chainFor('ava', undefined, 'studio.ideation')).toEqual([h.modelId, strong.id]); // unset job → normal chain, then every other writer as a last resort
    expect(h.f.gateway.chainFor('ava', [h.modelId], 'studio.critique')).toEqual([h.modelId]); // an explicit override still wins
  });
  it('adds every other model that can write as a last resort, never a guard, speech or embedding model', () => {
    const groq2 = h.f.providers.createModelConfig({ providerId: h.providerId, model: 'llama-3.3-70b-versatile' });
    for (const m of ['meta-llama/llama-prompt-guard-2-86m', 'whisper-large-v3', 'playai-tts', 'text-embedding-3-small']) h.f.providers.createModelConfig({ providerId: h.providerId, model: m });
    expect(h.f.gateway.chainFor('noah')).toEqual([h.modelId, groq2.id]);
  });
});

describe('gateway observability API', () => {
  let h: Harness;
  beforeEach(async () => { h = await makeHarness(); });
  afterEach(async () => { await h.cleanup(); });
  it('lists recent calls with request id, provider name and purpose, and reports status/counters', async () => {
    h.script.persist('unknown', 'reply');
    await h.f.gateway.call({ agentId: null, messages: msgs('observe me'), purpose: 'chat' });
    const srv = createApp(h.f).listen(0); const port = (srv.address() as { port: number }).port;
    try {
      const calls = await (await fetch(`http://127.0.0.1:${port}/api/gateway/calls?limit=5`)).json() as { requestId: string; provider: string; purpose: string; status: string }[];
      expect(calls[0]).toMatchObject({ purpose: 'chat', status: 'ok', provider: expect.any(String) }); expect(calls[0].requestId).toBeTruthy();
      const st = await (await fetch(`http://127.0.0.1:${port}/api/gateway/status`)).json() as { counters: { sent: number }; providers: unknown[] };
      expect(st.counters.sent).toBeGreaterThan(0); expect(st.providers.length).toBeGreaterThan(0);
    } finally { srv.close(); }
  });
});
