import { FoundryError } from '../errors.js';
import type { ChatRequest, ChatResponse, Connection, ProviderAdapter } from './types.js';

export type MockHandler = (req: ChatRequest, call: number) => string | { text: string; usage?: { inputTokens: number; outputTokens: number } | null } | Promise<string | { text: string; usage?: { inputTokens: number; outputTokens: number } | null }>;

/** Deterministic scripted provider. Only registered when FOUNDRY_ENABLE_MOCK_PROVIDER=1 (tests) — never offered in the product UI. */
export class MockAdapter implements ProviderAdapter {
  kind = 'mock';
  calls: ChatRequest[] = [];
  handler: MockHandler = () => '{}';
  latencyMs = 0;
  async chat(req: ChatRequest, _conn: Connection): Promise<ChatResponse> {
    this.calls.push(req);
    if (req.signal?.aborted) throw new FoundryError('cancelled', 'Request cancelled');
    if (this.latencyMs) await new Promise((r) => setTimeout(r, this.latencyMs));
    const out = await this.handler(req, this.calls.length);
    const o = typeof out === 'string' ? { text: out } : out;
    const inTok = Math.ceil(req.messages.reduce((n, m) => n + m.content.length, 0) / 4);
    return { text: o.text, model: req.model, usage: o.usage === undefined ? { inputTokens: inTok, outputTokens: Math.ceil(o.text.length / 4) } : o.usage };
  }
  async listModels(): Promise<string[]> { return ['mock-model']; }
}
