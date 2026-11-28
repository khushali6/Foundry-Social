import type { ChatMessage } from './types.js';
import type { EventBus } from '../events/eventBus.js';
import type { AgentStore } from '../agents/agentStore.js';
import type { ProviderService } from '../services/providerService.js';
import type { SettingsService } from '../services/settings.js';
import type { UsageService } from '../services/usage.js';
import type { RecoveryService } from '../services/recovery.js';
import { FoundryError, classifyUnknown, type FailureKind } from '../errors.js';
import { approxTokens, sleep } from '../util/ids.js';
import { redact } from '../security/redact.js';
import type { TraceService } from '../services/trace.js';

export interface RetryPolicy { baseDelayMs: number; maxDelayMs: number; jitter: boolean }
export const DEFAULT_RETRY: RetryPolicy = { baseDelayMs: 1000, maxDelayMs: 30_000, jitter: true };

export interface CallOptions {
  agentId: string | null; taskId?: string | null; workflowId?: string | null; messages: ChatMessage[]; json?: boolean; purpose: string; signal?: AbortSignal;
  sessionId?: string | null; step?: number; contextRecordId?: string | null; /** Replaces the agent/default model chain for this call (routing rules, evaluation runs). */ modelChain?: string[];
  /** Called before each backoff sleep so the UI can show the agent as blocked on a retry. */
  onRetry?: (info: { attempt: number; kind: FailureKind; delayMs: number; model: string }) => void;
  onFallback?: (info: { from: string; to: string; kind: FailureKind }) => void;
}
export interface CallResult { text: string; model: string; modelConfigId: string; attempts: number; usage: { inputTokens: number; outputTokens: number }; reported: boolean }

class Limiter {
  active = 0; cooldownUntil = 0; private waiters: (() => void)[] = [];
  constructor(public max: number) {}
  async acquire(signal?: AbortSignal) {
    while (this.active >= this.max) await new Promise<void>((r) => this.waiters.push(r));
    this.active++;
    const wait = this.cooldownUntil - Date.now();
    if (wait > 0) { try { await sleep(Math.min(wait, 60_000), signal); } catch (e) { this.release(); throw e; } }
  }
  release() { this.active--; this.waiters.shift()?.(); }
}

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

export class ModelGateway {
  private limiters = new Map<string, Limiter>();
  /** Injected by the core: true while the global kill switch is engaged. */
  isKilled: () => boolean = () => false;
  constructor(
    private providers: ProviderService, private agents: AgentStore, private settings: SettingsService, private usage: UsageService,
    private recovery: RecoveryService, private bus: EventBus, public retry: RetryPolicy = DEFAULT_RETRY, private traces: TraceService | null = null,
  ) {}

  chainFor(agentId: string | null, override?: string[]): string[] {
    if (override?.length) return [...new Set(override)].filter((id) => this.providers.getModelConfig(id));
    const s = this.settings.get();
    const cfg = agentId ? this.agents.get(agentId)?.config : null;
    const ids = [cfg?.modelConfigId, ...(cfg?.fallbackModelConfigIds ?? []), s.defaultModelConfigId, ...s.fallbackModelConfigIds].filter((x): x is string => !!x);
    return [...new Set(ids)].filter((id) => this.providers.getModelConfig(id));
  }
  private limiter(providerId: string, kind: string) {
    let l = this.limiters.get(providerId);
    if (!l) { l = new Limiter(kind === 'ollama' ? 1 : 4); this.limiters.set(providerId, l); }
    return l;
  }

