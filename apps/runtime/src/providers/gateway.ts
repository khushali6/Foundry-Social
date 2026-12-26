import fs from 'node:fs';
import type { ChatMessage } from './types.js';
import type { EventBus } from '../events/eventBus.js';
import type { AgentStore } from '../agents/agentStore.js';
import type { ProviderService } from '../services/providerService.js';
import type { SettingsService } from '../services/settings.js';
import type { UsageService } from '../services/usage.js';
import type { RecoveryService } from '../services/recovery.js';
import { OvelleError, classifyUnknown, type FailureKind } from '../errors.js';
import { approxTokens, newId, sleep } from '../util/ids.js';
import { CircuitBreaker, Limiter, RetryBudget, fingerprint, keyFingerprint, type BreakerSnapshot } from './limits.js';
import { redact } from '../security/redact.js';
import type { TraceService } from '../services/trace.js';
import type { DB } from '../db/database.js';
import { autoOrder, tierFor, NOT_A_WRITER, writerRank } from './routing.js';
import { createHash } from 'node:crypto';

export interface RetryPolicy { baseDelayMs: number; maxDelayMs: number; jitter: boolean }
export const DEFAULT_RETRY: RetryPolicy = { baseDelayMs: 1000, maxDelayMs: 30_000, jitter: true };

export interface CallOptions {
  agentId: string | null; taskId?: string | null; workflowId?: string | null; messages: ChatMessage[]; json?: boolean; purpose: string; signal?: AbortSignal;
  sessionId?: string | null; step?: number; contextRecordId?: string | null; /** Replaces the agent/default model chain for this call (routing rules, evaluation runs). */ modelChain?: string[];
  /** Called before each backoff sleep so the UI can show the agent as blocked on a retry. */
  onRetry?: (info: { attempt: number; kind: FailureKind; delayMs: number; model: string }) => void;
  onFallback?: (info: { from: string; to: string; kind: FailureKind }) => void;
  /** Identical concurrent calls (same model chain, messages, agent, workflow, purpose) share one provider request unless this is false. */
  dedupe?: boolean;
  /** Reuse a stored answer to an identical earlier call (same model, messages and purpose) within the cache TTL. Defaults to
   * true for repeatable purposes (research extraction, judging, vision checks) and false for creative work. */
  cache?: boolean;
}
/** Purposes whose answers are worth reusing for identical prompts: re-running research on the same page, re-judging the same set. */
export const CACHEABLE = /^(research\.|studio\.judge|studio\.vision|comments\.)/;
export interface CallResult {
  text: string; model: string; modelConfigId: string; attempts: number; usage: { inputTokens: number; outputTokens: number }; reported: boolean;
  /** Correlates events, usage records, traces and errors for this logical call. */ requestId: string;
  /** True when this caller joined an identical in-flight call instead of sending its own. */ deduped?: boolean;
  /** True when the answer came from the response cache (no provider call, no cost). */ cached?: boolean;
}
export interface GatewayProviderStatus { providerId: string; breaker: BreakerSnapshot; models: (BreakerSnapshot & { model: string })[]; active: number; queued: number; max: number; retriesLastMinute: number }

interface Inflight { promise: Promise<CallResult>; subscribers: number; controller: AbortController }

/** A rate limit that asks for a longer wait than this moves the call to the next model instead of sleeping. */
export const LONG_WAIT_MS = 30_000;
/** When every cloud model is rate-limited for at most this long, the call waits for one instead of going to a (much weaker) local
 * model. Live test: with Groq's free 8,000 tokens a minute, idea judging and scripts fell through to the laptop's qwen2.5:14b. */
