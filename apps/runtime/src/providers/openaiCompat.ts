import { FoundryError } from '../errors.js';
import { httpJson } from './http.js';
import type { ChatRequest, ChatResponse, Connection, ProviderAdapter } from './types.js';

/** Covers OpenAI, Groq, OpenRouter, Ollama (/v1), LM Studio, vLLM and any other chat-completions compatible endpoint. */
export class OpenAICompatAdapter implements ProviderAdapter {
  constructor(public kind: string) {}
  private headers(conn: Connection): Record<string, string> {
    const h: Record<string, string> = { 'content-type': 'application/json' };
    if (conn.apiKey) h.authorization = `Bearer ${conn.apiKey}`;
    if (conn.kind === 'openrouter') { h['x-title'] = 'Foundry'; }
    return h;
  }
  async chat(req: ChatRequest, conn: Connection): Promise<ChatResponse> {
    const url = `${conn.baseUrl.replace(/\/+$/, '')}/chat/completions`;
    const messages = req.messages.map((m) => (m.images?.length ? { role: m.role, content: [{ type: 'text', text: m.content }, ...m.images.map((i) => ({ type: 'image_url', image_url: { url: `data:${i.mime};base64,${i.data}` } }))] } : { role: m.role, content: m.content }));
    const body: Record<string, unknown> = { model: req.model, messages, stream: false };
    if (req.temperature != null) body.temperature = req.temperature;
    if (req.maxTokens != null) body[conn.kind === 'openai' ? 'max_completion_tokens' : 'max_tokens'] = req.maxTokens;
    const secrets = conn.apiKey ? [conn.apiKey] : [];
    const send = (b: Record<string, unknown>) => httpJson(url, { method: 'POST', headers: this.headers(conn), body: JSON.stringify(b), signal: req.signal, timeoutMs: req.timeoutMs, secrets });
    let r;
    try { r = await send(body); }
    catch (e) {
      // Some models (reasoning families) reject temperature / max_tokens variants — retry once without the offending field.
      if (e instanceof FoundryError && e.kind === 'bad_request' && /temperature/i.test(e.message) && 'temperature' in body) { delete body.temperature; r = await send(body); }
      else if (e instanceof FoundryError && e.kind === 'bad_request' && /max_completion_tokens|max_tokens/i.test(e.message) && ('max_tokens' in body || 'max_completion_tokens' in body)) {
        const v = body.max_tokens ?? body.max_completion_tokens; delete body.max_tokens; delete body.max_completion_tokens;
        body[('max_completion_tokens' in body || /max_tokens/.test(e.message) && !/max_completion_tokens/.test(e.message)) ? 'max_completion_tokens' : 'max_tokens'] = v;
        r = await send(body);
      } else throw e;
    }
    const choice = r.json?.choices?.[0];
    const text = choice?.message?.content;
    if (choice?.message?.refusal || (choice?.finish_reason === 'content_filter' && !text)) throw new FoundryError('refusal', `Model declined: ${String(choice?.message?.refusal ?? 'content filter').slice(0, 200)}`);
    if (typeof text !== 'string' || text.length === 0) {
      throw new FoundryError('invalid_response', `Provider returned no message content${choice?.finish_reason ? ` (finish_reason=${choice.finish_reason})` : ''}`);
    }
    const u = r.json?.usage;
    return { text, model: r.json?.model ?? req.model, finishReason: choice?.finish_reason, usage: u && typeof u.prompt_tokens === 'number' ? { inputTokens: u.prompt_tokens, outputTokens: u.completion_tokens ?? 0 } : null };
  }
  async listModels(conn: Connection, signal?: AbortSignal): Promise<string[]> {
    const r = await httpJson(`${conn.baseUrl.replace(/\/+$/, '')}/models`, { method: 'GET', headers: this.headers(conn), signal, timeoutMs: 20_000, secrets: conn.apiKey ? [conn.apiKey] : [] });
    const arr = r.json?.data ?? r.json?.models ?? [];
    return (arr as { id?: string; name?: string }[]).map((m) => m.id ?? m.name ?? '').filter(Boolean).sort();
  }
}