  async call(o: CallOptions): Promise<CallResult> {
    if (this.isKilled()) throw new FoundryError('permission', 'Model calls are blocked: the global kill switch is engaged');
    const chain = this.chainFor(o.agentId, o.modelChain);
    if (!chain.length) throw new FoundryError('no_model', 'No AI model is configured. Add a provider and model in Settings → Models.');
    this.usage.assertWithinBudget(o);
    const agentCfg = o.agentId ? this.agents.get(o.agentId)?.config : null;
    const maxAttempts = (agentCfg?.maxRetries ?? this.settings.get().maxRetries) + 1;
    let messages = o.messages;
    let pending: string | null = null;
    let lastErr: FoundryError | null = null;
    let totalAttempts = 0;
    const settle = (status: 'succeeded' | 'failed', detail?: string) => { if (pending) { this.recovery.finish(pending, status, detail); pending = null; } };

    for (let mi = 0; mi < chain.length; mi++) {
      const mc = this.providers.getModelConfig(chain[mi])!;
      let shrinks = 0; let invalidRetries = 0;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        totalAttempts++;
        try {
          this.usage.assertWithinBudget(o);
          const res = await this.attempt(mc, messages, o);
          settle('succeeded', `Succeeded on ${mc.model} (attempt ${attempt})`);
          return { ...res, modelConfigId: mc.id, attempts: totalAttempts };
        } catch (e) {
          const fe = classifyUnknown(e);
          if (fe.kind === 'cancelled' || fe.kind === 'budget') { settle('failed', fe.message); throw fe; }
          lastErr = fe;
          settle('failed', `Still failing: ${fe.kind}`);
          const ctx = { workflowId: o.workflowId, taskId: o.taskId, agentId: o.agentId, failureKind: fe.kind, error: fe.message };
          if (fe.kind === 'context_overflow' && shrinks < 2) {
            const smaller = shrinkMessages(messages);
            if (smaller) { shrinks++; messages = smaller; pending = this.recovery.begin({ ...ctx, strategy: 'reduce_context', detail: `Prompt reduced (pass ${shrinks}) and retried on ${mc.model}` }); continue; }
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
    throw lastErr ?? new FoundryError('unknown', 'Model call failed');
  }

  private async attempt(mc: NonNullable<ReturnType<ProviderService['getModelConfig']>>, messages: ChatMessage[], o: CallOptions) {
    const limiter = this.limiter(mc.providerId, mc.kind);
    const t0 = Date.now();
    const agentCfg = o.agentId ? this.agents.get(o.agentId)?.config : null;
    const temperature = agentCfg?.temperature ?? mc.temperature ?? null;
    const maxTokens = agentCfg?.maxTokens ?? mc.maxTokens ?? null;
    this.bus.emit({ type: 'model.call_started', workflowId: o.workflowId, taskId: o.taskId, agentId: o.agentId, payload: { model: mc.model, provider: mc.providerName, purpose: o.purpose } });
    const span = this.traces?.start({ traceId: o.workflowId ?? 'adhoc', parentId: this.traces.parentFor(o.workflowId, o.taskId), kind: 'model_call', name: `${o.purpose} · ${mc.model}`, workflowId: o.workflowId, taskId: o.taskId, sessionId: o.sessionId, agentId: o.agentId, input: { messages, temperature, maxTokens }, meta: { model: mc.model, provider: mc.providerName, purpose: o.purpose, step: o.step, contextRecordId: o.contextRecordId } });
    try { await limiter.acquire(o.signal); } catch (e) { if (span) this.traces!.end(span, { status: 'cancelled' }); throw e; }
    try {
      const conn = this.providers.connection(mc.providerId);
      const adapter = this.providers.adapterFor(conn.kind);
      const timeoutMs = this.settings.get().taskTimeoutMs;
      const r = await adapter.chat({ model: mc.model, messages, temperature, maxTokens, json: o.json, signal: o.signal, timeoutMs: Math.min(timeoutMs, 180_000) }, conn);
      const reported = !!r.usage;
      const inTok = r.usage?.inputTokens ?? approxTokens(messages.map((m) => m.content).join('\n'));
      const outTok = r.usage?.outputTokens ?? approxTokens(r.text);
      const cost = ((mc.inputPricePerM ?? 0) * inTok + (mc.outputPricePerM ?? 0) * outTok) / 1_000_000;
      this.usage.record({ agentId: o.agentId, taskId: o.taskId, workflowId: o.workflowId, providerId: mc.providerId, modelConfigId: mc.id, model: mc.model, inputTokens: inTok, outputTokens: outTok, tokensReported: reported, costUsd: cost, latencyMs: Date.now() - t0, status: 'ok' });
      this.bus.emit({ type: 'model.call_completed', workflowId: o.workflowId, taskId: o.taskId, agentId: o.agentId, payload: { model: mc.model, purpose: o.purpose, inputTokens: inTok, outputTokens: outTok, tokensReported: reported, latencyMs: Date.now() - t0, costUsd: cost } });
      if (span) this.traces!.end(span, { output: r.text, meta: { inputTokens: inTok, outputTokens: outTok, tokensReported: reported, latencyMs: Date.now() - t0, costUsd: cost, finishReason: r.finishReason } });
      return { text: r.text, model: mc.model, usage: { inputTokens: inTok, outputTokens: outTok }, reported };
    } catch (e) {
      const fe = classifyUnknown(e);
      if (span) this.traces!.end(span, { status: fe.kind === 'cancelled' ? 'cancelled' : 'error', output: { error: redact(fe.message).slice(0, 600), kind: fe.kind }, meta: { latencyMs: Date.now() - t0 } });
      if (fe.kind === 'rate_limit') limiter.cooldownUntil = Date.now() + Math.min(fe.retryAfterMs ?? 0, 60_000);
      if (fe.kind !== 'cancelled') {
        this.usage.record({ agentId: o.agentId, taskId: o.taskId, workflowId: o.workflowId, providerId: mc.providerId, modelConfigId: mc.id, model: mc.model, inputTokens: 0, outputTokens: 0, tokensReported: false, costUsd: 0, latencyMs: Date.now() - t0, status: 'error', errorKind: fe.kind, rateLimited: fe.kind === 'rate_limit' });
        this.bus.emit({ type: 'model.call_failed', workflowId: o.workflowId, taskId: o.taskId, agentId: o.agentId, payload: { model: mc.model, kind: fe.kind, error: redact(fe.message).slice(0, 500) } });
      }
      throw fe;
    } finally { limiter.release(); }
  }
}
