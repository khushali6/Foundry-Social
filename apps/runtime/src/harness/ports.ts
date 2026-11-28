import { createHash } from 'node:crypto';
import type { ChatMessage } from '../providers/types.js';
import type { ModelGateway } from '../providers/gateway.js';
import type { ToolExecutor, ToolObservation, ToolRunInput } from '../tools/executor.js';
import { FoundryError } from '../errors.js';
import type { FailureKind } from '../errors.js';

export interface ModelCallInput {
  agentId: string; taskId: string; workflowId: string; sessionId: string; step: number; contextRecordId: string | null; messages: ChatMessage[]; purpose: string; signal: AbortSignal; modelChain?: string[];
  onRetry?: (i: { attempt: number; kind: FailureKind; delayMs: number; model: string }) => void; onFallback?: (i: { from: string; to: string; kind: FailureKind }) => void;
}
/** The brain. Swappable: a live provider, a recorded transcript, or a scripted test double — the loop cannot tell the difference. */
export interface ModelPort { readonly kind: 'live' | 'recorded'; call(i: ModelCallInput): Promise<{ text: string; model: string }> }
/** The hands. Live execution, fixture-backed evaluation, or recorded replay (which can never touch the outside world). */
export interface ToolPort { readonly kind: 'live' | 'eval' | 'recorded'; run(i: ToolRunInput): Promise<ToolObservation> }

export class LiveModelPort implements ModelPort {
  readonly kind = 'live' as const;
  constructor(private gateway: ModelGateway) {}
  async call(i: ModelCallInput) {
    const r = await this.gateway.call({ agentId: i.agentId, taskId: i.taskId, workflowId: i.workflowId, messages: i.messages, purpose: i.purpose, signal: i.signal, sessionId: i.sessionId, step: i.step, contextRecordId: i.contextRecordId, modelChain: i.modelChain, onRetry: i.onRetry, onFallback: i.onFallback });
    return { text: r.text, model: r.model };
  }
}
export class LiveToolPort implements ToolPort {
  readonly kind = 'live' as const;
  constructor(private executor: ToolExecutor) {}
  run(i: ToolRunInput) { return this.executor.run(i); }
}
/** Eval mode: same executor and permission checks, but network is fixture-backed, files live in a scratch workspace, and external effects are refused. */
export class EvalToolPort implements ToolPort {
  readonly kind = 'eval' as const;
  constructor(private executor: ToolExecutor) {}
  run(i: ToolRunInput) { return this.executor.run({ ...i, mode: 'eval' }); }
}

const stable = (v: unknown): string => JSON.stringify(v, (_k, val) => (val && typeof val === 'object' && !Array.isArray(val) ? Object.fromEntries(Object.entries(val).sort(([a], [b]) => a.localeCompare(b))) : val));
export const argsHash = (args: unknown) => createHash('sha1').update(stable(args ?? {})).digest('hex').slice(0, 12);

export class RecordedModelPort implements ModelPort {
  readonly kind = 'recorded' as const; private i = 0;
  constructor(private texts: string[]) {}
  get consumed() { return this.i; }
  async call(): Promise<{ text: string; model: string }> {
    if (this.i >= this.texts.length) throw new FoundryError('invalid_response', `Replay diverged: the recording has ${this.texts.length} model response(s) but the harness asked for another`);
    return { text: this.texts[this.i++], model: 'recorded' };
  }
}
export interface RecordedTool { tool: string; hash: string; text: string; ok: boolean; denied: boolean }
/** Serves recorded observations. It holds no reference to the executor, so a replay physically cannot repeat an external side effect. */
export class RecordedToolPort implements ToolPort {
  readonly kind = 'recorded' as const; private used = new Set<number>(); misses: { tool: string; args: unknown }[] = []; hits = 0;
  constructor(private records: RecordedTool[]) {}
  async run(i: ToolRunInput): Promise<ToolObservation> {
    const h = argsHash(i.rawArgs); let idx = this.records.findIndex((r, n) => !this.used.has(n) && r.tool === i.tool && r.hash === h);
    if (idx < 0) idx = this.records.findIndex((r, n) => !this.used.has(n) && r.tool === i.tool && r.hash === '*');
    if (idx < 0) { this.misses.push({ tool: i.tool, args: i.rawArgs }); return { ok: false, text: `REPLAY: no recorded result for ${i.tool}(${stable(i.rawArgs).slice(0, 120)}). Live execution is disabled during replay, so this call was not made.` }; }
    this.used.add(idx); this.hits++; const r = this.records[idx]; return { ok: r.ok, denied: r.denied || undefined, text: r.text };
  }
}
export type { ChatMessage };