export const CLOUD_WAIT_MS = 60_000;
/** How long a model that timed out is skipped (when other models can answer instead). */
export const SLOW_REST_MS = 10 * 60_000;
/** A local model that timed out rests longer: the machine will not get faster in a few minutes. */
export const LOCAL_SLOW_REST_MS = 30 * 60_000;
/** The same model with another context size or tag suffix (qwen2.5-coder:32b-128k → qwen2.5-coder:32b). */
export function baseModel(m: string) { return m.toLowerCase().replace(/-\d+k$/, '').replace(/-(?:instruct|q\d\w*)$/, ''); }
/** Parameter count in billions from a local model tag (qwen2.5:14b → 14), or null. */
export function paramsB(m: string): number | null { const x = m.match(/[:\-_](\d+(?:\.\d+)?)b\b/i); return x ? Number(x[1]) : null; }
export { NOT_A_WRITER } from './routing.js';
export function backoffDelay(attempt: number, p: RetryPolicy, retryAfterMs?: number): number {
  const exp = Math.min(p.maxDelayMs, p.baseDelayMs * 2 ** (attempt - 1));
  const withJitter = p.jitter ? exp * (0.5 + Math.random() * 0.5) : exp;
  return Math.round(Math.max(retryAfterMs ?? 0, withJitter));
}

/** Reduce prompt size when a provider reports a context overflow: halve older/large messages, keep system prompt + last turn. */
export function shrinkMessages(messages: ChatMessage[]): ChatMessage[] | null {
  let changed = false;
  const out = messages.map((m, i) => {
    if (m.role === 'system' && i === 0) return m.content.length > 12000 ? (changed = true, { ...m, content: m.content.slice(0, 6000) + '\n…[system prompt shortened]…\n' + m.content.slice(-4000) }) : m;
    const isLast = i === messages.length - 1;
    const limit = isLast ? 9000 : 1500;
    if (m.content.length <= limit) return m;
    changed = true;
    const keep = Math.max(600, Math.floor(m.content.length * 0.5));
    const head = Math.floor(keep * 0.7); const tail = keep - head;
    return { ...m, content: `${m.content.slice(0, head)}\n…[${m.content.length - keep} chars removed to fit the context window]…\n${m.content.slice(-tail)}` };
  });
  return changed ? out : null;
}

/** How long a local model that ran out of time stays at the back of the chain (remembered across restarts). */
export const SLOW_MEMORY_MS = 7 * 24 * 3600_000;
export class ModelGateway {
  /** Local models that ran out of time, by provider::base model → when. The 30-minute rest alone was not enough: runs an hour apart
   * each waited ~2 minutes on qwen2.5-coder:32b again before the cloud model answered. */
  private slow: Record<string, number> = {}; private slowFile: string | null = null;
  useSlowFile(file: string): void { this.slowFile = file; try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); if (j && typeof j === 'object') this.slow = j; } catch { /* first run */ } }
  private saveSlow() { if (this.slowFile) try { fs.writeFileSync(this.slowFile, JSON.stringify(this.slow)); } catch { /* best effort */ } }
  private isSlow(mc: { providerId: string; model: string; kind?: string }) { const t = this.slow[`${mc.providerId}::${baseModel(mc.model)}`]; return !!t && Date.now() - t < SLOW_MEMORY_MS; }
  private limiters = new Map<string, Limiter>();
  private modelLimiters = new Map<string, Limiter>();
  private breakers = new Map<string, CircuitBreaker>();
  private retryBudget = new RetryBudget();
  private inflight = new Map<string, Inflight>();
  /** Calls actually sent to providers and calls answered by joining an in-flight duplicate (observability + tests). */
  readonly counters = { sent: 0, deduped: 0, circuitRejected: 0, retryBudgetExhausted: 0, cacheHits: 0 };
  /** Injected by the core: SQLite handle for the response cache (absent in unit tests → no cache). */
  db: DB | null = null;
  /** Why the last auto-routed chain was chosen, per purpose (shown on the Providers page). */
  readonly routes = new Map<string, string>();
  /** Injected by the core: true while the global kill switch is engaged. */
  isKilled: () => boolean = () => false;
  constructor(
    private providers: ProviderService, private agents: AgentStore, private settings: SettingsService, private usage: UsageService,
    private recovery: RecoveryService, private bus: EventBus, public retry: RetryPolicy = DEFAULT_RETRY, private traces: TraceService | null = null,
  ) {}

  chainFor(agentId: string | null, override?: string[], purpose?: string | null): string[] {
    if (override?.length) return [...new Set(override)].filter((id) => this.providers.getModelConfig(id));
    const s = this.settings.get();
    const cfg = agentId ? this.agents.get(agentId)?.config : null;
    // The owner's per-job default (Providers page) leads; the agent's own chain and the workspace default stay as fallbacks.
    const job = jobKindFor(purpose); const jobDefault = job ? s.jobModelDefaults?.[job] ?? null : null;
    let lead: string[] = jobDefault && jobDefault !== 'auto' ? [jobDefault] : [];
    if (jobDefault === 'auto') {
      const all = this.providers.listModelConfigs().map((m) => this.providers.getModelConfig(m.id)!).filter(Boolean);
      const r = autoOrder(all, tierFor(purpose), { vision: job === 'vision' }); lead = r.ids; this.routes.set(purpose ?? job ?? 'call', `auto · ${tierFor(purpose)} tier → ${r.why}`);
    }
    // Vision checks only ever go to a model chosen for vision (or auto-detected as vision-capable): a text-only model cannot see.
    if (job === 'vision') return [...new Set(lead)].filter((id) => this.providers.getModelConfig(id));
    const ids = [...lead, cfg?.modelConfigId, ...(cfg?.fallbackModelConfigIds ?? []), s.defaultModelConfigId, ...s.fallbackModelConfigIds].filter((x): x is string => !!x);
    // Last resort: every other model the owner added that can write (not a guard, speech or embedding model), so one model's rate
    // limit or outage moves the work to the next instead of stopping it. Spending caps still apply to every call.
    const rest = this.providers.listModelConfigs().filter((m) => !ids.includes(m.id) && !NOT_A_WRITER.test(m.model)).map((m) => this.providers.getModelConfig(m.id)!).filter(Boolean)
      // cloud first; local models largest first (better writing), so after a big one times out the next smaller one answers
      .sort((a, b) => Number(a.kind === 'ollama') - Number(b.kind === 'ollama') || (a.kind === 'ollama' && b.kind === 'ollama' ? (paramsB(b.model) ?? 7) - (paramsB(a.model) ?? 7) : 0) || writerRank(a.model) - writerRank(b.model)).map((m) => m.id);
    const all = [...new Set([...ids, ...rest])].filter((id) => this.providers.getModelConfig(id));
    // A local model that ran out of time recently goes to the back (still a last resort), as long as something else can answer.
    const slow = all.filter((id) => this.isSlow(this.providers.getModelConfig(id)!));
    return slow.length && slow.length < all.length ? [...all.filter((id) => !slow.includes(id)), ...slow] : all;
  }
  private limiter(providerId: string, kind: string) {
    const max = kind === 'ollama' ? 1 : this.settings.get().providerConcurrency;
    let l = this.limiters.get(providerId);
    if (!l) { l = new Limiter(max); this.limiters.set(providerId, l); } else if (l.max !== max) l.setMax(max);
    return l;
  }
  private modelLimiter(providerId: string, model: string) {
    const key = `${providerId}::${model}`; const max = this.settings.get().modelConcurrency;
    let l = this.modelLimiters.get(key);
    if (!l) { l = new Limiter(max); this.modelLimiters.set(key, l); } else if (l.max !== max) l.setMax(max);
    return l;
  }
  /** Breakers exist at two scopes: the provider (bad key 401, out of credits) and the model (model-specific 403s, upstream outages of one model). */
  private breaker(key: string) { let b = this.breakers.get(key); if (!b) { b = new CircuitBreaker(); this.breakers.set(key, b); } return b; }
  /** Manual reset (Settings → Providers → "Resume"), e.g. after topping up credits without changing the key. Clears the provider's model breakers too. */
  resetBreaker(providerId: string) { for (const [k, b] of this.breakers) if (k === providerId || k.startsWith(`${providerId}::`)) b.reset(); }
  modelBreakers(providerId: string) { return [...this.breakers].filter(([k]) => k.startsWith(`${providerId}::`)).map(([k, b]) => ({ model: k.slice(providerId.length + 2), ...b.snapshot() })).filter((m) => m.state !== 'closed'); }
  status(): GatewayProviderStatus[] {
    const ids = new Set([...this.limiters.keys(), ...[...this.breakers.keys()].map((k) => k.split('::')[0])]);
    return [...ids].map((providerId) => { const l = this.limiters.get(providerId); return { providerId, breaker: this.breaker(providerId).snapshot(), models: this.modelBreakers(providerId), active: l?.active ?? 0, queued: l?.queued ?? 0, max: l?.max ?? this.settings.get().providerConcurrency, retriesLastMinute: this.retryBudget.used(providerId) }; });
  }

  async call(o: CallOptions): Promise<CallResult> {
    if (this.isKilled()) throw new OvelleError('permission', 'Model calls are blocked: the global kill switch is engaged');
    const chain = this.chainFor(o.agentId, o.modelChain, o.purpose);
    if (!chain.length) throw new OvelleError('no_model', jobKindFor(o.purpose) === 'vision' ? 'No vision model is chosen. Pick one (or “Auto”) for Vision QA in Settings → Providers.' : 'No AI model is configured. Add a provider and model in Settings → Models.');
    const ttlH = this.settings.get().cacheTtlHours ?? 24;
    const useCache = !!this.db && ttlH > 0 && (o.cache ?? CACHEABLE.test(o.purpose));
    const ckey = useCache ? createHash('sha256').update(JSON.stringify({ m: chain[0], msgs: o.messages, json: !!o.json, p: o.purpose })).digest('hex') : '';
    if (useCache) {
      const hit = this.db!.prepare('SELECT text, model FROM model_cache WHERE key=? AND expires_at>?').get(ckey, new Date().toISOString()) as { text: string; model: string } | undefined;
      if (hit) {
        this.db!.prepare('UPDATE model_cache SET hits=hits+1 WHERE key=?').run(ckey); this.counters.cacheHits++;
        this.bus.emit({ type: 'model.call_cached', workflowId: o.workflowId, taskId: o.taskId, agentId: o.agentId, payload: { purpose: o.purpose, model: hit.model } });
        return { text: hit.text, model: hit.model, modelConfigId: chain[0], attempts: 0, usage: { inputTokens: 0, outputTokens: 0 }, reported: false, requestId: newId('req'), cached: true };
      }
    }
    const store = (r: CallResult) => { if (useCache && r.text) try { this.db!.prepare('INSERT INTO model_cache (key,purpose,model,text,created_at,expires_at,hits) VALUES (?,?,?,?,?,?,0) ON CONFLICT(key) DO UPDATE SET text=excluded.text, model=excluded.model, created_at=excluded.created_at, expires_at=excluded.expires_at').run(ckey, o.purpose, r.model, r.text, new Date().toISOString(), new Date(Date.now() + ttlH * 3600_000).toISOString()); } catch { /* cache is best effort */ } return r; };
    if (o.dedupe === false) return this.run(o, chain, newId('req')).then(store);
    const key = fingerprint({ chain, m: o.messages, json: !!o.json, a: o.agentId, w: o.workflowId ?? null, p: o.purpose });
    const existing = this.inflight.get(key);
    if (existing) {
      existing.subscribers++; this.counters.deduped++;
      this.bus.emit({ type: 'model.call_deduped', workflowId: o.workflowId, taskId: o.taskId, agentId: o.agentId, payload: { purpose: o.purpose } });
      return this.join(existing, o.signal).then((r) => ({ ...r, deduped: true }));
    }
    const controller = new AbortController();
    const entry: Inflight = { subscribers: 1, controller, promise: undefined as unknown as Promise<CallResult> };
    entry.promise = this.run({ ...o, signal: controller.signal }, chain, newId('req')).finally(() => { if (this.inflight.get(key) === entry) this.inflight.delete(key); });
    entry.promise.catch(() => undefined); // each joiner observes the rejection through join()
    this.inflight.set(key, entry);
    return this.join(entry, o.signal).then((r) => (r.deduped ? r : store(r)));
  }
  /** Drop cached answers (all, or older than now). Returns how many were removed. */
  clearCache(all = true): number { if (!this.db) return 0; return this.db.prepare(all ? 'DELETE FROM model_cache' : 'DELETE FROM model_cache WHERE expires_at<=?').run(...(all ? [] : [new Date().toISOString()])).changes; }
  cacheStats() { if (!this.db) return { entries: 0, hits: 0 }; const r = this.db.prepare('SELECT COUNT(*) n, COALESCE(SUM(hits),0) h FROM model_cache WHERE expires_at>?').get(new Date().toISOString()) as { n: number; h: number }; return { entries: r.n, hits: r.h, sessionHits: this.counters.cacheHits }; }
  /** Wait for a shared call; the underlying request is aborted only when every subscriber has gone away. */
  private join(entry: Inflight, signal?: AbortSignal): Promise<CallResult> {
    if (!signal) return entry.promise;
    if (signal.aborted) { this.leave(entry); return Promise.reject(new OvelleError('cancelled', 'Cancelled')); }
    return new Promise<CallResult>((resolve, reject) => {
      const onAbort = () => { this.leave(entry); reject(new OvelleError('cancelled', 'Cancelled')); };
      signal.addEventListener('abort', onAbort, { once: true });
      entry.promise.then((r) => { signal.removeEventListener('abort', onAbort); resolve(r); }, (e) => { signal.removeEventListener('abort', onAbort); reject(e); });
    });
  }
  private leave(entry: Inflight) { entry.subscribers--; if (entry.subscribers <= 0) entry.controller.abort(); }

  private async run(o: CallOptions, chain: string[], requestId: string): Promise<CallResult> {
    this.usage.assertWithinBudget(o);
    const agentCfg = o.agentId ? this.agents.get(o.agentId)?.config : null;
    const maxAttempts = (agentCfg?.maxRetries ?? this.settings.get().maxRetries) + 1;
    let messages = o.messages;
    let pending: string | null = null;
    let lastErr: OvelleError | null = null;
    let totalAttempts = 0;
    const settle = (status: 'succeeded' | 'failed', detail?: string) => { if (pending) { this.recovery.finish(pending, status, detail); pending = null; } };

    let cloudBackAt = Infinity; let waitedForCloud = false;
    for (let mi = 0; mi < chain.length; mi++) {
      const mc = this.providers.getModelConfig(chain[mi])!;
      if (mc.kind === 'ollama' && !waitedForCloud && Number.isFinite(cloudBackAt) && cloudBackAt - Date.now() <= CLOUD_WAIT_MS) {
        waitedForCloud = true; const ms = Math.max(0, cloudBackAt - Date.now()) + 250;
        o.onRetry?.({ attempt: totalAttempts, kind: 'rate_limit', delayMs: ms, model: mc.model });
        await sleep(ms, o.signal); mi = -1; continue; // start the chain again: the cloud model that comes back first answers
      }
      let shrinks = 0; let invalidRetries = 0;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        totalAttempts++;
        try {
          this.usage.assertWithinBudget(o);
          const res = await this.attempt(mc, messages, o, requestId, attempt);
          settle('succeeded', `Succeeded on ${mc.model} (attempt ${attempt})`);
          if (this.isSlow(mc)) { delete this.slow[`${mc.providerId}::${baseModel(mc.model)}`]; this.saveSlow(); } // it answered in time again
          return { ...res, modelConfigId: mc.id, attempts: totalAttempts, requestId };
        } catch (e) {
          const fe = classifyUnknown(e); fe.opts.requestId = requestId;
          if (mc.kind !== 'ollama' && (fe.kind === 'rate_limit' || (fe.kind === 'circuit_open' && /rate_limit/.test(fe.message)))) cloudBackAt = Math.min(cloudBackAt, Date.now() + (fe.retryAfterMs ?? 0));
          if (fe.kind === 'cancelled' || fe.kind === 'budget') { settle('failed', fe.message); throw fe; }
          if (fe.kind === 'circuit_open') { lastErr = fe; totalAttempts--; break; } // nothing was sent: go straight to the next model
          if (fe.kind === 'rate_limit' && (fe.retryAfterMs ?? 0) > LONG_WAIT_MS) { lastErr = fe; break; } // this model is paused for a while: try the next one now
          if (fe.kind === 'timeout' && mi < chain.length - 1) {
            // A model that ran out of time once will likely do so again (a 32B local model on a laptop took ~3 min per call and never
            // answered): rest it, and its copies with another context size (qwen2.5-coder:32b-128k is the same model), and use the
            // next model now. Other local models stay available: a smaller one is often fast enough.
            lastErr = fe; const local = mc.kind === 'ollama'; const ms = local ? LOCAL_SLOW_REST_MS : SLOW_REST_MS;
            const base = baseModel(mc.model); const fp = keyFingerprint(this.providers.connection(mc.providerId).apiKey);
            const same = local ? this.providers.listModelConfigs().filter((m) => m.providerId === mc.providerId && baseModel(m.model) === base).map((m) => m.model) : [mc.model];
            if (local) { this.slow[`${mc.providerId}::${base}`] = Date.now(); this.saveSlow(); }
            for (const m of new Set([mc.model, ...same])) this.breaker(`${mc.providerId}::${m}`).pause('timeout', `${base} is too slow right now (no answer within the time limit); using other models for ${Math.round(ms / 60_000)} min`, ms, fp);
            break;
          }
          lastErr = fe;
          settle('failed', `Still failing: ${fe.kind}`);
          const ctx = { workflowId: o.workflowId, taskId: o.taskId, agentId: o.agentId, failureKind: fe.kind, error: fe.message };
          if (fe.kind === 'context_overflow' && shrinks < 2) {
            const smaller = shrinkMessages(messages);
            if (smaller) { shrinks++; messages = smaller; pending = this.recovery.begin({ ...ctx, strategy: 'reduce_context', detail: `Prompt reduced (pass ${shrinks}) and retried on ${mc.model}` }); continue; }
          }
          if (fe.retryable && attempt < maxAttempts && !this.retryBudget.take(mc.providerId, this.settings.get().retryBudgetPerMinute)) {
            this.counters.retryBudgetExhausted++;
            this.bus.emit({ type: 'model.retry_budget_exhausted', workflowId: o.workflowId, taskId: o.taskId, agentId: o.agentId, payload: { requestId, provider: mc.providerName, model: mc.model, kind: fe.kind } });
            break; // the provider is already being retried heavily: fall back instead of adding to the storm
          }
          if (fe.retryable && attempt < maxAttempts) {
            const delay = backoffDelay(attempt, this.retry, fe.retryAfterMs);
            pending = this.recovery.begin({ ...ctx, strategy: 'retry_backoff', detail: `Retry ${attempt}/${maxAttempts - 1} on ${mc.model} after ${delay}ms` });
            o.onRetry?.({ attempt, kind: fe.kind, delayMs: delay, model: mc.model });
            await sleep(delay, o.signal);
            continue;
          }
          if ((fe.kind === 'invalid_response') && invalidRetries < 1 && attempt < maxAttempts) {
            invalidRetries++;
            pending = this.recovery.begin({ ...ctx, strategy: 'retry_invalid_response', detail: `Provider returned an unusable response; retrying on ${mc.model}` });
            continue;
          }
          break; // exhausted or non-retryable on this model → next model in the chain
        }
      }
      if (mi < chain.length - 1) {
        const next = this.providers.getModelConfig(chain[mi + 1])!;
        pending = this.recovery.begin({ workflowId: o.workflowId, taskId: o.taskId, agentId: o.agentId, failureKind: lastErr!.kind, error: lastErr!.message, strategy: 'model_fallback', detail: `Switching from ${mc.model} to fallback ${next.model}` });
        o.onFallback?.({ from: mc.model, to: next.model, kind: lastErr!.kind });
      }
    }
    settle('failed', 'All configured models failed');
    throw lastErr ?? new OvelleError('unknown', 'Model call failed');
  }

  private async attempt(mc: NonNullable<ReturnType<ProviderService['getModelConfig']>>, messages: ChatMessage[], o: CallOptions, requestId: string, attemptNo: number) {
    const breaker = this.breaker(mc.providerId); const mBreaker = this.breaker(`${mc.providerId}::${mc.model}`);
    const conn = this.providers.connection(mc.providerId);
    const keyFp = keyFingerprint(conn.apiKey);
    try { breaker.check(keyFp); mBreaker.check(keyFp); } catch (e) {
      this.counters.circuitRejected++;
      this.bus.emit({ type: 'model.call_skipped', workflowId: o.workflowId, taskId: o.taskId, agentId: o.agentId, payload: { requestId, model: mc.model, provider: mc.providerName, kind: 'circuit_open', reason: (e as Error).message } });
      throw e;
    }
    const limiter = this.limiter(mc.providerId, mc.kind);
    const mLimiter = this.modelLimiter(mc.providerId, mc.model);
    const t0 = Date.now();
    const agentCfg = o.agentId ? this.agents.get(o.agentId)?.config : null;
    const temperature = agentCfg?.temperature ?? mc.temperature ?? null;
    const maxTokens = agentCfg?.maxTokens ?? mc.maxTokens ?? null;
    this.bus.emit({ type: 'model.call_started', workflowId: o.workflowId, taskId: o.taskId, agentId: o.agentId, payload: { requestId, attempt: attemptNo, model: mc.model, provider: mc.providerName, purpose: o.purpose } });
    const span = this.traces?.start({ traceId: o.workflowId ?? 'adhoc', parentId: this.traces.parentFor(o.workflowId, o.taskId), kind: 'model_call', name: `${o.purpose} · ${mc.model}`, workflowId: o.workflowId, taskId: o.taskId, sessionId: o.sessionId, agentId: o.agentId, input: { messages, temperature, maxTokens }, meta: { requestId, attempt: attemptNo, model: mc.model, provider: mc.providerName, purpose: o.purpose, step: o.step, contextRecordId: o.contextRecordId } });
    // Order is always model → provider, so two calls can never hold each other's slot.
    try { await mLimiter.acquire(o.signal); } catch (e) { if (span) this.traces!.end(span, { status: 'cancelled' }); throw e; }
    try { await limiter.acquire(o.signal); } catch (e) { mLimiter.release(); if (span) this.traces!.end(span, { status: 'cancelled' }); throw e; }
    this.counters.sent++;
    try {
      const adapter = this.providers.adapterFor(conn.kind);
      const timeoutMs = this.settings.get().taskTimeoutMs;
      const r = await adapter.chat({ model: mc.model, messages, temperature, maxTokens, json: o.json, signal: o.signal, timeoutMs: Math.min(timeoutMs, 180_000) }, conn);
      const reported = !!r.usage;
      const inTok = r.usage?.inputTokens ?? approxTokens(messages.map((m) => m.content).join('\n'));
      const outTok = r.usage?.outputTokens ?? approxTokens(r.text);
      const cost = ((mc.inputPricePerM ?? 0) * inTok + (mc.outputPricePerM ?? 0) * outTok) / 1_000_000;
      breaker.success(); mBreaker.success();
      this.usage.record({ agentId: o.agentId, taskId: o.taskId, workflowId: o.workflowId, providerId: mc.providerId, modelConfigId: mc.id, model: mc.model, inputTokens: inTok, outputTokens: outTok, tokensReported: reported, costUsd: cost, latencyMs: Date.now() - t0, status: 'ok', requestId, purpose: o.purpose, attempt: attemptNo });
      this.bus.emit({ type: 'model.call_completed', workflowId: o.workflowId, taskId: o.taskId, agentId: o.agentId, payload: { requestId, attempt: attemptNo, provider: mc.providerName, model: mc.model, purpose: o.purpose, inputTokens: inTok, outputTokens: outTok, tokensReported: reported, latencyMs: Date.now() - t0, costUsd: cost } });
      if (span) this.traces!.end(span, { output: r.text, meta: { inputTokens: inTok, outputTokens: outTok, tokensReported: reported, latencyMs: Date.now() - t0, costUsd: cost, finishReason: r.finishReason } });
      return { text: r.text, model: mc.model, usage: { inputTokens: inTok, outputTokens: outTok }, reported };
    } catch (e) {
      const fe = classifyUnknown(e);
      if (span) this.traces!.end(span, { status: fe.kind === 'cancelled' ? 'cancelled' : 'error', output: { error: redact(fe.message).slice(0, 600), kind: fe.kind }, meta: { latencyMs: Date.now() - t0 } });
      if (fe.kind === 'rate_limit' && (fe.retryAfterMs ?? 0) <= LONG_WAIT_MS) limiter.cooldownUntil = Date.now() + (fe.retryAfterMs ?? 0); // a short wait slows the provider; a long one pauses only this model (below)
      if (fe.kind === 'rate_limit' && (fe.retryAfterMs ?? 0) > LONG_WAIT_MS) mBreaker.pause('rate_limit', redact(fe.message, conn.apiKey ? [conn.apiKey] : []), Math.min(fe.retryAfterMs!, 24 * 3600_000), keyFp);
      if (fe.kind !== 'cancelled') {
        const providerWide = fe.kind === 'quota' || (fe.kind === 'auth' && fe.status === 401);
        (providerWide ? breaker : mBreaker).failure(fe.kind, redact(fe.message, conn.apiKey ? [conn.apiKey] : []), keyFp);
        this.usage.record({ agentId: o.agentId, taskId: o.taskId, workflowId: o.workflowId, providerId: mc.providerId, modelConfigId: mc.id, model: mc.model, inputTokens: 0, outputTokens: 0, tokensReported: false, costUsd: 0, latencyMs: Date.now() - t0, status: 'error', errorKind: fe.kind, rateLimited: fe.kind === 'rate_limit', requestId, purpose: o.purpose, attempt: attemptNo });
        this.bus.emit({ type: 'model.call_failed', workflowId: o.workflowId, taskId: o.taskId, agentId: o.agentId, payload: { requestId, attempt: attemptNo, provider: mc.providerName, model: mc.model, purpose: o.purpose, kind: fe.kind, error: redact(fe.message).slice(0, 500), latencyMs: Date.now() - t0 } });
      }
      throw fe;
    } finally { limiter.release(); mLimiter.release(); }
  }
}

/** Which owner-configurable job a call belongs to, from its purpose tag. Unknown purposes use the agent/workspace chain. */
export function jobKindFor(purpose: string | null | undefined): 'research' | 'ideation' | 'scripting' | 'critique' | 'strategy' | 'chat' | 'vision' | null {
  if (!purpose) return null;
  if (/^studio\.vision/.test(purpose)) return 'vision';
  if (/^studio\.ideation|^studio\.hooks|^campaign\.concepts/.test(purpose)) return 'ideation';
  if (/^studio\.scripting|^studio\.edit|^production\.draft/.test(purpose)) return 'scripting';
  if (/^studio\.critique|^studio\.judge/.test(purpose)) return 'critique';
  if (/^studio\.strategy|^studio\.plan|^research\.opportunities|^plan$|^diagnose$/.test(purpose)) return 'strategy';
  if (/^research\./.test(purpose)) return 'research';
  if (purpose === 'chat') return 'chat';
  return null;
}
